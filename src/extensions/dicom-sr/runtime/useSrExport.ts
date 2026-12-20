'use client';

import { useCallback, useEffect, useRef } from 'react';
import { saveAs } from 'file-saver';
import { annotation as csAnnotation } from '@cornerstonejs/tools';

import type { AnnotationMeasurement } from '@/hooks/useMeasurements';
import { releaseMeasurementAnnotationStyle } from '@/lib/cornerstone/measurementStyles';
import { safeRemoveAnnotationByUID } from '@/lib/viewer/annotationHelpers';
import type { LocalStructuredReport, Series } from '@/platform/core';

import {
  buildStructuredReport,
  type GeneratedStructuredReport,
  type SRMeasurement,
} from './generator';
import { datasetToDicomPart10Blob } from './dicomWriter';
import {
  hydrateStructuredReportForLocalViewer,
  type HydratedLocalSrMeasurement,
} from './hydration';
import {
  collectSrMeasurementSnapshot,
  StaleMeasurementSnapshotError,
} from './measurementSnapshot';
import type { StudyReport } from './reportSource';
import { loadStudyReport, type SkippedStudyReport } from './studyReports';

type SeriesMapEntry = {
  files: string[];
  sopInstanceUIDs?: string[];
  metadata: Series;
};

const NO_STUDY_REPORTS: readonly StudyReport[] = [];

/** A report to list and hydrate, created here or read from the study. */
type LocalReportEntry = {
  dataset: any;
  /** Key of the report in the SR list and of its measurements. */
  id: string;
  label: string;
  sourceSeriesInstanceUID: string | undefined;
  reportImageIds: string[];
  hydrated: HydratedLocalSrMeasurement[];
  measurementGroupCount: number;
};

type UseSrExportDeps = {
  allMeasurements: AnnotationMeasurement[];
  mergedSeriesMap: Record<string, SeriesMapEntry>;
  setAllMeasurements: (
    measurements:
      | AnnotationMeasurement[]
      | ((
          previous: AnnotationMeasurement[]
        ) => AnnotationMeasurement[])
  ) => void;
  refreshMeasurements?: () => void;
  /** SR files already in the study; hydrated and listed once per study. */
  studyReports?: readonly StudyReport[];
  /**
   * Called once the study's reports have loaded, with those that cannot be
   * read or shown, so the user is told about them together.
   */
  onStudyReportsSkipped?: (skipped: SkippedStudyReport[]) => void;
  setLoadedSrList: (
    updater: (
      previous: LocalStructuredReport[]
    ) => LocalStructuredReport[]
  ) => void;
  studyUID: string;
  trackedSeriesUID: string;
  viewportId: string;
};

function assertExportIsCurrent(
  generationRef: { current: number },
  expectedGeneration: number,
  activeStudyUIDRef: { current: string },
  expectedStudyUID: string
): void {
  if (
    generationRef.current !== expectedGeneration ||
    activeStudyUIDRef.current !== expectedStudyUID
  ) {
    throw new Error(
      'Structured Report creation was cancelled because the active study changed.'
    );
  }
}

function disposeLocalAnnotations(annotationUIDs: Iterable<string>): void {
  for (const uid of annotationUIDs) {
    void safeRemoveAnnotationByUID(uid);
    releaseMeasurementAnnotationStyle(uid);
  }
}

function sanitizeFileName(value: string): string {
  return value
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}

function createReferencedImageStack(
  report: GeneratedStructuredReport,
  seriesMap: Record<string, SeriesMapEntry>
): string[] {
  const imageIds: string[] = [];
  const seen = new Set<string>();

  for (const seriesUID of report.sourceSeriesInstanceUIDs) {
    for (const imageId of seriesMap[seriesUID]?.files ?? []) {
      if (seen.has(imageId)) continue;
      seen.add(imageId);
      imageIds.push(imageId);
    }
  }

  for (const imageId of report.sourceImageIds) {
    if (seen.has(imageId)) continue;
    seen.add(imageId);
    imageIds.push(imageId);
  }

  return imageIds;
}

function addHydratedAnnotations(
  hydrated: HydratedLocalSrMeasurement[]
): string[] {
  const added: string[] = [];

  try {
    for (const item of hydrated) {
      const uid = item.annotation.annotationUID;
      (csAnnotation.state as any).addAnnotation(item.annotation);
      added.push(uid);
      csAnnotation.locking.setAnnotationLocked(uid, true);
      csAnnotation.visibility.setAnnotationVisibility(uid, false);
    }
    return added;
  } catch (error) {
    disposeLocalAnnotations(added);
    throw error;
  }
}

export function useSrExport({
  allMeasurements,
  mergedSeriesMap,
  setAllMeasurements,
  refreshMeasurements,
  studyReports = NO_STUDY_REPORTS,
  onStudyReportsSkipped,
  setLoadedSrList,
  studyUID,
  trackedSeriesUID,
  viewportId,
}: UseSrExportDeps) {
  const exportInFlightRef = useRef<Promise<string> | null>(null);
  const localSrAnnotationsBySeriesRef = useRef<
    Map<string, Set<string>>
  >(new Map());
  const lifecycleGenerationRef = useRef(0);
  const nextSrSeriesNumberRef = useRef(3001);
  const activeStudyUIDRef = useRef(studyUID);
  activeStudyUIDRef.current = studyUID;
  const requestedStudyReportsRef = useRef(new Set<string>());

  useEffect(() => {
    const generation = ++lifecycleGenerationRef.current;
    nextSrSeriesNumberRef.current = 3001;
    requestedStudyReportsRef.current.clear();

    return () => {
      if (lifecycleGenerationRef.current === generation) {
        lifecycleGenerationRef.current += 1;
      }
      exportInFlightRef.current = null;
      for (const annotationUIDs of localSrAnnotationsBySeriesRef.current.values()) {
        disposeLocalAnnotations(annotationUIDs);
      }
      localSrAnnotationsBySeriesRef.current.clear();
    };
  }, [studyUID]);

  const collectMeasurementSnapshot = useCallback((): SRMeasurement[] => {
    /**
     * This mirrors OHIF's StudyInstanceUID + tracked SeriesInstanceUID
     * measurement filter. Selection and visibility are intentionally not
     * predicates: every tracked measurement in that source series is exported.
     */
    return collectSrMeasurementSnapshot({
      allMeasurements,
      seriesMap: mergedSeriesMap,
      studyInstanceUID: studyUID,
      trackedSeriesInstanceUID: trackedSeriesUID,
      getAnnotation: (annotationUID) =>
        (csAnnotation.state as any).getAnnotation?.(annotationUID) ??
        null,
    });
  }, [
    allMeasurements,
    mergedSeriesMap,
    studyUID,
    trackedSeriesUID,
  ]);

  const registerLocalReport = useCallback(
    (
      {
        dataset,
        id,
        label,
        sourceSeriesInstanceUID,
        reportImageIds,
        hydrated,
        measurementGroupCount,
      }: LocalReportEntry,
      expectedGeneration: number,
      expectedStudyUID: string
    ): string => {
      assertExportIsCurrent(
        lifecycleGenerationRef,
        expectedGeneration,
        activeStudyUIDRef,
        expectedStudyUID
      );
      if (!sourceSeriesInstanceUID) {
        throw new Error('The SR report has no referenced source series.');
      }

      if (!reportImageIds.length) {
        throw new Error('The SR report has no resolvable source images.');
      }

      if (hydrated.length !== measurementGroupCount) {
        throw new Error(
          `Only ${hydrated.length}/${measurementGroupCount} SR measurements could be hydrated.`
        );
      }

      const addedAnnotationUIDs = addHydratedAnnotations(hydrated);

      try {
        setLoadedSrList((previous) => [
          ...previous.filter((item) => item.id !== id),
          {
            id,
            label,
            count: hydrated.length,
            seriesNumber: String(dataset.SeriesNumber ?? ''),
            sourceSeriesInstanceUID,
            instances: [
              {
                sopInstanceUID: String(dataset.SOPInstanceUID),
                sopClassUID: String(dataset.SOPClassUID),
                seriesInstanceUID: String(dataset.SeriesInstanceUID),
              },
            ],
          },
        ]);

        setAllMeasurements((previous) => {
          const byUID = new Map(
            previous.map((measurement) => [
              measurement.annotationUID,
              measurement,
            ])
          );
          for (const { measurement } of hydrated) {
            byUID.set(measurement.annotationUID, measurement);
          }
          return Array.from(byUID.values());
        });

        localSrAnnotationsBySeriesRef.current.set(
          id,
          new Set(addedAnnotationUIDs)
        );
      } catch (error) {
        disposeLocalAnnotations(addedAnnotationUIDs);
        throw error;
      }

      refreshMeasurements?.();
      return id;
    },
    [
      refreshMeasurements,
      setAllMeasurements,
      setLoadedSrList,
    ]
  );

  // Reports already in the study are listed and hydrated like the ones
  // created here, once per study; those that cannot be read are skipped and
  // reported together once every report has loaded.
  useEffect(() => {
    if (Object.keys(mergedSeriesMap).length === 0) return;
    const expectedGeneration = lifecycleGenerationRef.current;
    const loads: Promise<SkippedStudyReport | null>[] = [];
    for (const report of studyReports) {
      // Right after a study switch this render still holds the previous
      // study's reports.
      if (report.studyInstanceUID !== studyUID) continue;
      if (requestedStudyReportsRef.current.has(report.id)) continue;
      requestedStudyReportsRef.current.add(report.id);

      const load = loadStudyReport({ report, seriesMap: mergedSeriesMap, viewportId })
        .then((loaded): null => {
          registerLocalReport(
            {
              dataset: loaded.dataset,
              id: report.id,
              label: report.label,
              sourceSeriesInstanceUID: loaded.sourceSeriesInstanceUID,
              reportImageIds: loaded.reportImageIds,
              hydrated: loaded.hydrated,
              measurementGroupCount: loaded.hydrated.length,
            },
            expectedGeneration,
            report.studyInstanceUID
          );
          nextSrSeriesNumberRef.current = Math.max(
            nextSrSeriesNumberRef.current,
            Number(loaded.dataset.SeriesNumber ?? 0) + 1
          );
          return null;
        })
        .catch((error) => {
          if (lifecycleGenerationRef.current !== expectedGeneration) return null;
          console.warn(`[SR] Skipped the study report ${report.label}:`, error);
          return { report, error };
        });
      loads.push(load);
    }
    if (loads.length === 0) return;
    void Promise.all(loads).then((results) => {
      if (lifecycleGenerationRef.current !== expectedGeneration) return;
      const skipped = results.filter((result) => result !== null);
      if (skipped.length > 0) onStudyReportsSkipped?.(skipped);
    });
  }, [
    mergedSeriesMap,
    onStudyReportsSkipped,
    registerLocalReport,
    studyReports,
    studyUID,
    viewportId,
  ]);

  const rollbackLocalReport = useCallback(
    (
      reportSeriesUID: string,
      hydrated: HydratedLocalSrMeasurement[]
    ): void => {
      const annotationUIDs =
        localSrAnnotationsBySeriesRef.current.get(reportSeriesUID) ??
        new Set(
          hydrated.map((item) => item.measurement.annotationUID)
        );
      localSrAnnotationsBySeriesRef.current.delete(reportSeriesUID);
      disposeLocalAnnotations(annotationUIDs);

      setLoadedSrList((previous) =>
        previous.filter((item) => item.id !== reportSeriesUID)
      );
      setAllMeasurements((previous) =>
        previous.filter(
          (measurement) => !annotationUIDs.has(measurement.annotationUID)
        )
      );
    },
    [
      setAllMeasurements,
      setLoadedSrList,
    ]
  );

  const exportSRAsDICOM = useCallback(
    async (documentTitle?: string): Promise<string> => {
      if (exportInFlightRef.current) {
        throw new Error('A Structured Report is already being created.');
      }

      const operation = (async () => {
        const expectedGeneration = lifecycleGenerationRef.current;
        const expectedStudyUID = studyUID;
        const title = (
          String(documentTitle ?? '').trim() || 'Measurement Report'
        ).slice(0, 64);
        let measurements: SRMeasurement[];
        try {
          measurements = collectMeasurementSnapshot();
        } catch (error) {
          if (error instanceof StaleMeasurementSnapshotError) {
            refreshMeasurements?.();
          }
          throw error;
        }
        if (!measurements.length) {
          throw new Error(
            'There are no tracked measurements in this study to export.'
          );
        }
        assertExportIsCurrent(
          lifecycleGenerationRef,
          expectedGeneration,
          activeStudyUIDRef,
          expectedStudyUID
        );

        const report = await buildStructuredReport({
          studyInstanceUID: expectedStudyUID,
          measurements,
          seriesDescription: title,
          seriesNumber: nextSrSeriesNumberRef.current,
          instanceNumber: 1,
        });
        assertExportIsCurrent(
          lifecycleGenerationRef,
          expectedGeneration,
          activeStudyUIDRef,
          expectedStudyUID
        );
        const expectedMeasurementUIDs = new Set(
          measurements.map((measurement) => measurement.uid)
        );
        if (
          report.exportedMeasurementUIDs.length !==
            expectedMeasurementUIDs.size ||
          report.exportedMeasurementUIDs.some(
            (annotationUID) =>
              !expectedMeasurementUIDs.has(annotationUID)
          )
        ) {
          throw new Error(
            'DICOM SR generation did not preserve the complete measurement snapshot.'
          );
        }

        const expectedSourceSeriesInstanceUID = String(
          mergedSeriesMap[trackedSeriesUID]?.metadata
            ?.seriesInstanceUID ?? trackedSeriesUID
        );
        if (
          report.sourceSeriesInstanceUIDs.length !== 1 ||
          report.sourceSeriesInstanceUIDs[0] !==
            expectedSourceSeriesInstanceUID
        ) {
          throw new Error(
            'The measurement snapshot references a different source series.'
          );
        }

        const reportImageIds = createReferencedImageStack(
          report,
          mergedSeriesMap
        );
        const hydrated = await hydrateStructuredReportForLocalViewer({
          dataset: report.dataset,
          reportImageIds,
          reportSeriesInstanceUID: String(
            report.dataset.SeriesInstanceUID
          ),
          sourceSeriesInstanceUID:
            expectedSourceSeriesInstanceUID,
          studyInstanceUID: expectedStudyUID,
          viewportId,
        });
        assertExportIsCurrent(
          lifecycleGenerationRef,
          expectedGeneration,
          activeStudyUIDRef,
          expectedStudyUID
        );
        if (hydrated.length !== report.measurementGroupCount) {
          throw new Error(
            `Only ${hydrated.length}/${report.measurementGroupCount} SR measurements could be validated.`
          );
        }

        const safeTitle = sanitizeFileName(title) || 'report';
        const downloadBlob = await datasetToDicomPart10Blob(report.dataset);
        assertExportIsCurrent(
          lifecycleGenerationRef,
          expectedGeneration,
          activeStudyUIDRef,
          expectedStudyUID
        );
        const downloadFileName = `SR_${expectedStudyUID}_${safeTitle}.dcm`;

        const createdIds = registerLocalReport(
          {
            dataset: report.dataset,
            id: String(report.dataset.SeriesInstanceUID),
            label: String(report.dataset.SeriesDescription ?? '').trim() || title,
            sourceSeriesInstanceUID: report.sourceSeriesInstanceUIDs[0],
            reportImageIds,
            hydrated,
            measurementGroupCount: report.measurementGroupCount,
          },
          expectedGeneration,
          expectedStudyUID
        );
        try {
          assertExportIsCurrent(
            lifecycleGenerationRef,
            expectedGeneration,
            activeStudyUIDRef,
            expectedStudyUID
          );
          saveAs(downloadBlob, downloadFileName);
        } catch (error) {
          rollbackLocalReport(
            String(report.dataset.SeriesInstanceUID),
            hydrated
          );
          throw error;
        }
        nextSrSeriesNumberRef.current = Math.max(
          nextSrSeriesNumberRef.current,
          Number(report.dataset.SeriesNumber ?? 3000) + 1
        );
        return createdIds;
      })();

      exportInFlightRef.current = operation;
      try {
        return await operation;
      } finally {
        if (exportInFlightRef.current === operation) {
          exportInFlightRef.current = null;
        }
      }
    },
    [
      collectMeasurementSnapshot,
      mergedSeriesMap,
      registerLocalReport,
      rollbackLocalReport,
      refreshMeasurements,
      studyUID,
      trackedSeriesUID,
      viewportId,
    ]
  );

  return { exportSRAsDICOM };
}

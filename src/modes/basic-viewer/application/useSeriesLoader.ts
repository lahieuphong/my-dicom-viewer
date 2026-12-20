// Series-loading application state for the basic-viewer mode.
'use client';

import { useEffect, useState } from 'react';
import { registerImagePositions } from '@/extensions/cornerstone';
import { listStudyReports, type StudyReport } from '@/extensions/dicom-sr';
import {
  fetchSeries,
} from '@/extensions/static-dicom-data-source';
import type { Series } from '@/platform/core';
import { resolveDicomImageId, USE_STATIC_DICOMS } from '@/config/dicom';

export type VoiRange = { lower: number; upper: number };

export type SeriesMapEntry = {
  files: string[];      // imageIds for cornerstone (wadouri:... or wadors:...)
  /** SOP Instance UID of each image in `files`; '' when unknown. */
  sopInstanceUIDs?: string[];
  metadata: Series;
};

const isReportSeries = (series: Series) =>
  String(series.seriesModality ?? '').toUpperCase() === 'SR';

function instanceUrlPath(instance: unknown): string {
  if (typeof instance === 'string') return instance;
  const { url, filename } = (instance ?? {}) as { url?: string; filename?: string };
  return url ?? filename ?? '';
}

/** The SR files of a study, with the URLs they are fetched from. */
function listReportFiles(studyInstanceUID: string, allSeries: Series[]): StudyReport[] {
  return listStudyReports(
    studyInstanceUID,
    allSeries.filter(isReportSeries).map((series) => {
      const instances = (series as any).instances;
      return {
        seriesInstanceUID: series.seriesInstanceUID,
        seriesDescription: String(series.seriesDescription ?? ''),
        instances: (Array.isArray(instances) ? instances : []).flatMap((instance) => {
          const imageId = resolveDicomImageId(instanceUrlPath(instance), window.location.origin);
          if (!/^wadouri:https?:/i.test(imageId)) return [];
          const { sopInstanceUID, instanceNumber } = (instance ?? {}) as {
            sopInstanceUID?: string;
            instanceNumber?: number | null;
          };
          return [
            {
              sopInstanceUID: String(sopInstanceUID ?? ''),
              instanceNumber,
              url: imageId.slice('wadouri:'.length),
            },
          ];
        }),
      };
    })
  );
}

function getSeriesNumber(entry: SeriesMapEntry): number {
  const rawSeriesNumber = String(entry.metadata.seriesNumber ?? '').trim();
  if (!rawSeriesNumber) return Number.MAX_SAFE_INTEGER;

  const seriesNumber = Number(rawSeriesNumber);
  return Number.isFinite(seriesNumber) ? seriesNumber : Number.MAX_SAFE_INTEGER;
}

export function selectDefaultSeriesUID(
  seriesMap: Record<string, SeriesMapEntry>
): string {
  return Object.entries(seriesMap)
    .filter(([, entry]) => (
      entry.metadata.seriesModality?.toUpperCase() !== 'SR' &&
      entry.files.length > 0
    ))
    .sort(([uidA, entryA], [uidB, entryB]) => {
      const instanceCountDifference = entryB.files.length - entryA.files.length;
      if (instanceCountDifference !== 0) return instanceCountDifference;

      const seriesNumberDifference = getSeriesNumber(entryA) - getSeriesNumber(entryB);
      if (seriesNumberDifference !== 0) return seriesNumberDifference;

      return uidA.localeCompare(uidB);
    })[0]?.[0] ?? '';
}

export function useSeriesLoader(studyUID: string) {
  const [seriesMap, setSeriesMap] = useState<Record<string, SeriesMapEntry>>({});
  const [studyReports, setStudyReports] = useState<StudyReport[]>([]);
  const [selectedSeries, setSelectedSeries] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!studyUID) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setSeriesMap({});
    setStudyReports([]);
    setSelectedSeries('');

    const loadSeries = async () => {
      try {
        // 1) Fetch only the series for this study. The studies list stays lightweight.
        const allSeries = await fetchSeries(studyUID);
        // filter out SR from "image series"
        const imageSeries = allSeries.filter((series) => !isReportSeries(series));

        const map: Record<string, SeriesMapEntry> = {};

        if (USE_STATIC_DICOMS) {
          // Static mode: build imageIds from instance url fields returned by the series endpoint.
          for (const series of imageSeries) {
            const seriesInstanceUID = series.seriesInstanceUID;
            const insts = (series as any).instances ?? [];

            const resolvedImageIds: string[] = (Array.isArray(insts) ? insts : []).map((inst: any) => {
              const urlPath = instanceUrlPath(inst);
              const imageId = resolveDicomImageId(urlPath, window.location.origin);

              // DEV: cache-buster when running on localhost to avoid stale 304 responses during development.
              // This appends ?cacheBust=<ts> (or &cacheBust=...) only for local dev hosts.
              // IMPORTANT: do NOT enable this in production.
              const isLocalhost = typeof window !== 'undefined' && (
                window.location.hostname === 'localhost' ||
                window.location.hostname === '127.0.0.1' ||
                window.location.hostname === '::1'
              );

              if (isLocalhost && /^wadouri:https?:/i.test(imageId)) {
                try {
                  const assetUrl = new URL(imageId.slice('wadouri:'.length));
                  assetUrl.searchParams.set('cacheBust', String(Date.now()));
                  return `wadouri:${assetUrl.toString()}`;
                } catch {
                  return imageId;
                }
              }

              return imageId;
            });
            // Instance geometry from the data source lets Image Slice Sync
            // place slices of a stack whose files have not been loaded yet.
            registerImagePositions(
              resolvedImageIds.map((imageId, index) => [
                imageId,
                typeof insts[index] === 'object'
                  ? insts[index]?.imagePositionPatient
                  : undefined,
              ] as const)
            );
            // SR files in the study refer to images by SOP Instance UID.
            const images = resolvedImageIds
              .map((imageId, index) => ({
                imageId,
                sopInstanceUID: String(
                  (typeof insts[index] === 'object' && insts[index]?.sopInstanceUID) || ''
                ),
              }))
              .filter(({ imageId }) => Boolean(imageId));

            map[seriesInstanceUID] = {
              files: images.map(({ imageId }) => imageId),
              sopInstanceUIDs: images.map(({ sopInstanceUID }) => sopInstanceUID),
              metadata: series,
            };
          }
        } else {
          // Fallback for non-static mode removed — project uses static dicoms
          // Keep empty branch to avoid network calls
        }

        // SR is secondary content, so it is intentionally not inserted into
        // the primary image-series map. The SR runtime owns its report list and
        // hydrates annotations over the referenced source stack.

        if (!cancelled) {
          setSeriesMap(map);
          setStudyReports(listReportFiles(studyUID, allSeries));
          setSelectedSeries(selectDefaultSeriesUID(map));
        }
      } catch (error) {
        if (!cancelled) {
          setError(
            error instanceof Error
              ? error.message
              : 'Failed to load study series'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadSeries();

    return () => {
      cancelled = true;
    };
  }, [studyUID]);

  return {
    seriesMap,
    studyReports,
    selectedSeries,
    setSelectedSeries,
    loadingSeries: loading,
    seriesError: error,
  } as const;
}

// Every measurement of the basic-viewer mode's study.
'use client';

import { useCallback, useEffect, useSyncExternalStore, type RefObject } from 'react';
import { annotation as csAnnotation } from '@cornerstonejs/tools';

import type { AnnotationMeasurement, MeasurementListUpdate } from '@/platform/core';
import { isAnnotationRemovalTombstoned } from '@/lib/viewer/annotationHelpers';
import { createMeasurementListFingerprint } from '@/lib/viewer/measurementFingerprint';

import type { BasicViewerMeasurementList } from '../runtime';
import { mergeMeasurementSnapshot, type SeriesFilesMap } from './measurementSnapshot';

const NO_MEASUREMENTS: AnnotationMeasurement[] = [];
const subscribeToNothing = () => () => {};
const getNoMeasurements = () => NO_MEASUREMENTS;

/**
 * The study's measurements, held by the runtime's measurement service and
 * read through its measurement list (empty until the runtime exists).
 *
 * handleMeasurementsChange merges the snapshots useMeasurements sends (see
 * mergeMeasurementSnapshot); a snapshot that changes nothing writes nothing,
 * so nothing rerenders. updateMeasurements writes a list or a function of the
 * current one. The list empties when the study changes.
 * useMeasurementSelection clears a selection that left the list.
 */
export function useMeasurementList({
  measurementList,
  studyUID,
  seriesMapRef,
}: {
  measurementList: BasicViewerMeasurementList | null;
  studyUID: string;
  seriesMapRef: RefObject<SeriesFilesMap>;
}) {
  const allMeasurements = useSyncExternalStore(
    measurementList?.subscribe ?? subscribeToNothing,
    measurementList?.getSnapshot ?? getNoMeasurements,
    getNoMeasurements
  );

  const updateMeasurements = useCallback(
    (update: MeasurementListUpdate) => {
      measurementList?.update(update);
    },
    [measurementList]
  );

  const handleMeasurementsChange = useCallback(
    (current: AnnotationMeasurement[]) => {
      measurementList?.update((previous) => {
        const getAnnotation = (csAnnotation.state as any)?.getAnnotation;
        const next = mergeMeasurementSnapshot(previous, current, {
          seriesMap: seriesMapRef.current || {},
          isRemoved: isAnnotationRemovalTombstoned,
          getAnnotation:
            typeof getAnnotation === 'function'
              ? (annotationUID) =>
                  getAnnotation.call(csAnnotation.state, annotationUID)
              : undefined,
        });
        return createMeasurementListFingerprint(previous) ===
          createMeasurementListFingerprint(next)
          ? previous
          : next;
      });
    },
    [measurementList, seriesMapRef]
  );

  useEffect(() => {
    measurementList?.update(NO_MEASUREMENTS);
  }, [measurementList, studyUID]);

  return { allMeasurements, updateMeasurements, handleMeasurementsChange };
}

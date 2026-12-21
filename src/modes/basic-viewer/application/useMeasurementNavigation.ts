// Measurement navigation in the basic-viewer mode: the `measurement.jumpTo`
// command and opening or closing an SR.
'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from 'react';

import { VIEWPORT_ID } from '@/constants/viewport';
import {
  cornerstoneMeasurementAnnotations,
  findStackViewport,
  type AnnotationMeasurement,
  type CornerstoneCommandSchema,
} from '@/extensions/cornerstone';
import { createLatestWinsQueue } from '@/lib/utils/asyncQueues';
import { navigateToMeasurement } from '@/lib/viewer/measurementNavigation';
import type { CommandManager, MeasurementService } from '@/platform/core';

import type { PendingSeriesNavigation } from './useSelectedSeriesLoading';
import type { SeriesMapEntry } from './useSeriesLoader';

/** A request to show a measurement: the input of `measurement.jumpTo`. */
export type MeasurementJump = { annotationUID: string };

type MeasurementNavigationArgs = {
  /** The viewer's commands; null until the viewer's runtime exists. */
  commands: CommandManager<CornerstoneCommandSchema> | null;
  viewportEl: HTMLDivElement | null;
  seriesMapRef: RefObject<Record<string, SeriesMapEntry>>;
  /** The runtime's measurement service; null until the runtime exists. */
  measurements: MeasurementService<AnnotationMeasurement['data']> | null;
  selectedSeries: string;
  setSelectedSeries: Dispatch<SetStateAction<string>>;
  pendingSeriesNavigationRef: MutableRefObject<PendingSeriesNavigation | null>;
  selectedMeasurementUIDRef: RefObject<string | null>;
  commitSelectedMeasurementUID: (uid: string | null) => void;
  setCurrentFrame: (frame: number) => void;
  setActiveSrId: (id: string | null) => void;
  renderViewport: (viewportId?: string) => void;
  /** Runs before each jump, e.g. to move focus out of the viewport. */
  beforeJump?: () => void;
};

/**
 * Registers `measurement.jumpTo` on the viewer's commands: it shows the
 * measurement with that annotation UID and selects it (navigateToMeasurement
 * describes how). Jumps run one at a time and only the latest waiting one is
 * kept, so rapid clicks stay deterministic without dropping the last one;
 * the command resolves once no jump is left. Each jump reads the viewer's
 * state as it is when the jump starts, and the measurement from the
 * runtime's measurement service.
 *
 * selectStructuredReport opens an SR at its first measurement through the
 * same queue, or closes the open SR; either stops the running jump at its
 * next step and forgets the one waiting to run, which would otherwise open
 * its SR again after a close.
 */
export function useMeasurementNavigation(args: MeasurementNavigationArgs) {
  const latestRef = useRef(args);
  useLayoutEffect(() => {
    latestRef.current = args;
  });

  const [navigation] = useState(() => {
    let latestJump = 0;

    const jump = async ({ annotationUID }: MeasurementJump) => {
      const viewer = latestRef.current;
      viewer.beforeJump?.();
      const measurement = viewer.measurements?.get(annotationUID);
      if (!measurement) return;

      const jumpId = ++latestJump;
      await navigateToMeasurement(measurement, {
        primaryViewportId: VIEWPORT_ID,
        primaryElement: viewer.viewportEl,
        getViewport: findStackViewport,
        getSeriesImageIds: (seriesUID) =>
          latestRef.current.seriesMapRef.current?.[seriesUID]?.files ?? [],
        annotations: cornerstoneMeasurementAnnotations,
        isCurrent: () => jumpId === latestJump,
        viewer: {
          showSeries(seriesUID, reportSeriesUID) {
            const latest = latestRef.current;
            if (latest.selectedSeries !== seriesUID) latest.setSelectedSeries(seriesUID);
            latest.setActiveSrId(reportSeriesUID);
          },
          setActiveReport: (reportSeriesUID) =>
            latestRef.current.setActiveSrId(reportSeriesUID),
          selectMeasurement(uid) {
            const latest = latestRef.current;
            if (latest.selectedMeasurementUIDRef.current !== uid) {
              latest.commitSelectedMeasurementUID(uid);
            }
          },
          setPendingNavigation(pending) {
            latestRef.current.pendingSeriesNavigationRef.current = pending;
          },
          setCurrentFrame: (frame) => latestRef.current.setCurrentFrame(frame),
          renderViewport: (viewportId) => latestRef.current.renderViewport(viewportId),
        },
      });
    };

    const queue = createLatestWinsQueue<MeasurementJump>({
      run: jump,
      shouldSkip: (request) =>
        !request?.annotationUID ||
        cornerstoneMeasurementAnnotations.isRemoved(request.annotationUID),
    });

    return {
      queue,
      stopJumps() {
        latestJump += 1;
        queue.dropPending(() => true);
      },
    };
  });

  const { commands } = args;
  useEffect(() => {
    if (!commands) return;
    return commands.register('measurement.jumpTo', ({ annotationUID }) =>
      navigation.queue.enqueue({ annotationUID })
    );
  }, [commands, navigation]);

  const selectStructuredReport = useCallback(
    async (srId: string | null) => {
      navigation.stopJumps();
      const viewer = latestRef.current;
      if (!srId) {
        viewer.pendingSeriesNavigationRef.current = null;
        viewer.setActiveSrId(null);
        const selectedUID = viewer.selectedMeasurementUIDRef.current;
        const selected = selectedUID
          ? viewer.measurements?.get(selectedUID)
          : undefined;
        if (selected?.metadata?.reportSeriesUID) {
          viewer.commitSelectedMeasurementUID(null);
        }
        viewer.renderViewport(VIEWPORT_ID);
        return;
      }

      const first = viewer.measurements
        ?.getAll()
        .find((measurement) => measurement.metadata?.reportSeriesUID === srId);
      if (!first) return;
      viewer.setActiveSrId(srId);
      await navigation.queue.enqueue({ annotationUID: first.annotationUID });
    },
    [navigation]
  );

  return { jumpQueue: navigation.queue, selectStructuredReport };
}

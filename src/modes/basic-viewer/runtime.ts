'use client';

import { VIEWPORT_ID } from '@/constants/viewport';
import {
  InMemoryMeasurementService,
  MeasurementList,
  createViewerRuntime,
  type AnnotationMeasurement,
} from '@/platform/core';
import {
  createCornerstoneCommandManager,
  createStackViewportService,
  registerViewportCommands,
  stackSopClassHandler,
  type CornerstoneCommandSchema,
} from '@/extensions/cornerstone';
import { staticDicomDataSource } from '@/extensions/static-dicom-data-source';

type MeasurementData = AnnotationMeasurement['data'];

const MEASUREMENT_LIST = 'measurementList';

/**
 * Static OHIF-style composition for the basic viewer: one runtime per
 * mounted viewer (useBasicViewerRuntime). Its viewport service owns every
 * pane of the grid; its commands run the toolbar's view actions and the
 * scrollbars on any pane. The primary pane's final render does not wait for
 * the other panes'. The mode's hooks register the commands that act on its
 * state: `tool.activate` (useViewerToolMode), the `cine.*` commands
 * (useViewerCine) and `measurement.jumpTo` (useMeasurementNavigation).
 *
 * Its measurement service holds the study's measurements; the measurement
 * list (getMeasurementList) is how the mode reads and writes them.
 */
export function createBasicViewerRuntime(viewerId: string) {
  const measurements = new InMemoryMeasurementService<MeasurementData>();
  const runtime = createViewerRuntime<
    CornerstoneCommandSchema,
    HTMLDivElement,
    MeasurementData
  >({
    viewerId,
    commandManager: createCornerstoneCommandManager(),
    viewportService: createStackViewportService({ renderAlone: [VIEWPORT_ID] }),
    measurementService: measurements,
  });

  registerViewportCommands(runtime.commands, { viewportService: runtime.viewport });
  runtime.displaySets.registerSopClassHandler(stackSopClassHandler);
  runtime.registerService('dataSource', staticDicomDataSource);
  // Registered after the measurement service, so it is disposed before it.
  runtime.registerService(MEASUREMENT_LIST, new MeasurementList(measurements));

  return runtime;
}

export type BasicViewerRuntime = ReturnType<typeof createBasicViewerRuntime>;
export type BasicViewerMeasurementList = MeasurementList<MeasurementData>;

/** The runtime's measurement list; null without a runtime or after it is disposed. */
export function getMeasurementList(
  runtime: BasicViewerRuntime | null
): BasicViewerMeasurementList | null {
  return runtime?.getService<BasicViewerMeasurementList>(MEASUREMENT_LIST) ?? null;
}

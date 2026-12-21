'use client';

import { VIEWPORT_ID } from '@/constants/viewport';
import {
  InMemoryMeasurementService,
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

/**
 * Static OHIF-style composition for the basic viewer: one runtime per
 * mounted viewer (useBasicViewerRuntime). Its viewport service owns every
 * pane of the grid; its commands run the toolbar's view actions and the
 * scrollbars on any pane. The primary pane's final render does not wait for
 * the other panes'. The mode's hooks register the commands that act on its
 * state: `tool.activate` (useViewerToolMode), the `cine.*` commands
 * (useViewerCine) and `measurement.jumpTo` (useMeasurementNavigation).
 */
export function createBasicViewerRuntime(viewerId: string) {
  const runtime = createViewerRuntime<
    CornerstoneCommandSchema,
    HTMLDivElement,
    AnnotationMeasurement['data']
  >({
    viewerId,
    commandManager: createCornerstoneCommandManager(),
    viewportService: createStackViewportService({ renderAlone: [VIEWPORT_ID] }),
    measurementService: new InMemoryMeasurementService(),
  });

  registerViewportCommands(runtime.commands, { viewportService: runtime.viewport });
  runtime.displaySets.registerSopClassHandler(stackSopClassHandler);
  runtime.registerService('dataSource', staticDicomDataSource);

  return runtime;
}

export type BasicViewerRuntime = ReturnType<typeof createBasicViewerRuntime>;

'use client';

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
 * mounted viewer (useBasicViewerRuntime). Its commands run the toolbar's
 * view actions and the scrollbars on any pane; its viewport service owns the
 * grid's secondary panes. The primary pane's lifecycle stays in
 * useRenderingEngine.
 */
export function createBasicViewerRuntime(viewerId: string) {
  const runtime = createViewerRuntime<
    CornerstoneCommandSchema,
    HTMLDivElement,
    AnnotationMeasurement['data']
  >({
    viewerId,
    commandManager: createCornerstoneCommandManager(),
    viewportService: createStackViewportService(),
    measurementService: new InMemoryMeasurementService(),
  });

  registerViewportCommands(runtime.commands, { viewportService: runtime.viewport });
  runtime.displaySets.registerSopClassHandler(stackSopClassHandler);
  runtime.registerService('dataSource', staticDicomDataSource);

  return runtime;
}

export type BasicViewerRuntime = ReturnType<typeof createBasicViewerRuntime>;

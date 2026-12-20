'use client';

import {
  InMemoryMeasurementService,
  createViewerRuntime,
  type AnnotationMeasurement,
} from '@/platform/core';
import {
  createCornerstoneCommandManager,
  registerViewportCommands,
  stackSopClassHandler,
  type CornerstoneCommandSchema,
} from '@/extensions/cornerstone';
import { staticDicomDataSource } from '@/extensions/static-dicom-data-source';

/**
 * Static OHIF-style composition for the basic viewer: one runtime per
 * mounted viewer (useBasicViewerRuntime). Its commands run the toolbar's
 * view actions on any pane; the Cornerstone lifecycle stays in the hooks.
 */
export function createBasicViewerRuntime(viewerId: string) {
  const runtime = createViewerRuntime<
    CornerstoneCommandSchema,
    HTMLDivElement,
    AnnotationMeasurement['data']
  >({
    viewerId,
    commandManager: createCornerstoneCommandManager(),
    measurementService: new InMemoryMeasurementService(),
  });

  registerViewportCommands(runtime.commands);
  runtime.displaySets.registerSopClassHandler(stackSopClassHandler);
  runtime.registerService('dataSource', staticDicomDataSource);

  return runtime;
}

export type BasicViewerRuntime = ReturnType<typeof createBasicViewerRuntime>;

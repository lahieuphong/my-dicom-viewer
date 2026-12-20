export { default as DicomViewport } from '@/components/Viewer/Viewport/DicomViewport';
export { default as ViewportLoadingOverlay } from '@/components/Viewer/Viewport/ViewportLoadingOverlay';
export { default as ViewportOverlay } from '@/components/Viewer/Viewport/ViewportOverlay';
export type { ViewportLoadingOverlayProps } from '@/components/Viewer/Viewport/ViewportLoadingOverlay';

export {
  default as useRenderingEngine,
  useRenderingEngine as useStackRenderingEngine,
} from '@/hooks/useRenderingEngine';
export type { AttachedStack } from '@/hooks/useRenderingEngine';
export {
  default as useImageReadiness,
  useImageReadiness as useViewportImageReadiness,
} from '@/hooks/useImageReadiness';
export { useViewportAutoFitOnResize } from '@/hooks/useViewportAutoFitOnResize';
export { useStackVoiPersistence } from '@/hooks/useStackVoiPersistence';

export { createStackViewportService } from './createStackViewportService';
export { StackViewportError, StackViewportService } from './stackViewportService';
export type {
  StackViewportFailure,
  StackViewportSnapshot,
} from './stackViewportService';
export { useViewportSnapshot } from './useViewportSnapshot';

export { registerImagePositions } from '@/lib/cornerstone/imageSliceSync';
export { createDisplaySetFromSeries } from '@/lib/viewer/displaySet';
export type { DisplaySet } from '@/lib/viewer/displaySet';

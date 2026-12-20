'use client';

import type { StackViewport } from '@cornerstonejs/core';

import { measureImageFill } from '@/lib/viewer/imageFill';
import {
  clearViewportCameraUserModified,
  isViewportCameraUserModified,
} from '@/lib/viewer/viewportCameraInteraction';

/**
 * Toolbar view actions for one stack viewport. The primary pane and every
 * secondary pane in a split layout share these, so a viewport behaves the
 * same whichever pane is active. Callers own any extra state (UI toggle
 * state) and handle a viewport that is mounting or unmounting.
 */

/**
 * Dispatched on a viewport's element once Reset View has run. State kept
 * beside a pane (a persisted VOI, the invert toggle) listens for it, so every
 * caller resets a pane the same way.
 */
export const VIEW_RESET_EVENT = 'viewer:view-reset';

/**
 * Dispatched on a viewport's element when Invert changed it. Cornerstone has
 * no event for invert, and the toolbar shows the state of whichever pane is
 * active, so it reads the viewport again on this event.
 */
export const VIEW_INVERT_EVENT = 'viewer:view-invert';

/**
 * The default camera: no rotation or flip, image fitted and centred. Does not
 * render. A new stack needs this too: setStack resets flips, invert and VOI,
 * but a stack in the same orientation keeps the previous camera rotation.
 */
export function resetViewportCamera(viewport: StackViewport) {
  // resetCamera also resets rotation on the GPU path. Cornerstone's CPU
  // fallback does not, so normalise it through the public presentation API.
  const presentation = viewport.getViewPresentation();
  viewport.setViewPresentation({ ...presentation, rotation: 0 });

  viewport.resetCamera({
    resetPan: true,
    resetZoom: true,
    resetToCenter: true,
  });

  // Keep Cornerstone's public flip state in sync in the CPU fallback too.
  viewport.setCamera({ flipHorizontal: false, flipVertical: false });
}

/**
 * OHIF Reset View: restore the current image's default VOI/display
 * properties, then fit the camera without rotation or flip.
 */
export function resetViewportView(viewport: StackViewport) {
  viewport.resetProperties();
  resetViewportCamera(viewport);

  // A reset view is fitted again, so later grid changes may refit it.
  clearViewportCameraUserModified(viewport.element as HTMLElement | null);
  viewport.render();
  viewport.element?.dispatchEvent(new CustomEvent(VIEW_RESET_EVENT));
}

/**
 * Fits the camera to the viewport's cell (zoom, pan, centre) but keeps the
 * rotation and flips, the way Cornerstone's own resize does. resetCamera
 * alone also resets rotation and flips on the GPU path, so automatic fits
 * (layout changes, new-stack settling) used to undo an orientation the user
 * had just chosen. Only Reset View returns the orientation to default.
 *
 * resetCamera fits the unrotated image, and rotating keeps the zoom, so a
 * non-square image turned 90 degrees would overflow its cell (or fill less of
 * it). The zoom is then scaled so the rotated image fills the cell as much as
 * the unrotated one did.
 */
export function fitViewportKeepingOrientation(viewport: StackViewport) {
  const rotation = viewport.getRotation?.() ?? 0;
  const { flipHorizontal = false, flipVertical = false } = viewport.getCamera();
  viewport.resetCamera({ resetPan: true, resetZoom: true, resetToCenter: true });
  if (flipHorizontal || flipVertical) {
    viewport.setCamera({ flipHorizontal, flipVertical });
  }
  if (!rotation) return;

  const fittedFill = measureImageFill(viewport);
  viewport.setViewPresentation({ rotation });
  const rotatedFill = measureImageFill(viewport);
  const { parallelScale } = viewport.getCamera();
  if (
    fittedFill &&
    rotatedFill &&
    parallelScale &&
    Math.abs(rotatedFill / fittedFill - 1) > 0.001
  ) {
    // The image's size on the canvas is inversely proportional to it.
    viewport.setCamera({ parallelScale: (parallelScale * rotatedFill) / fittedFill });
  }
}

/**
 * Turns the image 90 degrees clockwise. A fitted view is fitted again, as a
 * layout change would: rotating keeps the zoom, so a non-square image would
 * otherwise overflow its pane. A deliberate pan/zoom is kept.
 */
export function rotateViewportClockwise(viewport: StackViewport) {
  const presentation = viewport.getViewPresentation();
  viewport.setViewPresentation({
    ...presentation,
    rotation: ((presentation.rotation ?? 0) + 90) % 360,
  });
  if (!isViewportCameraUserModified(viewport.element as HTMLElement | null)) {
    fitViewportKeepingOrientation(viewport);
  }
  viewport.render();
}

export function toggleViewportFlipHorizontal(viewport: StackViewport) {
  const isFlipped = viewport.getCamera().flipHorizontal ?? false;
  // Only mutate the flip flag. Passing the previous full camera here can
  // overwrite the geometry that Cornerstone creates for the flip.
  viewport.setCamera({ flipHorizontal: !isFlipped });
  viewport.render();
}

export function readViewportInvert(viewport: StackViewport) {
  return Boolean(viewport.getProperties()?.invert);
}

/**
 * Toggles invert from the live viewport value, so rapid clicks never act on
 * stale UI state, and returns the value the rendering path accepted.
 */
export function toggleViewportInvert(viewport: StackViewport) {
  viewport.setProperties({ invert: !readViewportInvert(viewport) });
  viewport.render();
  viewport.element?.dispatchEvent(new CustomEvent(VIEW_INVERT_EVENT));
  return readViewportInvert(viewport);
}

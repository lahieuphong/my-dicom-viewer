// Rendering a viewport of an engine that may be gone; framework-free.

import { getEnabledElementByViewportId } from '@cornerstonejs/core';

type RenderableEngine = {
  hasBeenDestroyed?: boolean;
  renderViewport?: (viewportId: string) => void;
};

/**
 * Asks the engine to render one viewport on its next frame, unless the engine
 * is missing or destroyed (Cornerstone's hasBeenDestroyed). Errors, such as a
 * viewport that left the engine, are ignored: the caller only nudges a render.
 */
export function renderViewportIfAlive(
  engine: RenderableEngine | null | undefined,
  viewportId: string
): void {
  try {
    if (!engine || engine.hasBeenDestroyed) return;
    engine.renderViewport?.(viewportId);
  } catch {}
}

/**
 * Asks the engine that shows a viewport to render it on its next frame; does
 * nothing for a viewport no engine shows.
 */
export function renderViewportById(viewportId: string): void {
  let engine: RenderableEngine | undefined;
  try {
    engine = getEnabledElementByViewportId(viewportId)?.renderingEngine;
  } catch {}
  renderViewportIfAlive(engine, viewportId);
}

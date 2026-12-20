'use client';

// Showing a stack in a pane, shared by the primary and secondary panes.

import type { StackViewport } from '@cornerstonejs/core';

import { renderViewportUntilReady } from '@/lib/viewer/renderUntilReady';
import { attachStack, type AttachStackOutcome } from '@/lib/viewer/stackAttach';

export type PaneStackResult = {
  outcome: AttachStackOutcome;
  /** Whether Cornerstone reported drawing an image of the stack. */
  rendered: boolean;
};

/**
 * Sets the stack on the pane's viewport (attachStack), then renders until
 * Cornerstone reports drawing one of its images: callers change the camera
 * after setStack, and resetCamera does not schedule a render. `renderPhase`
 * wraps the render, so panes can order it. Null once isCancelled holds.
 */
export async function showPaneStack({
  viewport,
  viewportId,
  imageIds,
  index,
  keepCurrentImage = false,
  isCancelled,
  renderPhase = (render) => render(),
}: {
  viewport: StackViewport;
  viewportId: string;
  imageIds: string[];
  index: number;
  keepCurrentImage?: boolean;
  isCancelled: () => boolean;
  renderPhase?: (render: () => Promise<boolean>) => Promise<boolean>;
}): Promise<PaneStackResult | null> {
  const outcome = await attachStack(viewport, imageIds, {
    index,
    keepCurrentImage,
    isCancelled,
  });
  if (isCancelled()) return null;
  if (outcome === 'failed') return { outcome, rendered: false };

  const rendered = await renderPhase(() =>
    renderViewportUntilReady({
      viewport,
      viewportId,
      element: viewport.element as HTMLDivElement,
      expectedImageIds: new Set(imageIds),
      isCancelled,
    })
  );
  if (isCancelled()) return null;
  return { outcome, rendered };
}

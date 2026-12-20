// Setting a stack on a pane's viewport, shared by the primary and secondary panes.

import type { StackViewport } from '@cornerstonejs/core';

import { areImageStacksEqual } from '@/lib/cornerstone/helpers';
import { ATTEMPTS_ENGINE } from '@/lib/viewer/constants';
import { resizeEngineIfNeeded } from '@/lib/viewer/fitViewport';
import { resetViewportCamera } from '@/lib/viewer/viewportActions';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type AttachStackOutcome = 'kept' | 'set' | 'failed';

/**
 * Sets `imageIds` on the viewport at `index`, in the default orientation
 * (like Reset View; setStack itself only resets flips, invert and VOI).
 * Resolves 'kept' when the viewport already shows that stack and keeps its
 * image and view: always with keepCurrentImage, else only when it already
 * shows `index`. A failed setStack is retried; 'failed' after the last
 * attempt or once isCancelled holds.
 */
export async function attachStack(
  viewport: StackViewport,
  imageIds: string[],
  {
    index,
    keepCurrentImage = false,
    isCancelled = () => false,
  }: {
    index: number;
    keepCurrentImage?: boolean;
    isCancelled?: () => boolean;
  }
): Promise<AttachStackOutcome> {
  try {
    const currentIds = viewport.getImageIds?.();
    if (
      Array.isArray(currentIds) &&
      currentIds.length > 0 &&
      areImageStacksEqual(currentIds, imageIds)
    ) {
      // Setting the same stack again would move the user back to `index`
      // and reset the view.
      if (keepCurrentImage) return 'kept';
      if (viewport.getCurrentImageIdIndex?.() === index) return 'kept';
    }
  } catch {}

  for (let attempt = 0; attempt < ATTEMPTS_ENGINE && !isCancelled(); attempt++) {
    try {
      // setStack fits the camera to the canvas it finds, so the canvas must
      // match its element first.
      try { resizeEngineIfNeeded(viewport.getRenderingEngine?.()); } catch {}
      await viewport.setStack(imageIds, index);
      try { resetViewportCamera(viewport); } catch {}
      return 'set';
    } catch {
      await sleep(120 * (attempt + 1));
    }
  }
  return 'failed';
}

'use client';

import { utilities as coreUtilities, type StackViewport } from '@cornerstonejs/core';

/**
 * The image a one-based frame number names in a stack of `imageCount`
 * images, as a zero-based index clamped to the stack. Null for a stack of
 * fewer than two images, which has nowhere to move.
 */
export function imageIndexForFrame(imageCount: number, frameOneBased: number): number | null {
  if (imageCount <= 1) return null;
  const imageIndex = Math.round(Number(frameOneBased) || 1) - 1;
  return Math.min(imageCount - 1, Math.max(0, imageIndex));
}

/**
 * Moves a stack viewport to the image at `imageIndex`, the way every pane's
 * scrollbar does; resolves with whether it moved. Cornerstone's jumpToSlice
 * debounces loading while the scrollbar is dragged; setImageIdIndex is the
 * fallback when it throws.
 */
export async function showViewportImage(
  viewport: Pick<StackViewport, 'element' | 'setImageIdIndex'>,
  imageIndex: number
): Promise<boolean> {
  try {
    await coreUtilities.jumpToSlice(viewport.element, { imageIndex, debounceLoading: true });
    return true;
  } catch {
    try {
      await viewport.setImageIdIndex(imageIndex);
      return true;
    } catch {
      return false;
    }
  }
}

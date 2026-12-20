// How much of its pane a stack viewport's image fills.

import type { StackViewport } from '@cornerstonejs/core';

type Point = readonly [number, number];

/**
 * The fill of an image whose corners land at `corners` on a canvas of
 * width x height CSS pixels: its bounding box's larger share of the canvas
 * (1 when it touches two opposite edges, above 1 when it overflows). Null
 * for an empty canvas or no corners.
 */
export function canvasFillRatio(
  corners: readonly Point[],
  width: number,
  height: number
): number | null {
  if (!corners.length || !(width > 0) || !(height > 0)) return null;
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return Math.max(
    (Math.max(...xs) - Math.min(...xs)) / width,
    (Math.max(...ys) - Math.min(...ys)) / height
  );
}

/**
 * The current image's fill of the viewport's element (see canvasFillRatio),
 * from the outer edges of its corner pixels. Null when the viewport has no
 * image data to measure.
 */
export function measureImageFill(viewport: StackViewport): number | null {
  try {
    const data = viewport.getImageData?.();
    const [columns, rows] = data?.dimensions ?? [];
    const indexToWorld = data?.imageData?.indexToWorld;
    if (!columns || !rows || typeof indexToWorld !== 'function') return null;
    const corners = [
      [-0.5, -0.5],
      [columns - 0.5, -0.5],
      [-0.5, rows - 0.5],
      [columns - 0.5, rows - 0.5],
    ].map(([i, j]) => {
      const [x, y, z] = indexToWorld.call(data!.imageData, [i, j, 0]);
      return viewport.worldToCanvas([x, y, z]) as unknown as Point;
    });
    const element = viewport.element as HTMLElement;
    return canvasFillRatio(corners, element.clientWidth, element.clientHeight);
  } catch {
    return null;
  }
}

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canvasFillRatio } from '../../src/lib/viewer/imageFill.ts';

const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];

test('the fill is the larger share of the canvas the image box takes', () => {
  // A wide image fitted to the width of a 1100 x 891 canvas.
  assert.equal(canvasFillRatio(box(0, 195, 1000, 695), 1100, 891), 1000 / 1100);
  // The same image turned 90 degrees overflows the canvas height.
  assert.equal(canvasFillRatio(box(300, -55, 800, 945), 1100, 891), 1000 / 891);
  // Corners in any order, e.g. after a rotation.
  assert.equal(canvasFillRatio([[10, 0], [0, 10], [20, 10], [10, 20]], 40, 40), 0.5);
});

test('an empty canvas or no corners has no fill', () => {
  assert.equal(canvasFillRatio([], 100, 100), null);
  assert.equal(canvasFillRatio(box(0, 0, 10, 10), 0, 100), null);
});

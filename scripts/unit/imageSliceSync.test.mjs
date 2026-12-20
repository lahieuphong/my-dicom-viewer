import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findClosestImageIndex } from '../../src/lib/cornerstone/imageSliceSync/closestImage.ts';
import {
  createCrossFrameRegistry,
  stackIdentity,
} from '../../src/lib/cornerstone/imageSliceSync/crossFrameRegistry.ts';
import {
  getRegisteredImagePosition,
  registerImagePositions,
} from '../../src/lib/cornerstone/imageSliceSync/imagePositions.ts';

// An axial stack 2.5 mm apart along z.
const axial = [0, 1, 2, 3, 4].map((index) => [10, -20, index * 2.5]);

test('the closest slice is the one nearest to the point in patient space', () => {
  assert.equal(findClosestImageIndex(axial, [10, -20, 0]), 0);
  assert.equal(findClosestImageIndex(axial, [10, -20, 6.1]), 2);
  assert.equal(findClosestImageIndex(axial, [10, -20, 6.4]), 3);
  assert.equal(findClosestImageIndex(axial, [40, 90, 9.9]), 4, 'an in-plane offset does not change the nearest slice');
  assert.equal(findClosestImageIndex(axial, [10, -20, -100]), 0, 'a point past the stack picks its end');
});

test('slices without a position are skipped and a tie keeps the first slice', () => {
  assert.equal(findClosestImageIndex([null, axial[1], undefined, axial[3]], [10, -20, 5]), 1, 'midway between two slices');
  assert.equal(findClosestImageIndex([axial[0], [10, -20]], [10, -20, 0.1]), 0, 'a 2D position is not a position');
  assert.equal(findClosestImageIndex([null, undefined], [0, 0, 0]), -1);
  assert.equal(findClosestImageIndex([], [0, 0, 0]), -1);
});

test('typed-array positions, as gl-matrix returns them, work too', () => {
  const positions = axial.map((position) => Float32Array.from(position));
  assert.equal(findClosestImageIndex(positions, Float32Array.of(10, -20, 7.4)), 3);
});

test('only finite three-component positions are registered', () => {
  registerImagePositions([
    ['image:a', [1, 2, 3]],
    ['image:b', ['4', '5.5', '-6']],
    ['image:c', [1, 2]],
    ['image:d', [1, Number.NaN, 3]],
    ['image:e', undefined],
    ['', [7, 8, 9]],
  ]);
  assert.deepEqual(getRegisteredImagePosition('image:a'), [1, 2, 3]);
  assert.deepEqual(getRegisteredImagePosition('image:b'), [4, 5.5, -6], 'DICOM strings become numbers');
  for (const imageId of ['image:c', 'image:d', 'image:e', '', 'image:unknown']) {
    assert.equal(getRegisteredImagePosition(imageId), null, JSON.stringify(imageId));
  }
});

test('panes in different frames keep the offset between the slices they showed first', () => {
  const registry = createCrossFrameRegistry();
  const stackA = stackIdentity(['a1', 'a2', 'a3']);
  const stackB = stackIdentity(['b1', 'b2']);
  const paneA = (position, stack = stackA) => ({ key: 'engine:A', stack, position });
  const paneB = (position, stack = stackB) => ({ key: 'engine:B', stack, position });

  // The first request pairs the shown slices: B is 100 mm above and 5 mm right of A.
  assert.deepEqual(registry.offset(paneA([0, 0, 10]), paneB([5, 0, 110])), [5, 0, 100]);
  // Later positions do not change it, and the other direction is its inverse.
  assert.deepEqual(registry.offset(paneA([0, 0, 40]), paneB([5, 0, 110])), [5, 0, 100]);
  assert.deepEqual(registry.offset(paneB([5, 0, 140]), paneA([0, 0, 40])), [-5, -0, -100]);

  // Another stack in pane B pairs the slices shown then.
  const otherStack = stackIdentity(['c1', 'c2']);
  assert.deepEqual(registry.offset(paneA([0, 0, 40]), paneB([0, 0, 0], otherStack)), [0, 0, -40]);

  // Without a position nothing is registered; clear drops every pair.
  registry.clear();
  assert.equal(registry.offset(paneA(null), paneB([0, 0, 0])), null);
  assert.equal(registry.offset(paneA([0, 0, 1]), paneB([0, 0, Number.NaN])), null);
  assert.deepEqual(registry.offset(paneA([0, 0, 1]), paneB([0, 0, 3])), [0, 0, 2]);
});

test('the stack identity changes with the series a pane shows', () => {
  assert.equal(stackIdentity(['x', 'y', 'z']), stackIdentity(['x', 'other', 'z']));
  assert.notEqual(stackIdentity(['x', 'y', 'z']), stackIdentity(['x', 'y']));
  assert.notEqual(stackIdentity(['x', 'y']), stackIdentity(['w', 'y']));
  assert.equal(stackIdentity([]), '0::');
});

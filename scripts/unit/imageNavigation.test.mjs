import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { utilities } from '@cornerstonejs/core';

import {
  imageIndexForFrame,
  showViewportImage,
} from '../../src/lib/viewer/imageNavigation.ts';

const stubbedJumpToSlice = utilities.jumpToSlice;
afterEach(() => {
  utilities.jumpToSlice = stubbedJumpToSlice;
});

function fakeViewport({ setImageIdIndexFails = false } = {}) {
  const viewport = {
    element: { id: 'pane' },
    shown: null,
    async setImageIdIndex(index) {
      if (setImageIdIndexFails) throw new Error('not loaded');
      viewport.shown = index;
    },
  };
  return viewport;
}

test('a frame number names an image of the stack, clamped to it', () => {
  assert.equal(imageIndexForFrame(10, 1), 0);
  assert.equal(imageIndexForFrame(10, 10), 9);
  assert.equal(imageIndexForFrame(10, 4.6), 4, 'rounded');
  assert.equal(imageIndexForFrame(10, 99), 9);
  assert.equal(imageIndexForFrame(10, -3), 0);
  assert.equal(imageIndexForFrame(10, Number.NaN), 0);
  assert.equal(imageIndexForFrame(1, 1), null, 'a single image cannot move');
  assert.equal(imageIndexForFrame(0, 1), null);
});

test('the viewport moves through jumpToSlice', async () => {
  const calls = [];
  utilities.jumpToSlice = async (element, options) => {
    calls.push([element.id, options]);
  };
  const viewport = fakeViewport();
  assert.equal(await showViewportImage(viewport, 3), true);
  assert.deepEqual(calls, [['pane', { imageIndex: 3, debounceLoading: true }]]);
  assert.equal(viewport.shown, null, 'no fallback');
});

test('setImageIdIndex moves the viewport when jumpToSlice throws', async () => {
  const viewport = fakeViewport();
  assert.equal(await showViewportImage(viewport, 2), true);
  assert.equal(viewport.shown, 2);
});

test('a viewport that cannot move reports it', async () => {
  assert.equal(await showViewportImage(fakeViewport({ setImageIdIndexFails: true }), 2), false);
});

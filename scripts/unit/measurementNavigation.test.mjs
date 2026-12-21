import assert from 'node:assert/strict';
import { test } from 'node:test';

import { navigateToMeasurement } from '../../src/lib/viewer/measurementNavigation.ts';

const SERIES = Array.from({ length: 6 }, (_, index) => `wadouri:https://pacs/series-a/${index}.dcm`);
const OTHER_SERIES = Array.from({ length: 4 }, (_, index) => `wadouri:https://pacs/series-b/${index}.dcm`);

// A stack viewport whose image moves the way setImageIdIndex moves it: the
// current index changes before the image has loaded. `onMove` runs while
// the move is awaited.
function fakeViewport(id, imageIds, { index = 0, onMove } = {}) {
  const viewport = {
    element: `${id}-element`,
    index,
    moves: [],
    getImageIds: () => imageIds,
    getCurrentImageIdIndex: () => viewport.index,
    async setImageIdIndex(imageIndex) {
      viewport.moves.push(imageIndex);
      viewport.index = imageIndex;
      await onMove?.();
    },
  };
  return viewport;
}

// Records every viewer change and Cornerstone call in order.
function fakeNavigation({
  viewports = {},
  registered = ['m1'],
  attachable = true,
  removed = new Set(),
  isCurrent = () => true,
} = {}) {
  const calls = [];
  const known = new Set(registered);
  return {
    calls,
    removed,
    context: {
      primaryViewportId: 'primary',
      primaryElement: 'primary-element',
      getViewport: (id) => viewports[id] ?? null,
      getSeriesImageIds: (seriesUID) =>
        ({ 'series-a': SERIES, 'series-b': OTHER_SERIES })[seriesUID] ?? [],
      isCurrent: () => isCurrent(),
      annotations: {
        find: (uid) => (known.has(uid) ? { metadata: {} } : null),
        waitFor: async (uid) => (known.has(uid) ? { metadata: {} } : null),
        attach: async (_annotation, element) => {
          calls.push(['attach', element]);
          return attachable;
        },
        select: (uid) => calls.push(['select', uid]),
        isRemoved: (uid) => removed.has(uid),
        cancelInteraction: (element) => calls.push(['cancelInteraction', element]),
        render: (element) => calls.push(['renderAnnotations', element]),
      },
      viewer: {
        showSeries: (seriesUID, report) => calls.push(['showSeries', seriesUID, report]),
        setActiveReport: (report) => calls.push(['setActiveReport', report]),
        selectMeasurement: (uid) => calls.push(['selectMeasurement', uid]),
        setPendingNavigation: (pending) => calls.push(['pending', pending]),
        setCurrentFrame: (frame) => calls.push(['frame', frame]),
        renderViewport: (id) => calls.push(['renderViewport', id]),
      },
    },
  };
}

function measurement(metadata, annotationUID = 'm1') {
  return { annotationUID, metadata: { seriesUID: 'series-a', viewportId: 'primary', ...metadata } };
}

test('a measurement of the shown series moves the primary pane to its image and selects it', async () => {
  const primary = fakeViewport('primary', SERIES, { index: 1 });
  const { calls, context } = fakeNavigation({ viewports: { primary } });

  await navigateToMeasurement(measurement({ frameIndex: 4 }), context);

  assert.deepEqual(primary.moves, [4]);
  assert.deepEqual(calls, [
    ['cancelInteraction', 'primary-element'],
    ['attach', 'primary-element'],
    ['select', 'm1'],
    ['showSeries', 'series-a', null],
    ['selectMeasurement', 'm1'],
    ['pending', null],
    ['frame', 5],
    ['renderViewport', 'primary'],
  ]);
});

test('a measurement on the image already shown does not move the pane', async () => {
  const primary = fakeViewport('primary', SERIES, { index: 2 });
  const { calls, context } = fakeNavigation({ viewports: { primary } });

  await navigateToMeasurement(measurement({ frameIndex: 2 }), context);

  assert.deepEqual(primary.moves, []);
  assert.deepEqual(calls.at(-2), ['frame', 3]);
});

test('a measurement drawn in another pane that shows its series is shown there', async () => {
  const primary = fakeViewport('primary', SERIES, { index: 0 });
  const paneB = fakeViewport('pane-b', SERIES, { index: 0 });
  const { calls, context } = fakeNavigation({ viewports: { primary, 'pane-b': paneB } });

  await navigateToMeasurement(
    measurement({ frameIndex: 3, viewportId: 'pane-b', reportSeriesUID: 'sr-1' }),
    context
  );

  assert.deepEqual(paneB.moves, [3]);
  assert.deepEqual(primary.moves, []);
  assert.deepEqual(calls, [
    ['cancelInteraction', 'primary-element'],
    ['cancelInteraction', 'pane-b-element'],
    ['attach', 'pane-b-element'],
    ['select', 'm1'],
    ['setActiveReport', 'sr-1'],
    ['selectMeasurement', 'm1'],
    ['renderAnnotations', 'pane-b-element'],
    ['renderViewport', 'pane-b'],
  ]);
});

test('a pane that no longer shows the series falls back to the primary pane', async () => {
  const primary = fakeViewport('primary', SERIES, { index: 0 });
  const paneB = fakeViewport('pane-b', OTHER_SERIES, { index: 0 });
  const { calls, context } = fakeNavigation({ viewports: { primary, 'pane-b': paneB } });

  await navigateToMeasurement(measurement({ frameIndex: 3, viewportId: 'pane-b' }), context);

  assert.deepEqual(paneB.moves, []);
  assert.deepEqual(primary.moves, [3]);
  assert.deepEqual(calls.at(-1), ['renderViewport', 'primary']);
});

test('a measurement of another series opens that series at its image', async () => {
  const primary = fakeViewport('primary', OTHER_SERIES, { index: 2 });
  const { calls, context } = fakeNavigation({ viewports: { primary } });

  await navigateToMeasurement(measurement({ frameIndex: 4, reportSeriesUID: 'sr-1' }), context);

  // The pane opens the series at the pending image; nothing moves it here.
  assert.deepEqual(primary.moves, []);
  assert.deepEqual(calls, [
    ['cancelInteraction', 'primary-element'],
    ['pending', { seriesUID: 'series-a', imageIndex: 4 }],
    ['showSeries', 'series-a', 'sr-1'],
    ['attach', 'primary-element'],
    ['select', 'm1'],
    ['selectMeasurement', 'm1'],
    ['frame', 5],
    ['renderViewport', 'primary'],
  ]);
});

test('an annotation that cannot be attached still shows its image, unselected', async () => {
  const primary = fakeViewport('primary', SERIES, { index: 0 });
  const { calls, context } = fakeNavigation({ viewports: { primary }, attachable: false });

  await navigateToMeasurement(measurement({ frameIndex: 1 }), context);

  assert.deepEqual(primary.moves, [1]);
  assert.equal(calls.some(([name]) => name === 'select'), false);
  assert.deepEqual(calls.at(-2), ['frame', 2]);
});

test('a newer navigation stops this one while its image loads', async () => {
  let current = true;
  const primary = fakeViewport('primary', SERIES, {
    index: 0,
    onMove: () => {
      current = false;
    },
  });
  const { calls, context } = fakeNavigation({
    viewports: { primary },
    isCurrent: () => current,
  });

  await navigateToMeasurement(measurement({ frameIndex: 3 }), context);

  assert.deepEqual(primary.moves, [3]);
  assert.deepEqual(calls, [['cancelInteraction', 'primary-element']]);
});

test('a measurement removed while its image loads is not selected', async () => {
  const removed = new Set();
  const primary = fakeViewport('primary', SERIES, {
    index: 0,
    onMove: () => {
      removed.add('m1');
    },
  });
  const { calls, context } = fakeNavigation({ viewports: { primary }, removed });

  await navigateToMeasurement(measurement({ frameIndex: 3 }), context);

  assert.deepEqual(calls, [['cancelInteraction', 'primary-element']]);
});

test('a removed measurement, or one whose series has no images, is left alone', async () => {
  const primary = fakeViewport('primary', SERIES);
  const removedNavigation = fakeNavigation({ viewports: { primary }, removed: new Set(['m1']) });
  await navigateToMeasurement(measurement({ frameIndex: 3 }), removedNavigation.context);
  assert.deepEqual(removedNavigation.calls, []);

  const emptyNavigation = fakeNavigation({ viewports: { primary } });
  await navigateToMeasurement(
    measurement({ frameIndex: 3, seriesUID: 'series-without-images' }),
    emptyNavigation.context
  );
  assert.deepEqual(emptyNavigation.calls, [['cancelInteraction', 'primary-element']]);
  assert.deepEqual(primary.moves, []);
});

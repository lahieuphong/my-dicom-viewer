import assert from 'node:assert/strict';
import { test } from 'node:test';

import { attachStack } from '../../src/lib/viewer/stackAttach.ts';

const image = (file) => `wadouri:http://viewer.test/dicoms/s1/${file}.dcm`;
const stack = [image('1'), image('2'), image('3')];

// A stack viewport that records setStack calls; `failures` setStack calls
// throw before one succeeds.
function fakeViewport({ imageIds = [], index = 0, failures = 0 } = {}) {
  const calls = [];
  let remainingFailures = failures;
  return {
    calls,
    getImageIds: () => imageIds,
    getCurrentImageIdIndex: () => index,
    getRenderingEngine: () => undefined,
    async setStack(ids, at) {
      calls.push(at);
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error('decode failed');
      }
      imageIds = ids;
      index = at;
    },
  };
}

test('a new stack is set at the requested image', async () => {
  const viewport = fakeViewport();
  assert.equal(await attachStack(viewport, stack, { index: 2 }), 'set');
  assert.deepEqual(viewport.calls, [2]);
});

test('the shown stack is kept on its image, or set again to move it', async () => {
  const shown = () => fakeViewport({ imageIds: [...stack], index: 1 });

  const kept = shown();
  assert.equal(await attachStack(kept, stack, { index: 0, keepCurrentImage: true }), 'kept');
  assert.equal(await attachStack(kept, stack, { index: 1 }), 'kept');
  assert.deepEqual(kept.calls, []);

  const moved = shown();
  assert.equal(await attachStack(moved, stack, { index: 0 }), 'set');
  assert.deepEqual(moved.calls, [0]);
});

test('a failed setStack is retried, and a cancelled attach stops', async () => {
  const flaky = fakeViewport({ failures: 1 });
  assert.equal(await attachStack(flaky, stack, { index: 0 }), 'set');
  assert.deepEqual(flaky.calls, [0, 0]);

  const broken = fakeViewport({ failures: 99 });
  assert.equal(await attachStack(broken, stack, { index: 0 }), 'failed');

  const cancelled = fakeViewport();
  assert.equal(
    await attachStack(cancelled, stack, { index: 0, isCancelled: () => true }),
    'failed'
  );
  assert.deepEqual(cancelled.calls, []);
});

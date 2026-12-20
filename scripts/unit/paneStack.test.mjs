import assert from 'node:assert/strict';
import { test } from 'node:test';

import { showPaneStack } from '../../src/lib/viewer/paneStack.ts';

const stack = ['1', '2', '3'].map((file) => `wadouri:http://viewer.test/dicoms/s1/${file}.dcm`);

// A stack viewport that records setStack calls; `failures` setStack calls
// throw first. `onSetStack` runs inside setStack, e.g. to cancel meanwhile.
function fakeViewport({ failures = 0, onSetStack = () => {} } = {}) {
  const calls = [];
  let remainingFailures = failures;
  return {
    calls,
    element: {},
    getImageIds: () => [],
    getCurrentImageIdIndex: () => 0,
    getRenderingEngine: () => undefined,
    async setStack(ids, at) {
      calls.push(at);
      onSetStack();
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error('decode failed');
      }
    },
  };
}

// Records the render phase instead of rendering: Cornerstone does not run here.
function renderPhaseReturning(rendered) {
  const phases = [];
  return {
    phases,
    renderPhase: async (render) => {
      phases.push(typeof render);
      return rendered;
    },
  };
}

test('a stack is set at the image asked for, then rendered', async () => {
  const viewport = fakeViewport();
  const { phases, renderPhase } = renderPhaseReturning(true);
  const shown = await showPaneStack({
    viewport, viewportId: 'pane', imageIds: stack, index: 2, isCancelled: () => false, renderPhase,
  });
  assert.deepEqual(shown, { outcome: 'set', rendered: true });
  assert.deepEqual(viewport.calls, [2]);
  assert.deepEqual(phases, ['function'], 'the render phase wraps one render');

  const undrawn = renderPhaseReturning(false);
  assert.deepEqual(
    await showPaneStack({
      viewport: fakeViewport(), viewportId: 'pane', imageIds: stack, index: 0,
      isCancelled: () => false, renderPhase: undrawn.renderPhase,
    }),
    { outcome: 'set', rendered: false }
  );
});

test('a stack that cannot be set is not rendered', async () => {
  const { phases, renderPhase } = renderPhaseReturning(true);
  const shown = await showPaneStack({
    viewport: fakeViewport({ failures: 99 }), viewportId: 'pane', imageIds: stack, index: 0,
    isCancelled: () => false, renderPhase,
  });
  assert.deepEqual(shown, { outcome: 'failed', rendered: false });
  assert.deepEqual(phases, []);
});

test('a cancelled load resolves null and does not render', async () => {
  let cancelled = false;
  const viewport = fakeViewport({ onSetStack: () => { cancelled = true; } });
  const { phases, renderPhase } = renderPhaseReturning(true);
  const shown = await showPaneStack({
    viewport, viewportId: 'pane', imageIds: stack, index: 0, isCancelled: () => cancelled, renderPhase,
  });
  assert.equal(shown, null, 'cancelled while setStack ran');
  assert.deepEqual(phases, []);

  let cancelledWhileRendering = false;
  const shownAfterRender = await showPaneStack({
    viewport: fakeViewport(), viewportId: 'pane', imageIds: stack, index: 0,
    isCancelled: () => cancelledWhileRendering,
    renderPhase: async () => {
      cancelledWhileRendering = true;
      return true;
    },
  });
  assert.equal(shownAfterRender, null, 'cancelled while rendering');
});

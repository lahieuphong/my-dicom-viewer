import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  StackViewportError,
  StackViewportService,
} from '../../src/extensions/cornerstone/viewport/stackViewportService.ts';

const STACK_NEW_IMAGE = 'CORNERSTONE_STACK_NEW_IMAGE';
const stack = (count) => Array.from({ length: count }, (_, index) => `wadouri:img-${index}`);
const displaySet = (id, count = 3) => ({
  displaySetInstanceUID: id,
  imageIds: stack(count),
  initialImageIdIndex: 0,
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// Stand-ins for Cornerstone: `log` records enable/disable, a viewport keeps
// the image it shows, and showStack renders through the service's render
// phase the way showPaneStack does.
function setup(overrides = {}, options = {}) {
  const log = [];
  const viewports = new Map();
  const dependencies = {
    initialize: async () => {},
    enable: (viewportId, element) => {
      const viewport = {
        element,
        imageIndex: 0,
        getCurrentImageIdIndex: () => viewport.imageIndex,
      };
      viewports.set(viewportId, viewport);
      log.push(`enable ${viewportId}`);
      return { viewport, disable: () => log.push(`disable ${viewportId}`) };
    },
    showStack: async ({ viewport, index, isCancelled, renderPhase }) => {
      viewport.imageIndex = index;
      const rendered = await renderPhase(async () => true);
      return isCancelled() ? null : { outcome: 'set', rendered };
    },
    showImage: async (viewport, imageIndex) => {
      viewport.imageIndex = imageIndex;
      return true;
    },
    ...overrides,
  };
  const service = new StackViewportService(dependencies, options);
  const events = [];
  service.subscribe((event) => events.push(event));
  return { service, log, viewports, events };
}

// An element that counts the listeners on it.
function trackedElement() {
  const element = new EventTarget();
  element.listeners = 0;
  const add = element.addEventListener.bind(element);
  const remove = element.removeEventListener.bind(element);
  element.addEventListener = (...args) => {
    element.listeners += 1;
    add(...args);
  };
  element.removeEventListener = (...args) => {
    element.listeners -= 1;
    remove(...args);
  };
  return element;
}

async function mountedPane(context, viewportId = 'pane-b') {
  const element = trackedElement();
  await context.service.mount({ viewportId, mountTarget: element });
  return element;
}

test('a mounted pane is ready on its element, then shows its display set', async () => {
  const context = setup();
  const { service, events, log } = context;
  const element = await mountedPane(context);

  assert.deepEqual(log, ['enable pane-b']);
  assert.deepEqual(
    events.map((event) => event.snapshot.status),
    ['mounting', 'ready'],
    'one change per status'
  );
  assert.equal(service.getSnapshot('pane-b').mountTarget, element);

  const shown = displaySet('series-1', 4);
  const loading = service.setDisplaySet('pane-b', shown, { imageIndex: 2 });
  assert.equal(service.getSnapshot('pane-b').status, 'loading');
  await loading;

  const snapshot = service.getSnapshot('pane-b');
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.displaySet, shown);
  assert.equal(snapshot.imageCount, 4);
  assert.equal(snapshot.imageIndex, 2, 'starts at the requested image');
  assert.equal(snapshot.error, undefined);
});

test('a pane says why it shows no image', async () => {
  const cases = [
    { reason: 'empty', count: 0, showStack: undefined },
    { reason: 'load', count: 3, showStack: async () => ({ outcome: 'failed', rendered: false }) },
    { reason: 'render', count: 3, showStack: async () => ({ outcome: 'set', rendered: false }) },
    {
      reason: 'load',
      count: 3,
      showStack: async () => {
        throw new Error('decode failed');
      },
    },
  ];
  for (const { reason, count, showStack } of cases) {
    const context = setup(showStack ? { showStack } : {});
    await mountedPane(context);
    await context.service.setDisplaySet('pane-b', displaySet('series-1', count));

    const snapshot = context.service.getSnapshot('pane-b');
    assert.equal(snapshot.status, 'error', reason);
    assert.ok(snapshot.error instanceof StackViewportError);
    assert.equal(snapshot.error.reason, reason);
  }
});

test('a pane that cannot be enabled reports a mount error and no element', async () => {
  for (const overrides of [
    { initialize: async () => Promise.reject(new Error('no WebGL')) },
    {
      enable: () => {
        throw new Error('no WebGL');
      },
    },
  ]) {
    const context = setup(overrides);
    await mountedPane(context);
    const snapshot = context.service.getSnapshot('pane-b');
    assert.equal(snapshot.status, 'error');
    assert.equal(snapshot.error.reason, 'mount');
    assert.equal(snapshot.error.cause.message, 'no WebGL');
    assert.equal(snapshot.mountTarget, undefined);
  }
});

test('a newer display set replaces a load still in progress', async () => {
  const firstLoad = deferred();
  const context = setup({
    showStack: async ({ viewport, imageIds, index, isCancelled }) => {
      if (imageIds.length === 3) await firstLoad.promise;
      viewport.imageIndex = index;
      return isCancelled() ? null : { outcome: 'set', rendered: true };
    },
  });
  const { service } = context;
  await mountedPane(context);

  const first = service.setDisplaySet('pane-b', displaySet('series-1', 3));
  const second = service.setDisplaySet('pane-b', displaySet('series-2', 5));
  firstLoad.resolve();
  await Promise.all([first, second]);

  const snapshot = service.getSnapshot('pane-b');
  assert.equal(snapshot.status, 'ready');
  assert.equal(snapshot.displaySet.displaySetInstanceUID, 'series-2');
  assert.equal(snapshot.imageCount, 5);
});

test('unmounting disables the viewport and drops what was still loading', async () => {
  const started = deferred();
  const load = deferred();
  let cancelled = null;
  const context = setup({
    showStack: async ({ isCancelled }) => {
      started.resolve();
      await load.promise;
      cancelled = isCancelled();
      return cancelled ? null : { outcome: 'set', rendered: true };
    },
  });
  const { service, events, log } = context;
  const element = await mountedPane(context);

  const loading = service.setDisplaySet('pane-b', displaySet('series-1'));
  await started.promise;
  service.unmount('pane-b');
  load.resolve();
  await loading;
  element.dispatchEvent(new CustomEvent(STACK_NEW_IMAGE, { detail: { imageIdIndex: 1 } }));

  assert.deepEqual(log, ['enable pane-b', 'disable pane-b']);
  assert.equal(cancelled, true, 'the load in progress is cancelled');
  assert.equal(element.listeners, 0, 'stops following the element');
  assert.equal(service.getSnapshot('pane-b'), undefined);
  assert.deepEqual(events.at(-1), { type: 'removed', viewportId: 'pane-b' });
  assert.equal(
    events.filter((event) => event.type === 'changed' && event.snapshot.status === 'ready').length,
    1,
    'only the mount reported ready'
  );
});

test('a pane unmounted before Cornerstone is ready is never enabled', async () => {
  const ready = deferred();
  const context = setup({ initialize: () => ready.promise });
  const { service, log } = context;

  // React mounts, unmounts and mounts again in development.
  const first = service.mount({ viewportId: 'pane-b', mountTarget: new EventTarget() });
  service.unmount('pane-b');
  const element = new EventTarget();
  const second = service.mount({ viewportId: 'pane-b', mountTarget: element });
  ready.resolve();
  await Promise.all([first, second]);

  assert.deepEqual(log, ['enable pane-b']);
  assert.equal(service.getSnapshot('pane-b').mountTarget, element);
});

test('mounting an id again replaces the pane mounted under it', async () => {
  const context = setup();
  await mountedPane(context);
  const element = await mountedPane(context);
  assert.deepEqual(context.log, ['enable pane-b', 'disable pane-b', 'enable pane-b']);
  assert.equal(context.service.getSnapshot('pane-b').mountTarget, element);
});

test('the snapshot follows the image Cornerstone shows', async () => {
  const context = setup();
  const { service, viewports } = context;
  const element = await mountedPane(context);
  await service.setDisplaySet('pane-b', displaySet('series-1', 5));

  element.dispatchEvent(new CustomEvent(STACK_NEW_IMAGE, { detail: { imageIdIndex: 3 } }));
  assert.equal(service.getSnapshot('pane-b').imageIndex, 3);

  viewports.get('pane-b').imageIndex = 1;
  element.dispatchEvent(new CustomEvent(STACK_NEW_IMAGE, { detail: {} }));
  assert.equal(service.getSnapshot('pane-b').imageIndex, 1, 'reads the viewport without an index');
});

test('setImageIndex moves a ready pane within its display set', async () => {
  let moves = true;
  const context = setup({
    showImage: async (viewport, imageIndex) => {
      if (moves) viewport.imageIndex = imageIndex;
      return moves;
    },
  });
  const { service } = context;
  await mountedPane(context);
  assert.equal(await service.setImageIndex('pane-b', 0), false, 'no display set yet');
  assert.equal(await service.setImageIndex('pane-x', 0), false, 'not mounted');

  await service.setDisplaySet('pane-b', displaySet('series-1', 3));
  assert.equal(await service.setImageIndex('pane-b', 2), true);
  assert.equal(service.getSnapshot('pane-b').imageIndex, 2);

  for (const imageIndex of [3, -1, 1.5]) {
    assert.equal(await service.setImageIndex('pane-b', imageIndex), false, `index ${imageIndex}`);
  }

  moves = false;
  const moving = service.setImageIndex('pane-b', 0);
  assert.equal(service.getSnapshot('pane-b').imageIndex, 0, 'the snapshot moves first');
  assert.equal(await moving, false);
  assert.equal(service.getSnapshot('pane-b').imageIndex, 2, 'and back when the viewport did not');
});

test('panes render one at a time but load independently', async () => {
  const firstRender = deferred();
  const order = [];
  const context = setup({
    showStack: async ({ viewportId, renderPhase }) => {
      order.push(`load ${viewportId}`);
      const rendered = await renderPhase(async () => {
        order.push(`render ${viewportId}`);
        if (viewportId === 'pane-b') await firstRender.promise;
        order.push(`rendered ${viewportId}`);
        return true;
      });
      return { outcome: 'set', rendered };
    },
  });
  await mountedPane(context, 'pane-b');
  await mountedPane(context, 'pane-c');

  const b = context.service.setDisplaySet('pane-b', displaySet('series-1'));
  const c = context.service.setDisplaySet('pane-c', displaySet('series-2'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(order, ['load pane-b', 'load pane-c', 'render pane-b']);

  firstRender.resolve();
  await Promise.all([b, c]);
  assert.deepEqual(order.slice(3), ['rendered pane-b', 'render pane-c', 'rendered pane-c']);
});

test('a pane in renderAlone does not wait for the other panes to render', async () => {
  const firstRender = deferred();
  const order = [];
  const context = setup(
    {
      showStack: async ({ viewportId, renderPhase = (render) => render() }) => {
        const rendered = await renderPhase(async () => {
          order.push(`render ${viewportId}`);
          if (viewportId === 'pane-b') await firstRender.promise;
          order.push(`rendered ${viewportId}`);
          return true;
        });
        return { outcome: 'set', rendered };
      },
    },
    { renderAlone: ['primary'] }
  );
  await mountedPane(context, 'pane-b');
  await mountedPane(context, 'primary');

  const b = context.service.setDisplaySet('pane-b', displaySet('series-1'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await context.service.setDisplaySet('primary', displaySet('series-2'));
  assert.deepEqual(order, ['render pane-b', 'render primary', 'rendered primary']);

  firstRender.resolve();
  await b;
});

test('preservePresentation keeps the image of a pane given the same display set', async () => {
  const calls = [];
  const context = setup({
    showStack: async ({ viewport, index, keepCurrentImage }) => {
      calls.push({ index, keepCurrentImage });
      if (!keepCurrentImage) viewport.imageIndex = index;
      return { outcome: keepCurrentImage ? 'kept' : 'set', rendered: true };
    },
  });
  const { service } = context;
  const element = await mountedPane(context);

  await service.setDisplaySet('pane-b', displaySet('series-1', 5), {
    imageIndex: 1,
    preservePresentation: true,
  });
  context.viewports.get('pane-b').imageIndex = 3;
  element.dispatchEvent(new CustomEvent(STACK_NEW_IMAGE, { detail: { imageIdIndex: 3 } }));

  // The same series with more images, and a pending image that no longer applies.
  await service.setDisplaySet('pane-b', displaySet('series-1', 6), {
    imageIndex: 0,
    preservePresentation: true,
  });
  assert.equal(service.getSnapshot('pane-b').imageIndex, 3);

  // Another series opens at the requested image.
  await service.setDisplaySet('pane-b', displaySet('series-2', 4), {
    imageIndex: 2,
    preservePresentation: true,
  });
  assert.equal(service.getSnapshot('pane-b').imageIndex, 2);

  // Without the option, the same series starts over.
  await service.setDisplaySet('pane-b', displaySet('series-2', 4), { imageIndex: 0 });

  assert.deepEqual(calls, [
    { index: 1, keepCurrentImage: false },
    { index: 3, keepCurrentImage: true },
    { index: 2, keepCurrentImage: false },
    { index: 0, keepCurrentImage: false },
  ]);
});

test('a pane whose stack is set moves even if its first render did not finish', async () => {
  let rendered = false;
  const load = deferred();
  const context = setup({
    showStack: async ({ viewport, index, isCancelled }) => {
      await load.promise;
      viewport.imageIndex = index;
      return isCancelled() ? null : { outcome: 'set', rendered };
    },
  });
  const { service } = context;
  await mountedPane(context);

  const loading = service.setDisplaySet('pane-b', displaySet('series-1', 3));
  assert.equal(await service.setImageIndex('pane-b', 1), false, 'not while it loads');
  load.resolve();
  await loading;
  assert.equal(service.getSnapshot('pane-b').error.reason, 'render');
  assert.equal(await service.setImageIndex('pane-b', 2), true);
  assert.equal(service.getSnapshot('pane-b').imageIndex, 2);

  rendered = true;
  await service.setDisplaySet('pane-b', displaySet('series-2', 3), { imageIndex: 0 });
  await service.setDisplaySet('pane-b', displaySet('series-3', 0));
  assert.equal(service.getSnapshot('pane-b').error.reason, 'empty');
  assert.equal(await service.setImageIndex('pane-b', 0), false, 'nor after another failure');
});

test('disposing unmounts every pane and refuses new ones', async () => {
  const context = setup();
  const { service, log, events } = context;
  await mountedPane(context, 'pane-b');
  await mountedPane(context, 'pane-c');

  service.dispose();
  assert.deepEqual(log.slice(2).sort(), ['disable pane-b', 'disable pane-c']);
  assert.deepEqual(
    events.filter((event) => event.type === 'removed').map((event) => event.viewportId).sort(),
    ['pane-b', 'pane-c']
  );
  await assert.rejects(
    service.mount({ viewportId: 'pane-b', mountTarget: new EventTarget() }),
    /disposed/
  );
  service.unmount('pane-b');
  assert.equal(typeof service.subscribe(() => {}), 'function');
});

test('a listener that throws does not stop the others', async () => {
  const context = setup();
  const seen = [];
  context.service.subscribe(() => {
    throw new Error('listener bug');
  });
  context.service.subscribe((event) => seen.push(event.type));
  const consoleError = console.error;
  console.error = () => {};
  try {
    await mountedPane(context);
  } finally {
    console.error = consoleError;
  }
  assert.deepEqual(seen, ['changed', 'changed']);
  assert.equal(context.service.getSnapshot('pane-b').status, 'ready');
});

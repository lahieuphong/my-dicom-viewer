import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  quarterTurns,
  registerViewportCommands,
} from '../../src/extensions/cornerstone/commands/viewportCommands.ts';
import { VIEW_INVERT_EVENT, VIEW_RESET_EVENT } from '../../src/lib/viewer/viewportActions.ts';
import { CommandManager } from '../../src/platform/core/services/command-manager.ts';

// A stack viewport that records the presentation the view actions set. Its
// camera counts as user-modified, so Rotate keeps the zoom and needs no fit.
function fakeViewport() {
  const element = new EventTarget();
  element.dataset = { viewerCameraModified: 'true' };
  const viewport = {
    element,
    rotation: 0,
    flipHorizontal: false,
    invert: false,
    renders: 0,
    resets: 0,
    getViewPresentation: () => ({ rotation: viewport.rotation }),
    setViewPresentation: ({ rotation }) => {
      viewport.rotation = rotation;
    },
    getCamera: () => ({ flipHorizontal: viewport.flipHorizontal }),
    setCamera: ({ flipHorizontal }) => {
      if (flipHorizontal !== undefined) viewport.flipHorizontal = flipHorizontal;
    },
    resetCamera: () => {},
    getProperties: () => ({ invert: viewport.invert }),
    setProperties: ({ invert }) => {
      if (invert !== undefined) viewport.invert = invert;
    },
    resetProperties: () => {
      viewport.resets += 1;
      viewport.invert = false;
    },
    render: () => {
      viewport.renders += 1;
    },
    imageIndex: 0,
    getImageIds: () => ['a', 'b', 'c'],
    // jumpToSlice is not stubbed here, so image moves take this fallback.
    setImageIdIndex: async (index) => {
      viewport.imageIndex = index;
    },
  };
  return viewport;
}

function setup() {
  const viewports = { primary: fakeViewport(), secondary: fakeViewport() };
  const commands = new CommandManager();
  const unregister = registerViewportCommands(commands, {
    getViewport: (id) => viewports[id] ?? null,
  });
  return { commands, viewports, unregister };
}

test('view commands act on the pane they name', async () => {
  const { commands, viewports } = setup();

  await commands.execute('viewport.rotate', { viewportId: 'secondary', degrees: 90 });
  await commands.execute('viewport.flipHorizontal', { viewportId: 'secondary' });
  assert.equal(viewports.secondary.rotation, 90);
  assert.equal(viewports.secondary.flipHorizontal, true);
  assert.equal(viewports.primary.rotation, 0, 'the other pane is untouched');
  assert.equal(viewports.primary.flipHorizontal, false);

  await commands.execute('viewport.rotate', { viewportId: 'primary', degrees: -90 });
  assert.equal(viewports.primary.rotation, 270);
});

test('Reset View restores the pane and tells what listens on its element', async () => {
  const { commands, viewports } = setup();
  const { secondary } = viewports;
  await commands.execute('viewport.rotate', { viewportId: 'secondary', degrees: 180 });
  await commands.execute('viewport.flipHorizontal', { viewportId: 'secondary' });
  await commands.execute('viewport.toggleInvert', { viewportId: 'secondary' });
  let resetEvents = 0;
  secondary.element.addEventListener(VIEW_RESET_EVENT, () => {
    resetEvents += 1;
  });

  await commands.execute('viewport.reset', { viewportId: 'secondary' });
  assert.deepEqual(
    {
      rotation: secondary.rotation,
      flipped: secondary.flipHorizontal,
      inverted: secondary.invert,
      resets: secondary.resets,
    },
    { rotation: 0, flipped: false, inverted: false, resets: 1 }
  );
  assert.equal(resetEvents, 1);
  assert.equal(secondary.element.dataset.viewerCameraModified, undefined, 'a reset view is fitted again');
});

test('Invert toggles the pane it names and tells the toolbar', async () => {
  const { commands, viewports } = setup();
  let invertEvents = 0;
  viewports.secondary.element.addEventListener(VIEW_INVERT_EVENT, () => {
    invertEvents += 1;
  });

  assert.equal(await commands.execute('viewport.toggleInvert', { viewportId: 'secondary' }), true);
  assert.equal(viewports.secondary.invert, true);
  assert.equal(viewports.primary.invert, false, 'the other pane is untouched');
  assert.equal(invertEvents, 1);

  assert.equal(await commands.execute('viewport.toggleInvert', { viewportId: 'secondary' }), false);
  assert.equal(invertEvents, 2);
});

test('setImageIndex moves the pane it names within its stack', async () => {
  const { commands, viewports } = setup();
  assert.equal(await commands.execute('viewport.setImageIndex', { viewportId: 'secondary', imageIndex: 2 }), true);
  assert.equal(viewports.secondary.imageIndex, 2);
  assert.equal(viewports.primary.imageIndex, 0, 'the other pane is untouched');
  for (const imageIndex of [3, -1, 1.5]) {
    assert.equal(
      await commands.execute('viewport.setImageIndex', { viewportId: 'secondary', imageIndex }),
      false,
      `index ${imageIndex}`
    );
  }
  assert.equal(viewports.secondary.imageIndex, 2);
});

test('setImageIndex moves a pane the viewport service owns through the service', async () => {
  const viewports = { primary: fakeViewport(), secondary: fakeViewport() };
  const moves = [];
  const viewportService = {
    getSnapshot: (id) => (id === 'secondary' ? { viewportId: id } : undefined),
    setImageIndex: async (id, imageIndex) => {
      moves.push([id, imageIndex]);
      return imageIndex < 2;
    },
  };
  const commands = new CommandManager();
  registerViewportCommands(commands, {
    getViewport: (id) => viewports[id] ?? null,
    viewportService,
  });

  assert.equal(await commands.execute('viewport.setImageIndex', { viewportId: 'secondary', imageIndex: 1 }), true);
  assert.equal(await commands.execute('viewport.setImageIndex', { viewportId: 'secondary', imageIndex: 2 }), false);
  assert.equal(await commands.execute('viewport.setImageIndex', { viewportId: 'secondary', imageIndex: -1 }), false);
  assert.deepEqual(moves, [['secondary', 1], ['secondary', 2]], 'the service decides, except for invalid indexes');
  assert.equal(viewports.secondary.imageIndex, 0, 'the owned pane is not moved behind the service');

  assert.equal(await commands.execute('viewport.setImageIndex', { viewportId: 'primary', imageIndex: 2 }), true);
  assert.equal(viewports.primary.imageIndex, 2, 'a pane the service does not own moves directly');
});

test('a pane without a viewport ignores view commands', async () => {
  const { commands } = setup();
  await commands.execute('viewport.reset', { viewportId: 'empty' });
  await commands.execute('viewport.rotate', { viewportId: 'empty', degrees: 90 });
  assert.equal(await commands.execute('viewport.toggleInvert', { viewportId: 'empty' }), false);
  assert.equal(await commands.execute('viewport.setImageIndex', { viewportId: 'empty', imageIndex: 0 }), false);
});

test('a rotation must be whole quarter turns', async () => {
  assert.deepEqual([0, 90, 180, 270, 360, -90, 450].map(quarterTurns), [0, 1, 2, 3, 0, 3, 1]);
  const { commands, viewports } = setup();
  await assert.rejects(
    commands.execute('viewport.rotate', { viewportId: 'primary', degrees: 45 }),
    /multiple of 90/
  );
  assert.equal(viewports.primary.rotation, 0);
});

test('unregistering removes the view commands', () => {
  const { commands, unregister } = setup();
  unregister();
  for (const name of [
    'viewport.rotate',
    'viewport.flipHorizontal',
    'viewport.toggleInvert',
    'viewport.reset',
    'viewport.setImageIndex',
  ]) {
    assert.equal(commands.has(name), false, name);
  }
});

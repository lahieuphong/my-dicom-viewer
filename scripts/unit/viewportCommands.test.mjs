import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  quarterTurns,
  registerViewportCommands,
} from '../../src/extensions/cornerstone/commands/viewportCommands.ts';
import { VIEW_RESET_EVENT } from '../../src/lib/viewer/viewportActions.ts';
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
    resetProperties: () => {
      viewport.resets += 1;
    },
    render: () => {
      viewport.renders += 1;
    },
  };
  return viewport;
}

function setup() {
  const viewports = { primary: fakeViewport(), secondary: fakeViewport() };
  const commands = new CommandManager();
  const unregister = registerViewportCommands(commands, (id) => viewports[id] ?? null);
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
  let resetEvents = 0;
  secondary.element.addEventListener(VIEW_RESET_EVENT, () => {
    resetEvents += 1;
  });

  await commands.execute('viewport.reset', { viewportId: 'secondary' });
  assert.deepEqual(
    { rotation: secondary.rotation, flipped: secondary.flipHorizontal, resets: secondary.resets },
    { rotation: 0, flipped: false, resets: 1 }
  );
  assert.equal(resetEvents, 1);
  assert.equal(secondary.element.dataset.viewerCameraModified, undefined, 'a reset view is fitted again');
});

test('a pane without a viewport ignores view commands', async () => {
  const { commands } = setup();
  await commands.execute('viewport.reset', { viewportId: 'empty' });
  await commands.execute('viewport.rotate', { viewportId: 'empty', degrees: 90 });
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
  for (const name of ['viewport.rotate', 'viewport.flipHorizontal', 'viewport.reset']) {
    assert.equal(commands.has(name), false, name);
  }
});

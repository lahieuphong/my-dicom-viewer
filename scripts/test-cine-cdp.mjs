// Regression test: Cine on the primary pane, driven by its controls.
//
// The toolbar opens Cine paused. Once the stack is prepared, Play advances the
// primary pane through its images and Pause stops it, with the stack
// scrollbar on the image the pane stopped at. Lowering the rate to 1 FPS
// slows playback down, so the rate reaches Cornerstone rather than only the
// controls. Escape closes Cine and stops playback.

import {
  PRIMARY_VIEWPORT_ID,
  delay,
  imageIndexExpression,
  runOtherAction,
  runRegression,
  waitForPrimaryViewport,
} from './lib/cdp-harness.mjs';

const PLAYER = `document.querySelector('[data-testid="cine-player"]')`;
const PLAY_PAUSE = `document.querySelector('[data-testid="cine-play-pause"]')`;
const SLOWER = `document.querySelector('button[aria-label="Giảm tốc độ Cine"]')`;
const RATE = `document.querySelector('button[aria-label^="Điều chỉnh tốc độ Cine"]')?.getAttribute('aria-label')`;
const SCROLLBAR_FRAME = `Number(document.querySelector('[role="scrollbar"][aria-label="Điều hướng lát cắt DICOM"]')?.getAttribute('aria-valuenow'))`;
const PRIMARY_INDEX = imageIndexExpression(PRIMARY_VIEWPORT_ID);

// The distinct images the primary pane shows during `durationMs`.
async function imagesShownDuring(page, durationMs) {
  const shown = new Set();
  const startedAt = Date.now();
  while (Date.now() - startedAt < durationMs) {
    shown.add(await page.evaluate(PRIMARY_INDEX));
    await delay(30);
  }
  return shown.size;
}

async function pressEscape(page) {
  const key = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

await runRegression('test:viewer:cine', async (page) => {
  await waitForPrimaryViewport(page);
  const imageCount = await page.evaluate(
    `window.__cornerstoneCore.getRenderingEngine('main-renderer')
      .getViewport('${PRIMARY_VIEWPORT_ID}').getImageIds().length`
  );
  if (!(imageCount > 20)) {
    throw new Error(`Cine needs a longer stack than ${imageCount} images.`);
  }

  await runOtherAction(page, 'cine');
  await page.waitFor(`Boolean(${PLAYER})`, 'Cine controls to open');
  await page.waitFor(
    `Boolean(${PLAY_PAUSE}) && !${PLAY_PAUSE}.disabled`,
    'Cine preparation to offer Play',
    {
      timeoutMs: 120000,
      diagnostic: `({
        status: ${PLAYER}?.innerText,
        play: ${PLAY_PAUSE}?.getAttribute('aria-label'),
        disabled: ${PLAY_PAUSE}?.disabled,
      })`,
    }
  );
  const pausedAtOpen = await imagesShownDuring(page, 600);
  if (pausedAtOpen !== 1) {
    throw new Error(`Cine opened playing: ${pausedAtOpen} images shown before Play.`);
  }

  await page.click(await page.center(PLAY_PAUSE));
  const playing = await imagesShownDuring(page, 1500);
  if (playing < 6) {
    throw new Error(`Play at the default rate showed ${playing} images in 1.5 s.`);
  }

  await page.click(await page.center(PLAY_PAUSE));
  await delay(300);
  const pausedAt = await page.evaluate(PRIMARY_INDEX);
  const paused = await imagesShownDuring(page, 1000);
  if (paused !== 1 || (await page.evaluate(PRIMARY_INDEX)) !== pausedAt) {
    throw new Error(`Pause left the pane moving: ${paused} images shown in 1 s.`);
  }
  await page.waitFor(
    `${SCROLLBAR_FRAME} === ${pausedAt + 1}`,
    `the stack scrollbar to show image ${pausedAt + 1} after Pause`,
    { diagnostic: SCROLLBAR_FRAME }
  );

  // Down to 1 FPS; the controls send the rate once the clicks stop.
  const initialRate = await page.evaluate(RATE);
  const slower = await page.center(SLOWER);
  for (let click = 0; click < 100; click += 1) {
    if (await page.evaluate(`${SLOWER}.disabled`)) break;
    await page.click(slower);
  }
  await page.waitFor(`${RATE}?.includes('hiện tại 1 FPS') === true`, 'the rate to read 1 FPS', {
    diagnostic: RATE,
  });
  await delay(400);
  await page.click(await page.center(PLAY_PAUSE));
  const slow = await imagesShownDuring(page, 2500);
  if (slow < 2 || slow > 4) {
    throw new Error(`Play at 1 FPS showed ${slow} images in 2.5 s.`);
  }

  await pressEscape(page);
  await page.waitFor(`!${PLAYER}`, 'Escape to close Cine');
  await delay(300);
  const closed = await imagesShownDuring(page, 1500);
  if (closed !== 1) {
    throw new Error(`Cine kept playing after Escape: ${closed} images shown in 1.5 s.`);
  }

  if (page.runtimeErrors.length > 0) {
    throw new Error(`The page reported ${page.runtimeErrors.length} error(s).`);
  }
  return { imageCount, initialRate, playing, pausedAt, slow };
});

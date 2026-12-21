// Regression test: Cine on the primary pane, driven by its controls.
//
// The toolbar opens Cine paused. Once the stack is prepared, Play advances the
// primary pane through its images and Pause stops it, with the stack
// scrollbar on the image the pane stopped at. Lowering the rate to 1 FPS
// slows playback down, so the rate reaches Cornerstone rather than only the
// controls. Escape closes Cine and stops playback. An SR is read-only, so
// opening one while Cine plays closes Cine and leaves the pane on the SR's
// measurement.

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
const PRIMARY_ELEMENT = `document.querySelector(
  '[data-viewport-role="content"][data-viewport-uid="${PRIMARY_VIEWPORT_ID}"]'
)`;
const CARDS = `document.querySelectorAll('[role="button"][data-annotation-uid]')`;
const REPORT_NAME = 'Cine SR';
const VIEW_REPORT = `document.querySelector('button[aria-label="View SR ${REPORT_NAME}"]')`;
const CLOSE_REPORT = `[...document.querySelectorAll('button')].find((button) => button.title === 'Close SR')`;
const buttonWithText = (text) => `[...document.querySelectorAll('button')].find(
  (button) => button.textContent?.trim() === ${JSON.stringify(text)}
)`;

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

async function openCineReady(page) {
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
}

// Draws a Length on the primary pane's image and saves it as an SR.
async function createReport(page) {
  const lengthItem = '[role="menuitem"][data-tool-id="length"]';
  await page.click(
    await page.center(`document.querySelector('[data-testid="measurement-tools-menu-trigger"]')`)
  );
  await page.waitFor(`Boolean(document.querySelector('${lengthItem}'))`, 'Length menu item');
  await page.waitForMenuInteractive();
  await page.click(await page.center(`document.querySelector('${lengthItem}')`));
  await page.waitFor(`!document.querySelector('${lengthItem}')`, 'measurement menu to close');
  await page.drag(
    await page.center(PRIMARY_ELEMENT, { x: 0.38, y: 0.42 }),
    await page.center(PRIMARY_ELEMENT, { x: 0.6, y: 0.56 })
  );
  await page.waitFor(`${CARDS}.length === 1`, 'the measurement to be listed');

  await page.click(await page.center(buttonWithText('Create SR')));
  await page.waitFor(`Boolean(document.querySelector('input[aria-label="Tên SR"]'))`, 'SR name input');
  await page.evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Tên SR"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setValue.call(input, ${JSON.stringify(REPORT_NAME)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.click(await page.center(buttonWithText('Tạo SR')));
  await page.waitFor(`Boolean(${VIEW_REPORT})`, 'the SR to be listed', { timeoutMs: 60000 });
  // The name dialog's overlay swallows clicks while it animates closed.
  await page.waitFor(`!document.querySelector('[role="dialog"]')`, 'the SR dialog to close');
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

  await openCineReady(page);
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

  const measuredIndex = await page.evaluate(PRIMARY_INDEX);
  await createReport(page);
  await openCineReady(page);
  await page.click(await page.center(PLAY_PAUSE));
  await page.waitFor(`${PRIMARY_INDEX} !== ${measuredIndex}`, 'Play to move the pane off the measurement', {
    diagnostic: PRIMARY_INDEX,
  });
  await page.click(await page.center(VIEW_REPORT));
  await page.waitFor(`!${PLAYER} && Boolean(${CLOSE_REPORT})`, 'opening the SR to close Cine', {
    timeoutMs: 60000,
    diagnostic: `({ player: Boolean(${PLAYER}), reportOpen: Boolean(${CLOSE_REPORT}) })`,
  });
  await page.waitFor(`${PRIMARY_INDEX} === ${measuredIndex}`, `the SR to show image ${measuredIndex}`, {
    diagnostic: PRIMARY_INDEX,
  });
  const afterReport = await imagesShownDuring(page, 1500);
  if (afterReport !== 1 || (await page.evaluate(PRIMARY_INDEX)) !== measuredIndex) {
    throw new Error(`Cine kept playing over the SR: ${afterReport} images shown in 1.5 s.`);
  }

  if (page.runtimeErrors.length > 0) {
    throw new Error(`The page reported ${page.runtimeErrors.length} error(s).`);
  }
  return { imageCount, initialRate, playing, pausedAt, slow, measuredIndex };
});

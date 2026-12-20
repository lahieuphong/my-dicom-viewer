// Regression test: a measurement SR that is already part of the study.
//
// The fixture study holds an SR (TID 1500) with a Length on Frame A images 1
// and 4 (scripts/generate-cdp-fixtures.mjs). The viewer used to drop the SR
// series of a study. It must list the report; opening it must show its two
// measurements read-only over Frame A, drawn on the image, and a measurement
// card must take the pane to its image.

import { FIXTURE_STUDY_UID } from './generate-cdp-fixtures.mjs';
import {
  PRIMARY_VIEWPORT_ID,
  imageIndexExpression,
  runRegression,
  seriesDescriptionExpression,
  waitForPrimaryViewport,
} from './lib/cdp-harness.mjs';

const REPORT = 'CDP fixture report';
const VIEW_BUTTON = `document.querySelector('button[aria-label="View SR ${REPORT}"]')`;
const CLOSE_BUTTON = `[...document.querySelectorAll('button')].find((button) => button.title === 'Close SR')`;

const openReportStateExpression = `(() => {
  const cards = [...document.querySelectorAll('[role="button"][data-annotation-uid]')];
  const reportUIDs = new Set(cards.map((card) => card.getAttribute('data-annotation-uid')));
  const drawnUIDs = [...document.querySelectorAll(
    '#svg-layer-${PRIMARY_VIEWPORT_ID} [data-annotation-uid]'
  )].map((node) => node.getAttribute('data-annotation-uid'));
  return {
    pressed: ${VIEW_BUTTON}?.getAttribute('aria-pressed') ?? null,
    frames: cards.map((card) => Number(card.innerText.match(/I:\\s*(\\d+)\\s*\\//)?.[1])).sort((a, b) => a - b),
    lockedVisibility: document.querySelectorAll(
      'button[aria-label="SR measurement — visibility locked"]:disabled'
    ).length,
    drawn: drawnUIDs.filter((uid) => reportUIDs.has(uid)).length,
    primarySeries: ${seriesDescriptionExpression(PRIMARY_VIEWPORT_ID)},
  };
})()`;

await runRegression(
  'test:viewer:sr-study-report',
  async (page) => {
    await waitForPrimaryViewport(page);
    await page.waitFor(`Boolean(${VIEW_BUTTON})`, `the ${REPORT} in the SR list`, {
      timeoutMs: 30000,
    });
    await page.click(await page.center(VIEW_BUTTON));
    await page.waitFor(`Boolean(${CLOSE_BUTTON})`, 'the SR to open', { timeoutMs: 30000 });
    await page.waitFor(
      `(() => { const state = ${openReportStateExpression}; return state.frames.length === 2 && state.drawn > 0; })()`,
      'the SR measurements to be listed and drawn',
      { diagnostic: openReportStateExpression }
    );

    const failures = [];
    const opened = await page.evaluate(openReportStateExpression);
    if (opened.pressed !== 'true') failures.push(`the report button is not pressed (${opened.pressed})`);
    if (opened.frames.join(',') !== '1,4') failures.push(`measurements on images ${opened.frames}, not 1 and 4`);
    if (opened.lockedVisibility !== 2) failures.push(`${opened.lockedVisibility} read-only measurements, not 2`);
    if (opened.primarySeries !== 'Frame A') failures.push(`the pane shows ${opened.primarySeries}, not Frame A`);

    // The card of the measurement on image 4 takes the pane there.
    const fourthCard = `[...document.querySelectorAll('[role="button"][data-annotation-uid]')]
      .find((card) => /I:\\s*4\\s*\\//.test(card.innerText))`;
    await page.click(await page.center(fourthCard));
    await page.waitFor(
      `${imageIndexExpression(PRIMARY_VIEWPORT_ID)} === 3`,
      'the pane to show image 4',
      { diagnostic: imageIndexExpression(PRIMARY_VIEWPORT_ID) }
    );

    await page.click(await page.center(CLOSE_BUTTON));
    await page.waitFor(`!${CLOSE_BUTTON}`, 'the SR to close');

    if (page.runtimeErrors.length > 0) {
      failures.push(`${page.runtimeErrors.length} runtime error(s)`);
    }
    const summary = { opened, runtimeErrors: page.runtimeErrors };
    if (failures.length > 0) {
      throw new Error(`${failures.join('; ')}\n${JSON.stringify(summary, null, 2)}`);
    }
    return summary;
  },
  { studyUID: FIXTURE_STUDY_UID }
);

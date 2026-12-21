// Regression test: measurement SRs that are already part of the study.
//
// The fixture study (scripts/generate-cdp-fixtures.mjs) holds an SR (TID 1500)
// with a Length on Frame A images 1 and 4, an SR series holding two copies of
// it, a copy referring to an image the study does not have and one under
// another template. The viewer used to drop the SR series of a study, and
// then read only the first file of a series. It must list each report;
// opening one must show its two measurements read-only over Frame A, drawn on
// the image, and a measurement card must take the pane to its image. The two
// reports it cannot show are left out of the list, with one warning naming
// both and why. Closing an SR while the jump of another report still waits
// to run must keep it closed: that jump used to run after the close and open
// its report again.

import { FIXTURE_STUDY_UID } from './generate-cdp-fixtures.mjs';
import {
  PRIMARY_VIEWPORT_ID,
  imageIndexExpression,
  runRegression,
  seriesDescriptionExpression,
  waitForPrimaryViewport,
} from './lib/cdp-harness.mjs';

const REPORT = 'CDP fixture report';
const FOLLOW_UPS = ['CDP fixture follow-up (1)', 'CDP fixture follow-up (2)'];
const BROKEN_REPORT = 'CDP fixture broken report';
const UNSUPPORTED_REPORT = 'CDP fixture unsupported report';
const viewButton = (label) => `document.querySelector('button[aria-label="View SR ${label}"]')`;
const CLOSE_BUTTON = `[...document.querySelectorAll('button')].find((button) => button.title === 'Close SR')`;
const SKIPPED_TOAST = `[...document.querySelectorAll('[data-sonner-toast][data-type="warning"]')]
  .find((toast) => toast.innerText.includes('${BROKEN_REPORT}'))`;
/** The labels of the reports the SR list shows as open. */
const OPEN_REPORTS = `[...document.querySelectorAll('button[aria-label^="View SR "][aria-pressed="true"]')]
  .map((view) => view.getAttribute('aria-label').slice('View SR '.length))`;
// Why an SR stayed open: what a click on Close lands on, and which report
// the list shows as open.
const CLOSE_DIAGNOSTIC = `(() => {
  const button = ${CLOSE_BUTTON};
  const rect = button?.getBoundingClientRect();
  const hit = rect && document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return {
    clickLandsOnClose: Boolean(hit && button.contains(hit)),
    hit: hit ? hit.getAttribute('title') || hit.getAttribute('aria-label') || hit.tagName : null,
    open: ${OPEN_REPORTS},
    toasts: document.querySelectorAll('[data-sonner-toast]').length,
  };
})()`;

/** The reports that open within `ms`, polled; empty when none does. */
async function reportsOpenedWithin(page, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const open = await page.evaluate(OPEN_REPORTS);
    if (open.length > 0) return open;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return [];
}

const openReportStateExpression = (label) => `(() => {
  const cards = [...document.querySelectorAll('[role="button"][data-annotation-uid]')];
  const reportUIDs = new Set(cards.map((card) => card.getAttribute('data-annotation-uid')));
  const drawnUIDs = [...document.querySelectorAll(
    '#svg-layer-${PRIMARY_VIEWPORT_ID} [data-annotation-uid]'
  )].map((node) => node.getAttribute('data-annotation-uid'));
  return {
    pressed: ${viewButton(label)}?.getAttribute('aria-pressed') ?? null,
    frames: cards.map((card) => Number(card.innerText.match(/I:\\s*(\\d+)\\s*\\//)?.[1])).sort((a, b) => a - b),
    lockedVisibility: document.querySelectorAll(
      'button[aria-label="SR measurement — visibility locked"]:disabled'
    ).length,
    drawn: drawnUIDs.filter((uid) => reportUIDs.has(uid)).length,
    primarySeries: ${seriesDescriptionExpression(PRIMARY_VIEWPORT_ID)},
  };
})()`;

/** Opens a report from the SR list; returns what it shows. */
async function openReport(page, label, failures) {
  await page.click(await page.center(viewButton(label)));
  await page.waitFor(`Boolean(${CLOSE_BUTTON})`, `${label} to open`, { timeoutMs: 30000 });
  await page.waitFor(
    `(() => { const state = ${openReportStateExpression(label)}; return state.pressed === 'true' && state.frames.length === 2 && state.drawn > 0; })()`,
    `the measurements of ${label} to be listed and drawn`,
    { diagnostic: openReportStateExpression(label) }
  );
  const opened = await page.evaluate(openReportStateExpression(label));
  if (opened.frames.join(',') !== '1,4') failures.push(`${label}: measurements on images ${opened.frames}, not 1 and 4`);
  if (opened.lockedVisibility !== 2) failures.push(`${label}: ${opened.lockedVisibility} read-only measurements, not 2`);
  if (opened.primarySeries !== 'Frame A') failures.push(`${label}: the pane shows ${opened.primarySeries}, not Frame A`);
  return opened;
}

await runRegression(
  'test:viewer:sr-study-report',
  async (page) => {
    const failures = [];
    // A toast shows for a few seconds; the report is skipped while the study
    // loads.
    await page.waitFor(`Boolean(${SKIPPED_TOAST})`, `the warning about ${BROKEN_REPORT}`, {
      timeoutMs: 60000,
    });
    const skipped = await page.evaluate(`(() => {
      const toast = ${SKIPPED_TOAST};
      return {
        title: toast.querySelector('[data-title]')?.innerText ?? null,
        description: toast.querySelector('[data-description]')?.innerText ?? null,
      };
    })()`);
    const titleNamesBoth =
      skipped.title?.startsWith('Không mở được 2 SR: ') &&
      skipped.title.includes(`"${BROKEN_REPORT}"`) &&
      skipped.title.includes(`"${UNSUPPORTED_REPORT}"`);
    if (!titleNamesBoth) failures.push(`warning title: ${skipped.title}`);
    for (const reason of ['ảnh mà SR tham chiếu', 'TID 1500']) {
      if (!skipped.description?.includes(reason)) failures.push(`warning reason without "${reason}": ${skipped.description}`);
    }
    const toastCount = await page.evaluate(
      `document.querySelectorAll('[data-sonner-toast][data-type="warning"]').length`
    );
    if (toastCount !== 1) failures.push(`${toastCount} warning toasts, not 1`);

    await waitForPrimaryViewport(page);
    for (const label of [REPORT, ...FOLLOW_UPS]) {
      await page.waitFor(`Boolean(${viewButton(label)})`, `${label} in the SR list`, {
        timeoutMs: 30000,
      });
    }
    const listed = await page.evaluate(`[...document.querySelectorAll('button[aria-label^="View SR "]')]
      .map((button) => button.getAttribute('aria-label').slice('View SR '.length))`);
    for (const label of [BROKEN_REPORT, UNSUPPORTED_REPORT]) {
      if (listed.includes(label)) failures.push(`${label} is listed`);
    }

    const opened = await openReport(page, REPORT, failures);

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
    await page.waitFor(`!${CLOSE_BUTTON}`, 'the SR to close', { diagnostic: CLOSE_DIAGNOSTIC });

    // The second file of the follow-up series is a report of its own.
    const followUp = await openReport(page, FOLLOW_UPS[1], failures);

    // Switching to the first follow-up and back, then closing, in one task:
    // the switch back queues its jump behind the running one, so Close comes
    // while that jump waits. It must not open its report after the close.
    await page.evaluate(`(() => {
      ${viewButton(FOLLOW_UPS[0])}.click();
      ${viewButton(FOLLOW_UPS[1])}.click();
      ${CLOSE_BUTTON}.click();
    })()`);
    await page.waitFor(`!${CLOSE_BUTTON}`, 'the SR to close after the switch', {
      diagnostic: CLOSE_DIAGNOSTIC,
    });
    const reopened = await reportsOpenedWithin(page, 3000);
    if (reopened.length > 0) failures.push(`${reopened.join(', ')} opened again after Close`);

    if (page.runtimeErrors.length > 0) {
      failures.push(`${page.runtimeErrors.length} runtime error(s)`);
    }
    const summary = { skipped, listed, opened, followUp, runtimeErrors: page.runtimeErrors };
    if (failures.length > 0) {
      throw new Error(`${failures.join('; ')}\n${JSON.stringify(summary, null, 2)}`);
    }
    return summary;
  },
  { studyUID: FIXTURE_STUDY_UID }
);

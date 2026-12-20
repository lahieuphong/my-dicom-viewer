// Regression test: Image Slice Sync between panes in different frames of
// reference.
//
// The fixture study's Frame A and Frame B series (2 mm slices, see
// scripts/generate-cdp-fixtures.mjs) lie in two frames of reference, so their
// positions cannot be compared. With sync on, pane B must follow pane A while
// keeping the offset between the slices both showed when sync was turned on.
// Cornerstone 3.33's own registration never found one and left pane B still.

import { FIXTURE_STUDY_UID } from './generate-cdp-fixtures.mjs';
import {
  PRIMARY_VIEWPORT_ID,
  SECONDARY_VIEWPORT_ID,
  delay,
  imageIndexExpression,
  imagePositionExpression,
  openSplitLayout,
  runOtherAction,
  runRegression,
  selectPaneSeries,
  wheelPane,
} from './lib/cdp-harness.mjs';

const OFFSET_STEPS = 5;
const SYNC_STEPS = 8;
// Half the 2 mm slice spacing.
const POSITION_TOLERANCE_MM = 1;

function difference(first, second) {
  return first && second ? first.map((value, index) => value - second[index]) : null;
}

function distance(first, second) {
  if (!first || !second) return Number.POSITIVE_INFINITY;
  return Math.hypot(...first.map((value, index) => value - second[index]));
}

await runRegression(
  'test:viewer:slice-sync-frames',
  async (page) => {
    await openSplitLayout(page);
    await selectPaneSeries(page, PRIMARY_VIEWPORT_ID, 'Frame A');
    await selectPaneSeries(page, SECONDARY_VIEWPORT_ID, 'Frame B');

    const readPanes = async () => ({
      primaryIndex: await page.evaluate(imageIndexExpression(PRIMARY_VIEWPORT_ID)),
      secondaryIndex: await page.evaluate(imageIndexExpression(SECONDARY_VIEWPORT_ID)),
      primaryPosition: await page.evaluate(imagePositionExpression(PRIMARY_VIEWPORT_ID)),
      secondaryPosition: await page.evaluate(imagePositionExpression(SECONDARY_VIEWPORT_ID)),
    });
    // A position is known once the pane's image has loaded, which can lag
    // behind its index on a slow renderer.
    const positionsKnown = (panes) => Boolean(panes.primaryPosition && panes.secondaryPosition);
    const waitForPanes = async (isDone) => {
      let panes = await readPanes();
      const startedAt = Date.now();
      while (!(isDone(panes) && positionsKnown(panes)) && Date.now() - startedAt < 10000) {
        await delay(100);
        panes = await readPanes();
      }
      return panes;
    };
    const failures = [];
    const steps = [];

    // Before sync, pane A moves on alone, so the panes show different slices.
    const initial = await readPanes();
    await wheelPane(page, PRIMARY_VIEWPORT_ID, OFFSET_STEPS);
    const start = await waitForPanes(
      (panes) => panes.primaryIndex === initial.primaryIndex + OFFSET_STEPS
    );
    steps.push({ step: 'scroll A without sync', ...start });
    if (start.primaryIndex === initial.primaryIndex) {
      throw new Error(`Wheel input did not scroll pane A.\n${JSON.stringify(start)}`);
    }
    if (start.secondaryIndex !== initial.secondaryIndex) {
      failures.push('pane B moved although Image Slice Sync was off');
    }
    const startOffset = difference(start.secondaryPosition, start.primaryPosition);

    // With sync, pane B moves as far as pane A and keeps its offset.
    await runOtherAction(page, 'imageSliceSync');
    await wheelPane(page, PRIMARY_VIEWPORT_ID, SYNC_STEPS);
    const synced = await waitForPanes(
      (panes) =>
        panes.primaryIndex !== start.primaryIndex &&
        panes.secondaryIndex - start.secondaryIndex ===
          panes.primaryIndex - start.primaryIndex
    );
    const drift = distance(
      difference(synced.secondaryPosition, synced.primaryPosition),
      startOffset
    );
    steps.push({ step: 'scroll A with sync', startOffset, drift, ...synced });
    if (synced.primaryIndex === start.primaryIndex) {
      failures.push('wheel input did not scroll pane A with sync on');
    } else if (synced.secondaryIndex === start.secondaryIndex) {
      failures.push('pane B in another frame of reference did not follow pane A');
    } else if (!(drift <= POSITION_TOLERANCE_MM)) {
      failures.push(`pane B lost its offset to pane A (drift ${drift.toFixed(2)} mm)`);
    }

    // Turning sync off leaves pane B where it is.
    await runOtherAction(page, 'imageSliceSync');
    await wheelPane(page, PRIMARY_VIEWPORT_ID, SYNC_STEPS, -100);
    await delay(500);
    const detached = await readPanes();
    steps.push({ step: 'scroll A after disabling sync', ...detached });
    if (detached.secondaryIndex !== synced.secondaryIndex) {
      failures.push('pane B still followed pane A after disabling sync');
    }

    if (page.runtimeErrors.length > 0) {
      failures.push(`${page.runtimeErrors.length} runtime error(s)`);
    }
    const summary = { steps, runtimeErrors: page.runtimeErrors };
    if (failures.length > 0) {
      throw new Error(`${failures.join('; ')}\n${JSON.stringify(summary, null, 2)}`);
    }
    return summary;
  },
  { studyUID: FIXTURE_STUDY_UID }
);

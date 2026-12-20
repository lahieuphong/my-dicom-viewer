// Regression test: a rotated non-square image fits its pane.
//
// resetCamera fits the unrotated image and rotating keeps the zoom, so the
// fixture's 512 x 256 series (scripts/generate-cdp-fixtures.mjs), turned 90
// degrees, overflowed its pane, and a layout change fitting it again made it
// overflow or underfill. After Rotate on a fitted view and after each layout
// change it must fill the pane as much as the unrotated image did, and stay
// rotated.

import { FIXTURE_STUDY_UID } from './generate-cdp-fixtures.mjs';
import {
  PRIMARY_VIEWPORT_ID,
  RENDERER_ID,
  applyLayoutPreset,
  runOtherAction,
  runRegression,
  selectPaneSeries,
  waitForPrimaryViewport,
} from './lib/cdp-harness.mjs';

const SERIES = 'Wide 512x256';
const FILL_TOLERANCE = 0.02;

/**
 * How much of its pane the image fills: the larger share of the pane's width
 * or height covered by the box around the image's corners on the canvas (1
 * when it touches two opposite edges, above 1 when it overflows).
 */
const imageFillExpression = `(() => {
  const viewport = window.__cornerstoneCore
    ?.getRenderingEngine?.('${RENDERER_ID}')
    ?.getViewport?.('${PRIMARY_VIEWPORT_ID}');
  const data = viewport?.getImageData?.();
  if (!data?.imageData) return null;
  const [columns, rows] = data.dimensions;
  const corners = [[-0.5, -0.5], [columns - 0.5, -0.5], [-0.5, rows - 0.5], [columns - 0.5, rows - 0.5]]
    .map(([i, j]) => viewport.worldToCanvas(data.imageData.indexToWorld([i, j, 0])));
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const { clientWidth, clientHeight } = viewport.element;
  return {
    columns,
    rows,
    rotation: viewport.getRotation?.() ?? 0,
    fill: Math.max(
      (Math.max(...xs) - Math.min(...xs)) / clientWidth,
      (Math.max(...ys) - Math.min(...ys)) / clientHeight
    ),
  };
})()`;

await runRegression(
  'test:viewer:rotated-fit',
  async (page) => {
    await waitForPrimaryViewport(page);
    await selectPaneSeries(page, PRIMARY_VIEWPORT_ID, SERIES);
    const failures = [];
    const steps = [];

    const fitted = await page.evaluate(imageFillExpression);
    steps.push({ step: 'unrotated', ...fitted });
    if (fitted?.columns !== 512 || fitted?.rows !== 256) {
      throw new Error(`The pane does not show the 512 x 256 fixture.\n${JSON.stringify(fitted)}`);
    }
    if (!(fitted.fill > 0.5 && fitted.fill <= 1 + 1e-3)) {
      failures.push(`the unrotated image fills ${fitted.fill.toFixed(3)} of its pane`);
    }

    const expectFitted = (step, refitted) => {
      steps.push({ step, ...refitted });
      if (refitted?.rotation !== 90) {
        failures.push(`${step}: rotation is ${refitted?.rotation}, not 90`);
      } else if (!(Math.abs(refitted.fill / fitted.fill - 1) <= FILL_TOLERANCE)) {
        failures.push(
          `${step}: the image fills ${refitted.fill.toFixed(3)} of its pane, ` +
            `not ${fitted.fill.toFixed(3)} like the unrotated image`
        );
      }
    };

    await runOtherAction(page, 'rotate90');
    expectFitted('rotated', await page.evaluate(imageFillExpression));
    for (const [rows, columns] of [[1, 2], [1, 1]]) {
      await applyLayoutPreset(page, rows, columns);
      expectFitted(`rotated, then ${rows} x ${columns}`, await page.evaluate(imageFillExpression));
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

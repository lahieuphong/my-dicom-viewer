// Regression test: toolbar view actions in a split viewport layout.
//
// Rotate, Flip, Invert and Reset must apply to the active pane only, and
// Reset must return that pane to a fitted, unrotated, unflipped, uninverted
// view, for the primary pane as well as for a secondary pane, with the Invert
// menu item unchecked again. The Invert menu item shows the active pane. The primary pane keeps a dragged Window/Level
// while its stack scrolls; Reset must forget it, or the next image brings it
// back.

import {
  PRIMARY_VIEWPORT_ID,
  RENDERER_ID,
  SECONDARY_VIEWPORT_ID,
  activatePane,
  delay,
  imageIndexExpression,
  openSplitLayout,
  readOtherItemChecked,
  runOtherAction,
  runRegression,
  wheelPane,
} from './lib/cdp-harness.mjs';

const FIT_TOLERANCE = 0.01;

const viewStatesExpression = `(() => {
  const engine = window.__cornerstoneCore?.getRenderingEngine?.('${RENDERER_ID}');
  return Object.fromEntries(${JSON.stringify([
    PRIMARY_VIEWPORT_ID,
    SECONDARY_VIEWPORT_ID,
  ])}.map((viewportId) => {
    const viewport = engine.getViewport(viewportId);
    const camera = viewport.getCamera();
    viewport.resetCamera({ resetPan: true, resetZoom: true, resetToCenter: true });
    const fitted = viewport.getCamera().parallelScale;
    viewport.setCamera(camera);
    return [viewportId, {
      rotation: viewport.getViewPresentation().rotation ?? 0,
      flipHorizontal: Boolean(viewport.getCamera().flipHorizontal),
      invert: Boolean(viewport.getProperties().invert),
      fitted:
        Math.abs(camera.parallelScale - fitted) / fitted <= ${FIT_TOLERANCE},
    }];
  }));
})()`;

const primaryVoiExpression = `(() => {
  const engine = window.__cornerstoneCore?.getRenderingEngine?.('${RENDERER_ID}');
  const range = engine?.getViewport('${PRIMARY_VIEWPORT_ID}')?.getProperties().voiRange;
  return range ? [range.lower, range.upper] : null;
})()`;

const sameRange = (a, b) =>
  Boolean(a && b) && Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;

function describeView(view) {
  return JSON.stringify(view);
}

await runRegression('test:viewer:toolbar-actions', async (page) => {
  await openSplitLayout(page);
  const failures = [];
  const steps = [];

  const expectViews = async (label, expected) => {
    let views = null;
    const startedAt = Date.now();
    // Rendering is asynchronous; poll briefly for the expected state.
    while (Date.now() - startedAt < 5000) {
      views = await page.evaluate(viewStatesExpression);
      const matches = Object.entries(expected).every(([viewportId, view]) =>
        Object.entries(view).every(([key, value]) => views[viewportId][key] === value)
      );
      if (matches) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    for (const [viewportId, view] of Object.entries(expected)) {
      for (const [key, value] of Object.entries(view)) {
        if (views[viewportId][key] !== value) {
          failures.push(
            `${label}: ${viewportId}.${key} is ${views[viewportId][key]}, expected ${value}`
          );
        }
      }
    }
    steps.push({ label, views });
  };

  const untouched = { rotation: 0, flipHorizontal: false, invert: false, fitted: true };
  await expectViews('initial', {
    [PRIMARY_VIEWPORT_ID]: untouched,
    [SECONDARY_VIEWPORT_ID]: untouched,
  });

  await activatePane(page, SECONDARY_VIEWPORT_ID);
  await runOtherAction(page, 'rotate90');
  await expectViews('pane B rotate', {
    [PRIMARY_VIEWPORT_ID]: untouched,
    [SECONDARY_VIEWPORT_ID]: { rotation: 90 },
  });
  await runOtherAction(page, 'flipHorizontal');
  await expectViews('pane B flip', {
    [PRIMARY_VIEWPORT_ID]: untouched,
    [SECONDARY_VIEWPORT_ID]: { flipHorizontal: true },
  });
  await runOtherAction(page, 'invert');
  await expectViews('pane B invert', {
    [PRIMARY_VIEWPORT_ID]: untouched,
    [SECONDARY_VIEWPORT_ID]: { invert: true },
  });
  const invertChecked = await readOtherItemChecked(page, 'invert');
  if (invertChecked !== 'true') {
    failures.push(`Invert menu item shows ${invertChecked} for inverted pane B`);
  }
  await activatePane(page, PRIMARY_VIEWPORT_ID);
  const primaryChecked = await readOtherItemChecked(page, 'invert');
  if (primaryChecked !== 'false') {
    failures.push(`Invert menu item shows ${primaryChecked} for the primary pane while pane B is inverted`);
  }
  await activatePane(page, SECONDARY_VIEWPORT_ID);
  const backOnPaneB = await readOtherItemChecked(page, 'invert');
  if (backOnPaneB !== 'true') {
    failures.push(`Invert menu item shows ${backOnPaneB} back on inverted pane B`);
  }

  await runOtherAction(page, 'reset');
  await expectViews('pane B reset', {
    [PRIMARY_VIEWPORT_ID]: untouched,
    [SECONDARY_VIEWPORT_ID]: untouched,
  });
  const invertCheckedAfterReset = await readOtherItemChecked(page, 'invert');
  if (invertCheckedAfterReset !== 'false') {
    failures.push(`Invert menu item shows ${invertCheckedAfterReset} after pane B reset`);
  }

  await activatePane(page, PRIMARY_VIEWPORT_ID);
  await runOtherAction(page, 'rotate90');
  await runOtherAction(page, 'invert');
  await expectViews('primary rotate + invert', {
    [PRIMARY_VIEWPORT_ID]: { rotation: 90, invert: true },
    [SECONDARY_VIEWPORT_ID]: untouched,
  });
  await runOtherAction(page, 'reset');
  await expectViews('primary reset', {
    [PRIMARY_VIEWPORT_ID]: untouched,
    [SECONDARY_VIEWPORT_ID]: untouched,
  });
  const primaryInvertChecked = await readOtherItemChecked(page, 'invert');
  if (primaryInvertChecked !== 'false') {
    failures.push(`Invert menu item shows ${primaryInvertChecked} after primary reset`);
  }

  // Window/Level: the default adjust tool changes it on a drag.
  const defaultVoi = await page.evaluate(primaryVoiExpression);
  const paneCenter = await page.center(
    `document.querySelector('[data-viewport-pane="${PRIMARY_VIEWPORT_ID}"]')`
  );
  // Held longer than Cornerstone's click delay (200 ms), so the release is a
  // mouse-up, which is when the primary pane remembers the range.
  await page.mouse('mouseMoved', paneCenter, 0);
  await page.mouse('mousePressed', paneCenter, 1);
  for (let step = 1; step <= 10; step += 1) {
    await delay(40);
    await page.mouse('mouseMoved', { x: paneCenter.x + 12 * step, y: paneCenter.y + 6 * step }, 1);
  }
  await page.mouse('mouseReleased', { x: paneCenter.x + 120, y: paneCenter.y + 60 }, 0);
  await page.waitFor(
    `(() => { const range = ${primaryVoiExpression}; return Boolean(range) && (Math.abs(range[0] - ${defaultVoi?.[0]}) >= 0.5 || Math.abs(range[1] - ${defaultVoi?.[1]}) >= 0.5); })()`,
    'the Window/Level drag to change the primary VOI',
    { timeoutMs: 5000, diagnostic: primaryVoiExpression }
  );
  const draggedVoi = await page.evaluate(primaryVoiExpression);
  await runOtherAction(page, 'reset');
  const startIndex = await page.evaluate(imageIndexExpression(PRIMARY_VIEWPORT_ID));
  await wheelPane(page, PRIMARY_VIEWPORT_ID, 1);
  await page.waitFor(
    `${imageIndexExpression(PRIMARY_VIEWPORT_ID)} !== ${startIndex}`,
    'the primary pane to scroll',
    { diagnostic: imageIndexExpression(PRIMARY_VIEWPORT_ID) }
  );
  // The persisted range would be applied again right after the new image.
  await delay(500);
  const scrolledVoi = await page.evaluate(primaryVoiExpression);
  if (sameRange(scrolledVoi, draggedVoi)) {
    failures.push(
      `the dragged VOI ${JSON.stringify(draggedVoi)} came back after Reset View and a scroll`
    );
  }
  steps.push({ label: 'window/level', views: { defaultVoi, draggedVoi, scrolledVoi } });

  if (page.runtimeErrors.length > 0) {
    failures.push(`${page.runtimeErrors.length} runtime error(s)`);
  }
  const summary = {
    steps: steps.map(({ label, views }) =>
      views[PRIMARY_VIEWPORT_ID]
        ? {
            label,
            primary: describeView(views[PRIMARY_VIEWPORT_ID]),
            secondary: describeView(views[SECONDARY_VIEWPORT_ID]),
          }
        : { label, ...views }
    ),
    runtimeErrors: page.runtimeErrors,
  };
  if (failures.length > 0) {
    throw new Error(`${failures.join('; ')}\n${JSON.stringify(summary, null, 2)}`);
  }
  return summary;
});

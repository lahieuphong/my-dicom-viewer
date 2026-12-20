import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderViewportIfAlive } from '../../src/lib/viewer/safeRender.ts';

test('a live engine renders the viewport; a missing or destroyed one does not', () => {
  const rendered = [];
  const engine = { hasBeenDestroyed: false, renderViewport: (id) => rendered.push(id) };
  renderViewportIfAlive(engine, 'A');
  renderViewportIfAlive({ ...engine, hasBeenDestroyed: true }, 'B');
  renderViewportIfAlive(null, 'C');
  assert.deepEqual(rendered, ['A']);
});

test('an engine that throws while rendering is ignored', () => {
  assert.doesNotThrow(() =>
    renderViewportIfAlive(
      {
        renderViewport: () => {
          throw new Error('Viewport A does not exist');
        },
      },
      'A'
    )
  );
});

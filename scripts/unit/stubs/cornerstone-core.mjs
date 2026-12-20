// Stand-in for @cornerstonejs/core in unit tests, which run without a
// browser. Export only what modules under test import at load time.
export function getEnabledElement() {
  return undefined;
}

// Cornerstone's event target; tests dispatch the events modules listen for.
export const eventTarget = new EventTarget();

// The event names modules under test refer to.
export const Enums = {
  Events: {
    CAMERA_MODIFIED: 'CORNERSTONE_CAMERA_MODIFIED',
    IMAGE_RENDERED: 'CORNERSTONE_IMAGE_RENDERED',
    STACK_NEW_IMAGE: 'CORNERSTONE_STACK_NEW_IMAGE',
  },
};

// Constructed only when a module under test renders; tests that import such
// a module without rendering never create one.
export class RenderingEngine {
  constructor(id) {
    this.id = id;
  }
}

// No viewport is enabled in unit tests; tests pass their own viewport lookup.
export function getEnabledElementByViewportId() {
  return undefined;
}

export class StackViewport {}

// Tests replace jumpToSlice to stand in for Cornerstone's image loading.
export const utilities = {
  async jumpToSlice() {
    throw new Error('jumpToSlice is not stubbed by this test.');
  },
};

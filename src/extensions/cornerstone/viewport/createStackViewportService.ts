'use client';

import { initCornerstone } from '@/lib/cornerstone/init';
import { getRenderingEngine, RENDERER_ID } from '@/lib/cornerstone/renderer';
import { showViewportImage } from '@/lib/viewer/imageNavigation';
import { showPaneStack } from '@/lib/viewer/paneStack';
import {
  mountStackViewport,
  unmountStackViewport,
} from '@/lib/viewer/stackViewportLifecycle';

import {
  StackViewportService,
  type StackViewportServiceOptions,
} from './stackViewportService';

/**
 * A viewer's stack viewport service. Its panes share the rendering engine
 * and the tool group, which is what lets tools and Image Slice Sync work
 * across the grid.
 */
export function createStackViewportService(options?: StackViewportServiceOptions) {
  return new StackViewportService({
    initialize: initCornerstone,
    enable: (viewportId, element) => {
      const engine = getRenderingEngine(RENDERER_ID);
      const disable = () => unmountStackViewport(engine, viewportId, element);
      try {
        return { viewport: mountStackViewport(engine, viewportId, element), disable };
      } catch (error) {
        disable();
        throw error;
      }
    },
    showStack: showPaneStack,
    showImage: showViewportImage,
  }, options);
}

import {
  getEnabledElementByViewportId,
  StackViewport,
} from '@cornerstonejs/core';

import type { CommandManager, Dispose, ViewportService } from '@/platform/core';
import { showViewportImage } from '@/lib/viewer/imageNavigation';
import {
  readViewportInvert,
  resetViewportView,
  rotateViewportClockwise,
  toggleViewportFlipHorizontal,
  toggleViewportInvert,
} from '@/lib/viewer/viewportActions';

import type { CornerstoneCommandSchema } from './index';

/** The stack viewport shown under an id, if one is enabled now. */
export function findStackViewport(viewportId: string): StackViewport | null {
  const viewport = getEnabledElementByViewportId(viewportId)?.viewport;
  return viewport instanceof StackViewport ? viewport : null;
}

/** Clockwise quarter turns for a rotation in degrees. */
export function quarterTurns(degrees: number): number {
  if (!Number.isInteger(degrees / 90)) {
    throw new Error(`Viewport rotation must be a multiple of 90 degrees: ${degrees}`);
  }
  return (((degrees / 90) % 4) + 4) % 4;
}

export type ViewportCommandOptions = {
  /** Finds a pane's Cornerstone viewport; tests pass their own. */
  getViewport?: (viewportId: string) => StackViewport | null;
  /**
   * Owns some of the panes. An image move on one of those goes through it,
   * so its snapshot follows; other panes (the primary) move directly.
   */
  viewportService?: Pick<ViewportService, 'getSnapshot' | 'setImageIndex'>;
};

/**
 * Registers the view commands every pane shares (rotate, flip, invert, Reset
 * View, image index) on a viewer's command manager; the returned function
 * unregisters them.
 * A command for a pane without a viewport does nothing, and a viewport that
 * is mounting or unmounting may ignore it: the toolbar runs them best-effort.
 */
export function registerViewportCommands(
  commands: CommandManager<CornerstoneCommandSchema>,
  { getViewport = findStackViewport, viewportService }: ViewportCommandOptions = {}
): Dispose {
  const onViewport =
    (action: (viewport: StackViewport) => void) =>
    ({ viewportId }: { viewportId: string }) => {
      const viewport = getViewport(viewportId);
      if (!viewport) return;
      try {
        action(viewport);
      } catch {
        // The viewport is being mounted or torn down.
      }
    };

  const unregister = [
    commands.register('viewport.rotate', (input) => {
      const turns = quarterTurns(input.degrees);
      onViewport((viewport) => {
        for (let turn = 0; turn < turns; turn += 1) rotateViewportClockwise(viewport);
      })(input);
    }),
    commands.register('viewport.flipHorizontal', onViewport(toggleViewportFlipHorizontal)),
    commands.register('viewport.toggleInvert', ({ viewportId }) => {
      const viewport = getViewport(viewportId);
      if (!viewport) return false;
      try {
        return toggleViewportInvert(viewport);
      } catch {
        try {
          return readViewportInvert(viewport);
        } catch {
          return false;
        }
      }
    }),
    commands.register('viewport.reset', onViewport(resetViewportView)),
    commands.register('viewport.setImageIndex', ({ viewportId, imageIndex }) => {
      if (!Number.isInteger(imageIndex) || imageIndex < 0) return false;
      if (viewportService?.getSnapshot(viewportId)) {
        return viewportService.setImageIndex(viewportId, imageIndex);
      }
      const viewport = getViewport(viewportId);
      if (!viewport || imageIndex >= viewport.getImageIds().length) return false;
      return showViewportImage(viewport, imageIndex);
    }),
  ];
  return () => {
    for (const dispose of unregister) dispose();
  };
}

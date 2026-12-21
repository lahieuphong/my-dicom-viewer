import {
  CommandManager,
  type CommandSpec,
} from '@/platform/core';

import type { ToolID } from '../tools';

export type CornerstoneCommandSchema = {
  /** Gives the tool the primary mouse button in every pane. */
  'tool.activate': CommandSpec<{ toolId: ToolID }>;
  'viewport.rotate': CommandSpec<{
    viewportId: string;
    degrees: number;
  }>;
  'viewport.flipHorizontal': CommandSpec<{ viewportId: string }>;
  /** Whether the pane is inverted afterwards; false without a viewport. */
  'viewport.toggleInvert': CommandSpec<{ viewportId: string }, boolean>;
  'viewport.reset': CommandSpec<{ viewportId: string }>;
  /** Whether the pane moved: false without a viewport or for an index outside its stack. */
  'viewport.setImageIndex': CommandSpec<
    {
      viewportId: string;
      imageIndex: number;
    },
    boolean
  >;
  /**
   * Opens or closes Cine on the pane, paused either way; `open` picks the
   * state instead of toggling it. Only the primary pane has Cine.
   */
  'cine.toggle': CommandSpec<{ viewportId: string; open?: boolean }>;
  /**
   * Plays or pauses Cine; whether it plays afterwards. Play needs Cine open
   * on a prepared stack.
   */
  'cine.setPlaying': CommandSpec<{ viewportId: string; playing: boolean }, boolean>;
  /** Cine's rate in frames per second, clamped to what Cine supports. */
  'cine.setFrameRate': CommandSpec<{ viewportId: string; fps: number }>;
  /**
   * Shows the measurement in a pane and selects it; the measurement records
   * which pane and image. Resolves once no jump is left to run.
   */
  'measurement.jumpTo': CommandSpec<{ annotationUID: string }>;
};

/** Creates a command registry scoped to one ViewerRuntime. */
export function createCornerstoneCommandManager() {
  return new CommandManager<CornerstoneCommandSchema>();
}

export { findStackViewport, registerViewportCommands } from './viewportCommands';

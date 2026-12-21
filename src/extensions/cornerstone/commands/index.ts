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
  'cine.toggle': CommandSpec<{ viewportId: string }>;
  'viewport.capture': CommandSpec<{ viewportId: string }, Blob | void>;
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

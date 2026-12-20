import {
  CommandManager,
  type CommandSpec,
} from '@/platform/core';

export type CornerstoneCommandSchema = {
  'viewport.activateTool': CommandSpec<{
    viewportId: string;
    toolId: string;
  }>;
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
  'measurement.jumpTo': CommandSpec<{
    viewportId: string;
    annotationUID: string;
  }>;
};

/** Creates a command registry scoped to one ViewerRuntime. */
export function createCornerstoneCommandManager() {
  return new CommandManager<CornerstoneCommandSchema>();
}

export { findStackViewport, registerViewportCommands } from './viewportCommands';

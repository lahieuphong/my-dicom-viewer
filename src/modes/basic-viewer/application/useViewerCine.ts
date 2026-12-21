// Cine of the basic-viewer mode's primary pane.
'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { clampCineFps } from '@/constants/cine';
import { VIEWPORT_ID } from '@/constants/viewport';
import {
  useCine,
  type CineViewState,
  type CornerstoneCommandSchema,
} from '@/extensions/cornerstone';
import type { CommandManager } from '@/platform/core';

/**
 * Cine on the primary pane, the only pane that has it: whether its panel is
 * open, whether it plays and at which rate (useCinePlayback holds those two),
 * and the preparation that decodes the stack before Play is offered
 * (useCine). Cine is enabled while the panel is open on a loaded, shown
 * stack of a series that is not read-only; playback stops whenever it is
 * not, and a read-only series closes the panel.
 *
 * Registers the commands that change it: `cine.toggle`, `cine.setPlaying`
 * and `cine.setFrameRate`.
 */
export function useViewerCine({
  commands,
  viewportEl,
  stackKey,
  stackLoading,
  imageAvailable,
  readOnly,
  isPlaying,
  setIsPlaying,
  fps,
  setFps,
}: {
  /** The viewer's commands; null until the viewer's runtime exists. */
  commands: CommandManager<CornerstoneCommandSchema> | null;
  viewportEl: HTMLDivElement | null;
  /** The series the pane shows: a new one is prepared again. */
  stackKey: string;
  stackLoading: boolean;
  imageAvailable: boolean;
  /** An SR is open or being created. */
  readOnly: boolean;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  fps: number;
  setFps: (fps: number) => void;
}): CineViewState {
  const [open, setOpen] = useState(false);
  const enabled = open && !stackLoading && imageAvailable && !readOnly;
  const preparation = useCine({
    enabled,
    element: viewportEl,
    fps,
    isPlaying,
    stackKey,
  });
  const interactionLocked =
    open &&
    !readOnly &&
    (stackLoading ||
      !imageAvailable ||
      preparation.phase === 'idle' ||
      preparation.phase === 'preparing');

  useEffect(() => {
    if (!enabled && isPlaying) setIsPlaying(false);
  }, [enabled, isPlaying, setIsPlaying]);

  useEffect(() => {
    if (open && readOnly) setOpen(false);
  }, [open, readOnly]);

  // Whether Play would start playback now, as the Play button offers it.
  const playableRef = useRef(false);
  useLayoutEffect(() => {
    playableRef.current = enabled && preparation.phase === 'ready';
  });

  useEffect(() => {
    if (!commands) return;
    const unregister = [
      commands.register('cine.toggle', ({ viewportId, open: wanted }) => {
        if (viewportId !== VIEWPORT_ID) return;
        // As in OHIF, Cine opens and closes paused.
        setIsPlaying(false);
        setOpen((current) => wanted ?? !current);
      }),
      commands.register('cine.setPlaying', ({ viewportId, playing }) => {
        if (viewportId !== VIEWPORT_ID) return false;
        if (playing && !playableRef.current) return false;
        setIsPlaying(playing);
        return playing;
      }),
      commands.register('cine.setFrameRate', ({ viewportId, fps: framesPerSecond }) => {
        if (viewportId !== VIEWPORT_ID || !Number.isFinite(framesPerSecond)) return;
        setFps(clampCineFps(framesPerSecond));
      }),
    ];
    return () => {
      for (const dispose of unregister) dispose();
    };
  }, [commands, setFps, setIsPlaying]);

  return { open, isPlaying, fps, interactionLocked, preparation };
}

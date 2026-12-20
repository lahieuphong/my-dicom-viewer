// The current frame and cine state of the basic-viewer mode's primary pane.
'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { DEFAULT_CINE_FPS } from '@/constants/cine';
import type { CornerstoneCommandSchema } from '@/extensions/cornerstone';
import { imageIndexForFrame } from '@/lib/viewer/imageNavigation';
import type { CommandManager } from '@/platform/core';

/**
 * Whether cine plays and at which rate. handleViewportFrameIndexChange
 * passes the viewport's image changes to the frame state, except during
 * cine: the overlay and the stack scrollbar follow STACK_NEW_IMAGE
 * themselves, so a cine tick does not rerender the whole workspace.
 */
export function useCinePlayback(setCurrentFrameBatched: (frame: number) => void) {
  const [fps, setFps] = useState(DEFAULT_CINE_FPS);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(isPlaying);

  useLayoutEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const handleViewportFrameIndexChange = useCallback(
    (frame: number) => {
      if (!isPlayingRef.current) setCurrentFrameBatched(frame);
    },
    [setCurrentFrameBatched]
  );

  return { fps, setFps, isPlaying, setIsPlaying, handleViewportFrameIndexChange };
}

type FrameViewport = {
  getImageIds?: () => string[];
  getCurrentImageIdIndex?: () => number;
};

/**
 * Keeps the frame state on the primary viewport's image (once a viewport is
 * published and whenever cine stops) and returns the handler that moves the
 * viewport to a one-based frame through the `viewport.setImageIndex`
 * command. The handler resolves with whether the viewport moved; the frame
 * state is put back if it did not.
 */
export function useViewportFrameNavigation({
  viewportId,
  viewportInstance,
  viewportCommands,
  isPlaying,
  setCurrentFrame,
}: {
  viewportId: string;
  viewportInstance: FrameViewport | null;
  viewportCommands: CommandManager<CornerstoneCommandSchema> | null;
  isPlaying: boolean;
  setCurrentFrame: (frame: number) => void;
}) {
  useEffect(() => {
    if (isPlaying || !viewportInstance) return;
    try {
      const imageIndex = viewportInstance.getCurrentImageIdIndex?.();
      if (Number.isInteger(imageIndex) && Number(imageIndex) >= 0) {
        setCurrentFrame(Number(imageIndex) + 1);
      }
    } catch {}
  }, [isPlaying, setCurrentFrame, viewportInstance]);

  return useCallback(
    async (frameOneBased: number) => {
      if (!viewportInstance || !viewportCommands) return false;

      const imageIds = viewportInstance.getImageIds?.() ?? [];
      const targetIndex = imageIndexForFrame(
        Array.isArray(imageIds) ? imageIds.length : 0,
        frameOneBased
      );
      if (targetIndex === null) return false;

      setCurrentFrame(targetIndex + 1);
      const moved = await viewportCommands
        .execute('viewport.setImageIndex', { viewportId, imageIndex: targetIndex })
        .catch(() => false);
      if (moved) return true;

      const currentIndex = viewportInstance.getCurrentImageIdIndex?.();
      if (typeof currentIndex === 'number' && currentIndex >= 0) {
        setCurrentFrame(currentIndex + 1);
      }
      return false;
    },
    [setCurrentFrame, viewportCommands, viewportId, viewportInstance]
  );
}

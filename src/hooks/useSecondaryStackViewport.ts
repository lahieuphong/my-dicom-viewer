'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { CommandManager, MaybePromise, ViewportService } from '@/platform/core';
import type { CornerstoneCommandSchema } from '@/extensions/cornerstone/commands';
import {
  StackViewportError,
  type StackViewportFailure,
} from '@/extensions/cornerstone/viewport/stackViewportService';
import { useViewportSnapshot } from '@/extensions/cornerstone/viewport/useViewportSnapshot';
import { useStackScrollWheel } from '@/hooks/useStackScrollWheel';
import { imageIndexForFrame } from '@/lib/viewer/imageNavigation';

type UseSecondaryStackViewportOptions = {
  viewportId: string;
  imageIds: readonly string[];
  stackKey: string;
  /** The viewer's viewport service; null until the viewer's runtime exists. */
  viewportService: ViewportService<HTMLDivElement> | null;
  viewportCommands: CommandManager<CornerstoneCommandSchema> | null;
};

const PANE_ERROR_MESSAGES: Record<StackViewportFailure, string> = {
  mount: 'Không thể khởi tạo viewport phụ.',
  empty: 'Series này không có ảnh DICOM để hiển thị.',
  load: 'Không thể tải stack DICOM.',
  render: 'Ảnh chưa render hoàn tất. Vui lòng thử lại bố cục.',
};

function paneErrorMessage(error: unknown) {
  return error instanceof StackViewportError
    ? PANE_ERROR_MESSAGES[error.reason]
    : PANE_ERROR_MESSAGES.load;
}

// The service reports a pane's failures in its snapshot.
function ignoreRejection(result: MaybePromise<unknown>) {
  void Promise.resolve(result).catch(() => {});
}

/**
 * One additional stack pane of the grid, owned by the viewer's viewport
 * service: this hook mounts the pane's element, shows the series in it and
 * reads its loading state, failure and current image from the service. The
 * scrollbar moves it through the `viewport.setImageIndex` command.
 */
export function useSecondaryStackViewport({
  viewportId,
  imageIds,
  stackKey,
  viewportService,
  viewportCommands,
}: UseSecondaryStackViewportOptions) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const snapshot = useViewportSnapshot(viewportService, viewportId);
  const viewportEl = snapshot?.mountTarget ?? null;
  // The series map rebuilds the array without changing its images, so the
  // stack reloads on a change of images, not of array.
  const imageIdsSignature = useMemo(() => imageIds.join('\u001f'), [imageIds]);

  useEffect(() => {
    const element = elementRef.current;
    if (!viewportService || !element) return;
    ignoreRejection(viewportService.mount({ viewportId, mountTarget: element }));
    return () => {
      ignoreRejection(viewportService.unmount(viewportId));
    };
  }, [viewportId, viewportService]);

  useEffect(() => {
    if (!viewportService || !viewportEl) return;
    ignoreRejection(
      viewportService.setDisplaySet(viewportId, {
        displaySetInstanceUID: stackKey,
        seriesInstanceUID: stackKey,
        imageIds: Array.from(imageIds),
        initialImageIdIndex: 0,
      })
    );
  }, [imageIdsSignature, stackKey, viewportEl, viewportId, viewportService]);

  useStackScrollWheel(viewportEl, stackKey);

  const error =
    snapshot?.status === 'error' ? paneErrorMessage(snapshot.error) : null;
  const imageAvailable =
    snapshot?.status === 'ready' &&
    snapshot.displaySet?.displaySetInstanceUID === stackKey;
  const imageCount = snapshot?.imageCount ?? 0;

  const onFrameChange = useCallback(
    async (frameOneBased: number) => {
      const imageIndex = imageIndexForFrame(imageCount, frameOneBased);
      if (!viewportCommands || imageIndex === null) return false;
      return viewportCommands.execute('viewport.setImageIndex', {
        viewportId,
        imageIndex,
      });
    },
    [imageCount, viewportCommands, viewportId]
  );

  return {
    elementRef,
    viewportEl,
    currentFrame: (snapshot?.imageIndex ?? 0) + 1,
    loading: !error && !imageAvailable,
    imageAvailable,
    error,
    onFrameChange,
  };
}

export default useSecondaryStackViewport;

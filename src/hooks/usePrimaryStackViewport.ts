'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { RenderingEngine } from '@cornerstonejs/core';

import { VIEWPORT_ID } from '@/constants/viewport';
import { findStackViewport } from '@/extensions/cornerstone/commands/viewportCommands';
import { isStackAttached } from '@/extensions/cornerstone/viewport/stackViewportService';
import { useViewportSnapshotSelector } from '@/extensions/cornerstone/viewport/useViewportSnapshot';
import { getRenderingEngine, RENDERER_ID } from '@/lib/cornerstone/renderer';
import type {
  MaybePromise,
  RegisteredDisplaySet,
  ViewportService,
  ViewportSnapshot,
} from '@/platform/core';

/** The stack the viewport shows, published once it is set. */
export type AttachedStack = {
  seriesId: string;
  imageIds: readonly string[];
};

type PaneView = Omit<ViewportSnapshot<HTMLDivElement>, 'imageIndex'> | undefined;

// Everything but the current image: the pane's frame reaches the viewer
// through onFrameIndexChange, which pauses during cine, so an image change
// must not rerender the whole viewer.
function withoutImageIndex(snapshot: ViewportSnapshot<HTMLDivElement> | undefined): PaneView {
  if (!snapshot) return undefined;
  const { imageIndex: _imageIndex, ...view } = snapshot;
  return view;
}

function sameView(previous: PaneView, next: PaneView) {
  if (previous === next) return true;
  if (!previous || !next) return false;
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const key of keys) {
    if (previous[key as keyof typeof previous] !== next[key as keyof typeof next]) return false;
  }
  return true;
}

// The service reports a pane's failures in its snapshot.
function ignoreRejection(result: MaybePromise<unknown>) {
  void Promise.resolve(result).catch(() => {});
}

/**
 * The primary pane, owned by the viewer's viewport service like every other
 * pane: this hook mounts the pane's element and shows the selected series
 * in it, at its pending navigation's image when it has one, keeping the
 * current image when the same series' images change.
 *
 * The viewport is published (viewportInstance, viewportEl) once the pane has
 * shown a first series, and stays published across series switches;
 * attachedStack follows each set stack. Image changes go to
 * onFrameIndexChange once the stack is set.
 */
export function usePrimaryStackViewport({
  elRef,
  selectedSeriesId,
  mergedSeriesMap,
  onFrameIndexChange,
  getInitialImageIndex,
  viewportService,
}: {
  elRef: RefObject<HTMLDivElement | null>;
  selectedSeriesId: string;
  mergedSeriesMap: Record<string, { files: string[]; metadata: any }>;
  onFrameIndexChange?: (frame: number) => void;
  /** The image a newly selected series opens at; the first one by default. */
  getInitialImageIndex?: (seriesId: string) => number | null | undefined;
  /** The viewer's viewport service; null until the viewer's runtime exists. */
  viewportService: ViewportService<HTMLDivElement> | null;
}) {
  const renderingEngineRef = useRef<RenderingEngine | null>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const observedElementRef = useRef<HTMLDivElement | null>(null);
  const onFrameIndexChangeRef = useRef(onFrameIndexChange);
  const getInitialImageIndexRef = useRef(getInitialImageIndex);
  // The series and image last shown, so a remounted pane reopens there.
  const lastShownRef = useRef<{ seriesId: string; imageIndex: number } | null>(null);

  // The pane's element mounts and unmounts with the workspace, which only
  // happens when this component renders; mirror it into state so the pane
  // follows it.
  useLayoutEffect(() => {
    onFrameIndexChangeRef.current = onFrameIndexChange;
    getInitialImageIndexRef.current = getInitialImageIndex;
    const current = elRef.current;
    if (current !== observedElementRef.current) {
      observedElementRef.current = current;
      setElement(current);
    }
  });

  const view = useViewportSnapshotSelector(
    viewportService,
    VIEWPORT_ID,
    withoutImageIndex,
    sameView
  );
  const mountTarget = view?.mountTarget ?? null;

  useEffect(() => {
    if (!viewportService || !element) return;
    ignoreRejection(viewportService.mount({ viewportId: VIEWPORT_ID, mountTarget: element }));
    return () => {
      ignoreRejection(viewportService.unmount(VIEWPORT_ID));
    };
  }, [element, viewportService]);

  useEffect(() => {
    if (mountTarget) renderingEngineRef.current = getRenderingEngine(RENDERER_ID);
  }, [mountTarget]);

  useEffect(() => {
    if (!viewportService) return;
    return viewportService.subscribe((event) => {
      if (event.type !== 'changed' || event.snapshot.viewportId !== VIEWPORT_ID) return;
      const { displaySet, imageIndex } = event.snapshot;
      if (!displaySet || !isStackAttached(event.snapshot)) return;
      lastShownRef.current = { seriesId: displaySet.displaySetInstanceUID, imageIndex };
      try {
        onFrameIndexChangeRef.current?.(imageIndex + 1);
      } catch {}
    });
  }, [viewportService]);

  const imageFilesJson = useMemo(() => {
    try {
      return JSON.stringify(mergedSeriesMap?.[selectedSeriesId]?.files ?? []);
    } catch {
      return '[]';
    }
  }, [selectedSeriesId, mergedSeriesMap]);

  useEffect(() => {
    if (!viewportService || !mountTarget || !selectedSeriesId) return;

    // Read now: a pending navigation is meant for the series selected in
    // this render. A pane remounted on the series it showed reopens at the
    // image it showed; the service keeps the image of a pane that shows the
    // series already (preservePresentation).
    let imageIndex: number | undefined;
    const remounted = !viewportService.getSnapshot(VIEWPORT_ID)?.displaySet;
    if (remounted && lastShownRef.current?.seriesId === selectedSeriesId) {
      imageIndex = lastShownRef.current.imageIndex;
    } else {
      try {
        imageIndex = getInitialImageIndexRef.current?.(selectedSeriesId) ?? undefined;
      } catch {}
    }

    const displaySet: RegisteredDisplaySet = {
      displaySetInstanceUID: selectedSeriesId,
      seriesInstanceUID: selectedSeriesId,
      imageIds: JSON.parse(imageFilesJson),
      initialImageIdIndex: 0,
    };
    ignoreRejection(
      viewportService.setDisplaySet(VIEWPORT_ID, displaySet, {
        imageIndex,
        preservePresentation: true,
      })
    );
  }, [imageFilesJson, mountTarget, selectedSeriesId, viewportService]);

  // A pane without a display set was just mounted: it is published again
  // once it has shown one.
  const unpublished = !mountTarget || !view?.displaySet;
  const settled =
    !unpublished && (view?.status === 'ready' || view?.status === 'error');
  const [publishedElement, setPublishedElement] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (unpublished) setPublishedElement(null);
    else if (settled) setPublishedElement(mountTarget);
  }, [mountTarget, settled, unpublished]);

  const viewportEl =
    mountTarget && publishedElement === mountTarget ? mountTarget : null;
  const viewportInstance = useMemo(
    () => (viewportEl ? findStackViewport(VIEWPORT_ID) : null),
    [viewportEl]
  );

  const attachedDisplaySet =
    view?.displaySet && isStackAttached(view) ? view.displaySet : null;
  const attachedStack = useMemo<AttachedStack | null>(
    () =>
      attachedDisplaySet
        ? {
            seriesId: attachedDisplaySet.displaySetInstanceUID,
            imageIds: attachedDisplaySet.imageIds,
          }
        : null,
    [attachedDisplaySet]
  );

  return { renderingEngineRef, viewportInstance, viewportEl, attachedStack };
}

export default usePrimaryStackViewport;

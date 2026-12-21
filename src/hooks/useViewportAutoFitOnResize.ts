'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { StackViewport } from '@cornerstonejs/core';

import { fitViewportToElement } from '@/lib/viewer/fitViewport';
import { isViewportCameraUserModified } from '@/lib/viewer/viewportCameraInteraction';

type UseViewportAutoFitOnResizeArgs = {
  viewportEl: HTMLDivElement | null;
  viewportInstance: StackViewport | null;
  viewportId: string;
  enabled?: boolean;
  resizeSignal?: unknown;
};

const VIEWER_GRID_SELECTOR = '.viewer-workspace-grid';
const VIEWPORT_GRID_SELECTOR = '[data-viewport-grid]';
const RESIZE_SETTLE_DELAY_MS = 80;

// The engine that renders the viewport; null once it was destroyed.
function readRenderingEngine(viewport: StackViewport) {
  try {
    return viewport.getRenderingEngine() ?? null;
  } catch {
    return null;
  }
}

function isPanelResizeActive(viewportEl: HTMLElement) {
  const grid = viewportEl.closest<HTMLElement>(VIEWER_GRID_SELECTOR);
  return grid?.dataset.panelResizing === 'true';
}

function getViewportGridLayout(viewportEl: HTMLElement) {
  return (
    viewportEl.closest<HTMLElement>(VIEWPORT_GRID_SELECTOR)?.dataset.layout ??
    '1x1'
  );
}

export function useViewportAutoFitOnResize({
  viewportEl,
  viewportInstance,
  viewportId,
  enabled = true,
  resizeSignal,
}: UseViewportAutoFitOnResizeArgs) {
  const frameRef = useRef<number | null>(null);
  const trailingTimerRef = useRef<number | null>(null);
  const forceNextFitRef = useRef(false);
  const lastSizeRef = useRef<{ width: number; height: number } | null>(null);
  const lastGridLayoutRef = useRef<string | null>(null);
  const panelResizePendingRef = useRef(false);

  const fitViewport = useCallback(() => {
    frameRef.current = null;
    if (!enabled || !viewportEl || !viewportInstance) return;

    // Cornerstone clears its backing canvas when resize() changes its dimensions.
    // Keep the current frame CSS-scaled while a panel is actively being dragged,
    // then perform one real resize after the layout has settled.
    if (isPanelResizeActive(viewportEl)) {
      panelResizePendingRef.current = true;
      forceNextFitRef.current = true;
      return;
    }

    const width = Math.round(viewportEl.clientWidth);
    const height = Math.round(viewportEl.clientHeight);
    if (width <= 0 || height <= 0) return;

    const gridLayout = getViewportGridLayout(viewportEl);
    const layoutChanged =
      lastGridLayoutRef.current !== null &&
      lastGridLayoutRef.current !== gridLayout;
    lastGridLayoutRef.current = gridLayout;

    const previousSize = lastSizeRef.current;
    const forceFit = forceNextFitRef.current;
    forceNextFitRef.current = false;
    if (
      !forceFit &&
      !layoutChanged &&
      previousSize?.width === width &&
      previousSize?.height === height
    ) {
      return;
    }
    lastSizeRef.current = { width, height };

    fitViewportToElement({
      element: viewportEl,
      engine: readRenderingEngine(viewportInstance),
      viewport: viewportInstance,
      viewportId,
      previousSize,
      mode:
        layoutChanged && !isViewportCameraUserModified(viewportEl)
          ? 'fit-image'
          : 'preserve-camera',
    });
    panelResizePendingRef.current = false;
  }, [enabled, viewportEl, viewportId, viewportInstance]);

  const scheduleFit = useCallback((force = false) => {
    if (force) forceNextFitRef.current = true;
    if (frameRef.current != null) return;
    frameRef.current = window.requestAnimationFrame(fitViewport);
  }, [fitViewport]);

  const scheduleSettledFit = useCallback(() => {
    if (trailingTimerRef.current != null) {
      window.clearTimeout(trailingTimerRef.current);
    }
    trailingTimerRef.current = window.setTimeout(() => {
      trailingTimerRef.current = null;
      if (viewportEl && isPanelResizeActive(viewportEl)) {
        panelResizePendingRef.current = true;
        forceNextFitRef.current = true;
        return;
      }
      scheduleFit(true);
    }, RESIZE_SETTLE_DELAY_MS);
  }, [scheduleFit, viewportEl]);

  const clearScheduledFit = useCallback(() => {
    if (frameRef.current != null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (trailingTimerRef.current != null) {
      window.clearTimeout(trailingTimerRef.current);
      trailingTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled || !viewportEl || !viewportInstance) return;

    if (lastGridLayoutRef.current === null) {
      lastGridLayoutRef.current = getViewportGridLayout(viewportEl);
    }
    scheduleFit();

    const gridEl = viewportEl.closest<HTMLElement>(VIEWER_GRID_SELECTOR);

    const handleResize = () => {
      if (isPanelResizeActive(viewportEl)) {
        panelResizePendingRef.current = true;
        forceNextFitRef.current = true;
        clearScheduledFit();
        return;
      }

      // ResizeObserver may fire every frame during a grid transition. Waiting
      // for a quiet window avoids repeatedly clearing the WebGL canvas.
      scheduleSettledFit();
    };

    const handlePanelResizeStateChange = () => {
      if (isPanelResizeActive(viewportEl)) {
        panelResizePendingRef.current = true;
        forceNextFitRef.current = true;
        clearScheduledFit();
        return;
      }

      if (!panelResizePendingRef.current) return;
      scheduleSettledFit();
    };

    const mutationObserver =
      gridEl && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(handlePanelResizeStateChange)
        : null;
    if (mutationObserver && gridEl) {
      mutationObserver.observe(gridEl, {
        attributes: true,
        attributeFilter: ['data-panel-resizing'],
      });
    }

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', handleResize);
      return () => {
        window.removeEventListener('resize', handleResize);
        mutationObserver?.disconnect();
        clearScheduledFit();
      };
    }

    const observer = new ResizeObserver(handleResize);
    observer.observe(viewportEl);

    return () => {
      observer.disconnect();
      mutationObserver?.disconnect();
      clearScheduledFit();
    };
  }, [
    clearScheduledFit,
    enabled,
    scheduleFit,
    scheduleSettledFit,
    viewportEl,
    viewportInstance,
  ]);

  useEffect(() => {
    if (!enabled || !viewportEl || !viewportInstance) return;
    scheduleSettledFit();
  }, [enabled, resizeSignal, scheduleSettledFit, viewportEl, viewportInstance]);
}

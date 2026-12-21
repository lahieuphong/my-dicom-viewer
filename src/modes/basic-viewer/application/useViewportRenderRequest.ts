// Render requests of the basic-viewer mode.
'use client';

import { useCallback, useEffect, useRef } from 'react';

import { VIEWPORT_ID } from '@/constants/viewport';
import { renderViewportById } from '@/lib/viewer/safeRender';

/**
 * Returns a function that asks a pane (the primary one by default) to render
 * on its next frame. Requests made after the viewer unmounted are dropped.
 * Call this hook before the viewer's other hooks: on unmount its cleanup
 * then runs before theirs, which may still request a render.
 */
export function useViewportRenderRequest() {
  const unmountedRef = useRef(false);
  useEffect(() => {
    // React StrictMode runs setup -> cleanup -> setup in development while
    // preserving refs. Reset here so the second setup is a live viewer again.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  return useCallback((viewportId: string = VIEWPORT_ID) => {
    if (!unmountedRef.current) renderViewportById(viewportId);
  }, []);
}

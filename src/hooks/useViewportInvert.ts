'use client';

import { useEffect, useState } from 'react';
import { Enums, type StackViewport } from '@cornerstonejs/core';

import {
  readViewportInvert,
  VIEW_INVERT_EVENT,
  VIEW_RESET_EVENT,
} from '@/lib/viewer/viewportActions';

/**
 * Whether a pane's image is inverted, for the toolbar. Invert is a property
 * of the viewport, not React state: this reads it again whenever the viewer
 * changes it (Invert, Reset View) and whenever the viewport shows a new stack
 * (setStack resets presentation properties). False while the pane has no
 * image ready; an image may start inverted (MONOCHROME1), which is read once
 * it is ready.
 */
export function useViewportInvert({
  viewport,
  stackKey = null,
  ready,
}: {
  viewport: StackViewport | null;
  /** Identifies the attached stack. A new stack must not inherit stale state. */
  stackKey?: string | null;
  ready: boolean;
}): boolean {
  const [isInverted, setIsInverted] = useState(false);

  useEffect(() => {
    const readInvert = () => {
      try {
        setIsInverted(Boolean(ready && viewport && readViewportInvert(viewport)));
      } catch {
        // A viewport can disappear while a new stack is being attached.
        setIsInverted(false);
      }
    };

    readInvert();
    const element = viewport?.element;
    if (!element) return;
    const events = [Enums.Events.VIEWPORT_NEW_IMAGE_SET, VIEW_INVERT_EVENT, VIEW_RESET_EVENT];
    for (const event of events) element.addEventListener(event, readInvert);
    return () => {
      for (const event of events) element.removeEventListener(event, readInvert);
    };
  }, [ready, stackKey, viewport]);

  return isInverted;
}

export default useViewportInvert;

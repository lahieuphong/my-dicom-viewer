'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

// Going back alone can take a tenth of a second. The overlay shows this long
// before it starts, so the spinner reads as a transition, not a flicker.
const MIN_OVERLAY_MS = 500;
// history.back() fires popstate almost at once when there is an entry to go
// back to; without one it does nothing.
const NO_HISTORY_TIMEOUT_MS = 1000;

/**
 * Goes back one history entry behind the full-screen loading overlay, the way
 * opening a study shows it on the way in.
 *
 * The overlay normally ends with the page: the next page renders without this
 * header. It also ends when the new URL renders a page that keeps this header,
 * when there is no entry to go back to, and when the browser restores this
 * page from its back/forward cache.
 */
export function useBackNavigation() {
  const router = useRouter();
  const [isGoingBack, setIsGoingBack] = useState(false);
  // The URL being left; null when not going back.
  const fromHrefRef = useRef<string | null>(null);
  const cancelPendingRef = useRef<() => void>(() => {});

  const stopGoingBack = useCallback(() => {
    cancelPendingRef.current();
    cancelPendingRef.current = () => {};
    fromHrefRef.current = null;
    setIsGoingBack(false);
  }, []);

  const goBack = useCallback(() => {
    // A second back() while the first is under way would skip an entry.
    if (fromHrefRef.current !== null) return;
    fromHrefRef.current = window.location.href;
    setIsGoingBack(true);

    let noHistoryTimer = 0;
    const onPopState = () => window.clearTimeout(noHistoryTimer);

    // The overlay is painted well before the next page's work (tearing down
    // the viewer, rendering the list) starts.
    const navigateTimer = window.setTimeout(() => {
      window.addEventListener('popstate', onPopState, { once: true });
      noHistoryTimer = window.setTimeout(stopGoingBack, NO_HISTORY_TIMEOUT_MS);
      router.back();
    }, MIN_OVERLAY_MS);

    cancelPendingRef.current = () => {
      window.clearTimeout(navigateTimer);
      window.clearTimeout(noHistoryTimer);
      window.removeEventListener('popstate', onPopState);
    };
  }, [router, stopGoingBack]);

  // A page that keeps this header (the same page under the new URL)
  // re-renders it once the new URL is shown.
  useEffect(() => {
    if (fromHrefRef.current !== null && window.location.href !== fromHrefRef.current) {
      stopGoingBack();
    }
  });

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) stopGoingBack();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      cancelPendingRef.current();
    };
  }, [stopGoingBack]);

  return { isGoingBack, goBack };
}

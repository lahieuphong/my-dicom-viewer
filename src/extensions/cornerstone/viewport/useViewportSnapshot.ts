'use client';

import { useCallback, useSyncExternalStore } from 'react';

import type { ViewportService, ViewportSnapshot } from '@/platform/core';

/**
 * The snapshot a viewport service holds for one pane, rerendering when it
 * changes. Undefined without a service or while the pane is not mounted.
 */
export function useViewportSnapshot<TMountTarget>(
  service: ViewportService<TMountTarget> | null,
  viewportId: string
): ViewportSnapshot<TMountTarget> | undefined {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!service) return () => {};
      return service.subscribe((event) => {
        const changedId =
          event.type === 'changed' ? event.snapshot.viewportId : event.viewportId;
        if (changedId === viewportId) onChange();
      });
    },
    [service, viewportId]
  );
  const getSnapshot = useCallback(
    () => service?.getSnapshot(viewportId),
    [service, viewportId]
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => undefined);
}

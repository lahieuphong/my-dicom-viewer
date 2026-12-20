'use client';

import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';

import type { ViewportService, ViewportSnapshot } from '@/platform/core';

type Snapshot<TMountTarget> = ViewportSnapshot<TMountTarget> | undefined;

/**
 * What `select` reads from the snapshot a viewport service holds for one
 * pane, rerendering only when that changes (`isEqual`). `select` receives
 * undefined without a service or while the pane is not mounted; pass a
 * stable function.
 */
export function useViewportSnapshotSelector<TMountTarget, TSelected>(
  service: ViewportService<TMountTarget> | null,
  viewportId: string,
  select: (snapshot: Snapshot<TMountTarget>) => TSelected,
  isEqual: (previous: TSelected, next: TSelected) => boolean = Object.is
): TSelected {
  const cache = useRef<{ snapshot: Snapshot<TMountTarget>; selected: TSelected } | null>(
    null
  );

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

  const getSelected = useCallback(() => {
    const snapshot = service?.getSnapshot(viewportId);
    const cached = cache.current;
    if (cached && cached.snapshot === snapshot) return cached.selected;
    const selected = select(snapshot);
    if (cached && isEqual(cached.selected, selected)) {
      cache.current = { snapshot, selected: cached.selected };
      return cached.selected;
    }
    cache.current = { snapshot, selected };
    return selected;
  }, [isEqual, select, service, viewportId]);

  // The server has no panes; React needs the same value on every call.
  const serverSelected = useMemo(() => select(undefined), [select]);
  const getServerSelected = useCallback(() => serverSelected, [serverSelected]);

  return useSyncExternalStore(subscribe, getSelected, getServerSelected);
}

function identity<T>(snapshot: T) {
  return snapshot;
}

/**
 * The snapshot a viewport service holds for one pane, rerendering when it
 * changes. Undefined without a service or while the pane is not mounted.
 */
export function useViewportSnapshot<TMountTarget>(
  service: ViewportService<TMountTarget> | null,
  viewportId: string
): Snapshot<TMountTarget> {
  return useViewportSnapshotSelector(service, viewportId, identity<Snapshot<TMountTarget>>);
}

// The viewport service of the grid's secondary panes: each pane's mount,
// stack loading, failure and current image, behind one owner.
'use client';

import { Enums as CoreEnums, type StackViewport } from '@cornerstonejs/core';

import type {
  Dispose,
  MountViewportOptions,
  RegisteredDisplaySet,
  SetDisplaySetOptions,
  ViewportService,
  ViewportServiceEvent,
  ViewportSnapshot,
} from '@/platform/core';
import { createCancellingQueue } from '@/lib/utils/asyncQueues';
import type { PaneStackResult, showPaneStack } from '@/lib/viewer/paneStack';

export type StackViewportSnapshot = ViewportSnapshot<HTMLDivElement>;

/** Why a pane shows no image: see StackViewportError. */
export type StackViewportFailure = 'mount' | 'empty' | 'load' | 'render';

const FAILURE_MESSAGES: Record<StackViewportFailure, string> = {
  mount: 'The stack viewport could not be enabled.',
  empty: 'The display set has no images.',
  load: 'The stack could not be loaded.',
  render: 'The stack did not finish rendering.',
};

/** The error a pane's snapshot holds when its status is 'error'. */
export class StackViewportError extends Error {
  readonly reason: StackViewportFailure;

  constructor(reason: StackViewportFailure, cause?: unknown) {
    super(FAILURE_MESSAGES[reason], cause === undefined ? undefined : { cause });
    this.name = 'StackViewportError';
    this.reason = reason;
  }
}

/** A stack viewport enabled on an element, and how to disable it. */
export type EnabledStackViewport = {
  viewport: StackViewport;
  disable: () => void;
};

export type StackViewportServiceOptions = {
  /**
   * Panes whose final render does not wait for the other panes' renders:
   * the primary pane, which the viewer shows first.
   */
  renderAlone?: readonly string[];
};

/** What the service does through Cornerstone; tests pass fakes. */
export type StackViewportServiceDependencies = {
  /** Resolves once viewports can be enabled. */
  initialize: () => Promise<unknown>;
  /** Enables a stack viewport on the element, undoing it if that throws. */
  enable: (viewportId: string, element: HTMLDivElement) => EnabledStackViewport;
  showStack: typeof showPaneStack;
  /** Moves the viewport to an image; resolves with whether it moved. */
  showImage: (viewport: StackViewport, imageIndex: number) => Promise<boolean>;
};

type Pane = {
  element: HTMLDivElement;
  enabled: EnabledStackViewport | null;
  /** One stack load at a time; a new one cancels the load before it. */
  loads: ReturnType<typeof createCancellingQueue>;
  snapshot: StackViewportSnapshot;
  stopFollowingImages: Dispose | null;
};

function currentImageIndex(viewport: StackViewport): number | null {
  try {
    const imageIndex = viewport.getCurrentImageIdIndex();
    return Number.isInteger(imageIndex) && imageIndex >= 0 ? imageIndex : null;
  } catch {
    return null;
  }
}

/**
 * Whether a pane's stack is set: it is ready, or only its first render did
 * not finish (the viewport may still draw it later).
 */
export function isStackAttached({ status, error }: Pick<ViewportSnapshot, 'status' | 'error'>) {
  return (
    status === 'ready' ||
    (status === 'error' && error instanceof StackViewportError && error.reason === 'render')
  );
}

function clampImageIndex(imageIndex: number | undefined, imageCount: number) {
  const index = Number.isInteger(imageIndex) ? Number(imageIndex) : 0;
  return Math.min(Math.max(0, imageCount - 1), Math.max(0, index));
}

/**
 * Owns the stack viewports it mounts: enabling and disabling them on the
 * shared rendering engine, loading one display set at a time into each, and
 * a snapshot per pane of its status ('mounting', then 'ready', 'loading' or
 * 'error'), its display set, its current image and why it failed.
 *
 * Panes render through one pool of WebGL contexts, so the final render of
 * each load is ordered across the panes (except those in `renderAlone`);
 * DICOM loading stays independent, so one slow request does not block
 * every pane.
 */
export class StackViewportService implements ViewportService<HTMLDivElement> {
  private readonly dependencies: StackViewportServiceDependencies;
  private readonly renderAlone: ReadonlySet<string>;
  private readonly panes = new Map<string, Pane>();
  private readonly listeners = new Set<
    (event: ViewportServiceEvent<HTMLDivElement>) => void
  >();
  private renderTail: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(
    dependencies: StackViewportServiceDependencies,
    { renderAlone = [] }: StackViewportServiceOptions = {}
  ) {
    this.dependencies = dependencies;
    this.renderAlone = new Set(renderAlone);
  }

  /**
   * Mounts a pane on `mountTarget`, replacing the pane mounted under that id
   * before. A failed mount resolves: the snapshot holds the error.
   */
  async mount({
    viewportId,
    mountTarget,
  }: MountViewportOptions<HTMLDivElement>): Promise<void> {
    if (this.disposed) throw new Error('StackViewportService has been disposed');

    const previous = this.panes.get(viewportId);
    if (previous) this.release(previous);

    const pane: Pane = {
      element: mountTarget,
      enabled: null,
      loads: createCancellingQueue(),
      snapshot: { viewportId, status: 'mounting', imageIndex: 0, imageCount: 0 },
      stopFollowingImages: null,
    };
    this.panes.set(viewportId, pane);
    this.emit({ type: 'changed', snapshot: pane.snapshot });

    try {
      await this.dependencies.initialize();
      if (!this.owns(viewportId, pane)) return;
      pane.enabled = this.dependencies.enable(viewportId, mountTarget);
      pane.stopFollowingImages = this.followImages(viewportId, pane);
      this.update(viewportId, pane, { status: 'ready', mountTarget });
    } catch (cause) {
      this.update(viewportId, pane, {
        status: 'error',
        error: new StackViewportError('mount', cause),
      });
    }
  }

  unmount(viewportId: string): void {
    const pane = this.panes.get(viewportId);
    if (!pane) return;
    this.panes.delete(viewportId);
    this.release(pane);
    this.emit({ type: 'removed', viewportId });
  }

  /**
   * Shows a display set in a mounted pane, starting at `options.imageIndex`
   * or its initial image; a pane that is not mounted ignores it. With
   * `preservePresentation`, a pane already given the same display set (its
   * images changed) keeps its current image and view instead. Resolves once
   * the stack rendered, failed or was replaced.
   */
  async setDisplaySet(
    viewportId: string,
    displaySet: RegisteredDisplaySet,
    options: SetDisplaySetOptions = {}
  ): Promise<void> {
    const pane = this.panes.get(viewportId);
    const viewport = pane?.enabled?.viewport;
    if (!pane || !viewport) return;

    const imageIds = Array.from(displaySet.imageIds);
    const keepCurrentImage = Boolean(
      options.preservePresentation &&
        pane.snapshot.displaySet?.displaySetInstanceUID ===
          displaySet.displaySetInstanceUID
    );
    const imageIndex = clampImageIndex(
      keepCurrentImage
        ? pane.snapshot.imageIndex
        : (options.imageIndex ?? displaySet.initialImageIdIndex),
      imageIds.length
    );
    this.update(viewportId, pane, {
      status: 'loading',
      displaySet,
      imageIndex,
      imageCount: imageIds.length,
      error: undefined,
    });

    await pane.loads.run(async (isCancelled) => {
      const fail = (reason: StackViewportFailure, cause?: unknown) => {
        if (isCancelled()) return;
        this.update(viewportId, pane, {
          status: 'error',
          error: new StackViewportError(reason, cause),
        });
      };

      if (imageIds.length === 0) return fail('empty');

      let shown: PaneStackResult | null;
      try {
        shown = await this.dependencies.showStack({
          viewport,
          viewportId,
          imageIds,
          index: imageIndex,
          keepCurrentImage,
          isCancelled,
          renderPhase: this.renderAlone.has(viewportId)
            ? undefined
            : (render) => this.orderRender(render),
        });
      } catch (cause) {
        return fail('load', cause);
      }
      if (!shown || isCancelled()) return;
      if (shown.outcome === 'failed') return fail('load');
      if (!shown.rendered) return fail('render');

      this.update(viewportId, pane, {
        status: 'ready',
        imageIndex: currentImageIndex(viewport) ?? imageIndex,
      });
    });
  }

  /**
   * Moves a pane whose stack is set to an image of it, even if its first
   * render did not finish. The snapshot moves first, and back to the
   * viewport's image if the viewport did not.
   */
  async setImageIndex(viewportId: string, imageIndex: number): Promise<boolean> {
    const pane = this.panes.get(viewportId);
    const viewport = pane?.enabled?.viewport;
    if (!pane || !viewport || !isStackAttached(pane.snapshot)) return false;
    if (
      !Number.isInteger(imageIndex) ||
      imageIndex < 0 ||
      imageIndex >= pane.snapshot.imageCount
    ) {
      return false;
    }

    const previousIndex = pane.snapshot.imageIndex;
    this.update(viewportId, pane, { imageIndex });
    const moved = await this.dependencies.showImage(viewport, imageIndex);
    if (!moved) {
      this.update(viewportId, pane, {
        imageIndex: currentImageIndex(viewport) ?? previousIndex,
      });
    }
    return moved;
  }

  getSnapshot(viewportId: string): StackViewportSnapshot | undefined {
    return this.panes.get(viewportId)?.snapshot;
  }

  subscribe(listener: (event: ViewportServiceEvent<HTMLDivElement>) => void): Dispose {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Unmounts every pane; the viewer's runtime calls it when it goes away. */
  dispose(): void {
    if (this.disposed) return;
    for (const viewportId of Array.from(this.panes.keys())) this.unmount(viewportId);
    this.disposed = true;
    this.listeners.clear();
  }

  private owns(viewportId: string, pane: Pane) {
    return this.panes.get(viewportId) === pane;
  }

  private release(pane: Pane) {
    pane.loads.cancel();
    pane.stopFollowingImages?.();
    pane.stopFollowingImages = null;
    try {
      pane.enabled?.disable();
    } catch {
      // The engine is already gone.
    }
    pane.enabled = null;
  }

  /** Keeps the snapshot's image on the one Cornerstone shows. */
  private followImages(viewportId: string, pane: Pane): Dispose {
    const onNewImage = (event: Event) => {
      const detailIndex = (event as CustomEvent<{ imageIdIndex?: number }>).detail
        ?.imageIdIndex;
      const viewport = pane.enabled?.viewport;
      const imageIndex = Number.isInteger(detailIndex)
        ? Number(detailIndex)
        : viewport
          ? currentImageIndex(viewport)
          : null;
      if (imageIndex !== null) this.update(viewportId, pane, { imageIndex });
    };

    const eventName = CoreEnums.Events.STACK_NEW_IMAGE;
    pane.element.addEventListener(eventName, onNewImage);
    return () => pane.element.removeEventListener(eventName, onNewImage);
  }

  private orderRender(render: () => Promise<boolean>): Promise<boolean> {
    const rendered = this.renderTail.then(render);
    this.renderTail = rendered.catch(() => {});
    return rendered;
  }

  private update(
    viewportId: string,
    pane: Pane,
    changes: Partial<Omit<StackViewportSnapshot, 'viewportId'>>
  ) {
    if (!this.owns(viewportId, pane)) return;
    const current = pane.snapshot;
    const changed = (Object.keys(changes) as (keyof typeof changes)[]).some(
      (key) => current[key] !== changes[key]
    );
    if (!changed) return;

    pane.snapshot = { ...current, ...changes };
    this.emit({ type: 'changed', snapshot: pane.snapshot });
  }

  private emit(event: ViewportServiceEvent<HTMLDivElement>) {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(event);
      } catch (error) {
        // One listener must not stop the others or the pane's lifecycle.
        console.error('[viewport] A viewport listener threw:', error);
      }
    }
  }
}

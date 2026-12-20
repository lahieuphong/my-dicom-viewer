import type {
  RegisteredDisplaySet,
  SetDisplaySetOptions,
  ViewportId,
  ViewportSnapshot,
} from '../domain';
import type { Disposable, Dispose, MaybePromise } from './disposable';

export type ViewportServiceEvent<TMountTarget = unknown> =
  | { type: 'changed'; snapshot: ViewportSnapshot<TMountTarget> }
  | { type: 'removed'; viewportId: ViewportId };

export interface MountViewportOptions<TMountTarget = unknown> {
  viewportId: ViewportId;
  mountTarget: TMountTarget;
}

/**
 * Exclusive owner of viewport mount, display-set attachment and teardown.
 * The mount target is generic so the core does not depend on HTMLElement.
 */
export interface ViewportService<TMountTarget = unknown> extends Disposable {
  mount(options: MountViewportOptions<TMountTarget>): MaybePromise<void>;
  unmount(viewportId: ViewportId): MaybePromise<void>;
  setDisplaySet(
    viewportId: ViewportId,
    displaySet: RegisteredDisplaySet,
    options?: SetDisplaySetOptions
  ): MaybePromise<void>;
  /** Resolves with whether the viewport moved to the image. */
  setImageIndex(viewportId: ViewportId, imageIndex: number): MaybePromise<boolean>;
  getSnapshot(viewportId: ViewportId): ViewportSnapshot<TMountTarget> | undefined;
  subscribe(listener: (event: ViewportServiceEvent<TMountTarget>) => void): Dispose;
}

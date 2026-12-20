import type { RegisteredDisplaySet } from './display-set';

export type ViewportId = string;

export type ViewportStatus =
  | 'unmounted'
  | 'mounting'
  | 'ready'
  | 'loading'
  | 'error'
  | 'disposed';

export interface ViewportSnapshot<TMountTarget = unknown> {
  viewportId: ViewportId;
  status: ViewportStatus;
  /** Where the viewport renders, once it is mounted there. */
  mountTarget?: TMountTarget;
  displaySet?: RegisteredDisplaySet;
  imageIndex: number;
  imageCount: number;
  error?: unknown;
}

export interface SetDisplaySetOptions {
  imageIndex?: number;
  preservePresentation?: boolean;
}

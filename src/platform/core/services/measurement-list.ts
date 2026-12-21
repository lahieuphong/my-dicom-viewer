import type { Dispose, MeasurementService } from '../contracts';
import type { Measurement } from '../domain';

/** A whole new list, or a function of the current one, as React's setState takes. */
export type MeasurementListUpdate<TData = unknown> =
  | Measurement<TData>[]
  | ((current: Measurement<TData>[]) => Measurement<TData>[]);

function sameMeasurements<TData>(
  left: readonly Measurement<TData>[],
  right: readonly Measurement<TData>[]
): boolean {
  return (
    left.length === right.length &&
    left.every((measurement, index) => measurement === right[index])
  );
}

/**
 * The measurements a MeasurementService holds, as one array in the service's
 * order. The array keeps its identity until the service changes, so a UI can
 * read it as an external store (subscribe and getSnapshot).
 *
 * update() writes a whole list as service writes: it removes what left the
 * list, upserts each measurement the service does not already hold, and
 * notifies once. It expects a service that applies a write before the call
 * returns, as InMemoryMeasurementService does. Once disposed, the list
 * ignores updates, so a request that finishes after its viewer is gone does
 * not reach a disposed service.
 */
export class MeasurementList<TData = unknown> {
  private readonly service: MeasurementService<TData>;
  private snapshot: Measurement<TData>[] | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly stopListening: Dispose;
  private writing = false;
  private changedWhileWriting = false;
  private disposed = false;

  constructor(service: MeasurementService<TData>) {
    this.service = service;
    this.stopListening = service.subscribe(() => this.handleServiceChange());
  }

  readonly getSnapshot = (): Measurement<TData>[] => {
    this.snapshot ??= this.service.getAll();
    return this.snapshot;
  };

  readonly subscribe = (listener: () => void): Dispose => {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  update(update: MeasurementListUpdate<TData>): void {
    if (this.disposed) return;
    const current = this.getSnapshot();
    const next = typeof update === 'function' ? update(current) : update;
    if (sameMeasurements(current, next)) return;

    this.writing = true;
    try {
      const nextUIDs = new Set(next.map((measurement) => measurement.annotationUID));
      for (const measurement of current) {
        if (!nextUIDs.has(measurement.annotationUID)) {
          this.service.remove(measurement.annotationUID);
        }
      }
      for (const measurement of next) {
        if (this.service.get(measurement.annotationUID) !== measurement) {
          this.service.upsert(measurement);
        }
      }
      // An upsert keeps a stored measurement's place. A list that moves one
      // is written again from the start.
      if (!sameMeasurements(this.service.getAll(), next)) {
        this.service.clear();
        for (const measurement of next) this.service.upsert(measurement);
      }
    } finally {
      this.writing = false;
    }

    if (this.changedWhileWriting) {
      this.changedWhileWriting = false;
      this.notify();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopListening();
    this.listeners.clear();
  }

  private handleServiceChange(): void {
    this.snapshot = null;
    if (this.writing) {
      this.changedWhileWriting = true;
      return;
    }
    this.notify();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }
}

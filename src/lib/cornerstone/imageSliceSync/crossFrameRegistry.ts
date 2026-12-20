// Framework-free: slice offsets between panes in different frames of reference.

export type Offset3 = readonly [number, number, number];

/** A pane as the registry sees it: its viewport, its stack, and the patient position of the image it shows. */
export type RegistryPane = {
  key: string;
  stack: string;
  position: ArrayLike<number> | null | undefined;
};

type PairEntry = {
  firstKey: string;
  firstStack: string;
  secondStack: string;
  /** Position shown by the second pane minus position shown by the first. */
  offset: Offset3;
};

/** Identifies the stack a pane shows, so an offset is dropped when a pane loads another series. */
export function stackIdentity(imageIds: readonly string[]): string {
  return `${imageIds.length}:${imageIds[0] ?? ''}:${imageIds[imageIds.length - 1] ?? ''}`;
}

function toOffset(source: ArrayLike<number>, target: ArrayLike<number>): Offset3 | null {
  const offset: Offset3 = [
    Number(target[0]) - Number(source[0]),
    Number(target[1]) - Number(source[1]),
    Number(target[2]) - Number(source[2]),
  ];
  return offset.every(Number.isFinite) ? offset : null;
}

/**
 * Positions of two frames of reference cannot be compared, so Image Slice
 * Sync pairs the slices both panes show when the offset is first needed and
 * keeps that offset while scrolling. One entry serves both directions; it is
 * replaced when either pane shows another stack and dropped by `clear`.
 */
export function createCrossFrameRegistry() {
  const entries = new Map<string, PairEntry>();
  const pairKey = (first: string, second: string) =>
    first < second ? `${first}|${second}` : `${second}|${first}`;

  function find(source: RegistryPane, target: RegistryPane): Offset3 | null {
    const entry = entries.get(pairKey(source.key, target.key));
    if (!entry) return null;
    const sourceIsFirst = entry.firstKey === source.key;
    const sourceStack = sourceIsFirst ? entry.firstStack : entry.secondStack;
    const targetStack = sourceIsFirst ? entry.secondStack : entry.firstStack;
    if (sourceStack !== source.stack || targetStack !== target.stack) return null;
    const [x, y, z] = entry.offset;
    return sourceIsFirst ? entry.offset : [-x, -y, -z];
  }

  return {
    /**
     * The offset from the source pane's position to the target pane's,
     * recorded from the images both show now when none is registered for
     * their current stacks. Null when a position is missing.
     */
    offset(source: RegistryPane, target: RegistryPane): Offset3 | null {
      const registered = find(source, target);
      if (registered) return registered;
      if (source.position?.length !== 3 || target.position?.length !== 3) return null;
      const offset = toOffset(source.position, target.position);
      if (!offset) return null;
      entries.set(pairKey(source.key, target.key), {
        firstKey: source.key,
        firstStack: source.stack,
        secondStack: target.stack,
        offset,
      });
      return offset;
    },
    clear() {
      entries.clear();
    },
  };
}

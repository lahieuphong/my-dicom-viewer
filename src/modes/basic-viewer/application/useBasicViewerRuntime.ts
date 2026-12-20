// The per-viewer runtime of the basic-viewer mode.
'use client';

import { useEffect, useId, useState } from 'react';

import { createBasicViewerRuntime, type BasicViewerRuntime } from '../runtime';

/**
 * The viewer's runtime, created when the viewer mounts and disposed when it
 * unmounts. Null before that: React may mount a component twice in
 * development, and a disposed runtime cannot be used again.
 */
export function useBasicViewerRuntime(): BasicViewerRuntime | null {
  const reactId = useId();
  const [runtime, setRuntime] = useState<BasicViewerRuntime | null>(null);

  useEffect(() => {
    const created = createBasicViewerRuntime(`basic-viewer${reactId}`);
    setRuntime(created);
    return () => {
      created.dispose().catch((error) => {
        console.warn('[viewer] The viewer runtime was not disposed cleanly:', error);
      });
    };
  }, [reactId]);

  return runtime;
}

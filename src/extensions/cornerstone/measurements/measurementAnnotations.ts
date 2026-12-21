import {
  annotation as csAnnotation,
  utilities as csToolsUtilities,
} from '@cornerstonejs/tools';

import { cancelActiveAnnotationInteraction } from '@/lib/cornerstone/annotationInteraction';
import { ensureAnnotationAvailable } from '@/lib/cornerstone/annotations';
import { selectMeasurementAnnotation } from '@/lib/cornerstone/measurementStyles';
import {
  isAnnotationRemovalTombstoned,
  safeAddAnnotation,
} from '@/lib/viewer/annotationHelpers';
import type {
  MeasurementAnnotations,
  RegisteredAnnotation,
} from '@/lib/viewer/measurementNavigation';

function findAnnotation(annotationUID: string): RegisteredAnnotation | null {
  try {
    return (csAnnotation.state as any)?.getAnnotation?.(annotationUID) ?? null;
  } catch {
    return null;
  }
}

/** Measurement navigation's view of Cornerstone's annotations. */
export const cornerstoneMeasurementAnnotations: MeasurementAnnotations<HTMLDivElement> = {
  find: findAnnotation,
  waitFor: (annotationUID, waitMs) => ensureAnnotationAvailable(annotationUID, waitMs),
  attach: (annotation, element) => safeAddAnnotation(annotation, element),
  select(annotationUID) {
    try {
      selectMeasurementAnnotation(annotationUID);
    } catch {}
  },
  isRemoved: isAnnotationRemovalTombstoned,
  cancelInteraction: cancelActiveAnnotationInteraction,
  render(element) {
    try {
      csToolsUtilities.triggerAnnotationRender(element);
    } catch {}
  },
};

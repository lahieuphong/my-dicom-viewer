// Navigating the viewer to a measurement; framework-free.

import { areImageStacksEqual } from '@/lib/cornerstone/helpers';
import { resolveMeasurementImageIndex } from '@/lib/viewer/measurementImageIndex';

/** The measurement fields navigation reads. */
export type NavigableMeasurement = {
  annotationUID: string;
  metadata?: {
    seriesUID?: string;
    reportSeriesUID?: string;
    viewportId?: string;
    frameIndex?: number;
    referencedImageId?: string;
    imageId?: string;
  } | null;
  data?: { referencedImageId?: unknown; imageId?: unknown } | null;
};

/** An annotation in Cornerstone's state, as far as navigation reads it. */
export type RegisteredAnnotation = {
  metadata?: { referencedImageId?: unknown; imageId?: unknown } | null;
};

/** The part of a stack viewport navigation reads and moves. */
export type NavigableViewport<TElement> = {
  readonly element: TElement;
  getImageIds(): string[];
  getCurrentImageIdIndex(): number;
  /** Cornerstone's awaitable move: the current index changes before it resolves. */
  setImageIdIndex(imageIndex: number): Promise<unknown>;
};

/** Cornerstone's annotation state and tools, as navigation uses them. */
export type MeasurementAnnotations<TElement> = {
  /** The annotation registered under the UID now, or null. */
  find(annotationUID: string): RegisteredAnnotation | null;
  /** The annotation registered now or within waitMs; null after that. */
  waitFor(annotationUID: string, waitMs: number): Promise<RegisteredAnnotation | null>;
  /** Registers the annotation on the element; resolves with whether it is. */
  attach(annotation: RegisteredAnnotation, element: TElement): Promise<boolean>;
  /** Marks the annotation selected in Cornerstone. */
  select(annotationUID: string): void;
  /** Whether the annotation is being removed. */
  isRemoved(annotationUID: string): boolean;
  /** Ends a draw or edit gesture on the element, if one is in progress. */
  cancelInteraction(element: TElement | null): void;
  /** Redraws the element's annotations. */
  render(element: TElement): void;
};

/** What navigation changes in the viewer besides Cornerstone. */
export type MeasurementNavigationViewer = {
  /** Selects the series for the primary pane and opens the report (or none). */
  showSeries(seriesUID: string, reportSeriesUID: string | null): void;
  setActiveReport(reportSeriesUID: string | null): void;
  /** Selects the measurement in the panel. */
  selectMeasurement(annotationUID: string): void;
  /** The image the primary pane opens the series at, or null for none. */
  setPendingNavigation(navigation: { seriesUID: string; imageIndex: number } | null): void;
  setCurrentFrame(frameOneBased: number): void;
  renderViewport(viewportId: string): void;
};

export type MeasurementNavigationContext<TElement> = {
  primaryViewportId: string;
  primaryElement: TElement | null;
  /** The stack viewport shown under an id, or null. */
  getViewport(viewportId: string): NavigableViewport<TElement> | null;
  /** The series' images in display order: the stack its panes show. */
  getSeriesImageIds(seriesUID: string): string[];
  annotations: MeasurementAnnotations<TElement>;
  viewer: MeasurementNavigationViewer;
  /** False once a newer navigation started; this one stops at its next step. */
  isCurrent(): boolean;
};

/**
 * Shows a measurement and selects it. The paths below are tried in order;
 * each either finishes the navigation or falls through to the next:
 *
 * 1. The pane the measurement was drawn in, if it is not the primary pane
 *    and shows the measurement's series (split layouts open one series in
 *    several panes, so the image alone cannot tell which pane it was).
 * 2. The primary pane, when it shows the measurement's series: change its
 *    image (or keep it, when it is already shown).
 * 3. Another series: record the measured image as the pending navigation
 *    and select the series; the primary pane opens it there. Only this path
 *    leaves a navigation pending, and none of them sets a stack.
 *
 * Images change with setImageIdIndex, which keeps the camera, VOI, rotation
 * and flip. A measurement whose series has no images is left alone, as there
 * is no image to show it on. After each await the navigation stops once a
 * newer one started (isCurrent), and nothing is selected for a measurement
 * that is being removed.
 */
export async function navigateToMeasurement<TElement>(
  measurement: NavigableMeasurement,
  context: MeasurementNavigationContext<TElement>
): Promise<void> {
  const { annotations, viewer, isCurrent, primaryViewportId, primaryElement } = context;
  const annotationUID = String(measurement?.annotationUID ?? '');
  if (!annotationUID || annotations.isRemoved(annotationUID)) return;

  annotations.cancelInteraction(primaryElement);

  const isStale = () => !isCurrent() || annotations.isRemoved(annotationUID);
  const seriesUID = String(measurement.metadata?.seriesUID ?? '');
  const reportSeriesUID = String(measurement.metadata?.reportSeriesUID ?? '') || null;
  if (!seriesUID) return;

  const imageIds = context.getSeriesImageIds(seriesUID);
  if (imageIds.length === 0) return;
  const liveAnnotation = annotations.find(annotationUID);
  const desiredIndex = resolveMeasurementImageIndex(measurement, imageIds, liveAnnotation);

  // Registers the annotation on `element`: `known`, else the one that is
  // registered now or within waitMs. Resolves with whether it is registered,
  // or null once a newer navigation took over.
  const attachAnnotation = async (
    element: TElement | null,
    waitMs: number,
    known: RegisteredAnnotation | null = null
  ): Promise<boolean | null> => {
    const instance =
      known ?? (await annotations.waitFor(annotationUID, waitMs).catch(() => null));
    if (!isCurrent()) return null;
    if (!instance || !element) return false;
    let attached = false;
    try {
      attached = await annotations.attach(instance, element);
    } catch {}
    return isCurrent() ? attached : null;
  };
  // Only an annotation Cornerstone knows is selected in the panel.
  const selectInPanel = () => {
    if (annotations.find(annotationUID)) viewer.selectMeasurement(annotationUID);
  };

  // 1. The pane the measurement was drawn in.
  const showInRecordedPane = async (): Promise<boolean> => {
    const recordedViewportId = String(measurement.metadata?.viewportId ?? primaryViewportId);
    if (recordedViewportId === primaryViewportId) return false;
    try {
      const viewport = context.getViewport(recordedViewportId);
      if (!viewport || !areImageStacksEqual(viewport.getImageIds(), imageIds)) {
        return false;
      }
      const { element } = viewport;
      annotations.cancelInteraction(element);

      if (viewport.getCurrentImageIdIndex() !== desiredIndex) {
        await viewport.setImageIdIndex(desiredIndex);
        if (!isCurrent()) return true;
      }

      const attached = await attachAnnotation(element, 800, liveAnnotation);
      if (attached === null) return true;
      if (!attached) return false;
      if (isStale()) return true;
      annotations.select(annotationUID);
      viewer.setActiveReport(reportSeriesUID);
      selectInPanel();
      annotations.render(element);
      viewer.renderViewport(recordedViewportId);
      return true;
    } catch {
      // The primary-pane paths below recover if the recorded pane no longer
      // shows this series.
      return false;
    }
  };

  // 2. The primary pane, when it shows the series.
  const showInPrimaryPane = async (): Promise<boolean> => {
    try {
      const viewport = context.getViewport(primaryViewportId);
      const shownImageIds = viewport?.getImageIds() ?? [];
      if (
        !viewport ||
        shownImageIds.length === 0 ||
        !areImageStacksEqual(shownImageIds, imageIds)
      ) {
        return false;
      }

      if (viewport.getCurrentImageIdIndex() !== desiredIndex) {
        await viewport.setImageIdIndex(desiredIndex);
        if (!isCurrent()) return true;
      }
      // setImageIdIndex sets the current index before it loads the image,
      // so it already holds unless another navigation took over.
      const confirmedIndex = viewport.getCurrentImageIdIndex();
      if (isStale()) return true;
      if (confirmedIndex !== desiredIndex) return false;

      const attached = await attachAnnotation(
        viewport.element ?? primaryElement,
        800,
        liveAnnotation
      );
      if (attached === null) return true;
      if (attached) annotations.select(annotationUID);
      if (isStale()) return true;
      viewer.showSeries(seriesUID, reportSeriesUID);
      selectInPanel();
      if (isStale()) return true;
      // The pane shows the measured image: nothing is left to open.
      viewer.setPendingNavigation(null);
      viewer.setCurrentFrame(desiredIndex + 1);
      viewer.renderViewport(primaryViewportId);
      return true;
    } catch {
      return false;
    }
  };

  // 3. Another series.
  const openSeries = async () => {
    if (isStale()) return;
    viewer.setPendingNavigation({ seriesUID, imageIndex: desiredIndex });
    viewer.showSeries(seriesUID, reportSeriesUID);

    const attached = await attachAnnotation(primaryElement, 1500);
    if (attached === null) return;
    if (attached) annotations.select(annotationUID);
    if (isStale()) return;
    if (attached) {
      selectInPanel();
      if (isStale()) return;
    }
    viewer.setCurrentFrame(desiredIndex + 1);
    viewer.renderViewport(primaryViewportId);
  };

  if (await showInRecordedPane()) return;
  if (await showInPrimaryPane()) return;
  await openSeries();
}

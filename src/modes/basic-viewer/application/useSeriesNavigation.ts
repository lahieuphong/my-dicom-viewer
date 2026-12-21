// The primary pane's series selection in the basic-viewer mode.
'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

import type { PendingSeriesNavigation } from './useSelectedSeriesLoading';
import { selectDefaultSeriesUID, type SeriesMapEntry } from './useSeriesLoader';

/**
 * The series the primary pane is asked to show, and the image it opens at.
 * A navigation (a measurement, an SR or the series sidebar) records its
 * series and image in pendingSeriesNavigationRef before it selects the
 * series; the pane opens the series there (getPendingNavigationIndex) and
 * useSelectedSeriesLoading clears the record once the image is shown. No
 * record outlives its study. While no series is selected, the study's
 * default series is, once the series list has loaded.
 *
 * The sidebar opens a series at its first image with cine stopped; on a
 * phone it also closes the series drawer.
 */
export function useSeriesNavigation({
  studyUID,
  seriesMap,
  loadingSeries,
  selectedSeries,
  setSelectedSeries,
  setIsPlaying,
  setCurrentFrame,
}: {
  studyUID: string;
  seriesMap: Record<string, SeriesMapEntry>;
  loadingSeries: boolean;
  selectedSeries: string;
  setSelectedSeries: Dispatch<SetStateAction<string>>;
  setIsPlaying: (playing: boolean) => void;
  setCurrentFrame: (frame: number) => void;
}) {
  const pendingSeriesNavigationRef = useRef<PendingSeriesNavigation | null>(null);
  useEffect(() => {
    pendingSeriesNavigationRef.current = null;
  }, [studyUID]);

  useEffect(() => {
    if (loadingSeries || selectedSeries || Object.keys(seriesMap).length === 0) return;
    const defaultSeries = selectDefaultSeriesUID(seriesMap);
    if (defaultSeries) setSelectedSeries(defaultSeries);
  }, [loadingSeries, selectedSeries, seriesMap, setSelectedSeries]);

  const getPendingNavigationIndex = useCallback((seriesUID: string) => {
    const pending = pendingSeriesNavigationRef.current;
    return pending?.seriesUID === seriesUID ? pending.imageIndex : null;
  }, []);

  const [mobileSeriesOpen, setMobileSeriesOpen] = useState(false);

  const selectImageSeries = useCallback(
    (seriesUID: string) => {
      pendingSeriesNavigationRef.current = { seriesUID, imageIndex: 0 };
      setIsPlaying(false);
      setCurrentFrame(1);
      setSelectedSeries(seriesUID);
    },
    [setCurrentFrame, setIsPlaying, setSelectedSeries]
  );

  const selectMobileImageSeries = useCallback(
    (seriesUID: string) => {
      selectImageSeries(seriesUID);
      setMobileSeriesOpen(false);
    },
    [selectImageSeries]
  );

  return {
    pendingSeriesNavigationRef,
    getPendingNavigationIndex,
    selectImageSeries,
    selectMobileImageSeries,
    mobileSeriesOpen,
    setMobileSeriesOpen,
  };
}

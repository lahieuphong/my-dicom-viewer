// Which series the basic-viewer mode's panes show.
'use client';

import { useCallback, useEffect, useState } from 'react';

import type { SeriesMapEntry } from './useSeriesLoader';

/**
 * The series of the active pane and the series every pane shows, as the
 * viewport grid reports them. trackedSeriesUID is the active pane's series,
 * or the selected one until the grid reports (or when it reports a series
 * this study does not have): the measurement panel and SR creation follow it.
 */
export function useWorkspaceSeries({
  selectedSeries,
  seriesMap,
}: {
  selectedSeries: string;
  seriesMap: Record<string, SeriesMapEntry>;
}) {
  const [activeSeriesUID, setActiveSeriesUID] = useState(selectedSeries);
  const [visibleSeriesUIDs, setVisibleSeriesUIDs] = useState<string[]>(
    selectedSeries ? [selectedSeries] : []
  );

  // An unchanged list keeps its array, so its consumers do not run again.
  const handleVisibleSeriesChange = useCallback((seriesUIDs: string[]) => {
    const next = Array.from(new Set(seriesUIDs.filter(Boolean)));
    setVisibleSeriesUIDs((current) =>
      current.length === next.length &&
      current.every((seriesUID, index) => seriesUID === next[index])
        ? current
        : next
    );
  }, []);

  useEffect(() => {
    setActiveSeriesUID((current) =>
      current && seriesMap[current] ? current : selectedSeries
    );
  }, [seriesMap, selectedSeries]);

  return {
    trackedSeriesUID: activeSeriesUID || selectedSeries,
    visibleSeriesUIDs,
    setActiveSeriesUID,
    handleVisibleSeriesChange,
  };
}

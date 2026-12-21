// Transitional implementation for the basic-viewer mode.
'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  listPanelMeasurements,
  notifyStudyReportsSkipped,
  resolveSeriesFromImageId as resolveSeriesUIDFromImageId,
  useBasicViewerRuntime,
  useBatchedFrameState,
  useCinePlayback,
  useHiddenMeasurements,
  useMeasurementList,
  useMeasurementNavigation,
  useMeasurementRemoval,
  useMeasurementSelection,
  useMeasurementSelectionStyles,
  useSelectedSeriesLoading,
  useSeriesLoader,
  useSeriesNavigation,
  useSrCreateDialog,
  useStructuredReports,
  useStudyMeta,
  useViewerCine,
  useViewerToolMode,
  useViewportFrameNavigation,
  useViewportRenderRequest,
  useWorkspaceSeries,
} from './application';
import { getMeasurementList } from './runtime';

import { VIEWPORT_ID } from '@/constants/viewport';

import { ViewerWorkspace, useViewerLayout } from '@/extensions/default';
import {
  useImageReadiness,
  useMeasurementBridge,
  useMeasurements,
  usePrimaryStackViewport,
  useStackScrollWheel,
  useStackVoiPersistence,
  useViewportAutoFitOnResize,
} from '@/extensions/cornerstone';
import { useSrExport } from '@/extensions/dicom-sr';

import { hasActiveAnnotationInteraction } from '@/lib/cornerstone/annotationInteraction';

import { isAnnotationRemovalTombstoned } from '@/lib/viewer/annotationHelpers';

const BasicViewerImplementation = ({ studyUID }: { studyUID: string }) => {
  const viewportId = VIEWPORT_ID;

  // ==============================
  // 🔧 State
  // ==============================
  const elRef = useRef<HTMLDivElement | null>(null);

  // First, so its unmount cleanup runs before every other effect's here.
  const safeRenderViewport = useViewportRenderRequest();

  const {
    currentFrame,
    setCurrentFrame,
    setCurrentFrameBatched,
  } = useBatchedFrameState(1);

  const {
    fps,
    setFps,
    isPlaying,
    setIsPlaying,
    handleViewportFrameIndexChange,
  } = useCinePlayback(setCurrentFrameBatched);

  const { hiddenMeasurements, toggleVisibility, forgetMeasurement } =
    useHiddenMeasurements(studyUID, isAnnotationRemovalTombstoned);

  const [mobileMeasurementsOpen, setMobileMeasurementsOpen] = useState(false);

  const studyMeta = useStudyMeta(studyUID);

  const {
    seriesMap,
    studyReports,
    selectedSeries,
    setSelectedSeries,
    loadingSeries,
    seriesError,
  } = useSeriesLoader(studyUID);

  const {
    pendingSeriesNavigationRef,
    getPendingNavigationIndex,
    selectImageSeries,
    selectMobileImageSeries,
    mobileSeriesOpen,
    setMobileSeriesOpen,
  } = useSeriesNavigation({
    studyUID,
    seriesMap,
    loadingSeries,
    selectedSeries,
    setSelectedSeries,
    setIsPlaying,
    setCurrentFrame,
  });

  const mergedSeriesMap = seriesMap;
  const {
    trackedSeriesUID,
    visibleSeriesUIDs,
    setActiveSeriesUID,
    handleVisibleSeriesChange,
  } = useWorkspaceSeries({ selectedSeries, seriesMap: mergedSeriesMap });

  // Refs that track mutable things used inside stable handlers
  const mergedSeriesMapRef = useRef(mergedSeriesMap);
  useEffect(() => {
    mergedSeriesMapRef.current = mergedSeriesMap;
  }, [mergedSeriesMap]);


  // ---------- Primary pane ----------
  // The runtime's viewport service owns every pane; its commands run the
  // toolbar (tools, Cine and the view actions Reset View, Rotate, Flip,
  // Invert), the scrollbars on any pane and the jumps to measurements.
  const runtime = useBasicViewerRuntime();
  const commands = runtime?.commands ?? null;

  // A series opened for a navigation (a measurement, an SR or the sidebar)
  // starts at the requested image instead of jumping there after the first.
  const {
    viewportInstance,
    viewportEl,
    attachedStack,
  } = usePrimaryStackViewport({
    elRef,
    selectedSeriesId: selectedSeries,
    mergedSeriesMap,
    onFrameIndexChange: handleViewportFrameIndexChange,
    getInitialImageIndex: getPendingNavigationIndex,
    viewportService: runtime?.viewport ?? null,
  });

  const handleViewportFrameChange = useViewportFrameNavigation({
    viewportId: VIEWPORT_ID,
    viewportInstance,
    commands,
    isPlaying,
    setCurrentFrame,
  });

  // The pane publishes the viewport once it shows its first stack;
  // useSelectedSeriesLoading settles the series from there.
  const viewportReady = Boolean(viewportInstance && viewportEl);

  // Whether the viewport displays an image of the selected series, derived
  // from Cornerstone's STACK_NEW_IMAGE/IMAGE_RENDERED events.
  const { imageReady: imageAvailable } = useImageReadiness({
    viewportEl,
    selectedSeries,
    mergedSeriesMap,
  });

  const { loadingStack } = useSelectedSeriesLoading({
    selectedSeries,
    mergedSeriesMap,
    attachedStack,
    viewportReady,
    imageAvailable,
    viewportInstance,
    pendingSeriesNavigationRef,
    setCurrentFrame,
  });

  useStackVoiPersistence({
    viewportInstance,
    viewportEl,
    stackKey: selectedSeries,
  });

  // useViewerLayout: quản lý grid + collapsed state cho sidebar & measurement panel
  const {
    gridCols,
    leftPanelWidth,
    setLeftPanelWidth,
    rightPanelWidth,
    setRightPanelWidth,
    sidebarCollapsed,
    setSidebarCollapsed,
    measurementCollapsed,
    setMeasurementCollapsed
  } = useViewerLayout();

  useViewportAutoFitOnResize({
    viewportEl,
    viewportInstance,
    viewportId,
    enabled: imageAvailable,
    resizeSignal: `${leftPanelWidth}:${rightPanelWidth}:${sidebarCollapsed}:${measurementCollapsed}`,
  });

  const resolveSeriesFromImageId = useCallback(
    (refId?: string) =>
      resolveSeriesUIDFromImageId(mergedSeriesMapRef.current || {}, refId),
    []
  );
  // -------------------------------------------------

  // The runtime's measurement service holds the list; the panel reads it here.
  const { allMeasurements, updateMeasurements, handleMeasurementsChange } =
    useMeasurementList({
      measurementList: getMeasurementList(runtime),
      studyUID,
      seriesMapRef: mergedSeriesMapRef,
    });

  const blurViewportActiveElement = useCallback(() => {
    try {
      const active = document.activeElement as HTMLElement | null;
      if (!active) return;
      // elRef là ref tới div viewport container trong component
      if (elRef.current && elRef.current.contains(active)) {
        active.blur();
        // đảm bảo focus không mất hoàn toàn — set focus vào body
        try { (document.body as HTMLElement).focus?.(); } catch {}
      }
    } catch {}
  }, []);


  // Now we can call useMeasurements and pass stable handler
  const { refreshMeasurements, updateLabel } = useMeasurements({
    element: viewportEl,
    viewportId,
    seriesInstanceUID: mergedSeriesMap[selectedSeries]?.metadata?.seriesInstanceUID,
    studyInstanceUID: studyUID,
    onMeasurementsChange: handleMeasurementsChange,
    resolveSeriesUID: resolveSeriesFromImageId,
  });

  useStackScrollWheel(viewportEl, selectedSeries);

  // ---------------- SR / measurement lists --------------
  const { loadedSrList, setLoadedSrList, activeSrId, setActiveSrId } =
    useStructuredReports(studyUID);

  const {
    selectedMeasurementUID,
    selectedMeasurementUIDRef,
    commitSelectedMeasurementUID,
  } = useMeasurementSelection({
    studyUID,
    allMeasurements,
    activeSrId,
    selectedSeries,
    mergedSeriesMap,
  });

  // Measurement cards and the SR list jump through `measurement.jumpTo`.
  const { jumpQueue, selectStructuredReport } = useMeasurementNavigation({
    commands,
    viewportEl,
    seriesMapRef: mergedSeriesMapRef,
    measurements: runtime?.measurements ?? null,
    selectedSeries,
    setSelectedSeries,
    pendingSeriesNavigationRef,
    selectedMeasurementUIDRef,
    commitSelectedMeasurementUID,
    setCurrentFrame,
    setActiveSrId,
    renderViewport: safeRenderViewport,
    beforeJump: blurViewportActiveElement,
  });


  const { exportSRAsDICOM } = useSrExport({
    allMeasurements,
    mergedSeriesMap,
    updateMeasurements,
    refreshMeasurements,
    studyReports,
    onStudyReportsSkipped: notifyStudyReportsSkipped,
    setLoadedSrList,
    studyUID,
    trackedSeriesUID,
    viewportId,
  });

  const isSeriesReadOnly = Boolean(activeSrId);

  const {
    isCreatingSr,
    srDialogOpen,
    srNameValue,
    openSrNameDialog,
    saveSrDialog,
    cancelSrDialog,
  } = useSrCreateDialog({
    exportReport: exportSRAsDICOM,
    readOnly: isSeriesReadOnly,
    isAnnotationInteractionActive: hasActiveAnnotationInteraction,
  });

  const { activeTool } = useViewerToolMode({
    readOnly: isSeriesReadOnly,
    commands,
  });

  const cine = useViewerCine({
    commands,
    viewportEl,
    stackKey: selectedSeries,
    stackLoading: loadingStack,
    imageAvailable,
    readOnly: isSeriesReadOnly || isCreatingSr,
    isPlaying,
    setIsPlaying,
    fps,
    setFps,
  });


  const measurementsForPanel = useMemo(
    () =>
      listPanelMeasurements(allMeasurements, {
        activeSrId,
        trackedSeriesUID,
        seriesImageIds: mergedSeriesMap[trackedSeriesUID]?.files ?? [],
      }),
    [activeSrId, allMeasurements, trackedSeriesUID, mergedSeriesMap]
  );


  const handleAutoSelectMeasurement = useCallback(
    (uid: string, frameIndex: number) => {
      // A jump to a measurement always wins over automatic selection
      // emitted while the measurement list is reconciling.
      if (jumpQueue.isRunning()) return;
      commitSelectedMeasurementUID(uid);
      setCurrentFrame(frameIndex + 1);
    },
    [commitSelectedMeasurementUID, jumpQueue, setCurrentFrame]
  );

  // Pass a safe renderer into the measurement bridge
  useMeasurementBridge({
    allMeasurements,
    viewportEl,
    renderingEngineRender: safeRenderViewport,
    hiddenMeasurements,
    selectedSeries,
    visibleSeriesUIDs,
    activeSrId,
    mergedSeriesMap,
    onAutoSelect: handleAutoSelectMeasurement,
  });


  const handleRemoveMeasurement = useMeasurementRemoval({
    studyUID,
    selectedMeasurementUIDRef,
    commitSelectedMeasurementUID,
    jumpQueue,
    updateMeasurements,
    forgetMeasurement,
    refreshMeasurements,
    renderViewport: safeRenderViewport,
  });


  // After useMeasurementBridge, which applies measurement visibility.
  useMeasurementSelectionStyles({
    allMeasurements,
    hiddenMeasurements,
    selectedMeasurementUID,
    selectedMeasurementUIDRef,
    activeSrId,
    selectedSeries,
    renderViewport: safeRenderViewport,
  });

  if (seriesError) {
    return (
      <div
        role="alert"
        className="flex h-full min-h-64 items-center justify-center bg-background p-6 text-center"
      >
        <div className="max-w-xl rounded-lg border border-destructive/50 bg-card p-5 text-destructive shadow-sm">
          <p className="font-semibold">Không thể tải dữ liệu DICOM.</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Vui lòng kiểm tra kết nối PACS, quyền truy cập và URL ảnh DICOM.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ViewerWorkspace
      loadingSeries={loadingSeries}
      gridCols={gridCols}
      leftPanelWidth={leftPanelWidth}
      setLeftPanelWidth={setLeftPanelWidth}
      rightPanelWidth={rightPanelWidth}
      setRightPanelWidth={setRightPanelWidth}
      studyDate={studyMeta.studyDate}
      studyDescription={studyMeta.studyDescription}
      seriesMap={mergedSeriesMap}
      selectedSeries={selectedSeries}
      onActiveViewportSeriesChange={setActiveSeriesUID}
      onVisibleViewportSeriesChange={handleVisibleSeriesChange}
      onSelectSeries={selectImageSeries}
      onSelectMobileSeries={selectMobileImageSeries}
      sidebarCollapsed={sidebarCollapsed}
      setSidebarCollapsed={setSidebarCollapsed}
      mobileSeriesOpen={mobileSeriesOpen}
      setMobileSeriesOpen={setMobileSeriesOpen}
      loadedSrList={loadedSrList}
      activeSrId={activeSrId}
      onSelectSr={selectStructuredReport}
      mobileMeasurementsOpen={mobileMeasurementsOpen}
      setMobileMeasurementsOpen={setMobileMeasurementsOpen}
      measurements={measurementsForPanel}
      measurementCollapsed={measurementCollapsed}
      setMeasurementCollapsed={setMeasurementCollapsed}
      onUpdateLabel={updateLabel}
      onRemoveMeasurement={handleRemoveMeasurement}
      hiddenMeasurements={hiddenMeasurements}
      onToggleVisibility={toggleVisibility}
      onCreateSR={openSrNameDialog}
      currentFrame={currentFrame}
      onFrameChange={handleViewportFrameChange}
      viewportEl={viewportEl}
      selectedMeasurementUID={selectedMeasurementUID}
      activeTool={activeTool}
      commands={commands}
      viewportService={runtime?.viewport ?? null}
      cine={cine}
      loadingStack={loadingStack}
      imageAvailable={imageAvailable}
      isSeriesToolbarReadOnly={isSeriesReadOnly || isCreatingSr}
      elementRef={elRef}
      srDialogOpen={srDialogOpen}
      srNameValue={srNameValue}
      isCreatingSr={isCreatingSr}
      onCancelSrDialog={cancelSrDialog}
      onSaveSrDialog={saveSrDialog}
      blurViewportActiveElement={blurViewportActiveElement}
    />
  );
};

export default BasicViewerImplementation;

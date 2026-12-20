'use client';

import {
  Enums as CoreEnums,
  getRenderingEngine,
  getRenderingEngines,
  metaData,
  utilities as coreUtilities,
  type Types as CoreTypes,
} from '@cornerstonejs/core';
import { SynchronizerManager, type Synchronizer } from '@cornerstonejs/tools';
import areViewportsCoplanar from '@cornerstonejs/tools/synchronizers/callbacks/areViewportsCoplanar';
import { mat4, vec3 } from 'gl-matrix';

import { findClosestImageIndex } from './closestImage';
import {
  createCrossFrameRegistry,
  stackIdentity,
  type Offset3,
  type RegistryPane,
} from './crossFrameRegistry';
import { getRegisteredImagePosition } from './imagePositions';

const IMAGE_SLICE_SYNC_ID_PREFIX = 'viewer-image-slice-sync';

let requestedEnabled = false;
const managedSynchronizerIds = new Set<string>();
const managedViewportElements = new Map<string, HTMLElement>();
const crossFrameRegistry = createCrossFrameRegistry();
const SAME_POSITION: Offset3 = [0, 0, 0];

type ViewportInfo = CoreTypes.IViewportId;
type SynchronizableViewport = {
  info: ViewportInfo;
  element: HTMLElement;
};

export type ImageSliceSyncSnapshot = {
  enabled: boolean;
  canSynchronize: boolean;
  viewportCount: number;
};

function getSynchronizerId(renderingEngineId: string): string {
  return `${IMAGE_SLICE_SYNC_ID_PREFIX}:${renderingEngineId}`;
}

function isSynchronizableViewport(viewport: any): boolean {
  if (!viewport?.element) return false;
  // Only synchronize viewer-owned diagnostic viewports. Cornerstone tools such
  // as Magnify Probe create internal viewports in the same rendering engine;
  // treating those as peers would make the loupe scroll the source stack.
  if (viewport.element.dataset?.viewportRole !== 'content') return false;
  if (typeof viewport.getCurrentImageId !== 'function') return false;
  if (typeof viewport.getCurrentImageIdIndex !== 'function') return false;
  if (typeof viewport.getImageIds !== 'function') return false;

  try {
    const imageIds = viewport.getImageIds();
    return Array.isArray(imageIds) && imageIds.length > 0;
  } catch {
    return false;
  }
}

function getImagePosition(imageId: string | undefined): vec3 | null {
  if (!imageId) return null;
  const loaded = metaData.get('imagePlaneModule', imageId)?.imagePositionPatient;
  const position = loaded ?? getRegisteredImagePosition(imageId);
  return position && position.length === 3
    ? vec3.fromValues(Number(position[0]), Number(position[1]), Number(position[2]))
    : null;
}

function registryPane(
  info: ViewportInfo,
  viewport: CoreTypes.IStackViewport
): RegistryPane {
  return {
    key: viewportKey(info),
    stack: stackIdentity(viewport.getImageIds()),
    position: getImagePosition(viewport.getCurrentImageId()),
  };
}

/**
 * The patient-space offset from the source pane's slice to the slice the
 * target pane should show. Panes in one frame of reference share coordinates.
 * Across frames, Cornerstone 3.33's calculateViewportsSpatialRegistration
 * looks up imagePlaneModule by slice index instead of image ID, never finds
 * it and leaves such panes unsynchronized; the registry instead pairs the
 * slices both panes show (see refreshImageSliceSync for when). Null while a
 * frame of reference is unknown because the image's metadata has not loaded.
 */
function targetOffset(
  sourceInfo: ViewportInfo,
  source: CoreTypes.IStackViewport,
  targetInfo: ViewportInfo,
  target: CoreTypes.IStackViewport,
  useInitialPosition = true
): Offset3 | null {
  const sourceFrame = source.getFrameOfReferenceUID();
  const targetFrame = target.getFrameOfReferenceUID();
  const sameFrame = sourceFrame === targetFrame;
  if (sameFrame && useInitialPosition) return SAME_POSITION;
  if (!sameFrame && (!sourceFrame || !targetFrame)) return null;
  return crossFrameRegistry.offset(
    registryPane(sourceInfo, source),
    registryPane(targetInfo, target)
  );
}

/**
 * Mirrors imageSliceSyncCallback from @cornerstonejs/tools 3.33 for the
 * stack viewports of this viewer. Cornerstone's version reads the
 * imagePlaneModule of every target image and throws when one is missing; the
 * static wadouri data source has that metadata only for images already
 * loaded, so a pane showing another series never moved. Positions here come
 * from loaded metadata or, before loading, from the data source's instance
 * geometry, and images without any position are skipped. A registration
 * added to Cornerstone's spatialRegistrationMetadataProvider still wins.
 */
async function viewerImageSliceSyncCallback(
  synchronizer: Synchronizer,
  sourceInfo: ViewportInfo,
  targetInfo: ViewportInfo
) {
  const renderingEngine = getRenderingEngine(targetInfo.renderingEngineId);
  if (!renderingEngine) return;
  const options = synchronizer.getOptions(targetInfo.viewportId) as
    | { disabled?: boolean; useInitialPosition?: boolean }
    | undefined;
  if (options?.disabled) return;

  const source = renderingEngine.getViewport(
    sourceInfo.viewportId
  ) as CoreTypes.IStackViewport;
  const target = renderingEngine.getViewport(
    targetInfo.viewportId
  ) as CoreTypes.IStackViewport;
  if (!source || !target) return;

  const sourcePosition = getImagePosition(source.getCurrentImageId());
  if (!sourcePosition || !areViewportsCoplanar(source, target)) return;

  const registration = coreUtilities.spatialRegistrationMetadataProvider.get(
    'spatialRegistrationModule',
    targetInfo.viewportId,
    sourceInfo.viewportId
  ) as mat4 | undefined;
  let targetPoint: vec3;
  if (registration) {
    targetPoint = vec3.transformMat4(vec3.create(), sourcePosition, registration);
  } else {
    const offset = targetOffset(
      sourceInfo,
      source,
      targetInfo,
      target,
      options?.useInitialPosition !== false
    );
    if (!offset) return;
    targetPoint = vec3.add(vec3.create(), sourcePosition, offset);
  }
  const closestIndex = findClosestImageIndex(
    target.getImageIds().map(getImagePosition),
    targetPoint
  );

  if (closestIndex !== -1 && target.getCurrentImageIdIndex() !== closestIndex) {
    await coreUtilities.jumpToSlice(target.element, { imageIndex: closestIndex });
  }
}

function getOrCreateSynchronizer(renderingEngineId: string): Synchronizer {
  const synchronizerId = getSynchronizerId(renderingEngineId);
  const existing = SynchronizerManager.getSynchronizer(synchronizerId);

  if (existing) {
    managedSynchronizerIds.add(synchronizerId);
    return existing;
  }

  const synchronizer = SynchronizerManager.createSynchronizer(
    synchronizerId,
    CoreEnums.Events.STACK_NEW_IMAGE,
    viewerImageSliceSyncCallback,
    { auxiliaryEvents: [{ name: 'VOLUME_NEW_IMAGE' }] }
  );
  managedSynchronizerIds.add(synchronizerId);
  return synchronizer;
}

function viewportKey(viewport: ViewportInfo): string {
  return `${viewport.renderingEngineId}:${viewport.viewportId}`;
}

function reconcileSynchronizer(
  synchronizer: Synchronizer,
  desiredViewports: SynchronizableViewport[]
): void {
  const desiredKeys = new Set(
    desiredViewports.map(({ info }) => viewportKey(info))
  );
  const registeredViewports = new Map<string, ViewportInfo>();

  for (const viewport of [
    ...synchronizer.getSourceViewports(),
    ...synchronizer.getTargetViewports(),
  ]) {
    registeredViewports.set(viewportKey(viewport), viewport);
  }

  // Rebind when Cornerstone recreates a viewport with the same IDs but a new
  // DOM element. Keeping the old listener would make sync silently stop after
  // a layout or rendering-engine rebuild.
  for (const { info, element } of desiredViewports) {
    const key = viewportKey(info);
    const previousElement = managedViewportElements.get(key);
    if (previousElement && previousElement !== element) {
      try {
        synchronizer.remove(info);
      } catch {}
      registeredViewports.delete(key);
    }
  }

  for (const [key, viewport] of registeredViewports) {
    if (!desiredKeys.has(key)) {
      try {
        synchronizer.remove(viewport);
      } catch {}
      managedViewportElements.delete(key);
    }
  }

  for (const { info: viewport, element } of desiredViewports) {
    const hasSource = synchronizer.hasSourceViewport(
      viewport.renderingEngineId,
      viewport.viewportId
    );
    const hasTarget = synchronizer.hasTargetViewport(
      viewport.renderingEngineId,
      viewport.viewportId
    );

    if (!hasSource || !hasTarget) {
      try {
        synchronizer.add(viewport);
      } catch {}
    }
    managedViewportElements.set(viewportKey(viewport), element);
  }
}

/**
 * Pairs the slices that panes in different frames of reference show now. Run
 * when sync starts and whenever a pane gets another stack, so the first scroll
 * already carries the other pane along by the same distance.
 */
function registerCrossFrameOffsets(
  renderingEngine: CoreTypes.IRenderingEngine,
  viewports: SynchronizableViewport[]
): void {
  viewports.forEach((first, index) => {
    for (const second of viewports.slice(index + 1)) {
      try {
        targetOffset(
          first.info,
          renderingEngine.getViewport(first.info.viewportId) as CoreTypes.IStackViewport,
          second.info,
          renderingEngine.getViewport(second.info.viewportId) as CoreTypes.IStackViewport
        );
      } catch {}
    }
  });
}

/**
 * Reconciles the native Cornerstone synchronizers with every loaded stack or
 * volume-slice viewport. A synchronizer is kept per rendering engine because
 * Cornerstone's image-slice callback resolves source and target viewports from
 * the same engine.
 */
export function refreshImageSliceSync(): ImageSliceSyncSnapshot {
  const activeSynchronizerIds = new Set<string>();
  let canSynchronize = false;
  let viewportCount = 0;

  for (const renderingEngine of getRenderingEngines() ?? []) {
    const renderingEngineId = renderingEngine.id;
    const desiredViewports: SynchronizableViewport[] = [];

    for (const viewport of renderingEngine.getViewports?.() ?? []) {
      if (!isSynchronizableViewport(viewport)) continue;

      desiredViewports.push({
        info: {
          renderingEngineId,
          viewportId: viewport.id,
        },
        element: viewport.element,
      });
    }

    viewportCount += desiredViewports.length;
    if (desiredViewports.length === 0) continue;

    const synchronizer = getOrCreateSynchronizer(renderingEngineId);
    const synchronizerId = getSynchronizerId(renderingEngineId);
    const hasPeerViewport = desiredViewports.length > 1;
    canSynchronize ||= hasPeerViewport;
    activeSynchronizerIds.add(synchronizerId);
    reconcileSynchronizer(synchronizer, desiredViewports);
    synchronizer.setEnabled(requestedEnabled && hasPeerViewport);
    if (requestedEnabled && hasPeerViewport) {
      registerCrossFrameOffsets(renderingEngine, desiredViewports);
    }
  }

  for (const synchronizerId of managedSynchronizerIds) {
    if (activeSynchronizerIds.has(synchronizerId)) continue;
    try {
      SynchronizerManager.getSynchronizer(synchronizerId)?.setEnabled(false);
    } catch {}
  }

  if (!canSynchronize) {
    requestedEnabled = false;
    crossFrameRegistry.clear();
  }

  return {
    enabled: requestedEnabled && canSynchronize,
    canSynchronize,
    viewportCount,
  };
}

export function setImageSliceSyncEnabled(
  enabled: boolean
): ImageSliceSyncSnapshot {
  requestedEnabled = enabled;
  // Turning sync on pairs the slices shown at that moment again.
  crossFrameRegistry.clear();
  return refreshImageSliceSync();
}

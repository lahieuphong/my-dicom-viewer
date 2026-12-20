'use client';

// Measurement reports (DICOM SR, TID 1500) that are already part of a study.

import { imageLoader } from '@cornerstonejs/core';

import {
  hydrateStructuredReportForLocalViewer,
  listReferencedSopInstanceUIDs,
  type HydratedLocalSrMeasurement,
} from './hydration';
import {
  findReportSource,
  type ReportSourceSeriesMap,
  type StudyReport,
} from './reportSource';

/** Why a study report cannot be shown, for the message the user sees. */
export type StudyReportFailure =
  | 'unavailable'
  | 'other-study'
  | 'unsupported'
  | 'no-source-series'
  | 'unreadable';

class StudyReportError extends Error {
  constructor(
    readonly failure: StudyReportFailure,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = 'StudyReportError';
  }
}

/** A study report left out of the SR list, and why. */
export type SkippedStudyReport = { report: StudyReport; error: unknown };

export function studyReportFailure(error: unknown): StudyReportFailure {
  return error instanceof StudyReportError ? error.failure : 'unreadable';
}

export type LoadedStudyReport = {
  dataset: any;
  sourceSeriesInstanceUID: string;
  reportImageIds: string[];
  /** One per measurement group: hydration fails unless every group parses. */
  hydrated: HydratedLocalSrMeasurement[];
};

async function fetchDicomFile(url: string): Promise<ArrayBuffer> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new StudyReportError('unavailable', 'The SR file could not be fetched.', {
      cause: error,
    });
  }
  if (!response.ok) {
    throw new StudyReportError(
      'unavailable',
      `The SR file could not be fetched (HTTP ${response.status}).`
    );
  }
  return response.arrayBuffer();
}

async function readDicomDataset(url: string): Promise<any> {
  const buffer = await fetchDicomFile(url);
  const module = await import('dcmjs');
  const dcmjs = (module as any).default ?? module;
  const dicomFile = dcmjs.data.DicomMessage.readFile(buffer);
  return dcmjs.data.DicomMetaDictionary.naturalizeDataset(dicomFile.dict);
}

/**
 * Reads an SR file of the study and hydrates its measurements over the
 * source image series, like a report created in this session.
 * Hydration maps SR image coordinates through the referenced images'
 * metadata, which the static data source has only for loaded images, so
 * those images are loaded first.
 */
export async function loadStudyReport({
  report,
  seriesMap,
  viewportId,
}: {
  report: StudyReport;
  seriesMap: ReportSourceSeriesMap;
  viewportId: string;
}): Promise<LoadedStudyReport> {
  const dataset = await readDicomDataset(report.url);
  const { studyInstanceUID } = report;
  if (String(dataset.StudyInstanceUID ?? '') !== studyInstanceUID) {
    throw new StudyReportError('other-study', 'The SR belongs to another study.');
  }
  if (String(dataset.ContentTemplateSequence?.TemplateIdentifier ?? '') !== '1500') {
    throw new StudyReportError('unsupported', 'The SR is not a TID 1500 measurement report.');
  }

  const sopInstanceUIDs = listReferencedSopInstanceUIDs(dataset);
  const source = findReportSource(seriesMap, sopInstanceUIDs);
  if (!source) {
    throw new StudyReportError(
      'no-source-series',
      'No image series of the study holds every image the SR refers to.'
    );
  }
  await Promise.all(
    source.referencedImageIds.map((imageId) => imageLoader.loadAndCacheImage(imageId))
  );

  const reportImageIds = [...seriesMap[source.sourceSeriesInstanceUID].files];
  const hydrated = await hydrateStructuredReportForLocalViewer({
    dataset,
    reportImageIds,
    reportSeriesInstanceUID: report.id,
    sourceSeriesInstanceUID: source.sourceSeriesInstanceUID,
    studyInstanceUID,
    viewportId,
  });
  return {
    dataset,
    sourceSeriesInstanceUID: source.sourceSeriesInstanceUID,
    reportImageIds,
    hydrated,
  };
}

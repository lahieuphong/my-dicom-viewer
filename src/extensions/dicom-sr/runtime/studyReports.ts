'use client';

// Measurement reports (DICOM SR, TID 1500) that are already part of a study.

import { imageLoader } from '@cornerstonejs/core';

import {
  hydrateStructuredReportForLocalViewer,
  listReferencedSopInstanceUIDs,
  type HydratedLocalSrMeasurement,
} from './hydration';
import { findReportSource, type ReportSourceSeriesMap } from './reportSource';

/** An SR series of the study, as the data source lists it. */
export type StudyReportSeries = {
  studyInstanceUID: string;
  seriesInstanceUID: string;
  seriesDescription: string;
  /** Retrievable URLs of the series' instances. */
  urls: readonly string[];
};

export type LoadedStudyReport = {
  dataset: any;
  sourceSeriesInstanceUID: string;
  reportImageIds: string[];
  /** One per measurement group: hydration fails unless every group parses. */
  hydrated: HydratedLocalSrMeasurement[];
};

async function readDicomDataset(url: string): Promise<any> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`The SR file could not be fetched (HTTP ${response.status}).`);
  }
  const module = await import('dcmjs');
  const dcmjs = (module as any).default ?? module;
  const dicomFile = dcmjs.data.DicomMessage.readFile(await response.arrayBuffer());
  return dcmjs.data.DicomMetaDictionary.naturalizeDataset(dicomFile.dict);
}

/**
 * Reads the first instance of an SR series and hydrates its measurements
 * over the source image series, like a report created in this session.
 * Hydration maps SR image coordinates through the referenced images'
 * metadata, which the static data source has only for loaded images, so
 * those images are loaded first.
 */
export async function loadStudyReport({
  report,
  seriesMap,
  viewportId,
}: {
  report: StudyReportSeries;
  seriesMap: ReportSourceSeriesMap;
  viewportId: string;
}): Promise<LoadedStudyReport> {
  const [url] = report.urls;
  if (!url) throw new Error('The SR series has no retrievable instance.');
  const dataset = await readDicomDataset(url);
  const { studyInstanceUID } = report;
  if (String(dataset.StudyInstanceUID ?? '') !== studyInstanceUID) {
    throw new Error('The SR belongs to another study.');
  }
  if (String(dataset.ContentTemplateSequence?.TemplateIdentifier ?? '') !== '1500') {
    throw new Error('The SR is not a TID 1500 measurement report.');
  }

  const sopInstanceUIDs = listReferencedSopInstanceUIDs(dataset);
  const source = findReportSource(seriesMap, sopInstanceUIDs);
  if (!source) {
    throw new Error('No image series of the study holds every image the SR refers to.');
  }
  await Promise.all(
    source.referencedImageIds.map((imageId) => imageLoader.loadAndCacheImage(imageId))
  );

  const reportImageIds = [...seriesMap[source.sourceSeriesInstanceUID].files];
  const hydrated = await hydrateStructuredReportForLocalViewer({
    dataset,
    reportImageIds,
    reportSeriesInstanceUID: String(dataset.SeriesInstanceUID ?? report.seriesInstanceUID),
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

// Framework-free: the image series an SR's references point into.

/** Image series by Series Instance UID; `sopInstanceUIDs` follows `files`. */
export type ReportSourceSeriesMap = Record<
  string,
  { files: readonly string[]; sopInstanceUIDs?: readonly string[] }
>;

/**
 * The image series holding every referenced instance, with the image IDs of
 * those instances. Null when no single series holds all of them: the viewer
 * shows a report over one source series, as the reports it creates are.
 */
export function findReportSource(
  seriesMap: ReportSourceSeriesMap,
  sopInstanceUIDs: readonly string[]
): { sourceSeriesInstanceUID: string; referencedImageIds: string[] } | null {
  if (sopInstanceUIDs.length === 0) return null;
  for (const [sourceSeriesInstanceUID, series] of Object.entries(seriesMap)) {
    const imageIdBySop = new Map<string, string>();
    series.sopInstanceUIDs?.forEach((uid, index) => {
      const imageId = series.files[index];
      if (uid && imageId && !imageIdBySop.has(uid)) imageIdBySop.set(uid, imageId);
    });
    const referencedImageIds = sopInstanceUIDs.map((uid) => imageIdBySop.get(uid));
    if (referencedImageIds.every(Boolean)) {
      return {
        sourceSeriesInstanceUID,
        referencedImageIds: referencedImageIds as string[],
      };
    }
  }
  return null;
}

/** One SR file of a study: an entry of the SR list. */
export type StudyReport = {
  studyInstanceUID: string;
  seriesInstanceUID: string;
  /**
   * Key of the report in the SR list and of its measurements: the Series
   * Instance UID when the series holds this report only.
   */
  id: string;
  label: string;
  /** Where the SR file is fetched from. */
  url: string;
};

export type StudyReportSeriesSource = {
  seriesInstanceUID: string;
  seriesDescription: string;
  /** Retrievable instances, in instance order. */
  instances: readonly {
    sopInstanceUID: string;
    instanceNumber?: number | string | null;
    url: string;
  }[];
};

/**
 * One report per SR instance. A series holding one report is listed under
 * its Series Instance UID and description, like a report created here; each
 * report of a series holding several gets its own id and the instance number
 * in its label.
 */
export function listStudyReports(
  studyInstanceUID: string,
  reportSeries: readonly StudyReportSeriesSource[]
): StudyReport[] {
  return reportSeries.flatMap(({ seriesInstanceUID, seriesDescription, instances }) => {
    const description = seriesDescription.trim() || 'Structured Report';
    return instances.map(({ sopInstanceUID, instanceNumber, url }, index) => {
      if (instances.length === 1) {
        const id = seriesInstanceUID;
        return { studyInstanceUID, seriesInstanceUID, id, label: description, url };
      }
      const number = String(instanceNumber ?? '').trim() || String(index + 1);
      return {
        studyInstanceUID,
        seriesInstanceUID,
        id: `${seriesInstanceUID}:${sopInstanceUID || index + 1}`,
        label: `${description} (${number})`,
        url,
      };
    });
  });
}

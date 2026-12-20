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

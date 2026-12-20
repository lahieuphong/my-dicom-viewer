// Framework-free: the warning about SRs of the study the viewer cannot show.

import type { StudyReportFailure } from '@/extensions/dicom-sr';

const FAILURE_MESSAGES: Record<StudyReportFailure, string> = {
  unavailable: 'Không tải được tệp SR.',
  'other-study': 'SR thuộc một study khác.',
  unsupported: 'Viewer chỉ mở được SR báo cáo đo đạc (TID 1500).',
  'no-source-series': 'Không có series ảnh nào trong study chứa đủ các ảnh mà SR tham chiếu.',
  unreadable: 'Không đọc được các phép đo trong SR.',
};

/**
 * One warning for every report left out of the SR list when a study opens:
 * the reports by label, and why (each reason once).
 */
export function describeSkippedStudyReports(
  skipped: readonly { label: string; failure: StudyReportFailure }[]
): { title: string; description: string } {
  const labels = skipped.map(({ label }) => `"${label}"`);
  const reasons = [...new Set(skipped.map(({ failure }) => FAILURE_MESSAGES[failure]))];
  return {
    title:
      skipped.length === 1
        ? `Không mở được SR ${labels[0]}`
        : `Không mở được ${skipped.length} SR: ${labels.join(', ')}`,
    description: reasons.join(' '),
  };
}

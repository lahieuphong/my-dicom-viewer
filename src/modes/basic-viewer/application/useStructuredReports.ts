// The structured reports of the basic-viewer mode's study.
'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  studyReportFailure,
  type StudyReport,
  type StudyReportFailure,
} from '@/extensions/dicom-sr';
import type { LocalStructuredReport } from '@/platform/core';

/**
 * The SRs of the study (those already in it and those made in this session)
 * and the one open (its measurements are the ones listed, and the series is
 * read-only while it is open). Both reset when the study changes.
 */
export function useStructuredReports(studyUID: string) {
  const [loadedSrList, setLoadedSrList] = useState<LocalStructuredReport[]>([]);
  const [activeSrId, setActiveSrId] = useState<string | null>(null);

  useEffect(() => {
    setLoadedSrList([]);
    setActiveSrId(null);
  }, [studyUID]);

  return { loadedSrList, setLoadedSrList, activeSrId, setActiveSrId };
}

const STUDY_REPORT_FAILURE_MESSAGES: Record<StudyReportFailure, string> = {
  unavailable: 'Không tải được tệp SR.',
  'other-study': 'SR thuộc một study khác.',
  unsupported: 'Viewer chỉ mở được SR báo cáo đo đạc (TID 1500).',
  'no-source-series': 'Không có series ảnh nào trong study chứa đủ các ảnh mà SR tham chiếu.',
  unreadable: 'Không đọc được các phép đo trong SR.',
};

/** Tells the user that an SR of the study is left out of the SR list. */
export function notifyStudyReportSkipped(report: StudyReport, error: unknown): void {
  toast.warning(`Không mở được SR "${report.label}"`, {
    id: `study-report-skipped:${report.id}`,
    description: STUDY_REPORT_FAILURE_MESSAGES[studyReportFailure(error)],
  });
}

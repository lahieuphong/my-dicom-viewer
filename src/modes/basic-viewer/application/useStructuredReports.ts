// The structured reports of the basic-viewer mode's study.
'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { studyReportFailure, type SkippedStudyReport } from '@/extensions/dicom-sr';
import type { LocalStructuredReport } from '@/platform/core';

import { describeSkippedStudyReports } from './studyReportNotice';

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

/** Tells the user which SRs of the study are left out of the SR list. */
export function notifyStudyReportsSkipped(skipped: readonly SkippedStudyReport[]): void {
  const { title, description } = describeSkippedStudyReports(
    skipped.map(({ report, error }) => ({
      label: report.label,
      failure: studyReportFailure(error),
    }))
  );
  // One toast at a time: the warning for another study replaces this one.
  toast.warning(title, { id: 'study-reports-skipped', description });
}

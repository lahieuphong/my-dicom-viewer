import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  findReportSource,
  listStudyReports,
} from '../../src/extensions/dicom-sr/runtime/reportSource.ts';

const seriesMap = {
  axial: { files: ['img:a1', 'img:a2', 'img:a3'], sopInstanceUIDs: ['sop-a1', 'sop-a2', 'sop-a3'] },
  coronal: { files: ['img:c1', 'img:c2'], sopInstanceUIDs: ['sop-c1', 'sop-c2'] },
};

test('the source is the series holding every referenced instance', () => {
  assert.deepEqual(findReportSource(seriesMap, ['sop-a3', 'sop-a1']), {
    sourceSeriesInstanceUID: 'axial',
    referencedImageIds: ['img:a3', 'img:a1'],
  });
  assert.deepEqual(findReportSource(seriesMap, ['sop-c2']), {
    sourceSeriesInstanceUID: 'coronal',
    referencedImageIds: ['img:c2'],
  });
});

test('no source when the references span series, are unknown or missing', () => {
  assert.equal(findReportSource(seriesMap, ['sop-a1', 'sop-c1']), null, 'two series');
  assert.equal(findReportSource(seriesMap, ['sop-x']), null, 'an instance of no series');
  assert.equal(findReportSource(seriesMap, []), null, 'no references');
  assert.equal(
    findReportSource({ axial: { files: ['img:a1'] } }, ['sop-a1']),
    null,
    'a series without SOP Instance UIDs'
  );
});

test('a study lists one report per SR instance', () => {
  const instance = (n) => ({
    sopInstanceUID: `sop-${n}`,
    instanceNumber: n,
    url: `/dicoms/sr/${n}.dcm`,
  });
  const reports = listStudyReports('study', [
    { seriesInstanceUID: 'single', seriesDescription: 'Baseline', instances: [instance(1)] },
    {
      seriesInstanceUID: 'several',
      seriesDescription: ' ',
      instances: [instance(1), { ...instance(2), instanceNumber: null, sopInstanceUID: '' }],
    },
    { seriesInstanceUID: 'empty', seriesDescription: 'No files', instances: [] },
  ]);
  assert.deepEqual(reports, [
    {
      studyInstanceUID: 'study',
      seriesInstanceUID: 'single',
      id: 'single',
      label: 'Baseline',
      url: '/dicoms/sr/1.dcm',
    },
    {
      studyInstanceUID: 'study',
      seriesInstanceUID: 'several',
      id: 'several:sop-1',
      label: 'Structured Report (1)',
      url: '/dicoms/sr/1.dcm',
    },
    {
      studyInstanceUID: 'study',
      seriesInstanceUID: 'several',
      id: 'several:2',
      label: 'Structured Report (2)',
      url: '/dicoms/sr/2.dcm',
    },
  ]);
});

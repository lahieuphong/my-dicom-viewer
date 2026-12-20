import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeSkippedStudyReports } from '../../src/modes/basic-viewer/application/studyReportNotice.ts';

test('one skipped report is named with its reason', () => {
  assert.deepEqual(
    describeSkippedStudyReports([{ label: 'Follow-up (2)', failure: 'unavailable' }]),
    { title: 'Không mở được SR "Follow-up (2)"', description: 'Không tải được tệp SR.' }
  );
});

test('several skipped reports share one warning, each reason once', () => {
  assert.deepEqual(
    describeSkippedStudyReports([
      { label: 'A', failure: 'unsupported' },
      { label: 'B', failure: 'no-source-series' },
      { label: 'C', failure: 'unsupported' },
    ]),
    {
      title: 'Không mở được 3 SR: "A", "B", "C"',
      description:
        'Viewer chỉ mở được SR báo cáo đo đạc (TID 1500). ' +
        'Không có series ảnh nào trong study chứa đủ các ảnh mà SR tham chiếu.',
    }
  );
});

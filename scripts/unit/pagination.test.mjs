import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getPageItems, getPageWindow } from '../../src/lib/utils/pagination.ts';

test('a page window covers its slice of the list', () => {
  assert.deepEqual(getPageWindow(42, 1, 10), { page: 1, pageCount: 5, start: 0, end: 10 });
  assert.deepEqual(getPageWindow(42, 3, 10), { page: 3, pageCount: 5, start: 20, end: 30 });
  assert.deepEqual(getPageWindow(42, 5, 10), { page: 5, pageCount: 5, start: 40, end: 42 });
});

test('a page past the end shows the last page', () => {
  assert.deepEqual(getPageWindow(42, 9, 10), { page: 5, pageCount: 5, start: 40, end: 42 });
  // A larger page size shrinks the page count under the current page.
  assert.deepEqual(getPageWindow(42, 5, 50), { page: 1, pageCount: 1, start: 0, end: 42 });
});

test('an empty list still has one empty page', () => {
  assert.deepEqual(getPageWindow(0, 1, 10), { page: 1, pageCount: 1, start: 0, end: 0 });
  assert.deepEqual(getPageWindow(0, 4, 10), { page: 1, pageCount: 1, start: 0, end: 0 });
});

test('invalid pages and page sizes fall back to the first page and one item a page', () => {
  assert.deepEqual(getPageWindow(3, 0, 10), { page: 1, pageCount: 1, start: 0, end: 3 });
  assert.deepEqual(getPageWindow(3, Number.NaN, 10), { page: 1, pageCount: 1, start: 0, end: 3 });
  assert.deepEqual(getPageWindow(3, 2, 0), { page: 2, pageCount: 3, start: 1, end: 2 });
});

test('few pages are all shown', () => {
  assert.deepEqual(getPageItems(1, 1), [1]);
  assert.deepEqual(getPageItems(4, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('many pages show the first, the last and the current page with its siblings', () => {
  assert.deepEqual(getPageItems(10, 20), [1, 'gap-start', 9, 10, 11, 'gap-end', 20]);
  assert.deepEqual(getPageItems(10, 20, 2), [1, 'gap-start', 8, 9, 10, 11, 12, 'gap-end', 20]);
});

test('near either end only one gap is shown and the list keeps its length', () => {
  assert.deepEqual(getPageItems(1, 20), [1, 2, 3, 4, 5, 'gap-end', 20]);
  assert.deepEqual(getPageItems(4, 20), [1, 2, 3, 4, 5, 'gap-end', 20]);
  assert.deepEqual(getPageItems(5, 20), [1, 'gap-start', 4, 5, 6, 'gap-end', 20]);
  assert.deepEqual(getPageItems(17, 20), [1, 'gap-start', 16, 17, 18, 19, 20]);
  assert.deepEqual(getPageItems(20, 20), [1, 'gap-start', 16, 17, 18, 19, 20]);
});

test('a gap never stands for a single page', () => {
  for (let pageCount = 1; pageCount <= 30; pageCount++) {
    for (let page = 1; page <= pageCount; page++) {
      const items = getPageItems(page, pageCount);
      items.forEach((item, index) => {
        if (typeof item === 'number') return;
        const hidden = items[index + 1] - items[index - 1] - 1;
        assert.ok(hidden >= 2, `page ${page}/${pageCount}: ${JSON.stringify(items)}`);
      });
      assert.ok(items.includes(page));
      assert.equal(items[0], 1);
      assert.equal(items.at(-1), pageCount);
    }
  }
});

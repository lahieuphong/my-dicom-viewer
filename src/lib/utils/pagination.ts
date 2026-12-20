// Framework-free pagination arithmetic for client-side lists.

/** One page of a list: the 1-based page shown and its 0-based item range. */
export type PageWindow = {
  /** The page shown, clamped to 1..pageCount. */
  page: number;
  /** At least 1, so an empty list still has a page to show. */
  pageCount: number;
  /** Index of the page's first item. */
  start: number;
  /** Index just past the page's last item. */
  end: number;
};

/** A page number, or a gap standing for the pages it hides. */
export type PageItem = number | 'gap-start' | 'gap-end';

function toPositiveInteger(value: number, fallback: number) {
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

/**
 * The window of `total` items that `page` shows at `pageSize` items a page.
 * A page past the end shows the last page, so shrinking a list (a filter, a
 * larger page size) never leaves an empty page behind.
 */
export function getPageWindow(
  total: number,
  page: number,
  pageSize: number
): PageWindow {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const size = toPositiveInteger(pageSize, 1);
  const pageCount = Math.max(1, Math.ceil(count / size));
  const current = Math.min(toPositiveInteger(page, 1), pageCount);
  const start = (current - 1) * size;

  return {
    page: current,
    pageCount,
    start,
    end: Math.min(start + size, count),
  };
}

/**
 * The page buttons to show: always the first and last page, `siblings` pages
 * on each side of the current one, and a gap for any run of hidden pages.
 * A gap never hides a single page; that page is shown instead, so the list
 * keeps the same length while the current page moves.
 */
export function getPageItems(
  page: number,
  pageCount: number,
  siblings = 1
): PageItem[] {
  const last = toPositiveInteger(pageCount, 1);
  const current = Math.min(toPositiveInteger(page, 1), last);
  const around = Math.max(0, Math.floor(siblings));
  // first + last + current + siblings on both sides + two gaps
  const slots = 2 * around + 5;

  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => from + index);

  if (last <= slots) return range(1, last);

  const leftSibling = Math.max(current - around, 1);
  const rightSibling = Math.min(current + around, last);
  const showStartGap = leftSibling > 3;
  const showEndGap = rightSibling < last - 2;
  const edgeLength = slots - 2;

  if (!showStartGap) {
    return [...range(1, edgeLength), 'gap-end', last];
  }
  if (!showEndGap) {
    return [1, 'gap-start', ...range(last - edgeLength + 1, last)];
  }
  return [1, 'gap-start', ...range(leftSibling, rightSibling), 'gap-end', last];
}

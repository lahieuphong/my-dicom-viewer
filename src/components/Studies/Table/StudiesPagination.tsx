import type { ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  MoreHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getPageItems } from '@/lib/utils/pagination';
import { cn } from '@/lib/utils';

export const STUDY_PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

type StudiesPaginationProps = {
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  /** Index of the page's first study. */
  start: number;
  /** Index just past the page's last study. */
  end: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  className?: string;
};

// The filter inputs' border and background, so the controls match the table.
const pageButtonClass =
  'size-8 border border-border bg-background text-foreground shadow-none tabular-nums hover:bg-muted hover:text-foreground dark:border-border dark:bg-background dark:hover:bg-muted disabled:opacity-40';
const currentPageButtonClass =
  'border-primary bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground dark:border-primary dark:bg-primary dark:hover:bg-primary';

function PageStepButton({
  label,
  disabled,
  onClick,
  className,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(pageButtonClass, className)}
    >
      {children}
    </Button>
  );
}

export default function StudiesPagination({
  page,
  pageCount,
  pageSize,
  total,
  start,
  end,
  onPageChange,
  onPageSizeChange,
  className,
}: StudiesPaginationProps) {
  const isFirstPage = page <= 1;
  const isLastPage = page >= pageCount;

  return (
    // No frame of its own: the controls line up with the table's edges.
    <div
      className={cn(
        'flex flex-col items-center gap-3 py-1 text-sm md:flex-row md:justify-between',
        className
      )}
    >
      <p className="text-muted-foreground" aria-live="polite">
        Hiển thị{' '}
        <span className="font-semibold text-foreground tabular-nums">
          {start + 1}–{end}
        </span>{' '}
        trong{' '}
        <span className="font-semibold text-foreground tabular-nums">{total}</span>{' '}
        studies
      </p>

      <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="whitespace-nowrap">Số dòng/trang</span>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(Number(value))}
          >
            <SelectTrigger
              aria-label="Số dòng mỗi trang"
              className="h-8 w-[76px] border-border bg-background px-2.5 py-1 text-foreground shadow-none tabular-nums"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" className="min-w-[76px]">
              {STUDY_PAGE_SIZE_OPTIONS.map((option) => (
                <SelectItem key={option} value={String(option)} className="tabular-nums">
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <nav aria-label="Phân trang studies" className="flex items-center gap-1">
          <PageStepButton
            label="Trang đầu"
            disabled={isFirstPage}
            onClick={() => onPageChange(1)}
          >
            <ChevronsLeft />
          </PageStepButton>
          <PageStepButton
            label="Trang trước"
            disabled={isFirstPage}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft />
          </PageStepButton>

          {/* Narrow screens show the position instead of every page. */}
          <span className="px-2 font-medium text-foreground tabular-nums sm:hidden">
            {page} / {pageCount}
          </span>

          <ul className="hidden items-center gap-1 sm:flex">
            {getPageItems(page, pageCount).map((item) =>
              typeof item === 'number' ? (
                <li key={item}>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Trang ${item}`}
                    aria-current={item === page ? 'page' : undefined}
                    onClick={() => onPageChange(item)}
                    className={cn(
                      pageButtonClass,
                      'w-auto min-w-8 px-2',
                      item === page && currentPageButtonClass
                    )}
                  >
                    {item}
                  </Button>
                </li>
              ) : (
                <li
                  key={item}
                  aria-hidden="true"
                  className="flex size-8 items-center justify-center text-muted-foreground"
                >
                  <MoreHorizontal className="size-4" />
                </li>
              )
            )}
          </ul>

          <PageStepButton
            label="Trang sau"
            disabled={isLastPage}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRight />
          </PageStepButton>
          <PageStepButton
            label="Trang cuối"
            disabled={isLastPage}
            onClick={() => onPageChange(pageCount)}
          >
            <ChevronsRight />
          </PageStepButton>
        </nav>
      </div>
    </div>
  );
}

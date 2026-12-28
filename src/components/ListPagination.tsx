import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function usePagedItems<T>(items: T[], pageSize: number, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize) || 1);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  useEffect(() => {
    setPage((current) => (current > totalPages ? totalPages : current < 1 ? 1 : current));
  }, [totalPages]);

  const safePage = Math.min(Math.max(1, page), totalPages);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    totalPages,
    pageItems,
    totalItems: items.length,
    pageSize,
  };
}

interface ListPaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  /** Element at the top of the list. Falls back to scrolling the window. */
  scrollTargetRef?: RefObject<HTMLElement | null>;
  className?: string;
}

export function ListPagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
  scrollTargetRef,
  className,
}: ListPaginationProps) {
  if (totalItems <= pageSize) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, totalItems);

  const go = (next: number) => {
    const clamped = Math.min(totalPages, Math.max(1, next));
    if (clamped === safePage) return;
    onPageChange(clamped);
    requestAnimationFrame(() => {
      const target = scrollTargetRef?.current;
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  };

  const buttonClass =
    "inline-flex items-center justify-center gap-1 h-11 min-h-[44px] min-w-[44px] px-3.5 rounded-full border border-black/[0.06] dark:border-white/[0.08] bg-card text-xs font-display font-bold text-foreground transition-colors hover:border-black/[0.12] dark:hover:border-white/[0.14] active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none";

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-col items-center gap-2.5 pt-3 pb-1 sm:flex-row sm:justify-between",
        className
      )}
    >
      <p className="text-xs font-semibold text-muted-foreground tabular-nums">
        Showing {start}–{end} of {totalItems}
      </p>
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => go(safePage - 1)}
          disabled={safePage <= 1}
          className={buttonClass}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Previous</span>
        </button>
        <span className="px-1 text-xs font-display font-bold tabular-nums text-foreground whitespace-nowrap">
          Page {safePage} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => go(safePage + 1)}
          disabled={safePage >= totalPages}
          className={buttonClass}
          aria-label="Next page"
        >
          <span>Next</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </nav>
  );
}

interface PagedListProps<T> {
  items: T[];
  pageSize: number;
  resetKey?: unknown;
  className?: string;
  children: (pageItems: T[], page: number) => ReactNode;
}

/** Owns page state for a list rendered inside a map (e.g. one accordion group). */
export function PagedList<T>({ items, pageSize, resetKey, className, children }: PagedListProps<T>) {
  const { page, setPage, pageItems, totalItems } = usePagedItems(items, pageSize, resetKey);
  const topRef = useRef<HTMLDivElement>(null);

  return (
    <div className={className}>
      <div ref={topRef} className="scroll-mt-24" />
      {children(pageItems, page)}
      <ListPagination
        page={page}
        pageSize={pageSize}
        totalItems={totalItems}
        onPageChange={setPage}
        scrollTargetRef={topRef}
      />
    </div>
  );
}

import { formatMinutes, formatMonthLabel } from "@/lib/intelligence";

/**
 * Active days across all subscriptions per month (bars), with the number of
 * services used. The current month is pro-rated visually as "so far".
 */
export function UsageHistoryChart({
  history,
  emptyMessage = "Usage history appears here once usage is measured or logged.",
}: {
  history: Array<{ month: string; activeDays: number; activeMinutes: number; servicesUsed: number }>;
  emptyMessage?: string;
}) {
  const max = Math.max(1, ...history.map((point) => point.activeDays));
  const hasData = history.some((point) => point.activeDays > 0);
  if (!hasData) {
    return <p className="rounded-2xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <figure>
      <div className="flex h-44 items-end gap-2 sm:gap-4" role="img" aria-label="Active days per month">
        {history.map((point, index) => {
          const isCurrent = index === history.length - 1;
          return (
            <div key={point.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-xs font-semibold tabular-nums text-foreground">{point.activeDays}</span>
              <div
                className={isCurrent ? "w-full max-w-[44px] rounded-t-md border-2 border-dashed border-sky-400 bg-sky-200/60 dark:bg-sky-900/50" : "w-full max-w-[44px] rounded-t-md bg-sky-500"}
                style={{ height: `${Math.max(4, (point.activeDays / max) * 100)}%` }}
                title={`${point.activeDays} active days · ${point.servicesUsed} services · ${formatMinutes(point.activeMinutes)}`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2 sm:gap-4">
        {history.map((point, index) => (
          <div key={point.month} className="flex-1 text-center">
            <p className="text-xs font-medium text-muted-foreground">{formatMonthLabel(point.month)}{index === history.length - 1 ? " (so far)" : ""}</p>
            <p className="text-[11px] text-muted-foreground">{point.servicesUsed} used</p>
          </div>
        ))}
      </div>
      <figcaption className="mt-3 text-xs text-muted-foreground">
        Bars: days with real use, added up over all subscriptions. "Used" counts the subscriptions used at least once that month.
      </figcaption>
    </figure>
  );
}

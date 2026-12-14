import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrency, type Currency } from "@/lib/currency-context";
import type { SubscriptionIntelligence } from "@/lib/intelligence";
import { COST_PER_USE_LABEL, costPerUseRows, type CostPerUseRating } from "@/lib/cost-per-use";

const STYLE: Record<CostPerUseRating, { bar: string; chip: string; text: string }> = {
  great: { bar: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200", text: "text-emerald-700 dark:text-emerald-300" },
  good: { bar: "bg-sky-500", chip: "bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-200", text: "text-sky-700 dark:text-sky-300" },
  fair: { bar: "bg-amber-500", chip: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200", text: "text-amber-700 dark:text-amber-300" },
  poor: { bar: "bg-rose-500", chip: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-200", text: "text-rose-700 dark:text-rose-300" },
  unused: { bar: "bg-rose-500", chip: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-200", text: "text-rose-700 dark:text-rose-300" },
  unknown: { bar: "bg-muted-foreground/30", chip: "bg-muted text-muted-foreground", text: "text-muted-foreground" },
};

const COLLAPSED = 5;

export function CostPerUseCard({ items }: { items: SubscriptionIntelligence[] }) {
  const { formatAmount } = useCurrency();
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => costPerUseRows(items), [items]);
  if (rows.length === 0) return null;

  const rated = rows.filter((row) => row.costPerUse !== null);
  const best = rated.length > 1 ? rated[rated.length - 1] : null;
  const visible = expanded ? rows : rows.slice(0, COLLAPSED);

  return (
    <Card className="rounded-2xl" data-testid="cost-per-use-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Cost per use</CardTitle>
        <p className="text-sm text-muted-foreground">
          What each use cost you this month: the monthly price divided by your uses, as on the subscription card. Worst value first; a longer, greener bar means better value.
          {best ? <> Best value: <span className="font-medium text-foreground">{best.item.subscription.name}</span> at {formatAmount(best.costPerUse ?? 0, best.item.subscription.currency as Currency)} per use.</> : null}
        </p>
      </CardHeader>
      <CardContent>
        <ul className="space-y-4 pt-2">
          {visible.map(({ item, rating, value, costPerUse, uses }) => {
            const { subscription, usage } = item;
            const currency = subscription.currency as Currency;
            const style = STYLE[rating];
            const width = rating === "unknown" ? 0 : Math.max(value ?? 0, 3);
            return (
              <li key={subscription.id} className="space-y-1.5" data-testid={`cost-per-use-${subscription.id}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words font-medium">{subscription.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.chip}`}>{COST_PER_USE_LABEL[rating]}</span>
                  </div>
                  <p className="shrink-0 tabular-nums">
                    {costPerUse !== null ? (
                      <><span className={`font-semibold ${style.text}`}>{formatAmount(costPerUse, currency)}</span><span className="text-xs text-muted-foreground"> per use</span></>
                    ) : rating === "unused" ? (
                      <><span className={`font-semibold ${style.text}`}>{formatAmount(subscription.monthlyCost, currency)}</span><span className="text-xs text-muted-foreground"> for no use</span></>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </p>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={value === null ? `${subscription.name}: no usage data` : `${subscription.name}: value for money ${value} out of 100`}
                >
                  <div className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${style.bar}`} style={{ width: `${width}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatAmount(subscription.monthlyCost, currency)}/mo · {rating === "unknown"
                    ? "log a use below, or install the extension, to see what each use costs"
                    : uses !== null
                      ? `used ${uses} time${uses === 1 ? "" : "s"} this month`
                      : `used on ${usage.activeDays30} of the last 30 days`}
                </p>
              </li>
            );
          })}
        </ul>
        {rows.length > COLLAPSED ? (
          <Button className="mt-4 w-full" variant="outline" onClick={() => setExpanded((open) => !open)}>
            {expanded ? <ChevronUp className="mr-2 h-4 w-4" aria-hidden="true" /> : <ChevronDown className="mr-2 h-4 w-4" aria-hidden="true" />}
            {expanded ? "Show less" : `Show all ${rows.length}`}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

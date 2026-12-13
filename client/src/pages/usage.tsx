import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Info, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useCurrency, type Currency } from "@/lib/currency-context";
import {
  formatMinutes,
  formatMonthLabel,
  formatRelativeDays,
  invalidateIntelligence,
  useIntelligence,
  type SubscriptionIntelligence,
} from "@/lib/intelligence";
import {
  CoverageBadge,
  EmptyState,
  FeatureHeader,
  FeatureLink,
  LoadError,
  MonthBars,
  PageSkeleton,
  SchemaNotice,
  TrackingBanner,
  TrendBadge,
  AddSubscriptionAction,
} from "@/components/intelligence/feature-ui";
import { UsageHistoryChart } from "@/components/intelligence/usage-history-chart";
import { CostPerUseCard } from "@/components/intelligence/cost-per-use-card";
import { announceTourEvent } from "@/lib/tour-events";

type UsageFilter = "all" | "unused" | "declining" | "unknown";

function hasUsageEvidence(item: SubscriptionIntelligence) {
  return item.usage.coverage.status === "measured" || item.usage.coverage.status === "manual";
}

function matchesFilter(item: SubscriptionIntelligence, filter: UsageFilter) {
  if (filter === "unused") return hasUsageEvidence(item) && item.usage.activeDays30 === 0;
  if (filter === "declining") return item.usage.trend === "declining" || item.usage.trend === "stopped";
  if (filter === "unknown") return !hasUsageEvidence(item) && item.usage.activeDays30 === 0;
  return true;
}

export default function UsagePage() {
  const intelligence = useIntelligence();
  const { formatAmount } = useCurrency();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [filter, setFilter] = useState<UsageFilter>("all");
  const [logging, setLogging] = useState<string | null>(null);
  const overview = intelligence.data;

  const rows = useMemo(() => {
    if (!overview) return [];
    return [...overview.subscriptions]
      .filter((item) => matchesFilter(item, filter))
      .sort((a, b) => {
        // Unused first (most money wasted), then least used.
        const aUnused = hasUsageEvidence(a) && a.usage.activeDays30 === 0 ? 1 : 0;
        const bUnused = hasUsageEvidence(b) && b.usage.activeDays30 === 0 ? 1 : 0;
        if (aUnused !== bUnused) return bUnused - aUnused;
        if (a.usage.activeDays30 !== b.usage.activeDays30) return a.usage.activeDays30 - b.usage.activeDays30;
        return b.subscription.monthlyCostUSD - a.subscription.monthlyCostUSD;
      });
  }, [overview, filter]);

  const logUse = async (item: SubscriptionIntelligence) => {
    setLogging(item.subscription.id);
    try {
      await apiRequest("POST", `/api/subscriptions/${item.subscription.id}/log-usage`);
      toast({ title: "Use logged", description: `Counted today as an active day for ${item.subscription.name}.` });
      announceTourEvent({ type: "usage-logged", subscriptionId: item.subscription.id });
      await Promise.all([
        invalidateIntelligence(queryClient),
        queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"], exact: false }),
      ]);
    } catch (error) {
      toast({ title: "Could not log this use", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    } finally {
      setLogging(null);
    }
  };

  if (intelligence.isLoading) {
    return <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 md:p-8"><FeatureHeader id="usage" /><PageSkeleton /></div>;
  }
  if (intelligence.isError || !overview) {
    return <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 md:p-8"><FeatureHeader id="usage" /><LoadError onRetry={() => intelligence.refetch()} /></div>;
  }

  const { totals } = overview;
  const unusedCount = overview.subscriptions.filter((item) => matchesFilter(item, "unused")).length;
  const decliningCount = overview.subscriptions.filter((item) => matchesFilter(item, "declining")).length;
  const unknownCount = overview.subscriptions.filter((item) => matchesFilter(item, "unknown")).length;
  const monthLabels = overview.usageHistory.map((point) => formatMonthLabel(point.month));

  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <FeatureHeader id="usage" />
        <TrackingBanner overview={overview} />
        <SchemaNotice show={overview.schemaReady} />

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Usage summary">
          <Stat label="Used in the last 30 days" value={`${totals.usedLast30Count} of ${totals.activeCount}`} detail="subscriptions with at least one active day" />
          <Stat
            label="Paid but not used"
            value={formatAmount(totals.wastedMonthlyUSD)}
            detail={unusedCount > 0 ? `per month on ${unusedCount} unused subscription${unusedCount === 1 ? "" : "s"}` : "nothing unused that we know of"}
            tone={totals.wastedMonthlyUSD > 0 ? "text-rose-700 dark:text-rose-300" : undefined}
          />
          <Stat label="Usage dropping" value={String(decliningCount)} detail="used much less than before" />
          <Stat
            label="Usage data"
            value={`${totals.measuredCount + totals.selfReportedCount} of ${totals.activeCount}`}
            detail={`${totals.measuredCount} measured · ${totals.selfReportedCount} logged by you · ${totals.notMeasurableCount + totals.noDataCount} without data`}
          />
        </section>

        {overview.subscriptions.length > 0 ? <CostPerUseCard items={overview.subscriptions} /> : null}

        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">Per subscription</CardTitle>
            <p className="text-sm text-muted-foreground">Least used first. Cost per use shows what each visit or logged use costs you this month.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <Tabs value={filter} onValueChange={(value) => setFilter(value as UsageFilter)}>
              <TabsList className="flex h-auto flex-wrap justify-start">
                <TabsTrigger value="all">All ({overview.subscriptions.length})</TabsTrigger>
                <TabsTrigger value="unused">Not used ({unusedCount})</TabsTrigger>
                <TabsTrigger value="declining">Dropping ({decliningCount})</TabsTrigger>
                <TabsTrigger value="unknown">No data ({unknownCount})</TabsTrigger>
              </TabsList>
            </Tabs>

            {overview.subscriptions.length === 0 ? (
              <EmptyState id="usage" title="No subscriptions yet" body="Add your subscriptions first. Then the browser extension or “Log a use” shows how often you really use each one." action={<AddSubscriptionAction />} />
            ) : rows.length === 0 ? (
              <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nothing in this view.</p>
            ) : (
              <ul className="divide-y rounded-2xl border">
                {rows.map((item) => {
                  const { usage, subscription } = item;
                  const currency = subscription.currency as Currency;
                  const unused = hasUsageEvidence(item) && usage.activeDays30 === 0;
                  // The same numbers as the subscription card: uses (visits of a
                  // minute or more, or logged uses) this month and the cost of each.
                  const usesThisMonth = subscription.usesThisMonth ?? usage.monthly[usage.monthly.length - 1]?.sessions ?? 0;
                  const costPerUse = usesThisMonth > 0 ? subscription.monthlyCost / usesThisMonth : null;
                  return (
                    <li key={subscription.id} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto] md:items-center" data-testid={`usage-row-${subscription.id}`}>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-semibold">{subscription.name}</p>
                          <CoverageBadge status={usage.coverage.status} title={usage.coverage.message} />
                          {unused ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-200">Not used in 30 days</span> : null}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatAmount(subscription.monthlyCost, currency)}/mo · last used {formatRelativeDays(usage.daysSinceLastUse).toLowerCase()}
                        </p>
                        {usage.coverage.status !== "measured" && usage.coverage.status !== "manual" ? (
                          <p className="mt-1 text-xs text-muted-foreground">{usage.coverage.message}</p>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-3 gap-3 md:contents">
                      <Metric
                        label="Uses this month"
                        value={String(usesThisMonth)}
                        sub={`${usage.activeDays30} active day${usage.activeDays30 === 1 ? "" : "s"} in 30 d`}
                      />
                      <Metric
                        label="Time used (30 d)"
                        value={usage.activeMinutes30 > 0 ? formatMinutes(usage.activeMinutes30) : "—"}
                        sub={usage.idleMinutes30 > 0 ? `+ ${formatMinutes(usage.idleMinutes30)} open but idle` : usage.coverage.status === "manual" ? "not timed for manual logs" : ""}
                      />
                      <Metric
                        label="Cost per use"
                        value={costPerUse !== null ? formatAmount(costPerUse, currency) : unused ? "Unused" : "—"}
                        sub={usage.costPerActiveDay !== null
                          ? `${formatAmount(usage.costPerActiveDay, currency)} per active day`
                          : costPerUse !== null && usage.coverage.status === "partial"
                            ? "so far this month"
                            : ""}
                      />
                      </div>
                      <div className="flex items-center justify-between gap-4 md:flex-col md:items-end">
                        <div className="flex flex-col items-start gap-1 md:items-end">
                          <MonthBars values={usage.monthly.map((point) => point.activeDays)} labels={monthLabels} />
                          <TrendBadge trend={usage.trend} pct={usage.activeDaysPrev30 > 0 ? ((usage.activeDays30 - usage.activeDaysPrev30) / usage.activeDaysPrev30) * 100 : null} />
                        </div>
                        <Button size="sm" variant="outline" onClick={() => logUse(item)} disabled={logging === subscription.id} title="Count today as an active day">
                          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          {logging === subscription.id ? "Logging…" : "Log a use"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Card className="rounded-2xl">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">Usage over time</CardTitle>
              <p className="text-sm text-muted-foreground">Compare this month with earlier months.</p>
            </CardHeader>
            <CardContent>
              <UsageHistoryChart history={overview.usageHistory} />
            </CardContent>
          </Card>

          <Card className="rounded-2xl bg-muted/30">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg"><Info className="h-4 w-4" aria-hidden="true" />How usage is measured</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm leading-6 text-muted-foreground">
              <p><span className="font-semibold text-foreground">Use:</span> one visit with at least a minute of active use, or a use you log yourself. Coming back after 30 minutes away counts as a new use.</p>
              <p><span className="font-semibold text-foreground">Active day:</span> at least one minute of real use — the tab is in front and the window is focused (just reading or watching counts too), or audio/video is playing.</p>
              <p><span className="font-semibold text-foreground">Not counted:</span> a tab left open in the background, or a page left untouched for more than 15 minutes (shown as idle time).</p>
              <p><span className="font-semibold text-foreground">Apps on phone or TV</span> cannot be seen by the browser extension. For those, use “Log a use”, or Subveris shows the usage as unknown rather than unused.</p>
              <p><span className="font-semibold text-foreground">Trends</span> need about two months of data before Subveris calls usage rising or dropping.</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <FeatureLink id="savings" label="See what to save" />
                <FeatureLink id="scores" label="See value scores" />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-sky-200 bg-card p-4 shadow-sm dark:border-border">
      <p className="text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">{label}</p>
      <p className={`mt-2 text-2xl font-semibold tabular-nums ${tone ?? "text-foreground"}`}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

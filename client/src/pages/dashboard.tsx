import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { openTour } from "@/lib/tour-events";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, BarChart3, Bell, CalendarClock, Plus, Radio, TrendingDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useAuth } from "@/lib/auth-context";
import { shouldUseFamilyAwareSpending, useFamilyDataMode } from "@/hooks/use-family-data";
import { getVisibleFamilySubscriptions } from "@/lib/family-data";
import { getCurrentMonthFamilySpend } from "@/lib/family-metrics";
import { normalizeMonthlySpendingSeries } from "@/lib/utils";
import { FEATURES, type FeatureId } from "@/lib/features";
import { findSubscription, formatDateLabel, useIntelligence } from "@/lib/intelligence";
import { FeatureIcon, FeatureLink, ScoreRing, TrackingBanner, TrendBadge } from "@/components/intelligence/feature-ui";
import { PilotReminder } from "@/components/pilot-reminder";
import { TipsOptIn } from "@/components/tips-opt-in";
import { GettingStarted, useGettingStarted } from "@/components/intelligence/getting-started";
import { OpportunityCard } from "@/components/intelligence/opportunity-card";
import { PlanPayback } from "@/components/intelligence/plan-payback";
import { UsageHistoryChart } from "@/components/intelligence/usage-history-chart";
import type { Subscription, MonthlySpending, SpendingByCategory } from "@shared/schema";

const LazySpendingChart = lazy(() =>
  import("@/components/spending-chart").then(({ SpendingChart }) => ({ default: SpendingChart }))
);

function DeferredSpendingChart({
  monthlyData,
  categoryData,
  isLoading,
  trendLabel,
}: {
  monthlyData: MonthlySpending[] | undefined;
  categoryData: SpendingByCategory[] | undefined;
  isLoading: boolean;
  trendLabel: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (shouldLoad) return;
    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShouldLoad(true);
        observer.disconnect();
      },
      { rootMargin: "200px" },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [shouldLoad]);

  return (
    <div ref={containerRef} className="min-h-[420px]">
      {shouldLoad ? (
        <Suspense fallback={<div className="h-[420px] animate-pulse rounded-md bg-muted/40" />}>
          <LazySpendingChart
            monthlyData={monthlyData}
            categoryData={categoryData}
            isLoading={isLoading}
            trendLabel={trendLabel}
          />
        </Suspense>
      ) : (
        <div className="h-[420px]" aria-hidden="true" />
      )}
    </div>
  );
}

export default function Dashboard() {
  const { formatAmount, convertAmount, currency: displayCurrency } = useCurrency();
  const { user } = useAuth();
  const { familyGroupId, showFamilyData, isFamilyGroupOwner } = useFamilyDataMode();
  const shouldUseFamilyAwareSpendingData = shouldUseFamilyAwareSpending(familyGroupId, showFamilyData, isFamilyGroupOwner);

  const { data: metrics, isLoading: metricsLoading } = useQuery({
    queryKey: ["/api/metrics"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/metrics");
      return response.json();
    },
    refetchInterval: false,
  });

  const { data: personalSubscriptions = [], isLoading: subscriptionsLoading } = useQuery<Subscription[]>({
    queryKey: ["/api/subscriptions"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/subscriptions");
      return response.json();
    },
    refetchInterval: false,
  });

  const { data: detectedSubscriptionRows = [] } = useQuery<Subscription[]>({
    queryKey: ["/api/subscriptions", "detected"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/subscriptions?includeDetected=true");
      return response.json();
    },
    refetchInterval: false,
  });

  const { data: familyData } = useQuery<any>({
    queryKey: ["/api/family-groups", familyGroupId, "family-data"],
    enabled: !!familyGroupId,
    queryFn: async () => {
      if (!familyGroupId) return null;
      const response = await apiRequest("GET", `/api/family-groups/${familyGroupId}/family-data`);
      return response.json();
    },
    refetchInterval: false,
  });

  const { data: monthlySpending, isLoading: monthlySpendingLoading } = useQuery<MonthlySpending[]>({
    queryKey: ["/api/spending/monthly", shouldUseFamilyAwareSpendingData],
    queryFn: async () => {
      const response = await apiRequest("GET", shouldUseFamilyAwareSpendingData ? "/api/spending/monthly?family=true" : "/api/spending/monthly");
      return response.json();
    },
    refetchInterval: false,
  });

  const { data: categorySpending, isLoading: categorySpendingLoading } = useQuery<SpendingByCategory[]>({
    queryKey: ["/api/spending/category", shouldUseFamilyAwareSpendingData],
    queryFn: async () => {
      const response = await apiRequest("GET", shouldUseFamilyAwareSpendingData ? "/api/spending/category?family=true" : "/api/spending/category");
      return response.json();
    },
    refetchInterval: false,
  });

  const familySubscriptions = useMemo(
    () => getVisibleFamilySubscriptions(familyData, user?.id),
    [familyData, user?.id]
  );

  const isMemberFamilyView = Boolean(familyGroupId) && !isFamilyGroupOwner;
  const familyAwareMode = showFamilyData === true || isMemberFamilyView;
  const subscriptions = familyAwareMode ? familySubscriptions : personalSubscriptions;

  const monthlySpendingData = monthlySpending;

  const categorySpendingData = familyAwareMode && familyData?.byCategory && familyData.byCategory.length > 0
    ? familyData.byCategory
    : categorySpending;

  const normalizedMonthlySpending = normalizeMonthlySpendingSeries(
    monthlySpendingData,
    6,
    familyAwareMode ? familyData?.timeZone : undefined,
  );

  const familyCurrentMonthSpend = useMemo(() => {
    if (!familyAwareMode) return 0;
    const currentEntry = Array.isArray(monthlySpendingData)
      ? monthlySpendingData.find((entry: any) => entry?.isCurrentMonth)
      : undefined;
    if (currentEntry && typeof currentEntry.amount === 'number') {
      return Number(currentEntry.amount) || 0;
    }
    return getCurrentMonthFamilySpend(familyData, monthlySpendingData);
  }, [familyAwareMode, familyData, monthlySpendingData]);

  const totalMonthlySpend = familyAwareMode ? familyCurrentMonthSpend : (metrics?.totalMonthlySpend ?? 0);
  const calculatedAssignedFamilyCost = useMemo(() => {
    if (!familyAwareMode || !user?.id) return 0;
    const subscriptions = Array.isArray(familyData?.subscriptions) ? familyData.subscriptions : [];
    const sharedSubscriptions = Array.isArray(familyData?.sharedSubscriptions) ? familyData.sharedSubscriptions : [];
    const splits = Array.isArray(familyData?.costSplits) ? familyData.costSplits : [];

    return sharedSubscriptions.reduce((total: number, shared: any) => {
      const sharedId = String(shared?.id || "");
      const userId = String(user.id);
      const subscriptionId = String(shared?.subscription_id || shared?.subscription?.id || "");
      const subscription = subscriptions.find((item: any) => String(item?.id) === subscriptionId);
      if (!subscription) return total;

      const relevantSplits = splits.filter((split: any) => {
        const splitSharedId = String(split?.sharedSubscriptionId || split?.shared_subscription_id || "");
        return splitSharedId === sharedId;
      });

      const userSplit = relevantSplits.find((split: any) => String(split?.userId || split?.user_id || "") === userId);
      if (userSplit) {
        const amount = Number(subscription.amount) || 0;
        const percentage = Number(userSplit?.percentage) || 0;
        return total + convertAmount((amount * percentage) / 100, subscription.currency || "USD", "USD");
      }

      const defaultRecipientId = String(shared?.shared_with_user_id || shared?.sharedWithUserId || "");
      const hasExplicitSplit = relevantSplits.length > 0;
      if (!hasExplicitSplit && defaultRecipientId === userId) {
        const amount = Number(subscription.amount) || 0;
        return total + convertAmount(amount, subscription.currency || "USD", "USD");
      }

      return total;
    }, 0);
  }, [convertAmount, familyAwareMode, familyData, user?.id]);

  const assignedFamilyCost = familyAwareMode
    ? (Number(familyData?.metrics?.assignedFamilyCost) || calculatedAssignedFamilyCost || 0)
    : 0;
  const intelligence = useIntelligence();
  const overview = intelligence.data;
  const checklist = useGettingStarted(overview);
  // Personal view: the intelligence engine is the single source of truth, so
  // spend, usage and savings on this page always add up. Family view keeps the
  // family-aware spend (your share of shared subscriptions).
  const monthlySpend = familyAwareMode ? totalMonthlySpend : (overview?.totals.monthlyUSD ?? totalMonthlySpend);
  const annualSpend = Math.round(monthlySpend * 12 * 100) / 100;
  const detectedSubscriptions = (detectedSubscriptionRows || []).filter(
    (sub) => sub?.isDetected === true || (sub as any)?.is_detected === true
  ).length;
  const chartLoading = monthlySpendingLoading || categorySpendingLoading || (showFamilyData === true && !familyData);

  const savings = overview?.savings;
  const topOpportunities = savings?.opportunities.slice(0, 3) ?? [];
  const declining = (overview?.declining ?? [])
    .map((id) => findSubscription(overview, id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 4);
  const renewals = overview?.renewals.slice(0, 5) ?? [];
  const alerts = overview?.alerts.filter((alert) => alert.category !== "renewal").slice(0, 3) ?? [];
  const totals = overview?.totals;
  // Only usage Subveris can rely on; "partly measured" can mean the extension simply has no data yet.
  const usageKnownCount = totals ? totals.measuredCount + totals.selfReportedCount : 0;

  const kpis: Array<{ id: FeatureId; label: string; value: string; detail: string; href: string }> = [
    {
      id: "overview",
      label: familyAwareMode ? "Family spend" : "You pay",
      value: `${formatAmount(monthlySpend)}/mo`,
      detail: `${formatAmount(annualSpend)} per year${familyAwareMode ? ` · your share ${formatAmount(assignedFamilyCost)}` : ""}`,
      href: "/subscriptions",
    },
    {
      id: "usage",
      label: "You use",
      value: totals ? `${totals.usedLast30Count} of ${totals.activeCount}` : "—",
      detail: totals
        ? usageKnownCount > 0
          ? `used in the last 30 days · ${usageKnownCount} with usage data`
          : "no usage data yet — set up tracking"
        : "loading usage",
      href: FEATURES.usage.url,
    },
    {
      id: "savings",
      label: "You could save",
      value: savings ? `${formatAmount(savings.totals.potentialMonthlyUSD)}/mo` : "—",
      detail: savings
        ? savings.totals.achievedMonthlyUSD > 0
          ? `${formatAmount(savings.totals.potentialAnnualUSD)}/yr · already saved ${formatAmount(savings.totals.achievedMonthlyUSD)}/mo`
          : savings.totals.potentialMonthlyUSD > 0
            ? `${formatAmount(savings.totals.potentialAnnualUSD)} per year · ${savings.totals.openCount} suggestion${savings.totals.openCount === 1 ? "" : "s"}`
            : "No confirmed savings yet"
        : "loading savings",
      href: FEATURES.savings.url,
    },
    {
      id: "scores",
      label: "Average value",
      value: totals?.averageScore !== null && totals?.averageScore !== undefined ? `${totals.averageScore}/100` : "—",
      detail: totals
        ? totals.scoredCount > 0
          ? `${totals.scoredCount} of ${totals.activeCount} subscriptions scored`
          : usageKnownCount > 0
            ? "first scores after 14 days of usage"
            : "scores appear once usage is known"
        : "loading scores",
      href: FEATURES.scores.url,
    },
  ];

  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 md:p-8">
        <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">Dashboard</h1>
            <p className="mt-1 text-sm text-muted-foreground">What you pay, what you use and what to change.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/subscriptions"><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add subscription</Link>
            </Button>
            {detectedSubscriptions > 0 && (
              <Button asChild size="sm" variant="outline" className="border-amber-300 text-amber-900 dark:border-amber-800 dark:text-amber-100">
                <Link href="/detected-subscriptions"><Radio className="mr-1.5 h-4 w-4" aria-hidden="true" />Review {detectedSubscriptions} detected</Link>
              </Button>
            )}
            <Button asChild size="sm" variant="outline">
              <Link href={FEATURES.assistant.url}><FeatureIcon id="assistant" size="sm" className="mr-1.5 h-5 w-5" />Ask the assistant</Link>
            </Button>
          </div>
        </header>

        {checklist.visible ? (
          <GettingStarted
            checklist={checklist}
            extra={
              <Button type="button" size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={openTour}>
                Take the tour
              </Button>
            }
          />
        ) : overview ? (
          <TrackingBanner overview={overview} compact />
        ) : null}

        <PilotReminder />
        <TipsOptIn hasSubscriptions={(subscriptions?.length ?? 0) > 0} />

        <section aria-label="Key numbers" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-tour="kpis">
          {kpis.map((kpi) => {
            const feature = FEATURES[kpi.id];
            return (
              <Link
                key={kpi.label}
                href={kpi.href}
                className={`group rounded-2xl border bg-card p-4 shadow-sm transition hover:shadow-md ${feature.tone.border}`}
                data-testid={`kpi-${kpi.id}`}
              >
                <div className="flex items-center justify-between">
                  <p className={`text-xs font-semibold uppercase tracking-wide ${feature.tone.text}`}>{kpi.label}</p>
                  <FeatureIcon id={kpi.id} size="sm" />
                </div>
                {intelligence.isLoading && kpi.id !== "overview" ? (
                  <Skeleton className="mt-3 h-8 w-28" />
                ) : (
                  <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">{kpi.value}</p>
                )}
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{kpi.detail}</p>
              </Link>
            );
          })}
        </section>

        <PlanPayback achievedMonthlyUSD={savings?.totals.achievedMonthlyUSD} />

        <div className="grid gap-6 xl:grid-cols-[1.55fr_1fr]">
          <div className="space-y-6">
            <Card className={`rounded-2xl border ${FEATURES.savings.tone.border}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
                <div className="flex items-start gap-3">
                  <FeatureIcon id="savings" />
                  <div>
                    <CardTitle className="text-lg">What to change</CardTitle>
                    <p className="text-sm text-muted-foreground">Your biggest savings, with the reason behind each one.</p>
                  </div>
                </div>
                <FeatureLink id="savings" label="All savings" className="hidden sm:inline-flex" />
              </CardHeader>
              <CardContent className="space-y-3">
                {intelligence.isLoading ? (
                  <>
                    <Skeleton className="h-28 rounded-2xl" />
                    <Skeleton className="h-28 rounded-2xl" />
                  </>
                ) : intelligence.isError ? (
                  <p className="text-sm text-muted-foreground">Savings could not be loaded right now. <button type="button" className="font-semibold underline" onClick={() => intelligence.refetch()}>Try again</button></p>
                ) : topOpportunities.length > 0 ? (
                  topOpportunities.map((opportunity) => <OpportunityCard key={opportunity.key} opportunity={opportunity} compact />)
                ) : (
                  <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                    {overview && overview.subscriptions.length === 0
                      ? "Add your subscriptions first. Subveris then shows here what to cancel, downgrade or switch, with the amount and the reason."
                      : "No savings to act on right now. Subveris keeps checking usage and prices and will tell you when something changes."}
                  </p>
                )}
                <FeatureLink id="savings" label="All savings" className="sm:hidden" />
              </CardContent>
            </Card>

            <Card className="rounded-2xl">
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
                <div className="flex items-start gap-3">
                  <FeatureIcon id="overview" />
                  <div>
                    <CardTitle className="text-lg">Spending history</CardTitle>
                    <p className="text-sm text-muted-foreground">What you paid per month and by category.</p>
                  </div>
                </div>
                <BarChart3 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </CardHeader>
              <CardContent>
                <DeferredSpendingChart
                  monthlyData={normalizedMonthlySpending}
                  categoryData={categorySpendingData}
                  isLoading={chartLoading}
                  trendLabel="Last 6 months"
                />
              </CardContent>
            </Card>

            <Card className={`rounded-2xl border ${FEATURES.usage.tone.border}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
                <div className="flex items-start gap-3">
                  <FeatureIcon id="usage" />
                  <div>
                    <CardTitle className="text-lg">Usage history</CardTitle>
                    <p className="text-sm text-muted-foreground">How often you actually used your subscriptions.</p>
                  </div>
                </div>
                <FeatureLink id="usage" label="Usage details" className="hidden sm:inline-flex" />
              </CardHeader>
              <CardContent>
                {overview ? <UsageHistoryChart history={overview.usageHistory} /> : <Skeleton className="h-44 rounded-2xl" />}
              </CardContent>
            </Card>
          </div>

          <aside className="space-y-6">
            <Card className="rounded-2xl">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900"><CalendarClock className="h-4 w-4" aria-hidden="true" /></span>
                  <div>
                    <CardTitle className="text-lg">Renews in the next 30 days</CardTitle>
                    <p className="text-sm text-muted-foreground">So no charge surprises you.</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {!overview ? (
                  <Skeleton className="h-32 rounded-2xl" />
                ) : renewals.length > 0 ? (
                  <ul className="divide-y">
                    {renewals.map((renewal) => (
                      <li key={`${renewal.subscriptionId}-${renewal.date}`} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{renewal.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateLabel(renewal.date, { weekday: "short", month: "short", day: "numeric" })} · {renewal.daysUntil === 0 ? "today" : renewal.daysUntil === 1 ? "tomorrow" : `in ${renewal.daysUntil} days`}
                          </p>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">{formatAmount(renewal.amount, renewal.currency as Currency)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Nothing renews in the next 30 days.</p>
                )}
                <Link href="/calendar" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-foreground hover:underline">
                  Open calendar <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </CardContent>
            </Card>

            <Card className={`rounded-2xl border ${FEATURES.usage.tone.border}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white"><TrendingDown className="h-4 w-4" aria-hidden="true" /></span>
                  <div>
                    <CardTitle className="text-lg">Usage dropping</CardTitle>
                    <p className="text-sm text-muted-foreground">Used much less than before.</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {!overview ? (
                  <Skeleton className="h-24 rounded-2xl" />
                ) : declining.length > 0 ? (
                  <ul className="space-y-3">
                    {declining.map((item) => (
                      <li key={item.subscription.id} className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.subscription.name}</p>
                          <p className="text-xs text-muted-foreground">{item.usage.activeDays30} active days vs {item.usage.activeDaysPrev30} the 30 days before</p>
                        </div>
                        <TrendBadge trend={item.usage.trend} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {usageKnownCount > 0 ? "No subscription is losing use." : "Needs usage data from the extension or your own logs."}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card className={`rounded-2xl border ${FEATURES.scores.tone.border}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
                <div className="flex items-center gap-3">
                  <FeatureIcon id="scores" />
                  <div>
                    <CardTitle className="text-lg">Lowest value</CardTitle>
                    <p className="text-sm text-muted-foreground">What you get for what you pay.</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {!overview ? (
                  <Skeleton className="h-24 rounded-2xl" />
                ) : (
                  (() => {
                    const lowest = overview.subscriptions
                      .filter((item) => item.score.status === "scored")
                      .sort((a, b) => (a.score.score ?? 0) - (b.score.score ?? 0))
                      .slice(0, 3);
                    return lowest.length > 0 ? (
                      <ul className="space-y-3">
                        {lowest.map((item) => (
                          <li key={item.subscription.id} className="flex items-center gap-3">
                            <ScoreRing score={item.score.score} grade={item.score.grade} size={40} />
                            <div className="min-w-0">
                              <p className="truncate font-medium">{item.subscription.name}</p>
                              <p className="line-clamp-2 text-xs text-muted-foreground">{item.score.summary}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">Scores appear once Subveris knows how much you use your subscriptions.</p>
                    );
                  })()
                )}
                <FeatureLink id="scores" label="All scores" className="mt-4" />
              </CardContent>
            </Card>

            {alerts.length > 0 ? (
              <Card className={`rounded-2xl border ${FEATURES.alerts.tone.border}`}>
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-3">
                    <FeatureIcon id="alerts" />
                    <div>
                      <CardTitle className="text-lg">Needs attention</CardTitle>
                      <p className="text-sm text-muted-foreground">Ranked by money at stake.</p>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-3">
                    {alerts.map((alert) => (
                      <li key={alert.dedupeKey}>
                        <Link href={alert.link} className="flex items-start gap-3 rounded-xl p-2 -m-2 hover:bg-muted/60">
                          <Bell className={`mt-0.5 h-4 w-4 shrink-0 ${alert.severity === "high" ? "text-rose-500" : "text-orange-500"}`} aria-hidden="true" />
                          <span>
                            <span className="block text-sm font-medium">{alert.title}</span>
                            <span className="block text-xs text-muted-foreground">{alert.body}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : null}
          </aside>
        </div>
      </div>
    </div>
  );
}

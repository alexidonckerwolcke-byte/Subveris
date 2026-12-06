import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { BarChart3, Calendar, Clock, DollarSign, Radio, Search, TrendingDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useAuth } from "@/lib/auth-context";
import { shouldUseFamilyAwareSpending, useFamilyDataMode } from "@/hooks/use-family-data";
import { getVisibleFamilySubscriptions } from "@/lib/family-data";
import { calculatePotentialSavings } from "@/lib/health-score";
import { getCurrentMonthFamilySpend } from "@/lib/family-metrics";
import { isPendingDetectedSubscription } from "@/lib/recommendations";
import { calculateMonthlySpendingSeries, normalizeMonthlySpendingSeries } from "@/lib/utils";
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

function parseBillingDate(date?: string | Date | null) {
  if (!date) return null;
  const parsed = date instanceof Date ? date : new Date(String(date));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatShortDate(date?: string | Date | null) {
  const parsed = parseBillingDate(date);
  if (!parsed) return "Unknown";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function getUpcomingRenewals(subscriptions: Subscription[] = []) {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  return subscriptions
    .map((subscription) => {
      const rawDate =
        (subscription as any).nextBillingDate ||
        (subscription as any).next_billing_at ||
        (subscription as any).next_billing_date ||
        (subscription as any).next_billing ||
        null;
      const date = parseBillingDate(rawDate);
      if (!date) return null;
      return { subscription, date };
    })
    .filter((item): item is { subscription: Subscription; date: Date } => item !== null)
    .filter((item) => item.date.getFullYear() === currentYear && item.date.getMonth() === currentMonth)
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .slice(0, 3)
    .map((item) => ({
      id: item.subscription.id,
      title: item.subscription.name || "Subscription",
      amount: Number(item.subscription.amount || 0),
      date: item.date,
      frequency: item.subscription.frequency || "monthly",
    }));
}

export default function Dashboard() {
  const { formatAmount, convertAmount, currency: displayCurrency } = useCurrency();
  const { user } = useAuth();
  const { familyGroupId, showFamilyData, isFamilyGroupOwner } = useFamilyDataMode();
  const [, navigate] = useLocation();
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
  const annualProjection = Math.round(totalMonthlySpend * 12 * 100) / 100;
  const activeSubscriptions = (familyAwareMode
    ? familySubscriptions
    : (subscriptions || [])).filter(
      (sub) => sub?.status === "active" && !isPendingDetectedSubscription(sub)
    ).length;
  const detectedSubscriptions = (detectedSubscriptionRows || []).filter(
    (sub) => sub?.isDetected === true || (sub as any)?.is_detected === true
  ).length;
  const potentialSavings = useMemo(
    () => calculatePotentialSavings(subscriptions || [], (amount, fromCurrency, toCurrency) =>
      convertAmount(amount, (fromCurrency || "USD") as Currency, (toCurrency || "USD") as Currency)
    ),
    [subscriptions, convertAmount]
  );
  const unusedSubscriptionCount = metrics?.unusedSubscriptions ?? 0;
  const averageSubscriptionCost = activeSubscriptions > 0 ? Math.round((totalMonthlySpend / activeSubscriptions) * 100) / 100 : 0;
  const chartLoading = monthlySpendingLoading || categorySpendingLoading || (showFamilyData === true && !familyData);
  const heroTitle = potentialSavings > 0 ? `${formatAmount(potentialSavings)}/mo` : "No immediate savings";
  const heroSubtitle = potentialSavings > 0 ? `Subveris has identified ${formatAmount(potentialSavings)} in recoverable monthly spend.` : "Your subscriptions are currently balanced. Check back for new opportunities.";
  const metricCards = [
    {
      label: "Monthly spend",
      value: formatAmount(totalMonthlySpend),
      helper: "/mo",
      Icon: DollarSign,
      iconClass: "text-sky-500",
    },
    {
      label: "Yearly projection",
      value: formatAmount(annualProjection),
      helper: "/yr",
      Icon: BarChart3,
      iconClass: "text-emerald-500",
    },
    {
      label: "Active subscriptions",
      value: `${activeSubscriptions}`,
      helper: "active",
      Icon: Clock,
      iconClass: "text-violet-500",
    },
    {
      label: "Detected subscriptions",
      value: `${detectedSubscriptions}`,
      helper: "extension",
      Icon: Search,
      iconClass: "text-amber-500",
    },
    ...(familyAwareMode ? [{
      label: "Your family cost",
      value: formatAmount(assignedFamilyCost),
      helper: "assigned share",
      Icon: DollarSign,
      iconClass: "text-rose-500",
    }] : []),
  ];

  const upcomingRenewals = useMemo(() => getUpcomingRenewals(subscriptions), [subscriptions]);

  return (
    <div className="flex-1 overflow-auto">
      <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
        <div className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.32em] text-slate-500 dark:text-slate-400">
            Command Center
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Dashboard
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">
            A clean overview of your subscription spend, top alerts, next renewals, and quick actions.
          </p>
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          <div className="space-y-6">
            <Card className="rounded-3xl border-transparent bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-100 p-6 text-slate-900 shadow-sm dark:border-transparent dark:from-slate-950 dark:via-slate-900 dark:to-slate-800 dark:text-white">
              <CardHeader className="p-0">
                <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.32em] text-slate-500 dark:text-slate-400">
                      Total potential savings
                    </p>
                    <h2 className="mt-3 text-4xl font-semibold tracking-tight text-slate-900 dark:text-white">
                      {heroTitle}
                    </h2>
                    <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">
                      {heroSubtitle}
                    </p>
                  </div>
                  <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-slate-900/10 text-slate-900 shadow-lg shadow-slate-900/10 dark:bg-white/10 dark:text-white">
                    <TrendingDown className="h-7 w-7" />
                  </div>
                </div>
              </CardHeader>
            </Card>

            <div className="grid gap-4 md:grid-cols-3">
              {metricCards.map((metric) => {
                const Icon = metric.Icon;
                return (
                  <Card key={metric.label} className="rounded-3xl shadow-sm">
                    <div className="flex items-start gap-4">
                      <div className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 ${metric.iconClass} bg-opacity-20`}>
                        <Icon className={`h-5 w-5 ${metric.iconClass}`} />
                      </div>
                      <div>
                        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                          {metric.label}
                        </p>
                        <p className="mt-3 text-2xl font-semibold text-slate-900 dark:text-white">
                          {metric.value}
                        </p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{metric.helper}</p>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            <Card className="rounded-3xl border-slate-200/80 bg-card p-6 shadow-sm">
              <CardHeader className="p-0">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-xl font-semibold text-slate-900 dark:text-white">
                      Spending overview
                    </CardTitle>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Monthly trend and category breakdown.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <BarChart3 className="h-4 w-4" />
                    Chart
                  </div>
                </div>
              </CardHeader>
              <CardContent className="mt-6 p-0">
                <DeferredSpendingChart
                  monthlyData={normalizedMonthlySpending}
                  categoryData={categorySpendingData}
                  isLoading={chartLoading}
                  trendLabel="Last 6 months"
                />
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="rounded-3xl border-slate-200/80 bg-card p-6 shadow-sm">
              <CardHeader className="p-0">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-xl font-semibold text-slate-900 dark:text-white">Quick actions</CardTitle>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Manage subscriptions faster.</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="mt-6 p-0">
                <div className="grid gap-3">
                  <Button
                    type="button"
                    className="w-full rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                    onClick={() => window.location.assign("/subscriptions")}
                  >
                    + Add Subscription
                  </Button>

                  <Button
                    type="button"
                    className="w-full rounded-full border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-900"
                    onClick={() => navigate("/cost-optimizer")}
                  >
                    Review AI recommendations
                  </Button>

                  {detectedSubscriptions > 0 && (
                    <Button
                      type="button"
                      className="w-full rounded-full border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 transition hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100 dark:hover:bg-amber-950/50"
                      onClick={() => navigate("/detected-subscriptions")}
                    >
                      <Radio className="mr-2 inline h-4 w-4" aria-hidden="true" />
                      View {detectedSubscriptions} detected
                    </Button>
                  )}

                  <Button
                    type="button"
                    className="w-full rounded-full border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-900"
                    onClick={() => navigate("/calendar")}
                  >
                    View upcoming renewals
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-slate-200/80 bg-card p-6 shadow-sm">
              <CardHeader className="p-0">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-xl font-semibold text-slate-900 dark:text-white">Upcoming renewals</CardTitle>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Next 3 bills due this month.</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="mt-6 p-0">
                <div className="space-y-4">
                  {upcomingRenewals.length > 0 ? (
                    upcomingRenewals.map((renewal) => (
                      <div key={renewal.id} className="flex gap-4 rounded-3xl border border-slate-200/70 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950/60">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950">
                          <Calendar className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-3">
                            <p className="font-semibold text-slate-900 dark:text-white">{renewal.title}</p>
                            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {renewal.frequency}
                            </span>
                          </div>
                          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Due {formatShortDate(renewal.date)}</p>
                          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                            {formatAmount(renewal.amount)}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-3xl border border-dashed border-slate-300/70 bg-slate-50 px-4 py-10 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-400">
                      No renewals due this month. Your next charges will appear here once they are scheduled.
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

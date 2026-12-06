import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PremiumGate } from "@/components/premium-gate";
import { useSubscription } from "@/lib/subscription-context";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { shouldUseFamilyAwareSpending, useFamilyDataMode } from "@/hooks/use-family-data";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useAuth } from "@/lib/auth-context";
import { getCurrentMonthFamilySpend } from "@/lib/family-metrics";
import {
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Zap,
  Activity,
  Clock,
  DollarSign,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Pause,
  Clock3,
  TrendingDown,
  CircleHelp,
} from "lucide-react";
import type { AIRecommendation } from "@shared/schema";
import {
  calculateMonthlyCost,
  dedupeByKey,
  isSubscriptionDeleted,
} from "@/lib/utils";
import { getFamilyMemberLabel, getVisibleFamilySubscriptions } from "@/lib/family-data";
import {
  calculateHealthScore as computeBaseHealthScore,
  calculatePotentialSavings,
  getSubscriptionsForPotentialSavings,
  getCurrentMonthUsageCount,
  getSubscriptionLastUsedDate,
  getSubscriptionActivitySignal,
  getSubscriptionPriorityScore,
  getSubscriptionSpendImpactById,
  hasSubscriptionActivityEvidence,
  sortSubscriptionsByActionability,
} from "@/lib/health-score";
import {
  getRecommendationsWithUsageFallback,
  isPendingDetectedSubscription,
  sortRecommendationsByActionability,
} from "@/lib/recommendations";

interface HealthScore {
  subscriptionId: string;
  name: string;
  score: number;
  category: "excellent" | "healthy" | "review" | "critical" | "unknown";
  usageFrequency: number | null;
  recency: number | null;
  dataQuality: "complete" | "limited" | "missing";
  lastUsed?: string;
  monthlyAmount: number;
  currency: string;
  sessionsPerMonth: number | null;
  costPerUse: number | null;
}

interface WasteDetection {
  subscriptionId: string;
  name: string;
  issues: ("unused" | "inactive" | "underused" | "status-mismatch" | "missing-data" | "cancellation-pending")[];
  lastUsed?: string;
  daysSinceUse: number | null;
  monthlyAmount: number;
  sessionsPerMonth: number | null;
  costPerUse: number | null;
  savingsPotential: number;
  currency: string;
}

function calculateHealthScore(sub: any, monthlySpendImpact = 0): HealthScore {
  const sessionsPerMonth = getCurrentMonthUsageCount(sub);
  const lastUsedDate = getSubscriptionLastUsedDate(sub);
  const monthlyAmount = calculateMonthlyCost(sub.amount || 0, sub.frequency || "monthly");
  const costPerUse = sessionsPerMonth && sessionsPerMonth > 0 ? monthlyAmount / sessionsPerMonth : null;

  // Use shared library function to compute base health score
  const baseScore = computeBaseHealthScore(sub, new Date(), undefined, monthlySpendImpact);

  return {
    subscriptionId: sub.id,
    name: sub.name,
    score: baseScore.score,
    category: baseScore.category,
    usageFrequency: baseScore.usageFrequency,
    recency: baseScore.recency,
    dataQuality: baseScore.dataQuality,
    lastUsed: lastUsedDate?.toISOString(),
    monthlyAmount,
    currency: sub.currency || "USD",
    sessionsPerMonth,
    costPerUse,
  };
}

function detectWaste(sub: any): WasteDetection | null {
  if (isSubscriptionDeleted(sub)) return null;

  const health = calculateHealthScore(sub);
  const lastUsedDate = getSubscriptionLastUsedDate(sub);
  const daysSinceUse = lastUsedDate
    ? Math.max(0, Math.floor((Date.now() - lastUsedDate.getTime()) / (1000 * 60 * 60 * 24)))
    : null;
  const issues: WasteDetection["issues"] = [];

  if (sub.status === "to-cancel") {
    issues.push("cancellation-pending");
  } else {
    const activitySignal = getSubscriptionActivitySignal(sub);
    if (activitySignal) issues.push(activitySignal);
  }

  if (issues.length === 0) return null;

  return {
    subscriptionId: sub.id,
    name: sub.name,
    issues,
    lastUsed: lastUsedDate?.toISOString(),
    daysSinceUse,
    monthlyAmount: health.monthlyAmount,
    sessionsPerMonth: health.sessionsPerMonth,
    costPerUse: health.costPerUse,
    savingsPotential: getSubscriptionsForPotentialSavings([sub]).length > 0
      ? health.monthlyAmount
      : 0,
    currency: sub.currency || "USD",
  };
}

interface PriorityAction {
  subscriptionId: string;
  title: string;
  description: string;
  savings: number;
  currency: string;
  confidence: number;
  priority: "critical" | "high" | "medium" | "low";
  action: string;
  recommendation: string;
  reasoning: string[];
  dataQuality: number;
  usageCount: number | null;
  lastUsedLabel: string;
  monthlyCost: number;
  costPerUse: number | null;
  savingsEstimateAvailable: boolean;
  memberName?: string;
  source: "gemini" | "usage";
}

function mapRecommendationToPriorityAction(
  rec: AIRecommendation,
  sub: any,
  health: HealthScore,
  memberName?: string,
  priorityScore = 0,
): PriorityAction {
  const priority = priorityScore >= 75
    ? "critical"
    : priorityScore >= 55
      ? "high"
      : priorityScore >= 35
        ? "medium"
        : "low";

  const action =
    rec.source === "usage" && rec.type === "alternative" && !rec.savingsEstimateAvailable
      ? "Review usage data"
      : rec.type === "cancel"
      ? "Cancel subscription"
      : rec.type === "downgrade"
        ? "Downgrade plan"
        : rec.type === "negotiate"
          ? "Negotiate rate"
          : "Switch subscription";

  const reasoning = [rec.description];

  const currentMonthUsage = getCurrentMonthUsageCount(sub);
  const usageCount = currentMonthUsage;
  const lastUsedDate = getSubscriptionLastUsedDate(sub);
  const lastUsedLabel = lastUsedDate
    ? `${Math.max(0, Math.floor((Date.now() - lastUsedDate.getTime()) / (1000 * 60 * 60 * 24)))}d ago`
    : "No usage recorded";

  const displayCurrency = rec.currency || (sub?.currency as string) || "USD";

  return {
    subscriptionId: rec.subscriptionId || sub?.id || "",
    title: rec.title,
    description: rec.description.split(".")[0].trim(),
    savings: rec.savings,
    currency: displayCurrency,
    confidence: Math.round(rec.confidence * 100),
    priority,
    action,
    recommendation: rec.description,
    reasoning,
    dataQuality: health.dataQuality === "complete" ? 100 : health.dataQuality === "limited" ? 60 : 0,
    usageCount,
    lastUsedLabel,
    monthlyCost: calculateMonthlyCost(Number(sub?.amount) || 0, sub?.frequency || "monthly"),
    costPerUse: health.costPerUse,
    savingsEstimateAvailable: rec.savingsEstimateAvailable ?? rec.type === "cancel",
    memberName,
    source: rec.source || "usage",
  };
}

function generatePriorityActions(
  recommendations: AIRecommendation[],
  subscriptions: any[],
  members?: any[],
  currentUserId?: string,
  convertAmountFn?: (amount: number, currency: Currency, targetCurrency: Currency) => number,
): PriorityAction[] {
  const spendImpactById = getSubscriptionSpendImpactById(
    subscriptions,
    convertAmountFn
      ? (amount, currency) => convertAmountFn(amount, currency as Currency, "USD")
      : undefined,
  );
  const recommendationsWithFallback = sortRecommendationsByActionability(
    getRecommendationsWithUsageFallback(recommendations, subscriptions),
    subscriptions,
    convertAmountFn
      ? (amount, currency) => convertAmountFn(amount, currency as Currency, "USD")
      : undefined,
  );
  const subscriptionsById = new Map(
    (subscriptions || [])
      .filter((sub) => sub && sub.id && sub.status !== "deleted" && !isPendingDetectedSubscription(sub))
      .map((sub) => [String(sub.id), sub])
  );

  return recommendationsWithFallback
    .map((recommendation) => {
      const sub = subscriptionsById.get(String(recommendation.subscriptionId));
      return sub
        ? mapRecommendationToPriorityAction(
            recommendation,
            sub,
            calculateHealthScore(sub),
            members ? getFamilyMemberLabel(sub, members, currentUserId) : undefined,
            getSubscriptionPriorityScore(
              sub,
              spendImpactById.get(String(sub.id)) || 0,
            ),
          )
        : null;
    })
    .filter((action): action is PriorityAction => action !== null)
    .slice(0, 5);
}

export default function CostOptimizer() {
  const { formatAmount, convertAmount } = useCurrency();
  const { tier } = useSubscription();
  const { user } = useAuth();
  const { familyGroupId, showFamilyData, isFamilyGroupOwner } = useFamilyDataMode();
  const shouldUseFamilyAwareSpendingData = shouldUseFamilyAwareSpending(
    familyGroupId,
    showFamilyData,
    isFamilyGroupOwner,
  );

  const [refreshingHealthScores, setRefreshingHealthScores] = useState(false);
  const [showAllRecommendations, setShowAllRecommendations] = useState(false);
  const [showAllHealthScores, setShowAllHealthScores] = useState(false);
  const [showAllWasteItems, setShowAllWasteItems] = useState(false);

  // Load personal metrics
  const { data: personalMetrics } = useQuery<any>({
    queryKey: ["/api/metrics"],
    refetchOnMount: true,
  });

  // Load subscriptions
  const { data: personalSubscriptions } = useQuery<any[]>({
    queryKey: ["/api/subscriptions"],
    refetchOnMount: true,
  });

  const recommendationsPath = showFamilyData && isFamilyGroupOwner && familyGroupId
    ? `/api/recommendations?family=true&familyGroupId=${encodeURIComponent(familyGroupId)}`
    : "/api/recommendations";
  const {
    data: generatedRecommendations = [],
    isLoading: recommendationsLoading,
    isError: recommendationsError,
    refetch: refetchRecommendations,
  } = useQuery<AIRecommendation[]>({
    queryKey: [recommendationsPath],
    queryFn: async () => {
      const response = await apiRequest("GET", recommendationsPath);
      return response.json();
    },
    enabled: tier !== "free" && (
      showFamilyData === false
      || (showFamilyData === true && isFamilyGroupOwner && !!familyGroupId)
    ),
    staleTime: 10 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const { data: familyData, refetch: refetchFamilyData } = useQuery<any>({
    queryKey: ["/api/family-groups", familyGroupId, "family-data"],
    enabled: !!familyGroupId,
    refetchOnMount: true,
  });

  const { data: monthlySpendingData } = useQuery<any[]>({
    queryKey: ["/api/spending/monthly", shouldUseFamilyAwareSpendingData],
    queryFn: async () => {
      const path = shouldUseFamilyAwareSpendingData
        ? "/api/spending/monthly?family=true"
        : "/api/spending/monthly";
      const response = await apiRequest("GET", path);
      return response.json();
    },
    refetchInterval: false,
  });

  const familySubscriptions = useMemo(
    () => getVisibleFamilySubscriptions(familyData, user?.id),
    [familyData, user?.id]
  );

  const familyAwareMode = shouldUseFamilyAwareSpendingData;
  const subscriptions = familyAwareMode ? familySubscriptions : personalSubscriptions;
  const optimizationSubscriptions = useMemo(
    () => (subscriptions || []).filter((sub) => !isPendingDetectedSubscription(sub)),
    [subscriptions]
  );

  const currentMonthSpending = useMemo(() => {
    if (!familyAwareMode) return personalMetrics?.totalMonthlySpend ?? 0;

    const currentEntry = monthlySpendingData?.find((entry) => entry?.isCurrentMonth);
    if (currentEntry && typeof currentEntry.amount === "number") {
      return Number(currentEntry.amount) || 0;
    }

    return getCurrentMonthFamilySpend(familyData, monthlySpendingData);
  }, [familyAwareMode, familyData, monthlySpendingData, personalMetrics?.totalMonthlySpend]);

  // Calculate metrics
  const orderedSubscriptions = useMemo(
    () => sortSubscriptionsByActionability(
      optimizationSubscriptions,
      new Date(),
      (amount, currency) => convertAmount(amount, currency as Currency, "USD"),
    ),
    [convertAmount, optimizationSubscriptions],
  );
  const monthlySpendImpactById = useMemo(
    () => getSubscriptionSpendImpactById(
      optimizationSubscriptions,
      (amount, currency) => convertAmount(amount, currency as Currency, "USD"),
    ),
    [convertAmount, optimizationSubscriptions],
  );
  const subscriptionOrder = useMemo(
    () => new Map(orderedSubscriptions.map((sub, index) => [String(sub.id), index])),
    [orderedSubscriptions],
  );
  const healthScores = useMemo(
    () => optimizationSubscriptions
      .filter((s) => s && s.status !== "deleted")
      .map((sub) => calculateHealthScore(
        sub,
        monthlySpendImpactById.get(String(sub.id)) || 0,
      ))
      .sort((a, b) => (subscriptionOrder.get(a.subscriptionId) ?? Number.MAX_SAFE_INTEGER)
        - (subscriptionOrder.get(b.subscriptionId) ?? Number.MAX_SAFE_INTEGER)),
    [monthlySpendImpactById, optimizationSubscriptions, subscriptionOrder],
  );

  const priorityActions = useMemo(
    () => generatePriorityActions(
      generatedRecommendations,
      optimizationSubscriptions,
      showFamilyData ? familyData?.members : undefined,
      showFamilyData ? user?.id : undefined,
      convertAmount,
    ),
    [convertAmount, familyData?.members, generatedRecommendations, optimizationSubscriptions, showFamilyData, user?.id]
  );

  const wasteItems = useMemo(
    () => optimizationSubscriptions
      .map(detectWaste)
      .filter((w): w is WasteDetection => w !== null)
      .sort((a, b) =>
        (subscriptionOrder.get(a.subscriptionId) ?? Number.MAX_SAFE_INTEGER)
        - (subscriptionOrder.get(b.subscriptionId) ?? Number.MAX_SAFE_INTEGER)),
    [optimizationSubscriptions, subscriptionOrder],
  );
  const lowActivitySignals = healthScores.filter(
    (score) =>
      score.category === "critical" ||
      score.category === "review" ||
      score.category === "unknown",
  );
  const visiblePriorityActions = showAllRecommendations ? priorityActions : priorityActions.slice(0, 3);
  const visibleHealthScores = showAllHealthScores ? healthScores : healthScores.slice(0, 3);
  const visibleWasteItems = showAllWasteItems ? wasteItems : wasteItems.slice(0, 3);

  const monthlySavingsPotential = useMemo(() => {
    return calculatePotentialSavings(optimizationSubscriptions, (amount, fromCurrency, toCurrency) =>
      convertAmount(amount, (fromCurrency || "USD") as Currency, (toCurrency || "USD") as Currency)
    );
  }, [convertAmount, optimizationSubscriptions]);
  const potentialSavingsSubscriptions = useMemo(
    () => getSubscriptionsForPotentialSavings(optimizationSubscriptions),
    [optimizationSubscriptions],
  );

  const usageSnapshot = useMemo(() => {
    const activeSubscriptions = optimizationSubscriptions.filter((sub) => sub && sub.status !== "deleted");
    const recordedUsageCounts = activeSubscriptions
      .map((sub) => getCurrentMonthUsageCount(sub))
      .filter((count): count is number => count !== null);
    const usageCount = recordedUsageCounts.length > 0
      ? recordedUsageCounts.reduce((sum, count) => sum + count, 0)
      : null;
    const recentlyUsed = activeSubscriptions.filter((sub) => {
      const lastUsedDate = getSubscriptionLastUsedDate(sub);
      if (!lastUsedDate) return false;
      return (Date.now() - lastUsedDate.getTime()) / (1000 * 60 * 60 * 24) <= 30;
    }).length;

    return {
      usageCount,
      subscriptionsWithUsageData: recordedUsageCounts.length,
      activeSubscriptions: activeSubscriptions.length,
      recentlyUsed,
    };
  }, [optimizationSubscriptions]);

  const criticalCount = lowActivitySignals.length;
  const reviewCount = healthScores.filter((h) => h.category === "review").length;
  const healthyCount = healthScores.filter((h) => h.category === "healthy" || h.category === "excellent").length;

  const getCategoryColor = (category: string) => {
    switch (category) {
      case "excellent":
        return "text-green-600";
      case "healthy":
        return "text-blue-600";
      case "review":
        return "text-yellow-600";
      case "critical":
        return "text-red-600";
      default:
        return "text-gray-600";
    }
  };

  const getCategoryBgColor = (category: string) => {
    switch (category) {
      case "excellent":
        return "bg-green-50";
      case "healthy":
        return "bg-blue-50";
      case "review":
        return "bg-yellow-50";
      case "critical":
        return "bg-red-50";
      default:
        return "bg-gray-50";
    }
  };

  const getWasteIcon = (issue: string) => {
    switch (issue) {
      case "unused":
        return Pause;
      case "inactive":
        return Clock3;
      case "underused":
        return TrendingDown;
      case "status-mismatch":
        return RefreshCw;
      case "missing-data":
        return CircleHelp;
      case "cancellation-pending":
        return CheckCircle2;
      default:
        return AlertCircle;
    }
  };

  const getIssueLabel = (issue: string) => {
    switch (issue) {
      case "unused":
        return "No use recorded this month";
      case "inactive":
        return "No recent use";
      case "underused":
        return "Low recorded use";
      case "status-mismatch":
        return "Usage conflicts with status";
      case "missing-data":
        return "Usage unknown (shown as 0)";
      case "cancellation-pending":
        return "Cancellation marked";
      default:
        return issue;
    }
  };

  const handleRefresh = async () => {
    setRefreshingHealthScores(true);
    try {
      if (showFamilyData && familyGroupId) {
        await Promise.all([
          refetchFamilyData?.(),
          ...(isFamilyGroupOwner ? [refetchRecommendations()] : []),
        ]);
      } else {
        queryClient.removeQueries({ queryKey: ["/api/subscriptions"], exact: true });
        await queryClient.fetchQuery({
          queryKey: ["/api/subscriptions"],
          queryFn: async () => {
            const res = await apiRequest("GET", "/api/subscriptions");
            return res.json();
          },
          staleTime: 0,
        });
        await refetchRecommendations();
      }
    } finally {
      setRefreshingHealthScores(false);
    }
  };

  return (
    <div className="flex-1 overflow-auto">
      <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
        <div className="mb-4">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
            AI Optimization
          </h1>
          <p className="text-muted-foreground">
            Your AI CFO for subscriptions. Find savings and maximize subscription value.
          </p>
        </div>

        {tier === "free" ? (
          <PremiumGate feature="AI Optimization" showBlurred={false} />
        ) : (
          <>
            <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-100 p-6 text-slate-900 shadow-sm dark:border-slate-700 dark:from-slate-950 dark:via-slate-900 dark:to-slate-800 dark:text-white">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-2 rounded-full border border-slate-300/70 bg-white/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200">
                    <TrendingUp className="h-3.5 w-3.5" />
                    Premium subscription intelligence
                  </div>
                  <h2 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Cut waste without losing the services you actually rely on.
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                    Recommendations use recorded activity and subscription status. Missing tracking data is shown as unknown, not as zero use.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/70 bg-white/70 p-4 backdrop-blur-sm dark:border-white/10 dark:bg-white/10">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-600 dark:text-slate-300">
                    Potential monthly savings
                  </p>
                  <p className="mt-2 text-3xl font-semibold text-slate-900 dark:text-white">
                    {formatAmount(monthlySavingsPotential)}
                  </p>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Based on {potentialSavingsSubscriptions.length} subscriptions marked unused or to cancel.
                  </p>
                  {potentialSavingsSubscriptions.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {potentialSavingsSubscriptions.slice(0, 3).map((sub) => {
                        const monthlyCost = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency || "monthly");
                        const usdCost = convertAmount(
                          monthlyCost,
                          (sub.currency || "USD") as Currency,
                          "USD",
                        );
                        return (
                          <li key={sub.id} className="flex justify-between gap-3">
                            <span className="truncate">{sub.name}</span>
                            <span className="shrink-0">{formatAmount(usdCost)}/mo</span>
                          </li>
                        );
                      })}
                      {potentialSavingsSubscriptions.length > 3 && (
                        <li>and {potentialSavingsSubscriptions.length - 3} more below</li>
                      )}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-6 grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-red-400/20 bg-red-500/10 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-red-700 dark:text-red-100">Low activity signals</p>
                    <AlertCircle className="h-4 w-4 text-red-700 dark:text-red-200" />
                  </div>
                  <p className="mt-3 text-3xl font-semibold text-red-900 dark:text-white">{criticalCount}</p>
                </div>
                <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-amber-700 dark:text-amber-100">Worth reviewing</p>
                    <Activity className="h-4 w-4 text-amber-700 dark:text-amber-200" />
                  </div>
                  <p className="mt-3 text-3xl font-semibold text-amber-900 dark:text-white">{reviewCount}</p>
                </div>
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-emerald-700 dark:text-emerald-100">Recent activity</p>
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-200" />
                  </div>
                  <p className="mt-3 text-3xl font-semibold text-emerald-900 dark:text-white">{healthyCount}</p>
                </div>
              </div>
            </div>

            {priorityActions[0] && (
              <Card className="border-emerald-200 bg-emerald-50/80 shadow-sm dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-slate-100">
                <CardContent className="p-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Best next action</p>
                      <h3 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{priorityActions[0].title}</h3>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{priorityActions[0].recommendation}</p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-white/80 px-4 py-3 text-sm dark:border-emerald-700 dark:bg-slate-900/80">
                      <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                        {priorityActions[0].savingsEstimateAvailable ? "Potential impact if completed" : "Savings estimate"}
                      </p>
                      <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
                        {priorityActions[0].savingsEstimateAvailable
                          ? `${formatAmount(priorityActions[0].savings, priorityActions[0].currency as any)}/mo`
                          : "Not verified"}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card className="shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-lg font-semibold flex items-center gap-2">
                    <Zap className="h-5 w-5 text-amber-600" />
                    Recommended actions
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    {showFamilyData && isFamilyGroupOwner ? (
                      <>
                        Gemini uses approved subscription and usage details from you and your family members to create owner-visible recommendations. Raw Gmail content and member email addresses are not sent.{" "}
                        <a className="underline" href="/privacy">Privacy details</a>
                      </>
                    ) : showFamilyData ? (
                      "Family recommendations are generated by the family owner; your subscription data is not sent to Gemini from this view."
                    ) : (
                      <>
                        Gemini personalizes actions using your subscription, usage, renewal, and related-service data.{" "}
                        <a className="underline" href="/privacy">Privacy details</a>
                      </>
                    )}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRefresh}
                  disabled={refreshingHealthScores}
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Refresh
                </Button>
              </CardHeader>
              <CardContent>
                {recommendationsError && priorityActions.some((action) => action.source === "usage") && (
                  <p className="mb-4 text-sm text-muted-foreground" role="status">
                    Gemini recommendations could not be loaded. Showing usage-based actions instead.
                  </p>
                )}
                <div className="mb-4 grid gap-3 md:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-950/50">
                    <p className="text-xs font-medium text-muted-foreground">Recorded uses this month</p>
                    <p className="mt-1 text-lg font-semibold dark:text-white">
                      {usageSnapshot.usageCount ?? 0}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      data for {usageSnapshot.subscriptionsWithUsageData} subscriptions
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-950/50">
                    <p className="text-xs font-medium text-muted-foreground">Active subscriptions</p>
                    <p className="mt-1 text-lg font-semibold dark:text-white">{usageSnapshot.activeSubscriptions}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-950/50">
                    <p className="text-xs font-medium text-muted-foreground">Used recently</p>
                    <p className="mt-1 text-lg font-semibold dark:text-white">{usageSnapshot.recentlyUsed}</p>
                  </div>
                </div>

                {!priorityActions || priorityActions.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <CheckCircle2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p>
                      {showFamilyData && !isFamilyGroupOwner
                        ? "The family owner can view AI recommendations for the group's shared subscriptions."
                        : recommendationsLoading
                          ? "Gemini is reviewing your subscription and usage patterns..."
                          : recommendationsError
                            ? "AI recommendations are temporarily unavailable. Use Refresh to try again."
                            : "Gemini and usage-based checks found no actionable subscription signals in the data available."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {visiblePriorityActions.map((action, idx) => (
                      <Card
                        key={action.subscriptionId}
                        className={`border-l-4 shadow-sm ${
                          action.priority === "critical"
                            ? "border-l-red-600 bg-red-50/20 dark:border-l-red-400 dark:bg-red-950/20"
                            : action.priority === "high"
                              ? "border-l-orange-600 bg-orange-50/20 dark:border-l-orange-400 dark:bg-orange-950/20"
                              : action.priority === "medium"
                                ? "border-l-yellow-600 bg-yellow-50/20 dark:border-l-yellow-400 dark:bg-yellow-950/20"
                                : "border-l-blue-600 bg-blue-50/20 dark:border-l-blue-400 dark:bg-blue-950/20"
                        }`}
                      >
                        <CardContent className="p-4">
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  <h3 className="font-bold text-lg dark:text-white">{action.title}</h3>
                                  {showFamilyData && action.memberName && (
                                    <Badge variant="outline" className="text-xs">
                                      {action.memberName}
                                    </Badge>
                                  )}
                                  {idx === 0 && action.priority === "critical" && (
                                    <Badge className="bg-red-100 text-red-800 text-xs dark:bg-red-900/80 dark:text-red-200">Top priority</Badge>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground font-medium dark:text-slate-300">{action.action}</p>
                              </div>
                              <Badge
                                className={`text-xs font-semibold whitespace-nowrap h-fit ${
                                  action.priority === "critical"
                                    ? "bg-red-100 text-red-800 dark:bg-red-900/80 dark:text-red-200"
                                    : action.priority === "high"
                                      ? "bg-orange-100 text-orange-800 dark:bg-orange-900/80 dark:text-orange-200"
                                      : action.priority === "medium"
                                        ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/80 dark:text-yellow-200"
                                        : "bg-blue-100 text-blue-800 dark:bg-blue-900/80 dark:text-blue-200"
                                }`}
                              >
                                {action.priority.toUpperCase()}
                              </Badge>
                            </div>

                            <div className="bg-white/70 rounded p-3 border border-current/10 dark:bg-slate-900/70 dark:border-slate-700/20">
                              <p className="text-sm leading-relaxed font-medium text-foreground dark:text-slate-100">
                                {action.recommendation}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-current/5">
                              {action.savingsEstimateAvailable && action.savings > 0 ? (
                                <div className="flex items-center gap-1 text-green-600 font-semibold text-sm">
                                  <DollarSign className="h-4 w-4" />
                                  Potential savings if completed: {formatAmount(action.savings, action.currency as any)}/mo
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  Savings not verified
                                </span>
                              )}
                              <Badge variant="outline" className="text-xs">
                                {`${action.usageCount ?? 0} uses this month`}
                              </Badge>
                              <Badge variant="outline" className="text-xs">
                                {formatAmount(action.monthlyCost, action.currency as Currency)}/mo
                              </Badge>
                              <Badge variant="outline" className="text-xs">
                                {action.lastUsedLabel}
                              </Badge>
                              {action.costPerUse !== null && (
                                <Badge variant="outline" className="text-xs">
                                  {formatAmount(action.costPerUse, action.currency as any)}/use
                                </Badge>
                              )}
                              <Badge variant="outline" className="text-xs">
                                {action.source === "gemini"
                                  ? `${action.confidence}% AI confidence`
                                  : "Usage-based signal"}
                              </Badge>
                              {action.dataQuality < 70 && (
                                <Badge variant="outline" className="text-xs bg-yellow-50">
                                  Limited data
                                </Badge>
                              )}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
                {priorityActions.length > 3 && (
                  <div className="mt-4 border-t border-border pt-4">
                    <Button className="w-full" variant="outline" onClick={() => setShowAllRecommendations(!showAllRecommendations)}>
                      {showAllRecommendations ? (
                        <>
                          <ChevronUp className="h-4 w-4 mr-2" />
                          Show Less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4 mr-2" />
                          Show All {priorityActions.length} Items
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold flex items-center gap-2">
                  <Activity className="h-5 w-5" />
                  Subscription Health Scores
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Scores and priority combine recorded use, recency, and normalized monthly cost. Higher-cost plans with weak usage rank as more urgent to review.
                </p>
              </CardHeader>
              <CardContent>
                {healthScores.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <p>No subscriptions to analyze</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleHealthScores.map((score) => (
                      <div key={score.subscriptionId} className="rounded-lg border border-border/60 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between mb-1">
                              <h4 className="font-medium truncate">{score.name}</h4>
                              <span className={`text-sm font-bold ${getCategoryColor(score.category)}`}>
                                {score.score ?? 0}
                              </span>
                            </div>
                            <Progress value={score.score ?? 0} className="h-2" />
                            <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                              {score.usageFrequency !== null && <span>Usage: {score.usageFrequency}/100</span>}
                              {score.recency !== null && <span>Recency: {score.recency}/100</span>}
                              <span>Cost: {formatAmount(score.monthlyAmount, score.currency as Currency)}/mo</span>
                            </div>
                          </div>
                          <Badge
                            className={`text-xs font-semibold ${getCategoryBgColor(score.category)} ${getCategoryColor(score.category)}`}
                            variant="outline"
                          >
                            {score.category.charAt(0).toUpperCase() + score.category.slice(1)}
                          </Badge>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {score.category === "unknown"
                            ? "Usage data is unavailable, so the score defaults to 0. This is not a judgment about whether the plan is valuable to you."
                            : score.category === "critical"
                              ? "Little recent usage has been recorded; review whether you still want this plan."
                              : score.category === "review"
                                ? "Usage is limited or has not been recent; review if this matches your needs."
                                : "Recent usage has been recorded."}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {healthScores.length > 3 && (
                  <div className="mt-4 border-t border-border pt-4">
                    <Button className="w-full" variant="outline" onClick={() => setShowAllHealthScores(!showAllHealthScores)}>
                      {showAllHealthScores ? (
                        <>
                          <ChevronUp className="h-4 w-4 mr-2" />
                          Show Less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4 mr-2" />
                          Show All {healthScores.length} Items
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg font-semibold flex items-center gap-2">
                  <AlertCircle className="h-5 w-5" />
                  Usage & Spend Signals
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Calculated indicators from recorded use and cost; Gemini-generated actions appear above.
                </p>
              </CardHeader>
              <CardContent>
                {wasteItems.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <CheckCircle2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p>No high-risk signals detected.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleWasteItems.map((item) => (
                      <div key={item.subscriptionId} className="rounded-lg border border-red-100 bg-red-50/30 p-4 dark:border-red-900/20 dark:bg-red-950/30">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <h4 className="font-medium">{item.name}</h4>
                              <Badge variant="outline">
                                Monthly cost: {formatAmount(item.monthlyAmount, item.currency as Currency)}/mo
                              </Badge>
                            </div>
                            <div className="flex flex-wrap gap-2 mb-3">
                              {item.issues.map((issue) => {
                                const WasteIcon = getWasteIcon(issue);
                                return (
                                  <Badge key={issue} variant="secondary" className="text-xs">
                                    <WasteIcon className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                    {getIssueLabel(issue)}
                                  </Badge>
                                );
                              })}
                            </div>
                            <div className="text-xs text-muted-foreground space-y-1">
                              <p>
                                <Clock className="h-3 w-3 inline mr-1" />
                                {item.lastUsed
                                  ? `Last used: ${new Date(item.lastUsed).toLocaleDateString()}`
                                  : "No usage data"}
                              </p>
                              <p>
                                <Activity className="h-3 w-3 inline mr-1" />
                                {item.sessionsPerMonth === null
                                  ? "Usage unavailable (shown as 0)"
                                  : `${item.sessionsPerMonth} uses this month`}
                              </p>
                              {item.costPerUse !== null && (
                                <p>
                                  <DollarSign className="h-3 w-3 inline mr-1" />
                                  {formatAmount(item.costPerUse)}/use
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-red-100 pt-3 text-xs text-muted-foreground">
                          <span>Signals: {item.issues.map(getIssueLabel).join(", ")}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {wasteItems.length > 3 && (
                  <div className="mt-4 border-t border-border pt-4">
                    <Button className="w-full" variant="outline" onClick={() => setShowAllWasteItems(!showAllWasteItems)}>
                      {showAllWasteItems ? (
                        <>
                          <ChevronUp className="h-4 w-4 mr-2" />
                          Show Less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4 mr-2" />
                          Show All {wasteItems.length} Items
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-blue-200 bg-blue-50 shadow-sm dark:border-blue-700 dark:bg-blue-950/30 dark:text-slate-100">
              <CardHeader>
                <CardTitle className="text-lg font-semibold dark:text-white">Monthly AI Report</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-sm font-semibold text-muted-foreground dark:text-slate-300 mb-1">
                    Spending Overview
                  </p>
                  <p className="text-lg font-bold dark:text-white">
                    {formatAmount(currentMonthSpending)}
                  </p>
                  <p className="text-xs text-muted-foreground dark:text-slate-400">on subscriptions this month</p>
                </div>

                <div>
                  <p className="text-sm font-semibold text-muted-foreground dark:text-slate-300 mb-1">
                    Savings Potential
                  </p>
                  <p className="text-lg font-bold text-green-600 dark:text-emerald-300">
                    {formatAmount(monthlySavingsPotential)}
                  </p>
                  <p className="text-xs text-muted-foreground dark:text-slate-400">could potentially save</p>
                </div>

                <div>
                  <p className="text-sm font-semibold text-muted-foreground dark:text-slate-300 mb-2">
                    Low Activity Signals
                  </p>
                  {lowActivitySignals.length > 0 ? (
                    <ul className="text-sm space-y-1">
                      {lowActivitySignals
                        .slice(0, 3)
                        .map((score) => (
                          <li key={score.subscriptionId} className="flex items-center gap-2">
                            <AlertCircle className={`h-3 w-3 ${score.category === "unknown" ? "text-amber-600" : "text-red-600"}`} />
                            <span>{score.name}</span>
                            {score.category === "unknown" && (
                              <span className="text-xs text-muted-foreground">Usage unavailable (shown as 0)</span>
                            )}
                          </li>
                        ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No low-activity signals</p>
                  )}
                </div>

                <div>
                  <p className="text-sm font-semibold text-muted-foreground dark:text-slate-300 mb-2">
                    Most Active Subscriptions
                  </p>
                  <div className="space-y-1">
                    {healthScores
                      .filter((h) => h.category !== "unknown" && h.usageFrequency !== null)
                      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
                      .slice(0, 3)
                      .map((h) => (
                        <div key={h.subscriptionId} className="text-sm flex items-center gap-2">
                          <CheckCircle2 className="h-3 w-3 text-green-600" />
                          <span>{h.name}</span>
                          <span className="text-xs text-muted-foreground">({h.score}/100 activity)</span>
                        </div>
                      ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

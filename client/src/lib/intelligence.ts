import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";
import type {
  PortfolioIntelligence,
  SubscriptionIntelligence,
  SavingsOpportunity,
  AlertPreferences,
  AssistantAnswer,
  FamilyIntelligence,
} from "@shared/intelligence/index";

export type {
  PortfolioIntelligence,
  SubscriptionIntelligence,
  SavingsOpportunity,
  AlertPreferences,
  AssistantAnswer,
  FamilyIntelligence,
};
export type { UsageSummary, CoverageStatus, UsageTrend } from "@shared/intelligence/usage";
export type { IntelligenceScore, ScoreFactor, ScoreGrade } from "@shared/intelligence/score";
export type { PriceIntelligence, PriceChange, PlanOption } from "@shared/intelligence/price";
export type { SavingsResult } from "@shared/intelligence/savings";
export type { IntelligenceAlert, UpcomingRenewal } from "@shared/intelligence/alerts";

export interface IntelligenceOverview extends PortfolioIntelligence {
  /** False until the intelligence migration has been applied on the server. */
  schemaReady: boolean;
  plan: "free" | "premium" | "family";
  suggestedQuestions: string[];
}

export const INTELLIGENCE_QUERY_KEY = ["/api/intelligence/overview"] as const;

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** One request powers the dashboard and every intelligence page. */
export function useIntelligence() {
  const { user } = useAuth();
  return useQuery<IntelligenceOverview>({
    queryKey: INTELLIGENCE_QUERY_KEY,
    enabled: !!user?.id,
    staleTime: 60_000,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/intelligence/overview?timeZone=${encodeURIComponent(browserTimeZone())}`);
      return response.json();
    },
  });
}

/** Call after any change to subscriptions, usage or recommendations. */
export function invalidateIntelligence(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: INTELLIGENCE_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: ["/api/intelligence/family"] }),
  ]);
}

export type RecommendationActionType = "dismissed" | "acted" | "snoozed" | "restore";

export function useRecommendationAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { key: string; action: RecommendationActionType; snoozeDays?: number }) => {
      const response = await apiRequest("POST", "/api/intelligence/recommendations/action", input);
      return response.json();
    },
    onSuccess: () => invalidateIntelligence(queryClient),
  });
}

export function findSubscription(
  overview: PortfolioIntelligence | undefined,
  subscriptionId: string | null | undefined,
): SubscriptionIntelligence | undefined {
  if (!overview || !subscriptionId) return undefined;
  return overview.subscriptions.find((item) => item.subscription.id === subscriptionId);
}

export function formatRelativeDays(days: number | null | undefined): string {
  if (days === null || days === undefined) return "Never recorded";
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "1 month ago" : `${months} months ago`;
}

export function formatDateLabel(value: string | null | undefined, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  if (!value) return "—";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", options);
}

export function formatMonthLabel(month: string): string {
  const date = new Date(`${month}-01T12:00:00`);
  return Number.isNaN(date.getTime()) ? month : date.toLocaleDateString("en-US", { month: "short" });
}

export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

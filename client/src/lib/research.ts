import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";

/** Must match RESEARCH_CONSENT_VERSION in supabase/functions/api/research.ts. */
export const RESEARCH_CONSENT_VERSION = "2026-12-pilot-v1";
export const RESEARCH_STATUS_KEY = ["/api/research/status"] as const;

export const RESEARCH_DEVICES = [
  { id: "computer", label: "Computer" },
  { id: "phone", label: "Phone" },
  { id: "tv", label: "TV" },
  { id: "tablet", label: "Tablet" },
  { id: "other", label: "Other" },
] as const;
export type ResearchDevice = typeof RESEARCH_DEVICES[number]["id"];

export type AdviceVerdict = "right" | "wrong" | "partly";
export type WillAct = "yes" | "no" | "unsure";

export interface ResearchStatus {
  available: boolean;
  participant: boolean;
  withdrawn?: boolean;
  consentVersion: string;
  participantCode?: string;
  consentedAt?: string;
  weekStart?: string;
  previousWeekStart?: string;
  checkins?: Array<{ weekStart: string; subscriptionId: string; used: boolean; devices: ResearchDevice[] }>;
  subscriptions?: Array<{ id: string; name: string }>;
  adviceFeedback?: Record<string, { verdict: AdviceVerdict; willAct: WillAct | null }>;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function useResearchStatus() {
  const { user } = useAuth();
  return useQuery<ResearchStatus>({
    queryKey: RESEARCH_STATUS_KEY,
    enabled: !!user?.id,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/research/status?timeZone=${encodeURIComponent(browserTimeZone())}`);
      return response.json();
    },
  });
}

function useResearchMutation<TInput>(path: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: TInput) => {
      const response = await apiRequest("POST", `${path}?timeZone=${encodeURIComponent(browserTimeZone())}`, input);
      return response.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RESEARCH_STATUS_KEY }),
  });
}

export const useJoinPilot = () => useResearchMutation<{ consent: true; consentVersion: string }>("/api/research/enroll");
export const useLeavePilot = () => useResearchMutation<{ deleteData: boolean }>("/api/research/withdraw");
export const useAdviceFeedback = () => useResearchMutation<{ key: string; verdict: AdviceVerdict; willAct: WillAct | null }>("/api/research/advice-feedback");
export const useWeeklyCheckin = () => useResearchMutation<{
  weekStart: string;
  items: Array<{ subscriptionId: string; used: boolean; devices: ResearchDevice[] }>;
}>("/api/research/checkin");

/**
 * Logs a review of a detected subscription in the web app. Only called for pilot
 * participants, and never allowed to get in the way of the review itself.
 */
export function reportWebCandidateReview(
  subscription: { id: string; name: string; amount?: unknown; currency?: unknown; frequency?: unknown; nextBillingDate?: unknown },
  decision: "approved" | "dismissed",
) {
  const renewal = typeof subscription.nextBillingDate === "string" ? subscription.nextBillingDate.slice(0, 10) : null;
  const amount = Number(subscription.amount);
  void apiRequest("POST", "/api/research/candidate-review", {
    decision,
    channel: "web",
    serviceName: subscription.name,
    source: "web-detected",
    subscriptionId: subscription.id,
    detected: {
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      currency: typeof subscription.currency === "string" ? subscription.currency : null,
      frequency: typeof subscription.frequency === "string" ? subscription.frequency : null,
      renewalDate: renewal && /^\d{4}-\d{2}-\d{2}$/.test(renewal) ? renewal : null,
    },
  }).catch(() => undefined);
}

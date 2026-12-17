import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";

export type SubscriptionTier = "free" | "premium" | "family";

interface SubscriptionContextType {
  tier: SubscriptionTier;
  setTier: (tier: SubscriptionTier) => void;
  limits: {
    maxSubscriptions: number;
    maxCostPerUseSubscriptions: number;
    hasAIRecommendations: boolean;
    hasCostPerUse: boolean;
    hasBehavioralInsights: boolean;
    hasSavingsProjections: boolean;
    hasExportReports: boolean;
    hasAutopilot: boolean;
    hasExtensionTracking: boolean;
  };
  subscriptionStatus: {
    status: string;
    tier: SubscriptionTier;
    currentPeriodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
    stripeSubscriptionId?: string | null;
    billingCycle?: "monthly" | "yearly" | null;
  } | null;
  isLoading: boolean;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

const TIER_LIMITS = {
  free: {
    maxSubscriptions: 3,
    maxCostPerUseSubscriptions: 2,
    hasAIRecommendations: true,
    hasCostPerUse: true,
    hasBehavioralInsights: false,
    hasSavingsProjections: false,
    hasExportReports: false,
    hasAutopilot: false,
    hasExtensionTracking: false,
  },
  premium: {
    maxSubscriptions: Infinity,
    maxCostPerUseSubscriptions: Infinity,
    hasAIRecommendations: true,
    hasCostPerUse: true,
    hasBehavioralInsights: true,
    hasSavingsProjections: true,
    hasExportReports: true,
    hasAutopilot: true,
    hasExtensionTracking: true,
  },
  family: {
    maxSubscriptions: Infinity,
    maxCostPerUseSubscriptions: Infinity,
    hasAIRecommendations: true,
    hasCostPerUse: true,
    hasBehavioralInsights: true,
    hasSavingsProjections: true,
    hasExportReports: true,
    hasAutopilot: true,
    hasExtensionTracking: true,
  },
};

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { user, isPremium, planType } = useAuth();
  const getCachedTier = (userId?: string): SubscriptionTier => {
    if (!userId || typeof window === "undefined") return "free";
    const cached = localStorage.getItem(`subveris-plan:${userId}`);
    return cached === "premium" || cached === "family" ? cached : "free";
  };
  const authTier: SubscriptionTier = planType === "premium" || planType === "family"
    ? planType
    : isPremium ? "premium" : "free";
  const [tier, setTierState] = useState<SubscriptionTier>(() => getCachedTier(user?.id));

  // Fetch subscription status from our API
  const { data: subscriptionData, isLoading, refetch } = useQuery<{
    isPremium: boolean;
    planType: SubscriptionTier;
    status: string;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string | null;
    stripeSubscriptionId?: string | null;
    billingCycle?: "monthly" | "yearly" | null;
  } | null>({
    queryKey: ["/api/user/premium-status"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/user/premium-status");
      return res.json();
    },
    enabled: true, // Always enabled since we need to check auth status
    initialData: (() => {
      const cachedTier = getCachedTier(user?.id);
      if (cachedTier === "free") return undefined;
      return {
        isPremium: true,
        planType: cachedTier,
        status: "active",
        cancelAtPeriodEnd: false,
        currentPeriodEnd: null,
        stripeSubscriptionId: null,
      };
    })(),
    initialDataUpdatedAt: 0,
  });

  const subscriptionStatus = subscriptionData ? {
    status: subscriptionData.status,
    tier: subscriptionData.status === "active"
      ? (subscriptionData.planType || (subscriptionData.isPremium ? "premium" : "free")) as SubscriptionTier
      : "free",
    currentPeriodEnd: subscriptionData.currentPeriodEnd,
    cancelAtPeriodEnd: subscriptionData.cancelAtPeriodEnd,
    stripeSubscriptionId: subscriptionData.stripeSubscriptionId ?? null,
    billingCycle: subscriptionData.billingCycle ?? null,
  } : null;

  useEffect(() => {
    if (authTier !== "free") {
      setTierState(authTier);
    } else if (!user) {
      setTierState("free");
    }
  }, [authTier, user]);

  useEffect(() => {
    if (isLoading) return;
    if (subscriptionData?.status === "active") {
      if (subscriptionData?.planType) {
        setTierState(subscriptionData.planType);
      } else if (subscriptionData?.isPremium) {
        setTierState("premium");
      } else {
        setTierState("free");
      }
    } else {
      setTierState("free");
    }
  }, [isLoading, subscriptionData]);

  useEffect(() => {
    if (user?.id && tier !== "free") {
      localStorage.setItem(`subveris-plan:${user.id}`, tier);
    }
  }, [tier, user?.id]);

  const setTier = (newTier: SubscriptionTier) => {
    // Invalidate the subscription status query to refresh from Stripe
    queryClient.invalidateQueries({ queryKey: ["/api/stripe/subscription-status"] });
  };

  const limits = TIER_LIMITS[tier];

  return (
    <SubscriptionContext.Provider
      value={{
        tier,
        setTier,
        limits,
        subscriptionStatus,
        isLoading,
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  const context = useContext(SubscriptionContext);
  if (context === undefined) {
    throw new Error("useSubscription must be used within a SubscriptionProvider");
  }
  return context;
}

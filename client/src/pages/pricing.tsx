import { Check, ArrowRight, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useSubscription, SubscriptionTier } from "@/lib/subscription-context";
import { useToast } from "@/hooks/use-toast";
import { useFamilyDataMode } from "@/hooks/use-family-data";
import { useLocation } from "wouter";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getStripePriceIds } from "@/lib/stripe-config";
import { usePageMeta } from "@/lib/usePageMeta";
import { PRODUCT_POSITIONING } from "@/lib/product-positioning";
import { BillingCycleToggle, type BillingCycle } from "@/components/billing-cycle-toggle";

interface Plan {
  name: string;
  tier: SubscriptionTier;
  price: string;
  period: string;
  description: string;
  features: string[];
  popular: boolean;
}

// Plans are now defined inside the component to use localized currency

export default function PricingPage() {
  usePageMeta({
    title: "Subveris Pricing: Free, Premium and Family Plans",
    description: `Compare Subveris plans. ${PRODUCT_POSITIONING.description}`,
    canonical: "https://subveris.com/pricing",
  });

  const { tier: currentTier, subscriptionStatus } = useSubscription();
  const { toast } = useToast();
  const { familyGroupId, isInFamily } = useFamilyDataMode();
  const [, setLocation] = useLocation();
  // Message state for redirect
  const [redirectMsg, setRedirectMsg] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(() => {
    if (typeof window === "undefined") return "monthly";
    return new URLSearchParams(window.location.search).get("billingCycle") === "yearly"
      ? "yearly"
      : "monthly";
  });
  const [priceConfigLoaded, setPriceConfigLoaded] = useState(false);
  const signupCheckoutStarted = useRef(false);

  const plans: Plan[] = [
    {
      name: "Free",
      tier: "free",
      price: "0,00 €",
      period: "forever",
      description: "Track a few recurring services and review your spending and usage.",
      features: [
        "Track up to 5 recurring services",
        "Cost-per-use analytics for up to 2 subscriptions",
        "Basic spending overview",
        "Monthly spending reports",
        "Manual subscription entry",
        "Free cancellation guides and links",
        "Email support",
      ],
      popular: false,
    },
    {
      name: "Premium",
      tier: "premium",
      price: "9,99 €",
      period: "month",
      description: "Review usage, cost per use, and renewals across your subscriptions.",
      features: [
        "Unlimited subscriptions",
        "Usage-based recommendations",
        "Optional browser usage signals",
        "Cost-per-use analytics",
        "Behavioral insights",
        "Savings projections",
        "Renewal-risk alerts",
        "Gmail receipt discovery",
        "Cancellation assistance included",
        "Priority support",
        "Export reports (CSV/PDF)",
      ],
      popular: false,
    },
    {
      name: "Family",
      tier: "family",
      price: "14,99 €",
      period: "month",
      description: "Share subscriptions and review household spending together.",
      features: [
        "All Premium Features",
        "Unlimited subscriptions",
        "Usage-based recommendations",
        "Optional browser usage signals",
        "Cost-per-use analytics",
        "Behavioral insights",
        "Savings projections",
        "Family spending insights",
        "Share subscriptions with family members",
        "Split costs across the family",
        "Family optimization overview",
        "Priority support",
        "Export reports (CSV/PDF)",
      ],
      popular: true,
    },
  ];
  const displayedPlans = plans.map((plan): Plan => {
    if (billingCycle === "monthly" || plan.tier === "free") return plan;

    return {
      ...plan,
      price: plan.tier === "premium" ? "79,99 €" : "149,99 €",
      period: "year",
    };
  });

  const [priceIdMap, setPriceIdMap] = useState({
    premium: import.meta.env.VITE_STRIPE_PREMIUM_PRICE_ID ?? "",
    family: import.meta.env.VITE_STRIPE_FAMILY_PRICE_ID ?? "",
    premiumYearly: import.meta.env.VITE_STRIPE_PREMIUM_YEARLY_PRICE_ID ?? "",
    familyYearly: import.meta.env.VITE_STRIPE_FAMILY_YEARLY_PRICE_ID ?? "",
  });
  const [priceConfigError, setPriceConfigError] = useState<string | null>(null);

  useEffect(() => {
    const fetchStripeConfig = async () => {
      try {
        setPriceIdMap(await getStripePriceIds());
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : "Failed to load subscription pricing.";
        console.warn("[Pricing] Pricing load failed:", errorMessage);
        setPriceConfigError(errorMessage);
      } finally {
        setPriceConfigLoaded(true);
      }
    };

    fetchStripeConfig();
  }, []);

  const createCheckoutMutation = useMutation({
    mutationFn: async ({ tier, billingCycle: selectedBillingCycle }: { tier: "premium" | "family"; billingCycle: BillingCycle }) => {
      const selectedPriceId = selectedBillingCycle === "yearly"
        ? priceIdMap[tier === "premium" ? "premiumYearly" : "familyYearly"]
        : priceIdMap[tier];
      if (!selectedPriceId) {
        throw new Error(`Stripe price ID for the ${tier} ${selectedBillingCycle} plan is not configured.`);
      }
      const res = await apiRequest("POST", "/api/stripe/create-checkout-session", {
        plan: tier,
        billingCycle: selectedBillingCycle,
      });
      return res.json();
    },
    onSuccess: async (data) => {
      if (data.url) {
        window.location.href = data.url;
      } else {
        await queryClient.invalidateQueries({ queryKey: ['/api/stripe/subscription-status'] });
        await queryClient.invalidateQueries({ queryKey: ['/api/user/premium-status'] });
        await queryClient.refetchQueries({ queryKey: ['/api/user/premium-status'] });
        toast({
          title: "Subscription Updated",
          description: data.message || "Your plan has been updated successfully.",
        });
      }
    },
    onError: (error) => {
      const errorMessage = error instanceof Error ? error.message : "Failed to start checkout process";
      toast({
        title: "Error",
        description: errorMessage.includes("log in") 
          ? "Please log in first to upgrade your plan"
          : errorMessage,
        variant: "destructive",
      });
    },
  });

  const schedulePlanChangeMutation = useMutation({
    mutationFn: async (targetBillingCycle: BillingCycle) => {
      const res = await apiRequest("POST", "/api/stripe/schedule-plan-change", {
        billingCycle: targetBillingCycle,
      });
      return res.json();
    },
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/stripe/subscription-status"] });
      await queryClient.invalidateQueries({ queryKey: ['/api/user/premium-status'] });
      await queryClient.refetchQueries({ queryKey: ['/api/user/premium-status'] });
      toast({
        title: "Premium Downgrade Scheduled",
        description: data?.message || "Your plan will switch to Premium at the end of your current billing period.",
      });
    },
    onError: (error) => {
      const errorMessage = error instanceof Error ? error.message : "Failed to schedule the plan downgrade.";
      const noSubscription = /No Stripe subscription found|No active Stripe subscription/i.test(errorMessage);

      if (noSubscription) {
        toast({
          title: "Resuming checkout",
          description: "No active Stripe subscription was found, so we’re starting a fresh checkout flow.",
        });
        createCheckoutMutation.mutate({ tier: "premium", billingCycle });
        return;
      }

      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });
    },
  });

  const cancelSubscriptionMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/stripe/cancel-subscription");
      return res.json();
    },
    onSuccess: async () => {
      // Remove/invalidate only family-related queries
      queryClient.removeQueries({ queryKey: ["/api/family-groups"] });
      queryClient.removeQueries({ queryKey: ["/api/family-groups", "settings"] });
      queryClient.removeQueries({ queryKey: ["/api/family-groups", "members"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/stripe/subscription-status"] });
      await queryClient.invalidateQueries({ queryKey: ['/api/user/premium-status'] });
      await queryClient.refetchQueries({ queryKey: ['/api/user/premium-status'] });
      // Optionally, refetch personal subscriptions if needed (not required if query is auto-refetched)
      toast({
        title: "Subscription Cancelled",
        description: "Your subscription has been cancelled. You'll keep premium access until the end of your billing period.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to cancel subscription.",
        variant: "destructive",
      });
    },
  });

  const reactivateSubscriptionMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/stripe/reactivate-subscription");
      return res.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/stripe/subscription-status"] });
      await queryClient.invalidateQueries({ queryKey: ['/api/user/premium-status'] });
      await queryClient.refetchQueries({ queryKey: ['/api/user/premium-status'] });
      toast({
        title: "Subscription Reactivated",
        description: "Your subscription has been reactivated. Welcome back!",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to reactivate subscription.",
        variant: "destructive",
      });
    },
  });

  const handleSelectPlan = (plan: Plan) => {
    if (plan.tier === currentTier) return;

    const hasActiveStripeSubscription = Boolean(subscriptionStatus?.stripeSubscriptionId) && subscriptionStatus?.status === "active";
    const isFamilyDowngrade = plan.tier === "premium" && currentTier === "family" && hasActiveStripeSubscription;

    // If downgrading from family and user has a family group, force them to delete it first
    if (
      currentTier === "family" &&
      (plan.tier === "premium" || plan.tier === "free") &&
      isInFamily && familyGroupId
    ) {
      // Set flag for family-sharing page to show message
      if (typeof window !== "undefined") {
        sessionStorage.setItem("downgradeRedirect", "1");
      }
      setLocation("/family-sharing");
      return;
    }
    if (isFamilyDowngrade) {
      schedulePlanChangeMutation.mutate(billingCycle);
    } else if (plan.tier === "premium" || plan.tier === "family") {
      // Upgrade to premium or family - use Stripe checkout
      createCheckoutMutation.mutate({ tier: plan.tier, billingCycle });
    } else if (plan.tier === "free" && (currentTier === "premium" || currentTier === "family")) {
      if (subscriptionStatus?.cancelAtPeriodEnd) {
        // Reactivate subscription
        reactivateSubscriptionMutation.mutate();
      } else {
        // Cancel subscription
        cancelSubscriptionMutation.mutate();
      }
    }
  };

  useEffect(() => {
    if (typeof window === "undefined" || !priceConfigLoaded || signupCheckoutStarted.current) return;

    const params = new URLSearchParams(window.location.search);
    if (params.get("checkout") !== "1") return;

    const tier = params.get("plan");
    if (tier !== "premium" && tier !== "family") {
      signupCheckoutStarted.current = true;
      return;
    }

    const priceIdKey = billingCycle === "yearly"
      ? tier === "premium" ? "premiumYearly" : "familyYearly"
      : tier;
    if (!priceIdMap[priceIdKey]) {
      signupCheckoutStarted.current = true;
      return;
    }

    signupCheckoutStarted.current = true;
    params.delete("plan");
    params.delete("billingCycle");
    params.delete("checkout");
    const search = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
    const selectedPlan = plans.find((plan) => plan.tier === tier);
    if (selectedPlan) {
      handleSelectPlan(selectedPlan);
    }
  }, [billingCycle, priceConfigLoaded, priceIdMap, plans]);

  const getButtonText = (plan: Plan) => {
    if (plan.tier === currentTier) {
      if (plan.tier === "free" && subscriptionStatus?.cancelAtPeriodEnd) {
        return "Subscription Cancelled";
      }
      return "Current Plan";
    }
    
    if (plan.tier === "premium" || plan.tier === "family") {
      if (plan.tier === "premium" && currentTier === "family") {
        return schedulePlanChangeMutation.isPending ? "Scheduling..." : "Schedule Premium Downgrade";
      }
      if (billingCycle === "yearly" && !priceIdMap[plan.tier === "premium" ? "premiumYearly" : "familyYearly"]) {
        return "Yearly checkout unavailable";
      }
      return createCheckoutMutation.isPending ? "Redirecting..." : plan.tier === "family" ? "Upgrade to Family" : "Upgrade to Premium";
    }
    
    if (plan.tier === "free" && (currentTier === "premium" || currentTier === "family")) {
      if (subscriptionStatus?.cancelAtPeriodEnd) {
        return reactivateSubscriptionMutation.isPending ? "Reactivating..." : "Reactivate Subscription";
      }
      return cancelSubscriptionMutation.isPending ? "Cancelling..." : "Cancel Subscription";
    }
    
    return "Select Plan";
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const checkoutStatus = params.get('checkout');
    const sessionId = params.get('session_id');
    const isCheckoutSuccess = checkoutStatus === 'success' || (!checkoutStatus && !!sessionId);

    if (!checkoutStatus && !sessionId) return;

    const handleRedirect = async () => {
      if (isCheckoutSuccess) {
        if (sessionId) {
          try {
            const res = await apiRequest('POST', '/api/stripe/complete-checkout-session', {
              sessionId,
            });
            const data = await res.json();
            if (!res.ok) {
              throw new Error(data.error || data.message || 'Failed to complete checkout session');
            }
            toast({
              title: 'Checkout completed',
              description: 'Your subscription was activated. Refreshing status...',
            });
          } catch (err) {
            console.error('[Pricing] Failed to complete checkout session:', err);
            toast({
              title: 'Checkout completed',
              description: 'Unable to complete the session automatically. Refreshing status...',
              variant: 'destructive',
            });
          }
        } else {
          toast({
            title: 'Checkout completed',
            description: 'Refreshing your subscription status...',
          });
        }
      }

      if (checkoutStatus === 'cancel') {
        toast({
          title: 'Checkout canceled',
          description: 'Your purchase was canceled.',
          variant: 'destructive',
        });
      }

      await queryClient.invalidateQueries({ queryKey: ['/api/user/premium-status'] });
      await queryClient.invalidateQueries({ queryKey: ['/api/stripe/subscription-status'] });
      await queryClient.refetchQueries({ queryKey: ['/api/user/premium-status'] });
      await queryClient.refetchQueries({ queryKey: ['/api/stripe/subscription-status'] });

      params.delete('checkout');
      params.delete('session_id');
      const newSearch = params.toString();
      const newUrl = `${window.location.pathname}${newSearch ? `?${newSearch}` : ''}`;
      window.history.replaceState({}, '', newUrl);

      if (checkoutStatus === 'success') {
        window.location.reload();
      }
    };

    handleRedirect();
  }, []);

  console.log('VITE_STRIPE_PREMIUM_PRICE_ID:', import.meta.env.VITE_STRIPE_PREMIUM_PRICE_ID);
  console.log('VITE_STRIPE_FAMILY_PRICE_ID:', import.meta.env.VITE_STRIPE_FAMILY_PRICE_ID);

  // Show redirect message if set
  if (redirectMsg) {
    toast({
      title: "Action Required",
      description: redirectMsg,
      variant: "destructive",
    });
  }
  const pricingSchema = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Subveris subscription plans",
    itemListElement: displayedPlans.map((plan, index) => ({
      "@type": "Product",
      position: index + 1,
      name: `Subveris ${plan.name}`,
      description: plan.description,
      offers: {
        "@type": "Offer",
        priceCurrency: "EUR",
        price: plan.tier === "free" ? "0" : billingCycle === "yearly" ? plan.tier === "premium" ? "79.99" : "149.99" : plan.tier === "premium" ? "9.99" : "14.99",
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          priceCurrency: "EUR",
          price: plan.tier === "free" ? "0" : billingCycle === "yearly" ? plan.tier === "premium" ? "79.99" : "149.99" : plan.tier === "premium" ? "9.99" : "14.99",
          billingDuration: plan.tier === "free" || billingCycle === "monthly" ? "P1M" : "P1Y",
        },
      },
    })),
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      { "@type": "Question", name: "Can I cancel my paid Subveris plan anytime?", acceptedAnswer: { "@type": "Answer", text: "Use your account subscription settings to manage or cancel your paid plan. Cancellation controls and access through the paid period are shown in the account flow." } },
      { "@type": "Question", name: "What is included in the Free plan?", acceptedAnswer: { "@type": "Answer", text: "The Free plan includes tracking for up to 5 recurring services, cost-per-use analytics for up to 2 subscriptions, basic spending overview, monthly reports, manual entry, cancellation guides, and email support." } },
      { "@type": "Question", name: "How does Family sharing work?", acceptedAnswer: { "@type": "Answer", text: "Family plans include Premium features and provide household subscription sharing, cost splitting, and a family spending overview. Exact membership controls are shown in your account." } },
    ],
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-background via-background to-muted/10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
      <div className="container max-w-6xl py-16 px-6">
        <div className="text-center mb-20 relative">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-primary/5 rounded-full blur-3xl -z-10" />
          <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-blue-500/5 rounded-full blur-3xl -z-10" />
          
          <h1 className="text-4xl sm:text-5xl md:text-7xl font-bold tracking-tight mb-6 bg-gradient-to-r from-foreground to-primary bg-clip-text text-transparent">
            Subveris Pricing: Free, Premium and Family Plans
          </h1>
          <p className="text-xl text-muted-foreground max-w-3xl mx-auto leading-relaxed mb-8">
            {PRODUCT_POSITIONING.short} Compare plans for individual or shared subscription management.
          </p>
          <BillingCycleToggle value={billingCycle} onChange={setBillingCycle} />
          {billingCycle === "yearly" && (!priceIdMap.premiumYearly || !priceIdMap.familyYearly) && (
            <p className="mx-auto mt-3 max-w-2xl text-sm text-amber-700 dark:text-amber-400">
              Yearly prices are shown below, but checkout is not yet configured for all yearly plans. Annual Stripe Price IDs must be added before those plans can be purchased.
            </p>
          )}
          {priceConfigError ? (
            <div className="mx-auto max-w-3xl rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 mb-8">
              <strong>Unable to load subscription pricing.</strong> {priceConfigError}
            </div>
          ) : null}
          {currentTier === "premium" && (
            <Badge className="inline-block px-6 py-2 text-base font-semibold bg-gradient-to-r from-primary to-blue-600">
              <Check className="h-4 w-4 mr-2" />
              {subscriptionStatus?.cancelAtPeriodEnd 
                ? "Premium (Ending Soon)" 
                : "Premium Plan Active"
              }
            </Badge>
          )}
          {currentTier === "family" && (
            <Badge className="inline-block px-6 py-2 text-base font-semibold bg-gradient-to-r from-purple-600 to-pink-600">
              <Users className="h-4 w-4 mr-2" />
              {subscriptionStatus?.cancelAtPeriodEnd 
                ? "Family (Ending Soon)"
                : "Family Plan Active"
              }
            </Badge>
          )}
        </div>

        <div className="mb-16 overflow-x-auto rounded-2xl border border-border">
          <table className="w-full border-collapse bg-card text-left text-sm">
            <thead><tr className="border-b"><th className="p-4">Plan</th><th className="p-4">{billingCycle === "yearly" ? "Yearly price" : "Monthly price"}</th><th className="p-4">Main features</th></tr></thead>
            <tbody>
              {displayedPlans.map((plan) => (
                <tr key={plan.name} className="border-b last:border-b-0">
                  <th className="p-4">{plan.name}</th>
                  <td className="p-4 font-semibold">{plan.price}{plan.tier === "free" ? " forever" : ` / ${billingCycle === "yearly" ? "year" : "month"}`}</td>
                  <td className="p-4">{plan.features.join("; ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="mb-16 rounded-2xl border border-border p-6">
          <h2 className="text-2xl font-semibold">Pricing FAQ</h2>
          <h3 className="mt-5 text-lg font-semibold">Can I cancel my paid Subveris plan anytime?</h3>
          <p className="mt-2 text-muted-foreground">Use your account subscription settings to manage or cancel your paid plan. Cancellation controls and access through the paid period are shown in the account flow.</p>
          <h3 className="mt-5 text-lg font-semibold">What is included in the Free plan?</h3>
          <p className="mt-2 text-muted-foreground">The Free plan includes tracking for up to 5 recurring services, cost-per-use analytics for up to 2 subscriptions, basic spending overview, monthly reports, manual entry, cancellation guides, and email support.</p>
          <h3 className="mt-5 text-lg font-semibold">What are the yearly plan prices?</h3>
          <p className="mt-2 text-muted-foreground">Premium is €79.99 per year and Family is €149.99 per year. The Free plan remains free.</p>
          <h3 className="mt-5 text-lg font-semibold">How does Family sharing work?</h3>
          <p className="mt-2 text-muted-foreground">Family plans include Premium features and provide household subscription sharing, cost splitting, and a family spending overview. Exact membership controls are shown in your account.</p>
        </section>

        <div className="grid gap-10 max-w-7xl mx-auto mb-16 lg:grid-cols-3">
          {displayedPlans.map((plan) => (
            <Card
              key={plan.name}
              className={`relative flex flex-col transition-all duration-300 border ${
                plan.tier === currentTier
                  ? plan.tier === "family"
                    ? "border-purple-500 shadow-2xl ring-2 ring-purple-500/50 bg-gradient-to-br from-purple-500/5 to-pink-500/5"
                    : "border-primary shadow-2xl ring-2 ring-primary/50 bg-gradient-to-br from-card to-card/50"
                  : plan.popular && plan.tier === "family"
                  ? "border-purple-500/50 shadow-xl scale-[1.02] hover:shadow-2xl bg-gradient-to-br from-purple-500/5 to-pink-500/5"
                  : plan.popular
                  ? "border-primary/50 shadow-xl scale-[1.02] hover:shadow-2xl bg-gradient-to-br from-card/50 to-card"
                  : "border-border/50 shadow-md hover:shadow-lg hover:border-primary/30 bg-card/50"
              }`}
            >
              {plan.popular && plan.tier !== currentTier && (
                <Badge className={`absolute -top-4 left-1/2 -translate-x-1/2 px-4 py-2 text-white font-semibold shadow-lg ${
                  plan.tier === "family"
                    ? "bg-gradient-to-r from-purple-600 to-pink-600"
                    : "bg-gradient-to-r from-primary to-blue-600"
                }`}>
                  {plan.tier === "family" ? (
                    <>
                      <Users className="h-4 w-4 mr-2" />
                      Best for Families
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4 mr-2" />
                      Recommended
                    </>
                  )}
                </Badge>
              )}
              {plan.tier === currentTier && (
                <Badge className="absolute -top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-gradient-to-r from-emerald-500 to-green-600 text-white font-semibold shadow-lg">
                  <Check className="h-4 w-4 mr-2" />
                  Current Plan
                </Badge>
              )}
              <CardHeader className="text-center pb-6 pt-10">
                <CardTitle className="text-3xl font-bold">{plan.name}</CardTitle>
                <div className="mt-6">
                  <span className={`text-5xl font-bold bg-clip-text text-transparent ${
                    plan.tier === "family"
                      ? "bg-gradient-to-r from-purple-600 to-pink-600"
                      : "bg-gradient-to-r from-primary to-blue-500"
                  }`}>{plan.price}</span>
                  <span className="text-muted-foreground ml-3 text-lg">{plan.tier === "free" ? ` ${plan.period}` : `/${plan.period}`}</span>
                </div>
                <CardDescription className="mt-4 text-base leading-relaxed">
                  {plan.description}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 pb-8">
                <ul className="space-y-4">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <Check className={`h-5 w-5 shrink-0 mt-0.5 font-bold ${
                        plan.tier === "family" ? "text-purple-600" : "text-primary"
                      }`} />
                      <span className="text-sm font-medium leading-relaxed">{feature}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter className="pt-0">
                <Button
                  className={`w-full font-semibold py-7 text-base ${
                    plan.tier === currentTier 
                      ? "border-2 hover:bg-muted/50" 
                      : plan.popular
                      ? plan.tier === "family"
                        ? "bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 shadow-lg text-white"
                        : "bg-gradient-to-r from-primary to-blue-600 hover:from-primary/90 hover:to-blue-700 shadow-lg text-white"
                      : "border-2 hover:bg-muted/50"
                  }`}
                  variant={plan.tier === currentTier ? "outline" : "default"}
                  size="lg"
                  onClick={() => handleSelectPlan(plan)}
                  disabled={
                    plan.tier === currentTier || 
                    (billingCycle === "yearly" && plan.tier !== "free" && !priceIdMap[plan.tier === "premium" ? "premiumYearly" : "familyYearly"]) ||
                    createCheckoutMutation.isPending || 
                    cancelSubscriptionMutation.isPending ||
                    reactivateSubscriptionMutation.isPending
                  }
                >
                  {getButtonText(plan)}
                  {plan.tier !== currentTier && <ArrowRight className="ml-2 h-5 w-5" />}
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>

        <div className="max-w-2xl mx-auto text-center bg-card/50 border border-border/50 rounded-lg p-8 backdrop-blur">
          <p className="text-lg font-semibold mb-2">100% Satisfaction Guaranteed</p>
          <p className="text-muted-foreground">
            ✓ 14-day money-back guarantee • ✓ Cancel anytime • ✓ No hidden fees • ✓ Upgrade or downgrade instantly
          </p>
        </div>
      </div>
    </div>
  );
}

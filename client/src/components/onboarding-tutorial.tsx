import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CreditCard,
  TrendingUp,
  BarChart3,
  Shield,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Clock3,
  CircleMinus,
  CirclePlus,
  PiggyBank,
  TrendingDown,
  Globe,
  BookOpen,
  Lightbulb,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useSubscription, type SubscriptionTier } from "@/lib/subscription-context";
import { useLocation } from "wouter";

interface TutorialStep {
  title: string;
  description: string;
  route: string;
  action: string;
  icon: React.ComponentType<{ className?: string }>;
  content: React.ReactNode;
  features: string[];
}

function TutorialFeature({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-muted/40 p-3">
      <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <p className="font-medium">{children}</p>
    </div>
  );
}

export function createTutorialSteps(
  tier: SubscriptionTier,
  limits: { maxSubscriptions: number; maxCostPerUseSubscriptions: number },
): TutorialStep[] {
  const paid = tier !== "free";
  const planName = tier === "family" ? "Family" : "Premium";

  const steps: TutorialStep[] = [
    {
      title: "Welcome to Subveris",
      description: "Three questions, one place to answer them",
      route: "/",
      action: "Open the Dashboard",
      icon: BarChart3,
      content: (
        <div className="space-y-4">
          <p>Subveris answers three questions about your subscriptions. The menu on the left follows the same order.</p>
          <div className="space-y-3">
            <TutorialFeature icon={CreditCard}><b>Know what you pay</b> — Subscriptions, Calendar{paid ? ", Detected" : ""}</TutorialFeature>
            <TutorialFeature icon={Lightbulb}><b>Know what you use</b> — Usage</TutorialFeature>
            <TutorialFeature icon={PiggyBank}><b>Know what to change</b> — Savings Engine{paid ? ", Value Scores, Price Watch, Assistant" : ""}</TutorialFeature>
          </div>
          <p>The Dashboard shows all three on one screen, plus a <b>Get started</b> list that ticks itself off as you go. You never connect a bank account, and Subveris never cancels anything for you.</p>
        </div>
      ),
      features: ["What you pay", "What you use", "What to change"],
    },
    {
      title: "Know what you pay",
      description: "Your subscriptions and their renewal dates",
      route: "/subscriptions",
      action: "Open Subscriptions",
      icon: CreditCard,
      content: (
        <div className="space-y-4">
          <p><b>Subscriptions</b> is your list: name, price, how often you pay and the next billing date. Check a receipt or the provider account; never enter a password.</p>
          <div className="space-y-3">
            <TutorialFeature icon={Clock3}><b>Calendar</b> shows every renewal, so no charge surprises you</TutorialFeature>
            {paid && <TutorialFeature icon={Globe}><b>Detected</b> lists services the browser extension found; you confirm each one before it is added</TutorialFeature>}
            <TutorialFeature icon={CircleMinus}>Mark a subscription To Cancel or Deleted after you cancel it with the provider</TutorialFeature>
            <TutorialFeature icon={CreditCard}>
              {tier === "free"
                ? `Free plan: up to ${limits.maxSubscriptions} subscriptions`
                : "Your plan includes unlimited subscriptions"}
            </TutorialFeature>
          </div>
        </div>
      ),
      features: paid ? ["Subscriptions", "Calendar", "Detected"] : ["Subscriptions", "Calendar"],
    },
    {
      title: "Know what you use",
      description: "Usage: on how many days you really use each one",
      route: "/usage",
      action: "Open Usage",
      icon: Lightbulb,
      content: (
        <div className="space-y-4">
          <p><b>Usage</b> shows per subscription the active days, time used and what each day of real use costs you.</p>
          <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm leading-relaxed">
            {paid
              ? "Install the browser extension (menu: Browser extension). It measures real, active use on the websites of your subscriptions only. For apps on your phone or TV, press “Log a use”."
              : "On the Free plan you log uses yourself with “Log a use”: one tap per day you use a service. Premium measures it automatically with the browser extension."}
          </p>
          <TutorialFeature icon={Clock3}>Subveris waits for 14 days of usage before it calls anything unused, so suggestions are fair</TutorialFeature>
        </div>
      ),
      features: paid ? ["Browser extension", "Log a use", "Cost per active day"] : ["Log a use", "Cost per active day", "14-day rule"],
    },
    {
      title: "Know what to change",
      description: "Savings Engine: what to cancel, downgrade or switch",
      route: "/savings-engine",
      action: "Open Savings Engine",
      icon: PiggyBank,
      content: (
        <div className="space-y-4">
          <p>The <b>Savings Engine</b> lists concrete changes, each with the amount and the reason: unused services, overlapping ones, cheaper plans and yearly billing.</p>
          <div className="space-y-3">
            <TutorialFeature icon={CheckCircle2}>Cancel or switch with the provider, then press <b>I did this</b>; Subveris tracks what you saved</TutorialFeature>
            <TutorialFeature icon={Shield}>Each subscription counts once in the total, at its biggest saving</TutorialFeature>
            <TutorialFeature icon={TrendingUp}><b>Savings goals</b> sets a monthly target and follows your progress</TutorialFeature>
            {paid
              ? <TutorialFeature icon={Lightbulb}>Press <b>Get AI advice</b> for a written review by Gemini</TutorialFeature>
              : <TutorialFeature icon={Lightbulb}>Free shows your top 3 savings; Premium shows every saving plus AI advice</TutorialFeature>}
          </div>
        </div>
      ),
      features: tier === "free" ? ["Top 3 savings", "I did this", "Savings goals"] : ["Every saving", "AI advice", "Savings goals"],
    },
  ];

  if (paid) {
    steps.push({
      title: "Dig deeper",
      description: `Included in your ${planName} plan`,
      route: "/scores",
      action: "Open Value Scores",
      icon: TrendingDown,
      content: (
        <div className="space-y-4">
          <div className="space-y-3">
            <TutorialFeature icon={BarChart3}><b>Value Scores</b> — is each subscription worth its price? A 0–100 score with every factor shown</TutorialFeature>
            <TutorialFeature icon={TrendingUp}><b>Price Watch</b> — am I paying too much? Price increases, your price history and cheaper plans</TutorialFeature>
            <TutorialFeature icon={BookOpen}><b>Assistant</b> — ask in your own words, like “What can I cancel?”, and get answers with the numbers</TutorialFeature>
          </div>
        </div>
      ),
      features: ["Value Scores", "Price Watch", "Assistant"],
    });
  }

  if (tier === "family") {
    steps.push({
      title: "Your household",
      description: "Family Sharing and Family Insights",
      route: "/family-sharing",
      action: "Open Family Sharing",
      icon: Shield,
      content: (
        <div className="space-y-4">
          <div className="space-y-3">
            <TutorialFeature icon={CirclePlus}><b>Family Sharing</b> — invite household members and choose which subscriptions you share</TutorialFeature>
            <TutorialFeature icon={BarChart3}><b>Family Insights</b> — spend per member, duplicate subscriptions and family-plan savings</TutorialFeature>
            <TutorialFeature icon={Shield}>Each member decides what the family can see</TutorialFeature>
          </div>
        </div>
      ),
      features: ["Invite members", "Shared subscriptions", "Family Insights"],
    });
  }

  steps.push({
    title: "Ready to add your first subscription?",
    description: "Start with what you pay",
    route: "/subscriptions",
    action: "Add my first subscription",
    icon: CirclePlus,
    content: (
      <div className="space-y-4">
        <p>Have these ready, from a receipt or the provider account:</p>
        <div className="space-y-3">
          <TutorialFeature icon={CreditCard}>Service name, category and price per billing period</TutorialFeature>
          <TutorialFeature icon={Clock3}>How often you pay and the next charge date</TutorialFeature>
          <TutorialFeature icon={Globe}>Optional: the provider's website, so usage can be matched</TutorialFeature>
        </div>
        <p className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm leading-relaxed">
          Next: {paid ? "install the browser extension" : "log a use when you use a service"}. The Get started list on the Dashboard shows what is left. Change currency and time zone in Settings, where you can also replay this tour.
        </p>
      </div>
    ),
    features: ["You stay in control", "No bank connection", "Edit anytime"],
  });

  return steps;
}

export function OnboardingTutorial() {
  const { isNewUser, tutorialCompleted, completeTutorial, justSignedUp } = useAuth();
  const { tier, limits, isLoading: planLoading } = useSubscription();
  const [, setLocation] = useLocation();
  const tutorialSteps = useMemo(() => createTutorialSteps(tier, limits), [tier, limits]);
  const [currentStep, setCurrentStep] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const activeStepIndex = Math.min(currentStep, tutorialSteps.length - 1);
  const isLastStep = activeStepIndex === tutorialSteps.length - 1;
  const planLabel = tier === "family" ? "Family" : tier === "premium" ? "Premium" : "Free";

  // Show tutorial for new users who haven't completed it yet, or just signed up
  useEffect(() => {
    if (!planLoading && (isNewUser || justSignedUp) && !tutorialCompleted) {
      setIsOpen(true);
    }
  }, [isNewUser, justSignedUp, tutorialCompleted, planLoading]);

  // Also show tutorial if user wants to retake it (check URL param or localStorage flag)
  useEffect(() => {
    if (planLoading) return;
    const shouldShowTutorial = localStorage.getItem('showTutorial') === 'true';
    if (shouldShowTutorial) {
      setIsOpen(true);
      localStorage.removeItem('showTutorial');
    }
  }, [planLoading]);

  // "Take the tour" buttons elsewhere in the app reopen the tutorial from the start.
  useEffect(() => {
    const open = () => {
      setCurrentStep(0);
      setIsOpen(true);
    };
    window.addEventListener("subveris:open-tutorial", open);
    return () => window.removeEventListener("subveris:open-tutorial", open);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setLocation(tutorialSteps[activeStepIndex].route);
    }
  }, [activeStepIndex, isOpen, setLocation, tutorialSteps]);

  if (tutorialCompleted && !isOpen) {
    return null;
  }

  const handleNext = () => {
    if (!isLastStep) {
      setCurrentStep(activeStepIndex + 1);
    } else {
      handleExplore();
    }
  };

  const handleExplore = () => {
    if (isLastStep) {
      setLocation("/subscriptions?onboarding=add");
      completeTutorial();
    } else {
      setLocation(step.route);
    }
    setIsOpen(false);
  };

  const handlePrevious = () => {
    if (activeStepIndex > 0) {
      setCurrentStep(activeStepIndex - 1);
    }
  };

  const handleSkip = () => {
    completeTutorial();
    setIsOpen(false);
  };

  const step = tutorialSteps[activeStepIndex];
  const Icon = step.icon;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleSkip(); }}>
      <DialogContent className="w-full max-w-[min(calc(100vw-2rem),40rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto" aria-describedby="onboarding-tutorial-desc">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3 pr-6">
              <div className="h-10 w-10 bg-primary/10 rounded-full flex items-center justify-center">
                <Icon className="h-5 w-5 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-xl">{step.title}</DialogTitle>
                <DialogDescription id="onboarding-tutorial-desc">{step.description}</DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="py-6">
          <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
            <span className="text-muted-foreground">Your {planLabel} plan walkthrough</span>
            <Button variant="outline" size="sm" onClick={handleExplore}>
              {step.action}
            </Button>
          </div>
          {step.content}
          {step.features.length > 0 && (
            <div className="mt-6">
              <h4 className="font-medium mb-3">Key Features:</h4>
              <div className="flex flex-wrap gap-2">
                {step.features.map((feature, index) => (
                  <Badge key={index} variant="secondary">
                    {feature}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleSkip}
              size="sm"
            >
              Skip Tutorial
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={handlePrevious}
              disabled={activeStepIndex === 0}
              size="sm"
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              Previous
            </Button>

            <div className="mx-2 flex gap-1 sm:mx-4">
              {tutorialSteps.map((_, index) => (
                <div
                  key={index}
                  className={`h-2 w-2 rounded-full ${
                    index === activeStepIndex
                      ? "bg-primary"
                      : index < activeStepIndex
                      ? "bg-primary/50"
                      : "bg-muted"
                  }`}
                />
              ))}
            </div>

            <Button onClick={handleNext} size="sm">
              {isLastStep ? (
                "Add my first subscription"
              ) : (
                <>
                  Next
                  <ChevronRight className="h-4 w-4 ml-1" />
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
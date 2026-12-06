import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  X,
  ChevronRight,
  ChevronLeft,
  Clock3,
  CircleMinus,
  CirclePlus,
  PiggyBank,
  TrendingDown,
  Globe,
  BookOpen,
  Settings2,
  SlidersHorizontal,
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
const tutorialSteps: TutorialStep[] = [
  {
    title: "Dashboard",
    description: "Your starting point for spending and upcoming renewals",
    route: "/",
    action: "Open the Dashboard",
    icon: BarChart3,
    content: (
      <div className="space-y-4">
        <p>Keep a clear record of recurring services, compare their cost with the usage you record, and review renewals before they arrive. You do not need to connect a bank account.</p>
        <p>The Dashboard summarizes the information you add. It becomes more useful as you enter subscriptions and keep their details current.</p>
        <div className="space-y-3">
          <TutorialFeature icon={BarChart3}>Review spending totals and trends based on your records</TutorialFeature>
          <TutorialFeature icon={Clock3}>Check the upcoming renewals shown for your subscriptions</TutorialFeature>
          <TutorialFeature icon={Lightbulb}>Use quick actions to reach subscription management and recommendations</TutorialFeature>
        </div>
      </div>
    ),
    features: ["Spend summary", "Renewals", "Quick actions"],
  },
  {
    title: "Add your first subscription",
    description: "A few accurate details are enough to get started",
    route: "/subscriptions",
    action: "Open Subscriptions",
    icon: CreditCard,
    content: (
      <div className="space-y-4">
        <p>On the Subscriptions page, choose <b>Add Subscription</b>. Use a recent provider receipt or account page to check the billing details.</p>
        <div className="space-y-3">
          <TutorialFeature icon={CirclePlus}>Service Name: enter a recognizable provider or plan name</TutorialFeature>
          <TutorialFeature icon={SlidersHorizontal}>Category, Amount, and Billing Frequency: match the real service and price per billing period</TutorialFeature>
          <TutorialFeature icon={Clock3}>Next Billing Date: enter the next expected charge date, not the signup date</TutorialFeature>
          <TutorialFeature icon={Globe}>Website Domain and Provider Website URL are optional; never enter a password</TutorialFeature>
          <TutorialFeature icon={TrendingDown}>After saving, Log Usage to see an estimated cost per use</TutorialFeature>
          <TutorialFeature icon={CircleMinus}>Use Active, Unused, and To Cancel as tracking labels; cancel with the provider</TutorialFeature>
          <TutorialFeature icon={CreditCard}>
            {tier === "free"
              ? `Free plan: add up to ${limits.maxSubscriptions} subscriptions`
              : "Your plan includes unlimited subscriptions"}
          </TutorialFeature>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          When you are ready to enter the details, select <b>Add my first subscription</b> below. The form will open for you.
        </p>
      </div>
    ),
    features: ["Name", "Price and frequency", "Next billing date"],
  },
  {
    title: "Insights",
    description: "Review patterns in the information you have recorded",
    route: "/insights",
    action: "Open Insights",
    icon: Lightbulb,
    content: (
      <div className="space-y-4">
        <p>Insights presents patterns based on your subscription and usage records. Use these views to decide which services deserve a closer look.</p>
        <div className="space-y-3">
          <TutorialFeature icon={BarChart3}>Look for recorded spend, category patterns, and cost-per-use context</TutorialFeature>
          <TutorialFeature icon={TrendingUp}>Compare recorded activity across your subscriptions</TutorialFeature>
        </div>
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm leading-relaxed">
          {tier === "free"
            ? `Your Free plan includes cost-per-use analysis for up to ${limits.maxCostPerUseSubscriptions} subscriptions. Behavioral insights and AI Optimization are available with Premium or Family.`
            : "Your plan includes cost-per-use analysis and behavioral insights. AI Optimization is available from its own page."}
        </p>
      </div>
    ),
    features: tier === "free"
      ? [`Cost-per-use for ${limits.maxCostPerUseSubscriptions} services`, "Spending context", "Premium unlocks more"]
      : ["Cost per use", "Behavioral insights", "Spending context"],
  },
  {
    title: "Savings",
    description: "Track recorded savings and set a monthly goal",
    route: "/savings",
    action: "Open Savings",
    icon: PiggyBank,
    content: (
      <div className="space-y-4">
        <p>Use Savings to review savings recorded in Subveris, spending summaries, and your monthly savings goal.</p>
        <div className="space-y-3">
          <TutorialFeature icon={PiggyBank}>Set a goal that fits your own plans</TutorialFeature>
          <TutorialFeature icon={BarChart3}>Use the charts to understand recorded spending over time</TutorialFeature>
          {tier !== "free" && <TutorialFeature icon={TrendingUp}>Your {tier === "family" ? "Family" : "Premium"} plan also includes savings projections</TutorialFeature>}
        </div>
        {tier === "free" && <p className="text-sm text-muted-foreground">Savings projections are included with Premium and Family. Any projection depends on your recorded details and is not guaranteed.</p>}
      </div>
    ),
    features: tier === "free"
      ? ["Savings history", "Spending summaries", "Monthly goal"]
      : ["Savings history", "Monthly goal", "Savings projections"],
  },
  {
    title: "Calendar",
    description: "Keep upcoming renewal dates in view",
    route: "/calendar",
    action: "Open Calendar",
    icon: Clock3,
    content: (
      <div className="space-y-4">
        <p>The Calendar shows renewal dates from the subscription details you have entered. Use it to plan when to review a service.</p>
        <div className="space-y-3">
          <TutorialFeature icon={Clock3}>Review upcoming renewals and the subscriptions scheduled around them</TutorialFeature>
          <TutorialFeature icon={SlidersHorizontal}>If a date is wrong, update the subscription record or use the calendar date control</TutorialFeature>
          <TutorialFeature icon={Shield}>A calendar change in Subveris does not change your provider's billing schedule</TutorialFeature>
        </div>
      </div>
    ),
    features: ["Upcoming dates", "Plan a review", "Provider billing stays separate"],
  },
  {
    title: "Settings",
    description: "Manage account preferences and security",
    route: "/settings",
    action: "Open Settings",
    icon: Settings2,
    content: (
      <div className="space-y-4">
        <p>Settings is where you can adjust your Subveris account after getting started.</p>
        <div className="space-y-3">
          <TutorialFeature icon={Globe}>Change currency, time zone, and theme</TutorialFeature>
          <TutorialFeature icon={Shield}>Review account security and notification options</TutorialFeature>
          <TutorialFeature icon={SlidersHorizontal}>Manage connected services and export your data</TutorialFeature>
          <TutorialFeature icon={BookOpen}>Retake this tutorial later from Settings</TutorialFeature>
        </div>
      </div>
    ),
    features: ["Preferences", "Security", "Connected services"],
  },
  {
    title: "Ready to add your first subscription?",
    description: "Open the form and enter the details you checked",
    route: "/subscriptions",
    action: "Add my first subscription",
    icon: CirclePlus,
    content: (
      <div className="space-y-4">
        <p>Before opening the form, have these details ready:</p>
        <div className="space-y-3">
          <TutorialFeature icon={CreditCard}>Service name, category, and price per billing period</TutorialFeature>
          <TutorialFeature icon={Clock3}>Billing frequency and the next expected charge date</TutorialFeature>
          <TutorialFeature icon={Globe}>Optional provider domain or public website URL; no account password</TutorialFeature>
        </div>
        <p className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm leading-relaxed">
          After saving, check the subscription card. You can edit any detail later, log usage, and review the service again before its next renewal.
        </p>
      </div>
    ),
    features: ["You stay in control", "No bank connection required", "Edit anytime"],
  },
];

if (tier !== "free") {
  tutorialSteps.splice(2, 0, {
    title: "Detected subscriptions",
    description: "Review optional extension discoveries",
    route: "/detected-subscriptions",
    action: "View Detected",
    icon: Globe,
    content: (
      <div className="space-y-4">
        <p>Your {tier === "family" ? "Family" : "Premium"} plan includes optional extension tracking. After installing and enabling the extension, review recognized services here before adding them.</p>
        <div className="space-y-3">
          <TutorialFeature icon={Shield}>Check each detected service and its details before approving it</TutorialFeature>
          <TutorialFeature icon={CirclePlus}>Add a missing price when prompted, then confirm the record</TutorialFeature>
          <TutorialFeature icon={CreditCard}>You can always add or correct a service manually</TutorialFeature>
        </div>
      </div>
    ),
    features: ["Optional extension", "Review before adding", "Manual alternative"],
  });

  tutorialSteps.splice(4, 0, {
    title: "AI Optimization",
    description: "Review possible actions based on your account data",
    route: "/cost-optimizer",
    action: "Open AI Optimization",
    icon: Lightbulb,
    content: (
      <div className="space-y-4">
        <p>AI Optimization reviews subscription status and available usage records to suggest services you may want to look at.</p>
        <div className="space-y-3">
          <TutorialFeature icon={PiggyBank}>Potential savings are estimates, not guaranteed results</TutorialFeature>
          <TutorialFeature icon={Shield}>Check the service and your provider account before acting on a suggestion</TutorialFeature>
          <TutorialFeature icon={CheckCircle2}>Subveris does not cancel subscriptions or change provider billing</TutorialFeature>
        </div>
      </div>
    ),
    features: ["Review recommendations", "Verify details", "You decide"],
  });
}

if (tier === "family") {
  const settingsIndex = tutorialSteps.findIndex((step) => step.route === "/settings");
  tutorialSteps.splice(settingsIndex, 0, {
    title: "Family Sharing",
    description: "Coordinate subscriptions with your household",
    route: "/family-sharing",
    action: "Open Family Sharing",
    icon: Shield,
    content: (
      <div className="space-y-4">
        <p>Your Family plan includes family tools. Follow the prompts on this page to manage your group, invitations, and shared subscriptions.</p>
        <div className="space-y-3">
          <TutorialFeature icon={CreditCard}>Choose which subscriptions to share</TutorialFeature>
          <TutorialFeature icon={CirclePlus}>Invite household members to your group</TutorialFeature>
          <TutorialFeature icon={Shield}>Review who can see shared subscription information</TutorialFeature>
        </div>
      </div>
    ),
    features: ["Family group", "Shared subscriptions", "Member access"],
  });
}

return tutorialSteps;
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
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogContent className="w-full max-w-[min(calc(100vw-2rem),40rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto" aria-describedby="onboarding-tutorial-desc">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-primary/10 rounded-full flex items-center justify-center">
                <Icon className="h-5 w-5 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-xl">{step.title}</DialogTitle>
                <DialogDescription id="onboarding-tutorial-desc">{step.description}</DialogDescription>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleSkip}
              className="h-8 w-8"
            >
              <X className="h-4 w-4" />
            </Button>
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
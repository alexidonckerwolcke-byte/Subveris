import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { CheckCircle2, Circle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { useCurrency } from "@/lib/currency-context";
import { formatDateLabel, type IntelligenceOverview } from "@/lib/intelligence";
import { MIN_TRACKING_DAYS, shiftDateKey } from "@shared/intelligence/usage";

export interface GettingStartedStep {
  id: "add" | "track" | "history" | "act";
  title: string;
  detail: string;
  done: boolean;
  action?: { label: string; href: string };
}

const RELIABLE = new Set(["measured", "manual"]);

/**
 * The four things a new account needs before Subveris can answer
 * "what do I pay, what do I use, what should I change". Every step is
 * worked out from the account's own data, so it ticks itself off.
 */
export function buildGettingStartedSteps(
  overview: Pick<IntelligenceOverview, "plan" | "today" | "tracking" | "subscriptions" | "totals" | "savings">,
  formatMoney: (usd: number) => string,
): GettingStartedStep[] {
  const paid = overview.plan === "premium" || overview.plan === "family";
  const subs = overview.subscriptions ?? [];
  const hasSubs = subs.length > 0;

  const withUsage = subs.filter((item) => RELIABLE.has(item.usage.coverage.status) || item.usage.activeDays30 > 0);
  const maxDays = withUsage.reduce((max, item) => Math.max(max, item.usage.coverage.daysObserved || 0), 0);
  const enoughHistory = subs.some((item) => RELIABLE.has(item.usage.coverage.status) && item.usage.coverage.daysObserved >= MIN_TRACKING_DAYS);

  const trackDone = paid ? overview.tracking.status === "active" : (overview.totals.selfReportedCount ?? 0) > 0;
  const track: GettingStartedStep = paid
    ? {
        id: "track",
        title: "Install the browser extension",
        detail: overview.tracking.status === "stale"
          ? overview.tracking.message
          : overview.tracking.status === "active"
            ? "Measuring real use on the websites of your subscriptions."
            : "It measures how often you really use your subscriptions, only on their own websites. For phone or TV apps, use “Log a use” on Usage.",
        done: trackDone,
        action: { label: overview.tracking.status === "stale" ? "Check the extension" : "Install the extension", href: "/files" },
      }
    : {
        id: "track",
        title: "Log a use when you use a service",
        detail: "On the Free plan you record use yourself: one tap on “Log a use” per day you use it. Premium measures it automatically.",
        done: trackDone,
        action: { label: "Open Usage", href: "/usage" },
      };

  const { savings } = overview;
  const acted = (savings.results?.length ?? 0) > 0 || savings.totals.achievedMonthlyUSD > 0 || savings.totals.inProgressMonthlyUSD > 0;
  const open = savings.opportunities?.length ?? 0;

  return [
    {
      id: "add",
      title: "Add your subscriptions",
      detail: hasSubs
        ? `${subs.length} subscription${subs.length === 1 ? "" : "s"} added. Add any you're still missing so your totals are complete.`
        : "Name, price and next billing date — check a receipt. This is what you pay; everything else builds on it.",
      done: hasSubs,
      action: { label: hasSubs ? "Add another" : "Add a subscription", href: "/subscriptions?onboarding=add" },
    },
    track,
    {
      id: "history",
      title: `Give Subveris ${MIN_TRACKING_DAYS} days of usage`,
      detail: enoughHistory
        ? "Enough history: unused and low-use savings and Value Scores are now based on your real usage."
        : withUsage.length > 0
          ? `Usage is coming in (${maxDays} of ${MIN_TRACKING_DAYS} days). Low-use savings and Value Scores start around ${formatDateLabel(shiftDateKey(overview.today, MIN_TRACKING_DAYS - maxDays))}. Until then nothing is called “unused” on too little data.`
          : `Starts as soon as usage comes in. Subveris waits ${MIN_TRACKING_DAYS} days before calling anything unused, so suggestions are fair.`,
      done: enoughHistory,
      action: withUsage.length > 0 && !enoughHistory ? { label: "See usage", href: "/usage" } : undefined,
    },
    {
      id: "act",
      title: "Act on your first saving",
      detail: acted
        ? "Done. Track what you saved on the Savings Engine and set a monthly goal on Savings goals."
        : open > 0
          ? `${open} suggestion${open === 1 ? "" : "s"} waiting, worth up to ${formatMoney(savings.totals.potentialMonthlyUSD)}/mo. Cancel or switch with the provider, then press “I did this”.`
          : "Price and overlap savings can show up right away; usage-based ones after the step above.",
      done: acted,
      action: { label: "Open Savings Engine", href: "/savings-engine" },
    },
  ];
}

function hiddenKey(userId?: string) {
  return `subveris.getting-started.hidden:${userId || "anon"}`;
}

/** Steps plus whether the list is showing (hidden once complete or dismissed). */
export function useGettingStarted(overview: IntelligenceOverview | undefined) {
  const { user } = useAuth();
  const { formatAmount } = useCurrency();
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem(hiddenKey(user?.id)) === "true");
    } catch {
      setHidden(false);
    }
  }, [user?.id]);

  const steps = overview ? buildGettingStartedSteps(overview, (usd) => formatAmount(usd)) : [];
  const doneCount = steps.filter((step) => step.done).length;
  const visible = Boolean(overview) && !hidden && doneCount < steps.length;
  const hide = () => {
    setHidden(true);
    try { localStorage.setItem(hiddenKey(user?.id), "true"); } catch { /* ignore */ }
  };
  return { steps, doneCount, visible, hide };
}

export function GettingStarted({ checklist, extra }: { checklist: ReturnType<typeof useGettingStarted>; extra?: ReactNode }) {
  const { steps, doneCount, visible, hide } = checklist;
  if (!visible) return null;
  const next = steps.find((step) => !step.done);

  return (
    <section aria-labelledby="getting-started-title" className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5" data-testid="getting-started">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="getting-started-title" className="text-lg font-semibold text-foreground">Get started</h2>
          <p className="text-sm text-muted-foreground">
            {doneCount} of {steps.length} done · Subveris gets more useful with every step.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {extra}
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={hide} aria-label="Hide the get started list">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => {
          const isNext = step === next;
          return (
            <li
              key={step.id}
              className={cn(
                "flex flex-col gap-2 rounded-xl border p-3",
                isNext ? "border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30" : "border-border",
              )}
              data-testid={`getting-started-${step.id}`}
            >
              <div className="flex items-start gap-2">
                {step.done ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Done" />
                ) : (
                  <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="To do" />
                )}
                <p className={cn("text-sm font-semibold", step.done ? "text-muted-foreground" : "text-foreground")}>
                  {index + 1}. {step.title}
                </p>
              </div>
              <p className="text-xs leading-5 text-muted-foreground">{step.detail}</p>
              {step.action && !step.done ? (
                <Button asChild size="sm" variant={isNext ? "default" : "outline"} className="mt-auto self-start">
                  <Link href={step.action.href}>{step.action.label}</Link>
                </Button>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

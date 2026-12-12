import { useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, Hourglass, Info, Lock, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useSubscription } from "@/lib/subscription-context";
import { cn } from "@/lib/utils";
import { formatDateLabel, useIntelligence, useRecommendationAction, type SavingsOpportunity } from "@/lib/intelligence";
import { explainSubscriptionsWithoutSuggestion } from "@/lib/no-suggestion";
import { AddSubscriptionAction, EmptyState, FeatureHeader, FeatureLink, LoadError, PageSkeleton } from "@/components/intelligence/feature-ui";
import { OpportunityCard } from "@/components/intelligence/opportunity-card";
import { GeminiAdvice } from "@/components/intelligence/gemini-advice";

/** Free plan sees the most valuable suggestions; Premium sees all of them. */
const FREE_VISIBLE_OPPORTUNITIES = 3;

export default function SavingsEnginePage() {
  const intelligence = useIntelligence();
  const { formatAmount } = useCurrency();
  const { tier } = useSubscription();
  const [tab, setTab] = useState("todo");
  const overview = intelligence.data;

  if (intelligence.isLoading) {
    return <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8"><FeatureHeader id="savings" /><PageSkeleton /></div>;
  }
  if (intelligence.isError || !overview) {
    return <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8"><FeatureHeader id="savings" /><LoadError onRetry={() => intelligence.refetch()} /></div>;
  }

  const { savings } = overview;
  const paid = tier === "premium" || tier === "family";
  const visible = paid ? savings.opportunities : savings.opportunities.slice(0, FREE_VISIBLE_OPPORTUNITIES);
  const locked = paid ? [] : savings.opportunities.slice(FREE_VISIBLE_OPPORTUNITIES);
  // Extra money in the headline total that the hidden suggestions add, using the engine's rule
  // (each subscription counted once, at its biggest counted saving) so the teaser never overstates.
  const bestCountedBySub = (items: typeof savings.opportunities) => {
    const best = new Map<string, number>();
    for (const item of items) {
      if (item.conditional || !item.countsTowardTotal) continue;
      best.set(item.primarySubscriptionId, Math.max(best.get(item.primarySubscriptionId) ?? 0, item.monthlySavingsUSD));
    }
    return best;
  };
  const visibleBest = bestCountedBySub(visible);
  const lockedMonthlyUSD = [...bestCountedBySub(savings.opportunities)].reduce(
    (sum, [subId, value]) => sum + Math.max(0, value - (visibleBest.get(subId) ?? 0)),
    0,
  );
  const inProgress = savings.results.filter((result) => result.status === "in-progress");
  const achieved = savings.results.filter((result) => result.status === "achieved");
  const parked = [...savings.snoozed, ...savings.dismissed];
  const withoutSuggestion = explainSubscriptionsWithoutSuggestion(overview, (amount, currency) => formatAmount(amount, currency as Currency));

  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8">
        <FeatureHeader id="savings" />

        <section className="grid gap-3 md:grid-cols-3" aria-label="Savings totals" data-tour="savings-totals">
          <div className="rounded-2xl bg-emerald-600 p-5 text-white shadow-sm md:col-span-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-100">You could save</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums" data-testid="savings-potential">{formatAmount(savings.totals.potentialMonthlyUSD)}<span className="text-base font-normal text-emerald-100">/mo</span></p>
            <p className="mt-1 text-sm text-emerald-50">
              {savings.totals.potentialMonthlyUSD > 0
                ? `${formatAmount(savings.totals.potentialAnnualUSD)} per year from ${savings.totals.openCount} suggestion${savings.totals.openCount === 1 ? "" : "s"}`
                : "No confirmed savings yet"}
            </p>
            <p className="mt-1 text-xs text-emerald-100">Each subscription counted once, at its biggest saving.</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-card p-5 shadow-sm dark:border-emerald-900">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Already saved</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{formatAmount(savings.totals.achievedMonthlyUSD)}<span className="text-base font-normal text-muted-foreground">/mo</span></p>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatAmount(savings.totals.achievedAnnualUSD)} per year
              {savings.totals.inProgressMonthlyUSD > 0 ? ` · ${formatAmount(savings.totals.inProgressMonthlyUSD)}/mo waiting for confirmation` : ""}
            </p>
          </div>
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Not in the total</p>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {formatAmount(savings.totals.reviewMonthlyUSD)}/mo worth a look (lower confidence)
              {savings.totals.conditionalMonthlyUSD > 0 ? ` and ${formatAmount(savings.totals.conditionalMonthlyUSD)}/mo if you qualify for a discount` : ""}.
            </p>
          </div>
        </section>

        <GeminiAdvice overview={overview} paid={paid} />

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="flex h-auto flex-wrap justify-start" data-tour="savings-tabs">
            <TabsTrigger value="todo">To do ({savings.opportunities.length})</TabsTrigger>
            <TabsTrigger value="progress">In progress ({inProgress.length})</TabsTrigger>
            <TabsTrigger value="saved">Saved ({achieved.length})</TabsTrigger>
            <TabsTrigger value="parked">Later / dismissed ({parked.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="todo" className="mt-4 space-y-3">
            {visible.length === 0 ? (
              overview.subscriptions.length === 0 ? (
                <EmptyState
                  id="savings"
                  title="Add your subscriptions first"
                  body="Savings come from your own subscriptions: overlaps and cheaper plans show up right away, unused services after 14 days of usage."
                  action={<AddSubscriptionAction />}
                />
              ) : (
                <EmptyState
                  id="savings"
                  title="Nothing to change right now"
                  body="Subveris checks your usage and prices every day. New savings show up here, and Smart Alerts tell you when they do."
                />
              )
            ) : (
              visible.map((opportunity) => <OpportunityCard key={opportunity.key} opportunity={opportunity} />)
            )}
            {locked.length > 0 ? (
              <Card className="border-dashed border-emerald-300 dark:border-emerald-800">
                <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <Lock className="mt-0.5 h-5 w-5 text-emerald-700" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">
                        {locked.length} more suggestion{locked.length === 1 ? "" : "s"}
                        {lockedMonthlyUSD >= 0.5 ? `, adding ${formatAmount(lockedMonthlyUSD)}/mo to your savings` : ""}
                      </p>
                      <p className="text-sm text-muted-foreground">Premium shows every saving Subveris finds, with automatic usage tracking and price alerts.</p>
                    </div>
                  </div>
                  <Button asChild><Link href="/pricing">See Premium</Link></Button>
                </CardContent>
              </Card>
            ) : null}
            {withoutSuggestion.length > 0 ? (
              <section aria-labelledby="no-suggestion-title" className="rounded-2xl border bg-card p-5" data-testid="no-suggestion">
                <h2 id="no-suggestion-title" className="font-semibold text-foreground">
                  No suggestion for {withoutSuggestion.length === 1 ? "this subscription" : `these ${withoutSuggestion.length} subscriptions`}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  The tabs only hold suggestions. A subscription gets one when there is something to change; here is why these have none.
                </p>
                <ul className="mt-4 divide-y">
                  {withoutSuggestion.map((item) => (
                    <li key={item.subscriptionId} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6" data-tour={`no-suggestion-${item.subscriptionId}`}>
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{item.name}</p>
                        <p className="text-sm text-muted-foreground">{item.reason}</p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 self-start whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
                          item.kind === "fine"
                            ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
                        )}
                      >
                        {item.kind === "fine" ? "Good value" : item.judgeFrom ? `Checked from ${formatDateLabel(item.judgeFrom)}` : "Needs usage"}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </TabsContent>

          <TabsContent value="progress" className="mt-4 space-y-3">
            {inProgress.length === 0 ? (
              <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">When you mark a suggestion as done, it waits here until your subscription shows the change.</p>
            ) : (
              inProgress.map((result) => (
                <ResultRow key={result.key} title={result.title} explanation={result.explanation} actedAt={result.actedAt} amount={formatAmount(result.expectedMonthlySavings, result.currency as Currency)} status="in-progress" />
              ))
            )}
          </TabsContent>

          <TabsContent value="saved" className="mt-4 space-y-3">
            {achieved.length === 0 ? (
              <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Savings you complete are confirmed here — for example when a cancelled subscription stops or a price goes down.</p>
            ) : (
              achieved.map((result) => (
                <ResultRow key={result.key} title={result.title} explanation={result.explanation} actedAt={result.actedAt} amount={formatAmount(result.achievedMonthlySavings, result.currency as Currency)} status="achieved" />
              ))
            )}
          </TabsContent>

          <TabsContent value="parked" className="mt-4 space-y-3">
            {parked.length === 0 ? (
              <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Suggestions you postpone or dismiss appear here, so you can bring them back.</p>
            ) : (
              parked.map((opportunity) => <ParkedRow key={opportunity.key} opportunity={opportunity} />)
            )}
          </TabsContent>
        </Tabs>

        <Card className="rounded-2xl bg-muted/30">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg"><Info className="h-4 w-4" aria-hidden="true" />How savings are calculated</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm leading-6 text-muted-foreground md:grid-cols-2">
            <p>Every suggestion is based on your own prices and usage. Each subscription counts once in the total — the biggest saving for it — so the total is money you can really keep.</p>
            <p>Usage-based suggestions (unused, low or dropping use) need real usage data. Subveris never calls a subscription unused just because it could not measure it.</p>
            <p>Plan and billing suggestions use reference prices that Subveris checks regularly; they are marked as estimates. Student and family discounts depend on eligibility and are not in the total.</p>
            <p>“I did this” starts tracking: when the subscription is cancelled or its price drops, the saving moves to <span className="font-semibold text-foreground">Saved</span>.</p>
            <div className="flex flex-wrap gap-2 md:col-span-2">
              <FeatureLink id="usage" label="Check usage" />
              <FeatureLink id="prices" label="Check prices" />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ResultRow({ title, explanation, actedAt, amount, status }: { title: string; explanation: string; actedAt: string; amount: string; status: "achieved" | "in-progress" }) {
  const Icon = status === "achieved" ? CheckCircle2 : Hourglass;
  return (
    <div className="flex items-start justify-between gap-4 rounded-2xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <Icon className={status === "achieved" ? "mt-0.5 h-5 w-5 text-emerald-600" : "mt-0.5 h-5 w-5 text-amber-600"} aria-hidden="true" />
        <div>
          <p className="font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">{explanation}</p>
          <p className="mt-1 text-xs text-muted-foreground">Marked as done {formatDateLabel(actedAt, { month: "short", day: "numeric", year: "numeric" })}</p>
        </div>
      </div>
      <p className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{amount}/mo</p>
    </div>
  );
}

function ParkedRow({ opportunity }: { opportunity: SavingsOpportunity }) {
  const { formatAmount } = useCurrency();
  const { toast } = useToast();
  const action = useRecommendationAction();
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold">{opportunity.title}</p>
        <p className="text-sm text-muted-foreground">
          {opportunity.status === "snoozed" && opportunity.snoozedUntil
            ? `Postponed until ${formatDateLabel(opportunity.snoozedUntil)}`
            : "Dismissed"} · {formatAmount(opportunity.monthlySavings, opportunity.currency as Currency)}/mo
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={action.isPending}
        onClick={() => action.mutate(
          { key: opportunity.key, action: "restore" },
          {
            onSuccess: () => toast({ title: "Restored", description: "The suggestion is back in your to-do list." }),
            onError: () => toast({ title: "Could not restore", description: "Please try again.", variant: "destructive" }),
          },
        )}
      >
        <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        Restore
      </Button>
    </div>
  );
}

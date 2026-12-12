import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, BadgeCheck, ChevronDown, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { cn } from "@/lib/utils";
import { formatDateLabel, useIntelligence, type SubscriptionIntelligence } from "@/lib/intelligence";
import { AddSubscriptionAction, EmptyState, FeatureHeader, FeatureLink, FeaturePlanGate, LoadError, PageSkeleton } from "@/components/intelligence/feature-ui";

export default function PriceWatchPage() {
  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8">
        <FeatureHeader id="prices" />
        <FeaturePlanGate
          id="prices"
          unlocks={[
            "Every price change of your subscriptions, with the date and percentage",
            "Your price compared with the reference price of your plan",
            "Cheaper plans and yearly billing options, with the exact saving",
            "An alert when a subscription gets more expensive",
          ]}
        >
          <PriceWatchContent />
        </FeaturePlanGate>
      </div>
    </div>
  );
}

function PriceWatchContent() {
  const intelligence = useIntelligence();
  const { formatAmount } = useCurrency();
  const overview = intelligence.data;
  if (intelligence.isLoading) return <PageSkeleton />;
  if (intelligence.isError || !overview) return <LoadError onRetry={() => intelligence.refetch()} />;
  if (overview.subscriptions.length === 0) {
    return <EmptyState id="prices" title="No subscriptions yet" body="Add your subscriptions and Subveris watches their prices, compares them with reference prices and looks for cheaper plans." action={<AddSubscriptionAction />} />;
  }

  const items = overview.subscriptions;
  const changes = items
    .flatMap((item) => item.price.changes.map((change) => ({ change, item })))
    .sort((a, b) => b.change.occurredAt.localeCompare(a.change.occurredAt));
  const increased = items.filter((item) => (item.price.increaseLast12MonthsPct ?? 0) > 0);
  const aboveReference = items.filter((item) => item.price.reference.comparison === "above-reference");
  const cheaper = items.filter((item) => item.price.cheaperPlan && item.price.cheaperPlan.effectiveMonthly !== null);
  const cheaperMonthlyUSD = overview.savings.opportunities
    .filter((opportunity) => opportunity.type === "cheaper-plan")
    .reduce((sum, opportunity) => sum + opportunity.monthlySavingsUSD, 0);
  const annualUSD = overview.savings.opportunities
    .filter((opportunity) => opportunity.type === "annual-billing")
    .reduce((sum, opportunity) => sum + opportunity.monthlySavingsUSD * 12, 0);
  const sorted = [...items].sort((a, b) => priority(b) - priority(a));

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Price summary">
        <Stat label="Got more expensive" value={String(increased.length)} detail="in the last 12 months" />
        <Stat label="Above reference price" value={String(aboveReference.length)} detail="compared with the list price of your plan" />
        <Stat label="Cheaper plan available" value={cheaper.length ? `${formatAmount(cheaperMonthlyUSD)}/mo` : "—"} detail={`${cheaper.length} subscription${cheaper.length === 1 ? "" : "s"}`} />
        <Stat label="Yearly billing saves" value={annualUSD > 0 ? `${formatAmount(annualUSD)}/yr` : "—"} detail="if you keep the subscription for a year" />
      </section>

      <Card className="rounded-2xl">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">Price changes</CardTitle>
          <p className="text-sm text-muted-foreground">Every change Subveris has recorded for your subscriptions.</p>
        </CardHeader>
        <CardContent>
          {changes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No price changes recorded yet. When a price changes — in an email, on a bill or when you edit it — it shows up here.</p>
          ) : (
            <ul className="divide-y">
              {changes.slice(0, 12).map(({ change, item }) => {
                const up = change.direction === "increase";
                const Icon = up ? ArrowUpRight : ArrowDownRight;
                return (
                  <li key={`${item.subscription.id}-${change.occurredAt}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="flex items-center gap-3">
                      <span className={cn("flex h-8 w-8 items-center justify-center rounded-full", up ? "bg-rose-50 text-rose-600 dark:bg-rose-950/50" : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50")}>
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="font-medium">{item.subscription.name}</p>
                        <p className="text-xs text-muted-foreground">{formatDateLabel(change.occurredAt, { month: "short", day: "numeric", year: "numeric" })}</p>
                      </div>
                    </div>
                    <p className="text-sm tabular-nums">
                      {formatAmount(change.oldAmount, change.currency as Currency)} → <span className="font-semibold">{formatAmount(change.newAmount, change.currency as Currency)}</span>
                      <span className={cn("ml-2 font-semibold", up ? "text-rose-600" : "text-emerald-600")}>{up ? "+" : ""}{change.changePct.toFixed(1)}%</span>
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <section className="space-y-3" aria-label="Prices per subscription">
        <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted-foreground">Per subscription</h2>
        {sorted.map((item) => <PriceCard key={item.subscription.id} item={item} />)}
      </section>

      <Card className="rounded-2xl bg-muted/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg"><Info className="h-4 w-4" aria-hidden="true" />Verified and estimated prices</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm leading-6 text-muted-foreground md:grid-cols-2">
          <p><span className="font-semibold text-foreground">Your price is verified:</span> it comes from your own subscription records, bills and detected emails.</p>
          <p><span className="font-semibold text-foreground">Reference prices are estimates:</span> public list prices that Subveris checks regularly, with the month they were checked. Taxes, promotions and country can change them.</p>
          <p>Subveris only compares prices in the same currency. Where we have no list price for your country, we say so instead of guessing.</p>
          <div className="flex flex-wrap items-start gap-2"><FeatureLink id="savings" label="See all savings" /></div>
        </CardContent>
      </Card>
    </div>
  );
}

function priority(item: SubscriptionIntelligence) {
  let value = 0;
  if ((item.price.increaseLast12MonthsPct ?? 0) > 0) value += 3;
  if (item.price.reference.comparison === "above-reference") value += 2;
  if (item.price.cheaperPlan) value += 2;
  if (item.price.annualOption) value += 1;
  return value * 1000 + item.subscription.monthlyCostUSD;
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-card p-4 shadow-sm dark:border-amber-900">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

const COMPARISON_LABEL = {
  "above-reference": { text: "Above reference", className: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-200" },
  "at-reference": { text: "Matches reference", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200" },
  "below-reference": { text: "Below reference", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200" },
  unknown: { text: "No comparison", className: "bg-muted text-muted-foreground" },
} as const;

function PriceCard({ item }: { item: SubscriptionIntelligence }) {
  const [open, setOpen] = useState(false);
  const { formatAmount } = useCurrency();
  const { price, subscription } = item;
  const currency = subscription.currency as Currency;
  const comparison = COMPARISON_LABEL[price.reference.comparison];
  const periodLabel = price.frequency === "yearly" ? "/yr" : price.frequency === "weekly" ? "/wk" : price.frequency === "quarterly" ? "/qtr" : "/mo";

  return (
    <article className="rounded-2xl border bg-card p-4 shadow-sm" data-testid={`price-${subscription.id}`}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))] md:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{subscription.name}</p>
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", comparison.className)}>{comparison.text}</span>
          </div>
          {price.currentPlan ? <p className="mt-1 text-xs text-muted-foreground">Plan: {price.currentPlan}</p> : null}
          {price.lastIncrease ? (
            <p className="mt-1 text-xs font-medium text-rose-600">
              Up {price.lastIncrease.changePct.toFixed(1)}% in {formatDateLabel(price.lastIncrease.occurredAt, { month: "short", year: "numeric" })}
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Your price</p>
          <p className="flex items-center gap-1 font-semibold tabular-nums">
            {formatAmount(price.currentAmount, currency)}{periodLabel}
            <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" aria-label="Verified" />
          </p>
          {price.frequency !== "monthly" && price.currentMonthly !== price.currentAmount ? (
            <p className="text-xs text-muted-foreground">≈ {formatAmount(price.currentMonthly, currency)}/mo</p>
          ) : null}
          {price.firstRecordedAmount !== null && price.firstRecordedAmount !== price.currentAmount ? (
            <p className="text-xs text-muted-foreground">was {formatAmount(price.firstRecordedAmount, currency)} at first</p>
          ) : null}
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Reference (estimated)</p>
          {price.reference.available && price.reference.monthlyPrice !== null ? (
            <>
              <p className="font-semibold tabular-nums">{formatAmount(price.reference.monthlyPrice, currency)}/mo</p>
              <p className="text-xs text-muted-foreground">
                {price.frequency === "yearly" ? "on yearly billing · " : ""}checked {price.reference.checkedAt ?? "recently"}
              </p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{price.reference.note}</p>
          )}
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cheaper option</p>
          {price.cheaperPlan && price.cheaperPlan.effectiveMonthly !== null ? (
            <p className="text-sm"><span className="font-semibold">{price.cheaperPlan.name}</span> at {formatAmount(price.cheaperPlan.effectiveMonthly, currency)}/mo</p>
          ) : null}
          {price.annualOption ? (
            <p className="text-sm">Yearly: {formatAmount(price.annualOption.yearlyPrice, currency)}/yr <span className="text-emerald-700 dark:text-emerald-300">(saves {formatAmount(price.annualOption.annualSavings, currency)})</span></p>
          ) : null}
          {!price.cheaperPlan && !price.annualOption ? <p className="text-sm text-muted-foreground">None found</p> : null}
        </div>
      </div>
      {price.plans.length > 0 ? (
        <div className="mt-3 border-t pt-3">
          <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
            <ChevronDown className={cn("h-3.5 w-3.5 transition", open && "rotate-180")} aria-hidden="true" />
            {price.plans.length === 1 ? "Show plan details" : `Compare all ${price.plans.length} plans`}
          </button>
          {open ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 font-medium">Plan</th>
                    <th className="py-1 font-medium">Monthly</th>
                    <th className="py-1 font-medium">Yearly</th>
                    <th className="py-1 font-medium">Who can use it</th>
                  </tr>
                </thead>
                <tbody>
                  {price.plans.map((plan) => (
                    <tr key={plan.planId} className={cn("border-t", plan.isCurrent && "bg-amber-50/60 dark:bg-amber-950/30")}>
                      <td className="py-1.5 font-medium">{plan.name}{plan.isCurrent ? " (yours)" : ""}</td>
                      <td className="py-1.5 tabular-nums">{plan.monthlyPrice !== null ? formatAmount(plan.monthlyPrice, currency) : "—"}</td>
                      <td className="py-1.5 tabular-nums">{plan.yearlyPrice !== null ? formatAmount(plan.yearlyPrice, currency) : "—"}</td>
                      <td className="py-1.5 text-muted-foreground">{plan.eligibility ?? (plan.seats > 1 ? `Up to ${plan.seats} people` : "1 person")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

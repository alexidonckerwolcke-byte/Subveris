import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { cn } from "@/lib/utils";
import { useIntelligence, type SubscriptionIntelligence } from "@/lib/intelligence";
import {
  CoverageBadge,
  EmptyState,
  FeatureHeader,
  FeatureLink,
  FeaturePlanGate,
  GRADE_STYLE,
  LoadError,
  PageSkeleton,
  ScoreRing,
} from "@/components/intelligence/feature-ui";

const GRADE_BANDS = [
  { grade: "great" as const, label: "Great value", range: "75–100" },
  { grade: "good" as const, label: "Good value", range: "55–74" },
  { grade: "questionable" as const, label: "Questionable", range: "35–54" },
  { grade: "poor" as const, label: "Poor value", range: "0–34" },
];

export default function ScoresPage() {
  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8">
        <FeatureHeader id="scores" />
        <FeaturePlanGate
          id="scores"
          unlocks={[
            "A 0–100 value score for every subscription",
            "The five factors behind each score, with their weights",
            "Scores update automatically as your usage and prices change",
          ]}
        >
          <ScoresContent />
        </FeaturePlanGate>
      </div>
    </div>
  );
}

function ScoresContent() {
  const intelligence = useIntelligence();
  const overview = intelligence.data;
  if (intelligence.isLoading) return <PageSkeleton />;
  if (intelligence.isError || !overview) return <LoadError onRetry={() => intelligence.refetch()} />;

  const scored = overview.subscriptions
    .filter((item) => item.score.status === "scored")
    .sort((a, b) => (a.score.score ?? 0) - (b.score.score ?? 0));
  const unscored = overview.subscriptions.filter((item) => item.score.status !== "scored");
  const counts = Object.fromEntries(GRADE_BANDS.map((band) => [band.grade, scored.filter((item) => item.score.grade === band.grade).length]));

  if (overview.subscriptions.length === 0) {
    return <EmptyState id="scores" title="No subscriptions yet" body="Add subscriptions and Subveris scores how much value each one gives you." />;
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Score summary">
        <div className="rounded-2xl bg-violet-600 p-4 text-white shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-100">Average score</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{overview.totals.averageScore ?? "—"}</p>
          <p className="text-xs text-violet-100">{scored.length} of {overview.subscriptions.length} scored</p>
        </div>
        {GRADE_BANDS.map((band) => (
          <div key={band.grade} className="rounded-2xl border bg-card p-4 shadow-sm">
            <p className={cn("text-xs font-semibold uppercase tracking-[0.12em]", GRADE_STYLE[band.grade].text)}>{band.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{counts[band.grade]}</p>
            <p className="text-xs text-muted-foreground">score {band.range}</p>
          </div>
        ))}
      </section>

      {scored.length > 0 ? (
        <section className="space-y-3" aria-label="Scored subscriptions">
          <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted-foreground">Lowest value first</h2>
          {scored.map((item) => <ScoreCard key={item.subscription.id} item={item} />)}
        </section>
      ) : null}

      {unscored.length > 0 ? (
        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">Not scored yet ({unscored.length})</CardTitle>
            <p className="text-sm text-muted-foreground">A score without usage data would be a guess, so Subveris waits until it knows how you use these.</p>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {unscored.map((item) => (
                <li key={item.subscription.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-6">
                  <div className="flex shrink-0 items-center gap-2 sm:w-64">
                    <span className="font-medium">{item.subscription.name}</span>
                    <CoverageBadge status={item.usage.coverage.status} />
                  </div>
                  <span className="text-sm text-muted-foreground sm:flex-1">{item.score.missingDataReason}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3"><FeatureLink id="usage" label="Add usage data" /></div>
          </CardContent>
        </Card>
      ) : null}

      <Card className="rounded-2xl bg-muted/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg"><Info className="h-4 w-4" aria-hidden="true" />How the score works</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm leading-6 text-muted-foreground md:grid-cols-2">
          <p><span className="font-semibold text-foreground">Usage frequency (35%)</span> — active days in the last 30 days, compared with what is normal for this kind of service.</p>
          <p><span className="font-semibold text-foreground">Cost per use (25%)</span> — what one active day costs you.</p>
          <p><span className="font-semibold text-foreground">Recency (20%)</span> — how long ago you last used it.</p>
          <p><span className="font-semibold text-foreground">Trend (10%)</span> — whether you use it more or less than before.</p>
          <p><span className="font-semibold text-foreground">Price stability (10%)</span> — price increases in the last 12 months.</p>
          <p>Factors without data are left out and the others are re-weighted. Scores update every time your usage or prices change.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function ScoreCard({ item }: { item: SubscriptionIntelligence }) {
  const [open, setOpen] = useState(false);
  const { formatAmount } = useCurrency();
  const { score, subscription } = item;
  const style = score.grade ? GRADE_STYLE[score.grade] : null;
  return (
    <article className="rounded-2xl border bg-card p-4 shadow-sm" data-testid={`score-${subscription.id}`}>
      <button type="button" className="flex w-full items-center gap-4 text-left" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <ScoreRing score={score.score} grade={score.grade} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{subscription.name}</p>
            {style ? <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", style.chip)}>{score.gradeLabel}</span> : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{score.summary}</p>
          <p className="mt-1 text-xs text-muted-foreground">{formatAmount(subscription.monthlyCost, subscription.currency as Currency)}/mo · {item.usage.activeDays30} active days in 30 days</p>
        </div>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open ? (
        <ul className="mt-4 space-y-3 border-t pt-4">
          {score.factors.map((factor) => (
            <li key={factor.id} className="grid gap-1 sm:grid-cols-[180px_1fr_48px] sm:items-center sm:gap-4">
              <p className="text-sm font-medium">{factor.label} <span className="text-xs font-normal text-muted-foreground">({Math.round(factor.weight * 100)}%)</span></p>
              <div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  {factor.available && factor.score !== null ? (
                    <div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.max(2, factor.score)}%` }} />
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{factor.explanation}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums sm:text-right">{factor.available && factor.score !== null ? Math.round(factor.score) : "n/a"}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

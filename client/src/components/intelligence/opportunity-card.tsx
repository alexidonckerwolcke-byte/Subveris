import { useState } from "react";
import { Link } from "wouter";
import { Check, ChevronDown, Clock, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { cn } from "@/lib/utils";
import { useRecommendationAction, type SavingsOpportunity } from "@/lib/intelligence";
import { ConfidenceBadge } from "./feature-ui";
import { useAdviceFeedback, useResearchStatus, type AdviceVerdict, type WillAct } from "@/lib/research";

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * One savings opportunity: what to do, why, how much it saves and buttons to
 * act on it. "I did this" starts tracking whether the saving really happened.
 */
export function OpportunityCard({
  opportunity,
  compact = false,
  readOnly = false,
}: {
  opportunity: SavingsOpportunity;
  compact?: boolean;
  readOnly?: boolean;
}) {
  const { formatAmount } = useCurrency();
  const { toast } = useToast();
  const action = useRecommendationAction();
  const [showEvidence, setShowEvidence] = useState(false);
  const money = (amount: number) => formatAmount(amount, opportunity.currency as Currency);

  const run = (kind: "acted" | "dismissed" | "snoozed") => {
    action.mutate(
      { key: opportunity.key, action: kind, snoozeDays: 30 },
      {
        onSuccess: () => {
          toast({
            title: kind === "acted" ? "Marked as done" : kind === "snoozed" ? "Snoozed for 30 days" : "Recommendation dismissed",
            description: kind === "acted"
              ? "Subveris will confirm the saving once your subscription reflects it."
              : kind === "snoozed"
                ? "It will come back if it still applies."
                : "You can restore it from the Dismissed tab.",
          });
        },
        onError: (error: unknown) => {
          toast({ title: "Could not save that", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
        },
      },
    );
  };

  // Provider page or Subveris guide when known; otherwise the subscription list, where it can be edited.
  const nextStepUrl = opportunity.action.guidePath
    || (isSafeExternalUrl(opportunity.action.url) ? opportunity.action.url : null)
    || "/subscriptions";
  const isExternal = /^https:/.test(nextStepUrl);

  return (
    <article
      className={cn(
        "rounded-2xl border bg-card p-4 shadow-sm transition",
        opportunity.countsTowardTotal ? "border-emerald-200 dark:border-border" : "border-border",
      )}
      data-testid={`opportunity-${opportunity.key}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-emerald-600/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-200">
              {opportunity.typeLabel}
            </span>
            <ConfidenceBadge confidence={opportunity.confidence} />
          </div>
          <h3 className="mt-2 font-semibold leading-snug text-foreground">{opportunity.title}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{opportunity.reason}</p>
          {opportunity.conditional ? (
            <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">{/^only if/i.test(opportunity.conditional) ? opportunity.conditional : `Only if: ${opportunity.conditional}`}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-left sm:text-right">
          <p className="text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{money(opportunity.monthlySavings)}<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
          <p className="text-xs text-muted-foreground">{money(opportunity.annualSavings)} per year</p>
        </div>
      </div>

      {!compact && opportunity.evidence.length > 0 ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowEvidence((value) => !value)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
            aria-expanded={showEvidence}
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition", showEvidence && "rotate-180")} aria-hidden="true" />
            Why Subveris suggests this
          </button>
          {showEvidence ? (
            <ul className="mt-2 space-y-1 rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
              {opportunity.evidence.map((line) => (
                <li key={line} className="flex gap-2"><span aria-hidden="true">•</span>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {!readOnly && !compact ? <PilotAdviceQuestion opportunityKey={opportunity.key} /> : null}

      {!readOnly ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {nextStepUrl ? (
            isExternal ? (
              <Button asChild size="sm" variant="outline">
                <a href={nextStepUrl} target="_blank" rel="noopener noreferrer">
                  {opportunity.action.label}
                  <ExternalLink className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href={nextStepUrl}>{opportunity.action.label}</Link>
              </Button>
            )
          ) : null}
          <Button size="sm" onClick={() => run("acted")} disabled={action.isPending} className="bg-emerald-600 text-white hover:bg-emerald-700">
            <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            I did this
          </Button>
          <Button size="sm" variant="ghost" onClick={() => run("snoozed")} disabled={action.isPending}>
            <Clock className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Later
          </Button>
          <Button size="sm" variant="ghost" onClick={() => run("dismissed")} disabled={action.isPending} className="text-muted-foreground">
            <X className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Not for me
          </Button>
        </div>
      ) : null}
    </article>
  );
}

const VERDICTS: Array<{ id: AdviceVerdict; label: string }> = [
  { id: "right", label: "Yes" },
  { id: "partly", label: "Partly" },
  { id: "wrong", label: "No" },
];
const WILL_ACT: Array<{ id: WillAct; label: string }> = [
  { id: "yes", label: "Yes" },
  { id: "unsure", label: "Not sure" },
  { id: "no", label: "No" },
];

/** Research pilot only: "Is this advice right?" Nothing shows for people who have not joined. */
function PilotAdviceQuestion({ opportunityKey }: { opportunityKey: string }) {
  const status = useResearchStatus();
  const feedback = useAdviceFeedback();
  const { toast } = useToast();
  if (!status.data?.participant) return null;
  const saved = status.data.adviceFeedback?.[opportunityKey];
  const send = (verdict: AdviceVerdict, willAct: WillAct | null) =>
    feedback.mutate({ key: opportunityKey, verdict, willAct }, {
      onError: () => toast({ title: "Could not save your answer", description: "Please try again.", variant: "destructive" }),
    });
  const choice = (active: boolean) => cn(
    "min-h-[32px] rounded-full border px-3 text-xs font-medium transition disabled:opacity-60",
    active ? "border-sky-600 bg-sky-600 text-white" : "bg-background hover:bg-muted",
  );
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-dashed border-sky-300 bg-sky-50/60 p-3 text-sm dark:border-border dark:bg-muted/40" data-testid={`pilot-question-${opportunityKey}`}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Is this advice right?">
        <span className="mr-1 font-medium">Pilot question: is this advice right?</span>
        {VERDICTS.map((item) => (
          <button key={item.id} type="button" className={choice(saved?.verdict === item.id)} aria-pressed={saved?.verdict === item.id}
            disabled={feedback.isPending} onClick={() => send(item.id, saved?.willAct ?? null)}>
            {item.label}
          </button>
        ))}
      </div>
      {saved ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Will you act on it?">
          <span className="mr-1 font-medium">Will you act on it?</span>
          {WILL_ACT.map((item) => (
            <button key={item.id} type="button" className={choice(saved.willAct === item.id)} aria-pressed={saved.willAct === item.id}
              disabled={feedback.isPending} onClick={() => send(saved.verdict, item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

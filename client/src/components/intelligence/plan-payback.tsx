import { Link } from "wouter";
import { CheckCircle2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { FEATURES } from "@/lib/features";
import { useCurrency } from "@/lib/currency-context";
import { useSubscription } from "@/lib/subscription-context";
import { computePlanPayback } from "@shared/intelligence/plan-value";

/**
 * "Subveris has paid for itself": confirmed savings next to what the user's
 * own plan costs. Shows nothing for free users, people who do not pay for the
 * plan themselves (family members, granted plans) or before anything is saved.
 */
export function PlanPayback({ achievedMonthlyUSD }: { achievedMonthlyUSD: number | undefined }) {
  const { tier, subscriptionStatus } = useSubscription();
  const { formatAmount } = useCurrency();
  const payback = computePlanPayback({
    plan: tier,
    paying: Boolean(subscriptionStatus?.stripeSubscriptionId),
    billingCycle: subscriptionStatus?.billingCycle,
    achievedMonthlyUSD,
  });
  if (!payback) return null;

  const planName = payback.plan === "family" ? "Family" : "Premium";
  const saved = `${formatAmount(payback.achievedMonthlyUSD)}/mo`;
  const cost = `${formatAmount(payback.planMonthlyUSD)}/mo`;

  return (
    <section
      aria-label="Subveris plan value"
      data-testid="plan-payback"
      className={`flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between ${FEATURES.savings.tone.border}`}
    >
      <div className="flex items-start gap-3">
        {payback.paidForItself && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
        <div>
          <p className="text-sm font-semibold text-foreground">
            {payback.paidForItself ? "Subveris has paid for itself" : `${payback.percent}% of the way to paying for itself`}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            You saved <span className="font-medium text-foreground tabular-nums">{saved}</span> with Subveris, and {planName} costs <span className="tabular-nums">{cost}</span>.
          </p>
        </div>
      </div>
      {payback.paidForItself ? (
        <Link href={FEATURES.savings.url} className="text-sm font-semibold text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-300">
          See what you saved
        </Link>
      ) : (
        <Progress value={payback.percent} className="h-2 w-full sm:w-48" aria-label={`${payback.percent}% of the plan cost saved`} />
      )}
    </section>
  );
}

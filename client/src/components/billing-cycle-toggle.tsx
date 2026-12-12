import { Button } from "@/components/ui/button";

export type BillingCycle = "monthly" | "yearly";

export function BillingCycleToggle({
  value,
  onChange,
  className = "",
}: {
  value: BillingCycle;
  onChange: (billingCycle: BillingCycle) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Billing period"
      className={`inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 p-1 ${className}`}
    >
      {(["monthly", "yearly"] as const).map((billingCycle) => (
        <Button
          key={billingCycle}
          type="button"
          size="sm"
          variant={value === billingCycle ? "default" : "ghost"}
          aria-pressed={value === billingCycle}
          onClick={() => onChange(billingCycle)}
          className="rounded-full px-5 capitalize"
        >
          {billingCycle === "yearly" ? (
            <>
              Yearly{" "}
              <span className={value === "yearly" ? "ml-1 text-primary-foreground/85" : "ml-1 text-blue-700 dark:text-blue-400"}>
                Save 17%
              </span>
            </>
          ) : (
            billingCycle
          )}
        </Button>
      ))}
    </div>
  );
}

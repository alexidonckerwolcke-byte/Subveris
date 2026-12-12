import type { ReactNode } from "react";
import { Link } from "wouter";
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CircleSlash, Database, Lock, Minus, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { FEATURES, planIncludes, type FeatureId } from "@/lib/features";
import { useSubscription } from "@/lib/subscription-context";
import type { CoverageStatus, UsageTrend, ScoreGrade, IntelligenceOverview } from "@/lib/intelligence";

export function FeatureIcon({ id, size = "md", className }: { id: FeatureId; size?: "sm" | "md" | "lg"; className?: string }) {
  const feature = FEATURES[id];
  const Icon = feature.icon;
  const box = size === "sm" ? "h-7 w-7 rounded-lg" : size === "lg" ? "h-12 w-12 rounded-2xl" : "h-9 w-9 rounded-xl";
  const icon = size === "sm" ? "h-3.5 w-3.5" : size === "lg" ? "h-6 w-6" : "h-4 w-4";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", box, feature.tone.iconBg, className)} aria-hidden="true">
      <Icon className={icon} />
    </span>
  );
}

/** Page header: the feature's icon, name and the one question it answers. */
export function FeatureHeader({ id, actions, children }: { id: FeatureId; actions?: ReactNode; children?: ReactNode }) {
  const feature = FEATURES[id];
  return (
    <header className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-end md:justify-between">
      <div className="flex items-start gap-4">
        <FeatureIcon id={id} size="lg" />
        <div className="min-w-0">
          <p className={cn("text-xs font-semibold uppercase tracking-[0.2em]", feature.tone.text)}>{feature.name}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground md:text-3xl">{feature.question}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{feature.description}</p>
          {children}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** A link chip to another feature, always in that feature's colours. */
export function FeatureLink({ id, label, className }: { id: FeatureId; label?: string; className?: string }) {
  const feature = FEATURES[id];
  const Icon = feature.icon;
  return (
    <Link
      href={feature.url}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition hover:opacity-80",
        feature.tone.border,
        feature.tone.soft,
        feature.tone.text,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {label ?? feature.name}
      <ArrowRight className="h-3 w-3" aria-hidden="true" />
    </Link>
  );
}

const COVERAGE_STYLE: Record<CoverageStatus, { label: string; className: string }> = {
  measured: { label: "Measured", className: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200" },
  partial: { label: "Partly measured", className: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200" },
  manual: { label: "Logged by you", className: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200" },
  "not-measurable": { label: "App only", className: "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300" },
  "no-data": { label: "No data", className: "border-dashed border-slate-300 bg-transparent text-slate-500 dark:border-slate-600 dark:text-slate-400" },
};

/** Says where a usage number comes from, so missing data is never shown as "not used". */
export function CoverageBadge({ status, title }: { status: CoverageStatus; title?: string }) {
  const style = COVERAGE_STYLE[status];
  return (
    <span title={title} className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold", style.className)}>
      {style.label}
    </span>
  );
}

export function TrendBadge({ trend, pct }: { trend: UsageTrend; pct?: number | null }) {
  if (trend === "unknown") {
    return <span className="text-xs text-muted-foreground">Not enough history</span>;
  }
  const config = {
    rising: { Icon: ArrowUpRight, label: "Rising", className: "text-emerald-700 dark:text-emerald-300" },
    stable: { Icon: Minus, label: "Stable", className: "text-slate-600 dark:text-slate-300" },
    declining: { Icon: ArrowDownRight, label: "Declining", className: "text-amber-700 dark:text-amber-300" },
    stopped: { Icon: CircleSlash, label: "Stopped", className: "text-rose-700 dark:text-rose-300" },
  }[trend];
  const Icon = config.Icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-semibold", config.className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {config.label}
      {typeof pct === "number" && Number.isFinite(pct) && trend !== "stopped" ? <span className="font-normal">({pct > 0 ? "+" : ""}{Math.round(pct)}%)</span> : null}
    </span>
  );
}

export const GRADE_STYLE: Record<ScoreGrade, { stroke: string; text: string; chip: string }> = {
  great: { stroke: "stroke-emerald-500", text: "text-emerald-700 dark:text-emerald-300", chip: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" },
  good: { stroke: "stroke-sky-500", text: "text-sky-700 dark:text-sky-300", chip: "bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200" },
  questionable: { stroke: "stroke-amber-500", text: "text-amber-700 dark:text-amber-300", chip: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200" },
  poor: { stroke: "stroke-rose-500", text: "text-rose-700 dark:text-rose-300", chip: "bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200" },
};

export function ScoreRing({ score, grade, size = 56 }: { score: number | null; grade: ScoreGrade | null; size?: number }) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const value = score === null ? 0 : Math.max(0, Math.min(100, score));
  const style = grade ? GRADE_STYLE[grade] : null;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={score === null ? "No score yet" : `Value score ${score} of 100`}>
      <svg viewBox="0 0 52 52" className="h-full w-full -rotate-90">
        <circle cx="26" cy="26" r={radius} fill="none" strokeWidth="5" className="stroke-muted" />
        {score !== null && (
          <circle
            cx="26"
            cy="26"
            r={radius}
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            className={style?.stroke}
            strokeDasharray={`${(value / 100) * circumference} ${circumference}`}
          />
        )}
      </svg>
      <span className={cn("absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums", style?.text ?? "text-muted-foreground")}>
        {score === null ? "–" : score}
      </span>
    </div>
  );
}

export function ConfidenceBadge({ confidence }: { confidence: "high" | "medium" | "low" }) {
  const label = confidence === "high" ? "High confidence" : confidence === "medium" ? "Medium confidence" : "Worth checking";
  const className = confidence === "high"
    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
    : confidence === "medium"
      ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
      : "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200";
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", className)}>{label}</span>;
}

/** Tells users whether usage numbers are live, stale or missing. */
export function TrackingBanner({ overview, compact = false }: { overview: Pick<IntelligenceOverview, "tracking" | "plan">; compact?: boolean }) {
  const { tracking, plan } = overview;
  if (tracking.status === "active") return null;
  const paid = plan === "premium" || plan === "family";
  const title = tracking.status === "stale" ? "Usage tracking paused" : "Usage is not being measured yet";
  const body = !paid
    ? "Automatic usage tracking with the browser extension is part of Premium. You can still log uses yourself with “Log a use” on the Usage page."
    : tracking.message;
  return (
    <div className={cn("flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100 sm:flex-row sm:items-center sm:justify-between", compact && "p-3")}>
      <div className="flex items-start gap-3">
        <PlugZap className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-sm opacity-90">{body}</p>
        </div>
      </div>
      <Button asChild size="sm" variant="outline" className="shrink-0 border-sky-300 bg-white text-sky-900 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
        <Link href={paid ? "/files" : "/pricing"}>{paid ? "Set up the extension" : "See Premium"}</Link>
      </Button>
    </div>
  );
}

export function SchemaNotice({ show }: { show: boolean | undefined }) {
  if (show !== false) return null;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      <Database className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>Detailed usage history is still being set up on our side. Numbers below use the usage counts recorded so far.</p>
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <AlertTriangle className="h-6 w-6 text-amber-500" aria-hidden="true" />
        <p className="font-semibold">We could not load your subscription intelligence.</p>
        <p className="text-sm text-muted-foreground">Your data is safe. Check your connection and try again.</p>
        <Button variant="outline" onClick={onRetry}>Try again</Button>
      </CardContent>
    </Card>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-24 w-full rounded-2xl" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

export function EmptyState({ id, title, body, action }: { id: FeatureId; title: string; body: string; action?: ReactNode }) {
  return (
    <div className={cn("flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-12 text-center", FEATURES[id].tone.border)}>
      <FeatureIcon id={id} />
      <p className="font-semibold text-foreground">{title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      {action}
    </div>
  );
}

/** The next step on an empty page: open the add-subscription form. */
export function AddSubscriptionAction({ label = "Add a subscription" }: { label?: string }) {
  return (
    <Button asChild>
      <Link href="/subscriptions?onboarding=add">{label}</Link>
    </Button>
  );
}

/** Plan gate that keeps the feature's identity, and says exactly what is unlocked. */
export function FeaturePlanGate({ id, children, unlocks }: { id: FeatureId; children: ReactNode; unlocks: string[] }) {
  const { tier, isLoading } = useSubscription();
  const feature = FEATURES[id];
  if (isLoading) return <PageSkeleton />;
  if (planIncludes(tier, feature.plan)) return <>{children}</>;
  const planName = feature.plan === "family" ? "Family" : "Premium";
  return (
    <Card className={cn("overflow-hidden border", feature.tone.border)}>
      <CardContent className={cn("flex flex-col items-center gap-4 px-6 py-12 text-center", feature.tone.soft)}>
        <div className="relative">
          <FeatureIcon id={id} size="lg" />
          <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border bg-background">
            <Lock className="h-3 w-3" aria-hidden="true" />
          </span>
        </div>
        <div>
          <p className="text-lg font-semibold">{feature.name} is part of {planName}</p>
          <p className="mt-1 text-sm text-muted-foreground">{feature.description}</p>
        </div>
        <ul className="grid gap-1 text-left text-sm">
          {unlocks.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", feature.tone.bar)} />
              {item}
            </li>
          ))}
        </ul>
        <Button asChild>
          <Link href="/pricing">See {planName}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

/** Tiny bar chart of active days per month. */
export function MonthBars({ values, max, tone = "bg-sky-500", labels }: { values: number[]; max?: number; tone?: string; labels?: string[] }) {
  const top = Math.max(1, max ?? Math.max(...values, 1));
  return (
    <div className="flex h-8 items-end gap-0.5" aria-hidden="true">
      {values.map((value, index) => (
        <span
          key={index}
          title={labels?.[index] ? `${labels[index]}: ${value}` : String(value)}
          className={cn("w-2 rounded-sm", value > 0 ? tone : "bg-muted")}
          style={{ height: `${Math.max(8, (value / top) * 100)}%` }}
        />
      ))}
    </div>
  );
}

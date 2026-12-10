import type { LucideIcon } from "lucide-react";
import { Activity, Gauge, PiggyBank, Tag, Sparkles, Users, LayoutDashboard, Bell } from "lucide-react";

/**
 * Every intelligence feature has one fixed identity: an icon, a colour and the
 * single question it answers. The same identity is used in the sidebar, page
 * headers, dashboard cards and links, so users recognise a feature instantly.
 */
export type FeatureId = "overview" | "usage" | "savings" | "scores" | "prices" | "assistant" | "family" | "alerts";

export interface FeatureIdentity {
  id: FeatureId;
  name: string;
  url: string;
  question: string;
  description: string;
  icon: LucideIcon;
  plan: "free" | "premium" | "family";
  /** Tailwind classes, written out in full so they survive purging. */
  tone: {
    text: string;
    iconBg: string;
    soft: string;
    border: string;
    bar: string;
    ring: string;
  };
}

export const FEATURES: Record<FeatureId, FeatureIdentity> = {
  overview: {
    id: "overview",
    name: "Dashboard",
    url: "/",
    question: "Where do I stand this month?",
    description: "What you pay, what you use and what to change, on one screen.",
    icon: LayoutDashboard,
    plan: "free",
    tone: {
      text: "text-slate-700 dark:text-slate-200",
      iconBg: "bg-slate-900 text-white dark:bg-white dark:text-slate-900",
      soft: "bg-slate-50 dark:bg-slate-900/60",
      border: "border-slate-200 dark:border-slate-700",
      bar: "bg-slate-700",
      ring: "stroke-slate-700",
    },
  },
  usage: {
    id: "usage",
    name: "Usage",
    url: "/usage",
    question: "Which subscriptions do I actually use?",
    description: "Active days, time and last use per subscription, measured by the browser extension or logged by you.",
    icon: Activity,
    plan: "free",
    tone: {
      text: "text-sky-700 dark:text-sky-300",
      iconBg: "bg-sky-600 text-white",
      soft: "bg-sky-50 dark:bg-sky-950/40",
      border: "border-sky-200 dark:border-sky-900",
      bar: "bg-sky-500",
      ring: "stroke-sky-500",
    },
  },
  savings: {
    id: "savings",
    name: "Savings Engine",
    url: "/savings-engine",
    question: "Where can I save money?",
    description: "Concrete savings with the reason, the amount and the next step. Track what you actually saved.",
    icon: PiggyBank,
    plan: "free",
    tone: {
      text: "text-emerald-700 dark:text-emerald-300",
      iconBg: "bg-emerald-600 text-white",
      soft: "bg-emerald-50 dark:bg-emerald-950/40",
      border: "border-emerald-200 dark:border-emerald-900",
      bar: "bg-emerald-500",
      ring: "stroke-emerald-500",
    },
  },
  scores: {
    id: "scores",
    name: "Value Scores",
    url: "/scores",
    question: "Is each subscription worth its price?",
    description: "A 0–100 score from usage, cost per use, recency, trend and price stability, with every factor shown.",
    icon: Gauge,
    plan: "premium",
    tone: {
      text: "text-violet-700 dark:text-violet-300",
      iconBg: "bg-violet-600 text-white",
      soft: "bg-violet-50 dark:bg-violet-950/40",
      border: "border-violet-200 dark:border-violet-900",
      bar: "bg-violet-500",
      ring: "stroke-violet-500",
    },
  },
  prices: {
    id: "prices",
    name: "Price Watch",
    url: "/price-watch",
    question: "Am I paying too much?",
    description: "Price increases, your price history, cheaper plans and annual billing options.",
    icon: Tag,
    plan: "premium",
    tone: {
      text: "text-amber-700 dark:text-amber-300",
      iconBg: "bg-amber-500 text-white",
      soft: "bg-amber-50 dark:bg-amber-950/40",
      border: "border-amber-200 dark:border-amber-900",
      bar: "bg-amber-500",
      ring: "stroke-amber-500",
    },
  },
  assistant: {
    id: "assistant",
    name: "Assistant",
    url: "/assistant",
    question: "Ask anything about your subscriptions",
    description: "Answers calculated from your own subscriptions, prices and usage, with the numbers behind them.",
    icon: Sparkles,
    plan: "premium",
    tone: {
      text: "text-indigo-700 dark:text-indigo-300",
      iconBg: "bg-indigo-600 text-white",
      soft: "bg-indigo-50 dark:bg-indigo-950/40",
      border: "border-indigo-200 dark:border-indigo-900",
      bar: "bg-indigo-500",
      ring: "stroke-indigo-500",
    },
  },
  family: {
    id: "family",
    name: "Family Insights",
    url: "/family-insights",
    question: "What does our household pay and use?",
    description: "Family spend per member, duplicate subscriptions, unused services and family-plan savings.",
    icon: Users,
    plan: "family",
    tone: {
      text: "text-rose-700 dark:text-rose-300",
      iconBg: "bg-rose-600 text-white",
      soft: "bg-rose-50 dark:bg-rose-950/40",
      border: "border-rose-200 dark:border-rose-900",
      bar: "bg-rose-500",
      ring: "stroke-rose-500",
    },
  },
  alerts: {
    id: "alerts",
    name: "Smart Alerts",
    url: "/settings#smart-alerts",
    question: "What needs my attention?",
    description: "Price increases, unused subscriptions, usage drops, renewals and savings — only when it matters.",
    icon: Bell,
    plan: "premium",
    tone: {
      text: "text-orange-700 dark:text-orange-300",
      iconBg: "bg-orange-500 text-white",
      soft: "bg-orange-50 dark:bg-orange-950/40",
      border: "border-orange-200 dark:border-orange-900",
      bar: "bg-orange-500",
      ring: "stroke-orange-500",
    },
  },
};

export function planIncludes(tier: string | undefined, required: FeatureIdentity["plan"]): boolean {
  if (required === "free") return true;
  if (required === "premium") return tier === "premium" || tier === "family";
  return tier === "family";
}

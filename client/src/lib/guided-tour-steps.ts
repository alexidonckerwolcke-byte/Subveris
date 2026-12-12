import type { SubscriptionTier } from "@/lib/subscription-context";
import type { IntelligenceOverview, SubscriptionIntelligence } from "@/lib/intelligence";
import { explainSubscriptionsWithoutSuggestion } from "@/lib/no-suggestion";
import type { TourEvent } from "@/lib/tour-events";

/**
 * One step of the guided tour. The tour opens `route`, highlights the first
 * element that matches one of `targets`, and shows the text next to it.
 * Steps with `waitFor` ask the user to do something on the page; they are
 * marked done when that event arrives.
 */
export interface TourStep {
  id: string;
  route: string;
  targets: string[];
  title: string;
  body: string;
  /** What to do now, shown as an instruction under the body. */
  instruction?: string;
  waitFor?: TourEvent["type"];
  /** Shown once the user has done the action. */
  doneText?: string;
  /** Set when the user's plan does not include this page: the step shows the lock and the plan that unlocks it. */
  locked?: "premium" | "family";
}

export type Money = (amount: number, currency: string) => string;

const PERIOD: Record<string, string> = {
  weekly: "week",
  monthly: "month",
  quarterly: "quarter",
  yearly: "year",
  annually: "year",
};

const attr = (name: string, value: string) => `[${name}="${value.replace(/["\\]/g, "\\$&")}"]`;

export function formatTourDate(dateKey: string | null): string | null {
  if (!dateKey) return null;
  const date = new Date(`${dateKey.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export const ADD_STEP: TourStep = {
  id: "add",
  route: "/subscriptions?onboarding=add",
  targets: [],
  title: "Add your first subscription",
  body: "Start with one subscription you pay for. The rest of the tour uses it, so you see your own numbers instead of examples.",
  instruction: "Fill in the form and press Add Subscription. A receipt or the provider account has the price and the next charge date.",
  waitFor: "subscription-added",
};

/**
 * Steps after the first subscription exists, in this order. Every plan sees
 * every page: pages the plan does not include are shown locked, with the
 * plan that unlocks them.
 */
export function tourStepIds(_tier?: SubscriptionTier): string[] {
  return ["subscription", "calendar", "usage", "extension", "savings", "savings-focus", "score", "price", "assistant", "family", "finish"];
}

/** The plan a step's page needs, for steps not on every plan. */
const STEP_PLAN: Record<string, "premium" | "family"> = {
  extension: "premium",
  score: "premium",
  price: "premium",
  assistant: "premium",
  family: "family",
};

function planIncludes(tier: SubscriptionTier, needed: "premium" | "family") {
  return needed === "premium" ? tier === "premium" || tier === "family" : tier === "family";
}

/**
 * The subscription the tour talks about when the user already had some:
 * one with a savings suggestion first, otherwise the most expensive one.
 */
export function pickTourSubscription(overview: Pick<IntelligenceOverview, "subscriptions" | "savings">): string | null {
  const ids = new Set(overview.subscriptions.map((item) => item.subscription.id));
  const withSuggestion = overview.savings.opportunities.find((opportunity) => ids.has(opportunity.primarySubscriptionId));
  if (withSuggestion) return withSuggestion.primarySubscriptionId;
  const sorted = [...overview.subscriptions].sort((a, b) => b.subscription.monthlyCostUSD - a.subscription.monthlyCostUSD);
  return sorted[0]?.subscription.id ?? null;
}

interface BuildInput {
  tier: SubscriptionTier;
  overview: Pick<IntelligenceOverview, "subscriptions" | "savings" | "plan" | "today">;
  focus: SubscriptionIntelligence;
  money: Money;
}

export function buildTourSteps({ tier, overview, focus, money }: BuildInput): TourStep[] {
  const paid = tier !== "free";
  const { subscription, score, price } = focus;
  const id = subscription.id;
  const name = subscription.name;
  const period = PERIOD[subscription.frequency] ?? subscription.frequency;
  const nextCharge = formatTourDate(subscription.nextRenewal);
  const potential = overview.savings.totals.potentialMonthlyUSD;

  const opportunity = overview.savings.opportunities.find(
    (item) => item.primarySubscriptionId === id || item.subscriptionIds?.includes(id),
  );
  const noSuggestion = opportunity
    ? null
    : explainSubscriptionsWithoutSuggestion(overview, money).find((item) => item.subscriptionId === id) ?? null;

  const byId: Record<string, TourStep> = {
    subscription: {
      id: "subscription",
      route: "/subscriptions",
      targets: [attr("data-testid", `subscription-card-${id}`)],
      title: `${name} is on your list`,
      body: [
        `You pay ${money(subscription.amount, subscription.currency)} per ${period}`
          + (subscription.frequency === "monthly" ? "." : `, which is ${money(subscription.monthlyCost, subscription.currency)} a month.`),
        nextCharge ? `The next charge is on ${nextCharge}.` : "",
      ].filter(Boolean).join(" "),
      instruction: "The menu on the card lets you edit it, see its price history or find how to cancel. Subveris never cancels anything for you.",
    },
    calendar: {
      id: "calendar",
      route: "/calendar",
      targets: ['[data-tour="calendar"]'],
      title: "Every charge, by date",
      body: nextCharge
        ? `${name} renews on ${nextCharge}. The calendar puts every upcoming charge on its date, so none of them surprises you.`
        : "The calendar puts every upcoming charge on its date, so none of them surprises you.",
    },
    usage: {
      id: "usage",
      route: "/usage",
      targets: [attr("data-testid", `usage-row-${id}`)],
      title: `How often do you use ${name}?`,
      body: paid
        ? "Subveris counts active days: days you really used a service. The browser extension measures websites by itself; for apps on your phone or TV, you log a use. It waits for 14 days of usage before it calls anything unused."
        : "Subveris counts active days: days you really used a service. On the Free plan you log them yourself, with one tap on a day you use it. It waits for 14 days of usage before it calls anything unused.",
      instruction: `Try it: if you used ${name} today, press Log a use on the highlighted row.`,
      waitFor: "usage-logged",
      doneText: `Logged: today counts as an active day for ${name}.`,
    },
    extension: {
      id: "extension",
      route: "/files",
      targets: ['[data-tour="extension-stores"]'],
      title: "Let the extension measure websites",
      body: "Install the extension for your browser and sign in with this account. It measures active use on the websites of your subscriptions only, so you don't have to log those.",
      instruction: "You can do this later: it stays under Browser extension in the menu.",
    },
    savings: {
      id: "savings",
      route: "/savings-engine",
      targets: ['[data-tour="savings-totals"]'],
      title: "What you could save",
      body: potential > 0
        ? `Right now Subveris sees ${money(potential, "USD")} a month you could save, ${money(potential * 12, "USD")} a year. Each subscription counts once, at its biggest saving.`
        : "Nothing to save yet. Suggestions show up here when Subveris finds an unused service, an overlap, a cheaper plan or cheaper yearly billing.",
    },
    "savings-focus": opportunity
      ? {
        id: "savings-focus",
        route: "/savings-engine",
        targets: [attr("data-testid", `opportunity-${opportunity.key}`), '[data-tour="savings-tabs"]'],
        title: `A suggestion for ${name}`,
        body: `This one is worth ${money(opportunity.monthlySavings, opportunity.currency)} a month. Open “Why Subveris suggests this” on the card to see the numbers behind it.`,
        instruction: "Make the change with the provider, then press I did this. The suggestion moves to In progress, and to Saved once your list shows the change.",
      }
      : {
        id: "savings-focus",
        route: "/savings-engine",
        targets: [attr("data-tour", `no-suggestion-${id}`), '[data-tour="savings-tabs"]'],
        title: noSuggestion?.kind === "fine" ? `${name} looks like good value` : `No suggestion for ${name} yet`,
        body: noSuggestion?.reason ?? `Subveris has nothing to change for ${name} right now.`,
        instruction: "When a suggestion appears, it starts under To do. After you act it moves to In progress, then to Saved. Later / dismissed holds what you put aside.",
      },
    score: {
      id: "score",
      route: "/scores",
      targets: [attr("data-testid", `score-${id}`), attr("data-tour", `score-${id}`), '[data-tour="score-summary"]'],
      title: score.status === "scored" && score.score !== null ? `${name} scores ${score.score} out of 100` : `${name} has no score yet`,
      body: score.status === "scored"
        ? `${score.gradeLabel}. ${score.summary}`
        : score.missingDataReason ?? "A score needs some usage first.",
      instruction: "Value Scores tell you whether each subscription is worth its price. Every factor behind a score is listed with its weight.",
    },
    price: {
      id: "price",
      route: "/price-watch",
      targets: [attr("data-testid", `price-${id}`)],
      title: `Watching the price of ${name}`,
      body: price.lastIncrease
        ? "Price Watch found a price increase for this subscription. The card shows when it happened and what it adds per year."
        : `Subveris saved ${money(price.currentAmount, price.currency)} as your price. When you update it after a price change, Price Watch shows the increase and what it adds per year.`,
    },
    assistant: {
      id: "assistant",
      route: "/assistant",
      targets: ['[data-tour="assistant-questions"]', '[data-tour="assistant-turns"]'],
      title: "Ask in your own words",
      body: "The Assistant answers questions about your own subscriptions, with your numbers.",
      instruction: "Try it: press one of the highlighted questions.",
      waitFor: "assistant-asked",
      doneText: "That answer comes from your own data. Ask anything else in the box below whenever you like.",
    },
    family: {
      id: "family",
      route: "/family-sharing",
      targets: [],
      title: "Your household",
      body: "Create a family group and invite the people you live with. Each member decides which subscriptions the family can see. Family Insights then shows spend per member and subscriptions you pay for twice.",
    },
    finish: {
      id: "finish",
      route: "/",
      targets: ['[data-testid="getting-started"]', '[data-tour="kpis"]'],
      title: "That's the whole loop",
      body: `Add what you pay, track what you use, act on what to change. Add your other subscriptions next: the Get started list shows what is left. Suggestions get sharper as Subveris learns how you use ${name}.`,
      instruction: "You can replay this tour from Settings.",
    },
  };

  const monthly = money(subscription.monthlyCost, subscription.currency);
  const lockedText: Record<string, { title: string; body: string }> = {
    extension: {
      title: "The browser extension is part of Premium",
      body: `With Premium, the extension measures how often you use ${name} on its website by itself, so you don't have to log every day.`,
    },
    score: {
      title: "Value Scores are part of Premium",
      body: `With Premium, ${name} gets a score from 0 to 100 that tells you whether it is worth ${monthly} a month, with every factor behind the score.`,
    },
    price: {
      title: "Price Watch is part of Premium",
      body: `With Premium, Price Watch follows the price of ${name}, tells you when it goes up and shows what the increase costs you per year.`,
    },
    assistant: {
      title: "The Assistant is part of Premium",
      body: "With Premium, you ask questions like “What can I cancel?” in your own words and get answers calculated from your own subscriptions.",
    },
    family: {
      title: "Family Sharing is part of the Family plan",
      body: "With the Family plan, you invite the people you live with, choose which subscriptions you share and find the ones your household pays for twice.",
    },
  };

  return tourStepIds(tier).map((stepId) => {
    const needed = STEP_PLAN[stepId];
    if (!needed || planIncludes(tier, needed)) return byId[stepId];
    const planName = needed === "family" ? "Family" : "Premium";
    return {
      id: stepId,
      route: byId[stepId].route,
      targets: ['[data-tour="plan-gate"]'],
      title: lockedText[stepId].title,
      body: lockedText[stepId].body,
      instruction: `Upgrade to ${planName} to unlock it: the button on the highlighted card shows the plans. Or press Next to continue the tour.`,
      locked: needed,
    };
  });
}

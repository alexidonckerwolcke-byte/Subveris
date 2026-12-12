import { formatMoney, fromUSD, round2, toUSD } from "./money.ts";
import type { PortfolioIntelligence, SubscriptionIntelligence } from "./portfolio.ts";
import { canJudgeLowUse, MIN_TRACKING_DAYS } from "./usage.ts";

/** "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "2026-12-13" -> "Dec 13" (date-only keys are read as calendar dates, not shifted by time zone). */
function readableDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

/**
 * Subscription assistant. Every answer is computed from the user's own data
 * (usage, prices, savings engine) so it is specific, explainable and free.
 * Only questions that match no intent are sent to the LLM by the API.
 */

export type AssistantIntent =
  | "least-used"
  | "most-used"
  | "savings"
  | "price-increases"
  | "cost-vs-usage"
  | "reconsider"
  | "spending-summary"
  | "unusual-changes"
  | "compare-months"
  | "renewals"
  | "subscription-detail"
  | "unknown";

export interface AssistantAnswer {
  intent: AssistantIntent;
  question: string;
  answer: string;
  highlights: Array<{ label: string; value: string }>;
  table: { columns: string[]; rows: string[][] } | null;
  subscriptionIds: string[];
  dataNotes: string[];
  followUps: string[];
  source: "subveris-data" | "ai";
}

export const SUGGESTED_QUESTIONS = [
  "Which subscriptions do I use the least?",
  "How much could I save this month?",
  "Which subscriptions have increased in price?",
  "What are my most expensive subscriptions relative to usage?",
  "Which subscriptions should I reconsider?",
  "How much do I spend on subscriptions?",
  "What changed in my spending recently?",
  "How does my usage compare to last month?",
  "What renews in the next 30 days?",
];

const INTENT_PATTERNS: Array<{ intent: AssistantIntent; patterns: RegExp[] }> = [
  { intent: "price-increases", patterns: [/price/, /increas/, /more expensive/, /raised/, /went up/, /hike/] },
  { intent: "cost-vs-usage", patterns: [/relative to (my )?usage/, /cost per (use|day|minute)/, /expensive.*(usage|use)/, /per use/, /value for money/] },
  { intent: "least-used", patterns: [/least/, /barely/, /rarely/, /hardly/, /don'?t use/, /not using/, /unused/] },
  { intent: "most-used", patterns: [/most used/, /use the most/, /favou?rite/, /use most/] },
  { intent: "savings", patterns: [/sav(e|ing)/, /cut (back|costs?)/, /reduce/, /lower my/] },
  { intent: "reconsider", patterns: [/reconsider/, /should i (cancel|keep|drop)/, /worth (it|keeping)/, /cancel/, /drop/, /get rid/] },
  { intent: "unusual-changes", patterns: [/unusual/, /change[ds]?/, /spike/, /jump/, /recent(ly)?/, /new subscription/] },
  { intent: "compare-months", patterns: [/compar/, /last month/, /previous month/, /month over month/, /vs\.? (last|previous)/, /trend/] },
  { intent: "renewals", patterns: [/renew/, /upcoming/, /due/, /next (charge|payment|bill)/, /billed (soon|next)/] },
  { intent: "spending-summary", patterns: [/spend/, /how much (do|am) i (pay|spend)/, /total/, /summar/, /overview/, /cost me/] },
];

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

export function detectIntent(question: string, subscriptionNames: string[] = []): { intent: AssistantIntent; matchedName: string | null } {
  const q = normalize(question);
  const matchedName = subscriptionNames
    .filter((name) => name.trim().length >= 3)
    .sort((a, b) => b.length - a.length)
    .find((name) => q.includes(normalize(name))) ?? null;

  for (const { intent, patterns } of INTENT_PATTERNS) {
    if (patterns.some((pattern) => pattern.test(q))) {
      // "Is Netflix worth it?" is about one subscription.
      if (matchedName && (intent === "reconsider" || intent === "cost-vs-usage" || intent === "least-used")) {
        return { intent: "subscription-detail", matchedName };
      }
      return { intent, matchedName };
    }
  }
  if (matchedName) return { intent: "subscription-detail", matchedName };
  return { intent: "unknown", matchedName: null };
}

function hasEvidence(item: SubscriptionIntelligence): boolean {
  return item.usage.coverage.status === "measured" || item.usage.coverage.status === "manual";
}

function usageText(item: SubscriptionIntelligence): string {
  if (!hasEvidence(item)) return item.usage.coverage.label;
  return `${item.usage.activeDays30} active day${item.usage.activeDays30 === 1 ? "" : "s"}`;
}

function lastUsedText(item: SubscriptionIntelligence): string {
  if (item.usage.daysSinceLastUse === null) return "never recorded";
  if (item.usage.daysSinceLastUse === 0) return "today";
  if (item.usage.daysSinceLastUse === 1) return "yesterday";
  return `${item.usage.daysSinceLastUse} days ago`;
}

function coverageNotes(portfolio: PortfolioIntelligence): string[] {
  const notes: string[] = [];
  const missing = portfolio.subscriptions.filter((item) => !hasEvidence(item));
  if (missing.length > 0) {
    notes.push(`${missing.length} of ${portfolio.subscriptions.length} subscriptions have no reliable usage data (${missing.map((item) => item.subscription.name).slice(0, 4).join(", ")}${missing.length > 4 ? ", …" : ""}). They are left out of usage-based conclusions.`);
  }
  const recent = portfolio.subscriptions.filter((item) => hasEvidence(item) && !canJudgeLowUse(item.usage));
  if (recent.length > 0) {
    notes.push(`Usage of ${joinNames(recent.map((item) => item.subscription.name).slice(0, 4))} has been recorded for less than ${MIN_TRACKING_DAYS} days, so ${recent.length === 1 ? "it isn't" : "they aren't"} called unused or little used yet.`);
  }
  if (portfolio.tracking.status !== "active") notes.push(portfolio.tracking.message);
  return notes;
}

export function answerQuestion(
  question: string,
  portfolio: PortfolioIntelligence,
  displayCurrency = "USD",
): AssistantAnswer {
  const subs = portfolio.subscriptions;
  const usd = (amount: number) => formatMoney(round2(fromUSD(amount, displayCurrency)), displayCurrency);
  const own = (item: SubscriptionIntelligence, amount: number) => formatMoney(amount, item.subscription.currency);
  const { intent, matchedName } = detectIntent(question, subs.map((item) => item.subscription.name));
  const base: AssistantAnswer = {
    intent, question, answer: "", highlights: [], table: null, subscriptionIds: [], dataNotes: [], followUps: [], source: "subveris-data",
  };

  if (subs.length === 0) {
    return {
      ...base,
      answer: "You don't have any active subscriptions in Subveris yet. Add your subscriptions (or approve detected ones) and I can analyse them.",
      followUps: [],
    };
  }

  switch (intent) {
    case "least-used": {
      const measured = subs.filter(hasEvidence).sort((a, b) => a.usage.activeDays30 - b.usage.activeDays30 || b.subscription.monthlyCostUSD - a.subscription.monthlyCostUSD);
      if (measured.length === 0) {
        return { ...base, answer: "I can't tell yet: none of your subscriptions has reliable usage data. Install the browser extension or log uses manually, and I'll be able to answer this.", dataNotes: coverageNotes(portfolio), followUps: ["How much do I spend on subscriptions?"] };
      }
      const least = measured.slice(0, 5);
      const unused = measured.filter((item) => item.usage.activeDays30 === 0);
      return {
        ...base,
        answer: unused.length > 0
          ? `You didn't use ${joinNames(unused.map((item) => item.subscription.name))} at all in the last 30 days. ${unused.length === 1 ? "It costs" : "Together they cost"} ${usd(unused.reduce((sum, item) => sum + item.subscription.monthlyCostUSD, 0))} a month.`
          : `Your least-used subscription is ${least[0].subscription.name}, with ${least[0].usage.activeDays30} active day${least[0].usage.activeDays30 === 1 ? "" : "s"} in the last 30 days.`,
        table: {
          columns: ["Subscription", "Active days (30d)", "Last used", "Monthly cost"],
          rows: least.map((item) => [item.subscription.name, String(item.usage.activeDays30), lastUsedText(item), own(item, item.subscription.monthlyCost)]),
        },
        subscriptionIds: least.map((item) => item.subscription.id),
        dataNotes: coverageNotes(portfolio),
        followUps: ["How much could I save this month?", "Which subscriptions should I reconsider?"],
      };
    }

    case "most-used": {
      const measured = subs.filter(hasEvidence).sort((a, b) => b.usage.activeDays30 - a.usage.activeDays30).slice(0, 5);
      if (measured.length === 0) return { ...base, answer: "No usage data yet, so I can't rank your subscriptions by use.", dataNotes: coverageNotes(portfolio) };
      return {
        ...base,
        answer: `You use ${measured[0].subscription.name} the most: ${measured[0].usage.activeDays30} of the last 30 days.`,
        table: { columns: ["Subscription", "Active days (30d)", "Cost per active day"], rows: measured.map((item) => [item.subscription.name, String(item.usage.activeDays30), item.usage.costPerActiveDay === null ? "—" : own(item, item.usage.costPerActiveDay)]) },
        subscriptionIds: measured.map((item) => item.subscription.id),
        dataNotes: coverageNotes(portfolio),
        followUps: ["Which subscriptions do I use the least?"],
      };
    }

    case "savings": {
      const { totals, opportunities } = portfolio.savings;
      const top = opportunities.filter((item) => item.countsTowardTotal).slice(0, 5);
      if (top.length === 0) {
        return {
          ...base,
          answer: totals.reviewMonthlyUSD > 0
            ? `No confirmed savings right now, but ${usd(totals.reviewMonthlyUSD)}/month is worth a look in the Savings Engine (lower-confidence suggestions, not counted as savings).`
            : "I found no clear savings right now. Your subscriptions look well used for what they cost, based on the data available.",
          highlights: totals.achievedMonthlyUSD > 0 ? [{ label: "Already saved", value: `${usd(totals.achievedMonthlyUSD)}/mo` }] : [],
          dataNotes: coverageNotes(portfolio),
          followUps: ["Which subscriptions should I reconsider?"],
        };
      }
      return {
        ...base,
        answer: `You could save about ${usd(totals.potentialMonthlyUSD)} a month (${usd(totals.potentialAnnualUSD)} a year). The biggest opportunity: ${top[0].title}. ${top[0].reason}`,
        highlights: [
          { label: "Per month", value: usd(totals.potentialMonthlyUSD) },
          { label: "Per year", value: usd(totals.potentialAnnualUSD) },
          ...(totals.conditionalMonthlyUSD > 0 ? [{ label: "If eligible (e.g. student)", value: `+${usd(totals.conditionalMonthlyUSD)}/mo` }] : []),
        ],
        table: {
          columns: ["Opportunity", "Why", "Saving / month", "Confidence"],
          rows: top.map((item) => [item.title, item.typeLabel, formatMoney(item.monthlySavings, item.currency), item.confidence]),
        },
        subscriptionIds: top.map((item) => item.primarySubscriptionId),
        dataNotes: ["Each subscription counts once in the total, using its biggest saving.", ...coverageNotes(portfolio)],
        followUps: ["Which subscriptions do I use the least?", "Which subscriptions have increased in price?"],
      };
    }

    case "price-increases": {
      const increased = subs
        .filter((item) => item.price.changes.some((change) => change.direction === "increase"))
        .sort((a, b) => (b.price.lastIncrease?.occurredAt ?? "").localeCompare(a.price.lastIncrease?.occurredAt ?? ""));
      if (increased.length === 0) {
        return {
          ...base,
          answer: "None of your subscriptions has gone up in price since Subveris started recording your prices.",
          dataNotes: ["Price history is recorded from the moment a subscription is added or its price is updated in Subveris."],
          followUps: ["How much do I spend on subscriptions?", "What renews in the next 30 days?"],
        };
      }
      const yearly = increased.reduce((sum, item) => {
        const change = item.price.lastIncrease;
        return change ? sum + toUSD((change.newMonthly - change.oldMonthly) * 12, change.currency) : sum;
      }, 0);
      return {
        ...base,
        answer: `${increased.length} subscription${increased.length === 1 ? " has" : "s have"} increased in price: ${joinNames(increased.map((item) => item.subscription.name))}. ${increased.length === 1 ? "That adds" : "Together that adds"} about ${usd(yearly)} a year.`,
        table: {
          columns: ["Subscription", "Old price", "New price", "Change", "Date"],
          rows: increased.map((item) => {
            const change = item.price.lastIncrease!;
            return [item.subscription.name, own(item, change.oldAmount), own(item, change.newAmount), `+${change.changePct}%`, change.occurredAt.slice(0, 10)];
          }),
        },
        subscriptionIds: increased.map((item) => item.subscription.id),
        followUps: ["How much could I save this month?"],
      };
    }

    case "cost-vs-usage": {
      // Cost per use from a few days of data says little (one logged day = the full monthly price).
      const measured = subs.filter((item) => canJudgeLowUse(item.usage));
      if (measured.length === 0) {
        return {
          ...base,
          answer: subs.some(hasEvidence)
            ? `It's too early to compare cost with usage: usage has been recorded for less than ${MIN_TRACKING_DAYS} days. Keep logging uses or let the browser extension run, and ask again in a couple of weeks.`
            : "I need usage data to compare cost with usage. None of your subscriptions has it yet.",
          dataNotes: coverageNotes(portfolio),
        };
      }
      const ranked = [...measured].sort((a, b) => {
        const av = a.usage.activeDays30 === 0 ? Number.POSITIVE_INFINITY : (a.usage.costPerActiveDayUSD ?? 0);
        const bv = b.usage.activeDays30 === 0 ? Number.POSITIVE_INFINITY : (b.usage.costPerActiveDayUSD ?? 0);
        if (av === bv) return b.subscription.monthlyCostUSD - a.subscription.monthlyCostUSD;
        return bv - av;
      }).slice(0, 5);
      const worst = ranked[0];
      return {
        ...base,
        answer: worst.usage.activeDays30 === 0
          ? `${worst.subscription.name} is the most expensive relative to usage: you pay ${own(worst, worst.subscription.monthlyCost)} a month and didn't use it in the last 30 days.`
          : `${worst.subscription.name} is the most expensive relative to usage at ${own(worst, worst.usage.costPerActiveDay ?? 0)} per day you use it.`,
        table: {
          columns: ["Subscription", "Monthly cost", "Active days (30d)", "Cost per active day"],
          rows: ranked.map((item) => [item.subscription.name, own(item, item.subscription.monthlyCost), String(item.usage.activeDays30), item.usage.activeDays30 === 0 ? "Not used" : own(item, item.usage.costPerActiveDay ?? 0)]),
        },
        subscriptionIds: ranked.map((item) => item.subscription.id),
        dataNotes: coverageNotes(portfolio),
        followUps: ["Which subscriptions should I reconsider?"],
      };
    }

    case "reconsider": {
      const flagged = subs
        .map((item) => {
          const reasons: string[] = [];
          if (item.score.grade === "poor" || item.score.grade === "questionable") reasons.push(`${item.score.gradeLabel} (score ${item.score.score})`);
          // An overlap without enough data to pick one (action "review") doesn't single out this subscription.
          const opportunity = portfolio.savings.opportunities.find((opp) => opp.primarySubscriptionId === item.subscription.id && ["unused", "low-usage", "declining", "finish-cancellation", "overlap", "duplicate"].includes(opp.type) && !(opp.type === "overlap" && opp.action.kind === "review"));
          if (opportunity) reasons.push(opportunity.typeLabel);
          return { item, reasons, opportunity };
        })
        .filter((entry) => entry.reasons.length > 0)
        .sort((a, b) => b.item.subscription.monthlyCostUSD - a.item.subscription.monthlyCostUSD);
      if (flagged.length === 0) {
        const openOverlap = portfolio.savings.opportunities.find((opp) => opp.type === "overlap" && opp.action.kind === "review");
        const overlapNames = openOverlap
          ? subs.filter((item) => openOverlap.subscriptionIds.includes(item.subscription.id)).map((item) => item.subscription.name)
          : [];
        return {
          ...base,
          answer: overlapNames.length > 1
            ? `Nothing stands out yet. ${joinNames(overlapNames)} largely do the same job, but there isn't enough usage data to tell which one you use less. Ask again once Subveris has a couple of weeks of usage.`
            : "Nothing stands out: none of your subscriptions has a poor value score or a strong signal to cancel right now.",
          dataNotes: coverageNotes(portfolio),
          followUps: ["How does my usage compare to last month?"],
        };
      }
      return {
        ...base,
        answer: `I'd reconsider ${flagged.length > 3 ? `${flagged.slice(0, 3).map((entry) => entry.item.subscription.name).join(", ")} and ${flagged.length - 3} more` : joinNames(flagged.map((entry) => entry.item.subscription.name))}. ${flagged[0].opportunity?.reason ?? flagged[0].item.score.summary}`,
        table: {
          columns: ["Subscription", "Why", "Usage (30d)", "Monthly cost"],
          rows: flagged.map(({ item, reasons }) => [item.subscription.name, reasons.join(" · "), usageText(item), own(item, item.subscription.monthlyCost)]),
        },
        subscriptionIds: flagged.map((entry) => entry.item.subscription.id),
        dataNotes: coverageNotes(portfolio),
        followUps: ["How much could I save this month?"],
      };
    }

    case "unusual-changes": {
      const { changes } = portfolio;
      const total = changes.added.length + changes.removed.length + changes.priceChanges.length;
      if (total === 0) {
        return { ...base, answer: `No changes in the last ${changes.windowDays} days: no new subscriptions, cancellations or price changes.`, followUps: ["How much do I spend on subscriptions?"] };
      }
      const rows: string[][] = [
        ...changes.added.map((item) => ["New", item.name, `+${usd(item.monthlyUSD)}/mo`, item.occurredAt.slice(0, 10)]),
        ...changes.removed.map((item) => ["Stopped", item.name, `−${usd(item.monthlyUSD)}/mo`, item.occurredAt.slice(0, 10)]),
        ...changes.priceChanges.map((item) => ["Price change", item.name, `${item.deltaMonthlyUSD >= 0 ? "+" : "−"}${usd(Math.abs(item.deltaMonthlyUSD))}/mo (${item.changePct >= 0 ? "+" : ""}${item.changePct}%)`, item.occurredAt.slice(0, 10)]),
      ];
      const net = changes.netMonthlyChangeUSD;
      return {
        ...base,
        answer: `In the last ${changes.windowDays} days your monthly subscription cost ${net > 0 ? `went up by ${usd(net)}` : net < 0 ? `went down by ${usd(Math.abs(net))}` : "stayed the same"}. ${changes.added.length ? `${changes.added.length} new subscription${changes.added.length === 1 ? "" : "s"}. ` : ""}${changes.priceChanges.filter((item) => item.deltaMonthlyUSD > 0).length ? `${changes.priceChanges.filter((item) => item.deltaMonthlyUSD > 0).length} price increase${changes.priceChanges.filter((item) => item.deltaMonthlyUSD > 0).length === 1 ? "" : "s"}.` : ""}`.trim(),
        highlights: [{ label: "Net monthly change", value: `${net >= 0 ? "+" : "−"}${usd(Math.abs(net))}` }],
        table: { columns: ["Change", "Subscription", "Impact", "Date"], rows },
        followUps: ["Which subscriptions have increased in price?"],
      };
    }

    case "compare-months": {
      const history = portfolio.usageHistory;
      const current = history[history.length - 1];
      const previous = history[history.length - 2];
      const measured = subs.filter((item) => hasEvidence(item) && item.usage.monthOverMonthPct !== null);
      if (!previous || subs.filter(hasEvidence).length === 0) {
        return { ...base, answer: "Not enough usage history yet to compare months.", dataNotes: coverageNotes(portfolio) };
      }
      const movers = measured
        .sort((a, b) => Math.abs(b.usage.monthOverMonthPct ?? 0) - Math.abs(a.usage.monthOverMonthPct ?? 0))
        .slice(0, 5);
      const days = (count: number) => `${count} subscription-day${count === 1 ? "" : "s"}`;
      const services = (count: number) => `${count} service${count === 1 ? "" : "s"}`;
      if (previous.activeDays === 0) {
        // Usually means recording started this month: "0 last month" would read as a jump in use.
        return {
          ...base,
          answer: `There is no recorded usage for last month, so there is nothing to compare yet. So far this month you were active on ${days(current.activeDays)} across ${services(current.servicesUsed)}.`,
          dataNotes: coverageNotes(portfolio),
        };
      }
      return {
        ...base,
        answer: `So far this month you were active on ${days(current.activeDays)} across ${services(current.servicesUsed)}, compared with ${days(previous.activeDays)} across ${services(previous.servicesUsed)} last month.${movers[0] ? ` Biggest change: ${movers[0].subscription.name} (${(movers[0].usage.monthOverMonthPct ?? 0) >= 0 ? "+" : ""}${movers[0].usage.monthOverMonthPct}% projected).` : ""}`,
        table: {
          columns: ["Month", "Active subscription-days", "Active hours", "Services used"],
          rows: history.map((point) => [point.month, String(point.activeDays), String(round2(point.activeMinutes / 60)), String(point.servicesUsed)]),
        },
        subscriptionIds: movers.map((item) => item.subscription.id),
        dataNotes: ["This month is still in progress; per-subscription changes are projected to a full month.", ...coverageNotes(portfolio)],
        followUps: ["Which subscriptions do I use the least?"],
      };
    }

    case "renewals": {
      const renewals = portfolio.renewals;
      if (renewals.length === 0) return { ...base, answer: "Nothing renews in the next 30 days." };
      const totalUSD = renewals.reduce((sum, renewal) => sum + toUSD(renewal.amount, renewal.currency), 0);
      return {
        ...base,
        answer: `${renewals.length} subscription${renewals.length === 1 ? " renews" : "s renew"} in the next 30 days, about ${usd(totalUSD)} in total. First up: ${renewals[0].name} on ${readableDate(renewals[0].date)}.`,
        table: {
          columns: ["Subscription", "Date", "In", "Amount"],
          rows: renewals.map((renewal) => [renewal.name, renewal.date, renewal.daysUntil === 0 ? "today" : `${renewal.daysUntil} d`, formatMoney(renewal.amount, renewal.currency)]),
        },
        subscriptionIds: renewals.map((renewal) => renewal.subscriptionId),
        followUps: ["Which subscriptions should I reconsider?"],
      };
    }

    case "subscription-detail": {
      const item = subs.find((entry) => normalize(entry.subscription.name) === normalize(matchedName ?? ""))
        ?? subs.find((entry) => normalize(question).includes(normalize(entry.subscription.name)));
      if (!item) return { ...base, intent: "unknown", answer: "I couldn't find that subscription among your active subscriptions." };
      const opportunity = portfolio.savings.opportunities.find((opp) => opp.subscriptionIds.includes(item.subscription.id));
      const verdict = item.score.status === "scored"
        ? `${item.subscription.name} scores ${item.score.score}/100 (${item.score.gradeLabel}). ${item.score.summary}`
        : `I can't judge ${item.subscription.name} yet: ${item.score.missingDataReason}`;
      return {
        ...base,
        answer: `${verdict}${opportunity ? ` Suggestion: ${opportunity.title} — saves ${formatMoney(opportunity.monthlySavings, opportunity.currency)}/mo.` : ""}`,
        highlights: [
          { label: "Monthly cost", value: own(item, item.subscription.monthlyCost) },
          { label: "Active days (30d)", value: hasEvidence(item) ? String(item.usage.activeDays30) : "Unknown" },
          { label: "Last used", value: lastUsedText(item) },
          { label: "Cost per active day", value: item.usage.costPerActiveDay === null ? "—" : own(item, item.usage.costPerActiveDay) },
        ],
        table: item.score.status === "scored"
          ? { columns: ["Factor", "Score", "Why"], rows: item.score.factors.filter((factor) => factor.available).map((factor) => [factor.label, String(factor.score), factor.explanation]) }
          : null,
        subscriptionIds: [item.subscription.id],
        dataNotes: [item.usage.coverage.message],
        followUps: ["Which subscriptions should I reconsider?"],
      };
    }

    case "spending-summary": {
      const top = [...subs].sort((a, b) => b.subscription.monthlyCostUSD - a.subscription.monthlyCostUSD).slice(0, 3);
      const byCategory = new Map<string, number>();
      for (const item of subs) byCategory.set(item.subscription.category, (byCategory.get(item.subscription.category) ?? 0) + item.subscription.monthlyCostUSD);
      const categories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
      return {
        ...base,
        answer: `You pay ${usd(portfolio.totals.monthlyUSD)} a month (${usd(portfolio.totals.annualUSD)} a year) for ${subs.length} subscriptions. Biggest costs: ${top.map((item) => `${item.subscription.name} (${own(item, item.subscription.monthlyCost)})`).join(", ")}.${portfolio.totals.wastedMonthlyUSD > 0 ? ` ${usd(portfolio.totals.wastedMonthlyUSD)} of that goes to subscriptions you didn't use in the last 30 days.` : ""}`,
        highlights: [
          { label: "Per month", value: usd(portfolio.totals.monthlyUSD) },
          { label: "Per year", value: usd(portfolio.totals.annualUSD) },
          { label: "Unused spend", value: `${usd(portfolio.totals.wastedMonthlyUSD)}/mo` },
        ],
        table: { columns: ["Category", "Per month", "Share"], rows: categories.map(([category, amount]) => [category, usd(amount), `${Math.round((amount / Math.max(portfolio.totals.monthlyUSD, 0.0001)) * 100)}%`]) },
        subscriptionIds: top.map((item) => item.subscription.id),
        followUps: ["How much could I save this month?", "What changed in my spending recently?"],
      };
    }

    default:
      return {
        ...base,
        intent: "unknown",
        answer: "I can answer questions about your usage, spending, prices, renewals and savings. Try one of the suggestions below.",
        followUps: SUGGESTED_QUESTIONS.slice(0, 5),
      };
  }
}

/** Compact, privacy-minimised context for the LLM fallback (no emails, no ids). */
export function buildAssistantContext(portfolio: PortfolioIntelligence) {
  return {
    today: portfolio.today,
    totals: portfolio.totals,
    subscriptions: portfolio.subscriptions.map((item) => ({
      name: item.subscription.name,
      category: item.subscription.category,
      monthlyCost: item.subscription.monthlyCost,
      currency: item.subscription.currency,
      usageData: item.usage.coverage.label,
      activeDaysLast30: hasEvidence(item) ? item.usage.activeDays30 : null,
      lastUsedDaysAgo: item.usage.daysSinceLastUse,
      trend: item.usage.trend,
      score: item.score.score,
      lastPriceIncreasePct: item.price.lastIncrease?.changePct ?? null,
      nextRenewal: item.subscription.nextRenewal,
    })),
    savings: portfolio.savings.opportunities.slice(0, 8).map((opp) => ({ title: opp.title, monthlySavings: opp.monthlySavings, currency: opp.currency, reason: opp.reason })),
  };
}

import { formatMoney } from "./money.ts";
import type { PriceIntelligence } from "./price.ts";
import { canJudgeLowUse, MIN_TRACKING_DAYS, type UsageSummary } from "./usage.ts";
import type { IntelSubscription } from "./types.ts";

/**
 * Subscription Intelligence Score (0-100): a transparent value assessment.
 *
 * Factor                 Weight  Source
 * Usage frequency          35%   active days in the last 30 days vs. what is normal for the category
 * Cost per use             25%   monthly cost / active days (USD-normalised)
 * Recent activity          20%   days since last use
 * Usage trend              10%   last 30 days vs. the 30 days before
 * Price stability          10%   price increases in the last 12 months
 *
 * Factors without data are left out and the remaining weights are re-normalised.
 * Without usage evidence no score is produced: we never guess.
 */

export const SCORE_WEIGHTS = {
  usageFrequency: 0.35,
  costPerUse: 0.25,
  recency: 0.2,
  trend: 0.1,
  priceStability: 0.1,
} as const;

export type ScoreFactorId = keyof typeof SCORE_WEIGHTS;

export interface ScoreFactor {
  id: ScoreFactorId;
  label: string;
  weight: number;
  score: number | null;
  available: boolean;
  explanation: string;
}

export type ScoreGrade = "great" | "good" | "questionable" | "poor";

export interface IntelligenceScore {
  subscriptionId: string;
  status: "scored" | "insufficient-data";
  score: number | null;
  grade: ScoreGrade | null;
  gradeLabel: string;
  summary: string;
  factors: ScoreFactor[];
  missingDataReason: string | null;
}

/** Typical active days per 30 days for good value in each category. */
const EXPECTED_ACTIVE_DAYS: Record<string, number> = {
  streaming: 8,
  software: 10,
  productivity: 10,
  fitness: 8,
  news: 10,
  gaming: 6,
  education: 8,
  finance: 4,
  "cloud-storage": 4,
  other: 6,
};

export const GRADE_LABELS: Record<ScoreGrade, string> = {
  great: "Great value",
  good: "Good value",
  questionable: "Questionable value",
  poor: "Poor value",
};

/**
 * 0-100 value of one active day's cost (USD-equivalent): $1 or less is 100,
 * $10 or more is 0, log scale in between. Shared by the Value Score and the
 * cost-per-use bars on the Usage page so both always agree.
 */
export function costPerUseScore(costPerActiveDayUSD: number): number {
  const cpd = costPerActiveDayUSD;
  const score = cpd <= 1 ? 100 : cpd >= 10 ? 0 : 100 * (1 - Math.log10(cpd));
  return Math.round(Math.max(0, Math.min(100, score)));
}

export function gradeForScore(score: number): ScoreGrade {
  if (score >= 75) return "great";
  if (score >= 55) return "good";
  if (score >= 35) return "questionable";
  return "poor";
}

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function calculateIntelligenceScore(
  sub: IntelSubscription,
  usage: UsageSummary,
  price: PriceIntelligence,
): IntelligenceScore {
  const hasEvidence = usage.coverage.status === "measured" || usage.coverage.status === "manual";
  const expected = EXPECTED_ACTIVE_DAYS[sub.category] ?? EXPECTED_ACTIVE_DAYS.other;

  const factors: ScoreFactor[] = [];

  // 1. Usage frequency
  factors.push(hasEvidence
    ? {
        id: "usageFrequency",
        label: "Usage frequency",
        weight: SCORE_WEIGHTS.usageFrequency,
        score: clamp((usage.activeDays30 / expected) * 100),
        available: true,
        explanation: `Used on ${usage.activeDays30} of the last 30 days. About ${expected} days is typical for good value in ${sub.category.replace("-", " ")}.`,
      }
    : {
        id: "usageFrequency", label: "Usage frequency", weight: SCORE_WEIGHTS.usageFrequency, score: null, available: false,
        explanation: usage.coverage.message,
      });

  // 2. Cost per use: $1 (USD-equivalent) per active day or less is excellent, $10+ is poor (log scale in between).
  if (hasEvidence && usage.costPerActiveDayUSD !== null) {
    factors.push({
      id: "costPerUse", label: "Cost per use", weight: SCORE_WEIGHTS.costPerUse, score: costPerUseScore(usage.costPerActiveDayUSD), available: true,
      explanation: `Costs about ${formatMoney(usage.costPerActiveDay ?? 0, usage.currency)} per day you actually use it.`,
    });
  } else if (hasEvidence && usage.activeDays30 === 0) {
    factors.push({
      id: "costPerUse", label: "Cost per use", weight: SCORE_WEIGHTS.costPerUse, score: 0, available: true,
      explanation: `You pay ${formatMoney(usage.monthlyCost, usage.currency)} a month without a single active day in the last 30 days.`,
    });
  } else {
    factors.push({ id: "costPerUse", label: "Cost per use", weight: SCORE_WEIGHTS.costPerUse, score: null, available: false, explanation: "Needs usage data to divide the cost by." });
  }

  // 3. Recency
  if (hasEvidence && usage.daysSinceLastUse !== null) {
    const days = usage.daysSinceLastUse;
    factors.push({
      id: "recency", label: "Recent activity", weight: SCORE_WEIGHTS.recency,
      score: clamp(days <= 3 ? 100 : 100 - ((days - 3) / 57) * 100), available: true,
      explanation: days === 0 ? "Used today." : `Last used ${days} day${days === 1 ? "" : "s"} ago.`,
    });
  } else if (hasEvidence) {
    factors.push({
      id: "recency", label: "Recent activity", weight: SCORE_WEIGHTS.recency, score: 0, available: true,
      explanation: "No recorded use since tracking started.",
    });
  } else {
    factors.push({ id: "recency", label: "Recent activity", weight: SCORE_WEIGHTS.recency, score: null, available: false, explanation: "No reliable last-use date." });
  }

  // 4. Trend
  const trendScores: Record<string, number> = { rising: 100, stable: 80, declining: 35, stopped: 0 };
  factors.push(usage.trend !== "unknown"
    ? { id: "trend", label: "Usage trend", weight: SCORE_WEIGHTS.trend, score: trendScores[usage.trend], available: true, explanation: usage.trendExplanation }
    : { id: "trend", label: "Usage trend", weight: SCORE_WEIGHTS.trend, score: null, available: false, explanation: usage.trendExplanation });

  // 5. Price stability (always available: the user's own price history)
  const increase = price.increaseLast12MonthsPct;
  factors.push({
    id: "priceStability", label: "Price stability", weight: SCORE_WEIGHTS.priceStability,
    score: increase === null || increase <= 0 ? 100 : clamp(100 - increase * 4),
    available: true,
    explanation: increase && increase > 0
      ? `Price went up ${increase}% in the last 12 months.`
      : price.changes.length > 0
        ? "No price increase in the last 12 months."
        : "No price changes recorded.",
  });

  if (!hasEvidence) {
    return {
      subscriptionId: sub.id,
      status: "insufficient-data",
      score: null,
      grade: null,
      gradeLabel: "Not enough data",
      summary: "We don't score a subscription without real usage data.",
      factors,
      missingDataReason: usage.coverage.message,
    };
  }
  // Real data, but too little of it: a score after one logged day would mostly reflect
  // the days before logging started.
  if (!canJudgeLowUse(usage)) {
    return {
      subscriptionId: sub.id,
      status: "insufficient-data",
      score: null,
      grade: null,
      gradeLabel: "Not enough data yet",
      summary: `Usage has been recorded for ${usage.coverage.daysObserved} day${usage.coverage.daysObserved === 1 ? "" : "s"}. Scores need ${MIN_TRACKING_DAYS} days.`,
      factors,
      missingDataReason: usage.coverage.message,
    };
  }

  const available = factors.filter((factor) => factor.available && factor.score !== null);
  const totalWeight = available.reduce((sum, factor) => sum + factor.weight, 0);
  const score = clamp(available.reduce((sum, factor) => sum + (factor.score as number) * factor.weight, 0) / totalWeight);
  const grade = gradeForScore(score);

  const weakest = [...available].sort((a, b) => (a.score as number) - (b.score as number))[0];
  const strongest = [...available].sort((a, b) => (b.score as number) - (a.score as number))[0];
  const summary = grade === "great" || grade === "good"
    ? `Strongest factor: ${strongest.label.toLowerCase()}. ${strongest.explanation}`
    : `Main concern: ${weakest.label.toLowerCase()}. ${weakest.explanation}`;

  return {
    subscriptionId: sub.id,
    status: "scored",
    score,
    grade,
    gradeLabel: GRADE_LABELS[grade],
    summary,
    factors,
    missingDataReason: null,
  };
}

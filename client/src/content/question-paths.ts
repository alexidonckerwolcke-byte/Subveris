/**
 * Paths of the subscription question guides (client/src/content/question-guides.ts).
 * Kept in a tiny file so the router can register them without loading the content.
 * scripts/generate-sitemap.mjs reads this file too.
 */
export const QUESTION_GUIDE_PATHS = [
  "/eu-digital-fairness-act-subscriptions",
  "/belgium-telecom-price-increase-2027",
  "/black-friday-subscription-renewal",
  "/gift-subscription-auto-renew",
  "/subscription-waste-statistics",
  "/ftc-click-to-cancel-status",
  "/ai-subscription-prices",
  "/streaming-price-increases-2026",
  "/hbo-max-extra-member-uk",
  "/january-subscription-check",
  "/subscription-prices",
  // Dutch (Belgium) versions.
  "/nl/telecom-prijsverhoging-2027",
  "/nl/abonnementsprijzen",
] as const;

export type QuestionGuidePath = (typeof QUESTION_GUIDE_PATHS)[number];

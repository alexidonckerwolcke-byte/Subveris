import { getPlanMonthlyPrice, matchCatalogService } from "./catalog.ts";
import { formatMoney, round2, subscriptionMonthlyCost, toUSD } from "./money.ts";
import { toDailyUsageRow, toIntelSubscription } from "./portfolio.ts";
import { isApprovedSubscription } from "./savings.ts";
import { buildTrackingContext, summarizeUsage } from "./usage.ts";
import type { DailyUsageRow, IntelSubscription } from "./types.ts";

/** Keeps sub-cent precision so converting back to another currency does not drift by a cent. */
const roundPrecise = (value: number) => Math.round(value * 1e6) / 1e6;

export interface FamilyMemberInput {
  userId: string;
  label: string;
  role: "owner" | "member";
}

export interface FamilyPrivacy {
  /** Show which subscriptions this member has (otherwise only their total). */
  shareSubscriptions: boolean;
  /** Show how much this member uses each subscription. */
  shareUsage: boolean;
}

export interface FamilyIntelligence {
  generatedAt: string;
  totals: { monthlyUSD: number; annualUSD: number; subscriptionCount: number; memberCount: number; usedLast30Count: number };
  members: Array<{
    userId: string;
    label: string;
    role: string;
    monthlyUSD: number;
    subscriptionCount: number;
    sharesSubscriptions: boolean;
    sharesUsage: boolean;
    isViewer: boolean;
  }>;
  subscriptions: Array<{
    id: string;
    name: string;
    ownerUserId: string;
    ownerLabel: string;
    monthlyCost: number;
    currency: string;
    monthlyCostUSD: number;
    sharedWith: string[];
    usage: Array<{ label: string; activeDays30: number | null; private: boolean }>;
    usageStatus: "used" | "unused" | "unknown";
  }>;
  duplicates: Array<{
    key: string;
    serviceName: string;
    subscriptionIds: string[];
    members: string[];
    combinedMonthlyUSD: number;
    familyPlan: { name: string; monthlyPrice: number; currency: string; seats: number } | null;
    monthlySavingsUSD: number;
    recommendation: string;
  }>;
  unused: Array<{ subscriptionId: string; name: string; ownerLabel: string; monthlyUSD: number; reason: string }>;
  familyPlanSuggestions: Array<{ key: string; serviceName: string; currentMonthlyUSD: number; planName: string; planMonthlyUSD: number; monthlySavingsUSD: number; reason: string }>;
  savings: { potentialMonthlyUSD: number; potentialAnnualUSD: number };
  hiddenMemberCount: number;
}

export function buildFamilyIntelligence(input: {
  members: FamilyMemberInput[];
  subscriptions: any[];
  shared: Array<{ subscriptionId: string; sharedWithUserId: string | null }>;
  usageRows: any[];
  privacy: Map<string, FamilyPrivacy>;
  viewerUserId: string;
  now: Date;
  timeZone?: string;
}): FamilyIntelligence {
  const timeZone = input.timeZone || "UTC";
  const memberIds = new Set(input.members.map((member) => member.userId));
  const labelOf = (userId: string) => input.members.find((member) => member.userId === userId)?.label ?? "Family member";
  const privacyOf = (userId: string): FamilyPrivacy =>
    userId === input.viewerUserId ? { shareSubscriptions: true, shareUsage: true } : (input.privacy.get(userId) ?? { shareSubscriptions: true, shareUsage: true });

  const subs: IntelSubscription[] = input.subscriptions
    .map(toIntelSubscription)
    .filter((sub) => memberIds.has(sub.userId) && isApprovedSubscription(sub));
  const rows: DailyUsageRow[] = input.usageRows.map(toDailyUsageRow).filter((row) => memberIds.has(row.userId));

  // Each subscription's usage is measured across every family member who uses it.
  const subscriptionsView: FamilyIntelligence["subscriptions"] = [];
  const unused: FamilyIntelligence["unused"] = [];
  let usedLast30Count = 0;

  for (const sub of subs) {
    const ownerPrivacy = privacyOf(sub.userId);
    const subRows = rows.filter((row) => row.subscriptionId === sub.id);
    const tracking = buildTrackingContext(rows.filter((row) => row.userId === sub.userId || subRows.some((subRow) => subRow.userId === row.userId)));
    const familyUsage = summarizeUsage(sub, rows, tracking, input.now, timeZone);
    const hasEvidence = familyUsage.coverage.status === "measured" || familyUsage.coverage.status === "manual";
    const usageStatus: "used" | "unused" | "unknown" = familyUsage.activeDays30 > 0 ? "used" : hasEvidence ? "unused" : "unknown";
    if (usageStatus === "used") usedLast30Count += 1;

    const sharedWith = input.shared
      .filter((share) => share.subscriptionId === sub.id && share.sharedWithUserId)
      .map((share) => labelOf(String(share.sharedWithUserId)));
    const userIds = new Set<string>([sub.userId, ...subRows.map((row) => row.userId)]);
    const usage = [...userIds].map((userId) => {
      const privacy = privacyOf(userId);
      if (!privacy.shareUsage) return { label: labelOf(userId), activeDays30: null, private: true };
      const memberSummary = summarizeUsage(sub, subRows.filter((row) => row.userId === userId), tracking, input.now, timeZone);
      return { label: labelOf(userId), activeDays30: memberSummary.activeDays30, private: false };
    });

    const monthly = subscriptionMonthlyCost(sub);
    if (ownerPrivacy.shareSubscriptions) {
      subscriptionsView.push({
        id: sub.id,
        name: sub.name,
        ownerUserId: sub.userId,
        ownerLabel: labelOf(sub.userId),
        monthlyCost: round2(monthly),
        currency: sub.currency,
        monthlyCostUSD: round2(toUSD(monthly, sub.currency)),
        sharedWith,
        usage,
        usageStatus,
      });
      if (usageStatus === "unused" && sub.status === "active") {
        unused.push({
          subscriptionId: sub.id,
          name: sub.name,
          ownerLabel: labelOf(sub.userId),
          monthlyUSD: round2(toUSD(monthly, sub.currency)),
          reason: `Nobody in the family used it in the last 30 days (${familyUsage.coverage.label.toLowerCase()}).`,
        });
      }
    }
  }

  // Same service paid by several members → duplicate, ideally replaced by one family plan.
  const byService = new Map<string, IntelSubscription[]>();
  for (const sub of subs) {
    if (!privacyOf(sub.userId).shareSubscriptions) continue;
    const service = matchCatalogService(sub.name, sub.websiteDomain);
    const key = service?.id ?? sub.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    byService.set(key, [...(byService.get(key) ?? []), sub]);
  }

  const duplicates: FamilyIntelligence["duplicates"] = [];
  const familyPlanSuggestions: FamilyIntelligence["familyPlanSuggestions"] = [];
  for (const [key, group] of byService) {
    const owners = new Set(group.map((sub) => sub.userId));
    if (group.length < 2 || owners.size < 2) continue;
    const service = matchCatalogService(group[0].name, group[0].websiteDomain);
    // Savings are worked out on unrounded amounts: rounding to cents in USD first and converting
    // back to the user's currency later made e.g. a EUR 11.99 saving show as EUR 12.00.
    const combinedRawUSD = group.reduce((sum, sub) => sum + toUSD(subscriptionMonthlyCost(sub), sub.currency), 0);
    const combinedMonthlyUSD = round2(combinedRawUSD);
    const currency = group[0].currency;
    const familyPlanDef = service?.plans
      ?.filter((plan) => (plan.kind === "family" || plan.kind === "duo") && plan.seats >= owners.size)
      .map((plan) => ({ plan, price: getPlanMonthlyPrice(plan, currency) }))
      .filter((entry): entry is { plan: NonNullable<typeof entry.plan>; price: number } => entry.price !== null)
      .sort((a, b) => a.price - b.price)[0];

    let monthlySavingsUSD: number;
    let recommendation: string;
    let familyPlan: FamilyIntelligence["duplicates"][number]["familyPlan"] = null;
    const names = [...owners].map(labelOf);
    if (familyPlanDef) {
      const planUSD = toUSD(familyPlanDef.price, currency);
      monthlySavingsUSD = roundPrecise(Math.max(0, combinedRawUSD - planUSD));
      familyPlan = { name: familyPlanDef.plan.name, monthlyPrice: round2(familyPlanDef.price), currency, seats: familyPlanDef.plan.seats };
      recommendation = `${names.join(" and ")} each pay for ${service?.name ?? group[0].name}. One ${service?.name ?? ""} ${familyPlanDef.plan.name} plan (~${formatMoney(familyPlanDef.price, currency)}/mo, up to ${familyPlanDef.plan.seats} people, estimated price) covers everyone.`;
      if (monthlySavingsUSD > 0.5) {
        familyPlanSuggestions.push({
          key: `family-plan:${key}`,
          serviceName: service?.name ?? group[0].name,
          currentMonthlyUSD: combinedMonthlyUSD,
          planName: familyPlanDef.plan.name,
          planMonthlyUSD: round2(planUSD),
          monthlySavingsUSD,
          reason: recommendation,
        });
      }
    } else {
      // Without a family plan, the household could at least share one account where allowed.
      // Conservative: keep the most expensive (most complete) plan and drop the others,
      // so nobody loses screens or features they pay for today.
      const mostExpensive = Math.max(...group.map((sub) => toUSD(subscriptionMonthlyCost(sub), sub.currency)));
      monthlySavingsUSD = roundPrecise(combinedRawUSD - mostExpensive);
      recommendation = `${names.join(" and ")} each pay for ${service?.name ?? group[0].name}. Check whether the provider allows sharing one account or offers a household plan.`;
    }

    duplicates.push({
      key: `family-duplicate:${key}`,
      serviceName: service?.name ?? group[0].name,
      subscriptionIds: group.map((sub) => sub.id),
      members: names,
      combinedMonthlyUSD,
      familyPlan,
      monthlySavingsUSD,
      recommendation,
    });
  }

  const memberTotals = input.members.map((member) => {
    const memberSubs = subs.filter((sub) => sub.userId === member.userId);
    const privacy = privacyOf(member.userId);
    return {
      userId: member.userId,
      label: member.label,
      role: member.role,
      monthlyUSD: round2(memberSubs.reduce((sum, sub) => sum + toUSD(subscriptionMonthlyCost(sub), sub.currency), 0)),
      subscriptionCount: memberSubs.length,
      sharesSubscriptions: privacy.shareSubscriptions,
      sharesUsage: privacy.shareUsage,
      isViewer: member.userId === input.viewerUserId,
    };
  });

  const monthlyUSD = round2(memberTotals.reduce((sum, member) => sum + member.monthlyUSD, 0));
  const potentialMonthlyUSD = roundPrecise(
    duplicates.reduce((sum, duplicate) => sum + duplicate.monthlySavingsUSD, 0) +
    unused.filter((item) => !duplicates.some((duplicate) => duplicate.subscriptionIds.includes(item.subscriptionId))).reduce((sum, item) => sum + item.monthlyUSD, 0),
  );

  return {
    generatedAt: input.now.toISOString(),
    totals: { monthlyUSD, annualUSD: round2(monthlyUSD * 12), subscriptionCount: subs.length, memberCount: input.members.length, usedLast30Count },
    members: memberTotals.sort((a, b) => b.monthlyUSD - a.monthlyUSD),
    subscriptions: subscriptionsView.sort((a, b) => b.monthlyCostUSD - a.monthlyCostUSD),
    duplicates: duplicates.sort((a, b) => b.monthlySavingsUSD - a.monthlySavingsUSD),
    unused: unused.sort((a, b) => b.monthlyUSD - a.monthlyUSD),
    familyPlanSuggestions,
    savings: { potentialMonthlyUSD, potentialAnnualUSD: roundPrecise(potentialMonthlyUSD * 12) },
    hiddenMemberCount: memberTotals.filter((member) => !member.sharesSubscriptions).length,
  };
}


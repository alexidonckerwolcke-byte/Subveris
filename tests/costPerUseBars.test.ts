import { describe, expect, it } from "vitest";
import { costPerUseScore } from "../shared/intelligence/score";
import { costPerUseRows } from "../client/src/lib/cost-per-use";

function item(id: string, opts: { days: number; cpd: number | null; status?: string; monthly?: number }) {
  return {
    subscription: { id, name: id, currency: "EUR", monthlyCost: opts.monthly ?? 10, monthlyCostUSD: opts.monthly ?? 10 },
    usage: {
      activeDays30: opts.days,
      costPerActiveDay: opts.cpd,
      costPerActiveDayUSD: opts.cpd,
      coverage: { status: opts.status ?? "manual", message: "" },
    },
  } as any;
}

describe("cost per use bars", () => {
  it("uses the same scale as the Value Score", () => {
    expect(costPerUseScore(0.5)).toBe(100);
    expect(costPerUseScore(1)).toBe(100);
    expect(costPerUseScore(10)).toBe(0);
    expect(costPerUseScore(25)).toBe(0);
    expect(costPerUseScore(Math.sqrt(10))).toBe(50);
  });

  it("rates each subscription and puts the worst value first", () => {
    const rows = costPerUseRows([
      item("cheap", { days: 20, cpd: 0.5 }),
      item("nodata", { days: 0, cpd: null, status: "no-data" }),
      item("pricey", { days: 2, cpd: 9 }),
      item("unused", { days: 0, cpd: null, monthly: 15 }),
      item("middle", { days: 4, cpd: 2.5 }),
    ]);
    expect(rows.map((row) => [row.item.subscription.id, row.rating])).toEqual([
      ["unused", "unused"],
      ["pricey", "poor"],
      ["middle", "good"],
      ["cheap", "great"],
      ["nodata", "unknown"],
    ]);
    expect(rows[0].value).toBe(0);
    expect(rows[4].value).toBeNull();
    expect(rows[2].costPerUse).toBe(2.5);
  });

  it("does not call a subscription unused without usage data", () => {
    const [row] = costPerUseRows([item("tv-app", { days: 0, cpd: null, status: "not-measurable" })]);
    expect(row.rating).toBe("unknown");
  });
});

describe("cost per use from this month's uses", () => {
  it("divides the monthly price by the uses on the subscription card, even while data is still being collected", () => {
    const base = item("netflix", { days: 1, cpd: null, status: "partial", monthly: 13.99 });
    base.subscription.usesThisMonth = 2;
    const [row] = costPerUseRows([base]);
    expect(row.costPerUse).toBeCloseTo(6.995);
    expect(row.uses).toBe(2);
    expect(row.rating).not.toBe("unknown");
  });

  it("falls back to active days when there is no use yet this month", () => {
    const base = item("spotify", { days: 4, cpd: 2.5 });
    base.subscription.usesThisMonth = 0;
    const [row] = costPerUseRows([base]);
    expect(row.costPerUse).toBe(2.5);
    expect(row.uses).toBeNull();
  });
});

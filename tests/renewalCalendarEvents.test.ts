import { describe, expect, it } from "vitest";
import { buildRenewalEvents, nextRenewalKeyFor } from "../client/src/lib/renewal-calendar";

const sub = (overrides: Record<string, unknown> = {}) => ({
  id: "netflix",
  name: "Netflix",
  amount: 13.99,
  currency: "EUR",
  frequency: "monthly",
  status: "active",
  nextBillingDate: "2026-12-20",
  createdAt: "2026-06-01T10:00:00Z",
  ...overrides,
}) as any;

const TODAY = "2026-12-13";
const buildRenewalEventsAt = (subs: any[], from: string, to: string) => buildRenewalEvents(subs, from, to, TODAY);
const dates = (events: { eventDate: string }[]) => events.map((event) => event.eventDate);

describe("renewal calendar events", () => {
  it("shows a monthly subscription in every month, not only on the stored date", () => {
    expect(dates(buildRenewalEventsAt([sub()], "2026-12-01", "2026-12-31"))).toEqual(["2026-12-20"]);
    expect(dates(buildRenewalEventsAt([sub()], "2027-01-01", "2027-01-31"))).toEqual(["2027-01-20"]);
    expect(dates(buildRenewalEventsAt([sub()], "2027-06-01", "2027-06-30"))).toEqual(["2027-06-20"]);
  });

  it("keeps this month's charge visible after the stored date moved to next month", () => {
    // Charged Dec 5, so the server moved the stored date to Jan 5.
    expect(dates(buildRenewalEventsAt([sub({ nextBillingDate: "2027-01-05" })], "2026-12-01", "2026-12-31"))).toEqual(["2026-12-05"]);
  });

  it("treats a future stored date as the next charge, with no charges before it", () => {
    const weekly = sub({ frequency: "weekly", nextBillingDate: "2026-12-29" });
    // Past weeks are shown; Dec 15 and Dec 22 are not, Dec 29 is next.
    expect(dates(buildRenewalEventsAt([weekly], "2026-12-01", "2027-01-05"))).toEqual([
      "2026-12-01",
      "2026-12-08",
      "2026-12-29",
      "2027-01-05",
    ]);
  });

  it("uses one id per charge so the same subscription can appear in several months", () => {
    const events = buildRenewalEventsAt([sub({ frequency: "weekly", nextBillingDate: "2026-12-02" })], "2026-12-01", "2026-12-31");
    expect(events).toHaveLength(5);
    expect(new Set(events.map((event) => event.id)).size).toBe(5);
    expect(events.every((event) => event.subscriptionId === "netflix" && event.amount === 13.99)).toBe(true);
  });

  it("shows nothing before the subscription was added or after a scheduled cancellation", () => {
    expect(buildRenewalEventsAt([sub({ createdAt: "2026-12-10T00:00:00Z", nextBillingDate: "2027-01-05" })], "2026-12-01", "2026-12-31")).toEqual([]);
    const cancelling = sub({ status: "to-cancel", scheduledCancellationDate: "2027-02-20" });
    expect(dates(buildRenewalEventsAt([cancelling], "2027-01-01", "2027-03-31"))).toEqual(["2027-01-20"]);
  });

  it("leaves out deleted, cancelled and pending detected subscriptions", () => {
    expect(buildRenewalEventsAt([
      sub({ status: "canceled" }),
      sub({ id: "b", status: "deleted" }),
      sub({ id: "c", deletedAt: "2026-12-01" }),
      sub({ id: "d", isDetected: true }),
    ], "2026-12-01", "2026-12-31")).toEqual([]);
  });

  it("reads timestamps and month-end dates as stored", () => {
    const monthEnd = sub({ nextBillingDate: "2026-12-31T00:00:00+00:00" });
    expect(dates(buildRenewalEventsAt([monthEnd], "2027-02-01", "2027-02-28"))).toEqual(["2027-02-28"]);
    expect(dates(buildRenewalEventsAt([monthEnd], "2027-03-01", "2027-03-31"))).toEqual(["2027-03-31"]);
    expect(nextRenewalKeyFor(sub({ nextBillingDate: "2026-10-20" }), "2026-12-13")).toBe("2026-12-20");
  });
});

import { describe, expect, it } from "vitest";
import {
  getAdvancedRenewalDateKey,
  listRenewalOccurrenceKeys,
  renewalKeyOnOrAfter,
  renewalOccurrenceKey,
} from "../shared/renewal-date.js";

describe("renewal schedule", () => {
  it("keeps month-end subscriptions on the last day of each month", () => {
    expect(renewalOccurrenceKey("2026-01-31", "monthly", 1)).toBe("2026-02-28");
    expect(renewalOccurrenceKey("2026-01-31", "monthly", 2)).toBe("2026-03-31");
    expect(renewalOccurrenceKey("2026-01-31", "monthly", 3)).toBe("2026-04-30");
    expect(renewalOccurrenceKey("2026-03-31", "monthly", -1)).toBe("2026-02-28");
  });

  it("keeps the 30th on the 30th after a short month when computed from the anchor", () => {
    expect(renewalOccurrenceKey("2026-01-30", "monthly", 1)).toBe("2026-02-28");
    expect(renewalOccurrenceKey("2026-01-30", "monthly", 2)).toBe("2026-03-30");
  });

  it("handles weekly, quarterly, yearly and leap days", () => {
    expect(renewalOccurrenceKey("2026-12-28", "weekly", 1)).toBe("2027-01-04");
    expect(renewalOccurrenceKey("2026-11-30", "quarterly", 1)).toBe("2027-02-28");
    expect(renewalOccurrenceKey("2028-02-29", "yearly", 1)).toBe("2029-02-28");
    expect(renewalOccurrenceKey("2028-02-29", "yearly", 4)).toBe("2032-02-29");
  });

  it("finds the next charge on or after a date, including the same day", () => {
    expect(renewalKeyOnOrAfter("2026-10-05", "monthly", "2026-12-13")).toBe("2027-01-05");
    expect(renewalKeyOnOrAfter("2026-10-13", "monthly", "2026-12-13")).toBe("2026-12-13");
    expect(renewalKeyOnOrAfter("2026-12-20", "monthly", "2026-12-13")).toBe("2026-12-20");
    expect(renewalKeyOnOrAfter("2026-11-01", "weekly", "2026-12-13")).toBe("2026-12-13");
    expect(renewalKeyOnOrAfter("2026-11-02", "weekly", "2026-12-13")).toBe("2026-12-14");
    expect(renewalKeyOnOrAfter("2020-03-15", "yearly", "2026-12-13")).toBe("2027-03-15");
  });

  it("advances only dates that have passed in the account time zone", () => {
    const now = new Date("2026-12-13T10:00:00Z");
    expect(getAdvancedRenewalDateKey("2026-12-13", "monthly", now, "UTC")).toBeNull();
    expect(getAdvancedRenewalDateKey("2026-12-12", "monthly", now, "UTC")).toBe("2027-01-12");
    expect(getAdvancedRenewalDateKey("2026-08-31", "monthly", now, "UTC")).toBe("2026-12-31");
  });

  it("reads stored midnight-UTC timestamps as the stored day in every time zone", () => {
    // 02:00 on Dec 13 in Los Angeles.
    const now = new Date("2026-12-13T10:00:00Z");
    expect(getAdvancedRenewalDateKey("2026-12-13T00:00:00+00:00", "monthly", now, "America/Los_Angeles")).toBeNull();
    expect(getAdvancedRenewalDateKey("2026-12-12T00:00:00+00:00", "monthly", now, "America/Los_Angeles")).toBe("2027-01-12");
    expect(getAdvancedRenewalDateKey("2026-12-13T00:00:00+00:00", "monthly", now, "Pacific/Auckland")).toBeNull();
    expect(getAdvancedRenewalDateKey("2026-02-30T00:00:00+00:00", "monthly", now, "UTC")).toBeNull();
  });

  it("lists every charge in a month window, in both directions from the stored date", () => {
    // Stored date is next month: this month's charge still shows.
    expect(listRenewalOccurrenceKeys("2027-01-05", "monthly", "2026-12-01", "2026-12-31")).toEqual(["2026-12-05"]);
    // Stored date is this month: next months show too.
    expect(listRenewalOccurrenceKeys("2026-12-20", "monthly", "2027-02-01", "2027-02-28")).toEqual(["2027-02-20"]);
    expect(listRenewalOccurrenceKeys("2026-12-20", "monthly", "2026-12-01", "2027-03-31")).toEqual([
      "2026-12-20",
      "2027-01-20",
      "2027-02-20",
      "2027-03-20",
    ]);
    expect(listRenewalOccurrenceKeys("2026-12-02", "weekly", "2026-12-01", "2026-12-31")).toEqual([
      "2026-12-02",
      "2026-12-09",
      "2026-12-16",
      "2026-12-23",
      "2026-12-30",
    ]);
    expect(listRenewalOccurrenceKeys("2027-03-15", "yearly", "2027-01-01", "2027-02-28")).toEqual([]);
  });

  it("hides charges before the subscription was added", () => {
    expect(listRenewalOccurrenceKeys("2027-01-05", "monthly", "2026-11-01", "2026-12-31", "2026-12-10")).toEqual([]);
    expect(listRenewalOccurrenceKeys("2027-01-05", "monthly", "2026-11-01", "2026-12-31", "2026-11-20")).toEqual(["2026-12-05"]);
  });
});

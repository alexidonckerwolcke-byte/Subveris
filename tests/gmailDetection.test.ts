import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs helper without types
import { loadExtensionBackground } from "../scripts/lib/load-extension-background.mjs";

let ext: any;
const recent = { internalDate: String(Date.now() - 2 * 86_400_000) };
beforeAll(async () => {
  ext = await loadExtensionBackground();
});

describe("Gmail receipt detection", () => {
  it("searches a year of likely receipts in several languages instead of the newest 10 emails", () => {
    const url = new URL(ext.buildGmailListUrl());
    expect(url.searchParams.get("maxResults")).toBe("50");
    const q = url.searchParams.get("q")!;
    expect(q).toContain("newer_than:13m");
    for (const word of ["receipt", "subscription", "factuur", "abonnement", "facture", "renouvellement"]) expect(q).toContain(word);
  });

  it("keeps the currency that belongs to the amount", () => {
    expect(ext.extractGmailMoney("Total: €12,99 per maand")).toEqual({ amount: 12.99, currency: "EUR" });
    expect(ext.extractGmailMoney("You paid £8.99")).toEqual({ amount: 8.99, currency: "GBP" });
    expect(ext.extractGmailMoney("Amount: CA$14.99")).toEqual({ amount: 14.99, currency: "CAD" });
    expect(ext.extractGmailMoney("Charged $15.49 today")).toEqual({ amount: 15.49, currency: "USD" });
    expect(ext.extractGmailMoney("Montant : 9,99 EUR")).toEqual({ amount: 9.99, currency: "EUR" });
    expect(ext.extractGmailMoney("Total: 9.99")).toEqual({ amount: 9.99, currency: null });
  });

  it("reads the billing frequency in English, Dutch and French", () => {
    expect(ext.extractGmailFrequency("Your annual plan renews")).toBe("yearly");
    expect(ext.extractGmailFrequency("Jaarabonnement verlengd")).toBe("yearly");
    expect(ext.extractGmailFrequency("Abonnement annuel renouvelé")).toBe("yearly");
    expect(ext.extractGmailFrequency("$4.99 per week")).toBe("weekly");
    expect(ext.extractGmailFrequency("Your monthly receipt")).toBe("monthly");
    expect(ext.extractGmailFrequency("Receipt")).toBe("monthly");
  });

  it("reads renewal dates in day-first and named-month formats", () => {
    expect(ext.extractGmailRenewalDate("Volgende betaling op 15 januari 2027")).toBe("2027-01-15");
    expect(ext.extractGmailRenewalDate("Prochain paiement le 3 février 2027")).toBe("2027-02-03");
    expect(ext.extractGmailRenewalDate("Renews on January 15, 2027")).toBe("2027-01-15");
    expect(ext.extractGmailRenewalDate("Renews on 15 January 2027")).toBe("2027-01-15");
    expect(ext.extractGmailRenewalDate("Factuur €9,99, verlenging op 05/03/2027")).toBe("2027-03-05");
    expect(ext.extractGmailRenewalDate("Next charge 03/05/2027, $9.99")).toBe("2027-03-05");
    expect(ext.extractGmailRenewalDate("Invoice 2026-12-01. Renewal date: 2027-12-01")).toBe("2027-12-01");
    expect(ext.extractGmailRenewalDate("Renews 31/02/2027")).toBe(null);
  });

  it("builds a euro, yearly candidate from a Dutch receipt", () => {
    const candidate = ext.buildGmailSubscriptionCandidate(
      "Je Spotify Premium jaarabonnement is verlengd",
      "Spotify <no-reply@spotify.com>",
      "Bedankt! Totaal: €143,88. Volgende betaling op 12 november 2027.",
      recent,
    );
    expect(candidate).toMatchObject({ serviceName: "Spotify Premium", amount: 143.88, currency: "EUR", currencyDetected: true, frequency: "yearly", detectedRenewalDate: "2027-11-12" });
  });

  it("builds a candidate from a French invoice", () => {
    const candidate = ext.buildGmailSubscriptionCandidate(
      "Votre facture Netflix",
      "Netflix <info@account.netflix.com>",
      "Montant : 13,49 €. Votre abonnement mensuel sera renouvelé le 4 janvier 2027.",
      recent,
    );
    expect(candidate).toMatchObject({ serviceName: "Netflix", amount: 13.49, currency: "EUR", frequency: "monthly", detectedRenewalDate: "2027-01-04" });
  });

  it("does not treat password or 'plus' emails as Uber or Coursera subscriptions", () => {
    const reset = ext.buildGmailSubscriptionCandidate("Reset your password", "Accounts <no-reply@accounts.example.com>", "Click the link to reset your password.", recent);
    expect(reset?.serviceName ?? null).not.toBe("Uber");
    const plus = ext.buildGmailSubscriptionCandidate("Google One plus storage tips", "Google <no-reply@google.com>", "Tips for your storage.", recent);
    expect(plus?.serviceName ?? null).not.toBe("Coursera");
  });
  it("rejects cancellation notices in EN, NL and FR but keeps receipts that mention cancelling", () => {
    const reasons: string[] = [];
    const onReject = (reason: string) => reasons.push(reason);
    expect(ext.buildGmailSubscriptionCandidate("Your Hulu subscription has been cancelled", "Hulu <hulu@hulumail.com>", "We're sorry to see you go. You will not be charged again.", recent, onReject)).toBe(null);
    expect(ext.buildGmailSubscriptionCandidate("Je Netflix abonnement is opgezegd", "Netflix <info@account.netflix.com>", "Je kunt nog kijken tot 3 januari 2027.", recent, onReject)).toBe(null);
    expect(ext.buildGmailSubscriptionCandidate("Votre abonnement Deezer a été résilié", "Deezer <noreply@deezer.com>", "Vous ne serez plus débité.", recent, onReject)).toBe(null);
    expect(reasons).toEqual(["cancellation_notice", "cancellation_notice", "cancellation_notice"]);
    const receipt = ext.buildGmailSubscriptionCandidate("Your Netflix receipt", "Netflix <info@account.netflix.com>", "Total $15.49. Your membership renews on January 4, 2027. Cancel anytime.", recent);
    expect(receipt).toMatchObject({ serviceName: "Netflix", amount: 15.49 });
  });
  it("builds a research review payload with detected fields only, for Gmail suggestions only", () => {
    const candidate = ext.buildGmailSubscriptionCandidate(
      "Je Spotify Premium jaarabonnement is verlengd",
      "Spotify <no-reply@spotify.com>",
      "Bedankt! Totaal: €143,88. Volgende betaling op 12 november 2027.",
      recent,
    );
    const payload = ext.buildCandidateReviewPayload(candidate, "approved");
    expect(payload).toEqual({
      decision: "approved",
      channel: "extension",
      serviceName: "Spotify Premium",
      source: "gmail-metadata-candidate",
      detected: { amount: 143.88, currency: "EUR", currencyDetected: true, frequency: "yearly", renewalDate: "2027-11-12", messageAgeDays: expect.any(Number) },
    });
    expect(JSON.stringify(payload)).not.toMatch(/no-reply@spotify\.com|Bedankt|jaarabonnement/);
    expect(ext.buildCandidateReviewPayload({ ...candidate, source: "manual-review" }, "dismissed")).toBe(null);
    expect(ext.buildCandidateReviewPayload(candidate, "maybe")).toBe(null);
  });
});

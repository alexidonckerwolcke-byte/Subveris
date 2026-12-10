import type { BillingFrequency, IntelSubscription } from "./types.ts";

/** Exchange rates relative to USD. Kept in sync with client/src/lib/currency-context.tsx. */
export const EXCHANGE_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.35,
  AUD: 1.52,
  JPY: 152.0,
  CHF: 0.88,
  SEK: 10.85,
  NOK: 10.75,
  DKK: 6.95,
  PLN: 4.05,
  CZK: 23.5,
  HUF: 365.0,
  BRL: 5.25,
  MXN: 18.5,
  ARS: 950.0,
  TRY: 34.0,
  ZAR: 18.5,
  INR: 84.0,
  CNY: 7.25,
  KRW: 1350.0,
  SGD: 1.35,
  HKD: 7.8,
  NZD: 1.65,
};

export function normalizeCurrency(currency: unknown): string {
  const code = String(currency || "USD").trim().toUpperCase();
  return EXCHANGE_RATES[code] ? code : "USD";
}

export function toUSD(amount: number, currency: unknown): number {
  const rate = EXCHANGE_RATES[normalizeCurrency(currency)] ?? 1;
  return amount / rate;
}

export function fromUSD(amount: number, currency: unknown): number {
  const rate = EXCHANGE_RATES[normalizeCurrency(currency)] ?? 1;
  return amount * rate;
}

export function normalizeFrequency(value: unknown, billingCycle?: unknown): BillingFrequency {
  const cycle = String(billingCycle ?? "").trim().toLowerCase();
  if (["yearly", "annual", "annually", "year"].includes(cycle)) return "yearly";
  const raw = String(value ?? "monthly").trim().toLowerCase();
  if (raw === "yearly" || raw === "annual" || raw === "annually") return "yearly";
  if (raw === "quarterly") return "quarterly";
  if (raw === "weekly") return "weekly";
  return "monthly";
}

/** Average monthly cost of one charge of `amount` billed every `frequency`. */
export function monthlyCost(amount: number, frequency: unknown): number {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 0;
  switch (normalizeFrequency(frequency)) {
    case "yearly":
      return value / 12;
    case "quarterly":
      return value / 3;
    case "weekly":
      return (value * 52) / 12;
    default:
      return value;
  }
}

export function subscriptionMonthlyCost(sub: Pick<IntelSubscription, "amount" | "frequency">): number {
  return monthlyCost(sub.amount, sub.frequency);
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: normalizeCurrency(currency), minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

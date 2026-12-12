import { afterEach, describe, expect, it, vi } from "vitest";
import { handleAffiliateApiRequest, resolveCheckoutReferral } from "../supabase/functions/api/affiliate";

const SETTINGS = {
  commission_rate_bps: 3000, attribution_window_days: 30, minimum_payout_cents: 0,
  commission_months: 12, customer_discount_percent: 20, commission_basis: "amount_paid_after_discounts_including_tax",
};
const NOW = new Date("2026-12-12T12:00:00Z");
const LISA = { id: "aff-lisa", user_id: "creator-1", status: "approved", creator_name: "Lisa", attribution_window_days_override: null };

/** A small fake of the Supabase client: enough tables for the referral code paths. */
function fakeDb(state: { attribution?: any; code?: any; subscription?: any; emails?: Record<string, string> }) {
  const inserts: any[] = [];
  const query = (table: string) => {
    const q: any = {};
    for (const m of ["select", "eq", "gt", "gte", "lte", "order", "limit", "is"]) q[m] = vi.fn(() => q);
    q.insert = vi.fn(async (row: any) => {
      inserts.push({ table, row });
      if (table === "affiliate_attributions") state.attribution = { ...row, id: "att-new", affiliates: { status: "approved" } };
      return { error: null };
    });
    const result = () => {
      if (table === "affiliate_attributions") return state.attribution ?? null;
      if (table === "affiliate_referral_codes") return state.code ?? null;
      if (table === "user_subscriptions") return state.subscription ?? null;
      return null;
    };
    q.maybeSingle = vi.fn(async () => ({ data: result(), error: null }));
    q.single = vi.fn(async () => ({ data: table === "affiliate_program_settings" ? SETTINGS : result(), error: null }));
    return q;
  };
  return {
    inserts,
    from: vi.fn(query),
    rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: { admin: { getUserById: vi.fn(async (id: string) => ({ data: { user: { email: state.emails?.[id] ?? `${id}@example.com` } } })) } },
  };
}

function stubStripeCoupon() {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ id: "subveris-creator-20-first-payment" }), { status: 200 });
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("creator codes", () => {
  it("links a new customer typing a valid code, without any cookie, and gives the discount", async () => {
    const calls = stubStripeCoupon();
    const db = fakeDb({ code: { id: "code-1", code: "lisa", affiliates: LISA } });
    const result = await resolveCheckoutReferral({ db, userId: "customer-1", creatorCode: " LISA ", stripeSecretKey: "sk_test", now: NOW });

    expect(result).toEqual({ referral: { attributionId: "att-new", affiliateId: "aff-lisa", couponId: "subveris-creator-20-first-payment" }, discountPercent: 20 });
    const inserted = db.inserts.find((entry) => entry.table === "affiliate_attributions")!.row;
    expect(inserted).toMatchObject({ user_id: "customer-1", affiliate_id: "aff-lisa", source: "code", click_id: null });
    expect(new Date(inserted.expires_at).getTime() - NOW.getTime()).toBe(30 * 86_400_000);
    expect(calls[0]).toContain("/v1/coupons/subveris-creator-20-first-payment");
  });

  it("rejects an unknown code with a message the customer can act on", async () => {
    const db = fakeDb({});
    const result = await resolveCheckoutReferral({ db, userId: "customer-1", creatorCode: "nobody", stripeSecretKey: "", now: NOW });
    expect(result).toMatchObject({ status: 400, error: expect.stringContaining("isn't valid") });
  });

  it("keeps an account with the creator it is already linked to", async () => {
    const db = fakeDb({
      code: { id: "code-2", code: "max", affiliates: { ...LISA, id: "aff-max" } },
      attribution: { id: "att-1", affiliate_id: "aff-lisa", expires_at: "2026-12-30T00:00:00Z", first_paid_invoice_id: null, affiliates: { status: "approved" } },
    });
    const result = await resolveCheckoutReferral({ db, userId: "customer-1", creatorCode: "max", stripeSecretKey: "", now: NOW });
    expect(result).toMatchObject({ status: 409 });
  });

  it("refuses a creator's own code, by account or by email", async () => {
    const own = await resolveCheckoutReferral({ db: fakeDb({ code: { id: "c", code: "lisa", affiliates: LISA } }), userId: "creator-1", creatorCode: "lisa", stripeSecretKey: "", now: NOW });
    expect(own).toMatchObject({ status: 400, error: "You can't use your own creator code." });
    const sameEmail = await resolveCheckoutReferral({
      db: fakeDb({ code: { id: "c", code: "lisa", affiliates: LISA }, emails: { "customer-2": "lisa@example.com", "creator-1": "Lisa@example.com" } }),
      userId: "customer-2", creatorCode: "lisa", stripeSecretKey: "", now: NOW,
    });
    expect(sameEmail).toMatchObject({ status: 400 });
  });

  it("refuses customers who paid for a plan before", async () => {
    const db = fakeDb({ code: { id: "c", code: "lisa", affiliates: LISA }, subscription: { plan_type: "premium", status: "canceled", stripe_customer_id: null } });
    const result = await resolveCheckoutReferral({ db, userId: "customer-1", creatorCode: "lisa", stripeSecretKey: "", now: NOW });
    expect(result).toMatchObject({ status: 400, error: expect.stringContaining("new subscribers") });
  });

  it("keeps crediting the creator on a new subscription during the commission period, without a second discount", async () => {
    const db = fakeDb({ attribution: { id: "att-1", affiliate_id: "aff-lisa", expires_at: "2026-06-01T00:00:00Z", first_paid_invoice_id: "in_1", commission_until: "2027-05-01T00:00:00Z", affiliates: { status: "approved" } } });
    const result = await resolveCheckoutReferral({ db, userId: "customer-1", stripeSecretKey: "sk_test", now: NOW });
    expect(result).toEqual({ referral: { attributionId: "att-1", affiliateId: "aff-lisa", couponId: null }, discountPercent: 0 });
  });

  it("drops the referral after the commission period or for a suspended creator", async () => {
    const ended = fakeDb({ attribution: { id: "att-1", affiliate_id: "aff-lisa", expires_at: "2025-06-01T00:00:00Z", first_paid_invoice_id: "in_1", commission_until: "2026-06-01T00:00:00Z", affiliates: { status: "approved" } } });
    expect(await resolveCheckoutReferral({ db: ended, userId: "customer-1", stripeSecretKey: "", now: NOW })).toEqual({ referral: null, discountPercent: 0 });
    const suspended = fakeDb({ attribution: { id: "att-1", affiliate_id: "aff-lisa", expires_at: "2026-12-30T00:00:00Z", first_paid_invoice_id: null, affiliates: { status: "suspended" } } });
    expect(await resolveCheckoutReferral({ db: suspended, userId: "customer-1", stripeSecretKey: "", now: NOW })).toEqual({ referral: null, discountPercent: 0 });
  });

  it("still credits the creator when the Stripe coupon can't be made", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fakeDb({ code: { id: "c", code: "lisa", affiliates: LISA } });
    const result = await resolveCheckoutReferral({ db, userId: "customer-1", creatorCode: "lisa", stripeSecretKey: "sk_test", now: NOW });
    expect(result).toEqual({ referral: { attributionId: "att-new", affiliateId: "aff-lisa", couponId: null }, discountPercent: 0 });
  });

  it("confirms a code publicly with the creator name and discount, without login", async () => {
    const db = fakeDb({ code: { id: "c", code: "lisa", affiliates: LISA } });
    const response = await handleAffiliateApiRequest(new Request("https://subveris.test/affiliate/code?code=Lisa"), "/affiliate/code", { db, authClient: { auth: { getUser: vi.fn() } }, stripeSecretKey: "", adminUserIds: [] });
    expect(await response?.json()).toEqual({ valid: true, code: "lisa", creatorName: "Lisa", discountPercent: 20 });
    const missing = await handleAffiliateApiRequest(new Request("https://subveris.test/affiliate/code?code=zz"), "/affiliate/code", { db: fakeDb({}), authClient: { auth: { getUser: vi.fn() } }, stripeSecretKey: "", adminUserIds: [] });
    expect(await missing?.json()).toEqual({ valid: false });
  });

  it("lets an admin approve a creator with a chosen code and reports a taken one", async () => {
    const auth = { auth: { getUser: vi.fn(async () => ({ data: { user: { id: "admin-1" } }, error: null })) } };
    const body = { affiliateId: "123e4567-e89b-42d3-a456-426614174000", status: "approved", reason: "ok", code: "Lisa" };
    const ok = fakeDb({});
    const response = await handleAffiliateApiRequest(new Request("https://subveris.test/affiliate/admin/review", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(body) }), "/affiliate/admin/review", { db: ok, authClient: auth, stripeSecretKey: "", adminUserIds: ["admin-1"] });
    expect(await response?.json()).toMatchObject({ referralCode: "lisa" });
    expect(ok.rpc).toHaveBeenCalledWith("affiliate_admin_review_application", expect.objectContaining({ p_code: "lisa" }));

    const taken = fakeDb({});
    taken.rpc = vi.fn(async (name: string) => (name === "affiliate_admin_review_application" ? { data: null, error: { code: "23505" } } : { data: null, error: null })) as any;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const conflict = await handleAffiliateApiRequest(new Request("https://subveris.test/affiliate/admin/review", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(body) }), "/affiliate/admin/review", { db: taken, authClient: auth, stripeSecretKey: "", adminUserIds: ["admin-1"] });
    expect(conflict?.status).toBe(409);
  });

  it("saves program terms with commission months and customer discount", async () => {
    const auth = { auth: { getUser: vi.fn(async () => ({ data: { user: { id: "admin-1" } }, error: null })) } };
    const db = fakeDb({});
    const send = (body: any) => handleAffiliateApiRequest(new Request("https://subveris.test/affiliate/admin/settings", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify(body) }), "/affiliate/admin/settings", { db, authClient: auth, stripeSecretKey: "", adminUserIds: ["admin-1"] });
    const valid = { rateBps: 3000, attributionWindowDays: 30, minimumPayoutCents: 2500, commissionMonths: 12, customerDiscountPercent: 20, reason: "Launch terms" };
    expect((await send(valid))?.status).toBe(200);
    expect(db.rpc).toHaveBeenCalledWith("affiliate_admin_update_settings", expect.objectContaining({ p_commission_months: 12, p_customer_discount_percent: 20 }));
    expect((await send({ ...valid, commissionMonths: 0 }))?.status).toBe(400);
    expect((await send({ ...valid, customerDiscountPercent: 95 }))?.status).toBe(400);
  });
});

describe("public program terms", () => {
  it("shows the current terms without login", async () => {
    const db = fakeDb({});
    const response = await handleAffiliateApiRequest(new Request("https://subveris.test/affiliate/terms"), "/affiliate/terms", { db, authClient: { auth: { getUser: vi.fn() } }, stripeSecretKey: "", adminUserIds: [] });
    expect((await response?.json()).rules).toMatchObject({ rateBps: 3000, commissionMonths: 12, customerDiscountPercent: 20, attributionWindowDays: 30 });
  });
});

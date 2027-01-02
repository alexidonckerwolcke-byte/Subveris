import { describe, expect, it } from "vitest";
import { handleMarketingRequest, parseCsv, type MarketingContext } from "../supabase/functions/api/marketing";
import { DEFAULT_LIST_TEMPLATE, fillListTemplate, firstNameOf, listEmailsForDay, parseCreatorRows, parseFollowers, readListPace } from "../supabase/functions/api/marketing-creator-list";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";

describe("reading a creator database export", () => {
  it("reads Modash-style and Influencers.club-style columns", () => {
    const modash = parseCreatorRows(parseCsv([
      "Username,Full name,Followers,Email,Category,Country,Profile URL",
      "budgetwithlisa,Lisa | Budget tips 💸,48.2K,Lisa.Collabs@Example.org,Personal Finance,Belgium,https://www.instagram.com/budgetwithlisa/",
      ",,1.2M,,,,https://www.tiktok.com/@vibecoder",
    ].join("\n")));
    expect(modash.errors).toEqual([]);
    expect(modash.creators[0]).toMatchObject({ name: "Lisa | Budget tips 💸", firstName: "Lisa", handle: "budgetwithlisa", platform: "instagram", email: "lisa.collabs@example.org", followers: 48_200, topic: "Personal Finance", country: "Belgium" });
    expect(modash.creators[1]).toMatchObject({ handle: "vibecoder", platform: "tiktok", followers: 1_200_000, email: null, name: "@vibecoder" });
    const club = parseCreatorRows(parseCsv("username,first_name,last_name,email,followers_count,category\nclaude.builds,tom,peeters,tom@example.org; other@example.org,12000,AI / Tech"));
    expect(club.creators[0]).toMatchObject({ name: "tom peeters", firstName: "Tom", email: "tom@example.org", followers: 12_000, topic: "AI" });
  });

  it("refuses a file without a username, link or email column", () => {
    expect(parseCreatorRows(parseCsv("Name,Followers\nLisa,1000")).errors[0]).toContain("No column with the username");
  });

  it("greets by first name only when the name looks like one", () => {
    expect(firstNameOf("Lisa | Budget tips")).toBe("Lisa");
    expect(firstNameOf("élodie martin")).toBe("Élodie");
    expect(firstNameOf("MONEY TIPS DAILY")).toBeNull();
    expect(firstNameOf("@budget")).toBeNull();
    expect(firstNameOf("XYZ")).toBeNull();
    expect(firstNameOf("Budget Queen")).toBeNull();
    expect(parseFollowers("12,500")).toBe(12_500);
    expect(parseFollowers("n/a")).toBeNull();
  });

  it("fills the general email in per creator, with a fallback for what is missing", () => {
    const facts = { commissionPercent: 20, applyUrl: "https://subveris.com/affiliate" };
    const lisa = fillListTemplate(DEFAULT_LIST_TEMPLATE, { name: "Lisa", firstName: "Lisa", handle: "budgetwithlisa", platform: "instagram", email: "l@example.org", followers: 48_200, topic: "Budgeting", country: null, url: null }, facts);
    expect(lisa.subject).toBe("Subveris x @budgetwithlisa");
    expect(lisa.body).toContain("Hi Lisa,");
    expect(lisa.body).toContain("your Instagram and your posts about budgeting");
    expect(lisa.body).toContain("you earn 20% of what");
    expect(lisa.body).toContain("https://subveris.com/affiliate");
    const unknown = fillListTemplate({ subject: "Hi {first_name}", body: "You ({followers} followers) post about {topic}." }, { name: "MONEY", firstName: null, handle: null, platform: "tiktok", email: "m@example.org", followers: null, topic: null, country: null, url: null }, { commissionPercent: null, applyUrl: "x" });
    expect(unknown).toEqual({ subject: "Hi there", body: "You post about money and apps." });
  });

  it("starts slowly and grows each day up to the maximum", () => {
    const pace = readListPace({ start: 20, step: 10, max: 100 });
    expect([0, 1, 5, 8, 30].map((day) => listEmailsForDay(pace, day))).toEqual([20, 30, 70, 100, 100]);
    expect(readListPace({ start: 500, step: -1, max: 50 })).toEqual({ start: 50, step: 10, max: 50 });
  });
});

describe("uploading a creator list", () => {
  function setup() {
    const { db, tables } = makeMarketingFakeDb();
    tables.affiliate_program_settings = [{ id: true, commission_rate_bps: 2000, attribution_window_days: 30 }];
    tables.marketing_settings.find((row: any) => row.agent === "email").daily_limit = 30;
    let now = new Date("2027-01-02T09:00:00Z");
    const ctx = { db, userId: ADMIN, adminUserIds: [ADMIN], json: (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } }), configuredSecrets: [], now: () => now, sleep: async () => {}, appOrigin: "https://subveris.com" } as unknown as MarketingContext;
    const call = async (method: string, path: string, body?: unknown) => {
      const url = new URL(`https://subveris.test${path}`);
      const res = await handleMarketingRequest(new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), url.pathname, url, ctx);
      const text = await res!.text();
      return { status: res!.status, body: text ? JSON.parse(text) : null };
    };
    return { tables, call, nextDay: () => { now = new Date(now.getTime() + 86_400_000); } };
  }

  it("saves the creators, queues today's emails personally filled in, and the rest on the next days", async () => {
    const env = setup();
    env.tables.marketing_suppressions.push({ email: "gone@example.org" });
    env.tables.marketing_leads.push({ id: "11111111-0000-4000-8000-000000000001", name: "Known", kind: "creator", email: "known@example.org", platform: "instagram", handle: "@known", status: "new" });
    const rows = ["Username,Full name,Followers,Email,Category"];
    for (let i = 0; i < 40; i++) rows.push(`creator${i},Sam ${i},${10_000 + i},sam${i}@example.org,Budgeting`);
    rows.push("known,Known,1000,known@example.org,Money", "gone,Gone,1000,gone@example.org,Money", "noemail,Nina,5000,,AI tools");
    const res = await env.call("POST", "/marketing/creators/list/import", { csv: rows.join("\n") });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ imported: 41, withEmail: 40, withoutEmail: 1, duplicates: 1, unsubscribed: 1, queuedToday: 20, waiting: 20 });
    const drafts = env.tables.marketing_actions.filter((row: any) => row.metadata?.creatorList);
    expect(drafts).toHaveLength(20);
    expect(drafts.every((row: any) => row.status === "pending" && row.agent === "influencer" && row.ai_generated === false)).toBe(true);
    expect(drafts[0].body).toMatch(/^Subject: Subveris x @creator0\n\nHi Sam,/);
    expect(drafts[0].body).toContain("you earn 20%");
    // Same day again: nothing more.
    expect((await env.call("POST", "/marketing/creators/list/today")).body).toMatchObject({ queued: 0, waiting: 20 });
    // The next day: 30 allowed (20 + 10), the 20 that wait are queued.
    env.nextDay();
    expect((await env.call("POST", "/marketing/creators/list/today")).body).toMatchObject({ queued: 20, waiting: 0 });
    const page = await env.call("GET", "/marketing/creators/list");
    expect(page.body).toMatchObject({ waiting: 0, imported: 41, emailed: 40, pendingListEmails: 40 });
    expect(page.body.example.body).toContain("Hi Lisa,");
  });

  it("keeps to the email agent's daily limit and checks the template's placeholders", async () => {
    const env = setup();
    env.tables.marketing_settings.find((row: any) => row.agent === "email").daily_limit = 5;
    const bad = await env.call("POST", "/marketing/creators/list/settings", { template: { subject: "Hi {firstname}", body: "Text" } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("Unknown placeholder {firstname}");
    expect((await env.call("POST", "/marketing/creators/list/settings", { template: { subject: "Hello {first_name}", body: "About {topic}. {apply_link}" }, pace: { start: 10, step: 5, max: 50 } })).status).toBe(200);
    const res = await env.call("POST", "/marketing/creators/list/import", { csv: "username,name,email\na1,Ann,a1@example.org\na2,Bob,a2@example.org\na3,Cas,a3@example.org\na4,Dan,a4@example.org\na5,Eve,a5@example.org\na6,Fay,a6@example.org" });
    expect(res.body).toMatchObject({ queuedToday: 5, waiting: 1 });
    const first = env.tables.marketing_actions.find((row: any) => row.metadata?.creatorList);
    expect(first.body).toBe("Subject: Hello Ann\n\nAbout money and apps. https://subveris.com/affiliate");
  });
});

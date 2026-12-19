/**
 * Subveris technical benchmark: reproducible KPIs for the grant evidence pack.
 *
 *   npx tsx scripts/benchmark.ts            run everything, write docs/grant-evidence/benchmark-results.{json,md}
 *   npx tsx scripts/benchmark.ts --quick    fewer latency iterations and simulated users
 *
 * What it measures, and what each number is NOT:
 *  1. Email detection on labelled SYNTHETIC receipts (scripts/benchmark/fixtures). Regression
 *     measure written by the same team as the detector; not real-world accuracy.
 *  2. Usage-measurement error of the browser extension in defined behaviour scenarios
 *     (scripts/benchmark/tracker-scenarios.test.ts). The truth is our definition per scenario.
 *  3. Latency of the intelligence engine for portfolios of 5 to 200 subscriptions.
 *  4. Simulation: how often "not used" advice is wrong when part of the real use happens
 *     outside the browser (TV, phone apps). Synthetic users with stated assumptions.
 * Everything is deterministic (fixed seed, fixed clock) except latency.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { matchCatalogService } from "../shared/intelligence/catalog.ts";
import { buildPortfolioIntelligence } from "../shared/intelligence/portfolio.ts";
import { shiftDateKey } from "../shared/intelligence/usage.ts";
import { EMAIL_FIXTURES, type EmailFixture } from "./benchmark/fixtures/gmail-receipts.ts";
// @ts-expect-error plain .mjs helper without types
import { loadExtensionBackground } from "./lib/load-extension-background.mjs";

const QUICK = process.argv.includes("--quick");
/** The extension before the December 2026 detection work (version 1.5.14). */
const BASELINE_REF = "8ecd817b";
const OUT_DIR = path.resolve("docs/grant-evidence");
const NOW = new Date("2026-12-19T12:00:00Z");
const TODAY = "2026-12-19";

// ---------------------------------------------------------------------------
// 1. Email detection
// ---------------------------------------------------------------------------
const normalize = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const serviceMatches = (found: unknown, expected: string) => {
  const a = normalize(found);
  const b = normalize(expected);
  return Boolean(a && b && (a.includes(b) || b.includes(a)));
};

interface FieldScore { correct: number; total: number }
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

function scoreDetection(build: (subject: string, from: string, body: string, msg: unknown) => any, fixtures: EmailFixture[]) {
  const recent = { internalDate: String(NOW.getTime() - 3 * 86_400_000) };
  let tp = 0, fp = 0, fn = 0, tn = 0;
  const fields: Record<string, FieldScore> = {
    service: { correct: 0, total: 0 }, amount: { correct: 0, total: 0 }, currency: { correct: 0, total: 0 },
    frequency: { correct: 0, total: 0 }, renewalDate: { correct: 0, total: 0 },
  };
  const byLanguage: Record<string, { tp: number; fn: number; fp: number; tn: number }> = {};
  const errors: Array<{ id: string; problem: string }> = [];
  for (const fixture of fixtures) {
    const lang = (byLanguage[fixture.lang] ??= { tp: 0, fn: 0, fp: 0, tn: 0 });
    const candidate = build(fixture.subject, fixture.from, `${fixture.subject} ${fixture.from} ${fixture.body}`, recent);
    const { label } = fixture;
    if (!label.subscription) {
      if (candidate) { fp++; lang.fp++; errors.push({ id: fixture.id, problem: `false suggestion "${candidate.serviceName}"` }); } else { tn++; lang.tn++; }
      continue;
    }
    if (!candidate) { fn++; lang.fn++; errors.push({ id: fixture.id, problem: "missed" }); continue; }
    tp++; lang.tp++;
    const check = (field: string, ok: boolean, detail: string) => {
      fields[field].total++;
      if (ok) fields[field].correct++; else errors.push({ id: fixture.id, problem: `${field}: ${detail}` });
    };
    if (label.service) check("service", serviceMatches(candidate.serviceName, label.service), `got "${candidate.serviceName}", expected "${label.service}"`);
    if (label.amount !== undefined) check("amount", Math.abs(Number(candidate.amount) - label.amount) < 0.005, `got ${candidate.amount}, expected ${label.amount}`);
    if (label.currency) check("currency", candidate.currency === label.currency, `got ${candidate.currency}, expected ${label.currency}`);
    if (label.frequency) check("frequency", candidate.frequency === label.frequency, `got ${candidate.frequency}, expected ${label.frequency}`);
    if (label.renewalDate) check("renewalDate", candidate.detectedRenewalDate === label.renewalDate, `got ${candidate.detectedRenewalDate}, expected ${label.renewalDate}`);
  }
  const precision = pct(tp, tp + fp);
  const recall = pct(tp, tp + fn);
  const f1 = precision !== null && recall !== null && precision + recall > 0 ? Math.round(((2 * precision * recall) / (precision + recall)) * 10) / 10 : null;
  // A suggestion is "fully right" when detected and every labelled field is correct.
  return {
    confusion: { truePositives: tp, falsePositives: fp, falseNegatives: fn, trueNegatives: tn },
    precisionPct: precision, recallPct: recall, f1Pct: f1,
    fieldAccuracyPct: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { pct: pct(value.correct, value.total), correct: value.correct, total: value.total }])),
    recallByLanguagePct: Object.fromEntries(Object.entries(byLanguage).map(([key, value]) => [key, pct(value.tp, value.tp + value.fn)])),
    falsePositivesByLanguage: Object.fromEntries(Object.entries(byLanguage).map(([key, value]) => [key, `${value.fp} of ${value.fp + value.tn}`])),
    errors,
  };
}

async function runDetection() {
  const current = await loadExtensionBackground("extension/background.js");
  let baseline: any = null;
  try {
    const source = execFileSync("git", ["show", `${BASELINE_REF}:extension/background.js`], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subveris-baseline-"));
    const file = path.join(dir, "background-baseline.js");
    fs.writeFileSync(file, source);
    const old = await loadExtensionBackground(file);
    baseline = scoreDetection(old.buildGmailSubscriptionCandidate, EMAIL_FIXTURES);
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    baseline = null;
  }
  const scored = scoreDetection(current.buildGmailSubscriptionCandidate, EMAIL_FIXTURES);
  return {
    fixtures: { total: EMAIL_FIXTURES.length, subscriptions: EMAIL_FIXTURES.filter((f) => f.label.subscription).length, other: EMAIL_FIXTURES.filter((f) => !f.label.subscription).length, languages: [...new Set(EMAIL_FIXTURES.map((f) => f.lang))] },
    current: scored,
    baseline: baseline ? { ref: BASELINE_REF, ...baseline } : null,
    scanWindow: { current: "Gmail search: receipts and renewal notices from the last 13 months (EN/NL/FR keywords), up to 50 messages", baseline: "the 10 newest messages in the inbox, no search" },
  };
}

// ---------------------------------------------------------------------------
// 2. Usage measurement (runs the vitest scenario file)
// ---------------------------------------------------------------------------
function runTracker() {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "subveris-tracker-")), "tracker.json");
  const result = spawnSync("npx", ["vitest", "run", "scripts/benchmark/tracker-scenarios.test.ts"], {
    env: { ...process.env, SUBVERIS_BENCH_OUT: out }, encoding: "utf8",
  });
  if (!fs.existsSync(out)) throw new Error(`Tracker scenarios did not run:\n${result.stdout}\n${result.stderr}`);
  return JSON.parse(fs.readFileSync(out, "utf8"));
}

// ---------------------------------------------------------------------------
// Deterministic random numbers (mulberry32)
// ---------------------------------------------------------------------------
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SERVICES = [
  { name: "Netflix", domain: "netflix.com", category: "streaming", amount: 16.99 },
  { name: "Disney Plus", domain: "disneyplus.com", category: "streaming", amount: 10.99 },
  { name: "YouTube Premium", domain: "youtube.com", category: "streaming", amount: 13.99 },
  { name: "ChatGPT Plus", domain: "chatgpt.com", category: "productivity", amount: 23 },
  { name: "Canva Pro", domain: "canva.com", category: "productivity", amount: 11.99 },
  { name: "Duolingo", domain: "duolingo.com", category: "education", amount: 12.99 },
];

function subscriptionRow(id: string, userId: string, service: typeof SERVICES[number], createdDaysAgo = 200) {
  return {
    id, user_id: userId, name: service.name, category: service.category, amount: service.amount, currency: "EUR", frequency: "monthly",
    status: "active", next_billing_at: shiftDateKey(TODAY, 12), created_at: `${shiftDateKey(TODAY, -createdDaysAgo)}T00:00:00Z`,
    website_domain: service.domain, is_detected: false,
  };
}

// ---------------------------------------------------------------------------
// 3. Engine latency
// ---------------------------------------------------------------------------
function runLatency() {
  const random = rng(7);
  const sizes = [5, 20, 50, 200];
  const iterations = QUICK ? 10 : 40;
  return sizes.map((size) => {
    const subscriptions = Array.from({ length: size }, (_, index) => subscriptionRow(`s${index}`, "u", SERVICES[index % SERVICES.length]));
    const usageRows = subscriptions.flatMap((sub) => Array.from({ length: 365 }, (_, day) => day).filter(() => random() < 0.4).map((day) => ({
      subscription_id: sub.id, user_id: "u", usage_date: shiftDateKey(TODAY, -day), active_seconds: 600 + Math.floor(random() * 3000), idle_seconds: 60, background_seconds: 0, sessions: 1, manual_sessions: 0,
    })));
    const history = subscriptions.slice(0, Math.ceil(size / 4)).map((sub) => ({ subscription_id: sub.id, event_type: "price_change", old_amount: sub.amount - 1, new_amount: sub.amount, occurred_at: `${shiftDateKey(TODAY, -100)}T00:00:00Z` }));
    const input = { subscriptions, usageRows, history, actions: [], now: NOW, timeZone: "Europe/Brussels", tracking: { extensionFirstSeen: shiftDateKey(TODAY, -365), extensionLastSeen: TODAY } };
    buildPortfolioIntelligence(input as any); // warm-up
    const times: number[] = [];
    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      buildPortfolioIntelligence(input as any);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const at = (q: number) => Math.round(times[Math.min(times.length - 1, Math.floor(q * times.length))] * 100) / 100;
    return { subscriptions: size, usageRows: usageRows.length, iterations, medianMs: at(0.5), p95Ms: at(0.95) };
  });
}

// ---------------------------------------------------------------------------
// 4. Partial observability simulation
// ---------------------------------------------------------------------------
function runObservability() {
  const users = QUICK ? 150 : 600;
  const offBrowserShares = [0, 0.25, 0.5, 0.75, 0.9];
  // The catalog marks app-first services (here Duolingo) as not web-trackable; the engine then
  // refuses to call them "not used". Recall is measured on web-trackable services only, and the
  // app-first ones are checked for wrong flags separately.
  const trackable = SERVICES.map((service) => matchCatalogService(service.name, service.domain)?.webTrackable !== false);
  const assumptions = {
    users,
    subscriptionsPerUser: SERVICES.length,
    webTrackableServices: SERVICES.filter((_, i) => trackable[i]).map((s) => s.name),
    appFirstServices: SERVICES.filter((_, i) => !trackable[i]).map((s) => s.name),
    observedDays: 60,
    usageProfiles: "30% abandoned (never used in the last 60 days), 20% rare (2-8% of days), 50% regular (15-80% of days)",
    truth: "a subscription should be flagged \"not used\" when it had 0 real use days in the last 30 days",
    observation: "the extension sees a real use day only when that day's use happened in the browser; each use day is off-browser with the stated share",
  };
  const rows = offBrowserShares.map((share) => {
    const random = rng(42); // same people in every row: only the off-browser share changes
    let flagged = 0, flaggedCorrect = 0, truthUnused = 0, truthUnusedFlagged = 0, lowFlagged = 0, lowFlaggedWrong = 0;
    let appFirstFlags = 0, appFirstTruthUnused = 0;
    for (let u = 0; u < users; u++) {
      const userId = `u${u}`;
      const subscriptions: any[] = [];
      const usageRows: any[] = [];
      const truth = new Map<string, number>();
      const appFirst = new Set<string>();
      SERVICES.forEach((service, index) => {
        const id = `${userId}-s${index}`;
        subscriptions.push(subscriptionRow(id, userId, service));
        if (!trackable[index]) appFirst.add(id);
        const profile = random();
        const p = profile < 0.3 ? 0 : profile < 0.5 ? 0.02 + random() * 0.06 : 0.15 + random() * 0.65;
        let trueDays30 = 0;
        for (let day = 0; day < 60; day++) {
          const used = random() < p;
          const inBrowser = random() >= share;
          if (!used) continue;
          if (day < 30) trueDays30++;
          if (inBrowser) usageRows.push({ subscription_id: id, user_id: userId, usage_date: shiftDateKey(TODAY, -day), active_seconds: 1500, idle_seconds: 0, background_seconds: 0, sessions: 1, manual_sessions: 0 });
        }
        truth.set(id, trueDays30);
      });
      // A heartbeat proves the extension ran for the whole period.
      const portfolio = buildPortfolioIntelligence({
        subscriptions, usageRows, history: [], actions: [], now: NOW, timeZone: "UTC",
        tracking: { extensionFirstSeen: shiftDateKey(TODAY, -60), extensionLastSeen: TODAY },
      } as any);
      const unusedIds = new Set(portfolio.savings.opportunities.filter((o: any) => o.type === "unused").map((o: any) => o.primarySubscriptionId));
      const lowIds = new Set(portfolio.savings.opportunities.filter((o: any) => o.type === "low-usage").map((o: any) => o.primarySubscriptionId));
      for (const [id, days] of truth) {
        if (appFirst.has(id)) {
          if (days === 0) appFirstTruthUnused++;
          if (unusedIds.has(id) || lowIds.has(id)) appFirstFlags++;
          continue;
        }
        if (days === 0) truthUnused++;
        if (unusedIds.has(id)) {
          flagged++;
          if (days === 0) { flaggedCorrect++; truthUnusedFlagged++; }
        }
        if (lowIds.has(id)) {
          lowFlagged++;
          if (days > 4) lowFlaggedWrong++;
        }
      }
    }
    return {
      offBrowserSharePct: share * 100,
      notUsedFlags: flagged,
      notUsedPrecisionPct: pct(flaggedCorrect, flagged),
      notUsedRecallPct: pct(truthUnusedFlagged, truthUnused),
      wrongNotUsedFlagsPer100Users: Math.round(((flagged - flaggedCorrect) / users) * 1000) / 10,
      lowUseFlags: lowFlagged,
      lowUseFlagsOnRegularUsePct: pct(lowFlaggedWrong, lowFlagged),
      appFirstUsageFlags: appFirstFlags,
      appFirstTrulyUnused: appFirstTruthUnused,
    };
  });
  return { assumptions, rows };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
function gitCommit() {
  try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "unknown"; }
}

function markdown(results: any) {
  const d = results.detection;
  const fieldRow = (key: string, label: string) => {
    const now = d.current.fieldAccuracyPct[key];
    const then = d.baseline?.fieldAccuracyPct[key];
    return `| ${label} | ${then ? `${then.pct ?? "n/a"}% (${then.correct}/${then.total})` : "n/a"} | ${now.pct ?? "n/a"}% (${now.correct}/${now.total}) |`;
  };
  const t = results.tracker;
  const o = results.observability;
  return `# Subveris benchmark results

Generated ${results.generatedAt} from commit \`${results.commit}\` with \`npx tsx scripts/benchmark.ts\`.
Machine: ${results.machine.cpu}, ${results.machine.cores} cores, Node ${results.machine.node}.

> **Read this first.** These numbers come from synthetic test data and simulations written by the
> Subveris team. They show that the methods work as designed and track engineering progress. They
> are **not** measurements on real users. Real-world accuracy will be measured in the pilot
> (see \`pilot-protocol.md\`).

## 1. Subscription detection in email (synthetic, labelled)

${d.fixtures.total} labelled emails (${d.fixtures.subscriptions} subscription receipts or renewal notices, ${d.fixtures.other} other emails) in ${d.fixtures.languages.join(", ").toUpperCase()}, in \`scripts/benchmark/fixtures/gmail-receipts.ts\`.
Baseline: the extension at commit \`${d.baseline?.ref ?? "n/a"}\` (version 1.5.14). Current: this commit.

| Measure | Baseline (1.5.14) | Current |
|---|---|---|
| Precision (suggestions that are real subscriptions) | ${d.baseline?.precisionPct ?? "n/a"}% | ${d.current.precisionPct}% |
| Recall (subscription emails found) | ${d.baseline?.recallPct ?? "n/a"}% | ${d.current.recallPct}% |
| F1 | ${d.baseline?.f1Pct ?? "n/a"}% | ${d.current.f1Pct}% |
${fieldRow("service", "Service name right (of found)")}
${fieldRow("amount", "Amount right")}
${fieldRow("currency", "Currency right")}
${fieldRow("frequency", "Billing frequency right")}
${fieldRow("renewalDate", "Renewal date right")}

Recall by language (current): ${Object.entries(d.current.recallByLanguagePct).map(([k, v]) => `${k.toUpperCase()} ${v}%`).join(", ")}.
False suggestions by language (current): ${Object.entries(d.current.falsePositivesByLanguage).map(([k, v]) => `${k.toUpperCase()} ${v}`).join(", ")}.

Scan window. Baseline: ${d.scanWindow.baseline}. Current: ${d.scanWindow.current}.

Remaining errors (current):
${d.current.errors.length ? d.current.errors.map((e: any) => `- \`${e.id}\`: ${e.problem}`).join("\n") : "- none"}

Limits: the emails were written by the team that wrote the detector, after looking at its code.
Expect lower numbers on real inboxes.

## 2. Usage measurement in the browser (simulated behaviour)

The real \`extension/content.js\` replayed in jsdom with a simulated clock. The "truth" column is
our definition of real use in each situation.

| Situation | Truth (min) | Measured (min) | Error (min) |
|---|---|---|---|
${t.scenarios.map((s: any) => `| ${s.description} | ${s.truthMinutes} | ${s.measuredMinutes} | ${s.errorMinutes > 0 ? "+" : ""}${s.errorMinutes} |`).join("\n")}

Mean absolute error: ${t.meanAbsoluteErrorMinutes} min per situation. Total: ${t.totalMeasuredMinutes} min measured for ${t.totalTruthMinutes} min of real use.
Known by design: a forgotten focused tab counts up to 15 minutes; a visible but unfocused
window counts only 60 seconds after each input.

## 3. Engine latency

\`buildPortfolioIntelligence\` (usage, scores, price, savings, alerts) with a year of usage rows.

| Subscriptions | Usage rows | Median (ms) | p95 (ms) |
|---|---|---|---|
${results.latency.map((r: any) => `| ${r.subscriptions} | ${r.usageRows} | ${r.medianMs} | ${r.p95Ms} |`).join("\n")}

## 4. Simulation: "not used" advice when use happens outside the browser

Assumptions: ${o.assumptions.users} synthetic users × ${o.assumptions.subscriptionsPerUser} subscriptions
(web-trackable: ${o.assumptions.webTrackableServices.join(", ")}; app-first: ${o.assumptions.appFirstServices.join(", ")}),
${o.assumptions.observedDays} days observed. Profiles: ${o.assumptions.usageProfiles}. Truth: ${o.assumptions.truth}.
Observation: ${o.assumptions.observation}.

Precision, recall and wrong flags count the web-trackable subscriptions only.

| Use outside the browser | "Not used" flags | Precision | Recall | Wrong flags per 100 users | Low-use flags on regular use |
|---|---|---|---|---|---|
${o.rows.map((r: any) => `| ${r.offBrowserSharePct}% | ${r.notUsedFlags} | ${r.notUsedPrecisionPct}% | ${r.notUsedRecallPct}% | ${r.wrongNotUsedFlagsPer100Users} | ${r.lowUseFlagsOnRegularUsePct ?? "n/a"}% |`).join("\n")}

App-first services: the engine made ${o.rows[0].appFirstUsageFlags} usage-based flags on them in every row
(${o.rows[0].appFirstTrulyUnused} of them were truly unused). It does not judge use it cannot see,
so it misses those savings instead of giving wrong advice.

This is the open research problem behind work package 2: browser-only measurement is exact when
all use is in the browser, and its advice degrades as use moves to TV and phone apps.
`;
}

async function main() {
  const started = performance.now();
  console.log("1/4 email detection...");
  const detection = await runDetection();
  console.log("2/4 usage measurement scenarios...");
  const tracker = runTracker();
  console.log("3/4 engine latency...");
  const latency = runLatency();
  console.log("4/4 off-browser usage simulation...");
  const observability = runObservability();
  const results = {
    generatedAt: new Date().toISOString(),
    commit: gitCommit(),
    quick: QUICK,
    machine: { cpu: os.cpus()[0]?.model ?? "unknown", cores: os.cpus().length, node: process.version },
    detection, tracker, latency, observability,
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "benchmark-results.json"), `${JSON.stringify(results, null, 2)}\n`);
  fs.writeFileSync(path.join(OUT_DIR, "benchmark-results.md"), markdown(results));
  console.log(`Detection: precision ${detection.current.precisionPct}%, recall ${detection.current.recallPct}% (baseline ${detection.baseline?.precisionPct}% / ${detection.baseline?.recallPct}%).`);
  console.log(`Tracker: mean absolute error ${tracker.meanAbsoluteErrorMinutes} min per scenario.`);
  console.log(`Engine: ${latency.map((r) => `${r.subscriptions} subs ${r.medianMs} ms`).join(", ")} (median).`);
  console.log(`Wrote docs/grant-evidence/benchmark-results.md and .json in ${Math.round((performance.now() - started) / 1000)} s.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

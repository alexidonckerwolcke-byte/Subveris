import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Usage-measurement benchmark: replays defined behaviour through the real
 * extension/content.js (jsdom, simulated clock) and compares the active time it
 * reports with what the person actually did. The "truth" of each scenario is a
 * definition written by us, not an observation of real people; it shows where the
 * measurement method is exact and where it over- or under-counts by design.
 * Run by scripts/benchmark.ts (SUBVERIS_BENCH_OUT=<file> writes the numbers) and as a test.
 */
interface Scenario {
  id: string;
  description: string;
  truthMinutes: number;
  minutes: number;
  visible: boolean;
  focused: boolean;
  audible: boolean;
  /** Seconds between keyboard/mouse inputs; null = no input. */
  inputEverySeconds: number | null;
}

const SCENARIOS: Scenario[] = [
  { id: "video-focused", description: "Watching a video in a focused window, no input", truthMinutes: 40, minutes: 40, visible: true, focused: true, audible: true, inputEverySeconds: null },
  { id: "browsing", description: "Browsing with regular clicks and scrolling", truthMinutes: 20, minutes: 20, visible: true, focused: true, audible: false, inputEverySeconds: 30 },
  { id: "reading-12min", description: "Reading one page for 12 minutes without input", truthMinutes: 12, minutes: 12, visible: true, focused: true, audible: false, inputEverySeconds: null },
  { id: "walked-away", description: "Left the computer with the tab open and focused", truthMinutes: 0, minutes: 45, visible: true, focused: true, audible: false, inputEverySeconds: null },
  { id: "background-silent", description: "Tab open in the background, nothing playing", truthMinutes: 0, minutes: 30, visible: false, focused: true, audible: false, inputEverySeconds: null },
  { id: "music-background", description: "Music playing in a background tab", truthMinutes: 30, minutes: 30, visible: false, focused: true, audible: true, inputEverySeconds: null },
  { id: "second-screen", description: "Reading in a visible but unfocused window, input every 5 minutes", truthMinutes: 20, minutes: 20, visible: true, focused: false, audible: false, inputEverySeconds: 300 },
];

const sent: any[] = [];
let visibility: "visible" | "hidden" = "visible";
let focused = true;
let media: HTMLVideoElement;
let audible = false;

beforeAll(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T09:00:00"));
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  Object.defineProperty(document, "hasFocus", { configurable: true, value: () => focused });
  Object.defineProperty(window, "location", { configurable: true, value: new URL("https://www.netflix.com/browse") });
  media = document.createElement("video");
  for (const [key, get] of Object.entries({ paused: () => !audible, ended: () => false, muted: () => false, volume: () => 1, readyState: () => 4 })) {
    Object.defineProperty(media, key, { configurable: true, get });
  }
  document.body.appendChild(media);
  const storage: Record<string, unknown> = {};
  const browserStub = {
    runtime: {
      id: "bench", lastError: undefined, getURL: () => null, getManifest: () => ({ version: "bench" }), onMessage: { addListener() {} },
      sendMessage(message: any, callback?: (response: any) => void) {
        sent.push(message);
        if (message.type === "SHOULD_TRACK_USAGE") return callback?.({ track: true, subscriptionId: "sub", serviceName: "Netflix", domain: "netflix.com" });
        callback?.({ queued: true });
      },
    },
    storage: { local: { get(keys: string[], cb: (v: Record<string, unknown>) => void) { cb(Object.fromEntries(keys.map((k) => [k, storage[k]]))); }, set(v: Record<string, unknown>, cb?: () => void) { Object.assign(storage, v); cb?.(); } } },
  };
  (globalThis as any).browser = browserStub;
  (globalThis as any).chrome = browserStub;
  await import("../../extension/content.js");
});

afterAll(async () => {
  // Let the page's DOM observers run while the window still exists, so nothing fires after teardown.
  vi.useRealTimers();
  document.body.innerHTML = "";
  await new Promise((resolve) => setTimeout(resolve, 1300));
});

const reportedActiveSeconds = () => sent.filter((m) => m.type === "USAGE_HEARTBEAT").reduce((sum, m) => sum + m.event.activeSeconds, 0);

function setVisibility(next: "visible" | "hidden") {
  if (visibility === next) return;
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

function runScenario(scenario: Scenario): number {
  // Start from a clean, flushed state with the tab hidden and quiet.
  audible = false;
  setVisibility("hidden");
  vi.advanceTimersByTime(30_000);
  window.dispatchEvent(new Event("pagehide"));
  const before = reportedActiveSeconds();

  focused = scenario.focused;
  audible = scenario.audible;
  if (scenario.visible) setVisibility("visible");
  // A hidden scenario starts with the person switching away: one last input, then hidden.
  else window.dispatchEvent(new Event("keydown"));

  for (let second = 0; second < scenario.minutes * 60; second += 5) {
    if (scenario.inputEverySeconds && second > 0 && second % scenario.inputEverySeconds === 0) window.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(5000);
  }
  window.dispatchEvent(new Event("pagehide"));
  return (reportedActiveSeconds() - before) / 60;
}

describe("usage measurement benchmark (simulated behaviour)", () => {
  it("measures each scenario and writes the numbers", () => {
    const results = SCENARIOS.map((scenario) => {
      const measuredMinutes = Math.round(runScenario(scenario) * 10) / 10;
      return { ...scenario, measuredMinutes, errorMinutes: Math.round((measuredMinutes - scenario.truthMinutes) * 10) / 10 };
    });
    const totalTruth = results.reduce((s, r) => s + r.truthMinutes, 0);
    const totalMeasured = results.reduce((s, r) => s + r.measuredMinutes, 0);
    const mae = results.reduce((s, r) => s + Math.abs(r.errorMinutes), 0) / results.length;
    const summary = { scenarios: results, totalTruthMinutes: totalTruth, totalMeasuredMinutes: Math.round(totalMeasured * 10) / 10, meanAbsoluteErrorMinutes: Math.round(mae * 10) / 10 };
    if (process.env.SUBVERIS_BENCH_OUT) writeFileSync(process.env.SUBVERIS_BENCH_OUT, JSON.stringify(summary, null, 2));

    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    // Cases the method is designed to get right, within one tick.
    for (const id of ["video-focused", "browsing", "reading-12min", "background-silent", "music-background"]) {
      expect(Math.abs(byId[id].errorMinutes), id).toBeLessThanOrEqual(0.5);
    }
    // Known, bounded error: a forgotten focused tab counts at most the 15-minute presence window.
    expect(byId["walked-away"].measuredMinutes).toBeLessThanOrEqual(15.5);
  });
});

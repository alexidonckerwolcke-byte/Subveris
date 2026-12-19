// Loads extension/background.js in Node with a no-op browser API, so its pure
// detection functions can be called by tests and by scripts/benchmark.ts.
import path from "node:path";
import { pathToFileURL } from "node:url";

const listener = { addListener() {} };
const browserStub = {
  runtime: { onInstalled: listener, onStartup: listener, onMessage: listener, lastError: undefined, getManifest: () => ({ version: "0" }) },
  alarms: { create() {}, clear() {}, onAlarm: listener },
  tabs: { query() {}, onActivated: listener, onUpdated: listener, onRemoved: listener, sendMessage() {} },
  windows: { onFocusChanged: listener },
  cookies: { getAll() {} },
  downloads: { onChanged: listener, search() { return []; } },
  idle: { onStateChanged: listener, setDetectionInterval() {} },
  storage: {
    local: {
      get(_keys, callback) { callback?.({}); },
      set(_obj, callback) { callback?.(); },
      remove(_keys, callback) { callback?.(); },
    },
    onChanged: listener,
  },
  identity: { launchWebAuthFlow() {}, getRedirectURL: () => "" },
};

const loaded = new Map();

/**
 * Returns the extension's global detection functions. `file` defaults to the
 * current extension; the benchmark also passes an older copy for comparison.
 */
export async function loadExtensionBackground(file = "extension/background.js") {
  const resolved = path.resolve(file);
  if (!loaded.has(resolved)) {
    globalThis.browser ??= browserStub;
    globalThis.chrome ??= globalThis.browser;
    const quietInterval = globalThis.setInterval;
    globalThis.setInterval = () => 0;
    const names = ["buildGmailSubscriptionCandidate", "extractGmailMoney", "extractGmailFrequency", "extractGmailRenewalDate", "buildGmailListUrl", "buildCandidateReviewPayload"];
    for (const name of names) delete globalThis[name];
    try {
      await import(pathToFileURL(resolved).href);
    } finally {
      globalThis.setInterval = quietInterval;
    }
    loaded.set(resolved, Object.fromEntries(names.map((name) => [name, globalThis[name] ?? null])));
  }
  return loaded.get(resolved);
}

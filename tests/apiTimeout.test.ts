/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithRemoteFallback } from "../client/src/lib/api";

const URL_RUN = "https://project.supabase.co/functions/v1/api/marketing/autopilot/run";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("API requests that take long", () => {
  it("waits for a marketing run instead of giving up after 8 seconds", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response('{"status":"done"}', { status: 200 })), 90_000)));
    vi.stubGlobal("fetch", fetch);
    const pending = fetchWithRemoteFallback(URL_RUN, { method: "POST" });
    await vi.advanceTimersByTimeAsync(90_000);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("never sends a change twice when it times out", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetch);
    const pending = fetchWithRemoteFallback("https://project.supabase.co/functions/v1/api/subscriptions", { method: "POST" });
    await vi.advanceTimersByTimeAsync(30_000);
    const res = await pending;
    expect(res.status).toBe(504);
    expect((await res.json()).error).toContain("The server may still be working on it");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("still retries a read that times out", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetch = vi.fn(() => (++calls < 2 ? new Promise<Response>(() => {}) : Promise.resolve(new Response("{}", { status: 200 }))));
    vi.stubGlobal("fetch", fetch);
    const pending = fetchWithRemoteFallback("https://project.supabase.co/functions/v1/api/subscriptions", { method: "GET" });
    await vi.advanceTimersByTimeAsync(9_000);
    expect((await pending).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

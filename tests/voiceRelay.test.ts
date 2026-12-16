import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { attachVoiceRelay, createVoiceSession, goodbyeDelayMs } from "../server/voice-relay.js";

type Sent = Record<string, unknown>;

function session(replies: Record<string, unknown>[] = []) {
  const sent: Sent[] = [];
  const requests: any[] = [];
  let closed = 0;
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push({ url, headers: init.headers, body });
    if (body.callToken === "bad") return new Response(JSON.stringify({ error: "Invalid call token" }), { status: 401 });
    if (body.event === "setup") return new Response(JSON.stringify({ ok: true, filler: "Momentje." }));
    if (body.event === "end") return new Response(JSON.stringify({ ok: true }));
    const next = replies.shift() ?? { say: "Okay.", end: false };
    if (next.delayMs) await new Promise((resolve) => setTimeout(resolve, Number(next.delayMs)));
    return new Response(JSON.stringify(next));
  });
  const voice = createVoiceSession((message: Sent) => sent.push(message), () => { closed++; }, { apiBase: "https://ref.supabase.co/functions/v1/api/", anonKey: "anon", fetchImpl });
  return { voice, sent, requests, fetchImpl, closed: () => closed };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("voice relay session", () => {
  it("passes the call token, speaks the answer and ignores partial prompts", async () => {
    const s = session([{ say: "Two posts are waiting.", end: false }]);
    await s.voice.onMessage(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { callToken: "tok" } }));
    await s.voice.onMessage(JSON.stringify({ type: "prompt", voicePrompt: "what is wait", last: false }));
    await s.voice.onMessage(JSON.stringify({ type: "prompt", voicePrompt: "what is waiting?", last: true }));
    expect(s.requests.map((request) => request.body.event)).toEqual(["setup", "prompt"]);
    expect(s.requests[1]).toMatchObject({ url: "https://ref.supabase.co/functions/v1/api/marketing/voice/turn", body: { callToken: "tok", callSid: "CA1", text: "what is waiting?" } });
    expect(s.requests[1].headers.apikey).toBe("anon");
    expect(s.sent).toEqual([{ type: "text", token: "Two posts are waiting.", last: true }]);
  });

  it("ends the call without a token", async () => {
    const s = session();
    await s.voice.onMessage(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: {} }));
    expect(s.sent).toEqual([{ type: "end" }]);
    expect(s.closed()).toBe(1);
    expect(s.fetchImpl).not.toHaveBeenCalled();
  });

  it("ends the call when the API refuses the token", async () => {
    const s = session();
    await s.voice.onMessage(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { callToken: "bad" } }));
    expect(s.sent).toEqual([{ type: "end" }]);
  });

  it("says the filler when an answer is slow, and hangs up after the goodbye", async () => {
    vi.useFakeTimers();
    const s = session([{ say: "Autopilot ran. Bye.", end: true, delayMs: 4000 }]);
    await s.voice.onMessage(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { callToken: "tok" } }));
    const pending = s.voice.onMessage(JSON.stringify({ type: "prompt", voicePrompt: "run autopilot now", last: true }));
    await vi.advanceTimersByTimeAsync(4100);
    await pending;
    expect(s.sent).toEqual([
      { type: "text", token: "Momentje.", last: true },
      { type: "text", token: "Autopilot ran. Bye.", last: true },
    ]);
    await vi.advanceTimersByTimeAsync(goodbyeDelayMs("Autopilot ran. Bye.") + 10);
    expect(s.sent.at(-1)).toEqual({ type: "end" });
    expect(s.requests.at(-1).body.event).toBe("end");
    expect(s.closed()).toBe(1);
  });

  it("collects keypad digits until #", async () => {
    const s = session([{ say: "PIN correct.", end: false }]);
    await s.voice.onMessage(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { callToken: "tok" } }));
    for (const digit of ["4", "8", "2", "1"]) await s.voice.onMessage(JSON.stringify({ type: "dtmf", digit }));
    await s.voice.onMessage(JSON.stringify({ type: "dtmf", digit: "#" }));
    expect(s.requests.at(-1).body.text).toBe("Keypad digits: 4821");
  });

  it("reports the end once", async () => {
    const s = session();
    await s.voice.onMessage(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { callToken: "tok" } }));
    await s.voice.finish();
    await s.voice.finish();
    expect(s.requests.filter((request) => request.body.event === "end")).toHaveLength(1);
  });

  it("ignores junk", async () => {
    const s = session();
    await s.voice.onMessage("not json");
    await s.voice.onMessage(JSON.stringify({ type: "prompt", voicePrompt: "hello", last: true }));
    expect(s.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("voice relay server", () => {
  it("accepts WebSockets on /voice/relay only", async () => {
    const server = createServer((_req, res) => res.end("ok"));
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      return new Response(JSON.stringify(body.event === "prompt" ? { say: `You said: ${body.text}`, end: false } : { ok: true }));
    });
    attachVoiceRelay(server, { apiBase: "https://api.test", anonKey: "anon", fetchImpl });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const wrong = new WebSocket(`ws://127.0.0.1:${port}/other`);
      await new Promise<void>((resolve) => { wrong.on("error", () => resolve()); wrong.on("close", () => resolve()); });

      const ws = new WebSocket(`ws://127.0.0.1:${port}/voice/relay`);
      await new Promise<void>((resolve, reject) => { ws.on("open", () => resolve()); ws.on("error", reject); });
      const received: any[] = [];
      const got = new Promise<void>((resolve) => ws.on("message", (data) => { received.push(JSON.parse(String(data))); resolve(); }));
      ws.send(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { callToken: "tok" } }));
      ws.send(JSON.stringify({ type: "prompt", voicePrompt: "hello", last: true }));
      await got;
      expect(received[0]).toEqual({ type: "text", token: "You said: hello", last: true });
      const closed = new Promise<void>((resolve) => ws.on("close", () => resolve()));
      ws.close();
      await closed;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(fetchImpl.mock.calls.map((call) => JSON.parse(String(call[1].body)).event)).toEqual(["setup", "prompt", "end"]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

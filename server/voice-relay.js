// Phone assistant relay: Twilio ConversationRelay opens a WebSocket here for each
// call. Twilio turns the caller's speech into text and our text into speech; this
// relay passes each sentence to the Supabase API (/marketing/voice/turn) and speaks
// the answer. It holds no secret: the API checks the signed call token that the
// call's TwiML hands to Twilio, and does nothing without it.
import { WebSocketServer } from 'ws';

export const VOICE_RELAY_PATH = '/voice/relay';
const MAX_CALL_MS = 25 * 60 * 1000;
const FILLER_AFTER_MS = 2500;
const API_TIMEOUT_MS = 140 * 1000;
const DIGIT_PAUSE_MS = 3000;

/** How long to wait before hanging up, so the goodbye is heard first. */
export function goodbyeDelayMs(text) {
  return Math.min(15000, 1500 + String(text || '').length * 70);
}

export function createVoiceSession(send, close, options) {
  const { apiBase, anonKey, fetchImpl = fetch, log = () => {} } = options;
  let token = null;
  let callSid = null;
  let filler = 'One moment.';
  let chain = Promise.resolve();
  let digits = '';
  let digitTimer = null;
  let ended = false;
  let endTimer = null;

  async function api(body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    try {
      const response = await fetchImpl(`${apiBase.replace(/\/+$/, '')}/marketing/voice/turn`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(anonKey ? { apikey: anonKey, Authorization: `Bearer ${anonKey}` } : {}),
        },
        body: JSON.stringify({ ...body, callToken: token, callSid }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        log(`turn rejected (${response.status})`);
        return { ok: false, data };
      }
      return { ok: true, data };
    } catch (error) {
      log(`turn failed (${error && error.name === 'AbortError' ? 'timeout' : 'network'})`);
      return { ok: false, data: {} };
    } finally {
      clearTimeout(timer);
    }
  }

  function speak(text) {
    if (!text || ended) return;
    send({ type: 'text', token: text, last: true });
  }

  function hangUpAfter(text) {
    if (endTimer) return;
    endTimer = setTimeout(() => {
      send({ type: 'end' });
      finish();
    }, goodbyeDelayMs(text));
  }

  function turn(text) {
    chain = chain.then(async () => {
      if (ended || !token) return;
      // Slow answers (an action that takes a while): say something, once.
      const fillerTimer = setTimeout(() => speak(filler), FILLER_AFTER_MS);
      const result = await api({ event: 'prompt', text });
      clearTimeout(fillerTimer);
      if (!result.ok) {
        speak('Sorry, something went wrong on my side. Please try again in a minute.');
        hangUpAfter('Sorry, something went wrong on my side.');
        return;
      }
      const say = typeof result.data.say === 'string' ? result.data.say : '';
      speak(say);
      if (result.data.end === true) hangUpAfter(say);
    });
    return chain;
  }

  function flushDigits() {
    if (digitTimer) clearTimeout(digitTimer);
    digitTimer = null;
    if (!digits) return Promise.resolve();
    const text = `Keypad digits: ${digits}`;
    digits = '';
    return turn(text);
  }

  async function finish() {
    if (ended) return;
    ended = true;
    if (digitTimer) clearTimeout(digitTimer);
    if (token) await api({ event: 'end' });
    close();
  }

  async function onMessage(raw) {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!message || typeof message.type !== 'string') return;
    switch (message.type) {
      case 'setup': {
        const params = message.customParameters || {};
        token = typeof params.callToken === 'string' ? params.callToken : null;
        callSid = typeof message.callSid === 'string' ? message.callSid : null;
        if (!token) {
          log('setup without call token');
          send({ type: 'end' });
          close();
          return;
        }
        const result = await api({ event: 'setup' });
        if (!result.ok) {
          send({ type: 'end' });
          close();
          return;
        }
        if (typeof result.data.filler === 'string' && result.data.filler) filler = result.data.filler;
        return;
      }
      case 'prompt': {
        if (message.last === false) return;
        const text = typeof message.voicePrompt === 'string' ? message.voicePrompt.trim().slice(0, 1000) : '';
        if (text) await turn(text);
        return;
      }
      case 'dtmf': {
        const digit = String(message.digit || '');
        if (digit === '#') return flushDigits();
        if (/^[0-9*]$/.test(digit) && digits.length < 12) digits += digit;
        if (digitTimer) clearTimeout(digitTimer);
        digitTimer = setTimeout(() => { flushDigits(); }, DIGIT_PAUSE_MS);
        return;
      }
      case 'error':
        log('Twilio reported an error');
        return;
      default:
        return;
    }
  }

  return { onMessage, finish, get state() { return { token, callSid, ended }; } };
}

export function attachVoiceRelay(server, options) {
  if (!options.apiBase) {
    console.warn('[Voice relay] Off: no API base URL.');
    return null;
  }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const path = String(req.url || '').split('?')[0];
    if (path !== VOICE_RELAY_PATH) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => {
    // Never log what is said: only events.
    const session = createVoiceSession(
      (message) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message)); },
      () => { if (ws.readyState === ws.OPEN) ws.close(1000); },
      { ...options, log: (text) => console.log(`[Voice relay] ${text}`) },
    );
    const limit = setTimeout(() => session.finish(), MAX_CALL_MS);
    ws.on('message', (data) => { session.onMessage(data).catch(() => console.log('[Voice relay] message handling failed')); });
    ws.on('close', () => { clearTimeout(limit); session.finish(); });
    ws.on('error', () => console.log('[Voice relay] socket error'));
  });
  console.log('[Voice relay] Listening on', VOICE_RELAY_PATH);
  return wss;
}

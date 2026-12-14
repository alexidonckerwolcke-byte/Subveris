// Cross-browser compatibility shim
// Safari 15+, Firefox, and Edge use 'browser' global
// Chrome uses 'chrome' global, so provide it as 'browser' for compatibility
const browser = globalThis.browser || globalThis.chrome;
const EXTENSION_BUILD = (() => {
  try {
    return (globalThis.browser || globalThis.chrome).runtime.getManifest().version;
  } catch {
    return 'unknown';
  }
})();

let cachedAuthToken = null;
let lastForwardedAuthKey = null;
let authForwardInFlightKey = null;
let pricingScanTimer = null;
let pricingObserver = null;
let checkoutOverlapFingerprint = null;

function isExtensionContextInvalidated(error) {
  return String(error?.message || error || '').toLowerCase().includes('extension context invalidated');
}

function getRootDomain(hostname) {
  const parts = hostname.split('.');
  if (parts.length <= 2) return hostname;
  return parts.slice(-2).join('.');
}

function getSubscriptionStatus(callback) {
  if (!browser || !browser.storage || !browser.storage.local) {
    callback('free');
    return;
  }

  try {
    browser.storage.local.get(['subscription_status'], (result) => {
      if (browser.runtime.lastError) {
        if (!isExtensionContextInvalidated(browser.runtime.lastError)) console.warn('[Extension] Failed to read subscription status:', browser.runtime.lastError);
        callback('free');
        return;
      }
      const status = (result.subscription_status || 'free').toLowerCase();
      callback(status);
    });
  } catch (error) {
    if (!isExtensionContextInvalidated(error)) console.warn('[Extension] Failed to read subscription status:', error);
    callback('free');
  }
}

function isTierAllowed(status) {
  return status === 'premium' || status === 'family';
}

function pageShowsFreePlan() {
  const text = String(document.body?.innerText || document.body?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!text) return false;

  return /(?:current|your|selected|active)\s+(?:plan|tier)\s*[:\-]?\s*(?:free|basic)\b/.test(text)
    || /\b(?:free|basic)\s+(?:plan|tier)\s*(?:active|enabled|selected|account)?\b/.test(text)
    || /\bplan\s*[:\-]\s*(?:free|basic)\b/.test(text);
}

function isSubverisPage() {
  const hostname = window.location.hostname.replace(/^www\./i, '').toLowerCase();
  return hostname === 'subveris.com' || hostname.endsWith('.subveris.com') || hostname === 'localhost';
}

// Inject script to capture auth token from page context.
// Some pages or stale extension loads may not expose the resource, so fail softly.
function getInjectScriptUrl() {
  try {
    if (!browser || !browser.runtime || !browser.runtime.id || browser.runtime.id === 'invalid' || typeof browser.runtime.getURL !== 'function') {
      return null;
    }
    const injectUrl = browser.runtime.getURL('inject.js');
    if (!injectUrl || injectUrl.includes('chrome-extension://invalid/') || injectUrl.includes('moz-extension://invalid/')) {
      return null;
    }
    return injectUrl;
  } catch (error) {
    if (!isExtensionContextInvalidated(error)) {
      console.warn('[Extension] Failed to resolve inject.js URL:', error);
    }
    return null;
  }
}

const injectScriptUrl = getInjectScriptUrl();

if (injectScriptUrl && window.location.protocol !== 'file:') {
  try {
    const script = document.createElement('script');
    script.src = injectScriptUrl;
    script.onload = function() {
      this.remove();
    };
    script.onerror = function() {
      console.info('[Extension] inject.js unavailable on this page; continuing without auth bridge.');
      this.remove();
    };
    (document.head || document.documentElement).appendChild(script);
  } catch (error) {
    if (!isExtensionContextInvalidated(error)) {
      console.warn('[Extension] Failed to inject auth bridge:', error);
    }
  }
} else if (!injectScriptUrl) {
  console.info('[Extension] Auth bridge disabled because runtime.getURL is unavailable in this context.');
}

function sendMessageToBackground(message, callback) {
  if (!browser || !browser.runtime || typeof browser.runtime.sendMessage !== 'function') {
    console.warn('[Extension] browser.runtime.sendMessage unavailable in this context:', {
      browser: typeof browser,
      browserRuntime: typeof browser?.runtime,
      sendMessage: typeof browser?.runtime?.sendMessage,
    });
    if (callback) callback(null);
    return false;
  }

  try {
    browser.runtime.sendMessage(message, (response) => {
      try {
        if (browser.runtime.lastError) {
          const message = String(browser.runtime.lastError.message || browser.runtime.lastError);
          const isClosedPort = message.toLowerCase().includes('message port closed');
          if (!isExtensionContextInvalidated(browser.runtime.lastError) && !isClosedPort) {
            console.warn('[Extension] Background message error:', browser.runtime.lastError);
          } else if (isClosedPort) {
            console.info('[Extension] Background message ended during extension reload or duplicate auth update.');
          }
          if (callback) callback(null, browser.runtime.lastError);
          return;
        }
        if (callback) callback(response);
      } catch (error) {
        if (!isExtensionContextInvalidated(error)) {
          console.warn('[Extension] Failed to process background response:', error);
        }
      }
    });
    return true;
  } catch (e) {
    if (!isExtensionContextInvalidated(e)) {
      console.warn('[Extension] Failed to send message to background:', e);
    }
    if (callback) callback(null, e);
    return false;
  }
}

try {
  browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request?.type === 'GMAIL_SCAN_EVENT' && isSubverisPage()) {
    console.info(`[Subveris Gmail Scan] ${request.event}`, request.details || {});
    if (request.event === 'authorization_restored') {
      window.postMessage({ type: 'SUBVERIS_GMAIL_AUTHORIZATION_RESTORED' }, window.location.origin);
    }
    if (request.event === 'reauthorization_required') {
      window.postMessage({ type: 'SUBVERIS_GMAIL_REAUTHORIZATION_REQUIRED', details: request.details || {} }, window.location.origin);
    }
    if (request.event === 'review_queue_sync_succeeded') {
      window.postMessage({ type: 'SUBVERIS_DETECTED_SUBSCRIPTIONS_UPDATED' }, window.location.origin);
    }
    return false;
  }

  if (request?.type === 'GET_GMAIL_STATUS' && isSubverisPage()) {
    browser.storage.local.get(['gmailAuthToken'], (result) => {
      sendResponse({ authorized: Boolean(result.gmailAuthToken) });
    });
    return true;
  }

  if (!request || request.type !== 'GET_AUTH_TOKEN') {
    return false;
  }

  try {
    const rawTokenData = localStorage.getItem('supabase.auth.token');
    let token = null;
    let userId = localStorage.getItem('supabaseUserUUID');

    if (rawTokenData) {
      const parsed = JSON.parse(rawTokenData);
      token = parsed?.session?.access_token || parsed?.access_token || null;
      if (!userId) userId = parsed?.session?.user?.id || parsed?.user?.id || null;
    }

    if (!token) {
      token = localStorage.getItem('supabase_auth_token');
    }

    sendResponse({
      token,
      userId,
      apiUrl: localStorage.getItem('subverisApiUrl') || null
    });
    return true;
  } catch (error) {
    console.warn('[Extension] Failed to read auth state on GET_AUTH_TOKEN request:', error);
    sendResponse({ token: null, userId: null, apiUrl: null });
    return true;
  }
});
} catch (error) {
  if (!isExtensionContextInvalidated(error)) {
    console.warn('[Extension] Failed to register runtime message listener:', error);
  }
}

// Listen for messages from the injected script (page context) and forward/store token
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (!event.data) return;

  if (event.data.type === 'SUBVERIS_GMAIL_STATUS' && isSubverisPage()) {
    sendMessageToBackground({ type: 'GET_GMAIL_STATUS' }, (response, error) => {
      window.postMessage({
        type: 'SUBVERIS_GMAIL_STATUS_RESULT',
        requestId: event.data.requestId || null,
        authorized: Boolean(response?.authorized),
        error: error?.message || null,
      }, window.location.origin);
    });
    return;
  }

  if (event.data.type === 'SUBVERIS_DISCONNECT_GMAIL' && isSubverisPage()) {
    sendMessageToBackground({ type: 'DISCONNECT_GMAIL' }, (response) => {
      window.postMessage({
        type: 'SUBVERIS_DISCONNECT_GMAIL_RESULT',
        requestId: event.data.requestId || null,
        response: response || { success: false },
      }, window.location.origin);
    });
    return;
  }

  if (event.data.type === 'SUBVERIS_CONNECT_GMAIL' && isSubverisPage()) {
    console.info('[Subveris Gmail] Authorization requested from Settings');
    sendMessageToBackground({ type: 'authorizeGmail' }, (response, error) => {
      console.info('[Subveris Gmail] Authorization result:', response?.success ? 'authorized' : (response?.error || error?.message || 'failed'));
      window.postMessage({
        type: 'SUBVERIS_CONNECT_GMAIL_RESULT',
        requestId: event.data.requestId || null,
        response: response || { success: false, error: error?.message || 'Extension authorization failed' },
      }, window.location.origin);
    });
    return;
  }

  if (event.data.type === 'SUBVERIS_AUTH_LOGOUT') {
    const loggedOutUserId = event.data.userId || null;
    cachedAuthToken = null;
    sendMessageToBackground({ type: 'SUBVERIS_AUTH_LOGOUT', userId: loggedOutUserId }, (response, err) => {
      if (err) console.warn('[Extension] Failed to clear logged-out account:', err);
      else console.log('[Extension] Cleared stored Subveris account state:', response);
    });
    return;
  }

  if (event.data.type !== 'SUBVERIS_AUTH_TOKEN') return;

  const token = event.data.token || null;
  const userId = event.data.userId || null;
  console.log('[Extension] Received SUBVERIS_AUTH_TOKEN from page. Forwarding to background and storing locally.');

  if (token) {
    cachedAuthToken = token;
  }

  const csrfToken = crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const apiUrl = localStorage.getItem('subverisApiUrl') || null;
  const authKey = `${userId || ''}:${token || ''}:${apiUrl || ''}`;
  if (authKey === lastForwardedAuthKey || authKey === authForwardInFlightKey) {
    return;
  }
  authForwardInFlightKey = authKey;

  setTimeout(() => {
    const success = sendMessageToBackground({ type: 'SUBVERIS_AUTH_TOKEN', token, userId, apiUrl, csrfToken }, (response, err) => {
      authForwardInFlightKey = null;
      if (err) {
        if (isExtensionContextInvalidated(err)) {
          console.info('[Extension] Auth token sync skipped because the extension context was reloaded.');
        } else {
          console.error('[Extension] SUBVERIS_AUTH_TOKEN message failed:', err.message || err);
        }
      } else {
        if (response?.success) lastForwardedAuthKey = authKey;
        console.log('[Extension] Background script storage response:', {
          success: response?.success === true,
          stored: response?.stored === true,
          status: response?.status || null,
        });
      }
    });

    if (!success) {
      if (isExtensionContextInvalidated(new Error('Background message failed to send.'))) {
        console.info('[Extension] Background message was deferred because the extension context was invalidated.');
      } else {
        console.error('[Extension] SUBVERIS_AUTH_TOKEN message could not be sent. Reload the page after reloading the extension.');
      }
    }
  }, 100);
});

// Get auth token from browser storage (set by inject script via background)
function getAuthToken() {
  return new Promise((resolve) => {
    if (!browser || !browser.storage || !browser.storage.local) {
      console.warn('[Extension] browser.storage.local unavailable in this context');
      return resolve(null);
    }

    try {
      browser.storage.local.get(['authToken'], (result) => {
        if (browser.runtime.lastError) {
          if (!isExtensionContextInvalidated(browser.runtime.lastError)) console.warn('[Extension] Failed to read auth token:', browser.runtime.lastError);
          resolve(null);
          return;
        }
        console.log('[Extension] Auth token check:', result.authToken ? 'FOUND' : 'NOT FOUND');
        if (result.authToken) cachedAuthToken = result.authToken;
        resolve(result.authToken);
      });
    } catch (error) {
      if (!isExtensionContextInvalidated(error)) console.warn('[Extension] Failed to read auth token:', error);
      resolve(null);
    }
  });
}

// ---------------------------------------------------------------------------
// Activity tracking (extension 1.5+)
//
// Only runs on sites that belong to a subscription the user tracks in
// Subveris. Every 5 seconds the current state is classified:
//   active     - tab in front of a focused window: being on the page is use,
//                even without scrolling or clicking (reading, watching), for
//                up to 15 minutes after the last mouse/keyboard/scroll/touch
//                input; tab visible in a window that is not focused: 60 s
//                after the last input; or audible media playing (music in a
//                background tab is real use of a music service)
//   idle       - tab visible past those limits with nothing playing (a tab
//                left open and forgotten)
//   background - tab hidden and silent (never counted as use)
// Time is reported once a minute and when the tab is hidden or closed.
// ---------------------------------------------------------------------------
const USAGE_TICK_MS = 5000;
const USAGE_FLUSH_MS = 60 * 1000;
const USAGE_INPUT_WINDOW_MS = 60 * 1000;
const USAGE_PRESENCE_WINDOW_MS = 15 * 60 * 1000;
const USAGE_MAX_TICK_GAP_MS = 15 * 1000;

const usageTracker = {
  target: null,
  lastInputAt: Date.now(),
  lastTickAt: Date.now(),
  lastFlushAt: Date.now(),
  dayKey: null,
  activeMs: 0,
  idleMs: 0,
  backgroundMs: 0,
  lastVisible: null,
  lastFocused: null,
  tickTimer: null,
  stopped: false,
};

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createUsageEventId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function isAudibleMediaPlaying() {
  try {
    return Array.from(document.querySelectorAll('video, audio')).some((media) =>
      !media.paused && !media.ended && !media.muted && media.volume > 0 && media.readyState > 2);
  } catch {
    return false;
  }
}

function classifyUsageState(now) {
  if (isAudibleMediaPlaying()) return 'active';
  if (document.visibilityState !== 'visible') return 'background';
  return isPresentOnPage(now) ? 'active' : 'idle';
}

// Is someone on this visible page? In front of a focused window, being there
// counts without touching anything; otherwise only right after input.
function isPresentOnPage(now, wasFocused = null) {
  const focused = wasFocused ?? (typeof document.hasFocus === 'function' ? document.hasFocus() : true);
  const limit = focused ? USAGE_PRESENCE_WINDOW_MS : USAGE_INPUT_WINDOW_MS;
  return now - usageTracker.lastInputAt <= limit;
}

function accumulateUsage(now = Date.now()) {
  if (!usageTracker.target || usageTracker.stopped) return;
  // A long gap means the computer slept or the tab was frozen: that time is
  // unknown, so only a short slice of it is attributed to the current state.
  const elapsed = Math.max(0, Math.min(now - usageTracker.lastTickAt, USAGE_MAX_TICK_GAP_MS));
  usageTracker.lastTickAt = now;
  const today = localDateKey(new Date(now));
  if (usageTracker.dayKey && usageTracker.dayKey !== today) {
    // Midnight: close yesterday's numbers before counting today's.
    flushUsage(false);
  }
  usageTracker.dayKey = today;
  const visibleNow = document.visibilityState === 'visible';
  const wasVisible = usageTracker.lastVisible;
  const wasFocused = usageTracker.lastFocused;
  usageTracker.lastVisible = visibleNow;
  usageTracker.lastFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
  let state = classifyUsageState(now);
  // The slice since the last tick happened before a tab switch, so judge it
  // by how the tab was then: coming back must not count the time away as use,
  // and leaving must not turn the last seconds spent here into background.
  if (wasVisible === false && visibleNow && !isAudibleMediaPlaying()) state = 'background';
  if (wasVisible === true && !visibleNow && state === 'background') {
    state = isPresentOnPage(now, wasFocused) ? 'active' : 'idle';
  }
  if (state === 'active') usageTracker.activeMs += elapsed;
  else if (state === 'idle') usageTracker.idleMs += elapsed;
  else usageTracker.backgroundMs += elapsed;
}

function stopUsageTracking() {
  usageTracker.stopped = true;
  if (usageTracker.tickTimer) clearInterval(usageTracker.tickTimer);
  usageTracker.tickTimer = null;
}

function flushUsage(final) {
  if (!usageTracker.target || usageTracker.stopped) return;
  const activeSeconds = Math.round(usageTracker.activeMs / 1000);
  const idleSeconds = Math.round(usageTracker.idleMs / 1000);
  // A hidden, silent tab is not use, so its time is not reported at all.
  usageTracker.backgroundMs = 0;
  if (activeSeconds <= 0 && idleSeconds <= 0) return;

  const usageDate = usageTracker.dayKey || localDateKey();
  usageTracker.activeMs = 0;
  usageTracker.idleMs = 0;
  usageTracker.backgroundMs = 0;
  usageTracker.lastFlushAt = Date.now();

  // Sent right away, with no storage read first: when the tab is closing,
  // anything asynchronous here would never finish. The background script
  // decides when a visit counts as a use (see markUsageSession there).
  const sessionCandidate = activeSeconds > 0;
  const event = {
    eventId: createUsageEventId(),
    subscriptionId: usageTracker.target.subscriptionId,
    domain: usageTracker.target.domain,
    serviceUrl: window.location.origin,
    usageDate,
    activeSeconds,
    idleSeconds,
    backgroundSeconds: 0,
    sessionCandidate,
    final: Boolean(final),
  };
  sendMessageToBackground({ type: 'USAGE_HEARTBEAT', event }, (response, error) => {
    if (error && isExtensionContextInvalidated(error)) stopUsageTracking();
  });
}

function markUserInput() {
  usageTracker.lastInputAt = Date.now();
}

function startUsageTracking() {
  if (isSubverisPage() || window.top !== window) return;
  sendMessageToBackground({ type: 'SHOULD_TRACK_USAGE', hostname: window.location.hostname }, (response) => {
    if (!response?.track || !response.subscriptionId) {
      const reasons = {
        plan: 'usage tracking needs an active Premium or Family plan',
        'no-subscriptions-loaded': 'the extension has no subscriptions yet; sign in on Subveris and add one',
        'not-a-subscription': 'this site does not match any subscription in Subveris; add it there, with its website',
      };
      console.log(`[Extension] Not measuring use on this page: ${reasons[response?.reason] || response?.reason || 'no answer from the extension'}.`);
      return;
    }
    usageTracker.target = {
      subscriptionId: response.subscriptionId,
      serviceName: response.serviceName,
      domain: response.domain,
    };
    const now = Date.now();
    usageTracker.lastTickAt = now;
    usageTracker.lastFlushAt = now;
    usageTracker.lastInputAt = now;
    usageTracker.dayKey = localDateKey();
    usageTracker.lastVisible = document.visibilityState === 'visible';
    console.log(`[Extension] Measuring active use of ${response.serviceName} on this page.`);

    ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'].forEach((eventName) => {
      window.addEventListener(eventName, markUserInput, { passive: true, capture: true });
    });
    window.addEventListener('focus', markUserInput);

    usageTracker.tickTimer = setInterval(() => {
      const tickNow = Date.now();
      accumulateUsage(tickNow);
      if (tickNow - usageTracker.lastFlushAt >= USAGE_FLUSH_MS) flushUsage(false);
    }, USAGE_TICK_MS);

    document.addEventListener('visibilitychange', () => {
      accumulateUsage();
      if (document.visibilityState === 'hidden') flushUsage(true);
      else markUserInput();
    });
    window.addEventListener('pagehide', () => {
      accumulateUsage();
      flushUsage(true);
    });
  });
}

function showSubscriptionOverlapWarning(merchantName, matches, emailStatus) {
  const hostId = 'subveris-subscription-overlap-warning';
  if (document.getElementById(hostId)) return;

  const host = document.createElement('div');
  host.id = hostId;
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    .panel {
      position: fixed; z-index: 2147483647; top: 16px; right: 16px;
      box-sizing: border-box; width: min(390px, calc(100vw - 32px));
      padding: 18px; border: 1px solid #d5d9e2; border-radius: 12px;
      background: #fff; color: #172033; box-shadow: 0 8px 32px #0003;
      font: 14px/1.45 system-ui, sans-serif;
    }
    .title { margin: 0 28px 8px 0; font-size: 16px; font-weight: 700; }
    .message { margin: 0 0 12px; }
    .matches { margin: 0 0 14px; padding-left: 20px; }
    .actions { display: flex; align-items: center; gap: 12px; }
    .link { color: #155eef; font-weight: 600; text-decoration: none; }
    .dismiss {
      position: absolute; top: 10px; right: 10px; border: 0; background: transparent;
      color: #475467; font: inherit; font-size: 20px; cursor: pointer;
    }
  `;
  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.setAttribute('role', 'status');
  const dismiss = document.createElement('button');
  dismiss.className = 'dismiss';
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Dismiss subscription overlap warning');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => host.remove());
  const title = document.createElement('h2');
  title.className = 'title';
  title.textContent = 'You may already have a similar subscription';
  const message = document.createElement('p');
  message.className = 'message';
  message.textContent = `Before subscribing to ${merchantName}, check whether you still need it. You already track:`;
  const list = document.createElement('ul');
  list.className = 'matches';
  for (const match of matches.slice(0, 5)) {
    const item = document.createElement('li');
    item.textContent = String(match.name || 'Another subscription');
    list.appendChild(item);
  }
  const actions = document.createElement('div');
  actions.className = 'actions';
  const link = document.createElement('a');
  link.className = 'link';
  link.href = 'https://subveris.com/subscriptions';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Review my subscriptions';
  actions.appendChild(link);
  const emailNotice = document.createElement('p');
  emailNotice.className = 'message';
  emailNotice.textContent = emailStatus === 'sent'
    ? 'We also emailed you a reminder.'
    : emailStatus === 'disabled'
      ? 'Email alerts are turned off in your notification preferences.'
      : 'We could not send the email reminder this time.';
  panel.append(dismiss, title, message, list, actions);
  panel.appendChild(emailNotice);
  shadow.append(style, panel);
  (document.body || document.documentElement).appendChild(host);
}

function detectSubscriptionOverlapCheckout() {
  if (isSubverisPage() || !globalThis.SubverisCheckoutDetection || !document.body) return;

  const detection = globalThis.SubverisCheckoutDetection.detectCheckout({
    hostname: window.location.hostname,
    pathname: window.location.pathname,
    title: document.title,
    text: String(document.body.innerText || '').slice(0, 12000),
  });
  if (!detection) return;
  const fingerprint = `${detection.merchantDomain}:${detection.merchantName.toLowerCase()}:${detection.category}`;
  if (checkoutOverlapFingerprint === fingerprint) return;
  checkoutOverlapFingerprint = fingerprint;

  getSubscriptionStatus((status) => {
    if (!isTierAllowed(status)) return;
    sendMessageToBackground({ type: 'CHECKOUT_OVERLAP', payload: detection }, (response, error) => {
      if (response?.success && response.alert && Array.isArray(response.matches) && response.matches.length) {
        showSubscriptionOverlapWarning(detection.merchantName, response.matches, response.emailStatus);
      } else if (error || (response && !response.success)) {
        console.warn('[Extension] Could not check this checkout for category overlap:', response?.error || error);
      }
    });
  });
}

// Subscription service mapping
const SUBSCRIPTION_MAPPING = {
  'netflix.com': 'Netflix',
  'spotify.com': 'Spotify Premium',
  'amazon.com': 'Amazon Prime',
  'disneyplus.com': 'Disney Plus',
  'youtube.com': 'YouTube Premium',
  'hbomax.com': 'HBO Max',
  'tinder.com': 'Tinder Gold',
  'linkedin.com': 'LinkedIn Premium',
  'hellofresh.com': 'HelloFresh',
  'icloud.com': 'iCloud',
  'canva.com': 'Canva Pro',
  'microsoft.com': 'Microsoft 365',
  'nordvpn.com': 'NordVPN',
  'playstation.com': 'PlayStation Plus',
  'xbox.com': 'Xbox Game Pass',
  'audible.com': 'Audible',
  'readly.com': 'Readly',
  'duolingo.com': 'Duolingo Plus',
  'viaplay.com': 'Viaplay',
  'adobe.com': 'Adobe'
};

function getServiceNameFromDomain(domain) {
  const normalized = domain.replace(/^www\./, '').toLowerCase();
  for (const [domainKey, serviceName] of Object.entries(SUBSCRIPTION_MAPPING)) {
    if (normalized.includes(domainKey.replace(/^www\./, ''))) {
      return serviceName;
    }
  }
  return null;
}

function detectAndTrackSubscription() {
  if (isSubverisPage()) return;
  if (pageShowsFreePlan()) {
    console.log('[Extension] Skipping detection; provider account is on a free plan.');
    return;
  }
  getSubscriptionStatus((status) => {
    if (!isTierAllowed(status)) {
      return;
    }

    const domain = window.location.hostname.replace(/^www\./i, '').toLowerCase();
    const serviceName = getServiceNameFromDomain(domain) || domain;

    sendMessageToBackground({
      type: 'CHECK_SERVICE_SESSION',
      domain
    }, (response) => {
      if (!response?.authenticated) {
        console.log('[Extension] Skipping detection; no active service session:', domain);
        return;
      }
      console.log('[Extension] Authenticated service session found; checking only for an existing Subveris subscription:', serviceName);
    });
  });
}

function saveDiscoveredPrice(priceData) {
  if (!priceData || isSubverisPage()) {
    return;
  }

  const domain = window.location.hostname.replace(/^www\./i, '').toLowerCase();
  const payload = {
    domain,
    discoveredDomains: [domain],
    serviceName: getServiceNameFromDomain(domain),
    detectedPrice: typeof priceData.price === 'number' ? priceData.price : null,
    detectedPlanName: priceData.planLabel || null,
    detectedBillingCycle: priceData.detectedBillingCycle || null,
    detectedRenewalDate: priceData.detectedRenewalDate || null,
    currency: priceData.currency || null,
    frequency: priceData.frequency || null,
    source: priceData.source || 'content-dom-scan',
    hostname: window.location.hostname,
  };

  try {
    browser.storage.local.set({
      detectedSubscription: payload,
      lastDetectedSubscriptionAt: Date.now()
    }, () => {
      if (browser.runtime.lastError) {
        if (!isExtensionContextInvalidated(browser.runtime.lastError)) console.warn('[Extension] Failed to store detected subscription:', browser.runtime.lastError);
        return;
      }
      console.log('[Extension] Saved detected subscription payload:', payload);
    });
  } catch (error) {
    if (!isExtensionContextInvalidated(error)) console.warn('[Extension] Failed to store detected subscription:', error);
  }

  sendMessageToBackground({ type: 'PRICE_DISCOVERY', payload }, () => {});
}

// ---------------------------------------------------------------------------
// Price discovery on provider pages (English, Dutch, French and German)
//
// A page counts as a subscription page only when it shows a price, a billing
// period, a plan or subscription word and a renewal date. Dates become
// YYYY-MM-DD without a time zone, so a renewal date never moves a day.
// ---------------------------------------------------------------------------
const PRICE_MONTHS = {
  // English
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
  // Dutch
  januari: 1, februari: 2, maart: 3, mrt: 3, mei: 5, juni: 6, juli: 7, augustus: 8, oktober: 10, okt: 10,
  // French
  janvier: 1, janv: 1, 'février': 2, fevrier: 2, 'févr': 2, fevr: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6,
  juillet: 7, juil: 7, 'août': 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, 'décembre': 12, decembre: 12, 'déc': 12,
  // German
  januar: 1, 'jänner': 1, jaenner: 1, februar: 2, 'märz': 3, maerz: 3, 'mär': 3, dezember: 12, dez: 12,
};
const PRICE_MONTH_NAMES = Object.keys(PRICE_MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

// Words that introduce the next renewal or billing date.
const RENEWAL_PHRASES = [
  // English
  'next billing date', 'next billing', 'billing date', 'next payment date', 'next payment', 'next bill', 'next charge',
  'next invoice', 'renewal date', 'next renewal', 'renews on', 'renews', 'will renew on', 'subscription renews',
  'subscription ends', 'expires on', 'ends on',
  // Dutch
  'volgende betaaldatum', 'volgende factuurdatum', 'volgende betaling', 'volgende factuur', 'volgende afschrijving',
  'volgende facturering', 'betaaldatum', 'factuurdatum', 'verlengingsdatum', 'wordt verlengd op', 'verlengd op',
  'verlengt op', 'vernieuwd op', 'vervaldatum', 'loopt af op', 'eindigt op',
  // French
  'prochaine date de facturation', 'prochaine facturation', 'prochain paiement', 'prochain prélèvement',
  'prochaine facture', 'date de facturation', 'date de renouvellement', 'se renouvelle le', 'sera renouvelé le',
  'renouvellement le', 'expire le', 'prend fin le',
  // German
  'nächstes zahlungsdatum', 'nächste zahlung', 'nächste abrechnung', 'nächste rechnung', 'nächste abbuchung',
  'abrechnungsdatum', 'verlängerungsdatum', 'verlängert sich am', 'verlängerung am', 'läuft ab am', 'endet am',
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const RENEWAL_PHRASE_PATTERN = RENEWAL_PHRASES
  .slice()
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');

function formatDateKey(year, month, day) {
  if (!(year >= 2000 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1) return null; // e.g. 31 February
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthFromName(name) {
  const key = String(name || '').toLowerCase().replace(/\.$/, '');
  return PRICE_MONTHS[key] || null;
}

// A date without a year is the next time that day comes round.
function withInferredYear(month, day, today = new Date()) {
  const year = today.getFullYear();
  const thisYear = formatDateKey(year, month, day);
  const todayKey = formatDateKey(year, today.getMonth() + 1, today.getDate());
  if (thisYear && todayKey && thisYear >= todayKey) return thisYear;
  return formatDateKey(year + 1, month, day);
}

/**
 * Reads one date written in English, Dutch, French or German, or as numbers.
 * Numbers are read day first (14/01/2027), except on US English pages
 * (01/14/2027) and whenever only one order makes a valid date.
 */
function parseLocalizedDate(raw, options = {}) {
  const text = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return null;
  const today = options.today || new Date();
  const monthFirst = Boolean(options.monthFirst);

  // Every way a date can be written; the one that starts first in the text wins.
  const readers = [
    [/(\d{4})-(\d{1,2})-(\d{1,2})/, (m) => formatDateKey(Number(m[1]), Number(m[2]), Number(m[3]))],
    [/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/, (m) => {
      const first = Number(m[1]);
      const second = Number(m[2]);
      let year = Number(m[3]);
      if (year < 100) year += 2000;
      const swap = (monthFirst && first <= 12) || second > 12;
      return swap ? formatDateKey(year, first, second) : formatDateKey(year, second, first);
    }],
    // 14 januari 2027, 14. Januar 2027, 1er janvier 2027, 14 jan
    [new RegExp(`(\\d{1,2})(?:er|e|st|nd|rd|th)?\\.?\\s+(${PRICE_MONTH_NAMES})\\.?(?:,?\\s+(\\d{4}))?(?![\\p{L}])`, 'iu'), (m) => {
      const month = monthFromName(m[2]);
      if (!month) return null;
      return m[3] ? formatDateKey(Number(m[3]), month, Number(m[1])) : withInferredYear(month, Number(m[1]), today);
    }],
    // January 14, 2027 / Jan 14 2027 / January 14
    [new RegExp(`(?<![\\p{L}])(${PRICE_MONTH_NAMES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?!\\d)`, 'iu'), (m) => {
      const month = monthFromName(m[1]);
      if (!month) return null;
      return m[3] ? formatDateKey(Number(m[3]), month, Number(m[2])) : withInferredYear(month, Number(m[2]), today);
    }],
  ];
  let best = null;
  for (const [pattern, read] of readers) {
    const m = text.match(pattern);
    if (!m) continue;
    const value = read(m);
    if (value && (!best || m.index < best.index)) best = { index: m.index, value };
  }
  return best ? best.value : null;
}

// Kept for older callers: a date string in, YYYY-MM-DD (or null) out.
function normalizeDetectedDate(rawDate) {
  return parseLocalizedDate(rawDate);
}

function detectRenewalDate(text, options = {}) {
  const normalizedText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalizedText) return null;
  const pattern = new RegExp(`(?:^|[^\\p{L}])(?:${RENEWAL_PHRASE_PATTERN})(?![\\p{L}])`, 'giu');
  let match;
  while ((match = pattern.exec(normalizedText))) {
    // The date follows within a few words ("op", "le", "am", a weekday, a colon).
    const after = normalizedText.slice(match.index + match[0].length, match.index + match[0].length + 48);
    const date = parseLocalizedDate(after, options);
    if (date) return date;
  }
  return null;
}

const YEARLY_WORDS = /(?:\/\s*(?:year|yr|y|jaar|jr|an|année|jahr)\b|\b(?:per|a|par|pro|p\.)\s*(?:year|jaar|an|année|jahr)\b|\b(?:yearly|annually|annual|jaarlijks|annuel(?:le)?|annuellement|jährlich|jaehrlich)\b)/iu;
const MONTHLY_WORDS = /(?:\/\s*(?:month|months|mo|m|maand|mnd|mois|monat|mon)\b|\b(?:per|a|par|pro|p\.)\s*(?:month|maand|mois|monat)\b|\b(?:monthly|maandelijks|mensuel(?:le)?|mensuellement|monatlich)\b)/iu;

function detectBillingCycle(text) {
  const normalizedText = String(text || '');
  if (YEARLY_WORDS.test(normalizedText) && !MONTHLY_WORDS.test(normalizedText)) return 'yearly';
  if (MONTHLY_WORDS.test(normalizedText)) return 'monthly';
  if (YEARLY_WORDS.test(normalizedText)) return 'yearly';
  return 'monthly';
}

// €13.99, € 13,99, 13,99 €, 13.99 EUR, EUR 13,99, $15.99, £9.99
const PRICE_PATTERN = /(?:(€|£|\$|eur|usd|gbp)\s?(\d{1,4}(?:[.,]\d{1,2})?)(?![\d])|(\d{1,4}(?:[.,]\d{1,2})?)\s?(€|£|\$|eur|usd|gbp)(?![a-z]))/giu;

function findPrices(text) {
  const prices = [];
  let match;
  PRICE_PATTERN.lastIndex = 0;
  while ((match = PRICE_PATTERN.exec(text))) {
    const symbol = (match[1] || match[4] || '').toLowerCase();
    const amount = parseFloat(String(match[2] || match[3]).replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const currency = symbol === 'eur' ? '€' : symbol === 'usd' ? '$' : symbol === 'gbp' ? '£' : symbol;
    prices.push({ amount, currency, index: match.index, end: match.index + match[0].length });
  }
  return prices;
}

const PLAN_PATTERN = /\b((?:premium|pro|plus|business|family|enterprise|standard|ultimate|gold|platinum)\s+(?:plan|tier|membership|subscription)|active subscription|subscription plan|billing plan)\b/i;
const SUBSCRIPTION_WORDS = /(?:^|[^\p{L}])(subscription|membership|abonnement(?:sgegevens|svorm|en)?|lidmaatschap|forfait|formule|mitgliedschaft|abo)(?![\p{L}])/iu;
const TIER_PATTERN = /(?:^|[^\p{L}])(premium|standaard|standard|basis|basic|essentiel|individual|individueel|duo|family|familie|famille|student|étudiant|plus|pro)(?:\s+(?:met|with|avec|mit)\s+(?:reclame|ads|pub|publicité|werbung))?(?![\p{L}])/iu;

/**
 * Reads a subscription price from page text. Returns null unless the page
 * shows a price, a billing period, a plan or subscription word and a renewal
 * date. Exported for tests.
 */
function extractSubscriptionPriceFromText(bodyText, options = {}) {
  const normalizedText = String(bodyText || '').replace(/\s+/g, ' ').trim();
  if (!normalizedText) return null;

  const prices = findPrices(normalizedText);
  if (!prices.length) return null;

  // Prefer the price written right before its period ("13,99 €/maand", "€9.99 per month").
  const withPeriod = prices.find((price) => {
    const next = normalizedText.slice(price.end, price.end + 16);
    return MONTHLY_WORDS.test(next) || YEARLY_WORDS.test(next);
  });
  const chosen = withPeriod || prices[0];
  const periodText = withPeriod ? normalizedText.slice(chosen.end, chosen.end + 16) : normalizedText;
  const hasPeriod = MONTHLY_WORDS.test(normalizedText) || YEARLY_WORDS.test(normalizedText);
  if (!hasPeriod) return null;

  const planMatch = normalizedText.match(PLAN_PATTERN);
  const subscriptionWord = normalizedText.match(SUBSCRIPTION_WORDS);
  if (!planMatch && !subscriptionWord) return null;

  const detectedRenewalDate = detectRenewalDate(normalizedText, options);
  if (!detectedRenewalDate) return null;

  const detectedBillingCycle = detectBillingCycle(periodText);
  let planLabel = planMatch ? planMatch[1] : null;
  if (!planLabel) {
    const tier = normalizedText.match(TIER_PATTERN);
    planLabel = tier ? tier[0].replace(/^[^\p{L}]+/u, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : 'Subscription';
  }

  return {
    price: chosen.amount,
    currency: chosen.currency,
    frequency: detectedBillingCycle === 'yearly' ? '/yr' : '/mo',
    detectedBillingCycle,
    detectedRenewalDate,
    planLabel,
  };
}

globalThis.subverisPriceDiscovery = { parseLocalizedDate, detectRenewalDate, detectBillingCycle, extractSubscriptionPriceFromText };

function pageIsUsEnglish() {
  const lang = String(document.documentElement?.lang || navigator.language || '').toLowerCase();
  return lang === 'en-us' || lang === 'en_us';
}

function extractSubscriptionPriceData() {
  const bodyText = document.body?.innerText || document.body?.textContent || '';
  const found = extractSubscriptionPriceFromText(bodyText, { monthFirst: pageIsUsEnglish() });
  if (!found) return null;
  return {
    domain: window.location.hostname.replace(/^www\./i, ''),
    ...found,
    detectedAt: Date.now(),
    source: 'content-dom-scan',
  };
}

function scanForSubscriptionPricing() {
  if (isSubverisPage()) return;
  getSubscriptionStatus((status) => {
    if (!isTierAllowed(status)) {
      return;
    }

    const priceData = extractSubscriptionPriceData();
    if (!priceData) {
      detectSubscriptionOverlapCheckout();
      return;
    }

    console.log('[Extension] Detected pricing signal:', priceData);
    saveDiscoveredPrice(priceData);
    detectSubscriptionOverlapCheckout();
  });
}

function observePricingChanges() {
  if (!document.body || pricingObserver) {
    return;
  }

  pricingObserver = new MutationObserver(() => {
    if (pricingScanTimer) {
      clearTimeout(pricingScanTimer);
    }

    pricingScanTimer = window.setTimeout(() => {
      scanForSubscriptionPricing();
      detectSubscriptionOverlapCheckout();
    }, 1200);
  });

  pricingObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  });
}

// Log when script starts
console.log(`[Extension] Content script loaded on: ${window.location.hostname} (build ${EXTENSION_BUILD})`);

// Initialize auth token immediately
getAuthToken().then((token) => {
  if (token) {
    console.log('[Extension] Auth token loaded on page load');
  } else {
    console.log('[Extension] No auth token available yet - will check at unload');
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    detectAndTrackSubscription();
    detectSubscriptionOverlapCheckout();
    scanForSubscriptionPricing();
    observePricingChanges();
  });
} else {
  detectAndTrackSubscription();
  detectSubscriptionOverlapCheckout();
  scanForSubscriptionPricing();
  observePricingChanges();
}

startUsageTracking();

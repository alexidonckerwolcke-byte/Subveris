// Cross-browser compatibility shim
// Safari 15+, Firefox, and Edge use 'browser' global
// Chrome uses 'chrome' global, so provide it as 'browser' for compatibility
const browser = globalThis.browser || globalThis.chrome;
const EXTENSION_BUILD = '1.4.0';

let startTime = Date.now();
let cachedAuthToken = null;
let lastForwardedAuthKey = null;
let authForwardInFlightKey = null;
let pricingScanTimer = null;
let pricingObserver = null;
let usageSessionActive = null;
let checkoutOverlapFingerprint = null;

const USAGE_SESSION_INACTIVITY_MS = 30 * 60 * 1000;

function initializeUsageSession() {
  if (isSubverisPage()) return;
  const domain = getRootDomain(window.location.hostname);
  const key = `subveris-usage-activity:${domain}`;
  const now = Date.now();

  try {
    browser.storage.local.get([key], (result) => {
      const lastActivity = Number(result?.[key] || 0);
      usageSessionActive = !lastActivity || now - lastActivity >= USAGE_SESSION_INACTIVITY_MS;
      browser.storage.local.set({ [key]: now });
    });
  } catch {
    usageSessionActive = true;
  }
}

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
          console.error('[Extension] ❌ SUBVERIS_AUTH_TOKEN message failed:', err.message || err);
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
        console.error('[Extension] ❌ SUBVERIS_AUTH_TOKEN message could not be sent. Reload the page after reloading the extension.');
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

function sendUsageTracking(domain, timeSpent) {
  const serviceName = getServiceNameFromDomain(domain);
  const serviceUrl = window.location.href;
  const success = sendMessageToBackground({ type: 'TRACK_USAGE', domain, serviceName, serviceUrl, timeSpent }, (response, err) => {
    if (err) {
      if (isExtensionContextInvalidated(err)) {
        console.info('[Extension] Usage tracking was skipped because the extension context was reloaded.');
      } else {
        console.error('[Extension] ❌ TRACK_USAGE message failed:', err.message || err);
        console.log('[Extension] 💡 If this error persists, reload the page after reloading the extension.');
      }
      return;
    }
    if (response?.skipped) {
      console.info('[Extension] Usage tracking skipped because this domain is not in Subveris yet:', domain);
    } else if (!response?.success) {
      console.warn('[Extension] ⚠️ TRACK_USAGE was not accepted by the API:', response?.error || response);
    } else {
      console.log('[Extension] ✅ Usage tracking successful for:', domain);
    }
  });

  if (!success) {
    if (isExtensionContextInvalidated(new Error('Background message failed to send.'))) {
      console.info('[Extension] Usage tracking was deferred because the extension context was invalidated.');
    } else {
      console.error('[Extension] ❌ TRACK_USAGE message could not be sent to background.');
      console.log('[Extension] 💡 Reload the page after reloading the extension in chrome://extensions/');
    }
  }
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
        console.log('[Extension] ⏭️ Skipping detection; no active service session:', domain);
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
    activeTimeSeconds: Math.max(0, Math.round((Date.now() - startTime) / 1000)),
    isZeroUsage: false,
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

function normalizeDetectedDate(rawDate) {
  const trimmed = String(rawDate || '').trim();
  if (!trimmed) {
    return null;
  }

  const cleaned = trimmed
    .replace(/^(?:on|at|the)\s+/i, '')
    .replace(/[.,]$/, '')
    .trim();

  if (!cleaned) {
    return null;
  }

  const slashMatch = cleaned.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (slashMatch) {
    const [, dayRaw, monthRaw, yearRaw] = slashMatch;
    let year = Number(yearRaw);
    if (year < 100) {
      year += year < 70 ? 2000 : 1900;
    }
    const month = Number(monthRaw) - 1;
    const day = Number(dayRaw);
    const parsed = new Date(year, month, day);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().split('T')[0];
    }
  }

  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }

  return cleaned;
}

function detectBillingCycle(text) {
  const normalizedText = String(text || '').toLowerCase();
  if (!normalizedText) {
    return 'monthly';
  }

  if (/\b(per year|per annum|annually|annual|yearly|\/yr|\/year)\b/.test(normalizedText)) {
    return 'yearly';
  }

  if (/\b(per month|monthly|\/mo|\/month|\/months)\b/.test(normalizedText)) {
    return 'monthly';
  }

  return 'monthly';
}

function detectRenewalDate(text) {
  const normalizedText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalizedText) {
    return null;
  }

  const patterns = [
    /\b(?:next billing date|billing date|renews on|renews|next invoice|subscription ends|subscription renews|expires on|next renewal)\b[\s:.-]*(?:on\s+)?([A-Za-z]{3,9}\s+\d{1,2}(?:,\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/i,
    /\b(?:next billing date|billing date|renews on|renews|next invoice|subscription ends|subscription renews|expires on|next renewal)\b[\s:.-]*(?:on\s+)?([A-Za-z]{3,9}\s+\d{1,2}(?:,\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/i
  ];

  for (const pattern of patterns) {
    const match = normalizedText.match(pattern);
    if (match && match[1]) {
      return normalizeDetectedDate(match[1]);
    }
  }

  return null;
}

function extractSubscriptionPriceData() {
  const bodyText = document.body?.innerText || document.body?.textContent || '';
  const normalizedText = bodyText.replace(/\s+/g, ' ').trim();

  if (!normalizedText) {
    return null;
  }

  const currencyRegex = /(€|£|\$)\s*([0-9]+(?:[.,][0-9]{1,2})?)/g;
  const frequencyRegex = /(\/\s*(mo|maand|month|months|m|year|jaar|yr|annually|annual|y))/i;
  const planRegex = /\b((?:premium|pro|plus|business|family|enterprise|standard|ultimate|gold|platinum)\s+(?:plan|tier|membership|subscription)|active subscription|subscription plan|billing plan)\b/i;
  const matches = [...normalizedText.matchAll(currencyRegex)];

  if (!matches.length) {
    return null;
  }

  const [priceMatch] = matches;
  const currency = priceMatch[1];
  const price = priceMatch[2];
  const parsedPrice = parseFloat(price.replace(',', '.'));
  const frequencyMatch = normalizedText.match(frequencyRegex);
  const planMatch = normalizedText.match(planRegex);
  const detectedBillingCycle = detectBillingCycle(normalizedText);
  const detectedRenewalDate = detectRenewalDate(normalizedText);

  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    return null;
  }

  if (!planMatch || !detectedRenewalDate || !frequencyMatch) {
    return null;
  }

  return {
    domain: window.location.hostname.replace(/^www\./i, ''),
    price: parsedPrice,
    currency,
    frequency: frequencyMatch ? frequencyMatch[1] : 'unknown',
    detectedBillingCycle,
    detectedRenewalDate,
    planLabel: planMatch ? planMatch[1] : 'Subscription Plan',
    detectedAt: Date.now(),
    source: 'content-dom-scan'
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
initializeUsageSession();
getAuthToken().then((token) => {
  if (token) {
    console.log('[Extension] ✅ Auth token loaded on page load');
  } else {
    console.log('[Extension] ⚠️ No auth token available yet - will check at unload');
  }
});

function trackUsageIfNeeded() {
  if (window.__subverisUsageSent || isSubverisPage()) return;
  if (usageSessionActive !== true) {
    console.log('[Extension] Skipping repeat usage while the domain session is still active.');
    return;
  }

  const endTime = Date.now();
  const timeSpent = Math.round((endTime - startTime) / 1000);
  const domain = getRootDomain(window.location.hostname);

  console.log(`[Extension] Page unload detected. Time spent: ${timeSpent}s on ${window.location.hostname}`);

  if (timeSpent < 10) {
    console.log('[Extension] ⏭️  Skipping - less than 10 seconds');
    return;
  }

  window.__subverisUsageSent = true;
  console.log(`[Extension] 📊 Tracking usage for domain: ${domain}`);
  // The background worker performs the authoritative plan check and can refresh stale status.
  sendUsageTracking(domain, timeSpent);
}

// Record an active visit even when a single-page app keeps the tab alive.
window.setTimeout(trackUsageIfNeeded, 10000);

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

window.addEventListener('pagehide', trackUsageIfNeeded);
window.addEventListener('beforeunload', trackUsageIfNeeded);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    trackUsageIfNeeded();
  }
});

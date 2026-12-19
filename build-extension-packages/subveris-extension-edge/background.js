// Cross-browser compatibility shim
// Safari 15+, Firefox, and Edge use 'browser' global
// Chrome uses 'chrome' global, so provide it as 'browser' for compatibility
const browser = globalThis.browser || globalThis.chrome || {
  runtime: { onInstalled: { addListener() {} }, onStartup: { addListener() {} }, lastError: undefined },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  tabs: { query() {}, onActivated: { addListener() {} }, onUpdated: { addListener() {} }, sendMessage() {} },
  cookies: { getAll() { return []; } },
  downloads: { onChanged: { addListener() {} }, search() { return []; } },
  storage: {
    local: {
      get(_keys, callback) { if (callback) callback({}); },
      set(_obj, callback) { if (callback) callback(); },
      remove(_keys, callback) { if (callback) callback(); },
    },
  },
  identity: { launchWebAuthFlow() {} },
};
globalThis.browser = browser;
globalThis.chrome = browser;
const DEFAULT_API_URL = 'https://xuilgccacufwinvkocfl.supabase.co/functions/v1';
// Renew the extension session this long before it expires.
const EXTENSION_SESSION_RENEW_BEFORE_MS = 2 * 24 * 60 * 60 * 1000;

// When a Supabase access token (JWT) from the website expires, in ms, or null
// when the token is not a JWT (for example a signed extension session).
function websiteTokenExpiresAt(token) {
  if (typeof token !== 'string' || token.startsWith('sxs1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

// The website's token is valid for about an hour. An expired one is useless:
// the server answers Unauthorized, so it is never sent.
function isUsableWebsiteToken(token) {
  if (!token) return false;
  const expiresAt = websiteTokenExpiresAt(token);
  return expiresAt === null || expiresAt - Date.now() > 60 * 1000;
}

// Token for API calls: the extension's own signed session (valid for days,
// renewed in the background), otherwise the website token while it is valid.
// The website token can be refused before it expires (a sign-out on the site
// ends it), which made the API answer as if the user had no subscriptions.
function pickApiToken(stored) {
  if (!stored) return null;
  const sessionExpiresAt = Date.parse(stored.extensionSessionExpiresAt || '');
  const sessionUsable = Boolean(stored.authToken)
    && Number.isFinite(sessionExpiresAt) && sessionExpiresAt - Date.now() > 60 * 1000;
  if (sessionUsable) return stored.authToken;
  if (isUsableWebsiteToken(stored.supabaseAuthToken)) return stored.supabaseAuthToken;
  return stored.authToken || null;
}

function isExtensionSessionFresh(stored) {
  if (!stored?.authToken) return false;
  const expiresAt = Date.parse(stored.extensionSessionExpiresAt || '');
  return Number.isFinite(expiresAt) && expiresAt - Date.now() > EXTENSION_SESSION_RENEW_BEFORE_MS;
}
let gmailOAuthFlowInProgress = false;
let lastKnownSubscriptionsRefresh = 0;

function rehydrateAuthFromSubverisTabs() {
  if (!browser.tabs || typeof browser.tabs.query !== 'function') {
    return;
  }

  browser.tabs.query({
    url: ['https://subveris.com/*', 'https://*.subveris.com/*']
  }, (tabs) => {
    if (!tabs || !tabs.length) {
      return;
    }

    tabs.forEach((tab) => {
      if (!tab || typeof tab.id !== 'number') {
        return;
      }

      browser.tabs.sendMessage(tab.id, { type: 'GET_AUTH_TOKEN' }, (response) => {
        if (browser.runtime.lastError) {
          return;
        }

        const token = response?.token;
        const userId = response?.userId;
        const apiUrl = response?.apiUrl || null;

        if (!token || !userId || !isUsableWebsiteToken(token)) {
          // The tab has not refreshed its login yet; it sends a fresh token
          // to the extension as soon as it does.
          return;
        }

        browser.storage.local.get(['supabaseUserUUID', 'supabaseAuthToken', 'authToken', 'extensionSessionExpiresAt'], (stored) => {
          const currentUserId = stored.supabaseUserUUID;
          if (currentUserId && currentUserId !== userId) {
            return;
          }
          if (currentUserId === userId && isExtensionSessionFresh(stored)) {
            if (stored.supabaseAuthToken !== token) browser.storage.local.set({ supabaseAuthToken: token });
            return;
          }

          const exchangeUrl = `${normalizeApiUrl(apiUrl || DEFAULT_API_URL)}/api/security/extension-session`;
          fetch(exchangeUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({ userId }),
            keepalive: true,
          }).then(async (response) => {
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
              throw new Error(data.error || `Failed to rehydrate extension session (${response.status})`);
            }

            browser.storage.local.set({
              authToken: data.sessionToken || null,
              supabaseAuthToken: token,
              supabaseUserUUID: userId,
              subverisApiUrl: normalizeApiUrl(apiUrl || DEFAULT_API_URL),
              extensionSessionExpiresAt: data.expiresAt || null,
            }, () => {
              if (!browser.runtime.lastError) {
                refreshSubscriptionStatus(() => {});
              }
            });
          }).catch((error) => {
            console.info('[Background] Could not reconnect from the open Subveris tab:', error?.message || error);
          });
        });
      });
    });
  });
}

browser.runtime.onInstalled.addListener(() => {
  console.log('Subveris Subscription Insights Extension Installed');
  browser.alarms?.create('refresh-subscription-activity', { periodInMinutes: 60 });
  loadKnownSubscriptions();
  rehydrateAuthFromSubverisTabs();
});

browser.runtime.onStartup.addListener(() => {
  console.log('Subveris Subscription Insights Extension started');
  browser.alarms?.create('refresh-subscription-activity', { periodInMinutes: 60 });
  loadKnownSubscriptions();
  rehydrateAuthFromSubverisTabs();
});

browser.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === 'refresh-subscription-activity') {
    renewExtensionSessionIfNeeded();
    loadKnownSubscriptions();
    rehydrateAuthFromSubverisTabs();
  }
});

browser.tabs?.onActivated?.addListener(() => {
  rehydrateAuthFromSubverisTabs();
});

browser.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (tab && typeof tab.url === 'string' && /https:\/\/(?:www\.)?subveris\.com\//.test(tab.url) && changeInfo.status === 'complete') {
    rehydrateAuthFromSubverisTabs();
    // Pick up subscriptions the user just added, so their usage is measured
    // right away instead of after the next hourly refresh.
    if (Date.now() - lastKnownSubscriptionsRefresh > 60 * 1000) {
      lastKnownSubscriptionsRefresh = Date.now();
      loadKnownSubscriptions();
    }
  }
});

// Subscription domain mapping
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

const MONTHLY_PRICES = {
  'Spotify Premium': 12.99,
  'Netflix': 15.99,
  'YouTube Premium': 11.99,
  'Adobe': 54.99,
  'Audible': 9.95,
  'Disney Plus': 10.99,
  'HBO Max': 15.99,
  'Canva Pro': 14.99,
  'Microsoft 365': 9.99,
  'NordVPN': 12.99
};

const CANCELLATION_GUIDES = {
  'Netflix': 'cancel-netflix',
  'Spotify Premium': 'cancel-spotify',
  'Amazon Prime': 'cancel-amazon-prime',
  'Disney Plus': 'cancel-disney-plus',
  'YouTube Premium': 'cancel-youtube-premium',
  'HBO Max': 'cancel-hbo-max',
  'Tinder Gold': 'cancel-tinder-gold',
  'LinkedIn Premium': 'cancel-linkedin-premium',
  'HelloFresh': 'cancel-hellofresh',
  'iCloud': 'cancel-icloud',
  'Canva Pro': 'cancel-canva-pro',
  'Microsoft 365': 'cancel-microsoft-365',
  'NordVPN': 'cancel-nordvpn',
  'PlayStation Plus': 'cancel-playstation-plus',
  'Xbox Game Pass': 'cancel-xbox-game-pass',
  'Audible': 'cancel-audible',
  'Readly': 'cancel-readly',
  'Duolingo Plus': 'cancel-duolingo',
  'Viaplay': 'cancel-viaplay',
  'Adobe': 'cancel-adobe'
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

function normalizeApiUrl(apiUrl) {
  if (!apiUrl) {
    return DEFAULT_API_URL;
  }

  const normalizedUrl = apiUrl.replace(/\/$/, '').replace(/\/api$/, '');

  try {
    const parsed = new URL(normalizedUrl);
    const hostname = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (hostname === 'subveris.com' && !normalizedUrl.includes('/functions/v1')) {
      return DEFAULT_API_URL;
    }
  } catch (error) {
    // Ignore invalid URLs; fall through to legacy behavior.
  }

  if (/^https?:\/\/(localhost|127\.0\.0\.1):5173$/i.test(normalizedUrl)) {
    return 'http://localhost:5000';
  }
  return normalizedUrl;
}

const GMAIL_AUTH_KEYS = ['gmailAuthToken', 'gmailTokenExpiry', 'gmailTokenExpiresAt', 'gmailUserUUID'];

const ACCOUNT_STATE_KEYS = [
  'authToken',
  'supabaseAuthToken',
  'authSessionId',
  'authCsrfToken',
  'supabaseUserUUID',
  'extensionSessionExpiresAt',
  'subscription_status',
  'detectedSubscriptions',
  'gmailReauthorizationRequired',
  'detectedSubscription',
  'lastDetectedSubscriptionAt',
  'trackingPaused',
  'upgradePrompt',
  'cookieScanCompleted',
];

function clearStoredAccountState(callback) {
  browser.storage.local.remove(ACCOUNT_STATE_KEYS, () => {
    if (browser.runtime.lastError) {
      console.warn('[Background] Failed to clear previous account state:', browser.runtime.lastError);
    }
    if (callback) callback();
  });
}

function clearGmailAuthorization(callback) {
  browser.storage.local.remove(GMAIL_AUTH_KEYS, () => {
    const error = browser.runtime.lastError;
    if (error) {
      console.warn('[Background] Failed to clear Gmail authorization:', error);
    }
    if (callback) callback(!error);
  });
}

function clearStateForAccountSwitch(userId, callback) {
  browser.storage.local.get(['supabaseUserUUID', 'gmailUserUUID', 'gmailAuthToken'], (result) => {
    const clearSessionIfNeeded = () => {
      if (result.supabaseUserUUID && result.supabaseUserUUID !== userId) {
        console.log('[Background] Account changed; clearing cached state for:', result.supabaseUserUUID);
        clearStoredAccountState(callback);
        return;
      }
      callback();
    };

    if ((result.gmailAuthToken || result.gmailUserUUID) && result.gmailUserUUID !== userId) {
      console.log('[Background] Gmail authorization belongs to another account; clearing it.');
      clearGmailAuthorization(clearSessionIfNeeded);
      return;
    }
    clearSessionIfNeeded();
  });
}

function exchangeForExtensionSession(apiUrl, bearerToken, userId) {
  return fetch(`${apiUrl}/api/security/extension-session`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${bearerToken}`,
    },
    body: JSON.stringify({ userId }),
    keepalive: true,
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.sessionToken) {
      const error = new Error(data.error || `Failed to refresh extension session (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  });
}

// Gets a new extension session: with the website token while it is valid,
// otherwise by renewing the current extension session. When neither works
// the user is not logged out; the next open Subveris tab reconnects it.
function refreshOpaqueSessionFromStoredRawToken(callback = () => {}) {
  browser.storage.local.get(['supabaseAuthToken', 'authToken', 'supabaseUserUUID', 'subverisApiUrl'], (result) => {
    const userId = result.supabaseUserUUID;
    const apiUrl = normalizeApiUrl(result.subverisApiUrl || DEFAULT_API_URL);
    const websiteToken = isUsableWebsiteToken(result.supabaseAuthToken) ? result.supabaseAuthToken : null;
    const candidates = [websiteToken, result.authToken].filter(Boolean);

    if (!userId || candidates.length === 0) {
      rehydrateAuthFromSubverisTabs();
      callback(false);
      return;
    }

    const tryCandidate = (index) => {
      exchangeForExtensionSession(apiUrl, candidates[index], userId).then((data) => {
        const update = {
          authToken: data.sessionToken,
          extensionSessionExpiresAt: data.expiresAt || null,
          subverisApiUrl: apiUrl,
        };
        const finish = () => browser.storage.local.set(update, () => {
          if (browser.runtime.lastError) {
            console.warn('[Background] Failed to persist refreshed extension session:', browser.runtime.lastError);
            callback(false);
            return;
          }
          console.log('[Background] Refreshed the extension session without logging the user out.');
          refreshSubscriptionStatus(() => {});
          callback(true);
        });
        // Drop an expired website token so it is not sent again.
        if (!websiteToken && result.supabaseAuthToken) {
          browser.storage.local.remove(['supabaseAuthToken'], finish);
        } else {
          finish();
        }
      }).catch((error) => {
        if (index + 1 < candidates.length) {
          tryCandidate(index + 1);
          return;
        }
        if (error?.status === 401) {
          console.info('[Background] Extension session expired. Open Subveris in a tab to reconnect.');
        } else {
          console.warn('[Background] Could not refresh the extension session:', error?.message || error);
        }
        rehydrateAuthFromSubverisTabs();
        callback(false);
      });
    };

    tryCandidate(0);
  });
}

globalThis.isUsableWebsiteToken = isUsableWebsiteToken;
globalThis.pickApiToken = pickApiToken;
globalThis.refreshOpaqueSessionFromStoredRawToken = refreshOpaqueSessionFromStoredRawToken;

// Keeps the extension signed in: renews the session two days before it ends.
function renewExtensionSessionIfNeeded() {
  browser.storage.local.get(['authToken', 'extensionSessionExpiresAt'], (stored) => {
    if (!stored.authToken || isExtensionSessionFresh(stored)) return;
    refreshOpaqueSessionFromStoredRawToken(() => {});
  });
}

function loadKnownSubscriptions(onDone) {
  let finished = false;
  const done = (ok) => {
    if (finished) return;
    finished = true;
    if (typeof onDone === 'function') onDone(Boolean(ok));
  };
  lastKnownSubscriptionsRefresh = Date.now();
  refreshSubscriptionStatus();
  browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl', 'detectedSubscriptions'], (result) => {
    const token = pickApiToken(result);
    const apiUrl = normalizeApiUrl(result.subverisApiUrl);
    const existingSubs = result.detectedSubscriptions || {};

    if (!token) {
      console.log('[Background] No auth token available yet; skipping background subscription hydration.');
      done(false);
      return;
    }

    // If the server refuses one token, try the other one the extension holds.
    const otherToken = [result.authToken, result.supabaseAuthToken]
      .find((candidate) => candidate && candidate !== token
        && (candidate === result.authToken || isUsableWebsiteToken(candidate)));
    const requestList = (bearer) => fetch(`${apiUrl}/api/subscriptions`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${bearer}`
      },
      keepalive: true
    });

    requestList(token).then((response) => (
      response.status === 401 && otherToken ? requestList(otherToken) : response
    )).then(async (response) => {
      if (!response.ok) {
        // Keep the list we have: a refused token says nothing about the subscriptions.
        console.warn('[Background] Could not refresh the subscription list (keeping the current one):', response.status, response.statusText);
        if (response.status === 401) renewExtensionSessionIfNeeded();
        done(false);
        return;
      }

      const subscriptions = await response.json();
      if (!Array.isArray(subscriptions)) {
        console.warn('[Background] Known subscriptions response was not an array:', subscriptions);
        done(false);
        return;
      }
      // An older server answered a refused token with 200 and an empty list,
      // without the x-total-count header it sends for a signed-in user.
      if (subscriptions.length === 0 && !response.headers?.get?.('x-total-count')
        && Object.values(existingSubs).some((sub) => sub?.source === 'api-subscriptions')) {
        console.warn('[Background] The server returned no subscriptions without confirming the login; keeping the current list.');
        done(false);
        return;
      }

      const merged = {};

      subscriptions.forEach((sub) => {
        const isStripeBillingSubscription =
          sub?.name?.toLowerCase?.().includes('(stripe)') ||
          sub?.description?.toLowerCase?.().includes('stripe');
        if (isStripeBillingSubscription) {
          return;
        }

        const serviceName = sub.name || sub.service_name || sub.provider || sub.title;
        if (!serviceName) {
          return;
        }

        const domain = normalizeHost(sub.website_domain || sub.websiteDomain || sub.website_url || sub.websiteUrl || sub.website || sub.domain || '');
        const key = serviceName;

        merged[key] = {
          ...existingSubs[key],
          serviceName: key,
          subscriptionId: sub.id || existingSubs[key]?.subscriptionId || null,
          status: sub.status || null,
          domain: domain || null,
          detectedAt: existingSubs[key]?.detectedAt || Date.now(),
          lastSeen: existingSubs[key]?.lastSeen || Date.now(),
          source: 'api-subscriptions',
          requiresReview: false,
          approvedForSync: false,
          isDetectedCandidate: false,
        };
      });

      retainPendingGmailReviewCandidates(existingSubs, merged);

      browser.storage.local.set({ detectedSubscriptions: merged }, () => {
        if (browser.runtime.lastError) {
          console.error('[Background] Failed to store hydrated subscriptions:', browser.runtime.lastError);
          done(false);
          return;
        }
        console.log('[Background] Hydrated known subscriptions from backend:', Object.keys(merged).length);
        done(true);
      });
    }).catch((error) => {
      console.error('[Background] Error hydrating known subscriptions from backend:', error);
      done(false);
    });
  });
}

function retainPendingGmailReviewCandidates(existingSubscriptions, refreshedSubscriptions) {
  Object.entries(existingSubscriptions || {}).forEach(([serviceName, item]) => {
    const isPendingGmailCandidate = item?.requiresReview === true && (
      item.source === 'gmail-metadata-candidate' || item.source === 'gmail-inferred-review-candidate'
    );
    if (isPendingGmailCandidate && !refreshedSubscriptions[serviceName]) {
      refreshedSubscriptions[serviceName] = item;
    }
  });
  return refreshedSubscriptions;
}

globalThis.retainPendingGmailReviewCandidates = retainPendingGmailReviewCandidates;

function mergePendingGmailCandidate(existing, candidate) {
  return {
    ...existing,
    ...candidate,
    serviceName: existing?.serviceName || candidate.serviceName,
    domain: candidate.domain || existing?.domain || null,
    amount: candidate.amount ?? existing?.amount ?? 0,
    currency: candidate.amount !== null ? candidate.currency : (existing?.currency || candidate.currency),
    frequency: candidate.frequency || existing?.frequency || 'monthly',
    detectedRenewalDate: candidate.detectedRenewalDate || existing?.detectedRenewalDate || null,
    planName: candidate.planName || existing?.planName || null,
    detectedAt: existing?.detectedAt || candidate.detectedAt,
    lastSeen: Date.now(),
    requiresReview: true,
    approvedForSync: false,
    isDetectedCandidate: true,
  };
}

globalThis.mergePendingGmailCandidate = mergePendingGmailCandidate;

function addDetectedSubscription(serviceName, domain) {
  if (!serviceName) return;

  console.log('[Background] Skipping unauthorised subscription candidate; usage requires an existing Subveris subscription:', serviceName);
}

// Research pilot: tell the API what was detected and whether the person approved it.
// The API stores this only for people who joined the pilot with consent; for everyone
// else it is ignored. Never includes the email itself, its sender or its subject.
function buildCandidateReviewPayload(item, decision) {
  const source = String(item?.source || '');
  // Only suggestions that came from the Gmail scan are part of the detection study.
  if (!/^gmail-/.test(source)) return null;
  if (decision !== 'approved' && decision !== 'dismissed') return null;
  return {
    decision,
    channel: 'extension',
    serviceName: String(item?.serviceName || '').slice(0, 120),
    source: source.slice(0, 60) || null,
    detected: {
      amount: Number.isFinite(Number(item?.amount)) && item?.amount !== null ? Number(item.amount) : null,
      currency: typeof item?.currency === 'string' ? item.currency : null,
      currencyDetected: typeof item?.currencyDetected === 'boolean' ? item.currencyDetected : null,
      frequency: typeof item?.frequency === 'string' ? item.frequency : null,
      renewalDate: typeof item?.detectedRenewalDate === 'string' ? item.detectedRenewalDate : null,
      messageAgeDays: Number.isFinite(Number(item?.messageAgeDays)) && item?.messageAgeDays !== null ? Number(item.messageAgeDays) : null,
    },
  };
}

globalThis.buildCandidateReviewPayload = buildCandidateReviewPayload;

function reportCandidateReview(item, decision) {
  const payload = buildCandidateReviewPayload(item, decision);
  if (!payload || !payload.serviceName) return;
  browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl'], (result) => {
    const token = pickApiToken(result);
    if (!token) return;
    const apiUrl = normalizeApiUrl(result.subverisApiUrl || DEFAULT_API_URL);
    fetch(`${apiUrl}/api/research/candidate-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify(payload),
    }).catch(() => {
      // Research logging must never get in the way of the review itself.
    });
  });
}

function approveReviewedSubscription(serviceName, callback = () => {}) {
  if (!serviceName) {
    callback({ success: false, error: 'Missing service name' });
    return;
  }

  browser.storage.local.get(['detectedSubscriptions'], (result) => {
    const subs = result.detectedSubscriptions || {};
    const item = subs[serviceName];

    if (!item) {
      callback({ success: false, error: 'Review item not found' });
      return;
    }

    subs[serviceName] = {
      ...item,
      requiresReview: false,
      approvedForSync: true,
      isDetectedCandidate: false,
      source: item.source === 'gmail-metadata-candidate' ? 'gmail-metadata-approved' : (item.source || 'manual-review'),
      lastSeen: Date.now(),
      detectedAt: item.detectedAt || Date.now(),
      lastVisit: item.lastVisit || Date.now(),
    };

    browser.storage.local.set({ detectedSubscriptions: subs }, () => {
      if (browser.runtime.lastError) {
        callback({ success: false, error: browser.runtime.lastError.message });
        return;
      }
      console.log('[Background] Approved Gmail review item:', serviceName);
      reportCandidateReview(item, 'approved');
      syncDetectedSubscriptions(subs);
      callback({ success: true });
    });
  });
}

const DETECTED_DISMISS_GRACE_MS = 24 * 60 * 60 * 1000;

function pruneExpiredDismissedSubscriptions(subscriptions) {
  const now = Date.now();
  const cleaned = {};

  Object.entries(subscriptions || {}).forEach(([key, item]) => {
    if (!item) return;
    if (item.dismissedAt && now - item.dismissedAt >= DETECTED_DISMISS_GRACE_MS) {
      return;
    }
    cleaned[key] = item;
  });

  return cleaned;
}

function dismissReviewedSubscription(serviceName, callback = () => {}) {
  if (!serviceName) {
    callback({ success: false, error: 'Missing service name' });
    return;
  }

  browser.storage.local.get(['detectedSubscriptions'], (result) => {
    const subs = pruneExpiredDismissedSubscriptions(result.detectedSubscriptions || {});
    const item = subs[serviceName] || (result.detectedSubscriptions || {})[serviceName];

    if (!item) {
      callback({ success: false, error: 'Review item not found' });
      return;
    }

    subs[serviceName] = {
      ...item,
      requiresReview: false,
      approvedForSync: false,
      isDetectedCandidate: false,
      dismissedAt: Date.now(),
      dismissedUntil: Date.now() + DETECTED_DISMISS_GRACE_MS,
      source: item.source || 'manual-review',
      lastSeen: Date.now(),
      lastVisit: item.lastVisit || Date.now(),
    };

    browser.storage.local.set({ detectedSubscriptions: subs }, () => {
      if (browser.runtime.lastError) {
        callback({ success: false, error: browser.runtime.lastError.message });
        return;
      }
      console.log('[Background] Dismissed review item for grace period:', serviceName);
      reportCandidateReview(item, 'dismissed');
      callback({ success: true });
    });
  });
}

function syncDetectedSubscriptions(subscriptions, onComplete = () => {}) {
  let completed = false;
  const finish = (result) => {
    if (completed) return;
    completed = true;
    onComplete(result);
  };
  const timeoutId = setTimeout(() => {
    finish({ success: false, reason: 'sync_timeout' });
    publishGmailScanEvent('review_queue_sync_failed', { reason: 'timeout' });
  }, 15000);

  browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl'], (result) => {
    // Use the persisted Supabase JWT for this stateless Edge Function route.
    // The opaque extension session is held in process memory and may not survive
    // routing to another Edge Function instance.
    const token = pickApiToken(result);
    const apiUrl = normalizeApiUrl(result.subverisApiUrl || DEFAULT_API_URL);

    if (!token) {
      console.warn('[Background] No auth token available to sync detected subscriptions');
      clearTimeout(timeoutId);
      finish({ success: false, reason: 'missing_auth_token' });
      return;
    }

    const syncableSubscriptions = Object.values(subscriptions || {}).filter((item) => {
      if (!item || !item.serviceName) return false;
      if (item.markedCancelled) return false;
      return item.approvedForSync === true || item.requiresReview === true || item.source === 'gmail-metadata-approved';
    });

    if (!syncableSubscriptions.length) {
      console.log('[Background] No detected subscriptions to sync.');
      clearTimeout(timeoutId);
      finish({ success: false, reason: 'no_syncable_subscriptions' });
      return;
    }

    const payload = JSON.stringify({
      subscriptions: syncableSubscriptions,
      syncedAt: Date.now()
    });
    console.info('[Background] Gmail review sync endpoint:', `${apiUrl}/api/extension/detected-subscriptions`);
    publishGmailScanEvent('review_queue_sync_started', { count: syncableSubscriptions.length });

    const sendSyncRequest = (activeToken, retried = false) => fetch(`${apiUrl}/api/extension/detected-subscriptions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${activeToken}`
      },
      body: payload,
      keepalive: true
    }).then(async (response) => {
      if (!response.ok) {
        if (response.status === 401) {
          if (retried) {
            console.warn('[Background] Detected-subscription sync remained unauthorized after session refresh.');
            publishGmailScanEvent('review_queue_sync_failed', { reason: 'unauthorized_after_refresh', status: response.status });
            clearTimeout(timeoutId);
            finish({ success: false, reason: 'unauthorized_after_refresh', status: response.status });
            return;
          }
          console.warn('[Background] Refreshing the opaque extension session before retrying detected-subscription sync.');
          refreshOpaqueSessionFromStoredRawToken((refreshed) => {
            if (!refreshed) {
              publishGmailScanEvent('review_queue_sync_failed', { reason: 'session_refresh_failed', status: response.status });
              clearTimeout(timeoutId);
              finish({ success: false, reason: 'session_refresh_failed', status: response.status });
              return;
            }
            browser.storage.local.get(['authToken'], (current) => sendSyncRequest(current.authToken, true));
          });
          return;
        }
        const errorBody = await response.json().catch(() => ({}));
        console.warn('[Background] Failed to sync subscriptions:', response.status, errorBody);
        publishGmailScanEvent('review_queue_sync_failed', {
          status: response.status,
          error: errorBody.error || 'sync_failed',
          details: errorBody.errors,
        });
        clearTimeout(timeoutId);
        finish({ success: false, reason: 'http_error', status: response.status });
        return;
      }
      response.json().catch(() => ({})).then((body) => {
        console.log('[Background] Subscriptions synced successfully:', body);
        publishGmailScanEvent('review_queue_sync_succeeded', {
          received: body.received,
          persisted: body.persisted,
        });
        clearTimeout(timeoutId);
        finish({ success: true, received: body.received, persisted: body.persisted });
      });
    }).catch((error) => {
      console.error('[Background] Failed to sync subscriptions:', error);
      publishGmailScanEvent('review_queue_sync_failed', { reason: 'network_error' });
      clearTimeout(timeoutId);
      finish({ success: false, reason: 'network_error' });
    });
    sendSyncRequest(token);
  });
}

function requestGuidedCancellation(subscription) {
  return new Promise((resolve) => {
    const guideSlug = CANCELLATION_GUIDES[subscription?.serviceName];
    resolve({
      success: Boolean(guideSlug),
      guideUrl: guideSlug ? `https://subveris.com/${guideSlug}` : null,
      error: guideSlug ? null : 'No cancellation guide is available for this service yet.'
    });
  });
}

function markSubscriptionCancelled(subscriptionId, callback) {
  browser.storage.local.get(['detectedSubscriptions'], (result) => {
    const subscriptions = result.detectedSubscriptions || {};
    const subscription = Object.values(subscriptions).find((item) =>
      item.serviceName === subscriptionId || item.subscriptionId === subscriptionId
    );

    if (!subscription) {
      callback({ success: false, error: 'Subscription not found.' });
      return;
    }

    const key = subscription.serviceName;
    subscriptions[key] = {
      ...subscriptions[key],
      markedCancelled: true,
      markedCancelledAt: Date.now()
    };

    browser.storage.local.set({ detectedSubscriptions: subscriptions }, () => {
      callback(browser.runtime.lastError
        ? { success: false, error: browser.runtime.lastError.message }
        : { success: true, markedCancelledAt: subscriptions[key].markedCancelledAt });
    });
  });
}

function getSubscriptionStatus(callback) {
  browser.storage.local.get(['subscription_status'], (result) => {
    const status = (result.subscription_status || 'free').toLowerCase();
    callback(status);
  });
}

function isTierAllowed(status) {
  return status === 'premium' || status === 'family';
}

function refreshSubscriptionStatus(callback = () => {}) {
  browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl', 'subscription_status'], (result) => {
    const token = result.authToken || result.supabaseAuthToken;
    const planToken = pickApiToken(result) || token;
    const cachedStatus = String(result.subscription_status || 'free').toLowerCase();
    const configuredApiUrl = normalizeApiUrl(result.subverisApiUrl);
    const apiUrls = configuredApiUrl === DEFAULT_API_URL
      ? [DEFAULT_API_URL]
      : [configuredApiUrl, DEFAULT_API_URL];
    if (!token) {
      if (isTierAllowed(cachedStatus)) {
        console.info('[Background] Offline/no session token; preserving cached paid plan:', cachedStatus);
        callback(cachedStatus);
      } else {
        browser.storage.local.set({ subscription_status: 'free', trackingPaused: true }, () => callback('free'));
      }
      return;
    }

    // If the server refuses one token, try the other one the extension holds.
    const otherToken = [result.authToken, result.supabaseAuthToken]
      .find((candidate) => candidate && candidate !== planToken
        && (candidate === result.authToken || isUsableWebsiteToken(candidate)));
    const tryUrl = (index, bearer = planToken) => {
      fetch(`${apiUrls[index]}/api/user/premium-status`, {
        headers: { Authorization: `Bearer ${bearer}` },
        cache: 'no-store',
      }).then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Failed to check subscription plan');
        if (data.authenticated === false) {
          // The server did not accept this token: it says nothing about the plan.
          if (otherToken && bearer !== otherToken) {
            tryUrl(index, otherToken);
            return;
          }
          renewExtensionSessionIfNeeded();
          throw new Error('The server did not accept the sign-in');
        }
        const planType = String(data.planType || data.plan_type || 'free').toLowerCase();
        const status = String(data.status || 'free').toLowerCase();
        const allowed = (planType === 'premium' || planType === 'family') &&
          (status === 'active' || status === 'trialing');
        const storedStatus = allowed ? planType : 'free';
        browser.storage.local.set({ subscription_status: storedStatus, subverisApiUrl: apiUrls[index] }, () => {
          updateUpgradePrompt(storedStatus);
          callback(storedStatus);
        });
      }).catch((error) => {
        if (index + 1 < apiUrls.length) {
          tryUrl(index + 1);
          return;
        }
        console.warn('[Background] Failed to refresh subscription status:', error);
        if (isTierAllowed(cachedStatus)) {
          console.info('[Background] Offline plan check; preserving cached paid plan:', cachedStatus);
          callback(cachedStatus, error);
        } else {
          callback(null, error);
        }
      });
    };

    tryUrl(0);
  });
}

function updateUpgradePrompt(status) {
  const isFreeTier = !status || status === 'free';
  browser.storage.local.set({
    trackingPaused: isFreeTier,
    upgradePrompt: isFreeTier
      ? 'Upgrade to Premium or Family to unlock browser extension tracking and private-page scanning.'
      : 'Browser extension tracking enabled.'
  }, () => {
    if (browser.runtime.lastError) {
      console.error('[Background] Failed to update upgrade prompt state:', browser.runtime.lastError);
    }
  });
}

function ensureTierAccess(callback) {
  refreshSubscriptionStatus((status) => {
    const allowed = isTierAllowed(status);
    updateUpgradePrompt(status);

    if (!allowed) {
      console.log('[Background] Tracking gated for tier:', status);
      callback(false, status);
      return;
    }

    callback(true, status);
  });
}

function runCookieSessionScan() {
  browser.storage.local.get(['authToken', 'subverisApiUrl', 'subscription_status', 'cookieScanCompleted'], (result) => {
    const status = (result.subscription_status || 'free').toLowerCase();

    if (!isTierAllowed(status)) {
      console.log('[Background] Cookie scan skipped for tier:', status);
      return;
    }

    if (result.cookieScanCompleted) {
      console.log('[Background] Cookie scan already completed for this user.');
      return;
    }

    browser.cookies.getAll({}, (cookies) => {
      const domains = [];
      const seenDomains = new Set();
      const keywordPattern = /(sess|auth|uid)/i;

      cookies.forEach((cookie) => {
        const name = cookie.name || '';
        const value = cookie.value || '';
        const hasSessionKeyword = keywordPattern.test(name) || keywordPattern.test(value);

        if (!hasSessionKeyword) {
          return;
        }

        const domain = (cookie.domain || '').replace(/^\./, '').toLowerCase();
        if (domain && !seenDomains.has(domain)) {
          seenDomains.add(domain);
          domains.push(domain);
        }
      });

      browser.storage.local.set({
        cookieScanCompleted: true,
        lastCookieScanAt: Date.now()
      }, () => {
        if (browser.runtime.lastError) {
          console.error('[Background] Failed to persist cookie scan state:', browser.runtime.lastError);
          return;
        }

        if (!domains.length) {
          console.log('[Background] No login-like cookies found for onboarding scan.');
          return;
        }

        const token = result.authToken;
        const apiUrl = result.subverisApiUrl || DEFAULT_API_URL;
        if (!token) {
          console.warn('[Background] No auth token available to sync cookie scan domains.');
          return;
        }

        const payload = JSON.stringify({
          domains,
          source: 'cookie-session-scan',
          scannedAt: Date.now()
        });

        fetch(`${apiUrl}/api/extension/session-scan`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: payload,
          keepalive: true
        }).then((response) => {
          if (!response.ok) {
            console.warn('[Background] Cookie scan sync returned', response.status, response.statusText);
            return;
          }
          console.log('[Background] Cookie session scan synced for domains:', domains);
        }).catch((error) => {
          console.error('[Background] Cookie session scan sync failed:', error);
        });
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Usage tracking (extension 1.5+)
//
// Content scripts measure foreground time per page and report it here once a
// minute as small heartbeats: activeSeconds (visible + focused + recent input,
// or audible media), idleSeconds (visible but untouched) and backgroundSeconds
// (open in a hidden tab, which never counts as use). Each heartbeat gets a
// unique eventId and is persisted in a queue before it is sent, so a sleeping
// service worker, a network error or a retry can never lose or double-count
// usage: the API ignores an eventId it has already recorded.
// ---------------------------------------------------------------------------
const USAGE_QUEUE_KEY = 'usageQueue';
const USAGE_QUEUE_LIMIT = 600;
const USAGE_EVENT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const USAGE_EVENT_MAX_ATTEMPTS = 20;
const USAGE_FLUSH_ALARM = 'usage-flush';
const TRACKING_HEARTBEAT_ALARM = 'usage-tracking-heartbeat';
const EXTENSION_VERSION = (() => {
  try { return browser.runtime.getManifest?.().version || 'unknown'; } catch { return 'unknown'; }
})();
let usageFlushInFlight = false;
let usageFlushTimer = null;
let usageQueueLock = Promise.resolve();

// Service hints for well-known domains. The match against the user's own
// subscriptions happens below; usage is only ever sent for a subscription the
// user already tracks in Subveris.
const USAGE_SERVICE_HINTS = {
  'netflix.com': ['netflix'],
  'spotify.com': ['spotify'],
  'primevideo.com': ['prime video', 'amazon prime', 'prime'],
  'amazon.com': ['amazon prime', 'prime'],
  'disneyplus.com': ['disney'],
  'music.youtube.com': ['youtube music', 'youtube premium', 'youtube'],
  'youtube.com': ['youtube'],
  'max.com': ['max', 'hbo'],
  'hbomax.com': ['max', 'hbo'],
  'hulu.com': ['hulu'],
  'paramountplus.com': ['paramount'],
  'peacocktv.com': ['peacock'],
  'tv.apple.com': ['apple tv'],
  'music.apple.com': ['apple music'],
  'icloud.com': ['icloud'],
  'viaplay.com': ['viaplay'],
  'videoland.com': ['videoland'],
  'crunchyroll.com': ['crunchyroll'],
  'dazn.com': ['dazn'],
  'twitch.tv': ['twitch'],
  'deezer.com': ['deezer'],
  'tidal.com': ['tidal'],
  'audible.com': ['audible'],
  'canva.com': ['canva'],
  'chatgpt.com': ['chatgpt', 'openai'],
  'chat.openai.com': ['chatgpt', 'openai'],
  'claude.ai': ['claude'],
  'gemini.google.com': ['gemini', 'google ai'],
  'perplexity.ai': ['perplexity'],
  'notion.so': ['notion'],
  'notion.com': ['notion'],
  'github.com': ['github'],
  'figma.com': ['figma'],
  'linkedin.com': ['linkedin'],
  'grammarly.com': ['grammarly'],
  'dropbox.com': ['dropbox'],
  'office.com': ['microsoft 365', 'office 365'],
  'microsoft365.com': ['microsoft 365', 'office 365'],
  'adobe.com': ['adobe'],
  'everand.com': ['everand', 'scribd'],
  'scribd.com': ['scribd', 'everand'],
  'readly.com': ['readly'],
  'nytimes.com': ['new york times', 'nytimes', 'nyt'],
  'wsj.com': ['wall street journal', 'wsj'],
  'medium.com': ['medium'],
  'duolingo.com': ['duolingo'],
  'tinder.com': ['tinder'],
  'hellofresh.com': ['hellofresh', 'hello fresh'],
  'playstation.com': ['playstation'],
  'xbox.com': ['xbox', 'game pass'],
  'strava.com': ['strava'],
  'onepeloton.com': ['peloton'],
  'headspace.com': ['headspace'],
  'calm.com': ['calm'],
  'masterclass.com': ['masterclass'],
  'skillshare.com': ['skillshare'],
  'coursera.org': ['coursera'],
  'patreon.com': ['patreon'],
  'nordvpn.com': ['nordvpn'],
};
const GENERIC_DOMAIN_LABELS = new Set(['google', 'apple', 'microsoft', 'live', 'outlook', 'office', 'yahoo', 'mail', 'login', 'account', 'accounts', 'app', 'web']);
const SECOND_LEVEL_SUFFIXES = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu']);

// Heartbeats carry the browser's local calendar date, so the API must use the
// same time zone to accept them for that day.
function browserTimeZone(fallback) {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || fallback || 'UTC';
  } catch {
    return fallback || 'UTC';
  }
}

function normalizeHost(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .replace(/:\d+$/, '');
}

function registrableDomain(hostname) {
  const parts = normalizeHost(hostname).split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const last = parts[parts.length - 1];
  const secondLast = parts[parts.length - 2];
  if (last.length === 2 && SECOND_LEVEL_SUFFIXES.has(secondLast)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

function hostMatches(hostname, domain) {
  return Boolean(domain) && (hostname === domain || hostname.endsWith(`.${domain}`));
}

function normalizeServiceText(value) {
  return ` ${String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

function nameHasKeyword(name, keyword) {
  return normalizeServiceText(name).includes(normalizeServiceText(keyword));
}

// Pure function (exported for tests): which of the user's subscriptions does
// this hostname belong to? Most specific evidence wins: the subscription's own
// website domain, then a known service hint, then the site's name.
function matchSubscriptionForHost(hostnameInput, subscriptions) {
  const hostname = normalizeHost(hostnameInput);
  if (!hostname || !Array.isArray(subscriptions)) return null;
  const candidates = subscriptions.filter((sub) => sub && sub.subscriptionId && sub.serviceName);
  if (!candidates.length) return null;

  let best = null;
  for (const sub of candidates) {
    const domain = normalizeHost(sub.domain);
    if (hostMatches(hostname, domain) && (!best || domain.length > best.domain.length)) {
      best = { sub, domain };
    }
  }
  if (best) return { ...best.sub, matchedDomain: best.domain, matchedBy: 'domain' };

  const hintDomain = Object.keys(USAGE_SERVICE_HINTS)
    .filter((domain) => hostMatches(hostname, domain))
    .sort((a, b) => b.length - a.length)[0];
  if (hintDomain) {
    for (const keyword of USAGE_SERVICE_HINTS[hintDomain]) {
      const sub = candidates.find((candidate) => !candidate.domain && nameHasKeyword(candidate.serviceName, keyword))
        || candidates.find((candidate) => nameHasKeyword(candidate.serviceName, keyword));
      if (sub) return { ...sub, matchedDomain: hintDomain, matchedBy: 'service' };
    }
    return null;
  }

  const root = registrableDomain(hostname);
  const label = root.split('.')[0];
  if (label.length >= 4 && !GENERIC_DOMAIN_LABELS.has(label)) {
    const compact = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const sub = candidates.find((candidate) => !candidate.domain && (
      nameHasKeyword(candidate.serviceName, label) || compact(candidate.serviceName) === label
    ));
    if (sub) return { ...sub, matchedDomain: root, matchedBy: 'name' };
  }
  return null;
}

function getKnownTrackableSubscriptions(callback) {
  browser.storage.local.get(['detectedSubscriptions'], (result) => {
    const subs = Object.values(result.detectedSubscriptions || {})
      .filter((sub) => sub && sub.subscriptionId && sub.requiresReview !== true && sub.isDetectedCandidate !== true)
      .filter((sub) => !['deleted', 'canceled', 'cancelled'].includes(String(sub.status || '').toLowerCase()));
    callback(subs);
  });
}

// The list of subscriptions is a local copy. A subscription added in the
// app a minute ago is not in it yet, so on a miss the list is fetched again
// (at most once every 30 seconds) before deciding the site is not tracked.
const USAGE_LIST_REFRESH_MIN_MS = 30 * 1000;
let lastUsageListRefreshAt = 0;

function resolveUsageTarget(hostname, callback, options = {}) {
  getSubscriptionStatus((status) => {
    if (!isTierAllowed(status)) {
      callback({ track: false, reason: 'plan' });
      return;
    }
    getKnownTrackableSubscriptions((subs) => {
      const match = matchSubscriptionForHost(hostname, subs);
      if (!match) {
        const now = Date.now();
        if (options.refreshIfMissing && now - lastUsageListRefreshAt >= USAGE_LIST_REFRESH_MIN_MS) {
          lastUsageListRefreshAt = now;
          loadKnownSubscriptions(() => resolveUsageTarget(hostname, callback));
          return;
        }
        callback({ track: false, reason: subs.length ? 'not-a-subscription' : 'no-subscriptions-loaded' });
        return;
      }
      callback({
        track: true,
        subscriptionId: match.subscriptionId,
        serviceName: match.serviceName,
        domain: match.matchedDomain,
      });
    });
  });
}

function withUsageQueue(mutator) {
  const run = () => new Promise((resolve) => {
    browser.storage.local.get([USAGE_QUEUE_KEY], (result) => {
      const queue = Array.isArray(result[USAGE_QUEUE_KEY]) ? result[USAGE_QUEUE_KEY] : [];
      const next = mutator(queue);
      if (!next) { resolve(queue); return; }
      browser.storage.local.set({ [USAGE_QUEUE_KEY]: next }, () => resolve(next));
    });
  });
  usageQueueLock = usageQueueLock.then(run, run);
  return usageQueueLock;
}

function isValidUsageEvent(event) {
  return Boolean(event)
    && typeof event.eventId === 'string' && /^[A-Za-z0-9:_-]{8,128}$/.test(event.eventId)
    && typeof event.usageDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(event.usageDate)
    && typeof event.subscriptionId === 'string'
    && [event.activeSeconds, event.idleSeconds, event.backgroundSeconds].every((value) => Number.isFinite(value) && value >= 0)
    && (event.activeSeconds + event.idleSeconds + event.backgroundSeconds) > 0;
}

// A "use" is one visit: active use after at least 30 minutes without any,
// even in a tab that stayed open. It counts once the visit reaches one minute
// of active use, so a quick look does not. Decided here, not in the page, so
// it works across tabs and reloads and a closing tab never waits for storage.
// Older content scripts still send newSession themselves.
const USAGE_SESSION_GAP_MS = 30 * 60 * 1000;
const USAGE_SESSION_MIN_ACTIVE_SECONDS = 60;
let usageSessionLock = Promise.resolve();

// Resolves { newSession, visitActiveSeconds, visitCounted }: whether this
// report makes the visit count as a use, and the visit's own active time so
// far (not the day's total, which also holds earlier visits).
function markUsageSession(event) {
  if (typeof event?.sessionCandidate !== 'boolean') {
    return Promise.resolve({ newSession: event?.newSession === true, visitActiveSeconds: null, visitCounted: null });
  }
  const activeSeconds = Number(event.activeSeconds) || 0;
  if (!event.subscriptionId) return Promise.resolve({ newSession: false, visitActiveSeconds: null, visitCounted: null });
  const key = `subveris-usage-visit:${event.subscriptionId}`;
  const run = () => new Promise((resolve) => {
    browser.storage.local.get([key], (result) => {
      const now = Date.now();
      const previous = result?.[key];
      const ongoing = previous && now - Number(previous.lastActiveAt || 0) < USAGE_SESSION_GAP_MS;
      if (!(activeSeconds > 0)) {
        // Idle time only: it neither starts nor extends a visit.
        resolve({
          newSession: false,
          visitActiveSeconds: ongoing ? Number(previous.activeSeconds || 0) : null,
          visitCounted: ongoing ? Boolean(previous.counted) : null,
        });
        return;
      }
      const visit = ongoing ? { ...previous } : { startedAt: now, activeSeconds: 0, counted: false };
      // A visit marked counted by 1.5.10 or older was never confirmed by the
      // server (which could fail to save it): send its use once more.
      if (visit.counted && !visit.confirmed && !visit.pendingEventId) visit.counted = false;
      visit.activeSeconds = Number(visit.activeSeconds || 0) + activeSeconds;
      visit.lastActiveAt = now;
      const countsNow = !visit.counted && visit.activeSeconds >= USAGE_SESSION_MIN_ACTIVE_SECONDS;
      if (countsNow) {
        visit.counted = true;
        visit.confirmed = false;
        visit.pendingEventId = event.eventId || 'pending';
      }
      browser.storage.local.set({ [key]: visit }, () => resolve({
        newSession: countsNow,
        visitActiveSeconds: visit.activeSeconds,
        visitCounted: visit.counted,
      }));
    });
  });
  // Two tabs of one service report at the same time: handle them one by one.
  usageSessionLock = usageSessionLock.then(run, run);
  return usageSessionLock;
}

globalThis.markUsageSession = markUsageSession;

// After the server answered a report that started a use: keep the visit
// counted only if the server really counted it; otherwise the next report of
// this visit sends the use again.
function settleVisitCount(event, body) {
  if (!event?.newSession || !event.subscriptionId) return Promise.resolve();
  if (typeof body?.countedUse !== 'boolean') return Promise.resolve(); // duplicate or older server: unknown
  const key = `subveris-usage-visit:${event.subscriptionId}`;
  const run = () => new Promise((resolve) => {
    browser.storage.local.get([key], (result) => {
      const visit = result?.[key];
      if (!visit || visit.pendingEventId !== event.eventId) {
        resolve();
        return;
      }
      const next = { ...visit, pendingEventId: null };
      if (body.countedUse) next.confirmed = true;
      else next.counted = false;
      browser.storage.local.set({ [key]: next }, () => resolve());
    });
  });
  usageSessionLock = usageSessionLock.then(run, run);
  return usageSessionLock;
}

globalThis.settleVisitCount = settleVisitCount;

function enqueueUsageEvent(event) {
  const clamp = (value, max) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)));
  const normalized = {
    eventId: String(event.eventId || ''),
    subscriptionId: String(event.subscriptionId || ''),
    serviceName: String(event.serviceName || '').slice(0, 120),
    domain: normalizeHost(event.domain),
    serviceUrl: typeof event.serviceUrl === 'string' ? event.serviceUrl.slice(0, 300) : null,
    usageDate: String(event.usageDate || ''),
    activeSeconds: clamp(event.activeSeconds, 3600),
    idleSeconds: clamp(event.idleSeconds, 3600),
    backgroundSeconds: clamp(event.backgroundSeconds, 6 * 3600),
    newSession: event.newSession === true,
    // Only for the log line: this visit's own active time and whether it counts as a use.
    visitActiveSeconds: Number.isFinite(Number(event.visitActiveSeconds)) && event.visitActiveSeconds !== null
      ? clamp(event.visitActiveSeconds, 24 * 3600)
      : null,
    visitCounted: typeof event.visitCounted === 'boolean' ? event.visitCounted : null,
    createdAt: Date.now(),
    attempts: 0,
  };
  if (!isValidUsageEvent(normalized)) return Promise.resolve(false);
  return withUsageQueue((queue) => {
    if (queue.some((item) => item.eventId === normalized.eventId)) return null;
    const fresh = queue.filter((item) => Date.now() - Number(item.createdAt || 0) < USAGE_EVENT_MAX_AGE_MS);
    fresh.push(normalized);
    return fresh.slice(-USAGE_QUEUE_LIMIT);
  }).then(() => true);
}

function scheduleUsageFlush(delayMs = 2000) {
  if (usageFlushTimer) clearTimeout(usageFlushTimer);
  usageFlushTimer = setTimeout(() => {
    usageFlushTimer = null;
    flushUsageQueue();
  }, delayMs);
}

function postUsageEvent(apiUrl, token, timeZone, event) {
  return fetch(`${apiUrl}/api/extension/usage-sync?timeZone=${encodeURIComponent(timeZone)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({
      eventId: event.eventId,
      subscriptionId: event.subscriptionId,
      serviceName: event.serviceName,
      domain: event.domain,
      serviceUrl: event.serviceUrl,
      usageDate: event.usageDate,
      activeSeconds: event.activeSeconds,
      idleSeconds: event.idleSeconds,
      backgroundSeconds: event.backgroundSeconds,
      newSession: event.newSession,
      extensionVersion: EXTENSION_VERSION,
    }),
  });
}

// Pure (exported for tests): what to do with a usage heartbeat after the
// server answered, and the line to log, so a failure is never silent.
function formatUsageDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

function describeUsageSyncOutcome(status, body, event) {
  const label = `${event?.serviceName || event?.domain || 'subscription'} (${event?.usageDate || 'today'})`;
  const parts = [`+${formatUsageDuration(event?.activeSeconds)} active`];
  if (Number(event?.idleSeconds) > 0) parts.push(`${formatUsageDuration(event.idleSeconds)} idle`);
  const serverError = typeof body?.error === 'string' ? body.error : '';
  if (status >= 200 && status < 300) {
    if (body?.dailyUsageRecorded === false) {
      return {
        action: 'done',
        level: 'warn',
        message: `Usage sent for ${label}, but Subveris could not store the daily total. Apply the latest database migrations (supabase db push).`,
      };
    }
    if (body?.usageCountSaved === false) {
      return {
        action: 'done',
        level: 'warn',
        message: `Usage time saved for ${label}, but Subveris could not update the subscription's use count. Apply the latest database migrations (supabase db push) and deploy the api function.`,
      };
    }
    // This visit's own time, never the day's total (which also holds earlier visits).
    let visit = '';
    if (event?.visitActiveSeconds !== null && event?.visitActiveSeconds !== undefined) {
      const thisMonth = Number.isFinite(Number(body?.monthlyUsageCount)) && body?.monthlyUsageCount !== null
        ? `, ${body.monthlyUsageCount} this month`
        : '';
      const serverCounted = typeof body?.countedUse === 'boolean' ? body.countedUse : Boolean(event?.newSession);
      const useNote = event?.newSession && !serverCounted
        ? ', but the server did not count the use; it is sent again with the next report'
        : serverCounted
        ? `, now counted as a use (${thisMonth.replace(/^, /, '') || 'new use'})`
        : event?.visitCounted
          ? ', counted as a use'
          : `, not a use yet (a visit counts from ${formatUsageDuration(USAGE_SESSION_MIN_ACTIVE_SECONDS)} active)`;
      visit = ` This visit: ${formatUsageDuration(event.visitActiveSeconds)} active${useNote}.`;
    }
    const serverNote = body?.dailyUsageRecorded === undefined && !body?.duplicate
      ? ' (Update the api function on the server for the latest usage counting.)'
      : '';
    return { action: 'done', level: 'info', message: `Usage saved: ${label}, ${parts.join(', ')}.${visit}${serverNote}` };
  }
  if (status === 404 && serverError === 'Not found') {
    // An older Subveris server without the usage endpoint. Keep the time (up
    // to 7 days, without using up retries) and send it once the server is updated.
    return {
      action: 'wait',
      level: 'warn',
      message: 'The Subveris server does not have the usage endpoint yet (deploy the api function). Usage is kept and sent again later.',
    };
  }
  if (status === 404) {
    return { action: 'done', level: 'info', message: `Usage not saved: ${serverError || `no subscription matches ${label}`}` };
  }
  if (status === 403) {
    return { action: 'done', level: 'info', message: `Usage not saved: ${serverError || 'your plan does not include usage tracking'}` };
  }
  if (status === 400) {
    return { action: 'done', level: 'warn', message: `Usage not saved (rejected): ${serverError || 'invalid request'}` };
  }
  if (status === 401) {
    return { action: 'stop', level: 'info', message: 'Usage kept: the extension is signed out. Open Subveris to sign in again.' };
  }
  return { action: 'retry', level: 'warn', message: `Usage kept for a retry: the server answered ${status}${serverError ? ` (${serverError})` : ''}.` };
}

globalThis.describeUsageSyncOutcome = describeUsageSyncOutcome;
globalThis.formatUsageDuration = formatUsageDuration;
globalThis.flushUsageQueue = flushUsageQueue;

// Sends queued heartbeats one by one. Delivered, duplicate or permanently
// rejected events leave the queue; network and server errors keep them for
// the next alarm (at most USAGE_EVENT_MAX_ATTEMPTS tries within 7 days).
async function flushUsageQueue() {
  if (usageFlushInFlight) return;
  usageFlushInFlight = true;
  try {
    const stored = await new Promise((resolve) => browser.storage.local.get(
      ['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl', 'accountTimeZone', 'subscription_status', USAGE_QUEUE_KEY],
      resolve,
    ));
    const queue = Array.isArray(stored[USAGE_QUEUE_KEY]) ? stored[USAGE_QUEUE_KEY] : [];
    if (!queue.length) return;

    if (!isTierAllowed(String(stored.subscription_status || 'free').toLowerCase())) {
      // Usage is not stored for the Free plan; do not keep it around either.
      await withUsageQueue(() => []);
      return;
    }

    let token = pickApiToken(stored);
    if (!token) return;
    const apiUrl = normalizeApiUrl(stored.subverisApiUrl || DEFAULT_API_URL);
    const timeZone = browserTimeZone(stored.accountTimeZone);
    const done = new Set();
    const failed = new Set();
    let refreshedSession = false;

    for (const event of queue.slice(0, 50)) {
      let response = null;
      try {
        response = await postUsageEvent(apiUrl, token, timeZone, event);
        if (response.status === 401 && !refreshedSession) {
          refreshedSession = true;
          // First the other token the extension holds, then a renewed session.
          const otherToken = [stored.authToken, stored.supabaseAuthToken]
            .find((candidate) => candidate && candidate !== token
              && (candidate === stored.authToken || isUsableWebsiteToken(candidate)));
          if (otherToken) {
            const retry = await postUsageEvent(apiUrl, otherToken, timeZone, event);
            if (retry.status !== 401) {
              token = otherToken;
              response = retry;
            }
          }
          if (response.status === 401) {
            const refreshed = await new Promise((resolve) => refreshOpaqueSessionFromStoredRawToken(resolve));
            if (!refreshed) {
              console.warn('[Background] Usage not sent: the server did not accept the sign-in. Open Subveris in this browser and sign in again; the usage stays queued.');
              break;
            }
            const updated = await new Promise((resolve) => browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt'], resolve));
            token = pickApiToken(updated);
            response = await postUsageEvent(apiUrl, token, timeZone, event);
          }
        }
      } catch (error) {
        console.info('[Background] Usage heartbeat will be retried (network):', error?.message || error);
        failed.add(event.eventId);
        break;
      }

      const body = await response.clone().json().catch(() => ({}));
      if (response.ok) await settleVisitCount(event, body);
      const outcome = describeUsageSyncOutcome(response.status, body, event);
      if (outcome.level === 'warn') console.warn(`[Background] ${outcome.message}`);
      else console.info(`[Background] ${outcome.message}`);
      if (outcome.action === 'done') {
        done.add(event.eventId);
        continue;
      }
      if (outcome.action === 'stop' || outcome.action === 'wait') break;
      failed.add(event.eventId);
      break;
    }

    await withUsageQueue((current) => current
      .filter((item) => !done.has(item.eventId))
      .map((item) => (failed.has(item.eventId) ? { ...item, attempts: Number(item.attempts || 0) + 1 } : item))
      .filter((item) => Number(item.attempts || 0) < USAGE_EVENT_MAX_ATTEMPTS)
      .filter((item) => Date.now() - Number(item.createdAt || 0) < USAGE_EVENT_MAX_AGE_MS));

    if (done.size > 0 && queue.length > done.size && failed.size === 0) {
      scheduleUsageFlush(500);
    }
  } catch (error) {
    console.warn('[Background] Usage queue flush failed:', error);
  } finally {
    usageFlushInFlight = false;
  }
}

// Hourly "the extension is running" ping. It lets Subveris tell "you did not
// use this" apart from "we could not measure it" (browser closed, extension off).
function sendTrackingHeartbeat() {
  browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl', 'accountTimeZone', 'subscription_status'], (stored) => {
    const token = pickApiToken(stored);
    if (!token || !isTierAllowed(String(stored.subscription_status || 'free').toLowerCase())) return;
    const apiUrl = normalizeApiUrl(stored.subverisApiUrl || DEFAULT_API_URL);
    const timeZone = browserTimeZone(stored.accountTimeZone);
    fetch(`${apiUrl}/api/extension/usage-sync?timeZone=${encodeURIComponent(timeZone)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ heartbeatOnly: true, extensionVersion: EXTENSION_VERSION }),
    }).catch(() => {});
  });
}

function ensureUsageAlarms() {
  if (!browser.alarms || typeof browser.alarms.get !== 'function') return;
  // alarms.create() resets an existing alarm, so only create missing ones;
  // otherwise every service-worker wake-up would postpone the hourly ping.
  browser.alarms.get(USAGE_FLUSH_ALARM, (alarm) => {
    if (!alarm) browser.alarms.create(USAGE_FLUSH_ALARM, { periodInMinutes: 1 });
  });
  browser.alarms.get(TRACKING_HEARTBEAT_ALARM, (alarm) => {
    if (!alarm) browser.alarms.create(TRACKING_HEARTBEAT_ALARM, { delayInMinutes: 1, periodInMinutes: 60 });
  });
}

globalThis.matchSubscriptionForHost = matchSubscriptionForHost;
globalThis.isValidUsageEvent = isValidUsageEvent;
globalThis.registrableDomain = registrableDomain;
globalThis.resolveUsageTarget = resolveUsageTarget;

ensureUsageAlarms();
browser.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === USAGE_FLUSH_ALARM) flushUsageQueue();
  if (alarm.name === TRACKING_HEARTBEAT_ALARM) sendTrackingHeartbeat();
});


// Listen for messages from content script
browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Background] Received message:', request.type, 'from:', sender.url);

  if (request.type === 'GET_GMAIL_STATUS') {
    browser.storage.local.get(['gmailAuthToken', 'gmailUserUUID', 'supabaseUserUUID'], (result) => {
      const authorized = Boolean(result.gmailAuthToken && result.gmailUserUUID && result.gmailUserUUID === result.supabaseUserUUID);
      sendResponse({ authorized });
    });
    return true;
  }

  if (request.type === 'DISCONNECT_GMAIL') {
    clearGmailAuthorization((success) => {
      sendResponse({ success });
    });
    return true;
  }

  if (request.type === 'GET_AUTH_TOKEN') {
    browser.storage.local.get(['authToken'], (result) => {
      console.log('[Background] Sending auth token:', result.authToken ? 'FOUND' : 'NOT FOUND');
      sendResponse({ token: result.authToken || null });
    });
    return true;
  }

  if (request.type === 'SUBVERIS_AUTH_LOGOUT') {
    browser.storage.local.get(['supabaseUserUUID'], (result) => {
      const currentUserId = result.supabaseUserUUID || null;
      const logoutUserId = request.userId || null;

      if (currentUserId && logoutUserId && currentUserId !== logoutUserId) {
        console.log('[Background] Ignoring stale logout event for different user:', logoutUserId, 'current:', currentUserId);
        sendResponse({ success: true, cleared: false, reason: 'stale-user-logout' });
        return;
      }

      clearStoredAccountState(() => sendResponse({ success: true, cleared: true }));
    });
    return true;
  }

  if (request.type === 'SUBVERIS_AUTH_TOKEN') {
    const apiUrl = normalizeApiUrl(request.apiUrl);
    const rawToken = request.token;

    if (!rawToken || !request.userId) {
      sendResponse({ success: false, error: 'Missing auth token or user ID' });
      return false;
    }

    if (!isUsableWebsiteToken(rawToken)) {
      // The page sent its saved login from an earlier visit before renewing
      // it. Wait for the renewed token instead of asking the server, which
      // would only answer Unauthorized.
      console.info('[Background] Skipping an expired website token; waiting for the renewed one.');
      sendResponse({ success: false, stale: true, error: 'Waiting for a renewed Subveris login.' });
      return false;
    }

    browser.storage.local.get(['supabaseUserUUID', 'authToken', 'extensionSessionExpiresAt'], (current) => {
    // Same account and the extension's own session is still valid: keep it.
    // The page sends its login on every load; exchanging it each time only
    // repeated the sign-in. Detection still runs: the cookie scan (once per
    // account) and the Gmail check (at most once an hour).
    if (current.supabaseUserUUID === request.userId && isExtensionSessionFresh(current)) {
      browser.storage.local.set({ supabaseAuthToken: rawToken, subverisApiUrl: apiUrl }, () => {
        if (Date.now() - lastKnownSubscriptionsRefresh > 60 * 1000) loadKnownSubscriptions();
        refreshSubscriptionStatus((status) => {
          if (isTierAllowed(status)) {
            runCookieSessionScan();
            scanGmailForSubscriptions();
          }
          sendResponse({ success: true, stored: true, reused: true, sessionToken: current.authToken, status });
        });
      });
      return;
    }
    console.log('[Background] Exchanging raw extension auth token for an opaque session for user:', request.userId);
    clearStateForAccountSwitch(request.userId, () => exchangeForExtensionSession(apiUrl, rawToken, request.userId).then((data) => {

      const sessionId = crypto.randomUUID();
      const csrfToken = crypto.randomUUID();
      const opaqueToken = data.sessionToken || null;

      browser.storage.local.set({
        authToken: opaqueToken,
        supabaseAuthToken: rawToken,
        authSessionId: sessionId,
        authCsrfToken: csrfToken,
        supabaseUserUUID: request.userId,
        subverisApiUrl: apiUrl,
        extensionSessionExpiresAt: data.expiresAt || null,
      }, () => {
        if (browser.runtime.lastError) {
          console.error('[Background] Storage error:', browser.runtime.lastError);
          sendResponse({ success: false, error: browser.runtime.lastError });
        } else {
          console.log('[Background] Stored opaque extension session token and API URL: User ID =', request.userId, 'apiUrl =', apiUrl);
          refreshSubscriptionStatus((status, statusError) => {
            if (statusError) {
              sendResponse({ success: false, error: 'Could not verify your Subveris plan.' });
              return;
            }
            if (!isTierAllowed(status)) {
              sendResponse({ success: false, error: 'An active Premium or Family plan is required.' });
              return;
            }
            runCookieSessionScan();
            loadKnownSubscriptions();
            // Start Gmail evaluation immediately after the extension session is ready.
            // The scan will report a skipped event when Gmail has not been authorized in the extension.
            scanGmailForSubscriptions(true);
            sendResponse({ success: true, stored: true, sessionId, csrfToken, sessionToken: opaqueToken, status });
          });
        }
      });
    }).catch((error) => {
      if (error?.status === 401) {
        // Signed out or revoked on the website; the page sends a new token
        // (or a logout) when its login changes.
        console.info('[Background] Subveris did not accept this login token; waiting for a new one.');
        sendResponse({ success: false, error: 'Your Subveris login has expired. Reload Subveris to reconnect.' });
        return;
      }
      console.error('[Background] Failed to exchange raw token for opaque session:', error);
      sendResponse({ success: false, error: error.message || 'Failed to exchange session' });
    }));
    });
    return true;
  }

  if (request.type === 'SHOULD_TRACK_USAGE') {
    const hostname = normalizeHost(request.hostname || sender?.tab?.url || '');
    resolveUsageTarget(hostname, sendResponse, { refreshIfMissing: true });
    return true;
  }

  if (request.type === 'USAGE_HEARTBEAT') {
    const event = request.event || {};
    const hostname = normalizeHost(sender?.tab?.url || event.domain || '');
    // Re-check the match here: a content script cannot report usage for a
    // subscription that does not belong to the page it runs on.
    resolveUsageTarget(hostname, (target) => {
      if (!target.track || target.subscriptionId !== event.subscriptionId) {
        const reasons = {
          plan: 'the plan does not include usage tracking',
          'no-subscriptions-loaded': 'the extension has no subscription list yet',
          'not-a-subscription': `${hostname} is not in the extension's subscription list`,
        };
        console.warn(`[Background] Usage not saved: ${reasons[target.reason] || 'the page and its subscription no longer match'}.`);
        sendResponse({ queued: false, reason: target.reason || 'mismatch' });
        return;
      }
      markUsageSession(event).then((visit) => enqueueUsageEvent({
        ...event,
        newSession: visit.newSession,
        visitActiveSeconds: visit.visitActiveSeconds,
        visitCounted: visit.visitCounted,
        serviceName: target.serviceName,
        domain: target.domain,
      })).then((queued) => {
        if (queued) scheduleUsageFlush(event.final ? 200 : 2000);
        sendResponse({ queued });
      });
    }, { refreshIfMissing: true });
    return true;
  }

  if (request.type === 'TRACK_USAGE') {
    // Pre-1.5 content scripts (still open in old tabs after an update) reported
    // "time the tab was open", which is not real usage. Ignore it.
    sendResponse({ success: true, skipped: true, reason: 'legacy-usage-ignored' });
    return false;
  }

  if (request.type === 'CHECKOUT_OVERLAP') {
    const payload = request.payload || {};
    const merchantName = String(payload.merchantName || '').trim();
    const merchantDomain = String(payload.merchantDomain || '').trim().toLowerCase();
    const category = String(payload.category || '').trim();
    if (!merchantName || !merchantDomain || !category) {
      sendResponse({ success: false, error: 'Checkout details are incomplete.' });
      return false;
    }

    ensureTierAccess((allowed, status) => {
      if (!allowed) {
        sendResponse({ success: false, error: `An active Premium or Family plan is required (current: ${status || 'unknown'}).` });
        return;
      }

      browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl'], (stored) => {
        const apiUrl = normalizeApiUrl(stored.subverisApiUrl || DEFAULT_API_URL);
        const token = pickApiToken(stored);
        if (!token) {
          sendResponse({ success: false, error: 'No authenticated Subveris session is available.' });
          return;
        }

        const submitAlert = (activeToken, retried = false) => {
          fetch(`${apiUrl}/api/extension/checkout-overlap-alert`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + activeToken,
            },
            body: JSON.stringify({ merchantName, merchantDomain, category }),
            keepalive: true,
          }).then(async (response) => {
            const result = await response.json().catch(() => ({}));
            if (response.status === 401 && !retried) {
              refreshOpaqueSessionFromStoredRawToken((refreshed) => {
                if (!refreshed) {
                  sendResponse({ success: false, error: 'Subveris session expired; please sign in again.' });
                  return;
                }
                browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt'], (updated) => {
                  submitAlert(pickApiToken(updated), true);
                });
              });
              return;
            }
            if (!response.ok) {
              sendResponse({ success: false, error: result.error || `Checkout alert request failed (${response.status}).` });
              return;
            }
            sendResponse(result);
          }).catch((error) => {
            console.error('[Background] Checkout overlap alert request failed:', error);
            sendResponse({ success: false, error: 'Could not check for a subscription overlap.' });
          });
        };

        submitAlert(token);
      });
    });
    return true;
  }

  if (request.type === 'CHECK_SERVICE_SESSION') {
    const domain = String(request.domain || '').replace(/^www\./i, '').toLowerCase();
    if (!domain) {
      sendResponse({ authenticated: false });
      return false;
    }
    browser.cookies.getAll({ domain }, (cookies) => {
      const sessionCookiePattern = /(sess|session|auth|token|login|user|account|sid)/i;
      const authenticated = (cookies || []).some((cookie) => sessionCookiePattern.test(cookie.name || ''));
      sendResponse({ authenticated });
    });
    return true;
  }

  if (request.type === 'DETECT_SUBSCRIPTION') {
    const { serviceName, domain, detectedAt } = request;
    console.log('[Background] Ignoring authenticated-session detection without an existing Subveris subscription:', serviceName);
    ensureTierAccess((allowed, status) => {
      if (!allowed) {
        sendResponse({ success: false, error: `Extension requires an active Premium or Family plan (current: ${status || 'unknown'}).` });
        return;
      }
      sendResponse({ success: false, skipped: true, error: 'An authenticated website session is not proof of a subscription.' });
    });
    return true;
  }

  if (request.type === 'REQUEST_GUIDED_CANCELLATION') {
    requestGuidedCancellation(request.subscription).then(sendResponse);
    return true;
  }

  if (request.type === 'APPROVE_REVIEWED_SUBSCRIPTION') {
    approveReviewedSubscription(request.serviceName, sendResponse);
    return true;
  }

  if (request.type === 'DISMISS_REVIEWED_SUBSCRIPTION') {
    dismissReviewedSubscription(request.serviceName, sendResponse);
    return true;
  }

  if (request.type === 'MARK_SUBSCRIPTION_CANCELLED') {
    markSubscriptionCancelled(request.subscriptionId, sendResponse);
    return true;
  }

  if (request.type === 'PRICE_DISCOVERY') {
    const payload = request.payload || {};

    browser.storage.local.get(['authToken', 'subverisApiUrl', 'supabaseUserUUID'], (result) => {
      const token = result.authToken;
      const apiUrl = result.subverisApiUrl || DEFAULT_API_URL;

      browser.storage.local.set({
        detectedSubscription: payload,
        lastDetectedSubscriptionAt: Date.now()
      }, () => {
        if (browser.runtime.lastError) {
          console.error('[Background] Failed to store detected subscription:', browser.runtime.lastError);
          sendResponse({ success: false, error: browser.runtime.lastError });
          return;
        }

        if (!token) {
          console.warn('[Background] Skipped syncing detected subscription because no auth token was available.');
          sendResponse({ success: true, stored: true, synced: false });
          return;
        }

        const syncPayload = {
          ...payload,
          authToken: token,
          userId: result.supabaseUserUUID || null,
          rollingWindowDays: 30,
        };

        fetch(`${apiUrl}/api/extension/usage-sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(syncPayload),
          keepalive: true
        }).then((response) => {
          console.log('[Background] Discovery sync response status:', response.status);
          if (!response.ok) {
            console.warn('[Background] Discovery sync failed:', response.status, response.statusText);
            sendResponse({ success: true, stored: true, synced: false, status: response.status });
            return;
          }

          response.json().catch(() => ({})).then((body) => {
            console.log('[Background] Discovery sync success:', body);
            sendResponse({ success: true, stored: true, synced: true, body });
          });
        }).catch((error) => {
          console.error('[Background] Discovery sync request failed:', error);
          sendResponse({ success: true, stored: true, synced: false, error: String(error) });
        });
      });
    });
    return true;
  }

  if (request.type === 'authorizeGmail') {
    // Attempt Gmail authorization via backend OAuth endpoint
      browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'subverisApiUrl', 'supabaseUserUUID'], (result) => {
        const token = pickApiToken(result);
      const apiUrl = result.subverisApiUrl || DEFAULT_API_URL;

      if (!token || !result.supabaseUserUUID) {
        sendResponse({ success: false, error: 'Not authenticated' });
        return;
      }

      // Request OAuth URL from backend
      const redirectUri = typeof browser.identity?.getRedirectURL === 'function'
        ? browser.identity.getRedirectURL()
        : null;
      if (!redirectUri) {
        sendResponse({ success: false, error: 'This extension did not provide an OAuth redirect URI. Reload the installed extension and try again.' });
        return;
      }

      const oauthUrlRequest = `${apiUrl}/api/auth/gmail-oauth-url?redirect_uri=${encodeURIComponent(redirectUri)}`;
      console.info('[Background] Requesting Gmail OAuth consent flow', { redirectUri });
      fetch(oauthUrlRequest, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        }
      }).then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || `Gmail OAuth URL request failed (HTTP ${response.status})`);
        }
        if (!data.oauthUrl) {
          throw new Error('No OAuth URL from backend');
        }
        const authorizationUrl = new URL(data.oauthUrl);
        const oauthClientId = authorizationUrl.searchParams.get('client_id');
        const oauthRedirectUri = authorizationUrl.searchParams.get('redirect_uri');
        if (authorizationUrl.origin !== 'https://accounts.google.com' || !oauthClientId || !oauthRedirectUri) {
          throw new Error('The backend returned an invalid Google OAuth URL. Check the deployed Google OAuth client configuration.');
        }
        if (oauthRedirectUri !== redirectUri) {
          throw new Error(`OAuth callback mismatch: extension requested ${redirectUri}, but backend returned ${oauthRedirectUri}.`);
        }
        console.info('[Background] Launching Google OAuth', { clientId: oauthClientId, redirectUri: oauthRedirectUri });

        if (gmailOAuthFlowInProgress) {
          sendResponse({ success: false, error: 'A Google sign-in window is already open. Finish or close it, then reconnect Gmail.' });
          return;
        }
        gmailOAuthFlowInProgress = true;

        // Open OAuth URL in a new window
        browser.identity.launchWebAuthFlow({
          url: data.oauthUrl,
          interactive: true
        }, (redirectUrl) => {
          const launchError = browser.runtime.lastError;
          gmailOAuthFlowInProgress = false;
          if (!redirectUrl) {
            const runtimeMessage = launchError?.message || 'OAuth flow ended without a callback';
            const alreadyRunning = isGmailOAuthFlowBusyError(runtimeMessage);
            const errorMessage = /authorization page could not be loaded/i.test(runtimeMessage)
              ? `Google could not load OAuth client ${oauthClientId} with callback ${oauthRedirectUri}. Confirm this exact callback is authorized on that client and that the OAuth client is enabled.`
              : alreadyRunning
                ? 'A Google sign-in window is already open. Finish or close it, then reconnect Gmail.'
                : runtimeMessage;
            const userDidNotApprove = /did not approve|access was denied|cancelled|canceled|aborted/i.test(errorMessage);
            if (userDidNotApprove) {
              console.info('[Background] Gmail OAuth was not completed because access was not approved.');
              sendResponse({
                success: false,
                cancelled: true,
                error: 'Gmail access was not approved. Select Allow on the Google consent screen to connect Gmail.'
              });
            } else {
              console.error('[Background] Gmail OAuth did not return a callback:', errorMessage);
              sendResponse({ success: false, error: errorMessage });
            }
            return;
          }

          // Extract authorization code from redirect URL
          try {
            const url = new URL(redirectUrl);
            const oauthError = url.searchParams.get('error');
            if (oauthError) {
              const errorDescription = url.searchParams.get('error_description') || oauthError;
              console.error('[Background] Gmail OAuth provider error:', errorDescription);
              sendResponse({ success: false, error: errorDescription });
              return;
            }
            const code = url.searchParams.get('code');
            
            if (!code) {
              sendResponse({ success: false, error: 'No auth code received' });
              return;
            }

            // Exchange code for token via backend
            fetch(`${apiUrl}/api/auth/gmail-token`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({ code, redirect_uri: redirectUri })
            }).then(r => r.json()).then(tokenData => {
              if (!tokenData.access_token) {
                throw new Error('No access token received');
              }

              // Store Gmail token
              browser.storage.local.set({
                gmailAuthToken: tokenData.access_token,
                gmailTokenExpiry: Date.now() + (tokenData.expires_in * 1000),
                gmailUserUUID: result.supabaseUserUUID,
                gmailReauthorizationRequired: false,
              }, () => {
                console.log('[Background] Gmail authorized successfully');
                scanGmailForSubscriptions(true);
                sendResponse({ success: true });
              });
            }).catch(err => {
              console.error('[Background] Token exchange failed:', err);
              sendResponse({ success: false, error: err.message });
            });
          } catch (err) {
            console.error('[Background] OAuth flow error:', err);
            sendResponse({ success: false, error: err.message });
          }
        });
      }).catch(err => {
        console.error('[Background] OAuth URL request failed:', err);
        sendResponse({ success: false, error: err.message });
      });
    });
    return true;
  }

  console.log('[Background] Unknown message type:', request.type);
});

// Email scanning: detect subscription receipts from Gmail
function getGmailMessageAgeDays(msgData) {
  const rawInternalDate = msgData?.internalDate;
  const headerDate = msgData?.payload?.headers?.find((header) => header.name?.toLowerCase() === 'date')?.value;
  const rawDate = rawInternalDate || headerDate;

  if (!rawDate) {
    return null;
  }

  const ms = Number(rawDate);
  const timestamp = Number.isFinite(ms) ? ms : Date.parse(rawDate);

  if (!Number.isFinite(timestamp)) {
    return null;
  }

  return Math.floor((Date.now() - timestamp) / 86400000);
}

const GMAIL_CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK'];
const GMAIL_CURRENCY_CODE_PATTERN = GMAIL_CURRENCY_CODES.join('|');

// Currency of a matched symbol or code. "$" alone is US dollars unless prefixed (CA$, A$, NZ$).
function gmailCurrencyFromToken(token) {
  const value = String(token || '').trim().toUpperCase();
  if (!value) return null;
  if (GMAIL_CURRENCY_CODES.includes(value)) return value;
  if (value.includes('€')) return 'EUR';
  if (value.includes('£')) return 'GBP';
  if (value.includes('¥')) return 'JPY';
  if (/^(?:CA|C)\$$/.test(value)) return 'CAD';
  if (/^(?:AU|A)\$$/.test(value)) return 'AUD';
  if (value === 'NZ$') return 'NZD';
  if (value === '$' || value === 'US$') return 'USD';
  return null;
}

function normalizeGmailNumber(rawValue) {
  let normalized = rawValue;
  if (normalized.includes(',') && normalized.includes('.')) {
    const decimalSeparator = normalized.lastIndexOf(',') > normalized.lastIndexOf('.') ? ',' : '.';
    const thousandsSeparator = decimalSeparator === ',' ? '.' : ',';
    normalized = normalized.replaceAll(thousandsSeparator, '').replace(decimalSeparator, '.');
  } else if (normalized.includes(',')) {
    const decimalDigits = normalized.length - normalized.lastIndexOf(',') - 1;
    normalized = decimalDigits > 0 && decimalDigits <= 2
      ? normalized.replace(',', '.')
      : normalized.replace(/,/g, '');
  } else if (normalized.includes('.')) {
    const decimalDigits = normalized.length - normalized.lastIndexOf('.') - 1;
    if (decimalDigits > 2) normalized = normalized.replace(/\./g, '');
  }
  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? amount : null;
}

// Amount and currency of a receipt, from the first amount that carries a currency
// (symbol or code before or after it), else from a labelled amount ("Total: 9.99").
function extractGmailMoney(text) {
  if (!text) {
    return null;
  }

  const numberPattern = String.raw`((?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?)`;
  const leadingCurrencyMatch = text.match(new RegExp(String.raw`((?:US|CA|C|AU|A|NZ)?\$|[€£¥]|\b(?:${GMAIL_CURRENCY_CODE_PATTERN})\b)\s*${numberPattern}`, 'i'));
  const trailingCurrencyMatch = text.match(new RegExp(String.raw`${numberPattern}\s*([€£¥$]|\b(?:${GMAIL_CURRENCY_CODE_PATTERN})\b)`, 'i'));
  const labeledMatch = text.match(new RegExp(`(?:amount(?:\\s+(?:due|paid|charged))?|total(?:\\s+(?:due|paid))?|subtotal|price|cost|fee|charged|charge|paid|payment(?:\\s+(?:of|for))?|bedrag|totaal|prix|montant)[^\\d]{0,12}${numberPattern}`, 'i'));

  let rawValue = null;
  let currency = null;
  if (leadingCurrencyMatch && (!trailingCurrencyMatch || leadingCurrencyMatch.index <= trailingCurrencyMatch.index)) {
    rawValue = leadingCurrencyMatch[2];
    currency = gmailCurrencyFromToken(leadingCurrencyMatch[1]);
  } else if (trailingCurrencyMatch) {
    rawValue = trailingCurrencyMatch[1];
    currency = gmailCurrencyFromToken(trailingCurrencyMatch[2]);
  } else if (labeledMatch) {
    rawValue = labeledMatch[1];
  }
  if (!rawValue) return null;
  const amount = normalizeGmailNumber(rawValue);
  return amount === null ? null : { amount, currency };
}

function extractGmailAmount(text) {
  return extractGmailMoney(text)?.amount ?? null;
}

// Billing frequency stated in a receipt (English, Dutch, French). Monthly when nothing says otherwise.
function extractGmailFrequency(text) {
  const value = String(text || '');
  if (/\b(?:annual(?:ly)?|yearly|per year|a year|\/\s*(?:yr|year)|12[- ]month|jaarlijks|jaarabonnement|per jaar|annuel(?:le)?|par an)\b/i.test(value)) return 'yearly';
  if (/\b(?:quarterly|every 3 months|per kwartaal|trimestriel(?:le)?)\b/i.test(value)) return 'quarterly';
  if (/\b(?:weekly|per week|a week|\/\s*(?:wk|week)|wekelijks|hebdomadaire|par semaine)\b/i.test(value)) return 'weekly';
  return 'monthly';
}

const GMAIL_MONTH_NAMES = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  januari: 1, februari: 2, maart: 3, mei: 5, juni: 6, juli: 7, augustus: 8, oktober: 10,
  janvier: 1, 'février': 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, 'août': 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, 'décembre': 12, decembre: 12,
};

function gmailIsoDate(year, month, day) {
  const y = Number(year) < 100 ? 2000 + Number(year) : Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return date.toISOString().slice(0, 10);
}

// Next renewal or billing date in a receipt. Prefers a date next to renewal wording,
// reads "15 January 2027", "January 15, 2027", "15 januari 2027", "15 janvier 2027",
// ISO dates, and numeric dates (day first for European receipts, unless that is impossible).
function extractGmailRenewalDate(text) {
  if (!text) {
    return null;
  }
  const value = String(text);
  const monthAlternation = Object.keys(GMAIL_MONTH_NAMES).sort((a, b) => b.length - a.length).join('|');
  const european = /€|\bEUR\b|£|\bGBP\b|\b(?:factuur|abonnement|verlenging|facture|renouvellement|betaling|paiement)\b/i.test(value);
  const parsers = [
    [new RegExp(String.raw`\b(\d{4})-(\d{1,2})-(\d{1,2})\b`), (m) => gmailIsoDate(m[1], m[2], m[3])],
    [new RegExp(String.raw`\b(\d{1,2})\.?\s+(${monthAlternation})\.?,?\s+(\d{4})\b`, 'i'), (m) => gmailIsoDate(m[3], GMAIL_MONTH_NAMES[m[2].toLowerCase()], m[1])],
    [new RegExp(String.raw`\b(${monthAlternation})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b`, 'i'), (m) => gmailIsoDate(m[3], GMAIL_MONTH_NAMES[m[1].toLowerCase()], m[2])],
    [new RegExp(String.raw`\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b`), (m) => {
      const first = Number(m[1]);
      const second = Number(m[2]);
      const dayFirst = first > 12 || (second <= 12 && european);
      return dayFirst ? gmailIsoDate(m[3], second, first) : gmailIsoDate(m[3], first, second);
    }],
  ];
  // A date right after renewal wording wins over any other date in the message.
  const renewalWording = /(?:renew(?:al|s|ed)?|next (?:charge|billing|payment)|billing date|expires?|verleng(?:ing|d)?|vervaldatum|volgende betaling|renouvel(?:lement|é)?|prochain (?:paiement|prélèvement)|expire)/i;
  const renewalIndex = value.search(renewalWording);
  const windows = renewalIndex >= 0 ? [value.slice(renewalIndex, renewalIndex + 80), value] : [value];
  for (const windowText of windows) {
    let best = null;
    for (const [pattern, toIso] of parsers) {
      const match = windowText.match(pattern);
      if (!match) continue;
      const iso = toIso(match);
      if (iso && (!best || match.index < best.index)) best = { iso, index: match.index };
    }
    if (best) return best.iso;
  }
  return null;
}

function decodeGmailBody(data) {
  if (!data) return '';
  try {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(normalized);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch (error) {
    console.warn('[Background] Could not decode Gmail body part:', error);
    return '';
  }
}

function extractGmailBody(payload) {
  if (!payload || payload.filename) return '';
  const parts = Array.isArray(payload.parts) ? payload.parts : [];
  const mimeType = String(payload.mimeType || '').toLowerCase();
  const decodedBody = mimeType.startsWith('text/') && payload.body?.data
    ? decodeGmailBody(payload.body.data)
    : '';
  const ownBody = mimeType === 'text/html'
    ? decodedBody
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(?:p|div|tr|li)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
    : decodedBody;
  const childBodies = parts.map((part) => extractGmailBody(part)).filter(Boolean).join('\n');
  return [ownBody, childBodies].filter(Boolean).join('\n');
}
globalThis.extractGmailBody = extractGmailBody;
globalThis.extractGmailMoney = extractGmailMoney;
globalThis.extractGmailFrequency = extractGmailFrequency;
globalThis.extractGmailRenewalDate = extractGmailRenewalDate;
globalThis.buildGmailListUrl = buildGmailListUrl;

function inferGmailServiceName(subject, from, messageText = '') {
  const genericSenderNames = /^(?:a|an|account|accounts|billing|customer service|example|help|info|mail|mailer|membership|member services|no[ -]?reply|notification|notifications|noreply|our|payment|payments|receipt|receipts|service|services|support|team|test|test account|test user|the|update|updates|your)$/i;
  const cleanName = (value) => {
    const cleaned = String(value || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/["'<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s+(?:billing|customer service|notifications?|no[ -]?reply|payments?|receipts?|services?|support|team|updates?)\s*$/i, '')
      .replace(/^[\s:,-]+|[\s:,-]+$/g, '')
      .trim();
    const genericProviderPhrase = /^(?:example|subscription|membership|plan|monthly|annual|yearly|billing|payment|receipt|invoice|renewal|renewed|test)\b/i;
    return cleaned && !genericSenderNames.test(cleaned) && !genericProviderPhrase.test(cleaned) ? cleaned : null;
  };

  const displayNameMatch = String(from || '').match(/^\s*(?:"([^"]+)"|([^<]+))\s*</);
  const displayName = cleanName(displayNameMatch?.[1] || displayNameMatch?.[2]);
  if (displayName) return displayName;

  const emailMatch = String(from || '').match(/<[^@>]+@([^>]+)>|\b[^\s@]+@([^\s>]+)\b/);
  const senderDomain = (emailMatch?.[1] || emailMatch?.[2] || '').toLowerCase();
  const senderAddress = String(from || '').match(/<([^@>]+)@[^>]+>|\b([^\s@<>]+)@[^\s@<>]+/);
  const senderLocalPart = (senderAddress?.[1] || senderAddress?.[2] || '').toLowerCase();
  const personalEmailDomains = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com']);
  if (senderLocalPart && !personalEmailDomains.has(senderDomain)) {
    const ignoredLocalTokens = new Set([
      'account', 'accounts', 'alert', 'alerts', 'auto', 'billing', 'bot', 'contact', 'customer', 'donotreply',
      'email', 'help', 'info', 'invoice', 'mail', 'mailer', 'marketing', 'member', 'membership', 'message', 'news', 'newsletter', 'no', 'noreply',
      'notification', 'notifications', 'notify', 'order', 'payment', 'payments', 'receipt', 'receipts', 'renewal',
      'service', 'services', 'support', 'team', 'update', 'updates', 'verify',
    ]);
    const localName = senderLocalPart
      .replace(/\d+/g, '')
      .split(/[._+-]+/)
      .filter((token) => token && !ignoredLocalTokens.has(token))
      .join(' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
    const cleanedLocalName = cleanName(localName);
    if (cleanedLocalName) return cleanedLocalName;
  }

  const ignoredDomainLabels = new Set([
    'account', 'accounts', 'alert', 'alerts', 'app', 'apps', 'billing', 'email', 'info', 'mail', 'mailer', 'marketing',
    'member', 'members', 'membership', 'message', 'messages', 'noreply', 'notify', 'notification', 'notifications',
    'news', 'newsletter', 'newsletters', 'payments', 'receipt', 'receipts', 'service', 'services', 'support', 'team', 'update', 'updates', 'www',
    'com', 'net', 'org', 'edu', 'gov', 'co', 'uk', 'us', 'ca', 'au', 'de', 'fr', 'nl', 'io', 'app', 'cloud',
    'gmail', 'google', 'outlook', 'hotmail', 'yahoo', 'example', 'test',
  ]);
  const domainLabel = senderDomain.split('.').reverse().find((label) => !ignoredDomainLabels.has(label));
  if (domainLabel) {
    const domainName = domainLabel.replace(/[-_]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
    const cleanedDomainName = cleanName(domainName);
    if (cleanedDomainName) return cleanedDomainName;
  }

  const normalizedSubject = String(subject || '').replace(/^\s*[#*]+\s*/, '').trim();
  const subjectProviderMatch = normalizedSubject.match(/^([A-Z][A-Za-z0-9&.'’ -]{1,40}?)\s+(?:renewal|subscription|membership|plan)\b/i);
  const subjectProvider = cleanName(subjectProviderMatch?.[1]);
  if (subjectProvider && !/^(?:your|the|a|an|test|example)\b/i.test(subjectProvider)) return subjectProvider;

  const text = `${subject || ''}\n${messageText || ''}`;
  const providerPatterns = [
    /\b(?:service|merchant|vendor|provider|brand|product|subscription|membership|plan)(?:\s+name)?\s*[:#=-]\s*([^\n,;]{2,60})/i,
    /\b(?:you(?:'re| are) subscribed to|subscribed to|thanks for subscribing to|subscription for|membership with|service from|payment to)\s+([A-Z][A-Za-z0-9&.'’ -]{1,40}?)(?=\s+(?:has|is|was|will|renews?|renewed|renewal|charged|billed|payment|for|on)\b|[.,;:!?]|$)/i,
    /\b(?:your|the)\s+(?!subscription\b|membership\b|plan\b)([A-Z][A-Za-z0-9&.'’ -]{1,40}?)\s+(?:subscription|membership|plan)\b/i,
    /(?:^|[\n#*])\s*([A-Z][A-Za-z0-9&.'’ -]{1,40}?)\s+(?:renewal|subscription|membership|plan)\b/i,
    /\b(?:subscription|membership|plan)\s+(?:from|for|with|at)\s+([A-Z][A-Za-z0-9&.'’ -]{1,40}?)(?=\s+(?:is|was|has|will|renews?|renewed|renewing|expires?|charged|billed|payment|for|on)\b|[.,;:!?]|$)/i,
    /\b(?:welcome to|thanks for choosing|thank you for choosing|receipt from|payment to)\s+([A-Z][A-Za-z0-9&.'’ -]{1,40}?)(?=[.,;:!?]|\s+(?:account|subscription|membership|plan)\b|$)/i,
    /\b(?:from|at|with)\s+([A-Z][A-Za-z0-9&.'’ -]{2,40}?)(?=\s+(?:subscription|membership|plan|receipt|invoice|payment|renewal)\b|[.,;:!?]|$)/i,
  ];
  for (const pattern of providerPatterns) {
    const match = text.match(pattern);
    const inferredName = cleanName(match?.[1]);
    if (inferredName) return inferredName;
  }

  return 'Unrecognized subscription';
}

function getGmailSenderDomain(from) {
  const emailMatch = String(from || '').match(/<[^@>]+@([^>]+)>|\b[^\s@]+@([^\s>]+)\b/);
  return (emailMatch?.[1] || emailMatch?.[2] || '').toLowerCase();
}

// Receipts and renewal notices from the last 13 months, in English, Dutch and French.
// The search runs in Gmail; message content is still read and filtered only here, in the browser.
const GMAIL_RECEIPT_QUERY = 'newer_than:13m -in:chats -category:social (receipt OR invoice OR subscription OR renewal OR renews OR membership OR "payment confirmation" OR "your plan" OR factuur OR abonnement OR lidmaatschap OR verlenging OR betaling OR facture OR reçu OR renouvellement OR paiement)';
const GMAIL_SCAN_MAX_MESSAGES = 50;

function buildGmailListUrl() {
  const url = new URL('https://www.googleapis.com/gmail/v1/users/me/messages');
  url.searchParams.set('maxResults', String(GMAIL_SCAN_MAX_MESSAGES));
  url.searchParams.set('q', GMAIL_RECEIPT_QUERY);
  return url.toString();
}

function buildGmailMessageFullUrl(messageId) {
  const url = new URL(`https://www.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}`);
  url.searchParams.set('format', 'full');
  return url.toString();
}

globalThis.buildGmailMessageFullUrl = buildGmailMessageFullUrl;

function isGmailReadOnlyScopeError(status, reason, message) {
  return Number(status) === 403 && /scope|insufficient\s+(?:authentication|permissions?)/i.test(`${reason || ''} ${message || ''}`);
}

globalThis.isGmailReadOnlyScopeError = isGmailReadOnlyScopeError;

function isGmailOAuthFlowBusyError(message) {
  return /only one web auth flow is allowed at a time/i.test(String(message || ''));
}

globalThis.isGmailOAuthFlowBusyError = isGmailOAuthFlowBusyError;

function buildGmailSubscriptionCandidate(subject, from, snippet, msgData, onRejected = () => {}) {
  const reject = (reason) => {
    onRejected(reason);
    return null;
  };
  const fullText = `${subject || ''} ${from || ''} ${snippet || ''}`.trim();
  if (!fullText) {
    return reject('empty_metadata');
  }

  const senderDomain = getGmailSenderDomain(from);
  const lowerSubject = String(subject || '').toLowerCase();
  const lowerSnippet = String(snippet || '').toLowerCase();
  if (senderDomain === 'subveris.com') {
    return reject('internal_sender');
  }

  const servicePatterns = {
    Netflix: ['netflix', 'netflix subscription charge'],
    'Spotify Premium': ['spotify', 'spotify premium membership'],
    'Amazon Prime': ['amazon prime', 'prime membership'],
    'Disney Plus': ['disney', 'disneyplus', 'disney+'],
    'YouTube Premium': ['youtube premium'],
    'HBO Max': ['hbo', 'hbomax'],
    Hulu: ['hulu'],
    'Apple Music': ['apple music', 'itunes'],
    'Microsoft 365': ['microsoft 365', 'office 365'],
    Adobe: ['adobe', 'creative cloud'],
    Dropbox: ['dropbox'],
    OneDrive: ['onedrive'],
    iCloud: ['icloud'],
    'LinkedIn Premium': ['linkedin premium', 'linkedin plus'],
    'Tinder Gold': ['tinder gold', 'tinder'],
    Uber: ['uber one', 'uber pass'],
    DoorDash: ['doordash'],
    Audible: ['audible', 'audiobook'],
    Coursera: ['coursera'],
    MasterClass: ['masterclass'],
    'Duolingo Plus': ['duolingo'],
    'HelloFresh': ['hellofresh', 'meal plan'],
    NordVPN: ['nordvpn'],
    ExpressVPN: ['expressvpn'],
    Grammarly: ['grammarly'],
    Slack: ['slack'],
    Zoom: ['zoom'],
    Asana: ['asana'],
    Notion: ['notion'],
    'Canva Pro': ['canva pro', 'canva'],
    Figma: ['figma'],
    Discord: ['discord', 'nitro'],
    'Twitch Prime': ['twitch prime', 'twitch'],
    'PlayStation Plus': ['playstation plus', 'playstation'],
    'Xbox Game Pass': ['xbox game pass', 'xbox live', 'xbox'],
    'Nintendo Switch Online': ['nintendo switch online'],
    Calm: ['calm'],
    Headspace: ['headspace'],
    Peloton: ['peloton'],
    Fitbit: ['fitbit'],
    ClassPass: ['classpass'],
    Scribd: ['scribd'],
    'Kindle Unlimited': ['kindle unlimited'],
  };

  let serviceName = null;
  let isKnownServiceName = false;
  let matchedPatterns = [];
  let snippetServiceName = null;
  let snippetMatchedPatterns = [];
  for (const [name, patterns] of Object.entries(servicePatterns)) {
    const strongMatches = patterns.filter((pattern) => {
      const normalizedPattern = pattern.toLowerCase();
      return lowerSubject.includes(normalizedPattern)
        || senderDomain.includes(normalizedPattern.replace(/\s+/g, ''));
    });
    if (strongMatches.length) {
      serviceName = name;
      isKnownServiceName = true;
      matchedPatterns = strongMatches;
      break;
    }

    const snippetMatches = patterns.filter((pattern) => lowerSnippet.includes(pattern.toLowerCase()));
    if (!snippetServiceName && snippetMatches.length) {
      snippetServiceName = name;
      snippetMatchedPatterns = snippetMatches;
    }
  }
  let explicitlyInferredServiceName = false;
  if (!serviceName) {
    const inferredServiceName = inferGmailServiceName(subject, from, fullText);
    if (inferredServiceName !== 'Unrecognized subscription') {
      serviceName = inferredServiceName;
      explicitlyInferredServiceName = true;
    } else if (snippetServiceName) {
      serviceName = snippetServiceName;
      isKnownServiceName = true;
      matchedPatterns = snippetMatchedPatterns;
    }
  }

  // A cancellation notice means the subscription is ending: never suggest adding it.
  const isCancellationNotice = /\b(?:subscription|membership|plan|abonnement|lidmaatschap)\b.{0,40}\b(?:has been |is |was |a été |est )?(?:cancell?ed|ended|opgezegd|stopgezet|beëindigd|résilié|annulé)(?![\wÀ-ÿ])|\byou will not be charged again\b|\bwe(?:'re| are) sorry to see you go\b|\bje (?:abonnement|lidmaatschap) is (?:opgezegd|stopgezet|beëindigd)\b|\bvotre abonnement (?:a été )?(?:résilié|annulé)(?![\wÀ-ÿ])/i.test(fullText)
    && !/\b(?:renewed|has renewed|will renew|is verlengd|wordt verlengd|a été renouvelé)(?![\wÀ-ÿ])/i.test(fullText);
  if (isCancellationNotice) {
    return reject('cancellation_notice');
  }

  const money = extractGmailMoney(fullText);
  const amount = money?.amount ?? null;
  const renewalDate = extractGmailRenewalDate(fullText);
  const hasSubscriptionLifecycleSignal = /\b(?:subscription|membership|plan|abonnement|lidmaatschap|abonnement)\b.{0,50}\b(?:renew(?:ed|ing|s)?|payment|charge|invoice|receipt|billing|billed|active|expires?|continues|monthly|annual|yearly|trial ends?|verlengd|verlenging|betaling|factuur|maandelijks|jaarlijks|renouvel(?:é|ement)|paiement|facture|mensuel|annuel)\b|\b(?:recurring payment|next billing|renewal (?:notice|confirmation|payment|invoice|completed|complete)|volgende betaling|prochain paiement|prélèvement automatique)\b/i.test(fullText);
  const hasBillingSignal = /receipt|invoice|renewal|billing|charge|subscription|membership|payment|factuur|betaling|abonnement|lidmaatschap|verlenging|ontvangstbewijs|facture|paiement|renouvellement|reçu|prélèvement/i.test(fullText)
    || hasSubscriptionLifecycleSignal;
  const senderMatchesService = Boolean(serviceName && matchedPatterns.some((pattern) => senderDomain.includes(pattern.toLowerCase().replace(/\s+/g, ''))));
  const subjectMatchesService = Boolean(serviceName && matchedPatterns.some((pattern) => lowerSubject.includes(pattern.toLowerCase())));
  const hasFinancialEvidence = amount !== null || renewalDate !== null;
  const hasStrongContext = senderMatchesService || subjectMatchesService;
  const snippetMatchesService = Boolean(serviceName && matchedPatterns.some((pattern) => lowerSnippet.includes(pattern.toLowerCase())));
  const hasExplicitProviderName = explicitlyInferredServiceName;
  if (!serviceName && (!hasBillingSignal || (amount === null && renewalDate === null && !hasSubscriptionLifecycleSignal))) {
    return reject(!hasBillingSignal ? 'unrecognized_service_without_billing_signal' : 'unrecognized_service_without_billing_or_lifecycle_evidence');
  }
  const hasInsufficientProviderEvidence = hasExplicitProviderName
    ? !hasFinancialEvidence && !hasSubscriptionLifecycleSignal
    : !hasStrongContext && (!snippetMatchesService || !hasFinancialEvidence);
  if (serviceName && (!hasBillingSignal || hasInsufficientProviderEvidence)) {
    return reject(!hasBillingSignal ? 'service_match_without_billing_signal' : 'insufficient_service_evidence');
  }

  const detectedServiceName = serviceName || inferGmailServiceName(subject, from, fullText);

  return {
    serviceName: detectedServiceName,
    domain: null,
    amount,
    // Unknown currency stays USD, as before; the person reviews every candidate.
    currency: money?.currency || 'USD',
    currencyDetected: Boolean(money?.currency),
    frequency: extractGmailFrequency(fullText),
    status: 'pending',
    detectedRenewalDate: renewalDate,
    requiresReview: true,
    isDetectedCandidate: true,
    source: isKnownServiceName ? 'gmail-metadata-candidate' : 'gmail-inferred-review-candidate',
    detectedAt: Date.now(),
    lastSeen: Date.now(),
    messageAgeDays: getGmailMessageAgeDays(msgData),
  };
}

globalThis.buildGmailSubscriptionCandidate = buildGmailSubscriptionCandidate;
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildGmailSubscriptionCandidate };
}

function publishGmailScanEvent(event, details = {}) {
  if (!browser.tabs?.query || !browser.tabs?.sendMessage) {
    return;
  }

  browser.tabs.query({}, (tabs) => {
    tabs.forEach((tab) => {
      if (!tab.id) return;
      browser.tabs.sendMessage(tab.id, {
        type: 'GMAIL_SCAN_EVENT',
        event,
        details,
      }, () => {
        // Tabs without the content script are expected to reject this message.
        if (browser.runtime.lastError) return;
      });
    });
  });
}

function refreshGmailTokenForAccount(userId, callback) {
  browser.storage.local.get(['authToken', 'supabaseAuthToken', 'extensionSessionExpiresAt', 'supabaseUserUUID', 'subverisApiUrl'], (state) => {
    const authToken = pickApiToken(state);
    if (!userId || state.supabaseUserUUID !== userId || !authToken) {
      callback(null);
      return;
    }

    const apiUrl = normalizeApiUrl(state.subverisApiUrl || DEFAULT_API_URL);
    fetch(`${apiUrl}/api/auth/gmail-refresh`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${authToken}` },
    }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.access_token) {
        throw new Error(body.error || 'Gmail reauthorization required');
      }
      return body;
    }).then((body) => {
      browser.storage.local.set({
        gmailAuthToken: body.access_token,
        gmailTokenExpiry: Date.now() + Number(body.expires_in || 3600) * 1000,
        gmailUserUUID: userId,
      }, () => {
        if (browser.runtime.lastError) {
          callback(null);
          return;
        }
        publishGmailScanEvent('authorization_restored');
        callback(body.access_token);
      });
    }).catch((error) => {
      console.info('[Background] Gmail authorization could not be restored automatically:', error.message);
      clearGmailAuthorization(() => {
        publishGmailScanEvent('reauthorization_required', { reason: 'token_refresh_failed' });
        callback(null);
      });
    });
  });
}

function scanGmailForSubscriptions(force = false) {
  browser.storage.local.get(['gmailAuthToken', 'gmailUserUUID', 'supabaseUserUUID', 'lastGmailScan', 'subscription_status', 'detectedSubscriptions', 'gmailReauthorizationRequired'], (result) => {
    publishGmailScanEvent('started', { forced: force });
    if (result.gmailReauthorizationRequired) {
      publishGmailScanEvent('reauthorization_required', { reason: 'gmail_readonly_scope_required' });
      return;
    }
    if (!isTierAllowed(String(result.subscription_status || 'free').toLowerCase())) {
      console.log('[Background] Gmail scanning requires Premium or Family plan');
      publishGmailScanEvent('skipped', { reason: 'plan_required' });
      return;
    }
    const token = result.gmailAuthToken;
    if (!token) {
      refreshGmailTokenForAccount(result.supabaseUserUUID, (restoredToken) => {
        if (restoredToken) {
          scanGmailForSubscriptions(force);
        } else {
          console.log('[Background] Gmail not authorized, skipping email scan');
          publishGmailScanEvent('skipped', { reason: 'gmail_not_authorized' });
        }
      });
      return;
    }
    if (!result.gmailUserUUID || result.gmailUserUUID !== result.supabaseUserUUID) {
      console.warn('[Background] Gmail authorization does not match the signed-in account; skipping email scan.');
      publishGmailScanEvent('skipped', { reason: 'gmail_account_mismatch' });
      return;
    }

    const lastScan = result.lastGmailScan || 0;
    if (!force && Date.now() - lastScan < 60 * 60 * 1000) {
      console.log('[Background] Gmail scan skipped because it was run within the last hour');
      publishGmailScanEvent('skipped', { reason: 'recent_scan' });
      return;
    }

    // Search a year of likely receipts, then filter message content locally.
    const scanWithToken = (activeToken, refreshAttempted = false) => fetch(buildGmailListUrl(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${activeToken}`,
        'Accept': 'application/json'
      }
    }).then(async (response) => {
        if (!response.ok) {
          const errorBody = await response.json().catch(() => ({}));
          const error = new Error(errorBody.error?.message || `Gmail API returned ${response.status}`);
          error.status = response.status;
          throw error;
        }
        return response.json();
      })
      .then(data => {
        publishGmailScanEvent('messages_found', { count: data.messages?.length || 0 });
        if (!data.messages || data.messages.length === 0) {
          console.log('[Background] No new emails matching subscription patterns');
          publishGmailScanEvent('completed', { processed: 0, candidates: 0 });
          return;
        }

        const detectedSubs = {};
        let processedCount = 0;
        let candidateCount = 0;
        let noServiceMatchCount = 0;
        let rejectedMessageCount = 0;
        const candidateRejections = {};
        let staleOrDuplicateCount = 0;
        let failedMessageCount = 0;
        const messageFailuresByStatus = {};
        let requiresGmailReauthorization = false;
        const seenCandidateServices = new Set();
        let scanFinalized = false;

        const finalizeGmailScan = () => {
          if (scanFinalized || processedCount + failedMessageCount < data.messages.length) return;
          scanFinalized = true;
          try {
            browser.storage.local.get(['detectedSubscriptions'], (existing = {}) => {
              try {
                const existingSubscriptions = existing.detectedSubscriptions || {};
                const retained = Object.fromEntries(Object.entries(existingSubscriptions).filter(([serviceName, item]) => {
                  const isGmailReviewItem = item?.source === 'gmail-metadata-candidate' || item?.source === 'gmail-inferred-review-candidate';
                    // Keep pending items when this scan sees the same candidate again.
                    // Deduplication must not remove the item before it is synced to the web queue.
                    return !isGmailReviewItem || Boolean(detectedSubs[serviceName]) || item?.requiresReview === true;
                }));
                const merged = { ...retained, ...detectedSubs };
                browser.storage.local.set({ detectedSubscriptions: merged, lastGmailScan: Date.now() }, () => {
                  if (browser.runtime.lastError) {
                    publishGmailScanEvent('failed', { reason: 'review_queue_persist_failed' });
                    return;
                  }
                  syncDetectedSubscriptions(merged, (syncResult) => {
                    if (syncResult.success) {
                      publishGmailScanEvent('review_queue_synced', {
                        pending: candidateCount,
                        received: syncResult.received,
                        persisted: syncResult.persisted,
                      });
                    }
                    publishGmailScanEvent('completed', {
                      processed: processedCount,
                      failedMessages: failedMessageCount,
                      candidates: candidateCount,
                      noServiceMatch: noServiceMatchCount,
                      rejectedMessages: rejectedMessageCount,
                      candidateRejections,
                      staleOrDuplicate: staleOrDuplicateCount,
                      messageFailuresByStatus,
                      pendingApproval: true,
                      sync: syncResult,
                    });
                  });
                });
              } catch (error) {
                console.error('[Background] Failed to finalize Gmail scan:', error);
                publishGmailScanEvent('failed', { reason: 'scan_finalize_failed' });
              }
            });
          } catch (error) {
            console.error('[Background] Failed to access extension storage while finalizing Gmail scan:', error);
            publishGmailScanEvent('failed', { reason: 'scan_finalize_failed' });
          }
        };

        const messageQueue = [...(data.messages || [])];
        let messageIndex = 0;

        const processNextMessage = () => {
          if (requiresGmailReauthorization) {
            const remainingMessages = messageQueue.length - messageIndex;
            failedMessageCount += remainingMessages;
            if (remainingMessages > 0) {
              messageFailuresByStatus['403'] = (messageFailuresByStatus['403'] || 0) + remainingMessages;
            }
            finalizeGmailScan();
            return;
          }
          if (messageIndex >= messageQueue.length) {
            finalizeGmailScan();
            return;
          }

          const msg = messageQueue[messageIndex++];

          fetch(buildGmailMessageFullUrl(msg.id), {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${activeToken}`,
              'Accept': 'application/json'
            }
          }).then(async (response) => {
            if (!response.ok) {
              const errorBody = await response.json().catch(() => ({}));
              const statusError = new Error(errorBody.error?.message || `Gmail message API returned ${response.status}`);
              statusError.status = response.status;
              statusError.reason = errorBody.error?.errors?.[0]?.reason || null;
              throw statusError;
            }
            return response.json();
          })
            .then(msgData => {
              processedCount++;
              const subject = msgData.payload?.headers?.find(h => h.name?.toLowerCase() === 'subject')?.value || '';
              const from = msgData.payload?.headers?.find(h => h.name?.toLowerCase() === 'from')?.value || '';
              const messageContent = `${subject} ${from} ${msgData.snippet || ''} ${extractGmailBody(msgData.payload)}`;

              let rejectionReason = null;
              const candidate = buildGmailSubscriptionCandidate(subject, from, messageContent, msgData, (reason) => {
                rejectionReason = reason;
              });
              if (candidate) {
                const duplicateInScan = seenCandidateServices.has(candidate.serviceName.toLowerCase());
                if (!duplicateInScan) {
                  seenCandidateServices.add(candidate.serviceName.toLowerCase());
                  const ageInDays = candidate.messageAgeDays;
                  const existingSubs = result.detectedSubscriptions || {};
                  const duplicate = Object.values(existingSubs).find((sub) =>
                    sub && sub.serviceName && String(sub.serviceName).toLowerCase() === candidate.serviceName.toLowerCase() &&
                    !sub.markedCancelled
                  );

                  const maxAgeDays = candidate.frequency === 'yearly' ? 380 : 90;
                  if (ageInDays === null || ageInDays > maxAgeDays) {
                    staleOrDuplicateCount++;
                    console.log('[Background] Gmail candidate skipped as stale or duplicate:', candidate.serviceName, {
                      ageInDays,
                      duplicate: false,
                    });
                    publishGmailScanEvent('candidate_skipped', { reason: 'stale_or_missing_date', serviceName: candidate.serviceName });
                  } else if (duplicate && duplicate.requiresReview === true) {
                    candidateCount++;
                    detectedSubs[duplicate.serviceName] = mergePendingGmailCandidate(duplicate, candidate);
                    publishGmailScanEvent('candidate_updated', {
                      serviceName: candidate.serviceName,
                      amount: detectedSubs[duplicate.serviceName].amount,
                      detectedRenewalDate: detectedSubs[duplicate.serviceName].detectedRenewalDate,
                      requiresReview: true,
                    });
                  } else if (duplicate) {
                    staleOrDuplicateCount++;
                    publishGmailScanEvent('candidate_skipped', { reason: 'duplicate', serviceName: candidate.serviceName });
                  } else {
                    candidateCount++;
                    detectedSubs[candidate.serviceName] = {
                      ...candidate,
                      serviceName: candidate.serviceName,
                      domain: candidate.domain || null,
                      requiresReview: true,
                      approvedForSync: false,
                      isDetectedCandidate: true,
                    };
                    console.log('[Background] Suggested Gmail candidate pending approval:', candidate.serviceName, {
                      ageInDays,
                      amount: candidate.amount,
                      detectedRenewalDate: candidate.detectedRenewalDate,
                      requiresReview: true,
                    });
                    publishGmailScanEvent('candidate_found', {
                      serviceName: candidate.serviceName,
                      amount: candidate.amount,
                      currency: candidate.currency,
                      detectedRenewalDate: candidate.detectedRenewalDate,
                      requiresReview: true,
                    });
                  }
                }
              } else {
                rejectedMessageCount++;
                const reason = rejectionReason || 'unknown_rejection';
                candidateRejections[reason] = (candidateRejections[reason] || 0) + 1;
                if (reason.startsWith('unrecognized_service')) noServiceMatchCount++;
                publishGmailScanEvent('candidate_rejected', { reason });
              }

              setTimeout(processNextMessage, 150);
            }).catch(err => {
              failedMessageCount++;
              const status = Number(err?.status || 0);
              const statusKey = status ? String(status) : 'unknown';
              messageFailuresByStatus[statusKey] = (messageFailuresByStatus[statusKey] || 0) + 1;
              const errorMessage = String(err?.message || err || '');
              const scopeDenied = isGmailReadOnlyScopeError(status, err?.reason, errorMessage);
              const failureReason = scopeDenied ? 'gmail_readonly_scope_required' : status === 403 ? 'gmail_message_forbidden' : status === 401 ? 'gmail_authorization_expired' : 'gmail_message_unavailable';
              publishGmailScanEvent('message_fetch_failed', {
                status: status || null,
                reason: failureReason,
                requiresReauthorization: scopeDenied,
              });
              if (scopeDenied) {
                requiresGmailReauthorization = true;
                browser.storage.local.set({ gmailReauthorizationRequired: true }, () => {
                  clearGmailAuthorization(() => {
                    publishGmailScanEvent('reauthorization_required', { reason: 'gmail_readonly_scope_required' });
                  });
                });
              }
              const isRecoverableMessageIssue = status === 401 || status === 403 || status === 404 || status === 429 || /deleted|not found|forbidden|unauthorized|rate limit|too many requests/i.test(String(err?.message || err || ''));

              if (isRecoverableMessageIssue) {
                console.warn('[Background] Gmail message unavailable for this scan; skipping it.', {
                  status,
                  message: err?.message || String(err),
                  messageId: msg?.id || null,
                });
              } else {
                console.error('[Background] Error fetching Gmail message:', err?.message || String(err));
              }

              setTimeout(processNextMessage, 150);
            });
        };

        if (messageQueue.length > 0) {
          processNextMessage();
        } else {
          finalizeGmailScan();
        }
      }).catch(async (err) => {
        if (err.status === 401) {
          if (refreshAttempted) {
            console.warn('[Background] Gmail rejected the refreshed access token; clearing it and requiring user authorization.');
            clearGmailAuthorization(() => {
              publishGmailScanEvent('reauthorization_required', { reason: 'refreshed_token_rejected' });
              publishGmailScanEvent('skipped', { reason: 'gmail_reauthorization_required' });
            });
            return;
          }

          console.info('[Background] Gmail access token expired; requesting refresh.');
          refreshGmailTokenForAccount(result.supabaseUserUUID, (refreshedToken) => {
            if (refreshedToken) {
              scanWithToken(refreshedToken, true);
              return;
            }
            publishGmailScanEvent('skipped', { reason: 'gmail_reauthorization_required' });
          });
          return;
        }
        console.log('[Background] Gmail API error:', err.message);
        publishGmailScanEvent('failed', { reason: 'gmail_api_error', status: err.status });
      });

    scanWithToken(token);
  });
}

// Monitor downloads folder for CSV files with subscriptions
function monitorDownloadsForCSV() {
  browser.downloads.onChanged.addListener((delta) => {
    if (delta.state?.current !== 'complete') {
      return;
    }

    browser.downloads.search({ id: delta.id }, (downloads) => {
      if (!downloads.length) return;

      const download = downloads[0];
      const filename = download.filename || '';

      // Check if it's a CSV file
      if (!filename.endsWith('.csv')) {
        return;
      }

      // Check if filename suggests it's a subscriptions list
      if (!/(subscription|sub|service|bill|payment|recurring)/i.test(filename)) {
        return;
      }

      console.log('[Background] Detected subscription CSV:', filename);

      // Read the file and parse it
      const reader = new FileReader();
      fetch(download.filename.startsWith('file://') ? download.filename : 'file://' + download.filename)
        .then(response => response.text())
        .then(csvText => {
          const lines = csvText.trim().split('\n').filter(l => l.trim());
          if (lines.length < 2) return;

          const detectedSubs = {};
          let headerMap = {};
          let isHeader = true;

          lines.forEach((line, idx) => {
            const cells = line.split(',').map(c => c.trim().replace(/^["']|["']$/g, ''));

            if (isHeader) {
              // Try to auto-detect columns
              cells.forEach((cell, i) => {
                const lower = cell.toLowerCase();
                if (/(name|service|subscription)/.test(lower)) headerMap.name = i;
                if (/(amount|price|cost|fee)/.test(lower)) headerMap.amount = i;
                if (/(frequency|period|billing)/.test(lower)) headerMap.frequency = i;
              });
              isHeader = false;
              return;
            }

            const name = cells[headerMap.name || 0]?.trim();
            const amount = parseFloat(cells[headerMap.amount || 1]);
            const frequency = cells[headerMap.frequency || 2];

            if (name) {
              detectedSubs[name] = {
                serviceName: name,
                domain: null,
                detectedAt: Date.now(),
                lastSeen: Date.now(),
                source: 'csv-import',
                amount: !isNaN(amount) ? amount : null,
                frequency: frequency || 'monthly',
                requiresReview: true,
                approvedForSync: false,
                isDetectedCandidate: true,
              };
              console.log('[Background] Parsed from CSV:', name, amount ? `($${amount})` : '');
            }
          });

          if (Object.keys(detectedSubs).length > 0) {
            browser.storage.local.get(['detectedSubscriptions'], (existing) => {
              const merged = { ...existing.detectedSubscriptions || {}, ...detectedSubs };
              browser.storage.local.set({ detectedSubscriptions: merged }, () => {
                // pending approvals are not synced until the user explicitly approves them
              });
            });
          }
        }).catch(err => console.error('[Background] Error reading CSV:', err));
    });
  });
}

// Periodic sync: reload known subscriptions and sync detected ones every 5 minutes
setInterval(() => {
  console.log('[Background] Running periodic sync...');
  loadKnownSubscriptions();
  scanGmailForSubscriptions();
  
  browser.storage.local.get(['detectedSubscriptions'], (result) => {
    const subs = result.detectedSubscriptions || {};
    if (Object.keys(subs).length > 0) {
      syncDetectedSubscriptions(subs);
    }
  });
}, 5 * 60 * 1000); // 5 minutes

// Initialize CSV monitoring on install
browser.runtime.onInstalled.addListener(() => {
  monitorDownloadsForCSV();
});

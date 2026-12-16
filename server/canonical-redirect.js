// One public address per page, so search engines don't split a page's ranking
// between https://www.subveris.com/x, https://subveris.com/x and /X.

export const CANONICAL_HOST = 'subveris.com';

// Pages that are tools or app views rather than content: served, but never indexed.
const NOINDEX_PATHS = new Set(['/cancel-custom']);

// Old addresses that moved permanently.
const PATH_REDIRECTS = new Map([
  ['/why-subveris-best-subscription-manager', '/why-subveris'],
  ['/subscription-manager-review', '/why-subveris'],
  ['/index.html', '/'],
  // Older address of the cancellation guide hub that Google still requests.
  ['/cancel', '/cancel-subscriptions'],
]);

function requestHost(headers = {}) {
  const forwarded = String(headers['x-forwarded-host'] || '').split(',')[0].trim();
  return String(forwarded || headers.host || '').toLowerCase().replace(/:\d+$/, '');
}

/**
 * Returns the URL to permanently redirect to, or null to serve the request.
 * - www.subveris.com -> subveris.com (same path and query)
 * - mixed-case public guide paths such as /cancel-Adobe -> /cancel-adobe
 * Only GET and HEAD are redirected; API calls and other methods are left alone.
 */
export function canonicalRedirectLocation({ method = 'GET', url = '/', headers = {} }, canonicalHost = CANONICAL_HOST) {
  if (method !== 'GET' && method !== 'HEAD') return null;
  const host = requestHost(headers);
  const [pathPart, ...rest] = String(url || '/').split('?');
  const rawQuery = rest.join('?');
  // Drop the old asset-reload cache buster; the rest of the query (e.g. ?ref=) stays.
  const keptParams = rawQuery ? rawQuery.split('&').filter((part) => part && !/^_asset_reload(=|$)/.test(part)) : [];
  const droppedParam = rawQuery !== '' && keptParams.length !== rawQuery.split('&').filter(Boolean).length;
  const query = keptParams.length ? `?${keptParams.join('&')}` : '';
  if (pathPart.startsWith('/api/')) return null;

  const lowerPath = pathPart.toLowerCase();
  const fixCase = pathPart !== lowerPath && /^\/(cancel-|find-all-my-subscriptions|best-subscription-trackers|why-subveris)/i.test(pathPart);
  const isWww = host === `www.${canonicalHost}`;

  const movedTo = PATH_REDIRECTS.get(lowerPath.replace(/\/+$/, ''));
  // /cancel-netflix/ and /cancel-netflix are the same page: keep only the one without the slash.
  // Files (with an extension) and the auth callback are left alone.
  const trailingSlash = pathPart.length > 1 && pathPart.endsWith('/')
    && !pathPart.startsWith('/auth/') && !/\.[a-z0-9]+\/+$/i.test(pathPart);
  if (!isWww && !fixCase && !movedTo && !trailingSlash && !droppedParam) return null;
  let path = movedTo || (fixCase ? lowerPath : pathPart);
  if (!movedTo && trailingSlash) path = path.replace(/\/+$/, '') || '/';
  return `https://${canonicalHost}${path || '/'}${query}`;
}

export function shouldNoindex(url = '/') {
  const path = String(url).split('?')[0].replace(/\/+$/, '') || '/';
  return NOINDEX_PATHS.has(path.toLowerCase());
}

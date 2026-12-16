// One public address per page, so search engines don't split a page's ranking
// between https://www.subveris.com/x, https://subveris.com/x and /X.

export const CANONICAL_HOST = 'subveris.com';

// Pages that are tools or app views rather than content: served, but never indexed.
const NOINDEX_PATHS = new Set(['/cancel-custom']);

// Old addresses that moved permanently.
const PATH_REDIRECTS = new Map([['/why-subveris-best-subscription-manager', '/why-subveris']]);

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
  const query = rest.length ? `?${rest.join('?')}` : '';
  if (pathPart.startsWith('/api/')) return null;

  const lowerPath = pathPart.toLowerCase();
  const fixCase = pathPart !== lowerPath && /^\/(cancel-|find-all-my-subscriptions|best-subscription-trackers|why-subveris)/i.test(pathPart);
  const isWww = host === `www.${canonicalHost}`;

  const movedTo = PATH_REDIRECTS.get(lowerPath.replace(/\/+$/, ''));
  if (!isWww && !fixCase && !movedTo) return null;
  const path = movedTo || (fixCase ? lowerPath : pathPart);
  return `https://${canonicalHost}${path || '/'}${query}`;
}

export function shouldNoindex(url = '/') {
  const path = String(url).split('?')[0].replace(/\/+$/, '') || '/';
  return NOINDEX_PATHS.has(path.toLowerCase());
}

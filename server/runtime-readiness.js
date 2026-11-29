export async function checkBackendReadiness({
  supabaseUrl,
  supabaseServiceRoleKey,
  remoteApiAnonKey,
  remoteApiBase,
  fetchImpl = fetch,
  timeoutMs = 3000,
}) {
  const useLocalSupabase = Boolean(supabaseUrl && supabaseServiceRoleKey);
  const healthUrls = useLocalSupabase
    ? [
      `${supabaseUrl.replace(/\/$/, '')}/auth/v1/health`,
      `${supabaseUrl.replace(/\/$/, '')}/rest/v1/users?select=id&limit=1`,
    ]
    : remoteApiBase && remoteApiAnonKey
      ? [`${remoteApiBase.replace(/\/$/, '')}/healthz`]
      : [];
  const dependency = useLocalSupabase ? 'supabase' : 'remote-api';

  if (!healthUrls.length) {
    return { ready: false, dependency: 'backend', error: 'Backend configuration is missing.' };
  }

  try {
    const responses = await Promise.all(healthUrls.map((url) => {
      const headers = url.includes('/rest/v1/')
        ? {
          apikey: supabaseServiceRoleKey,
          Authorization: `Bearer ${supabaseServiceRoleKey}`,
        }
        : useLocalSupabase
          ? {
            apikey: remoteApiAnonKey || supabaseServiceRoleKey,
          }
          : {
            apikey: remoteApiAnonKey,
            Authorization: `Bearer ${remoteApiAnonKey}`,
          };
      return fetchImpl(url, {
        ...(headers ? { headers } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    }));
    const unhealthyResponse = responses.find((response) => !response.ok);
    if (unhealthyResponse) {
      return { ready: false, dependency, error: `Backend health check returned HTTP ${unhealthyResponse.status}.` };
    }
    return { ready: true, dependency };
  } catch (error) {
    console.error('[Readiness] Backend health check failed:', error);
    return { ready: false, dependency, error: 'Backend health check failed.' };
  }
}

import { describe, expect, it, vi } from 'vitest';
import { checkBackendReadiness } from './runtime-readiness.js';

describe('backend readiness', () => {
  it('reports missing backend configuration as not ready', async () => {
    await expect(checkBackendReadiness({})).resolves.toEqual({
      ready: false,
      dependency: 'backend',
      error: 'Backend configuration is missing.',
    });
  });

  it('checks the remote API health endpoint when using a proxy', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    await expect(checkBackendReadiness({
      remoteApiBase: 'https://api.example.test/functions/v1/api/',
      remoteApiAnonKey: 'public-anon-key',
      fetchImpl,
    })).resolves.toEqual({ ready: true, dependency: 'remote-api' });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.example.test/functions/v1/api/healthz',
      expect.objectContaining({
        headers: {
          apikey: 'public-anon-key',
          Authorization: 'Bearer public-anon-key',
        },
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('checks Supabase Auth and PostgREST when the local service-role key is configured', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    await expect(checkBackendReadiness({
      supabaseUrl: 'https://project.example.test/',
      supabaseServiceRoleKey: 'service-role-key',
      remoteApiAnonKey: 'public-anon-key',
      remoteApiBase: 'https://unused.example.test/functions/v1/api',
      fetchImpl,
    })).resolves.toEqual({ ready: true, dependency: 'supabase' });
    expect(fetchImpl).toHaveBeenNthCalledWith(1, 'https://project.example.test/auth/v1/health',
      expect.objectContaining({
        headers: { apikey: 'public-anon-key' },
        signal: expect.any(AbortSignal),
      }));
    expect(fetchImpl).toHaveBeenNthCalledWith(2, 'https://project.example.test/rest/v1/users?select=id&limit=1',
      expect.objectContaining({
        headers: {
          apikey: 'service-role-key',
          Authorization: 'Bearer service-role-key',
        },
        signal: expect.any(AbortSignal),
      }));
  });

  it('reports unhealthy backend responses and network errors', async () => {
    await expect(checkBackendReadiness({
      remoteApiBase: 'https://api.example.test/functions/v1/api',
      remoteApiAnonKey: 'public-anon-key',
      fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    })).resolves.toMatchObject({
      ready: false,
      dependency: 'remote-api',
      error: 'Backend health check returned HTTP 503.',
    });

    await expect(checkBackendReadiness({
      remoteApiBase: 'https://api.example.test/functions/v1/api',
      remoteApiAnonKey: 'public-anon-key',
      fetchImpl: vi.fn().mockRejectedValue(new Error('private network detail')),
    })).resolves.toEqual({
      ready: false,
      dependency: 'remote-api',
      error: 'Backend health check failed.',
    });
  });
});

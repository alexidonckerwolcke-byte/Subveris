import { afterEach, describe, expect, it, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn((url, key) => ({ url, key })),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { getSupabaseClient } from './supabase.js';

describe('server Supabase client configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    createClient.mockClear();
  });

  it('requires a URL and service-role key instead of falling back to an anon key', () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    vi.stubEnv('SERVICE_ROLE_KEY', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key-is-not-privileged');

    expect(() => getSupabaseClient()).toThrow(
      'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for server-side database access.',
    );
    expect(createClient).not.toHaveBeenCalled();
  });

  it('uses the configured service-role key for server-side access', () => {
    vi.stubEnv('SUPABASE_URL', 'https://project.example.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-key');

    expect(getSupabaseClient()).toEqual({
      url: 'https://project.example.test',
      key: 'service-role-key',
    });
  });
});

/**
 * @vitest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = 'user-1';
let mockUser: { id: string } | null = { id: USER_ID };

// A new function on every call, like the real auth context: the provider must not loop on it.
vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: mockUser, getToken: async () => 'token' }),
}));

type ServerState = { currency: string | null; failPatch: boolean; oldFormat: boolean };
const server: ServerState = { currency: null, failPatch: false, oldFormat: false };
const calls: Array<{ method: string; body?: unknown }> = [];

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(async (_url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, body });
    if (method === 'PATCH') {
      if (server.failPatch) return new Response(JSON.stringify({ error: 'fail' }), { status: 500 });
      server.currency = body.currency;
      return new Response(JSON.stringify({ currency: body.currency, saved: true }), { status: 200 });
    }
    const payload = server.oldFormat
      ? { currency: server.currency ?? 'USD' }
      : { currency: server.currency ?? 'USD', saved: server.currency !== null };
    return new Response(JSON.stringify(payload), { status: 200 });
  }),
}));

import { CurrencyProvider, useCurrency } from '@/lib/currency-context';

let setCurrencyRef: ((value: any) => void) | null = null;
function Probe() {
  const { currency, setCurrency } = useCurrency();
  setCurrencyRef = setCurrency;
  return <span data-testid="currency">{currency}</span>;
}

function renderProvider() {
  return render(
    <CurrencyProvider>
      <Probe />
    </CurrencyProvider>,
  );
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

beforeEach(() => {
  localStorage.clear();
  calls.length = 0;
  server.currency = null;
  server.failPatch = false;
  server.oldFormat = false;
  mockUser = { id: USER_ID };
});

afterEach(() => {
  setCurrencyRef = null;
});

describe('currency follows the account across browsers', () => {
  it('uses the account currency even when this browser cached another one', async () => {
    // Chrome remembered USD earlier; the user later chose EUR in Safari.
    localStorage.setItem(`subveris-currency-${USER_ID}`, 'USD');
    server.currency = 'EUR';

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('currency')).toHaveTextContent('EUR'));
    expect(localStorage.getItem(`subveris-currency-${USER_ID}`)).toBe('EUR');
  });

  it('does not keep calling the server on re-renders', async () => {
    server.currency = 'EUR';
    const view = renderProvider();
    await waitFor(() => expect(screen.getByTestId('currency')).toHaveTextContent('EUR'));
    view.rerender(<CurrencyProvider><Probe /></CurrencyProvider>);
    view.rerender(<CurrencyProvider><Probe /></CurrencyProvider>);
    await flush();
    expect(calls.filter((call) => call.method === 'GET')).toHaveLength(1);
  });

  it('saves a new choice to the account', async () => {
    renderProvider();
    await flush();

    act(() => setCurrencyRef!('EUR'));
    await waitFor(() => expect(server.currency).toBe('EUR'));
    expect(localStorage.getItem(`subveris-currency-pending-${USER_ID}`)).toBeNull();
  });

  it('retries a choice that failed to save instead of overwriting it with the old account value', async () => {
    server.currency = 'USD';
    server.failPatch = true;
    const view = renderProvider();
    await waitFor(() => expect(calls.some((call) => call.method === 'GET')).toBe(true));

    act(() => setCurrencyRef!('EUR'));
    await flush();
    expect(localStorage.getItem(`subveris-currency-pending-${USER_ID}`)).toBe('EUR');
    view.unmount();

    // Next visit: the server works again. The unsent EUR must win over the stored USD.
    server.failPatch = false;
    renderProvider();
    await waitFor(() => expect(server.currency).toBe('EUR'));
    expect(screen.getByTestId('currency')).toHaveTextContent('EUR');
    expect(localStorage.getItem(`subveris-currency-pending-${USER_ID}`)).toBeNull();
  });

  it('uploads an earlier choice when the account has none yet', async () => {
    localStorage.setItem(`subveris-currency-${USER_ID}`, 'GBP');
    renderProvider();
    await waitFor(() => expect(server.currency).toBe('GBP'));
    expect(screen.getByTestId('currency')).toHaveTextContent('GBP');
  });

  it('with an older server, treats a bare USD default as "no choice" and keeps the local EUR', async () => {
    server.oldFormat = true;
    localStorage.setItem(`subveris-currency-${USER_ID}`, 'EUR');
    renderProvider();
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
    expect(screen.getByTestId('currency')).toHaveTextContent('EUR');
  });

  it('guests keep their choice in this browser only', async () => {
    mockUser = null;
    renderProvider();
    act(() => setCurrencyRef!('EUR'));
    expect(screen.getByTestId('currency')).toHaveTextContent('EUR');
    expect(localStorage.getItem('subveris-currency-guest')).toBe('EUR');
    await flush();
    expect(calls).toHaveLength(0);
  });
});

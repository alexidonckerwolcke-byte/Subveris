import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export type Currency = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'JPY' | 'CHF' | 'SEK' | 'NOK' | 'DKK' | 'PLN' | 'CZK' | 'HUF' | 'BRL' | 'MXN' | 'ARS' | 'TRY' | 'ZAR' | 'INR' | 'CNY' | 'KRW' | 'SGD' | 'HKD' | 'NZD';

interface CurrencyContextType {
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  convertAmount: (amount: number, fromCurrency?: Currency, toCurrency?: Currency) => number;
  formatAmount: (amount: number, fromCurrency?: Currency) => string;
  hasSelectedCurrency: boolean;
}

const CurrencyContext = createContext<CurrencyContextType | undefined>(undefined);

// Exchange rates relative to USD (as of January 2026 - these would ideally come from an API)
const EXCHANGE_RATES: Record<Currency, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.35,
  AUD: 1.52,
  JPY: 152.0,
  CHF: 0.88,
  SEK: 10.85,
  NOK: 10.75,
  DKK: 6.95,
  PLN: 4.05,
  CZK: 23.5,
  HUF: 365.0,
  BRL: 5.25,
  MXN: 18.5,
  ARS: 950.0,
  TRY: 34.0,
  ZAR: 18.5,
  INR: 84.0,
  CNY: 7.25,
  KRW: 1350.0,
  SGD: 1.35,
  HKD: 7.8,
  NZD: 1.65,
};

const GUEST_KEY = 'subveris-currency-guest';
const userKey = (userId: string) => `subveris-currency-${userId}`;
/** A choice that has not reached the server yet (offline, server error). Retried on the next sync. */
const pendingKey = (userId: string) => `subveris-currency-pending-${userId}`;
/** Re-check the account's currency at most this often when the tab regains focus. */
const FOCUS_SYNC_INTERVAL_MS = 60 * 1000;

const isCurrency = (value: unknown): value is Currency =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(EXCHANGE_RATES, value);

function readStorage(key: string): Currency | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = localStorage.getItem(key);
    return isCurrency(value) ? value : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: Currency | null) {
  if (typeof window === 'undefined') return;
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch (error) {
    console.warn('Failed to save currency preference to localStorage:', error);
  }
}

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const { user, getToken } = useAuth();
  const userId: string | undefined = user?.id;

  const [currency, setCurrencyState] = useState<Currency>(() => readStorage(GUEST_KEY) ?? 'USD');
  const [hasSelectedCurrency, setHasSelectedCurrency] = useState<boolean>(() => readStorage(GUEST_KEY) !== null);

  // getToken is a new function on every render; keep the latest in a ref so the sync callbacks stay
  // stable (otherwise the sync effect would re-run, and call the server, on every render).
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  // Bumped on every local choice, so a server answer that was requested earlier cannot overwrite it.
  const changeVersion = useRef(0);
  const lastSyncAt = useRef(0);

  const saveToServer = useCallback(async (value: Currency): Promise<boolean> => {
    try {
      const token = await getTokenRef.current();
      const response = await apiFetch('/api/user/currency', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ currency: value }),
      });
      return response.ok;
    } catch (error) {
      console.warn('Error saving currency on server:', error);
      return false;
    }
  }, []);

  /**
   * The account is the source of truth, so the same currency shows in every browser.
   * Order: an unsent local choice wins (it is newer), then the account's saved currency,
   * and if the account has none yet, this browser's earlier choice is uploaded.
   */
  const syncWithServer = useCallback(async (id: string) => {
    lastSyncAt.current = Date.now();
    const versionAtStart = changeVersion.current;

    const pending = readStorage(pendingKey(id));
    if (pending) {
      if (await saveToServer(pending)) writeStorage(pendingKey(id), null);
      return;
    }

    let server: { currency?: unknown; saved?: unknown } | null = null;
    try {
      const token = await getTokenRef.current();
      const response = await apiFetch('/api/user/currency', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.ok) server = await response.json();
    } catch (error) {
      console.warn('Failed to load currency from server:', error);
    }
    if (!server || changeVersion.current !== versionAtStart) return;

    const serverCurrency = isCurrency(server.currency) ? server.currency : null;
    // Older servers do not send "saved": then only a non-default value proves a real choice.
    const serverHasChoice = serverCurrency !== null
      && (server.saved === true || (server.saved === undefined && serverCurrency !== 'USD'));

    if (serverHasChoice && serverCurrency) {
      setCurrencyState(serverCurrency);
      setHasSelectedCurrency(true);
      writeStorage(userKey(id), serverCurrency);
      return;
    }

    const localChoice = readStorage(userKey(id)) ?? readStorage(GUEST_KEY);
    if (localChoice) {
      // Remember it as pending until the upload succeeds.
      writeStorage(pendingKey(id), localChoice);
      if (await saveToServer(localChoice)) writeStorage(pendingKey(id), null);
    }
  }, [saveToServer]);

  const setCurrency = (newCurrency: Currency) => {
    if (!isCurrency(newCurrency)) {
      console.warn(`Attempted to set invalid currency "${newCurrency}", defaulting to USD`);
      setCurrencyState('USD');
      return;
    }

    changeVersion.current += 1;
    setCurrencyState(newCurrency);
    setHasSelectedCurrency(true);

    if (!userId) {
      writeStorage(GUEST_KEY, newCurrency);
      return;
    }

    writeStorage(userKey(userId), newCurrency);
    writeStorage(pendingKey(userId), newCurrency);
    const id = userId;
    void saveToServer(newCurrency).then((ok) => {
      // Only clear the pending flag if no newer choice was made in the meantime.
      if (ok && readStorage(pendingKey(id)) === newCurrency) writeStorage(pendingKey(id), null);
      if (!ok) console.warn('Currency could not be saved to your account yet; Subveris will retry.');
    });
  };

  // On login (or user switch): show this browser's copy immediately, then sync with the account.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!userId) {
      const guest = readStorage(GUEST_KEY);
      setCurrencyState(guest ?? 'USD');
      setHasSelectedCurrency(guest !== null);
      return;
    }

    const cached = readStorage(userKey(userId));
    if (cached) {
      setCurrencyState(cached);
      setHasSelectedCurrency(true);
    }
    void syncWithServer(userId);
  }, [userId, syncWithServer]);

  // When you come back to a tab (e.g. after changing it in another browser), pick up the change.
  useEffect(() => {
    if (typeof window === 'undefined' || !userId) return;
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSyncAt.current < FOCUS_SYNC_INTERVAL_MS) return;
      void syncWithServer(userId);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [userId, syncWithServer]);

  const convertAmount = (amount: number, fromCurrency: Currency = 'USD', toCurrency: Currency = currency): number => {
    const from = String(fromCurrency || 'USD').trim().toUpperCase() as Currency;
    const to = String(toCurrency || currency).trim().toUpperCase() as Currency;
    const usdAmount = amount / (EXCHANGE_RATES[from] ?? 1);
    return usdAmount * (EXCHANGE_RATES[to] ?? 1);
  };

  const formatAmount = (amount: number, fromCurrency: Currency = 'USD'): string => {
    const convertedAmount = convertAmount(amount, fromCurrency, currency);
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(convertedAmount);
  };

  return (
    <CurrencyContext.Provider value={{
      currency,
      setCurrency,
      convertAmount,
      formatAmount,
      hasSelectedCurrency,
    }}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const context = useContext(CurrencyContext);
  if (context === undefined) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return context;
}
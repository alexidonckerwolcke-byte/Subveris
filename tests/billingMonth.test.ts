import { describe, it, expect } from 'vitest';
import { formatDateLocal, getLocalMonthRange, getSubscriptionBillingMonth, getAdvancedRenewalDateIfNeeded, isSubscriptionBilledInCurrentMonth, isSubscriptionBilledInMonth, parseSubscriptionRenewalDate } from '../client/src/lib/utils';
import { getAdvancedRenewalDateKey } from '../shared/renewal-date.js';

describe('billing month helpers', () => {
  it('does not advance a renewal due today, but advances missed cycles to a future date', () => {
    const now = new Date('2026-05-20T12:00:00Z');
    expect(getAdvancedRenewalDateKey('2026-05-20', 'monthly', now, 'UTC')).toBeNull();
    expect(getAdvancedRenewalDateKey('2026-02-20', 'monthly', new Date('2026-05-21T12:00:00Z'), 'UTC')).toBe('2026-06-20');
  });

  it('uses the account timezone when determining whether a renewal date has passed', () => {
    const now = new Date('2026-05-20T01:00:00Z');
    expect(getAdvancedRenewalDateKey('2026-05-19', 'monthly', now, 'America/Los_Angeles')).toBeNull();
    expect(getAdvancedRenewalDateKey('2026-05-18', 'monthly', now, 'America/Los_Angeles')).toBe('2026-06-18');
  });

  it('parses billingMonth from subscription payload', () => {
    const sub = { billing_month: '2026-05' };
    expect(getSubscriptionBillingMonth(sub)).toBe('2026-05');
  });

  it('preserves current-month spend for a next-month renewal when billing_month is still current month', () => {
    const sub = {
      nextBillingDate: '2026-06-09',
      billing_month: '2026-05',
      status: 'active',
    };
    const now = new Date('2026-05-10');
    const monthStart = new Date(2026, 4, 1);
    const monthEnd = new Date(2026, 4, 31, 23, 59, 59, 999);
    expect(isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true)).toBe(true);
  });

  it('counts same-day renewals as current-month spend', () => {
    const sub = {
      nextBillingDate: '2026-05-16T18:00:00Z',
      billing_month: '2026-05',
      status: 'active',
    };
    const now = new Date('2026-05-16T12:00:00Z');
    const monthStart = new Date(2026, 4, 1);
    const monthEnd = new Date(2026, 4, 31, 23, 59, 59, 999);

    expect(isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true)).toBe(true);
  });

  it('preserves current-month spend when renewal is advanced to next month but billing_month remains current month', () => {
    const sub = {
      nextBillingDate: '2026-06-03',
      billing_month: '2026-05',
      status: 'active',
    };
    const now = new Date('2026-05-14T12:00:00Z');
    const monthStart = new Date(2026, 4, 1);
    const monthEnd = new Date(2026, 4, 31, 23, 59, 59, 999);

    expect(isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true)).toBe(true);
  });

  it('treats a forwarded renewal as still billed in the current month when billing_month matches the month', () => {
    const sub = {
      nextBillingDate: '2026-06-03',
      billing_month: '2026-05',
      status: 'active',
    };
    const now = new Date('2026-05-14T12:00:00Z');

    expect(isSubscriptionBilledInCurrentMonth(sub, now)).toBe(true);
  });

  it('does not count future-month renewals without billing_month for the current month', () => {
    const sub = {
      nextBillingDate: '2026-06-09',
      status: 'active',
    };
    const now = new Date('2026-05-10');
    const monthStart = new Date(2026, 4, 1);
    const monthEnd = new Date(2026, 4, 31, 23, 59, 59, 999);

    expect(isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true)).toBe(false);
  });

  it('does not count same-month future renewals without billing_month for the current month', () => {
    const sub = {
      nextBillingDate: '2026-05-26',
      status: 'active',
    };
    const now = new Date('2026-05-17');
    const monthStart = new Date(2026, 4, 1);
    const monthEnd = new Date(2026, 4, 31, 23, 59, 59, 999);

    expect(isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true)).toBe(false);
  });

  it('uses the supplied timezone and renewal date for family billing checks', () => {
    const sub = { status: 'active' };
    const monthStart = new Date('2026-05-01T07:00:00Z');
    const monthEnd = new Date('2026-06-01T06:59:59.999Z');
    const now = new Date('2026-05-01T07:30:00Z');
    const renewalDate = new Date('2026-05-01T06:30:00Z');

    expect(
      isSubscriptionBilledInMonth(
        sub,
        monthStart,
        monthEnd,
        now,
        true,
        renewalDate,
        'America/Los_Angeles',
      ),
    ).toBe(false);
  });

  it('uses local month boundaries for the monthly reset', () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';

    const now = new Date('2026-06-01T00:30:00-07:00');
    const { monthStart, monthEnd } = getLocalMonthRange(now);

    expect(monthStart.getFullYear()).toBe(2026);
    expect(monthStart.getMonth()).toBe(5);
    expect(monthStart.getDate()).toBe(1);
    expect(monthEnd.getFullYear()).toBe(2026);
    expect(monthEnd.getMonth()).toBe(5);
    expect(monthEnd.getDate()).toBe(30);

    process.env.TZ = originalTz;
  });

  it('parses date-only renewal dates as local dates', () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';

    const parsed = parseSubscriptionRenewalDate('2026-05-26');
    expect(parsed).not.toBeNull();
    if (parsed) {
      expect(parsed.getFullYear()).toBe(2026);
      expect(parsed.getMonth()).toBe(4);
      expect(parsed.getDate()).toBe(26);
      expect(parsed.getHours()).toBe(0);
      expect(parsed.getMinutes()).toBe(0);
    }

    process.env.TZ = originalTz;
  });

  it('auto-advances a past renewal date only after month rollover', () => {
    const now = new Date('2026-06-01');
    const next = getAdvancedRenewalDateIfNeeded('2026-05-15', 'monthly', now);
    expect(next).not.toBeNull();
    if (next) {
      expect(formatDateLocal(next)).toBe('2026-06-15');
    }
  });

  it('auto-advances an overdue renewal date even if it is still in the current month', () => {
    const now = new Date('2026-05-20');
    const next = getAdvancedRenewalDateIfNeeded('2026-05-05', 'monthly', now);
    expect(next).not.toBeNull();
    if (next) {
      expect(formatDateLocal(next)).toBe('2026-06-05');
    }
  });

  it('auto-advances a renewal date when it is one or more days overdue', () => {
    const now = new Date('2026-05-20');
    const next = getAdvancedRenewalDateIfNeeded('2026-05-19', 'monthly', now);
    expect(next).not.toBeNull();
    if (next) {
      expect(formatDateLocal(next)).toBe('2026-06-19');
    }
  });

  it('keeps end-of-month monthly renewals on the end of the month after a missed cycle', () => {
    const next = getAdvancedRenewalDateIfNeeded('2026-01-31', 'monthly', new Date('2026-03-01'));
    expect(next).not.toBeNull();
    if (next) {
      expect(formatDateLocal(next)).toBe('2026-03-31');
    }
  });

  it('advances overdue quarterly renewals by whole billing periods', () => {
    const next = getAdvancedRenewalDateIfNeeded('2026-01-31', 'quarterly', new Date('2026-05-01'));
    expect(next).not.toBeNull();
    if (next) {
      expect(formatDateLocal(next)).toBe('2026-07-31');
    }
  });
});

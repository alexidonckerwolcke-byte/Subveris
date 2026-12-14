import { beforeAll, describe, expect, it } from 'vitest';

// Price discovery in extension/content.js reads provider account pages in
// English, Dutch, French and German.
let parse: any;

beforeAll(async () => {
  Object.defineProperty(window, 'location', { configurable: true, value: new URL('https://www.example.org/') });
  const browserStub = {
    runtime: { id: 'test', lastError: undefined, getURL: () => null, onMessage: { addListener() {} }, sendMessage(_m: any, cb?: any) { cb?.({}); }, getManifest: () => ({ version: 'test' }) },
    storage: { local: { get(_k: any, cb: any) { cb({}); }, set(_v: any, cb?: any) { cb?.(); } } },
  };
  (globalThis as any).browser = browserStub;
  (globalThis as any).chrome = browserStub;
  await import('../extension/content.js');
  parse = (globalThis as any).subverisPriceDiscovery;
});

const TODAY = new Date(2026, 11, 14); // 14 December 2026

describe('renewal dates in several languages', () => {
  it.each([
    ['14 januari 2027', '2027-01-14'],
    ['14. Januar 2027', '2027-01-14'],
    ['1er février 2027', '2027-02-01'],
    ['3 mrt. 2027', '2027-03-03'],
    ['January 14, 2027', '2027-01-14'],
    ['Tuesday, Jan 5 2027', '2027-01-05'],
    ['2027-01-14', '2027-01-14'],
    ['14/01/2027', '2027-01-14'],
    ['14.01.2027', '2027-01-14'],
    ['01/14/2027', '2027-01-14'], // only one order is a valid date
    ['5 août 2027', '2027-08-05'],
    ['31 februari 2027', null],
  ])('reads %s', (raw, expected) => {
    expect(parse.parseLocalizedDate(raw, { today: TODAY })).toBe(expected);
  });

  it('reads numbers month first on US English pages', () => {
    expect(parse.parseLocalizedDate('02/03/2027', { today: TODAY })).toBe('2027-03-02');
    expect(parse.parseLocalizedDate('02/03/2027', { today: TODAY, monthFirst: true })).toBe('2027-02-03');
  });

  it('puts a date without a year at its next occurrence', () => {
    expect(parse.parseLocalizedDate('14 januari', { today: TODAY })).toBe('2027-01-14');
    expect(parse.parseLocalizedDate('20 december', { today: TODAY })).toBe('2026-12-20');
  });

  it('finds the date after the renewal words', () => {
    expect(parse.detectRenewalDate('Volgende betaaldatum: 14 januari 2027', { today: TODAY })).toBe('2027-01-14');
    expect(parse.detectRenewalDate('Votre abonnement se renouvelle le 3 février 2027.', { today: TODAY })).toBe('2027-02-03');
    expect(parse.detectRenewalDate('Nächste Zahlung am 14.01.2027', { today: TODAY })).toBe('2027-01-14');
    expect(parse.detectRenewalDate('Your membership renews on Tuesday, January 14, 2027', { today: TODAY })).toBe('2027-01-14');
    expect(parse.detectRenewalDate('Member since 3 March 2019', { today: TODAY })).toBeNull();
  });
});

describe('subscription pages in several languages', () => {
  it('reads a Dutch (Belgian) Netflix account page', () => {
    const page = 'Account Lidmaatschap Standaard abonnement 13,99 €/maand Volgende betaaldatum: 14 januari 2027 Betaalmethode Visa •••• 4242';
    expect(parse.extractSubscriptionPriceFromText(page, { today: TODAY })).toMatchObject({
      price: 13.99, currency: '€', detectedBillingCycle: 'monthly', detectedRenewalDate: '2027-01-14', planLabel: 'Standaard',
    });
  });

  it('reads a French page with a yearly price', () => {
    const page = 'Mon compte Votre forfait Premium : 99,99 € par an. Prochaine date de facturation : 1er mars 2027.';
    expect(parse.extractSubscriptionPriceFromText(page, { today: TODAY })).toMatchObject({
      price: 99.99, currency: '€', detectedBillingCycle: 'yearly', detectedRenewalDate: '2027-03-01',
    });
  });

  it('reads a German page', () => {
    const page = 'Mein Abo Premium Individual 10,99 € pro Monat Nächste Zahlung am 14.01.2027';
    expect(parse.extractSubscriptionPriceFromText(page, { today: TODAY })).toMatchObject({
      price: 10.99, detectedBillingCycle: 'monthly', detectedRenewalDate: '2027-01-14',
    });
  });

  it('still reads an English page as before', () => {
    const page = 'Your plan: Premium plan €10.99 /month Next billing date: January 14, 2027';
    expect(parse.extractSubscriptionPriceFromText(page, { today: TODAY })).toMatchObject({
      price: 10.99, detectedBillingCycle: 'monthly', detectedRenewalDate: '2027-01-14', planLabel: 'Premium plan',
    });
  });

  it('takes the price that belongs to the billing period', () => {
    const page = 'Abonnement Premium. Eenmalige activatie 5 € . Prijs 17,99 € per maand. Wordt verlengd op 2 april 2027.';
    expect(parse.extractSubscriptionPriceFromText(page, { today: TODAY })?.price).toBe(17.99);
  });

  it('ignores pages without a renewal date, a period or a subscription', () => {
    expect(parse.extractSubscriptionPriceFromText('Abonnement 13,99 €/maand', { today: TODAY })).toBeNull();
    expect(parse.extractSubscriptionPriceFromText('Abonnement 13,99 € Volgende betaaldatum: 14 januari 2027', { today: TODAY })).toBeNull();
    expect(parse.extractSubscriptionPriceFromText('Koop nu: 13,99 € per maand, levering op 14 januari 2027', { today: TODAY })).toBeNull();
  });
});

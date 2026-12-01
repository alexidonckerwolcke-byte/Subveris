import { describe, expect, it } from 'vitest';
import '../extension/checkout-detection.js';

const checkoutDetection = (globalThis as typeof globalThis & {
  SubverisCheckoutDetection: {
    detectCheckout: (input: { hostname: string; pathname: string; title: string; text: string }) =>
      { merchantName: string; merchantDomain: string; category: string } | null;
  };
}).SubverisCheckoutDetection;

describe('checkout detection', () => {
  it('recognizes known AI subscriptions sharing the software category', () => {
    expect(checkoutDetection.detectCheckout({
      hostname: 'checkout.chatgpt.com',
      pathname: '/checkout',
      title: 'Subscribe to ChatGPT Plus',
      text: 'Start your subscription. Billed monthly. Payment method.',
    })).toEqual({
      merchantName: 'ChatGPT',
      merchantDomain: 'checkout.chatgpt.com',
      category: 'software',
    });

    expect(checkoutDetection.detectCheckout({
      hostname: 'claude.ai',
      pathname: '/upgrade',
      title: 'Claude Pro',
      text: 'Subscribe now. Your plan renews monthly. Payment method.',
    })?.category).toBe('software');
  });

  it('identifies an unknown merchant on a generic payment checkout using local clues', () => {
    expect(checkoutDetection.detectCheckout({
      hostname: 'checkout.stripe.com',
      pathname: '/c/pay',
      title: 'Checkout',
      text: 'Subscribe to Acme AI. AI assistant software subscription, billed monthly. Payment method.',
    })).toEqual({
      merchantName: 'Acme AI',
      merchantDomain: 'checkout.stripe.com',
      category: 'software',
    });
  });

  it('ignores ordinary pages, one-time purchases, ambiguous categories, and unidentified payment hosts', () => {
    expect(checkoutDetection.detectCheckout({
      hostname: 'example.com',
      pathname: '/',
      title: 'Welcome',
      text: 'Monthly software plans are available. Subscribe now.',
    })).toBeNull();
    expect(checkoutDetection.detectCheckout({
      hostname: 'example.com',
      pathname: '/checkout',
      title: 'Buy a product',
      text: 'Complete your purchase. One-time payment.',
    })).toBeNull();
    expect(checkoutDetection.detectCheckout({
      hostname: 'checkout.stripe.com',
      pathname: '/checkout',
      title: 'Checkout',
      text: 'Subscription checkout, billed monthly. Payment method.',
    })).toBeNull();
  });
});

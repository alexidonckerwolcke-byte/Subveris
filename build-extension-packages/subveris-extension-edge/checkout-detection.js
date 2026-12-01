(function (root, factory) {
  const detection = factory();
  root.SubverisCheckoutDetection = detection;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = detection;
  }
})(globalThis, function () {
  const KNOWN_SERVICES = [
    { domain: 'netflix.com', name: 'Netflix', category: 'streaming' },
    { domain: 'spotify.com', name: 'Spotify Premium', category: 'streaming' },
    { domain: 'amazon.com', name: 'Amazon Prime', category: 'streaming' },
    { domain: 'disneyplus.com', name: 'Disney Plus', category: 'streaming' },
    { domain: 'youtube.com', name: 'YouTube Premium', category: 'streaming' },
    { domain: 'hbomax.com', name: 'HBO Max', category: 'streaming' },
    { domain: 'tinder.com', name: 'Tinder Gold', category: 'other' },
    { domain: 'linkedin.com', name: 'LinkedIn Premium', category: 'productivity' },
    { domain: 'hellofresh.com', name: 'HelloFresh', category: 'other' },
    { domain: 'icloud.com', name: 'iCloud', category: 'cloud-storage' },
    { domain: 'canva.com', name: 'Canva Pro', category: 'software' },
    { domain: 'microsoft.com', name: 'Microsoft 365', category: 'productivity' },
    { domain: 'nordvpn.com', name: 'NordVPN', category: 'software' },
    { domain: 'playstation.com', name: 'PlayStation Plus', category: 'gaming' },
    { domain: 'xbox.com', name: 'Xbox Game Pass', category: 'gaming' },
    { domain: 'audible.com', name: 'Audible', category: 'streaming' },
    { domain: 'readly.com', name: 'Readly', category: 'news' },
    { domain: 'duolingo.com', name: 'Duolingo Plus', category: 'education' },
    { domain: 'viaplay.com', name: 'Viaplay', category: 'streaming' },
    { domain: 'adobe.com', name: 'Adobe', category: 'software' },
    { domain: 'chatgpt.com', name: 'ChatGPT', category: 'software' },
    { domain: 'openai.com', name: 'ChatGPT', category: 'software' },
    { domain: 'claude.ai', name: 'Claude', category: 'software' },
    { domain: 'anthropic.com', name: 'Claude', category: 'software' },
  ];

  const PAYMENT_HOSTS = [
    'stripe.com',
    'paypal.com',
    'paddle.com',
    'lemonsqueezy.com',
    'shopify.com',
  ];

  const CATEGORY_CLUES = {
    streaming: /\b(streaming|movies?|tv shows?|video platform|music streaming|audiobooks?|listen to music)\b/i,
    software: /\b(software|saas|ai assistant|ai model|chatgpt|claude pro|coding assistant|design tool|vpn)\b/i,
    fitness: /\b(fitness|workout|gym|training|meditation|wellness)\b/i,
    'cloud-storage': /\b(cloud storage|online storage|backup storage|cloud backup)\b/i,
    news: /\b(news|newspaper|magazine|journalism|digital edition)\b/i,
    gaming: /\b(gaming|video game|game pass|online gaming|game subscription)\b/i,
    productivity: /\b(productivity|office suite|project management|task management|business tools|professional network)\b/i,
    finance: /\b(finance|financial|investing|credit monitoring|accounting software)\b/i,
    education: /\b(education|learning|language learning|online course|course platform|tutoring)\b/i,
  };

  const CHECKOUT_SIGNAL = /\b(check ?out|payment method|billing details|confirm (?:your )?plan|complete (?:your )?purchase|continue to payment|pay now|place order)\b/i;
  const SUBSCRIPTION_SIGNAL = /\b(subscription|membership|recurring|per month|monthly|per year|yearly|annually|free trial|renews?|billed (?:monthly|annually|yearly))\b/i;
  const GENERIC_PAYMENT_BRAND = /\b(stripe|paypal|paddle|lemon squeezy|shopify)\b/i;
  const MERCHANT_PATTERNS = [
    /\b(?:subscribe|subscription|payment|checkout|membership)\s+(?:to|for|with|at)\s+([A-Z][\w&.' -]{1,39}?)(?=[.,;:!?]|\s+(?:plan|monthly|annually|yearly|per month|per year|subscription|membership|checkout|payment)\b|$)/i,
    /\b(?:continue to|pay|join|subscribe to)\s+([A-Z][\w&.' -]{1,39}?)(?=[.,;:!?]|\s+(?:plan|monthly|annually|yearly|per month|per year|subscription|membership)\b|$)/i,
  ];

  function isDomainOrSubdomain(hostname, domain) {
    return hostname === domain || hostname.endsWith(`.${domain}`);
  }

  function normalizeName(value) {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s:|—-]+|[\s:|—-]+$/g, '')
      .replace(/\b(check ?out|subscribe now|start (?:your )?free trial|pricing|plans?)\b/ig, '')
      .trim()
      .slice(0, 80);
  }

  function inferCategory(text) {
    const matches = Object.entries(CATEGORY_CLUES)
      .map(([category, pattern]) => ({ category, score: (String(text || '').match(new RegExp(pattern.source, pattern.flags + (pattern.flags.includes('g') ? '' : 'g'))) || []).length }))
      .filter((match) => match.score > 0)
      .sort((left, right) => right.score - left.score);

    if (!matches.length || matches[0].score < 1) return null;
    if (matches[1] && matches[0].score === matches[1].score) return null;
    return matches[0].category;
  }

  function detectCheckout({ hostname, pathname, title, text }) {
    const host = String(hostname || '').replace(/^www\./i, '').toLowerCase();
    const path = String(pathname || '').toLowerCase();
    const pageTitle = String(title || '').slice(0, 300);
    const visibleText = String(text || '').slice(0, 12000);
    const clues = `${pageTitle}\n${visibleText}`;

    if (!host || !CHECKOUT_SIGNAL.test(`${path}\n${clues}`) || !SUBSCRIPTION_SIGNAL.test(clues)) {
      return null;
    }

    const knownService = KNOWN_SERVICES.find((service) => isDomainOrSubdomain(host, service.domain));
    const isPaymentHost = PAYMENT_HOSTS.some((domain) => isDomainOrSubdomain(host, domain));

    let merchantName = knownService?.name || '';
    if (!merchantName && isPaymentHost) {
      for (const pattern of MERCHANT_PATTERNS) {
        const match = clues.match(pattern);
        if (match?.[1]) {
          merchantName = normalizeName(match[1]);
          break;
        }
      }
      if (!merchantName && GENERIC_PAYMENT_BRAND.test(clues)) return null;
    } else if (!merchantName) {
      merchantName = normalizeName(host.split('.').slice(0, -1).join(' ').replace(/[.-]/g, ' '));
    }

    if (!merchantName || GENERIC_PAYMENT_BRAND.test(merchantName)) return null;

    const category = knownService?.category || inferCategory(`${merchantName}\n${pageTitle}\n${visibleText}`);
    if (!category) return null;

    return {
      merchantName,
      merchantDomain: host,
      category,
    };
  }

  return { detectCheckout, inferCategory };
});

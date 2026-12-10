/**
 * Service catalog used for recognition, categorisation, cancellation links,
 * overlap detection and reference pricing.
 *
 * PRICING HONESTY: every catalog price is a published list price that we
 * checked on `checkedAt`. Providers change prices and run regional offers, so
 * the product always labels these as "estimated reference prices". The only
 * prices shown as verified are the ones in the user's own records.
 */

export type PlanKind = "individual" | "duo" | "family" | "student" | "basic" | "standard" | "premium" | "storage";

export interface CatalogPlanPrice {
  amount: number;
  currency: string;
  frequency: "monthly" | "yearly";
}

export interface CatalogPlan {
  id: string;
  name: string;
  kind: PlanKind;
  /** Number of people the plan covers (1 for individual plans). */
  seats: number;
  /** Requires proof of eligibility (students). */
  eligibility?: string;
  prices: CatalogPlanPrice[];
}

export type OverlapGroup =
  | "music-streaming"
  | "video-streaming"
  | "cloud-storage"
  | "ai-assistant"
  | "vpn"
  | "audiobooks"
  | "office-suite"
  | "news";

export interface CatalogService {
  id: string;
  name: string;
  category: string;
  domains: string[];
  /** Lower-case keywords that identify the service in a subscription name. */
  keywords: string[];
  overlapGroup?: OverlapGroup;
  /**
   * Whether browser activity is a reliable usage signal. Services mostly used
   * in native apps, consoles or offline (e.g. iCloud, meal kits) are not.
   */
  webTrackable: boolean;
  cancellationUrl?: string;
  /** Internal Subveris step-by-step cancellation guide, if one exists. */
  guidePath?: string;
  checkedAt?: string; // YYYY-MM the reference prices were last checked
  plans?: CatalogPlan[];
}

const m = (amount: number, currency = "USD"): CatalogPlanPrice => ({ amount, currency, frequency: "monthly" });
const y = (amount: number, currency = "USD"): CatalogPlanPrice => ({ amount, currency, frequency: "yearly" });

export const SERVICE_CATALOG: CatalogService[] = [
  {
    id: "netflix", name: "Netflix", category: "streaming", domains: ["netflix.com"], keywords: ["netflix"],
    overlapGroup: "video-streaming", webTrackable: true,
    cancellationUrl: "https://www.netflix.com/cancelplan", guidePath: "/cancel-netflix", checkedAt: "2025-06",
    plans: [
      { id: "netflix-ads", name: "Standard with ads", kind: "basic", seats: 2, prices: [m(7.99), m(5.99, "GBP")] },
      { id: "netflix-standard", name: "Standard", kind: "standard", seats: 2, prices: [m(17.99), m(12.99, "GBP")] },
      { id: "netflix-premium", name: "Premium", kind: "premium", seats: 4, prices: [m(24.99), m(18.99, "GBP")] },
    ],
  },
  {
    id: "spotify", name: "Spotify", category: "streaming", domains: ["spotify.com", "open.spotify.com"], keywords: ["spotify"],
    overlapGroup: "music-streaming", webTrackable: false,
    cancellationUrl: "https://www.spotify.com/account/subscription/", guidePath: "/cancel-spotify", checkedAt: "2025-06",
    plans: [
      { id: "spotify-student", name: "Premium Student", kind: "student", seats: 1, eligibility: "Enrolled at an accredited higher-education institution", prices: [m(5.99)] },
      { id: "spotify-individual", name: "Premium Individual", kind: "individual", seats: 1, prices: [m(11.99)] },
      { id: "spotify-duo", name: "Premium Duo", kind: "duo", seats: 2, prices: [m(16.99)] },
      { id: "spotify-family", name: "Premium Family", kind: "family", seats: 6, prices: [m(19.99)] },
    ],
  },
  {
    id: "youtube-premium", name: "YouTube Premium", category: "streaming", domains: ["youtube.com", "music.youtube.com"], keywords: ["youtube premium", "youtube music", "yt premium"],
    overlapGroup: "music-streaming", webTrackable: true,
    cancellationUrl: "https://www.youtube.com/paid_memberships", guidePath: "/cancel-youtube-premium", checkedAt: "2025-06",
    plans: [
      { id: "ytp-student", name: "Student", kind: "student", seats: 1, eligibility: "Enrolled at an eligible higher-education institution", prices: [m(7.99)] },
      { id: "ytp-individual", name: "Individual", kind: "individual", seats: 1, prices: [m(13.99)] },
      { id: "ytp-family", name: "Family", kind: "family", seats: 6, prices: [m(22.99)] },
    ],
  },
  {
    id: "disney-plus", name: "Disney+", category: "streaming", domains: ["disneyplus.com"], keywords: ["disney+", "disney plus", "disneyplus"],
    overlapGroup: "video-streaming", webTrackable: true,
    cancellationUrl: "https://www.disneyplus.com/account/subscription", guidePath: "/cancel-disney-plus", checkedAt: "2025-01",
    plans: [
      { id: "disney-basic", name: "Basic (with ads)", kind: "basic", seats: 2, prices: [m(9.99)] },
      { id: "disney-premium", name: "Premium", kind: "premium", seats: 4, prices: [m(15.99), y(159.99)] },
    ],
  },
  {
    id: "max", name: "Max", category: "streaming", domains: ["max.com", "hbomax.com"], keywords: ["hbo max", "hbo", "max "],
    overlapGroup: "video-streaming", webTrackable: true, guidePath: "/cancel-hbo-max", checkedAt: "2025-01",
    plans: [
      { id: "max-ads", name: "Basic with ads", kind: "basic", seats: 2, prices: [m(9.99)] },
      { id: "max-standard", name: "Standard", kind: "standard", seats: 2, prices: [m(16.99)] },
      { id: "max-premium", name: "Premium", kind: "premium", seats: 4, prices: [m(20.99)] },
    ],
  },
  {
    id: "hulu", name: "Hulu", category: "streaming", domains: ["hulu.com"], keywords: ["hulu"],
    overlapGroup: "video-streaming", webTrackable: true, cancellationUrl: "https://secure.hulu.com/account", checkedAt: "2025-01",
    plans: [
      { id: "hulu-ads", name: "With ads", kind: "basic", seats: 1, prices: [m(9.99)] },
      { id: "hulu-noads", name: "No ads", kind: "premium", seats: 1, prices: [m(18.99)] },
    ],
  },
  { id: "paramount-plus", name: "Paramount+", category: "streaming", domains: ["paramountplus.com"], keywords: ["paramount"], overlapGroup: "video-streaming", webTrackable: true },
  { id: "peacock", name: "Peacock", category: "streaming", domains: ["peacocktv.com"], keywords: ["peacock"], overlapGroup: "video-streaming", webTrackable: true },
  { id: "apple-tv", name: "Apple TV+", category: "streaming", domains: ["tv.apple.com"], keywords: ["apple tv"], overlapGroup: "video-streaming", webTrackable: false },
  { id: "viaplay", name: "Viaplay", category: "streaming", domains: ["viaplay.com"], keywords: ["viaplay"], overlapGroup: "video-streaming", webTrackable: true, guidePath: "/cancel-viaplay" },
  { id: "crunchyroll", name: "Crunchyroll", category: "streaming", domains: ["crunchyroll.com"], keywords: ["crunchyroll"], overlapGroup: "video-streaming", webTrackable: true },
  {
    id: "amazon-prime", name: "Amazon Prime", category: "streaming", domains: ["amazon.com", "primevideo.com"], keywords: ["amazon prime", "prime video", "prime membership"],
    overlapGroup: "video-streaming", webTrackable: false,
    cancellationUrl: "https://www.amazon.com/mc/pipelines/cancellation", guidePath: "/cancel-amazon-prime", checkedAt: "2025-06",
    plans: [
      { id: "prime-student", name: "Prime Student", kind: "student", seats: 1, eligibility: "College or university student with a valid .edu email", prices: [m(7.49), y(69)] },
      { id: "prime-individual", name: "Prime", kind: "individual", seats: 1, prices: [m(14.99), y(139)] },
    ],
  },
  {
    id: "apple-music", name: "Apple Music", category: "streaming", domains: ["music.apple.com"], keywords: ["apple music"],
    overlapGroup: "music-streaming", webTrackable: false, checkedAt: "2025-06",
    plans: [
      { id: "am-student", name: "Student", kind: "student", seats: 1, eligibility: "Enrolled university student", prices: [m(5.99)] },
      { id: "am-individual", name: "Individual", kind: "individual", seats: 1, prices: [m(10.99), y(109)] },
      { id: "am-family", name: "Family", kind: "family", seats: 6, prices: [m(16.99)] },
    ],
  },
  { id: "amazon-music", name: "Amazon Music Unlimited", category: "streaming", domains: ["music.amazon.com"], keywords: ["amazon music"], overlapGroup: "music-streaming", webTrackable: false },
  { id: "tidal", name: "Tidal", category: "streaming", domains: ["tidal.com"], keywords: ["tidal"], overlapGroup: "music-streaming", webTrackable: false },
  { id: "deezer", name: "Deezer", category: "streaming", domains: ["deezer.com"], keywords: ["deezer"], overlapGroup: "music-streaming", webTrackable: true },
  {
    id: "icloud", name: "iCloud+", category: "cloud-storage", domains: ["icloud.com"], keywords: ["icloud"],
    overlapGroup: "cloud-storage", webTrackable: false, guidePath: "/cancel-icloud", checkedAt: "2025-06",
    plans: [
      { id: "icloud-50", name: "50 GB", kind: "storage", seats: 6, prices: [m(0.99)] },
      { id: "icloud-200", name: "200 GB", kind: "storage", seats: 6, prices: [m(2.99)] },
      { id: "icloud-2tb", name: "2 TB", kind: "storage", seats: 6, prices: [m(9.99)] },
    ],
  },
  {
    id: "google-one", name: "Google One", category: "cloud-storage", domains: ["one.google.com"], keywords: ["google one", "google storage"],
    overlapGroup: "cloud-storage", webTrackable: false, cancellationUrl: "https://one.google.com/settings", checkedAt: "2025-06",
    plans: [
      { id: "g1-100", name: "Basic 100 GB", kind: "storage", seats: 6, prices: [m(1.99), y(19.99)] },
      { id: "g1-2tb", name: "Premium 2 TB", kind: "storage", seats: 6, prices: [m(9.99), y(99.99)] },
    ],
  },
  {
    id: "dropbox", name: "Dropbox", category: "cloud-storage", domains: ["dropbox.com"], keywords: ["dropbox"],
    overlapGroup: "cloud-storage", webTrackable: false, cancellationUrl: "https://www.dropbox.com/account/plan", checkedAt: "2025-06",
    plans: [
      { id: "dropbox-plus", name: "Plus", kind: "individual", seats: 1, prices: [m(11.99), y(119.88)] },
      { id: "dropbox-family", name: "Family", kind: "family", seats: 6, prices: [m(19.99), y(203.88)] },
    ],
  },
  {
    id: "microsoft-365", name: "Microsoft 365", category: "productivity", domains: ["microsoft.com", "office.com", "microsoft365.com"], keywords: ["microsoft 365", "office 365", "m365"],
    overlapGroup: "office-suite", webTrackable: false, cancellationUrl: "https://account.microsoft.com/services", guidePath: "/cancel-microsoft-365", checkedAt: "2025-06",
    plans: [
      { id: "m365-personal", name: "Personal", kind: "individual", seats: 1, prices: [m(9.99), y(99.99)] },
      { id: "m365-family", name: "Family", kind: "family", seats: 6, prices: [m(12.99), y(129.99)] },
    ],
  },
  {
    id: "adobe-cc", name: "Adobe Creative Cloud", category: "software", domains: ["adobe.com"], keywords: ["adobe", "creative cloud", "photoshop", "lightroom"],
    webTrackable: false, cancellationUrl: "https://account.adobe.com/plans", guidePath: "/cancel-adobe", checkedAt: "2025-06",
    plans: [
      { id: "adobe-photo", name: "Photography (20 GB)", kind: "basic", seats: 1, prices: [m(19.99)] },
      { id: "adobe-all", name: "All Apps", kind: "premium", seats: 1, prices: [m(59.99)] },
    ],
  },
  {
    id: "canva", name: "Canva Pro", category: "software", domains: ["canva.com"], keywords: ["canva"],
    webTrackable: true, cancellationUrl: "https://www.canva.com/settings/billing-and-plans", guidePath: "/cancel-canva-pro", checkedAt: "2025-06",
    plans: [{ id: "canva-pro", name: "Pro", kind: "individual", seats: 1, prices: [m(15), y(120)] }],
  },
  {
    id: "chatgpt", name: "ChatGPT Plus", category: "productivity", domains: ["chatgpt.com", "chat.openai.com"], keywords: ["chatgpt", "openai"],
    overlapGroup: "ai-assistant", webTrackable: true, cancellationUrl: "https://chatgpt.com/#settings/Subscription", guidePath: "/cancel-chatgpt-plus", checkedAt: "2025-06",
    plans: [{ id: "chatgpt-plus", name: "Plus", kind: "individual", seats: 1, prices: [m(20)] }],
  },
  {
    id: "claude", name: "Claude Pro", category: "productivity", domains: ["claude.ai"], keywords: ["claude"],
    overlapGroup: "ai-assistant", webTrackable: true, cancellationUrl: "https://claude.ai/settings/billing", checkedAt: "2025-06",
    plans: [{ id: "claude-pro", name: "Pro", kind: "individual", seats: 1, prices: [m(20), y(204)] }],
  },
  { id: "gemini", name: "Google AI Pro", category: "productivity", domains: ["gemini.google.com"], keywords: ["gemini", "google ai"], overlapGroup: "ai-assistant", webTrackable: true },
  { id: "perplexity", name: "Perplexity Pro", category: "productivity", domains: ["perplexity.ai"], keywords: ["perplexity"], overlapGroup: "ai-assistant", webTrackable: true },
  { id: "notion", name: "Notion", category: "productivity", domains: ["notion.so", "notion.com"], keywords: ["notion"], webTrackable: true },
  { id: "github", name: "GitHub", category: "software", domains: ["github.com"], keywords: ["github copilot", "github pro"], webTrackable: true },
  { id: "figma", name: "Figma", category: "software", domains: ["figma.com"], keywords: ["figma"], webTrackable: true },
  { id: "grammarly", name: "Grammarly", category: "productivity", domains: ["grammarly.com"], keywords: ["grammarly"], webTrackable: false },
  { id: "linkedin-premium", name: "LinkedIn Premium", category: "productivity", domains: ["linkedin.com"], keywords: ["linkedin"], webTrackable: true, cancellationUrl: "https://www.linkedin.com/premium/manage/", guidePath: "/cancel-linkedin-premium" },
  {
    id: "nordvpn", name: "NordVPN", category: "software", domains: ["nordvpn.com"], keywords: ["nordvpn", "nord vpn"],
    overlapGroup: "vpn", webTrackable: false, guidePath: "/cancel-nordvpn",
  },
  { id: "expressvpn", name: "ExpressVPN", category: "software", domains: ["expressvpn.com"], keywords: ["expressvpn"], overlapGroup: "vpn", webTrackable: false },
  { id: "surfshark", name: "Surfshark", category: "software", domains: ["surfshark.com"], keywords: ["surfshark"], overlapGroup: "vpn", webTrackable: false },
  {
    id: "audible", name: "Audible", category: "education", domains: ["audible.com"], keywords: ["audible"],
    overlapGroup: "audiobooks", webTrackable: false, guidePath: "/cancel-audible", checkedAt: "2025-06",
    plans: [
      { id: "audible-plus", name: "Plus", kind: "basic", seats: 1, prices: [m(7.95)] },
      { id: "audible-premium", name: "Premium Plus", kind: "premium", seats: 1, prices: [m(14.95)] },
    ],
  },
  { id: "everand", name: "Everand", category: "education", domains: ["everand.com", "scribd.com"], keywords: ["everand", "scribd"], overlapGroup: "audiobooks", webTrackable: true },
  { id: "readly", name: "Readly", category: "news", domains: ["readly.com"], keywords: ["readly"], overlapGroup: "news", webTrackable: true, guidePath: "/cancel-readly" },
  { id: "nytimes", name: "The New York Times", category: "news", domains: ["nytimes.com"], keywords: ["new york times", "nytimes", "nyt"], overlapGroup: "news", webTrackable: true },
  { id: "wsj", name: "The Wall Street Journal", category: "news", domains: ["wsj.com"], keywords: ["wall street journal", "wsj"], overlapGroup: "news", webTrackable: true },
  {
    id: "duolingo", name: "Duolingo Super", category: "education", domains: ["duolingo.com"], keywords: ["duolingo"],
    webTrackable: false, guidePath: "/cancel-duolingo", checkedAt: "2025-06",
    plans: [
      { id: "duo-super", name: "Super", kind: "individual", seats: 1, prices: [m(12.99), y(84.99)] },
      { id: "duo-family", name: "Super Family", kind: "family", seats: 6, prices: [y(119.99)] },
    ],
  },
  {
    id: "xbox-game-pass", name: "Xbox Game Pass", category: "gaming", domains: ["xbox.com"], keywords: ["game pass", "xbox"],
    webTrackable: false, guidePath: "/cancel-xbox-game-pass", checkedAt: "2025-06",
    plans: [
      { id: "gp-core", name: "Core", kind: "basic", seats: 1, prices: [m(9.99)] },
      { id: "gp-standard", name: "Standard", kind: "standard", seats: 1, prices: [m(14.99)] },
      { id: "gp-ultimate", name: "Ultimate", kind: "premium", seats: 1, prices: [m(19.99)] },
    ],
  },
  {
    id: "playstation-plus", name: "PlayStation Plus", category: "gaming", domains: ["playstation.com"], keywords: ["playstation plus", "ps plus", "ps+"],
    webTrackable: false, guidePath: "/cancel-playstation-plus", checkedAt: "2025-06",
    plans: [
      { id: "psp-essential", name: "Essential", kind: "basic", seats: 1, prices: [m(9.99), y(79.99)] },
      { id: "psp-extra", name: "Extra", kind: "standard", seats: 1, prices: [m(14.99), y(134.99)] },
      { id: "psp-premium", name: "Premium", kind: "premium", seats: 1, prices: [m(17.99), y(159.99)] },
    ],
  },
  { id: "nintendo-online", name: "Nintendo Switch Online", category: "gaming", domains: ["nintendo.com"], keywords: ["nintendo"], webTrackable: false },
  { id: "hellofresh", name: "HelloFresh", category: "other", domains: ["hellofresh.com"], keywords: ["hellofresh", "hello fresh"], webTrackable: false, guidePath: "/cancel-hellofresh" },
  { id: "tinder", name: "Tinder", category: "other", domains: ["tinder.com"], keywords: ["tinder"], webTrackable: false, guidePath: "/cancel-tinder-gold" },
  { id: "peloton", name: "Peloton", category: "fitness", domains: ["onepeloton.com"], keywords: ["peloton"], webTrackable: false },
  { id: "strava", name: "Strava", category: "fitness", domains: ["strava.com"], keywords: ["strava"], webTrackable: false },
];

function normalizeName(value: unknown): string {
  return ` ${String(value || "").toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim()} `;
}

function normalizeDomain(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
}

/** Find the catalog service for a subscription by domain first, then by name keywords. */
export function matchCatalogService(name: unknown, domain?: unknown): CatalogService | null {
  const host = normalizeDomain(domain);
  if (host) {
    // Prefer the most specific domain (e.g. music.youtube.com over youtube.com).
    let best: { service: CatalogService; length: number } | null = null;
    for (const service of SERVICE_CATALOG) {
      for (const serviceDomain of service.domains) {
        if (host === serviceDomain || host.endsWith(`.${serviceDomain}`)) {
          if (!best || serviceDomain.length > best.length) best = { service, length: serviceDomain.length };
        }
      }
    }
    if (best) return best.service;
  }

  const normalized = normalizeName(name);
  if (normalized.trim() === "") return null;
  let bestKeyword: { service: CatalogService; length: number } | null = null;
  for (const service of SERVICE_CATALOG) {
    for (const keyword of service.keywords) {
      const key = normalizeName(keyword);
      if (normalized.includes(key) && (!bestKeyword || key.length > bestKeyword.length)) {
        bestKeyword = { service, length: key.length };
      }
    }
  }
  return bestKeyword?.service ?? null;
}

/** Monthly-normalised reference price of a plan in a given currency, if published. */
export function getPlanMonthlyPrice(plan: CatalogPlan, currency: string, preferFrequency: "monthly" | "yearly" = "monthly"): number | null {
  const prices = plan.prices.filter((price) => price.currency === currency);
  if (prices.length === 0) return null;
  const preferred = prices.find((price) => price.frequency === preferFrequency) ?? prices[0];
  return preferred.frequency === "yearly" ? preferred.amount / 12 : preferred.amount;
}

export function getPlanPrice(plan: CatalogPlan, currency: string, frequency: "monthly" | "yearly"): number | null {
  return plan.prices.find((price) => price.currency === currency && price.frequency === frequency)?.amount ?? null;
}

/**
 * Identify which plan the user is on: first by plan name in the subscription
 * name, otherwise by the closest reference price (within 4%).
 */
export function identifyPlan(service: CatalogService, subscriptionName: unknown, monthlyAmount: number, currency: string): CatalogPlan | null {
  const plans = service.plans ?? [];
  if (plans.length === 0) return null;
  const normalized = normalizeName(subscriptionName);
  const byName = plans
    .filter((plan) => normalized.includes(normalizeName(plan.name)))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (byName) return byName;

  let closest: { plan: CatalogPlan; diff: number } | null = null;
  for (const plan of plans) {
    const reference = getPlanMonthlyPrice(plan, currency);
    if (reference === null || reference <= 0) continue;
    const diff = Math.abs(reference - monthlyAmount) / reference;
    if (diff <= 0.04 && (!closest || diff < closest.diff)) closest = { plan, diff };
  }
  return closest?.plan ?? null;
}

export function formatCheckedAt(checkedAt?: string): string | null {
  if (!checkedAt) return null;
  const [year, month] = checkedAt.split("-").map(Number);
  if (!year || !month) return null;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[month - 1]} ${year}`;
}

/** Suggest a category for a new subscription name or domain. */
export function suggestCategory(name: unknown, domain?: unknown): string | null {
  return matchCatalogService(name, domain)?.category ?? null;
}

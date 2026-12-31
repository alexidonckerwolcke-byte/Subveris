// A second Gemini model for when the main one cannot answer: Google's servers
// for it are overloaded (503 "high demand") or its free quota for this API key
// is used up (429 RESOURCE_EXHAUSTED). Each model has its own free quota, so the
// same request usually goes through on the other one.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

/** Google's alias for its newest Flash model; override with the GEMINI_FALLBACK_MODEL secret, or "off". */
export const DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-flash-latest";

function messageOf(error: unknown): string {
  const raw = error as any;
  return `${raw?.status ?? ""} ${raw?.code ?? ""} ${raw?.message ?? raw ?? ""}`;
}

/** Overloaded, briefly down or out of quota: worth asking the other model. */
export function canFallBack(error: unknown): boolean {
  const message = messageOf(error);
  // A project without free use or billing fails on every model alike.
  if (/free tier is not available|set up billing|upgrade to the paid tier/i.test(message)) return false;
  return /\b(413|429|500|502|503|504)\b|\bRESOURCE_EXHAUSTED\b|\bUNAVAILABLE\b/.test(message) || /overloaded|high demand|over capacity|quota|rate limit|too large/i.test(message);
}

function isUnknownModel(error: unknown): boolean {
  return /\b404\b|not found|not supported|unknown model/i.test(messageOf(error));
}

export function fallbackModels(primary: string, fallback: string | null | undefined): string[] {
  const second = (fallback ?? "").trim();
  return !second || /^(off|none|false)$/i.test(second) || second === primary ? [primary] : [primary, second];
}

/**
 * Runs the call on the main model, and once on the fallback model when the main
 * one is overloaded or out of quota. When the fallback model does not exist (or
 * does not support the request), the main model's error is what the caller sees.
 */
export async function withGeminiFallback<T>(primary: string, fallback: string | null | undefined, call: (model: string) => Promise<T>): Promise<{ result: T; model: string }> {
  const [first, second] = fallbackModels(primary, fallback);
  try {
    return { result: await call(first), model: first };
  } catch (error) {
    if (!second || !canFallBack(error)) throw error;
    console.warn(`[Gemini] ${first} could not answer (${canFallBack(error) ? "busy or out of quota" : "error"}); asking ${second}.`);
    try {
      return { result: await call(second), model: second };
    } catch (fallbackError) {
      throw isUnknownModel(fallbackError) ? error : fallbackError;
    }
  }
}

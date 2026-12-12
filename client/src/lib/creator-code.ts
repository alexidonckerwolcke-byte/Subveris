import { normalizeAffiliateCode } from "@shared/affiliate-policy";

/**
 * The creator code a visitor arrived with (from ?ref= or ?code=), kept in
 * memory only: nothing is written to cookies or storage, so it needs no
 * consent. It pre-fills the creator code field at checkout, where typing or
 * confirming the code is what links the purchase to the creator.
 */
let remembered: string | null = null;
const listeners = new Set<(code: string | null) => void>();

export function creatorCodeFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  return normalizeAffiliateCode(params.get("code") ?? params.get("ref") ?? "");
}

export function rememberCreatorCode(code: string | null) {
  const normalized = code ? normalizeAffiliateCode(code) : null;
  if (normalized === remembered) return;
  remembered = normalized;
  listeners.forEach((listener) => listener(remembered));
}

export function getRememberedCreatorCode(): string | null {
  return remembered;
}

export function onCreatorCodeChange(listener: (code: string | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

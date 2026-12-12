import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { getRememberedCreatorCode, onCreatorCodeChange, rememberCreatorCode } from "@/lib/creator-code";
import { normalizeAffiliateCode } from "@shared/affiliate-policy";

export type CreatorCodeState =
  | { status: "none" }
  | { status: "checking"; code: string }
  | { status: "valid"; code: string; creatorName: string | null; discountPercent: number }
  | { status: "invalid"; code: string; message: string };

async function checkCode(code: string): Promise<CreatorCodeState> {
  const normalized = normalizeAffiliateCode(code);
  if (!normalized) return { status: "invalid", code, message: "Codes are 3 to 40 letters or numbers." };
  try {
    const response = await apiRequest("GET", `/api/affiliate/code?code=${encodeURIComponent(normalized)}`);
    const result = await response.json();
    if (!result.valid) return { status: "invalid", code: normalized, message: "This code isn't valid. Check the spelling." };
    return { status: "valid", code: result.code, creatorName: result.creatorName ?? null, discountPercent: Number(result.discountPercent) || 0 };
  } catch {
    return { status: "invalid", code: normalized, message: "Could not check the code right now. Try again." };
  }
}

/**
 * "Have a creator code?" on the pricing page. A valid code is sent with the
 * checkout, which links the purchase to the creator and applies the discount.
 */
export function CreatorCodeField({ value, onChange }: { value: CreatorCodeState; onChange: (state: CreatorCodeState) => void }) {
  const [open, setOpen] = useState(() => Boolean(getRememberedCreatorCode()));
  const [draft, setDraft] = useState(() => getRememberedCreatorCode() ?? "");
  const checkedRemembered = useRef<string | null>(null);

  const apply = async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) {
      onChange({ status: "none" });
      return;
    }
    onChange({ status: "checking", code: trimmed });
    const result = await checkCode(trimmed);
    onChange(result);
    if (result.status === "valid") rememberCreatorCode(result.code);
  };

  // A code from the creator's link is checked automatically.
  useEffect(() => {
    const check = (code: string | null) => {
      if (!code || checkedRemembered.current === code) return;
      checkedRemembered.current = code;
      setOpen(true);
      setDraft(code);
      void apply(code);
    };
    check(getRememberedCreatorCode());
    return onCreatorCodeChange(check);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (value.status === "valid") {
    return (
      <div className="mx-auto mt-5 flex max-w-md items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-left text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-50" data-testid="creator-code-applied">
        <p className="flex items-start gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Code <span className="font-semibold uppercase">{value.code}</span>
            {value.creatorName ? <> from {value.creatorName}</> : null}
            {value.discountPercent > 0 ? <>: {value.discountPercent}% off your first payment.</> : "."}
          </span>
        </p>
        <button
          type="button"
          className="rounded-md p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900"
          onClick={() => { onChange({ status: "none" }); setDraft(""); rememberCreatorCode(null); }}
          aria-label="Remove creator code"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" className="mt-5 text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => setOpen(true)}>
        Have a creator code?
      </button>
    );
  }

  return (
    <form
      className="mx-auto mt-5 max-w-md text-left"
      onSubmit={(event) => { event.preventDefault(); void apply(draft); }}
    >
      <label htmlFor="creator-code" className="text-sm font-medium">Creator code</label>
      <div className="mt-1 flex gap-2">
        <Input
          id="creator-code"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="e.g. LISA"
          autoCapitalize="characters"
          autoComplete="off"
          className="uppercase placeholder:normal-case"
          aria-invalid={value.status === "invalid"}
          aria-describedby="creator-code-help"
        />
        <Button type="submit" variant="outline" disabled={value.status === "checking" || !draft.trim()}>
          {value.status === "checking" ? "Checking…" : "Apply"}
        </Button>
      </div>
      <p id="creator-code-help" className={`mt-1 text-xs ${value.status === "invalid" ? "text-destructive" : "text-muted-foreground"}`} role={value.status === "invalid" ? "alert" : undefined}>
        {value.status === "invalid" ? value.message : "From a creator you follow. It gives you a discount on your first payment."}
      </p>
    </form>
  );
}

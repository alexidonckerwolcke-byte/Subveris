import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { usePageMeta } from "@/lib/usePageMeta";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Draft = {
  creator: string;
  platform: string | null;
  handle: string | null;
  audience: number | null;
  to: string;
  subject: string;
  text: string;
  status: string;
  changed: boolean;
};

/**
 * The Send / Don't send buttons in the "check these creator emails" email open this page.
 * No login needed (the admin may be away, on a phone): the signed link names one draft and
 * its exact text. The page shows the email again and only the tap here sends it, so mail
 * scanners that open links never send anything.
 */
export default function MarketingApprovePage() {
  usePageMeta({
    title: "Check a creator email | Subveris",
    description: "Send or drop one email to a creator.",
    canonical: "https://subveris.com/marketing/approve",
  });
  const [params] = useState(() => new URLSearchParams(typeof window === "undefined" ? "" : window.location.search));
  const token = params.get("token") ?? "";
  const wanted = params.get("do") === "skip" ? "skip" : "send";
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"sent" | "skipped" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    document.head.querySelector("meta[name='robots']")?.setAttribute("content", "noindex, nofollow");
    // Keep the token out of the address bar and history.
    if (window.location.search) window.history.replaceState(null, "", "/marketing/approve");
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await apiFetch("/api/marketing/approve/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok) setError(typeof data?.error === "string" ? data.error : "This link could not be opened.");
        else setDraft(data.draft);
      } catch {
        if (!cancelled) setError("The email could not be loaded. Check your connection and try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const decide = async (decision: "send" | "skip") => {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/marketing/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, decision }),
      });
      const data = await response.json().catch(() => ({}));
      if (data?.draft) setDraft(data.draft);
      if (!response.ok) setError(typeof data?.error === "string" ? data.error : "That did not work. Open Marketing > Approvals.");
      else setDone(data.done === "skipped" ? "skipped" : "sent");
    } catch {
      setError("That did not work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const where = draft ? [draft.platform === "instagram" ? "Instagram" : draft.platform === "youtube" ? "YouTube" : draft.platform, draft.handle].filter(Boolean).join(" ") : "";
  const size = draft?.audience ? `${Number(draft.audience).toLocaleString("en-US")} ${draft.platform === "youtube" ? "subscribers" : "followers"}` : "";
  const open = draft && draft.status === "pending" && !draft.changed && !done;

  return (
    <main className="flex min-h-screen items-start justify-center bg-background px-4 pb-12 pt-10 sm:py-12">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-semibold leading-tight">
              {done === "sent" ? "Email sent" : done === "skipped" ? "Email not sent" : !token ? "This link is incomplete" : draft ? `Email to ${draft.creator}` : loading ? "Loading the email…" : "This link does not work"}
            </h1>
          </CardTitle>
          <CardDescription>
            {done === "sent"
              ? `It went to ${draft?.to}. Their reply shows up under Marketing > Leads.`
              : done === "skipped"
                ? "It was dropped and will not be sent. The creator stays in your leads."
                : !token
                  ? "Open the button straight from the email, or check the draft under Marketing > Approvals."
                  : draft
                    ? [where, size].filter(Boolean).join(" · ") || "A creator"
                    : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {draft && (
            <div className="space-y-2 text-sm">
              <p><span className="font-medium">To:</span> <span data-testid="approve-to">{draft.to}</span></p>
              <p><span className="font-medium">Subject:</span> {draft.subject}</p>
              <div className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 leading-relaxed" data-testid="approve-text">{draft.text}</div>
            </div>
          )}
          {open && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="sm:flex-1" variant={wanted === "send" ? "default" : "outline"} onClick={() => decide("send")} disabled={busy}>
                {busy ? "Working…" : "Send this email"}
              </Button>
              <Button className="sm:flex-1" variant={wanted === "skip" ? "default" : "outline"} onClick={() => decide("skip")} disabled={busy}>
                Don't send
              </Button>
            </div>
          )}
          {draft && !done && !open && !error && (
            <p className="text-sm text-muted-foreground">
              {draft.changed ? "This email was edited after the link was made. Check it under Marketing > Approvals." : draft.status === "executed" ? "This email was already sent." : draft.status === "rejected" ? "This email was already dropped." : "This email was already handled. See Marketing > Approvals."}
            </p>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {open && <p className="text-xs text-muted-foreground">Want to change the text first? Edit it under Marketing &gt; Approvals instead.</p>}
        </CardContent>
      </Card>
    </main>
  );
}

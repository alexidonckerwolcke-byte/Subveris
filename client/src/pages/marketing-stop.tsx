import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { usePageMeta } from "@/lib/usePageMeta";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * The "stop all marketing" link in the admin's daily Autopilot email opens this page.
 * No login needed (the admin may be on a phone, away): the signed token in the link is
 * the permission. Only the button stops anything, so mail scanners that open links do not.
 */
export default function MarketingStopPage() {
  usePageMeta({
    title: "Stop marketing | Subveris",
    description: "Stop all Subveris marketing at once.",
    canonical: "https://subveris.com/marketing/stop",
  });
  const [token] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("token") ?? ""));
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    document.head.querySelector("meta[name='robots']")?.setAttribute("content", "noindex, nofollow");
    if (window.location.search) window.history.replaceState(null, "", "/marketing/stop");
  }, []);

  const stop = async () => {
    setState("sending");
    try {
      const response = await apiFetch("/api/marketing/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setState("error");
        setMessage(typeof data?.error === "string" ? data.error : "Stopping failed. Open Marketing > Team and press Stop everything.");
        return;
      }
      setState("done");
    } catch {
      setState("error");
      setMessage("Stopping failed. Check your connection and try again.");
    }
  };

  return (
    <main className="flex min-h-screen items-start justify-center bg-background px-4 pb-12 pt-16 sm:items-center sm:py-12">
      <Card className="w-full max-w-md">
        {state === "done" ? (
          <CardHeader>
            <CardTitle><h1 className="text-2xl font-semibold leading-tight">All marketing is stopped</h1></CardTitle>
            <CardDescription>Nothing is published or sent until you resume it under Marketing &gt; Team. Drafts and settings are kept.</CardDescription>
          </CardHeader>
        ) : !token ? (
          <CardHeader>
            <CardTitle><h1 className="text-2xl font-semibold leading-tight">This link is incomplete</h1></CardTitle>
            <CardDescription>Open the link straight from the daily Autopilot email, or sign in and press Stop everything under Marketing &gt; Team.</CardDescription>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle><h1 className="text-2xl font-semibold leading-tight">Stop all Subveris marketing?</h1></CardTitle>
              <CardDescription>No more posts, videos, newsletters or emails to creators until you resume. You can resume it any time under Marketing &gt; Team.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button variant="destructive" className="w-full" onClick={stop} disabled={state === "sending"}>
                {state === "sending" ? "Stopping…" : "Stop all marketing"}
              </Button>
              {state === "error" && <p role="alert" className="text-sm text-destructive">{message}</p>}
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}

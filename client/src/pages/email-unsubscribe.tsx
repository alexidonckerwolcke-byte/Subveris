import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { usePageMeta } from "@/lib/usePageMeta";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * The unsubscribe link in every Subveris marketing email (newsletter and outreach) opens this page.
 * No login needed: the signed token in the link says which address to stop.
 */
export default function EmailUnsubscribePage() {
  usePageMeta({
    title: "Unsubscribe | Subveris",
    description: "Stop marketing emails from Subveris.",
    canonical: "https://subveris.com/email/unsubscribe",
  });
  const [token] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("token") ?? ""));
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    document.head.querySelector("meta[name='robots']")?.setAttribute("content", "noindex, nofollow");
    // Keep the token out of the address bar and history once it is read.
    if (window.location.search) window.history.replaceState(null, "", "/email/unsubscribe");
  }, []);

  const unsubscribe = async () => {
    setState("sending");
    try {
      const response = await apiFetch("/api/marketing/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setState("error");
        setMessage(typeof data?.error === "string" ? data.error : "Unsubscribing failed. Reply to the email and we remove you by hand.");
        return;
      }
      setState("done");
    } catch {
      setState("error");
      setMessage("Unsubscribing failed. Check your connection and try again, or reply to the email.");
    }
  };

  return (
    <main className="flex min-h-screen items-start justify-center bg-background px-4 pb-12 pt-16 sm:items-center sm:py-12">
      <Card className="w-full max-w-md">
        {state === "done" ? (
          <CardHeader>
            <CardTitle><h1 className="text-2xl font-semibold leading-tight">You are unsubscribed</h1></CardTitle>
            <CardDescription>Subveris will not send you marketing email again. Emails about your own account, such as renewal reminders you turned on, are separate and keep their own settings.</CardDescription>
          </CardHeader>
        ) : !token ? (
          <CardHeader>
            <CardTitle><h1 className="text-2xl font-semibold leading-tight">This link is incomplete</h1></CardTitle>
            <CardDescription>Open the unsubscribe link straight from the email, or reply to the email with "unsubscribe" and we remove you by hand.</CardDescription>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle><h1 className="text-2xl font-semibold leading-tight">Stop marketing emails from Subveris?</h1></CardTitle>
              <CardDescription>You will get no more newsletters or messages from us at this address.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button className="w-full" onClick={unsubscribe} disabled={state === "sending"}>
                {state === "sending" ? "Unsubscribing…" : "Unsubscribe"}
              </Button>
              {state === "error" && <p role="alert" className="text-sm text-destructive">{message}</p>}
            </CardContent>
          </>
        )}
      </Card>
    </main>
  );
}

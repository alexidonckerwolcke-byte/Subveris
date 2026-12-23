import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";

const DISMISS_KEY = "subveris.tipsOptIn.dismissed";

function dismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Free users only: a clear, unticked choice to get product news and tips by email.
 * Nothing is turned on without the button; "No thanks" hides it for good on this device.
 */
export function TipsOptIn({ hasSubscriptions }: { hasSubscriptions: boolean }) {
  const { user, isPremium, planType } = useAuth();
  const queryClient = useQueryClient();
  const [hidden, setHidden] = useState(dismissed);
  const [done, setDone] = useState(false);
  const show = Boolean(user) && !isPremium && (planType ?? "free") === "free" && hasSubscriptions && !hidden;
  const prefs = useQuery<{ productNews?: boolean }>({
    queryKey: ["/api/account/notification-preferences", user?.id],
    queryFn: async () => (await apiRequest("GET", "/api/account/notification-preferences")).json(),
    enabled: show,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const turnOn = useMutation({
    mutationFn: async () => (await apiRequest("PATCH", "/api/account/notification-preferences", { productNews: true })).json(),
    onSuccess: () => {
      setDone(true);
      queryClient.invalidateQueries({ queryKey: ["/api/account/notification-preferences", user?.id] });
    },
  });
  const close = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Private mode: it is hidden for this visit only.
    }
    setHidden(true);
  };

  if (!show || !prefs.data || (prefs.data.productNews === true && !done)) return null;
  if (done) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 text-sm" data-testid="tips-opt-in" role="status">
        <span>Done. You get tips by email now and then; every email has an unsubscribe link, and you can turn it off in Settings.</span>
        <Button type="button" size="icon" variant="ghost" onClick={close} aria-label="Close"><X className="h-4 w-4" /></Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 text-sm" data-testid="tips-opt-in">
      <div className="flex min-w-0 items-start gap-3">
        <Mail className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span><strong>Tips to spend less on subscriptions?</strong> Now and then an email with tips and what is new in Subveris. Unsubscribe any time.</span>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={close}>No thanks</Button>
        <Button type="button" size="sm" onClick={() => turnOn.mutate()} disabled={turnOn.isPending}>{turnOn.isPending ? "Saving…" : "Send me tips"}</Button>
      </div>
      {turnOn.isError && <p className="w-full text-destructive">That did not save. Try again, or turn it on in Settings.</p>}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useSubscription } from "@/lib/subscription-context";
import { INTELLIGENCE_QUERY_KEY, type AlertPreferences } from "@/lib/intelligence";
import { FeatureIcon } from "./feature-ui";

type SmartAlertResponse = AlertPreferences & { emailNotifications: boolean };

const DEFAULTS: AlertPreferences = {
  priceIncreaseAlerts: true,
  usageDeclineAlerts: true,
  unusedAlerts: true,
  renewalReminders: true,
  savingsAlerts: true,
  monthlyReport: true,
  renewalReminderDays: 3,
  minimumAlertAmount: 1,
};

const TOGGLES: Array<{ key: keyof AlertPreferences; label: string; description: string }> = [
  { key: "priceIncreaseAlerts", label: "Price increases", description: "When one of your subscriptions gets more expensive." },
  { key: "unusedAlerts", label: "Unused subscriptions", description: "When you pay for something you have not used for 30 days." },
  { key: "usageDeclineAlerts", label: "Usage dropping", description: "When you use a subscription much less than before." },
  { key: "renewalReminders", label: "Renewal reminders", description: "Before a subscription renews and charges you." },
  { key: "savingsAlerts", label: "New savings", description: "When Subveris finds a new saving with high confidence." },
  { key: "monthlyReport", label: "Monthly report", description: "On the 1st: what you paid, used and saved last month." },
];

/**
 * Smart Alerts settings. Alerts are bundled into at most one email a day,
 * ordered by money at stake, and the same alert is never sent twice.
 */
export function SmartAlertsSettings() {
  const { tier } = useSubscription();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const paid = tier === "premium" || tier === "family";
  const query = useQuery<SmartAlertResponse>({
    queryKey: ["/api/account/smart-notifications"],
    queryFn: async () => (await apiRequest("GET", "/api/account/smart-notifications")).json(),
  });
  const [draft, setDraft] = useState<AlertPreferences>(DEFAULTS);

  useEffect(() => {
    if (query.data) {
      const { emailNotifications: _ignored, ...preferences } = query.data;
      setDraft({ ...DEFAULTS, ...preferences });
    }
  }, [query.data]);

  const save = useMutation({
    mutationFn: async (next: Partial<AlertPreferences>) => (await apiRequest("PATCH", "/api/account/smart-notifications", next)).json(),
    onSuccess: (data: AlertPreferences) => {
      queryClient.setQueryData(["/api/account/smart-notifications"], (current: SmartAlertResponse | undefined) => ({ ...(current ?? { emailNotifications: true }), ...data }));
      void queryClient.invalidateQueries({ queryKey: INTELLIGENCE_QUERY_KEY });
      toast({ title: "Smart Alerts saved" });
    },
    onError: (error) => {
      if (query.data) {
        const { emailNotifications: _ignored, ...preferences } = query.data;
        setDraft({ ...DEFAULTS, ...preferences });
      }
      toast({ title: "Could not save", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    },
  });

  const update = (patch: Partial<AlertPreferences>) => {
    setDraft((current) => ({ ...current, ...patch }));
    save.mutate(patch);
  };

  const disabled = query.isLoading || save.isPending || !paid;

  // Links to /settings#smart-alerts land on this card.
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#smart-alerts") {
      window.setTimeout(() => document.getElementById("smart-alerts")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    }
  }, []);

  return (
    <Card id="smart-alerts">
      <CardHeader>
        <div className="flex items-center gap-3">
          <FeatureIcon id="alerts" size="lg" />
          <div>
            <CardTitle className="text-lg">Smart Alerts</CardTitle>
            <CardDescription>Emails only when something needs your attention — never the same alert twice, at most one email a day.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!paid ? (
          <div className="flex flex-col gap-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100 sm:flex-row sm:items-center sm:justify-between">
            <p>Smart Alerts are part of Premium and Family.</p>
            <Button asChild size="sm" variant="outline"><Link href="/pricing">See Premium</Link></Button>
          </div>
        ) : null}
        {paid && query.data && query.data.emailNotifications === false ? (
          <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Email notifications are turned off below, so no Smart Alerts are sent. Turn on email notifications to receive them.</p>
        ) : null}
        {query.isError ? <p className="text-sm text-rose-600">Smart Alert settings could not be loaded.</p> : null}

        <div className="divide-y rounded-xl border">
          {TOGGLES.map((toggle) => (
            <div key={toggle.key} className="flex items-center justify-between gap-4 p-3">
              <Label htmlFor={`alert-${toggle.key}`} className="flex flex-col gap-0.5">
                <span className="font-medium">{toggle.label}</span>
                <span className="text-xs font-normal text-muted-foreground">{toggle.description}</span>
              </Label>
              <Switch
                id={`alert-${toggle.key}`}
                checked={Boolean(draft[toggle.key])}
                disabled={disabled}
                onCheckedChange={(checked) => update({ [toggle.key]: checked } as Partial<AlertPreferences>)}
              />
            </div>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="renewal-days">Renewal reminder</Label>
            <Select value={String(draft.renewalReminderDays)} disabled={disabled || !draft.renewalReminders} onValueChange={(value) => update({ renewalReminderDays: Number(value) })}>
              <SelectTrigger id="renewal-days"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[1, 3, 7, 14].map((days) => <SelectItem key={days} value={String(days)}>{days} day{days === 1 ? "" : "s"} before</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="minimum-amount">Only alert me about</Label>
            <Select value={String(draft.minimumAlertAmount)} disabled={disabled} onValueChange={(value) => update({ minimumAlertAmount: Number(value) })}>
              <SelectTrigger id="minimum-amount"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Any amount</SelectItem>
                <SelectItem value="1">Over $1 / month</SelectItem>
                <SelectItem value="5">Over $5 / month</SelectItem>
                <SelectItem value="10">Over $10 / month</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

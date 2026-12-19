import { Link } from "wouter";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useResearchStatus } from "@/lib/research";

/** Research pilot only: a reminder while this week's check-in is not complete. */
export function PilotReminder() {
  const { data } = useResearchStatus();
  if (!data?.participant || !data.weekStart) return null;
  const subscriptions = data.subscriptions || [];
  if (subscriptions.length === 0) return null;
  const answered = new Set((data.checkins || []).filter((row) => row.weekStart === data.weekStart).map((row) => row.subscriptionId));
  if (subscriptions.every((sub) => answered.has(sub.id))) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm dark:border-border dark:bg-muted/40" data-testid="pilot-reminder">
      <div className="flex items-center gap-3">
        <FlaskConical className="h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />
        <span><strong>Pilot check-in:</strong> tell us which subscriptions you used this week. It takes about a minute.</span>
      </div>
      <Button asChild size="sm"><Link href="/pilot">Do the check-in</Link></Button>
    </div>
  );
}

/** Settings entry for participants: their code and a way to the check-in and to leave. */
export function PilotSettingsCard() {
  const { data } = useResearchStatus();
  if (!data?.participant) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm" data-testid="pilot-settings">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted">
          <FlaskConical className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold">Research pilot</p>
          <p className="text-muted-foreground">You take part as {data.participantCode}. Check-ins, and leaving the pilot, are on the pilot page.</p>
        </div>
      </div>
      <Button asChild size="sm" variant="outline"><Link href="/pilot">Open pilot page</Link></Button>
    </div>
  );
}

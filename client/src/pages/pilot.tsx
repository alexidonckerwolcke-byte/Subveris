import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, FlaskConical, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  RESEARCH_CONSENT_VERSION,
  RESEARCH_DEVICES,
  type ResearchDevice,
  type ResearchStatus,
  useJoinPilot,
  useLeavePilot,
  useResearchStatus,
  useWeeklyCheckin,
} from "@/lib/research";

function errorText(error: unknown) {
  if (!(error instanceof Error)) return "Please try again.";
  // apiRequest errors look like "400: {"error":"..."}".
  const match = error.message.match(/"error"\s*:\s*"([^"]+)"/);
  return match ? match[1] : error.message;
}

function weekLabel(weekStart: string) {
  const start = new Date(`${weekStart}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const format = (date: Date) => date.toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
  return `${format(start)} – ${format(end)}`;
}

export default function PilotPage() {
  const status = useResearchStatus();
  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6 md:p-8">
        <header className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600/10 text-sky-700 dark:text-sky-300">
            <FlaskConical className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Subveris research pilot</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Help us measure how accurate Subveris is with real households. It takes about two minutes a week.
            </p>
          </div>
        </header>

        {status.isLoading ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">Loading…</CardContent></Card>
        ) : status.isError || !status.data ? (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
              <span>Could not load the pilot.</span>
              <Button size="sm" variant="outline" onClick={() => status.refetch()}>Try again</Button>
            </CardContent>
          </Card>
        ) : !status.data.available ? (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">The pilot is not open yet. Check back later.</CardContent></Card>
        ) : status.data.participant ? (
          <ParticipantView status={status.data} />
        ) : (
          <JoinView withdrawn={Boolean(status.data.withdrawn)} />
        )}
      </div>
    </div>
  );
}

function JoinView({ withdrawn }: { withdrawn: boolean }) {
  const join = useJoinPilot();
  const { toast } = useToast();
  const [agreed, setAgreed] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{withdrawn ? "Join the pilot again" : "What taking part means"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm leading-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h2 className="font-semibold">What we record</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>For each email suggestion you approve or dismiss: the service name and the amount, currency, billing period and renewal date Subveris detected.</li>
              <li>Your answers to "Is this advice right?" on savings suggestions.</li>
              <li>A weekly check-in: which subscriptions you used, and on which devices.</li>
            </ul>
          </div>
          <div>
            <h2 className="font-semibold">What we never record</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>The text, sender or subject of your emails.</li>
              <li>Your browsing history.</li>
              <li>Your name or email address in research files: you get a code such as P-1A2B3C4D.</li>
            </ul>
          </div>
        </div>
        <p className="text-muted-foreground">
          Researchers also look at the usage and subscription data Subveris already keeps for your account, under your code.
          You can leave at any time, and choose to delete everything recorded for the pilot. Pilot data is kept for at most
          24 months after the pilot ends.
        </p>
        <label className="flex items-start gap-3 rounded-xl border p-3">
          <Checkbox checked={agreed} onCheckedChange={(value) => setAgreed(value === true)} aria-label="I agree to take part" className="mt-1" />
          <span>I have read this, I am 18 or older, and I agree to take part in the Subveris research pilot.</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={!agreed || join.isPending}
            onClick={() => join.mutate({ consent: true, consentVersion: RESEARCH_CONSENT_VERSION }, {
              onSuccess: (data: any) => toast({ title: "You joined the pilot", description: `Your participant code is ${data?.participantCode ?? "ready"}.` }),
              onError: (error) => toast({ title: "Could not join", description: errorText(error), variant: "destructive" }),
            })}
          >
            {join.isPending ? "Joining…" : "Join the pilot"}
          </Button>
          <span className="text-xs text-muted-foreground">Consent version {RESEARCH_CONSENT_VERSION}</span>
        </div>
      </CardContent>
    </Card>
  );
}

type Answer = { used: boolean | null; devices: ResearchDevice[] };

function ParticipantView({ status }: { status: ResearchStatus }) {
  const weeks = [status.weekStart, status.previousWeekStart].filter(Boolean) as string[];
  const doneWeeks = useMemo(() => new Set((status.checkins || []).map((row) => row.weekStart)), [status.checkins]);
  const firstOpen = weeks.find((week) => !doneWeeks.has(week)) ?? weeks[0];
  const [week, setWeek] = useState(firstOpen);
  useEffect(() => { if (week && !weeks.includes(week)) setWeek(firstOpen); }, [firstOpen, week, weeks]);

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">You take part as {status.participantCode}</p>
              <p className="text-sm text-muted-foreground">Research files only show this code.</p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm"><Link href="/savings-engine">Answer advice questions</Link></Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="space-y-3">
          <CardTitle className="text-lg">Weekly check-in</CardTitle>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Week">
            {weeks.map((option, index) => (
              <Button key={option} size="sm" variant={option === week ? "default" : "outline"} onClick={() => setWeek(option)}>
                {index === 0 ? "This week" : "Last week"} · {weekLabel(option)}
                {doneWeeks.has(option) ? <CheckCircle2 className="ml-1.5 h-3.5 w-3.5" aria-label="done" /> : null}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {week ? <CheckinForm key={week} week={week} status={status} /> : null}
        </CardContent>
      </Card>

      <LeaveCard />
    </div>
  );
}

function CheckinForm({ week, status }: { week: string; status: ResearchStatus }) {
  const checkin = useWeeklyCheckin();
  const { toast } = useToast();
  const subscriptions = status.subscriptions || [];
  const saved = useMemo(() => {
    const map: Record<string, Answer> = {};
    for (const row of status.checkins || []) {
      if (row.weekStart === week) map[row.subscriptionId] = { used: row.used, devices: row.devices };
    }
    return map;
  }, [status.checkins, week]);
  const [answers, setAnswers] = useState<Record<string, Answer>>(saved);

  if (subscriptions.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        You have no active subscriptions yet. <Link href="/subscriptions" className="font-medium text-primary underline">Add your subscriptions</Link> first.
      </p>
    );
  }

  const set = (id: string, patch: Partial<Answer>) =>
    setAnswers((current) => {
      const base: Answer = current[id] ?? { used: null, devices: [] };
      const next: Answer = { ...base, ...patch };
      if (next.used === false) next.devices = [];
      return { ...current, [id]: next };
    });
  const missing = subscriptions.filter((sub) => {
    const answer = answers[sub.id];
    return !answer || answer.used === null || (answer.used && answer.devices.length === 0);
  });
  const alreadySaved = subscriptions.every((sub) => saved[sub.id]);

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (missing.length) return;
        checkin.mutate({
          weekStart: week,
          items: subscriptions.map((sub) => ({ subscriptionId: sub.id, used: answers[sub.id].used === true, devices: answers[sub.id].devices })),
        }, {
          onSuccess: () => toast({ title: "Check-in saved", description: "Thank you. See you next week." }),
          onError: (error) => toast({ title: "Could not save", description: errorText(error), variant: "destructive" }),
        });
      }}
    >
      <p className="text-sm text-muted-foreground">For each subscription: did anyone in your household use it this week, and on which devices?</p>
      <ul className="divide-y rounded-xl border">
        {subscriptions.map((sub) => {
          const answer = answers[sub.id];
          return (
            <li key={sub.id} className="space-y-3 p-3 sm:p-4" data-testid={`checkin-${sub.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{sub.name}</span>
                <div className="flex gap-2" role="group" aria-label={`Did you use ${sub.name}?`}>
                  <Button type="button" size="sm" variant={answer?.used === true ? "default" : "outline"} aria-pressed={answer?.used === true} onClick={() => set(sub.id, { used: true })}>Used</Button>
                  <Button type="button" size="sm" variant={answer?.used === false ? "default" : "outline"} aria-pressed={answer?.used === false} onClick={() => set(sub.id, { used: false })}>Not used</Button>
                </div>
              </div>
              {answer?.used ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label={`Devices for ${sub.name}`}>
                  {RESEARCH_DEVICES.map((device) => {
                    const on = answer.devices.includes(device.id);
                    return (
                      <button
                        key={device.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set(sub.id, { devices: on ? answer.devices.filter((d) => d !== device.id) : [...answer.devices, device.id] })}
                        className={cn(
                          "min-h-[36px] rounded-full border px-3 text-sm transition",
                          on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                        )}
                      >
                        {device.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={missing.length > 0 || checkin.isPending}>
          {checkin.isPending ? "Saving…" : alreadySaved ? "Update check-in" : "Save check-in"}
        </Button>
        {missing.length > 0 ? (
          <span className="text-sm text-muted-foreground">{missing.length} left to answer</span>
        ) : alreadySaved ? (
          <span className="text-sm text-emerald-700 dark:text-emerald-300">Saved for this week</span>
        ) : null}
      </div>
    </form>
  );
}

function LeaveCard() {
  const leave = useLeavePilot();
  const { toast } = useToast();
  const run = (deleteData: boolean) => leave.mutate({ deleteData }, {
    onSuccess: () => toast({
      title: "You left the pilot",
      description: deleteData ? "Everything recorded for the pilot is deleted." : "Nothing new is recorded. Your earlier answers are kept.",
    }),
    onError: (error) => toast({ title: "Could not leave", description: errorText(error), variant: "destructive" }),
  });
  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Leave the pilot</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">You can leave at any time. Subveris keeps working as before.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={leave.isPending} onClick={() => run(false)}>Leave and keep my answers</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="text-destructive" disabled={leave.isPending}>Leave and delete my pilot data</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete your pilot data?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your check-ins, advice answers and review log are deleted for good. Your subscriptions and usage in Subveris stay.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => run(true)}>Delete and leave</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}

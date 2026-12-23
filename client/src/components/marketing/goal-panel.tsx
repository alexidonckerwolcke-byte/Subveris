import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ExternalLink, Mail, Search, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiRequest } from "@/lib/queryClient";

type Bottleneck = "reach" | "signup" | "activation" | "conversion" | "unknown";

export type GoalData = {
  goal: { on: boolean; target: number; startedAt: string | null; reachedAt: string | null; history: Array<{ day: string; paying: number }> };
  progress: { on: boolean; target: number; paying: number | null; trialing: number | null; left: number | null; gained: number | null; last28: number | null; perWeek: number | null; weeksLeft: number | null; reached: boolean; summary: string };
  funnel: { visits: number | null; signups: number | null; started: number | null; atLimit: number | null; paid: number | null };
  diagnosis: { bottleneck: Bottleneck; finding: string; focus: string };
  research: { facts: Array<{ claim: string; source: string; url: string; year: number | null; foundAt: string }>; lastAt: string | null; lastNote: string | null; available: boolean; due: boolean };
  conversion: { approved: boolean; approvedAt: string | null; optIns: number | null; sent: number | null; eligible: number | null; setupMissing: string[]; migration: boolean; preview: { subject: string; text: string } };
  measurable: { paying: boolean; signups: boolean };
  accounts?: { list: Array<{ userId: string; email: string | null; plan: string; status: string; excluded: boolean }>; total: number; excluded: number } | null;
  note?: string;
  autopilotOn?: boolean;
};

const STEPS: Array<{ key: keyof GoalData["funnel"]; label: string; hint: string; bottleneck: Bottleneck | null }> = [
  { key: "visits", label: "Visits", hint: "from the team's links", bottleneck: "reach" },
  { key: "signups", label: "Sign-ups", hint: "new accounts", bottleneck: "signup" },
  { key: "started", label: "Started", hint: "added a subscription", bottleneck: "activation" },
  { key: "atLimit", label: "At the free limit", hint: "3 or more tracked", bottleneck: null },
  { key: "paid", label: "Paying", hint: "of those sign-ups", bottleneck: "conversion" },
];

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message.replace(/^\d{3}: /, "") : fallback;
}

function day(value: string | null | undefined) {
  if (!value) return "never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "never" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

export function GoalPanel({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const queryClient = useQueryClient();
  const key = ["/api/marketing/goal", userId];
  const goal = useQuery<GoalData>({
    queryKey: key,
    queryFn: async () => (await apiRequest("GET", "/api/marketing/goal")).json(),
    retry: false,
  });
  const [target, setTarget] = useState("");
  const [showEmail, setShowEmail] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  useEffect(() => {
    if (goal.data) setTarget(String(goal.data.goal.target));
  }, [goal.data?.goal.target]);
  const apply = (data: GoalData) => {
    queryClient.setQueryData(key, data);
    queryClient.invalidateQueries({ queryKey: ["/api/marketing/team", userId] });
    refreshAll();
  };
  const save = useMutation({
    mutationFn: async (body: { on?: boolean; target?: number }) => (await apiRequest("POST", "/api/marketing/goal", body)).json(),
    onSuccess: (data: GoalData, body) => {
      apply(data);
      if (body.on === true) say(data.autopilotOn ? "Goal mode is on, and the Autopilot is now on too. Every agent works towards the goal from the next run." : "Goal mode is on. Every agent works towards the goal from the next run.");
      else if (body.on === false) say("Goal mode is off. The team goes back to its normal plan.");
      else say(`The goal is now ${data.goal.target} paying customers.`);
    },
    onError: (error) => say(errorText(error, "The goal was not saved."), "error"),
  });
  const approve = useMutation({
    mutationFn: async (value: boolean) => (await apiRequest("POST", "/api/marketing/goal/conversion", { approve: value })).json(),
    onSuccess: (data: GoalData, value) => {
      apply(data);
      say(value ? "Approved. Free users who asked for tips get this email once, from the next run." : "Stopped. Nobody gets the Premium email until you approve it again.");
    },
    onError: (error) => say(errorText(error, "The change was not saved."), "error"),
  });
  const exclude = useMutation({
    mutationFn: async (input: { userId: string; excluded: boolean; email: string | null }) => (await apiRequest("POST", "/api/marketing/goal/exclude", { userId: input.userId, excluded: input.excluded })).json(),
    onSuccess: (data: GoalData, input) => {
      apply(data);
      say(input.excluded ? `${input.email ?? "The account"} is now a test account: not counted and never emailed.` : `${input.email ?? "The account"} counts again.`);
    },
    onError: (error) => say(errorText(error, "The change was not saved."), "error"),
  });
  const research = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/goal/research", {})).json(),
    onSuccess: (data: GoalData) => {
      apply(data);
      say(data.note ?? "Research done.");
    },
    onError: (error) => say(errorText(error, "The research did not run."), "error"),
  });

  if (goal.isLoading) return <Card><CardContent className="py-6 text-sm text-muted-foreground">Loading the goal…</CardContent></Card>;
  if (goal.isError || !goal.data) {
    return (
      <Card>
        <CardHeader><CardTitle>The goal did not load</CardTitle><CardDescription>{errorText(goal.error, "The marketing API did not answer. Deploy the latest API version.")}</CardDescription></CardHeader>
        <CardContent><Button variant="outline" onClick={() => goal.refetch()}>Try again</Button></CardContent>
      </Card>
    );
  }

  const data = goal.data;
  const { progress, funnel, diagnosis, conversion } = data;
  const percent = progress.paying !== null ? Math.min(100, Math.round((progress.paying / Math.max(1, progress.target)) * 100)) : 0;
  const targetNumber = Number(target);
  const targetChanged = target.trim() !== "" && Number.isInteger(targetNumber) && targetNumber !== data.goal.target;

  return (
    <Card data-testid="goal-panel">
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between sm:space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-xl"><Target className="h-5 w-5" aria-hidden="true" />Goal: {data.goal.target} paying customers</CardTitle>
          <CardDescription>
            In goal mode every agent works towards paying customers: the head of marketing plans for the weakest step below, the writers build trust first with researched facts, and free users who asked for tips get one email about Premium. You only approve.
          </CardDescription>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label htmlFor="goal-on" className="whitespace-nowrap text-sm font-medium">Goal mode</label>
          <Switch id="goal-on" checked={data.goal.on} disabled={save.isPending} onCheckedChange={(checked) => save.mutate({ on: checked })} />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-3xl font-semibold tabular-nums" data-testid="goal-count">
              {progress.paying ?? "–"}<span className="text-base font-normal text-muted-foreground"> / {progress.target} paying</span>
            </p>
            {progress.trialing ? <p className="text-sm text-muted-foreground">{progress.trialing} on a trial (not counted yet)</p> : null}
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Paying customers towards the goal" aria-valuemin={0} aria-valuemax={progress.target} aria-valuenow={progress.paying ?? 0}>
            <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${percent}%` }} />
          </div>
          <p className="text-sm">{progress.summary}</p>
          {!data.measurable.paying && <p className="text-sm text-amber-700 dark:text-amber-400">Paying customers could not be read from the database, so nothing is counted or guessed.</p>}
        </div>

        {data.accounts && (
          <section aria-labelledby="goal-accounts" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="goal-accounts" className="text-sm font-semibold">Accounts on Premium or Family</h3>
              <Button variant="outline" size="sm" onClick={() => setShowAccounts((value) => !value)} aria-expanded={showAccounts}>
                {showAccounts ? "Hide accounts" : `Check the ${data.accounts.total} ${data.accounts.total === 1 ? "account" : "accounts"}`}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Mark your own test accounts: they are left out of the count, the funnel and what the team learns, and never get marketing email.
              {data.accounts.excluded ? ` ${data.accounts.excluded} marked as test ${data.accounts.excluded === 1 ? "account" : "accounts"}.` : ""}
              {" "}Changing the list starts the pace again, because earlier daily counts included those accounts.
            </p>
            {showAccounts && (
              data.accounts.list.length ? (
                <ul className="divide-y rounded-md border" data-testid="goal-accounts">
                  {data.accounts.list.map((account) => (
                    <li key={account.userId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className={`truncate ${account.excluded ? "text-muted-foreground line-through" : ""}`}>{account.email ?? "Email not available"}</p>
                        <p className="text-xs text-muted-foreground">{account.plan === "family" ? "Family" : "Premium"} · {account.status === "trialing" ? "trial" : "active"}</p>
                      </div>
                      <label className="flex shrink-0 items-center gap-2 text-xs">
                        <span>Test account</span>
                        <Switch
                          checked={account.excluded}
                          disabled={exclude.isPending}
                          aria-label={`Test account: ${account.email ?? account.userId}`}
                          onCheckedChange={(checked) => exclude.mutate({ userId: account.userId, excluded: checked, email: account.email })}
                        />
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-md border p-3 text-sm text-muted-foreground">No accounts on Premium or Family yet (your admin account is never counted).</p>
              )
            )}
          </section>
        )}

        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor="goal-target" className="text-sm font-medium">Goal (paying customers)</label>
            <Input id="goal-target" className="w-32" inputMode="numeric" value={target} onChange={(event) => setTarget(event.target.value.replace(/[^0-9]/g, ""))} />
          </div>
          <Button variant="outline" disabled={!targetChanged || save.isPending} onClick={() => save.mutate({ target: targetNumber })}>Save goal</Button>
        </div>

        <section aria-labelledby="goal-funnel" className="space-y-2">
          <h3 id="goal-funnel" className="text-sm font-semibold">The last 28 days</h3>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {STEPS.map((step) => {
              const weak = step.bottleneck !== null && step.bottleneck === diagnosis.bottleneck;
              const value = funnel[step.key];
              return (
                <li key={step.key} className={`rounded-md border p-3 ${weak ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950" : ""}`}>
                  <p className="text-xs text-muted-foreground">{step.label}</p>
                  <p className="text-xl font-semibold tabular-nums">{value ?? "–"}</p>
                  <p className="text-xs text-muted-foreground">{value === null ? "not measured" : step.hint}</p>
                </li>
              );
            })}
          </ol>
          <div className="rounded-md border p-3 text-sm">
            <p className="font-medium">{diagnosis.bottleneck === "unknown" ? "Not enough data yet" : "Weakest step"}</p>
            <p>{diagnosis.finding}</p>
            <p className="mt-1 text-muted-foreground">What the team does: {diagnosis.focus}</p>
          </div>
        </section>

        <section aria-labelledby="goal-research" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="goal-research" className="text-sm font-semibold">Researched facts the writers may quote</h3>
            <Button variant="outline" size="sm" disabled={!data.research.available || research.isPending} onClick={() => research.mutate()}>
              <Search className="mr-2 h-4 w-4" />{research.isPending ? "Researching…" : "Research now"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Found with Google Search once a week (last: {day(data.research.lastAt)}). A fact is kept only when its source was a Google result and the number is on that page. Posts may quote only these, with the source named.
            {!data.research.available && " Set the GEMINI_API_KEY secret to turn this on."}
          </p>
          {data.research.lastNote && <p className="text-sm">{data.research.lastNote}</p>}
          {data.research.facts.length ? (
            <ul className="divide-y rounded-md border">
              {data.research.facts.slice(0, 12).map((fact) => (
                <li key={`${fact.claim}-${fact.url}`} className="px-3 py-2 text-sm">
                  <p>{fact.claim}</p>
                  <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline" href={fact.url} target="_blank" rel="noreferrer">
                    {fact.source}{fact.year ? `, ${fact.year}` : ""}<ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-md border p-3 text-sm text-muted-foreground">No facts yet. Until there are, posts use no statistics at all.</p>
          )}
        </section>

        <section aria-labelledby="goal-email" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="goal-email" className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" aria-hidden="true" />Premium email to free users</h3>
            {conversion.approved
              ? <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"><CheckCircle2 className="mr-1 h-3 w-3" />Approved {day(conversion.approvedAt)}</Badge>
              : <Badge variant="outline">Waits for your approval</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            Goes once to free users who turned on "Product news and tips", have had their account for 3 days and track a subscription. Never to paying customers, never twice, always with an unsubscribe link.
            {" "}Asked for tips: {conversion.optIns ?? "–"}. Sent: {conversion.sent ?? "–"}. Due now: {conversion.eligible ?? "–"}.
          </p>
          {conversion.migration && <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Run the migration 20261223_000000_marketing_goal.sql in the Supabase SQL editor first.</p>}
          {conversion.setupMissing.length > 0 && <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Email is not set up: add {conversion.setupMissing.join(", ")} in Supabase.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowEmail((value) => !value)} aria-expanded={showEmail}>{showEmail ? "Hide the email" : "Read the email"}</Button>
            {conversion.approved
              ? <Button variant="outline" size="sm" disabled={approve.isPending} onClick={() => approve.mutate(false)}>Stop this email</Button>
              : <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate(true)}>Approve this email</Button>}
          </div>
          {showEmail && (
            <div className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="goal-email-preview">
              <p className="font-medium">Subject: {conversion.preview.subject}</p>
              <pre className="mt-2 whitespace-pre-wrap font-sans">{conversion.preview.text}</pre>
              <p className="mt-2 text-xs text-muted-foreground">Example with 4 subscriptions at €38.96 a month; each person sees their own numbers. The unsubscribe footer is added when it is sent.</p>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

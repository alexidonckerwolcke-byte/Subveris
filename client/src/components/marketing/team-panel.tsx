import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, CircleDashed, CirclePause, Play, RotateCw, ShieldAlert, XCircle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { apiRequest } from "@/lib/queryClient";
import { StrategyPanel, type StrategyData } from "./strategy-panel";
import { GoalPanel } from "./goal-panel";

type MemberState = "done" | "tried" | "due" | "waiting" | "blocked" | "off" | "problem";

type Member = {
  id: string;
  title: string;
  what: string;
  kinds?: string[];
  when: string;
  state: MemberState;
  status: string;
  last: { note: string; at: string } | null;
  fix: string[];
  results: { created: number; published: number; visits: number; signups: number; emails: number };
};

type TeamData = {
  strategy?: StrategyData;
  fullAuto: boolean;
  checkCreatorEmails: boolean;
  enabled: boolean;
  hold: boolean;
  canGoBack: boolean;
  team: Member[];
  readiness: Array<{ label: string; ok: boolean; fix: string; required: boolean }>;
  learning: {
    posts: number;
    measured: number;
    topics: Array<{ topic: string; posts: number; visits: number; signups: number; lastUsedAt: string; channels: string[] }>;
    notes: string | null;
  };
  safety: { stops: Array<{ key: string; reason: string; at: string }>; alwaysWithYou: string[] };
  activity: Array<{ at: string; member: string; status: string; note: string }>;
  lastRun: { at: string; status: string; error: string | null } | null;
  schedule: string;
};

const STATE_STYLE: Record<MemberState, { label: string; tone: string }> = {
  done: { label: "Done today", tone: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300" },
  tried: { label: "Ran today, nothing published", tone: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300" },
  due: { label: "Due on the next run", tone: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300" },
  waiting: { label: "Not due today", tone: "border-border bg-muted text-muted-foreground" },
  blocked: { label: "Needs a setup step", tone: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300" },
  off: { label: "Off", tone: "border-border bg-muted text-muted-foreground" },
  problem: { label: "Problem", tone: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300" },
};

const ACTIVITY_STYLE: Record<string, string> = {
  done: "text-emerald-700 dark:text-emerald-400",
  waiting: "text-muted-foreground",
  failed: "text-red-700 dark:text-red-400",
  stopped: "text-amber-700 dark:text-amber-400",
};

function when(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

type RunResult =
  | { kind: "skipped"; reason: string }
  | { kind: "error"; reason: string }
  | { kind: "done"; tasks: Array<{ kind: string; status: string; note: string }>; skipped: Array<{ kind: string; reason: string }>; fullAuto: boolean };

const RUN_STATUS: Record<string, { label: string; tone: string }> = {
  done: { label: "Done", tone: "text-emerald-700 dark:text-emerald-400" },
  waiting: { label: "Waiting", tone: "text-sky-700 dark:text-sky-400" },
  failed: { label: "Failed", tone: "text-red-700 dark:text-red-400" },
  skipped: { label: "Skipped", tone: "text-muted-foreground" },
};

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function topicLabel(topic: { posts: number; visits: number; signups: number }) {
  if (topic.signups > 0 || topic.visits >= 5) return { text: "Works: comes back", tone: "text-emerald-700 dark:text-emerald-400" };
  if (topic.posts >= 3 && topic.visits === 0) return { text: "Rested: no visits", tone: "text-muted-foreground" };
  return { text: "Still testing", tone: "text-muted-foreground" };
}

export function TeamPanel({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const queryClient = useQueryClient();
  const [confirmOn, setConfirmOn] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const team = useQuery<TeamData>({
    queryKey: ["/api/marketing/team", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/team")).json(),
    retry: false,
  });
  const update = (data: TeamData) => {
    queryClient.setQueryData(["/api/marketing/team", userId], data);
    refreshAll();
  };
  const fullAuto = useMutation({
    mutationFn: async (on: boolean) => (await apiRequest("POST", "/api/marketing/team/full-auto", { on })).json(),
    onSuccess: (data: TeamData, on) => {
      update(data);
      say(on ? "Everything now runs by itself. You get one email a day with what the team did." : "Back to your earlier settings.");
    },
    onError: (error) => say(errorText(error, "The change was not saved."), "error"),
  });
  const checkEmails = useMutation({
    mutationFn: async (on: boolean) => (await apiRequest("POST", "/api/marketing/team/check-creator-emails", { on })).json(),
    onSuccess: (data: TeamData, on) => {
      update(data);
      say(on ? "Emails to creators now wait for your OK. You get each one by email with a Send button." : "Emails to creators go out by themselves when Autopilot sends them.");
    },
    onError: (error) => say(errorText(error, "The change was not saved."), "error"),
  });
  const hold = useMutation({
    mutationFn: async (value: boolean) => (await apiRequest("POST", "/api/marketing/autopilot/hold", { hold: value })).json(),
    onSuccess: (_data, value) => {
      team.refetch();
      refreshAll();
      say(value ? "Everything is stopped. Nothing is published or sent until you resume." : "Resumed. The team continues on the next run.");
    },
    onError: (error) => say(errorText(error, "The change was not saved."), "error"),
  });
  const runNow = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/autopilot/run", {})).json(),
    onMutate: () => setRunResult(null),
    onSuccess: (data: any) => {
      team.refetch();
      refreshAll();
      if (data?.status === "skipped") setRunResult({ kind: "skipped", reason: String(data.reason ?? "Nothing ran.") });
      else setRunResult({ kind: "done", tasks: Array.isArray(data?.tasks) ? data.tasks : [], skipped: Array.isArray(data?.skipped) ? data.skipped : [], fullAuto: Boolean(team.data?.fullAuto) });
    },
    onError: (error) => setRunResult({ kind: "error", reason: errorText(error, "The run failed.").replace(/^\d{3}: /, "") }),
  });

  if (team.isLoading) return <Card><CardContent className="py-8 text-sm text-muted-foreground">Loading the team…</CardContent></Card>;
  if (team.isError || !team.data) {
    return (
      <Card>
        <CardHeader><CardTitle>The team overview did not load</CardTitle><CardDescription>{errorText(team.error, "The marketing API did not answer.")}</CardDescription></CardHeader>
        <CardContent><Button variant="outline" onClick={() => team.refetch()}><RotateCw className="mr-2 h-4 w-4" />Try again</Button></CardContent>
      </Card>
    );
  }

  const data = team.data;
  const missingRequired = data.readiness.filter((item) => item.required && !item.ok);
  const running = data.enabled && !data.hold;
  const headline = data.hold
    ? { icon: CirclePause, text: "Stopped: nothing is published or sent", tone: "text-amber-700 dark:text-amber-400" }
    : !data.enabled
      ? { icon: CircleDashed, text: "Off: the team does nothing on its own", tone: "text-muted-foreground" }
      : data.fullAuto
        ? missingRequired.length
          ? { icon: AlertTriangle, text: "Runs by itself, but a setup step is missing", tone: "text-amber-700 dark:text-amber-400" }
          : { icon: CheckCircle2, text: "Runs by itself", tone: "text-emerald-700 dark:text-emerald-400" }
        : { icon: CircleDashed, text: "On: agents set to Approval ask you before anything goes out", tone: "text-foreground" };
  const Headline = headline.icon;

  return (
    <div className="space-y-5">
      <GoalPanel userId={userId} say={say} refreshAll={refreshAll} />
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between sm:space-y-0">
          <div className="space-y-1.5">
            <CardTitle className="text-xl">Your marketing team</CardTitle>
            <p className={`flex items-center gap-2 text-sm font-medium ${headline.tone}`}><Headline className="h-4 w-4 shrink-0" aria-hidden="true" />{headline.text}</p>
            <CardDescription>
              The team works {data.schedule}. Last run: {data.lastRun ? `${when(data.lastRun.at)} (${data.lastRun.status})` : "none yet"}. You get one email a day with what it did, with a link to stop everything.
            </CardDescription>
            {data.lastRun?.error && (data.lastRun.status === "cut off" || data.lastRun.status === "failed") ? (
              <p className="text-sm text-amber-700 dark:text-amber-400" data-testid="last-run-problem">{data.lastRun.error}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => runNow.mutate()} disabled={!running || runNow.isPending}>
              <Play className="mr-2 h-4 w-4" />{runNow.isPending ? "Running…" : "Run today's work now"}
            </Button>
            {data.hold ? (
              <Button size="sm" onClick={() => hold.mutate(false)} disabled={hold.isPending}>Resume</Button>
            ) : (
              <Button variant="destructive" size="sm" onClick={() => hold.mutate(true)} disabled={hold.isPending}>Stop everything</Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div aria-live="polite">
            {runNow.isPending ? (
              <p className="rounded-md border p-4 text-sm text-muted-foreground" data-testid="run-result">The team is working. This takes up to a few minutes…</p>
            ) : runResult ? (
              <RunResultBox result={runResult} members={data.team} onClose={() => setRunResult(null)} />
            ) : null}
          </div>
          <div className="flex items-start justify-between gap-4 rounded-md border p-4">
            <div className="space-y-1">
              <label htmlFor="full-auto" className="text-sm font-medium">Run everything by itself</label>
              <p className="text-sm text-muted-foreground">
                Posts, videos, guides, the newsletter and answers to creators go out without your approval, within the daily limits. Safety stops turn things off if people complain. Turn it off to go back to your earlier settings.
              </p>
            </div>
            <Switch
              id="full-auto"
              checked={data.fullAuto}
              disabled={fullAuto.isPending}
              onCheckedChange={(checked) => (checked ? setConfirmOn(true) : fullAuto.mutate(false))}
            />
          </div>

          <div className="flex items-start justify-between gap-4 rounded-md border p-4">
            <div className="space-y-1">
              <label htmlFor="check-creator-emails" className="text-sm font-medium">Let me check emails to creators first</label>
              <p className="text-sm text-muted-foreground">
                First emails and follow-ups to creators wait for your OK, even when everything else runs by itself. Each morning you get one email with the creator, their address and the exact text, and a Send and a Don't send button. They also wait under Approvals.
              </p>
            </div>
            <Switch
              id="check-creator-emails"
              checked={data.checkCreatorEmails}
              disabled={checkEmails.isPending}
              onCheckedChange={(checked) => checkEmails.mutate(checked)}
            />
          </div>

          <div>
            <h2 className="mb-2 text-sm font-semibold">Before you leave it alone</h2>
            <ul className="divide-y rounded-md border">
              {data.readiness.map((item) => (
                <li key={item.label} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                  {item.ok
                    ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Ready" />
                    : item.required
                      ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-label="Missing" />
                      : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Optional, missing" />}
                  <div className="min-w-0">
                    <p className="font-medium">{item.label}{!item.required && <span className="font-normal text-muted-foreground"> (optional)</span>}</p>
                    {!item.ok && <p className="text-muted-foreground">{item.fix}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>

      {data.strategy && <StrategyPanel strategy={data.strategy} onUpdated={(next) => update(next)} />}

      <section aria-labelledby="team-members" className="space-y-3">
        <h2 id="team-members" className="text-lg font-semibold">Who does what</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {data.team.map((member) => {
            const style = STATE_STYLE[member.state];
            const r = member.results;
            const hasResults = r.published + r.visits + r.signups + r.emails > 0;
            return (
              <Card key={member.id} data-testid={`team-member-${member.id}`}>
                <CardHeader className="space-y-2 pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle className="text-base">{member.title}</CardTitle>
                    <Badge variant="outline" className={`shrink-0 ${style.tone}`}>{style.label}</Badge>
                  </div>
                  <CardDescription>{member.what}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p><span className="text-muted-foreground">When: </span>{member.when}</p>
                  <p><span className="text-muted-foreground">Now: </span>{member.status}</p>
                  <p><span className="text-muted-foreground">Last: </span>{member.last ? `${member.last.note} (${when(member.last.at)})` : "Nothing yet."}</p>
                  {hasResults && (
                    <p className="text-muted-foreground">
                      Last 30 days: {[
                        r.published ? `${r.published} published` : null,
                        r.emails ? `${r.emails} emails` : null,
                        `${r.visits} visits`,
                        `${r.signups} sign-ups`,
                      ].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {member.fix.length > 0 && (
                    <ul className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                      {member.fix.map((item) => <li key={item}>To fix: {item}</li>)}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">What the team learned</CardTitle>
          <CardDescription>
            Only measured results count: visits and sign-ups that came through the links in each post. Topics that work come back about once every three posts; topics with no visits after three posts are rested; the rest is new topics and what people search for.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.learning.topics.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to learn from yet. After the first posts bring visits, the team starts choosing topics from the results.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Topic</th>
                    <th className="py-2 pr-3 text-right font-medium">Posts</th>
                    <th className="py-2 pr-3 text-right font-medium">Visits</th>
                    <th className="py-2 pr-3 text-right font-medium">Sign-ups</th>
                    <th className="py-2 font-medium">What happens</th>
                  </tr>
                </thead>
                <tbody>
                  {data.learning.topics.map((topic) => {
                    const label = topicLabel(topic);
                    return (
                      <tr key={topic.topic} className="border-b last:border-0">
                        <td className="py-2 pr-3">{topic.topic}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{topic.posts}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{topic.visits}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{topic.signups}</td>
                        <td className={`py-2 ${label.tone}`}>{label.text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">{data.learning.posts} posts in the last 120 days, {data.learning.measured} with measured visits or sign-ups.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><ShieldAlert className="h-5 w-5" aria-hidden="true" />Safety stops</CardTitle>
            <CardDescription>Checked before every run. A stop turns off only what tripped; you turn it back on in the Autopilot tab.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>Emails to creators stop after one spam complaint, or three bounces in a week.</li>
              <li>The newsletter stops after two spam complaints, or when unsubscribes after it are well above normal.</li>
              <li>Every email has an unsubscribe link; people who unsubscribed or bounced are never emailed again.</li>
            </ul>
            {data.safety.stops.length > 0 ? (
              <ul className="space-y-2">
                {data.safety.stops.map((stop) => (
                  <li key={`${stop.key}-${stop.at}`} className="rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                    {when(stop.at)}: {stop.reason}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No safety stop so far.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">What always stays with you</CardTitle>
            <CardDescription>Platform rules, or kept for you on purpose.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {data.safety.alwaysWithYou.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Recent activity</CardTitle>
          <CardDescription>What the team did on the last runs.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing yet. The first run is {data.schedule}, or press Run today's work now.</p>
          ) : (
            <ul className="divide-y text-sm">
              {data.activity.map((item, index) => (
                <li key={`${item.at}-${index}`} className="grid gap-1 py-2 sm:grid-cols-[10rem_12rem_1fr]">
                  <span className="text-muted-foreground">{when(item.at)}</span>
                  <span className="font-medium">{item.member}</span>
                  <span className={ACTIVITY_STYLE[item.status] ?? ""}>{item.note}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmOn} onOpenChange={setConfirmOn}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Let the team run everything by itself?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>From the next run, without asking you:</p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>posts and videos are published on the connected accounts;</li>
                  <li>new cancellation guides are published when their checks pass;</li>
                  <li>the newsletter goes to users who turned on product news;</li>
                  <li>{data.checkCreatorEmails ? "emails to creators are written and sent to you to check first; their replies are answered." : "creators with a public business email get a first email and one follow-up, and their replies are answered."}</li>
                </ul>
                <p>You get one email a day with a one-click stop link. Turning this off brings back your earlier settings.</p>
                {missingRequired.length > 0 && <p className="font-medium text-amber-700 dark:text-amber-400">Still missing: {missingRequired.map((item) => item.label).join(", ")}. Those parts wait until it is set up.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => fullAuto.mutate(true)}>Run everything by itself</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** What "Run today's work now" did, per agent, right under the button. */
function RunResultBox({ result, members, onClose }: { result: RunResult; members: Member[]; onClose: () => void }) {
  const owner = (kind: string) => members.find((member) => member.kinds?.includes(kind))?.title ?? "The team";
  if (result.kind !== "done") {
    return (
      <div className={`rounded-md border p-4 text-sm ${result.kind === "error" ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300" : ""}`} data-testid="run-result">
        <p className="font-medium">{result.kind === "error" ? "The run did not finish" : "Nothing ran"}</p>
        <p className="mt-1">{result.reason}</p>
        <Button variant="ghost" size="sm" className="mt-2 px-0" onClick={onClose}>Close</Button>
      </div>
    );
  }
  const waitingForYou = result.tasks.filter((task) => task.status === "waiting" && /Approvals|approval|tap Post/i.test(task.note)).length;
  const reasons = Array.from(new Map(result.skipped.map((item) => [`${owner(item.kind)}|${item.reason}`, item])).values()).slice(0, 8);
  return (
    <div className="space-y-3 rounded-md border p-4 text-sm" data-testid="run-result">
      <div>
        <p className="font-medium">
          {result.tasks.length ? `The run is finished: ${result.tasks.length} ${result.tasks.length === 1 ? "task" : "tasks"}.` : "The run is finished, but nothing was due."}
          {" "}{waitingForYou ? `${waitingForYou} waiting for you in Approvals.` : "Nothing new in Approvals."}
        </p>
        {!waitingForYou && result.tasks.length > 0 && result.fullAuto ? (
          <p className="mt-1 text-muted-foreground">"Run everything by itself" is on, so finished work goes out without your approval. That is why Approvals stays empty.</p>
        ) : null}
      </div>
      {result.tasks.length ? (
        <ul className="space-y-2">
          {result.tasks.map((task, index) => {
            const status = RUN_STATUS[task.status] ?? RUN_STATUS.skipped;
            return (
              <li key={`${task.kind}-${index}`} className="break-words">
                <span className="font-medium">{owner(task.kind)}</span>{" "}
                <span className={`font-medium ${status.tone}`}>{status.label}.</span>{" "}
                <span className="text-muted-foreground">{task.note}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {reasons.length ? (
        <div>
          <p className="font-medium">Not done this run</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
            {reasons.map((item) => <li key={`${item.kind}-${item.reason}`} className="break-words"><span className="text-foreground">{owner(item.kind)}:</span> {item.reason}</li>)}
          </ul>
        </div>
      ) : null}
      <Button variant="ghost" size="sm" className="px-0" onClick={onClose}>Close</Button>
    </div>
  );
}

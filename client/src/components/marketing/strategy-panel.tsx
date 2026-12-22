import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Check, CheckCircle2, CircleDashed, RotateCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiRequest } from "@/lib/queryClient";

export type StrategyData = {
  stage: string;
  label: string;
  goal: string;
  why: string;
  does: string[];
  avoids: string[];
  stages: Array<{ id: string; label: string }>;
  next: { stage: string; milestones: Array<{ label: string; now: number | null; target: number }> } | null;
  signals: { followers: number | null; followersByChannel: Record<string, number>; followerChange: number | null; measuredPosts: number };
  mix: Array<{ format: string; label: string; share: number }>;
  plan: {
    createdAt: string;
    focus: string;
    why: string;
    source: "ai" | "rules";
    outdated: boolean;
    avoid: string[];
    creatorAngle: string | null;
    posts: Array<{ topic: string; format: string; label: string; why: string; done: boolean }>;
  } | null;
  brief: Array<{ agent: string; label: string; text: string }>;
  measuredAt: string | null;
  problems: string[];
  sharing: Array<{ from: string; what: string; to: string }>;
  lookBack?: {
    at: string;
    focus: string;
    results: string[];
    summary: string;
    worked: string[];
    didNotWork: string[];
    lessons: string[];
    source: "ai" | "rules";
  } | null;
  lessons?: string[];
  mistakes?: Array<{ id: string; lesson: string; source: "editor" | "founder"; channel: string | null; count: number; lastAt: string }>;
  lastCheck?: {
    at: string;
    status: string;
    note: string | null;
    reason: string | null;
    postponed: Array<{ kind: string; label: string; why: string }>;
  } | null;
};

const CHANNEL_NAMES: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", x: "X", youtube: "YouTube" };

function day(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function stageName(label: string) {
  return label.replace(/^\d+\.\s*/, "");
}

/** The API's error text without the status code apiRequest puts in front. */
function errorMessage(error: unknown): string {
  const raw = error instanceof Error && error.message ? error.message : "";
  const body = raw.replace(/^\d{3}:\s*/, "");
  try {
    const parsed = JSON.parse(body);
    if (typeof parsed?.error === "string") return parsed.error;
  } catch {
    // not JSON
  }
  return body || "The plan was not made. Try again in a minute.";
}

export function StrategyPanel({ strategy, onUpdated }: { strategy: StrategyData; onUpdated: (data: any) => void }) {
  // The result is shown next to the button: the page's own message bar is far above it.
  const [result, setResult] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const newPlan = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/strategy/plan", {})).json(),
    onMutate: () => setResult(null),
    onSuccess: (data: any) => {
      onUpdated(data);
      setResult({ tone: "ok", text: data?.note ?? "A new plan is made." });
    },
    onError: (error) => setResult({ tone: "error", text: errorMessage(error) }),
  });
  const [forgetError, setForgetError] = useState<string | null>(null);
  const forget = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/marketing/strategy/mistakes/forget", { id })).json(),
    onMutate: () => setForgetError(null),
    onSuccess: (data: any) => onUpdated(data),
    onError: (error) => setForgetError(errorMessage(error)),
  });
  const currentIndex = strategy.stages.findIndex((item) => item.id === strategy.stage);
  const nextLabel = strategy.next ? strategy.stages.find((item) => item.id === strategy.next!.stage)?.label : null;
  const plan = strategy.plan;
  const check = strategy.lastCheck ?? null;
  const lookBack = strategy.lookBack ?? null;
  const lessons = strategy.lessons ?? [];
  const mistakes = strategy.mistakes ?? [];
  const followers = Object.entries(strategy.signals.followersByChannel);

  return (
    <Card data-testid="team-strategy">
      <CardHeader className="space-y-3">
        <div className="space-y-1.5">
          <CardTitle className="text-xl">The team's strategy</CardTitle>
          <CardDescription>
            The team follows the normal order of growing a brand: first get found and be useful, then grow an audience, then talk with it, and only then ask for sign-ups. The stage comes from measured numbers, never from guesses.
          </CardDescription>
        </div>
        <ol className="grid gap-2 sm:grid-cols-4" aria-label="Growth stages">
          {strategy.stages.map((item, index) => {
            const current = index === currentIndex;
            const past = index < currentIndex;
            return (
              <li
                key={item.id}
                aria-current={current ? "step" : undefined}
                className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${current ? "border-primary bg-primary/5 font-medium text-foreground" : past ? "text-foreground" : "text-muted-foreground"}`}
              >
                {past ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> : current ? <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                <span>{item.label}</span>
              </li>
            );
          })}
        </ol>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Now: {stageName(strategy.label)}</h3>
          <p className="text-sm">{strategy.goal}</p>
          <p className="text-sm text-muted-foreground">Why: {strategy.why}</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-md border p-4">
            <h3 className="mb-2 text-sm font-semibold">What the team does now</h3>
            <ul className="space-y-1.5 text-sm">
              {strategy.does.map((item) => <li key={item} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{item}</li>)}
            </ul>
          </div>
          <div className="rounded-md border p-4">
            <h3 className="mb-2 text-sm font-semibold">What it does not do yet</h3>
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {strategy.avoids.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </div>

        {strategy.next && (
          <div>
            <h3 className="text-sm font-semibold">To reach {nextLabel ? stageName(nextLabel) : "the next stage"}</h3>
            <p className="mb-3 text-sm text-muted-foreground">Any one of these is enough.</p>
            <ul className="grid gap-3 sm:grid-cols-3">
              {strategy.next.milestones.map((item) => {
                const share = item.now === null ? 0 : Math.min(100, Math.round((item.now / item.target) * 100));
                return (
                  <li key={item.label} className="rounded-md border p-3 text-sm">
                    <p className="text-muted-foreground">{item.label}</p>
                    <p className="font-medium tabular-nums">{item.now === null ? "Not measured" : item.now} <span className="font-normal text-muted-foreground">of {item.target}</span></p>
                    <div className="mt-2 h-1.5 rounded-full bg-muted" role="progressbar" aria-label={item.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
                      <div className="h-1.5 rounded-full bg-primary" style={{ width: `${share}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="rounded-md border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">This week's plan</h3>
              {plan ? (
                <p className="text-sm text-muted-foreground">
                  Made {day(plan.createdAt)} by {plan.source === "ai" ? "the AI strategist" : "the rules (no AI available)"}.{plan.outdated ? " A new one is made on the next run." : ""}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">No plan yet. The next Autopilot run makes one, or make it now.</p>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={() => newPlan.mutate()} disabled={newPlan.isPending}>
              <RotateCw className={`mr-2 h-4 w-4 ${newPlan.isPending ? "animate-spin" : ""}`} />{newPlan.isPending ? "Planning…" : "Make a new plan now"}
            </Button>
          </div>
          <div aria-live="polite">
            {newPlan.isPending && <p className="mt-3 text-sm text-muted-foreground">The strategist is reading what the team knows and planning the week. This can take up to a minute.</p>}
            {result && (
              <p data-testid="strategy-plan-result" className={`mt-3 rounded-md border px-3 py-2 text-sm ${result.tone === "error" ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300" : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"}`}>
                {result.text}
              </p>
            )}
          </div>
          {plan && (
            <div className="mt-3 space-y-3 text-sm">
              <p><span className="font-medium">Focus: </span>{plan.focus}</p>
              {plan.why && <p className="text-muted-foreground">{plan.why}</p>}
              <ol className="divide-y rounded-md border">
                {plan.posts.map((post, index) => (
                  <li key={`${post.topic}-${index}`} className="flex items-start gap-3 px-3 py-2.5">
                    {post.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Written" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Still to write" />}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-medium">{post.topic}</p>
                      {post.why && <p className="text-muted-foreground">{post.why}</p>}
                      <Badge variant="outline" className="mt-1 sm:hidden">{post.label}</Badge>
                    </div>
                    <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">{post.label}</Badge>
                  </li>
                ))}
              </ol>
              {plan.creatorAngle && <p><span className="font-medium">Angle for creators: </span>{plan.creatorAngle}</p>}
              {plan.avoid.length > 0 && <p className="text-muted-foreground"><span className="font-medium text-foreground">Not this week: </span>{plan.avoid.join("; ")}</p>}
            </div>
          )}
          <p className="mt-3 text-sm text-muted-foreground">
            Kinds of posts in this stage: {strategy.mix.map((item) => `${item.label} ${item.share}%`).join(" · ")}.
          </p>
        </div>

        <div data-testid="strategy-check" className="rounded-md border p-4 text-sm">
          <h3 className="text-sm font-semibold">Latest check by the head of marketing</h3>
          <p className="mb-2 text-muted-foreground">Before each run it looks at the planned work and can postpone what does not make sense that day. It cannot add work or send anything.</p>
          {!check ? (
            <p className="text-muted-foreground">No check yet. It runs with the next Autopilot run.</p>
          ) : check.status === "done" ? (
            <div className="space-y-2">
              <p>
                <span className="text-muted-foreground">{day(check.at)}: </span>
                {check.note ?? (check.postponed.length ? "Some work was postponed." : "All planned work went ahead.")}
              </p>
              {check.postponed.length > 0 ? (
                <ul className="space-y-1.5">
                  {check.postponed.map((item) => (
                    <li key={item.kind} className="rounded-md bg-muted/50 px-3 py-2">
                      <span className="font-medium">Postponed {item.label}: </span>{item.why}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-muted-foreground">Nothing was postponed.</p>}
            </div>
          ) : (
            <p className="text-muted-foreground">
              {day(check.at)}: {check.status === "failed" ? "The check could not run, so all planned work went ahead." : "No check was needed."}
              {check.reason ? ` ${check.reason}` : ""}
            </p>
          )}
        </div>

        <div data-testid="strategy-lookback" className="rounded-md border p-4 text-sm">
          <h3 className="text-sm font-semibold">Last week, looked back</h3>
          {!lookBack ? (
            <p className="text-muted-foreground">When a weekly plan has run for a few days, the strategist compares it with what happened before it makes the next plan. The first look-back appears then.</p>
          ) : (
            <div className="mt-1 space-y-3">
              <p className="text-muted-foreground">
                {day(lookBack.at)}, {lookBack.source === "ai" ? "by the AI strategist" : "from the numbers only (no AI available, so no lessons)"}. The focus was: {lookBack.focus}
              </p>
              {lookBack.summary && <p>{lookBack.summary}</p>}
              <ul className="divide-y rounded-md border">
                {lookBack.results.map((line) => <li key={line} className="px-3 py-2 text-muted-foreground">{line}</li>)}
              </ul>
              {(lookBack.worked.length > 0 || lookBack.didNotWork.length > 0) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="mb-1 font-medium">What worked</p>
                    {lookBack.worked.length ? <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{lookBack.worked.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="text-muted-foreground">Nothing stood out.</p>}
                  </div>
                  <div>
                    <p className="mb-1 font-medium">What did not</p>
                    {lookBack.didNotWork.length ? <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{lookBack.didNotWork.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="text-muted-foreground">Nothing stood out.</p>}
                  </div>
                </div>
              )}
              {lessons.length > 0 && (
                <div>
                  <p className="mb-1 font-medium">What the team does differently now</p>
                  <ul className="list-disc space-y-1 pl-5">{lessons.map((item) => <li key={item}>{item}</li>)}</ul>
                  <p className="mt-1 text-muted-foreground">These lessons go into every plan, the daily check, the editor and the writers.</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div data-testid="strategy-mistakes" className="rounded-md border p-4 text-sm">
          <h3 className="text-sm font-semibold">Mistakes the team avoids</h3>
          <p className="mb-2 text-muted-foreground">
            Learned from what the editor held back or rewrote, and from posts you edited or rejected. Every writer and the editor read these rules before they work. Remove a rule if it is wrong.
          </p>
          {mistakes.length ? (
            <ul className="divide-y rounded-md border">
              {mistakes.map((item) => (
                <li key={item.id} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p>{item.lesson}</p>
                    <p className="text-muted-foreground">
                      {item.source === "founder" ? "From your changes" : "Found by the editor"} · seen {item.count === 1 ? "once" : `${item.count} times`} · last {day(item.lastAt)}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" className="shrink-0" disabled={forget.isPending} onClick={() => forget.mutate(item.id)} aria-label={`Remove the rule: ${item.lesson}`}>Remove</Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground">No mistakes yet. When the editor holds back or rewrites a post, or you edit or reject one, the rule appears here.</p>}
          {forgetError && <p role="alert" className="mt-2 text-red-700 dark:text-red-400">{forgetError}</p>}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">What the team knows</h3>
          {strategy.brief.length ? (
            <ul className="divide-y rounded-md border">
              {strategy.brief.map((item) => (
                <li key={item.label} className="px-3 py-2.5 text-sm">
                  <p className="font-medium">{item.label}</p>
                  <p className="text-muted-foreground">{item.text}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Nothing measured yet.</p>}
          <p className="mt-2 text-sm text-muted-foreground">
            {strategy.measuredAt
              ? `Followers and reactions last read ${day(strategy.measuredAt)}${followers.length ? `: ${followers.map(([channel, count]) => `${CHANNEL_NAMES[channel] ?? channel} ${count}`).join(", ")}` : ""}. They are read once a week.`
              : "Followers and reactions are read once a week from Facebook, Instagram, X and YouTube when they are connected. LinkedIn does not share these numbers for personal profiles."}
          </p>
          {strategy.problems.length > 0 && (
            <ul className="mt-1 text-sm text-amber-700 dark:text-amber-400">
              {strategy.problems.map((problem) => <li key={problem}>Could not read {problem}</li>)}
            </ul>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">How the agents use each other's work</h3>
          <ul className="space-y-2 text-sm">
            {strategy.sharing.map((item) => (
              <li key={`${item.from}-${item.what}`} className="rounded-md border px-3 py-2">
                <span className="font-medium">{item.from}</span> shares {item.what} with {item.to}.
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

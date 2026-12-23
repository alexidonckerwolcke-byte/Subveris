import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bot,
  Cpu,
  FlaskConical,
  Inbox,
  LayoutDashboard,
  LineChart,
  Mail,
  PenLine,
  Phone,
  Plug,
  RotateCw,
  Rocket,
  ScrollText,
  Settings2,
  UserSearch,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import type { GoalData } from "./goal-panel";

export type SectionId =
  | "team" | "overview" | "approvals" | "results"
  | "autopilot" | "content" | "email"
  | "leads" | "analytics" | "agents"
  | "integrations" | "phone" | "settings"
  | "audit" | "pilot";

type Section = { id: SectionId; label: string; icon: LucideIcon; title: string; description: string };

/** The page's sections, grouped by what you come to do. */
export const SECTION_GROUPS: Array<{ label: string; sections: Section[] }> = [
  {
    label: "Command",
    sections: [
      { id: "team", label: "Team", icon: Users, title: "Team", description: "Who does what, what ran today, the week's plan and what the team learned." },
      { id: "overview", label: "Overview", icon: LayoutDashboard, title: "Overview", description: "Leads, approvals and connections at a glance." },
      { id: "approvals", label: "Approvals", icon: Inbox, title: "Approvals", description: "Everything that waits for your yes before it goes out: approve, edit or reject." },
      { id: "results", label: "Results", icon: LineChart, title: "Results", description: "Visits and sign-ups per agent, AI use and what each agent's limits should be." },
    ],
  },
  {
    label: "Create",
    sections: [
      { id: "autopilot", label: "Autopilot", icon: Rocket, title: "Autopilot", description: "What runs every day: posts, videos, guides, the newsletter and their limits." },
      { id: "content", label: "Write a post", icon: PenLine, title: "Write a post", description: "Have the AI draft a post for one channel. It goes to Approvals." },
      { id: "email", label: "Email", icon: Mail, title: "Email", description: "Creator conversations, the newsletter and who unsubscribed." },
    ],
  },
  {
    label: "Grow",
    sections: [
      { id: "leads", label: "Leads", icon: UserSearch, title: "Leads", description: "Creators and partners: find them, score them and follow up." },
      { id: "analytics", label: "Analytics", icon: BarChart3, title: "Analytics", description: "Google Analytics and Search Console for the site." },
      { id: "agents", label: "Agents", icon: Bot, title: "Agents", description: "How much each agent may do on its own, and its recent runs." },
    ],
  },
  {
    label: "Setup",
    sections: [
      { id: "integrations", label: "Integrations", icon: Plug, title: "Integrations", description: "Connect the accounts the team publishes and measures with." },
      { id: "phone", label: "Phone", icon: Phone, title: "Phone assistant", description: "Calls when something breaks or needs a decision, and calls you can make." },
      { id: "settings", label: "Settings", icon: Settings2, title: "Settings", description: "Brand voice, language and defaults." },
    ],
  },
  {
    label: "Records",
    sections: [
      { id: "audit", label: "Audit log", icon: ScrollText, title: "Audit log", description: "Every change and action, by whom and when." },
      { id: "pilot", label: "Research pilot", icon: FlaskConical, title: "Research pilot", description: "Pilot participants and their exports." },
    ],
  },
];

export const SECTIONS: Section[] = SECTION_GROUPS.flatMap((group) => group.sections);
export const SECTION_IDS = SECTIONS.map((section) => section.id);
export const sectionById = (id: string) => SECTIONS.find((section) => section.id === id) ?? SECTIONS[0];

type TeamSummary = {
  enabled: boolean;
  hold: boolean;
  fullAuto: boolean;
  lastRun: { at: string; status: string; error: string | null } | null;
};

function timeAgo(value: string) {
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return "-";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

type Tone = "good" | "warn" | "bad" | "idle";
const DOT: Record<Tone, string> = {
  good: "bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.55)]",
  warn: "bg-amber-400 shadow-[0_0_10px_2px_rgba(251,191,36,0.5)]",
  bad: "bg-red-400 shadow-[0_0_10px_2px_rgba(248,113,113,0.55)]",
  idle: "bg-slate-500",
};

function Readout({ label, value, detail, tone, onClick, className = "" }: { label: string; value: string; detail?: string; tone: Tone; onClick?: () => void; className?: string }) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
        <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} aria-hidden="true" />{label}
      </span>
      <span className="mt-1.5 block truncate font-mono text-lg font-semibold tabular-nums text-white">{value}</span>
      {detail ? <span className="mt-0.5 block text-xs leading-snug text-slate-400">{detail}</span> : null}
    </>
  );
  const frame = `min-w-0 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-3 text-left ${className}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${frame} transition-colors hover:border-white/25 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400`}>{body}</button>
  ) : (
    <div className={frame}>{body}</div>
  );
}

/** The dark status band at the top: is the team running, and what needs you. */
export function CommandHeader({ userId, overview, onRefresh, onOpen }: { userId: string; overview: any; onRefresh: () => void; onOpen: (id: SectionId) => void }) {
  const team = useQuery<TeamSummary>({
    queryKey: ["/api/marketing/team", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/team")).json(),
    retry: false,
  });
  const goalQuery = useQuery<GoalData>({
    queryKey: ["/api/marketing/goal", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/goal")).json(),
    retry: false,
  });
  const g = goalQuery.data;
  const goal: { value: string; detail: string; tone: Tone } = !g
    ? { value: goalQuery.isError ? "Unknown" : "…", detail: "Paying customers", tone: "idle" }
    : {
        value: `${g.progress.paying ?? "–"} / ${g.progress.target}`,
        detail: !g.goal.on ? "Goal mode is off" : g.progress.reached ? "Goal reached" : g.progress.perWeek ? `+${g.progress.perWeek} a week` : "Goal mode is on",
        tone: !g.goal.on ? "idle" : g.progress.paying === null ? "warn" : "good",
      };
  const pending = Number(overview?.actions?.byStatus?.pending ?? 0);
  const t = team.data;
  const autopilot: { value: string; detail: string; tone: Tone } = !t
    ? { value: team.isError ? "Unknown" : "…", detail: "Reading the team", tone: "idle" }
    : t.hold
      ? { value: "Stopped", detail: "Nothing goes out", tone: "warn" }
      : !t.enabled
        ? { value: "Off", detail: "The team does nothing alone", tone: "idle" }
        : { value: t.fullAuto ? "Runs by itself" : "On", detail: t.fullAuto ? "No approval needed" : "Agents on Approval ask you", tone: "good" };
  const run = t?.lastRun;
  const runTone: Tone = !run ? "idle" : run.status === "done" ? "good" : /cut off|failed/.test(run.status) ? "bad" : "warn";
  const connected = overview?.integrations ? `${overview.integrations.connected} / ${overview.integrations.total}` : "…";

  return (
    <section
      aria-label="Marketing status"
      className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100"
      data-testid="marketing-command"
    >
      {/* Fine grid and a soft light: decoration only. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{ backgroundImage: "linear-gradient(rgba(148,163,184,0.09) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.09) 1px, transparent 1px)", backgroundSize: "28px 28px" }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-sky-500/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 left-10 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />

      <div className="relative space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-sky-300">
              <Cpu className="h-3.5 w-3.5" aria-hidden="true" />Subveris marketing
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">Command center</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Your AI team plans, writes, publishes and measures. Agents on Automatic act alone; everything else waits for your approval.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            className="border-white/15 bg-white/5 text-slate-100 hover:bg-white/10 hover:text-white"
          >
            <RotateCw className="mr-2 h-4 w-4" />Refresh
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
          <Readout label="Paying customers" value={goal.value} detail={goal.detail} tone={goal.tone} onClick={() => onOpen("team")} />
          <Readout label="Autopilot" value={autopilot.value} detail={autopilot.detail} tone={autopilot.tone} onClick={() => onOpen("team")} />
          <Readout
            label="Waiting for you"
            value={String(pending)}
            detail={pending ? (pending === 1 ? "item in Approvals" : "items in Approvals") : "Approvals is empty"}
            tone={pending ? "warn" : "good"}
            onClick={() => onOpen("approvals")}
          />
          <Readout
            label="Last run"
            value={run ? timeAgo(run.at) : "None yet"}
            detail={run ? run.status : "Runs every day at 07:41 UTC"}
            tone={runTone}
            onClick={() => onOpen("team")}
          />
          <Readout
            label="AI drafts"
            value={overview?.ai ? (overview.ai.available ? "Online" : "Off") : "…"}
            detail={overview?.ai ? (overview.ai.available ? `Up to ${overview.ai.dailyLimit} calls a day` : "Set GEMINI_API_KEY") : undefined}
            tone={overview?.ai ? (overview.ai.available ? "good" : "bad") : "idle"}
            onClick={() => onOpen("results")}
          />
          <Readout
            label="Channels"
            value={connected}
            detail="Integrations connected"
            tone={overview?.integrations?.connected ? "good" : "warn"}
            onClick={() => onOpen("integrations")}
          />
        </div>
      </div>
    </section>
  );
}

/** Sidebar on wide screens, a section picker on phones. */
export function SectionNav({ value, onChange, pending }: { value: SectionId; onChange: (id: SectionId) => void; pending: number }) {
  return (
    <>
      <div className="lg:hidden">
        <label htmlFor="marketing-section" className="mb-1.5 block text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Section</label>
        <select
          id="marketing-section"
          value={value}
          onChange={(event) => onChange(event.target.value as SectionId)}
          className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {SECTION_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.label}{section.id === "approvals" && pending ? ` (${pending})` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <nav aria-label="Marketing sections" className="hidden lg:block">
        <div className="sticky top-4 space-y-5 rounded-xl border bg-card p-3">
          {SECTION_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="px-2.5 pb-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">{group.label}</p>
              <ul className="space-y-0.5">
                {group.sections.map((section) => {
                  const active = section.id === value;
                  const Icon = section.icon;
                  return (
                    <li key={section.id}>
                      <button
                        type="button"
                        onClick={() => onChange(section.id)}
                        aria-current={active ? "page" : undefined}
                        className={`group relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active ? "bg-primary/10 font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        {active ? <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary" /> : null}
                        <Icon className={`h-4 w-4 shrink-0 ${active ? "text-primary" : ""}`} aria-hidden="true" />
                        <span className="truncate">{section.label}</span>
                        {section.id === "approvals" && pending ? (
                          <span className="ml-auto rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-700 dark:text-amber-400">{pending}</span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>
    </>
  );
}

/** The heading of the open section: where you are and what it is for. */
export function SectionHeader({ id }: { id: SectionId }) {
  const section = sectionById(id);
  const group = SECTION_GROUPS.find((item) => item.sections.some((entry) => entry.id === id));
  const Icon = section.icon;
  return (
    <header className="flex items-start gap-3 border-b pb-4" data-testid="marketing-section-header">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br from-sky-500/15 to-emerald-500/10 text-sky-700 dark:text-sky-300">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">{group?.label}</p>
        <h2 className="text-xl font-semibold tracking-tight">{section.title}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{section.description}</p>
      </div>
    </header>
  );
}

/** Messages float at the bottom of the screen, so they are seen wherever you are on the page. */
export function Toast({ notice, onClose }: { notice: { tone: "ok" | "error"; text: string } | null; onClose: () => void }) {
  useEffect(() => {
    if (!notice || notice.tone === "error") return;
    const timer = window.setTimeout(onClose, 9000);
    return () => window.clearTimeout(timer);
  }, [notice, onClose]);
  if (!notice) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 sm:justify-end sm:px-6">
      <div
        role={notice.tone === "error" ? "alert" : "status"}
        className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg backdrop-blur ${
          notice.tone === "error"
            ? "border-red-200 bg-red-50/95 text-red-800 dark:border-red-900 dark:bg-red-950/95 dark:text-red-200"
            : "border-emerald-200 bg-emerald-50/95 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/95 dark:text-emerald-200"
        }`}
      >
        <Activity className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 break-words">{notice.text}</span>
        <button type="button" aria-label="Close message" onClick={onClose} className="rounded p-0.5 hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

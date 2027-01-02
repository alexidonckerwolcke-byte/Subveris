import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bot, CalendarClock, Check, Copy, Download, ExternalLink, Film, Link2, Mail, Play, RotateCw, Search, Send, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";
import { usePageMeta } from "@/lib/usePageMeta";
import { TeamPanel } from "@/components/marketing/team-panel";
import { CommandHeader, SECTION_IDS, SectionHeader, SectionNav, Toast, type SectionId } from "@/components/marketing/command-center";
import { finishMarketingOAuthReturn, MARKETING_OAUTH_CALLBACK_PATH, rememberMarketingOAuthStart } from "@/lib/marketing-oauth-return";

const AGENTS = ["content", "social", "seo", "leads", "influencer", "email"] as const;
const AGENT_LABELS: Record<string, string> = {
  content: "Content (posts)",
  social: "Social publishing",
  seo: "SEO",
  leads: "Lead finding",
  influencer: "Creators and influencers",
  email: "Email",
};
const MODE_LABELS: Record<string, string> = { manual: "Manual: suggest only", approval: "Approval required", automatic: "Fully automatic" };
const LEAD_STATUSES = ["new", "qualified", "contacted", "replied", "negotiating", "won", "lost", "do_not_contact"] as const;
const STATUS_LABELS: Record<string, string> = {
  new: "New", qualified: "Qualified", contacted: "Contacted", replied: "Replied", negotiating: "Negotiating",
  won: "Won", lost: "Lost", do_not_contact: "Do not contact",
  pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", executed: "Done", failed: "Failed",
};
const PLATFORMS = ["linkedin", "x", "instagram", "facebook", "tiktok", "reddit", "youtube", "blog", "newsletter"] as const;
const PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", reddit: "Reddit",
  youtube: "YouTube Shorts", blog: "Blog outline", newsletter: "Newsletter", email: "Email",
};
/** Where a reel goes: the item's platform, said for a video. */
const REEL_LABELS: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram Reels", facebook: "Facebook Reels", youtube: "YouTube Shorts" };
const INTEGRATION_STATUS: Record<string, { label: string; tone: string }> = {
  connected: { label: "Connected", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  ready_to_connect: { label: "Ready to connect", tone: "bg-sky-100 text-sky-800 border-sky-200" },
  not_configured: { label: "Not set up", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  not_built: { label: "Needs platform approval first", tone: "bg-muted text-muted-foreground" },
  later_phase: { label: "Planned for a later phase", tone: "bg-muted text-muted-foreground" },
  missing_permission: { label: "Permission missing: reconnect", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  manual_only: { label: "By hand only", tone: "bg-muted text-muted-foreground" },
  expired: { label: "Expired: reconnect", tone: "bg-red-100 text-red-800 border-red-200" },
  error: { label: "Error", tone: "bg-red-100 text-red-800 border-red-200" },
};

const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function formatDateTime(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

type Lead = {
  id: string; name: string; kind: string; email: string | null; website: string | null; platform: string | null; handle: string | null;
  audienceSize: number | null; country: string | null; topics: string[]; source: string; status: string; score: number;
  scoreReasons: string[]; notes: string | null; lastContactedAt: string | null; nextFollowUpAt: string | null; createdAt: string;
  affiliateId: string | null; affiliateStatus: string | null;
};
type ApprovalLead = {
  id: string; name: string; kind: string | null; platform: string | null; handle: string | null; email: string | null;
  audienceSize: number | null; country: string | null; score: number | null; status: string | null; profileUrl: string | null; notes: string | null;
};

/** Who an email goes to: the creator, their audience, their address and why they were picked. */
function RecipientBox({ lead }: { lead: ApprovalLead }) {
  const audienceWord = lead.platform === "instagram" ? "followers" : lead.platform === "youtube" ? "subscribers" : "audience";
  const platform = lead.platform ? (lead.platform === "youtube" ? "YouTube" : lead.platform === "instagram" ? "Instagram" : lead.platform) : null;
  const facts = [
    platform,
    lead.audienceSize ? `${lead.audienceSize.toLocaleString("en")} ${audienceWord}` : null,
    lead.country,
    lead.score !== null ? `score ${lead.score}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <div data-testid="recipient" className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
      <p>
        <span className="text-muted-foreground">To: </span>
        <span className="font-medium">{lead.name}</span>
        {lead.handle && (lead.profileUrl
          ? <> · <a className="inline-flex items-center gap-1 underline" href={lead.profileUrl} target="_blank" rel="noreferrer noopener">{lead.handle}<ExternalLink className="h-3 w-3" /></a></>
          : <> · {lead.handle}</>)}
      </p>
      {facts && <p className="text-muted-foreground">{facts}</p>}
      <p><span className="text-muted-foreground">Email: </span>{lead.email ?? <span className="text-amber-700">no email address yet: add it to the lead (Leads) before sending</span>}</p>
      {lead.notes && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">Why this creator</summary>
          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{lead.notes}</p>
        </details>
      )}
    </div>
  );
}

type Action = {
  id: string; agent: string; actionType: string; platform: string | null; title: string; body: string; leadId: string | null;
  status: string; execution: string; aiGenerated: boolean; decidedAt: string | null; decisionNote: string | null;
  executedAt: string | null; resultUrl: string | null; error: string | null; publishAt: string | null; createdAt: string;
  metadata: Record<string, any>;
  campaign: string | null;
  trackedBody: string | null;
  lead?: ApprovalLead | null;
};

const emptyLead = { name: "", kind: "creator", email: "", website: "", platform: "", handle: "", audienceSize: "", country: "", topics: "", notes: "" };

const CONNECT_NOTICE_KEY = "subveris.marketing.connectNotice";

export default function MarketingAdminPage() {
  usePageMeta({
    title: "Marketing | Subveris admin",
    description: "Restricted Subveris marketing workspace.",
    canonical: "https://subveris.com/marketing",
  });
  useEffect(() => {
    const robots = document.head.querySelector("meta[name='robots']");
    robots?.setAttribute("content", "noindex, nofollow");
  }, []);

  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [initialTab] = useState(() => {
    const tab = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tab");
    return tab && (SECTION_IDS as string[]).includes(tab) ? (tab as SectionId) : "team";
  });
  const [tab, setTabState] = useState<SectionId>(initialTab);
  // The open section is in the address, so a link or a reload lands on it.
  const setTab = useCallback((next: string) => {
    if (!(SECTION_IDS as string[]).includes(next)) return;
    setTabState(next as SectionId);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", url.toString());
  }, []);
  const openSection = useCallback((next: string) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [setTab]);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(() => {
    // The OAuth callback page leaves its result here before it sends the admin back to Integrations.
    if (typeof window === "undefined") return null;
    const text = window.sessionStorage.getItem(CONNECT_NOTICE_KEY);
    if (!text) return null;
    window.sessionStorage.removeItem(CONNECT_NOTICE_KEY);
    return { tone: "ok", text };
  });
  const say = (text: string, tone: "ok" | "error" = "ok") => setNotice({ tone, text });
  const closeNotice = useCallback(() => setNotice(null), []);

  const overview = useQuery<any>({
    queryKey: ["/api/marketing/overview", user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => (await apiRequest("GET", "/api/marketing/overview")).json(),
    retry: false,
  });
  const refreshAll = () => queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith("/api/marketing") });

  if (!user) {
    return (
      <Shell>
        <Card><CardHeader><CardTitle>Sign in first</CardTitle><CardDescription>The marketing workspace is for Subveris administrators.</CardDescription></CardHeader>
          <CardContent><Button asChild><Link href="/login">Sign in</Link></Button></CardContent></Card>
      </Shell>
    );
  }
  const status = (overview.error as any)?.status;
  if (overview.isError) {
    return (
      <Shell>
        <Card>
          <CardHeader>
            <CardTitle>{status === 403 ? "No access" : "The marketing workspace is not available"}</CardTitle>
            <CardDescription>
              {status === 403
                ? "This account is not on the marketing admin list (MARKETING_ADMIN_USER_IDS)."
                : errorMessage(overview.error, "The marketing API did not answer.")}
            </CardDescription>
          </CardHeader>
          <CardContent><Button variant="outline" onClick={() => overview.refetch()}><RotateCw className="mr-2 h-4 w-4" />Try again</Button></CardContent>
        </Card>
      </Shell>
    );
  }

  const data = overview.data;
  const publishers: string[] = data?.publishers ?? [];
  const reelPublishers: string[] = data?.reelPublishers ?? [];
  const pending = Number(data?.actions?.byStatus?.pending ?? 0);
  return (
    <Shell wide>
      <CommandHeader userId={user.id} overview={data} onRefresh={refreshAll} onOpen={openSection} />

      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-6">
        <SectionNav value={tab} onChange={openSection} pending={pending} />

        <Tabs value={tab} onValueChange={setTab} className="min-w-0 space-y-5">
          <SectionHeader id={tab} />
          <TabsContent value="team" className="mt-0"><TeamPanel userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="overview" className="mt-0"><Overview data={data} loading={overview.isLoading} openTab={openSection} /></TabsContent>
          <TabsContent value="autopilot" className="mt-0"><AutopilotPanel userId={user.id} say={say} refreshAll={refreshAll} openTab={openSection} /></TabsContent>
          <TabsContent value="phone" className="mt-0"><PhonePanel userId={user.id} say={say} /></TabsContent>
          <TabsContent value="results" className="mt-0"><Results userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="leads" className="mt-0"><Leads userId={user.id} say={say} refreshAll={refreshAll} aiAvailable={Boolean(data?.ai?.available)} /></TabsContent>
          <TabsContent value="approvals" className="mt-0"><Approvals userId={user.id} say={say} refreshAll={refreshAll} publishers={publishers} reelPublishers={reelPublishers} /></TabsContent>
          <TabsContent value="content" className="mt-0"><ContentWriter say={say} refreshAll={refreshAll} aiAvailable={Boolean(data?.ai?.available)} settings={data?.settings} /></TabsContent>
          <TabsContent value="agents" className="mt-0"><Agents userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="email" className="mt-0"><EmailPanel userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="analytics" className="mt-0"><Analytics userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="integrations" className="mt-0"><Integrations userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="settings" className="mt-0"><Settings settings={data?.settings} say={say} refreshAll={refreshAll} /></TabsContent>
          <TabsContent value="audit" className="mt-0"><AuditLog userId={user.id} /></TabsContent>
          <TabsContent value="pilot" className="mt-0"><ResearchPilotPanel say={say} /></TabsContent>
        </Tabs>
      </div>

      <Toast notice={notice} onClose={closeNotice} />
    </Shell>
  );
}

// ---- Research pilot ------------------------------------------------------------

function ResearchPilotPanel({ say }: { say: (text: string, tone?: "ok" | "error") => void }) {
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const exportData = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("GET", "/api/admin/research/export");
      return response.json();
    },
    onSuccess: (data: any) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `subveris-pilot-export-${String(data?.generatedAt || new Date().toISOString()).slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      const counts = {
        Participants: data?.participants?.length ?? 0,
        "Email reviews": data?.candidateReviews?.length ?? 0,
        "Advice answers": data?.adviceFeedback?.length ?? 0,
        "Check-in answers": data?.weeklyCheckins?.length ?? 0,
        "Usage days": data?.usageDaily?.length ?? 0,
      };
      setSummary(counts);
      say("Pilot export downloaded.");
    },
    onError: (error: unknown) => say(error instanceof Error ? error.message : "Export failed", "error"),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Research pilot</CardTitle>
        <CardDescription>
          Participants join at <a className="font-medium underline" href="/pilot">subveris.com/pilot</a> with explicit consent. The export uses
          participant codes only: no names, email addresses, email text or browsing history. People who left the pilot are not included.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button onClick={() => exportData.mutate()} disabled={exportData.isPending}>
          <Download className="mr-2 h-4 w-4" />{exportData.isPending ? "Preparing…" : "Download pilot export (JSON)"}
        </Button>
        {summary ? (
          <dl className="grid gap-2 sm:grid-cols-5">
            {Object.entries(summary).map(([label, value]) => (
              <div key={label} className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <p className="text-xs text-muted-foreground">Store the file under the pilot's consent terms (docs/grant-evidence/pilot-protocol.md). Do not upload it to the public repository.</p>
      </CardContent>
    </Card>
  );
}

// ---- Phone assistant ---------------------------------------------------------

type VoiceConfigView = {
  enabled: boolean; phone: string | null; language: string; timezone: string; quietStart: number; quietEnd: number;
  maxCallsPerDay: number; callOnFailure: boolean; callOnDecision: boolean; smsFallback: boolean; pinSet: boolean;
};
type VoiceCall = {
  id: string; direction: string; kind: string | null; reason: string | null; status: string; verified: boolean;
  summary: string | null; error: string | null; transcript: { role: string; text: string }[]; createdAt: string; endedAt: string | null;
};
type Decision = { id: string; kind: string; title: string; details: string | null; status: string; decision: string | null; decidedVia: string | null; createdAt: string; decidedAt: string | null };

const VOICE_LANGUAGE_LABELS: Record<string, string> = { "en-US": "English (US)", "en-GB": "English (UK)", "nl-NL": "Dutch", "fr-FR": "French" };
const CALL_STATUS_LABELS: Record<string, string> = {
  waiting: "Waiting (quiet hours or busy)", calling: "Calling", in_progress: "On the phone", completed: "Done", no_answer: "Not answered",
  failed: "Failed", sms_sent: "Not answered: text sent", skipped: "Not called", merged: "Told in another call",
};
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function PhonePanel({ userId, say }: { userId: string; say: (text: string, tone?: "ok" | "error") => void }) {
  const queryClient = useQueryClient();
  const page = useQuery<any>({
    queryKey: ["/api/marketing/voice", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/voice")).json(),
    retry: false,
  });
  const autopilot = useQuery<any>({
    queryKey: ["/api/marketing/autopilot", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/autopilot")).json(),
  });
  const config: VoiceConfigView | undefined = page.data?.config;
  const [form, setForm] = useState<VoiceConfigView | null>(null);
  const [pin, setPin] = useState("");
  const [instructions, setInstructions] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [openCall, setOpenCall] = useState<string | null>(null);
  // First time: suggest this browser's time zone.
  useEffect(() => {
    if (config && !form) setForm(config.enabled || config.phone ? config : { ...config, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || config.timezone });
  }, [config, form]);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["/api/marketing/voice", userId] });
    void queryClient.invalidateQueries({ queryKey: ["/api/marketing/autopilot", userId] });
  };

  const save = useMutation({
    mutationFn: async (input: Record<string, unknown>) => (await apiRequest("POST", "/api/marketing/voice/config", input)).json(),
    onSuccess: (data: any) => { setForm(data.config); setPin(""); say(data.config.enabled ? "Phone settings saved. Subveris calls you when something needs you." : "Phone settings saved. Calls are off."); refresh(); },
    onError: (error) => say(errorMessage(error, "Could not save the phone settings."), "error"),
  });
  const testCall = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/voice/test-call")).json(),
    onSuccess: () => { say("Calling you now. Pick up and talk to it."); refresh(); },
    onError: (error) => say(errorMessage(error, "The test call failed."), "error"),
  });
  const saveInstructions = useMutation({
    mutationFn: async (list: string[]) => (await apiRequest("POST", "/api/marketing/autopilot/config", { instructions: list })).json(),
    onSuccess: () => { setInstructions(null); say("Instructions saved. Autopilot uses them from the next post."); refresh(); },
    onError: (error) => say(errorMessage(error, "Could not save the instructions."), "error"),
  });
  const decide = useMutation({
    mutationFn: async (input: { id: string; answer?: string; dismiss?: boolean }) => (await apiRequest("POST", "/api/marketing/decisions/resolve", input)).json(),
    onSuccess: (data: any, input) => { setAnswers((current) => ({ ...current, [input.id]: "" })); say(input.dismiss ? "Decision dismissed." : `Decision saved. ${data.note ?? ""}`); refresh(); },
    onError: (error) => say(errorMessage(error, "Could not save the decision."), "error"),
  });

  if (page.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (page.isError || !config || !form) {
    return <Card><CardContent className="p-4 text-sm text-muted-foreground">The phone assistant is not available yet. Deploy the latest api function and run the latest migration (supabase/marketing-migrations-all.sql).</CardContent></Card>;
  }
  const setup = page.data.setup ?? {};
  const missing: string[] = setup.missing ?? [];
  const decisions: Decision[] = page.data.decisions ?? [];
  const open = decisions.filter((item) => item.status === "open");
  const calls: VoiceCall[] = page.data.calls ?? [];
  const savedInstructions: string[] = autopilot.data?.config?.instructions ?? [];
  const instructionText = instructions ?? savedInstructions.join("\n");
  const changed = JSON.stringify(form) !== JSON.stringify(config) || pin.length > 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Phone assistant</CardTitle>
          <CardDescription>Subveris calls you when something fails or needs a decision. Talk to it like an assistant: ask what is waiting, approve or reject items, pause everything, give instructions. You can also call it yourself, with your PIN.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {missing.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <p className="font-medium">Not set up yet</p>
              <p>Set these Supabase secrets (Edge Functions, Secrets): {missing.join(", ")}.</p>
              <p className="mt-1">You need a Twilio account with a phone number that can call your country. In the Twilio Console turn on the "Predictive and Generative AI/ML Features Addendum" (Voice, Settings, General): the voice relay needs it.</p>
            </div>
          )}
          {setup.incomingUrl && (
            <div className="space-y-1">
              <p className="font-medium">To call Subveris yourself</p>
              <p className="text-muted-foreground">In Twilio, open your number and set "A call comes in" to Webhook, HTTP POST, with this address:</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">{setup.incomingUrl}</code>
                <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard?.writeText(setup.incomingUrl); say("Address copied."); }}><Copy className="h-4 w-4" /><span className="sr-only">Copy address</span></Button>
              </div>
              {setup.fromNumber && <p className="text-muted-foreground">Subveris calls from {setup.fromNumber}. Save it in your contacts.</p>}
            </div>
          )}
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} />
            <span><span className="font-medium">Call me</span><span className="block text-muted-foreground">Off: nobody is called; problems still show here and in the daily email.</span></span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="voice-phone">Your phone number</Label>
              <Input id="voice-phone" inputMode="tel" autoComplete="tel" placeholder="+32 470 12 34 56" value={form.phone ?? ""} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="voice-pin">PIN for calls to Subveris {config.pinSet ? "(set; type a new one to change it)" : "(not set)"}</Label>
              <Input id="voice-pin" inputMode="numeric" autoComplete="off" type="password" placeholder="4 to 8 digits" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="voice-language">Language</Label>
              <select id="voice-language" className={selectClass + " w-full"} value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })}>
                {Object.entries(VOICE_LANGUAGE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="voice-calls">Calls a day at most</Label>
              <Input id="voice-calls" type="number" min={0} max={10} value={form.maxCallsPerDay} onChange={(event) => setForm({ ...form, maxCallsPerDay: Number(event.target.value) })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="voice-quiet-start">No calls from</Label>
              <select id="voice-quiet-start" className={selectClass + " w-full"} value={form.quietStart} onChange={(event) => setForm({ ...form, quietStart: Number(event.target.value) })}>
                {HOURS.map((hour) => <option key={hour} value={hour}>{String(hour).padStart(2, "0")}:00</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="voice-quiet-end">until</Label>
              <select id="voice-quiet-end" className={selectClass + " w-full"} value={form.quietEnd} onChange={(event) => setForm({ ...form, quietEnd: Number(event.target.value) })}>
                {HOURS.map((hour) => <option key={hour} value={hour}>{String(hour).padStart(2, "0")}:00</option>)}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="voice-timezone">Time zone</Label>
            <Input id="voice-timezone" className="sm:max-w-xs" value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} />
            <p className="text-muted-foreground">For example Europe/Brussels. Alerts during quiet hours wait and come in one call afterwards.</p>
          </div>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4" checked={form.callOnFailure} onChange={(event) => setForm({ ...form, callOnFailure: event.target.checked })} />Call when something fails (a post, an Autopilot run)</label>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4" checked={form.callOnDecision} onChange={(event) => setForm({ ...form, callOnDecision: event.target.checked })} />Call when a decision is needed (for example a creator asks for money)</label>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4" checked={form.smsFallback} onChange={(event) => setForm({ ...form, smsFallback: event.target.checked })} />Send a text message when I don't answer</label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!changed || save.isPending} onClick={() => save.mutate({
              enabled: form.enabled, phone: form.phone ?? "", language: form.language, quietStart: form.quietStart, quietEnd: form.quietEnd,
              maxCallsPerDay: form.maxCallsPerDay, callOnFailure: form.callOnFailure, callOnDecision: form.callOnDecision, smsFallback: form.smsFallback,
              timezone: form.timezone.trim(),
              ...(pin ? { pin } : {}),
            })}>{save.isPending ? "Saving…" : "Save phone settings"}</Button>
            <Button variant="outline" disabled={!config.enabled || missing.length > 0 || testCall.isPending || changed} onClick={() => testCall.mutate()}><Play className="mr-2 h-4 w-4" />Call me now (test)</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Decisions waiting for you {open.length ? `(${open.length})` : ""}</CardTitle>
          <CardDescription>Things only you can decide. Answer here or by phone; Subveris acts on your answer.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {open.length === 0 && <p className="text-muted-foreground">Nothing to decide.</p>}
          {open.map((item) => (
            <div key={item.id} className="space-y-2 rounded-md border p-3">
              <p className="font-medium">{item.title}</p>
              {item.details && <p className="whitespace-pre-wrap text-muted-foreground">{item.details}</p>}
              <Textarea aria-label={`Your answer to: ${item.title}`} rows={2} placeholder="Your answer, e.g. 'Offer 20% commission instead, no fixed fee.'" value={answers[item.id] ?? ""} onChange={(event) => setAnswers({ ...answers, [item.id]: event.target.value })} />
              <div className="flex gap-2">
                <Button size="sm" disabled={!(answers[item.id] ?? "").trim() || decide.isPending} onClick={() => decide.mutate({ id: item.id, answer: answers[item.id] })}>Send my answer</Button>
                <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: item.id, dismiss: true })}>Dismiss</Button>
              </div>
            </div>
          ))}
          {decisions.filter((item) => item.status !== "open").slice(0, 5).map((item) => (
            <p key={item.id} className="text-muted-foreground">{formatDateTime(item.decidedAt)} · {item.title} → {item.status === "dismissed" ? "dismissed" : `"${item.decision}"`}{item.decidedVia ? ` (${item.decidedVia === "phone" ? "by phone" : "on this page"})` : ""}</p>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Standing instructions</CardTitle>
          <CardDescription>Autopilot keeps these in mind for every post and newsletter it writes. You can also add one by phone ("from now on, talk more about the Family plan"). One per line, at most 10.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Textarea aria-label="Standing instructions" rows={4} value={instructionText} onChange={(event) => setInstructions(event.target.value)} placeholder="Talk more about the Family plan" />
          <Button size="sm" disabled={instructions === null || saveInstructions.isPending} onClick={() => saveInstructions.mutate(instructionText.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 10))}>Save instructions</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Calls</CardTitle><CardDescription>The last 20 calls and alerts, with what was said and done.</CardDescription></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {calls.length === 0 && <p className="text-muted-foreground">No calls yet.</p>}
          {calls.map((call) => (
            <div key={call.id} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{call.direction === "inbound" ? "You called" : call.kind === "test" ? "Test call" : "Subveris called you"} · {formatDateTime(call.createdAt)}</span>
                <Badge variant="outline">{CALL_STATUS_LABELS[call.status] ?? call.status}</Badge>
              </div>
              {call.reason && <p className="text-muted-foreground">{call.reason}</p>}
              {call.summary && <p>Done: {call.summary}</p>}
              {call.error && <p className="text-red-700">{call.error}</p>}
              {call.transcript.length > 0 && (
                <button type="button" className="mt-1 text-xs underline" onClick={() => setOpenCall(openCall === call.id ? null : call.id)}>{openCall === call.id ? "Hide conversation" : "Show conversation"}</button>
              )}
              {openCall === call.id && (
                <ul className="mt-2 space-y-1">
                  {call.transcript.map((turn, index) => (
                    <li key={index} className={turn.role === "tool" ? "text-xs text-muted-foreground" : ""}><span className="font-medium">{turn.role === "caller" ? "You" : turn.role === "assistant" ? "Subveris" : "Action"}:</span> {turn.text}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function Shell({ children, back = { href: "/dashboard", label: "Back to the app" }, wide = false }: { children: React.ReactNode; back?: { href: string; label: string }; wide?: boolean }) {
  return (
    <main className={`mx-auto w-full space-y-5 px-4 py-6 sm:px-6 ${wide ? "max-w-7xl" : "max-w-6xl"}`}>
      <Link href={back.href} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />{back.label}
      </Link>
      {children}
    </main>
  );
}

function Stat({ label, value, hint, onClick, action }: { label: string; value: string | number; hint?: string; onClick?: () => void; action?: string }) {
  const body = (
    <>
      <p className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {onClick && action ? <p className="mt-3 text-xs font-medium text-primary">{action} →</p> : null}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="rounded-xl border bg-card p-4 text-left transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</button>
  ) : (
    <div className="rounded-xl border bg-card p-4">{body}</div>
  );
}

const PIPELINE_TONES: Record<string, string> = {
  new: "bg-slate-400", qualified: "bg-sky-500", contacted: "bg-cyan-500", replied: "bg-teal-500",
  negotiating: "bg-amber-500", won: "bg-emerald-500", lost: "bg-red-400", do_not_contact: "bg-slate-300 dark:bg-slate-600",
};

function Overview({ data, loading, openTab }: { data: any; loading: boolean; openTab: (tab: string) => void }) {
  if (loading || !data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const byStatus = data.leads.byStatus ?? {};
  const actions = data.actions.byStatus ?? {};
  const pipelineTotal = LEAD_STATUSES.reduce((sum, status) => sum + Number(byStatus[status] ?? 0), 0);
  const systems = [
    { name: "AI drafts", ok: Boolean(data.ai.available), text: data.ai.available ? `On (${data.ai.provider}), up to ${data.ai.dailyLimit} calls a day.` : "Off. Set GROQ_API_KEY (free) or GEMINI_API_KEY on the server to turn them on.", tab: "results" },
    {
      name: "Publishing",
      ok: Boolean(data.publishers?.length),
      text: data.publishers?.length
        ? `Approved ${data.publishers.map((item: string) => PLATFORM_LABELS[item] ?? item).join(", ")} posts are published from Approvals, now or at a set time (checked every hour). Other platforms you post by hand.`
        : "No publishing account is connected: you copy approved posts, post them yourself and mark them done. Connect LinkedIn, Facebook, X or TikTok under Integrations.",
      tab: "integrations",
    },
    { name: "Connections", ok: data.integrations.connected > 0, text: `${data.integrations.connected} of ${data.integrations.total} integrations connected.`, tab: "integrations" },
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Leads" value={data.leads.total} hint={`${byStatus.qualified ?? 0} qualified, ${byStatus.won ?? 0} won`} onClick={() => openTab("leads")} action="Open leads" />
        <Stat label="Follow-ups due" value={data.leads.followUpsDue} hint="Creators to write to again" onClick={() => openTab("leads")} action="See who" />
        <Stat label="Waiting for approval" value={actions.pending ?? 0} hint={`${actions.approved ?? 0} approved, not yet published`} onClick={() => openTab("approvals")} action="Review now" />
        <Stat label="Integrations" value={`${data.integrations.connected}/${data.integrations.total}`} hint="Accounts connected" onClick={() => openTab("integrations")} action="Manage" />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Lead pipeline</CardTitle>
          <CardDescription>{pipelineTotal ? `${pipelineTotal} leads, from first find to won.` : "No leads yet. The creator agent adds them, or add one yourself under Leads."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={LEAD_STATUSES.map((status) => `${STATUS_LABELS[status]} ${byStatus[status] ?? 0}`).join(", ")}>
            {pipelineTotal ? LEAD_STATUSES.map((status) => {
              const count = Number(byStatus[status] ?? 0);
              return count ? <span key={status} className={PIPELINE_TONES[status]} style={{ width: `${(count / pipelineTotal) * 100}%` }} /> : null;
            }) : null}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
            {LEAD_STATUSES.map((status) => (
              <div key={status} className="flex items-center gap-2 text-sm">
                <span className={`h-2 w-2 shrink-0 rounded-full ${PIPELINE_TONES[status]}`} aria-hidden="true" />
                <dt className="text-muted-foreground">{STATUS_LABELS[status]}</dt>
                <dd className="ml-auto font-mono tabular-nums">{byStatus[status] ?? 0}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Systems</CardTitle><CardDescription>What the team can use right now.</CardDescription></CardHeader>
        <CardContent className="divide-y p-0">
          {systems.map((system) => (
            <div key={system.name} className="flex items-start gap-3 px-6 py-3.5">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${system.ok ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{system.name} <span className={`ml-1 text-xs font-normal ${system.ok ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>{system.ok ? "Ready" : "Needs a step"}</span></p>
                <p className="mt-0.5 text-sm text-muted-foreground">{system.text}</p>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => openTab(system.tab)}>Open</Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

const MESSAGE_STATUS: Record<string, { label: string; tone: string }> = {
  received: { label: "Being read", tone: "bg-slate-100 text-slate-700" },
  answered: { label: "Answered by AI", tone: "bg-emerald-50 text-emerald-700" },
  waiting: { label: "Reply in Approvals", tone: "bg-amber-50 text-amber-800" },
  needs_you: { label: "Needs you", tone: "bg-red-50 text-red-700" },
  closed: { label: "Closed", tone: "bg-slate-100 text-slate-700" },
  ignored: { label: "Automatic reply", tone: "bg-slate-100 text-slate-700" },
  unmatched: { label: "Unknown sender", tone: "bg-amber-50 text-amber-800" },
  failed: { label: "Failed", tone: "bg-red-50 text-red-700" },
  sent: { label: "Sent", tone: "bg-slate-100 text-slate-700" },
};

function Conversations({ userId }: { userId: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const page = useQuery<any>({
    queryKey: ["/api/marketing/conversations", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/conversations")).json(),
  });
  if (page.isLoading) return null;
  if (page.error) return <Card><CardContent className="pt-6 text-sm text-muted-foreground">{errorMessage(page.error, "Conversations could not be loaded.")}</CardContent></Card>;
  const conversations: any[] = page.data?.conversations ?? [];
  const setup = page.data?.setup ?? {};
  const missing = [
    !setup.webhook ? "the RESEND_WEBHOOK_SECRET secret, with the email.received event on the Resend webhook" : null,
    setup.email?.length ? setup.email.join(", ") : null,
    !setup.ai ? "GROQ_API_KEY (free) or GEMINI_API_KEY" : null,
  ].filter(Boolean);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Mail className="h-4 w-4" />Conversations</CardTitle>
        <CardDescription>
          Replies to outreach arrive here when MARKETING_REPLY_TO is your Resend receiving address{setup.replyTo ? ` (now ${setup.replyTo})` : ""}.{" "}
          {setup.creatorReplies ? "The AI answers questions by itself; money and contracts come to you." : "Each AI answer waits in Approvals (turn on answering under Autopilot)."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {missing.length > 0 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">To read replies, add: {missing.join("; ")}.</p>}
        {!conversations.length && <p className="text-muted-foreground">No replies yet.</p>}
        {conversations.map((conversation) => {
          const last = conversation.messages[conversation.messages.length - 1];
          const lastIn = [...conversation.messages].reverse().find((message: any) => message.direction === "in");
          const status = lastIn ? MESSAGE_STATUS[lastIn.status] : null;
          const expanded = open === conversation.key;
          return (
            <div key={conversation.key} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{conversation.name}</span>
                {conversation.platform && <Badge variant="outline" className="font-normal">{conversation.platform}{conversation.handle ? ` ${conversation.handle}` : ""}</Badge>}
                {status && <span className={`rounded px-2 py-0.5 text-xs ${status.tone}`}>{status.label}</span>}
                <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(last.createdAt)}</span>
              </div>
              {lastIn?.note && <p className="mt-1 text-muted-foreground">{lastIn.note}</p>}
              <button type="button" className="mt-1 text-xs underline" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : conversation.key)}>
                {expanded ? "Hide messages" : `Show ${conversation.messages.length} ${conversation.messages.length === 1 ? "message" : "messages"}`}
              </button>
              {expanded && (
                <ol className="mt-2 space-y-2">
                  {conversation.messages.map((message: any) => (
                    <li key={message.id} className={`rounded-md p-2 ${message.direction === "in" ? "bg-muted/40" : "ml-6 border"}`}>
                      <p className="text-xs text-muted-foreground">{message.direction === "in" ? "They wrote" : message.intent === "ai_reply" ? "AI answered" : "You sent"} · {formatDateTime(message.createdAt)}</p>
                      <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

type CreatorListView = {
  template: { subject: string; body: string };
  defaultTemplate: { subject: string; body: string };
  placeholders: string[];
  example: { subject: string; body: string };
  pace: { start: number; step: number; max: number };
  waiting: number;
  imported: number;
  emailed: number;
  todayAllowance: number;
  emailDailyLimit: number;
  pendingListEmails: number;
  maxRows: number;
};

/** A creator list from a creator database: one general email, filled in per creator, sent at a slow start. */
function CreatorList({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const data = useQuery<CreatorListView>({
    queryKey: ["/api/marketing/creators/list", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/creators/list")).json(),
  });
  const [subject, setSubject] = useState<string | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [pace, setPace] = useState<{ start: string; step: string; max: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const view = data.data;
  const subjectText = subject ?? view?.template.subject ?? "";
  const bodyText = body ?? view?.template.body ?? "";
  const paceText = pace ?? (view ? { start: String(view.pace.start), step: String(view.pace.step), max: String(view.pace.max) } : { start: "", step: "", max: "" });
  const refresh = () => { data.refetch(); refreshAll(); };
  const saveTemplate = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/creators/list/settings", { template: { subject: subjectText, body: bodyText }, pace: { start: Number(paceText.start), step: Number(paceText.step), max: Number(paceText.max) } })).json(),
    onSuccess: () => { say("Email and pace saved. New list emails use them."); setSubject(null); setBody(null); setPace(null); data.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not save the email."), "error"),
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose the CSV file first.");
      return (await apiRequest("POST", "/api/marketing/creators/list/import", { csv: await file.text() })).json();
    },
    onSuccess: (result) => {
      say(`${result.imported} creators saved (${result.withEmail} with an email${result.withoutEmail ? `, ${result.withoutEmail} without` : ""}). ${result.duplicates ? `${result.duplicates} were already on your list. ` : ""}${result.unsubscribed ? `${result.unsubscribed} unsubscribed earlier and were left out. ` : ""}${result.queuedToday} emails are in Approvals for today; ${result.waiting} follow on the next days.${result.errors?.length ? ` ${result.errors[0]}` : ""}`);
      setFile(null);
      refresh();
    },
    onError: (error) => say(errorMessage(error, "Could not read the file."), "error"),
  });
  const send = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/creators/list/send", {})).json(),
    onSuccess: (result) => { say(`${result.sent} emails sent.${result.left ? ` ${result.left} still wait in Approvals${result.problems?.[0] ? `: ${result.problems[0]}` : ""}.` : ""}`, result.sent || !result.left ? "ok" : "error"); refresh(); },
    onError: (error) => say(errorMessage(error, "Could not send the emails."), "error"),
  });
  const edited = subject !== null || body !== null || pace !== null;
  return (
    <div className="space-y-4 rounded-md border p-4" data-testid="creator-list">
      <div className="max-w-3xl space-y-1">
        <p className="font-medium">Creator list from a creator database</p>
        <p className="text-sm text-muted-foreground">
          Export creators from a database such as Modash, Influencers.club or HypeAuditor as a CSV file and upload it here. Each creator with an email gets the email below, filled in with their first name, account and topic: no AI, so it costs nothing. The emails start slowly and grow each day, so your domain does not end up in spam, and they wait in Approvals until you send them.
        </p>
      </div>

      {view && (
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge variant="outline" className="font-normal">{view.imported} creators uploaded</Badge>
          <Badge variant="outline" className="font-normal">{view.emailed} emails written</Badge>
          <Badge variant="outline" className="font-normal">{view.waiting} waiting for the next days</Badge>
          <Badge variant="outline" className="font-normal">{view.todayAllowance} more allowed today</Badge>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="list-subject">Subject</Label>
          <Input id="list-subject" value={subjectText} maxLength={150} onChange={(event) => setSubject(event.target.value)} />
          <Label htmlFor="list-body">The general email</Label>
          <Textarea id="list-body" rows={14} value={bodyText} onChange={(event) => setBody(event.target.value)} />
          <p className="text-xs text-muted-foreground">
            Filled in per creator: {(view?.placeholders ?? []).map((key) => `{${key}}`).join(", ")}. Without a first name it says "Hi there". The unsubscribe line and your business address are added to every email.
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1"><Label htmlFor="list-start">First day</Label><Input id="list-start" inputMode="numeric" value={paceText.start} onChange={(event) => setPace({ ...paceText, start: event.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="list-step">More each day</Label><Input id="list-step" inputMode="numeric" value={paceText.step} onChange={(event) => setPace({ ...paceText, step: event.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="list-max">At most a day</Label><Input id="list-max" inputMode="numeric" value={paceText.max} onChange={(event) => setPace({ ...paceText, max: event.target.value })} /></div>
          </div>
          {view && <p className="text-xs text-muted-foreground">The email agent's daily limit ({view.emailDailyLimit} emails, under Settings) also applies: raise it there to send more a day.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!edited || saveTemplate.isPending} onClick={() => saveTemplate.mutate()}>Save email and pace</Button>
            {view && <Button size="sm" variant="ghost" onClick={() => { setSubject(view.defaultTemplate.subject); setBody(view.defaultTemplate.body); }}>Use the suggested email</Button>}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">How it reads for one creator</p>
          {view ? (
            <div className="whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm"><span className="font-medium">{view.example.subject}</span>{"\n\n"}{view.example.body}</div>
          ) : <p className="text-sm text-muted-foreground">Loading…</p>}
          <p className="text-xs text-muted-foreground">Save to see your changes here.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-t pt-4">
        <div className="space-y-1">
          <Label htmlFor="list-file">CSV file (at most {view?.maxRows ?? 5000} creators)</Label>
          <Input id="list-file" type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </div>
        <Button size="sm" disabled={!file || upload.isPending} onClick={() => upload.mutate()}><Upload className="mr-2 h-4 w-4" />{upload.isPending ? "Reading…" : "Upload creators"}</Button>
        <Button size="sm" variant="outline" disabled={!view?.pendingListEmails || send.isPending} onClick={() => send.mutate()}>
          {send.isPending ? "Sending…" : `Send today's list emails (${Math.min(view?.pendingListEmails ?? 0, 50)})`}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">The file needs a username, profile link or email column; name, followers and category are used when present. Creators already on your list or who unsubscribed are left out. Only business emails belong in the file. You can also read and send the emails one by one in Approvals.</p>
    </div>
  );
}

function Leads({ userId, say, refreshAll, aiAvailable }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void; aiAvailable: boolean }) {
  const [showList, setShowList] = useState(false);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(emptyLead);
  const [showForm, setShowForm] = useState(false);
  const [csv, setCsv] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [showYouTube, setShowYouTube] = useState(false);
  const [showInstagram, setShowInstagram] = useState(false);
  const [igHandles, setIgHandles] = useState("");
  const [openLead, setOpenLead] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const [manualDraft, setManualDraft] = useState<string | null>(null);

  const params = new URLSearchParams();
  if (filter) params.set("status", filter);
  if (search.trim()) params.set("q", search.trim());
  const path = `/api/marketing/leads${params.toString() ? `?${params}` : ""}`;
  const leads = useQuery<{ leads: Lead[] }>({
    queryKey: ["/api/marketing/leads", userId, filter, search.trim()],
    queryFn: async () => (await apiRequest("GET", path)).json(),
  });

  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/leads", { ...form, topics: form.topics })).json(),
    onSuccess: (result) => { say(`Added ${result.lead.name} (score ${result.lead.score}).`); setForm(emptyLead); setShowForm(false); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not add the lead."), "error"),
  });
  const lookupInstagram = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/creators/instagram", { handles: igHandles })).json(),
    onSuccess: (result) => {
      const items: Array<{ handle: string; status: string; email?: boolean; error?: string }> = result.results ?? [];
      const parts = items.map((item) => item.status === "added" ? `@${item.handle} added${item.email ? " (with email)" : " (no email in bio)"}` : item.status === "exists" ? `@${item.handle} is already a lead` : item.status === "not_found" ? `@${item.handle} not found (only business and creator accounts can be looked up)` : `@${item.handle}: ${item.error}`);
      say(parts.join(" · ") || "Nothing looked up.", items.some((item) => item.status === "error") ? "error" : "ok");
      if (result.added) setIgHandles("");
      refreshAll();
    },
    onError: (error) => say(errorMessage(error, "The Instagram lookup failed."), "error"),
  });
  const importCsv = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/leads/import", { csv })).json(),
    onSuccess: (result) => {
      const extra = result.errors?.length ? ` Problems: ${result.errors.slice(0, 3).join(" · ")}${result.errors.length > 3 ? " …" : ""}` : "";
      say(`Imported ${result.imported}, skipped ${result.duplicates} duplicates.${extra}`, result.errors?.length ? "error" : "ok");
      if (result.imported) { setCsv(""); setShowImport(false); }
      refreshAll();
    },
    onError: (error) => say(errorMessage(error, "Import failed."), "error"),
  });
  const update = useMutation({
    mutationFn: async (input: Record<string, unknown>) => (await apiRequest("POST", "/api/marketing/leads/update", input)).json(),
    onSuccess: () => refreshAll(),
    onError: (error) => say(errorMessage(error, "Could not update the lead."), "error"),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/marketing/leads/delete", { id })).json(),
    onSuccess: () => { say("Lead and its personal data deleted."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not delete the lead."), "error"),
  });
  const draft = useMutation({
    mutationFn: async (leadId: string) => (await apiRequest("POST", "/api/marketing/leads/draft-message", { leadId, goal: goal || undefined })).json(),
    onSuccess: (result) => { say(result.queued ? "Draft message added to Approvals." : "Draft written (manual mode, not queued). Copy it from below."); setManualDraft(result.queued ? null : result.draft); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not write a draft."), "error"),
  });

  const affiliates = useQuery<{ affiliates: { id: string; creatorName: string; platform: string; status: string; appliedAt: string; leadId: string | null }[] }>({
    queryKey: ["/api/marketing/affiliates", userId],
    enabled: Boolean(openLead),
    queryFn: async () => (await apiRequest("GET", "/api/marketing/affiliates")).json(),
  });
  const invite = useMutation({
    mutationFn: async (leadId: string) => (await apiRequest("POST", "/api/marketing/leads/invite-affiliate", { leadId })).json(),
    onSuccess: (result) => { say(result.queued ? "Creator program invite added to Approvals." : "Invite written (manual mode, not queued). Copy it from below."); setManualDraft(result.queued ? null : result.draft); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not write the invite."), "error"),
  });
  const link = useMutation({
    mutationFn: async (input: { leadId: string; affiliateId: string | null }) => (await apiRequest("POST", "/api/marketing/leads/link-affiliate", input)).json(),
    onSuccess: (result) => { say(result.lead.affiliateId ? "Lead linked to the affiliate application." : "Link removed."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not link the application."), "error"),
  });

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) { say("The file is larger than 1 MB.", "error"); return; }
    setCsv(await file.text());
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-56" placeholder="Search name, email, topic" aria-label="Search leads" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select className={selectClass} aria-label="Filter by status" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">All statuses</option>
          {LEAD_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => { setShowYouTube((value) => !value); setShowImport(false); setShowForm(false); setShowInstagram(false); }}><Search className="mr-2 h-4 w-4" />Find YouTube creators</Button>
          <Button variant="outline" size="sm" onClick={() => { setShowInstagram((value) => !value); setShowYouTube(false); setShowImport(false); setShowForm(false); }}><Search className="mr-2 h-4 w-4" />Instagram creators</Button>
          <Button variant="outline" size="sm" onClick={() => setShowList((value) => !value)}><Upload className="mr-2 h-4 w-4" />Creator list</Button>
          <Button variant="outline" size="sm" onClick={() => { setShowImport((value) => !value); setShowForm(false); setShowYouTube(false); }}><Upload className="mr-2 h-4 w-4" />Import CSV</Button>
          <Button size="sm" onClick={() => { setShowForm((value) => !value); setShowImport(false); }}>Add a lead</Button>
        </div>
      </div>

      {showList && <CreatorList userId={userId} say={say} refreshAll={refreshAll} />}

      <Conversations userId={userId} />

      {showInstagram && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add Instagram creators</CardTitle>
            <CardDescription>Instagram has no search by topic: enter the usernames of business or creator accounts you found. Subveris reads their followers, bio and website through your connected Instagram account, and the business email from their bio if they list one. Instagram does not allow DMs from apps, so creators are contacted by email.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); lookupInstagram.mutate(); }}>
              <div className="flex-1 space-y-1">
                <Label htmlFor="ig-handles">Usernames (up to 10)</Label>
                <Input id="ig-handles" placeholder="@budgetwithlisa, @frugal.family" value={igHandles} onChange={(event) => setIgHandles(event.target.value)} />
              </div>
              <Button type="submit" className="sm:self-end" disabled={lookupInstagram.isPending || !igHandles.trim()}>{lookupInstagram.isPending ? "Looking up…" : "Look up and add"}</Button>
            </form>
          </CardContent>
        </Card>
      )}

      {showForm && (
        <Card>
          <CardHeader><CardTitle className="text-base">Add a lead</CardTitle><CardDescription>Public business contact details only. A person who says no is set to "Do not contact" or deleted.</CardDescription></CardHeader>
          <CardContent>
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
              <Field label="Name" required value={form.name} onChange={(name) => setForm({ ...form, name })} />
              <div className="space-y-1">
                <Label htmlFor="lead-kind">Type</Label>
                <select id="lead-kind" className={`${selectClass} w-full`} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
                  {["creator", "publication", "community", "company", "person"].map((kind) => <option key={kind} value={kind}>{kind}</option>)}
                </select>
              </div>
              <Field label="Business email" type="email" value={form.email} onChange={(email) => setForm({ ...form, email })} />
              <Field label="Website" value={form.website} onChange={(website) => setForm({ ...form, website })} />
              <Field label="Platform (youtube, instagram, …)" value={form.platform} onChange={(platform) => setForm({ ...form, platform })} />
              <Field label="Handle" value={form.handle} onChange={(handle) => setForm({ ...form, handle })} />
              <Field label="Audience size" inputMode="numeric" value={form.audienceSize} onChange={(audienceSize) => setForm({ ...form, audienceSize })} />
              <Field label="Country (2 letters)" value={form.country} onChange={(country) => setForm({ ...form, country })} />
              <Field label="Topics, comma separated" value={form.topics} onChange={(topics) => setForm({ ...form, topics })} className="sm:col-span-2" />
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="lead-notes">Notes</Label>
                <Textarea id="lead-notes" rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" disabled={create.isPending || !form.name.trim()}>{create.isPending ? "Saving…" : "Save lead"}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {showYouTube && <YouTubeSearch say={say} refreshAll={refreshAll} />}

      {showImport && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Import leads from CSV</CardTitle>
            <CardDescription>Columns: name (required), email, website, platform, handle, followers, country, topics, notes. Up to 500 rows; duplicates by email are skipped.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(event) => readFile(event.target.files?.[0])} />
            <Textarea rows={6} aria-label="CSV text" placeholder={"name,email,followers,topics\nBudget Bea,hello@example.be,12000,budgeting;saving"} value={csv} onChange={(event) => setCsv(event.target.value)} />
            <Button disabled={!csv.trim() || importCsv.isPending} onClick={() => importCsv.mutate()}>{importCsv.isPending ? "Importing…" : "Import"}</Button>
          </CardContent>
        </Card>
      )}

      {manualDraft && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Draft message (not queued)</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">{manualDraft}</p>
            <Button size="sm" variant="ghost" onClick={() => setManualDraft(null)}>Close</Button>
          </CardContent>
        </Card>
      )}

      {leads.isLoading ? <p className="text-sm text-muted-foreground">Loading leads…</p> : leads.isError ? (
        <p className="text-sm text-red-700">{errorMessage(leads.error, "Leads could not load.")}</p>
      ) : !leads.data?.leads.length ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">No leads yet. Add creators, newsletters or communities that talk about money, budgeting or apps, or import a CSV.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {leads.data.leads.map((lead) => (
            <Card key={lead.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <button type="button" className="text-left font-medium hover:underline" onClick={() => setOpenLead(openLead === lead.id ? null : lead.id)}>{lead.name}</button>
                    <p className="text-xs text-muted-foreground">
                      {[lead.kind, lead.platform && `${lead.platform}${lead.handle ? ` ${lead.handle}` : ""}`, lead.audienceSize ? `${lead.audienceSize.toLocaleString()} audience` : null, lead.country, lead.source].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {lead.affiliateStatus && <Badge variant="secondary" className="font-normal">Affiliate: {lead.affiliateStatus}</Badge>}
                    <Badge variant="outline" title={lead.scoreReasons.join("\n") || "No scoring signals"} className="tabular-nums">Score {lead.score}</Badge>
                    <select className={selectClass} aria-label={`Status of ${lead.name}`} value={lead.status} onChange={(event) => update.mutate({ id: lead.id, status: event.target.value })}>
                      {LEAD_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                    </select>
                  </div>
                </div>
                {openLead === lead.id && (
                  <div className="space-y-3 border-t pt-3 text-sm">
                    <div className="grid gap-1 text-muted-foreground sm:grid-cols-2">
                      <p>Email: {lead.email ?? "-"}</p>
                      <p>Website: {lead.website ? <a className="underline" href={lead.website} target="_blank" rel="noreferrer noopener">{lead.website}</a> : "-"}</p>
                      <p>Topics: {lead.topics.join(", ") || "-"}</p>
                      <p>Last contacted: {formatDateTime(lead.lastContactedAt)}</p>
                    </div>
                    {lead.scoreReasons.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{lead.scoreReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
                    {lead.notes && <p className="whitespace-pre-wrap">{lead.notes}</p>}
                    <div className="space-y-2 rounded-md border p-3">
                      <p className="font-medium">Creator program</p>
                      {["replied", "negotiating", "won"].includes(lead.status) ? (
                        <Button size="sm" variant="outline" disabled={invite.isPending} onClick={() => invite.mutate(lead.id)}>
                          <Link2 className="mr-2 h-4 w-4" />{invite.isPending ? "Writing…" : "Invite to the creator program"}
                        </Button>
                      ) : (
                        <p className="text-xs text-muted-foreground">Once they answer you (status Replied, Negotiating or Won), you can send them the invite to apply.</p>
                      )}
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="space-y-1">
                          <Label htmlFor={`affiliate-${lead.id}`}>Their affiliate application</Label>
                          <select id={`affiliate-${lead.id}`} className={`${selectClass} w-72 max-w-full`} value={lead.affiliateId ?? ""} disabled={link.isPending || affiliates.isLoading}
                            onChange={(event) => link.mutate({ leadId: lead.id, affiliateId: event.target.value || null })}>
                            <option value="">Not linked</option>
                            {(affiliates.data?.affiliates ?? []).filter((item) => !item.leadId || item.leadId === lead.id).map((item) => (
                              <option key={item.id} value={item.id}>{item.creatorName} · {item.platform} · {item.status}</option>
                            ))}
                          </select>
                        </div>
                        <Link href="/affiliate/admin" className="pb-2 text-xs underline">Review applications</Link>
                      </div>
                      {affiliates.isError && <p className="text-xs text-red-700">{errorMessage(affiliates.error, "Applications could not load.")}</p>}
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <Label htmlFor={`follow-${lead.id}`}>Follow up on</Label>
                        <Input id={`follow-${lead.id}`} type="date" className="w-44" defaultValue={lead.nextFollowUpAt?.slice(0, 10) ?? ""}
                          onBlur={(event) => { const value = event.target.value; if (value !== (lead.nextFollowUpAt?.slice(0, 10) ?? "")) update.mutate({ id: lead.id, nextFollowUpAt: value ? `${value}T09:00:00` : null }); }} />
                      </div>
                      {lead.status !== "do_not_contact" && (
                        <div className="flex flex-1 flex-wrap items-end gap-2">
                          <div className="min-w-[14rem] flex-1 space-y-1">
                            <Label htmlFor={`goal-${lead.id}`}>Goal of the message (optional)</Label>
                            <Input id={`goal-${lead.id}`} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Invite them to the creator program" />
                          </div>
                          <Button size="sm" variant="outline" disabled={!aiAvailable || draft.isPending} title={aiAvailable ? undefined : "AI drafts are off"} onClick={() => draft.mutate(lead.id)}>
                            <Sparkles className="mr-2 h-4 w-4" />{draft.isPending ? "Writing…" : "Draft a message"}
                          </Button>
                        </div>
                      )}
                      <Button size="sm" variant="ghost" className="text-red-700" onClick={() => { if (window.confirm(`Delete ${lead.name} and all their data?`)) remove.mutate(lead.id); }}>
                        <Trash2 className="mr-2 h-4 w-4" />Delete
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function YouTubeSearch({ say, refreshAll }: { say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("BE");
  const [added, setAdded] = useState<Record<string, boolean>>({});
  const search = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/youtube/search", { query, region: region || undefined })).json(),
    onError: (error) => say(errorMessage(error, "YouTube search failed."), "error"),
  });
  const add = useMutation({
    mutationFn: async (channel: any) => (await apiRequest("POST", "/api/marketing/leads", {
      name: channel.name,
      kind: "creator",
      platform: "youtube",
      handle: channel.handle,
      website: channel.url,
      email: channel.email ?? undefined,
      audienceSize: channel.subscribers,
      country: channel.country,
      topics: channel.fitWords?.length ? channel.fitWords.slice(0, 5) : [query],
      source: "youtube_api",
      notes: [channel.fits ? `Fits because their own videos and description mention: ${(channel.fitWords ?? []).join(", ")}.` : null, channel.recentTitles?.length ? `Recent videos: ${channel.recentTitles.slice(0, 3).join(" / ")}` : null, channel.description || null].filter(Boolean).join("\n") || null,
    })).json(),
    onSuccess: (result, channel) => { setAdded((current) => ({ ...current, [channel.channelId]: true })); say(`Added ${result.lead.name} (score ${result.lead.score}).`); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not add the channel."), "error"),
  });
  const recheck = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/creators/recheck")).json(),
    onSuccess: (result: any) => { say(result.checked ? `Checked ${result.checked} saved creators: ${result.kept} still fit, ${result.setAside} set aside as lost.` : "Every saved creator who was not contacted yet is already checked."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not check the saved creators."), "error"),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Find YouTube creators</CardTitle>
        <CardDescription>Searches videos from the last 60 days through the YouTube Data API (uses your Google connection), so you see who makes videos on the topic now. Channels that fit Subveris, get enough views and speak your language come first. A business email is shown when the creator put one in their channel or video descriptions; otherwise look on the channel's About page.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); search.mutate(); }}>
          <div className="min-w-[14rem] flex-1 space-y-1">
            <Label htmlFor="yt-query">Topic</Label>
            <Input id="yt-query" required maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="budgetteren, personal finance, besparen" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="yt-region">Country</Label>
            <Input id="yt-region" className="w-20" maxLength={2} value={region} onChange={(event) => setRegion(event.target.value.toUpperCase())} />
          </div>
          <Button type="submit" disabled={!query.trim() || search.isPending}>{search.isPending ? "Searching…" : "Search"}</Button>
          <Button type="button" variant="outline" disabled={recheck.isPending} onClick={() => recheck.mutate()}>{recheck.isPending ? "Checking…" : "Check saved creators again"}</Button>
        </form>
        {search.data?.channels && (search.data.channels.length === 0 ? <p className="text-sm text-muted-foreground">No channels found.</p> : (
          <ul className="divide-y rounded-md border">
            {search.data.channels.map((channel: any) => (
              <li key={channel.channelId} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <a className="font-medium hover:underline" href={channel.url} target="_blank" rel="noreferrer noopener">{channel.name}</a>
                  <p className="text-xs text-muted-foreground">{[channel.handle, channel.subscribers === null ? "subscribers hidden" : `${channel.subscribers.toLocaleString()} subscribers`, channel.country, `score ${channel.score}`, channel.medianViews !== null && channel.medianViews !== undefined ? `about ${Number(channel.medianViews).toLocaleString()} views per video` : null, channel.lastVideoAt ? `last video ${String(channel.lastVideoAt).slice(0, 10)}` : null, channel.email ? "has a business email" : null].filter(Boolean).join(" · ")}</p>
                  {(channel.enoughViews === false || channel.otherLanguage) && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{[channel.enoughViews === false ? `Fewer views than your minimum of ${Number(channel.minAvgViews).toLocaleString()} per video.` : null, channel.otherLanguage ? "Their videos are in another language." : null].filter(Boolean).join(" ")}</p>}
                  <p className={`mt-1 text-xs ${channel.fits ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>{channel.fits ? `Fits: ${(channel.fitWords ?? []).join(", ")}` : "Does not look like a fit: their videos and description are about something else."}</p>
                  {channel.recentTitles?.length > 0 && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">Recent: {channel.recentTitles.slice(0, 3).join(" / ")}</p>}
                  {channel.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{channel.description}</p>}
                </div>
                <Button size="sm" variant="outline" disabled={channel.alreadyLead || added[channel.channelId] || add.isPending} onClick={() => add.mutate(channel)}>
                  {channel.alreadyLead || added[channel.channelId] ? "In leads" : "Add as lead"}
                </Button>
              </li>
            ))}
          </ul>
        ))}
      </CardContent>
    </Card>
  );
}

function Field({ label, value, onChange, type = "text", required, inputMode, className }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; inputMode?: "numeric"; className?: string }) {
  const id = `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} required={required} inputMode={inputMode} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function Approvals({ userId, say, refreshAll, publishers, reelPublishers }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void; publishers: string[]; reelPublishers: string[] }) {
  const [filter, setFilter] = useState("pending");
  const [schedules, setSchedules] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const actions = useQuery<{ actions: Action[] }>({
    queryKey: ["/api/marketing/actions", userId, filter],
    queryFn: async () => (await apiRequest("GET", `/api/marketing/actions${filter ? `?status=${filter}` : ""}`)).json(),
  });
  const update = useMutation({
    mutationFn: async (input: Record<string, unknown>) => (await apiRequest("POST", "/api/marketing/actions/update", input)).json(),
    onSuccess: (result) => { say(`Saved: ${STATUS_LABELS[result.action.status] ?? result.action.status}.`); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not update the item."), "error"),
  });
  const publish = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/marketing/actions/publish", { id })).json(),
    // 202: Instagram is still processing the video; the hourly job finishes it.
    onSuccess: (result: any) => { say(result?.published ? result?.action?.metadata?.publishNote ?? "Published." : `Not published yet: ${result?.error ?? "the platform is still processing it"} It goes out automatically within the hour.`); refreshAll(); },
    onError: (error) => { say(errorMessage(error, "Publishing failed."), "error"); refreshAll(); },
  });
  const sendEmail = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/marketing/actions/send-email", { id })).json(),
    onSuccess: () => { say("Email sent. The lead is marked as contacted."); refreshAll(); },
    onError: (error) => { say(errorMessage(error, "Sending failed."), "error"); refreshAll(); },
  });
  const sendNewsletter = useMutation({
    mutationFn: async (input: { id: string; test: boolean }) => (await apiRequest("POST", "/api/marketing/actions/send-newsletter", input)).json(),
    onSuccess: (result) => {
      if (result.test) say(`Test sent to ${result.sentTo}.`);
      else if (result.finished) say(`Newsletter sent to ${result.sent} subscribers${result.suppressed ? ` (${result.suppressed} skipped: unsubscribed or bounced)` : ""}.`);
      else say(`Sent to ${result.sent}. ${result.failed ? `${result.failed} failed. ` : ""}${result.remaining ? `${result.remaining} left. ` : ""}Press Send again to continue.`, result.failed ? "error" : "ok");
      refreshAll();
    },
    onError: (error) => { say(errorMessage(error, "Sending failed."), "error"); refreshAll(); },
  });
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); say("Copied. Paste it on the platform, then mark it done here."); }
    catch { say("Copy failed. Select the text and copy it by hand.", "error"); }
  };

  return (
    <div className="space-y-4">
      <select className={selectClass} aria-label="Filter approvals" value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="pending">Waiting for approval</option>
        <option value="approved">Approved</option>
        <option value="executed">Done</option>
        <option value="rejected">Rejected</option>
        <option value="failed">Failed</option>
        <option value="">Everything</option>
      </select>
      {actions.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : actions.isError ? (
        <p className="text-sm text-red-700">{errorMessage(actions.error, "The queue could not load.")}</p>
      ) : !actions.data?.actions.length ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">Nothing here. Write a post or draft a message for a lead to fill the queue.</CardContent></Card>
      ) : actions.data.actions.map((action) => {
        const editable = action.status === "pending" || action.status === "failed";
        const text = edits[action.id] ?? action.body;
        const reel = action.actionType === "reel";
        const platformLabel = reel ? REEL_LABELS[action.platform ?? ""] ?? action.platform : PLATFORM_LABELS[action.platform ?? ""] ?? action.platform;
        const canPublish = Boolean(action.platform) && (reel ? reelPublishers.includes(action.platform!) : publishers.includes(action.platform!));
        return (
          <Card key={action.id}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{action.title}</CardTitle>
                <Badge variant="outline" className="font-normal">{reel && <Film className="mr-1 h-3 w-3" />}{platformLabel ?? "No platform"}</Badge>
                <Badge variant="outline" className="font-normal">{AGENT_LABELS[action.agent] ?? action.agent}</Badge>
                {action.aiGenerated && <Badge variant="secondary" className="font-normal">AI draft: check facts</Badge>}
                <Badge className="font-normal">{STATUS_LABELS[action.status] ?? action.status}</Badge>
              </div>
              <CardDescription>Created {formatDateTime(action.createdAt)}{action.decidedAt ? ` · decided ${formatDateTime(action.decidedAt)}` : ""}{action.executedAt ? ` · done ${formatDateTime(action.executedAt)}` : ""}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {action.lead && <RecipientBox lead={action.lead} />}
              {action.metadata?.review?.reason && (
                <p data-testid="editor-review" className={`rounded-md border px-3 py-2 text-sm ${action.metadata.review.verdict === "hold" ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-muted/40"}`}>
                  <span className="font-medium">{action.metadata.review.verdict === "hold" ? "The editor held this back: " : action.metadata.review.verdict === "rewrite" ? "The editor rewrote this: " : "The editor approved this: "}</span>
                  {String(action.metadata.review.reason)}
                </p>
              )}
              {editable ? (
                <Textarea rows={Math.min(14, Math.max(5, text.split("\n").length + 1))} aria-label={`Text of ${action.title}`} value={text} onChange={(event) => setEdits({ ...edits, [action.id]: event.target.value })} />
              ) : (
                <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">{action.body}</p>
              )}
              {action.campaign && (
                <p className="text-xs text-muted-foreground">
                  Links to Subveris get the campaign tag <code>{action.campaign}</code> when published, sent or copied, so visits and sign-ups show up under Results.
                </p>
              )}
              {action.platform === "tiktok" && Array.isArray(action.metadata?.images) && action.metadata.images.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    {action.metadata.tiktokInbox ? "Sent to your TikTok inbox with these slides. Open TikTok, add a sound and tap Post." : "Slides for this TikTok photo post (open one to save it):"}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {action.metadata.images.map((src: string, index: number) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-md border">
                        <img src={src} alt={`Slide ${index + 1}`} width={54} height={96} loading="lazy" className="h-24 w-[54px] object-cover" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
              {reel && typeof action.metadata?.videoUrl === "string" && (
                <div className="flex flex-wrap items-end gap-3">
                  <video src={action.metadata.videoUrl} controls preload="metadata" playsInline className="h-64 w-36 rounded-md border bg-black object-contain" aria-label={`Video: ${action.title}`} />
                  <div className="space-y-2 text-xs text-muted-foreground">
                    {action.metadata.durationSec ? <p>{Math.round(Number(action.metadata.durationSec))} seconds, 1080×1920</p> : null}
                    <a className="inline-flex items-center gap-1 underline" href={action.metadata.videoUrl} download target="_blank" rel="noreferrer noopener"><Download className="h-3 w-3" />Download the video</a>
                    {action.platform === "tiktok" && <p className="max-w-xs">{action.metadata.tiktokInbox ? "Sent to your TikTok inbox. Open TikTok, paste the caption and tap Post." : "TikTok puts the video in your inbox; you paste the caption and tap Post in the app."}</p>}
                    {action.metadata.igContainerId && action.status === "approved" && <p className="max-w-xs">Instagram is processing the video. It is published within the hour.</p>}
                    {action.metadata.publishNote && <p className="max-w-xs text-amber-700">{action.metadata.publishNote}</p>}
                  </div>
                </div>
              )}
              {action.error && <p className="text-sm text-red-700">{action.error}</p>}
              {action.resultUrl && <a className="inline-flex items-center gap-1 text-sm underline" href={action.resultUrl} target="_blank" rel="noreferrer noopener">View the post<ExternalLink className="h-3 w-3" /></a>}
              <div className="flex flex-wrap gap-2">
                {editable && edits[action.id] !== undefined && edits[action.id] !== action.body && (
                  <Button size="sm" variant="outline" onClick={() => update.mutate({ id: action.id, body: edits[action.id] })}>Save text</Button>
                )}
                {(action.status === "pending" || action.status === "failed") && (
                  <Button size="sm" disabled={update.isPending} onClick={() => update.mutate({ id: action.id, status: "approved", ...(edits[action.id] !== undefined && edits[action.id] !== action.body ? { body: edits[action.id] } : {}) })}>
                    <Check className="mr-2 h-4 w-4" />Approve
                  </Button>
                )}
                {action.status === "approved" && canPublish && (
                  <>
                    <Button size="sm" disabled={publish.isPending} onClick={() => { if (window.confirm(`Publish this ${reel ? "video" : "post"} to ${platformLabel} now?`)) publish.mutate(action.id); }}>
                      <Send className="mr-2 h-4 w-4" />{publish.isPending ? "Publishing…" : `Publish to ${platformLabel}`}
                    </Button>
                    {action.publishAt ? (
                      <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                        <CalendarClock className="h-4 w-4" />Scheduled for {formatDateTime(action.publishAt)}
                        <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: action.id, publishAt: null })}>Cancel schedule</Button>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <Input type="datetime-local" className="w-56" aria-label="Publish at" value={schedules[action.id] ?? ""} onChange={(event) => setSchedules({ ...schedules, [action.id]: event.target.value })} />
                        <Button size="sm" variant="outline" disabled={!schedules[action.id]} onClick={() => update.mutate({ id: action.id, publishAt: new Date(schedules[action.id]).toISOString() })}>
                          <CalendarClock className="mr-2 h-4 w-4" />Schedule
                        </Button>
                      </span>
                    )}
                  </>
                )}
                {action.status === "approved" && action.actionType === "outreach_message" && action.platform === "email" && (
                  <Button size="sm" disabled={sendEmail.isPending} onClick={() => { if (window.confirm("Send this email now? It goes out from your marketing address with an unsubscribe link.")) sendEmail.mutate(action.id); }}>
                    <Mail className="mr-2 h-4 w-4" />{sendEmail.isPending ? "Sending…" : "Send email"}
                  </Button>
                )}
                {action.platform === "newsletter" && (action.status === "pending" || action.status === "approved") && (
                  <Button size="sm" variant="outline" disabled={sendNewsletter.isPending} onClick={() => sendNewsletter.mutate({ id: action.id, test: true })}>
                    <Mail className="mr-2 h-4 w-4" />Send a test to me
                  </Button>
                )}
                {action.platform === "newsletter" && action.status === "approved" && (
                  <Button size="sm" disabled={sendNewsletter.isPending} onClick={() => { if (window.confirm("Send this newsletter to everyone who turned on product news?")) sendNewsletter.mutate({ id: action.id, test: false }); }}>
                    <Send className="mr-2 h-4 w-4" />{sendNewsletter.isPending ? "Sending…" : "Send to subscribers"}
                  </Button>
                )}
                {action.status === "approved" && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => copy(action.trackedBody ?? action.body)}><Copy className="mr-2 h-4 w-4" />{action.trackedBody ? "Copy text with tracked links" : "Copy text"}</Button>
                    {action.actionType !== "seo_task" && (
                      <Input className="w-64" placeholder="Link to the post (optional)" aria-label="Link to the post" value={links[action.id] ?? ""} onChange={(event) => setLinks({ ...links, [action.id]: event.target.value })} />
                    )}
                    <Button size="sm" variant={action.platform === "newsletter" || (action.actionType === "outreach_message" && action.platform === "email") ? "outline" : "default"} onClick={() => update.mutate({ id: action.id, status: "executed", resultUrl: links[action.id] || undefined })}>
                      {action.actionType === "seo_task" ? "Mark as done" : action.actionType === "outreach_message" ? "Mark as sent by hand" : action.platform === "newsletter" ? "Mark as sent by hand" : "Mark as posted"}
                    </Button>
                  </>
                )}
                {["pending", "approved", "failed"].includes(action.status) && (
                  <Button size="sm" variant="ghost" onClick={() => {
                    // Autopilot posts: the reason teaches the writers not to do it again.
                    if (action.metadata?.autopilot === true && action.actionType === "post") {
                      const why = window.prompt("Why do you reject it? The team learns from your answer so it does not happen again. (Optional)", "");
                      if (why === null) return;
                      update.mutate({ id: action.id, status: "rejected", ...(why.trim() ? { note: why.trim() } : {}) });
                      return;
                    }
                    update.mutate({ id: action.id, status: "rejected" });
                  }}><X className="mr-2 h-4 w-4" />Reject</Button>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function ContentWriter({ say, refreshAll, aiAvailable, settings }: { say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void; aiAvailable: boolean; settings: any }) {
  const [platform, setPlatform] = useState<string>("linkedin");
  const [topic, setTopic] = useState("");
  const [angle, setAngle] = useState("");
  const [language, setLanguage] = useState("en");
  const [result, setResult] = useState<{ draft: string; queued: boolean } | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [manualBody, setManualBody] = useState("");
  const agent = platform === "blog" ? "seo" : platform === "newsletter" ? "email" : "content";
  const mode = settings?.[agent]?.mode ?? "approval";

  const generate = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/content/generate", { platform, topic, angle: angle || undefined, language })).json(),
    onSuccess: (data) => { setResult(data); say(data.queued ? "Draft added to Approvals." : "Draft written below (manual mode, not queued)."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not write a draft."), "error"),
  });
  const queueManual = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/actions", { agent, platform, title: manualTitle, body: manualBody })).json(),
    onSuccess: () => { say("Your post was added to Approvals."); setManualTitle(""); setManualBody(""); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not save the post."), "error"),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Draft with AI</CardTitle>
          <CardDescription>{aiAvailable ? `The ${AGENT_LABELS[agent].toLowerCase()} agent is in "${MODE_LABELS[mode]}" mode.` : "AI drafts are off: set GROQ_API_KEY (free) or GEMINI_API_KEY on the server. You can still write posts yourself on the right."}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); generate.mutate(); }}>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="content-platform">Platform</Label>
                <select id="content-platform" className={`${selectClass} w-full`} value={platform} onChange={(event) => setPlatform(event.target.value)}>
                  {PLATFORMS.map((item) => <option key={item} value={item}>{PLATFORM_LABELS[item]}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="content-language">Language</Label>
                <select id="content-language" className={`${selectClass} w-full`} value={language} onChange={(event) => setLanguage(event.target.value)}>
                  <option value="en">English</option><option value="nl">Dutch</option><option value="fr">French</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="content-topic">Topic</Label>
              <Input id="content-topic" required maxLength={300} value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Free trials that turn into paid plans" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="content-angle">Angle or facts to use (optional)</Label>
              <Textarea id="content-angle" rows={3} maxLength={1000} value={angle} onChange={(event) => setAngle(event.target.value)} placeholder="A story from this week, a number you measured yourself…" />
            </div>
            <Button type="submit" disabled={!aiAvailable || !topic.trim() || generate.isPending}><Sparkles className="mr-2 h-4 w-4" />{generate.isPending ? "Writing…" : "Write a draft"}</Button>
          </form>
          {result && !result.queued && <p className="mt-4 whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">{result.draft}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Write it yourself</CardTitle><CardDescription>Goes to the same approval queue, so everything you post is tracked in one place.</CardDescription></CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); queueManual.mutate(); }}>
            <div className="space-y-1">
              <Label htmlFor="manual-title">Title</Label>
              <Input id="manual-title" required maxLength={200} value={manualTitle} onChange={(event) => setManualTitle(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="manual-body">Text for {PLATFORM_LABELS[platform]}</Label>
              <Textarea id="manual-body" required rows={8} value={manualBody} onChange={(event) => setManualBody(event.target.value)} />
            </div>
            <Button type="submit" variant="outline" disabled={!manualTitle.trim() || !manualBody.trim() || queueManual.isPending}>Add to Approvals</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

const CONNECTIONS: { provider: "google" | "linkedin" | "facebook" | "instagram" | "x" | "tiktok"; label: string; covers: string }[] = [
  { provider: "google", label: "Google", covers: "Search Console, Google Analytics 4, YouTube search and uploading reels as YouTube Shorts" },
  { provider: "linkedin", label: "LinkedIn", covers: "Publishing approved posts to your own profile" },
  { provider: "facebook", label: "Facebook", covers: "Publishing approved posts and reels to your Facebook Page" },
  { provider: "instagram", label: "Instagram", covers: "Publishing reels to your Instagram business or creator account (linked to your Facebook Page)" },
  { provider: "x", label: "X", covers: "Publishing approved posts from your X account (uses your X API credits)" },
  { provider: "tiktok", label: "TikTok", covers: "Sending photo posts and reels to your TikTok inbox; you add the caption or a sound and tap Post in the app" },
];

const PROVIDER_NAMES: Record<string, string> = { google: "Google", linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", x: "X", tiktok: "TikTok" };

function Integrations({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const integrations = useQuery<{ integrations: any[]; connections: Record<string, { setupMissing: string | null; account: string | null; status: string; lastError?: string | null }>; facebookPages?: { selected: string | null; pages: { id: string; name: string }[] }; redirectUri: string }>({
    queryKey: ["/api/marketing/integrations", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/integrations")).json(),
  });
  const connect = useMutation({
    mutationFn: async (provider: string) => (await apiRequest("POST", "/api/marketing/oauth/start", { provider })).json(),
    onSuccess: (result) => { rememberMarketingOAuthStart(result.url); window.location.assign(result.url); },
    onError: (error) => say(errorMessage(error, "Could not start the connection."), "error"),
  });
  const disconnectMutation = useMutation({
    mutationFn: async (provider: string) => (await apiRequest("POST", "/api/marketing/integrations/disconnect", { provider })).json(),
    onSuccess: (result) => { say(result.revoked ? "Disconnected and access revoked." : "Disconnected. Also remove Subveris from the account's connected apps to be sure."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not disconnect."), "error"),
  });
  const pickPage = useMutation({
    mutationFn: async (pageId: string) => (await apiRequest("POST", "/api/marketing/integrations/facebook/page", { pageId })).json(),
    onSuccess: (result) => { say(`Posts now go to the Facebook Page ${result.pageName ?? result.pageId}.`); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not switch the Page."), "error"),
  });
  if (integrations.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (integrations.isError) return <p className="text-sm text-red-700">{errorMessage(integrations.error, "Integrations could not load.")}</p>;
  const data = integrations.data!;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Connected accounts</CardTitle>
          <CardDescription>You sign in on the platform's own page (Google, LinkedIn, Facebook, Instagram, X or TikTok). Subveris never sees your password; it stores an encrypted access token you can revoke at any time.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {CONNECTIONS.map((item) => {
            const connection = data.connections?.[item.provider];
            const connected = connection?.status === "connected";
            const problem = connection?.status === "expired" || connection?.status === "error";
            return (
              <div key={item.provider} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{item.label}{connection?.account ? <span className="font-normal text-muted-foreground"> · {connection.account}</span> : null}</p>
                  <p className="text-sm text-muted-foreground">{item.covers}</p>
                  {connection?.setupMissing && <p className="text-xs text-amber-700">{connection.setupMissing}</p>}
                  {problem && <p className="text-xs text-red-700">The connection {connection.status === "expired" ? "expired" : "has an error"}{connection.lastError ? `: ${connection.lastError}` : ""}. Connect again.</p>}
                  {item.provider === "facebook" && connected && (data.facebookPages?.pages.length ?? 0) > 1 && (
                    <label className="mt-2 flex items-center gap-2 text-sm">
                      <span className="text-muted-foreground">Post to</span>
                      <select className="h-9 rounded-md border bg-background px-2 text-sm" value={data.facebookPages?.selected ?? ""} disabled={pickPage.isPending}
                        onChange={(event) => pickPage.mutate(event.target.value)} aria-label="Facebook Page to post to">
                        {data.facebookPages!.pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant={connected ? "outline" : "default"} disabled={Boolean(connection?.setupMissing) || connect.isPending} onClick={() => connect.mutate(item.provider)}>
                    <Link2 className="mr-2 h-4 w-4" />{connected ? "Reconnect" : problem ? "Connect again" : `Connect ${item.label}`}
                  </Button>
                  {(connected || problem) && (
                    <Button size="sm" variant="ghost" className="text-red-700" onClick={() => { if (window.confirm(`Disconnect ${item.label}?`)) disconnectMutation.mutate(item.provider); }}>Disconnect</Button>
                  )}
                </div>
              </div>
            );
          })}
          <p className="pt-3 text-xs text-muted-foreground">Redirect URL to register in each developer console (Google, LinkedIn, Meta, X and TikTok): <code className="rounded bg-muted px-1">{data.redirectUri}</code></p>
        </CardContent>
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        {data.integrations.map((item) => {
          const state = INTEGRATION_STATUS[item.status] ?? INTEGRATION_STATUS.not_built;
          return (
            <Card key={item.provider}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{item.label}</CardTitle>
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${state.tone}`}>{state.label}</span>
                </div>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>{item.canDo}</p>
                <p className="text-muted-foreground">Limit: {item.cannotDo}</p>
                <p className="text-muted-foreground">Needs: {item.needs.join(", ")}</p>
                {item.missingSecrets.length > 0 && !["manual_only", "connected", "not_built", "later_phase"].includes(item.status) && (
                  <p className="text-xs text-muted-foreground">Server secrets not set: {item.missingSecrets.join(", ")}</p>
                )}
                {item.lastError && item.status !== "connected" && <p className="text-xs text-red-700">{item.lastError}</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function ReportError({ error, fallback }: { error: unknown; fallback: string }) {
  const status = (error as any)?.status;
  return (
    <p className="text-sm text-muted-foreground">
      {errorMessage(error, fallback)}
      {status === 409 && <> Open <span className="font-medium">Integrations</span> to connect it.</>}
    </p>
  );
}

function formatPercent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function Analytics({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const [days, setDays] = useState("28");
  const report = <T,>(name: string, path: string) => ({
    queryKey: [`/api/marketing/analytics/${name}`, userId, days],
    queryFn: async (): Promise<T> => (await apiRequest("GET", `/api/marketing/analytics/${path}?days=${days}`)).json(),
    retry: false,
    staleTime: 10 * 60_000,
  });
  const gsc = useQuery<any>(report("search-console", "search-console"));
  const ga = useQuery<any>(report("google-analytics", "google-analytics"));
  const bing = useQuery<any>(report("bing", "bing"));
  const task = useMutation({
    mutationFn: async (item: any) => (await apiRequest("POST", "/api/marketing/actions", {
      agent: "seo",
      platform: "blog",
      title: `SEO: ${item.query}`.slice(0, 200),
      body: `${item.advice}\n\nImpressions: ${item.impressions}, clicks: ${item.clicks}, CTR: ${formatPercent(item.ctr)}, position: ${item.position.toFixed(1)} (last ${days} days).`,
    })).json(),
    onSuccess: () => { say("SEO task added to Approvals."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not add the task."), "error"),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Label htmlFor="analytics-days">Period</Label>
        <select id="analytics-days" className={selectClass} value={days} onChange={(event) => setDays(event.target.value)}>
          <option value="7">Last 7 days</option><option value="28">Last 28 days</option><option value="90">Last 90 days</option>
        </select>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Google Search</CardTitle>
          <CardDescription>{gsc.data ? `${gsc.data.site}, ${gsc.data.startDate} to ${gsc.data.endDate} (Search Console lags 3 days)` : "From Search Console"}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {gsc.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : gsc.isError ? <ReportError error={gsc.error} fallback="Search Console could not load." /> : (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Stat label="Clicks" value={gsc.data.totals.clicks} />
                <Stat label="Impressions" value={gsc.data.totals.impressions} />
                <Stat label="CTR" value={formatPercent(gsc.data.totals.ctr)} />
                <Stat label="Average position" value={gsc.data.totals.position ? gsc.data.totals.position.toFixed(1) : "-"} />
              </div>
              <div>
                <h3 className="mb-2 text-sm font-medium">Opportunities</h3>
                {gsc.data.opportunities.length === 0 ? <p className="text-sm text-muted-foreground">None yet: a query needs at least 30 impressions in this period.</p> : (
                  <ul className="space-y-2">
                    {gsc.data.opportunities.map((item: any) => (
                      <li key={item.query} className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-3 text-sm">
                        <div className="min-w-0 flex-1"><p className="font-medium">{item.query}</p><p className="text-muted-foreground">{item.advice}</p></div>
                        <Button size="sm" variant="outline" disabled={task.isPending} onClick={() => task.mutate(item)}>Add as SEO task</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <ReportTable title="Top queries" rows={gsc.data.queries} nameKey="query" />
              <ReportTable title="Top pages" rows={gsc.data.pages} nameKey="page" />
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Visits (Google Analytics 4)</CardTitle>
          <CardDescription>{ga.data ? `${ga.data.property.name}, last ${ga.data.days} days` : "From GA4. Only visitors who accepted analytics cookies are counted."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {ga.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : ga.isError ? <ReportError error={ga.error} fallback="Google Analytics could not load." /> : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Sessions" value={ga.data.totals.sessions} />
                <Stat label="Users" value={ga.data.totals.users} />
                <Stat label="Key events" value={ga.data.totals.keyEvents} />
              </div>
              <SimpleTable title="By channel" rows={ga.data.channels} />
              <SimpleTable title="By source / medium" rows={ga.data.sources} />
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Bing</CardTitle></CardHeader>
        <CardContent>
          {bing.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : bing.isError ? <ReportError error={bing.error} fallback="Bing could not load." /> : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{bing.data.totals.clicks} clicks from {bing.data.totals.impressions} impressions.</p>
              <ReportTable title="Top queries" rows={bing.data.queries} nameKey="query" />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ReportTable({ title, rows, nameKey }: { title: string; rows: any[]; nameKey: string }) {
  if (!rows?.length) return <p className="text-sm text-muted-foreground">{title}: no data for this period.</p>;
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      <table className="w-full text-sm">
        <thead className="border-b text-left text-muted-foreground">
          <tr><th className="py-2 pr-3 font-medium">{nameKey === "page" ? "Page" : "Query"}</th><th className="py-2 pr-3 text-right font-medium">Clicks</th><th className="py-2 pr-3 text-right font-medium">Impressions</th><th className="py-2 pr-3 text-right font-medium">CTR</th><th className="py-2 text-right font-medium">Position</th></tr>
        </thead>
        <tbody>
          {rows.slice(0, 20).map((row) => (
            <tr key={row[nameKey]} className="border-b last:border-0">
              <td className="max-w-[22rem] truncate py-2 pr-3" title={row[nameKey]}>{nameKey === "page" ? String(row[nameKey]).replace(/^https?:\/\/[^/]+/, "") || "/" : row[nameKey]}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{row.clicks}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{row.impressions}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatPercent(row.ctr)}</td>
              <td className="py-2 text-right tabular-nums">{row.position ? row.position.toFixed(1) : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SimpleTable({ title, rows }: { title: string; rows: { name: string; sessions: number; users: number; keyEvents: number }[] }) {
  if (!rows?.length) return <p className="text-sm text-muted-foreground">{title}: no data for this period.</p>;
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      <table className="w-full text-sm">
        <thead className="border-b text-left text-muted-foreground">
          <tr><th className="py-2 pr-3 font-medium">Name</th><th className="py-2 pr-3 text-right font-medium">Sessions</th><th className="py-2 pr-3 text-right font-medium">Users</th><th className="py-2 text-right font-medium">Key events</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} className="border-b last:border-0">
              <td className="py-2 pr-3">{row.name}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{row.sessions}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{row.users}</td>
              <td className="py-2 text-right tabular-nums">{row.keyEvents}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RUN_STATUS: Record<string, string> = { ok: "Ran", skipped: "Skipped", failed: "Failed" };

function runSummary(run: { status: string; summary: Record<string, any> }, agent: string): string {
  const summary = run.summary ?? {};
  if (run.status !== "ok") return summary.reason ?? "";
  if (agent === "seo") return `${summary.created ?? 0} new suggestions from ${summary.opportunities ?? 0} opportunities (${summary.alreadyQueued ?? 0} already in the queue)${summary.aiDrafts ? `, ${summary.aiDrafts} with an AI rewrite` : ""}.`;
  // Older runs kept the YouTube numbers at the top level; newer runs have a youtube and an instagram part.
  const youtube = summary.youtube ?? (summary.channelsSeen !== undefined ? summary : null);
  const instagram = summary.instagram ?? null;
  const parts: string[] = [];
  if (youtube) {
    const skippedFor = [
      youtube.inactive ? `${youtube.inactive} no recent videos` : null,
      youtube.lowViews ? `${youtube.lowViews} too few views` : null,
      youtube.otherLanguage ? `${youtube.otherLanguage} another language` : null,
      youtube.offTopic ? `${youtube.offTopic} about something else` : null,
      youtube.aiRejected ? `${youtube.aiRejected} dropped by the AI check` : null,
    ].filter(Boolean);
    parts.push(`YouTube: ${youtube.created ?? 0} new (${youtube.withEmail ?? 0} with a business email), ${youtube.alreadyLeads ?? 0} already known, ${youtube.outOfRange ?? 0} outside the subscriber range or hidden${skippedFor.length ? `, ${skippedFor.join(", ")}` : ""}.${youtube.failed ? ` ${youtube.failed}` : youtube.failedQueries?.length ? ` Stopped early at "${youtube.failedQueries[0]}" (YouTube refused).` : ""}`);
  }
  if (instagram?.skipped) {
    parts.push(`Instagram: ${instagram.skipped}`);
  } else if (instagram) {
    parts.push(`Instagram: ${instagram.found ?? 0} accounts found${instagram.fromExamples || instagram.fromMentions || instagram.fromSearch ? ` (${instagram.fromExamples ?? 0} from your example accounts, ${instagram.fromMentions ?? 0} mentioned in their posts, ${instagram.fromSearch ?? 0} from web searches)` : ""}, ${instagram.checked ?? 0} checked${instagram.waiting ? `, ${instagram.waiting} waiting for the next run` : ""}, ${instagram.added ?? 0} new (${instagram.withEmail ?? 0} with a business email), ${instagram.outOfRange ?? 0} outside the follower range${instagram.tooSmall || instagram.tooBig ? ` (${instagram.tooSmall ?? 0} too small, ${instagram.tooBig ?? 0} too big)` : ""}, ${(instagram.inactive ?? 0) + (instagram.offTopic ?? 0) + (instagram.otherLanguage ?? 0)} inactive, off-topic or in another language, ${instagram.lowLikes ?? 0} too few likes, ${instagram.aiRejected ?? 0} dropped by the AI check, ${instagram.notCreatorAccounts ?? 0} not a business or creator account, ${instagram.alreadyLeads ?? 0} already known.${instagram.failed ? ` ${instagram.failed}` : ""}`);
  }
  const drafts = summary.drafts;
  if (drafts?.written) parts.push(`${drafts.waiting ? `${drafts.waiting} first email${drafts.waiting === 1 ? " waits" : "s wait"} in Approvals.` : ""}${drafts.sent ? ` ${drafts.sent} sent.` : ""}`.trim());
  else if (drafts?.note || drafts?.problem) parts.push(drafts.note ?? drafts.problem);
  return parts.length ? parts.join(" ") : `${summary.created ?? 0} new creator leads.`;
}

function Agents({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const agents = useQuery<any>({
    queryKey: ["/api/marketing/agents", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/agents")).json(),
  });
  const [topics, setTopics] = useState<string | null>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [minSubs, setMinSubs] = useState<string | null>(null);
  const [maxSubs, setMaxSubs] = useState<string | null>(null);
  const [minViews, setMinViews] = useState<string | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const [platforms, setPlatforms] = useState<string | null>(null);
  const [minLikes, setMinLikes] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async (agent: string) => (await apiRequest("POST", "/api/marketing/agents/run", { agent })).json(),
    onSuccess: (result) => { say(`${result.run.agent === "seo" ? "SEO agent" : "Creator agent"}: ${RUN_STATUS[result.run.status]}. ${runSummary(result.run, result.run.agent)}`, result.run.status === "failed" ? "error" : "ok"); refreshAll(); },
    onError: (error) => say(errorMessage(error, "The agent could not run."), "error"),
  });
  const saveConfig = useMutation({
    // Fields left alone keep their saved value.
    mutationFn: async () => {
      const saved = agents.data?.influencer?.config ?? {};
      return (await apiRequest("POST", "/api/marketing/agents/config", {
        agent: "influencer",
        queries: topics ?? (saved.queries ?? []).join("\n"),
        region: region ?? saved.region ?? "",
        minSubscribers: minSubs ?? saved.minSubscribers ?? "",
        maxSubscribers: maxSubs ?? saved.maxSubscribers ?? "",
        minAvgViews: minViews ?? saved.minAvgViews ?? "",
        language: language ?? saved.language ?? "",
        platforms: platforms ?? saved.platforms ?? "",
        minAvgLikes: minLikes ?? saved.minAvgLikes ?? "",
      })).json();
    },
    onSuccess: () => { say("Creator search saved."); setTopics(null); setRegion(null); setMinSubs(null); setMaxSubs(null); setMinViews(null); setLanguage(null); setPlatforms(null); setMinLikes(null); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not save."), "error"),
  });
  if (agents.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (agents.isError) return <p className="text-sm text-red-700">{errorMessage(agents.error, "Agents could not load.")}</p>;
  const data = agents.data;
  const config = data.influencer.config;

  const RunList = ({ agent }: { agent: "seo" | "influencer" }) => (
    data[agent].runs.length === 0 ? <p className="text-sm text-muted-foreground">Not run yet.</p> : (
      <ul className="space-y-1 text-sm">
        {data[agent].runs.map((item: any) => (
          <li key={item.id} className="flex flex-wrap gap-x-2">
            <span className="text-muted-foreground">{formatDateTime(item.createdAt)} · {item.trigger === "schedule" ? "weekly job" : "you"}</span>
            <span className={item.status === "failed" ? "text-red-700" : ""}>{RUN_STATUS[item.status]}: {runSummary(item, agent)}</span>
          </li>
        ))}
      </ul>
    )
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Both agents run every Monday morning and only fill your queue or lead list. Nothing is published or sent by them. In Manual mode they only run when you press Run now.</p>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base"><Bot className="mr-2 inline h-4 w-4" />SEO agent</CardTitle>
            <Button size="sm" disabled={run.isPending} onClick={() => run.mutate("seo")}><Play className="mr-2 h-4 w-4" />{run.isPending && run.variables === "seo" ? "Running…" : "Run now"}</Button>
          </div>
          <CardDescription>
            Reads the last 28 days from Search Console, finds queries where a page shows up but few people click, and adds one task per page to Approvals, with the page's current title and (if AI is on) a suggested new title and description.
            Mode: {MODE_LABELS[data.seo.mode]}, up to {data.seo.dailyLimit} suggestions a day.
          </CardDescription>
        </CardHeader>
        <CardContent><RunList agent="seo" /></CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base"><Bot className="mr-2 inline h-4 w-4" />Creator agent (YouTube and Instagram)</CardTitle>
            <Button size="sm" disabled={run.isPending} onClick={() => run.mutate("influencer")}><Play className="mr-2 h-4 w-4" />{run.isPending && run.variables === "influencer" ? "Running…" : "Run now"}</Button>
          </div>
          <CardDescription>
            Searches Instagram, YouTube or both (choose below). On Instagram it finds creators on your topics through Google Search and checks each one through Instagram's official API (followers, bio, recent posts and likes); on YouTube it searches recent videos. Creators who fit go to Leads, scored, with the business email from their channel, video descriptions or bio. Right after the search, up to 10 of them with an email get a personal first email (five are written per AI call) that waits in Approvals; Run now never sends anything. Autopilot runs it weekly, and daily while fewer than 5 creators wait for a first email.
            Mode: {MODE_LABELS[data.influencer.mode]}, up to {data.influencer.dailyLimit} new leads a day.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); saveConfig.mutate(); }}>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="agent-platforms">Where to search</Label>
              <select id="agent-platforms" className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:max-w-xs" value={platforms ?? config.platforms ?? "both"} onChange={(event) => setPlatforms(event.target.value)}>
                <option value="instagram">Instagram only</option>
                <option value="youtube">YouTube only</option>
                <option value="both">Instagram and YouTube</option>
              </select>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="agent-topics">Search topics, one per line (at most 5; used for YouTube and Instagram)</Label>
              <Textarea id="agent-topics" rows={4} placeholder={"subscriptions save money\nbest AI tools\nAI apps review\nbudgeting app\nabonnementen besparen"} value={topics ?? config.queries.join("\n")} onChange={(event) => setTopics(event.target.value)} />
              <p className="text-xs text-muted-foreground">Left empty, it searches the topics shown above. Either way it only keeps creators who posted in the last 60 days, whose recent videos or posts get at least the views or likes below, who speak the language below, and whose own recent videos or posts are about subscriptions, saving money, apps or AI tools; the AI then drops the ones whose audience would not care. New creators with a business email get a first email right away, waiting in Approvals.</p>
            </div>
            <Field label="Country (2 letters, optional)" value={region ?? (config.region ?? "")} onChange={setRegion} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Min subscribers / followers" inputMode="numeric" value={minSubs ?? String(config.minSubscribers)} onChange={setMinSubs} />
              <Field label="Max subscribers / followers" inputMode="numeric" value={maxSubs ?? String(config.maxSubscribers)} onChange={setMaxSubs} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Min views per video (YouTube)" inputMode="numeric" value={minViews ?? String(config.minAvgViews ?? 5000)} onChange={setMinViews} />
              <Field label="Min likes per post (Instagram)" inputMode="numeric" value={minLikes ?? String(config.minAvgLikes ?? 100)} onChange={setMinLikes} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="agent-language">Language they speak</Label>
              <select id="agent-language" className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={language ?? config.language ?? "en"} onChange={(event) => setLanguage(event.target.value)}>
                <option value="en">English</option>
                <option value="nl">Dutch</option>
                <option value="fr">French</option>
                <option value="de">German</option>
                <option value="any">Any language</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="outline" size="sm" disabled={saveConfig.isPending || (topics === null && region === null && minSubs === null && maxSubs === null && minViews === null && language === null && platforms === null && minLikes === null)}>{saveConfig.isPending ? "Saving…" : "Save search"}</Button>
            </div>
          </form>
          <RunList agent="influencer" />
        </CardContent>
      </Card>
    </div>
  );
}

const SUPPRESSION_REASONS: Record<string, string> = { unsubscribed: "Unsubscribed", bounced: "Bounced", complained: "Marked as spam", manual: "Added by you" };

function EmailPanel({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const email = useQuery<any>({
    queryKey: ["/api/marketing/email", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/email")).json(),
  });
  const [block, setBlock] = useState("");
  const add = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/email/suppressions", { email: block })).json(),
    onSuccess: (result) => { say(result.added ? "Address blocked for all marketing email." : "That address was already blocked."); setBlock(""); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not block the address."), "error"),
  });
  const remove = useMutation({
    mutationFn: async (address: string) => (await apiRequest("POST", "/api/marketing/email/suppressions/remove", { email: address })).json(),
    onSuccess: () => { say("Removed from the list."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not remove it."), "error"),
  });
  if (email.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (email.isError) return <p className="text-sm text-red-700">{errorMessage(email.error, "Email settings could not load.")}</p>;
  const data = email.data;
  const setup = data.setup;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Newsletter subscribers" value={data.subscribers} hint="Users who turned on product news in Settings" />
        <Stat label="Outreach emails today" value={`${data.outreachToday} of ${data.outreachDailyLimit}`} hint="Email agent daily limit" />
        <Stat label="Last newsletter" value={data.lastNewsletterAt ? formatDateTime(data.lastNewsletterAt) : "None yet"} hint="At most one a week" />
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sending setup</CardTitle>
          <CardDescription>Outreach: one approved message to one business contact, from Approvals. Newsletter: a Newsletter draft, approved, sent to subscribers only. Every email carries an unsubscribe link and your business address.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>Outreach: {setup.outreachMissing.length ? <span className="text-amber-800">not ready. Add the Supabase secrets {setup.outreachMissing.join(", ")}.</span> : <span className="text-emerald-800">ready.</span>}</p>
          <p>Newsletter: {setup.newsletterMissing.length ? <span className="text-amber-800">not ready. Add the Supabase secrets {setup.newsletterMissing.join(", ")}.</span> : <span className="text-emerald-800">ready.</span>}</p>
          <p className="text-muted-foreground">From: {setup.from ?? "-"} · Replies go to: {setup.replyTo ?? "-"} · Footer address: {setup.senderAddress ?? "-"}</p>
          <p className="text-muted-foreground">
            Bounces and spam complaints: {setup.bounceWebhook
              ? "recorded automatically from Resend."
              : <>not recorded yet. In Resend, add a webhook for email.bounced and email.complained to <code className="break-all">{setup.webhookUrl ?? "(set SUPABASE_URL)"}</code> and save its signing secret as RESEND_WEBHOOK_SECRET.</>}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Suppression list</CardTitle>
          <CardDescription>These addresses never get marketing email. People who unsubscribed, bounced or complained stay on it; only addresses you added yourself can be removed.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); add.mutate(); }}>
            <Input type="email" className="w-72 max-w-full" placeholder="name@example.com" aria-label="Address to block" value={block} onChange={(event) => setBlock(event.target.value)} />
            <Button type="submit" size="sm" variant="outline" disabled={!block.trim() || add.isPending}>Block address</Button>
          </form>
          {data.suppressions.length === 0 ? <p className="text-sm text-muted-foreground">Nobody yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3 font-normal">Address</th><th className="py-1 pr-3 font-normal">Why</th><th className="py-1 pr-3 font-normal">Since</th><th /></tr></thead>
                <tbody>
                  {data.suppressions.map((row: any) => (
                    <tr key={row.email} className="border-t">
                      <td className="py-1.5 pr-3 break-all">{row.email}</td>
                      <td className="py-1.5 pr-3">{SUPPRESSION_REASONS[row.reason] ?? row.reason}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{formatDateTime(row.createdAt)}</td>
                      <td className="py-1.5 text-right">{row.reason === "manual" && <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(row.email)}>Remove</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

type AgentResult = {
  agent: string; created: number; pending: number; kept: number; rejected: number; approvalRate: number | null;
  published: number; doneByHand: number; failed: number; emailsSent: number; visits: number; signups: number; leadsAdded: number;
  runs: { ok: number; skipped: number; failed: number };
};
type ResultsResponse = {
  days: number;
  results: {
    agents: AgentResult[];
    campaigns: { campaign: string; agent: string; actionId: string | null; title: string | null; platform: string | null; visits: number; signups: number }[];
    totals: { visits: number; signups: number; published: number; emailsSent: number };
  };
  ai: {
    calls: number; failed: number; inputTokens: number; outputTokens: number; estimatedCalls: number; estimatedCost: number | null; currency: string | null;
    prices: { inputPerMillion: number; outputPerMillion: number; currency: string } | null;
    byAgent: { agent: string; calls: number; inputTokens: number; outputTokens: number; estimatedCost: number | null }[];
  };
  advice: { agent: string; current: number; suggested: number; direction: "lower" | "raise"; reason: string }[];
  weeklyReport: { enabled: boolean; emailReady: boolean; recent: { weekStart: string; status: string; recipients: number; error: string | null; sentAt: string }[] };
};

function formatMoney(value: number | null, currency: string | null) {
  if (value === null || !currency) return "-";
  return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: value < 1 ? 4 : 2, maximumFractionDigits: value < 1 ? 4 : 2 }).format(value);
}

function Results({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const [days, setDays] = useState<7 | 30>(7);
  const [prices, setPrices] = useState<{ input: string; output: string; currency: string } | null>(null);
  // Shows the new choice at once; goes back to the saved value if saving fails.
  const [reportChoice, setReportChoice] = useState<boolean | null>(null);
  const results = useQuery<ResultsResponse>({
    queryKey: ["/api/marketing/results", userId, days],
    queryFn: async () => (await apiRequest("GET", `/api/marketing/results?days=${days}`)).json(),
  });
  const applyLimit = useMutation({
    mutationFn: async (input: { agent: string; dailyLimit: number }) => (await apiRequest("POST", "/api/marketing/settings", input)).json(),
    onSuccess: (_result, input) => { say(`Daily limit for ${AGENT_LABELS[input.agent] ?? input.agent} set to ${input.dailyLimit}.`); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not change the limit."), "error"),
  });
  const savePrices = useMutation({
    mutationFn: async (input: Record<string, unknown>) => (await apiRequest("POST", "/api/marketing/config/ai-prices", input)).json(),
    onSuccess: (result) => { say(result.prices ? "AI prices saved." : "AI prices removed."); setPrices(null); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not save the prices."), "error"),
  });
  const toggleReport = useMutation({
    mutationFn: async (enabled: boolean) => (await apiRequest("POST", "/api/marketing/config/weekly-report", { enabled })).json(),
    onSuccess: (result) => { say(result.enabled ? "Weekly report turned on." : "Weekly report turned off."); refreshAll(); },
    onError: (error) => { setReportChoice(null); say(errorMessage(error, "Could not change the report setting."), "error"); },
  });
  const sendTest = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/reports/send-test", {})).json(),
    onSuccess: (result) => {
      say(result.resentWeekly ? `This week's report had failed; it is now sent (${result.recipients} ${result.recipients === 1 ? "address" : "addresses"}).` : `Report sent to ${result.sentTo}.`);
      refreshAll();
    },
    onError: (error) => say(errorMessage(error, "Could not send the report."), "error"),
  });

  if (results.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (results.isError || !results.data) return <p className="text-sm text-red-700">{errorMessage(results.error, "Results could not load.")}</p>;
  const { results: data, ai, advice, weeklyReport } = results.data;
  const shownCampaigns = data.campaigns.filter((item) => item.visits || item.signups);
  const priceForm = prices ?? { input: ai.prices ? String(ai.prices.inputPerMillion) : "", output: ai.prices ? String(ai.prices.outputPerMillion) : "", currency: ai.prices?.currency ?? "USD" };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select className={selectClass} aria-label="Period" value={days} onChange={(event) => setDays(event.target.value === "30" ? 30 : 7)}>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
        <p className="text-sm text-muted-foreground">Visits count every opened campaign link. Sign-ups count only new accounts whose visitor allowed marketing cookies, so the real number can be higher.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Visits from campaign links" value={data.totals.visits} />
        <Stat label="Sign-ups from campaign links" value={data.totals.signups} hint="With marketing consent only" />
        <Stat label="Posts published by Subveris" value={data.totals.published} />
        <Stat label="Emails sent" value={data.totals.emailsSent} hint="Outreach and newsletter" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Per agent</CardTitle>
          <CardDescription>Approved counts items you kept (approved, then done or failed). The rate is approved items out of everything you decided in this period.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 pr-3 font-normal">Agent</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">New</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Approved</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Rejected</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Rate</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Published</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">By hand</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Emails</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Leads</th>
                <th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Visits</th>
                <th className="whitespace-nowrap py-1 text-right font-normal">Sign-ups</th>
              </tr>
            </thead>
            <tbody>
              {data.agents.map((item) => (
                <tr key={item.agent} className="border-t">
                  <td className="py-1.5 pr-3">{AGENT_LABELS[item.agent] ?? item.agent}{item.failed ? <span className="ml-2 text-xs text-red-700">{item.failed} failed</span> : null}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.created}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.kept}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.rejected}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.approvalRate === null ? "-" : `${Math.round(item.approvalRate * 100)}%`}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.published}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.doneByHand}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.emailsSent}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.leadsAdded}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{item.visits}</td>
                  <td className="py-1.5 text-right tabular-nums">{item.signups}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Campaigns that brought visitors</CardTitle>
          <CardDescription>Every link to Subveris in a published post or sent email carries utm_campaign=mkt-&lt;agent&gt;-&lt;item&gt;. Posts you share by hand are tracked when you use "Copy text with tracked links".</CardDescription>
        </CardHeader>
        <CardContent>
          {shownCampaigns.length === 0 ? <p className="text-sm text-muted-foreground">No visits from campaign links in this period yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3 font-normal">Item</th><th className="py-1 pr-3 font-normal">Agent</th><th className="whitespace-nowrap py-1 pr-3 text-right font-normal">Visits</th><th className="whitespace-nowrap py-1 text-right font-normal">Sign-ups</th></tr></thead>
                <tbody>
                  {shownCampaigns.map((item) => (
                    <tr key={item.campaign} className="border-t">
                      <td className="py-1.5 pr-3"><span className="block">{item.title ?? "Deleted or older item"}</span><code className="text-xs text-muted-foreground">{item.campaign}</code></td>
                      <td className="py-1.5 pr-3">{AGENT_LABELS[item.agent] ?? item.agent}{item.platform ? ` · ${PLATFORM_LABELS[item.platform] ?? item.platform}` : ""}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{item.visits}</td>
                      <td className="py-1.5 text-right tabular-nums">{item.signups}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daily limit suggestions</CardTitle>
          <CardDescription>Based on the last 30 days, counting only what happened since that limit was last changed. Nothing changes until you press Apply.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {advice.length === 0 ? <p className="text-sm text-muted-foreground">No changes suggested. Suggestions appear after at least 5 to 10 decisions per agent.</p> : advice.map((item) => (
            <div key={item.agent} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{AGENT_LABELS[item.agent] ?? item.agent}: {item.direction === "lower" ? "lower" : "raise"} the daily limit from {item.current} to {item.suggested}</p>
                <p className="text-sm text-muted-foreground">{item.reason}</p>
              </div>
              <Button size="sm" variant="outline" disabled={applyLimit.isPending} onClick={() => applyLimit.mutate({ agent: item.agent, dailyLimit: item.suggested })}>Apply</Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">AI drafts and cost</CardTitle>
          <CardDescription>
            Tokens come from Gemini when it reports them{ai.estimatedCalls ? `; ${ai.estimatedCalls} of ${ai.calls} calls have estimated tokens (text length / 4)` : ""}. The cost is an estimate from the prices you enter: check them on your Google AI billing page.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="AI calls" value={ai.calls} hint={ai.failed ? `${ai.failed} failed` : undefined} />
            <Stat label="Tokens in / out" value={`${ai.inputTokens.toLocaleString("en")} / ${ai.outputTokens.toLocaleString("en")}`} />
            <Stat label="Estimated cost" value={ai.prices ? formatMoney(ai.estimatedCost, ai.currency) : "Enter prices"} />
          </div>
          {ai.byAgent.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {ai.byAgent.map((item) => `${AGENT_LABELS[item.agent] ?? item.agent}: ${item.calls} call${item.calls === 1 ? "" : "s"}${item.estimatedCost !== null ? ` (${formatMoney(item.estimatedCost, ai.currency)})` : ""}`).join(" · ")}
            </p>
          )}
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => { event.preventDefault(); savePrices.mutate({ inputPerMillion: Number(priceForm.input), outputPerMillion: Number(priceForm.output), currency: priceForm.currency }); }}
          >
            <div className="space-y-1">
              <Label htmlFor="price-input">Price per 1M input tokens</Label>
              <Input id="price-input" className="w-40" inputMode="decimal" value={priceForm.input} onChange={(event) => setPrices({ ...priceForm, input: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="price-output">Price per 1M output tokens</Label>
              <Input id="price-output" className="w-40" inputMode="decimal" value={priceForm.output} onChange={(event) => setPrices({ ...priceForm, output: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="price-currency">Currency</Label>
              <select id="price-currency" className={`${selectClass} w-24`} value={priceForm.currency} onChange={(event) => setPrices({ ...priceForm, currency: event.target.value })}>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <Button type="submit" size="sm" variant="outline" disabled={savePrices.isPending || priceForm.input.trim() === "" || priceForm.output.trim() === ""}>Save prices</Button>
            {ai.prices && <Button type="button" size="sm" variant="ghost" disabled={savePrices.isPending} onClick={() => savePrices.mutate({ clear: true })}>Remove prices</Button>}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Weekly report email</CardTitle>
          <CardDescription>Every Monday after the agents run, the admins get the last 7 days by email: results per agent, best campaigns, what waits for you, AI cost and limit suggestions.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {!weeklyReport.emailReady && <p className="text-amber-800">Not ready: add the Supabase secret RESEND_API_KEY.</p>}
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4" checked={reportChoice ?? weeklyReport.enabled} disabled={toggleReport.isPending} onChange={(event) => { setReportChoice(event.target.checked); toggleReport.mutate(event.target.checked); }} />
            Send the weekly report
          </label>
          <Button size="sm" variant="outline" disabled={!weeklyReport.emailReady || sendTest.isPending} onClick={() => sendTest.mutate()}>
            <Mail className="mr-2 h-4 w-4" />{sendTest.isPending ? "Sending…" : "Send this week's report to me now"}
          </Button>
          {weeklyReport.recent.length > 0 && (
            <ul className="space-y-1 text-muted-foreground">
              {weeklyReport.recent.map((item) => (
                <li key={item.weekStart}>Week of {item.weekStart}: {item.status === "sent" ? `sent to ${item.recipients} admin${item.recipients === 1 ? "" : "s"}` : item.status === "failed" ? <span className="text-red-700">failed{item.error ? ` (${item.error})` : ""}</span> : "sending"}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const TASK_LABELS: Record<string, string> = {
  strategy: "Weekly plan",
  newsletter_continue: "Finish sending the newsletter",
  linkedin_post: "LinkedIn post",
  facebook_post: "Facebook post",
  x_post: "X post",
  tiktok_post: "TikTok post",
  viral_formats: "Viral formats for reels",
  reel: "Reel (short video)",
  newsletter: "Newsletter",
  follow_ups: "Follow-ups to leads",
  first_messages: "First messages to new leads",
  seo_scan: "SEO scan",
  creator_scan: "Creator search",
  ai_visibility: "AI visibility check",
  research: "Research desk (statistics with sources)",
  conversion_emails: "Premium email to free users",
  limits: "Daily limits",
};
const PAGE_STATUS: Record<string, { label: string; tone: string }> = {
  ready: { label: "Publishing", tone: "bg-sky-100 text-sky-800 border-sky-200" },
  published: { label: "Live", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  failed: { label: "Failed its checks", tone: "bg-red-100 text-red-800 border-red-200" },
  remove_requested: { label: "Being taken down", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  removed: { label: "Taken down", tone: "bg-muted text-muted-foreground" },
};
const TASK_STATUS: Record<string, { label: string; tone: string }> = {
  done: { label: "Done", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  waiting: { label: "Waits for you", tone: "bg-sky-100 text-sky-800 border-sky-200" },
  skipped: { label: "Not today", tone: "bg-muted text-muted-foreground" },
  failed: { label: "Failed", tone: "bg-red-100 text-red-800 border-red-200" },
  running: { label: "Running", tone: "bg-sky-100 text-sky-800 border-sky-200" },
};

const SOCIAL_CHANNELS = [
  { id: "linkedin", label: "LinkedIn", connected: "Connected: published on your profile." },
  { id: "facebook", label: "Facebook Page", connected: "Connected: published on your Page." },
  { id: "x", label: "X", connected: "Connected: published from your account. Each post uses X API credits; posts carry no links (cheaper)." },
  { id: "tiktok", label: "TikTok", connected: "Connected: slides and caption go to your TikTok inbox. You add a sound and tap Post." },
] as const;

type AutopilotConfigView = {
  enabled: boolean; hold: boolean; autoNewsletter: boolean; autoLimits: boolean; digest: boolean;
  postsPerWeek: number; newsletterEveryDays: number; aiCallsPerRun: number; language: string; topics: string[]; channels: string[];
  seoPages: boolean; seoPagesPerWeek: number; pageTopics: string[]; aiVisibility: boolean; visibilityQuestions: string[];
  reels?: boolean; reelsPerWeek?: number; reelChannels?: string[];
  autoOutreach?: boolean; creatorReplies?: boolean;
};
type AutopilotForm = { postsPerWeek: string; newsletterEveryDays: string; aiCallsPerRun: string; language: string; topics: string; seoPagesPerWeek: string; pageTopics: string; visibilityQuestions: string; reelsPerWeek: string };
const REEL_CHANNELS = [
  { id: "tiktok", label: "TikTok", connected: "Connected: the video goes to your TikTok inbox. You paste the caption and tap Post." },
  { id: "instagram", label: "Instagram Reels", connected: "Connected: published on your Instagram account." },
  { id: "facebook", label: "Facebook Reels", connected: "Connected: published on your Facebook Page." },
  { id: "youtube", label: "YouTube Shorts", connected: "Connected: uploaded to your channel. Google keeps API uploads private until it audits the app; make them public in YouTube Studio." },
] as const;

function autopilotForm(config: AutopilotConfigView): AutopilotForm {
  return {
    postsPerWeek: String(config.postsPerWeek), newsletterEveryDays: String(config.newsletterEveryDays), aiCallsPerRun: String(config.aiCallsPerRun),
    // An api function deployed before a setting existed leaves it out: fall back to the defaults.
    language: config.language ?? "en", topics: (config.topics ?? []).join("\n"), seoPagesPerWeek: String(config.seoPagesPerWeek ?? 2),
    pageTopics: (config.pageTopics ?? []).join("\n"), visibilityQuestions: (config.visibilityQuestions ?? []).join("\n"),
    reelsPerWeek: String(config.reelsPerWeek ?? 2),
  };
}
const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

function AutopilotPanel({ userId, say, refreshAll, openTab }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void; openTab: (tab: string) => void }) {
  const page = useQuery<any>({
    queryKey: ["/api/marketing/autopilot", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/autopilot")).json(),
  });
  const [form, setForm] = useState<AutopilotForm | null>(null);
  const [choice, setChoice] = useState<Partial<Record<"enabled" | "autoNewsletter" | "autoLimits" | "digest" | "linkedin" | "seoPages" | "aiVisibility" | "reels" | "autoOutreach" | "creatorReplies", boolean>>>({});
  const [channelChoice, setChannelChoice] = useState<string[] | null>(null);
  const [reelChannelChoice, setReelChannelChoice] = useState<string[] | null>(null);
  const config: AutopilotConfigView | undefined = page.data?.config;

  useEffect(() => {
    if (config && !form) {
      setForm(autopilotForm(config));
    }
  }, [config, form]);

  const saveConfig = useMutation({
    mutationFn: async (input: Record<string, unknown>) => (await apiRequest("POST", "/api/marketing/autopilot/config", input)).json(),
    onSuccess: (_data, input) => {
      if ("enabled" in input) say(input.enabled ? "Autopilot is on. It runs every day by itself." : "Autopilot is off. Nothing runs by itself any more.");
      else say("Autopilot settings saved.");
      setChoice({});
      setChannelChoice(null);
      setReelChannelChoice(null);
      refreshAll();
    },
    onError: (error) => { setChoice({}); setChannelChoice(null); setReelChannelChoice(null); say(errorMessage(error, "Could not save the Autopilot settings."), "error"); refreshAll(); },
  });
  const linkedin = useMutation({
    mutationFn: async (automatic: boolean) => (await apiRequest("POST", "/api/marketing/settings", { agent: "social", mode: automatic ? "automatic" : "approval" })).json(),
    onSuccess: (_data, automatic) => { setChoice({}); say(automatic ? "Posts from Autopilot now go out without asking you on the connected accounts." : "Posts from Autopilot now wait for your approval."); refreshAll(); },
    onError: (error) => { setChoice({}); say(errorMessage(error, "Could not change the Social agent."), "error"); refreshAll(); },
  });
  const hold = useMutation({
    mutationFn: async (value: boolean) => (await apiRequest("POST", "/api/marketing/autopilot/hold", { hold: value })).json(),
    onSuccess: (_data, value) => { say(value ? "Everything is stopped: nothing is published or sent until you resume." : "Resumed. Publishing and sending work again."); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not change the stop switch."), "error"),
  });
  const runNow = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/autopilot/run")).json(),
    onSuccess: (data: any) => {
      if (data.status === "skipped") say(data.reason, "error");
      else {
        const tasks: any[] = data.tasks ?? [];
        const count = (status: string) => tasks.filter((task) => task.status === status).length;
        say(`Autopilot ran: ${count("done")} done, ${count("waiting")} waiting for you, ${count("failed")} failed.`, count("failed") ? "error" : "ok");
      }
      refreshAll();
    },
    onError: (error) => { say(errorMessage(error, "Autopilot could not run."), "error"); refreshAll(); },
  });
  const takeDown = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/marketing/seo-pages/${id}/remove`)).json(),
    onSuccess: () => { say("The page is taken down on the next publish run (every day at 06:17 UTC)."); refreshAll(); },
    onError: (error) => { say(errorMessage(error, "Could not take the page down."), "error"); refreshAll(); },
  });

  if (page.isLoading || !config || !form) return page.isError ? <ReportError error={page.error} fallback="Autopilot could not load." /> : <p className="text-sm text-muted-foreground">Loading…</p>;
  const data = page.data;
  const enabled = choice.enabled ?? config.enabled;
  const needs = data.needs ?? {};
  const needItems = [
    { count: needs.outreach, label: needs.outreach === 1 ? "message to a lead to approve" : "messages to leads to approve" },
    { count: needs.newsletters, label: needs.newsletters === 1 ? "newsletter to approve" : "newsletters to approve" },
    { count: needs.seo, label: needs.seo === 1 ? "SEO suggestion to review" : "SEO suggestions to review" },
    { count: needs.posts, label: needs.posts === 1 ? "post to approve" : "posts to approve" },
    { count: needs.ready, label: needs.ready === 1 ? "approved item to post or send" : "approved items to post or send" },
  ].filter((item) => item.count);
  const other = (needs.approvals ?? 0) - (needs.outreach ?? 0) - (needs.newsletters ?? 0) - (needs.seo ?? 0) - (needs.posts ?? 0);
  if (other > 0) needItems.push({ count: other, label: other === 1 ? "other item to approve" : "other items to approve" });
  const blockers = (data.preview?.skipped ?? []).filter((item: any) => item.blocker);
  const notToday = (data.preview?.skipped ?? []).filter((item: any) => !item.blocker);
  const formChanged = JSON.stringify(form) !== JSON.stringify(autopilotForm(config));
  const linkedinAutomatic = choice.linkedin ?? data.socialMode === "automatic";

  const connectedChannels: string[] = data.connectedChannels ?? [];
  const channels: string[] = channelChoice ?? config.channels ?? ["linkedin"];
  const toggleChannel = (channel: string, on: boolean) => {
    const next = SOCIAL_CHANNELS.map((item) => item.id).filter((id) => (id === channel ? on : channels.includes(id)));
    setChannelChoice(next);
    saveConfig.mutate({ channels: next });
  };

  const connectedReelChannels: string[] = data.connectedReelChannels ?? [];
  const reelChannels: string[] = reelChannelChoice ?? config.reelChannels ?? ["tiktok", "youtube"];
  const reelsOn = (choice.reels ?? config.reels) === true;
  const toggleReelChannel = (channel: string, on: boolean) => {
    const next = REEL_CHANNELS.map((item) => item.id).filter((id) => (id === channel ? on : reelChannels.includes(id)));
    setReelChannelChoice(next);
    saveConfig.mutate({ reelChannels: next });
  };

  const toggle = (key: "autoNewsletter" | "autoLimits" | "digest" | "seoPages" | "aiVisibility" | "reels" | "autoOutreach" | "creatorReplies", value: boolean) => {
    setChoice({ ...choice, [key]: value });
    saveConfig.mutate({ [key]: value });
  };

  return (
    <div className="space-y-4">
      {config.hold && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span><strong>Everything is stopped.</strong> Nothing is published or sent, by Autopilot or by hand, until you resume.</span>
          <Button size="sm" onClick={() => hold.mutate(false)} disabled={hold.isPending}>Resume</Button>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="h-4 w-4" />Autopilot
              <Badge variant="outline" className={config.hold ? TASK_STATUS.failed.tone : enabled ? TASK_STATUS.done.tone : TASK_STATUS.skipped.tone}>{config.hold ? "Stopped" : enabled ? "On" : "Off"}</Badge>
            </CardTitle>
            <CardDescription className="max-w-2xl">
              Runs {data.schedule}. A manager looks at your connections, queue, leads and results, plans the day and gives each task to the right agent. You get one email with what it did and what needs you.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={enabled ? "outline" : "default"} disabled={saveConfig.isPending} onClick={() => { setChoice({ ...choice, enabled: !enabled }); saveConfig.mutate({ enabled: !enabled }); }}>
              {enabled ? "Turn off" : "Turn on Autopilot"}
            </Button>
            <Button size="sm" variant="outline" disabled={!enabled || config.hold || runNow.isPending} onClick={() => runNow.mutate()}>
              <Play className="mr-2 h-4 w-4" />{runNow.isPending ? "Running… (up to 2 minutes)" : "Run now"}
            </Button>
            {!config.hold && <Button size="sm" variant="destructive" disabled={hold.isPending} onClick={() => hold.mutate(true)}>Stop everything</Button>}
          </div>
        </CardHeader>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What needs you</CardTitle>
            <CardDescription>First emails to new people, the first newsletter and changes to existing pages always wait for you.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {needItems.length ? (
              <ul className="space-y-1">{needItems.map((item) => <li key={item.label}><strong>{item.count}</strong> {item.label}</li>)}</ul>
            ) : <p className="text-muted-foreground">Nothing. Autopilot keeps going.</p>}
            {needs.followUpsDue ? <p className="text-muted-foreground">{needs.followUpsDue === 1 ? "1 lead has" : `${needs.followUpsDue} leads have`} a follow-up date. Replies and conversations stay with you.</p> : null}
            {needs.approvals || needs.ready ? <Button size="sm" variant="outline" onClick={() => openTab("approvals")}>Open Approvals</Button> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Next run</CardTitle>
            <CardDescription>What the manager would do if it ran now.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {data.preview?.tasks?.length ? (
              <ul className="space-y-2">
                {data.preview.tasks.map((task: any) => (
                  <li key={task.kind}><p className="font-medium">{TASK_LABELS[task.kind] ?? task.kind}{task.topic ? `: ${task.topic}` : ""}</p><p className="text-muted-foreground">{task.reason}</p></li>
                ))}
              </ul>
            ) : <p className="text-muted-foreground">Nothing is due right now.</p>}
            {notToday.length > 0 && (
              <details className="text-muted-foreground">
                <summary className="cursor-pointer">Not today ({notToday.length})</summary>
                <ul className="mt-2 space-y-1">{notToday.map((item: any) => <li key={item.kind}>{TASK_LABELS[item.kind] ?? item.kind}: {item.reason}</li>)}</ul>
              </details>
            )}
          </CardContent>
        </Card>
      </div>

      {blockers.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader>
            <CardTitle className="text-base">To let Autopilot do more</CardTitle>
            <CardDescription>Each of these needs a connection or a secret only you can add.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">{blockers.map((item: any) => <li key={item.kind}><strong>{TASK_LABELS[item.kind] ?? item.kind}:</strong> {item.reason}</li>)}</ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">What runs without you</CardTitle>
          <CardDescription>Every agent keeps its daily limit. Stop everything pauses all of it at once.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <fieldset className="space-y-2">
            <legend className="font-medium">Where Autopilot posts</legend>
            <p className="text-muted-foreground">One post per channel on each posting day, all on the same topic, each written for that channel.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {SOCIAL_CHANNELS.map((item) => (
                <label key={item.id} className="flex items-start gap-3 rounded-md border p-3">
                  <input type="checkbox" className="mt-0.5 h-4 w-4" checked={channels.includes(item.id)} disabled={saveConfig.isPending}
                    onChange={(event) => toggleChannel(item.id, event.target.checked)} />
                  <span>
                    <span className="font-medium">{item.label}</span>
                    <span className="block text-muted-foreground">
                      {connectedChannels.includes(item.id) ? item.connected : `Not connected: ${item.id === "tiktok" ? "you get the caption and slides to post yourself" : "you get each post to copy and post yourself"}. Connect it under Integrations.`}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="font-medium">Reels (short videos)</legend>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={reelsOn} disabled={saveConfig.isPending} onChange={(event) => toggle("reels", event.target.checked)} />
              <span>
                <span className="font-medium">Make reels</span>
                <span className="block text-muted-foreground">
                  AI writes a 20 to 40 second script and the voice-over; the reels workflow (GitHub Actions) turns it into a vertical video with real Subveris screens and subtitles. {data.reelsReady === false ? "Needs the GEMINI_API_KEY secret and the reels migration (storage bucket)." : ""}
                </span>
              </span>
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              {REEL_CHANNELS.map((item) => (
                <label key={item.id} className="flex items-start gap-3 rounded-md border p-3">
                  <input type="checkbox" className="mt-0.5 h-4 w-4" checked={reelChannels.includes(item.id)} disabled={saveConfig.isPending}
                    onChange={(event) => toggleReelChannel(item.id, event.target.checked)} />
                  <span>
                    <span className="font-medium">{item.label}</span>
                    <span className="block text-muted-foreground">{connectedReelChannels.includes(item.id) ? item.connected : "Not connected: you download the video and post it yourself. Connect it under Integrations."}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={linkedinAutomatic} disabled={(!connectedChannels.length && !connectedReelChannels.length) || linkedin.isPending}
              onChange={(event) => { setChoice({ ...choice, linkedin: event.target.checked }); linkedin.mutate(event.target.checked); }} />
            <span>
              <span className="font-medium">Publish posts and reels without asking me</span>
              <span className="block text-muted-foreground">{connectedChannels.length || connectedReelChannels.length ? "Sets the Social agent to Automatic, for the connected accounts. Off: posts and reels wait in Approvals. TikTok always ends in your TikTok inbox." : "Connect an account under Integrations first. Until then you get each post to copy and post yourself."}</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={choice.autoNewsletter ?? config.autoNewsletter} disabled={saveConfig.isPending} onChange={(event) => toggle("autoNewsletter", event.target.checked)} />
            <span>
              <span className="font-medium">Send newsletters without asking me</span>
              <span className="block text-muted-foreground">Only to users who turned on product news, and only after you sent the first one yourself{data.newsletterEverSent ? " (done)" : " (not yet)"}. {data.subscribers === 1 ? "1 subscriber" : `${data.subscribers} subscribers`} now.</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={(choice.autoOutreach ?? config.autoOutreach) === true} disabled={saveConfig.isPending} onChange={(event) => toggle("autoOutreach", event.target.checked)} />
            <span>
              <span className="font-medium">Email creators without asking me</span>
              <span className="block text-muted-foreground">First emails and one follow-up to creators who publish a business email, within the Email agent's daily limit. Never to unsubscribed addresses; other leads still wait for you.</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={(choice.creatorReplies ?? config.creatorReplies) === true} disabled={saveConfig.isPending} onChange={(event) => toggle("creatorReplies", event.target.checked)} />
            <span>
              <span className="font-medium">Answer creator replies without asking me</span>
              <span className="block text-muted-foreground">The AI answers questions from the program facts, up to 4 times per conversation. Money, contracts and anything else go to you as a decision (and a call when the phone assistant is on).</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={choice.autoLimits ?? config.autoLimits} disabled={saveConfig.isPending} onChange={(event) => toggle("autoLimits", event.target.checked)} />
            <span>
              <span className="font-medium">Adjust daily limits from the results</span>
              <span className="block text-muted-foreground">Uses the suggestions on the Results tab, between 1 and 20 a day.</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={choice.digest ?? config.digest} disabled={saveConfig.isPending} onChange={(event) => toggle("digest", event.target.checked)} />
            <span>
              <span className="font-medium">Email me every day: what Autopilot did and what needs me</span>
              <span className="block text-muted-foreground">{data.emailReady ? "Only on days when something happened or something waits for you." : "Needs the RESEND_API_KEY secret."}</span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={(choice.seoPages ?? config.seoPages) === true} disabled={saveConfig.isPending} onChange={(event) => toggle("seoPages", event.target.checked)} />
            <span>
              <span className="font-medium">Write and publish new guide pages</span>
              <span className="block text-muted-foreground">
                A cancellation guide for a service that has none yet, written with Google Search and checked against the service's own help pages. It goes live only when the type check, tests, build and SEO audit pass. {data.searchReady ? "" : "Needs the GROQ_API_KEY (free) or GEMINI_API_KEY secret."}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={(choice.aiVisibility ?? config.aiVisibility) === true} disabled={saveConfig.isPending} onChange={(event) => toggle("aiVisibility", event.target.checked)} />
            <span>
              <span className="font-medium">Check every week whether Google's AI cites Subveris</span>
              <span className="block text-muted-foreground">Asks the AI with a web search (Tavily with Groq, or Gemini with Google Search) up to 5 questions and records whether subveris.com is a source. One AI call per question, within the AI budget of a run. {data.searchReady ? "" : "Needs TAVILY_API_KEY with GROQ_API_KEY (both free), or GEMINI_API_KEY."}</span>
            </span>
          </label>

          <form className="grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => {
            event.preventDefault();
            saveConfig.mutate({
              postsPerWeek: Number(form.postsPerWeek), newsletterEveryDays: Number(form.newsletterEveryDays), aiCallsPerRun: Number(form.aiCallsPerRun),
              language: form.language, topics: lines(form.topics), seoPagesPerWeek: Number(form.seoPagesPerWeek),
              pageTopics: lines(form.pageTopics), visibilityQuestions: lines(form.visibilityQuestions), reelsPerWeek: Number(form.reelsPerWeek),
            });
          }}>
            <div className="space-y-1">
              <Label htmlFor="ap-posts">Posting days a week</Label>
              <Input id="ap-posts" type="number" min={0} max={7} value={form.postsPerWeek} onChange={(event) => setForm({ ...form, postsPerWeek: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-newsletter">Newsletter every (days)</Label>
              <Input id="ap-newsletter" type="number" min={14} max={90} value={form.newsletterEveryDays} onChange={(event) => setForm({ ...form, newsletterEveryDays: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-ai">AI drafts per run</Label>
              <Input id="ap-ai" type="number" min={1} max={30} value={form.aiCallsPerRun} onChange={(event) => setForm({ ...form, aiCallsPerRun: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-language">Language</Label>
              <select id="ap-language" className={`${selectClass} w-full`} value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })}>
                <option value="en">English</option><option value="nl">Dutch</option><option value="fr">French</option>
              </select>
            </div>
            <div className="space-y-1 sm:col-span-2 lg:col-span-4">
              <Label htmlFor="ap-topics">Topics for posts and newsletters, one per line</Label>
              <Textarea id="ap-topics" rows={4} value={form.topics} placeholder="Empty: Autopilot uses its own list about subscriptions, plus what people search for on Google." onChange={(event) => setForm({ ...form, topics: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-pages">New guide pages a week</Label>
              <select id="ap-pages" className={`${selectClass} w-full`} value={form.seoPagesPerWeek} onChange={(event) => setForm({ ...form, seoPagesPerWeek: event.target.value })}>
                <option value="1">1</option><option value="2">2</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-reels">Reels a week</Label>
              <select id="ap-reels" className={`${selectClass} w-full`} value={form.reelsPerWeek} onChange={(event) => setForm({ ...form, reelsPerWeek: event.target.value })}>
                {[1, 2, 3, 4, 5, 6, 7].map((value) => <option key={value} value={String(value)}>{value}</option>)}
              </select>
            </div>
            <div className="space-y-1 sm:col-span-2 lg:col-span-4">
              <Label htmlFor="ap-page-topics">Services to write guides for first, one per line</Label>
              <Textarea id="ap-page-topics" rows={3} value={form.pageTopics} placeholder="Empty: services people search for on Google, then a built-in list of popular subscriptions." onChange={(event) => setForm({ ...form, pageTopics: event.target.value })} />
            </div>
            <div className="space-y-1 sm:col-span-2 lg:col-span-4">
              <Label htmlFor="ap-questions">Questions for the AI visibility check, one per line</Label>
              <Textarea id="ap-questions" rows={3} value={form.visibilityQuestions} placeholder="Empty: 5 questions people ask about tracking and cancelling subscriptions." onChange={(event) => setForm({ ...form, visibilityQuestions: event.target.value })} />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <Button type="submit" size="sm" disabled={!formChanged || saveConfig.isPending}>Save</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <SeoPagesCard data={data} enabled={enabled && (choice.seoPages ?? config.seoPages)} takeDown={(id) => takeDown.mutate(id)} busy={takeDown.isPending} />
      <ReelsCard userId={userId} say={say} refreshAll={refreshAll} enabled={reelsOn} />
      <VisibilityCard rows={data.visibility ?? []} enabled={choice.aiVisibility ?? config.aiVisibility} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Run log</CardTitle>
          <CardDescription>The last 14 runs.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {!data.runs?.length && <p className="text-muted-foreground">No runs yet.{enabled ? " The first one is tomorrow morning, or press Run now." : " Turn Autopilot on to start."}</p>}
          {(data.runs ?? []).map((run: any) => (
            <div key={run.id} className="space-y-2 border-b pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{formatDateTime(run.createdAt)}</span>
                <span className="text-muted-foreground">{run.trigger === "admin" ? "Run now" : "Daily run"}</span>
                <Badge variant="outline" className={(TASK_STATUS[run.status] ?? TASK_STATUS.skipped).tone}>{run.status === "done" ? "Finished" : (TASK_STATUS[run.status] ?? TASK_STATUS.skipped).label}</Badge>
                {run.digestSentAt && <span className="text-muted-foreground">Email sent</span>}
              </div>
              {run.error && <p className="text-red-700">{run.error}</p>}
              {run.tasks.length ? (
                <ul className="space-y-1">
                  {run.tasks.map((task: any, index: number) => (
                    <li key={`${task.kind}-${index}`} className="flex flex-wrap items-start gap-2">
                      <Badge variant="outline" className={(TASK_STATUS[task.status] ?? TASK_STATUS.skipped).tone}>{(TASK_STATUS[task.status] ?? TASK_STATUS.skipped).label}</Badge>
                      <span><span className="font-medium">{TASK_LABELS[task.kind] ?? task.kind}:</span> {task.note}{task.url && <> <a className="underline" href={task.url} target="_blank" rel="noreferrer">View</a></>}</span>
                    </li>
                  ))}
                </ul>
              ) : run.status === "done" ? <p className="text-muted-foreground">Nothing was due.</p> : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

const REEL_STATUS: Record<string, { label: string; tone: string }> = {
  ready_to_render: { label: "Waits for the video", tone: "bg-sky-100 text-sky-800 border-sky-200" },
  rendering: { label: "Rendering", tone: "bg-sky-100 text-sky-800 border-sky-200" },
  rendered: { label: "Video ready", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  failed: { label: "Failed", tone: "bg-red-100 text-red-800 border-red-200" },
};

type ViralFormatView = {
  id: string; name: string; hook: string; beats: string[]; onScreenText: string; pacing: string; whyItWorks: string; idea: string;
  lines?: string[]; seconds?: number | null; tone?: string; voice?: string | null;
  source: { url: string; title: string; views: number | null; likes?: number | null; platform: string }; watched: boolean; addedAt: string; usedAt: string | null;
};

const proofOf = (format: ViralFormatView) => (format.source.views ? `${compactViews(format.source.views)} views` : format.source.likes ? `${compactViews(format.source.likes)} likes` : "");
const VIRAL_SOURCE_LABELS: Record<string, string> = { instagram: "Instagram (top reels of hashtags)", youtube: "YouTube Shorts", both: "Instagram and YouTube" };

const compactViews = (views: number) => (views >= 1_000_000 ? `${(views / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : views >= 1000 ? `${Math.round(views / 1000)}k` : String(views));

/** The formats of short videos that went viral, which the reels follow (structure only). */
function ViralFormats({ userId, say }: { userId: string; say: (text: string, tone?: "ok" | "error") => void }) {
  const [examples, setExamples] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<string | null>(null);
  const data = useQuery<{ formats: ViralFormatView[]; checkedAt: string | null; problem: string | null; examples: string[]; accounts?: string[]; next: string | null; canWatch: boolean; youtube: boolean; instagram: boolean; viralSource: string; sourceReady: boolean; blocker: string | null; voices: Record<string, string> }>({
    queryKey: ["/api/marketing/reels/formats", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/reels/formats")).json(),
  });
  const study = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/marketing/reels/formats/run", {})).json(),
    onSuccess: (result) => { say(result.note ?? "Done."); data.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not study the viral videos."), "error"),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/marketing/reels/formats/remove", { id })).json(),
    onSuccess: () => { say("Format removed. The reels will not use it."); data.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not remove the format."), "error"),
  });
  const saveSource = useMutation({
    mutationFn: async (value: string) => (await apiRequest("POST", "/api/marketing/autopilot/config", { viralSource: value })).json(),
    onSuccess: () => { say("Saved. The next weekly look searches there."); data.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not save where to look."), "error"),
  });
  const saveExamples = useMutation({
    mutationFn: async (value: string) => (await apiRequest("POST", "/api/marketing/autopilot/config", { reelExamples: value.split("\n").map((line) => line.trim()).filter(Boolean) })).json(),
    onSuccess: () => { say("Example videos saved. The next run studies them, or press Study viral videos now."); setExamples(null); data.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not save the example videos."), "error"),
  });
  const saveAccounts = useMutation({
    mutationFn: async (value: string) => (await apiRequest("POST", "/api/marketing/autopilot/config", { viralAccounts: value.split("\n").map((line) => line.trim()).filter(Boolean) })).json(),
    onSuccess: () => { say("Accounts saved. The next weekly look reads their reels, or press Study viral videos now. The creator search also looks for creators like them."); setAccounts(null); data.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not save the accounts."), "error"),
  });
  const formats = data.data?.formats ?? [];
  const accountText = accounts ?? (data.data?.accounts ?? []).join("\n");
  const exampleText = examples ?? (data.data?.examples ?? []).join("\n");
  return (
    <div className="space-y-3 rounded-md border p-3" data-testid="viral-formats">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="max-w-2xl space-y-1">
          <p className="font-medium">Viral formats the reels follow</p>
          <p className="text-muted-foreground">
            Once a week the Reels agent finds the reels about subscriptions and money that went viral (official Instagram and YouTube APIs) and writes each one down line by line: the hook, what every line does, the length, the tone of the narrator. Each new reel is a faceless remake of one: same order and length, every line doing the same job, a voice that sounds like the original's, but its own words, Subveris' facts and real Subveris screens. Never the original's exact script, music, voice or footage.
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={study.isPending || (!data.data?.sourceReady && !(data.data?.examples ?? []).length)} onClick={() => study.mutate()}>
          <Sparkles className="mr-2 h-4 w-4" />{study.isPending ? "Studying…" : "Study viral videos now"}
        </Button>
      </div>
      <div className="max-w-md space-y-1">
        <Label htmlFor="viral-source">Where to find viral reels</Label>
        <select id="viral-source" className={`${selectClass} w-full`} value={data.data?.viralSource ?? "instagram"} disabled={!data.data || saveSource.isPending} onChange={(event) => saveSource.mutate(event.target.value)}>
          {Object.entries(VIRAL_SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {data.data?.viralSource !== "youtube" && <p className="text-xs text-muted-foreground">Instagram gives apps the caption and likes of a reel, not the video, so the AI learns the format from the caption and your notes. It reads the accounts below first, then the top posts of hashtags (those are mostly photos).</p>}
      </div>
      {data.data?.blocker && <p className="text-amber-700">{data.data.blocker} Until then it only studies the example videos you add below.</p>}
      {data.data?.problem && <p className="text-amber-700">{data.data.problem}</p>}
      <div className="space-y-1">
        <Label htmlFor="viral-accounts">Instagram accounts to learn from (one per line)</Label>
        <Textarea id="viral-accounts" rows={3} value={accountText} placeholder={"@accountname\nhttps://www.instagram.com/accountname/\nhttps://www.instagram.com/reel/…"} onChange={(event) => setAccounts(event.target.value)} />
        <p className="text-xs text-muted-foreground">Accounts whose reels about money and subscriptions go viral. Each week it reads the latest posts of up to 8 of them (official Business Discovery) and studies their most-liked reels; a reel link you add is studied whatever its likes. Only business and creator accounts can be read. The creator search also looks for creators like these.</p>
        <Button size="sm" variant="outline" disabled={accounts === null || saveAccounts.isPending} onClick={() => saveAccounts.mutate(accountText)}>Save accounts</Button>
      </div>
      <div className="space-y-1">
        <Label htmlFor="reel-examples">Viral videos you want it to learn from (optional, one per line)</Label>
        <Textarea id="reel-examples" rows={3} value={exampleText} placeholder={"https://www.youtube.com/shorts/…\nhttps://www.instagram.com/reel/… - she shows her yearly subscription total, then cancels three apps"} onChange={(event) => setExamples(event.target.value)} />
        <p className="text-xs text-muted-foreground">YouTube links: the AI watches the video. An Instagram reel link on its own is read through its account, like in the box above. TikTok does not let apps open other people's videos, so after a TikTok link write what happens in it (the hook, what is shown, how it ends).</p>
        <Button size="sm" variant="outline" disabled={examples === null || saveExamples.isPending} onClick={() => saveExamples.mutate(exampleText)}>Save example videos</Button>
      </div>
      {data.isLoading ? <p className="text-muted-foreground">Loading…</p> : !formats.length ? (
        <p className="text-muted-foreground">No formats yet. {data.data?.checkedAt ? `Last look: ${formatDateTime(data.data.checkedAt)}.` : "The first look happens on the next Autopilot run with reels on, or press Study viral videos now."}</p>
      ) : (
        <ul className="space-y-2">
          {formats.map((format) => (
            <li key={format.id} className="space-y-1 rounded-md bg-muted/30 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{format.name}</span>
                {data.data?.next === format.id && <Badge className="font-normal">Next reel</Badge>}
                <Badge variant="outline" className="font-normal">{format.watched ? "Watched by the AI" : format.source.platform === "instagram" ? "From the caption or your note" : "From the title or your note"}</Badge>
                {format.usedAt && <span className="text-xs text-muted-foreground">last used {formatDateTime(format.usedAt)}</span>}
              </div>
              <p><span className="text-muted-foreground">Hook: </span>{format.hook}</p>
              <p><span className="text-muted-foreground">Beats: </span>{format.beats.join(" → ")}</p>
              {(format.voice || format.tone) && <p><span className="text-muted-foreground">Voice: </span>{format.voice ? `${format.voice} (${data.data?.voices?.[format.voice] ?? "AI voice"})` : "default"}{format.tone ? `, like the original: ${format.tone}` : ""}{format.seconds ? ` · about ${format.seconds} s` : ""}</p>}
              {!!format.lines?.length && (
                <details>
                  <summary className="cursor-pointer text-muted-foreground">The original, line by line ({format.lines.length})</summary>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5">{format.lines.map((line, index) => <li key={index}>{line}</li>)}</ol>
                </details>
              )}
              {format.idea && <p><span className="text-muted-foreground">Subveris version: </span>{format.idea}</p>}
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <a className="inline-flex items-center gap-1 underline" href={format.source.url} target="_blank" rel="noreferrer noopener">Original{proofOf(format) ? ` (${proofOf(format)})` : ""}<ExternalLink className="h-3 w-3" /></a>
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={remove.isPending} onClick={() => remove.mutate(format.id)}>Don't use this format</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReelsCard({ userId, say, refreshAll, enabled }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void; enabled: boolean }) {
  const [topic, setTopic] = useState("");
  const reels = useQuery<any>({
    queryKey: ["/api/marketing/reels", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/reels")).json(),
  });
  const create = useMutation({
    mutationFn: async (value: string) => (await apiRequest("POST", "/api/marketing/reels/create", { topic: value })).json(),
    onSuccess: () => { setTopic(""); say("Reel script written. The reels workflow renders the video on its next run (08:23 and 14:23 UTC), or start it now under GitHub > Actions > Marketing reels."); reels.refetch(); refreshAll(); },
    onError: (error) => say(errorMessage(error, "Could not write the reel."), "error"),
  });
  const retry = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", "/api/marketing/reels/retry", { id })).json(),
    onSuccess: () => { say("The reel is rendered again on the next run."); reels.refetch(); },
    onError: (error) => say(errorMessage(error, "Could not try the reel again."), "error"),
  });
  const list: any[] = reels.data?.reels ?? [];
  const ready = reels.data?.setup ? reels.data.setup.speech && reels.data.setup.storage : true;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Film className="h-4 w-4" />Reels</CardTitle>
        <CardDescription>
          {enabled ? "Autopilot writes the reels a week you chose." : "Reels from Autopilot are off; you can still make one here."} Each video goes to Approvals, or straight to the connected channels when posts go out without asking you.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <ViralFormats userId={userId} say={say} />
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (topic.trim()) create.mutate(topic.trim()); }}>
          <div className="min-w-[16rem] flex-1 space-y-1">
            <Label htmlFor="reel-topic">Make a reel now about</Label>
            <Input id="reel-topic" value={topic} maxLength={300} placeholder="e.g. Free trials that turn into paid plans" onChange={(event) => setTopic(event.target.value)} />
          </div>
          <Button type="submit" size="sm" disabled={!topic.trim() || create.isPending || !ready}><Sparkles className="mr-2 h-4 w-4" />{create.isPending ? "Writing…" : "Write the reel"}</Button>
        </form>
        {!ready && <p className="text-amber-700">Reels need the GROQ_API_KEY (free, English voices) or GEMINI_API_KEY secret and the marketing-media storage bucket (run the marketing migration).</p>}
        {reels.isLoading ? <p className="text-muted-foreground">Loading…</p> : reels.isError ? (
          <ReportError error={reels.error} fallback="Reels could not load. Run the latest marketing migration." />
        ) : !list.length ? <p className="text-muted-foreground">No reels yet.</p> : (
          <ul className="space-y-3">
            {list.map((reel) => {
              const state = REEL_STATUS[reel.status] ?? REEL_STATUS.ready_to_render;
              return (
                <li key={reel.id} className="flex flex-wrap gap-3 border-b pb-3 last:border-0 last:pb-0">
                  {reel.videoUrl ? (
                    <video src={reel.videoUrl} controls preload="metadata" playsInline className="h-40 w-[90px] rounded-md border bg-black object-contain" aria-label={`Video: ${reel.title}`} />
                  ) : (
                    <div className="flex h-40 w-[90px] items-center justify-center rounded-md border bg-muted/40 text-muted-foreground"><Film className="h-5 w-5" /></div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{reel.title}</span>
                      <Badge variant="outline" className={state.tone}>{state.label}</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      {formatDateTime(reel.createdAt)} · {reel.source === "admin" ? "made by you" : "Autopilot"} · {reel.scenes.length} scenes{reel.durationSec ? ` · ${Math.round(reel.durationSec)} s` : ""} · {(reel.channels ?? []).map((channel: string) => REEL_LABELS[channel] ?? channel).join(", ") || "no channels"}
                    </p>
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">Script</summary>
                      <ol className="mt-1 list-decimal space-y-1 pl-5">
                        {reel.scenes.map((scene: any, index: number) => <li key={index}><span className="font-medium">{scene.caption}</span> <span className="text-muted-foreground">“{scene.voice}”</span></li>)}
                      </ol>
                    </details>
                    {reel.error && <p className="text-red-700">{reel.error}</p>}
                    <div className="flex flex-wrap gap-2">
                      {reel.videoUrl && <a className="inline-flex items-center gap-1 underline" href={reel.videoUrl} download target="_blank" rel="noreferrer noopener"><Download className="h-3 w-3" />Download</a>}
                      {reel.status === "failed" && <Button size="sm" variant="outline" disabled={retry.isPending} onClick={() => retry.mutate(reel.id)}><RotateCw className="mr-2 h-4 w-4" />Try again</Button>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function SeoPagesCard({ data, enabled, takeDown, busy }: { data: any; enabled: boolean; takeDown: (id: string) => void; busy: boolean }) {
  const pages: any[] = data.seoPages?.pages ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">New guide pages</CardTitle>
        <CardDescription>
          The publish workflow on GitHub checks {data.seoPages?.schedule ?? "every day"}, up to {data.config?.seoPagesPerWeek ?? 2} new {data.config?.seoPagesPerWeek === 1 ? "page" : "pages"} a week. {enabled ? (data.seoPages?.notDue ?? "A new page is due on the next run.") : "Turned off."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!pages.length && <p className="text-muted-foreground">No pages yet.</p>}
        {pages.map((item) => {
          const status = PAGE_STATUS[item.status] ?? PAGE_STATUS.failed;
          const live = item.status === "published" || item.status === "remove_requested";
          return (
            <div key={item.id} className="space-y-1 border-b pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={status.tone}>{status.label}</Badge>
                {live ? <a className="font-medium underline" href={item.path} target="_blank" rel="noreferrer">{item.path}</a> : <span className="font-medium">{item.path}</span>}
                <span className="text-muted-foreground">{item.topic} · {formatDateTime(item.createdAt)}</span>
                {(item.status === "published" || item.status === "ready") && (
                  <Button size="sm" variant="outline" className="ml-auto" disabled={busy}
                    onClick={() => { if (window.confirm(`Take ${item.path} off the site? The next publish run removes it.`)) takeDown(item.id); }}>
                    Take down
                  </Button>
                )}
              </div>
              {item.title && <p>{item.title}</p>}
              {item.sources?.length > 0 && (
                <p className="text-muted-foreground">Sources: {item.sources.map((source: any, index: number) => (
                  <span key={source.url}>{index ? ", " : ""}<a className="underline" href={source.url} target="_blank" rel="noreferrer">{source.label}</a></span>
                ))}</p>
              )}
              {item.status === "failed" && item.errors?.length > 0 && (
                <ul className="list-disc pl-5 text-red-700">{item.errors.map((error: string) => <li key={error}>{error}</li>)}</ul>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function VisibilityCard({ rows, enabled }: { rows: any[]; enabled: boolean }) {
  const latestDay = rows.find((row) => row.status === "ok")?.checkedOn ?? null;
  const latest = rows.filter((row) => row.checkedOn === latestDay && row.status === "ok");
  const cited = latest.filter((row) => row.cited).length;
  const named = latest.filter((row) => row.mentioned).length;
  const failed = rows.filter((row) => row.status === "failed").slice(0, 1)[0];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">AI visibility</CardTitle>
        <CardDescription>
          With Tavily and Groq it measures whether subveris.com is among the web results the AI answers from and is named in its answer; with Gemini, Google's AI answers. ChatGPT, Perplexity and other assistants are not measured. {enabled ? "Checked once a week by Autopilot." : "Turned off."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!latest.length && <p className="text-muted-foreground">No check yet.</p>}
        {latest.length > 0 && (
          <>
            <p><strong>{latestDay}:</strong> subveris.com was a source in {cited} of {latest.length} answers; Subveris was named in {named} of {latest.length}.</p>
            <ul className="space-y-2">
              {latest.map((row) => (
                <li key={row.id} className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={row.cited ? TASK_STATUS.done.tone : TASK_STATUS.skipped.tone}>{row.cited ? "Cited" : "Not cited"}</Badge>
                    {row.mentioned && <Badge variant="outline" className={TASK_STATUS.waiting.tone}>Named</Badge>}
                    <span>{row.question}</span>
                  </div>
                  {row.citedUrls?.length > 0 && <p className="text-muted-foreground">Cited page: {row.citedUrls.map((url: string, index: number) => <span key={url}>{index ? ", " : ""}<a className="underline" href={url} target="_blank" rel="noreferrer">{url.replace(/^https:\/\//, "")}</a></span>)}</p>}
                  {row.otherDomains?.length > 0 && <p className="text-muted-foreground">Other sources: {row.otherDomains.join(", ")}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
        {failed && (!latestDay || failed.checkedOn >= latestDay) && <p className="text-red-700">Last problem: {failed.error}</p>}
      </CardContent>
    </Card>
  );
}

function Settings({ settings, say, refreshAll }: { settings: any; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const [limits, setLimits] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async (input: Record<string, unknown>) => (await apiRequest("POST", "/api/marketing/settings", input)).json(),
    onSuccess: () => { say("Settings saved."); refreshAll(); },
    onError: (error) => { say(errorMessage(error, "Could not save settings."), "error"); refreshAll(); },
  });
  if (!settings) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">How much each agent may do</CardTitle>
        <CardDescription>Manual: it only suggests. Approval required: it drafts into the queue and waits for you. Fully automatic is refused until an account that can publish is connected for that agent.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        <p className="pb-3 text-sm text-muted-foreground">Daily limit means: posts published for Content and Social, new suggestions for SEO, new creator leads for Creators, and one-to-one emails sent for Email. The newsletter is capped at one a week.</p>
        {AGENTS.map((agent) => (
          <div key={agent} className="flex flex-wrap items-end gap-3 py-3">
            <p className="w-52 font-medium">{AGENT_LABELS[agent]}</p>
            <div className="space-y-1">
              <Label htmlFor={`mode-${agent}`}>Mode</Label>
              <select id={`mode-${agent}`} className={`${selectClass} w-56`} value={settings[agent]?.mode ?? "approval"} onChange={(event) => save.mutate({ agent, mode: event.target.value })}>
                {Object.entries(MODE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`limit-${agent}`}>Daily limit</Label>
              <Input id={`limit-${agent}`} className="w-24" type="number" min={0} max={100} value={limits[agent] ?? String(settings[agent]?.dailyLimit ?? 5)} onChange={(event) => setLimits({ ...limits, [agent]: event.target.value })} />
            </div>
            {limits[agent] !== undefined && limits[agent] !== String(settings[agent]?.dailyLimit) && (
              <Button size="sm" variant="outline" onClick={() => save.mutate({ agent, dailyLimit: Number(limits[agent]) })}>Save limit</Button>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function AuditLog({ userId }: { userId: string }) {
  const audit = useQuery<{ entries: any[] }>({
    queryKey: ["/api/marketing/audit", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/audit")).json(),
  });
  const rows = useMemo(() => audit.data?.entries ?? [], [audit.data]);
  if (audit.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (audit.isError) return <p className="text-sm text-red-700">{errorMessage(audit.error, "The audit log could not load.")}</p>;
  if (!rows.length) return <Card><CardContent className="p-6 text-sm text-muted-foreground">No changes yet.</CardContent></Card>;
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-muted-foreground">
            <tr><th className="p-3 font-medium">When</th><th className="p-3 font-medium">What</th><th className="p-3 font-medium">Item</th><th className="p-3 font-medium">Details</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b last:border-0 align-top">
                <td className="whitespace-nowrap p-3">{formatDateTime(row.createdAt)}</td>
                <td className="p-3">{row.action}</td>
                <td className="p-3 font-mono text-xs">{row.entity}{row.entityId ? ` ${String(row.entityId).slice(0, 8)}` : ""}</td>
                <td className="p-3 font-mono text-xs text-muted-foreground">{JSON.stringify(row.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** The platforms send the admin back here with ?code&state. The code goes to the API in a POST, never in a logged URL. */
export function MarketingOAuthCallbackPage() {
  usePageMeta({ title: "Connecting… | Subveris admin", description: "Restricted.", canonical: "https://subveris.com/marketing" });
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const [params] = useState(() => new URLSearchParams(typeof window === "undefined" ? "" : window.location.search));
  // The page the platform's answer first landed on, when it was not this one (see marketing-oauth-return.ts).
  const [landedOn] = useState(() => finishMarketingOAuthReturn());
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const sent = useRef(false);

  useEffect(() => {
    const robots = document.head.querySelector("meta[name='robots']");
    robots?.setAttribute("content", "noindex, nofollow");
    // Remove the one-time code from the address bar and history.
    window.history.replaceState(null, "", "/marketing/oauth/callback");
  }, []);

  useEffect(() => {
    if (!user || sent.current) return;
    sent.current = true;
    apiRequest("POST", "/api/marketing/oauth/complete", { state: params.get("state"), code: params.get("code"), error: params.get("error") })
      .then((response) => response.json())
      .then((data) => {
        const text = `${PROVIDER_NAMES[data.provider] ?? "The account"} is connected${data.accountLabel ? ` as ${data.accountLabel}` : ""}.`;
        setResult({ ok: true, text });
        // Go straight back to Integrations with fresh data; the notice shows there.
        window.sessionStorage.setItem(CONNECT_NOTICE_KEY, text);
        void queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0] ?? "").startsWith("/api/marketing") });
        navigate("/marketing?tab=integrations", { replace: true });
      })
      .catch((error) => {
        const wrongPage = landedOn
          ? ` The platform sent you back to ${landedOn} instead of ${MARKETING_OAUTH_CALLBACK_PATH}: check that ${window.location.origin}${MARKETING_OAUTH_CALLBACK_PATH} is an authorized redirect URI of the OAuth client the api function uses.`
          : "";
        setResult({ ok: false, text: `${errorMessage(error, "The connection failed.")}${wrongPage}` });
      });
  }, [user, params, navigate, queryClient, landedOn]);

  return (
    <Shell back={{ href: "/marketing?tab=integrations", label: "Back to Marketing" }}>
      <Card>
        <CardHeader>
          <CardTitle>{result ? (result.ok ? "Connected" : "Not connected") : user ? "Connecting…" : "Sign in first"}</CardTitle>
          <CardDescription>{result?.text ?? (user ? "Saving the connection." : "Sign in with your admin account, then start the connection again.")}</CardDescription>
        </CardHeader>
        <CardContent><Button onClick={() => navigate("/marketing?tab=integrations")}>Back to Integrations</Button></CardContent>
      </Card>
    </Shell>
  );
}

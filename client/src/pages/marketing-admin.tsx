import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, ExternalLink, RotateCw, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";
import { usePageMeta } from "@/lib/usePageMeta";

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
  pending: "Waiting for approval", approved: "Approved, post by hand", rejected: "Rejected", executed: "Done", failed: "Failed",
};
const PLATFORMS = ["linkedin", "x", "instagram", "facebook", "tiktok", "reddit", "youtube", "blog", "newsletter"] as const;
const PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", reddit: "Reddit",
  youtube: "YouTube Shorts", blog: "Blog outline", newsletter: "Newsletter", email: "Email",
};
const INTEGRATION_STATUS: Record<string, { label: string; tone: string }> = {
  connected: { label: "Connected", tone: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  ready_to_connect: { label: "Ready to connect", tone: "bg-sky-100 text-sky-800 border-sky-200" },
  not_configured: { label: "Not set up", tone: "bg-amber-100 text-amber-800 border-amber-200" },
  not_built: { label: "Coming in a later phase", tone: "bg-muted text-muted-foreground" },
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
};
type Action = {
  id: string; agent: string; actionType: string; platform: string | null; title: string; body: string; leadId: string | null;
  status: string; execution: string; aiGenerated: boolean; decidedAt: string | null; decisionNote: string | null;
  executedAt: string | null; resultUrl: string | null; error: string | null; createdAt: string;
};

const emptyLead = { name: "", kind: "creator", email: "", website: "", platform: "", handle: "", audienceSize: "", country: "", topics: "", notes: "" };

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
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const say = (text: string, tone: "ok" | "error" = "ok") => setNotice({ tone, text });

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
  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Marketing</h1>
          <p className="text-sm text-muted-foreground">Leads, drafts and approvals. Nothing is posted or sent without you.</p>
        </div>
        <Button variant="outline" size="sm" onClick={refreshAll}><RotateCw className="mr-2 h-4 w-4" />Refresh</Button>
      </div>

      {notice && (
        <div role="status" className={`flex items-start justify-between gap-3 rounded-md border px-3 py-2 text-sm ${notice.tone === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
          <span>{notice.text}</span>
          <button type="button" aria-label="Close message" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button>
        </div>
      )}

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="leads">Leads</TabsTrigger>
          <TabsTrigger value="approvals">Approvals{data?.actions?.byStatus?.pending ? ` (${data.actions.byStatus.pending})` : ""}</TabsTrigger>
          <TabsTrigger value="content">Write a post</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
        </TabsList>

        <TabsContent value="overview"><Overview data={data} loading={overview.isLoading} /></TabsContent>
        <TabsContent value="leads"><Leads userId={user.id} say={say} refreshAll={refreshAll} aiAvailable={Boolean(data?.ai?.available)} /></TabsContent>
        <TabsContent value="approvals"><Approvals userId={user.id} say={say} refreshAll={refreshAll} /></TabsContent>
        <TabsContent value="content"><ContentWriter say={say} refreshAll={refreshAll} aiAvailable={Boolean(data?.ai?.available)} settings={data?.settings} /></TabsContent>
        <TabsContent value="integrations"><Integrations userId={user.id} /></TabsContent>
        <TabsContent value="settings"><Settings settings={data?.settings} say={say} refreshAll={refreshAll} /></TabsContent>
        <TabsContent value="audit"><AuditLog userId={user.id} /></TabsContent>
      </Tabs>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />Back to the app
      </Link>
      {children}
    </main>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function Overview({ data, loading }: { data: any; loading: boolean }) {
  if (loading || !data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const byStatus = data.leads.byStatus ?? {};
  const actions = data.actions.byStatus ?? {};
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Leads" value={data.leads.total} hint={`${byStatus.qualified ?? 0} qualified, ${byStatus.won ?? 0} won`} />
        <Stat label="Follow-ups due" value={data.leads.followUpsDue} />
        <Stat label="Waiting for approval" value={actions.pending ?? 0} hint={`${actions.approved ?? 0} approved, not yet posted`} />
        <Stat label="Integrations connected" value={`${data.integrations.connected} of ${data.integrations.total}`} />
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Pipeline</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {LEAD_STATUSES.map((status) => (
            <Badge key={status} variant="outline" className="font-normal">{STATUS_LABELS[status]}: {byStatus[status] ?? 0}</Badge>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">What runs today</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>AI drafts: {data.ai.available ? `on (${data.ai.provider}, up to ${data.ai.dailyLimit} a day)` : "off. Set GEMINI_API_KEY on the server to turn them on."}</p>
          <p>Publishing: no account is connected yet, so approved posts are copied and posted by you, then marked done here. Connecting accounts is Phase 2 (see docs/marketing-platform-plan.md).</p>
        </CardContent>
      </Card>
    </div>
  );
}

function Leads({ userId, say, refreshAll, aiAvailable }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void; aiAvailable: boolean }) {
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(emptyLead);
  const [showForm, setShowForm] = useState(false);
  const [csv, setCsv] = useState("");
  const [showImport, setShowImport] = useState(false);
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
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { setShowImport((value) => !value); setShowForm(false); }}><Upload className="mr-2 h-4 w-4" />Import CSV</Button>
          <Button size="sm" onClick={() => { setShowForm((value) => !value); setShowImport(false); }}>Add a lead</Button>
        </div>
      </div>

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

function Field({ label, value, onChange, type = "text", required, inputMode, className }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; inputMode?: "numeric"; className?: string }) {
  const id = `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} required={required} inputMode={inputMode} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function Approvals({ userId, say, refreshAll }: { userId: string; say: (text: string, tone?: "ok" | "error") => void; refreshAll: () => void }) {
  const [filter, setFilter] = useState("pending");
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
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); say("Copied. Paste it on the platform, then mark it done here."); }
    catch { say("Copy failed. Select the text and copy it by hand.", "error"); }
  };

  return (
    <div className="space-y-4">
      <select className={selectClass} aria-label="Filter approvals" value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="pending">Waiting for approval</option>
        <option value="approved">Approved, post by hand</option>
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
        return (
          <Card key={action.id}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{action.title}</CardTitle>
                <Badge variant="outline" className="font-normal">{PLATFORM_LABELS[action.platform ?? ""] ?? action.platform ?? "No platform"}</Badge>
                <Badge variant="outline" className="font-normal">{AGENT_LABELS[action.agent] ?? action.agent}</Badge>
                {action.aiGenerated && <Badge variant="secondary" className="font-normal">AI draft: check facts</Badge>}
                <Badge className="font-normal">{STATUS_LABELS[action.status] ?? action.status}</Badge>
              </div>
              <CardDescription>Created {formatDateTime(action.createdAt)}{action.decidedAt ? ` · decided ${formatDateTime(action.decidedAt)}` : ""}{action.executedAt ? ` · done ${formatDateTime(action.executedAt)}` : ""}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {editable ? (
                <Textarea rows={Math.min(14, Math.max(5, text.split("\n").length + 1))} aria-label={`Text of ${action.title}`} value={text} onChange={(event) => setEdits({ ...edits, [action.id]: event.target.value })} />
              ) : (
                <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">{action.body}</p>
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
                {action.status === "approved" && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => copy(action.body)}><Copy className="mr-2 h-4 w-4" />Copy text</Button>
                    <Input className="w-64" placeholder="Link to the post (optional)" aria-label="Link to the post" value={links[action.id] ?? ""} onChange={(event) => setLinks({ ...links, [action.id]: event.target.value })} />
                    <Button size="sm" onClick={() => update.mutate({ id: action.id, status: "executed", resultUrl: links[action.id] || undefined })}>Mark as posted</Button>
                  </>
                )}
                {["pending", "approved", "failed"].includes(action.status) && (
                  <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: action.id, status: "rejected" })}><X className="mr-2 h-4 w-4" />Reject</Button>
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
          <CardDescription>{aiAvailable ? `The ${AGENT_LABELS[agent].toLowerCase()} agent is in "${MODE_LABELS[mode]}" mode.` : "AI drafts are off: set GEMINI_API_KEY on the server. You can still write posts yourself on the right."}</CardDescription>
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

function Integrations({ userId }: { userId: string }) {
  const integrations = useQuery<{ integrations: any[] }>({
    queryKey: ["/api/marketing/integrations", userId],
    queryFn: async () => (await apiRequest("GET", "/api/marketing/integrations")).json(),
  });
  if (integrations.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (integrations.isError) return <p className="text-sm text-red-700">{errorMessage(integrations.error, "Integrations could not load.")}</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Accounts connect through each platform's own sign-in (OAuth). Subveris never asks for your passwords. The connect buttons arrive in Phase 2.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {integrations.data?.integrations.map((item) => {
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
                {item.missingSecrets.length > 0 && item.status !== "manual_only" && (
                  <p className="text-xs text-muted-foreground">Server secrets not set: {item.missingSecrets.join(", ")}</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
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

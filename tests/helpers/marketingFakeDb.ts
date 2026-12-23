import { AI_DAILY_CALL_LIMIT } from "../../supabase/functions/api/marketing";

// ---------------------------------------------------------------------------
// In-memory stand-in for the parts of supabase-js the module uses.
// ---------------------------------------------------------------------------
type Row = Record<string, any>;

export function makeMarketingFakeDb(options: { aiCallsLeft?: number } = {}) {
  let idCounter = 0;
  let aiCallsLeft = options.aiCallsLeft ?? AI_DAILY_CALL_LIMIT;
  const tables: Record<string, Row[]> = {
    marketing_leads: [],
    marketing_actions: [],
    marketing_settings: ["content", "social", "seo", "leads", "influencer", "email"].map((agent) => ({ agent, mode: "approval", daily_limit: 5, config: {} })),
    marketing_integrations: [],
    marketing_audit_log: [],
    marketing_oauth_states: [],
    marketing_suppressions: [],
    marketing_email_sends: [],
    marketing_agent_runs: [],
    notification_preferences: [],
    affiliates: [],
    marketing_ai_calls: [],
    marketing_config: [],
    marketing_reports: [],
    marketing_campaign_visits: [],
    marketing_signup_attributions: [],
    marketing_autopilot_runs: [],
    marketing_seo_pages: [],
    marketing_ai_visibility: [],
    marketing_voice_calls: [],
    marketing_decisions: [],
    marketing_reels: [],
    marketing_messages: [],
    affiliate_program_settings: [],
    user_subscriptions: [],
    subscriptions: [],
    marketing_conversion_emails: [],
  };
  // Each id gets its own first block, like real random uuids (campaign tags use it).
  const uuid = () => {
    const n = ++idCounter;
    return `${(0xa0000000 + n).toString(16)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
  };
  const withDefaults = (table: string, row: Row): Row => {
    const now = new Date().toISOString();
    if (table === "marketing_leads") return { id: uuid(), status: "new", topics: [], score_reasons: [], created_at: now, updated_at: now, last_contacted_at: null, next_follow_up_at: null, ...row };
    if (table === "marketing_actions") return { id: uuid(), created_at: now, updated_at: now, publish_at: null, executed_at: null, ...row };
    if (table === "marketing_audit_log") return { id: ++idCounter, created_at: now, ...row };
    if (table === "marketing_email_sends") return { id: uuid(), status: "sending", created_at: now, updated_at: now, user_id: null, lead_id: null, provider_message_id: null, error: null, ...row };
    if (table === "marketing_agent_runs") return { id: uuid(), created_at: now, summary: {}, ...row };
    if (table === "marketing_suppressions") return { created_at: now, source: null, ...row };
    if (table === "marketing_ai_calls") return { id: uuid(), created_at: now, input_tokens: 0, output_tokens: 0, tokens_estimated: true, ...row };
    if (table === "marketing_reports") return { id: uuid(), created_at: now, updated_at: now, recipients: 0, summary: {}, error: null, ...row };
    if (table === "marketing_signup_attributions") return { created_at: now, ...row };
    if (table === "marketing_conversion_emails") return { status: "sending", provider_message_id: null, error: null, created_at: now, updated_at: now, ...row };
    if (table === "marketing_autopilot_runs") return { id: uuid(), created_at: now, updated_at: now, tasks: [], summary: {}, error: null, digest_sent_at: null, ...row };
    if (table === "marketing_seo_pages") return { id: uuid(), created_at: now, updated_at: now, guide: null, errors: [], commit_sha: null, published_at: null, removed_at: null, remove_requested_by: null, ...row };
    if (table === "marketing_voice_calls") return { id: uuid(), created_at: now, updated_at: now, kind: null, reason: null, alert_key: null, merged_into: null, twilio_call_sid: null, verified: false, pin_attempts: 0, turns: 0, transcript: [], summary: null, error: null, ended_at: null, ...row };
    if (table === "marketing_decisions") return { id: uuid(), created_at: now, updated_at: now, status: "open", details: null, lead_id: null, conversation_id: null, decision: null, decided_via: null, metadata: {}, decided_at: null, ...row };
    if (table === "marketing_messages") return { id: uuid(), created_at: now, updated_at: now, lead_id: null, from_email: null, subject: null, provider_id: null, message_id: null, status: "received", intent: null, summary: null, note: null, action_id: null, decision_id: null, attempts: 0, ...row };
    if (table === "marketing_reels") return { id: uuid(), created_at: now, updated_at: now, status: "ready_to_render", source: "autopilot", channels: [], video_path: null, video_url: null, duration_sec: null, bytes: null, render_attempts: 0, render_started_at: null, error: null, rendered_at: null, ...row };
    if (table === "marketing_ai_visibility") return { id: uuid(), created_at: now, mentioned: false, cited: false, cited_urls: [], other_domains: [], error: null, model: null, ...row };
    return { ...row };
  };
  // Unique keys of the real tables.
  const uniqueEmailClash = (table: string, row: Row, selfId?: string, list: Row[] = tables[table]) => {
    const others = list.filter((other) => other !== row && (selfId === undefined || other.id !== selfId));
    if (table === "marketing_leads") {
      return (row.email && others.some((other) => other.email && other.email.toLowerCase() === String(row.email).toLowerCase()))
        || (row.youtube_channel_id && others.some((other) => other.youtube_channel_id === row.youtube_channel_id));
    }
    if (table === "marketing_suppressions") return others.some((other) => other.email === row.email);
    if (table === "marketing_email_sends") return others.some((other) => other.action_id === row.action_id && other.recipient_email === row.recipient_email);
    if (table === "marketing_reports") return others.some((other) => other.week_start === row.week_start);
    if (table === "marketing_signup_attributions") return others.some((other) => other.user_id === row.user_id);
    if (table === "marketing_conversion_emails") return others.some((other) => other.user_id === row.user_id);
    // Partial unique index: one scheduled run per day.
    if (table === "marketing_autopilot_runs") return row.trigger === "schedule" && others.some((other) => other.trigger === "schedule" && other.day === row.day);
    // Partial unique index: a path is live (or on its way) only once.
    if (table === "marketing_seo_pages") {
      const live = (item: Row) => ["ready", "published", "remove_requested"].includes(item.status);
      return live(row) && others.some((other) => live(other) && other.path === row.path);
    }
    return false;
  };

  function from(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: any = null;
    let onConflict = "";
    let returning = false;
    let orderBy: { col: string; asc: boolean }[] = [];
    let limit = Infinity;
    const run = () => {
      const list = tables[table];
      if (op === "insert") {
        // Arrays insert all or nothing, like one SQL statement.
        const rows = (Array.isArray(payload) ? payload : [payload]).map((item: Row) => withDefaults(table, item));
        const staged = [...list];
        for (const row of rows) {
          if (uniqueEmailClash(table, row, undefined, staged)) return { data: null, error: { code: "23505", message: "duplicate" } };
          staged.push(row);
        }
        list.push(...rows);
        return { data: returning ? rows.map((row: Row) => ({ ...row })) : null, error: null };
      }
      if (op === "upsert") {
        const existing = list.find((row) => row[onConflict] === payload![onConflict]);
        if (existing) Object.assign(existing, payload);
        else list.push(withDefaults(table, payload!));
        return { data: null, error: null };
      }
      const matched = list.filter((row) => filters.every((filter) => filter(row)));
      if (op === "update") {
        for (const row of matched) {
          if (uniqueEmailClash(table, { ...row, ...payload }, row.id, list.filter((other) => other !== row))) return { data: null, error: { code: "23505", message: "duplicate" } };
        }
        matched.forEach((row) => Object.assign(row, payload));
        return { data: returning ? matched.map((row) => ({ ...row })) : null, error: null };
      }
      if (op === "delete") {
        tables[table] = list.filter((row) => !matched.includes(row));
        return { data: returning ? matched : null, error: null };
      }
      let rows = matched.map((row) => ({ ...row }));
      for (const { col, asc } of [...orderBy].reverse()) {
        rows = rows.sort((a, b) => (a[col] === b[col] ? 0 : (a[col] > b[col] ? 1 : -1) * (asc ? 1 : -1)));
      }
      return { data: rows.slice(0, limit), error: null };
    };
    const query: any = {
      select: () => { if (op !== "select") returning = true; return query; },
      insert: (row: Row) => { op = "insert"; payload = row; return query; },
      update: (row: Row) => { op = "update"; payload = row; return query; },
      delete: () => { op = "delete"; return query; },
      upsert: (row: Row, opts: { onConflict: string }) => { op = "upsert"; payload = row; onConflict = opts.onConflict; return query; },
      eq: (col: string, value: unknown) => { filters.push((row) => row[col] === value); return query; },
      neq: (col: string, value: unknown) => { filters.push((row) => row[col] !== value); return query; },
      in: (col: string, values: unknown[]) => { filters.push((row) => values.includes(row[col])); return query; },
      is: (col: string, value: unknown) => { filters.push((row) => (row[col] ?? null) === value); return query; },
      lt: (col: string, value: any) => { filters.push((row) => row[col] != null && row[col] < value); return query; },
      lte: (col: string, value: any) => { filters.push((row) => row[col] != null && row[col] <= value); return query; },
      gte: (col: string, value: any) => { filters.push((row) => row[col] != null && row[col] >= value); return query; },
      order: (col: string, opts?: { ascending?: boolean }) => { orderBy.push({ col, asc: opts?.ascending !== false }); return query; },
      limit: (n: number) => { limit = n; return query; },
      single: async () => {
        const result = run();
        const rows = Array.isArray(result.data) ? result.data : [];
        if (result.error) return result;
        return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: `expected 1 row, got ${rows.length}` } };
      },
      maybeSingle: async () => {
        const result = run();
        if (result.error) return result;
        const rows = Array.isArray(result.data) ? result.data : [];
        return { data: rows[0] ?? null, error: null };
      },
      then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
    };
    return query;
  }

  const rpc = async (name: string, args: Record<string, any> = {}) => {
    if (name === "marketing_count_visit") {
      if (!/^mkt-[a-z]+-[0-9a-f]{8}$/.test(args.p_campaign)) return { data: null, error: { code: "23514", message: "check violation" } };
      const day = new Date().toISOString().slice(0, 10);
      const row = tables.marketing_campaign_visits.find((item) => item.campaign === args.p_campaign && item.day === day);
      if (row) row.visits++;
      else tables.marketing_campaign_visits.push({ campaign: args.p_campaign, day, visits: 1 });
      return { data: null, error: null };
    }
    if (name !== "marketing_take_ai_call") return { data: null, error: { message: "unknown rpc" } };
    if (aiCallsLeft <= 0) return { data: false, error: null };
    aiCallsLeft--;
    return { data: true, error: null };
  };
  return { db: { from, rpc }, tables };
}


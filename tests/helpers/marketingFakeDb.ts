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
    marketing_settings: ["content", "social", "seo", "leads", "influencer", "email"].map((agent) => ({ agent, mode: "approval", daily_limit: 5 })),
    marketing_integrations: [],
    marketing_audit_log: [],
    marketing_oauth_states: [],
  };
  const uuid = () => `00000000-0000-4000-8000-${String(++idCounter).padStart(12, "0")}`;
  const withDefaults = (table: string, row: Row): Row => {
    const now = new Date().toISOString();
    if (table === "marketing_leads") return { id: uuid(), status: "new", topics: [], score_reasons: [], created_at: now, updated_at: now, last_contacted_at: null, next_follow_up_at: null, ...row };
    if (table === "marketing_actions") return { id: uuid(), created_at: now, updated_at: now, publish_at: null, executed_at: null, ...row };
    if (table === "marketing_audit_log") return { id: ++idCounter, created_at: now, ...row };
    return { ...row };
  };
  const uniqueEmailClash = (table: string, row: Row, selfId?: string) =>
    table === "marketing_leads" && row.email && tables[table].some((other) => other.id !== selfId && other.email && other.email.toLowerCase() === String(row.email).toLowerCase());

  function from(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: Row | null = null;
    let onConflict = "";
    let returning = false;
    let orderBy: { col: string; asc: boolean }[] = [];
    let limit = Infinity;
    const run = () => {
      const list = tables[table];
      if (op === "insert") {
        const row = withDefaults(table, payload!);
        if (uniqueEmailClash(table, row)) return { data: null, error: { code: "23505", message: "duplicate" } };
        list.push(row);
        return { data: returning ? [row] : null, error: null };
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
          if (uniqueEmailClash(table, { ...row, ...payload }, row.id)) return { data: null, error: { code: "23505", message: "duplicate" } };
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
      in: (col: string, values: unknown[]) => { filters.push((row) => values.includes(row[col])); return query; },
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

  const rpc = async (name: string) => {
    if (name !== "marketing_take_ai_call") return { data: null, error: { message: "unknown rpc" } };
    if (aiCallsLeft <= 0) return { data: false, error: null };
    aiCallsLeft--;
    return { data: true, error: null };
  };
  return { db: { from, rpc }, tables };
}


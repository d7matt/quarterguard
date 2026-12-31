/**
 * A stand-in for Supabase that enforces the real schema (dbSchema.json, generated from a
 * database export): columns, required values, types, allowed values, unique keys,
 * site/guard foreign keys and which roles may write. It is not a real Postgres.
 */
import schema from "./dbSchema.json";

type Row = Record<string, any>;
const tables = schema as unknown as Record<string, {
  columns: Record<string, { type: string; required: boolean }>;
  checks: Record<string, string[]>;
  unique: string[][];
  refs: Record<string, string>;
  write: string[] | "NOT_CLIENT" | null;
}>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createFakeSupabase(state: { role: string }) {
  const data: Record<string, Row[]> = {};
  const writes: string[] = [];
  const rowsOf = (t: string) => (data[t] ??= []);

  function problem(table: string, row: Row): string | null {
    const def = tables[table];
    if (!def) return `no table ${table}`;
    for (const [col, value] of Object.entries(row)) {
      const c = def.columns[col];
      if (!c) return `${table} has no column ${col}`;
      if (value != null && c.type === "uuid" && !UUID.test(value)) return `${table}.${col} is not a uuid: ${value}`;
      if (value != null && c.type === "integer" && (!Number.isInteger(value) || value > 2147483647)) return `${table}.${col} is not an integer`;
      if (value != null && def.checks[col] && !def.checks[col].includes(value)) return `${table}.${col} rejects ${value}`;
      if (value != null && def.refs[col] && !rowsOf(def.refs[col]).some((r) => r.id === value)) return `${table}.${col}: no such row`;
    }
    for (const [col, c] of Object.entries(def.columns)) {
      if (c.required && row[col] == null) return `${table}.${col} is required`;
    }
    return null;
  }

  async function upsert(table: string, input: Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }) {
    writes.push(table);
    const def = tables[table];
    const allowed = def.write === "NOT_CLIENT" ? state.role !== "CLIENT"
      : def.write?.includes(state.role) || (table === "client_tickets" && state.role === "CLIENT");
    if (!allowed) return { error: { code: "42501", message: `role ${state.role} may not write ${table}` } };
    const next = rowsOf(table).map((r) => ({ ...r }));
    for (const row of input) {
      const bad = problem(table, row);
      if (bad) return { error: { code: "23000", message: bad } };
      const i = next.findIndex((r) => r[opts.onConflict] === row[opts.onConflict]);
      if (i >= 0) {
        if (!opts.ignoreDuplicates) next[i] = { ...next[i], ...row };
        continue;
      }
      for (const cols of def.unique) {
        if (cols.every((c) => row[c] != null) && next.some((r) => cols.every((c) => r[c] === row[c]))) {
          return { error: { code: "23505", message: `duplicate ${table} (${cols.join(", ")})` } };
        }
      }
      next.push({ ...row });
    }
    data[table] = next; // all or nothing, like one SQL statement
    return { error: null };
  }

  function select(table: string, columns = "*") {
    const filters: [string, unknown][] = [];
    const q: any = {
      eq: (c: string, v: unknown) => (filters.push([c, v]), q),
      order: () => q,
      range: async (from: number, to: number) => {
        for (const [c, v] of filters) {
          if (!tables[table].columns[c]) return { data: null, error: { message: `no column ${c}` } };
          if (tables[table].columns[c].type === "uuid" && !UUID.test(String(v))) return { data: null, error: { message: `bad uuid in filter ${c}` } };
        }
        if (columns !== "*") {
          const missing = columns.split(",").map((c) => c.trim()).find((c) => !tables[table].columns[c]);
          if (missing) return { data: null, error: { message: `no column ${missing}` } };
        }
        return { data: rowsOf(table).filter((r) => filters.every(([c, v]) => r[c] === v)).slice(from, to + 1), error: null };
      },
    };
    return q;
  }

  async function insert(table: string, input: Row | Row[]) {
    const rows = Array.isArray(input) ? input : [input];
    writes.push(table);
    const def = tables[table];
    if (!def) return { error: { code: "42P01", message: `no table ${table}` } };
    const allowed =
      def.write === "NOT_CLIENT"
        ? state.role !== "CLIENT"
        : def.write?.includes(state.role) ||
          (table === "client_tickets" && state.role === "CLIENT") ||
          ((table === "patrol_events" || table === "incidents") && state.role === "GUARD");
    if (!allowed) return { error: { code: "42501", message: `role ${state.role} may not write ${table}` } };
    const next = rowsOf(table).map((r) => ({ ...r }));
    for (const row of rows) {
      const bad = problem(table, row);
      if (bad) return { error: { code: "23000", message: bad } };
      for (const cols of def.unique) {
        if (cols.every((c) => row[c] != null) && next.some((r) => cols.every((c) => r[c] === row[c]))) {
          return { error: { code: "23505", message: `duplicate ${table} (${cols.join(", ")})` } };
        }
      }
      next.push({ ...row });
    }
    data[table] = next;
    return { error: null };
  }

  async function rpc(name: string, args: Record<string, any>): Promise<{ data: any; error: any }> {
    if (name === "submit_patrol_event") {
      const { p_event_id, p_verification_status } = args;
      const def = tables["patrol_events"];
      if (!def) return { data: null, error: { message: "no table patrol_events" } };
      // Determine verification_status: use provided arg or default to 'VERIFIED'
      const verificationStatus = p_verification_status ?? "VERIFIED";
      // Build the row to insert
      const row: Row = {
        event_id: p_event_id,
        company_id: args.company_id,
        region_id: args.region_id,
        zone_id: args.zone_id,
        client_id: args.client_id,
        site_id: args.site_id,
        device_id: args.device_id ?? "",
        sequence_number: args.sequence_number ?? 1,
        prev_event_hash: args.prev_event_hash ?? "",
        event_hash: args.event_hash ?? "",
        kind: args.kind ?? "SCAN",
        scanned_by_id: args.scanned_by_id,
        guard_on_post_id: args.guard_on_post_id,
        device_timestamp_utc: args.device_timestamp_utc,
        device_upload_utc: args.device_upload_utc,
        lat: args.lat,
        lng: args.lng,
        accuracy_meters: args.accuracy_meters,
        distance_from_site_meters: args.distance_from_site_meters,
        verification_status: verificationStatus,
        fraud_flags: args.fraud_flags,
        status: args.status ?? "PENDING",
        inspection: args.inspection,
        notes: args.notes,
        source: args.source,
        client_safe_summary: args.client_safe_summary,
      };
      // Validate via problem()
      const bad = problem("patrol_events", row);
      if (bad) return { data: null, error: { code: "23000", message: bad } };
      // Insert
      await insert("patrol_events", [row]);
      return { data: { ok: true, eventId: p_event_id }, error: null };
    }

    if (name === "sign_out_visitor") {
      const { visitor_id, signed_out_utc } = args;
      const def = tables["visitor_logs"];
      if (!def) return { data: null, error: { message: "no table visitor_logs" } };
      // Find the visitor log by id and update signed_out_utc
      const rows = rowsOf("visitor_logs");
      const i = rows.findIndex((r) => r.id === visitor_id);
      if (i < 0) return { data: null, error: { message: "visitor_log not found" } };
      rows[i].signed_out_utc = signed_out_utc;
      // Validate via problem()
      const bad = problem("visitor_logs", rows[i]);
      if (bad) return { data: null, error: { code: "23000", message: bad } };
      return { data: { ok: true }, error: null };
    }

    if (name === "get_server_time") {
      return { data: { now: new Date().toISOString() }, error: null };
    }

    if (name === "verify_guard_pin") {
      const { p_pin } = args;
      if (p_pin && /^\d{4}$/.test(p_pin)) {
        return { data: true, error: null };
      }
      return { data: false, error: null };
    }

    if (name === "verify_guard_badge") {
      const { _p_guard_id } = args;
      const guards = data["guards"] || [];
      const guard = guards.find((g: Row) => g.id === _p_guard_id || g.nssf_number === _p_guard_id);
      if (guard) {
        return { data: guard, error: null };
      }
      return { data: null, error: { message: "guard not found" } };
    }

    if (name === "set_guard_secrets") {
      return { data: true, error: null };
    }

    if (name === "get_client_portal_sites") {
      const sites = data["sites"] || [];
      return { data: sites.map((s: Row) => ({ id: s.id, name: s.name })), error: null };
    }

    if (name === "get_guard_portal_sites") {
      const guardId = args.guard_id;
      const guards = data["guards"] || [];
      const guard = guards.find((g: Row) => g.id === guardId);
      if (!guard) return { data: null, error: { message: "guard not found" } };
      const sites = data["sites"] || [];
      const guardSites = sites.filter((s: Row) => s.region_id === guard.region_id || s.id === guard.site_id);
      return { data: guardSites.map((s: Row) => ({ id: s.id, name: s.name })), error: null };
    }

    if (name === "assign_command_seat") {
      return { data: { ok: true }, error: null };
    }

    if (name === "revoke_command_seat") {
      return { data: { ok: true }, error: null };
    }

    return { data: null, error: { message: `rpc ${name} not supported` } };
  }

  const client = {
    from: (t: string) => ({
      select: (cols?: string) => select(t, cols),
      upsert: (rows: Row[], opts: any) => upsert(t, rows, opts),
      insert: (rows: Row | Row[]) => insert(t, rows),
    }),
    rpc: (name: string, args: Record<string, any>) => rpc(name, args),
  };
  return { client, data, writes };
}

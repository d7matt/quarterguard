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

  const client = {
    from: (t: string) => ({
      select: (cols?: string) => select(t, cols),
      upsert: (rows: Row[], opts: any) => upsert(t, rows, opts),
      insert: (rows: Row | Row[]) => insert(t, rows),
    }),
  };
  return { client, data, writes };
}

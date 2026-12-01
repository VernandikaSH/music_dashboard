import "server-only";
import { neon, types, type NeonQueryFunction } from "@neondatabase/serverless";
import { env } from "./env";

// Server-only Postgres (Neon) over HTTP. The browser never talks to the database.
//
// Rows come back in the same shape the pages already use: timestamps as ISO
// strings, dates as "YYYY-MM-DD", counts (bigint / numeric) as numbers.
const { builtins } = types;

function isoTimestamp(v: string): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toISOString(); // keeps "infinity" as is
}

const parsers: Record<number, (v: string) => unknown> = {
  [builtins.INT8]: Number,
  [builtins.NUMERIC]: Number,
  [builtins.TIMESTAMPTZ]: isoTimestamp,
  [builtins.TIMESTAMP]: (v) => v.replace(" ", "T"),
  [builtins.DATE]: (v) => v,
};

// Passed with every query: sql.query() ignores `types` given to neon() itself.
const typeOptions = {
  types: {
    getTypeParser: ((oid: number, format?: "text" | "binary") =>
      parsers[oid] ?? types.getTypeParser(oid, format)) as typeof types.getTypeParser,
  },
};

let client: NeonQueryFunction<false, false> | undefined;

function sql(): NeonQueryFunction<false, false> {
  client ??= neon(env.databaseUrl);
  return client;
}

// Runs one statement with $1, $2, ... placeholders and returns its rows.
export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await sql().query(text, params, typeOptions)) as T[];
}

// Prefixes a failure with what was being done: "Saving plays: <db error>".
export async function labeled<T>(label: string, promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (err) {
    throw new Error(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const NAME = /^[a-z_][a-z0-9_]*$/;

// Calls a database function with named arguments, e.g.
// rpc("top_artists", { p_from: null, p_to: "...", p_limit: 10, p_offset: 0 }).
// Objects and arrays are sent as JSON (for jsonb parameters).
export async function rpc<T = Record<string, unknown>>(
  fn: string,
  args: Record<string, unknown> = {},
): Promise<T[]> {
  const names = Object.keys(args);
  if (!NAME.test(fn) || !names.every((n) => NAME.test(n))) throw new Error(`Invalid function call: ${fn}`);
  const params = names.map((n) => {
    const v = args[n];
    return v !== null && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v;
  });
  const list = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
  return query<T>(`select * from ${fn}(${list})`, params);
}

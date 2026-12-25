import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Test support only. The real Supabase client over a `fetch` that answers
 * the few PostgREST features the administrative reads use, on rows in
 * memory — so that a test exercises the request actually sent.
 */
export type Row = Record<string, unknown>;

/** Splits on commas that are outside parentheses and quotes. */
function split(list: string): string[] {
  const parts = [""];
  let depth = 0;
  let quoted = false;
  for (const char of list) {
    if (char === '"') quoted = !quoted;
    if (!quoted && char === "(") depth += 1;
    if (!quoted && char === ")") depth -= 1;
    if (char === "," && depth === 0 && !quoted) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts;
}

class MissingColumn extends Error {}

type Predicate = (row: Row) => boolean;

function comparison(column: string, test: string): Predicate {
  if (test.startsWith("not.")) {
    const positive = comparison(column, test.slice(4));
    // SQL: the negation of an unknown comparison is still not true.
    const onNull = test.startsWith("not.is.");
    return (row) => (onNull || row[column] != null) && !positive(row);
  }
  const operator = test.slice(0, test.indexOf("."));
  const operand = test.slice(operator.length + 1).replace(/^"|"$/g, "");
  const instant = Date.parse(operand);
  const choices = operand.slice(1, -1).split(",");
  const tests: Record<string, (value: unknown) => boolean> = {
    is: (value) => (operand === "null" ? value == null : String(value) === operand),
    eq: (value) => value != null && String(value) === operand,
    neq: (value) => value != null && String(value) !== operand,
    gt: (value) => value != null && Date.parse(String(value)) > instant,
    lte: (value) => value != null && Date.parse(String(value)) <= instant,
    in: (value) => value != null && choices.includes(String(value)),
  };
  const holds = tests[operator];
  if (!holds) throw new Error(`Unsupported operator: ${test}`);
  return (row) => {
    if (!(column in row)) throw new MissingColumn(column);
    return holds(row[column]);
  };
}

/** A logic tree, as `.or()` sends it, compiled once for many rows. */
export function predicate(condition: string): Predicate {
  const operator = ["and(", "or("].find((prefix) => condition.startsWith(prefix));
  if (!operator) {
    const dot = condition.indexOf(".");
    return comparison(condition.slice(0, dot), condition.slice(dot + 1));
  }
  const parts = split(condition.slice(operator.length, -1)).map(predicate);
  return operator === "and("
    ? (row) => parts.every((part) => part(row))
    : (row) => parts.some((part) => part(row));
}

export interface Read {
  table: string;
  params: URLSearchParams;
  /** Rows returned. */
  rows: number;
}

export function postgrest(
  tables: { memorials?: Row[]; entitlements?: Row[]; owners?: Row[] },
  failures: Record<string, { code?: string; message: string }> = {},
): { client: SupabaseClient; reads: Read[] } {
  const reads: Read[] = [];
  const reply = (status: number, body: unknown, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  const embed = (row: Row, spec: string, params: URLSearchParams): Row | null => {
    if (spec.startsWith("owner:")) return tables.owners?.find((owner) => owner.id === row.owner_id) ?? null;
    const memorial = tables.memorials?.find((candidate) => candidate.entitlement_id === row.id);
    const only = params.get("deleted.or");
    return memorial && (!only || predicate(`or${only}`)(memorial)) ? memorial : null;
  };

  const answer = async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop() as keyof typeof tables;
    const params = url.searchParams;
    const read: Read = { table, params, rows: 0 };
    reads.push(read);
    if (failures[table]) return reply(400, failures[table]);

    const columns = split(params.get("select") ?? "*");
    try {
      let rows = (tables[table] ?? []).filter((row) =>
        [...params].every(([key, value]) => {
          if (["select", "order", "limit", "offset", "deleted.or"].includes(key)) return true;
          if (key === "or") return predicate(`or${value}`)(row);
          if (key === "deleted") return embed(row, "deleted:", params) === null;
          return comparison(key, value)(row);
        }),
      );
      const order = (params.get("order") ?? "").split(",").filter(Boolean).map((part) => part.split("."));
      rows = rows.toSorted((a, b) => {
        for (const [column, direction] of order) {
          const [x, y] = [String(a[column]), String(b[column])];
          if (x !== y) return (x < y ? -1 : 1) * (direction === "desc" ? -1 : 1);
        }
        return 0;
      });

      const total = rows.length;
      const offset = Number(params.get("offset") ?? 0);
      if (offset > 0 && offset >= total) return reply(416, { code: "PGRST103", message: "Range not satisfiable" });
      rows = rows.slice(offset, offset + Number(params.get("limit") ?? 1000));
      read.rows = rows.length;
      const body = rows.map((row) =>
        columns[0] === "*" ? row : Object.fromEntries(
          columns.map((column) => {
            if (column.includes("(")) return [column.slice(0, column.indexOf(":")), embed(row, column, params)];
            const [name, source = name] = column.split(":");
            if (!(source in row)) throw new MissingColumn(source);
            return [name, row[source]];
          }),
        ));
      return reply(200, body, { "content-range": `${offset}-${offset + rows.length}/${total}` });
    } catch (error) {
      if (!(error instanceof MissingColumn)) throw error;
      return reply(400, { code: "42703", message: `column ${table}.${error.message} does not exist` });
    }
  };

  return {
    reads,
    client: createClient("https://test.invalid", "key", { auth: { persistSession: false }, global: { fetch: answer } }),
  };
}

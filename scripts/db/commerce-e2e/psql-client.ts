import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 10-C.1-B — recette de bout en bout : un client « Supabase » minimal dont
 * `rpc()` appelle la VRAIE fonction SQL de la base jetable par `psql`, sous
 * le rôle `service_role` (comme le client service_role en production).
 * Le dépôt réel (`createSupabaseCommerceRepository`) est ainsi exercé tel
 * quel. Chaque appel est un processus distinct : des appels concurrents sont
 * de vraies transactions concurrentes.
 */

const run = promisify(execFile);

/** INFLUENCE-01 — paramètres `uuid[]` ; PostgREST les reçoit en tableau JSON et les convertit lui-même. */
const UUID_ARRAYS = new Set(["p_sale_ids"]);
const TABLE_FUNCTIONS = new Set(["claim_checkout_orders_for_reconcile_v1", "claim_stripe_events_v1", "claim_commerce_orphan_payments_v1"]);

export function literal(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("non-finite number");
    return String(value);
  }
  if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
  return `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
}

export interface Psql {
  /** Superutilisateur (préparation, observation). */
  query(sql: string): Promise<string>;
  /** Rôle service_role. */
  service(sql: string): Promise<string>;
}

export function createPsql(command: string): Psql {
  const [binary, ...args] = command.split(" ").filter(Boolean);
  async function exec(sql: string): Promise<string> {
    try {
      const { stdout } = await run(binary, [...args, "-t", "-A", "-c", "\\set VERBOSITY sqlstate", "-c", sql], { maxBuffer: 16 * 1024 * 1024 });
      return stdout.trim();
    } catch (error) {
      const stderr = String((error as { stderr?: string }).stderr ?? "");
      const state = /ERROR:\s+([0-9A-Z]{5})/.exec(stderr)?.[1] ?? "XX000";
      throw Object.assign(new Error(`psql error ${state}`), { sqlstate: state });
    }
  }
  return {
    query: exec,
    service: (sql) => exec(`set role service_role; ${sql}`),
  };
}

export function createPsqlSupabaseClient(psql: Psql): SupabaseClient {
  const client = {
    async rpc(name: string, args: Record<string, unknown>) {
      if (!/^[a-z0-9_]+$/.test(name)) throw new Error("invalid function name");
      const named = Object.entries(args)
        .map(([key, value]) => `${key} => ${UUID_ARRAYS.has(key) && Array.isArray(value) ? `'{${value.join(",")}}'::uuid[]` : literal(value)}`)
        .join(", ");
      const sql = TABLE_FUNCTIONS.has(name)
        ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)::text from public.${name}(${named}) x;`
        : `select public.${name}(${named})::text;`;
      try {
        const out = await psql.service(sql);
        return { data: out === "" ? null : JSON.parse(out), error: null };
      } catch (error) {
        return { data: null, error: { code: (error as { sqlstate?: string }).sqlstate ?? "XX000", message: "rpc failed" } };
      }
    },
  };
  return client as unknown as SupabaseClient;
}

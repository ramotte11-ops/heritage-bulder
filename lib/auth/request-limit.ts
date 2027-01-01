import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { getSupabaseServiceRoleEnv } from "@/lib/supabase/env";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/**
 * SERVER ONLY. COR-07 — asked before every account request, counted in the database
 * (migration 20270102100000, which holds the limits): Supabase Auth sees all
 * families behind our servers' own addresses, so its limits per IP would
 * otherwise be shared by everyone.
 *
 * "mail": may create an account or send an e-mail. "attempt": tries a
 * password or a code. Only keyed digests leave this file.
 */
export type AuthRequestKind = "mail" | "attempt";

/** Set by Netlify itself. An IPv6 connection is its /64: one home, not one device. */
export function networkOf(address: string | null): string | null {
  const value = address?.trim().toLowerCase() ?? "";
  if (!value.includes(":")) return /^\d{1,3}(\.\d{1,3}){3}$/.test(value) ? value : null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value);
  if (mapped) return mapped[1];
  const [head, tail] = value.split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.length === 8 && groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))
    ? groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")
    : null;
}

/**
 * `false` only when a limit is reached. When the count itself is unavailable
 * the request goes on: Supabase Auth keeps its own limits, and a family is
 * never locked out of its account by a counter.
 */
export async function takeAuthRequest(kind: AuthRequestKind, email: string): Promise<boolean> {
  try {
    const { serviceRoleKey } = getSupabaseServiceRoleEnv();
    const digest = (value: string) => createHmac("sha256", serviceRoleKey).update(`heritage/auth/request-limit/v1:${value}`).digest("hex");
    const network = networkOf((await headers()).get("x-nf-client-connection-ip"));
    const { data, error } = await createServiceRoleSupabaseClient().rpc("take_auth_request_v1", {
      p_kind: kind,
      p_address: digest(`address:${email.trim().toLowerCase()}`),
      p_network: network === null ? null : digest(`network:${network}`),
    });
    if (error) throw error;
    return data !== false;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error("Account request limit unavailable:", typeof code === "string" ? code : "unknown");
    return true;
  }
}

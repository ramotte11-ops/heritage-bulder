// COR-03 — Accès PostgreSQL des outils de sauvegarde : uniquement psql,
// pg_dump et pg_restore (version au moins égale à celle du serveur). Le mot de
// passe passe par l'environnement du processus, jamais par sa ligne de commande.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

export type Session = { url: string; options?: string };

function environment({ url, options }: Session): Record<string, string | undefined> {
  const at = new URL(url);
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  return { ...clean, PGHOST: at.hostname.replace(/^\[|\]$/g, ""), PGPORT: at.port || "5432", PGUSER: decodeURIComponent(at.username), PGPASSWORD: decodeURIComponent(at.password),
    PGDATABASE: at.pathname.slice(1) || "postgres", PGAPPNAME: "heritage-sauvegarde", PGCONNECT_TIMEOUT: "15",
    PGOPTIONS: ["-c statement_timeout=0 -c idle_in_transaction_session_timeout=0", options].filter(Boolean).join(" "),
    ...(at.searchParams.get("sslmode") ? { PGSSLMODE: at.searchParams.get("sslmode") as string } : {}),
    ...(at.searchParams.get("sslrootcert") ? { PGSSLROOTCERT: at.searchParams.get("sslrootcert") as string } : {}) };
}

/** Démarre un outil PostgreSQL. `done` échoue avec la première ligne d'erreur, sans adresse ni secret. */
export function tool(name: "psql" | "pg_dump" | "pg_restore", args: readonly string[], session: Session | null, input: "pipe" | "ignore" = "ignore"):
  { process: ChildProcess; stdout: Readable; done: Promise<void> } {
  const child = spawn(name, args, { env: (session ? environment(session) : process.env) as NodeJS.ProcessEnv, stdio: [input, "pipe", "pipe"] });
  let errors = "";
  child.stderr?.on("data", (data: Buffer) => { if (errors.length < 8192) errors += data.toString("utf8"); });
  const done = once(child, "close").then(([code]) => {
    if (code !== 0) throw new Error(`${name} : ${errors.split("\n").filter((l) => /error|fatal|erreur/i.test(l)).slice(0, 2).join(" · ").slice(0, 400) || `arrêt ${code}`}`);
  }, () => { throw new Error(`${name} introuvable : installer les outils PostgreSQL`); });
  done.catch(() => undefined);
  return { process: child, stdout: child.stdout as Readable, done };
}

/** Écrit dans l'entrée d'un outil sans jamais attendre un outil déjà arrêté : son erreur est rapportée par `done`. */
export function feed(input: NodeJS.WritableStream | null | undefined): (data: Buffer) => Promise<void> {
  let alive = Boolean(input);
  for (const event of ["error", "close"]) input?.on(event, () => { alive = false; });
  return async (data) => {
    if (!input || !alive || !data.length || input.write(data)) return;
    await Promise.race(["drain", "close", "error"].map((event) => once(input, event))).catch(() => undefined);
  };
}

const SETTINGS = "set datestyle = 'ISO, MDY'; set timezone = 'UTC'; set intervalstyle = 'postgres'; set extra_float_digits = 1; set bytea_output = 'hex'; set search_path = ''";

/** Lignes d'une requête à une colonne, au fil de l'eau ; `snapshot` : même instant que la copie. */
export async function* rows(session: Session, query: string, snapshot?: string): AsyncIterable<string> {
  const begin = snapshot ? ["begin isolation level repeatable read read only", `set transaction snapshot '${snapshot}'`] : ["begin read only"];
  const run = tool("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "FETCH_COUNT=10000",
    ...[SETTINGS, ...begin, query].flatMap((command) => ["-c", command])], session);
  for await (const line of createInterface({ input: run.stdout, crlfDelay: Infinity })) yield line;
  await run.done;
}
export async function all(session: Session, query: string, snapshot?: string): Promise<string[]> {
  const out: string[] = [];
  for await (const line of rows(session, query, snapshot)) out.push(line);
  return out;
}

/** Exécute un script en une seule transaction (destination d'une restauration uniquement). */
export async function execute(session: Session, script: string): Promise<string[]> {
  const run = tool("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", "-"], session, "pipe");
  run.process.stdin?.on("error", () => undefined);
  run.process.stdin?.end(script);
  const out: string[] = [];
  for await (const line of createInterface({ input: run.stdout, crlfDelay: Infinity })) out.push(line);
  await run.done;
  return out;
}

/** Fige un instant de la base : la copie, les comptes et la liste des fichiers décrivent le même moment. */
export async function snapshot(session: Session): Promise<{ id: string; release(): Promise<void> }> {
  const run = tool("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-f", "-"], session, "pipe");
  const stdin = run.process.stdin;
  if (!stdin) throw new Error("psql : entrée indisponible");
  stdin.on("error", () => undefined);
  stdin.write("begin isolation level repeatable read read only;\nselect pg_export_snapshot();\n");
  const line = await Promise.race([once(createInterface({ input: run.stdout }), "line").then(([text]) => text as string),
    run.done.then(() => { throw new Error("psql : instantané indisponible"); })]);
  return { id: line.trim(), async release() { stdin.end("rollback;\n"); await run.done; } };
}

export const literal = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const identifier = (value: string): string => `"${value.replaceAll("\"", "\"\"")}"`;

/** Schémas fournis par la plateforme : recréés par elle, jamais copiés comme schémas de l'application. */
const PLATFORM = ["auth", "storage", "vault", "extensions", "graphql", "graphql_public", "realtime", "_realtime", "pgbouncer", "pgsodium", "pgsodium_masks",
  "supabase_functions", "_analytics", "net", "cron", "information_schema"];

/** Tout schéma non reconnu est traité comme un schéma de l'application : un oubli est impossible en silence. */
export const applicationSchemas = (session: Session, at?: string): Promise<string[]> => all(session,
  `select nspname from pg_catalog.pg_namespace where nspname !~ '^pg_' and nspname <> all (array[${PLATFORM.map(literal).join(",")}]) order by 1`, at);

/** Lignes et empreinte du contenu de chaque table, indépendantes de l'ordre de lecture. */
export async function tableDigests(session: Session, schemas: readonly string[], at?: string): Promise<Record<string, string>> {
  const tables = await all(session, `select n.nspname || '.' || c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and not c.relispartition and n.nspname = any (array[${schemas.map(literal).join(",")}])
      and n.nspname || '.' || c.relname <> 'auth.schema_migrations' order by 1`, at);
  if (tables.length === 0) return {};
  const query = tables.map((table) => {
    const [schema, name] = [table.slice(0, table.indexOf(".")), table.slice(table.indexOf(".") + 1)];
    return `select ${literal(table)} || '|' || count(*) || ':' || coalesce(sum(('x' || substr(pg_catalog.md5(t::text), 1, 15))::bit(60)::bigint::numeric), 0) from ${identifier(schema)}.${identifier(name)} t`;
  }).join(" union all ");
  return Object.fromEntries((await all(session, query, at)).map((line) => line.split("|") as [string, string]));
}

/**
 * Empreinte de chaque objet de structure : colonnes, contraintes, index,
 * fonctions, déclencheurs, règles RLS et DROITS. Comparée après restauration :
 * une fonction redevenue exécutable par un visiteur se voit. Les parenthèses
 * des contraintes sont ignorées : PostgreSQL regroupe autrement « a et b et c ».
 */
export async function structure(session: Session, schemas: readonly string[], at?: string): Promise<Record<string, string>> {
  const acl = (column: string, kind: string, owner: string) => `(select coalesce(string_agg(x, ',' order by x), '') from (
    select (case a.grantee when 0 then 'public' else a.grantee::regrole::text end) || ':' || a.privilege_type || ':' || a.is_grantable as x
    from pg_catalog.aclexplode(coalesce(${column}, pg_catalog.acldefault('${kind}', ${owner}))) a
    where a.grantee = 0 or a.grantee::regrole::text in ('anon', 'authenticated', 'service_role', 'authenticator')) g)`;
  const lines = await all(session, `with s as (select oid, nspname from pg_catalog.pg_namespace where nspname = any (array[${schemas.map(literal).join(",")}])),
    r as (select c.*, s.nspname from pg_catalog.pg_class c join s on s.oid = c.relnamespace)
    select kind || ' ' || name || '|' || pg_catalog.md5(body) from (
      select 'schéma' as kind, nspname::text as name, ${acl("n.nspacl", "n", "n.nspowner")} as body from pg_catalog.pg_namespace n where n.oid in (select oid from s)
      union all select 'table', nspname || '.' || relname, relkind::text || relrowsecurity || relforcerowsecurity || coalesce(pg_catalog.pg_get_viewdef(case when relkind in ('v','m') then oid end), '')
        || ${acl("relacl", "r", "relowner")} from r where relkind in ('r', 'p', 'v', 'm')
      union all select 'séquence', nspname || '.' || relname, ${acl("relacl", "s", "relowner")} from r where relkind = 'S'
      union all select 'colonne', r.nspname || '.' || r.relname || '.' || a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) || a.attnotnull || a.attidentity::text || a.attgenerated::text || coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '') || coalesce(a.attacl::text, '')
        from r join pg_catalog.pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where r.relkind in ('r', 'p', 'v', 'm')
      union all select 'contrainte', r.nspname || '.' || r.relname || '.' || k.conname, pg_catalog.translate(pg_catalog.pg_get_constraintdef(k.oid), '()', '') || k.convalidated from r join pg_catalog.pg_constraint k on k.conrelid = r.oid
      union all select 'index', r.nspname || '.' || r.relname, pg_catalog.pg_get_indexdef(r.oid) from r where relkind in ('i', 'I')
      union all select 'déclencheur', r.nspname || '.' || r.relname || '.' || t.tgname, pg_catalog.pg_get_triggerdef(t.oid) || t.tgenabled::text from r join pg_catalog.pg_trigger t on t.tgrelid = r.oid and not t.tgisinternal
      union all select 'règle', r.nspname || '.' || r.relname || '.' || p.polname, p.polcmd::text || p.polpermissive || (select string_agg(case o when 0 then 'public' else o::regrole::text end, ',' order by o::regrole::text) from unnest(p.polroles) o)
        || coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') || '/' || coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '') from r join pg_catalog.pg_policy p on p.polrelid = r.oid
      union all select 'fonction', s.nspname || '.' || f.proname || '(' || pg_catalog.pg_get_function_identity_arguments(f.oid) || ')', pg_catalog.pg_get_functiondef(f.oid) || ${acl("f.proacl", "f", "f.proowner")}
        from pg_catalog.pg_proc f join s on s.oid = f.pronamespace where f.prokind in ('f', 'p')
      union all select 'droits à venir', s.nspname || '.' || d.defaclobjtype::text, ${acl("d.defaclacl", "r", "d.defaclrole")} from pg_catalog.pg_default_acl d join s on s.oid = d.defaclnamespace
        where d.defaclrole::regrole::text = 'postgres'
    ) q order by 1`, at);
  return Object.fromEntries(lines.map((line) => { const cut = line.lastIndexOf("|"); return [line.slice(0, cut), line.slice(cut + 1)]; }));
}

export type Difference = { missing: string[]; added: string[]; changed: string[] };
export function compare(expected: Record<string, string>, actual: Record<string, string>): Difference {
  return { missing: Object.keys(expected).filter((k) => !(k in actual)), added: Object.keys(actual).filter((k) => !(k in expected)),
    changed: Object.keys(expected).filter((k) => k in actual && actual[k] !== expected[k]) };
}
export const identical = (d: Difference): boolean => d.missing.length + d.added.length + d.changed.length === 0;

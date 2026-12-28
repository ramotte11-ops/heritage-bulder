// QG-QUAL-01 — Répétition d'une restauration sur une COPIE de la base, depuis
// le poste opérateur. Seul point d'entrée : scripts/premium-journal/restore-rehearsal.mjs.
//
// La vraie procédure (docs/11e-3-b-5-restauration.md) ferme le site et gèle la
// base source. Une répétition ne le peut pas : le journal et le registre des
// suppressions de production sont donc LUS une fois, gardés en mémoire, puis
// rejoués sur la copie. Aucune écriture ne part vers la production, aucun site
// temporaire n'est nécessaire. La borne est signée par une clé créée pour la
// répétition et oubliée avec elle : elle ne peut rouvrir aucune base réelle.
//
// Le rejeu du registre passe par le SQL Editor de la copie (réservé à la base,
// comme `deletion-recovery.mjs replay`). Un compartiment de fichiers vide, créé
// d'abord sur la copie par son API, l'identifie : le même texte collé dans une
// autre base s'arrête sans rien modifier.
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { deletionDigest, deletionKey, emptyDeletionDigest, signDeletionEvidence, verifyDeletionRestore, type DeletionRegister } from "@/lib/owner/deletion-ledger";
import { netlifyDeletionRegister, operatorDeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { premiumJournalStore } from "./blobs-store";
import { inParallel } from "./bounded-work";
import type { KeyConsumptionDeps } from "./key-consumption";
import type { JournalStore } from "./premium-journal";
import { fullRecoveryPrefixes } from "./recovery";
import { journalInMemory } from "./memory-journal";
import { recordingFetch, recoverVerified, type RestoreRecovery } from "./operator";
import { supabasePremiumEngine } from "./supabase-engine";

/** Production (B) et projet historique (A) : jamais la cible d'une répétition. */
export const FORBIDDEN_PROJECTS = { nudqzbdfnjzlnyffllgs: "la production", pbgzyyqdbdrhgnkzmxyn: "le projet historique" } as const;
const PRODUCTION_ORIGIN = "https://nudqzbdfnjzlnyffllgs.supabase.co";

/** Origine de la copie, ou refus : ni la production, ni le projet historique, ni une autre adresse. */
export function copyOrigin(value: string | undefined): string {
  const ref = /^https:\/\/([a-z]{20})\.supabase\.co\/?$/.exec(value ?? "")?.[1];
  if (!ref) throw new Error("répétition : adresse de la copie attendue (https://<référence>.supabase.co)");
  const forbidden = (FORBIDDEN_PROJECTS as Record<string, string>)[ref];
  if (forbidden) throw new Error(`répétition : cette adresse est ${forbidden}. Rien n'a été fait.`);
  return `https://${ref}.supabase.co`;
}

export type Rehearsal = {
  incident: string;
  target: string;
  /** Compartiment témoin, créé sur la copie seulement. */
  marker: string;
  journal: JournalStore;
  entries: number;
  register: DeletionRegister;
  signedCut: string;
  publicKey: string;
  receipts: Awaited<ReturnType<typeof verifyDeletionRestore>>["receipts"];
  cut: Awaited<ReturnType<typeof verifyDeletionRestore>>["cut"];
};

export type RehearsalSource = {
  journal: Pick<JournalStore, "list" | "getWithMetadata">;
  register: Pick<DeletionRegister, "read">;
  epoch: string | undefined;
  receiptKey: string | undefined;
};

/** Lit une fois le journal et le registre de production ; ensuite, tout est en mémoire. */
export async function prepareRehearsal(source: RehearsalSource, target: string): Promise<Rehearsal> {
  const epoch = source.epoch ?? "";
  const key = deletionKey(source.receiptKey);
  const envelopes: string[] = [];
  for (let envelope = await source.register.read(epoch, 1); envelope !== null; envelope = await source.register.read(epoch, envelopes.length + 1)) {
    envelopes.push(envelope);
  }
  const register: DeletionRegister = {
    async add() { throw new Error("répétition : registre en lecture seule"); },
    async read(of, rank) { return of === epoch ? envelopes[rank - 1] ?? null : null; },
  };

  const values = new Map<string, { data: string; etag: string }>();
  const paths: string[] = [];
  for (const prefix of fullRecoveryPrefixes) paths.push(...(await source.journal.list({ prefix })).blobs.map((b) => b.key));
  await inParallel(paths, async (path) => {
    const stored = await source.journal.getWithMetadata(path, { type: "text", consistency: "strong" });
    if (stored === null) throw new Error("répétition : une entrée du journal n'a pas pu être lue");
    values.set(path, { data: stored.data, etag: `"production-${values.size}"` });
  });

  const incident = randomUUID();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const last = envelopes.at(-1);
  const signedCut = signDeletionEvidence(privateKey.export({ type: "pkcs8", format: "pem" }).toString(), "cut",
    { incident, source: PRODUCTION_ORIGIN, target, epoch, rank: envelopes.length, digest: last === undefined ? emptyDeletionDigest : deletionDigest(last) });
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  // La clé conservée hors ligne ouvre chaque reçu et la chaîne est complète.
  const { cut, receipts } = await verifyDeletionRestore(register, key, publicPem, signedCut, incident);
  return { incident, target, marker: `repetition-${incident}`, journal: journalInMemory(values), entries: paths.length, register, signedCut,
    publicKey: publicPem, receipts, cut };
}

const literal = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`;

/** Bloc à coller dans le SQL Editor de la copie : le rejeu de `deletion-recovery.mjs`, sous témoin. */
export function replaySql({ incident, marker, cut, receipts }: Rehearsal): string {
  return `-- Répétition de restauration : COPIE de la base seulement. Collé ailleurs, ce texte s'arrête sans rien modifier.
do $repetition$
begin
  if not exists (select 1 from storage.buckets where id = ${literal(marker)}) then
    raise exception 'STOP : cette base n''est pas la copie préparée. Rien n''a été modifié.';
  end if;
  update public.memorial_deletion_register set frozen = true where singleton;
  perform public.restore_memorial_deletion_register_v1(${[incident, cut.epoch].map(literal).join(", ")}, ${cut.rank}, ${literal(cut.digest)},
    ${literal(JSON.stringify(receipts))}::jsonb);
end
$repetition$;
select 'OK — registre des suppressions rejoué sur la copie, ${cut.rank} reçu(s)' as verdict;
`;
}

/** Rend à la copie les droits du journal. Les écritures du journal restent en mémoire. */
export async function recoverCopy(rehearsal: Rehearsal, engine: KeyConsumptionDeps["engine"], receiptKey: string | undefined): Promise<RestoreRecovery> {
  const { incident, target: url, publicKey, signedCut, register, journal } = rehearsal;
  return recoverVerified({ store: journal, engine, now: () => new Date() }, register, signedCut, { incident, publicKey, url, receiptKey });
}

export type RehearsalSummary = {
  reussie: boolean;
  suppressions_rejouees: number;
  entrees_du_journal: number;
  droits_rendus: { cles: number; attributions: number; echeances: number; cadeaux: number };
  hommages_supprimes_respectes: number;
  anomalies: number;
  non_resolues: number;
};

/** Bilan imprimable : des nombres, aucun identifiant ni secret. */
export function rehearsalSummary({ entries, cut }: Rehearsal, run: RestoreRecovery): RehearsalSummary {
  const given = (...prefixes: string[]) => run.report.restored.filter((path) => prefixes.some((prefix) => path.startsWith(prefix))).length;
  return { reussie: run.clean, suppressions_rejouees: cut.rank, entrees_du_journal: entries,
    droits_rendus: { cles: given("key/"), attributions: given("grant/", "grant-intent/"), echeances: given("term/"), cadeaux: given("gift-intent/") },
    hommages_supprimes_respectes: run.report.deleted.length, anomalies: run.report.anomalies.length, non_resolues: run.report.unresolved.length };
}

type Env = Readonly<Record<string, string | undefined>>;

/** Répétition complète avec les accès réels ; `confirmPasted` attend le collage dans la copie. */
export async function rehearse(env: Env, target: string, confirmPasted: (sql: string, target: string) => Promise<void>):
  Promise<{ summary: RehearsalSummary; refusals: string[] }> {
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) throw new Error("répétition : clé service_role de la copie attendue (SUPABASE_SERVICE_ROLE_KEY)");
  const access = operatorDeletionRegisterAccess(env);
  const journal = premiumJournalStore(access);
  if (!journal) throw new Error("répétition : journal indisponible");
  const rehearsal = await prepareRehearsal({ journal, register: netlifyDeletionRegister(env, undefined, access),
    epoch: env.HERITAGE_DELETION_REGISTER_EPOCH, receiptKey: env.HERITAGE_DELETION_RECEIPT_KEY }, copyOrigin(target));
  const refusals = new Set<string>();
  const client = createClient(rehearsal.target, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: recordingFetch(refusals) } });
  const { error } = await client.storage.createBucket(rehearsal.marker, { public: false });
  if (error) throw new Error("répétition : la copie ne répond pas à sa clé service_role");
  await confirmPasted(replaySql(rehearsal), rehearsal.target);
  const run = await recoverCopy(rehearsal, supabasePremiumEngine(client), env.HERITAGE_DELETION_RECEIPT_KEY);
  return { summary: rehearsalSummary(rehearsal, run), refusals: [...refusals] };
}

// COR-03 — Commande unique de sauvegarde et de restauration. Lancement :
//   node --import ./scripts/premium-journal/register.mjs scripts/backup/heritage-backup.mjs <commande>
// Réglages par variables HERITAGE_BACKUP_* (docs/cor03-sauvegardes-restauration.md §7).
// N'imprime ni secret, ni nom, ni contenu d'hommage.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { prepareRehearsal, recoverCopy, rehearsalSummary, replaySql } from "@/lib/premium-journal/restore-rehearsal";
import { journalInMemory } from "@/lib/premium-journal/memory-journal";
import { supabasePremiumEngine } from "@/lib/premium-journal/supabase-engine";
import { deletionRegisterConfiguration } from "@/lib/owner/deletion-register-configuration";
import { newIdentity, open, parseIdentity, parseRecipient, secretText, type Identity } from "./age";
import { mirror, prune, size, STATE_FILE, status, verifyBackup } from "./care";
import { unbundle } from "./code";
import { compareCommerce } from "./commerce";
import { createBackup, takeStatement, type BackupSource } from "./create";
import { allowedRegisterTarget, allowedSource, allowedTarget } from "./guard";
import { latestComplete, latestStatement, MANIFESTS, newWorkerSecret, readManifest, worker, type Manifest, type Reader, type Worker } from "./manifest";
import { blobsRegister, directSource, endpointSource, parsePage, REGISTER_STORES, type RegisterAccess, type RegisterName, type RegisterStore } from "./registers";
import { execute } from "./postgres";
import { closeAll, compareRegister, extract, offlineDeletionRegister, readStored, registerEntries, release, reopen, restoreDatabase, restoreFiles, restoreRegister, type Incident } from "./restore";
import { storage } from "./storage";
import { openVault, type Vault } from "./vault";

type Env = Readonly<Record<string, string | undefined>>;
export type Io = { env: Env; say(text: string): void; now?: () => Date };

const USAGE = `Commandes :
  cles <dossier>                 crée les clés (à faire une seule fois, hors ligne)
  sauvegarder [--refaire=<objets>|tout]    sauvegarde incrémentale (--refaire : répare ce que « verifier » signale)
  releve [--final]               relevé des retraits et suppressions
  etat                           date et contenu de la dernière sauvegarde valide
  verifier [--empreintes]        contrôle la dernière sauvegarde, objet par objet
  copier-disque <dossier>        recopie le coffre chiffré sur un disque externe
  menage [--simulation]          fait expirer les anciennes copies (clé d'accès distincte)
  extraire <hommage[/fichier]> <dossier>   récupère les fichiers d'un hommage
  restaurer <dossier d'incident>           base et fermeture des hommages, projet neuf seulement
  fermer <dossier d'incident> <date>       même fermeture, pour une base rendue par Supabase (date de SA sauvegarde)
  controler-registres                      registres en ligne comparés à la copie
  rejouer [--hors-ligne]                   suppressions définitives, puis droits Premium (--hors-ligne : depuis la copie)
  restaurer-fichiers                       photographies et musiques (relançable)
  restaurer-registres                      registres Netlify, site neuf seulement
  restaurer-code <dossier neuf>            dépôt git complet
  rouvrir <dossier d'incident> [--accepter-fenetre]   rouvre ce que le relevé confirme
  autoriser <dossier d'incident> --controles-faits    permis signé, exigé par le site pour répondre de nouveau
  rapprocher-stripe <sessions.json> <remboursements.json>   commandes oubliées (lecture seule)`;

function need(env: Env, name: string): string {
  const value = env[`HERITAGE_BACKUP_${name}`];
  if (!value) throw new Error(`réglage absent : HERITAGE_BACKUP_${name}`);
  return value;
}
const flag = (args: readonly string[], name: string) => args.includes(`--${name}`);
const vaultOf = (env: Env): Vault => openVault(need(env, "VAULT"), env.HERITAGE_BACKUP_VAULT_KEY_ID, env.HERITAGE_BACKUP_VAULT_SECRET);
const recipientsOf = (env: Env) => {
  const list = need(env, "RECIPIENTS").split(",").filter(Boolean).map(parseRecipient);
  if (list.length < 2) throw new Error("sauvegarde : deux clés publiques au moins (PO et personne de confiance)");
  return list;
};
const offline = (env: Env): Identity[] => readFileSync(need(env, "IDENTITY_FILE"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("AGE-SECRET-KEY-")).map(parseIdentity);
/** Poste de restauration : clé hors ligne et clé publique de signature. Machine de sauvegarde : sa clé de travail. */
function readerOf(env: Env): Reader {
  if (env.HERITAGE_BACKUP_WORKER_KEY) {
    const own = worker(env.HERITAGE_BACKUP_WORKER_KEY);
    return { identities: [own.identity, ...(env.HERITAGE_BACKUP_IDENTITY_FILE ? offline(env) : [])], verifyKey: own.verifyKey };
  }
  // Lire les listes ne demande ni la clé qui signe, ni celles qui ouvrent les photos : ménage, contrôle, copie sur disque.
  return { identities: [...(env.HERITAGE_BACKUP_LIST_KEY ? [parseIdentity(env.HERITAGE_BACKUP_LIST_KEY)] : []),
    ...(env.HERITAGE_BACKUP_IDENTITY_FILE || !env.HERITAGE_BACKUP_LIST_KEY ? offline(env) : [])], verifyKey: need(env, "VERIFY_KEY") };
}
/** Par défaut, la dernière sauvegarde complète ; une incomplète ne sert que nommée explicitement (HERITAGE_BACKUP_MANIFEST). */
async function chosen(env: Env, vault: Vault, reader: Reader): Promise<Manifest> {
  const name = env.HERITAGE_BACKUP_MANIFEST;
  const manifest = name ? await readManifest(vault, `${MANIFESTS}${name.replace(/^manifestes\//, "")}`, reader) : await latestComplete(vault, reader);
  if (!manifest) throw new Error("aucune sauvegarde complète lisible dans ce coffre");
  return manifest;
}

function registersOf(env: Env): BackupSource["registers"] {
  if (env.HERITAGE_BACKUP_REGISTERS_URL) return endpointSource(env.HERITAGE_BACKUP_REGISTERS_URL, need(env, "REGISTERS_TOKEN"));
  if (env.HERITAGE_BACKUP_REGISTERS_SITE) return directSource(blobsAccess(env, "REGISTERS"), recipientsOf(env));
  return null;
}
const blobsAccess = (env: Env, side: "REGISTERS" | "TARGET_REGISTERS"): RegisterAccess => ({ siteID: need(env, `${side}_SITE`), token: need(env, `${side}_TOKEN`),
  ...(env[`HERITAGE_BACKUP_${side}_API`] ? { apiURL: env[`HERITAGE_BACKUP_${side}_API`] } : { region: "eu-central-1" }) });

function sourceOf(env: Env): Pick<BackupSource, "origin" | "database"> & { url?: string } {
  const database = need(env, "SOURCE_DATABASE_URL"), url = env.HERITAGE_BACKUP_SOURCE_URL;
  const ref = allowedSource([database, ...(url ? [url] : [])], env.HERITAGE_BACKUP_SOURCE_PROJECT);
  return { origin: ref === "local" ? env.HERITAGE_BACKUP_SOURCE_NAME ?? "local" : ref, database: { url: database }, url };
}
function targetOf(env: Env) {
  const database = need(env, "TARGET_DATABASE_URL"), url = env.HERITAGE_BACKUP_TARGET_URL;
  allowedTarget([database, ...(url ? [url] : [])], env.HERITAGE_BACKUP_TARGET_PROJECT);
  return { database: { url: database }, get url() { return new URL(need(env, "TARGET_URL")).origin; }, get key() { return need(env, "TARGET_KEY"); },
    files: () => storage({ url: need(env, "TARGET_URL"), apiKey: need(env, "TARGET_KEY") }) };
}

/** L'état lisible par la PO est refait à chaque passage, même en échec. */
async function writeState(vault: Vault, own: Worker, at: Date): Promise<void> {
  await vault.put(STATE_FILE, Buffer.from((await status(vault, { identities: [own.identity], verifyKey: own.verifyKey }, at)).text));
}

type Entries = { k: string; v: string }[];
async function everyEntry(source: NonNullable<BackupSource["registers"]>, store: RegisterName, keys: readonly Identity[]): Promise<Entries> {
  const out: Entries = [];
  for (let after: string | null = ""; after !== null;) {
    const page: Awaited<ReturnType<typeof source>> = await source(store, after);
    out.push(...parsePage(open(page.sealed, keys)));
    after = page.next;
  }
  return out;
}
/** Registres en ligne, comparés à la copie : un registre vidé ou tronqué ne doit jamais être rejoué tel quel. */
async function liveRegisters(env: Env, vault: Vault, manifest: Manifest, say: (line: string) => void): Promise<{ sound: boolean; entries: Record<RegisterName, Entries> }> {
  const source = registersOf(env), keys = offline(env);
  if (!source) throw new Error("réglage absent : HERITAGE_BACKUP_REGISTERS_URL ou HERITAGE_BACKUP_REGISTERS_SITE");
  const entries = {} as Record<RegisterName, Entries>;
  let sound = true;
  for (const store of REGISTER_STORES) {
    entries[store] = await everyEntry(source, store, keys);
    const { missing, changed, later } = compareRegister(new Map(entries[store].map(({ k, v }) => [k, v])), await registerEntries(vault, manifest, store, keys));
    sound &&= missing.length + changed.length === 0;
    say(`${store} : ${entries[store].length} entrée(s) en ligne, ${later} depuis la sauvegarde, ${missing.length} disparue(s), ${changed.length} modifiée(s).`);
  }
  say(sound ? "Registres en ligne SAINS." : "Registres en ligne DOUTEUX : ne pas les rejouer, utiliser la copie (--hors-ligne).");
  return { sound, entries };
}

const INCIDENT = "incident.json";
const readIncident = (folder: string) => JSON.parse(readFileSync(join(folder, INCIDENT), "utf8")) as Incident;
const writeIncident = (folder: string, incident: Incident) => {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(join(folder, INCIDENT), JSON.stringify(incident), { mode: 0o600 });
};

export async function main(argv: readonly string[], { env, say, now = () => new Date() }: Io): Promise<number> {
  const [command, ...args] = argv;
  const [first, second] = args.filter((arg) => !arg.startsWith("--"));
  switch (command) {
    case "cles": {
      if (!first) break;
      const folder = first;
      if (existsSync(join(folder, "fiche-de-recuperation.txt"))) throw new Error("des clés existent déjà dans ce dossier. Rien n'a été modifié.");
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const [po, trusted, secret] = [newIdentity(), newIdentity(), newWorkerSecret()];
      const { verifyKey, identity } = worker(secret);
      const sheet = (owner: string, key: string) => `FICHE DE RÉCUPÉRATION HERITAGE — ${owner}\nCréée le ${now().toISOString().slice(0, 10)}\n\nCette clé ouvre les sauvegardes. À imprimer, mettre sous enveloppe, ne jamais envoyer.\n\n${key}\n\nClé de contrôle des signatures (publique) :\n${verifyKey}\n\nOutil public capable d'ouvrir les fichiers : age (https://age-encryption.org)\n`;
      writeFileSync(join(folder, "fiche-de-recuperation.txt"), sheet("PO", po.secret), { mode: 0o600, flag: "wx" });
      writeFileSync(join(folder, "fiche-personne-de-confiance.txt"), sheet("PERSONNE DE CONFIANCE", trusted.secret), { mode: 0o600, flag: "wx" });
      writeFileSync(join(folder, "machine-de-sauvegarde.env"), `HERITAGE_BACKUP_RECIPIENTS=${po.recipient},${trusted.recipient}\nHERITAGE_BACKUP_WORKER_KEY=${secret}\n`, { mode: 0o600, flag: "wx" });
      writeFileSync(join(folder, "controle-et-copie.env"), `HERITAGE_BACKUP_LIST_KEY=${secretText(identity)}\nHERITAGE_BACKUP_VERIFY_KEY=${verifyKey}\n`, { mode: 0o600, flag: "wx" });
      say(`Quatre fichiers créés dans ${folder} : deux fiches à imprimer puis effacer, un réglage pour la machine de sauvegarde, un réglage pour le ménage et la copie sur disque.`);
      return 0;
    }
    case "sauvegarder": {
      const vault = vaultOf(env), own = worker(need(env, "WORKER_KEY")), recipients = recipientsOf(env);
      const { url, ...source } = sourceOf(env);
      if (!url) throw new Error("réglage absent : HERITAGE_BACKUP_SOURCE_URL");
      const email = env.HERITAGE_BACKUP_SOURCE_EMAIL, redo = args.find((arg) => arg.startsWith("--refaire="))?.slice("--refaire=".length);
      const files = storage({ url, apiKey: need(env, "SOURCE_KEY"), ...(email ? { login: { email, password: need(env, "SOURCE_PASSWORD") } } : {}) });
      const started = Date.now();
      try {
        const { manifest, copied, kept } = await createBackup({ source: { ...source, storage: files, registers: registersOf(env), code: env.HERITAGE_BACKUP_CODE ?? null },
          vault, worker: own, recipients, now, log: say, redo: redo === "tout" ? "all" : redo?.split(",") });
        say(`${manifest.complete ? "SAUVEGARDE VALIDE" : "SAUVEGARDE INCOMPLÈTE"} en ${Math.round((Date.now() - started) / 100) / 10} s`
          + ` — ${copied.files} fichier(s) nouveau(x) (${size(copied.bytes)}), ${kept.files} inchangé(s) non recopié(s) (${size(kept.bytes)}).`);
        for (const problem of manifest.problems.slice(0, 20)) say(`  non copié : ${problem.kind} ${problem.what}`);
        return manifest.complete ? 0 : 1;
      } finally {
        await writeState(vault, own, now());
      }
    }
    case "releve": {
      const vault = vaultOf(env), own = worker(need(env, "WORKER_KEY"));
      const statement = await takeStatement({ source: sourceOf(env), vault, worker: own, recipients: recipientsOf(env), now, final: flag(args, "final") });
      await writeState(vault, own, now());
      const count = (state: string) => statement.memorials.filter((m) => m.state === state).length;
      say(`Relevé${statement.final ? " FINAL" : ""} : ${count("public")} en ligne, ${count("withdrawn")} retiré(s), ${count("deleted")} supprimé(s), ${statement.deletions.rank} reçu(s).`);
      return 0;
    }
    case "etat": {
      const { ok, text } = await status(vaultOf(env), readerOf(env), now());
      say(text.trimEnd());
      return ok ? 0 : 1;
    }
    case "verifier": {
      const vault = vaultOf(env), reader = readerOf(env), manifest = await chosen(env, vault, reader);
      const keys = env.HERITAGE_BACKUP_IDENTITY_FILE ? offline(env) : undefined;
      const check = await verifyBackup(vault, manifest, reader, flag(args, "empreintes") ? "empreintes" : "presence", keys);
      const defects = [...check.missing, ...check.altered], sound = defects.length === 0;
      say(`${!sound ? "DÉFECTUEUSE" : flag(args, "empreintes") ? "INTACTE, chaque objet relu" : "COMPLÈTE, présence et tailles contrôlées"} : sauvegarde du ${manifest.startedAt}, ${check.objects} objets, ${size(check.bytes)}, ${check.missing.length} absent(s), ${check.altered.length} altéré(s).`);
      for (const key of defects.slice(0, 20)) say(`  ${key}`);
      // La base est recopiée à chaque passage : elle se répare d'elle-même.
      const lasting = defects.filter((key) => !key.startsWith("bases/"));
      if (!sound) say(`Réparation : sauvegarder${lasting.length ? ` --refaire=${lasting.length > 20 ? "tout" : lasting.join(",")}` : ""}`);
      return sound ? 0 : 1;
    }
    case "copier-disque": {
      if (!first) break;
      const result = await mirror(vaultOf(env), openVault(`dossier:${first}`), readerOf(env), { confirmed: flag(args, "confirmer") });
      say(`Disque à jour, sauvegarde du ${result.backup} : ${result.copied} objet(s) copié(s) (${size(result.bytes)}), ${result.present} déjà présent(s), ${result.removed} expiré(s) retiré(s).`);
      return 0;
    }
    case "menage": {
      const result = await prune(vaultOf(env), readerOf(env), { now: now(), dryRun: flag(args, "simulation"), confirmed: flag(args, "confirmer") });
      say(`${flag(args, "simulation") ? "SIMULATION" : "Ménage fait"} : ${result.kept.length} sauvegarde(s) gardée(s), ${result.expired.length} expirée(s), ${result.removed} objet(s) retiré(s) (${size(result.bytes)}).`);
      return 0;
    }
    case "extraire": {
      if (!first || !second) break;
      const vault = vaultOf(env), reader = { ...readerOf(env), identities: offline(env) };
      let count = 0;
      for await (const { path, content } of extract(vault, await chosen(env, vault, reader), reader, first)) {
        const file = join(second, ...path.split("/").filter((part) => part !== "..")); // noms issus d'un manifeste signé
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content, { mode: 0o600, flag: "wx" });
        count += 1;
      }
      say(`${count} fichier(s) récupéré(s), empreintes vérifiées.`);
      return count ? 0 : 1;
    }
    case "restaurer": {
      if (!first) break;
      const target = targetOf(env), vault = vaultOf(env), reader = { ...readerOf(env), identities: offline(env) };
      if (existsSync(join(first, INCIDENT))) throw new Error("ce dossier d'incident a déjà servi. Rien n'a été fait.");
      const manifest = await chosen(env, vault, reader);
      if (!manifest.complete) say(`ATTENTION : sauvegarde INCOMPLÈTE, choisie explicitement : ${manifest.problems.length} élément(s) non copié(s).`);
      const result = await restoreDatabase({ vault, manifest, identities: reader.identities, target: target.database });
      const closed = await closeAll(target.database);
      writeIncident(first, { backupAt: manifest.startedAt, origin: manifest.origin, closed });
      say(`Base du ${manifest.startedAt} restaurée : ${result.tables} tables, ${result.identical ? "contenu, structure et droits IDENTIQUES à la sauvegarde" : "ÉCARTS À EXAMINER"}.`);
      for (const [what, d] of Object.entries({ contenu: result.rows, structure: result.structure })) for (const [kind, list] of Object.entries(d)) for (const item of list.slice(0, 10)) say(`  ${what} ${kind} : ${item}`);
      say(`${closed.length} hommage(s) publié(s) fermé(s) au public jusqu'à confirmation par un relevé.`);
      say("Suite : « rejouer », « restaurer-fichiers », puis « rouvrir ».");
      return result.identical ? 0 : 1;
    }
    case "fermer": {
      if (!first || !second) break;
      const backupAt = new Date(second);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(second) || !(backupAt.getTime() <= now().getTime())) throw new Error("date de la sauvegarde Supabase attendue, par exemple 2027-01-02T03:10:00Z. Rien n'a été fait.");
      const target = targetOf(env), vault = vaultOf(env), statement = await latestStatement(vault, readerOf(env));
      if (!statement) throw new Error("aucun relevé lisible. Rien n'a été fait.");
      const before = existsSync(join(first, INCIDENT)) ? readIncident(first) : null;
      const closed = await closeAll(target.database);
      // Relancée, elle ajoute ce qu'elle vient de fermer à ce qui l'était déjà.
      const known = new Map([...(before?.closed ?? []), ...closed].map((memorial) => [memorial.id, memorial]));
      writeIncident(first, { backupAt: before?.backupAt ?? backupAt.toISOString(), origin: before?.origin ?? statement.origin, closed: [...known.values()] });
      say(`${closed.length} hommage(s) publié(s) fermé(s) au public jusqu'à confirmation par un relevé.`);
      return 0;
    }
    case "restaurer-fichiers": {
      const target = targetOf(env), vault = vaultOf(env), reader = { ...readerOf(env), identities: offline(env) };
      const result = await restoreFiles({ vault, manifest: await chosen(env, vault, reader), reader, target: target.database, files: target.files(), statement: await latestStatement(vault, reader) });
      say(`Fichiers : ${result.written} rendu(s) (${size(result.bytes)}), ${result.present} déjà présent(s), ${result.skippedDeleted} d'hommages supprimés non rendu(s), ${result.skippedUnknown} devenu(s) inutile(s), ${result.failed.length} en échec.`);
      for (const line of result.failed.slice(0, 20)) say(`  échec : ${line}`);
      say(`Contrôle de la destination : ${result.verified} fichier(s) identique(s) sur ${result.expected} attendu(s).`);
      say(result.stillMissing.length ? `${result.stillMissing.length} fichier(s) cité(s) par un hommage MANQUENT :\n  ${result.stillMissing.slice(0, 20).join("\n  ")}`
        : `Aucun fichier sauvegardé ne manque${result.missingBefore ? ` ; ${result.missingBefore} étaient déjà absents du site avant la sauvegarde` : ""}.`);
      return result.failed.length + result.stillMissing.length + (result.expected - result.verified) ? 1 : 0;
    }
    case "controler-registres": {
      const vault = vaultOf(env);
      return (await liveRegisters(env, vault, await chosen(env, vault, readerOf(env)), say)).sound ? 0 : 1;
    }
    case "rejouer": {
      const target = targetOf(env), vault = vaultOf(env), reader = readerOf(env), keys = offline(env), receiptKey = env.HERITAGE_DELETION_RECEIPT_KEY;
      const manifest = await chosen(env, vault, reader);
      let entries: Record<RegisterName, Entries>;
      if (flag(args, "hors-ligne")) {
        entries = {} as typeof entries;
        for (const store of REGISTER_STORES) entries[store] = await registerEntries(vault, manifest, store, keys);
        say("Registres lus dans la copie, complétés par le dernier relevé.");
      } else {
        const live = await liveRegisters(env, vault, manifest, say);
        if (!live.sound) return 1;
        entries = live.entries;
      }
      const { register, head } = offlineDeletionRegister(entries["heritage-deletion-register-v1"], await latestStatement(vault, reader));
      const journal = journalInMemory(new Map(entries["heritage-premium-journal-v1"].map(({ k, v }, index) => [k, { data: v, etag: `"copie-${index}"` }])));
      // À partir d'ici, tout est fait par les outils déjà qualifiés (S2, Chef 11).
      const rehearsal = await prepareRehearsal({ journal, register, epoch: head?.epoch, receiptKey }, target.url);
      const client = createClient(target.url, target.key, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error } = await client.storage.createBucket(rehearsal.marker, { public: false });
      if (error) throw new Error("restauration : la destination ne répond pas à sa clé de service. Rien n'a été rejoué.");
      try {
        for (const line of await execute(target.database, replaySql(rehearsal))) say(line);
        const run = await recoverCopy(rehearsal, supabasePremiumEngine(client), receiptKey);
        const { suppressions_rejouees, droits_rendus, anomalies, non_resolues, reussie } = rehearsalSummary(rehearsal, run);
        say(`Suppressions définitives rejouées : ${suppressions_rejouees}. Droits rendus : ${droits_rendus.cles} clé(s), ${droits_rendus.attributions} attribution(s), ${droits_rendus.echeances} échéance(s).`
          + ` Anomalies : ${anomalies}. Non résolues : ${non_resolues}.`);
        return reussie ? 0 : 1;
      } finally {
        await client.storage.deleteBucket(rehearsal.marker);
      }
    }
    case "restaurer-registres": {
      const access = blobsAccess(env, "TARGET_REGISTERS");
      allowedRegisterTarget(access.siteID);
      const vault = vaultOf(env), reader = readerOf(env), manifest = await chosen(env, vault, reader);
      let sound = true;
      for (const store of REGISTER_STORES) {
        const copied = await registerEntries(vault, manifest, store, offline(env));
        // Les reçus scellés après la sauvegarde sont dans le relevé : la base rejouée et le registre recréé doivent s'accorder.
        const entries = store === "heritage-deletion-register-v1" ? offlineDeletionRegister(copied, await latestStatement(vault, reader)).entries : copied;
        const result = await restoreRegister(blobsRegister(access, store), entries);
        sound &&= result.conflicts.length === 0;
        say(`${store} : ${entries.length} entrée(s), ${result.created} créée(s), ${result.present} déjà présente(s), ${result.conflicts.length} contradiction(s).`);
      }
      return sound ? 0 : 1;
    }
    case "restaurer-code": {
      if (!first) break;
      if (existsSync(first)) throw new Error("le dossier existe déjà. Rien n'a été fait.");
      const vault = vaultOf(env), reader = readerOf(env), { code } = await chosen(env, vault, reader);
      if (!code) throw new Error("cette sauvegarde ne contient pas le code");
      mkdirSync(`${first}.parts`, { mode: 0o700 });
      const files: string[] = [];
      for (const [index, part] of code.parts.entries()) {
        files.push(join(`${first}.parts`, `${index}.bundle`));
        writeFileSync(files[index], await readStored(vault, part, offline(env)), { mode: 0o600 });
      }
      await unbundle(first, files.map((file) => resolve(file)), code.commit);
      say(`Code restauré au commit ${code.commit}.`);
      return 0;
    }
    case "rouvrir": {
      if (!first) break;
      const target = targetOf(env), vault = vaultOf(env), reader = readerOf(env);
      const statement = await latestStatement(vault, reader);
      if (!statement) throw new Error("aucun relevé lisible. Rien n'a été rouvert.");
      const result = await reopen(target.database, readIncident(first), statement, flag(args, "accepter-fenetre"));
      say(`Relevé du ${statement.takenAt}${statement.final ? " (final)" : ""} : ${result.reopened.length} rouvert(s), ${result.keptWithdrawn.length} retiré(s) depuis la sauvegarde et laissé(s) fermé(s),`
        + ` ${result.deletedSince.length} supprimé(s) depuis, ${result.unknown.length} inconnu(s) laissé(s) fermé(s), ${result.touchedByFamily.length} modifié(s) par la famille.`);
      return 0;
    }
    case "autoriser": {
      if (!first) break;
      const target = targetOf(env), configuration = deletionRegisterConfiguration(env), keyFile = env.HERITAGE_RECOVERY_OPERATOR_PRIVATE_KEY_FILE;
      readIncident(first); // la fermeture a bien eu lieu
      if (!flag(args, "controles-faits")) throw new Error("les contrôles de la procédure (docs/cor03 §6) doivent être faits, puis confirmés par --controles-faits. Rien n'a été autorisé.");
      if (!configuration || !keyFile) throw new Error("réglages absents : HERITAGE_DELETION_REGISTER_EPOCH, HERITAGE_DELETION_RECEIPT_KEY, HERITAGE_DELETION_BLOBS_SITE, HERITAGE_RECOVERY_OPERATOR_PRIVATE_KEY_FILE");
      const store = "heritage-deletion-register-v1" as const;
      let register: Pick<RegisterStore, "list" | "get">;
      if (env.HERITAGE_BACKUP_TARGET_REGISTERS_SITE) register = blobsRegister(blobsAccess(env, "TARGET_REGISTERS"), store);
      else {
        const source = registersOf(env);
        if (!source) throw new Error("réglage absent : registre du site à rouvrir");
        const entries = new Map((await everyEntry(source, store, offline(env))).map(({ k, v }) => [k, v]));
        register = { list: async () => [...entries.keys()], get: async (key) => entries.get(key) ?? null };
      }
      const site = env.HERITAGE_BACKUP_TARGET_REGISTERS_SITE ?? env.HERITAGE_BACKUP_REGISTERS_SITE;
      if (site && site !== configuration.site) throw new Error("autorisation : le registre lu n'est pas celui du site à rouvrir (HERITAGE_DELETION_BLOBS_SITE). Rien n'a été autorisé.");
      const { incident, permit, rank } = await release({ target: target.database, origin: target.url, register, configuration, privateKey: readFileSync(keyFile, "utf8"), now: now() });
      writeFileSync(join(first, "permis.txt"), `HERITAGE_RECOVERY_INCIDENT=${incident}\nHERITAGE_RECOVERY_RELEASE=${permit}\n`, { mode: 0o600 });
      say(`Registre des suppressions dégelé au rang ${rank}. Permis signé pour cette base seulement : ${join(first, "permis.txt")}.`);
      say("À poser sur le site de reprise avec son adresse Supabase ; sans lui, le site répond « maintenance ».");
      return 0;
    }
    case "rapprocher-stripe": {
      if (!first || !second) break;
      const environment = need(env, "STRIPE_ENVIRONMENT");
      if (environment !== "test" && environment !== "live") throw new Error("HERITAGE_BACKUP_STRIPE_ENVIRONMENT : test ou live");
      const report = await compareCommerce(targetOf(env).database, environment, JSON.parse(readFileSync(first, "utf8")), JSON.parse(readFileSync(second, "utf8")), env.HERITAGE_BACKUP_STRIPE_SINCE ?? "1970");
      say(`Stripe : ${report.sessionsPaid} paiement(s), ${report.refunds} remboursement(s). Écarts avec la base restaurée : ${report.gaps.length}.`);
      for (const gap of report.gaps) say(`  ${gap.kind} ${gap.ref}${gap.amount === null ? "" : ` ${gap.amount / 100} ${gap.currency}`}`);
      return report.gaps.length ? 1 : 0;
    }
  }
  say(USAGE);
  return 2;
}

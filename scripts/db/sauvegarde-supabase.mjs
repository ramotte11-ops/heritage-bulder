#!/usr/bin/env node
/**
 * HERITAGE HOMMAGE — sauvegarde manuelle de Supabase, chiffrée et éprouvée.
 *
 *   node sauvegarde-supabase.mjs creer                  lit la base, écrit un fichier chiffré, le restaure pour preuve
 *   node sauvegarde-supabase.mjs verifier  <fichier>    refait la preuve de restauration, sans connexion
 *   node sauvegarde-supabase.mjs restaurer <fichier>    remet la base dans l'état du fichier (incident seulement)
 *
 * Options : --outils <dossier bin de PostgreSQL>   --dossier <où ranger les fichiers>   --certificat <fichier .crt>
 *   restaurer : --comptes (rajoute les comptes disparus)   --rejeu-prevu   --projet <référence> (base neuve)
 *
 * Un seul fichier, Node 22 ou plus, aucun paquet. Il faut les programmes de PostgreSQL de la même version majeure que
 * la base. `creer` et `verifier` n'écrivent rien dans Supabase. Les mots de passe se saisissent masqués : jamais en
 * argument, dans un fichier ou à l'écran. Périmètre, limites et procédure : docs/sauvegarde-manuelle-supabase.md.
 */
import { spawn, spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const PROJET = "nudqzbdfnjzlnyffllgs"; // Supabase B
const INTERDIT = "pbgzyyqdbdrhgnkzmxyn"; // Supabase A : aucune connexion, jamais
const MAGIQUE = Buffer.from("HERITAGE-SAUVEGARDE-1\n");
const PHRASE_MIN = 20;
// Tables qui ont un double hors de la base (journal Premium, registre des suppressions, Stripe).
const A_REJOUER = /^public\.(memorial_deletion_|memorial_access_events$|entitlements$|commerce_|stripe_)/;
const COMPTES = ["users", "identities"];
// Fonctions dont l'installation c13 vérifie l'empreinte exacte : des fins de ligne Windows l'arrêteraient, sans dommage.
const VERIFIEES = ["read_public_memorial_v1", "read_memorial_republication_v1", "commit_memorial_republication_v1", "commit_memorial_draft_edit_v1", "record_symbolic_offering_v1"];
// Autorité publique de Supabase, « Supabase Root 2021 CA » (Database Settings > SSL Configuration).
const AUTORITE = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----
`;

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    outils: { type: "string" }, dossier: { type: "string" }, certificat: { type: "string" }, projet: { type: "string" },
    comptes: { type: "boolean" }, "rejeu-prevu": { type: "boolean" },
  },
});
const WINDOWS = process.platform === "win32";
const travail = mkdtempSync(join(tmpdir(), "heritage-"));
let grappe = null, outils = "";

class Arret extends Error {}
const arret = (message) => { throw new Arret(message); };
const dire = (texte = "") => console.log(texte);
const sha = (octets) => createHash("sha256").update(octets).digest("hex");
const lit = (texte) => `'${String(texte).replaceAll("'", "''")}'`;
const OUTIL = sha(readFileSync(fileURLToPath(import.meta.url)));
const taille = (n) => (n < 1e6 ? `${Math.ceil(n / 1e3)} Ko` : `${(n / 1e6).toFixed(1)} Mo`);
/** Un message d'erreur de PostgreSQL peut citer une ligne de données (CONTEXT, DETAIL) : seul le motif est gardé. */
const CAUSES = [
  [/password authentication failed|Tenant or user not found/i, "mot de passe de la base refusé. Après plusieurs essais, attendre quelques minutes"],
  [/certificate verify failed|certificate/i, "le serveur n'est pas reconnu comme Supabase. Télécharger le certificat (Database Settings > SSL Configuration) et l'indiquer avec --certificat"],
  [/could not translate host name|timeout expired|Connection refused|Network is unreachable/i, "Supabase ne répond pas : réseau, pare-feu ou projet en pause"],
];
const motif = (erreur) => CAUSES.find(([signe]) => signe.test(erreur))?.[1] ??
  (erreur.split(/\r?\n/).filter((l) => /(ERROR|FATAL|ERREUR|error|could not|failed)/.test(l) && !/^(CONTEXT|DETAIL|LINE)/.test(l))
    .slice(0, 3).map((l) => l.replace(/^psql:.*?:\d+: ERROR:\s*/, "")).join(" / ").slice(0, 400) || "sans message");

// ------------------------------------------------------------------------------------------------------- saisie
let lignes = null;
async function demander(question, masque = false) {
  process.stdout.write(question);
  if (!process.stdin.isTTY) {
    lignes ??= readFileSync(0, "utf8").split(/\r?\n/);
    process.stdout.write("\n");
    return (lignes.shift() ?? "").trim();
  }
  return new Promise((ok, ko) => {
    const flux = process.stdin;
    let saisi = "";
    flux.setRawMode(true).setEncoding("utf8").resume();
    const fin = (suite) => { flux.off("data", lire); flux.setRawMode(false).pause(); process.stdout.write("\n"); suite(); };
    const lire = (morceau) => {
      for (const c of morceau.replace(/\x1b\[20[01]~/g, "")) {
        if (c === "\r" || c === "\n") return fin(() => ok(saisi.trim()));
        if (c === "\u0003") return fin(() => ko(new Arret("Interrompu.")));
        if (c === "\b" || c === "\u007f") { if (saisi) { saisi = saisi.slice(0, -1); process.stdout.write("\b \b"); } continue; }
        if (c < " ") continue;
        saisi += c;
        process.stdout.write(masque ? "*" : c);
      }
    };
    flux.on("data", lire);
  });
}

// ------------------------------------------------------------------------------------- programmes de PostgreSQL
const programme = (nom) => join(outils, WINDOWS ? `${nom}.exe` : nom);
function trouverOutils() {
  const maison = homedir();
  const extraits = ["Downloads", "Téléchargements", "Desktop", "Documents"].flatMap((d) => {
    const base = join(maison, d);
    if (!existsSync(base)) return [];
    return [base, ...readdirSync(base).filter((n) => /^(postgresql|pgsql)/i.test(n)).map((n) => join(base, n))].map((b) => join(b, "pgsql", "bin"))
      .concat(join(base, "pgsql", "bin"));
  });
  const candidats = options.outils ? [resolve(options.outils), join(resolve(options.outils), "bin")]
    : WINDOWS ? [...extraits, ...["17", "18", "16", "15"].map((v) => `C:\\Program Files\\PostgreSQL\\${v}\\bin`)]
      : [...extraits, ...["17", "18", "16", "15"].map((v) => `/usr/lib/postgresql/${v}/bin`), "/opt/homebrew/opt/postgresql@17/bin"];
  const trouve = candidats.find((d) => ["pg_dump", "pg_restore", "psql", "initdb", "pg_ctl"].every((n) => existsSync(join(d, WINDOWS ? `${n}.exe` : n))));
  if (!trouve) arret("Programmes de PostgreSQL introuvables. Extraire l'archive officielle dans Téléchargements, ou ajouter --outils \"chemin\\pgsql\\bin\".");
  return trouve;
}
function versionOutils() {
  const r = spawnSync(programme("pg_dump"), ["--version"], { encoding: "utf8" });
  const v = /(\d+)(\.\d+)*/.exec(r.stdout ?? "");
  if (!v) arret("Les programmes de PostgreSQL ne démarrent pas. Sous Windows, installer d'abord « Microsoft Visual C++ Redistributable x64 ».");
  return Number(v[1]);
}
const milieu = (cible) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([n]) => !/^PG/i.test(n))),
  ...cible, PGCLIENTENCODING: "UTF8", PGGSSENCMODE: "disable", PGAPPNAME: "heritage-sauvegarde", LC_ALL: "C", LC_MESSAGES: "C",
});
/** Lance un programme et rend sa sortie en octets. */
function lancer(nom, args, { cible, entree } = {}) {
  return new Promise((ok, ko) => {
    const p = spawn(programme(nom), args, { env: milieu(cible), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const sortie = [], erreur = [];
    p.stdout.on("data", (b) => sortie.push(b));
    p.stderr.on("data", (b) => erreur.push(b));
    p.stdin.on("error", () => {});
    p.on("error", ko);
    p.on("close", (code) => code === 0 ? ok(Buffer.concat(sortie)) : ko(new Arret(`${nom} a échoué : ${motif(Buffer.concat(erreur).toString("utf8"))}`)));
    p.stdin.end(entree ?? "");
  });
}
/**
 * Rend le SQL d'une archive, à l'octet près. Il passe par un fichier, jamais par la sortie standard : sous Windows,
 * celle-ci est en mode texte et ajoute un retour chariot à chaque ligne, donc dans le corps des fonctions.
 */
async function extraire(entree, ...args) {
  const fichier = join(travail, "extrait.sql");
  try { await lancer("pg_restore", [`--file=${fichier}`, ...args], { entree }); return readFileSync(fichier); }
  finally { rmSync(fichier, { force: true }); }
}
/** Une session psql gardée ouverte : l'instantané qu'elle exporte reste valable pendant les copies. */
class Session {
  constructor(cible) {
    this.p = spawn(programme("psql"), ["-X", "-q", "-t", "-A", "-w", "-v", "ON_ERROR_STOP=1"], { env: milieu(cible), stdio: "pipe", windowsHide: true });
    this.sortie = Buffer.alloc(0); this.erreur = ""; this.attente = null;
    this.p.stdin.on("error", () => {});
    this.p.stdout.on("data", (b) => { this.sortie = Buffer.concat([this.sortie, b]); this.lire(); });
    this.p.stderr.on("data", (b) => { this.erreur += b.toString("utf8"); });
    this.p.on("error", (e) => this.finir(e.message));
    this.p.on("close", () => this.finir(motif(this.erreur)));
  }
  lire() {
    if (!this.attente) return;
    const marque = Buffer.from(this.attente.marque), i = this.sortie.indexOf(marque);
    if (i < 0) return;
    const texte = this.sortie.subarray(0, i).toString("utf8").replaceAll("\r\n", "\n").trim();
    this.sortie = this.sortie.subarray(i + marque.length);
    const { ok } = this.attente; this.attente = null; ok(texte);
  }
  finir(raison) { this.close = raison; if (this.attente) { const { ko } = this.attente; this.attente = null; ko(new Arret(raison)); } }
  sql(texte) {
    if (this.close !== undefined) return Promise.reject(new Arret(this.close));
    return new Promise((ok, ko) => {
      const marque = `=fin=${randomBytes(6).toString("hex")}=`;
      this.attente = { marque, ok, ko };
      this.p.stdin.write(`${texte}\n\\echo ${marque}\n`);
    });
  }
  async json(texte) { return JSON.parse(await this.sql(texte)); }
  async fermer() { if (this.close === undefined) { const fini = new Promise((ok) => this.p.on("close", ok)); this.p.stdin.end("\\q\n"); await fini; } }
}

// ------------------------------------------------------------------------------------------------------ connexion
async function connexion() {
  const ref = options.projet ?? PROJET;
  if (ref === INTERDIT) arret("Ce projet est l'ancienne base (Supabase A) : aucune connexion.");
  if (!/^[a-z]{20}$/.test(ref)) arret("Référence de projet illisible.");
  dire(`Projet attendu : ${ref}${ref === PROJET ? " (Supabase B)" : " — CE N'EST PAS SUPABASE B"}`);
  const adresse = (await demander("Adresse « Session pooler » (Connect), telle quelle : ")).replace(/^psql\s+/, "").replace(/^["']|["']$/g, "");
  const m = /^postgres(?:ql)?:\/\/([^:@/]+)(?::.*)?@([^:/?@]+):(\d+)\/([^?/]+)/.exec(adresse);
  if (!m) arret("Adresse illisible. Elle commence par postgresql:// et se copie dans Supabase, bouton « Connect », « Session pooler ».");
  const [, utilisateur, hote, port, base] = m;
  if (adresse.includes(INTERDIT)) arret("Cette adresse est celle de l'ancienne base (Supabase A). Rien n'a été fait.");
  const directe = hote === `db.${ref}.supabase.co` && utilisateur === "postgres";
  const relais = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(hote) && utilisateur === `postgres.${ref}`;
  if (!directe && !relais) arret(`Cette adresse n'est pas celle du projet ${ref}. Rien n'a été fait.`);
  if (port !== "5432") arret("Port 6543 : c'est le « Transaction pooler ». Prendre « Session pooler » (port 5432).");
  const motDePasse = await demander("Mot de passe de la base (masqué) : ", true);
  if (!motDePasse) arret("Mot de passe vide.");
  const certificat = join(travail, "autorite.crt");
  writeFileSync(certificat, options.certificat ? readFileSync(resolve(options.certificat)) : AUTORITE);
  return { ref, cible: {
    PGHOST: hote, PGPORT: port, PGUSER: utilisateur, PGDATABASE: base, PGPASSWORD: motDePasse,
    PGSSLMODE: "verify-full", PGSSLROOTCERT: certificat, PGCONNECT_TIMEOUT: "20",
  } };
}
async function phrase(nouvelle) {
  const p = await demander(nouvelle ? `Phrase de chiffrement, ${PHRASE_MIN} caractères au moins (masquée) : ` : "Phrase de chiffrement (masquée) : ", true);
  if (nouvelle) {
    if (p.length < PHRASE_MIN) arret(`Phrase trop courte : ${PHRASE_MIN} caractères au moins.`);
    if (p !== await demander("La même, une seconde fois : ", true)) arret("Les deux saisies diffèrent.");
  }
  return p;
}

// --------------------------------------------------------------------------------------------- fichier chiffré
// AES-256-GCM : un octet modifié ou une mauvaise phrase, et rien ne s'ouvre. Clé dérivée par scrypt (128 Mio).
const SCRYPT = { N: 2 ** 17, r: 8, p: 1 };
const cle = (texte, sel) => scryptSync(texte.normalize("NFC"), sel, 32, { ...SCRYPT, maxmem: 256 * 2 ** 20 });
function sceller(parties, secret) {
  const index = Buffer.from(JSON.stringify(Object.entries(parties).map(([nom, o]) => ({ nom, octets: o.length, sha256: sha(o) }))));
  const long = Buffer.alloc(4); long.writeUInt32BE(index.length);
  const sel = randomBytes(16), iv = randomBytes(12), chiffre = createCipheriv("aes-256-gcm", cle(secret, sel), iv);
  chiffre.setAAD(MAGIQUE);
  const corps = [long, index, ...Object.values(parties)].map((o) => chiffre.update(o));
  chiffre.final();
  return Buffer.concat([MAGIQUE, sel, iv, chiffre.getAuthTag(), ...corps]);
}
function ouvrir(fichier, secret) {
  const o = readFileSync(fichier);
  if (!o.subarray(0, MAGIQUE.length).equals(MAGIQUE)) arret("Ce fichier n'est pas une sauvegarde HERITAGE.");
  let i = MAGIQUE.length;
  const prendre = (n) => o.subarray(i, (i += n));
  const sel = prendre(16), iv = prendre(12), sceau = prendre(16);
  const chiffre = createDecipheriv("aes-256-gcm", cle(secret, sel), iv);
  chiffre.setAAD(MAGIQUE); chiffre.setAuthTag(sceau);
  let clair;
  try { clair = Buffer.concat([chiffre.update(o.subarray(i)), chiffre.final()]); }
  catch { arret("Le fichier ne s'ouvre pas : phrase différente, ou fichier abîmé."); }
  const n = clair.readUInt32BE(0);
  let j = 4 + n;
  const parties = {};
  for (const p of JSON.parse(clair.subarray(4, j).toString("utf8"))) {
    parties[p.nom] = clair.subarray(j, (j += p.octets));
    if (sha(parties[p.nom]) !== p.sha256) arret(`Partie abîmée : ${p.nom}.`);
  }
  return { ...parties, inventaire: JSON.parse(parties.inventaire.toString("utf8")) };
}

// ---------------------------------------------------------------------------------------------------- inventaire
const REGLAGES = `set timezone = 'UTC'; set datestyle = 'ISO, MDY'; set intervalstyle = 'postgres'; set extra_float_digits = 1;
set bytea_output = 'hex'; set statement_timeout = 0; set search_path = pg_catalog;`;
const SCHEMAS = `(n.nspname = 'public' or n.nspname like 'heritage\\_%' or n.nspname = 'supabase_migrations')`;
const HORS_EXTENSION = (classe, oid) => `not exists (select 1 from pg_depend d where d.classid = '${classe}'::regclass and d.objid = ${oid} and d.deptype = 'e')`;
const acl = (a) => `coalesce((select string_agg(x::text, ',' order by x::text collate "C") from unnest(${a}) x), '')`;
/**
 * Une ligne (nature, nom, définition) par objet : colonnes, contraintes, index, politiques, fonctions, droits, déclencheurs…
 * PostgreSQL réécrit une condition recopiée avec moins de parenthèses, « ((a AND b) AND c) » devenant « (a AND b AND c) » :
 * les conditions se comparent sans elles. Tout le reste se compare au caractère près.
 */
const sansParentheses = (expression) => `translate(${expression}, '()', '')`;
const OBJETS = `
  select 'schema' as nature, n.nspname::text as nom, concat_ws('|', n.nspowner::regrole, ${acl("coalesce(n.nspacl, acldefault('n', n.nspowner))")}) as def
    from pg_namespace n where ${SCHEMAS} and n.nspname <> 'public'
  union all
  select 'relation ' || c.relkind::text, c.oid::regclass::text, concat_ws('|', c.relowner::regrole, c.relrowsecurity, c.relforcerowsecurity, c.relpersistence, c.reloptions,
         ${acl("coalesce(c.relacl, acldefault(case c.relkind when 'S' then 's' else 'r' end::\"char\", c.relowner))")}, obj_description(c.oid, 'pg_class'),
         case when c.relkind in ('v','m') then pg_get_viewdef(c.oid) end, (select concat_ws(',', q.seqtypid::regtype, q.seqstart, q.seqincrement, q.seqmax, q.seqmin, q.seqcycle) from pg_sequence q where q.seqrelid = c.oid))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS} and c.relkind in ('r','p','v','m','S','f') and ${HORS_EXTENSION("pg_class", "c.oid")}
  union all
  select 'colonne', a.attrelid::regclass || '.' || a.attname, concat_ws('|', row_number() over (partition by a.attrelid order by a.attnum), format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity,
         a.attgenerated, a.attcollation::regcollation, ${sansParentheses("pg_get_expr(ad.adbin, ad.adrelid)")}, ${acl("a.attacl")}, col_description(a.attrelid, a.attnum))
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
   where ${SCHEMAS} and c.relkind in ('r','p','v','m','f') and a.attnum > 0 and not a.attisdropped
  union all
  select 'contrainte', k.conrelid::regclass || '.' || k.conname, concat_ws('|', ${sansParentheses("pg_get_constraintdef(k.oid)")}, k.convalidated, obj_description(k.oid, 'pg_constraint'))
    from pg_constraint k join pg_namespace n on n.oid = k.connamespace where ${SCHEMAS} and k.conrelid <> 0
  union all
  select 'index', i.indexrelid::regclass::text, concat_ws('|', ${sansParentheses("pg_get_indexdef(i.indexrelid)")}, i.indisvalid, i.indisclustered, obj_description(i.indexrelid, 'pg_class'))
    from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS}
  union all
  select 'politique', p.polrelid::regclass || '.' || p.polname, concat_ws('|', p.polcmd, p.polpermissive, (select string_agg(case r when 0 then 'public' else r::regrole::text end, ',' order by r::regrole::text collate "C") from unnest(p.polroles) r),
         ${sansParentheses("pg_get_expr(p.polqual, p.polrelid)")}, ${sansParentheses("pg_get_expr(p.polwithcheck, p.polrelid)")})
    from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS}
  union all
  select 'declencheur', t.tgrelid::regclass || '.' || t.tgname, concat_ws('|', pg_get_triggerdef(t.oid), t.tgenabled)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc f on f.oid = t.tgfoid
   where not t.tgisinternal and (exists (select 1 from pg_namespace n where n.oid = c.relnamespace and ${SCHEMAS}) or exists (select 1 from pg_namespace n where n.oid = f.pronamespace and ${SCHEMAS}))
  union all
  select 'fonction', p.oid::regprocedure::text, concat_ws('|', p.prokind, case when p.prokind <> 'a' then pg_get_functiondef(p.oid) end, p.proowner::regrole, ${acl("coalesce(p.proacl, acldefault('f', p.proowner))")}, obj_description(p.oid, 'pg_proc'))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${SCHEMAS} and ${HORS_EXTENSION("pg_proc", "p.oid")}
  union all
  select 'type', t.oid::regtype::text, concat_ws('|', t.typtype, t.typowner::regrole, (select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid), format_type(t.typbasetype, t.typtypmod))
    from pg_type t join pg_namespace n on n.oid = t.typnamespace where ${SCHEMAS} and t.typtype in ('e','d','r','c')
     and not exists (select 1 from pg_class c where c.reltype = t.oid and c.relkind <> 'c') and ${HORS_EXTENSION("pg_type", "t.oid")}
  union all
  select 'evenement', e.evtname::text, concat_ws('|', e.evtevent, e.evttags, e.evtfoid::regprocedure, e.evtenabled, e.evtowner::regrole)
    from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace n on n.oid = p.pronamespace where ${SCHEMAS}
  union all
  select 'droits par defaut', concat_ws(' ', d.defaclobjtype, d.defaclnamespace::regnamespace), ${acl("d.defaclacl")}
    from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace where ${SCHEMAS} and d.defaclrole = 'postgres'::regrole
  union all
  select 'publication', p.pubname || ' ' || r.prrelid::regclass, concat_ws('|', r.prattrs, pg_get_expr(r.prqual, r.prrelid))
    from pg_publication_rel r join pg_publication p on p.oid = r.prpubid join pg_class c on c.oid = r.prrelid join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS}`;
const TABLES = `select coalesce(json_agg(c.oid::regclass::text order by c.oid::regclass::text collate "C"), '[]') from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where ${SCHEMAS} and c.relkind = 'r' and ${HORS_EXTENSION("pg_class", "c.oid")};`;
const contenu = (tables) => tables.map((t) => `select ${lit(t)} as t, count(*) as n, coalesce(md5(string_agg(h, '' order by h collate "C")), '') as h from (select md5(x::text) as h from only ${t} x) l`).join("\nunion all\n");
const SEQUENCES = `select coalesce(json_object_agg(c.oid::regclass::text, coalesce(pg_sequence_last_value(c.oid), 0)), '{}') from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${SCHEMAS} and c.relkind = 'S';`;

/** Contenu et structure, par empreintes : aucun texte de famille n'y figure. */
async function inventorier(s) {
  await s.sql(REGLAGES);
  const tables = await s.json(TABLES);
  return {
    tables: tables.length ? await s.json(`select json_object_agg(t, json_build_array(n, h)) from (${contenu(tables)}) x;`) : {},
    objets: await s.json(`select coalesce(json_object_agg(nature || ' ' || nom, md5(def)), '{}') from (${OBJETS}) o;`),
    // Sert seulement à expliquer un écart, jamais à l'accepter.
    sansRetours: await s.json(`select coalesce(json_object_agg(nature || ' ' || nom, md5(replace(def, chr(13), ''))), '{}') from (${OBJETS}) o where def like '%' || chr(10) || '%';`),
    sequences: await s.json(SEQUENCES),
  };
}
function ecarts(attendu, constate) {
  const e = [];
  for (const genre of ["tables", "objets"]) {
    for (const nom of new Set([...Object.keys(attendu[genre]), ...Object.keys(constate[genre])])) {
      const a = attendu[genre][nom], c = constate[genre][nom];
      if (JSON.stringify(a) !== JSON.stringify(c)) e.push({ genre, nom, avant: a, maintenant: c });
    }
  }
  for (const [nom, v] of Object.entries(attendu.sequences)) if ((constate.sequences[nom] ?? -1) < v) e.push({ genre: "séquence", nom });
  return e;
}
/** Dit de quoi les écarts sont faits : natures, simples fins de ligne, puis les noms à regarder d'abord. */
function expliquer(e, attendu, constate) {
  const natures = {}, fins = [], vrais = [];
  for (const x of e) {
    const nature = x.genre === "objets" ? x.nom.split(" ")[0] : x.genre.replace(/s$/, "");
    natures[nature] = (natures[nature] ?? 0) + 1;
    const a = attendu.sansRetours?.[x.nom];
    (x.genre === "objets" && a && a === constate.sansRetours[x.nom] ? fins : vrais).push(x.nom);
  }
  return `${e.length} écart(s) : ${Object.entries(natures).map(([n, c]) => `${c} ${n}`).join(", ")}. Fins de ligne seulement : ${fins.length}. Autre différence : ${vrais.length}.
${[...vrais, ...fins].slice(0, 12).join("\n")}`;
}
const total = (inventaire) => Object.values(inventaire.tables).reduce((n, [lignes]) => n + lignes, 0);

// --------------------------------------------------------------------------------------------------------- lecture
async function verifierServeur(s) {
  const serveur = await s.sql("show server_version;"), majeure = Number.parseInt(serveur, 10), locale = versionOutils();
  if (majeure !== locale) arret(`La base est en PostgreSQL ${majeure}, vos programmes en ${locale}. Prendre l'archive PostgreSQL ${majeure}.`);
  return serveur;
}
async function photographier(cible, ref) {
  const s = new Session(cible);
  try {
    const serveur = await verifierServeur(s);
    await s.sql("begin isolation level repeatable read read only;");
    const instantane = await s.sql("select pg_export_snapshot();");
    dire("Lecture de la base (elle n'est pas modifiée)…");
    const inventaire = await inventorier(s);
    const schemas = await s.json(`select json_agg(n.nspname order by n.nspname) from pg_namespace n where ${SCHEMAS};`);
    const comptes = await s.json(`select coalesce(json_agg(c.relname), '[]') from pg_class c where c.relnamespace = to_regnamespace('auth') and c.relkind = 'r'
      and c.relname in (${COMPTES.map(lit)}) and has_table_privilege(c.oid, 'select');`);
    const absents = COMPTES.filter((t) => !comptes.includes(t));
    if (absents.length) arret(`Comptes illisibles : auth.${absents.join(", auth.")}. Sauvegarde abandonnée.`);
    Object.assign(inventaire, {
      projet: ref, serveur, date: new Date().toISOString(), schemas,
      comptes: await s.json(`select json_object_agg(t, json_build_array(n, h)) from (${contenu(comptes.map((t) => `auth.${t}`))}) x;`),
      roles: await s.json("select json_agg(r.rolname) from pg_roles r where r.rolname !~ '^pg_' and r.rolname <> 'postgres';"),
      versions: await s.sql("select case when to_regclass('supabase_migrations.schema_migrations') is null then '' else (select count(*)::text from supabase_migrations.schema_migrations) end;"),
      evenements: await s.json(`select coalesce(json_agg(json_build_object('nom', quote_ident(e.evtname), 'quand', e.evtevent, 'tags', e.evttags, 'fonction', e.evtfoid::regproc, 'etat', e.evtenabled)), '[]')
        from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace n on n.oid = p.pronamespace where ${SCHEMAS};`),
      autres: await s.json(`select coalesce(json_agg(n.nspname::text order by n.nspname), '[]') from pg_namespace n where not ${SCHEMAS} and n.nspname !~ '^pg_' and n.nspname not in
        ('information_schema','auth','storage','extensions','graphql','graphql_public','realtime','vault','pgbouncer','net','cron','pgsodium','pgsodium_masks','supabase_functions','_realtime','_analytics');`),
    });
    const existe = await s.sql("select coalesce(has_table_privilege(to_regclass('storage.objects'), 'select'), false);");
    const photos = existe === "t"
      ? await s.sql("select coalesce(json_agg(json_build_object('compartiment', bucket_id, 'nom', name, 'cree', created_at, 'infos', metadata) order by bucket_id, name), '[]') from storage.objects;") : "[]";
    inventaire.photos = JSON.parse(photos).length;
    const copier = (args) => lancer("pg_dump", ["--format=custom", "--no-password", "--lock-wait-timeout=20000", `--snapshot=${instantane}`, ...args], { cible });
    const application = await copier(schemas.map((n) => `--schema=${n}`));
    const auth = await copier(["--section=pre-data", "--section=data", ...COMPTES.map((t) => `--table=auth.${t}`)]);
    return { application, comptes: auth, photos: Buffer.from(photos), inventaire: Buffer.from(JSON.stringify(inventaire)) };
  } finally { await s.fermer(); }
}

// -------------------------------------------------------------------------------------------------------- écriture
/** Les objets de la plateforme (schéma public lui-même, droits par défaut de supabase_admin) ne sont pas à nous : laissés tels quels. */
async function scriptApplication(archive, enPlace) {
  const liste = (await lancer("pg_restore", ["--list"], { entree: archive.application })).toString("utf8").split(/\r?\n/);
  const garder = liste.filter((l) => !/ (SCHEMA - public |COMMENT - SCHEMA public |ACL - SCHEMA public )/.test(l) && !(enPlace && / DEFAULT ACL .* supabase_admin$/.test(l)));
  const fichier = join(travail, "liste.txt");
  writeFileSync(fichier, garder.join("\n"));
  const sql = await extraire(archive.application, `--use-list=${fichier}`);
  const { evenements } = archive.inventaire;
  const suite = evenements.map((e) => `create event trigger ${e.nom} on ${e.quand}${e.tags?.length ? ` when tag in (${e.tags.map(lit)})` : ""} execute function ${e.fonction}();
alter event trigger ${e.nom} ${{ O: "enable", D: "disable", R: "enable replica", A: "enable always" }[e.etat]};`).join("\n");
  return Buffer.concat([sql, Buffer.from(`\n${suite}\n`)]);
}
const VIDER = `do $vider$ declare v_ordres text[]; v_ordre text; begin
  select array_agg(format('drop event trigger %I', e.evtname)) into v_ordres from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace n on n.oid = p.pronamespace where ${SCHEMAS};
  foreach v_ordre in array coalesce(v_ordres, '{}') loop execute v_ordre; end loop;
  select array_agg(format('drop schema %I cascade', n.nspname)) into v_ordres from pg_namespace n where ${SCHEMAS} and n.nspname <> 'public';
  foreach v_ordre in array coalesce(v_ordres, '{}') loop execute v_ordre; end loop;
  select array_agg(format('drop %s if exists %s cascade', case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end, c.oid::regclass) order by c.relkind = 'S')
    into v_ordres from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','S','f') and ${HORS_EXTENSION("pg_class", "c.oid")};
  foreach v_ordre in array coalesce(v_ordres, '{}') loop execute v_ordre; end loop;
  select array_agg(format('drop routine if exists %s cascade', p.oid::regprocedure)) into v_ordres from pg_proc p where p.pronamespace = 'public'::regnamespace and ${HORS_EXTENSION("pg_proc", "p.oid")};
  foreach v_ordre in array coalesce(v_ordres, '{}') loop execute v_ordre; end loop;
  select array_agg(format('drop type if exists %s cascade', t.oid::regtype)) into v_ordres from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('e','d','r','c') and ${HORS_EXTENSION("pg_type", "t.oid")};
  foreach v_ordre in array coalesce(v_ordres, '{}') loop execute v_ordre; end loop;
end $vider$;
${["tables", "sequences", "functions"].map((o) => `alter default privileges for role postgres in schema public revoke all on ${o} from public, postgres, anon, authenticated, service_role;`).join("\n")}`;
const contenuDifferent = (tables) => `with a(t, v) as (select key, value from json_each(${lit(JSON.stringify(tables))}::json)), c as (${contenu(Object.keys(tables))})
  select string_agg(a.t, ', ') into v_ecart from a left join c using (t) where c.t is null or json_build_array(c.n, c.h)::jsonb is distinct from a.v::jsonb;`;
/** Tables verrouillées, puis relues : une écriture arrivée après la copie de sécurité arrête tout, au lieu de disparaître. */
const figer = (copie) => (Object.keys(copie.tables).length ? `do $figer$ declare v_ecart text; begin
  lock table ${Object.keys(copie.tables).join(", ")} in access exclusive mode;
  ${contenuDifferent(copie.tables)}
  if v_ecart is not null then raise exception 'une écriture est arrivée après la copie de sécurité (%) : relancer la commande', left(v_ecart, 200); end if;
end $figer$;` : "");
/** Dernier contrôle, dans la transaction : un seul écart et rien n'est écrit. */
const controle = (inventaire) => `${REGLAGES}
do $controle$ declare v_ecart text; begin
  ${contenuDifferent(inventaire.tables)}
  if v_ecart is not null then raise exception 'restauration : contenu différent pour %', left(v_ecart, 300); end if;
  with a(nom, h) as (select key, value from json_each_text(${lit(JSON.stringify(inventaire.objets))}::json)), c as (select nature || ' ' || nom as nom, md5(def) as h from (${OBJETS}) o)
  select string_agg(coalesce(a.nom, c.nom), ', ') into v_ecart from a full join c using (nom) where a.h is distinct from c.h;
  if v_ecart is not null then raise exception 'restauration : objet différent : %', left(v_ecart, 300); end if;
end $controle$;`;
async function executer(cible, morceaux) {
  const fichier = join(travail, "restauration.sql");
  writeFileSync(fichier, Buffer.concat(morceaux.map((m) => (Buffer.isBuffer(m) ? m : Buffer.from(`${m}\n`)))), { mode: 0o600 });
  try { await lancer("psql", ["-X", "-q", "-w", "-o", join(travail, "sortie.txt"), "-v", "ON_ERROR_STOP=1", "-f", fichier], { cible }); }
  finally { rmSync(fichier, { force: true }); }
}

// ------------------------------------------------------------------------------------- preuve sur une base locale
async function demarrerGrappe() {
  const donnees = join(travail, "base"), secret = randomBytes(24).toString("hex"), fichier = join(travail, "local.txt");
  writeFileSync(fichier, secret, { mode: 0o600 });
  await lancer("initdb", ["-D", donnees, "-U", "postgres", "--encoding=UTF8", "--no-locale", "--auth=scram-sha-256", `--pwfile=${fichier}`, "--no-sync"]);
  rmSync(fichier);
  const port = await new Promise((ok, ko) => { const s = createServer().on("error", ko).listen(0, "127.0.0.1", () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
  grappe = donnees;
  // pg_ctl laisse le serveur hériter de ses sorties : on attend la fin du programme, pas celle des sorties.
  await new Promise((ok, ko) => spawn(programme("pg_ctl"), ["-D", donnees, "-w", "-t", "60", "-l", join(travail, "serveur.log"), "-o",
    `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off -c full_page_writes=off`, "start"], { env: milieu({}), stdio: "ignore", windowsHide: true })
    .on("error", ko).on("exit", (code) => code === 0 ? ok() : ko(new Arret("La base locale de preuve n'a pas démarré."))));
  return { PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: "postgres", PGPASSWORD: secret, PGDATABASE: "postgres", PGSSLMODE: "disable" };
}
function arreterGrappe() {
  if (!grappe) return;
  spawnSync(programme("pg_ctl"), ["-D", grappe, "-m", "immediate", "-w", "stop"], { stdio: "ignore", windowsHide: true });
  grappe = null;
}
/** Restaure le fichier dans une base neuve et locale, puis compare chaque table et chaque objet à la base d'origine. */
async function prouver(archive) {
  const { inventaire } = archive;
  if (Number.parseInt(inventaire.serveur, 10) !== versionOutils()) arret(`Cette sauvegarde demande les programmes de PostgreSQL ${Number.parseInt(inventaire.serveur, 10)}.`);
  dire("Restauration d'essai dans une base locale jetable…");
  const cible = await demarrerGrappe();
  await executer(cible, ["begin;", ...inventaire.roles.map((r) => `create role "${r.replaceAll('"', '""')}" nologin;`),
    `create schema auth; create schema extensions; create extension pgcrypto with schema extensions;
create function auth.uid() returns uuid language sql stable as 'select null::uuid'; create function auth.role() returns text language sql stable as 'select null::text';
create function auth.email() returns text language sql stable as 'select null::text'; create function auth.jwt() returns jsonb language sql stable as 'select null::jsonb';`,
    await scriptApplication(archive, false), "commit;"]);
  await executer(cible, [await extraire(archive.comptes)]);
  const s = new Session(cible);
  try {
    const obtenu = await inventorier(s), e = ecarts(inventaire, obtenu);
    const comptes = await s.json(`select json_object_agg(t, json_build_array(n, h)) from (${contenu(Object.keys(inventaire.comptes))}) x;`);
    for (const [t, v] of Object.entries(inventaire.comptes)) if (JSON.stringify(v) !== JSON.stringify(comptes[t])) e.push({ genre: "comptes", nom: t });
    if (e.length) arret(`Sauvegarde NON VALIDÉE. La restauration d'essai diffère de la base.\n${expliquer(e, inventaire, obtenu)}`);
  } finally { await s.fermer(); arreterGrappe(); }
}

// ------------------------------------------------------------------------------------------------------- commandes
async function creer({ connecte, secret, prefixe = "sauvegarde" } = {}) {
  const { cible, ref } = connecte ?? await connexion();
  secret ??= await phrase(true);
  const parties = await photographier(cible, ref);
  const dossier = resolve(options.dossier ?? join(homedir(), "HERITAGE-sauvegardes"));
  mkdirSync(dossier, { recursive: true, mode: 0o700 });
  const nom = `heritage-${prefixe}-${ref.slice(0, 6)}-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}Z`;
  const fichier = join(dossier, `${nom}.heritage`), provisoire = join(dossier, `${nom}.non-validee`);
  const d = openSync(provisoire, "wx", 0o600);
  try { const o = sceller(parties, secret); for (let i = 0; i < o.length;) i += writeSync(d, o, i); fsyncSync(d); } finally { closeSync(d); }
  dire("Fichier chiffré écrit, puis relu depuis le disque.");
  const archive = ouvrir(provisoire, secret); // c'est le fichier lui-même que l'on éprouve
  await prouver(archive);
  renameSync(provisoire, fichier); // seul un fichier éprouvé porte le nom d'une sauvegarde
  const rapport = compteRendu(archive.inventaire, fichier);
  writeFileSync(join(dossier, `${nom}.txt`), rapport);
  dire(`\n${rapport}\nDossier : ${dossier}`);
  return archive.inventaire;
}
function compteRendu(i, fichier) {
  const octets = readFileSync(fichier);
  const windows = Object.entries(i.sansRetours ?? {}).filter(([nom, h]) => nom.startsWith("fonction ") && i.objets[nom] !== h).map(([nom]) => nom.replace(/^fonction (public\.)?/, "").replace(/\(.*/, ""));
  return [
    "SAUVEGARDE VALIDÉE : restaurée dans une base locale, identique à l'origine",
    `Projet        ${i.projet}${i.projet === PROJET ? " (Supabase B)" : ""}, PostgreSQL ${i.serveur}`,
    `Heure         ${i.date} (heure universelle)`,
    `Versions      ${i.versions || "registre absent"} migrations enregistrées`,
    `Contenu       ${Object.keys(i.tables).length} tables, ${total(i)} lignes, ${Object.keys(i.objets).length} objets (colonnes, règles, fonctions, droits)`,
    `Comptes       ${i.comptes["auth.users"][0]} compte(s), ${i.comptes["auth.identities"][0]} moyen(s) de connexion`,
    `Photographies ${i.photos} fichier(s) listés, NON copiés`,
    ...(i.sansRetours ? [`Fins de ligne ${windows.length} fonction(s) enregistrées avec des fins de ligne Windows, copiées telles quelles`,
      `              dont vérifiées par l'installation c13 : ${windows.filter((f) => VERIFIEES.includes(f)).join(", ") || "aucune"}`] : []),
    ...(i.autres.length ? [`Hors périmètre ${i.autres.join(", ")}`] : []),
    `Fichier       ${basename(fichier)}, ${taille(octets.length)}`,
    `SHA-256       ${sha(octets)}`,
    `Outil         ${OUTIL}`,
    "",
  ].join("\n");
}
async function verifier(fichier) {
  const archive = ouvrir(fichier, await phrase(false));
  await prouver(archive);
  dire(`\n${compteRendu(archive.inventaire, fichier)}`);
}
async function restaurer(fichier) {
  const secret = await phrase(false), archive = ouvrir(fichier, secret), { inventaire } = archive;
  dire(`Sauvegarde du ${inventaire.date}, projet ${inventaire.projet}, ${inventaire.versions} migrations.`);
  const connecte = await connexion(), { cible, ref } = connecte;
  const s = new Session(cible);
  let actuel;
  try { await verifierServeur(s); actuel = await inventorier(s); } finally { await s.fermer(); }
  const e = ecarts(inventaire, actuel), tables = e.filter((x) => x.genre === "tables");
  const vide = !Object.keys(actuel.tables).length;
  dire(vide ? "\nBase neuve : aucune table HERITAGE." : `\nDepuis la sauvegarde : ${tables.length} table(s) au contenu différent, ${e.length - tables.length} objet(s) de structure différent(s).`);
  const lignesDe = (v) => (v ? `${v[0]} ligne(s)` : "absente");
  if (!vide) for (const t of tables) dire(`  ${t.nom} : ${lignesDe(t.avant)} dans la sauvegarde, ${lignesDe(t.maintenant)} aujourd'hui`);
  if (!e.length && !options.comptes) { dire("La base est déjà identique à la sauvegarde. Rien à faire."); return; }
  const doubles = tables.filter((t) => A_REJOUER.test(t.nom));
  if (doubles.length && ref === PROJET && !options["rejeu-prevu"]) {
    arret(`Des droits, paiements ou suppressions ont changé depuis (${doubles.map((t) => t.nom.slice(7)).join(", ")}). Restaurer seul les perdrait ou ferait réapparaître un hommage supprimé.
Suivre d'abord docs/11e-3-b-5-restauration.md et docs/s2-journal-premium.md § 8.2, puis relancer avec --rejeu-prevu.`);
  }
  let copie = actuel;
  if (!vide) {
    dire("\nCopie de sécurité de l'état actuel, avant d'y toucher :");
    copie = await creer({ connecte, secret, prefixe: "avant-restauration" });
  }
  const mot = `RESTAURER ${ref.slice(0, 6)}`;
  if (await demander(`\nTout ce qui a été écrit depuis la sauvegarde sera remplacé.\nTaper ${mot} pour continuer : `) !== mot) arret("Restauration abandonnée. Rien n'a été modifié.");
  if (options.comptes) {
    const sql = (await extraire(archive.comptes, "--data-only")).toString("latin1"); // octet pour octet
    const colonnes = Object.fromEntries([...sql.matchAll(/^COPY auth\.(\w+) \((.*)\) FROM stdin;/gm)].map((m) => [m[1], m[2]]));
    await executer(cible, ["begin;", ...COMPTES.map((t) => `create temp table heritage_${t} on commit drop as select ${colonnes[t]} from auth.${t} with no data;`),
      Buffer.from(sql.replace(/^COPY auth\.(\w+) \(/gm, "COPY pg_temp.heritage_$1 ("), "latin1"),
      ...COMPTES.map((t) => `insert into auth.${t} (${colonnes[t]}) select ${colonnes[t]} from pg_temp.heritage_${t} on conflict do nothing;`), "commit;"]);
    dire("Comptes disparus rajoutés ; les comptes existants n'ont pas été touchés.");
  }
  await executer(cible, ["begin;", REGLAGES, "set local lock_timeout = '20s';", figer(copie), VIDER,
    await scriptApplication(archive, true), controle(inventaire), "notify pgrst, 'reload schema';", "commit;"]);
  dire("RESTAURATION RÉUSSIE : chaque table et chaque objet sont identiques à la sauvegarde.");
}

const nettoyer = () => { try { arreterGrappe(); } catch { /* déjà arrêtée */ } rmSync(travail, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); };
process.on("SIGINT", () => { nettoyer(); process.exit(130); });
try {
  const [commande, fichier] = positionals;
  const commandes = { creer, verifier, restaurer };
  if (!Object.hasOwn(commandes, commande ?? "") || (commande === "creer") === Boolean(fichier)) {
    arret("Usage : node sauvegarde-supabase.mjs creer | verifier <fichier> | restaurer <fichier>");
  }
  dire(`Outil de sauvegarde, empreinte ${OUTIL.slice(0, 12)}`);
  outils = trouverOutils();
  versionOutils();
  await (commande === "creer" ? creer() : commandes[commande](resolve(fichier)));
} catch (e) {
  console.error(`\nARRÊT : ${e instanceof Arret ? e.message : `${e.code ?? e.name} ${e.message}`}`);
  process.exitCode = 1;
} finally { nettoyer(); }

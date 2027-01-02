import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "./command";
import { allowedRegisterTarget, allowedSource, allowedTarget, PRODUCTION_SITE } from "./guard";

const B = "nudqzbdfnjzlnyffllgs", OLD = "pbgzyyqdbdrhgnkzmxyn", NEW = "abcdefghijklmnopqrst";
const direct = (ref: string) => [`postgresql://postgres:x@db.${ref}.supabase.co:5432/postgres?sslmode=verify-full`, `https://${ref}.supabase.co`];
const pooler = (ref: string) => [`postgresql://postgres.${ref}:x@aws-0-eu-west-3.pooler.supabase.com:5432/postgres?sslmode=verify-full`];

describe("COR-03 — refus par défaut de la production", () => {
  it.each([["production, adresse directe", direct(B), B], ["production, pooler", pooler(B), B], ["projet historique", direct(OLD), OLD]])("ne restaure jamais vers : %s, même nommé", (_, addresses, named) => {
    expect(() => allowedTarget(addresses, named)).toThrow(/Refus définitif/);
    expect(() => allowedTarget(addresses, undefined)).toThrow(/Refus définitif/);
  });
  it("restaure vers un projet neuf seulement s'il est nommé, avec une connexion vérifiée", () => {
    expect(allowedTarget(direct(NEW), NEW)).toBe(NEW);
    expect(() => allowedTarget(direct(NEW), undefined)).toThrow(/nommer le projet/);
    expect(() => allowedTarget([`postgresql://postgres:x@db.${NEW}.supabase.co/postgres`], NEW)).toThrow(/verify-full/);
    expect(() => allowedTarget(["https://exemple.test"], NEW)).toThrow(/adresse inconnue/);
  });
  it("ne mélange jamais deux projets, ne serait-ce que pour les fichiers", () => {
    expect(() => allowedTarget(["postgresql://postgres:x@127.0.0.1/postgres", `https://${B}.supabase.co`], B)).toThrow(/même projet/);
  });
  it("ne lit la production que si elle est ouverte nommément", () => {
    expect(() => allowedSource(direct(B), undefined)).toThrow(/la production n'est pas ouvert/);
    expect(() => allowedSource(direct(B), NEW)).toThrow(/n'est pas ouvert/);
    expect(allowedSource(direct(B), B)).toBe(B);
  });
  it("n'autorise la réouverture qu'après une confirmation écrite des contrôles", async () => {
    const folder = mkdtempSync(join(tmpdir(), "heritage-incident-"));
    writeFileSync(join(folder, "incident.json"), JSON.stringify({ backupAt: "2027-01-02T02:00:00Z", origin: "local", closed: [] }));
    const env = { HERITAGE_BACKUP_TARGET_DATABASE_URL: "postgresql://postgres:x@127.0.0.1:1/postgres", HERITAGE_BACKUP_TARGET_URL: "http://127.0.0.1:1" };
    await expect(main(["autoriser", folder], { say: () => undefined, env })).rejects.toThrow(/--controles-faits/);
    await expect(main(["autoriser", folder, "--controles-faits"], { say: () => undefined, env })).rejects.toThrow(/réglages absents/);
  });
  it("ne recrée jamais un registre sur le site de production", () => {
    expect(() => allowedRegisterTarget(PRODUCTION_SITE)).toThrow(/Refus définitif/);
  });
  it.each(["restaurer", "rouvrir", "rejouer", "restaurer-fichiers", "autoriser"])("la commande « %s » refuse avant tout accès", async (command) => {
    const [database, url] = direct(B), key = "a".repeat(64);
    await expect(main([command, "/nulle-part"], { say: () => undefined, env: { HERITAGE_BACKUP_TARGET_DATABASE_URL: database, HERITAGE_BACKUP_TARGET_URL: url,
      HERITAGE_BACKUP_TARGET_PROJECT: B, HERITAGE_BACKUP_TARGET_KEY: "x", HERITAGE_BACKUP_VAULT: "dossier:/nulle-part", HERITAGE_BACKUP_WORKER_KEY: key } })).rejects.toThrow(/Refus définitif/);
  });
});

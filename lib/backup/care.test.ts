import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mirror, prune, status, verifyBackup } from "./care";
import { latestComplete, manifestKey, newWorkerSecret, readManifest, readSheet, worker, writeDocument, type Manifest } from "./manifest";
import { extract } from "./restore";
import { bench } from "./testing";
import { folderVault } from "./vault";

const T0 = Date.parse("2027-02-01T02:10:00Z"), DAY = 86_400_000;
const day = (n: number) => new Date(T0 + n * DAY);

describe("COR-03 — sauvegarde valide, altérée, incomplète", () => {
  it("voit un objet absent, un objet altéré et refuse un feuillet échangé", async () => {
    const b = bench(), a = await b.sheet("aaaa", { "p1/original.webp": "photo une", "p2/original.webp": "photo deux" }, day(0)), other = await b.sheet("bbbb", { "p/original.webp": "autre" }, day(0));
    const manifest = await b.backup(day(0), [a, other]);
    expect(await verifyBackup(b.vault, manifest, b.reader, "empreintes", b.offline)).toMatchObject({ missing: [], altered: [] });
    const [one, two] = (await readSheet(b.vault, a, b.reader)).files;
    const bytes = readFileSync(join(b.root, one.key));
    bytes[bytes.length >> 1] ^= 1;
    writeFileSync(join(b.root, one.key), bytes);
    await b.vault.remove(two.key);
    expect(await verifyBackup(b.vault, manifest, b.reader, "presence")).toMatchObject({ missing: [two.key], altered: [] });
    expect(await verifyBackup(b.vault, manifest, b.reader, "empreintes")).toMatchObject({ missing: [two.key], altered: [one.key] });
    await expect((async () => { for await (const file of extract(b.vault, manifest, { ...b.reader, identities: b.offline }, one.path)) void file; })()).rejects.toThrow(/altéré, refusé/);
    writeFileSync(join(b.root, a.sheet.key), readFileSync(join(b.root, other.sheet.key)));
    await expect(verifyBackup(b.vault, manifest, b.reader, "presence")).rejects.toThrow(/échangé/);
  });

  it("refuse un manifeste signé par une autre clé ou renommé, et garde le précédent", async () => {
    const b = bench(), good = await b.backup(day(0));
    const forged: Manifest = { ...good, id: "00000000", startedAt: day(1).toISOString() };
    await writeDocument(b.vault, manifestKey(forged), forged, { ...worker(newWorkerSecret()), recipient: b.own.recipient }, b.recipients);
    await b.vault.put("manifestes/2027-02-03T00-00-00Z-11111111.age", readFileSync(join(b.root, manifestKey(good))));
    await expect(readManifest(b.vault, manifestKey(forged), b.reader)).rejects.toThrow(/non signé/);
    await expect(readManifest(b.vault, "manifestes/2027-02-03T00-00-00Z-11111111.age", b.reader)).rejects.toThrow(/inattendu/);
    expect((await latestComplete(b.vault, b.reader))?.id).toBe(good.id);
  });
});

describe("COR-03 — expiration", () => {
  it("garde 21 copies, ne laisse rien d'un hommage supprimé, n'efface que ses propres objets", async () => {
    const b = bench(), kept = await b.sheet("aaaa", { "p/original.webp": "gardée" }, day(0)), gone = await b.sheet("bbbb", { "p/original.webp": "supprimée" }, day(0));
    writeFileSync(join(b.root, "fichier-personnel.txt"), "à ne pas toucher");
    b.age("fichier-personnel.txt", day(0));
    let left = -1;
    for (let n = 0; n <= 30; n += 1) {
      await b.backup(day(n), n <= 5 ? [kept, gone] : [kept]);
      const { kept: copies } = await prune(b.vault, b.reader, { now: new Date(day(n).getTime() + 3_600_000) });
      expect(copies.length).toBe(Math.min(n + 1, 21));
      if (left < 0 && !(await b.all()).some((key) => key.startsWith(gone.sheet.key.split("/").slice(0, 2).join("/")))) left = n;
    }
    expect(left).toBe(26); // dernière copie qui le contenait : jour 5 ; + 7 jours de corbeille < 30 jours
    expect(await b.all()).toContain("fichier-personnel.txt");
    expect(await verifyBackup(b.vault, (await latestComplete(b.vault, b.reader)) as Manifest, b.reader, "empreintes")).toMatchObject({ missing: [], altered: [] });
  });

  it("s'arrête si les sauvegardes ne se font plus, si un manifeste est illisible ou si trop d'objets partiraient", async () => {
    const b = bench();
    await b.backup(day(0));
    await expect(prune(b.vault, b.reader, { now: day(4) })).rejects.toThrow(/aucune sauvegarde complète récente/);
    for (let n = 0; n < 30; n += 1) await b.store(`fichiers/inconnu/${n}.age`, Buffer.from("x"), day(-10));
    await expect(prune(b.vault, b.reader, { now: day(1) })).rejects.toThrow(/anormal/);
    expect(await prune(b.vault, b.reader, { now: day(1), dryRun: true, confirmed: true })).toMatchObject({ removed: 30 });
    expect((await b.all()).length).toBe(32);
    await b.vault.put("manifestes/2027-02-01T05-00-00Z-22222222.age", Buffer.from("illisible"));
    await expect(prune(b.vault, b.reader, { now: day(1), confirmed: true })).rejects.toThrow(/illisible/);
  });

  it("laisse en place ce qu'une sauvegarde en cours vient de déposer", async () => {
    const b = bench();
    await b.backup(day(1));
    await b.store("fichiers/en-cours/1.age", Buffer.from("x"), new Date(day(1).getTime() - 47 * 3_600_000));
    expect(await prune(b.vault, b.reader, { now: day(1) })).toMatchObject({ removed: 0 });
  });
});

describe("COR-03 — copie sur disque", () => {
  it("porte la dernière sauvegarde seulement, et ne touche à aucun autre fichier", async () => {
    const b = bench(), disk = mkdtempSync(join(tmpdir(), "heritage-disque-")), to = folderVault(disk);
    writeFileSync(join(disk, "vacances.jpg"), "personnel");
    const old = await b.sheet("aaaa", { "p/original.webp": "ancienne" }, day(0));
    await b.vault.put("ETAT.txt", Buffer.from("état"));
    await b.backup(day(0), [old]);
    expect(await mirror(b.vault, to, b.reader)).toMatchObject({ copied: 5, removed: 0 });
    const last = await b.backup(day(1), []);
    await mirror(b.vault, to, b.reader);
    const names: string[] = [];
    for await (const entry of to.list("")) names.push(entry.key);
    expect(names.sort()).toEqual(["ETAT.txt", last.database.dump.key, manifestKey(last), "vacances.jpg"].sort());
    expect((await latestComplete(to, b.reader))?.id).toBe(last.id);
  });

  it("refuse de remplacer une bonne copie par un coffre abîmé ou vidé", async () => {
    const b = bench(), disk = folderVault(mkdtempSync(join(tmpdir(), "heritage-disque-")));
    await b.vault.put("ETAT.txt", Buffer.from("état"));
    const first = await b.backup(day(0));
    await mirror(b.vault, disk, b.reader);
    const next = await b.backup(day(1));
    writeFileSync(join(b.root, next.database.dump.key), Buffer.alloc(next.database.dump.sealedSize));
    await expect(mirror(b.vault, disk, b.reader)).rejects.toThrow(/altéré au coffre/);
    await b.vault.remove(next.database.dump.key);
    await expect(mirror(b.vault, disk, b.reader)).rejects.toThrow(/manquent au coffre/);
    await b.vault.remove(manifestKey(next));
    await b.vault.remove(manifestKey(first));
    await expect(mirror(b.vault, disk, b.reader)).rejects.toThrow(/aucune sauvegarde complète/);
    expect((await latestComplete(disk, b.reader))?.id).toBe(first.id);
  });
});

describe("COR-03 — état lu par la PO", () => {
  it("dit que tout va bien, que c'est en retard, incomplet, ou qu'il n'y a rien", async () => {
    const b = bench(), at = (hours: number) => new Date(T0 + hours * 3_600_000);
    expect(await status(b.vault, b.reader, at(0))).toMatchObject({ ok: false, text: expect.stringContaining("AUCUNE SAUVEGARDE VALIDE") });
    await b.backup(day(0));
    await b.statement(at(1));
    expect(await status(b.vault, b.reader, at(2))).toMatchObject({ ok: true, text: expect.stringContaining("TOUT VA BIEN") });
    expect((await status(b.vault, b.reader, at(6))).text).toMatch(/relevé des retraits et suppressions : .* — EN RETARD/);
    await b.statement(at(40));
    expect(await status(b.vault, b.reader, at(40))).toMatchObject({ ok: false, text: expect.stringMatching(/sauvegarde valide : .* — EN RETARD/) });
    await b.backup(at(41), [], { complete: false, problems: [{ kind: "register_unreadable", what: "x" }] });
    expect((await status(b.vault, b.reader, at(41))).text).toMatch(/est INCOMPLÈTE : 1 élément/);
  });
});

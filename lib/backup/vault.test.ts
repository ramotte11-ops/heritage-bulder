import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { folderVault, openVault, read, s3Vault } from "./vault";

let server: Server | null = null;
afterEach(() => { server?.close(); server = null; });

/** Petit serveur S3 : listes par pages, empreinte de contenu contrôlée, pannes commandées. */
async function s3({ failures = 0, refuse = "" } = {}) {
  const objects = new Map<string, Buffer>(), seen: string[] = [];
  const body = async (request: IncomingMessage) => { const parts: Buffer[] = []; for await (const part of request) parts.push(part as Buffer); return Buffer.concat(parts); };
  server = createServer(async (request, response) => {
    const url = new URL(request.url as string, "http://x"), key = decodeURIComponent(url.pathname.replace(/^\/coffre\/?/, "")), content = await body(request);
    seen.push(`${request.method} ${key}`);
    const end = (code: number, text: string | Buffer = "") => { response.writeHead(code); response.end(text); };
    if (failures > 0) { failures -= 1; return end(503, "<Code>SlowDown</Code>"); }
    if (refuse === request.method) return end(403, "<Error><Code>AccessDenied</Code></Error>");
    if (!/^AWS4-HMAC-SHA256 Credential=cle\/\d{8}\/fr-par\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(request.headers.authorization ?? "")) return end(400);
    if (request.headers["x-amz-content-sha256"] !== createHash("sha256").update(content).digest("hex")) return end(400, "<Code>XAmzContentSHA256Mismatch</Code>");
    if (request.method === "PUT") { objects.set(key, content); return end(200); }
    if (request.method === "DELETE") { objects.delete(key); return end(204); }
    if (key) return objects.has(key) ? end(200, objects.get(key)) : end(404, "<Code>NoSuchKey</Code>");
    const names = [...objects.keys()].filter((name) => name.startsWith(url.searchParams.get("prefix") ?? "")).sort(), from = Number(url.searchParams.get("continuation-token") ?? 0);
    end(200, `<ListBucketResult><IsTruncated>${from + 2 < names.length}</IsTruncated>${names.slice(from, from + 2).map((name) => `<Contents><Key>${name}</Key><LastModified>2027-01-02T00:00:00.000Z</LastModified><Size>${objects.get(name)?.length}</Size></Contents>`).join("")}<NextContinuationToken>${from + 2}</NextContinuationToken></ListBucketResult>`);
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
  return { objects, seen, endpoint, vault: s3Vault({ endpoint, bucket: "coffre", region: "fr-par", keyId: "cle", secret: "secret", attempts: 3 }) };
}

describe("COR-03 — coffre", () => {
  it.each(["dossier", "S3"])("%s : dépose, relit, liste par préfixe et retire", async (kind) => {
    const vault = kind === "S3" ? (await s3()).vault : folderVault(mkdtempSync(join(tmpdir(), "coffre-")));
    const names = ["fichiers/a/1.age", "fichiers/a/2.age", "fichiers/b/3.age", "manifestes/m.age"];
    for (const name of names) await vault.put(name, Buffer.from(name));
    const draft = join(mkdtempSync(join(tmpdir(), "travail-")), "base"), big = Buffer.alloc(200_000, 7);
    writeFileSync(draft, big);
    await vault.put("bases/b.age", { path: draft, size: big.length, sha256: createHash("sha256").update(big).digest("hex") });
    const list = async (prefix: string) => { const out: string[] = []; for await (const entry of vault.list(prefix)) out.push(`${entry.key}:${entry.size}`); return out; };
    expect(await list("fichiers/")).toEqual(names.slice(0, 3).map((name) => `${name}:${name.length}`));
    expect(await list("fichiers/a")).toHaveLength(2);
    expect((await read(vault, "bases/b.age")).equals(big)).toBe(true);
    await vault.remove("manifestes/m.age");
    expect(await list("")).toHaveLength(4);
    await expect(read(vault, "manifestes/m.age")).rejects.toThrow(/^coffre : /);
    await expect(vault.put("../dehors.age", Buffer.from("x"))).rejects.toThrow(/nom refusé/);
  });

  it("ne laisse aucun brouillon dans un dossier quand le dépôt échoue", async () => {
    const root = mkdtempSync(join(tmpdir(), "coffre-"));
    await expect(folderVault(root).put("bases/b.age", { path: "/absent", size: 1, sha256: "" })).rejects.toThrow();
    expect(readdirSync(join(root, "bases"))).toEqual([]);
  });

  it("S3 : insiste après une panne passagère, jamais après un refus", async () => {
    const shaky = await s3({ failures: 2 });
    await shaky.vault.put("fichiers/a.age", Buffer.from("x"));
    expect(shaky.seen).toHaveLength(3);
    server?.close();
    const closed = await s3({ refuse: "DELETE" });
    await expect(closed.vault.remove("fichiers/a.age")).rejects.toThrow("coffre : refus (DELETE 403 AccessDenied)");
    expect(closed.seen).toHaveLength(1);
  });

  it("refuse une adresse en clair, sans compartiment ou sans clé", () => {
    expect(() => openVault("http://s3.exemple.test/coffre", "a", "b")).toThrow(/adresse refusée/);
    expect(() => openVault("https://s3.exemple.test/", "a", "b")).toThrow(/adresse refusée/);
    expect(() => openVault("https://s3.exemple.test/coffre")).toThrow(/clé d'accès absente/);
  });
});

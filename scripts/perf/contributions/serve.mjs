#!/usr/bin/env node
// 13-B.14 — sert, en LOCAL, une ou plusieurs versions construites de
// l'application devant le faux Supabase et l'émulateur Blobs. Ctrl+C arrête tout.
//
// Usage : node scripts/perf/contributions/serve.mjs <copie.json> <port>=<dossier>[:sans-depot|:depot-ferme|:depot-muet] …
//
// La production refuse tout trafic sans attestation de reprise signée
// (`lib/owner/deletion-recovery-gate.ts`). Ici, une clé créée pour ce seul
// lancement atteste la seule adresse 127.0.0.1 : elle n'est écrite nulle part
// et ne vaut rien ailleurs.

import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const [content, ...apps] = process.argv.slice(2);
if (!content || apps.length === 0) {
  console.error("Usage : serve.mjs <copie.json> <port>=<dossier>[:sans-depot|:depot-ferme|:depot-muet] …");
  process.exit(2);
}
const here = import.meta.dirname;
const target = "http://127.0.0.1:54398";
const incident = randomUUID();
const keys = generateKeyPairSync("ed25519");
const payload = Buffer.from(JSON.stringify({ incident, target, digest: "0".repeat(64), rank: 0, verifiedAt: new Date().toISOString() })).toString("base64url");
const release = `${payload}.${sign(null, Buffer.from(`heritage:release:v1:${payload}`), keys.privateKey).toString("base64url")}`;

const children = [];
const stop = () => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
const start = (args, options = {}) => {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"], ...options });
  children.push(child);
  return child;
};
const firstLine = (child) => new Promise((resolve) => child.stdout.once("data", (d) => resolve(String(d).split("\n")[0])));

await firstLine(start([path.join(here, "stub.mjs"), content, "54398"]));
const blobs = await firstLine(start([path.join(here, "blobs.mjs"), mkdtempSync(path.join(tmpdir(), "placements-")), "54397"]));
// Deux pannes : une adresse que rien n'écoute, un serveur qui accepte et ne répond jamais.
const broken = (port) => Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(blobs, "base64").toString()), edgeURL: `http://127.0.0.1:${port}`, uncachedEdgeURL: `http://127.0.0.1:${port}` })).toString("base64");
if (apps.some((app) => app.endsWith(":depot-muet"))) createServer(() => undefined).listen(54396, "127.0.0.1");
const stores = { "sans-depot": {}, "depot-ferme": { NETLIFY_BLOBS_CONTEXT: broken(9) }, "depot-muet": { NETLIFY_BLOBS_CONTEXT: broken(54396) } };
for (const app of apps) {
  const [port, rest] = app.split("=");
  const [dir, store] = rest.split(":");
  const child = start([path.join(dir, "node_modules/next/dist/bin/next"), "start", "-p", port], {
    cwd: dir,
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: target,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "banc",
      SUPABASE_SERVICE_ROLE_KEY: "banc",
      HERITAGE_RECOVERY_INCIDENT: incident,
      HERITAGE_RECOVERY_RELEASE: release,
      HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "pem" }),
      ...(stores[store] ?? { NETLIFY_BLOBS_CONTEXT: blobs }),
    },
  });
  child.stdout.on("data", (d) => process.stdout.write(`[${port}] ${d}`));
}

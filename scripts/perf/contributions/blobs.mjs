#!/usr/bin/env node
// 13-B.14 — l'émulateur officiel de Netlify Blobs, pour éprouver le dépôt des
// compositions sur un serveur local. Affiche la valeur de NETLIFY_BLOBS_CONTEXT.
// Usage : node scripts/perf/contributions/blobs.mjs <dossier> [port]
import { BlobsServer } from "@netlify/blobs/server";

const token = "jeton-local";
const port = Number(process.argv[3] ?? 54397);
await new BlobsServer({ directory: process.argv[2], token, port }).start();
const edgeURL = `http://localhost:${port}`;
console.log(Buffer.from(JSON.stringify({ siteID: "banc-local", token, edgeURL, uncachedEdgeURL: edgeURL, primaryRegion: "eu-central-1" })).toString("base64"));

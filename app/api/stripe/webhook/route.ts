import { NextResponse } from "next/server";
import { commerceWebhookRuntime } from "@/lib/commerce/stripe/runtime";
import { WEBHOOK_MAX_BODY_BYTES } from "@/lib/commerce/stripe/webhook";

/**
 * 10-C.1-B (B3) — point de notification Stripe (POST /api/stripe/webhook).
 *
 * NON ACTIVÉ : sans `HERITAGE_STRIPE_WEBHOOK=enabled` et une configuration
 * complète, la route répond 503 sans rien lire ni appeler.
 * Corps BRUT lu une fois (limité), signature vérifiée avant toute
 * interprétation ; voir lib/commerce/stripe/webhook.ts. Aucune donnée,
 * aucun secret, aucun identifiant n'est jamais renvoyé.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const runtime = commerceWebhookRuntime();
  if (runtime === null) return NextResponse.json({ ok: false }, { status: 503 });

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > WEBHOOK_MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
  // Content-Length peut être absent ou inexact. Borner les octets au fil
  // de la lecture, puis décoder sans remplacer de séquence UTF-8 invalide.
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let rawBody: string;
  try {
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > WEBHOOK_MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          return NextResponse.json({ ok: false }, { status: 413 });
        }
        chunks.push(value);
      }
    }
    rawBody = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks, size));
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  } finally {
    reader?.releaseLock();
  }
  const { status } = await runtime.handle(rawBody, request.headers.get("stripe-signature"));
  return NextResponse.json({ ok: status === 200 }, { status });
}

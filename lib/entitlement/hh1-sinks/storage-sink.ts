// T5-B2 — vague 3, lot A. Puits S2 : copie complémentaire dans Supabase
// Storage (arbitrage 2), sur le port Hh1Sink de la continuité (B2.4).
//
// Une copie n'est jamais une autorité : elle n'est lue que par la continuité,
// qui vérifie signature, rang, chaînage et reçu. Ce puits n'écrit qu'en
// CRÉATION SEULE (upsert désactivé) : un objet en place n'est jamais remplacé.
//
// Disposition : hh1/<epoch>/r/<rang sur 12 chiffres>.json, un objet par rang,
// contenant l'enregistrement canonique {decision, receipt}. Les rangs sont
// complétés de zéros pour que l'ordre des noms soit l'ordre des rangs.
//
// LIMITE D'INDÉPENDANCE (docs/hh1-t5b2-vague3.md §3) : les métadonnées des
// objets Storage vivent dans la base du même projet Supabase. Une
// restauration de cette base à un instant T peut rendre invisibles les objets
// créés après T : S2, S3 et la projection ne sont PAS indépendants entre eux.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import { Hh1SinkUnresolved, type Hh1Record, type Hh1Sink } from "../hh1-continuity";

/** Port minimal d'un magasin d'objets à création seule. */
export interface Hh1ObjectStore {
  /** Création seule : "exists" si un objet occupe déjà le chemin. Lève si l'issue est inconnue. */
  create(path: string, body: string): Promise<"created" | "exists">;
  /** Contenu de l'objet, null s'il est absent (absence prouvée). Lève si la lecture échoue. */
  read(path: string): Promise<string | null>;
  /** Plus grand nom d'objet sous le préfixe (ordre lexical), null si aucun. */
  highest(prefix: string): Promise<string | null>;
}

const RANK_DIGITS = 12;
export const storagePrefix = (epoch: string) => `hh1/${epoch}/r/`;
export const storagePath = (epoch: string, rank: number) =>
  `${storagePrefix(epoch)}${String(rank).padStart(RANK_DIGITS, "0")}.json`;

export class Hh1StorageSink implements Hh1Sink {
  constructor(private readonly objects: Hh1ObjectStore, private readonly deadline?: AbortSignal) {}

  private guard(step: string) {
    if (this.deadline?.aborted) throw new Hh1SinkUnresolved("S2", step);
  }

  private async readOrUnresolved(path: string, step: string): Promise<string | null> {
    this.guard(step);
    try {
      return await this.objects.read(path);
    } catch {
      throw new Hh1SinkUnresolved("S2", step);
    }
  }

  async put(epoch: string, rank: number, record: string): Promise<"stored" | "exists-identical" | "conflict"> {
    if ((JSON.parse(record) as Hh1Record).decision?.value?.rank !== rank) return "conflict";
    const path = storagePath(epoch, rank);
    for (let attempt = 0; attempt < 2; attempt++) {
      this.guard("put");
      let created: "created" | "exists" | null = null;
      try {
        created = await this.objects.create(path, record);
      } catch {
        // Issue inconnue (réponse perdue) : seule la relecture tranche.
      }
      if (created === "created") return "stored";
      const stored = await this.readOrUnresolved(path, "readback");
      if (stored !== null) return stored === record ? (created === "exists" ? "exists-identical" : "stored") : "conflict";
      if (created === "exists") throw new Hh1SinkUnresolved("S2", "readback");
      // Rien n'est en place : la tentative identique est sûre.
    }
    throw new Hh1SinkUnresolved("S2", "put");
  }

  read(epoch: string, rank: number): Promise<string | null> {
    return this.readOrUnresolved(storagePath(epoch, rank), "read");
  }

  async maxRank(epoch: string): Promise<number> {
    this.guard("maxRank");
    let name: string | null;
    try {
      name = await this.objects.highest(storagePrefix(epoch));
    } catch {
      throw new Hh1SinkUnresolved("S2", "maxRank");
    }
    if (name === null) return 0;
    const match = /(\d{12})\.json$/.exec(name);
    // Un nom inattendu rend un rang invalide : la continuité le signale (fail-closed).
    return match ? Number(match[1]) : -1;
  }
}

/** Sous-ensemble de `client.storage.from(bucket)` (@supabase/supabase-js 2.x) utilisé ici. */
export interface SupabaseBucketApi {
  upload(path: string, body: string | Blob, options: { upsert: false; contentType: string }):
    Promise<{ data: unknown; error: unknown }>;
  download(path: string): Promise<{ data: Blob | null; error: unknown }>;
  list(prefix: string, options: { limit: number; offset: number; sortBy: { column: "name"; order: "desc" } }):
    Promise<{ data: { name: string }[] | null; error: unknown }>;
}

const statusOf = (error: unknown) => {
  const e = (error ?? {}) as { statusCode?: unknown; status?: unknown; message?: unknown };
  return { code: String(e.statusCode ?? e.status ?? ""), message: typeof e.message === "string" ? e.message.toLowerCase() : "" };
};

/**
 * Adaptateur Supabase Storage (seau privé, client service_role, upsert
 * désactivé). Documentation Supabase : un envoi sur un chemin occupé, sans
 * upsert, échoue en HTTP 400 avec `statusCode: "409"` (« The resource already
 * exists »). Toute autre erreur est une issue INCONNUE, jamais une absence.
 * Comportement réel à qualifier en B2.6 (H-STOR).
 */
export function supabaseObjectStore(bucket: SupabaseBucketApi): Hh1ObjectStore {
  return {
    async create(path, body) {
      const { error } = await bucket.upload(path, body, { upsert: false, contentType: "application/json" });
      if (!error) return "created";
      const { code, message } = statusOf(error);
      if (code === "409" || message.includes("already exists")) return "exists";
      throw new Error("HH1 storage upload failed");
    },
    async read(path) {
      const { data, error } = await bucket.download(path);
      if (error) {
        const { code, message } = statusOf(error);
        if (code === "404" || message.includes("not found") || message.includes("does not exist")) return null;
        throw new Error("HH1 storage download failed");
      }
      if (data === null) throw new Error("HH1 storage download failed");
      return data.text();
    },
    async highest(prefix) {
      const folder = prefix.replace(/\/$/, "");
      const { data, error } = await bucket.list(folder, { limit: 1, offset: 0, sortBy: { column: "name", order: "desc" } });
      if (error || data === null) throw new Error("HH1 storage list failed");
      return data.length ? `${folder}/${data[0].name}` : null;
    },
  };
}

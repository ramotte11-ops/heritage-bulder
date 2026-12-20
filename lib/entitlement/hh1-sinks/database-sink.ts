// T5-B2 — vague 3, lot A. Puits S3 : copie append-only en base (arbitrage 2),
// sur le port Hh1Sink. Le schéma est rédigé dans
// supabase/drafts/20261220090000_chef14_t5b2_hh1_s3_copies.sql (BROUILLON,
// non appliqué) : insertion seule, un enregistrement par rang, une opération
// par rang, mise à jour et suppression refusées par la base elle-même.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import { Hh1SinkUnresolved, type Hh1Record, type Hh1Sink } from "../hh1-continuity";

type PutOutcome = "stored" | "exists-identical" | "conflict";
const MALFORMED = "HH1 copy malformed";

/** Port des trois fonctions SQL de copie. */
export interface Hh1CopyDatabase {
  put(environment: string, epoch: string, rank: number, record: string): Promise<PutOutcome>;
  read(environment: string, epoch: string, rank: number): Promise<string | null>;
  maxRank(environment: string, epoch: string): Promise<number>;
}

export class Hh1DatabaseSink implements Hh1Sink {
  constructor(private readonly db: Hh1CopyDatabase, private readonly environment: string,
    private readonly deadline?: AbortSignal) {}

  private async call<T>(step: string, task: () => Promise<T>): Promise<T> {
    if (this.deadline?.aborted) throw new Hh1SinkUnresolved("S3", step);
    try {
      return await task();
    } catch (error) {
      // Enregistrement refusé par la base (22023) : défaut déterministe, jamais à réessayer.
      if (error instanceof Error && error.message === MALFORMED) throw error;
      // Issue inconnue : la transaction a pu être validée. Jamais un refus.
      throw new Hh1SinkUnresolved("S3", step);
    }
  }

  async put(epoch: string, rank: number, record: string): Promise<PutOutcome> {
    if ((JSON.parse(record) as Hh1Record).decision?.value?.rank !== rank) return "conflict";
    for (let attempt = 0; attempt < 2; attempt++) {
      let outcome: PutOutcome | null = null;
      try {
        outcome = await this.call("put", () => this.db.put(this.environment, epoch, rank, record));
      } catch (error) {
        if (!(error instanceof Hh1SinkUnresolved)) throw error;
        // Relecture : seule source de vérité après une réponse perdue.
      }
      if (outcome !== null) {
        if (!["stored", "exists-identical", "conflict"].includes(outcome)) throw new Hh1SinkUnresolved("S3", "put");
        return outcome;
      }
      const stored = await this.read(epoch, rank);
      if (stored !== null) return stored === record ? "stored" : "conflict";
    }
    throw new Hh1SinkUnresolved("S3", "put");
  }

  read(epoch: string, rank: number): Promise<string | null> {
    return this.call("read", () => this.db.read(this.environment, epoch, rank));
  }

  async maxRank(epoch: string): Promise<number> {
    const rank = await this.call("maxRank", () => this.db.maxRank(this.environment, epoch));
    return Number.isSafeInteger(rank) ? rank : -1;
  }
}

/** Sous-ensemble du client Supabase (service_role) utilisé : `rpc`. */
export interface SupabaseRpcApi {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/** Adaptateur Supabase des fonctions `public.hh1_copy_*_v1`. Une erreur n'est jamais lue comme une absence. */
export function supabaseCopyDatabase(client: SupabaseRpcApi): Hh1CopyDatabase {
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new Error((error as { code?: unknown }).code === "22023" ? MALFORMED : "HH1 copy database call failed");
    return data;
  };
  return {
    async put(environment, epoch, rank, record) {
      const data = await call("hh1_copy_put_v1", { p_environment: environment, p_epoch: epoch, p_rank: rank, p_record: record });
      if (data !== "stored" && data !== "exists-identical" && data !== "conflict") throw new Error("HH1 copy database call failed");
      return data;
    },
    async read(environment, epoch, rank) {
      const data = await call("hh1_copy_read_v1", { p_environment: environment, p_epoch: epoch, p_rank: rank });
      if (data !== null && typeof data !== "string") throw new Error("HH1 copy database call failed");
      return data;
    },
    async maxRank(environment, epoch) {
      const data = await call("hh1_copy_max_rank_v1", { p_environment: environment, p_epoch: epoch });
      const rank = typeof data === "string" ? Number(data) : data;
      if (typeof rank !== "number" || !Number.isSafeInteger(rank) || rank < 0) throw new Error("HH1 copy database call failed");
      return rank;
    },
  };
}

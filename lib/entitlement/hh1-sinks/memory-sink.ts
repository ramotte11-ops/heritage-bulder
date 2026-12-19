// T5-B2 — vague 2, lot B2.4. Puits en mémoire, RÉSERVÉ AUX TESTS (verrou
// no-runtime-import) : simule S2 (Storage) et S3 (base) avant leurs
// implémentations réelles, qui attendent l'arbitrage 2 (vague 3).
import type { Hh1Sink } from "../hh1-continuity";

export class MemorySink implements Hh1Sink {
  readonly records = new Map<string, string>();
  /** Nombre d'écritures acceptées avant interruption (simulation de panne), null = jamais. */
  failAfter: number | null = null;
  private writes = 0;

  private key(epoch: string, rank: number) { return `${epoch}/${rank}`; }

  async put(epoch: string, rank: number, record: string): Promise<"stored" | "exists-identical" | "conflict"> {
    if (this.failAfter !== null && this.writes >= this.failAfter) throw new Error("puits interrompu");
    this.writes++;
    const existing = this.records.get(this.key(epoch, rank));
    if (existing === undefined) { this.records.set(this.key(epoch, rank), record); return "stored"; }
    return existing === record ? "exists-identical" : "conflict";
  }

  async read(epoch: string, rank: number) { return this.records.get(this.key(epoch, rank)) ?? null; }

  async maxRank(epoch: string) {
    let max = 0;
    for (const key of this.records.keys()) {
      const [e, r] = key.split("/");
      if (e === epoch) max = Math.max(max, Number(r));
    }
    return max;
  }

  /** Copie de la source restaurée « à l'instant T » : ne garde que les rangs ≤ rank. */
  truncate(epoch: string, rank: number) {
    for (const key of [...this.records.keys()]) {
      const [e, r] = key.split("/");
      if (e === epoch && Number(r) > rank) this.records.delete(key);
    }
  }
}

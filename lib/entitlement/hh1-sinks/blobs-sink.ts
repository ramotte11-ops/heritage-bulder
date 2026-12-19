// T5-B2 — vague 2, lot B2.4. Puits S1 (Netlify Blobs) pour la reconstruction,
// sur la même disposition de clés que l'adaptateur (hh1BlobKey). Écritures
// par writeDecision en création seule ; la finalisation écrit l'index `done`
// de chaque rang puis une tête GELÉE (I3, I4) : la réouverture n'est jamais
// automatique, elle passe par une nouvelle époque (docs/hh1-continuite.md §5).
import { writeDecision, type DecisionStore } from "../../blobs/write-decision";
import { hh1BlobKey } from "../hh1-authority-blobs";
import type { Hh1Record, Hh1Sink } from "../hh1-continuity";
import { canonical, type Decision, type Signed } from "../hh1-proof";

const strong = { type: "text", consistency: "strong" } as const;

export class Hh1BlobsSink implements Hh1Sink {
  constructor(private readonly store: DecisionStore, private readonly deadline?: AbortSignal) {}

  /** Création seule : "won"/"lost identique" → la valeur est en place ; "lost différent" → conflit. */
  private async create(key: string, value: string): Promise<"stored" | "exists-identical" | "conflict"> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const outcome = await writeDecision(this.store, key, value, { kind: "create" }, { deadline: this.deadline });
      if (outcome.outcome === "won") return "stored";
      if (outcome.outcome === "lost") return outcome.current.value === value ? "exists-identical" : "conflict";
      if (outcome.outcome === "unresolved") throw new Error("HH1 sink write unresolved");
    }
    throw new Error("HH1 sink write unresolved");
  }

  async put(epoch: string, rank: number, text: string): Promise<"stored" | "exists-identical" | "conflict"> {
    const record = JSON.parse(text) as Hh1Record;
    const { operationId, generation } = record.decision.value;
    if (record.decision.value.rank !== rank) return "conflict";
    // Reçu d'abord, rang ensuite : un rang présent a toujours son reçu.
    const receipt = await this.create(hh1BlobKey(epoch, "receipt", operationId, String(generation)), record.receipt);
    if (receipt === "conflict") return "conflict";
    const entry = await this.create(hh1BlobKey(epoch, "rank", String(rank)), canonical(record.decision));
    if (entry === "conflict") return "conflict";
    return receipt === "exists-identical" && entry === "exists-identical" ? "exists-identical" : "stored";
  }

  async read(epoch: string, rank: number): Promise<string | null> {
    const entry = await this.store.getWithMetadata(hh1BlobKey(epoch, "rank", String(rank)), strong);
    if (entry === null) return null;
    const decision = JSON.parse(entry.data) as Signed<Decision>;
    const receipt = await this.store.getWithMetadata(
      hh1BlobKey(epoch, "receipt", decision.value.operationId, String(decision.value.generation)), strong);
    // Un rang sans reçu est inexploitable : reçu vide, compté comme rang manquant (perte, pas falsification).
    return canonical({ decision, receipt: receipt?.data ?? "" });
  }

  async maxRank(epoch: string): Promise<number> {
    const head = await this.store.getWithMetadata(hh1BlobKey(epoch, "head"), strong);
    return head === null ? 0 : (JSON.parse(head.data) as { rank: number }).rank;
  }

  async seal(epoch: string, rank: number, lastDigest: string | null): Promise<void> {
    for (let r = 1; r <= rank; r++) {
      const entry = await this.store.getWithMetadata(hh1BlobKey(epoch, "rank", String(r)), strong);
      if (entry === null) throw new Error("HH1 sink seal over a gap");
      const operationId = (JSON.parse(entry.data) as Signed<Decision>).value.operationId;
      if (await this.create(hh1BlobKey(epoch, "done", operationId), String(r)) === "conflict") {
        throw new Error("HH1 operation chained twice");
      }
    }
    const frozen = canonical({ rank, digest: lastDigest, frozen: true });
    const current = await this.store.getWithMetadata(hh1BlobKey(epoch, "head"), strong);
    if (current?.data === frozen) return;
    const outcome = await writeDecision(this.store, hh1BlobKey(epoch, "head"), frozen,
      current ? { kind: "replace", expectedEtag: current.etag ?? "" } : { kind: "create" }, { deadline: this.deadline });
    if (outcome.outcome !== "won") throw new Error(`HH1 sink seal head ${outcome.outcome}`);
  }
}

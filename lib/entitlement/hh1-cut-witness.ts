// T5-B2 — vague 3, lot B. Témoin de coupe hors du projet dédié.
//
// Le contrôle planifié publie la dernière coupe vérifiée {rang, digest} dans
// un store Blobs DISTINCT de l'autorité (proposition : un store du projet
// applicatif, sans aucun secret : un rang et une empreinte). Ce témoin survit
// à la perte de S1 et à une restauration de la base Supabase : une chaîne
// revenue en deçà de la coupe publiée est un TROU (mode sûr, aucune
// reconstruction), même si aucun paiement Stripe ne l'ancre.
//
// La coupe ne recule jamais : un rang inférieur est ignoré, un digest
// différent au même rang est refusé (divergence). Écritures conditionnelles
// seulement (writeDecision), aucune suppression, aucun listing.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import { writeDecision, type DecisionStore } from "../blobs/write-decision";
import type { Witness } from "./hh1-continuity";
import { canonical, opaqueId } from "./hh1-proof";

type Cut = { rank: number; digest: string | null };
const strong = { type: "text", consistency: "strong" } as const;

export class Hh1CutWitness {
  constructor(private readonly store: DecisionStore, private readonly environment: string,
    private readonly deadline?: AbortSignal) {
    if (!/^[a-z0-9-]{1,32}$/.test(environment)) throw new Error("Invalid HH1 environment");
  }

  private key(epoch: string) {
    if (!opaqueId.test(epoch)) throw new Error("Invalid HH1 epoch");
    return `hh1-witness/${this.environment}/${epoch}/cut`;
  }

  private parse(text: string): Cut {
    const cut = JSON.parse(text) as Cut;
    if (canonical(cut) !== text || !Number.isSafeInteger(cut.rank) || cut.rank < 0) throw new Error("Invalid HH1 cut witness");
    return cut;
  }

  async latest(epoch: string): Promise<Witness | null> {
    const found = await this.store.getWithMetadata(this.key(epoch), strong);
    if (found === null) return null;
    const cut = this.parse(found.data);
    return { source: "cut-witness", rank: cut.rank, digest: cut.digest };
  }

  async record(epoch: string, cut: Cut): Promise<"advanced" | "unchanged" | "refused"> {
    const key = this.key(epoch);
    const value = canonical(cut);
    for (let attempt = 0; attempt < 8; attempt++) {
      const found = await this.store.getWithMetadata(key, strong);
      const current = found ? this.parse(found.data) : null;
      if (current && current.rank > cut.rank) return "unchanged";
      if (current && current.rank === cut.rank) return current.digest === cut.digest ? "unchanged" : "refused";
      const outcome = await writeDecision(this.store, key, value,
        found ? { kind: "replace", expectedEtag: found.etag ?? "" } : { kind: "create" }, { deadline: this.deadline });
      if (outcome.outcome === "won") return "advanced";
      if (outcome.outcome === "unresolved") throw new Error("HH1 cut witness unresolved");
    }
    throw new Error("HH1 cut witness contention");
  }
}

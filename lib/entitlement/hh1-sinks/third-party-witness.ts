// T5-B2 — préparation vague 4. Réserve R3-1 (perte simultanée des preuves
// Netlify et Supabase). Témoin de coupe sur un TROISIÈME fournisseur, en
// stockage objet à rétention inaltérable (WORM : verrouillage d'objet en mode
// conformité, ou équivalent), sans aucun secret : un rang et une empreinte.
//
// Pourquoi : un ancrage Stripe ne couvre que les activations payées. Pour une
// activation sans paiement Stripe (cadeau, clé, administration), la seule
// preuve indépendante de Netlify et de Supabase est ce témoin. Une chaîne
// revenue en deçà de la dernière coupe publiée est alors un TROU (mode sûr,
// reconstruction refusée), même si S1, S2, S3 et le témoin Netlify ont tous
// reculé ensemble.
//
// Forme : un objet par coupe, en création seule, jamais remplacé ni effacé
// (la rétention du fournisseur l'interdit aussi) ; la dernière coupe est
// l'objet de rang le plus élevé. Même port que S2 (`Hh1ObjectStore`), donc
// tout stockage compatible convient. Aucun fournisseur n'est choisi ni créé :
// c'est un engagement financier soumis à la PO (arbitrage 5).
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import { Hh1SinkUnresolved, type Witness } from "../hh1-continuity";
import { canonical, opaqueId } from "../hh1-proof";
import type { Hh1ObjectStore } from "./storage-sink";

type Cut = { rank: number; digest: string | null };

export class Hh1ThirdPartyWitness {
  constructor(private readonly objects: Hh1ObjectStore, private readonly environment: string,
    readonly source = "third-party-witness") {
    if (!/^[a-z0-9-]{1,32}$/.test(environment)) throw new Error("Invalid HH1 environment");
  }

  private prefix(epoch: string) {
    if (!opaqueId.test(epoch)) throw new Error("Invalid HH1 epoch");
    return `hh1-cut/${this.environment}/${epoch}/`;
  }

  private path(epoch: string, rank: number) {
    if (!Number.isSafeInteger(rank) || rank < 0 || rank > 999_999_999_999) throw new Error("Invalid HH1 cut rank");
    return `${this.prefix(epoch)}${String(rank).padStart(12, "0")}.json`;
  }

  private parse(text: string, rank: number): Cut {
    const cut = JSON.parse(text) as Cut;
    if (canonical(cut) !== text || cut.rank !== rank || !(cut.digest === null || /^[0-9a-f]{64}$/.test(cut.digest))) {
      throw new Error("Invalid HH1 cut witness");
    }
    return cut;
  }

  private async call<T>(step: string, effect: () => Promise<T>): Promise<T> {
    try {
      return await effect();
    } catch {
      throw new Hh1SinkUnresolved(this.source, step);
    }
  }

  async latest(epoch: string): Promise<Witness | null> {
    const prefix = this.prefix(epoch);
    const name = await this.call("list", () => this.objects.highest(prefix));
    if (name === null) return null;
    const rank = Number(name.slice(prefix.length, prefix.length + 12));
    const text = await this.call("read", () => this.objects.read(name));
    if (text === null || name !== this.path(epoch, rank)) throw new Error("Invalid HH1 cut witness");
    const cut = this.parse(text, rank);
    return { source: this.source, rank: cut.rank, digest: cut.digest };
  }

  /** Publie une coupe vérifiée. Ne recule jamais ; un autre digest au même rang est refusé (divergence). */
  async record(epoch: string, cut: Cut): Promise<"advanced" | "unchanged" | "refused"> {
    const current = await this.latest(epoch);
    if (current && current.rank > cut.rank) return "unchanged";
    const path = this.path(epoch, cut.rank);
    const body = canonical({ rank: cut.rank, digest: cut.digest });
    if (current && current.rank === cut.rank) return current.digest === cut.digest ? "unchanged" : "refused";
    let created: "created" | "exists" | null = null;
    try {
      created = await this.objects.create(path, body);
    } catch {
      // Issue inconnue : la relecture tranche.
    }
    const stored = await this.call("readback", () => this.objects.read(path));
    if (stored === body) return created === "exists" ? "unchanged" : "advanced";
    if (stored !== null) return "refused";
    throw new Hh1SinkUnresolved(this.source, "write");
  }
}

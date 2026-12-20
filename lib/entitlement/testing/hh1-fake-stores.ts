// T5-B2 — vague 3. Doubles RÉSERVÉS AUX TESTS (verrou no-runtime-import) des
// trois ports externes de la triple protection : magasin d'objets (S2),
// fonctions SQL de copie (S3, quand PostgreSQL local n'est pas requis) et
// métadonnées Stripe. Pannes injectables avant ou après l'effet, et
// restauration « à l'instant T » pour les scénarios de sinistre.
import type { Hh1CopyDatabase } from "../hh1-sinks/database-sink";
import type { Hh1StripeAnchorPort } from "../hh1-sinks/stripe-anchor";
import type { Hh1ObjectStore } from "../hh1-sinks/storage-sink";

/** Panne programmée : "before" = l'appel échoue sans effet ; "after" = effet produit, réponse perdue. */
export type Fault = "before" | "after";

abstract class Faulty {
  /** Pannes à appliquer aux prochaines écritures, dans l'ordre. */
  readonly faults: Fault[] = [];
  /** Indisponibilité totale (lectures et écritures). */
  down = false;
  writes = 0;

  protected async write<T>(effect: () => T): Promise<T> {
    if (this.down) throw new Error("service indisponible");
    const fault = this.faults.shift();
    if (fault === "before") throw new Error("panne avant effet");
    const result = effect();
    this.writes++;
    if (fault === "after") throw new Error("réponse perdue");
    return result;
  }

  protected readable() {
    if (this.down) throw new Error("service indisponible");
  }
}

export class FakeObjectStore extends Faulty implements Hh1ObjectStore {
  readonly objects = new Map<string, string>();

  create(path: string, body: string) {
    return this.write(() => {
      if (this.objects.has(path)) return "exists" as const;
      this.objects.set(path, body);
      return "created" as const;
    });
  }

  async read(path: string) {
    this.readable();
    return this.objects.get(path) ?? null;
  }

  async highest(prefix: string) {
    this.readable();
    const names = [...this.objects.keys()].filter((name) => name.startsWith(prefix)).sort();
    return names.at(-1) ?? null;
  }

  /** Restauration de la base du projet à T : les objets créés après T deviennent invisibles. */
  forgetAfter(predicate: (path: string) => boolean) {
    for (const path of [...this.objects.keys()]) if (predicate(path)) this.objects.delete(path);
  }
}

export class FakeCopyDatabase extends Faulty implements Hh1CopyDatabase {
  readonly rows = new Map<string, { record: string; operationId: string }>();

  private key(environment: string, epoch: string, rank: number) { return `${environment}/${epoch}/${rank}`; }

  put(environment: string, epoch: string, rank: number, record: string) {
    return this.write(() => {
      const operationId = JSON.parse(record).decision.value.operationId as string;
      const existing = this.rows.get(this.key(environment, epoch, rank));
      if (existing) return existing.record === record ? "exists-identical" as const : "conflict" as const;
      for (const [key, row] of this.rows) {
        if (key.startsWith(`${environment}/${epoch}/`) && row.operationId === operationId) return "conflict" as const;
      }
      this.rows.set(this.key(environment, epoch, rank), { record, operationId });
      return "stored" as const;
    });
  }

  async read(environment: string, epoch: string, rank: number) {
    this.readable();
    return this.rows.get(this.key(environment, epoch, rank))?.record ?? null;
  }

  async maxRank(environment: string, epoch: string) {
    this.readable();
    let max = 0;
    for (const key of this.rows.keys()) {
      const [e, p, r] = key.split("/");
      if (e === environment && p === epoch) max = Math.max(max, Number(r));
    }
    return max;
  }

  /** Restauration de la base à T : ne garde que les rangs ≤ rank. */
  restoreTo(rank: number) {
    for (const key of [...this.rows.keys()]) if (Number(key.split("/")[2]) > rank) this.rows.delete(key);
  }
}

export class FakeStripeAnchors extends Faulty implements Hh1StripeAnchorPort {
  readonly metadata = new Map<string, Record<string, string>>();

  async readMetadata(payment: string) {
    this.readable();
    const found = this.metadata.get(payment);
    return found ? { ...found } : null;
  }

  writeMetadata(payment: string, entries: Record<string, string>) {
    return this.write(() => {
      const current = this.metadata.get(payment);
      if (!current) throw new Error("No such payment_intent");
      this.metadata.set(payment, { ...current, ...entries });
    });
  }
}

# HH1 — Spécification de la continuité, de la détection et de la reconstruction (lot B2.4)

**Vague 2 :** implémentée en isolé ; écarts et précisions dans `docs/hh1-t5b2-vague2.md` §2 (ils prévalent sur ce document).
**Vague 3 :** puits réels S2 et S3, ancrages Stripe, migration S3 **rédigée, non appliquée** (CR-4.4), témoin d'anti-retour et limites d'indépendance ; voir `docs/hh1-t5b2-vague3.md` §2–3 (prévaut sur ce document).
**Statut :** spécification de vague 1. Le cœur algorithmique (`checkContinuity`, `rebuild`, puits en mémoire)
est prévu en **vague 2**, dans `lib/entitlement/hh1-continuity*.ts`. Les puits réels (Supabase B Storage, copie en
base, ancrage Stripe) attendent l'**arbitrage 2** (vague 3). Aucune migration n'est rédigée en vague 1.
**Scénario de référence :** double sinistre. Les Blobs du projet dédié sont perdus et la copie en base est
restaurée à un instant T antérieur. Une restauration de base ne fait pas revenir Storage en arrière.

---

## 1. Sources

| Source | Contenu | Écriture |
|---|---|---|
| S1 — Autorité Blobs | `rank/<n>` et tête (`docs/hh1-adaptateur-blobs.md`) | L'autorité seule |
| S2 — Supabase B Storage | Copie de chaque `Signed<Decision>` et de son reçu, objet `hh1/<epoch>/<rank>` | Copie après décision, `create` uniquement |
| S3 — Supabase B base | Copie en ligne (rang, décision, reçu) | Copie après décision, insertion sans mise à jour |
| A — Ancrage Stripe | `{epoch, rank, digest}` de la dernière décision liée à un paiement, en métadonnées | À chaque paiement |

Une copie est une **redondance**, jamais une autorité. Elle n'est acceptée que si la signature de l'autorité et
le chaînage `previous` sont vérifiés.

## 2. Interface

```ts
export interface Hh1Sink {
  /** create uniquement : "conflict" si une autre valeur occupe déjà le rang. */
  put(epoch: string, rank: number, entry: string): Promise<"stored" | "exists-identical" | "conflict">;
  read(epoch: string, rank: number): Promise<string | null>;
  /** Rang le plus élevé présent, null si vide. Indicatif : la vérification parcourt. */
  maxRank(epoch: string): Promise<number | null>;
}
export interface Anchor { epoch: string; rank: number; digest: string }
export type Continuity =
  | { status: "ok"; rank: number; digest: string | null }
  | { status: "behind"; rank: number; behind: { source: string; rank: number }[] }
  | { status: "gap"; missing: { source: string; ranks: number[] }[] }
  | { status: "divergent"; rank: number; sources: string[] };
export function checkContinuity(sources: Record<string, Hh1Sink>, anchors: Anchor[], verify: Verifier): Promise<Continuity>;
export function rebuild(target: Hh1Sink, from: Record<string, Hh1Sink>, verify: Verifier): Promise<Continuity>;
```

`Verifier` est la vérification HH1 existante : `verifySigned("decision", …)` avec la clé de l'époque
(`docs/hh1-cles.md`), puis `rank` attendu, `previous` attendu et unicité des opérations, comme dans
`Hh1Durability.replay()`.

## 3. Algorithme `checkContinuity`

1. **Vérifier chaque source séparément**, de 1 à son `maxRank` : signature, `rank`, `previous`, opération jamais
   vue. La source donne alors un préfixe valide `P_s` (rangs 1..k_s), ainsi que :
   - les rangs **manquants** sous `maxRank`, si un rang vide est suivi de rangs présents ;
   - les rangs **invalides** (signature ou chaînage faux).
2. **Divergent.** Deux sources présentent, au même rang, deux entrées **valides et différentes** : cela suppose
   une clé compromise ou un bogue d'autorité. Une entrée invalide dans une copie donne aussi `divergent` pour
   cette source, et l'entrée est **rejetée**, jamais copiée.
3. **Gap.** Une source présente des rangs manquants (un trou suivi de rangs présents), ou **aucune** source ne
   couvre un ancrage `A` (aucun préfixe valide n'atteint `A.rank` avec `A.digest`). Ce dernier cas est la perte de
   queue sur toutes les sources : un paiement prouve une décision qu'aucune copie ne contient.
4. **Behind.** Tous les préfixes sont cohérents entre eux, l'un est le préfixe d'un autre, et le plus long couvre
   tous les ancrages. Les sources plus courtes sont « en retard » ; c'est le cas du double sinistre.
5. **Ok.** Tous les préfixes sont identiques et couvrent les ancrages.

L'ordre de priorité est `divergent` > `gap` > `behind` > `ok`.

**Coût.** Le contrôle planifié (≤ 30 s, `docs/hh1-couts.md`) est **incrémental** : il repart du dernier rang
vérifié, mémorisé avec son digest, et ne lit que les nouveaux rangs. La vérification complète est confiée au
réconciliateur (arrière-plan, 15 min).

## 4. Mode sûr

Tout statut autre que `ok` est un **signal de mode sûr** : HH1 refuse toute nouvelle décision commerciale
(fail-closed) et une alerte part. Le lot B2.4 n'émet que le signal ; il ne touche jamais à la garde commerciale.
Règle produit (A5, B2.1) : pendant le mode sûr, le doute profite à la famille. Les droits déjà prouvés restent
servis et seules les nouvelles décisions attendent.

## 5. Algorithme `rebuild`

N'est appelé que sur `behind`, jamais sur `gap` ni `divergent`.

1. Recalculer `checkContinuity`. Si le statut n'est pas `behind`, arrêter sans rien écrire.
2. Prendre le plus long préfixe valide, qui couvre les ancrages.
3. Pour chaque source en retard, écrire les rangs `k_s+1..k` par `put` (création uniquement, via `writeDecision`
   pour S1) :
   - `stored` ou `exists-identical` → rang suivant ;
   - `conflict` → arrêter : la situation est devenue `divergent`.
4. Pour S1, réécrire la tête en dernier (`create`, ou `replace` sur l'etag lu), avec `frozen: true` : la
   réouverture n'est pas automatique.
5. Recalculer `checkContinuity` : il doit rendre `ok`. Sinon, mode sûr maintenu.
6. **Réouverture :** une confirmation exceptionnelle de la PO (arbitrage §5, « reconstruction après sinistre »)
   ouvre une **nouvelle époque**. L'ancienne reste gelée et vérifiable.

`rebuild` est idempotent : une reprise après interruption retrouve les rangs déjà écrits (`exists-identical`) et
continue.

## 6. Critères de réception

| N° | Critère | Vague |
|---|---|---|
| CR-4.1 | Double sinistre simulé (S1 vide, S3 revenue à T, S2 complet) → `behind`, puis reconstruction vérifiée `ok` | 2 (puits en mémoire) |
| CR-4.2 | Trou réel → `gap`, sans reconstruction ni réouverture | 2 |
| CR-4.3 | Enveloppe falsifiée dans une copie → `divergent`, rejetée | 2 |
| CR-4.4 | Implémentations Storage, base et Stripe, migration append-only **rédigée, non appliquée** | 3, après l'arbitrage 2 |
| CR-4.5 | Ancrage non couvert par aucune source → `gap` | 2 |
| CR-4.6 | `rebuild` interrompu puis repris → même résultat, aucun `conflict` | 2 |

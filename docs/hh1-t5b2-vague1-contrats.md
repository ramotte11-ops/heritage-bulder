# T5-B2 — Vague 1 : contrats techniques figés et périmètres

**Statut :** figé pour la vague 1 (GO « développement isolé — vague 1 uniquement »).
**Propriétaire :** Chef 14. **Exécutant technique unique :** Opus (Codex mobilisé auprès du Chef 10).
**Référence de départ :** `origin/main` = `42f08691606bce00f51b3f641464246337b11053` (fusion de la PR #175).
**Preuves réutilisées :** campagne réelle T5-B1 du 2026-12-19 (500/500 manches conformes), archive
`archive-T5-B1-banc-HH1-2026-12-19.zip`, SHA-256 `4099b5930937be7998e9a877137a847c3c311dc28c07bf6cdc93b1d6713560ef`.
**Aucune nouvelle campagne réelle.**

---

## 1. Périmètre de la vague 1

| Lot | Contenu de la vague 1 | Livrable |
|---|---|---|
| B2.2 | Bibliothèque `writeDecision` et ses tests | `lib/blobs/write-decision.ts` |
| B2.2 | Banc local Blobs porté de T5-B1 (atomique / brut, pertes de réponse, pannes) | `lib/blobs/testing/blobs-emulator.ts` |
| B2.2 | Verrou « aucun branchement runtime » | `lib/blobs/no-runtime-import.test.ts` |
| B2.3 | Spécification de l'adaptateur Blobs de l'autorité HH1 | `docs/hh1-adaptateur-blobs.md` |
| B2.4 | Spécification continuité, détection et reconstruction | `docs/hh1-continuite.md` |
| B2.5 | Spécification des certificats de clé, révocation, trousseau | `docs/hh1-cles.md` |
| B2.7 | Modèle de budgets d'exécution et de coûts (code de modèle et tests) | `docs/hh1-couts.md`, `lib/blobs/testing/latency-model.ts` |

**Hors vague 1 :** B2.1 (décisions produit), B2.6 (projet dédié, infrastructure), toute implémentation
de l'adaptateur, des puits S2/S3, de l'ancrage Stripe et du code de clés. Ces éléments relèvent des vagues 2 à 5.

### Interdits respectés

- Aucun branchement runtime. Le test `lib/blobs/no-runtime-import.test.ts` l'impose.
- Aucune fusion dans `main` et aucune PR.
- Aucune migration, aucun SQL, aucune intervention sur Supabase A ou B.
- Aucune infrastructure, aucun déploiement.
- Aucune modification de la PR #174.
- Garde commerciale HH1 fermée.
- Aucun fichier de `lib/owner/**` touché : le registre du Chef 11 est inchangé.
- Aucun fichier de `lib/entitlement/**` touché : les contrats HH1 existants sont inchangés.
- Aucune nouvelle dépendance npm : `@netlify/blobs` 11.1.12 est déjà présent.

---

## 2. Périmètres des branches

**Contrainte d'exécution.** L'environnement d'Opus ne peut pousser que sur une seule branche,
`claude/fervent-ride-gf6frc`. Le découpage « une branche par lot » prévu au dossier de préparation est donc
remplacé par **une branche unique, des commits séparés par lot, et des répertoires exclusifs par lot**.
L'isolation reste vérifiable : chaque commit ne touche que les chemins de son lot.

| Commit (lot) | Chemins exclusifs | Ne touche jamais |
|---|---|---|
| B2.2 `writeDecision` et banc | `lib/blobs/write-decision*.ts`, `lib/blobs/testing/blobs-emulator.ts`, `lib/blobs/no-runtime-import.test.ts` | `app/`, `components/`, `netlify/`, `lib/owner/`, `lib/entitlement/`, `supabase/` |
| B2.7 modèle | `lib/blobs/testing/latency-model*.ts`, `docs/hh1-couts.md` | idem |
| Contrats et spécifications B2.3, B2.4, B2.5 | `docs/hh1-t5b2-vague1-contrats.md`, `docs/hh1-adaptateur-blobs.md`, `docs/hh1-continuite.md`, `docs/hh1-cles.md` | idem |

**Chemins réservés aux vagues suivantes** (non créés) :

- `lib/entitlement/hh1-authority-blobs*.ts` (B2.3) ;
- `lib/entitlement/hh1-continuity*.ts` et `lib/entitlement/hh1-sinks/**` (B2.4) ;
- `lib/entitlement/hh1-keys*.ts` (B2.5) ;
- `lib/entitlement/hh1-reconcile*.ts` (B2.7).

---

## 3. Contrat `writeDecision` (B2.2) — figé

### 3.1 Responsabilités

| | Chef 14 (HH1) | Chef 11 (registre de suppression) |
|---|---|---|
| Propriété de la bibliothèque | **Oui** | Relecteur **obligatoire** de toute modification de l'interface |
| Adoption | Obligatoire pour HH1 (vague 2) | **Libre.** Son registre est déjà conforme à C2–C4 ; aucun changement imposé |
| Configuration du store (site, région, cohérence, `fetch`, délai) | Côté appelant | Côté registre, inchangé |

### 3.2 Interface

```ts
export interface DecisionStore {
  set(key: string, value: string, options: { onlyIfNew: true } | { onlyIfMatch: string }):
    Promise<{ modified: boolean; etag?: string }>;
  getWithMetadata(key: string, options: { type: "text"; consistency: "strong" }):
    Promise<{ data: string; etag?: string } | null>;
}
export type DecisionCondition = { kind: "create" } | { kind: "replace"; expectedEtag: string };
export type DecisionOutcome =
  | { outcome: "won"; etag: string | null; via: "ack" | "readback" }
  | { outcome: "lost"; current: { value: string; etag: string | null } }
  | { outcome: "absent" }
  | { outcome: "unresolved"; cause: "readback-failed" | "deadline" };
export interface WriteDecisionOptions { trustAck?: boolean; deadline?: AbortSignal }
export function writeDecision(store: DecisionStore, key: string, value: string,
  condition: DecisionCondition, options?: WriteDecisionOptions): Promise<DecisionOutcome>;
```

Un `Store` réel de `@netlify/blobs` 11.1.12 satisfait `DecisionStore`. Le test d'émulateur le vérifie à la compilation.

### 3.3 Les quatre issues — distinction stricte

| Issue | Signification | Ce que l'appelant **peut** faire | Ce qu'il ne doit **jamais** faire |
|---|---|---|---|
| `won` | La valeur stockée est exactement la sienne (accusé fiable ou relecture forte) | Produire l'effet irréversible (C8) | — |
| `lost` | Une **autre** valeur occupe la clé. C'est la seule issue définitive contre lui | Adopter `current` (décision existante), ou relire la tête (C5) | Réécrire de force |
| `absent` | Relecture forte : clé vide. En **création**, rien n'est écrit et la tentative identique est sûre. En **remplacement**, la clé a disparu : c'est une anomalie | Rejouer à l'identique (création) ; signaler l'anomalie (remplacement) | La traiter comme un refus |
| `unresolved` | Aucune preuve et aucune relecture exploitable (`readback-failed`), ou échéance atteinte (`deadline`) | Répondre « confirmation en cours », confier au réconciliateur, rejouer à l'identique plus tard | **La traiter comme un refus définitif** |

**Une absence de réponse n'est jamais un refus.** Seul `lost` est un refus, et `lost` ne naît que d'une
relecture forte qui a renvoyé une autre valeur. Un `modified:false`, une exception, un délai dépassé ou une
relecture impossible ne produisent jamais `lost`.

### 3.4 Règles W1 à W8

| Règle | Énoncé | Preuve |
|---|---|---|
| W1 | Valeur non vide et unique (porte un `decisionId`) ; l'identité est l'égalité exacte des octets | Tests d'arguments ; relecture `===` |
| W2 | Un seul `set` par appel, sans nouvelle tentative interne (le SDK a déjà les siennes) | Matrice : `set` appelé 1 fois |
| W3 | `modified:true` donne `won` via `ack` seulement si `trustAck` ; sinon, relecture | Tests `trustAck` |
| W4 | `modified:false`, une exception ou une échéance mènent à une relecture forte : égale → `won`/`readback`, autre → `lost`, vide → `absent` | Matrice 3 × 4 |
| W5 | Relecture impossible → `unresolved` ; ne rejette **que** sur argument invalide | Matrice, tests d'échéance |
| W6 | Aucune écriture inconditionnelle, aucune suppression, aucun listing, aucune génération de valeur | Test sur les requêtes émises et test statique du source |
| W7 | Rejouable et idempotent ; la politique de nouvelle tentative appartient à l'appelant | Test « deux appels identiques convergent » |
| W8 | Aucune valeur ni clé dans les journaux ou erreurs ; aucune dépendance de domaine | Test des journaux ; le module n'a aucun `import` |

**Échéance.** Une fois l'échéance passée, `writeDecision` n'émet **aucune requête nouvelle** et rend
`unresolved`/`deadline`. Pour que la requête déjà en vol s'arrête aussi, l'appelant lie le `fetch` du store
au même signal (`AbortSignal.any([AbortSignal.timeout(t), deadline])`). Voir `docs/hh1-couts.md` §2.

### 3.5 Reprise idempotente après interruption

L'interruption peut survenir à tout moment : fonction tuée, réponse perdue, échéance. La reprise est sûre
parce que :

1. la valeur est **déterministe** pour une décision donnée : l'appelant la reconstruit à l'identique depuis le
   `decisionId` (C4) ;
2. l'écriture est **conditionnelle** : rejouer une création identique ne peut ni écraser ni dupliquer ;
3. la relecture forte **reconnaît** une écriture antérieure réussie dont la réponse s'était perdue (`won`/`readback`).

Le test d'émulateur « écriture perdue et relecture impossible : `unresolved`, puis la reprise identique tranche
`won` » en est la démonstration.

---

## 4. Correspondance avec les preuves T5-B1

| Phénomène réel mesuré (T5-B1) | Scénario local qui le reproduit |
|---|---|
| 1000/1000 gagnants uniques, 20 écritures concurrentes | 25 manches × 20 créations → 1 `won`, 19 `lost` désignant le même gagnant |
| 40/40 vrais gagnants ayant reçu `modified:false` (perte côté SDK, 412 au réessai) | `lost-response` sur le premier PUT : le SDK lit `412`, `modified:false` ; `writeDecision` rend `won`/`readback` |
| 62 gagnants récupérés après exception (perte côté application) | `loseEveryWriteResponse` : le SDK lève ; `writeDecision` rend `won`/`readback` |
| 10 000/10 000 lectures fortes cohérentes | Relecture forte unique, source de vérité de W4 |
| Remplacements de tête conditionnels (clé M) | 20 `onlyIfMatch` concurrents → 1 `won`, 19 `lost` ; etag périmé → `lost` avec la tête actuelle |

**Témoin d'honnêteté.** L'émulateur officiel n'est pas atomique. Le mode « brut » montre plusieurs
`modified:true` pour une même clé. `writeDecision` reste juste même dans ce cas, car la relecture n'en
reconnaît qu'un. En revanche, l'option `trustAck` **suppose** l'atomicité de la plateforme réelle. Cette
atomicité est prouvée par T5-B1, pas par l'émulateur.

---

## 5. Critères de réception de la vague 1

| N° | Critère | Statut |
|---|---|---|
| CR-0.1 | Branche issue de `origin/main` `42f0869`, SHA vérifié avant écriture | ✔ |
| CR-0.2 | `npm ci`, `lint`, `test`, `next typegen`, `tsc --noEmit`, `build` : exit 0 | voir rapport de réception |
| CR-0.3 | Test prouvant l'absence d'import runtime de `lib/blobs/**` | ✔ `no-runtime-import.test.ts` |
| CR-0.4 | Aucune migration, aucune dépendance npm nouvelle | ✔ |
| CR-0.5 | Tests nommés d'après les clauses (W1–W8, CR-2.x, CR-7.1) | ✔ |
| CR-0.6 | Revue : auto-revue Opus avec tests de mutation, puis validation Chef 14 (pas de Codex disponible) | auto-revue ✔ ; validation Chef 14 attendue |
| CR-0.7 | Aucun secret ; jetons de test fictifs | ✔ |
| CR-2.1 | Matrice écriture (vrai/faux/exception/échéance) × relecture (mienne/autre/vide/erreur) | ✔ |
| CR-2.2 | Émulateur atomique : 20 appels concurrents → exactement 1 `won`, 19 `lost` nommant le gagnant | ✔ |
| CR-2.3 | Réponse perdue côté SDK → `won` par relecture | ✔ |
| CR-2.4 | Aucune écriture inconditionnelle ni suppression (test des requêtes et test statique) | ✔ |
| CR-2.5 | Aucune valeur dans les journaux ou erreurs | ✔ |
| CR-7.1 (modèle) | Chaque chemin tient dans sa limite (60 s, 30 s, 15 min) avec les retards du SDK | ✔ `latency-model.test.ts` |
| SPEC-3/4/5 | Spécifications B2.3, B2.4 et B2.5 rédigées, compatibles avec les ports HH1 existants | ✔ à relire par Chef 14 |

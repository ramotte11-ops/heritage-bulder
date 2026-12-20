# HH1 — Spécification de l'adaptateur Netlify Blobs (lot B2.3)

**Vague 2 :** implémentée en isolé ; écarts et précisions dans `docs/hh1-t5b2-vague2.md` §2 (ils prévalent sur ce document).
**Vague 3 :** coût réduit (cache des clés immuables, réemploi de la tête, option `trustAck`) et copies requises avant tout effet ; voir `docs/hh1-t5b2-vague3.md` §4–5 (prévaut sur ce document).
**Statut :** spécification de vague 1. L'implémentation est prévue en **vague 2**, dans
`lib/entitlement/hh1-authority-blobs*.ts`. Aucun code runtime en vague 1.
**Contrats préservés :** les ports `Hh1Authority` et `Hh1Receipts` de `lib/entitlement/hh1-durability.ts`, ainsi
que les formats `Header`, `Decision`, `Head` et `Signed<T>` de `lib/entitlement/hh1-proof.ts`, sont **inchangés**.
L'adaptateur les implémente ; il ne les modifie pas.
**Primitive d'écriture unique :** `writeDecision` (`docs/hh1-t5b2-vague1-contrats.md` §3).

---

## 1. Où tourne l'adaptateur

L'adaptateur détient `K_sig`, il ne peut donc s'exécuter que sur le **projet dédié** (arbitrage 1, vague 5).
Il signe les décisions et les têtes avec le domaine existant
`heritage-hh1-v1:<decision|head>:\n<canonical>` (Ed25519, signature de 128 caractères hexadécimaux).

Chaque `getStore` respecte C6 : `region: "eu-central-1"`, `consistency: "strong"`, et un `fetch` qui porte
`AbortSignal.any([AbortSignal.timeout(3000), échéance])`. L'adaptateur n'utilise jamais `list()`.

## 2. Disposition des clés

Un store par environnement, nommé `heritage-hh1-v1`. Toutes les clés sont préfixées par l'époque.

| Clé | Écriture | Valeur | Rôle |
|---|---|---|---|
| `hh1/<epoch>/receipt/<operationId>/<generation>` | `create` | enveloppe scellée (`sealCandidate`) | Port `Hh1Receipts` |
| `hh1/<epoch>/op/<operationId>` | `create` | intention canonique `{decisionId, generation, candidateDigest, accepted, decidedAt}` | Unicité de la décision d'une opération |
| `hh1/<epoch>/rank/<rank>` | `create` | `Signed<Decision>` canonique | Chaîne : un rang, une décision |
| `hh1/<epoch>/done/<operationId>` | `create` | rang décimal | Index opération → rang |
| `hh1/<epoch>/head` | `create` puis `replace` (etag) | `{rank, digest, frozen}` canonique, **non signé** ; `digest = digest(canonical(value du rang rank))`, comme `replay()` | Indice de fin de chaîne (peut retarder) |

La tête stockée n'est pas signée. `head(challenge)` signe à la demande une `Head` qui contient le défi de
l'appelant. Ainsi, aucune signature rejouable n'est stockée.

## 3. Invariants

- **I1 — Une décision par opération.** `op/<operationId>` est créé une seule fois. Toute confirmation ultérieure
  d'une autre génération ou d'un autre candidat perd (`lost`) et reçoit la décision existante. C'est la garantie
  « ne surcharge jamais une décision terminale » du port.
- **I2 — Un rang, une décision ; une décision, un rang.** `rank/<n>` est créé une seule fois. Une opération
  n'apparaît qu'à un seul rang : voir l'algorithme §4.3, qui parcourt la queue avant de réclamer un rang.
- **I3 — La tête ne précède jamais la vérité.** `head.rank = n` n'est écrit qu'après `rank/<n>` **et**
  `done/<op(n)>`. La tête peut retarder ; quiconque la lit parcourt `rank/<head.rank+1>…` jusqu'au premier
  rang vide, et peut l'avancer (réparation idempotente).
- **I4 — Le gel est définitif dans l'époque.** `head.frozen = true` ne revient jamais à `false`. Après le gel,
  `confirm` refuse (fail-closed) et seule une nouvelle époque rouvre l'écriture.

## 4. Implémentation des ports

### 4.1 `Hh1Receipts`

- `create(reference, envelope)` : `writeDecision(create)`.
  - `won` ou `lost` → retour normal. Une enveloppe différente pour le même candidat est légitime, car le
    nonce est aléatoire ; `Hh1Durability.execute` relit, ouvre et compare le **candidat**, pas les octets.
  - `absent` → une seule nouvelle tentative identique, puis exception.
  - `unresolved` → exception (« confirmation en cours » côté appelant).
- `read(reference)` : lecture forte ; `null` si absent.

### 4.2 `decision(operationId)` et `admit(header, authorizationId)`

- `decision` : lit `done/<operationId>` puis `rank/<n>`. Si `done` est absent alors qu'`op/<operationId>` existe,
  la décision est en cours d'insertion : l'adaptateur **termine l'insertion** (§4.3, étapes 3 à 5) avant de
  répondre. Si `op` est absent : `null`.
- `admit` : rend la décision terminale si elle existe (même règle). Sinon, contrôle que `header` correspond à
  l'époque, l'environnement et `keyId` de l'instance, puis rend `null`. `authorizationId` est vérifié par la
  couche produit (vague 3) ; l'adaptateur ne fait que le transmettre.

### 4.3 `confirm(header, candidateDigest, candidate, accepted)`

1. **Gel ?** Lire la tête. Si `frozen` est vrai, exception (fail-closed).
2. **Intention unique (I1).** Construire l'intention, avec un `decisionId` déterministe
   (`digest(canonical(header) + candidateDigest + accepted)`) et un `decidedAt` fixé maintenant.
   `writeDecision(op/<operationId>, intention, create)` :
   - `won` → poursuivre avec cette intention ;
   - `lost` → adopter l'intention existante (`current`). Si elle n'a pas le même `decisionId`, poursuivre
     l'insertion de **cette autre** décision puis la rendre (I1 : aucune surcharge) ;
   - `absent` → rejouer à l'identique, une fois ;
   - `unresolved` → exception (« confirmation en cours », le réconciliateur reprendra).
3. **Déjà chaînée ?** Si `done/<operationId>` existe, rendre `rank/<n>`.
4. **Réclamer un rang (I2).** Lire la tête, puis parcourir `rank/<head.rank+1>`, `<+2>`… :
   - un rang qui porte **cette** opération → c'est le sien, aller en 5 ;
   - un rang qui porte une autre opération → continuer ;
   - le premier rang vide `n` → signer `Decision {rank: n, previous: digest(canonical(value du rang n-1)) (null au rang 1), …, decidedAt
     de l'intention}` et appeler `writeDecision(rank/<n>, signée, create)`.
     - `won` → aller en 5 ;
     - `lost` → si `current` porte cette opération, aller en 5 ; sinon, reprendre le parcours à `n+1` ;
     - `absent` → rejouer à l'identique ;
     - `unresolved` → exception.
   Ed25519 est déterministe et `decidedAt` vient de l'intention : deux instances qui réclament le même rang
   pour la même opération produisent **les mêmes octets**. La rejouabilité (W7) est donc exacte.
5. **Index puis tête (I3).** Appeler `writeDecision(done/<operationId>, "<n>", create)`, où `lost` avec la même
   valeur ne peut arriver qu'avec un rang identique ; une valeur différente signale une anomalie à alerter.
   Puis avancer la tête : `writeDecision(head, {rank: n, digest, frozen:false}, replace(etag))` si
   `head.rank < n`. Un `lost` sur la tête est normal, quelqu'un l'a avancée : la tête est un indice (I3).
6. Rendre `rank/<n>`.

**Pourquoi l'intention précède le rang.** Si le rang était réclamé en premier, deux confirmations différentes
de la même opération pourraient chacune gagner un rang. La rejouabilité de la chaîne échouerait alors
(« Divergent HH1 chain », `replay()`). L'intention sérialise d'abord par opération, puis le rang sérialise la chaîne.

### 4.4 `head(challenge)` et `at(rank)`

- `head` : lire la tête, parcourir la queue (I3), puis signer `Head {challenge, frozen, rank, digest}` avec les
  valeurs observées. `replay()` exige `frozen: true` ; le gel s'obtient par `replace` de la tête avec
  `frozen: true` (procédure d'exploitation, vague 4).
- `at(rank)` : lecture forte de `rank/<rank>` ; `null` si absent.

## 5. Budget

Une confirmation normale coûte une intention, une écriture de rang, un index et une tête, soit
4 × `writeDecision` d'environ 0,5 à 0,7 s : environ 2 à 3 s. Le parcours de queue est en général vide.
Le chemin utilisateur passe une échéance de 10 s (`docs/hh1-couts.md`). Au-delà, l'issue `unresolved` produit
« confirmation en cours » et le réconciliateur termine les étapes 3 à 5, qui sont idempotentes.

## 6. Critères de réception (vague 2)

| N° | Critère |
|---|---|
| CR-3.1 | `Hh1Durability` existant, sans modification, passe ses scénarios avec l'adaptateur sur le banc `lib/blobs/testing` |
| CR-3.2 | 20 confirmations concurrentes d'opérations distinctes : rangs 1..20 sans trou ni doublon, `replay()` réussit |
| CR-3.3 | 20 confirmations concurrentes de la **même** opération : une seule décision, un seul rang |
| CR-3.4 | Réponse perdue à chaque étape (intention, rang, index, tête) : la reprise identique converge, sans doublon |
| CR-3.5 | Tête retardée volontairement : `head()` et `confirm` la rattrapent par parcours |
| CR-3.6 | Tête gelée : `confirm` refuse, `replay()` réussit |
| CR-3.7 | Aucune écriture inconditionnelle, aucun `list()`, aucune suppression (même verrou que `writeDecision`) |

## 7. Point technique tranché en vague 2 (sans sollicitation de la PO)

Selon I1, la **première génération confirmée** de l'opération est terminale. La vague 2 vérifiera que cette règle
s'accorde avec `reserve`/`advance` côté projection, pour une confirmation tardive d'une génération plus ancienne :
le code actuel lève alors « HH1 candidate divergence », ce qui est fail-closed. Si un ajustement est nécessaire, il
portera sur l'adaptateur, jamais sur `Hh1Durability`.

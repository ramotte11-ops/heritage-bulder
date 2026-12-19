# T5-B2 — Vague 2 : implémentation isolée (B2.3, B2.4, B2.5, B2.7)

**Statut :** développement isolé, non branché. **Référence de départ :** `3bf0fd834c9cdeddfc58bccf65b15630640c2ed4`
(vague 1 réceptionnée). **Exécutant unique :** Opus. **Branche :** `claude/fervent-ride-gf6frc` (dérogation de branche
unique acceptée ; un commit et des chemins exclusifs par lot).
**Contrats existants inchangés :** `lib/entitlement/hh1-durability.ts`, `lib/entitlement/hh1-proof.ts`, la fixture T1,
toutes les migrations, `lib/owner/**` (registre Chef 11).

---

## 1. Modules livrés

| Lot | Module | Rôle |
|---|---|---|
| B2.5 | `lib/entitlement/hh1-keys.ts` | Trousseau certifié par la racine : certificats, révocations, coupe de confiance |
| B2.3 | `lib/entitlement/hh1-authority-blobs.ts` | `Hh1Authority` + `Hh1Receipts` sur Blobs, via `writeDecision` |
| B2.4 | `lib/entitlement/hh1-continuity.ts`, `hh1-sinks/blobs-sink.ts` | Détection `ok/behind/gap/divergent`, reconstruction à complétude démontrée, puits S1 |
| B2.7 | `lib/entitlement/hh1-reconcile.ts`, `lib/blobs/deadline-fetch.ts` | Réconciliateur, contrôle planifié incrémental, annulation réseau à l'échéance |
| Tests | `lib/entitlement/hh1-sinks/memory-sink.ts`, `lib/entitlement/testing/hh1-pg-harness.ts` | Puits S2/S3 simulés ; base PostgreSQL jetable locale (verrouillés « tests seulement ») |

## 2. Écarts et précisions par rapport aux spécifications de vague 1

### B2.3 — adaptateur (`docs/hh1-adaptateur-blobs.md`)

1. **État d'opération unique** `op/<op>` = `{generation, parametersDigest, intent}`, créé à l'admission puis mis à
   jour **par CAS (etag)**. Il remplace la clé d'intention « create » de la spécification. L'admission d'une
   génération g+1 et la confirmation de g se sérialisent sur ce CAS : la confirmation périmée perd et reçoit
   « HH1 stale confirmation ». **Le point ouvert du §7 est tranché :** la sémantique est exactement celle de la
   fixture T1 et de `advance_generation` côté base (génération courante ou suivante, jamais en arrière).
2. **Portée d'autorisation** `scope/<authz>` (création seule), comme la fixture : une autorisation ne sert qu'à
   une opération.
3. **Lecture de la tête AVANT l'index `done`** dans le chaînage. Sans cet ordre, une reprise concurrente pouvait
   réclamer un second rang. Un test déterministe le verrouille (mutation M13 détectée).
4. **Auto-réparation de la tête** à la reprise. Une tête restée en retard après une interruption est avancée par
   la reprise suivante.
5. `decision()` se rabat sur l'index `done` quand l'état d'opération n'existe pas, cas d'une chaîne reconstruite.
6. Toute lecture impossible lève `Hh1AuthorityUnresolved` (issue inconnue), jamais une erreur brute.
7. `freeze()` : procédure d'exploitation hors port. Le gel est définitif dans l'époque, et une queue au-delà
   d'une tête gelée rend `head()` illisible (fail-closed).
8. **Coût réel d'une décision : 7 écritures et 23 lectures fortes** (et non 4 écritures). Ce chiffre est
   verrouillé par un test et intégré au modèle de budget (§4, réserve R2).

### B2.4 — continuité (`docs/hh1-continuite.md`)

1. **L'unité copiée est l'enregistrement** `{decision signée, reçu}`, car sans reçu le rejeu échoue
   (« receipt missing »). Une décision présente sans son reçu compte comme un **trou** : c'est une perte, pas une
   falsification.
2. **Exigence 5 : la reconstruction n'est autorisée qu'à complétude démontrée.** Il faut tout ce qui suit,
   faute de quoi elle est refusée **sans aucune écriture** :
   - toutes les sources sont cohérentes (aucun enregistrement invalide, aucune équivoque) ;
   - aucun trou, et **tout rang annoncé** (`maxRank`, tête S1) est présent et vérifié ;
   - chaque **témoin** est couvert exactement (rang **et** digest). Les témoins sont les ancrages Stripe, la
     dernière coupe vérifiée par le contrôle planifié et la coupe de confiance d'une clé compromise ;
   - au moins **un témoin indépendant** existe ;
   - au moins une source **autre que la cible** porte la chaîne complète ;
   - une vérification **après** reconstruction confirme le résultat.
3. Le puits S1 finalise en écrivant l'index `done` de chaque rang puis une **tête gelée**. La réouverture passe
   par une nouvelle époque.
4. **Précondition pour la vague 3, documentée et non encore appliquée :** « copie avant effet ». Une décision
   n'est projetée qu'après sa copie en S2. Au-delà du dernier témoin, c'est ce qui rend S2 complet pour toute
   décision ayant eu un effet.

### B2.5 — clés (`docs/hh1-cles.md`)

1. **Antidatage et compromission (exigence 6).** Une révocation pour **compromission** porte une **coupe de
   confiance** `{rank, digest}` signée par la racine. Toute décision au-delà de la coupe est rejetée, **quelle
   que soit sa date** : on ne se fie plus à `decidedAt`. Le retrait ordinaire reste daté.
2. Une tête est jugée à l'horloge du **vérifieur** (instant du défi), jamais à celle du signataire.
3. Le trousseau est **fail-closed** : une seule pièce invalide fait refuser le trousseau entier. Il refuse aussi
   deux certificats pour une époque, la réutilisation d'une `keyId` et une révocation orpheline.
4. La vérification de signature reste celle de `hh1-proof.verifySigned`, le code existant.

### B2.7 — budgets (`docs/hh1-couts.md`)

1. **Exigence 1 démontrée.** `deadlineFetch` coupe réellement la requête HTTP en vol à l'échéance, ce qu'un
   serveur réel observe comme une fermeture de connexion. Les réessais du SDK n'émettent ensuite plus rien.
   Un témoin sans ce `fetch` montre que la requête reste ouverte.
2. **Réconciliateur.** Rejeu identique uniquement. L'inconnu reste en attente, sans alerte. L'échec déterministe
   donne une alerte, avec un message masqué hors messages HH1. Aucune décision ne démarre si elle ne peut finir
   dans le passage. **Aucune annulation automatique** : c'est une politique produit, prévue pour la vague 3.
3. **Contrôle planifié incrémental.** Il repart de la dernière coupe vérifiée et compare les copies présentes.
   À l'échéance, il rend `inconclusive` avec une coupe partielle, sans passer en mode sûr.

## 3. Exigences complémentaires du GO vague 2

| # | Exigence | Preuve |
|---|---|---|
| 1 | Annulation effective à l'échéance | `deadline-fetch.test.ts` : fermeture observée côté serveur, aucune requête après l'échéance ; témoin négatif |
| 2 | Décision confirmée préservée (remplacement, rejeu concurrent, double attribution) | 20 confirmations concurrentes de la même opération → octets identiques, 1 rang ; rejeux concurrents ; verdict ou génération différents → décision existante ; mutations M2, M3 |
| 3 | Cohérence `reserve` / `advance` / projection | PostgreSQL réel : 12 manches de course g1/g2, état, génération et `proof_digest` de la projection = décision de l'autorité ; scénarios T1 rejoués |
| 4 | Interruptions aux frontières | Balayage exhaustif des 7 écritures × 2 variantes (émulateur et PostgreSQL), reprise convergente, aucune double attribution ; course de reprise (M13) |
| 5 | Reconstruction à complétude démontrée | Refus sur trou, rang annoncé absent, reçu manquant, témoin non couvert ou faux, absence de témoin ; mutations M6, M7, M8 |
| 6 | Antidatage et compromission | Coupe de confiance ; décisions antidatées au-delà rejetées ; continuité `divergent` ; mutation M9 |
| 7 | Verrou anti-branchement maintenu | `no-runtime-import.test.ts` étendu à tous les modules de vague 2 ; violation volontaire détectée |
| 8 | Réserve de relecture indépendante | Maintenue (R1) |

## 4. Réserves

- **R1 — Relecture indépendante.** Elle reste requise avant l'intégration finale. En attendant : auto-revue,
  13 mutations dont 12 détectées. La 13ᵉ (M4) est un mutant équivalent : le parcours de queue n'est qu'une
  optimisation de lecture, car la création conditionnelle à octets déterministes garantit seule I2.
- **R2 — Budget du chemin utilisateur.** Aux latences T5-B1, mesurées entre régions différentes, une décision
  prend environ 8,5 s en p50 et 10,2 s en p99. Le p99 dépasse donc l'échéance de 10 s et produit « confirmation
  en cours » (dégradation prévue, jamais un refus). Trois leviers techniques, pour la vague 3, sans décision PO :
  - placer les fonctions du projet dédié dans la région du store ;
  - utiliser `trustAck` (C2 prouvé) : 6,3 s en p50, 7,8 s en p99 au modèle ;
  - supprimer les lectures redondantes.
  Une mesure réelle est requise lors de B2.6.
- **R3 — Émulateur.** L'atomicité est simulée par sérialisation, la plateforme réelle l'a prouvée en T5-B1.
  PostgreSQL : base jetable locale uniquement ; les migrations n'y sont rejouées que par le harnais de test,
  comme pour la suite existante.
- **R4 — Unicité d'opération dans le contrôle incrémental.** Elle est vérifiée dans la fenêtre seulement. Sur
  l'époque entière, elle relève de `checkContinuity`, et l'index `done` la garantit à l'écriture.
- **R5 — Gel.** Une décision en vol au moment du gel peut créer une queue au-delà de la coupe. Elle est
  détectée (fail-closed), pas empêchée. La procédure d'exploitation doit drainer avant de geler (vague 4).

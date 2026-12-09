# 10-C.2 — Tarification dynamique et sécurisée de l'hommage complet

Chef 10, mission 10-C.2. Statut : développement local, **aucune production**.
Aucun appel Stripe authentifié, aucune migration appliquée hors banc local.
Références et montants des tests : **fictifs**.

Contrat commercial inchangé : 119 € TTC en paiement unique, 10 ans de
publication, 500 photos hors Hero, 6 vidéos, 20 minutes de vidéo. Seul le
**montant** devient modifiable depuis l'administration, sans redéploiement.

---

## 1. Audit : sources du prix avant 10-C.2

| # | Source | Consommateurs | Risque de divergence |
|---|---|---|---|
| S1 | `HERITAGE_CHECKOUT_EXPECTED_AMOUNT` (défaut `11900`, `DEFAULT_EXPECTED_AMOUNT_CENTS`) | `checkout-service.ts` (`priceNonConformities`), lecture admin « tarif actuel » (10-C.1-K) | Changer le prix = redéployer ; montant admin = configuration, pas Stripe |
| S2 | `HERITAGE_CHECKOUT_PRICE_ID` **ou** `HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY` | `checkout-service.ts` (prix Stripe facturé) | Le prix facturé et le montant attendu (S1) sont deux variables indépendantes |
| S3 | `HERITAGE_COMPLETE_OFFER_PRICE_CENTS` (provisoire, 10-B) via `readCompleteOfferPrice` | Encarts familiaux : choix de l'offre, page « hommage complet », aperçu builder | **Troisième** montant, affiché à la famille, sans lien avec S1/S2 |
| S4 | Constantes de pilote (`11_900`, `9_900`) | `app/pilote/**` (dev seulement) | Aucun (jamais en production) |
| S5 | Instantané de commande (`commerce_orders.unit_amount_cents`, `price_version`) | Paiement, webhook, rapprochement, lectures admin | Aucun : historique, jamais réécrit |

Constat : trois montants concurrents (S1, S2, S3) pouvaient diverger
silencieusement — une famille pouvait voir 119 € et se voir proposer un autre
montant, ou l'inverse.

## 2. Cible : une seule source autoritative

```
            ┌─────────────────────────── base (autorité) ───────────────────────────┐
 admin ──▶  │ commerce_price_versions  (1 active max / env, 1 changement en vol max) │
 (Chef 12)  │ commerce_price_transitions (append-only)   admin_audit_events          │
            └───────┬──────────────────────────────┬─────────────────────────────────┘
                    │ read_commerce_family_quote_v1│ begin_checkout_order_v2
                    ▼ (SQL seul, 0 appel Stripe)   ▼ (tarif présenté comparé)
         encarts familiaux                 Checkout ─▶ 1 relecture du pointeur Stripe
                                                       (témoin indépendant)
 Stripe : prix immuables ; le POINTEUR (lookup key configurée) désigne le prix actif.
```

* **Montant** : uniquement dans `commerce_price_versions.amount_cents`
  (entier, centimes EUR TTC, 100 à 1 000 000).
* **Stripe** : un prix par montant (Stripe interdit de modifier `unit_amount`).
  Le prix courant est désigné par la clé de recherche configurée
  `HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY` (« pointeur »), transférée à chaque
  activation (`transfer_lookup_key`).
* **Variables retirées** : S1, l'option « id » de S2 et S3. Leur présence rend
  la configuration incomplète (fermeture par défaut).

Carte des sources après 10-C.2 :

| Consommateur | Source | Appel Stripe |
|---|---|---|
| Encart du choix d'offre (aperçu builder) | `read_commerce_family_quote_v1` | Non |
| Page « hommage complet » | idem | Non |
| Pages retour / annulé (reprise) | idem (`resumePrice` : dernière tentative, sinon tarif applicable) | Non |
| Départ vers le paiement | quote + `begin_checkout_order_v2` (présenté vs applicable) | 1 lecture du pointeur |
| Session Checkout | Prix de la version active (`price_id`) | Création de session (existant) |
| Commande | Instantané `price_version = pv:<uuid>` + montant, garde SQL à l'insertion | Non |
| Vue admin « tarif actuel » (10-C.1-K) | `read_commerce_active_price_v1` (`source: price_registry`) | Non |
| Gestion du tarif (Chef 12) | `lib/admin/price-access.ts` | Seulement pour vérifier / activer / inspecter |

## 3. Registre (migration `20261213090000_chef10_c2_price_registry.sql`)

Migration **additive** : 2 tables, 1 déclencheur sur `commerce_orders`,
14 fonctions publiques (service_role seul), 5 auxiliaires internes. Aucune
fonction existante modifiée.

* `commerce_price_versions` — une ligne par version : montant, devise,
  TTC, source (`create` | `reuse` | `adopt`), références Stripe, clé de
  version `pv:<uuid>`, clé de recherche propre `heritage_pv_<32hex>`, clé
  d'idempotence `heritage-price:<uuid>`, version précédente, auteurs et dates.
  Identité et montant **immuables** (déclencheur) ; jamais supprimée.
* Index uniques partiels : **une** version `active` par
  (environnement, offre, devise) ; **un** changement en vol.
* `commerce_price_transitions` — append-only (ni UPDATE ni DELETE).
* `admin_audit_events` — une ligne par décision administrative, même
  transaction (`commerce.price.*`).
* Déclencheur `commerce_orders_price_registry` — dès qu'une version a été
  activée dans un environnement, toute **nouvelle** commande doit porter
  exactement la version active (version, prix, produit, montant, TVA), quel
  que soit le chemin (y compris `begin_checkout_order_v1` appelée directement).

Contrats SQL (service_role) : `read_commerce_active_price_v1`,
`read_commerce_family_quote_v1`, `read_commerce_price_change_v1`,
`list_commerce_price_versions_v1`, `read_commerce_price_admin_v1`,
`prepare_commerce_price_change_v1`, `begin_commerce_price_provider_request_v1`,
`record_commerce_price_provider_failure_v1`,
`record_commerce_price_observation_v1`, `begin_commerce_price_activation_v1`,
`complete_commerce_price_activation_v1`, `cancel_commerce_price_activation_v1`,
`abandon_commerce_price_change_v1`, `begin_checkout_order_v2`.

## 4. États et transitions

```
prepared ──(create)──▶ provider_pending ──▶ provider_unknown ──(rejeu même clé)──┐
   │  (reuse/adopt)          │      ▲                 │                        │
   │                          │      └────────────────┘ (fenêtre close : clé de version)
   ▼                          ▼
 verified ◀───────────── observation conforme             failed (preuve d'échec ou non-conformité)
   │  confirmation exacte + vérif < 15 min + tarif remplacé inchangé
   ▼
 activating ──(pointeur transféré ET relu = nouveau prix)──▶ active ──▶ retired (au suivant)
   │
   └──(annulation : pointeur restauré ET relu)──▶ verified
 prepared/provider_*/verified ──▶ abandoned
```

| État | Sens | Prochaine étape (`nextStep`) |
|---|---|---|
| `prepared` | Inscrit, rien chez Stripe | `create_at_provider` / `verify_at_provider` |
| `provider_pending` | Requête Stripe inscrite AVANT l'appel | `confirm_provider_result` |
| `provider_unknown` | Réponse perdue : **jamais** un échec | `confirm_provider_result` (rejeu même clé) ou `reconcile_provider` (fenêtre close) |
| `verified` | Prix relu conforme, empreinte disponible | `confirm_activation` ou `verify_again` (> 15 min) |
| `activating` | Confirmation inscrite, pointeur en cours | `resume_activation` |
| `active` | Tarif des nouvelles commandes | — |
| `retired` | Ancien tarif, lisible, réutilisable (`reuse`) | — |
| `failed` / `abandoned` | Clos, conservé dans l'historique | — |

Transitions interdites par déclencheur (ex. `retired → active`,
`prepared → active`), y compris par écriture directe.

## 5. Contrats Stripe (fournisseur simulé uniquement dans cette mission)

| Étape | Appel | Garantie |
|---|---|---|
| Création | `prices.create` (produit, `eur`, `unit_amount`, `tax_behavior=inclusive`, `lookup_key=heritage_pv_…`, métadonnée `heritage_price_version`) avec `Idempotency-Key: heritage-price:<uuid>` | Requête durable avant l'appel ; rejeu sous 20 h (Stripe conserve ≥ 24 h) |
| Réponse perdue | — | `provider_unknown`, rejeu avec la **même** clé |
| Fenêtre close | `prices.list(lookup_keys=[heritage_pv_…])` actifs et archivés | 0 → `failed` (preuve d'absence) ; 1 → observation ; > 1 → reste inconnu |
| Vérification | `prices.retrieve` (produit développé) | La base décide de la conformité (11 critères, codes stables) |
| Activation | `prices.update(price, lookup_key=<pointeur>, transfer_lookup_key=true)` puis `prices.list(lookup_keys=[pointeur])` | Activation inscrite seulement si le pointeur relu désigne le nouveau prix |
| Paiement | `prices.list(lookup_keys=[pointeur])` au départ vers Checkout | Comparé à la version active ; divergence → indisponible |

Droit nécessaire sur la clé restreinte : **Prices : écriture** (en plus des
droits 10-C.1). À vérifier en mode test réel (réserve R1).

## 6. Changement sécurisé (§7)

lecture (`readActivePrice`) → préparation (`preparePriceChange`, idempotente
par `requestId`) → vérification Stripe (incluse, ou `verifyPriceChange`) →
lecture de l'empreinte (`readPriceChange`) → **confirmation explicite**
(`confirmPriceActivation` avec l'empreinte exacte) → activation (pointeur,
relecture) → relecture (`readPriceChange`) → historique (`listPriceVersions`).

Aucun verrou SQL n'est tenu pendant un appel réseau : chaque contrat SQL est
sa propre transaction, les appels Stripe ont lieu **entre** deux contrats, et
chaque état intermédiaire est durable et reprenable.

## 7. Commandes historiques (§8)

* Une commande garde son instantané (`price_version`, montant) ; aucune
  fonction 10-C.2 ne lit ni ne réécrit une commande existante.
* Une session Checkout ouverte reste payable à son montant : le webhook et le
  rapprochement (10-C.1) comparent au **snapshot de la commande**, pas au
  tarif actif. Un paiement tardif à 119 € après passage à 129 € est accordé.
* Une session engagée et réutilisable est rendue à la famille avec son propre
  montant (`source: order`), jamais au nouveau tarif.

## 8. Affichages familiaux et changement pendant la consultation (§9, §10)

* Les encarts existants reçoivent `{version, amountMinor}` du serveur ; aucun
  changement graphique (même composant, même mise en page).
* Le navigateur **présente** ce qu'il a affiché ; il n'impose jamais le
  montant. L'action serveur valide strictement la forme ; toute valeur
  malformée vaut « rien vu ».
* Si le tarif a changé entre l'affichage et le clic : **aucune commande**,
  `price_changed` avec le nouveau montant, message
  `commerce.priceChanged` (« Le tarif est désormais de {price}… »), et un
  second clic explicite est requis.

## 9. Retour à un ancien prix (§11)

Revenir à 119 € après 129 € est une **nouvelle** version (`source: reuse`)
qui reprend le prix Stripe de la version passée après revérification. La
version d'origine reste `retired`, intacte ; l'historique montre trois
décisions distinctes.

## 10. Sécurité (§12)

* Capacité **`commerce.price.manage`** (dans `app_metadata.heritage_capabilities`),
  distincte de la lecture commerce.
* Socle commun `verifyAdminCapability` : trafic autorisé, session, AAL2,
  utilisateur relu en ligne, administrateur HERITAGE, facteur vérifié,
  barrière de restauration du Chef 11 (`recovery_locked`).
* Toute mutation exige un **second facteur récent** (claim `amr` signé,
  ≤ 600 s) et une **réautorisation** avant chaque effet — voir §10 bis
  (10-C.2-R1).
* Un compte désactivé (`banned_until` futur ou illisible) est refusé
  (10-C.2-R1).
* CSRF : les futures actions serveur du Chef 12 bénéficient du contrôle
  `Origin` natif de Next.js ; aucune route GET ne mute.
* Refus par défaut : interrupteur `HERITAGE_COMMERCE_PRICING=enabled`
  indépendant de `HERITAGE_CHECKOUT`.
* Séparation test/live stricte : chaque contrat exige l'environnement de la
  base ; `livemode` est vérifié sur chaque prix observé.

## 10 bis. Frontières d'effet et réautorisation (10-C.2-R1)

Constat du Chef 12 (STOP) confirmé : le moteur enchaînait plusieurs effets
après un seul contrôle. Correction dans `lib/commerce/pricing/price-manager.ts`.

* **Effet** = écriture du registre (`prepare`, `beginProviderRequest`,
  `recordProviderFailure`, `recordObservation`, `beginActivation`,
  `completeActivation`, `cancelActivation`, `abandon`) ou appel Stripe
  (`createPrice`, `designatePrice` ; lectures `retrievePrice` /
  `findPricesByLookupKey` qui conditionnent une écriture). Les lectures du
  registre (`readChange`, `readActive`, `listVersions`) sont des lectures
  métier ordinaires, couvertes par le contrôle d'entrée.
* `withBoundary` : chaque effet est précédé de `boundary.before(mutates)`, qui
  appelle `reauthorize()` **immédiatement** (aucun `await` entre le contrôle
  et l'effet). Un refus lève `ReauthorizationLost` : plus aucun effet. Résultat
  `denied` si aucune écriture n'a été engagée dans l'appel, sinon `pending` /
  `reauthorization_required` avec le dernier état connu.
* `reauthorize` (côté `lib/admin/price-access.ts`) rejoue
  `verifyAdminCapability` en entier (getUser en ligne, aucune mise en cache),
  puis exige la même personne, la même session et un second facteur récent.
  `service_role` n'est jamais une autorisation métier ; la Server Action n'est
  pas la barrière.
* **Effets externes déjà tentés (catégorie B)** : aucune nouvelle exception
  n'a été nécessaire. Les intentions durables existantes suffisent :
  `provider_pending` (clé d'idempotence `heritage-price:<uuid>`, rejeu 20 h),
  puis recherche par clé de version `heritage_pv_<hex>` ; `activating` avec
  le Checkout fermé tant que le pointeur relu n'est pas inscrit. Toute
  reprise est une nouvelle action administrative autorisée (catégorie D).
  Aucune observation « technique » sans autorisation (catégorie C) n'existe.
* Aucune migration. Aucun verrou SQL tenu pendant un appel réseau.
* **Limite** : un effet déjà envoyé quand l'autorisation tombe va à son terme ;
  l'arrêt a lieu à la frontière suivante. Aucune atomicité Auth / PostgreSQL /
  Stripe n'est promise.
* Preuves : `price-manager.reauthorization.test.ts` (révocation après chaque
  k-ième effet, pour chaque parcours, avec reprise),
  `price-access.test.ts` (de bout en bout via les contrats, Auth simulée),
  `scripts/db/commerce-e2e/run-c2-r1.ts` (registre SQL réel).

## 10 ter. Frontières de TRANSPORT et réautorisation par requête HTTP (10-C.2-R2)

Constat du Chef 12 / Codex (STOP) confirmé : `findPricesByLookupKey` émet
**deux** requêtes HTTP (prix actifs, puis archivés) après un seul contrôle du
moteur. La classe de défauts est plus large qu'une méthode : tout appel SDK
qui peut émettre plusieurs requêtes.

**Audit du SDK épinglé (`stripe` 23.2.0, comportement effectif, pas
seulement les types)** :

| Méthode de l'adaptateur (gestion du tarif) | Requêtes HTTP réellement émises |
|---|---|
| `retrievePrice({ priceId })` | 1 × `GET /v1/prices/:id` |
| `retrievePrice({ lookupKey })` | 1 × `GET /v1/prices?lookup_keys[]&active=true&limit=2` |
| `createPrice` | 1 × `POST /v1/prices` (clé `heritage-price:<uuid>`) **+ 1 renvoi automatique** si la connexion est fermée (`ECONNRESET`, `EPIPE`) |
| `findPricesByLookupKey` | 2 × `GET /v1/prices` (`active=true`, puis `active=false`), `limit=10` |
| `designatePrice` | 1 × `POST /v1/prices/:id` **+ 1 renvoi automatique** sur connexion fermée |

* `maxNetworkRetries: 0` ne supprime pas tout renvoi : `RequestSender._shouldRetry`
  renvoie **une fois** une requête dont la connexion a été fermée
  (`HttpClient.CONNECTION_CLOSED_ERROR_CODES`), même avec 0 relance
  configurée ; la requête peut déjà avoir été traitée. Le renvoi repasse par
  `httpClient.makeRequest`. Les autres relances (409, 5xx,
  `stripe-should-retry`) n'ont pas lieu avec 0. Le SDK ajoute une clé
  d'idempotence à tout POST qui n'en a pas ; `createPrice` fournit la sienne.
* Pagination automatique : jamais utilisée par l'adaptateur (`list()` = une
  requête). `has_more` était ignoré par `findPricesByLookupKey`.
* Télémétrie désactivée ; `getClientUserAgent` est local (aucune requête).

**Correction** (`lib/commerce/stripe/transport-authorization.ts`) :

* `AuthorizedHttpClient` enveloppe le client HTTP du SDK. Dans une **portée
  d'autorisation** (`AsyncLocalStorage`), **chaque** `makeRequest` (renvoi
  automatique compris) appelle d'abord le contrôle de la portée, en ligne,
  sans décision réutilisable ; un refus marque la portée refusée et lève
  `TransportAuthorizationRefused` : aucune requête n'est émise, ni celle-ci
  ni les suivantes de la portée.
* Mode `required` (runtime de gestion du tarif, `lib/commerce/pricing/runtime.ts`) :
  toute émission **hors portée** est refusée (fermé par défaut). Mode
  `when_scoped` (défaut, toutes les autres instances : Checkout, webhooks,
  rapprochement) : hors portée, comportement inchangé. Aucune session
  administrative n'est imposée aux autorités autonomes.
* Moteur : `boundary.external(mutates, call)` fait le contrôle de frontière
  R1 puis exécute l'appel fournisseur dans une portée liée au **même**
  `reauthorize`. Portée refusée → `ReauthorizationLost` (doctrine R1 :
  `denied` ou `pending` / `reauthorization_required`).
* `inspect(reauthorize)` : l'inspection administrative du pointeur est lue
  dans une portée (autorisation de lecture : même personne, même session,
  sans second facteur récent).
* **Recherche incomplète** : une page tronquée (`has_more`) lève
  `PaymentProviderError("ambiguous", "lookup_incomplete")` ; une seconde
  lecture en échec est une erreur. Le moteur rend `pending` /
  `provider_unreachable` sans aucune écriture : jamais de conclusion
  d'absence, jamais de nouveau prix, l'intention durable reste reprenable.
* Idempotence intacte : le renvoi automatique du SDK, s'il est autorisé,
  porte la **même** clé ; refusé, l'état reste `provider_pending` et la
  reprise rejoue la même clé (un seul prix).
* Aucune migration, aucune dépendance, aucun changement de signature des
  contrats `lib/admin/price-access.ts`.
* Preuves : `frontiere-transport.codex.test.ts` (test Codex, copie
  octet pour octet), `price-manager.transport.test.ts` (vrai adaptateur, vrai
  SDK, transport `fetch` simulé : chaque requête précédée de son contrôle ;
  révocation après le k-ième effet HTTP ou SQL pour chaque parcours, avec
  reprise ; renvoi automatique ; recherches incomplètes ; autorités),
  `price-access.test.ts` (de bout en bout, six causes de révocation pendant la
  première lecture), `scripts/db/commerce-e2e/run-c2-r2.ts` (registre SQL réel).

## 11. Reprise et états à rapprocher (§13)

| Situation | État visible | Action |
|---|---|---|
| Réponse de création perdue | `provider_unknown` | `verifyPriceChange` (rejeu même clé) |
| Fenêtre d'idempotence close | `provider_unknown` / `reconcile_provider` | `verifyPriceChange` (recherche par clé de version) |
| Coupure après confirmation | `activating` | `resumePriceActivation` (idempotent) ou `cancelPriceActivation` |
| Autorisation perdue entre deux effets (10-C.2-R1) | État atteint au dernier effet autorisé (`prepared`, `provider_pending`, `activating`…) ; résultat `pending` / `reauthorization_required` | Action de `nextStep` par un administrateur réautorisé |
| Pointeur transféré, base non mise à jour | `activating` ; Checkout indisponible (`price_mismatch`) | `resumePriceActivation` |
| Restauration de base antérieure à une activation | Pointeur ≠ version active : Checkout indisponible, `inspectPricePointer` = `divergent` | Nouvelle décision : `prepareAdoptCurrent` ou réactivation |
| Prix Stripe archivé / modifié hors HERITAGE | Checkout indisponible ; vérification en échec | Nouveau changement |

## 12. Performance (§14)

Les affichages lisent la base (une fonction SQL, index partiel) : **aucun**
appel Stripe. Seul le départ vers le paiement relit le pointeur (un appel,
déjà présent auparavant).

## 13. Hors périmètre (§16)

Codes promo, abonnements, prix par pays ou par devise, TVA variable, remises,
planification d'un changement de tarif, interface d'administration (Chef 12).

## 14. Réserves

* **R1** — Clé restreinte : le droit « Prices : écriture » est requis ; non
  vérifié en mode test réel (STOP appel Stripe authentifié).
* **R2** — Comportement de Checkout avec un prix archivé non documenté : la
  mission ne désactive jamais un prix ancien (une session ouverte doit
  rester payable).
* **R3** — `begin_checkout_order_v1` reste exécutable par service_role ; le
  déclencheur la contraint à la version active.
* **R4** — Forme réelle du claim `amr` horodaté après revérification MFA chez
  Supabase à qualifier (rafraîchissement de session après `verify`).
* **R5** — Libellé de la page admin 12-B.2 « Montant attendu dans la
  configuration de paiement » inchangé (hors périmètre : pas d'UI admin) ;
  sa source est désormais le registre.
* **R6** — Annulation d'une activation d'amorçage (aucune version précédente) :
  le pointeur ne peut pas être restauré par HERITAGE ; à traiter à la main.
* **R7** — `requestId` venant d'un formulaire n'est qu'une clé d'idempotence,
  jamais une autorisation.
* **R8** — Checkout désactivé : aucun prix n'est affiché (la variable
  provisoire S3 est retirée).
* **R9** — Avant toute ouverture : amorçage du registre par adoption
  (`prepareAdoptCurrent` puis confirmation) dans chaque environnement.
* **R1-a (10-C.2-R1)** — Révocation pendant un effet déjà envoyé : l'effet
  aboutit, l'opération s'arrête à la frontière suivante (pas d'annulation
  d'une requête réseau en vol).
* **R1-b (10-C.2-R1)** — Session : l'identifiant de session du claim JWT est
  comparé d'un effet à l'autre ; un rafraîchissement de jeton qui
  conserverait la session passe, un changement de session arrête l'opération.
* **R1-c (10-C.2-R1)** — Désactivation de compte lue via `banned_until`
  de `getUser` ; la forme exacte renvoyée par Supabase Auth en environnement
  réel reste à qualifier.
* **R2-a (10-C.2-R2)** — Une requête HTTP déjà émise quand l'autorisation
  tombe va à son terme ; l'arrêt a lieu avant la requête suivante (renvoi
  automatique du SDK compris). Aucune atomicité Auth / PostgreSQL / Stripe.
* **R2-b (10-C.2-R2)** — Le contrôle repose sur `AsyncLocalStorage` (runtime
  Node.js des Server Actions). Le client `required` refuse tout appel hors
  portée : un futur appel fournisseur ajouté au moteur sans
  `boundary.external` échoue fermé (aucune émission), il ne passe pas en
  silence.
* **R2-c (10-C.2-R2)** — Coût : avant la première requête d'un appel, deux
  contrôles en ligne (frontière du moteur + transport) ; un `getUser` de plus
  par appel fournisseur.
* **R2-d (10-C.2-R2)** — Comportement du SDK qualifié sur la version épinglée
  23.2.0 uniquement ; toute montée de version doit rejouer
  `price-manager.transport.test.ts`. Si `maxNetworkRetries` devenait > 0, un
  refus d'autorisation serait levé à chaque tentative, sans émission.
* **R2-e (10-C.2-R2)** — Non qualifiable ici : comportement d'un vrai serveur
  Stripe sur connexion fermée après traitement (simulé) — STOP appel Stripe
  authentifié.

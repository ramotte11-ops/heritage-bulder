# Commerce Stripe — configuration (10-C.1-B)

**Aucune valeur ici ni dans le dépôt.** Les valeurs se posent dans l'environnement Netlify, sur GO PO, par mécanisme.

Chaque mécanisme est **fermé par défaut**. Il ne s'ouvre que si deux conditions sont réunies :
- son interrupteur vaut exactement `enabled` ;
- sa configuration est complète et valide.

Tant que ce n'est pas le cas :
- aucun client Stripe n'est construit ;
- aucun appel fournisseur n'a lieu ;
- la route `/api/stripe/webhook` répond 503 sans lire le corps.

Une configuration demandée mais invalide est journalisée **par noms de variables seulement**, une fois par instance (`commerce_config_incomplete`).

## Variables

| Variable | Mécanismes | Forme attendue |
|---|---|---|
| `HERITAGE_COMMERCE_ENVIRONMENT` | tous | `test` ou `live`, égal à `commerce_settings.environment` de la base |
| `STRIPE_RESTRICTED_KEY` | tous | `rk_test_…` / `rk_live_…`, même mode que l'environnement |
| `STRIPE_WEBHOOK_SECRET` | webhook | `whsec_…` du point de terminaison `/api/stripe/webhook` |
| `STRIPE_WEBHOOK_SECRET_PREVIOUS` | webhook | Facultatif, seulement pendant une rotation ; différent du courant |
| `HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY` | création, tarification | **Pointeur** Stripe (10-C.2) : clé de recherche transférée au prix actif à chaque activation ; `^[A-Za-z0-9_.:-]{1,200}$`, jamais `heritage_pv_…` |
| `HERITAGE_CHECKOUT_PRODUCT_ID` | création, tarification | `prod_…` attendu pour le tarif |
| `HERITAGE_COMMERCE_PRICING` | tarification | `enabled` pour ouvrir les contrats de gestion du tarif (10-C.2), indépendant de `HERITAGE_CHECKOUT` |
| `NEXT_PUBLIC_SITE_URL` | création | Origine https (http seulement sur localhost). Adresse de retour de secours : la famille revient à l'adresse d'où elle est partie |
| `HERITAGE_CHECKOUT` | création | `enabled` pour ouvrir |
| `HERITAGE_STRIPE_WEBHOOK` | webhook | `enabled` pour ouvrir |
| `HERITAGE_COMMERCE_RECONCILE` | rapprochement | `enabled` pour ouvrir (fonction planifiée, test ou live, déploiement de production publié) |
| `HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS` | rapprochement | Facultatif (10-C.1-B-R1, R2) : durée d'une exécution en secondes entières, de 5 à 25, ramenée à 11 au plus (Netlify coupe à 15 s) ; défaut 11 |
| `HERITAGE_COMMERCE_ABSENCE_PROOF` | rapprochement | Facultatif (R3), **à laisser vide**. `trusted` permet à un inventaire complet et cohérent de libérer une commande **live** incertaine. Sur GO PO seulement, une fois H-INV levée par la recette réelle |

**10-C.2 — variables retirées.** `HERITAGE_CHECKOUT_PRICE_ID`, `HERITAGE_CHECKOUT_EXPECTED_AMOUNT` et `HERITAGE_COMPLETE_OFFER_PRICE_CENTS` n'existent plus : le montant vit dans le registre tarifaire versionné (`commerce_price_versions`). Si l'une d'elles est encore définie, la configuration est déclarée incomplète et le commerce reste fermé. Voir `docs/commerce-tarification-10c2.md`.

La base a sa propre garde : `commerce_settings` ne peut ni être supprimée ni revenir de `live` à `test`. Un environnement différent entre l'application et la base est refusé (HC403).

## Clé restreinte — droits nécessaires (à vérifier en mode test réel, H-KEY)

| Ressource | Droit |
|---|---|
| Checkout Sessions | écriture (création, expiration) et lecture |
| Prices, Products | lecture |
| PaymentIntents, Charges | lecture |
| Refunds | **lecture seule** |
| Disputes | **lecture seule** |
| Balance transactions | lecture (mouvements des contestations) |

Tout autre droit est à refuser.

## Point de terminaison Stripe

- URL : `https://<site>/api/stripe/webhook`.
- Version d'API du point de terminaison : `2026-11-18.endive` (H-EVT).
- Événements : liste de `commerce-stripe-architecture.md` (§ B3). Aucun autre n'est nécessaire, et les autres sont ignorés.
- Rotation : Stripe garde l'ancien secret jusqu'à 7 jours. Pendant ce délai :
  - mettre le nouveau secret dans `STRIPE_WEBHOOK_SECRET` ;
  - mettre l'ancien dans `STRIPE_WEBHOOK_SECRET_PREVIOUS` ;
  - retirer l'ancien à la fin du délai.
- Un secret par environnement : le point de terminaison de test et celui de production sont distincts.

## Exploitation

- Tâche de rapprochement 10-C : `netlify/functions/commerce-reconcile.mts` appelle `scheduledCommerceReconcile()` toutes les cinq minutes (UTC), sur un déploiement publié de contexte production et seulement si `HERITAGE_COMMERCE_ENVIRONMENT` vaut `test` ou `live`. Le runtime exige aussi son interrupteur et sa configuration existants. La recette distante nécessite un environnement de test isolé et un GO de publication. Les previews restent fermées ; l’ouverture en live relève d’un GO PO distinct.
- Durée (R2) : le [contrat Netlify des fonctions planifiées](https://docs.netlify.com/build/functions/scheduled-functions/) confirme le 18 décembre 2026 la limite non configurable de **30 s**. Le budget par défaut (20 s, dont 4 s de réserve finale) conserve 10 s de marge.
- Restauration (10-C.1-I) : pendant une restauration du Chef 11 non libérée, la tâche de rapprochement ne fait rien (`recovery_locked`) et le webhook répond 503 (`proxy.ts`). Les sessions et les événements restent chez Stripe et sont repris après la libération.
- Journaux : codes courts uniquement (`commerce_reconcile`, `commerce_inventory`, `commerce_config_incomplete`). Jamais de secret, d'adresse, de corps d'événement ni de donnée de paiement.

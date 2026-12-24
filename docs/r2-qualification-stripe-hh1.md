# R-1 / R-2 — Correctifs et qualification croisée Stripe TEST / clés (Chef 10, 24 décembre 2026)

Réserves d'origine : `docs/s2-journal-premium.md` §7.6. Rien de ce document n'a été exécuté à distance.

## 1. Correctifs (code seulement, aucune migration)

**R-1 — clé d'un droit qui n'en a pas.** Le chemin admin journalisé accepte désormais le remplacement quand
l'empreinte actuelle est nulle (clé jamais posée, ou invalidée), comme `admin_mutate_activation_key`. Une
invalidation sans clé reste refusée sans écriture. La même règle fautive existait dans la reprise après
restauration (`recovery.ts`) : une clé posée puis perdue par une restauration n'aurait pas été restituée, et sa
consommation non plus. Corrigé. Le contournement par empreinte provisoire (S2 §7.5) n'est plus nécessaire une
fois le correctif publié.

**R-2 — retour de paiement hors journal.** Le parcours famille (`lib/commerce/family/runtime.ts`) appliquait une
attribution Stripe au retour du navigateur sans l'inscrire au journal ; seuls le webhook et le rapprochement
l'inscrivaient. Il passe désormais par la même preuve. Sans effet jusqu'ici : le paiement est fermé. Limite
conservée : si le journal est indisponible au moment du retour, la page peut déjà montrer l'hommage Premium ; le
webhook répond alors 500, Stripe le renvoie, et le balayage de routine rattrape l'entrée.

## 2. Preuves locales (base jetable, 92 migrations, chemin journalisé complet)

`scripts/db/premium-journal-integration.sh` :

| Cas | Résultat |
| --- | --- |
| Droit sans clé : clé posée, auditée (`had_activation_key: false`), consommée | une consommation |
| Restauration vers le droit sans clé | clé et consommation restituées, date identique à la microseconde |
| Paiement, puis notification rejouée | une attribution, une entrée de journal |
| Paiement, puis clé sur le même hommage | clé refusée, toujours disponible, utilisable sur un autre hommage |
| Clé, puis paiement tardif | `refused_duplicate`, incident `duplicate_payment`, date Premium inchangée |
| Paiement, puis clé **gérée HH1** | clé retenue (`held`), aucune seconde attribution |
| Courses simultanées clé / paiement (banc S2-B) | une attribution par hommage |

`supabase/verifications/chef10_r2_qualification_croisee.sql` (lecture seule) compare les circuits entre eux. Les
contrôles A1 et A6 ont été vus en ECHEC sur une double attribution fabriquée ; A2 à A5 et A7 à A10 n'ont été vus
qu'en OK.

## 3. Ce que la recette réelle peut et ne peut pas prouver

- **Peut** : paiement Stripe TEST réel croisé avec une clé **historique** (celles que produit l'administration).
- **Ne peut pas** : croisement avec une clé **gérée HH1**. La porte HH1 est fermée et aucune émission de droit géré
  n'est raccordée au site (réserve T5-B, `docs/chef14-t2-conversion-premium.md` §7). Ce cas reste prouvé en base
  jetable seulement ; il devra être rejoué en réel avant d'ouvrir les cartes cadeaux.

## 4. Décisions PO avant la session

| # | Décision | Recommandation |
| --- | --- | --- |
| D1 | Fusionner la branche et publier. La production est à `c4225a4` ; la publication emporte aussi UX-F | Oui, si UX-F est accepté |
| D2 | Ouvrir le mode **TEST** sur `app.herelys.com` pendant la session. `docs/commerce-stripe-configuration.md` prévoyait un environnement isolé | Oui, fenêtre courte : aucun client, aucun coût. **Risque** : pendant la fenêtre, tout visiteur disposant d'un compte peut obtenir un Premium avec la carte de test |
| D3 | Écritures SQL sur B : un droit de recette, et la ligne `commerce_settings` en `test` | Oui. Cette ligne ne se supprime pas ; elle ne peut ensuite évoluer que vers `live` |

Sans D2, seules les étapes 1 et 2 sont faisables : elles suffisent à lever R-1.

## 5. Déroulé mutualisé (une session, deux publications)

**Avant la session**, compte Stripe en mode test, sans frais :

- un produit et un prix en EUR, TTC, portant une clé de recherche (ce sera le pointeur) ;
- une clé restreinte `rk_test_…` avec les droits de `docs/commerce-stripe-configuration.md`, plus **Prices en
  écriture** (l'activation du tarif transfère la clé de recherche) ;
- un point de terminaison `https://app.herelys.com/api/stripe/webhook`, version d'API et événements de
  `docs/commerce-stripe-architecture.md` (B3).

Aucune de ces valeurs ne passe par la conversation : saisie directe dans Netlify.

| # | Opération | Attendu |
| --- | --- | --- |
| 1 | SQL Editor B : `chef10_r2_qualification_croisee.sql`, puis (d) | Bloc A : 10 OK. Bloc B : état des portes. (d) : au moins 1, sinon l'étape 4 est impossible. Un ECHEC : arrêt |
| 2 | Publication n° 1 (avec les variables de l'étape 3 si D2 est accordée). Créer le droit de recette (a), puis Administration → « ID de droit » → « Remplacer la clé », **sans empreinte provisoire** | Clé affichée : **R-1 levée en réel** |
| 3 | Si D2 et D3 : exécuter (b), puis variables Netlify, Production seulement (c) | Webhook : 401 sans signature, et non plus 503 |
| 4 | Administration → Ventes → Tarification : adopter le prix Stripe, confirmer | Un tarif actif |
| 5 | Compte famille de test, deux hommages gratuits **A** et **B**. Payer A avec `4242 4242 4242 4242` | A Premium |
| 6 | Stripe → événement `checkout.session.completed` → « Renvoyer » | 200, rien de nouveau |
| 7 | Saisir la clé de l'étape 2 sur A | Refus, clé toujours disponible |
| 8 | Ouvrir la page de paiement de B **sans payer**. Dans un autre onglet, convertir B avec la clé | B Premium par la clé |
| 9 | Payer dans l'onglet resté ouvert | Commande `refused_duplicate`, incident `duplicate_payment` ; date Premium de B inchangée |
| 10 | Relancer la requête de l'étape 1 | Bloc A : 10 OK. A : une attribution `direct_payment`. B : une attribution `activation_key` |
| 11 | Netlify → Blobs → `heritage-premium-journal-v1` | `key/<droit>` en `consumed` ; **une** entrée `grant/direct_payment/…`, celle de A ; dates identiques à l'étape 10 |
| 12 | **Fermer** : retirer `HERITAGE_CHECKOUT`, `HERITAGE_STRIPE_WEBHOOK` et `HERITAGE_COMMERCE_PRICING`, publication n° 2 ; désactiver le point de terminaison Stripe | Webhook : 503 |

`HERITAGE_COMMERCE_RECONCILE` reste éteint : le rapprochement expirerait la session de l'étape 8 avant l'étape 9.
L'incident de l'étape 9 est attendu. L'administration l'affiche mais ne permet pas encore de le clore : il restera
ouvert et ne bloque que de nouveaux achats sur B.

**Arrêt immédiat** (puis étape 12) : un ECHEC au bloc A, deux attributions sur un hommage, une date Premium
modifiée, ou une session `cs_live_…`.

(a) Droit de recette :

```sql
insert into public.entitlements (source, external_order_id, offer_id, access_level)
values ('direct', 'recette-r1-r2', 'intemporel', 'complet')
returning id, status, access_level;
```

(b) Environnement commerce de la base :

```sql
insert into public.commerce_settings (environment) values ('test') returning environment;
```

(c) `HERITAGE_COMMERCE_ENVIRONMENT=test`, `STRIPE_RESTRICTED_KEY`, `STRIPE_WEBHOOK_SECRET`,
`HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY`, `HERITAGE_CHECKOUT_PRODUCT_ID`, `NEXT_PUBLIC_SITE_URL=https://app.herelys.com`
(si absente), puis `HERITAGE_CHECKOUT`, `HERITAGE_STRIPE_WEBHOOK` et `HERITAGE_COMMERCE_PRICING` à `enabled`.

(d) Comptes habilités à gérer le tarif (lecture seule ; non exécuté en base jetable, qui n'a pas ce schéma) :

```sql
select count(*) from auth.users
 where jsonb_exists(raw_app_meta_data -> 'heritage_capabilities', 'commerce.price.manage');
```

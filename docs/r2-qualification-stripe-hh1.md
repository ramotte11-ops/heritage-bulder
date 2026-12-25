# R-1 / R-2 — Correctifs et qualification croisée Stripe TEST / clés (Chef 10, 24 décembre 2026)

Réserves d'origine : `docs/s2-journal-premium.md` §7.6. Rien de ce document n'a été exécuté à distance.

**Actualisé le 25 décembre 2026** : les cadeaux administratifs émettent désormais de vraies clés gérées HH1
(`docs/administration-v1.md`). La recette du §6 se tient après la mise en service commune, sur une base à 97 versions
(finalisation S2 comprise), au code définitif de `main`.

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

## 2. Preuves locales (base jetable, 97 migrations, chemin journalisé complet)

`scripts/db/premium-journal-integration.sh` :

| Cas | Résultat |
| --- | --- |
| Droit sans clé : clé posée, auditée (`had_activation_key: false`), consommée | une consommation |
| Restauration vers le droit sans clé | clé et consommation restituées, date identique à la microseconde |
| Paiement, puis notification rejouée | une attribution, une entrée de journal |
| Paiement, puis clé sur le même hommage | clé refusée, toujours disponible, utilisable sur un autre hommage |
| Clé, puis paiement tardif | `refused_duplicate`, incident `duplicate_payment`, date Premium inchangée |
| Paiement, puis clé **gérée HH1** | clé retenue (`held`), aucune seconde attribution |
| Journal indisponible au retour du paiement | non tenu pour prouvé ; rattrapé par le seul balayage, à la date d'origine, puis restituable après restauration |
| Paiement, clé HH1 retenue, puis restauration de la base | paiement et date d'origine rétablis, clé de nouveau retenue ; de même pour une activation interrompue |
| Incident de restauration inventé, clos ou périmé | refus `HH423`, rien d'écrit |
| Courses simultanées clé / paiement (banc S2-B) | une attribution par hommage |

`supabase/verifications/chef10_r2_qualification_croisee.sql` (lecture seule) compare les circuits entre eux. Les
contrôles A1 et A6 ont été vus en ECHEC sur une double attribution fabriquée ; A2 à A5 et A7 à A10 n'ont été vus
qu'en OK.

## 3. Deux qualifications distinctes

| | Clés **historiques** | Clés **gérées HH1** (cadeaux ; plus tard cartes vendues) |
| --- | --- | --- |
| Origine | Administration (Support) | Cadeaux administratifs : émission ouverte. Cartes vendues et packs : porte HH1 fermée |
| Croisement avec un paiement | Clé refusée et **toujours disponible** | Clé **retenue** (`held`), à traiter |
| Preuve | Base jetable, puis recette réelle du §6 | Base jetable, puis étape 7 bis du §6 |
| Conclusion possible après la recette | R-2 levée pour ces clés | R-2 levée pour les **cadeaux** ; recette propre avant toute vente de cartes cadeaux |

## 4. Environnement `test`, puis `live` : conséquences exactes

Vérifié sur base jetable le 24 décembre 2026 (sauf les lignes « code », lues dans les sources).

**Inscrire `test`** (`commerce_settings`, une seule ligne) :

- n'ouvre rien à lui seul : les interrupteurs Netlify restent nécessaires ;
- la ligne ne peut pas être supprimée ; les commandes de test non plus ;
- les hommages passés Premium par un paiement de test le **restent**, y compris après `live`. N'utiliser que des
  hommages de recette.

**Passer à `live`** (`update`, décision PO distincte) :

- irréversible : le retour à `test` est refusé. Plus aucune recette Stripe TEST n'est ensuite possible sur cette base ;
- tout appel resté en `test` est refusé. Il faut donc changer en même temps les variables Netlify, la clé
  `rk_live_…`, le secret du webhook, le produit et la clé de recherche ;
- le tarif repart de zéro : aucun tarif actif en `live` tant qu'il n'y est pas enregistré ;
- commandes, tarifs et incidents de test sont conservés, étiquetés `test` ; un incident de test ne bloque pas un
  achat réel ;
- aucun contrôle n'empêche le passage alors que des sessions de test sont encore ouvertes : les solder avant.

**À corriger avant `live`** : §7.

## 5. Journal indisponible au retour du paiement : garanties

1. **Le droit est acquis.** La base l'accorde avec sa date ; le journal n'en est que la copie indépendante.
2. **L'entrée manquante n'est jamais tenue pour faite.** Le webhook répond 500 et Stripe réessaie : jusqu'à trois
   jours en réel, trois fois en quelques heures en test.
3. **Rattrapage sans Stripe.** Le balayage, toutes les 5 minutes, relit les attributions des 35 derniers jours et
   écrit celles qui manquent, à leur date d'origine. Il fonctionne en `test` comme en `live`, même si le
   rapprochement commerce est éteint.
4. **Aucun doublon** : l'entrée est écrite une fois, les passages suivants ne changent rien.

**Limites.** Si la base était perdue et restaurée à un point antérieur **avant** le rattrapage, le journal ne
restituerait pas ce droit : la preuve restante serait le paiement chez Stripe, à traiter à la main. Une panne de
plus de 35 jours demanderait un export complet. Une clé, elle, n'est jamais consommée quand le journal est
indisponible.

## 6. Recette Stripe TEST réservée

**Protection retenue : la visibilité « privée » du projet Netlify**, incluse dans le plan Personal actuel. Le site
entier demande alors la connexion Netlify de la propriétaire de l'équipe. Aucun développement. Les paiements sont
préparés pendant cette fermeture ; le site n'est rouvert qu'une fois la création de paiements redevenue impossible.

Contreparties : `app.herelys.com` et les hommages publiés sont inaccessibles au public pendant la fenêtre, de même
que les webhooks (Stripe, Mux).

**Pourquoi deux clés Stripe.** Un ancien déploiement Netlify garde ses variables et une adresse propre. Révoquer la
clé **K1** (création de paiements) avant la réouverture neutralise aussi cet ancien déploiement. La clé **K2**, en
lecture seule, suffit au webhook.

### Pourquoi aucune nouvelle session publique n'est possible après la réouverture

| Verrou | Effet |
| --- | --- |
| `HERITAGE_CHECKOUT` retiré | Le site publié ne propose ni n'accepte aucun achat |
| K2 en lecture seule | Même en cas d'erreur de variable, Stripe refuse la création |
| K1 révoquée | Un ancien déploiement, encore joignable à son adresse propre, ne peut plus rien créer |
| `HERITAGE_COMMERCE_RECONCILE` éteint | Aucun rejeu automatique de création |
| Commande exigée en base | Un paiement sans commande HERITAGE n'accorde aucun droit |

La création d'une session passe par un seul appel Stripe, avec la clé du déploiement. Restent donc payables les
seules sessions B et C, comptées à l'étape 9. Cette garantie dépend de la révocation **effective** de K1 et des
droits réels de K2 : deux contrôles à faire dans Stripe pendant la session, non vérifiables d'avance.

### Accessibilité du webhook

| Étapes | Site | Webhook | Conséquence |
| --- | --- | --- | --- |
| 2 à 9 | privé | Bloqué par la connexion Netlify (attendu, à constater) | A passe par le retour du navigateur ; Stripe marque l'envoi en échec et réessaie |
| 10 à 13 | public | **Accessible** : 401 sans signature (étape 10), 200 signé (étape 11) | B et C ne sont payés qu'après ces deux preuves |
| 14 | public | Désactivé chez Stripe | Fin |

Constat du 24 décembre : site public, la route répond 503 par `hommages.netlify.app`. C'est la réponse de
l'application (webhook éteint), donc la route est joignable.

### Avant la session

- **PO** : fusion et publication acceptées au SHA définitif du socle, avec les
  accès de la PO ouverts et la recette administrative faite.
- **Stripe, mode test** : un produit ; un prix unique en EUR, TTC, avec une clé de recherche ; K1 `rk_test_…` selon
  `docs/commerce-stripe-configuration.md` ; K2, mêmes ressources en lecture seule ; un point de terminaison
  `https://app.herelys.com/api/stripe/webhook` (version d'API et événements : `docs/commerce-stripe-architecture.md`).
- Aucune de ces valeurs dans la conversation : saisie directe dans Netlify.

### Déroulé

| # | Opération | Attendu |
| --- | --- | --- |
| 1 | SQL Editor B : `chef10_r2_qualification_croisee.sql` | Bloc A : 10 OK, sinon arrêt. Bloc B : « fermée / *n* », *n* étant le nombre de clés gérées (cadeaux) : normal, à noter |
| 2 | Netlify : production **privée**. Vérifier en navigation privée | Connexion Netlify exigée. **Sinon arrêt** : ne pas poser la suite |
| 3 | Variables (c), puis publication n° 1 | Site utilisable, toujours privé |
| 4 | SQL (a), (b), (d) | Droit de recette, `test`, un tarif `active` |
| 5 | Administration → « Remplacer la clé » sur le droit (a), sans empreinte provisoire. Jamais un cadeau : il serait retenu à l'étape 7 | Clé affichée : **R-1 levée en réel** |
| 6 | Compte famille de recette, trois hommages gratuits **A**, **B**, **C**. Payer A (`4242 4242 4242 4242`) | A Premium **par le retour du navigateur** : le webhook est bloqué. Si une reconnexion est demandée, se connecter : la confirmation suit. Sinon, §6 bis |
| 7 | Saisir la clé sur A | Refus, clé toujours disponible |
| 7 bis | Créer un cadeau de recette (« Cadeaux Premium »), saisir sa clé sur A | Clé **retenue** (`held`), aucune seconde attribution, date Premium de A inchangée. Ce cadeau est sacrifié |
| 8 | Ouvrir les pages de paiement Stripe de B et C **sans payer**. Dans un autre onglet, convertir B avec la clé | B Premium par la clé. **Finir l'étape 12 sous 2 heures** (durée des pages) |
| 9 | Retirer `HERITAGE_CHECKOUT`, remplacer K1 par K2, publication n° 2. **Révoquer K1** chez Stripe, effet immédiat, sans délai de grâce. Relancer la requête de l'étape 1 | Bloc C : **exactement trois commandes**, A `paid`, B et C `open` (un cadeau n'en crée jamais). Sinon rester privé |
| 10 | Production **publique** à nouveau, puis (e) | Aucun achat proposé ; webhook : **401** |
| 11 | Stripe : renvoyer l'événement `checkout.session.completed` de A | **200**, rien de nouveau. Sinon ne pas payer B ni C |
| 12 | Payer C, puis B, dans les onglets restés ouverts | C Premium **par le webhook seul**. B : `refused_duplicate`, date inchangée. L'écran de retour indique « indisponible » : normal |
| 13 | Relancer l'étape 1, puis Netlify → Blobs → `heritage-premium-journal-v1` | Bloc A : 10 OK. Journal : clé `consumed`, **deux** entrées `grant/direct_payment/…` (A et C), dates identiques à la base ; une entrée `gift/…` par cadeau émis. « Ventes » ne compte aucun cadeau |
| 14 | Désactiver le point de terminaison Stripe | Fin. `HERITAGE_STRIPE_WEBHOOK` sera retiré à la prochaine publication ordinaire. **Garder** `HERITAGE_COMMERCE_ENVIRONMENT=test` : la retirer refermerait Ventes et Cadeaux |

**Arrêt** : un ECHEC au bloc A, deux attributions sur un hommage, une date Premium modifiée, une session
`cs_live_…`, ou un doute sur la protection. Dans ce cas, garder le site privé, révoquer K1, puis étape 9.

`HERITAGE_COMMERCE_RECONCILE` reste éteint : il expirerait la page de B avant l'étape 12. L'incident
`duplicate_payment` de B restera ouvert ; il ne bloque que de nouveaux achats de test sur B.

(a) Droit de recette :

```sql
insert into public.entitlements (source, external_order_id, offer_id, access_level)
values ('direct', 'recette-r1-r2', 'intemporel', 'complet')
returning id, status, access_level;
```

(b) Environnement commerce de la base (§4) :

```sql
insert into public.commerce_settings (environment) values ('test') returning environment;
```

(c) `HERITAGE_COMMERCE_ENVIRONMENT=test` (en principe déjà posée), `STRIPE_RESTRICTED_KEY` (K1), `STRIPE_WEBHOOK_SECRET`,
`HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY`, `HERITAGE_CHECKOUT_PRODUCT_ID`, `NEXT_PUBLIC_SITE_URL=https://app.herelys.com`
(si absente ; une autre adresse https déjà posée convient, voir §6 bis), puis `HERITAGE_CHECKOUT` et `HERITAGE_STRIPE_WEBHOOK` à `enabled`.

(d) Tarif de test. La tarification restant fermée (`HERITAGE_COMMERCE_PRICING`), on passe par les fonctions du
registre. Recopier **exactement** l'identifiant du prix, celui du produit et le montant en centimes affichés par
Stripe : la base ne les relit pas chez Stripe ; un écart rend l'achat indisponible, sans risque d'encaissement.

```sql
do $$
declare
  v_price text := 'price_REMPLACER'; v_product text := 'prod_REMPLACER'; v_cents integer := 0; -- à compléter
  v_actor uuid := '00000000-0000-0000-0000-000000000000'; -- identifiant du compte administrateur PO
  r jsonb; v uuid;
begin
  r := public.prepare_commerce_price_change_v1('test', v_actor, gen_random_uuid(), 'adopt', v_cents, 'eur', v_product, v_price);
  v := (select id from public.commerce_price_versions where environment = 'test' and stripe_price_ref = v_price and state = 'prepared');
  if v is null then raise exception 'préparation refusée : %', r; end if;
  r := public.record_commerce_price_observation_v1('test', v, v_actor, jsonb_build_object(
    'price_id', v_price, 'product_id', v_product, 'product_active', true, 'active', true, 'type', 'one_time',
    'billing_scheme', 'per_unit', 'currency', 'eur', 'unit_amount', v_cents, 'tax_behavior', 'inclusive', 'livemode', false));
  r := public.begin_commerce_price_activation_v1('test', v, v_actor, public.commerce_price_confirmation_v1(v));
  r := public.complete_commerce_price_activation_v1('test', v, v_actor, v_price);
  if r->>'outcome' <> 'activated' then raise exception 'activation refusée : %', r; end if;
end $$;
select state, amount_cents, stripe_price_ref from public.commerce_price_versions where environment = 'test';
```

(e) Webhook joignable, sans signature (PowerShell, réponse attendue : `401`) :

```powershell
try { (Invoke-WebRequest -UseBasicParsing -Method Post -Uri "https://app.herelys.com/api/stripe/webhook").StatusCode } catch { [int]$_.Exception.Response.StatusCode }
```

## 6 bis. Interruption du 25 décembre 2026 et reprise

**Constat** (journaux Netlify, heures de Paris). Le paiement de test A a réussi à 15 h 53 mais l'hommage est resté
gratuit (`open` / `pending`). Trois faits se sont enchaînés :

1. départ depuis `app.herelys.com`, retour de Stripe sur `hommages.netlify.app` (adresse de `NEXT_PUBLIC_SITE_URL`) :
   la session familiale n'existe que sur l'adresse où elle a été ouverte ;
2. la page de retour, sans session, menait à la connexion puis à l'espace familial, en perdant la référence du paiement ;
3. webhook bloqué par la protection privée (attendu) et rapprochement éteint (protocole) : aucun rattrapage.

Les points 1 et 2 sont des défauts de l'application, reproductibles sur un site public ; là, le webhook aurait
rattrapé le paiement. Une seule commande existe parce qu'un seul départ vers Stripe a eu lieu (15 h 36) : la commande
naît à ce départ, pas à la création de l'hommage. Les pages de B et C (étape 8) n'ont jamais été ouvertes : rien à
expirer, aucun doublon.

**Correction** : le retour se fait à l'adresse de départ, et la référence survit à la reconnexion (cookie de même
hôte, illisible par les scripts, une heure). Les contrôles sont inchangés : commande de la famille connectée, relecture
chez Stripe, attribution unique par la base, puis journal. Aucune publication d'hommage. Limite : une connexion
terminée dans un **autre** navigateur n'a pas la référence ; le webhook reste alors le filet.

**Pendant l'interruption**

- Révoquer K1 chez Stripe tout de suite. Rien n'en dépend : aucune page B ou C n'est ouverte, et le paiement A
  reste enregistré chez Stripe.
- Laisser le site privé. Ne lancer aucun achat, **surtout pas « reprendre le paiement » sur A**.

**Reprise** (chaque étape distante sous GO)

| # | Opération | Attendu |
| --- | --- | --- |
| R1 | Créer **K1 bis** (`rk_test_…`, mêmes droits que K1) et la poser dans `STRIPE_RESTRICTED_KEY`. Ne pas changer les autres variables. Publier le code corrigé, site toujours **privé** | Connexion Netlify exigée |
| R2 | SQL Editor B : requête ci-dessous | Une ligne, `open` / `pending`. **Garder une copie du résultat** |
| R3 | Fenêtre privée, **sans se connecter à HERITAGE** : ouvrir `https://app.herelys.com/owner/commerce/retour?session_id=` suivi de l'identifiant `cs_test_…` de la requête R2. Passer la connexion Netlify, puis se connecter avec le compte famille | Page « Votre hommage complet est activé. » **sans nouvel achat** |
| R4 | Recharger la page, puis relancer la requête R2 | `paid` / `granted` / `complet`, hommage non publié, `granted_at` inchangé d'une lecture à l'autre |
| R5 | Netlify → Blobs → `heritage-premium-journal-v1` | **Une** entrée `grant/direct_payment/…` pour A |
| R6 | Reprendre le §6 à l'étape 7, avec les hommages B et C existants. À l'étape 9, lire « K1 bis » pour « K1 » | Trois commandes à l'étape 9 |

`granted_at` est la date réelle d'attribution (la reprise) ; `provider_paid_at` garde celle du paiement. Si R3 échoue,
ne pas repayer et ne rien attribuer à la main : garder l'écran et le résultat R2.

```sql
select o.checkout_session_id, o.payment_state, o.grant_state, o.granted_at, m.access_level, m.status,
       (select min(p.provider_paid_at) from public.commerce_payments p where p.order_id = o.id) as provider_paid_at,
       (select count(*) from public.commerce_orders) as commandes
  from public.commerce_orders o join public.memorials m on m.id = o.memorial_id
 where o.environment = 'test' order by o.created_at;
```

## 7. Lot à réaliser avant l'ouverture commerciale

Développé le 24 décembre 2026, non publié : `docs/commerce-administration-acces.md`. La colonne « Aujourd'hui » décrit
la situation avant ce lot.

| Sujet | Aujourd'hui | Correction prévue | Mécanisme réutilisé |
| --- | --- | --- | --- |
| Rapprochement automatique en `live` | La fonction planifiée s'arrête hors `test` | Lever cette seule condition et adapter ses tests | Interrupteur `HERITAGE_COMMERCE_RECONCILE` ; accord obligatoire entre environnement, clé et base ; verrou de restauration |
| Pages Ventes et Tarification | Réservées à une machine locale ; la vue d'ensemble n'affiche que `test` | Accepter aussi la production publiée, avec l'adresse Supabase de production comme seul émetteur ; afficher l'environnement réel | Tous les contrôles actuels, inchangés : session vérifiée en ligne, compte administrateur, double authentification, capacité nommée |
| Double authentification de la PO | Aucun écran ne permet d'inscrire l'application d'authentification ni d'ouvrir une session renforcée | Un écran d'administration pour ces deux actions. **Sans lui, ouvrir les pages ne suffit pas** | Double authentification de Supabase |
| Capacités du compte PO | À attribuer | `commerce.read` et `commerce.price.manage` | `app_metadata.heritage_capabilities`, écriture distante sous GO PO |

Le rapprochement en `live` garde une limite volontaire : une création de paiement restée incertaine n'est pas
libérée automatiquement tant que l'inventaire Stripe n'a pas été qualifié (`HERITAGE_COMMERCE_ABSENCE_PROOF`,
hypothèse H-INV) ; elle ouvre un incident.

## 8. Limites résiduelles S2 conservées

Source : `docs/s2-journal-premium.md` §7.6. Aucune n'est levée par cette mission en l'état.

- **R-1** : corrigée dans le code, à publier et à constater en réel (étape 5).
- **R-2** : préparée ; levée possible pour les clés historiques et les cadeaux (étape 7 bis).
- **R-3** et **R-4** : corrigées dans le code, à publier.
- Restauration réelle de B et retour arrière jamais rejoués en production.
- Clés gérées HH1 : base jetable seulement jusqu'à l'étape 7 bis ; cartes vendues et packs non qualifiés.
- Journal en retard au moment d'une restauration : reprise manuelle depuis Stripe (§5).

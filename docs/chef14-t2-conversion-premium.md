# Chef 14 — 14-T2 — Conversion Premium commune

Mission 14-T2 du 16 décembre 2026 (GO PO, niveau 2). Base : `main`
`230f978166ca3845a21489a5ef8aadada6a3b21a` (89 migrations, T1 PR #161 compris).
Finalisation ciblée (même jour) sur le commit `1ec45f63` : distinction F1,
raccord au protocole T1, parcours FR/EN/ES, rectification T3.

Aucun travail T2 antérieur n'existait (ni branche, ni fichier) : tout est
construit sur les fondations T1, le moteur M1-A (`upgrade_memorial_access_v1`)
et le parcours historique `/activate`, sans second moteur.

## 1. Ce qui change

Un seul moteur côté hommage, `premium_conversion_core_v1`, appelé par :

| Circuit | Entrée | Référence d'idempotence |
| --- | --- | --- |
| Stripe Direct (119 € TTC) | `upgrade_memorial_access_v1` (contrat inchangé) | `direct_payment` + référence de commande |
| Administration | `upgrade_memorial_access_v1` | `admin` + référence |
| Carte cadeau payante, cadeau HERITAGE gratuit, lot professionnel (droit HH1 géré) | protocole T1 : `heritage_hh1.reserve` → autorité → `heritage_hh1.project` (opération `redeem`) | `activation_key` + `key:<droit>` |
| Clé historique (non gérée par HH1) | `convert_memorial_with_activation_key_v1` | `activation_key` + `key:<droit>` |

Parcours famille :

- espace familial → carte de l'hommage → « J'ai une clé ou une carte cadeau » ;
- offre complète d'un hommage → lien vers la clé ;
- `/activate` → « Vous avez déjà un hommage gratuit ? » → `/owner/cle`
  (choix de l'hommage) → `/owner/hommages/<id>/cle`.

Écran : hommage ciblé (nom, photo si disponible), avantages Premium, prix
119 € TTC, « Reste à payer 0 € », ce qui arrivera à la publication, case de
confirmation explicite de l'hommage, résultat réel lu en base après
conversion, retour Builder ou espace familial. Premium déjà actif, clé
expirée, révoquée, déjà utilisée, hommage non récupérable, suppression en
cours, paiement Stripe en cours, adresse non vérifiée : refus **sans
consommer la clé**.

## 2. F1 — résolution

Le banc historique attendait qu'un gratuit publié dont la visibilité publique
était échue redevienne public **automatiquement** à la conversion. C'était le
comportement réel du moteur (`memorial_publicly_visible_v1` ne regarde plus
les échéances gratuites d'un hommage complet), contraire à A3.2.

Divergence **dans le moteur et dans le banc** :

- moteur : déclencheur commun `memorials_t2_conversion_continuity` (avis →
  complet, quel que soit le circuit). Un hommage publié, non retiré, dont
  la publication gratuite n'est plus due, est **gardé privé** à la
  conversion : nouvelle colonne `memorials.conversion_kept_private_at`
  (= instant de conversion), distincte de `voluntarily_withdrawn_at`.
  **Aucun retrait volontaire n'est fabriqué** : `voluntarily_withdrawn_at`
  reste vide, l'historique de la famille reste vrai (A3.2, T0/T5-A).
  Contrainte de cohérence : l'état n'existe que sur un hommage complet déjà
  publié ;
- visibilité publique : `memorial_publicly_visible_v1` (et son miroir TS
  `isMemorialPubliclyVisible`) exige les deux colonnes vides ;
- remise en ligne : commande 11-B **réutilisée** (`set_memorial_withdrawal_v1`,
  même jeton de révision). La remise en ligne lève l'état F1 ; demander un
  retrait sur un hommage gardé privé est confirmé sans rien écrire (il est
  déjà privé, aucun retrait inventé). Retirer ensuite redevient un retrait
  volontaire ordinaire ;
- espace familial : nouvel état `kept_private_after_conversion`, libellé
  « Privé — Premium actif » (FR/EN/ES) et note « resté privé lors du
  passage en Premium, car la période gratuite était terminée ; vous seuls
  décidez de le remettre en ligne », avec l'action « Remettre en ligne ».
  Un retrait volontaire reste affiché « Privé » ;
- banc : l'assertion F1 attend « privé, sans retrait volontaire », puis la
  remise en ligne explicite par la famille.

Durée : jamais publié → dix ans à la première publication effective
(inchangé) ; déjà publié → dix ans à la conversion, **y compris** un hommage
hors ligne pendant une édition (`editing`), qui démarrait auparavant à sa
republication (écart A3 §7 corrigé). Dates historiques jamais recalculées,
dates identiques sur rejeu.

## 3. Contrat et validité des clés

119 € TTC, paiement unique, 10 années civiles, 500 photos hors Hero, 6 vidéos
/ 20 min : contrat Premium existant, non modifié. Validité HH1 : cadeau
gratuit 12 mois, carte payante et clé professionnelle 24 mois (politiques
T1) ; clés historiques : conditions d'origine (pas d'échéance ajoutée). Pas
de rétroactivité, pas de supplément.

## 4. Intégrité et concurrence

Ordre des verrous : `14101(portée)` → `14102(droit)` → `entitlements` →
[`operations`] → `memorials` → `14103(empreinte, T1)`. Stripe : `commerce_orders` → `memorials`, jamais de
clé : aucune inversion. Aucun appel fournisseur sous verrou SQL. Qualifié
par le banc (`scripts/db/premium-conversion-contract.sh`) : deux familles
une clé, deux clés un hommage, Stripe contre clé (dans les deux ordres,
paiement excédentaire tracé en incident `duplicate_payment`, session ouverte
marquée à expirer), conversion contre fermeture définitive, contre
révocation T1 réservée, réponse perdue et rejeu (même tentative → même
résultat, mêmes dates), clé refusée non consommée, quatre croisements
clé/Stripe sans interblocage.

Journal `heritage_hh1.consumptions` (ajout seul) : une clé → un hommage →
une tentative. Droit HH1 consommé → état `redeemed`, que T1 refuse ensuite
de révoquer, prolonger ou remplacer.

### Raccord au protocole de durabilité T1

Un droit **géré par HH1** ne se consomme que par une opération T1 de type
`redeem`, jamais par le chemin direct (qui répond `authority_required`) :

1. **réservation** (`heritage_hh1.reserve`, paramètre `memorialId`) : sous
   les verrous T1 puis celui de l'hommage, toutes les conditions de la
   conversion sont vérifiées (propriétaire, adresse vérifiée, clé courante
   et non échue, hommage récupérable, pas de paiement ni de conversion en
   cours) ; refus → rien n'est réservé. Une seule consommation en attente
   par hommage (index unique `hh1_pending_redeem_memorial`) ; pendant
   l'attente, Stripe et les autres clés reçoivent `conversion_pending`
   (Stripe : commande retenue `held`, incident `upgrade_refused`) ;
2. **confirmation indépendante** par l'autorité (preuve signée T1, instant
   de décision strictement avant l'échéance de la clé, jamais dans le futur
   de la base) ;
3. **projection** (`heritage_hh1.project`) : une décision **acceptée est
   terminale pour la clé** : le droit est toujours consommé et la
   consommation journalisée à l'instant décidé ; elle n'est **jamais**
   projetée en annulation et la clé ne redevient jamais disponible. Seule
   une décision refusée par l'autorité annule (clé intacte). L'issue
   métier est fixée **à l'instant décidé**, à partir des seuls faits
   durables :
   - fermeture définitive (11-C, rejouée avant HH1 avec son instant
     d'origine) au plus tard à l'instant décidé → clé **retenue en
     incident** (`outcome = held`, `memorial_closed`), sans conversion ni
     résurrection ; fermeture postérieure → la conversion a précédé la
     fermeture (`converted`), sans aucune écriture sur l'hommage fermé ;
   - déjà Premium par un autre circuit, non récupérable à l'instant
     décidé, autre famille → `held` (jamais un double droit) ;
   - sinon conversion par le moteur commun, datée de la décision ;
   - adresse de la famille non vérifiée à cet instant (garde QG-004b,
     jamais contournée) : **en attente**, rien n'est projeté, l'opération
     reste réservée (clé non réutilisable) ; reprise avec la même issue et
     les mêmes dates une fois l'adresse vérifiée.
   Une clé retenue répond `key_held` (affichée « vérification en cours ») ;
   sa sortie (réémission, remboursement) est une décision explicite et
   tracée, hors de ce lot ;
4. **rejeu** après restauration : même décision → même résultat métier,
   y compris quand l'état restauré diffère (banc : réservation en cours au
   moment de la sauvegarde et adresse devenue non vérifiée ; fermeture
   après la décision ; fermeture avant la décision), deux fois.

Démontré en banc isolé (`lib/entitlement/hh1-redeem.test.ts`, PostgreSQL
jetable, substitut d'autorité T1 réservé aux tests, `NODE_ENV=test`) et dans
le banc contrat. Aucun fournisseur ajouté. Condition opérationnelle T1
inchangée : rejouer les fermetures définitives avant HH1 et aucune écriture
commerciale avant la fin du rejeu.

Les clés historiques (non gérées) gardent le chemin direct, avec la même
durabilité que `/activate`.

Médias : aucun fichier touché, aucune purge, aucune duplication, aucun
envoi Mux déclenché par la conversion.

## 5. Livraison base de données (projet B seulement)

| Élément | Valeur |
| --- | --- |
| Migration | `supabase/migrations/20261216090000_chef14_t2_premium_conversion.sql` |
| Identifiant | `20261216090000` (`chef14_t2_premium_conversion`) |
| SHA-256 | `ceca6293991eb2ce813c474c421acb13c59949dc5c3d81dea025bd9dd6a10338` |
| Retour arrière | `supabase/rollbacks/20261216090000_chef14_t2_premium_conversion.down.sql` (`9ab5121c…`) — refusé dès qu'une clé a été consommée, qu'une opération `redeem` existe ou qu'un hommage est gardé privé (F1) ; restitue un schéma identique (banc) |
| Blocs SQL Editor B | `supabase/installation/t2-sql-editor/` (générés, `--lot t2`) |
| Contrôles | `supabase/verifications/chef14_t2_preflight.sql`, `chef14_t2_postflight.sql` |
| Essai local des blocs | `bash scripts/db/test-t2-sql-editor-installation.sh` |

Compatibilité runtime publié : `upgrade_memorial_access_v1` garde signature,
sources et issues ; `lock_entitlement_memorial_for_deletion_v1` garde sa
signature ; les nouvelles fonctions ne sont appelées que par le nouveau code.
Seul changement observable pour le runtime publié : F1 (un gratuit échu
converti par Stripe reste privé). Le runtime publié lit la colonne F1 avec
repli si elle est absente (jamais « gardé privé » avant migration). Le nouveau code sans la migration affiche
« service momentanément indisponible » sans rien consommer.

Constat T2-INT (préflight du projet B, 16 décembre 2026) :
`upgrade_memorial_access_v1` y porte le corps M1-A **exact**, enregistré avec
des fins de ligne Windows (CRLF) : md5 brut `73b5377a147dfd4ef4cdc62b29c747f6`,
md5 après conversion CRLF → LF `b303cabbc7157b86303bf5112ddc941b` (attendu).
Aucun littéral ni dollar-quote multiligne dans ce corps : le retour chariot
n'y apparaît que dans des blancs ou en fin de commentaire, sans effet
fonctionnel. Les empreintes des pré/postflights normalisent désormais les
fins de ligne, et seulement elles (banc : un corps CRLF passe, une lettre
modifiée échoue). Le bloc d'installation décode la migration depuis base64 :
les corps qu'il installe sont en LF.

### Instructions PO (uniquement sur mission QG nommée)

1. Navigateur sur `supabase.com/dashboard/project/nudqzbdfnjzlnyffllgs/`
   (projet B). **Jamais le projet A.**
2. SQL Editor, requête vide : coller `00_etat_avant_installation.sql`, Run →
   uniquement OK. Puis `00b_test_transport.sql` → 1 OK. Puis
   `supabase/verifications/chef14_t2_preflight.sql` → 16 OK, 5 INFO.
   Noter les 5 INFO. Un seul ECHEC : STOP, copie au QG.
3. Coller `01_installation_20261216090000_chef14_t2_premium_conversion.sql`,
   Run → une ligne « OK — étape 1/1 ». Toute erreur « STOP » : rien n'a été
   modifié, ne pas relancer, copie au QG.
4. `chef14_t2_postflight.sql` → 55 OK, 5 INFO **identiques** au préflight ;
   puis `99_etat_apres_installation.sql` → uniquement OK.
5. Retour arrière : seulement sur décision QG, fichier `R1_…`.

## 6. Recette PO

Mécanismes existants, aucun verrou fonctionnel ajouté :

- clé réelle : administration → droit disponible → « Remplacer la clé »
  (clé affichée une fois). Hommage gratuit de test de la PO (adresse
  vérifiée) → espace familial → « J'ai une clé ou une carte cadeau » →
  vérification → confirmation → Premium actif, « Reste à payer 0 € » ;
- refus : ressaisir la même clé sur un autre hommage (refus, rien consommé),
  hommage déjà Premium, clé invalide ;
- F1 : hommage gratuit publié échu → après conversion il reste privé,
  affiché « Privé — Premium actif » (pas « retiré ») ; remise en ligne par
  la commande de visibilité existante ;
- langues : `?langue=en` ou `?langue=es` sur `/owner/cle` et
  `/owner/hommages/<id>/cle` (sinon langue de l'hommage) ;
- Stripe : mode test uniquement, aucune transaction réelle.

Modalité sécurisée (A07) : la porte HH1 est fermée en production, donc
aucun droit géré n'y existe ; la recette PO utilise des **clés
historiques** (non gérées, chemin direct), générées par « Remplacer la
clé ». Ce n'est **pas** une qualification opérationnelle de l'autorité :
les origines carte payante / cadeau gratuit / lot professionnel et le
raccord réservation → confirmation → projection → rejeu ne sont démontrés
que par le banc isolé (substitut d'autorité réservé aux tests). Limiter la
recette à des clés émises pour la recette et noter leur identifiant.

## 7. Réserves

- Autorité externe T1 réelle non intégrée au runtime (T5-B) : tant que la
  porte HH1 est fermée, aucune clé gérée n'est consommable en production
  (réponse `authority_required`) ; le raccord est prouvé en banc isolé.
- L'offre (`offer_id`) d'une clé n'est pas rapprochée de la collection de
  l'hommage : la collection existante est conservée.
- `consumptions.memorial_id` est unique : T3 (renouvellement) devra
  l'assouplir par une nouvelle migration.
- Routes `/owner/cle` et `/owner/hommages/<id>/cle` actives dès le
  déploiement (pas de nouvel interrupteur, A07) : la PO décide du moment.
- Limitation de tentatives partagée avec `/activate` (vérification et
  confirmation comptent chacune).

## 8. Recommandation T3

Renouvellement : réutiliser `premium_conversion_core_v1` comme point d'entrée
unique (nouvelle source `renewal`), assouplir l'unicité hommage du journal,
et faire démarrer **dix nouvelles années calendaires à compter du
renouvellement effectif** (instant de paiement ou de décision d'autorité),
**et non** à partir de l'ancienne échéance `complete_until`. Les clés gérées
passent par l'opération T1 `redeem` ; intégrer l'autorité externe T1 au
runtime avant toute ouverture commerciale (réserve T5-B). Recommandation
documentaire seulement : aucun développement T3 dans cette mission.

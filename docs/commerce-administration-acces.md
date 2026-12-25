# Accès aux ventes, double authentification et rapprochement Live (Chef 10, 24 décembre 2026)

Lot préparatoire du §7 de `docs/r2-qualification-stripe-hh1.md`. Code et scripts seulement : rien n'a été publié,
exécuté sur Supabase B ni ouvert.

## 1. Ce qui change

| Sujet | Comportement | Ce qui reste fermé |
| --- | --- | --- |
| Rapprochement automatique | Tourne aussi en `live`, sur le seul déploiement de production publié | `HERITAGE_COMMERCE_RECONCILE` absent ; clé Stripe, environnement et base doivent concorder |
| Ventes et Tarification | Accessibles sur la production publiée (jamais un aperçu ni un ancien déploiement) | Compte administrateur, session relue en ligne, double authentification et droit nommé, comme avant |
| Bandeau des pages | « Paiements réels » en `live`, « Environnement de test » sinon | Des données d'un autre environnement ne sont pas affichées |
| `/admin/securite` | Activation, code, appareil de secours, retrait d'un appareil perdu | Équipe HERITAGE seulement ; page introuvable pour toute autre personne |

Aucune dépendance ni migration ajoutée. Le tarif ne se modifie que si `HERITAGE_COMMERCE_PRICING` est ouvert, avec
un code de moins de dix minutes. Une création de paiement incertaine n'est toujours pas libérée en `live`
(`HERITAGE_COMMERCE_ABSENCE_PROOF`, hypothèse H-INV).

## 2. Mise en service (après publication, sous GO PO)

L'ordre protège le compte : les droits ne sont donnés qu'à un compte déjà protégé.

1. **PO** : `/admin/securite` → « Commencer », scanner, saisir le code.
2. **PO** : « Ajouter un appareil de secours », sur un **second appareil** rangé ailleurs. Il a
   la même valeur que le premier.
3. **Supabase B** : `supabase/operations/chef10_droits_po.sql`, identifiant du compte à compléter. La PO vérifie que
   les appareils affichés sont les siens.
4. **PO** : « Ventes » s'ouvre. Sans `HERITAGE_COMMERCE_ENVIRONMENT`, la page reste fermée.

Au quotidien : mot de passe, clic sur « Ventes », code à six chiffres.

## 3. Téléphone perdu

| Situation | Procédure |
| --- | --- |
| **Un** appareil perdu | Se connecter avec l'autre, retirer l'appareil perdu dans `/admin/securite`, puis enregistrer son remplaçant. Aucune intervention technique |
| **Les deux** perdus | GO PO, puis `supabase/operations/chef10_secours_double_authentification.sql`. Reprendre ensuite le §2 depuis l'étape 1 |

Le secours ne contourne jamais la protection : il retire les droits commerciaux, supprime les appareils et ferme les
sessions dans la même opération. Le dernier appareil ne peut pas être retiré depuis le site. Les pages des familles et
la recherche support ne dépendent pas de cette double authentification.

Ce secours repose sur l'accès au compte Supabase. Il doit avoir sa propre double authentification et ses codes de
récupération conservés hors du téléphone (réglages du compte Supabase, prévus par Supabase).

**Mot de passe oublié après activation.** Supabase peut exiger le code avant d'accepter un nouveau mot de passe. Dans
ce cas : ouvrir `/admin/securite` dans un autre onglet, saisir le code, puis valider le nouveau mot de passe. À
constater en réel.

## 4. Preuves et limites

- Tests automatisés : accès hébergé (aperçu, ancien déploiement, autre site, autre émetteur, mot de passe seul
  refusés), appareils, retrait, limite de tentatives, rapprochement.
- Parcours complet dans un navigateur, contre une **imitation locale** de Supabase Auth : activation, mauvais code,
  second appareil, reconnexion avec le secours, retrait de l'appareil principal.
- Les deux scripts SQL ont été exécutés sur une base jetable reproduisant les seules colonnes utiles de `auth`.

À constater en réel, au premier usage : l'inscription auprès de Supabase, le format du code dans la session (réserve
R4 de `docs/commerce-tarification-10c2.md`), l'écriture sur les tables `auth` depuis le SQL Editor. Le rapprochement
en `live` ne sera observable qu'après le passage de la base à `live`.

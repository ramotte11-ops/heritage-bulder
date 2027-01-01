# 09-Q — Après la publication

Mission du Chef 09, sur la conception 09-P validée par la PO. Développé depuis `dbd1357`, puis
réuni à `main` (`db950ec`) le 29 décembre 2026. Rien n'est appliqué, déployé ni activé.

## 1. Où se trouve quoi

| Sujet | Emplacement |
|---|---|
| Adresse permanente, QR code PNG et SVG | `lib/memorial/sharing/`, route `app/owner/hommages/[memorialId]/qr/` |
| Confirmation de première publication, « Partager mon hommage » | `app/owner/hommages/[memorialId]/{publie,partager}/`, `components/owner/sharing/` |
| Attente, doute, échec, actualisation dans l'aperçu | `components/builder/preview/publication/PublicationAnswers.tsx`, `use-publication-doubt.ts` |
| Remise en ligne | `components/owner/TributeVisibilityMenu.tsx` |
| « Mes notifications » | `app/owner/notifications/` |
| Page non accessible, publique et famille (FR, EN, ES) | `components/unavailable/`, `app/hommage/[slug]/not-found.tsx`, `app/owner/not-found.tsx` |
| Courriels | `lib/mail/`, `netlify/functions-en-pause/family-mail.mts` (en pause : voir son `LISEZMOI.md`) |
| Démarrer, arrêter les courriels | `supabase/operations/chef09_courriels_familles_{demarrer,arreter}.sql` |
| Base | migrations `20261229090000` et `20261229100000` |

Règles à ne pas perdre :

- Le QR code ne dépend que de l'adresse. `tribute-qr.test.ts` fige son dessin : si ce test échoue, des codes déjà
  imprimés ne correspondraient plus aux nouveaux. Ne pas mettre à jour l'empreinte sans décision.
- La base choisit les destinataires et réserve chaque courriel avant l'envoi. Le code n'en décide jamais.
- La publication ne dépend pas du courriel : il part après la réponse, et une panne est reprise par la tâche planifiée.
- Aucune fonction ne lève `40001` : PostgREST 14.18 rejouerait ce refus sans fin. Un conflit se dit `HA409`
  (`20261228090000_chef14_conflict_code`).
- `app/owner/not-found.tsx` ne lit que la requête : Next.js le prépare avec toutes les pages de l'espace famille.

## 2. Mise en service, chaque étape sur GO explicite

1. **Nouvelle sauvegarde de Supabase B**, vérifiée. Sans elle, rien ne commence.
2. `chef09_q1_preflight.sql`, migration `20261229090000`, `chef09_q1_postflight.sql`.
3. `chef09_q2_preflight.sql`, migration `20261229100000`, `chef09_q2_postflight.sql`.
   Les migrations passent **avant** le code : « Mes notifications » lit la seconde.
4. Exécuter `chef09_courriels_familles_arreter.sql` : le service naît arrêté. Réponse attendue : « ARRÊTÉS ».
5. Dans Netlify, renseigner `HERITAGE_FAMILY_MAIL_FROM` et `HERITAGE_FAMILY_MAIL=enabled`, puis publier le code :
   une seule publication. Aucun courriel ne part.
6. Vérifier le compte Brevo : forfait, crédits restants, expéditeur authentifié, blocage des adresses IP inconnues
   désactivé pour les clés d'API, suivi des clics désactivé (sinon l'adresse affichée et le lien diffèrent).
7. Sur GO « courriels », exécuter `chef09_courriels_familles_demarrer.sql` : « DÉMARRÉS », avec l'heure. Rien de ce
   qui précède cette heure n'est envoyé. Puis faire la recette sur un véritable hommage.

L'étape 4 compte : sans elle, le premier passage de la tâche ouvrirait le service de lui-même.

## 3. Exploitation

- **Arrêter les courriels** : `chef09_courriels_familles_arreter.sql` dans l'éditeur SQL de Supabase. Effet immédiat,
  rien à redéployer ; dix courriels au plus, déjà réservés à cette seconde, peuvent encore partir. Les codes de
  connexion, les publications et les alertes techniques continuent.
- **Reprendre** : `chef09_courriels_familles_demarrer.sql`. Ce qui s'est passé pendant l'arrêt n'est pas envoyé.
- **À ne pas confondre** : vider `HERITAGE_FAMILY_MAIL` arrête aussi, mais demande une publication, et la reprise
  rattrape alors jusqu'à 72 heures de confirmations et 14 jours d'attentions. Désactiver la clé d'API dans Brevo est
  réservé à un compte compromis : les alertes techniques s'arrêtent aussi.
- **Tâche** (en pause depuis COR-07 ; la remettre en place **avant** de démarrer les courriels) : toutes les dix minutes, indépendante du commerce et des suppressions. Journal : des nombres seulement
  (`sent/refused/unknown`, ou `deferred`).
- **Récapitulatifs** : entre 18 h et 22 h, heure de Paris ; hebdomadaires le dimanche, rattrapés jusqu'au mercredi.
- **Quota** : 100 crédits restent toujours réservés aux codes de connexion (`SIGN_IN_RESERVE`). Crédits inconnus ou
  insuffisants : tous les courriels aux familles attendent un passage suivant.
- **Réponse inconnue de Brevo** : une seule reprise, avec la même clé, dans les 13 minutes ; ensuite, jamais.
- **Restauration de la base** : la tâche se tait tant que `heritageTrafficAllowed` est faux.
- **Retour arrière** : arrêter les courriels, republier la version précédente du site, puis, si nécessaire,
  `supabase/rollbacks/` dans l'ordre inverse.

## 4. Réunion avec `main`

Faite localement par une fusion : `main` est le premier parent, les commits 09-Q sont conservés tels quels. Si `main`
avance avant l'intégration : le fusionner de nouveau, vérifier que les deux migrations 09-Q restent les dernières par
leur numéro (sinon les renommer **avant** toute application, avec leurs retours arrière et leurs mentions), puis
rejouer les six contrôles et `npm run db:test`.

## 5. Qualification locale

`npm run db:test` contient le contrat 09-Q (`family-mail-contract.sh`) : migrations, retours arrière, droits, doublons,
périodes, préférences, arrêt et démarrage. Restent à faire hors de cet environnement : téléphones et messageries réels, impression et
gravure, compte Brevo réel, parcours complet depuis `herelys.com`.

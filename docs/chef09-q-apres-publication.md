# 09-Q — Après la publication

Mission du Chef 09, sur la conception 09-P validée par la PO. Départ : `dbd1357`. Développement local : rien n'est
appliqué, déployé ni activé.

## 1. Où se trouve quoi

| Sujet | Emplacement |
|---|---|
| Adresse permanente, QR code PNG et SVG | `lib/memorial/sharing/`, route `app/owner/hommages/[memorialId]/qr/` |
| Confirmation de première publication, « Partager mon hommage » | `app/owner/hommages/[memorialId]/{publie,partager}/`, `components/owner/sharing/` |
| Attente, doute, échec, actualisation dans l'aperçu | `components/builder/preview/publication/PublicationAnswers.tsx`, `use-publication-doubt.ts` |
| Remise en ligne | `components/owner/TributeVisibilityMenu.tsx` |
| « Mes notifications » | `app/owner/notifications/` |
| Page d'un hommage non accessible | `app/hommage/[slug]/not-found.tsx` |
| Courriels | `lib/mail/`, `netlify/functions/family-mail.mts` |
| Base | migrations `20261229090000` et `20261229100000` |

Règles à ne pas perdre :

- Le QR code ne dépend que de l'adresse. `tribute-qr.test.ts` fige son dessin : si ce test échoue, des codes déjà
  imprimés ne correspondraient plus aux nouveaux. Ne pas mettre à jour l'empreinte sans décision.
- La base choisit les destinataires et réserve chaque courriel avant l'envoi. Le code n'en décide jamais.
- La publication ne dépend pas du courriel : il part après la réponse, et une panne est reprise par la tâche planifiée.
- Aucune fonction 09-Q ne lève `40001` : un PostgREST antérieur à 16 rejouerait ce refus sans fin. Les fonctions plus
  anciennes sont corrigées par le Chef 14 (`20261228090000_chef14_conflict_code`, présente dans `main`, pas ici).

## 2. Mise en service, chaque étape sur GO explicite

1. `chef09_q1_preflight.sql`, migration `20261229090000`, `chef09_q1_postflight.sql`.
2. `chef09_q2_preflight.sql`, migration `20261229100000`, `chef09_q2_postflight.sql`.
   Les migrations passent **avant** le code : « Mes notifications » lit la seconde.
3. Déployer le code. `HERITAGE_FAMILY_MAIL` reste vide : aucun courriel.
4. Vérifier le compte Brevo : forfait, crédits restants, expéditeur authentifié, blocage des adresses IP inconnues
   désactivé pour les clés d'API, suivi des clics désactivé (sinon l'adresse affichée et le lien diffèrent).
5. Renseigner `HERITAGE_FAMILY_MAIL_FROM`, puis `HERITAGE_FAMILY_MAIL=enabled`, et redéployer.
6. Attendre un passage de la tâche (au plus dix minutes), puis faire la recette sur un véritable hommage.

Le premier passage fixe la date d'ouverture du service : rien de ce qui précède n'est envoyé. Un hommage publié entre
l'activation et ce premier passage ne reçoit pas de confirmation, d'où l'étape 6.

## 3. Exploitation

- **Tâche** : toutes les dix minutes, indépendante du commerce et des suppressions. Journal : des nombres seulement
  (`sent/refused/unknown`, ou `deferred`).
- **Récapitulatifs** : entre 18 h et 22 h, heure de Paris ; hebdomadaires le dimanche, rattrapés jusqu'au mercredi.
- **Quota** : 100 crédits restent toujours réservés aux codes de connexion (`SIGN_IN_RESERVE`). Crédits inconnus ou
  insuffisants : récapitulatifs reportés, sans perte.
- **Réponse inconnue de Brevo** : une seule reprise, avec la même clé, dans les 13 minutes ; ensuite, jamais.
- **Couper les envois** : vider `HERITAGE_FAMILY_MAIL` et redéployer (aucun changement de code). Arrêt immédiat :
  désactiver la clé d'API dans Brevo ; les alertes techniques s'arrêtent aussi, pas les codes de connexion, qui
  utilisent la clé SMTP de Supabase.
- **Restauration de la base** : la tâche se tait tant que `heritageTrafficAllowed` est faux.
- **Retour arrière** : `supabase/rollbacks/`, dans l'ordre inverse, après retour du code.

## 4. Synchronisation avec le futur `main`

État constaté le 28 décembre 2026 au soir : QG-QUAL-01 est fusionné dans `main` (`db950ec`, PR #202), qui contient le
départ `dbd1357`. Une fusion d'essai, sans écriture, ne signale aucun conflit de texte. L'ensemble réuni n'a pas été
testé. Sur autorisation :

1. Partir de `origin/main` et y rejouer les commits 09-Q (`git cherry-pick`), sans réécrire d'historique publié.
2. Vérifier que les deux migrations 09-Q restent les dernières par leur numéro. Elles s'appelaient d'abord
   `20261228090000` et `20261228100000` ; le premier numéro ayant été pris entre-temps par le Chef 14, elles ont été
   renumérotées. Si cela se reproduit, les renommer **avant** toute application, avec leurs retours arrière et leurs
   mentions (`git grep`).
3. Zones à relire en cas de conflit : `PreviewPublicationPanel.tsx`, `publication-actions.ts`, `TributeCard.tsx`,
   `TributeVisibilityMenu.tsx`, dictionnaires, `scripts/db/test-local.sh`, `package-lock.json`.
4. Rejouer les six contrôles, puis `npm run db:test`.

## 5. Qualification locale

`npm run db:test` contient le contrat 09-Q (`family-mail-contract.sh`) : migrations, retours arrière, droits, doublons,
périodes, préférences. Restent à faire hors de cet environnement : téléphones et messageries réels, impression et
gravure, compte Brevo réel, parcours complet depuis `herelys.com`.

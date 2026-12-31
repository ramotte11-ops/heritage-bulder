# INFLUENCE-01 — Rapport : programme de partenariats

Mission du 31 décembre 2026. Base : `main`
`10513142027a087663ca244ba47abb443eb16dae`, 104 migrations.
Branche : `claude/confident-mccarthy-y0gba1`.

**Rien n'est en ligne.** Le programme est fermé par défaut
(`HERITAGE_PARTNERS`), les migrations ne sont appliquées à aucun projet.

## 1. Résumé fonctionnel

- **La fondatrice** crée un partenaire, active son code, copie une invitation,
  valide les commissions et enregistre ses virements, sans aide technique.
- **Le partenaire** ouvre un espace privé : son code, son lien, ses ventes, ses
  commissions, ce qui est dû et ce qui a été versé.
- **La famille** suit un lien ou saisit un code et voit aussitôt le nouveau prix.
- **Le droit Premium** ne dépend jamais du programme, ni en bien ni en mal.

## 2. Architecture et justification

| Choix | Raison |
| --- | --- |
| La preuve d'attribution est le code promotionnel appliqué au paiement, relu chez Stripe | Déjà vérifié et figé par le moteur ; infalsifiable depuis le navigateur |
| Une version de conditions = un code Stripe | Un changement de taux ne peut pas atteindre une vente passée |
| Commission = montant cible, seule la différence est inscrite | Webhook rejoué, relecture et restauration sans doublon |
| Déclencheurs après paiement, erreurs absorbées et reprises | Une panne du programme ne bloque ni paiement ni Premium |
| Validation manuelle, délai facultatif | Politique évolutive, rien d'imposé |
| Espace partenaire ouvert par code à 6 chiffres | Authentification existante, adresse prouvée, sans mot de passe |
| Interrupteur fermé par défaut | Parcours actuel strictement inchangé tant qu'il n'est pas ouvert |

Solutions écartées : plateforme d'affiliation externe (dépense, données
partagées), suivi des clics (disproportionné), Stripe Connect (versements
automatiques, hors périmètre).

## 3. Mécanismes réutilisés

`commerce_authorized_promotions` (chaque remise y est une ligne ordinaire),
commandes, paiements, objets financiers, webhooks, rapprochement, tarif
présenté puis reconfirmé (10-C.2), administration et double authentification,
audit, connexion Supabase, tâche planifiée `commerce-reconcile`, garde de
reprise Chef 11, pages et textes FR/EN/ES.

## 4. Évolutions du moteur commercial

Toutes additives. **Aucune fonction SQL existante n'est redéfinie** : le banc
compare leur texte et leurs droits avant et après.

- `begin_checkout_order_v3` enveloppe la v2 et n'ajoute que le choix du code.
- Avec un code, Stripe reçoit cette remise et ferme la saisie libre : aucun
  cumul possible. Sans code, les paramètres sont exactement ceux de la v2.
- Si le code n'est plus valable au clic, le plein tarif est montré et rien
  n'est engagé sans nouvelle confirmation.
- Adaptateur Stripe : création et fermeture de coupons et codes promotionnels.
- `lib/admin/sensitive-access.ts` : contrôle existant déplacé sans changement
  depuis les cadeaux Premium, pour être partagé.

## 5. Migrations préparées, non appliquées

| Fichier | Contenu |
| --- | --- |
| `20261231090000_chef10_influence01_partner_tables.sql` | 11 tables, RLS, aucun privilège direct, journaux immuables |
| `20261231100000_chef10_influence01_partner_functions.sql` | 26 fonctions réservées au serveur, 3 déclencheurs de raccordement |

Retours arrière dans `supabase/rollbacks/`, éprouvés sur base jetable (retrait
complet, puis réapplication). Total après application : 106 migrations.

## 6. Aperçus de l'espace partenaire

Données fictives, signalées à l'écran. Dossier `docs/validation/influence-01/`.

| Écran | Mobile | Desktop |
| --- | --- | --- |
| Espace | [voir](validation/influence-01/espace-mobile.png) | [voir](validation/influence-01/espace-desktop.png) |
| Premier jour | [voir](validation/influence-01/vide-mobile.png) | [voir](validation/influence-01/vide-desktop.png) |
| Invitation | [voir](validation/influence-01/invitation-mobile.png) | [voir](validation/influence-01/invitation-desktop.png) |
| Connexion | [voir](validation/influence-01/connexion-mobile.png) | [voir](validation/influence-01/connexion-desktop.png) |
| Page du lien (famille) | [voir](validation/influence-01/lien-mobile.png) | [voir](validation/influence-01/lien-desktop.png) |
| Offre avec remise (famille) | [voir](validation/influence-01/offre-remise-mobile.png) | [voir](validation/influence-01/offre-remise-desktop.png) |

## 7. Aperçus de l'administration

| Écran | Mobile | Desktop |
| --- | --- | --- |
| Synthèse | [voir](validation/influence-01/admin-mobile.png) | [voir](validation/influence-01/admin-desktop.png) |
| Fiche | [voir](validation/influence-01/fiche-mobile.png) | [voir](validation/influence-01/fiche-desktop.png) |
| Nouveau partenaire | [voir](validation/influence-01/nouveau-mobile.png) | [voir](validation/influence-01/nouveau-desktop.png) |
| Réglages | [voir](validation/influence-01/reglages-mobile.png) | [voir](validation/influence-01/reglages-desktop.png) |

En développement : `/pilote/partenaires?screen=espace` (absent du site publié).

## 8. Qualifications

### Nature des preuves

- **U** : tests unitaires et de composants, dépendances simulées.
- **P** : PostgreSQL réel sur base jetable, avec courses parallèles.
- **E** : code applicatif réel sur PostgreSQL jetable, **Stripe simulé**.
- **N** : navigateur réel sur base jetable, **authentification simulée**.
- Aucune preuve n'est une recette réelle : ni Stripe TEST distant, ni Supabase
  B, ni courriel réel n'ont été utilisés.

| Test | Objet | Preuves | Résultat |
| --- | --- | --- | --- |
| T01 | Vente sans partenaire | U P E | Réussi |
| T02 | Code valide | U P E | Réussi |
| T03 | Vente par lien | U P E N | Réussi |
| T04 | Code invalide ou fermé | U P E N | Réussi |
| T05 | Parcours repris | U P | Réussi |
| T06 | Conflit lien et code | U P | Réussi |
| T07 | 17,85 € exactement | U P E N | Réussi |
| T08 | Changement de taux non rétroactif | P E | Réussi |
| T09 | Webhook rejoué | P E | Réussi |
| T10 | Échec, abandon | P | Réussi |
| T11 | Paiement en double, Premium refusé | P | Réussi |
| T12 | Remboursement total | P | Réussi |
| T13 | Remboursement partiel | P | Réussi |
| T14 | Contestation | P | Réussi |
| T15 | Régularisation après versement | P E | Réussi |
| T16 | Isolement entre partenaires | U P N | Réussi |
| T17 | Données familiales | P N | Réussi |
| T18 | Versement, double saisie | U P E | Réussi |
| T19 | Reprise après restauration | U P | Réussi, banc local |
| T20 | Non-régression | U P | Réussi |
| T21 | Suspension sans perte de droits | U P E | Réussi |
| T22 | Accessibilité, mobile et desktop | U N | Réussi |

Risques ajoutés : achat du partenaire pour lui-même, huit enregistrements
simultanés d'un même virement, commission verrouillée pendant un paiement,
programme en panne pendant un paiement, invitation expirée ou remplacée, accès
retiré, adresse inconnue indiscernable d'une adresse connue, formules dans
l'export comptable.

**Parcours navigateur** : 23 contrôles réussis (lien, cookie, invitation, code
faux, espace, adresse falsifiée, administration fermée au partenaire, retrait
d'accès, déconnexion). Le script est un outil de session, non livré.

**T22** : 13 écrans, à 390 et 1 280 px. Aucune anomalie détectée par axe-core
(WCAG 2.2 A et AA), aucun débordement horizontal, focus visible au clavier,
aucun élément interactif sans nom. Non fait : lecteur d'écran, appareils réels.

### Suites complètes, état final

Exécutées en session, Node 24, sur le code livré :

| Contrôle | Résultat |
| --- | --- |
| `npm ci`, `npm run lint` | Réussis ; 0 erreur, 7 avertissements antérieurs |
| `npm test` | 10 334 réussis, 32 ignorés déclarés, 0 échec |
| `npx next typegen`, `npx tsc --noEmit` | Réussis |
| `npm run build` | Réussi |
| `npm run db:test` (PostgreSQL jetable) | 3 001 réussis, 0 échec, plus 152 contrôles INFLUENCE-01 |
| `scripts/db/premium-journal-integration.sh` (S2 et HH1) | Réussi |

Le relevé de départ, sur `main` sans aucun changement, avait montré un échec
isolé et non reproduit : le contrôle C1B « événement futur », sensible à
l'horloge (301 secondes). Il est antérieur à la mission.

La CI GitHub de la PR candidate rejoue ces contrôles de façon indépendante ;
son état fait foi sur la PR.

### Défauts trouvés et corrigés pendant la mission

- Une vente payée dans la même seconde que la déclaration de TVA restait sans
  commission. Corrigé dans la migration, avec un contrôle dédié.
- Le formulaire d'administration échouait à l'affichage. Corrigé.

## 9. Non-régression commerciale et S2

- Fonctions SQL existantes identiques, texte et droits, après les deux
  migrations : commerce, tarification, Premium, HH1 et S2.
- Programme fermé : contrat v2 appelé, aucun champ supplémentaire envoyé.
- Journal des commissions rendu volontairement défaillant : paiement encaissé
  et Premium accordé normalement.
- Suspension, contestation, régularisation : aucun droit ni événement d'accès
  modifié.
- Aucune donnée de partenariat dans le journal Premium. **Les réserves S2
  restent ouvertes : cette mission n'en clôt aucune.**

## 10. Règles de commission

[influence01-regles-commission.md](influence01-regles-commission.md) : calcul,
attribution, cycle de vie, versements, données personnelles, reprise.

## 11. Guide d'exploitation

[influence01-guide-po.md](influence01-guide-po.md). Propositions de contrat et
de fiscalité, à faire valider :
[influence01-cadre-contractuel-fiscal.md](influence01-cadre-contractuel-fiscal.md).

## 12. Branche et PR candidate

Branche `claude/confident-mccarthy-y0gba1`. Le SHA final et la PR sont ceux de
la PR candidate, qui n'est ni fusionnée ni déployée.

## 13. Réserves cumulées

| N° | Réserve | Levée par |
| --- | --- | --- |
| R1 | Stripe réel jamais sollicité : coupons, codes et remise à l'ouverture d'une session | Recette Stripe TEST |
| R2 | La clé Stripe restreinte doit pouvoir écrire coupons et codes promotionnels | PO, avant ouverture |
| R3 | Envoi réel du code à 6 chiffres non testé | Recette, avec un GO courriel |
| R4 | Régime de TVA à déclarer ; aucun code activable avant | PO et expert-comptable |
| R5 | TVA de destination pour les familles d'autres pays non traitée | Expert-comptable |
| R6 | Après restauration : versements, décisions et conditions postérieurs à la sauvegarde à ressaisir | Export mensuel conservé hors de HERITAGE |
| R7 | Reprise éprouvée sur banc local seulement | Exercice S2 distant |
| R8 | Un changement de taux avec le même code crée une très courte interruption du code | Acceptée ; le faire en heure creuse |
| R9 | Espace partenaire en français seulement | Lot ultérieur, si besoin |
| R10 | Lecteur d'écran et appareils réels non testés | Recette PO |
| R11 | Effacement d'un ancien partenaire non automatisé | Décision de conservation |
| R12 | Cookie et textes juridiques non validés | Avocat |
| R13 | « Roadmap maître V10.0 » absente du dépôt : non lue | Transmission par la PO |
| R14 | État de Supabase B, de Stripe et des alertes non vérifié à distance ; 104 migrations constatées dans le dépôt seulement | Contrôle avant application |
| R15 | Réserves S2 antérieures inchangées | Chantier S2 |

## 14. Arbitrages restants

1. **Régime de TVA de HERITAGE** : assujettie à 20 % (17,85 €) ou en franchise
   (21,42 €) ?
2. **Validation** : manuelle, ou automatique après 30 jours ?
3. **Versement** : mensuel, avec un seuil de 50 € ?
4. **Partenaires** : professionnels immatriculés seulement ?
5. **Solde négatif** en fin de partenariat : abandonné ou réclamé ?
6. **Durée du code** retenu pour un hommage : 90 jours conviennent-ils ?

Aucun ne bloque la relecture de la PR. Le premier bloque l'activation d'un code.

## 15. Respect des interdictions

Aucune modification de Supabase B, aucune fusion, aucun déploiement Netlify,
aucune activation Stripe LIVE, aucun mécanisme Stripe distant réactivé, aucun
courriel envoyé, aucune notification famille, aucune surveillance réactivée,
aucun versement, aucune dépense. Les commits portent `[skip netlify]`.

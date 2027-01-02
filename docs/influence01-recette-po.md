# INFLUENCE-01 — Recette pas à pas

Pour la fondatrice. Une heure environ. **Ne commencez qu'après le GO de QG** et
sur l'adresse de recette qu'il vous donnera.

Tout est fictif : le partenaire, les ventes, le virement. Stripe est en mode
TEST : aucune carte n'est débitée.

## Avant de commencer

**Fait par QG, pas par vous :**

- [ ] base de recette séparée de la vraie (voir « Où faire la recette ») ;
- [ ] `HERITAGE_PARTNERS=enabled` sur le site de recette seulement ;
- [ ] clé Stripe restreinte TEST, avec l'écriture sur les coupons et les codes ;
- [ ] courriel de connexion contenant un code à 6 chiffres ;
- [ ] régime simulé inscrit dans la base de recette, document indiqué :
  « RECETTE, simulation, sans valeur fiscale ».

**À avoir sous la main :** deux adresses e-mail à vous (une pour le partenaire
fictif, une pour la famille), votre téléphone, votre code de double
authentification.

**Trois règles :**

1. Un montant différent de celui attendu : arrêtez-vous, faites une capture,
   prévenez QG.
2. Ne saisissez jamais de vraies coordonnées de partenaire.
3. Ne faites **aucun vrai virement**.

## Les quatorze étapes

### A. Le partenaire (administration)

| N° | Ce que vous faites | Ce que vous devez voir | OK |
| --- | --- | --- | --- |
| 0 | Partenaires › Réglages du programme. Validation automatique : **0**. Versement à partir de : **20**. Enregistrer les réglages | Les deux valeurs sont gardées | ☐ |
| 1 | Nouveau partenaire. Nom : « Recette Fictive ». E-mail : votre première adresse. Code : `RECETTE10`. Remise 10, commission 20. **Décocher** « Activité déclarée en France ». Nom déclaré : « Recette Fictive ». Numéro : `RECETTE-0001`. Adresse : « Adresse fictive ». Créer le partenaire | La fiche s'ouvre, « En préparation » | ☐ |
| 2 | Identité professionnelle. Écrire « RECETTE, vérification fictive ». Confirmer la vérification | L'identité est vérifiée | ☐ |
| 3 | Activer ce code | Le code et le lien s'affichent | ☐ |

### B. Son espace (votre téléphone)

| N° | Ce que vous faites | Ce que vous devez voir | OK |
| --- | --- | --- | --- |
| 4 | Dans la fiche, « Préparer l'invitation », puis « Copier l'invitation ». L'ouvrir sur le téléphone. Saisir le code à 6 chiffres reçu | « Bonjour Recette Fictive », aucune vente | ☐ |

### C. La famille (navigation privée)

| N° | Ce que vous faites | Ce que vous devez voir | OK |
| --- | --- | --- | --- |
| 5 | Ouvrir le lien du partenaire, « Commencer avec cette remise ». Créer un hommage fictif, puis choisir l'Hommage Premium | L'offre rappelle le code `RECETTE10` | ☐ |
| 6 | Lire le prix | 119 € barré, **107,10 €** : remise de **11,90 €** | ☐ |
| 7 | Payer avec la carte d'essai `4242 4242 4242 4242`, une date future, trois chiffres au choix | **107,10 €** payés, l'hommage devient Premium | ☐ |

### D. La commission

| N° | Ce que vous faites | Ce que vous devez voir | OK |
| --- | --- | --- | --- |
| 8 | Administration, fiche du partenaire | Commission **21,42 €** (sous l'hypothèse simulée « sans TVA ») | ☐ |
| 9 | Recharger l'espace sur le téléphone | Une vente, 21,42 €, **sans aucun nom de famille** | ☐ |
| 10 | Administration › Partenaires | Une vente attribuée, 107,10 € encaissés | ☐ |
| 11 | Relire les ventes, puis recharger la fiche | La commission est « Validée » : les 30 jours sont simulés par le réglage à 0 | ☐ |

### E. Le versement, puis le remboursement

| N° | Ce que vous faites | Ce que vous devez voir | OK |
| --- | --- | --- | --- |
| 12 | Ouvrir la partie Versements de la fiche | « Les versements sont suspendus… ». Suivre la marche à suivre, en écrivant « RECETTE, aucun virement réel ». Puis enregistrer 21,42 €, référence `RECETTE-SANS-VIREMENT` : enregistré, solde 0,00 € | ☐ |
| 13 | QG rembourse les 107,10 € dans Stripe TEST. Attendre cinq minutes | La vente passe à « À régulariser » | ☐ |
| 14 | Lire la fiche et l'espace | Le versement de 21,42 € est **toujours visible**, solde **− 21,42 €**, à déduire ensuite | ☐ |

**Pour finir** : remettre **30** jours et **50** €, puis enregistrer. Dans la
fiche, Terminer définitivement (motif « RECETTE »). Le lien du partenaire doit
répondre « Ce lien n'est plus actif ».

## Simuler les trente jours

On ne touche ni à l'horloge, ni aux données. Le délai est un **réglage prévu** :
à 0 jour, la vente suivante est validée au prochain passage de la tâche, ou tout
de suite avec « Relire les ventes ».

- Le réglage doit être posé **avant** l'achat : chaque vente garde son délai.
- Il vaut pour tout le programme. Il ne se change donc que dans la base de
  recette, jamais sur le site ouvert aux familles.
- La règle des trente jours réels, et le refus au vingt-neuvième, sont déjà
  prouvés localement.

## Où faire la recette : un choix à confirmer

| Option | Avantage | Inconvénient |
| --- | --- | --- |
| **A. Base de recette séparée** (recommandée) | Rien ne reste en production ; la simulation fiscale n'y entre jamais | Une copie Supabase, dont le coût est affiché avant confirmation : **GO de dépense nécessaire** |
| B. Base officielle, Stripe TEST | Aucune base à créer | La simulation fiscale resterait **pour toujours** dans la base officielle, l'historique ne s'effaçant pas. Contraire à votre consigne, sauf nouvelle décision |

Protection déjà prouvée : une confirmation inscrite en TEST n'ouvre **jamais** le
programme en conditions réelles. Les deux environnements sont séparés en base.

## Ranger après la recette

Sous autorisation distincte de QG :

1. Partenaire terminé : ses codes se ferment chez Stripe tout seuls. Vérifier
   qu'aucun code `RECETTE…` n'est resté actif dans Stripe TEST.
2. Retirer `HERITAGE_PARTNERS` du site de recette.
3. Option A : supprimer la copie Supabase.
4. Option B : les lignes de recette **restent**, l'historique comptable étant
   en ajout seul. Elles ne comptent ni dans les ventes réelles, ni dans les
   exports réels.

## Ce qui est déjà prouvé, ce qui reste à voir

| | Étapes | État |
| --- | --- | --- |
| Déjà qualifié avant cette mission | 1 à 3, 5 à 10, 12 à 14 | Local, Stripe simulé |
| Nouveau, local | Les 14 étapes enchaînées, délai simulé, neutralisation | Réussi, Stripe simulé |
| Stripe TEST distant | 3, 5, 6, 7, 13 | **Jamais fait** |
| Courriel réel | 4 | **Jamais fait** |
| Appareil réel | 4, 5, 6, 9 | **Jamais fait** ; navigateur d'essai seulement |
| Soumis à un GO ultérieur | Toute la recette | Attend QG |

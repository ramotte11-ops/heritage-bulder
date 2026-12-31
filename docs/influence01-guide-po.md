# INFLUENCE-01 — Guide d'exploitation

Pour la fondatrice. Tout se fait dans **Administration › Partenaires**. Chaque
modification demande un code de double authentification récent.

## Avant le premier partenaire (une fois)

1. **Réglages du programme** : déclarer le régime de TVA de HERITAGE. Sans lui,
   aucun code ne peut être activé.
2. Vérifier la remise et la commission proposées (10 % et 20 %).
3. Choisir la validation : manuelle (par défaut) ou après un nombre de jours.

## Ajouter un partenaire

1. **Nouveau partenaire** : nom affiché, adresse e-mail, code, remise,
   commission. Le code doit être court et sans ambiguïté, par exemple
   `CAMILLE10`.
2. **Activer ce code**. Le code et le lien fonctionnent aussitôt.
3. **Préparer l'invitation**, puis **Copier l'invitation** et l'envoyer
   soi-même. Elle s'affiche **une seule fois**, sert une fois et dure 7 jours.
   HERITAGE n'envoie pas ce message.
4. La personne ouvre le lien, reçoit un code à 6 chiffres à l'adresse de sa
   fiche et arrive dans son espace.

Invitation perdue : en préparer une autre. L'ancienne cesse de fonctionner.

## Chaque mois

1. Ouvrir la fiche, regarder les ventes **en attente**.
2. Cocher les ventes correctes, **Valider la sélection**.
3. Dans **Enregistrer un versement**, lire « Montant dû pour cette sélection ».
4. Faire **d'abord** le virement depuis la banque.
5. Revenir, saisir la date et la référence du virement, **Enregistrer**.
6. **Exporter pour la comptabilité** et conserver le fichier hors de HERITAGE.

Ne jamais inscrire de coordonnées bancaires dans une note ou une référence.

## Situations courantes

| Situation | À faire |
| --- | --- |
| Changer le taux ou le code | Modifier la fiche, enregistrer, puis **Appliquer les nouvelles conditions**. Les ventes passées ne changent pas |
| Mettre en pause | **Suspendre**, avec un motif. Lever la pause : activer de nouveau |
| Fin du partenariat | **Terminer définitivement**. Les commissions acquises restent à payer |
| Retirer l'accès à l'espace | **Retirer l'accès**. Effet immédiat, commissions inchangées |
| Vente douteuse | **Écarter**, avec un motif. Réversible |
| Vente remboursée après versement | Rien : la déduction est proposée au versement suivant |
| Montant refusé à l'enregistrement | Une vente a changé entre-temps. Recharger la page, relire le montant |
| Versement mal saisi | **Annuler cet enregistrement**, avec un motif, puis ressaisir |
| « N ventes attendent la mise à jour » | **Relire les ventes**. Jamais de doublon |
| « N anciens codes restent à fermer » | **Relire les ventes**. Le code est refermé chez Stripe |

## Après une restauration de la base

1. Laisser finir la reprise des droits Premium, puis celle des paiements.
2. Cliquer **Relire les ventes**.
3. Comparer avec le dernier export comptable et ressaisir les versements
   manquants, avec leurs dates et références d'origine.

## Ce que le programme ne fait jamais

Virer de l'argent, envoyer un courriel de sa propre initiative, modifier un
droit Premium, montrer une famille à un partenaire.

## Ouverture en ligne (opération technique, soumise à un GO distinct)

1. Appliquer les deux migrations, dans l'ordre.
2. Donner à la clé Stripe **restreinte** l'écriture sur les coupons et les
   codes promotionnels.
3. Vérifier que le modèle de courriel de connexion Supabase contient bien le
   code à 6 chiffres. Aucune adresse de retour n'est à ajouter.
4. Poser `HERITAGE_PARTNERS=enabled` et redéployer.
5. Faire la recette avec Stripe TEST et un partenaire fictif.

Retour arrière : retirer la variable et redéployer. Tout disparaît côté public,
les données restent. Désactiver aussi les codes encore actifs chez Stripe.

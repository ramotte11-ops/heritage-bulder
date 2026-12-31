# INFLUENCE-01 — Guide d'exploitation

Pour la fondatrice. Tout se fait dans **Administration › Partenaires**. Chaque
modification demande un code de double authentification récent.

## Avant le premier partenaire (une fois)

1. **Réglages du programme › Régime de TVA** : une fois la franchise confirmée
   par le comptable, inscrire le taux (0), la date et le document. Sans cette
   confirmation, aucun partenaire ne peut être activé.
2. Vérifier les règles proposées : remise 10 %, commission 20 %, validation à
   30 jours, versement à partir de 50 €, code conservé 90 jours.

## Ajouter un partenaire

1. **Nouveau partenaire** : nom affiché, adresse e-mail, code court
   (`CAMILLE10`), remise, commission, et identité professionnelle (nom déclaré,
   SIRET, adresse de facturation). Ne demander ni pièce d'identité, ni RIB.
2. **Identité professionnelle** : ouvrir le lien vers l'Annuaire des
   Entreprises, vérifier que l'activité est en cours et au bon nom, puis
   **Confirmer la vérification**.
3. **Activer ce code**. Le code et le lien fonctionnent aussitôt.
4. **Préparer l'invitation**, puis la copier et l'envoyer soi-même. Elle
   s'affiche **une seule fois**, sert une fois et dure 7 jours.
5. La personne ouvre le lien, reçoit un code à 6 chiffres à l'adresse de sa
   fiche et arrive dans son espace.

## Chaque mois

Les commissions se valident seules à 30 jours. Il reste :

1. Ouvrir **Partenaires**. La liste **À rémunérer** dit qui payer, et combien.
2. Ouvrir la fiche. Lire « Montant dû pour cette sélection ».
3. Faire **d'abord** le virement depuis la banque.
4. Saisir la date et la référence, comparer avec le relevé bancaire, cocher la
   case, **Enregistrer ce versement**. Le partenaire le voit aussitôt.
5. **Exporter pour la comptabilité** et conserver le fichier **hors de
   HERITAGE**.

Les soldes sous 50 € apparaissent comme « reportés » : rien à faire.

**Tout premier versement** : HERITAGE affiche « Versements suspendus ». C'est
prévu. Suivre les trois étapes affichées, puis confirmer.

## Situations courantes

| Situation | À faire |
| --- | --- |
| Changer le taux ou le code | Modifier la fiche, enregistrer, puis **Appliquer les nouvelles conditions**. Les ventes passées ne changent pas |
| Mettre en pause | **Suspendre**, avec un motif. Lever la pause : activer de nouveau |
| Fin du partenariat | **Terminer définitivement**. Le solde restant apparaît en « règlement final », même sous 50 € |
| Retirer l'accès à l'espace | **Retirer l'accès**. Effet immédiat, commissions inchangées |
| Vente douteuse | La cocher, **Écarter**, avec un motif. Réversible |
| Vente « Vérification du paiement en cours » | Contrôler le paiement dans Ventes, puis **Valider la sélection** avec un motif, ou écarter |
| Vente contestée ou en cours de remboursement | Rien : elle reprend seule |
| Vente remboursée après versement | Rien : la déduction est automatique |
| Solde négatif | Rien : déduit des commissions suivantes. À titre exceptionnel, **Renoncer à cette somme** ou **Enregistrer une somme rendue**, avec un motif |
| « identité à vérifier » sur un partenaire actif | Son SIRET ou son nom a changé : refaire la vérification |
| Changement de régime de TVA | Réglages : enregistrer la nouvelle confirmation le jour même. Les ventes passées ne changent pas |
| Montant refusé à l'enregistrement | Une vente a changé entre-temps. Recharger la page |
| Versement mal saisi | **Annuler cet enregistrement**, avec un motif, puis ressaisir |
| « N ventes attendent la mise à jour » ou « anciens codes à fermer » | **Relire les ventes**. Jamais de doublon |

## Après une restauration de la base

HERITAGE **suspend les versements** tout seul. Ne rien virer avant d'avoir fini.

1. Laisser finir la reprise des droits Premium, puis celle des paiements.
2. Sur le relevé bancaire, relever les virements aux partenaires.
3. Pour chaque virement absent d'une fiche : **Ressaisir un ancien virement**,
   avec sa date, sa référence et son montant réels.
4. Vérifier les partenaires, conditions, renonciations et confirmation fiscale
   créés depuis la sauvegarde ; réenregistrer ceux qui manquent.
5. **Confirmer et ouvrir les versements**.

Le dernier export aide, mais il ignore les virements faits après lui : seul le
relevé bancaire fait foi.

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

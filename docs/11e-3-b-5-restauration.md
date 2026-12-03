# HERITAGE — fermeture définitive et restauration 11-E.3-B.5

## Contrat et limites

L’action familiale prépare la fermeture en utilisant l’autorisation déjà établie par 11-C. La base archive l’hommage et réserve son identité dans la même transaction. La file de purge ne reçoit l’opération qu’après la création conditionnelle du reçu chiffré, sa relecture forte et la finalisation SQL. L’ancien appel de confirmation reçoit un refus du nouveau schéma. Les autres opérations 11-B, 11-C et les contrats photo/vidéo conservent leurs entrées habituelles.

Le rejet, une réponse perdue ou une erreur du registre laisse la demande en attente. L’identifiant d’intention devient l’identifiant durable et aucune nouvelle preuve OTP n’est requise. L’action familiale et le balayage horaire existant peuvent reprendre la première opération non finalisée. Un seul rang non finalisé est attribué à la fois. Une indisponibilité ou une divergence à ce rang arrête le préfixe et requiert une intervention, sans réattribution du rang. Le reçu déjà scellé conserve ses octets aux reprises. La clé Blobs est le couple époque/rang, sans slug. Les corrélations vidéo recueillies sont chiffrées. Elles aident au rapprochement et ne prouvent pas à elles seules que l’inventaire réel est complet.

La famille reçoit une seule confirmation dans le parcours ou à son retour dans l’espace familial. Une tentative du worker ne produit aucun courriel. Une consommation de confirmation dont la réponse est perdue est traitée au plus une fois. Le rejeu après sinistre ne réémet pas les confirmations d’une époque restaurée. L’activation du lot exige l’arbitrage sur ce comportement de récupération. Il n’existe aucune notification à la fin de la purge.

Le projet Supabase restauré ne fournit aucune preuve de fraîcheur pour le registre. Une lecture forte et une chaîne valide prouvent ce qui est présent jusqu’à une borne connue. L’opérateur doit conserver hors du périmètre restauré la borne signée obtenue du dernier état source encore vérifiable. Une perte de la source sans une telle borne maintient le service fermé, y compris si Blobs renvoie un préfixe cohérent. Le budget projeté de 45 USD par mois suppose les offres Pro prévues et exclut taxes, médias et dépassements.

## Mise en place à valider avant ouverture

- Appliquer les deux migrations additives selon leur ordre, hors trafic lorsqu’il faut empêcher l’ancien chemin de confirmation, et conserver la possibilité de remonter à leurs versions. Initialiser l’époque une seule fois avec `initialize_memorial_deletion_register_v1`, après constat opérateur de l’absence de fermetures historiques hors registre. La fonction refuse un registre déjà initialisé et tout hommage déjà fermé sans procédure historique. Un historique préexistant impose un rapprochement et une importation validés avant activation.
- Séparer la clé AES-256-GCM et la clé privée Ed25519 opérateur. La clé de signature privée reste hors du runtime et des copies à restaurer. Conserver la clé de déchiffrement de toute époque admissible. Valider le plan de rotation et de récupération avant la première fermeture réelle. La clé publique, l’identifiant d’incident et le permis signé sont des paramètres opérationnels hors du dump PostgreSQL.
- Qualifier Netlify Blobs Pro sur données de recette, dans la région configurée `eu-central-1`. Vérifier création conditionnelle concurrente, lecture forte, durée de vie du magasin, droit minimum du jeton, capacité de récupération, absence d’accès des previews ou anciens déploiements, latence, crédits et quota. Garder les identifiants uniquement côté serveur et dans le contexte autorisé.
- Vérifier Supabase Pro, les sauvegardes quotidiennes, les sept jours, la recette Auth, les paramètres et secrets à reconstituer. La sauvegarde PostgreSQL ne contient pas les octets Storage ou Mux. Aucun moteur de sauvegarde additionnel n’est inclus.
- Vérifier le verrou d’ingress **avant** de pointer le domaine sur une base restaurée. Le runtime de production sert 503 sans permis signé correspondant à l’identifiant d’incident courant et à l’URL Supabase. L’opérateur doit contrôler aussi les anciens déploiements, domaines/aliases, tâches directes, API Supabase et accès fournisseur qui échappent au proxy Next. Isoler la cible du trafic et des anciens secrets, traiter les caches et liens déjà délivrés, et ne réintroduire les intégrations qu’après validation. Les contrôles réels du fournisseur et de l’ingress restent des prérequis.

## Restauration planifiée

1. Fermer l’ingress hors base et affecter un nouvel identifiant d’incident externe. Retirer le permis de l’incident précédent, bloquer l’accès direct à la cible et confirmer la suspension des tâches, webhooks et écritures. Préparer une cible isolée des secrets et fournisseurs de production. Si le point choisi précède les migrations B.5, les appliquer sur la cible isolée après restauration. Si le point précède l’initialisation du registre, initialiser la cible avec l’époque figurant dans la preuve indépendante avant le rejeu. Toute fermeture héritée hors registre bloque l’initialisation.
2. Sur la base source encore en service interne, résoudre les opérations déjà autorisées avec `settle`, une tentative par appel, sans relancer la purge ni envoyer de confirmation à la famille. Le gel SQL refuse une opération non finalisée. Avant tout retour arrière de la source, capturer et signer le dernier rang et son empreinte. Conserver le jeton dans le dossier chiffré de l’incident, hors base et hors GitHub. Si la dernière borne ne peut pas être établie, arrêter ici.
3. Vérifier la borne et les reçus chiffrés en lecture forte jusqu’au rang signé, puis le rang suivant. Toute lacune, divergence ou clé indisponible bloque. Exécuter le rejeu transactionnel opérateur sur la cible encore fermée. Il conserve les dates, réserve les anciennes adresses et identifiants, et ne réarme pas les dossiers déjà rejoués dans le même incident. Un hommage absent de l’archive n’est pas republié ni recréé.
4. Recenser les éventuelles ressources résiduelles. Pour les hommages présents, utiliser les réconciliations existantes. Pour les absents, `inventory` produit un fichier opérateur privé contenant les préfixes Storage et les corrélations Mux du registre. Vérifier l’appartenance et les références partagées avant toute décision. Une campagne sur des fournisseurs réels, leur inventaire tardif et le traitement des cas ambigus restent à valider. Vérifier les accès anonymes, familiaux, API et anciens liens, la préservation des autres familles, la reprise des événements et les droits commerciaux.
5. Le responsable de reprise atteste ces contrôles. Si la cible Supabase change, vérifier que les clients publics et les fonctions pointent vers elle. Reconstruire les ressources publiques qui incorporent l’ancienne URL. Générer le permis signé de l’incident pour la cible, puis l’installer par le canal d’exploitation et lever l’isolement en dernier. Les contrôles opérateur et le permis indépendant gouvernent la réouverture. Aucune commande de réouverture n’est exposée à l’interface administrative.

## Commande opérateur

Node 24 et `psql` sont nécessaires. Le script exige une connexion PostgreSQL directe dont le nom DNS correspond au projet et dont le TLS utilise `sslmode=verify-full`. Les variables de connexion et les clés ne sont jamais fournies dans les arguments ni imprimées. Les paramètres sont décrits dans `.env.example`. Exécuter l’outil uniquement depuis l’environnement opérateur approuvé, après vérification de la cible. Les noms de fichiers ci-dessous sont des exemples de chemins privés.

```sh
# Source sous gel, HERITAGE_RECOVERY_SOURCE_FROZEN égal à l’identifiant d’incident vérifié.
node scripts/db/deletion-recovery.mjs settle
node scripts/db/deletion-recovery.mjs cut > /chemin/prive/incident.cut
# Cible isolée, HERITAGE_RECOVERY_CUT_FILE indique le fichier de preuve indépendant.
node scripts/db/deletion-recovery.mjs replay
# Sortie technique locale. HERITAGE_RECOVERY_INVENTORY_FILE indique une destination privée protégée.
node scripts/db/deletion-recovery.mjs inventory
# Après vérification réelle des accès, HERITAGE_RECOVERY_ACCESS_VERIFIED égale l’incident.
node scripts/db/deletion-recovery.mjs release > /chemin/prive/incident.release
```

L’écriture du permis est hors sauvegarde. Sans cette étape contrôlée, le service reste en maintenance. L’opérateur ne signe pas une borne relue dans une sauvegarde plus ancienne ou déduite d’un listing Blobs.

## Contrat Chef 12

`readAdminMaintenanceStatus` est une lecture serveur authentifiée réservée à l’administration. Le contrat porte `observedAt` et, pour chaque observation, `status`, `verifiedAt` et `value`. Les sauvegardes sans preuve fournisseur sont grises. Le dernier rang vérifié et sa date désignent la preuve de reprise, indépendamment des fermetures plus récentes. Les décomptes de la base distinguent fermetures en attente, purges ouvertes, terminées et dossiers en anomalie. Un verrou fermé faute de permis produit une observation rouge. La page applicative reste elle-même fermée pendant l’incident. Le contrôle opérateur externe et le statut typé permettent une intégration Chef 12 sans ajouter d’accès de contournement. Aucune identité ni action sensible ne fait partie du contrat.

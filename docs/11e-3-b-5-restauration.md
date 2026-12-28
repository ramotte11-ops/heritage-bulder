# HERITAGE — fermeture définitive et restauration 11-E.3-B.7-R1

## Contrat et limites

L’action familiale prépare la fermeture en utilisant l’autorisation déjà établie par 11-C. La base archive l’hommage et réserve son identité dans la même transaction. La nouvelle entrée `prepare_memorial_deletion_v2` exige une époque initialisée, non gelée et une empreinte de configuration qualifiée par l’opérateur. Les anciennes entrées de confirmation et de préparation sont désarmées. La file de purge ne reçoit l’opération qu’après la création conditionnelle du reçu chiffré, sa relecture forte et la finalisation SQL.

Une configuration initiale absente ou divergente bloque la préparation avant le retrait de l’hommage. Après qualification, une panne temporaire ou une réponse perdue du fournisseur laisse la demande en attente. L’identifiant d’intention devient l’identifiant durable. L’action familiale et le balayage horaire existant peuvent reprendre la première opération non finalisée, avec une tentative bornée par appel. Un seul rang non finalisé est attribué à la fois et le reçu déjà scellé conserve ses octets aux reprises. Une divergence attestée bloque les reprises jusqu’à intervention opérateur. La clé Blobs est le couple époque/rang, sans slug. Les corrélations vidéo chiffrées aident au rapprochement et demandent une vérification d’inventaire supplémentaire.

La confirmation reste consommable une fois. Le propriétaire authentifié peut retrouver jusqu’à vingt résultats dans l’espace familial et consulter une opération précise par son identifiant opaque. La lecture retourne le statut et les dates avec vérification de l’identité et du propriétaire à chaque appel. Elle ne modifie aucun état et ne demande aucun OTP. Le rejeu reconstitue un résultat finalisé si le point restauré contient encore l’hommage et prouve son propriétaire. Les identités terminales absentes du point restauré sont réservées sans réassociation familiale. Aucune notification supplémentaire n’est émise.

Le projet Supabase restauré ne fournit aucune preuve de fraîcheur pour le registre. Une lecture forte et une chaîne valide prouvent ce qui est présent jusqu’à une borne connue. L’opérateur doit conserver hors du périmètre restauré la borne signée obtenue du dernier état source encore vérifiable. Une perte de la source sans une telle borne maintient le service fermé, y compris si Blobs renvoie un préfixe cohérent. Le budget projeté de 45 USD par mois suppose les offres Pro prévues et exclut taxes, médias et dépassements.

## Mise en place à valider avant ouverture

- Appliquer hors trafic et après arrêt des anciens processus de nettoyage les migrations `20261205100000_chef11_11e3b5_deletion_register.sql`, `20261205101000_chef11_11e3b5_verified_recovery.sql`, `20261205102000_chef11_11e3b6_deletion_consolidation.sql` et `20261205103000_chef11_11e3b7_r7_cleanup_acknowledgement.sql`, dans cet ordre. Initialiser l’époque une seule fois avec `initialize_memorial_deletion_register_v1`, après constat opérateur de l’absence de fermetures historiques hors registre. Un historique préexistant impose un rapprochement et une importation validés avant activation.
- Séparer la clé AES-256-GCM et la clé privée Ed25519 opérateur. La clé de signature privée reste hors du runtime et des copies à restaurer. Conserver la clé de déchiffrement de toute époque admissible. Valider le plan de rotation et de récupération avant la première fermeture réelle. La clé publique, l’identifiant d’incident et le permis signé sont des paramètres opérationnels hors du dump PostgreSQL.
- Qualifier Netlify Blobs Pro sur données de recette, dans la région configurée `eu-central-1`. Vérifier création conditionnelle concurrente, lecture forte, durée de vie du magasin, accès natif limité à la production avec écriture par le seul déploiement publié, capacité de récupération, absence d’accès des previews ou anciens déploiements, latence, crédits et quota. Le runtime ne détient aucun identifiant Netlify (voir « Accès au registre »).
- Après ces contrôles, exécuter `qualify` sur la base isolée pour enregistrer l’empreinte qui lie époque, magasin, région, site, clé de chiffrement et mode d’accès natif. Elle ne contient aucun identifiant d’accès : l’accès injecté par Netlify ne demande ni renouvellement ni requalification. L’outil vérifie en lecture forte le rang confirmé et le rang suivant. Tout changement d’époque, de site ou de clé requiert une nouvelle qualification avec ingress suspendu, file réglée et confirmation de la capacité d’écriture.
- Vérifier Supabase Pro, les sauvegardes quotidiennes, les sept jours, la recette Auth, les paramètres et secrets à reconstituer. La sauvegarde PostgreSQL ne contient pas les octets Storage ou Mux. Aucun moteur de sauvegarde additionnel n’est inclus.
- Vérifier le verrou d’ingress **avant** de pointer le domaine sur une base restaurée. Le runtime de production sert 503 sans permis signé correspondant à l’identifiant d’incident courant et à l’URL Supabase. L’opérateur doit contrôler aussi les anciens déploiements, domaines/aliases, tâches directes, API Supabase et accès fournisseur qui échappent au proxy Next. Isoler la cible du trafic et des anciens secrets, traiter les caches et liens déjà délivrés, et ne réintroduire les intégrations qu’après validation. Les contrôles réels du fournisseur et de l’ingress restent des prérequis.

## Restauration planifiée

1. Fermer l’ingress hors base et affecter un nouvel identifiant d’incident externe. Retirer le permis de l’incident précédent, bloquer l’accès direct à la cible et confirmer la suspension des tâches, webhooks et écritures. Préparer une cible isolée des secrets et fournisseurs de production. Si le point choisi précède les migrations B.5 ou B.6, les appliquer sur la cible isolée après restauration. Si le point précède l’initialisation du registre, initialiser la cible avec l’époque figurant dans la preuve indépendante avant le rejeu. Toute fermeture héritée hors registre bloque l’initialisation.
2. Sur la base source encore en service interne, résoudre les opérations déjà autorisées avec `settle`, une tentative par appel, sans relancer la purge ni envoyer de confirmation à la famille. Le gel SQL refuse une opération non finalisée. Avant tout retour arrière de la source, capturer et signer le dernier rang et son empreinte. Conserver la borne signée dans le dossier chiffré de l’incident, hors base et hors GitHub. Si la dernière borne ne peut pas être établie, arrêter ici.
3. Vérifier la borne et les reçus chiffrés en lecture forte jusqu’au rang signé, puis le rang suivant. Toute lacune, divergence ou clé indisponible bloque. Exécuter le rejeu transactionnel opérateur sur la cible encore fermée. Il conserve les dates, réserve les anciennes adresses et identifiants, et ne réarme pas les dossiers déjà rejoués dans le même incident. Un hommage absent de l’archive n’est pas republié ni recréé.
4. Recenser les éventuelles ressources résiduelles. Pour les hommages présents, utiliser les réconciliations existantes. Pour les absents, `inventory` produit un fichier opérateur privé contenant les préfixes Storage et les corrélations Mux du registre. Vérifier l’appartenance et les références partagées avant toute décision. Une campagne sur des fournisseurs réels, leur inventaire tardif et le traitement des cas ambigus restent à valider. Vérifier les accès anonymes, familiaux, API et anciens liens, la préservation des autres familles, la reprise des événements et les droits commerciaux.
5. Le responsable de reprise atteste ces contrôles et qualifie le registre sur la cible rejouée. Si la cible Supabase change, vérifier que les clients publics et les fonctions pointent vers elle. Reconstruire les ressources publiques qui incorporent l’ancienne URL. Générer le permis signé de l’incident pour la cible, puis l’installer par le canal d’exploitation et lever l’isolement en dernier. Les contrôles opérateur et le permis indépendant gouvernent la réouverture. Aucune commande de réouverture n’est exposée à l’interface administrative.

## Ce que couvrent les sauvegardes (relevé corrigé le 28 décembre 2026)

**Supabase B est sur le forfait Free : aucune sauvegarde automatique n'existe.** La seule sauvegarde de la base est celle
faite à la main avec `scripts/db/sauvegarde-supabase.mjs` (`docs/sauvegarde-manuelle-supabase.md`). La colonne « automatique »
décrit ce qu'apporterait l'offre Pro.

| Contenu | Emplacement | Sauvegarde automatique (offre Pro seulement) | Après une restauration |
|---|---|---|---|
| Textes, réglages, univers, cadrages, versions publiées, messages, gestes | Base Supabase | Quotidienne, sept jours | Reviennent à l'heure de la sauvegarde. Jusqu'à 24 heures de travail perdues |
| Comptes des familles et connexions | Base Supabase, schéma `auth` | Idem | Reviennent |
| Droits Premium, dates, cadeaux | Base Supabase **et** journal Netlify Blobs | Idem, plus le journal en continu | Rendus à leur date d'origine, même postérieurs à la sauvegarde |
| Suppressions définitives | Base **et** registre Netlify Blobs chiffré | Idem, plus le registre en continu | Rejouées : un hommage supprimé ne réapparaît pas |
| **Photographies** | Supabase Storage, compartiment `memorial-media` | **Aucune.** La sauvegarde ne contient que leur liste | Toujours là si la base seule est en cause. Un fichier effacé ne revient pas |
| **Vidéos** | Mux | **Aucune copie chez nous** | Idem |
| Compositions calculées | Netlify Blobs | Inutile | Recalculées |
| Code, décors, migrations | GitHub | Historique complet | Reconstruits |

Restaurer une sauvegarde répare donc la base, pas un compartiment de photographies perdu. Une seconde copie des
photographies serait un mécanisme nouveau, avec un coût et une règle de suppression à garantir : décision PO, voir
`docs/qg-qual-01-finalisation.md`. [Sauvegardes Supabase](https://supabase.com/docs/guides/platform/backups) ·
[Restaurer dans un nouveau projet](https://supabase.com/docs/guides/platform/clone-project)

Pour répéter une restauration sans fermer le site ni geler la base source : `docs/s2-journal-premium.md` § 8.4. Ne jamais
lancer `cut` sur la production pour un essai.

## Accès au registre

Le runtime atteint le registre avec l’accès Blobs que Netlify injecte à chaque exécution de fonction, y compris le gestionnaire Next.js et `media-sweep`. Aucun identifiant n’est stocké ni renouvelé. Avant toute requête, il exige le site `HERITAGE_DELETION_BLOBS_SITE`, le contexte `production` et le point d’accès non mis en cache. Seul le déploiement de production publié ajoute un reçu. Un déploiement de production verrouillé ou ancien peut seulement relire, ce qui permet la vérification avant publication. Il ne réclame aucune opération. Les previews, branch deploys et exécutions locales n’ont aucun accès.

L’outil opérateur s’exécute hors de Netlify. `qualify`, `settle`, `resolve`, `replay`, `inventory` et `release` lisent ou écrivent le registre avec `HERITAGE_RECOVERY_BLOBS_TOKEN`. Cet accès est créé par le titulaire du compte Netlify pour une intervention, avec la durée la plus courte proposée. Il est exporté dans le seul terminal opérateur, puis révoqué à la fin de l’intervention. Il n’est jamais placé dans Netlify, dans le dépôt ou dans le dossier d’incident. `cut` et les commandes d’admission n’en ont pas besoin. Aucune opération courante n’exige d’intervention humaine.

Deux vues réservées aux administrateurs, en lecture seule, s’ouvrent sur le site ou sur l’adresse permanente d’un déploiement de production :
- `/admin/maintenance` donne l’état du registre, lu par l’accès natif du déploiement (`head-read-verified` attendu), ainsi que l’état de la file et de la reprise.
- `/admin/maintenance/requalification` sert au passage à l’accès natif (Chef 15, B3). Le déploiement calcule lui-même l’empreinte native : la clé ne quitte pas le runtime. Il vérifie :
  - que la variable de l’ancien jeton reproduit exactement l’empreinte historique, grâce à la fonction d’état existante ;
  - le reçu de tête et l’absence du rang suivant, par lecture forte.

  Le résultat est un script SQL Editor. Les constats y figurent en commentaires. La partie exécutable appelle `qualify_memorial_deletion_register_v1` sous gardes atomiques, ou refuse sans rien modifier. Une fois la qualification native en place, la page ne fait plus qu’un contrôle en lecture seule.

  Après la suppression de la variable de l’ancien jeton, la correspondance historique n’est plus calculable. Toute requalification ultérieure (époque, site ou clé) passe alors par `qualify`, selon la procédure ci-dessus.

## Commande opérateur

Node 24 et `psql` sont nécessaires. Le script exige une connexion PostgreSQL directe dont le nom DNS correspond au projet et dont le TLS utilise `sslmode=verify-full`. Les variables de connexion et les clés ne sont jamais fournies dans les arguments ni imprimées. Les paramètres sont décrits dans `.env.example`. Exécuter l’outil uniquement depuis l’environnement opérateur approuvé, après vérification de la cible. Les noms de fichiers ci-dessous sont des exemples de chemins privés.

```sh
# Source sous gel, HERITAGE_RECOVERY_SOURCE_FROZEN égal à l’identifiant d’incident vérifié.
node scripts/db/deletion-recovery.mjs settle
# En cas de divergence, vérifier la cause et les preuves avant cette commande.
node scripts/db/deletion-recovery.mjs resolve
node scripts/db/deletion-recovery.mjs cut > /chemin/prive/incident.cut
# Cible isolée, HERITAGE_RECOVERY_CUT_FILE indique le fichier de preuve indépendant.
node scripts/db/deletion-recovery.mjs replay
# Droits Premium : après replay, avant release (docs/s2-journal-premium.md §8). La base refuse tout autre ordre.
node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/journal-operator.mjs recover
# Sortie technique locale. HERITAGE_RECOVERY_INVENTORY_FILE indique une destination privée protégée.
node scripts/db/deletion-recovery.mjs inventory
# Après vérification réelle des accès, HERITAGE_RECOVERY_ACCESS_VERIFIED égale l’incident.
node scripts/db/deletion-recovery.mjs qualify
node scripts/db/deletion-recovery.mjs release > /chemin/prive/incident.release
```

L’écriture du permis est hors sauvegarde. Sans cette étape contrôlée, le service reste en maintenance. L’opérateur ne signe pas une borne relue dans une sauvegarde plus ancienne ou déduite d’un listing Blobs.

En cas d’erreur temporaire avec une configuration qualifiée, le worker reprend au rang existant. Une divergence mémorisée exige une analyse suivie de `resolve` sous gel de l’ingress. Cette commande authentifie le reçu déjà scellé et exige les mêmes octets chez le fournisseur. Si les octets diffèrent toujours, conserver la fermeture en attente et suivre le circuit incident. Ne jamais écraser ou renuméroter un reçu.

## Admissions Storage et Mux à résoudre

Chaque admission durable porte l’opération et les références exactes de la requête fournisseur. Une seule admission peut être ouverte pour un même hommage. Une admission bloque sa préparation de fermeture jusqu’à règlement. Entre préparation et finalisation, la garde PostgreSQL refuse aussi toute nouvelle admission pour cet hommage. Les autres hommages continuent leur parcours. Le balayage générique des actifs Mux orphelins reste désactivé.

L’application libère l’admission après un résultat terminal confirmé ou un refus explicite qui exclut l’effet de cette requête. Une réponse perdue, un délai client dépassé, un résultat accepté mais non terminé ou une réponse mal formée conserve la ligne. Le processus signale l’incertitude quand il peut encore écrire dans la base. Une interruption brutale laisse une admission visible avec sa date de début. L’ancienneté sert à déclencher l’examen opérateur. La durée écoulée, un HTTP 404 constaté après coup et l’absence d’un événement dans les journaux ne suffisent pas à eux seuls à lever le blocage.

1. Utiliser la base et le contexte opérateur autorisés avec `HERITAGE_RECOVERY_TARGET` et la connexion TLS directe existante. Exécuter `inspect-cleanups` avec l’identifiant d’admission quand il est connu. Sans identifiant, la commande exporte les 25 plus anciennes admissions dans le fichier privé `HERITAGE_RECOVERY_INVENTORY_FILE`. Vérifier l’opération, les références exactes et l’empreinte `scopeSha256`. Le résultat contient des références techniques privées.
2. Identifier le processus à l’origine de la requête et vérifier qu’il a cessé toute émission pour cette admission. Rapprocher la requête exacte avec le fournisseur sur le bon environnement. Obtenir une preuve de fin de traitement ou un refus définitif qui exclut tout effet distant. Pour une suppression Storage par lot, couvrir toutes les clés et vérifier le risque de réécriture par les liens émis. Pour Mux, distinguer la suppression d’un actif de l’annulation du téléversement qui peut le produire. Conserver l’admission si le fournisseur ne peut pas établir cette preuve. Traiter les lignes héritées sans périmètre dans le circuit incident avec des traces complémentaires.
3. Renseigner le fichier privé `HERITAGE_RECOVERY_CLEANUP_EVIDENCE_FILE` avec `target` (origine Supabase), `execution` (identifiant exact), `scopeSha256` (empreinte issue de l’inventaire), `executionQuiesced` (vrai après vérification), `result` (`terminal` ou `refused`) et `providerEvidence` (constat précis et référence à la preuve conservée sous accès opérateur). Après contrôle, signer ce fichier avec `attest-cleanup` et la clé privée Ed25519 déjà prévue. Le fichier et sa signature appartiennent au dossier privé de l’incident.
4. Indiquer le fichier signé dans `HERITAGE_RECOVERY_CLEANUP_PROOF_FILE`. Exécuter `resolve-cleanup` pour la même admission. L’outil vérifie la signature avec la clé publique, la cible, le périmètre lu en base et l’empreinte exacte du fichier de preuve avant la suppression du seul marqueur correspondant. Autoriser ensuite la famille à reprendre sa demande. Le service applicatif peut enregistrer un résultat incertain, mais seul le circuit base opérateur peut le résoudre.

```sh
node scripts/db/deletion-recovery.mjs inspect-cleanups "$ADMISSION_ID"
node scripts/db/deletion-recovery.mjs attest-cleanup "$ADMISSION_ID" > /chemin/prive/admission.proof
node scripts/db/deletion-recovery.mjs resolve-cleanup "$ADMISSION_ID"
```

La recette réelle doit confirmer les accusés de réception synchrones et les refus définitifs pour les versions et environnements qualifiés de Storage et Mux. Elle doit également exercer le rapprochement avec le fournisseur après réponse perdue. L’attestation opérateur lie une preuve examinée au périmètre exact. Le logiciel vérifie ce lien et la signature. [Contrat Supabase Storage](https://supabase.com/docs/reference/javascript/file-buckets-remove) · [Suppression d’actif Mux](https://www.mux.com/docs/api-reference/video/assets#delete-an-asset) · [Annulation d’envoi Mux](https://www.mux.com/docs/api-reference/video/direct-uploads#cancel-a-direct-upload)

## Contrat Chef 12

`readAdminMaintenanceStatus` est une lecture serveur authentifiée réservée à l’administration en fonctionnement normal. Chaque observation expose `status`, `verifiedAt` et `value`. Le contrat conserve les champs suivants.

| Champ | Mesure |
|---|---|
| `restoration` | Dernière restauration vérifiée par le permis correspondant à l’incident et à la cible actuels. |
| `recoveryCut` | Rang de reprise attesté et date de vérification du permis. |
| `register` | Observation actuelle de la configuration, du gel et de la tête lue fortement chez le fournisseur. Le vert atteste la lecture de la tête avec une file vide. La capacité d’écriture reste un contrôle opérateur. |
| `registerQueue` | Dossiers pendants, échecs, divergences et dates de blocage. Une admission ouverte rend la file orange, y compris si le processus a été interrompu avant de signaler son erreur. Une admission marquée incertaine rend la file rouge. Seuls le nombre et la date la plus ancienne sont exposés. |
| `deletions` | Purges ouvertes, terminées et anomalies de purge. |
| `backups` | Gris tant qu’aucune preuve fournisseur vérifiée n’est raccordée. |
| `reopening` | Verrou de réouverture et contrôle du permis. |

Pendant la maintenance, l’ingress ferme aussi l’administration. Les vérifications de la base et des fournisseurs restent accessibles par le circuit opérateur isolé, sans nouvelle route publique. Le résultat administratif ne contient ni adresse, ni identifiant familial, ni clé, ni empreinte du registre.

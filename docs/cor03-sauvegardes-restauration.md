# COR-03 — Sauvegardes, restauration et continuité de service

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs
Cible de la mission : environnement local isolé (aucun projet distant)
Écriture Supabase autorisée : non
Modification des raccordements de production : interdite sauf GO PO + QG
```

Base : `main` `c9ba5ade16121697499731cc42cd0fa2ebc0700f`. Répond aux constats
QGA-02 (restauration jamais répétée) et QGA-03 (aucune seconde copie).

**État : outils qualifiés localement, rien n'est en service.** Aucune sauvegarde
indépendante de la production n'existe tant que la PO n'a pas choisi un
hébergement de copie et que la mise en service (§8) n'a pas été faite et vérifiée.

## 1. Ce qui est copié

| Élément | Où il vit | Dans la sauvegarde COR-03 |
|---|---|---|
| Base, comptes, identités, structure, droits d'accès, migrations | Supabase B | oui, chaque nuit, d'un seul instant figé |
| Photographies, dérivés, musiques | Supabase Storage `memorial-media` | oui, seulement ce qui a changé |
| Journal Premium S2, registre des suppressions | Netlify Blobs | oui, lus après la base, jamais en retard sur elle |
| Retraits de publication, reçus de suppression | base | en plus, relevé horaire |
| Code, décors, Masters | GitHub | oui, dépôt git complet |
| Vidéos | Mux | **non** : références seulement |
| Réglages Auth, modèles de courriels, réglages et secrets Netlify, Brevo, Stripe, DNS | chaque service | **non** : fiche de reconstruction à tenir à la main |
| Paiements et remboursements | Stripe | copie des références en base ; `rapprocher-stripe` nomme ce qui manque |

## 2. Comment c'est protégé

- **Chiffré avant de partir** (format public age v1, lisible aussi par l'outil
  `age` standard), pour deux clés hors ligne : la PO et une personne de confiance.
  Celui qui héberge la copie, ou qui vole la machine de sauvegarde, ne lit rien.
- **Signé** : un manifeste (SHA-256 et taille de chaque objet) est écrit en
  dernier et relu. Sans manifeste complet, la sauvegarde ne compte pas.
- **Quatre accès distincts** : écrire (ne peut pas effacer), faire le ménage,
  lire, et les clés hors ligne. Le compartiment garde les versions et les
  verrouille 14 jours.
- **Une interruption** ne laisse jamais une sauvegarde annoncée valide ;
  relancer reprend où elle s'était arrêtée.

Copies : 21 quotidiennes, puis 7 jours de corbeille chez l'hébergeur ; un disque
hors ligne avec la dernière copie valide, à rafraîchir toutes les quatre
semaines. Un hommage supprimé quitte donc toutes les copies en moins de 30 jours.

## 3. Cibles refusées

Aucune commande ne restaure vers la production ou le projet historique, quel que
soit le réglage. Un projet hébergé doit être neuf, nommé
(`HERITAGE_BACKUP_TARGET_PROJECT`) et joint en `sslmode=verify-full`. La lecture
de la production est refusée tant que `HERITAGE_BACKUP_SOURCE_PROJECT` ne la
nomme pas.

Conséquence voulue : **on ne restaure jamais la production sur place**, pas même
avec le bouton de Supabase. On rend les données à un projet neuf, on contrôle,
puis on y raccorde le site.

## 4. Commandes

```bash
B="node --import ./scripts/premium-journal/register.mjs scripts/backup/heritage-backup.mjs"
$B                 # liste des commandes
```

Node 24 et les outils PostgreSQL 17 (`pg_dump`, `pg_restore`, `psql`) sont
nécessaires. Le dépôt git à copier doit être complet (pas de `--depth`).

| Rythme | Commande | Accès |
|---|---|---|
| chaque nuit | `sauvegarder` | lecture du site, écriture au coffre |
| chaque heure | `releve`, vers le coffre **et** vers un second endroit indépendant | idem |
| chaque nuit | `menage` | clé de ménage et `HERITAGE_BACKUP_LIST_KEY` |
| chaque semaine | `verifier` | lecture du coffre |
| chaque mois | `verifier --empreintes`, `copier-disque` | lecture du coffre |
| deux fois par an | exercice complet du §6 vers un projet jetable | clés hors ligne |

Code de sortie : 0 réussi, 1 à examiner (incomplet, défaut, écart), 2 refusé ou
impossible. `ETAT.txt`, à la racine du coffre et du disque, dit en clair la date
de la dernière sauvegarde valide ; il ne contient ni nom ni identifiant.

## 5. Récupérer un élément

```bash
$B extraire <hommage>/<fichier> <dossier>   # une photographie, une musique
$B extraire <hommage> <dossier>             # tout un hommage
$B restaurer-code <dossier neuf>            # code, décors et Masters
```

Un fichier altéré est refusé, jamais rendu.

## 6. Après un incident majeur

Rien ne rouvre et aucun courriel ne part avant la fin du contrôle.

1. **Arrêter.** Site fermé ; `HERITAGE_CHECKOUT`, `HERITAGE_STRIPE_WEBHOOK` et
   `HERITAGE_FAMILY_MAIL` éteints. Si l'ancienne base répond encore :
   `releve --final`, une fois le site fermé.
2. **Projet neuf.** Jamais l'ancien. Créer le projet et rien d'autre : ni
   migration, ni compartiment. La sauvegarde les porte.
3. **`restaurer <dossier d'incident>`** : base rendue, contenu, structure et
   droits comparés à la sauvegarde, puis **tous les hommages publiés sont fermés
   au public**.
   Base rendue par une sauvegarde de Supabase vers un projet neuf : `fermer
   <dossier d'incident> <date de cette sauvegarde>` à la place.
4. **`rejouer`** : suppressions définitives d'abord, droits Premium ensuite, par
   les outils S2 et 11E déjà qualifiés. Un registre vidé, tronqué ou modifié est
   refusé. Si Netlify est perdu : `--hors-ligne`, et `restaurer-registres` vers
   le nouveau site.
5. **`restaurer-fichiers`** : relançable ; les fichiers des hommages supprimés ne
   sont pas rendus.
6. **`rapprocher-stripe`** avec les exports de Stripe : chaque écart est nommé,
   rien n'est corrigé tout seul.
7. **`rouvrir <dossier d'incident>`** : ne rouvre que ce que le relevé confirme.
   Un hommage retiré reste retiré ; supprimé, il reste supprimé.
8. **Réglages** (fiche de reconstruction) et **reconstruction du site** : l'adresse
   Supabase y est inscrite à la construction, changer la variable ne suffit pas.
   Raccordé à la base rendue, le site répond 503 à tout le monde.
9. **Contrôler** : quelques hommages, une connexion de famille, une clé déjà
   utilisée refusée, l'administration.
10. **`autoriser <dossier d'incident> --controles-faits`** : dégèle le registre des
    suppressions et signe le permis, valable pour cette base seulement. Poser
    `HERITAGE_RECOVERY_INCIDENT` et `HERITAGE_RECOVERY_RELEASE` (fichier
    `permis.txt`) sur le site, republier. Il répond de nouveau ; les tâches, les
    paiements et les courriels se rallument ensuite, un par un.

Étapes 4, 8 et 10 : la barrière du site (`lib/owner/deletion-recovery-gate.ts`),
les fonctions de base et les outils S2 existants sont utilisés tels quels.

**Écart à la règle 11E, à accepter par la PO.** `docs/11e-3-b-5-restauration.md`
demande une borne signée sur la base d'origine gelée, et laisse le service fermé
si elle est perdue. Quand la base d'origine répond encore, cette voie reste la
règle. Quand elle a disparu, COR-03 établit la borne autrement : registre en
ligne, contrôlé contre la copie de la nuit et contre le dernier relevé horaire,
tous deux signés et gardés hors de Supabase et de Netlify. Ce qui échappe encore
au contrôle : un registre Netlify amputé des seuls reçus de la dernière heure.

### Ce que le relevé garantit, et ce qu'il ne garantit pas

Avec un relevé final, aucun retrait ne se perd. Sans lui (panne soudaine), un
hommage retiré entre le dernier relevé et la panne reviendrait en ligne :
`rouvrir` **refuse** donc. Trois issues : obtenir un relevé final, laisser chaque
famille rouvrir le sien, ou l'accord écrit de la PO (`--accepter-fenetre`).

Si Supabase, Netlify et le coffre en ligne disparaissaient ensemble, le disque
seul ignorerait les suppressions faites depuis sa copie : ces hommages
reviendraient dans la base, fermés au public. Le relevé horaire (quelques
dizaines de kilo-octets) est donc aussi déposé dans un second endroit ; ajouté au
dossier `releves/` du disque, il suffit à les supprimer de nouveau.

## 7. Réglages

Noms seulement ; aucune valeur réelle ne va dans le dépôt.

| Variable | Rôle |
|---|---|
| `HERITAGE_BACKUP_VAULT`, `_VAULT_KEY_ID`, `_VAULT_SECRET` | coffre : `https://serveur/compartiment?region=…` ou `dossier:/chemin` |
| `HERITAGE_BACKUP_RECIPIENTS` | clés publiques hors ligne, deux au moins |
| `HERITAGE_BACKUP_WORKER_KEY` | machine de sauvegarde : signe et lit les listes |
| `HERITAGE_BACKUP_LIST_KEY`, `_VERIFY_KEY` | ménage, contrôle, copie sur disque : lisent les listes, n'ouvrent aucune photo |
| `HERITAGE_BACKUP_IDENTITY_FILE` | fiche de récupération, sur le poste de restauration seulement |
| `HERITAGE_BACKUP_SOURCE_DATABASE_URL`, `_URL`, `_KEY`, `_EMAIL`, `_PASSWORD`, `_PROJECT` | site à copier |
| `HERITAGE_BACKUP_REGISTERS_URL`, `_REGISTERS_TOKEN` | registres, par la fonction du site |
| `HERITAGE_BACKUP_REGISTERS_SITE`, `_REGISTERS_TOKEN` | registres, lecture directe par un opérateur |
| `HERITAGE_BACKUP_CODE` | dépôt git complet à copier |
| `HERITAGE_BACKUP_MANIFEST` | choisir une sauvegarde précise, même incomplète |
| `HERITAGE_BACKUP_TARGET_*` | projet neuf, site neuf |
| `HERITAGE_BACKUP_STRIPE_ENVIRONMENT`, `_STRIPE_SINCE` | `test` ou `live` ; début de la période comparée |

Sur le site : `HERITAGE_BACKUP_REGISTERS=enabled`,
`HERITAGE_BACKUP_REGISTERS_TOKEN_SHA256` et `HERITAGE_BACKUP_RECIPIENTS` ouvrent
la fonction `backup-registers`, rangée dans `netlify/functions-en-pause` : elle
n'est pas publiée tant qu'elle n'en est pas sortie (voir son `LISEZMOI.md`), et
répond 404 sans ces réglages. Elle ne rend que des pages déjà chiffrées pour les
clés hors ligne.

**Accès en lecture seule** : `scripts/backup/acces-lecture-seule.sql` propose un
rôle PostgreSQL et un compte qui lisent sans pouvoir rien modifier. Ce n'est pas
une migration : il ne s'applique qu'à la mise en service, après accord.

`HERITAGE_DELETION_RECEIPT_KEY`, l'époque du registre et la clé privée de
l'opérateur (`HERITAGE_RECOVERY_OPERATOR_PRIVATE_KEY_FILE`) doivent être gardées
hors ligne, avec la fiche de reconstruction : sans la première, les suppressions
définitives ne peuvent pas être rejouées ; sans la dernière, le site ne rouvre pas.

## 8. Mise en service (soumise à autorisation)

1. Arbitrage PO : hébergement de la copie, budget, personne de confiance.
2. Validation juridique : sous-traitant, registre des traitements, durées.
3. `cles`, hors ligne ; fiches imprimées, l'une confiée à la seconde personne.
4. Compartiment européen, versions et verrou de 14 jours, versions anciennes
   expirées à 7 jours, quatre accès distincts.
5. Accès en lecture seule, fonction des registres, première sauvegarde.
6. **Preuve exigée avant de la déclarer en service** : une restauration complète
   de cette sauvegarde réelle vers un projet jetable, ensuite effacé.

## 9. Limites connues

- Ce qui a changé depuis la dernière copie (textes, photographies, modération)
  est perdu en cas de restauration. Une photographie ou un message retirés
  isolément depuis cette copie peuvent réapparaître dans leur hommage.
- Droits Premium acquis depuis la dernière copie : rendus par le journal Netlify ;
  perdus si Netlify disparaît en même temps que Supabase, sauf paiements
  retrouvés par `rapprocher-stripe` (résidu S2 §R3-1).
- Un objet de plus de 5 Gio (base entière comprise) est refusé à l'envoi, avec
  une sauvegarde annoncée en échec : à découper avant d'atteindre cette taille.
- `ETAT.txt` n'est plus mis à jour si la machine s'arrête : sa date fait foi.
- `scripts/db/backup-supabase.sh` ne sait plus relire le schéma actuel (schémas
  `heritage_*`) et ne contient pas les comptes : ne plus s'en servir.

Tests : `npx vitest run lib/backup`. Les essais de restauration sur Supabase
local (base, fichiers, registres, coffre S3) sont consignés au dossier de livraison.

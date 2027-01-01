# COR-02 / COR-07 — Protection économique et maîtrise des ressources

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs
Cible de la mission : environnement local isolé (aucun projet distant)
Écriture Supabase autorisée : non
Modification des raccordements de production : interdite sauf GO PO + QG
```

Base : `main` `10513142027a087663ca244ba47abb443eb16dae`. Rien n'est déployé et
aucune migration n'est installée à distance. Un constat n'est clos qu'après son
intégration et sa vérification sur le projet réel.

## 1. Les règles, en un tableau

| Ressource | Règle | Où elle vit | Réglage |
|---|---|---|---|
| Envois de photos non terminés | 60 par compte, tous hommages confondus (sept derniers jours) | déclencheur `media_guard_pending_uploads` | `memorial_access_settings.pending_uploads_per_owner` |
| Fichier photo | 5 Mio | bucket `memorial-media` et `config/media.ts` | migration |
| Brouillon | 1 000 000 octets | déclencheur `memorial_drafts_zz_guard_size` | `memorial_access_settings.draft_content_max_bytes` |
| Demandes de courriel (compte, code, mot de passe) | 6 par heure et par adresse ; 60 par jour et par connexion Internet | `take_auth_request_v1` | migration |
| Essais de mot de passe ou de code | 10 par quart d'heure pour une adresse depuis une même connexion ; 20 par 5 minutes et par connexion | `take_auth_request_v1` | migration |
| Tâches planifiées | seules les tâches en service sont publiées | dossier `netlify/functions` | `netlify/functions-en-pause/LISEZMOI.md` |

Un réglage vidé (`NULL`) suspend la règle correspondante, sans migration.

## 2. Envois de photos

Une réservation compte tant que sa ligne `pending` existe : ses octets peuvent
encore être dans le stockage. Une photo terminée ne compte plus. Le nettoyage
planifié existant (`media-sweep`) reste seul à supprimer, après 3 h 15, et
seulement un envoi que rien ne référence. Ses règles ne changent pas.

Au-delà de sept jours, un envoi non terminé ne compte plus : si le nettoyage
était arrêté, une famille ne serait pas bloquée durablement.

Au refus (`HD415`), l'atelier affiche le message déjà existant « réessayez un
peu plus tard ». Une file de photos s'envoie une par une : l'usage normal
n'approche pas 60.

Le plafond par fichier suit le plus gros fichier réellement accepté à la
finalisation (4 Mio pour la photo principale), avec 1 Mio de marge. Les fichiers déjà
stockés ne sont pas concernés.

## 3. Brouillons

Le plafond égale celui qu'une Server Action applique déjà à l'envoi. Mesures :

| Brouillon | Taille |
|---|---|
| 30 photos, textes courts | 4 à 5 Ko |
| 500 photos sans légende | 42 Ko |
| 500 photos, textes et légendes représentatifs | 54 Ko |
| 500 photos, tous les champs largement remplis | 122 Ko |
| 500 photos, tous les champs au maximum, en lettres accentuées | 418 Ko |

Un brouillon déjà plus gros n'est ni coupé ni supprimé : il s'enregistre tel
quel ou réduit, il ne peut pas grossir (`HD419`). Les durées de conservation
relèvent d'un autre chantier.

`lib/builder/draft-revision.tsx` n'envoie plus un contenu identique à celui que
le même onglet vient d'enregistrer, à révision inchangée. Après un échec, un
autre enregistrement ou un conflit, l'envoi a lieu comme avant.

## 4. Connexions et courriels

`lib/auth/request-limit.ts` compte chaque demande en base avant d'appeler
Supabase Auth. Le compte est commun à toutes les instances du serveur et
survit à leur redémarrage.

- La connexion vient de l'en-tête posé par Netlify (`x-nf-client-connection-ip`) ;
  une connexion IPv6 est prise à l'échelle du foyer (`/64`).
- Seules des empreintes à clé sont enregistrées, jamais une adresse. Elles
  s'effacent au plus tard 24 heures après la première demande, au fil des
  demandes suivantes.
- Les mots de passe ne sont jamais comptés par adresse seule : les essais d'un
  tiers n'empêchent pas la famille de se connecter depuis chez elle.
- Si le compte est indisponible, la demande passe et l'erreur est journalisée :
  Supabase Auth garde ses propres limites.

## 5. Navigation

`components/navigation/IntentLink.tsx` remplace `next/link` dans les écrans
privés : la page suivante se prépare au survol, au toucher ou au clavier, non
plus parce que le lien est visible. Un test refuse tout nouveau lien privé qui
se préparerait d'office. Dans l'atelier des photos, une vignette se télécharge
à l'approche de l'écran ; une adresse expirée est signée de nouveau par lot.

## 6. Installation (après GO)

Ordre libre entre le code et la base : chacun supporte l'absence de l'autre.

1. `supabase/verifications/cor02_preflight.sql`, puis la migration
   `20270102090000`, puis `cor02_postflight.sql`.
2. `supabase/verifications/cor07_preflight.sql`, puis la migration
   `20270102100000`, puis `cor07_postflight.sql`.
3. Vérifier que `HERITAGE_MEDIA_SWEEP_MODE` vaut `apply` : le préflight COR-02
   indique les envois de plus de 24 heures encore présents.
4. En ligne, demander un code depuis deux connexions : la table
   `auth_request_limits` doit contenir deux empreintes de connexion différentes.

Tout verdict `ECHEC` arrête l'installation.

Les deux migrations existent aussi en un seul lot à coller dans l'éditeur SQL, et
le raccordement avec la musique est décrit à part :
`docs/cor02-cor07-raccordement-musique.md`.

## 7. Retour en arrière

- Suspendre une règle : vider son réglage (`NULL`).
- Retirer une migration : fichier de même nom dans `supabase/rollbacks`, COR-07
  avant COR-02. Aucun contenu familial n'est touché.
- Une tâche en pause : voir `netlify/functions-en-pause/LISEZMOI.md`.

## 8. Essais

`scripts/db/bounded-resources-contract.sh`, joué par `npm run db:test` : limites
atteintes et dépassées, demandes simultanées, appels directs, données
existantes, retour en arrière et réinstallation.

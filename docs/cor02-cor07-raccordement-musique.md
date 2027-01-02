# COR-02/07-R — Raccordement avec la musique

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs
Cible de la mission : environnement local isolé (aucun projet distant)
Écriture Supabase autorisée : non
Modification des raccordements de production : interdite sauf GO PO + QG
```

Base : `main` `91459bf775ad174ab5c0cf4bec65463100347a82`. Ce candidat réunit
07-MUSIQUE-C (`7d1fd3e91550da657def1d04517bc5db0af8f1d7`) et COR-02/07
(`15383ab1a88cdf0b216a44cbc4c73b6514a067db`), sans modifier leurs branches.
Les règles de chaque chantier restent décrites dans leurs propres documents.

## 1. Fusion

Un seul fichier en conflit : `scripts/db/test-local.sh`, à la lecture de
`030_postflight.sql`, que les deux chantiers avaient adaptée. Les deux
adaptations sont conservées : le contrôle ancien est lu avec l'ancien plafond du
bucket (COR-02), dans une transaction annulée, et la seule ligne `ECHEC` admise
est celle du type MP3 ajouté par la musique. Toute autre ligne fait échouer le
banc.

Fichiers touchés des deux côtés et réunis sans conflit :
`app/builder/[memorialId]/page.tsx` et les trois dictionnaires.

## 2. Ce que chaque règle compte

| Ressource | Règle | Chantier |
|---|---|---|
| Photos en cours d'envoi | 60 par compte | COR-02 |
| Imports de chansons | 20 par hommage et 40 par compte, par 24 heures | musique |
| Taille d'une chanson | 2 900 000 octets, 180 secondes | musique |
| Taille d'un fichier rangé | 5 Mio, tous types | COR-02 |
| Import de chanson non terminé | effacé après 1 heure, à la tâche horaire suivante | musique |
| Chanson prête, jamais enregistrée dans un hommage | effacée après 24 heures | musique |
| Écoutes publiques | plafonds quotidien et mensuel réglables | musique |

Les deux compteurs ne se mélangent pas : une chanson ne prend pas la place
d'une photo, et un import de chanson abandonné ne bloque pas les photos. Aucune
règle n'existe en double. L'étape musicale profite de la règle COR-02 « un
brouillon identique n'est pas renvoyé ».

## 3. Lecture et cache

À chaque ouverture, le lecteur demande une adresse signée neuve, valable cinq
minutes, et jamais gardée par le navigateur. Une page rechargée ou un aperçu
rouvert redemande donc la chanson. En boucle, Chromium et Firefox ne
retéléchargent rien ; le WebKit d'essai la redemande à chaque tour (réserve R26
de 07-MUSIQUE, à vérifier sur un iPhone).

Garder cette adresse quelques minutes éviterait ce second téléchargement. Essayé
puis **écarté** : après le remplacement d'une chanson, l'aperçu privé faisait
encore entendre l'ancienne, et une chanson suspendue aurait pu rester audible
quelques minutes.

## 4. Installation

Les migrations musicales (`20270101090000`, `20270101100000`) précèdent celles de
COR-02/07 (`20270102090000`, `20270102100000`). Lot à coller dans l'éditeur SQL,
dossier `supabase/installation/cor-sql-editor/` :

1. `00_etat_avant_installation.sql` : lecture seule. Il répond `ECHEC` si les
   migrations musicales ne sont pas installées, et l'installation refuse alors.
2. `01_installation_groupee.sql` : tout ou rien.
3. `99_etat_apres_installation.sql`, puis `02_lecture_recette.sql` : lecture seule.

Tout verdict `ECHEC` arrête l'installation. La base passe **avant** le site :
les limites ne sont complètes qu'une fois les deux en place, et chacun supporte
l'absence de l'autre.

Retour en arrière : `R2_…`, puis `R1_…`, du même dossier. Aucun contenu familial
ni musical n'est touché ; le plafond du bucket revient à 15 Mio et le MP3 reste
accepté.

## 5. Essais

- `npm run db:test` : les deux chantiers ensemble, dont trois contrôles croisés
  (« COR-02 + music »).
- `scripts/db/test-cor-sql-editor-installation.sh` : le lot, une chanson déjà en
  place.
- `scripts/local-e2e/musique/` : les parcours d'écoute, sur le candidat commun.

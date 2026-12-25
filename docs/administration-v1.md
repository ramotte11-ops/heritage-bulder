# Administration HERITAGE V1 — cadeaux Premium et mise en service

## 1. Ce que fait un cadeau Premium

L'administration (« Cadeaux Premium ») crée une clé HH1 offerte, d'origine `heritage_gift`, valable 12 mois et
utilisable une fois. Le même écran remplace une clé perdue ou révoque un cadeau, tant qu'il n'est pas utilisé.
Un cadeau n'écrit ni commande ni paiement : il ne compte jamais dans les ventes.

La base émet, le journal indépendant (Netlify Blobs, S2) porte la preuve. L'autorité signataire T5-B n'intervient plus.

| Étape | Journal | Base |
| --- | --- | --- |
| Demande | `gift-intent/<demande>` écrit puis relu | — |
| Émission | — | `admin_gift_issue_v2` (rejouable, un seul cadeau par demande) |
| Preuve | `gift/<droit>` : dates et règle | — |
| Remise de la clé | seulement si la preuve est relue | — |
| Clé remplacée, cadeau révoqué | `key/<droit>` : `maintenance`, puis `rekeyed` ou `revoked` | `admin_premium_key_change_v1` |
| Utilisation | `key/<droit>` : `consumed` (parcours familial inchangé) | `consume_activation_key_v2` |

- Seule l'empreinte de la clé est conservée, en base comme au journal.
- Réponse perdue : la même demande renvoyée, ou la reprise planifiée, termine le même cadeau. Si sa clé n'a pas été
  vue, « Remplacer la clé » en donne une autre.
- Journal inaccessible : rien n'est créé ni modifié, et l'écran le dit.
- `heritage_hh1.writes_open(origine)` : cadeaux ouverts ; cartes vendues, packs professionnels et prolongations
  restent derrière `heritage_hh1.gate`, fermée.

**Restauration de la base.** Réappliquer d'abord les migrations manquantes, puis la récupération complète habituelle
(`docs/s2-journal-premium.md` §8). Elle recrée les cadeaux à leur date d'origine, puis rejoue remplacements, révocations
et utilisations. Hors incident, un cadeau absent de la base est signalé, jamais recréé en silence.

Un identifiant d'incident n'autorise rien à lui seul. La base n'accepte une date d'origine, ou un remplacement après
échéance, que si l'opérateur y a rejoué le registre des suppressions pour cet incident (`deletion-recovery.mjs replay`)
et ne l'a pas encore libéré (`release`). Sinon : refus `HH423`, rien n'est écrit. Depuis `20261226090000`,
cette règle vaut aussi pour l'utilisation des clés, les attributions et les échéances. La récupération du journal se fait donc
**après** `replay` et **avant** `release`, ordre déjà prévu par le contrat S2-A §7.2.

## 2. Accès

Lecture : tout administrateur. Création, remplacement, révocation : session en ligne à double authentification, code
de moins de dix minutes, droit `commerce.price.manage`. Sur `main`, `lib/admin/commerce-access.ts` n'accepte ces
sessions que pour l'environnement local : l'ouverture à l'environnement hébergé est dans la PR 190.

## 3. Mise en service (après la finalisation S2, chaque étape sur GO nommé)

1. Contrôles avant, dans le SQL Editor de Supabase B (`nudqzbdfnjzlnyffllgs`) :
   `supabase/installation/v1-sql-editor/00_…`, `00b_…`, puis `supabase/verifications/chef12_gifts_preflight.sql`.
2. Migrations, une par une : `01_…` à `04_…` du même dossier, soit `20261225090000`, `20261225100000`,
   `20261225110000`, `20261225120000`. Chaque bloc est tout ou rien et vérifie l'ordre et l'empreinte du texte.
3. Contrôles après : `99_…`, `chef12_gifts_postflight.sql` (9 OK) et `chef10_r2_qualification_croisee.sql` (10 OK).
4. Finalisation S2, 97e version : `chef10_s2_final_preflight.sql` (4 OK), puis
   `supabase/installation/s2-final-sql-editor/01_…`, puis `chef10_s2_final_postflight.sql` (6 OK). Si la ligne INFO
   du registre des suppressions dit « NON initialisé », le signaler avant de continuer.
5. Variable Netlify du §3.2, puis publication du code. La migration passe avant : sans elle, l'écran des cadeaux reste
   indisponible, et les actions du Support continuent avec les fonctions existantes. Le code publié avant cette
   séquence reste compatible avec les 97 versions : la finalisation ne change que les restaurations.
6. Accès de la PO : `docs/commerce-administration-acces.md` §2. Puis recette (§4).

Les blocs exigent exactement 92 versions au départ : ces quatre migrations s'installent **avant** toute migration S2
plus récente. Générés par `scripts/db/build-sql-editor-installation.py --lot v1` ; essai local :
`bash scripts/db/test-v1-sql-editor-installation.sh`.

### 3.1 Anciens contrôles : ECHEC attendus après installation

| Contrôle | Ligne | Raison |
| --- | --- | --- |
| `chef14_t2_postflight` et `chef14_s2_postflight` | nombre et dernière version | valeurs figées à 90 et 92 |
| `chef14_t2_postflight` | corps de `heritage_hh1.reserve` et `project` | `20261225120000` y remplace la porte unique par `writes_open(origine)` |
| `chef14_s2_postflight` | corps de `consume_activation_key_v2`, `replay_premium_grant_v1` et `restore_premium_term_v1` | `20261226090000` y ajoute la preuve d'incident ; `chef10_s2_final_postflight` vérifie que rien d'autre n'a changé |
| `chef14_s2_postflight` | aucune consommation par le journal | normal dès la première clé utilisée en service |
| `c3_security_postflight` | arrêt « catalog regression » | comptes figés à l'époque C3, déjà dépassés à 92 versions |

Toute autre ligne en ECHEC est une anomalie : arrêt.

### 3.2 Configuration

| Variable | Rôle ici |
| --- | --- |
| `HERITAGE_PREMIUM_JOURNAL`, `HERITAGE_PREMIUM_JOURNAL_EXPORT` | déjà en service avec S2 ; sans elles, aucun cadeau n'est créé |
| `HERITAGE_COMMERCE_ENVIRONMENT` | **à poser** (`test`) : exigée par l'accès renforcé de la PR 190. Sans elle, ni Ventes ni création de cadeau en ligne |
| `HERITAGE_DELETION_BLOBS_SITE` | doit désigner le projet Netlify publié ; déjà requise par le registre de suppression |

`HERITAGE_COMMERCE_ENVIRONMENT=test` seule n'ouvre ni achat, ni webhook, ni rapprochement, ni tarification : chacun a
son propre interrupteur (`HERITAGE_CHECKOUT`, `HERITAGE_STRIPE_WEBHOOK`, `HERITAGE_COMMERCE_RECONCILE`,
`HERITAGE_COMMERCE_PRICING`). Vérifier qu'ils sont absents avant de la poser.

## 4. Recette PO

1. Se connecter à l'administration avec le code à six chiffres, puis ouvrir « Cadeaux Premium ».
2. « Offrir un hommage », confirmer, copier la clé, « J'ai conservé la clé ». Le nombre de cadeaux créés augmente de 1.
3. « Gérer » puis « Remplacer la clé ». Copier la nouvelle.
4. Avec un compte familial, ouvrir `/activate` : l'ancienne clé est refusée, la nouvelle ouvre un hommage Premium.
5. Revenir à l'historique : « Utilisé », avec un lien vers le dossier. Une notification « Clé Premium activée » apparaît.
6. Vérifier que « Ventes » n'a pas bougé.
7. Créer un second cadeau, le révoquer : sa clé est refusée dans `/activate`.

## 5. Retour arrière

1. Republier la version précédente du code. Les cadeaux déjà utilisés et leurs hommages ne changent pas.
2. Si nécessaire seulement : d'abord `R1_…` de `supabase/installation/s2-final-sql-editor/`, puis bloc `R4_…` de `supabase/installation/v1-sql-editor/`. Il ferme l'émission et rend
   aux moteurs leur texte exact d'avant. Les cadeaux existants restent utilisables.
3. Puis `R3_…`, `R2_…` et `R1_…`. Une migration plus récente encore installée les fait refuser.

Ne jamais effacer les entrées `gift-intent/` et `gift/` du journal : elles servent à restituer les droits.

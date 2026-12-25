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
(`docs/s2-journal-premium.md`). Elle recrée les cadeaux à leur date d'origine, puis rejoue remplacements, révocations
et utilisations. Hors incident, un cadeau absent de la base est signalé, jamais recréé en silence.

## 2. Accès

Lecture : tout administrateur. Création, remplacement, révocation : session en ligne à double authentification, code
de moins de dix minutes, droit `commerce.price.manage`. Sur `main`, `lib/admin/commerce-access.ts` n'accepte ces
sessions que pour l'environnement local : l'ouverture à l'environnement hébergé est dans la PR 190.

## 3. Mise en service (chaque étape sur GO nommé)

1. Contrôle avant : `supabase/verifications/chef12_gifts_preflight.sql`.
2. Migrations, dans cet ordre et une par une : `20261225090000`, `20261225100000`, `20261225110000`, `20261225120000`.
3. Contrôle après : `supabase/verifications/chef12_gifts_postflight.sql`.
4. Publication du code. La migration passe avant : sans elle, l'écran des cadeaux reste indisponible, et les
   actions du Support continuent avec les fonctions existantes.
5. Recette PO (§4).

Aucune variable nouvelle : `HERITAGE_PREMIUM_JOURNAL` et `HERITAGE_PREMIUM_JOURNAL_EXPORT` servent déjà au journal.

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
2. Si nécessaire seulement : `supabase/rollbacks/20261225120000_chef12_gifts_s2.down.sql`. Il ferme l'émission et rend
   aux moteurs leur texte exact d'avant. Les cadeaux existants restent utilisables.
3. Puis, en ordre inverse, les retours arrière de `20261225110000`, `20261225100000` et `20261225090000`.

Ne jamais effacer les entrées `gift-intent/` et `gift/` du journal : elles servent à restituer les droits.

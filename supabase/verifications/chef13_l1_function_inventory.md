# 13-L1 — Inventaire des fonctions SQL modifiées ou créées

Migration : `supabase/migrations/20261214090000_chef13_l1_epure_collection_foundation.sql`
SHA-256 du fichier : `8682d17d769b438c797fbd82d453908d6529a48023d794429aee452a71b4b707`
SHA de départ : `0de6312c3e1d32bc1678195d02ef6e29424249bd` (85 migrations).

Empreintes : `md5(pg_proc.prosrc)`, mesurées sur un banc PostgreSQL 16 jetable
(avant : base à 85 migrations ; après : la même base plus L1). Les empreintes
« avant » égalent le texte des définitions sources extraites des migrations :
la migration repart donc des définitions effectives, pas d'une copie ancienne.
Le préflight et le postflight (`chef13_l1_preflight.sql` / `chef13_l1_postflight.sql`)
recontrôlent ces mêmes valeurs sur la base cible.

Toutes les fonctions : `SECURITY DEFINER`, `search_path = ''`, propriétaire
`postgres`. Après le déclencheur C3, chaque fonction redéfinie reçoit
explicitement `revoke all … from public, anon, authenticated, service_role`
puis `grant execute … to service_role` (sans option d'octroi). ACL résultante
constatée : `{postgres=X/postgres,service_role=X/postgres}`, identique à
l'état antérieur. `seed_published_skin_v1` : `{postgres=X/postgres}` seulement.
`begin_guest_draft_transfer_v1` reste intacte (md5 `445262a44d70a632d66acf39de82ca41`
avant et après). F-I-01 (`finish_memorial_deletion_purge_v1`, md5
`a22e6c94af93f736e06c77e88895085c`) et F-I-02 (`reserve_scheduled_media_cleanup_v1`,
md5 `0e46f5f2d8474e892d05ef8bc91bf2cf`) : non touchées, EXECUTE service_role conservé.

## Tableau

| § | Fonction | Signature | Source | md5 avant | md5 après | Nature | Effet |
|---|---|---|---|---|---|---|---|
| 4.1 | `create_free_memorial_v1` | `(uuid, text, text)` | `20261031120000_qg008_free_offer_v8_alignment.sql` | `d2ab40fdf34f340cd25ab14109a98479` | `826fddf49de1a115fd0e4159d5351893` | en place, même signature | Épure acceptée comme collection de l'offre gratuite Intemporel ; skins culturels toujours refusés. |
| 4.2 | `begin_guest_draft_transfer_v2` | `(uuid, text, bigint, text, text, text)` | copie de `begin_guest_draft_transfer_v1` (`20261202100000_chef11_11c_permanent_deletion.sql`) | — (nouvelle) | `ab9b9691e2a59d38b777f67d742af6b2` | NOUVELLE fonction ; v1 intacte | p_skin_id null → intemporel (comportement v1) ; intemporel/epure acceptés ; autre valeur 22023. |
| 4.3 | `record_symbolic_offering_v1` | `(text, text, uuid)` | `20261201100000_chef11_11b_voluntary_withdrawal.sql` | `e355f515d0bdf84d51e0be4e9d9483b6` | `36059c0aa857e8f863fa01a15bcad596` | en place, même signature | Offrandes acceptées sur une page Épure (même rubrique, mêmes limites). |
| 4.4 | `set_memorial_withdrawal_v1` | `(uuid, uuid, uuid, boolean, bigint)` | `20261201100000_chef11_11b_voluntary_withdrawal.sql` | `8dfd48ceccf1491c8cdcd1920ab78571` | `ce754537359a57dd91eb484247c044f1` | en place, même signature | Remise en ligne admise pour intemporel/epure ; exige un instantané dont la collection est connue (aucune résurrection sur collection inconnue). |
| 4.5 | `commit_memorial_configuration_edit_v1` | `(uuid, uuid, text, timestamptz, text, text, text, text[])` | `20261202130000_chef11_11d_post_publication_media.sql` | `202f715d1ce60f8796559ecee8b11c72` | `41ae224f513583f6b7f35ffed00a3f29` | en place, même signature | Nouvelle cible 'skin' (D-B4) : intemporel↔epure seulement, offre Intemporel seulement (23514), CAS sur la valeur attendue (40001), audit configuration.skin après publication ; aucune écriture publique. |
| 4.6 | `read_public_memorial_v1` | `(text)` | `20261202130000_chef11_11d_post_publication_media.sql` | `b1ae3077ea5f25db6a42dde5d02b1a3b` | `a91cfffdaed954015a735f0dfd9c1846` | en place, même signature | La collection publique est lue dans l'instantané publié (s.skin_id), plus dans le mémorial privé. |
| 4.7 | `read_memorial_republication_v1` | `(uuid, uuid)` | `20261202130000_chef11_11d_post_publication_media.sql` | `5121913a0051748ef9df1ca344159104` | `e5bf1e62ad71c2a0469bd50a7ee1ba0c` | en place, même signature | La base de republication expose publishedSkin (le digest confirmé couvre la collection). |
| 4.8 | `commit_memorial_republication_v1` | `(uuid, uuid, jsonb, jsonb, jsonb)` | `20261202130000_chef11_11d_post_publication_media.sql` | `7b5b3cbc3abe311e77f100b38c95f736` | `50074a39844a3c0577535198f2a67287` | en place, même signature | « Déjà à jour » tient compte de la collection ; la republication copie memorials.skin_id dans l'instantané, sous les mêmes verrous et la même transaction. |
| 3 | `seed_published_skin_v1` | `((déclencheur))` | — | — (nouvelle) | `e461940df5c68889a8aab19414890b01` | NOUVELLE fonction déclencheur | BEFORE INSERT sur memorial_published_snapshots : collection = memorials.skin_id à la première publication. Aucun EXECUTE accordé. |

## Objets de schéma

| Objet | Changement |
|---|---|
| `memorials_skin_id_check` | élargie : `intemporel, musulman, juif, hindou` + `epure` (élargissement seul) |
| `memorial_published_snapshots.skin_id` | nouvelle colonne `text`, contrainte `memorial_published_snapshots_skin_id_check` (mêmes cinq valeurs) |
| amorçage | `skin_id` copié depuis `memorials.skin_id` pour les mémoriaux non supprimés ; NULL pour les supprimés (aucune attribution sans preuve). Gardes 11-D/10-B désactivées puis réactivées comme en 11-D |
| `memorial_snapshots_seed_skin` | déclencheur BEFORE INSERT |
| droits de colonnes | aucun changement : aucun rôle client ni service_role n'a UPDATE sur `memorials.skin_id` |

Preuve de l'amorçage : au SHA de départ, aucune fonction publique ne modifie
`memorials.skin_id` après la création (contrôle E du préflight) et aucun rôle
n'a le droit de colonne correspondant : la collection publiée d'un hommage non
supprimé est donc celle constatée dans `memorials.skin_id`.

## Diffs (source → L1)

### 4.1 `create_free_memorial_v1`

```diff
--- source/create_free_memorial_v1
+++ L1/create_free_memorial_v1
@@ -17,5 +17,5 @@
 begin
   if p_owner_id is null
-     or p_skin_id is distinct from 'intemporel'
+     or p_skin_id is null or p_skin_id not in ('intemporel', 'epure')
      or p_skin_variant is null
      or p_skin_variant not in ('light', 'dark') then
```

### 4.2 `begin_guest_draft_transfer_v2`

```diff
--- source/begin_guest_draft_transfer_v1
+++ L1/begin_guest_draft_transfer_v2
@@ -1,8 +1,9 @@
-create or replace function public.begin_guest_draft_transfer_v1(
+create function public.begin_guest_draft_transfer_v2(
   p_owner_id uuid,
   p_transfer_key text,
   p_source_revision bigint,
   p_skin_variant text,
-  p_language text
+  p_language text,
+  p_skin_id text
 )
 returns table (
@@ -33,5 +34,6 @@
      or p_source_revision is null or p_source_revision < 0
      or p_skin_variant is null or p_skin_variant not in ('light', 'dark')
-     or (p_language is not null and p_language not in ('fr', 'en', 'es')) then
+     or (p_language is not null and p_language not in ('fr', 'en', 'es'))
+     or (p_skin_id is not null and p_skin_id not in ('intemporel', 'epure')) then
     raise exception 'invalid guest draft transfer request' using errcode = '22023';
   end if;
@@ -64,5 +66,5 @@
   end if;
 
-  select * into v_created from public.create_free_memorial_v1(p_owner_id, 'intemporel', p_skin_variant);
+  select * into v_created from public.create_free_memorial_v1(p_owner_id, coalesce(p_skin_id, 'intemporel'), p_skin_variant);
   if v_created.outcome = 'free_draft_limit' then
     select m.id into v_existing
```

### 4.3 `record_symbolic_offering_v1`

```diff
--- source/record_symbolic_offering_v1
+++ L1/record_symbolic_offering_v1
@@ -32,9 +32,10 @@
   v_now := clock_timestamp();
 
-  -- Published, Intemporel (the only skin the rubrique exists for), and
+  -- Published, Intemporel or Epure (13-L1: the two collections of the
+  -- Intemporel offer, which share the rubrique), and
   -- visible in the LIVE published snapshot — what a visitor actually
   -- sees, never the draft. A malformed hiddenSections counts as "nothing
   -- hidden", exactly like lib/memorial/section-visibility.ts.
-  if v_memorial_id is null or v_status is distinct from 'published' or v_skin is distinct from 'intemporel'
+  if v_memorial_id is null or v_status is distinct from 'published' or v_skin is null or v_skin not in ('intemporel', 'epure')
      or not public.memorial_publicly_visible_v1(v_memorial_id, v_now) then
     return query select 'refused'::text;
```

### 4.4 `set_memorial_withdrawal_v1`

```diff
--- source/set_memorial_withdrawal_v1
+++ L1/set_memorial_withdrawal_v1
@@ -1,3 +1,3 @@
-create function public.set_memorial_withdrawal_v1(
+create or replace function public.set_memorial_withdrawal_v1(
   p_memorial_id uuid,
   p_owner_id uuid,
@@ -53,5 +53,5 @@
     m.slug is null or m.slug !~ '^[0-9a-f]{12,64}$'
     or m.language is null or m.language not in ('fr', 'en', 'es')
-    or m.skin_id <> 'intemporel'
+    or m.skin_id not in ('intemporel', 'epure')
     or m.skin_variant is null or m.skin_variant not in ('light', 'dark')
     or not exists (
@@ -63,4 +63,5 @@
       cross join lateral (select s.content #> '{hero,photo,crop}' as crop) hero
       where s.memorial_id = m.id and s.published_at >= m.first_published_at
+        and s.skin_id in ('intemporel', 'epure')
         and jsonb_typeof(s.content) = 'object'
         and jsonb_typeof(s.content -> 'hero') = 'object'
```

### 4.5 `commit_memorial_configuration_edit_v1`

```diff
--- source/commit_memorial_configuration_edit_v1
+++ L1/commit_memorial_configuration_edit_v1
@@ -54,4 +54,24 @@
     update public.memorials set skin_variant = p_value where id = p_memorial_id;
     v_operation := 'configuration.skin_variant';
+  elsif p_target = 'skin' then
+    -- 13-L1 / D-B4: the collection is a private configuration value, like
+    -- skinVariant. Only the two collections of the Intemporel offer are
+    -- interchangeable; the cultural skins never change. The published copy
+    -- keeps its own skin_id until a voluntary republication (08-C).
+    -- Availability of a collection to NEW choices is decided by the server
+    -- (canUseCollection) before this call; it is never read at render time.
+    if p_value not in ('intemporel', 'epure')
+       or v_memorial.skin_id not in ('intemporel', 'epure')
+       or not exists (
+         select 1 from public.entitlements e
+          where e.id = v_memorial.entitlement_id and e.offer_id = 'intemporel'
+       ) then
+      raise exception 'memorial collection not allowed' using errcode = '23514';
+    end if;
+    if v_memorial.skin_id is distinct from p_expected_value then
+      raise exception 'memorial configuration changed' using errcode = '40001';
+    end if;
+    update public.memorials set skin_id = p_value where id = p_memorial_id;
+    v_operation := 'configuration.skin';
   else
     raise exception 'unknown memorial configuration target' using errcode = '22023';
```

### 4.6 `read_public_memorial_v1`

```diff
--- source/read_public_memorial_v1
+++ L1/read_public_memorial_v1
@@ -19,5 +19,5 @@
   select m.id,
          m.slug,
-         m.skin_id,
+         s.skin_id,
          s.skin_variant,
          m.language,
```

### 4.7 `read_memorial_republication_v1`

```diff
--- source/read_memorial_republication_v1
+++ L1/read_memorial_republication_v1
@@ -10,5 +10,5 @@
     'accessLevel', m.access_level, 'language', m.language,
     'skin', m.skin_id, 'skinVariant', m.skin_variant, 'slug', m.slug,
-    'publishedSkinVariant', s.skin_variant,
+    'publishedSkin', s.skin_id, 'publishedSkinVariant', s.skin_variant,
     'firstPublishedAt', m.first_published_at, 'publishedAt', s.published_at,
     'revision', d.revision, 'draft', d.content, 'published', s.content,
```

### 4.8 `commit_memorial_republication_v1`

```diff
--- source/commit_memorial_republication_v1
+++ L1/commit_memorial_republication_v1
@@ -110,4 +110,5 @@
   end if;
   if p_content = v_published
+     and v_basis -> 'skin' is not distinct from v_basis -> 'publishedSkin'
      and v_basis -> 'skinVariant' is not distinct from v_basis -> 'publishedSkinVariant'
      and not exists (
@@ -125,5 +126,6 @@
   end if;
   update public.memorial_published_snapshots
-     set content = p_content, published_at = v_now, skin_variant = v_memorial.skin_variant
+     set content = p_content, published_at = v_now, skin_variant = v_memorial.skin_variant,
+         skin_id = v_memorial.skin_id
    where memorial_id = p_memorial_id;
 end;
```

## Retour arrière conditionnel — sécurisation 13-L1-R1 (réserve Chef 11 13-L1-S5-01)

Fichier : `supabase/rollbacks/20261214090000_chef13_l1_epure_collection_foundation.down.sql`.
La migration principale est inchangée (SHA-256 `8682d17d769b438c797fbd82d453908d6529a48023d794429aee452a71b4b707`).

| Étape | Contenu |
|---|---|
| 1 | `begin;` — une seule transaction, tout ou rien |
| 2 | refus hors `READ COMMITTED` (SQLSTATE 25000) : la garde lit toujours les données committées au moment de son exécution, jamais un instantané antérieur aux verrous |
| 3 | `set local lock_timeout = '5s'` : attente bornée ; au-delà, arrêt 55P03 et annulation intégrale, sans interrompre la transaction qui détient le verrou |
| 4 | `lock table public.memorials, public.memorial_published_snapshots, public.memorial_edit_audit_events in access exclusive mode` — une instruction, ordre fixe (celui des contrats existants : mémorial, instantané, audit), mode final d'emblée : aucune montée de verrou ensuite (toutes les DDL suivantes portent sur ces tables ou sur des fonctions) |
| 5 | garde inchangée, quatre conditions, SQLSTATE 55000 ; avis `13-L1 rollback: locks held, guard passed` |
| 6 | définitions historiques rejouées, droits réémis après C3, suppression de la v2, du déclencheur, de la fonction d'amorçage et de la colonne, CHECK à quatre valeurs |
| 7 | `commit;` — libération des verrous |

Impact opérationnel (Chef 15) : pendant l'exécution et l'attente bornée, lectures et
écritures de ces trois tables patientent ; exécution en maintenance isolée, après le
retour du code applicatif antérieur ou avec Épure fermée.

Recette : `scripts/db/epure-rollback-s5-contract.sh` (cas A à E et cas B' « verrous
indisponibles »), sur PostgreSQL jetable, via `npm run db:test`.

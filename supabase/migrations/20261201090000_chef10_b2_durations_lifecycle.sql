-- =====================================================================
-- HERITAGE HOMMAGE — Chef 10, lot 10-B2 : durées et cycle de vie
-- =====================================================================
--
-- Décisions définitives de la PO (1er décembre 2026) :
--   fenêtre de publication gratuite      10 j -> 15 j   (360 h)
--   préparation du brouillon             45 j, inchangée
--   récupération d'un brouillon jamais
--   publié                               7 j, inchangée (168 h)
--   publication gratuite                 45 j, inchangée
--   conservation privée après la fin
--   de la publication gratuite           7 j -> 45 j    (1 080 h)
--   publication Premium                  dix ans, inchangée (06-F)
--
-- Arbitrage Chef 10 (proposition A) : CHAQUE FENÊTRE CONSERVE SA DURÉE
-- PROPRE. La durée d'une fenêtre gratuite est désormais enregistrée à son
-- ouverture (journal `free.window_opened`, dérogations) ; les quatre
-- fonctions d'éligibilité la lisent au lieu de recalculer la fin de la
-- fenêtre avec le réglage du moment. Une évolution future de la durée
-- (dans un sens ou dans l'autre, retour arrière compris) ne vaut donc
-- que pour les NOUVELLES fenêtres : aucun droit accordé n'est raccourci,
-- le statut officiel, les échéances enregistrées et la publication
-- restent alignés, les brouillons de remplacement héritent de la durée
-- historique de leur fenêtre.
--
-- 0. Garde-fou bloquant : la migration est refusée, sans RIEN changer
--    (transaction unique), tant qu'une ambiguïté historique non résolue
--    compromettrait la cohérence des droits (cas A1 à A5).
-- A. Réglage distinct pour la récupération des brouillons (168 h).
-- B. Durée propre de chaque fenêtre : colonnes additives, déclencheurs,
--    détermination des durées historiques (jamais arbitraire), fonction
--    free_window_length_v1, et une ligne changée par calcul de fin de
--    fenêtre dans free_window_status_v1, anchor_free_memorial_v1,
--    owner_free_publication_status_v1 et preview_free_draft_save_v1.
-- C. Nouvelles valeurs des réglages.
-- D. Rattrapage sécurisé (fonction rejouable).
--
-- Migration RÉAPPLICABLE : chaque étape est idempotente (après un retour
-- arrière des paramètres comme après un retour arrière structurel).
--
-- Contrôles préalables, en lecture seule :
--   supabase/verifications/chef10_b2_ambiguites.sql (A1 à A5 : tout
--     « bloquant » non nul fait refuser la migration)
--   supabase/verifications/chef10_b2_rattrapage_simulation.sql
-- Contrôles : supabase/verifications/chef10_b2_preflight.sql,
--             supabase/verifications/chef10_b2_postflight.sql
-- Retours arrière (jamais automatiques, voir leurs en-têtes) :
--   supabase/rollbacks/20261201090000_chef10_b2_parameters.down.sql
--   supabase/rollbacks/20261201090000_chef10_b2_structure.down.sql
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Garde-fou bloquant : ambiguïtés historiques (A1 à A5)
-- ---------------------------------------------------------------------
-- La durée d'une fenêtre déjà ouverte n'est jamais attribuée
-- arbitrairement (B2) ; un brouillon ne suit jamais une autre durée que
-- celle de sa fenêtre (D). Une situation que ces deux règles ne peuvent
-- pas rendre cohérente — fenêtre encore dans ses 15 jours sans preuve de
-- durée ou aux preuves contradictoires, brouillon V8 sans ouverture
-- journalisée, brouillon dont la fenêtre n'a pas 10 jours établis, fenêtre
-- prolongée dont un brouillon garderait une autre échéance — ferait
-- diverger le statut officiel, l'échéance enregistrée et la publication,
-- notamment après un retour arrière des paramètres. La migration est alors
-- REFUSÉE, avant toute modification, et la transaction est annulée. Ce
-- blocage est borné : chaque cas bloquant cesse de l'être au plus 15 jours
-- après l'ouverture de sa fenêtre, ou plus tôt sur arbitrage du QG.
-- Même requête, en lecture seule : supabase/verifications/chef10_b2_ambiguites.sql.
-- La fonction lit window_length par to_jsonb : elle vaut avant comme après
-- la structure 10-B2 (première application et réapplications).
create or replace function public.chef10_b2_ambiguities_v1()
returns table (cas text, bloquant boolean, nombre bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with settings as (
    select s.free_window_cycle as cycle from public.memorial_access_settings s where s.id
  ),
  openings as (
    -- toute ouverture de fenêtre : journal, et dérogations ouvertes (actives ou non)
    select e.owner_id, e.created_at as opened, true as active,
           (to_jsonb(e) ->> 'window_length')::interval as recorded
      from public.memorial_access_events e
     where e.event = 'free.window_opened'
    union all
    select w.owner_id, w.window_opened_at, (w.consumed_at is null and w.revoked_at is null),
           (to_jsonb(w) ->> 'window_length')::interval
      from public.free_publication_waivers w
     where w.window_opened_at is not null
  ),
  windows as (
    -- durée : celle enregistrée, sinon la preuve unique que la migration établit (B2)
    select o.owner_id, o.opened, o.active, p.proofs,
           coalesce(o.recorded, case when p.proofs = 1 then p.proven end) as length
      from openings o
      cross join lateral (
        select count(distinct m.free_publish_until - o.opened) as proofs,
               min(m.free_publish_until - o.opened) as proven
          from public.memorials m
         where m.owner_id = o.owner_id
           and m.free_anchor_at <= o.opened
           and m.free_publish_until > o.opened
           and m.free_publish_until - o.opened in (interval '168 hours', interval '240 hours', interval '360 hours')
      ) p
  ),
  drafts as (
    -- brouillons gratuits ouverts ou rattrapables, fenêtre non nulle
    select m.id, m.owner_id, m.free_anchor_at, m.free_publish_until,
           m.free_publish_until - interval '240 hours' as v8_opened
      from public.memorials m
     where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
       and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at
  ),
  v8_drafts as (
    -- forme V8 (ouverture + 240 h) dont la fin à 15 j n'est pas dépassée
    select d.* from drafts d
     where d.v8_opened + interval '360 hours' > now()
       and (d.v8_opened = d.free_anchor_at
            or exists (select 1 from openings o where o.owner_id = d.owner_id and o.opened = d.v8_opened))
  )
  select 'A1 fenêtre sans aucune preuve de durée, encore dans ses 15 j'::text as cas, true as bloquant,
         count(*) as nombre
    from windows w
   where w.length is null and w.proofs = 0 and w.active and w.opened + interval '360 hours' > now()
  union all
  select 'A1 fenêtre sans aucune preuve de durée, close, dans le cycle (sans effet)', false, count(*)
    from windows w, settings s
   where w.length is null and w.proofs = 0 and w.opened > now() - s.cycle
     and not (w.active and w.opened + interval '360 hours' > now())
  union all
  select 'A2 fenêtre aux preuves contradictoires, encore dans ses 15 j', true, count(*)
    from windows w
   where w.length is null and w.proofs > 1 and w.active and w.opened + interval '360 hours' > now()
  union all
  select 'A2 fenêtre aux preuves contradictoires, close, dans le cycle (sans effet)', false, count(*)
    from windows w, settings s
   where w.length is null and w.proofs > 1 and w.opened > now() - s.cycle
     and not (w.active and w.opened + interval '360 hours' > now())
  union all
  select 'A3 brouillon au format V8 sans ouverture journalisée à son instant', true, count(*)
    from v8_drafts d
   where not exists (select 1 from openings o where o.owner_id = d.owner_id and o.opened = d.v8_opened)
  union all
  select 'A4 brouillon au format V8 dont la fenêtre n''a pas une durée établie de 10 j', true, count(*)
    from v8_drafts d
   where exists (select 1 from windows w
                  where w.owner_id = d.owner_id and w.opened = d.v8_opened and w.active
                    and w.length is distinct from interval '240 hours')
  union all
  select 'A5 fenêtre de 10 j à prolonger dont un brouillon ouvert garde une autre échéance', true, count(*)
    from drafts d
   where exists (select 1 from windows w
                  where w.owner_id = d.owner_id and w.active
                    and w.length = interval '240 hours' and w.opened + interval '360 hours' > now()
                    and d.free_anchor_at <= w.opened and d.free_publish_until > w.opened
                    and d.free_publish_until <> w.opened + interval '240 hours');
$$;

revoke all on function public.chef10_b2_ambiguities_v1() from public, anon, authenticated, service_role;

comment on function public.chef10_b2_ambiguities_v1() is
  'Chef 10, 10-B2. Ambiguïtés historiques A1 à A5 (nombres de lignes, aucune donnée personnelle). Tout cas bloquant non nul fait refuser la migration 10-B2 et le rattrapage. Réservé au propriétaire du schéma.';

do $$
declare
  v_blocking bigint;
  v_detail text;
begin
  select coalesce(sum(a.nombre), 0), string_agg(a.cas || ' = ' || a.nombre, ' ; ' order by a.cas)
    into v_blocking, v_detail
    from public.chef10_b2_ambiguities_v1() a
   where a.bloquant and a.nombre > 0;
  if v_blocking > 0 then
    raise exception '10-B2 refused: % unresolved ambiguity(ies) [%]; see supabase/verifications/chef10_b2_ambiguites.sql; nothing changed', v_blocking, v_detail
      using errcode = 'HD500';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- A. Réglage distinct pour la récupération des brouillons
-- ---------------------------------------------------------------------
alter table public.memorial_access_settings
  add column if not exists free_draft_recovery_extension interval;

-- La valeur qui s'applique aujourd'hui aux brouillons (168 h) est reprise
-- telle quelle : la récupération des brouillons ne change pas.
update public.memorial_access_settings
   set free_draft_recovery_extension = free_private_extension
 where id and free_draft_recovery_extension is null;

alter table public.memorial_access_settings
  alter column free_draft_recovery_extension set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'memorial_access_settings_draft_recovery_positive') then
    alter table public.memorial_access_settings
      add constraint memorial_access_settings_draft_recovery_positive
        check (free_draft_recovery_extension > interval '0');
  end if;
end;
$$;

comment on column public.memorial_access_settings.free_draft_recovery_extension is
  'Chef 10, 10-B2. Récupération d''un brouillon gratuit jamais publié, après la fin de sa préparation : free_draft_recovery_until = free_draft_until + cette durée (168 h). Distincte de free_private_extension (conservation privée d''un hommage publié).';

comment on column public.memorial_access_settings.free_private_extension is
  'Chef 10, 10-B2. Conservation privée d''un hommage gratuit PUBLIÉ après la fin de sa visibilité publique : free_private_until = free_public_until + cette durée (1 080 h). Ne gouverne plus la récupération des brouillons (free_draft_recovery_extension).';

comment on column public.memorials.free_draft_recovery_until is
  'Fin de la période de récupération d''un brouillon gratuit jamais publié : free_draft_until + memorial_access_settings.free_draft_recovery_extension (168 h ; Chef 10, 10-B2). Dérivée par trigger à chaque pose ou déplacement de free_draft_until ; jamais écrite directement.';

create or replace function public.memorials_derive_free_recovery_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recovery interval;
begin
  if new.free_draft_until is null then
    new.free_draft_recovery_until := null;
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.free_draft_until is not distinct from old.free_draft_until
     and old.free_draft_recovery_until is not null then
    new.free_draft_recovery_until := old.free_draft_recovery_until;
    return new;
  end if;
  select s.free_draft_recovery_extension into v_recovery from public.memorial_access_settings s where s.id;
  if v_recovery is null then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  new.free_draft_recovery_until := new.free_draft_until + v_recovery;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- B. Durée propre de chaque fenêtre gratuite
-- ---------------------------------------------------------------------
alter table public.memorial_access_events
  add column if not exists window_length interval;
alter table public.free_publication_waivers
  add column if not exists window_length interval;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'memorial_access_events_window_length_coherent') then
    alter table public.memorial_access_events
      add constraint memorial_access_events_window_length_coherent
        check (window_length is null or (event = 'free.window_opened' and window_length > interval '0'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'free_publication_waivers_window_length_coherent') then
    alter table public.free_publication_waivers
      add constraint free_publication_waivers_window_length_coherent
        check (window_length is null or (window_opened_at is not null and window_length > interval '0'));
  end if;
end;
$$;

comment on column public.memorial_access_events.window_length is
  'Chef 10, 10-B2. Durée de la fenêtre gratuite ouverte par cet événement (free.window_opened seulement), fixée à son ouverture par le réglage free_publish_window alors en vigueur. Lue par free_window_length_v1. NULL : durée historique non établie (lue alors comme la règle en vigueur, comme avant 10-B2 ; signalé par le postflight).';
comment on column public.free_publication_waivers.window_length is
  'Chef 10, 10-B2. Durée de la fenêtre ouverte par cette dérogation, fixée à son ouverture. Même règle que memorial_access_events.window_length.';

-- B1. À l'ouverture, la durée en vigueur est enregistrée (les fonctions
-- d'ouverture ne sont pas modifiées pour cela).
create or replace function public.record_free_window_length_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_length interval;
begin
  if tg_table_name = 'memorial_access_events' then
    if new.event is distinct from 'free.window_opened' or new.window_length is not null then
      return new;
    end if;
  else
    if new.window_opened_at is null or new.window_length is not null
       or (tg_op = 'UPDATE' and old.window_opened_at is not null) then
      return new;
    end if;
  end if;
  select s.free_publish_window into v_length from public.memorial_access_settings s where s.id;
  if v_length is null then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  new.window_length := v_length;
  return new;
end;
$$;

revoke all on function public.record_free_window_length_v1() from public, anon, authenticated, service_role;

drop trigger if exists memorial_access_events_record_window_length on public.memorial_access_events;
create trigger memorial_access_events_record_window_length
before insert on public.memorial_access_events
for each row execute function public.record_free_window_length_v1();

drop trigger if exists free_publication_waivers_record_window_length on public.free_publication_waivers;
create trigger free_publication_waivers_record_window_length
before insert or update of window_opened_at on public.free_publication_waivers
for each row execute function public.record_free_window_length_v1();

-- B2. Durées historiques. Une fenêtre déjà ouverte reçoit la durée que
-- prouvent les échéances qu'elle a réellement posées : celle d'un
-- brouillon ancré dans cette fenêtre (free_publish_until - ouverture),
-- parmi les durées qui ont existé (168 h M1-A, 240 h V8, 360 h 10-B2), et
-- seulement si cette preuve est unique. Sinon la durée reste NULL — jamais
-- attribuée arbitrairement.
update public.memorial_access_events e
   set window_length = p.length
  from (
    select e2.id, min(m.free_publish_until - e2.created_at) as length,
           count(distinct m.free_publish_until - e2.created_at) as proofs
      from public.memorial_access_events e2
      join public.memorials m
        on m.owner_id = e2.owner_id
       and m.free_anchor_at <= e2.created_at
       and m.free_publish_until > e2.created_at
       and m.free_publish_until - e2.created_at in (interval '168 hours', interval '240 hours', interval '360 hours')
     where e2.event = 'free.window_opened' and e2.window_length is null
     group by e2.id
  ) p
 where e.id = p.id and p.proofs = 1;

update public.free_publication_waivers w
   set window_length = p.length
  from (
    select w2.id, min(m.free_publish_until - w2.window_opened_at) as length,
           count(distinct m.free_publish_until - w2.window_opened_at) as proofs
      from public.free_publication_waivers w2
      join public.memorials m
        on m.owner_id = w2.owner_id
       and m.free_anchor_at <= w2.window_opened_at
       and m.free_publish_until > w2.window_opened_at
       and m.free_publish_until - w2.window_opened_at in (interval '168 hours', interval '240 hours', interval '360 hours')
     where w2.window_opened_at is not null and w2.window_length is null
     group by w2.id
  ) p
 where w.id = p.id and p.proofs = 1;

-- B3. LA durée d'une fenêtre : celle enregistrée à son ouverture (journal,
-- sinon dérogation) ; à défaut — fenêtre pas encore ouverte (aperçu d'une
-- première sauvegarde) ou durée historique non établie — la règle en
-- vigueur, exactement comme avant 10-B2.
create or replace function public.free_window_length_v1(p_owner_id uuid, p_opened_at timestamptz)
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select max(e.window_length) from public.memorial_access_events e
      where e.owner_id = p_owner_id and e.event = 'free.window_opened' and e.created_at = p_opened_at),
    (select max(w.window_length) from public.free_publication_waivers w
      where w.owner_id = p_owner_id and w.window_opened_at = p_opened_at),
    (select s.free_publish_window from public.memorial_access_settings s where s.id)
  );
$$;

revoke all on function public.free_window_length_v1(uuid, timestamptz) from public, anon, authenticated, service_role;

comment on function public.free_window_length_v1(uuid, timestamptz) is
  'Chef 10, 10-B2. Durée de la fenêtre gratuite d''une adresse ouverte à cet instant : durée enregistrée à son ouverture, sinon règle en vigueur. Lue par free_window_status_v1, anchor_free_memorial_v1, owner_free_publication_status_v1, preview_free_draft_save_v1.';

-- B4. Les quatre fonctions d'éligibilité : corps inchangés, sauf chaque
-- calcul de fin de fenêtre (`ancre + free_publish_window` devient
-- `ancre + free_window_length_v1(adresse, ancre)`). Droits conservés par
-- `create or replace`.
create or replace function public.free_window_status_v1(p_owner_id uuid, p_now timestamptz)
returns table (outcome text, anchor_at timestamptz, waiver_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_window_opened_at timestamptz;
  v_publications integer;
  v_waiver public.free_publication_waivers%rowtype;
begin
  select * into v_settings from public.memorial_access_settings where id;
  if not found then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  select w.window_opened_at, w.publications into v_window_opened_at, v_publications
    from public.free_access_window_v1(p_owner_id, p_now) w;
  if v_publications < v_settings.free_publications_per_owner then
    if v_window_opened_at is null then
      return query select 'open_new'::text, p_now, null::uuid;
      return;
    end if;
    if p_now < v_window_opened_at + public.free_window_length_v1(p_owner_id, v_window_opened_at) then
      return query select 'inherit'::text, v_window_opened_at, null::uuid;
      return;
    end if;
  end if;
  select * into v_waiver
    from public.free_publication_waivers w
   where w.owner_id = p_owner_id and w.consumed_at is null and w.revoked_at is null;
  if not found then
    return query select 'unavailable'::text, null::timestamptz, null::uuid;
    return;
  end if;
  if v_waiver.window_opened_at is null then
    return query select 'waiver_new'::text, p_now, v_waiver.id;
    return;
  end if;
  if p_now < v_waiver.window_opened_at + public.free_window_length_v1(p_owner_id, v_waiver.window_opened_at) then
    return query select 'waiver_inherit'::text, v_waiver.window_opened_at, v_waiver.id;
    return;
  end if;
  return query select 'unavailable'::text, null::timestamptz, null::uuid;
end;
$$;

create or replace function public.anchor_free_memorial_v1(
  p_memorial_id uuid,
  p_owner_id uuid
)
returns table (outcome text, free_anchor_at timestamptz, free_publish_until timestamptz, free_draft_until timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_settings public.memorial_access_settings%rowtype;
  v_status text;
  v_anchor timestamptz;
  v_waiver uuid;
  v_prep_until timestamptz;
  v_now timestamptz := clock_timestamp();
begin
  if p_memorial_id is null or p_owner_id is null then
    raise exception 'invalid free memorial anchor request' using errcode = '22023';
  end if;
  select * into v_memorial from public.memorials m where m.id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id or v_memorial.status = 'archived' then
    return query select 'refused'::text, null::timestamptz, null::timestamptz, null::timestamptz;
    return;
  end if;
  if v_memorial.access_level is distinct from 'avis' then
    return query select 'not_free'::text, null::timestamptz, null::timestamptz, null::timestamptz;
    return;
  end if;
  if v_memorial.free_anchor_at is not null
     and (v_memorial.first_published_at is not null or v_now < v_memorial.free_publish_until) then
    return query select 'already_anchored'::text, v_memorial.free_anchor_at,
                        v_memorial.free_publish_until, v_memorial.free_draft_until;
    return;
  end if;
  if v_memorial.free_anchor_at is null and v_memorial.first_published_at is not null then
    return query select 'refused'::text, null::timestamptz, null::timestamptz, null::timestamptz;
    return;
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  -- Verrous : mémorial, propriétaire, puis dérogation.
  perform 1 from public.owners o where o.id = p_owner_id for update;
  select s.outcome, s.anchor_at, s.waiver_id into v_status, v_anchor, v_waiver
    from public.free_window_status_v1(p_owner_id, v_now) s;

  -- Brouillon déjà ancré, fenêtre close, jamais publié.
  if v_memorial.free_anchor_at is not null then
    if v_status not in ('open_new', 'waiver_new', 'waiver_inherit') then
      return query select 'already_anchored'::text, v_memorial.free_anchor_at,
                          v_memorial.free_publish_until, v_memorial.free_draft_until;
      return;
    end if;
    if v_status in ('open_new', 'waiver_new') then
      insert into public.memorial_access_events (memorial_id, owner_id, event, from_level, to_level, created_at)
      values (p_memorial_id, p_owner_id, 'free.window_opened', 'avis', 'avis', v_now);
    end if;
    if v_status = 'waiver_new' then
      update public.free_publication_waivers
         set window_opened_at = v_anchor
       where id = v_waiver and window_opened_at is null and consumed_at is null and revoked_at is null;
    end if;
    update public.memorials
       set free_publish_until = v_anchor + public.free_window_length_v1(p_owner_id, v_anchor)
     where id = p_memorial_id;
    return query select 'free_window_opened'::text, v_memorial.free_anchor_at,
                        v_anchor + public.free_window_length_v1(p_owner_id, v_anchor), v_memorial.free_draft_until;
    return;
  end if;

  -- Premier ancrage, sans droit de publication gratuite : jamais bloquant.
  -- Préparation : 45 jours à compter de ce premier enregistrement durable,
  -- SAUF si ce brouillon en remplace un autre dont la préparation court
  -- encore (brouillon gratuit de l'adresse, jamais publié, même archivé) :
  -- il en hérite alors la fin, sans la prolonger. Seul un brouillon créé
  -- après l'expiration du précédent reçoit sa propre période (décision QG).
  if v_status = 'unavailable' then
    select max(m.free_draft_until) into v_prep_until
      from public.memorials m
     where m.owner_id = p_owner_id
       and m.id <> p_memorial_id
       and m.access_level = 'avis'
       and m.first_published_at is null
       and m.free_draft_until > v_now;
    v_prep_until := coalesce(v_prep_until, v_now + v_settings.free_draft_retention);
    update public.memorials
       set free_anchor_at = v_now,
           free_publish_until = v_now,
           free_draft_until = v_prep_until
     where id = p_memorial_id;
    insert into public.memorial_access_events (memorial_id, owner_id, event, from_level, to_level, created_at)
    values (p_memorial_id, p_owner_id, 'free.anchored_without_window', 'avis', 'avis', v_now);
    return query select 'anchored_without_free_publication'::text, v_now, v_now, v_prep_until;
    return;
  end if;

  -- Premier ancrage avec droit : fenêtre de l'adresse ou de la dérogation.
  if v_status in ('open_new', 'waiver_new') then
    insert into public.memorial_access_events (memorial_id, owner_id, event, from_level, to_level, created_at)
    values (p_memorial_id, p_owner_id, 'free.window_opened', 'avis', 'avis', v_now);
  end if;
  if v_status = 'waiver_new' then
    update public.free_publication_waivers
       set window_opened_at = v_anchor
     where id = v_waiver and window_opened_at is null and consumed_at is null and revoked_at is null;
  end if;
  update public.memorials
     set free_anchor_at = v_anchor,
         free_publish_until = v_anchor + public.free_window_length_v1(p_owner_id, v_anchor),
         free_draft_until = v_anchor + v_settings.free_draft_retention
   where id = p_memorial_id;
  insert into public.memorial_access_events (memorial_id, owner_id, event, from_level, to_level, created_at)
  values (p_memorial_id, p_owner_id, 'free.anchored', 'avis', 'avis', v_now);
  return query select 'anchored'::text, v_anchor,
                      v_anchor + public.free_window_length_v1(p_owner_id, v_anchor),
                      v_anchor + v_settings.free_draft_retention;
end;
$$;

create or replace function public.owner_free_publication_status_v1(p_owner_id uuid)
returns table (
  free_status text,
  window_status text,
  window_until timestamptz,
  quota_used boolean,
  publications_in_period integer,
  waiver_active boolean,
  renews_at timestamptz,
  renewal text,
  active_free_drafts integer,
  max_free_drafts integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_now timestamptz := clock_timestamp();
  v_status text;
  v_anchor timestamptz;
  v_window_opened timestamptz;
  v_publications integer;
  v_quota_used boolean;
  v_waiver boolean;
  v_active integer;
  v_free_status text;
  v_until timestamptz;
  v_pub_end timestamptz;
  v_window_end timestamptz;
  v_renews timestamptz;
  v_renewal text := 'not_applicable';
  v_check text;
begin
  if p_owner_id is null then
    raise exception 'invalid free publication status request' using errcode = '22023';
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  perform 1 from public.owners o where o.id = p_owner_id;
  if not found then
    return query select 'refused'::text, null::text, null::timestamptz, null::boolean, null::integer,
                        null::boolean, null::timestamptz, 'undetermined'::text, null::integer,
                        v_settings.free_active_drafts_per_owner;
    return;
  end if;

  -- Les règles elles-mêmes, au même instant.
  select s.outcome, s.anchor_at into v_status, v_anchor
    from public.free_window_status_v1(p_owner_id, v_now) s;
  select w.window_opened_at, w.publications into v_window_opened, v_publications
    from public.free_access_window_v1(p_owner_id, v_now) w;
  v_quota_used := v_publications >= v_settings.free_publications_per_owner;
  v_waiver := exists (
    select 1 from public.free_publication_waivers w
     where w.owner_id = p_owner_id and w.consumed_at is null and w.revoked_at is null);

  -- Même prédicat que create_free_memorial_v1.
  select count(*)::integer into v_active
    from public.memorials m
   where m.owner_id = p_owner_id
     and m.access_level = 'avis'
     and m.first_published_at is null
     and m.status <> 'archived'
     and (m.free_draft_until is null or v_now < m.free_draft_until);

  if v_status in ('inherit', 'waiver_inherit') then
    v_free_status := 'window_open';
    v_until := v_anchor + public.free_window_length_v1(p_owner_id, v_anchor);
  elsif v_status in ('open_new', 'waiver_new') then
    v_free_status := 'opens_on_next_save';
  else
    v_free_status := case when v_quota_used then 'used' else 'expired' end;
    -- Le compte retrouve un droit quand (a) assez de publications gratuites
    -- sont sorties de la période pour repasser sous le quota ET (b) plus
    -- aucune fenêtre n'a été ouverte dans le cycle.
    if v_quota_used then
      select public.free_period_end_v1(ev.created_at, v_settings.free_publication_quota_window)
        into v_pub_end
        from public.memorial_access_events ev
       where ev.owner_id = p_owner_id
         and ev.event = 'free.first_published'
         and ev.created_at > v_now - v_settings.free_publication_quota_window
       order by ev.created_at
       offset (v_publications - v_settings.free_publications_per_owner)
       limit 1;
    end if;
    if v_window_opened is not null then
      v_window_end := public.free_period_end_v1(v_window_opened, v_settings.free_window_cycle);
    end if;
    v_renews := greatest(v_pub_end, v_window_end);
    if v_renews is null
       or (v_quota_used and v_pub_end is null)
       or (v_window_opened is not null and v_window_end is null) then
      v_renews := null;
      v_renewal := 'undetermined';
    else
      -- Contre-vérification par la règle elle-même : à cet instant, le
      -- compte doit avoir retrouvé un droit ; sinon aucune date n'est donnée.
      select s.outcome into v_check from public.free_window_status_v1(p_owner_id, v_renews) s;
      if v_check in ('open_new', 'waiver_new') then
        v_renewal := 'scheduled';
      else
        v_renews := null;
        v_renewal := 'undetermined';
      end if;
    end if;
  end if;

  return query select v_free_status, v_status, v_until, v_quota_used, v_publications, v_waiver,
                      v_renews, v_renewal, v_active, v_settings.free_active_drafts_per_owner;
end;
$$;

create or replace function public.preview_free_draft_save_v1(p_owner_id uuid, p_transfer_key text)
returns table (
  outcome text,
  active_free_drafts integer,
  max_free_drafts integer,
  memorial_id uuid,
  free_publish_until timestamptz,
  free_draft_until timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_now timestamptz := clock_timestamp();
  v_active integer;
  v_memorial public.memorials%rowtype;
  v_status text;
  v_anchor timestamptz;
  v_prep timestamptz;
  v_latest uuid;
begin
  if p_owner_id is null then
    raise exception 'invalid free draft preview request' using errcode = '22023';
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  perform 1 from public.owners o where o.id = p_owner_id;
  if not found then
    return query select 'refused'::text, 0, v_settings.free_active_drafts_per_owner,
                        null::uuid, null::timestamptz, null::timestamptz;
    return;
  end if;
  select count(*)::integer into v_active
    from public.memorials m
   where m.owner_id = p_owner_id
     and m.access_level = 'avis'
     and m.first_published_at is null
     and m.status <> 'archived'
     and (m.free_draft_until is null or v_now < m.free_draft_until);

  if p_transfer_key is not null then
    select m.* into v_memorial
      from public.guest_draft_transfers t
      join public.memorials m on m.id = t.memorial_id
     where t.owner_id = p_owner_id and t.transfer_key = p_transfer_key;
    if found then
      return query select 'resume'::text, v_active, v_settings.free_active_drafts_per_owner, v_memorial.id,
                          case when v_memorial.first_published_at is null
                                    and v_memorial.free_publish_until > v_now
                               then v_memorial.free_publish_until end,
                          v_memorial.free_draft_until;
      return;
    end if;
  end if;

  if v_active >= v_settings.free_active_drafts_per_owner then
    select m.id into v_latest
      from public.memorials m
     where m.owner_id = p_owner_id
       and m.access_level = 'avis'
       and m.first_published_at is null
       and m.status <> 'archived'
       and (m.free_draft_until is null or v_now < m.free_draft_until)
     order by m.created_at desc
     limit 1;
    return query select 'limit_reached'::text, v_active, v_settings.free_active_drafts_per_owner,
                        v_latest, null::timestamptz, null::timestamptz;
    return;
  end if;

  -- Mêmes branches que le premier ancrage d'anchor_free_memorial_v1.
  select s.outcome, s.anchor_at into v_status, v_anchor
    from public.free_window_status_v1(p_owner_id, v_now) s;
  if v_status = 'unavailable' then
    select max(m.free_draft_until) into v_prep
      from public.memorials m
     where m.owner_id = p_owner_id
       and m.access_level = 'avis'
       and m.first_published_at is null
       and m.free_draft_until > v_now;
    return query select 'create'::text, v_active, v_settings.free_active_drafts_per_owner, null::uuid,
                        null::timestamptz, coalesce(v_prep, v_now + v_settings.free_draft_retention);
    return;
  end if;
  return query select 'create'::text, v_active, v_settings.free_active_drafts_per_owner, null::uuid,
                      v_anchor + public.free_window_length_v1(p_owner_id, v_anchor),
                      v_anchor + v_settings.free_draft_retention;
end;
$$;

-- B5. Droits. Le déclencheur d'événement C3 ferme toute fonction créée ou
-- remplacée dans public ; les droits V8 sont donc réaccordés ici, à
-- l'identique : les trois points d'entrée au seul service_role,
-- free_window_status_v1 et le déclencheur de récupération à aucun rôle.
revoke all on function public.free_window_status_v1(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.anchor_free_memorial_v1(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.owner_free_publication_status_v1(uuid) from public, anon, authenticated, service_role;
revoke all on function public.preview_free_draft_save_v1(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.memorials_derive_free_recovery_v1() from public, anon, authenticated, service_role;
grant execute on function public.anchor_free_memorial_v1(uuid, uuid) to service_role;
grant execute on function public.owner_free_publication_status_v1(uuid) to service_role;
grant execute on function public.preview_free_draft_save_v1(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- C. Nouvelles durées
-- ---------------------------------------------------------------------
-- 360 h <= free_draft_retention (1 080 h) : la contrainte
-- memorial_access_settings_v8_coherent reste satisfaite.
update public.memorial_access_settings
   set free_publish_window = interval '360 hours',
       free_private_extension = interval '1080 hours',
       updated_at = now()
 where id;

comment on table public.memorial_access_settings is
  'HERITAGE Direct M1-A, aligné V8 par QG 008, durées 10-B2 (Chef 10). Une seule ligne. Durées réelles : publication gratuite 360 h (15 j) après l''ancre, pour les fenêtres OUVERTES sous cette valeur (chaque fenêtre garde la durée enregistrée à son ouverture) ; préparation 1080 h (45 j) après l''ancre ; visibilité 1080 h (45 j) après la première publication ; conservation privée d''un hommage publié 1080 h (45 j) après la fin de sa visibilité ; récupération d''un brouillon jamais publié 168 h (7 j) après la fin de sa préparation. Quota : 1 publication gratuite par adresse sur 12 mois glissants. Lue par les triggers et fonctions ; ligne absente = refus. Modifiée uniquement par SQL relu.';

comment on column public.memorial_access_settings.free_publish_window is
  'Chef 10, 10-B2. Durée d''une fenêtre de publication gratuite OUVERTE sous cette valeur : 360 h (15 jours). Enregistrée à l''ouverture de chaque fenêtre ; la changer ne modifie jamais une fenêtre déjà ouverte.';

-- ---------------------------------------------------------------------
-- D. Rattrapage sécurisé (rejouable)
-- ---------------------------------------------------------------------
-- Fenêtres V8 : une fenêtre ouverte pour 240 h dont la fin à 360 h (depuis
-- son ouverture HISTORIQUE) n'est pas dépassée devient une fenêtre de
-- 360 h — journal et dérogation active. C'est ce qui rend aux adresses,
-- et donc aux brouillons de remplacement, les 15 jours décidés par la PO.
-- Brouillons jamais publiés : une échéance V8 (ouverture + 240 h) devient
-- ouverture + 360 h SEULEMENT si la fenêtre ouverte à cet instant a
-- désormais 360 h enregistrées : un brouillon suit toujours sa fenêtre. Hommages gratuits publiés : conservation V8 (fin publique +
-- 168 h) -> fin publique + 1 080 h, si elle n'est pas déjà dépassée.
-- Jamais touchés : fenêtres d'une autre durée (M1-A) ou sans durée établie,
-- fenêtres nulles, lignes archivées, Premium, ancres, premières
-- publications, quotas, updated_at. Une ligne rattrapée n'a plus la forme
-- V8 : un second passage ne change rien.
drop function if exists public.chef10_b2_backfill_durations_v1();
create function public.chef10_b2_backfill_durations_v1()
returns table (windows_extended integer, drafts_extended integer, publications_extended integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_windows integer;
  v_waivers integer;
  v_drafts integer;
  v_publications integer;
begin
  perform 1 from public.memorial_access_settings s
   where s.id
     and s.free_publish_window = interval '360 hours'
     and s.free_private_extension = interval '1080 hours'
     and s.free_draft_recovery_extension = interval '168 hours';
  if not found then
    raise exception '10-B2 durations are not in force; backfill refused, nothing changed'
      using errcode = 'HD500';
  end if;
  if exists (select 1 from public.chef10_b2_ambiguities_v1() a where a.bloquant and a.nombre > 0) then
    raise exception '10-B2 backfill refused: unresolved ambiguities (see chef10_b2_ambiguites.sql); nothing changed'
      using errcode = 'HD500';
  end if;

  update public.memorial_access_events e
     set window_length = interval '360 hours'
   where e.event = 'free.window_opened'
     and e.window_length = interval '240 hours'
     and e.created_at + interval '360 hours' > v_now;
  get diagnostics v_windows = row_count;

  update public.free_publication_waivers w
     set window_length = interval '360 hours'
   where w.window_length = interval '240 hours'
     and w.consumed_at is null and w.revoked_at is null
     and w.window_opened_at + interval '360 hours' > v_now;
  get diagnostics v_waivers = row_count;

  alter table public.memorials disable trigger memorials_set_updated_at;

  update public.memorials m
     set free_publish_until = m.free_publish_until - interval '240 hours' + interval '360 hours'
   where m.access_level = 'avis'
     and m.first_published_at is null
     and m.status <> 'archived'
     and m.free_anchor_at is not null
     and m.free_publish_until > m.free_anchor_at
     and m.free_publish_until - interval '240 hours' + interval '360 hours' > v_now
     -- le brouillon suit SA fenêtre : prolongé seulement si la fenêtre ouverte
     -- à cet instant a désormais, enregistrés, ses 15 jours
     and (
       exists (
         select 1 from public.memorial_access_events ev
          where ev.owner_id = m.owner_id
            and ev.event = 'free.window_opened'
            and ev.created_at = m.free_publish_until - interval '240 hours'
            and ev.window_length = interval '360 hours')
       or exists (
         select 1 from public.free_publication_waivers w
          where w.owner_id = m.owner_id
            and w.window_opened_at = m.free_publish_until - interval '240 hours'
            and w.window_length = interval '360 hours')
     );
  get diagnostics v_drafts = row_count;

  update public.memorials m
     set free_private_until = m.free_public_until + interval '1080 hours'
   where m.access_level = 'avis'
     and m.first_published_at is not null
     and m.status <> 'archived'
     and m.free_public_until is not null
     and m.free_private_until = m.free_public_until + interval '168 hours'
     and m.free_public_until + interval '1080 hours' > v_now;
  get diagnostics v_publications = row_count;

  alter table public.memorials enable trigger memorials_set_updated_at;

  return query select v_windows + v_waivers, v_drafts, v_publications;
end;
$$;

revoke all on function public.chef10_b2_backfill_durations_v1() from public, anon, authenticated, service_role;

comment on function public.chef10_b2_backfill_durations_v1() is
  'Chef 10, 10-B2. Rattrapage sur les durées 10-B2 : fenêtres V8 encore dans leurs 15 jours -> 360 h ; brouillons -> ouverture historique + 15 j, seulement avec leur fenêtre ; refusé si une ambiguïté bloquante subsiste ; hommages gratuits publiés -> fin publique historique + 45 j de conservation privée ; jamais au-delà d''une échéance déjà dépassée. Rejouable. Réservé au propriétaire du schéma.';

do $$
declare
  v record;
begin
  select * into v from public.chef10_b2_backfill_durations_v1();
  raise notice '10-B2 backfill: % window(s) extended to 15 days, % draft deadline(s) extended to 15 days, % free publication(s) given 45 days of private keeping',
    v.windows_extended, v.drafts_extended, v.publications_extended;
end;
$$;

commit;

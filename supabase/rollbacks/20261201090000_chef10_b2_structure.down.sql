-- HERITAGE HOMMAGE — Chef 10, lot 10-B2 : RETOUR ARRIÈRE STRUCTUREL
-- COMPLET.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement ;
-- uniquement sur décision explicite du QG.
--
-- Rétablit exactement l'état V8 de QG 008 / QG 017 : les quatre fonctions
-- d'éligibilité recalculent de nouveau la fin d'une fenêtre avec le réglage
-- général, et la structure 10-B2 est retirée (free_window_length_v1, le
-- garde-fou chef10_b2_ambiguities_v1, les
-- déclencheurs et colonnes window_length, le réglage distinct de
-- récupération des brouillons, la fonction de rattrapage).
--
-- PRÉALABLE : le retour arrière des paramètres
-- (20261201090000_chef10_b2_parameters.down.sql) a été appliqué.
--
-- REFUSÉ, sans rien changer, tant qu'une fenêtre ouverte dépend encore de
-- sa durée enregistrée : retirer la structure à ce moment rendrait le
-- statut officiel incohérent avec la publication effective (diagnostic du
-- 1er décembre 2026). Ce délai est BORNÉ : après le retour arrière des
-- paramètres, toute nouvelle fenêtre est enregistrée à la durée du réglage
-- général et ne bloque donc pas ; seules les fenêtres ouvertes AVANT lui
-- peuvent bloquer, et la plus longue (360 h) se ferme au plus 15 jours
-- après lui. Les créations continues de brouillons ne repoussent jamais
-- cette échéance.
--
-- Les échéances enregistrées (fenêtres, conservations privées de 45 jours
-- déjà accordées) ne sont jamais raccourcies. La migration 10-B2 peut être
-- réappliquée ensuite.

begin;

do $$
declare
  v_window interval;
  v_blocking integer;
  v_until timestamptz;
begin
  select s.free_publish_window into v_window from public.memorial_access_settings s
   where s.id and s.free_publish_window = interval '240 hours' and s.free_private_extension = interval '168 hours';
  if not found then
    raise exception 'apply 20261201090000_chef10_b2_parameters.down.sql first; structure rollback refused, nothing changed'
      using errcode = 'HD500';
  end if;
  select count(*), max(t.until) into v_blocking, v_until from (
    select e.created_at + greatest(e.window_length, v_window) as until
      from public.memorial_access_events e
     where e.event = 'free.window_opened'
       and e.window_length is not null and e.window_length <> v_window
       and e.created_at + greatest(e.window_length, v_window) > clock_timestamp()
    union all
    select w.window_opened_at + greatest(w.window_length, v_window)
      from public.free_publication_waivers w
     where w.window_opened_at is not null
       and w.consumed_at is null and w.revoked_at is null
       and w.window_length is not null and w.window_length <> v_window
       and w.window_opened_at + greatest(w.window_length, v_window) > clock_timestamp()
  ) t;
  if v_blocking > 0 then
    raise exception '% open free window(s) still depend on their recorded length (until %); structure rollback refused, nothing changed', v_blocking, v_until
      using errcode = 'HD500';
  end if;
end;
$$;

-- Fonctions d'éligibilité : corps V8 exacts (QG 008, QG 017).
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
    if p_now < v_window_opened_at + v_settings.free_publish_window then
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
  if p_now < v_waiver.window_opened_at + v_settings.free_publish_window then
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
       set free_publish_until = v_anchor + v_settings.free_publish_window
     where id = p_memorial_id;
    return query select 'free_window_opened'::text, v_memorial.free_anchor_at,
                        v_anchor + v_settings.free_publish_window, v_memorial.free_draft_until;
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
         free_publish_until = v_anchor + v_settings.free_publish_window,
         free_draft_until = v_anchor + v_settings.free_draft_retention
   where id = p_memorial_id;
  insert into public.memorial_access_events (memorial_id, owner_id, event, from_level, to_level, created_at)
  values (p_memorial_id, p_owner_id, 'free.anchored', 'avis', 'avis', v_now);
  return query select 'anchored'::text, v_anchor,
                      v_anchor + v_settings.free_publish_window,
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
    v_until := v_anchor + v_settings.free_publish_window;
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
                      v_anchor + v_settings.free_publish_window,
                      v_anchor + v_settings.free_draft_retention;
end;
$$;

-- Récupération des brouillons : déclencheur QG 008 exact.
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
  select s.free_private_extension into v_recovery from public.memorial_access_settings s where s.id;
  if v_recovery is null then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  new.free_draft_recovery_until := new.free_draft_until + v_recovery;
  return new;
end;
$$;

-- Droits V8 réaccordés à l'identique (le déclencheur C3 ferme toute
-- fonction remplacée dans public) : les trois points d'entrée au seul
-- service_role, free_window_status_v1 et le déclencheur de récupération
-- à aucun rôle.
revoke all on function public.free_window_status_v1(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.anchor_free_memorial_v1(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.owner_free_publication_status_v1(uuid) from public, anon, authenticated, service_role;
revoke all on function public.preview_free_draft_save_v1(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.memorials_derive_free_recovery_v1() from public, anon, authenticated, service_role;
grant execute on function public.anchor_free_memorial_v1(uuid, uuid) to service_role;
grant execute on function public.owner_free_publication_status_v1(uuid) to service_role;
grant execute on function public.preview_free_draft_save_v1(uuid, text) to service_role;

drop function public.chef10_b2_backfill_durations_v1();
drop function public.chef10_b2_ambiguities_v1();
drop function public.free_window_length_v1(uuid, timestamptz);
drop trigger memorial_access_events_record_window_length on public.memorial_access_events;
drop trigger free_publication_waivers_record_window_length on public.free_publication_waivers;
drop function public.record_free_window_length_v1();

alter table public.memorial_access_events
  drop constraint memorial_access_events_window_length_coherent,
  drop column window_length;
alter table public.free_publication_waivers
  drop constraint free_publication_waivers_window_length_coherent,
  drop column window_length;
alter table public.memorial_access_settings
  drop constraint memorial_access_settings_draft_recovery_positive,
  drop column free_draft_recovery_extension;

comment on table public.memorial_access_settings is
  'HERITAGE Direct M1-A, aligné V8 par QG 008. Une seule ligne. Durées réelles : publication gratuite 240 h (10 j) après l''ancre ; préparation 1080 h (45 j) après l''ancre ; visibilité 1080 h (45 j) après la première publication ; récupération 168 h (7 j) après chaque expiration. Quota : 1 publication gratuite par adresse sur 12 mois glissants. Lue par les triggers et fonctions ; ligne absente = refus. Modifiée uniquement par SQL relu.';
comment on column public.memorial_access_settings.free_private_extension is
  'QG 008. Période de récupération après expiration (V8 §4.3 : 7 jours), appliquée à la fin de visibilité d''un avis publié ET à la fin de préparation d''un brouillon gratuit. Ne porte aucune règle d''affichage ni de modification.';
comment on column public.memorial_access_settings.free_publish_window is null;
comment on column public.memorials.free_draft_recovery_until is
  'QG 008. Fin de la période de récupération d''un brouillon gratuit : free_draft_until + 7 jours (V8 §4.3). Dérivée par trigger à chaque pose ou déplacement de free_draft_until ; jamais écrite directement.';

commit;

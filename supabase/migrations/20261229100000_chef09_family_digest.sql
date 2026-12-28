-- Chef 09, 09-Q (2/2) — récapitulatif des nouvelles attentions.
--
-- Étend la préparation O12 (20261119090000, § 10) sans en changer les données :
--   1. le rythme : quotidien (par défaut, décision PO du 28/12/2026),
--      hebdomadaire ou aucun. Une désactivation déjà enregistrée vaut « aucun » ;
--   2. claim_family_digests_v1 : condoléances, gestes symboliques, récits et
--      photographies à examiner, reçus depuis le dernier message ;
--   3. le même journal qu'O12, unique par propriétaire et par jour : quelle que
--      soit la fonction appelée, jamais deux récapitulatifs le même jour.
--
-- claim_/mark_contributions_digest(s)_v1 restent en place, inutilisées.
-- set_contributions_digest_preference_v1 écrit désormais aussi le rythme.
-- Aucune fonction ne lève 40001 : un refus est une réponse.
begin;

alter table public.owner_notification_preferences
  add column digest_rhythm text check (digest_rhythm in ('daily', 'weekly', 'none')),
  -- Retour après « aucun » : ce qui est arrivé entre-temps n'est pas rattrapé.
  add column digest_resumed_at timestamptz;
alter table public.contributions_digest_log add column mail_key uuid;

comment on column public.owner_notification_preferences.digest_rhythm is
  '09-Q. Rythme choisi par la famille. NULL : choix O12 antérieur (contributions_digest = false vaut « aucun »). Sans ligne : quotidien.';

create function public.read_family_digest_rhythm_v1(p_owner_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select coalesce(p.digest_rhythm, case when p.contributions_digest then 'daily' else 'none' end)
      from public.owner_notification_preferences p where p.owner_id = p_owner_id
  ), 'daily');
$$;

create function public.set_family_digest_rhythm_v1(p_owner_id uuid, p_rhythm text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_owner_id is null or p_rhythm is null or p_rhythm not in ('daily', 'weekly', 'none') then
    raise exception 'invalid notification preference' using errcode = '22023';
  end if;
  if not exists (select 1 from public.owners o where o.id = p_owner_id) then
    raise exception 'notification preference refused' using errcode = '42501';
  end if;
  insert into public.owner_notification_preferences as p (owner_id, contributions_digest, digest_rhythm, updated_at)
  values (p_owner_id, p_rhythm = 'daily', p_rhythm, now())
  on conflict (owner_id) do update
    set contributions_digest = excluded.contributions_digest,
        digest_rhythm = excluded.digest_rhythm,
        digest_resumed_at = case
          when p_rhythm <> 'none' and coalesce(p.digest_rhythm, case when p.contributions_digest then 'daily' else 'none' end) = 'none'
          then now() else p.digest_resumed_at end,
        updated_at = excluded.updated_at;
  return p_rhythm;
end;
$$;

-- O12, même signature, mêmes droits, mêmes refus : une seule vérité.
create or replace function public.set_contributions_digest_preference_v1(p_owner_id uuid, p_enabled boolean)
returns table (contributions_digest boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.set_family_digest_rhythm_v1(p_owner_id, case p_enabled when true then 'daily' when false then 'none' end);
  return query select p_enabled;
end;
$$;

-- Réserve les récapitulatifs à envoyer à l'instant p_now, entre 18 h et 22 h
-- (Europe/Paris) : chaque jour, ou le dimanche pour le rythme hebdomadaire. Un
-- dimanche manqué est rattrapé jusqu'au mercredi, sur la même période.
--
-- Période : depuis le dernier message, jamais avant la mise en service, le
-- retour après « aucun » ou quatorze jours. Une issue inconnue compte comme
-- envoyée : la famille retrouve tout dans son espace, et ne reçoit jamais deux
-- fois les mêmes nouvelles. Les plus anciennes attentes passent d'abord.
--
-- Renvoie des nombres et le nom de l'hommage : jamais un nom ni un texte de proche.
create function public.claim_family_digests_v1(p_now timestamptz, p_limit integer)
returns table (
  digest_id uuid,
  mail_key uuid,
  email text,
  rhythm text,
  first_received_at timestamptz,
  memorials jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_local timestamp := p_now at time zone 'Europe/Paris';
  v_day date := v_local::date;
  v_sunday date := v_day - extract(dow from v_local)::integer;
  v_floor timestamptz;
  v_limit integer := least(p_limit, 100);
  v_owner record;
  v_until timestamptz;
  v_summary jsonb;
  v_first timestamptz;
  v_log public.contributions_digest_log%rowtype;
begin
  if p_now is null or p_limit is null or p_limit < 1 then
    raise exception 'invalid digest claim' using errcode = '22023';
  end if;
  update public.family_mail_settings set digests_from = p_now where digests_from is null;
  if v_local::time < time '18:00' or v_local::time >= time '22:00' then return; end if;

  delete from public.contributions_digest_log where digest_day < v_day - 90;
  delete from public.publication_confirmation_mails where claimed_at < p_now - interval '90 days';
  select greatest(s.digests_from, p_now - interval '14 days') into v_floor from public.family_mail_settings s;

  for v_owner in
    with news as (
      select m.owner_id, max(n.created_at) as latest
        from (select memorial_id, created_at from public.messages where created_at > v_floor and created_at <= p_now
              union all
              select memorial_id, created_at from public.symbolic_offerings where created_at > v_floor and created_at <= p_now) n
        join public.memorials m on m.id = n.memorial_id
       group by m.owner_id
    ), family as (
      select o.id, o.email, n.latest, p.digest_resumed_at,
             public.read_family_digest_rhythm_v1(o.id) as rhythm
        from news n
        join public.owners o on o.id = n.owner_id
        left join public.owner_notification_preferences p on p.owner_id = o.id
    ), due as (
      select f.*, case f.rhythm when 'daily' then v_day else v_sunday end as slot
        from family f
       where f.rhythm = 'daily' or (f.rhythm = 'weekly' and v_day - v_sunday <= 3)
    )
    select d.id, d.email, d.rhythm, d.slot, period.since, own.status, own.covered_until
      from due d
      left join public.contributions_digest_log own on own.owner_id = d.id and own.digest_day = d.slot
      cross join lateral (
        select greatest(v_floor, d.digest_resumed_at, max(l.covered_until)) as since
          from public.contributions_digest_log l
         where l.owner_id = d.id and l.digest_day <> d.slot and l.status in ('sent', 'claimed')
      ) period
     where d.latest > period.since
       and (own.id is null or (own.attempts < 2 and (own.status = 'failed'
             or (own.status = 'claimed' and own.mail_key is not null
                 and own.claimed_at between p_now - interval '13 minutes' and p_now - interval '2 minutes'))))
       -- Un seul message par jour, même après un changement de rythme.
       and not exists (select 1 from public.contributions_digest_log l
                        where l.owner_id = d.id and l.digest_day <> d.slot and l.status in ('sent', 'claimed')
                          and (l.claimed_at at time zone 'Europe/Paris')::date = v_day)
       and public.owner_email_verified_v1(d.id)
     order by period.since, d.id
  loop
    exit when v_limit <= 0;
    -- Une reprise après une issue inconnue porte sur exactement la même période.
    v_until := case
      when v_owner.status = 'claimed' then v_owner.covered_until
      when v_owner.rhythm = 'weekly' then least(p_now, (v_sunday + 1)::timestamp at time zone 'Europe/Paris')
      else p_now end;

    select jsonb_agg(jsonb_build_object(
             'display_name', x.display_name, 'language', x.language,
             'condolences', x.condolences, 'offerings', x.offerings,
             'stories', x.stories, 'photos', x.photos) order by x.created_at, x.id),
           min(least(x.first_message, x.first_offering))
      into v_summary, v_first
      from (
        select m.id, m.created_at, m.language, s.content #>> '{hero,displayName}' as display_name,
               msg.condolences, msg.stories, msg.photos, msg.first_message, gift.offerings, gift.first_offering
          from public.memorials m
          join public.memorial_published_snapshots s on s.memorial_id = m.id
          cross join lateral (select public.contribution_categories_in_effect_v1(m.id) as on_,
                                     public.contributions_rubric_public_v1(m.id, p_now) as rubric) c
          cross join lateral (
            select count(*) filter (where g.message_type = 'condolence') as condolences,
                   count(*) filter (where g.message_type = 'testimonial') as stories,
                   count(*) filter (where g.message_type = 'photo') as photos,
                   min(g.created_at) as first_message
              from public.messages g
             where g.memorial_id = m.id and c.rubric
               and g.created_at > v_owner.since and g.created_at <= v_until
               and ((g.message_type = 'condolence' and g.status = 'published' and (c.on_ ->> 'condolences')::boolean)
                 or (g.message_type = 'testimonial' and g.status = 'pending' and (c.on_ ->> 'stories')::boolean)
                 or (g.message_type = 'photo' and g.status = 'pending' and (c.on_ ->> 'photos')::boolean))
          ) msg
          cross join lateral (
            select count(*) as offerings, min(g.created_at) as first_offering
              from public.symbolic_offerings g
             where g.memorial_id = m.id and g.created_at > v_owner.since and g.created_at <= v_until
          ) gift
         where m.owner_id = v_owner.id
           and public.memorial_publicly_visible_v1(m.id, p_now)
      ) x
     where x.condolences + x.stories + x.photos + x.offerings > 0;
    continue when v_summary is null;

    -- Deux passages simultanés : la même condition, relue sous le verrou de la ligne.
    insert into public.contributions_digest_log as l (owner_id, digest_day, status, covered_until, claimed_at, mail_key)
    values (v_owner.id, v_owner.slot, 'claimed', v_until, p_now, gen_random_uuid())
    on conflict (owner_id, digest_day) do update
      set status = 'claimed', attempts = l.attempts + 1, covered_until = excluded.covered_until, claimed_at = p_now,
          mail_key = case when l.status = 'failed' then excluded.mail_key else l.mail_key end
      where l.attempts < 2 and (l.status = 'failed'
         or (l.status = 'claimed' and l.mail_key is not null
             and l.claimed_at between p_now - interval '13 minutes' and p_now - interval '2 minutes'))
    returning * into v_log;
    continue when not found;

    v_limit := v_limit - 1;
    return query select v_log.id, v_log.mail_key, v_owner.email, v_owner.rhythm, v_first, v_summary;
  end loop;
end;
$$;

-- Issue : sent, ou failed (refus explicite). Une issue inconnue n'est pas
-- marquée. Résultats : updated, refused.
create function public.mark_family_digest_v1(p_digest_id uuid, p_mail_key uuid, p_status text, p_provider_message_id text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_digest_id is null or p_mail_key is null or p_status is null or p_status not in ('sent', 'failed') then
    raise exception 'invalid digest outcome' using errcode = '22023';
  end if;
  update public.contributions_digest_log
     set status = p_status,
         sent_at = case when p_status = 'sent' then now() end,
         provider_message_id = case when p_status = 'sent' then nullif(left(p_provider_message_id, 200), '') end
   where id = p_digest_id and mail_key = p_mail_key and status = 'claimed';
  return case when found then 'updated' else 'refused' end;
end;
$$;

revoke all on function public.read_family_digest_rhythm_v1(uuid) from public, anon, authenticated;
revoke all on function public.set_family_digest_rhythm_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_family_digests_v1(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.mark_family_digest_v1(uuid, uuid, text, text) from public, anon, authenticated;
-- La garde C3 ferme toute fonction recréée : le droit d'O12 est réaccordé.
grant execute on function public.set_contributions_digest_preference_v1(uuid, boolean) to service_role;
grant execute on function public.read_family_digest_rhythm_v1(uuid) to service_role;
grant execute on function public.set_family_digest_rhythm_v1(uuid, text) to service_role;
grant execute on function public.claim_family_digests_v1(timestamptz, integer) to service_role;
grant execute on function public.mark_family_digest_v1(uuid, uuid, text, text) to service_role;

commit;

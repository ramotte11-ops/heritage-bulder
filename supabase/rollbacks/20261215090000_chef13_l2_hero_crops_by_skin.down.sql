-- 13-L2 — retour arrière de 20261215090000_chef13_l2_hero_crops_by_skin.sql.
--
-- Rétablit à l'identique le corps 11-D de check_post_publication_content_v1.
-- Refusé (SQLSTATE 55000) dès qu'un brouillon ou un instantané publié porte un
-- hero.photo.cropsBySkin : le corps 11-D rejetterait alors toute modification
-- de la photo de ces hommages. Aucune donnée n'est jamais modifiée ici.
begin;

lock table public.memorial_drafts, public.memorial_published_snapshots in share mode;

do $$
begin
  if exists (select 1 from public.memorial_drafts where content #> '{hero,photo}' ? 'cropsBySkin')
     or exists (select 1 from public.memorial_published_snapshots where content #> '{hero,photo}' ? 'cropsBySkin') then
    raise exception '13-L2 rollback refused: an Épure crop is stored (hero.photo.cropsBySkin)'
      using errcode = '55000';
  end if;
end;
$$;

create or replace function public.check_post_publication_content_v1(
  p_memorial_id uuid, p_owner_id uuid, p_previous jsonb, p_content jsonb, p_published jsonb
)
returns void language plpgsql set search_path = ''
as $$
declare
  practical text[] := array['date','time','venueName','address','access','note'];
  ceremony_allowed boolean := public.memorial_announced_ceremony_v1(p_memorial_id,p_owner_id);
  photo jsonb := p_content #> '{hero,photo}';
  phrase jsonb := p_content #> '{hero,shortPhrase}';
  field text;
  detail jsonb;
begin
  if jsonb_typeof(p_content -> 'hero') is distinct from jsonb_typeof(p_previous -> 'hero')
     or ((p_content -> 'hero') - array['shortPhrase','photo']) is distinct from
        ((p_previous -> 'hero') - array['shortPhrase','photo'])
     or exists (
       select from unnest(array['T04','A00','A04','A14']) k
       where p_content -> 'guidedFlow' -> k is distinct from p_previous -> 'guidedFlow' -> k
     )
     or ((p_published -> 'deathNotice' is null or p_published -> 'deathNotice'='null'::jsonb)
         and p_content -> 'deathNotice' is distinct from p_previous -> 'deathNotice')
     or (not ceremony_allowed and p_content -> 'ceremony' is distinct from p_previous -> 'ceremony')
     or (ceremony_allowed and p_content -> 'ceremony' is distinct from p_previous -> 'ceremony'
         and (jsonb_typeof(p_content -> 'ceremony') is distinct from 'object'
           or ((p_content -> 'ceremony') - practical) is distinct from ((p_previous -> 'ceremony') - practical))) then
    raise exception 'memorial edit changed a protected field' using errcode='23514';
  end if;

  if ceremony_allowed then
    foreach field in array practical loop
      detail := p_content -> 'ceremony' -> field;
      if detail is distinct from (p_previous -> 'ceremony' -> field)
         and detail is not null and jsonb_typeof(detail) <> 'null' then
        if jsonb_typeof(detail) <> 'string'
           or (field='date' and detail #>> '{}' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
           or (field='time' and detail #>> '{}' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
          raise exception 'invalid ceremony detail' using errcode='23514';
        end if;
        if field='date' then
          begin
            perform (detail #>> '{}')::date;
          exception when datetime_field_overflow or invalid_datetime_format then
            raise exception 'invalid ceremony date' using errcode='23514';
          end;
        end if;
      end if;
    end loop;
  end if;

  if phrase is distinct from p_previous #> '{hero,shortPhrase}'
     and phrase is not null and jsonb_typeof(phrase) <> 'null'
     and (jsonb_typeof(phrase) <> 'string' or char_length(phrase #>> '{}') > 40) then
    raise exception 'invalid family phrase' using errcode='23514';
  end if;
  if photo is distinct from p_previous #> '{hero,photo}' and photo is not null and photo <> 'null'::jsonb then
    if jsonb_typeof(photo) <> 'object' or photo - array['mediaId','crop'] <> '{}'::jsonb
       or not exists (select from public.media md
           where md.id::text = photo ->> 'mediaId' and md.memorial_id=p_memorial_id
             and md.owner_id=p_owner_id and md.purpose='hero' and md.media_type='photo' and md.status='ready') then
      raise exception 'main photo unavailable' using errcode='HD422';
    end if;
    if photo -> 'crop' is not null and photo -> 'crop' <> 'null'::jsonb then
      if jsonb_typeof(photo #> '{crop,focalX}') is distinct from 'number'
         or jsonb_typeof(photo #> '{crop,focalY}') is distinct from 'number'
         or jsonb_typeof(photo #> '{crop,zoom}') is distinct from 'number' then
        raise exception 'invalid photo crop' using errcode='23514';
      end if;
      if (photo #>> '{crop,focalX}')::numeric not between 0 and 1
         or (photo #>> '{crop,focalY}')::numeric not between 0 and 1
         or (photo #>> '{crop,zoom}')::numeric <= 0 then
        raise exception 'invalid photo crop' using errcode='23514';
      end if;
    end if;
  end if;
end;
$$;

revoke all on function public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)
  from public, anon, authenticated, service_role;
comment on function public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb) is null;

commit;

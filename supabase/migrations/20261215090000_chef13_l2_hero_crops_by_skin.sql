-- 13-L2 (Chef 13) — double cadrage photographique : stockage additif du cadrage
-- Épure et planchers de zoom, après publication.
--
-- Une seule fonction change : public.check_post_publication_content_v1, le
-- contrôle des modifications familiales après publication (11-D), appelé par
-- commit_memorial_draft_edit_v1, commit_memorial_republication_v1 et la
-- republication 08-C. Rien d'autre n'est modifié : aucune table, aucune
-- colonne, aucune donnée, aucun droit.
--
--   1. hero.photo admet une clé de plus, cropsBySkin, et une seule collection,
--      epure (dossier maître 13-L2 § 3.8) ;
--   2. planchers explicites (validation des observations techniques § 2) :
--      Intemporel 0,85 (auparavant zoom > 0), Épure 0,86, plafond 3 ;
--   3. ces règles ne jugent qu'une photo MODIFIÉE après publication, comme
--      avant : un hommage publié dont la photo ne change pas n'est jamais
--      réévalué ; mediaId, propriété, finalité 'hero', statut 'ready', verrou
--      des autres champs du Hero et des étapes, cérémonie et phrase sont
--      repris à l'identique.
--
-- Les droits existants (REVOKE ALL pour PUBLIC, anon, authenticated et
-- service_role ; appel uniquement depuis les fonctions SECURITY DEFINER) sont
-- conservés par CREATE OR REPLACE et réaffirmés ci-dessous.
--
-- Retour arrière : supabase/rollbacks/20261215090000_chef13_l2_hero_crops_by_skin.down.sql
-- (corps 11-D à l'identique ; refusé si un brouillon ou un instantané porte
-- déjà un cropsBySkin).
begin;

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
    -- 13-L2 : seule clé nouvelle admise, cropsBySkin (cadrage Épure de la même photo).
    if jsonb_typeof(photo) <> 'object' or photo - array['mediaId','crop','cropsBySkin'] <> '{}'::jsonb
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
      -- 13-L2 : plancher Intemporel 0,85 et plafond 3 (auparavant zoom > 0),
      -- appliqués uniquement à une photo modifiée après publication.
      if (photo #>> '{crop,focalX}')::numeric not between 0 and 1
         or (photo #>> '{crop,focalY}')::numeric not between 0 and 1
         or (photo #>> '{crop,zoom}')::numeric not between 0.85 and 3 then
        raise exception 'invalid photo crop' using errcode='23514';
      end if;
    end if;
    -- 13-L2 : cadrage Épure, { "epure": {focalX, focalY, zoom} } et rien d'autre ;
    -- plancher Épure 0,86, plafond 3.
    if photo ? 'cropsBySkin' then
      if jsonb_typeof(photo -> 'cropsBySkin') is distinct from 'object'
         or (photo -> 'cropsBySkin') - 'epure' <> '{}'::jsonb then
        raise exception 'invalid photo crop' using errcode='23514';
      end if;
      if photo #> '{cropsBySkin,epure}' is not null then
        if jsonb_typeof(photo #> '{cropsBySkin,epure}') is distinct from 'object'
           or jsonb_typeof(photo #> '{cropsBySkin,epure,focalX}') is distinct from 'number'
           or jsonb_typeof(photo #> '{cropsBySkin,epure,focalY}') is distinct from 'number'
           or jsonb_typeof(photo #> '{cropsBySkin,epure,zoom}') is distinct from 'number' then
          raise exception 'invalid photo crop' using errcode='23514';
        end if;
        if (photo #>> '{cropsBySkin,epure,focalX}')::numeric not between 0 and 1
           or (photo #>> '{cropsBySkin,epure,focalY}')::numeric not between 0 and 1
           or (photo #>> '{cropsBySkin,epure,zoom}')::numeric not between 0.86 and 3 then
          raise exception 'invalid photo crop' using errcode='23514';
        end if;
      end if;
    end if;
  end if;
end;
$$;

revoke all on function public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)
  from public, anon, authenticated, service_role;

comment on function public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb) is
  '13-L2 : contrôle post-publication 11-D, étendu au cadrage Épure (hero.photo.cropsBySkin.epure) et aux planchers de zoom 0,85 / 0,86.';

commit;

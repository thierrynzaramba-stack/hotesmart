-- CONTROLE de 2026-12-27-menage-controles.sql
-- LECTURE SEULE. A coller APRES la migration.
-- Attendu : 9 lignes, toutes a `ok`.
select 'table controle_reglages' as point,
  case when to_regclass(
    'public.controle_reglages') is not null
  then 'ok' else 'ABSENTE' end as etat
union all
select 'table controle_lignes',
  case when to_regclass(
    'public.controle_lignes') is not null
  then 'ok' else 'ABSENTE' end
union all
select 'table controle_tirages',
  case when to_regclass(
    'public.controle_tirages') is not null
  then 'ok' else 'ABSENTE' end
union all
select 'table controle_reponses',
  case when to_regclass(
    'public.controle_reponses') is not null
  then 'ok' else 'ABSENTE' end
union all
select 'RLS sur les quatre tables',
  case when (select count(*) from pg_class
    where oid in (
      to_regclass('public.controle_reglages'),
      to_regclass('public.controle_lignes'),
      to_regclass('public.controle_tirages'),
      to_regclass('public.controle_reponses'))
    and relrowsecurity) = 4
  then 'ok' else 'RLS COUPEE' end
union all
select 'aucun droit client',
  case when not exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('controle_reglages',
         'controle_lignes', 'controle_tirages',
         'controle_reponses')
       and grantee in ('anon', 'authenticated'))
  then 'ok' else 'DROIT CLIENT' end
union all
select 'garde des 12 points',
  case when exists (
    select 1 from pg_trigger
     where tgname = 'controle_points_max'
       and not tgisinternal)
  then 'ok' else 'TRIGGER ABSENT' end
union all
select 'bucket prive menage-controles',
  case when exists (
    select 1 from storage.buckets
     where id = 'menage-controles'
       and public = false)
  then 'ok' else 'ABSENT OU PUBLIC' end
union all
-- Le lot 1 doit etre la : les etapes sont des
-- lignes de controle.
select 'lot 1 present (etapes)',
  case when to_regclass(
    'public.menage_fiche_etapes') is not null
  then 'ok' else 'LOT 1 ABSENT' end;

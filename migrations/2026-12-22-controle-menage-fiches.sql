-- CONTROLE de 2026-12-22-menage-fiches.sql
-- LECTURE SEULE. A coller APRES la migration.
-- Attendu : 7 lignes, toutes a `ok`.
select 'table menage_fiches' as point,
  case when to_regclass(
    'public.menage_fiches') is not null
  then 'ok' else 'ABSENTE' end as etat
union all
select 'table menage_fiche_photos',
  case when to_regclass(
    'public.menage_fiche_photos') is not null
  then 'ok' else 'ABSENTE' end
union all
select 'RLS menage_fiches',
  case when (select relrowsecurity
    from pg_class
    where oid = to_regclass(
      'public.menage_fiches'))
  then 'ok' else 'RLS COUPEE' end
union all
select 'RLS menage_fiche_photos',
  case when (select relrowsecurity
    from pg_class
    where oid = to_regclass(
      'public.menage_fiche_photos'))
  then 'ok' else 'RLS COUPEE' end
union all
select 'aucun droit client',
  case when not exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('menage_fiches',
         'menage_fiche_photos')
       and grantee in ('anon', 'authenticated'))
  then 'ok' else 'DROIT CLIENT' end
union all
select 'garde des 8 photos',
  case when exists (
    select 1 from pg_trigger
     where tgname = 'menage_fiche_photos_max'
       and not tgisinternal)
  then 'ok' else 'TRIGGER ABSENT' end
union all
select 'bucket prive menage-fiches',
  case when exists (
    select 1 from storage.buckets
     where id = 'menage-fiches'
       and public = false)
  then 'ok' else 'ABSENT OU PUBLIC' end;

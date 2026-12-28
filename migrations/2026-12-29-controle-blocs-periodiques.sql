-- CONTROLE de 2026-12-29-blocs-periodiques.sql
-- LECTURE SEULE. A coller APRES la migration.
-- Attendu : 8 lignes, toutes a `ok`.
select 'table blocs_periodiques' as point,
  case when to_regclass(
    'public.blocs_periodiques') is not null
  then 'ok' else 'ABSENTE' end as etat
union all
select 'table du suivi',
  case when to_regclass(
    'public.blocs_periodiques_suivi')
    is not null
  then 'ok' else 'ABSENTE' end
union all
select 'RLS sur les deux tables',
  case when (select count(*) from pg_class
     where oid in (
       to_regclass('public.blocs_periodiques'),
       to_regclass(
         'public.blocs_periodiques_suivi'))
       and relrowsecurity) = 2
  then 'ok' else 'RLS COUPEE' end
union all
select 'aucun droit client',
  case when not exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('blocs_periodiques',
         'blocs_periodiques_suivi')
       and grantee in ('anon', 'authenticated'))
  then 'ok' else 'DROIT CLIENT' end
union all
select 'heure du reglage sur le suivi',
  case when exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'blocs_periodiques_suivi'
       and column_name = 'reglage_le')
  then 'ok' else 'COLONNE ABSENTE' end
union all
select 'un seul menage prevu par bloc',
  case when exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and indexname =
         'blocs_periodiques_suivi_un_prevu')
  then 'ok' else 'INDEX ABSENT' end
union all
select 'type periodique des menages',
  case when exists (
    select 1 from pg_constraint
     where conname = 'menages_type_valide'
       and pg_get_constraintdef(oid)
         like '%periodique%')
  then 'ok' else 'CONTRAINTE ANCIENNE' end
union all
select 'lot 3a present (blocs ajoutes)',
  case when to_regclass(
    'public.menage_fiche_blocs') is not null
  then 'ok' else 'LOT 3A ABSENT' end;

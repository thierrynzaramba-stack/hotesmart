-- CONTROLE de 2026-12-22-menage-fiches.sql
-- LECTURE SEULE. A coller APRES la migration.
-- Attendu : 8 lignes, toutes a `ok`.
select 'table menage_fiches' as point,
  case when to_regclass(
    'public.menage_fiches') is not null
  then 'ok' else 'ABSENTE' end as etat
union all
select 'table menage_fiche_etapes',
  case when to_regclass(
    'public.menage_fiche_etapes') is not null
  then 'ok' else 'ABSENTE' end
union all
select 'RLS menage_fiches',
  case when (select relrowsecurity
    from pg_class
    where oid = to_regclass(
      'public.menage_fiches'))
  then 'ok' else 'RLS COUPEE' end
union all
select 'RLS menage_fiche_etapes',
  case when (select relrowsecurity
    from pg_class
    where oid = to_regclass(
      'public.menage_fiche_etapes'))
  then 'ok' else 'RLS COUPEE' end
union all
select 'aucun droit client',
  case when not exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('menage_fiches',
         'menage_fiche_etapes')
       and grantee in ('anon', 'authenticated'))
  then 'ok' else 'DROIT CLIENT' end
union all
select 'garde des 12 etapes',
  case when exists (
    select 1 from pg_trigger
     where tgname = 'menage_fiche_etapes_max'
       and not tgisinternal)
  then 'ok' else 'TRIGGER ABSENT' end
union all
select 'bucket prive menage-fiches',
  case when exists (
    select 1 from storage.buckets
     where id = 'menage-fiches'
       and public = false)
  then 'ok' else 'ABSENT OU PUBLIC' end
union all
-- L'ancien modele (une galerie de photos par
-- bloc, avant la decision D13) ne doit plus
-- exister : staging l'a porte un jour.
select 'ancienne table photos retiree',
  case when to_regclass(
    'public.menage_fiche_photos') is null
  then 'ok' else 'ENCORE LA' end;

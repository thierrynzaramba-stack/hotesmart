-- CONTROLE de 2026-12-28-menage-fiche-blocs.sql
-- LECTURE SEULE. A coller APRES la migration.
-- Attendu : 7 lignes, toutes a `ok`.
select 'table menage_fiche_blocs' as point,
  case when to_regclass(
    'public.menage_fiche_blocs') is not null
  then 'ok' else 'ABSENTE' end as etat
union all
select 'RLS sur menage_fiche_blocs',
  case when exists (
    select 1 from pg_class
     where oid = to_regclass(
       'public.menage_fiche_blocs')
       and relrowsecurity)
  then 'ok' else 'RLS COUPEE' end
union all
select 'aucun droit client',
  case when not exists (
    select 1
      from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name = 'menage_fiche_blocs'
       and grantee in ('anon', 'authenticated'))
  then 'ok' else 'DROIT CLIENT' end
union all
select 'garde des 8 blocs',
  case when exists (
    select 1 from pg_trigger
     where tgname = 'menage_fiche_blocs_max'
       and not tgisinternal)
  then 'ok' else 'TRIGGER ABSENT' end
union all
-- Les six contraintes acceptent `bloc-<uuid>`.
select 'six contraintes de bloc elargies',
  case when (select count(*)
      from pg_constraint
     where conname in (
       'menage_fiches_rubrique_check',
       'menage_fiche_etapes_rubrique_check',
       'controle_reglages_rubrique_check',
       'controle_lignes_rubrique_check',
       'controle_tirages_rubrique_check',
       'controle_reponses_rubrique_check')
       and pg_get_constraintdef(oid)
         like '%bloc-%') = 6
  then 'ok' else 'CONTRAINTE ANCIENNE' end
union all
-- Le titre d'un bloc copie au rendu (C9).
select 'titre copie au rendu',
  case when exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'controle_tirages'
       and column_name = 'titre')
  then 'ok' else 'COLONNE ABSENTE' end
union all
select 'lot 2 present (controle)',
  case when to_regclass(
    'public.controle_tirages') is not null
  then 'ok' else 'LOT 2 ABSENT' end;

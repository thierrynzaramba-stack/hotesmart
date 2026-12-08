-- Controle de la migration
-- 2026-12-07-revenus-carte-cadeau
-- LECTURE SEULE. Les 4 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une fonction absente ne
-- prouve rien (REVIEW.md regle 16).
-- ⚠ Et les lignes 1 a 3 sont FAUSSES sur les
-- versions du 27 octobre encore en place : elles
-- lisent la DEFINITION (predicat de l'index, garde
-- du NULL, reglages), pas seulement un nom.
select '1 index partiel pose' as controle,
  count(*) = 1 and bool_and(
    indexdef like '%gift_card_cents > 0%'
    and indexdef like
      '%provider_booking_id IS NOT NULL%')
    as ok,
  coalesce(max(indexname), 'absent') as detail
from pg_indexes
where schemaname = 'public'
  and tablename = 'booking_attempts'
  and indexname = 'booking_attempts_carte_resa_idx'
union all
select '2 revenus_du_mois lit la part carte',
  count(*) = 1 and bool_and(
    p.prosrc like '%booking_attempts%'
    and p.prosrc like '%gift_card_cents%'
    and p.prosrc like
      '%greatest(b.montant_net_cents, 0)%'
    and not p.prosecdef
    and array_to_string(p.proconfig, ',')
      like '%search_path=public%'),
  coalesce(max(p.proname), 'absente')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'revenus_du_mois'
union all
select '3 revenus_annee lit la part carte',
  count(*) = 1 and bool_and(
    p.prosrc like '%booking_attempts%'
    and p.prosrc like '%gift_card_cents%'
    and p.prosrc like
      '%greatest(b.montant_net_cents, 0)%'
    and not p.prosecdef
    and array_to_string(p.proconfig, ',')
      like '%search_path=public%'),
  coalesce(max(p.proname), 'absente')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'revenus_annee'
union all
select '4 droits : service seul',
  count(*) = 2 and bool_and(
    not has_function_privilege('anon',
      p.oid, 'execute')
    and not has_function_privilege(
      'authenticated', p.oid, 'execute')
    and has_function_privilege(
      'service_role', p.oid, 'execute')),
  coalesce(string_agg(p.proname, ', '),
    'absentes')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('revenus_du_mois',
    'revenus_annee');

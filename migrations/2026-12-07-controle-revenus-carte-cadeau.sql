-- Controle de la migration
-- 2026-12-07-revenus-carte-cadeau
-- LECTURE SEULE. Les 4 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une fonction absente ne
-- prouve rien (REVIEW.md regle 16).
select '1 index partiel pose' as controle,
  count(*) = 1 as ok,
  coalesce(max(indexname), 'absent') as detail
from pg_indexes
where schemaname = 'public'
  and tablename = 'booking_attempts'
  and indexname = 'booking_attempts_carte_resa_idx'
union all
select '2 revenus_du_mois lit la part carte',
  count(*) = 1 and bool_and(
    p.prosrc like '%booking_attempts%'
    and p.prosrc like '%gift_card_cents%'),
  coalesce(max(p.proname), 'absente')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'revenus_du_mois'
union all
select '3 revenus_annee lit la part carte',
  count(*) = 1 and bool_and(
    p.prosrc like '%booking_attempts%'
    and p.prosrc like '%gift_card_cents%'),
  coalesce(max(p.proname), 'absente')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'revenus_annee'
union all
select '4 les deux fermees au public',
  count(*) = 2 and bool_and(
    not has_function_privilege('anon',
      p.oid, 'execute')
    and not has_function_privilege(
      'authenticated', p.oid, 'execute')),
  coalesce(string_agg(p.proname, ', '),
    'absentes')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('revenus_du_mois',
    'revenus_annee');

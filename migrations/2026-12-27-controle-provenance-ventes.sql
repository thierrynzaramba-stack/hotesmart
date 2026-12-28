-- Controle de la migration 2026-12-27-provenance-ventes
-- LECTURE SEULE. Les lignes 1 a 5 doivent dire ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque (REVIEW.md regle 16).
select '1 colonnes provenance' as controle,
  count(*) = 2 as ok,
  count(*)::text || ' sur 2' as detail
from information_schema.columns
where table_schema = 'public' and column_name = 'provenance'
  and table_name in ('booking_attempts', 'gift_cards')
  and data_type = 'jsonb'
union all
select '2 contraintes de forme',
  count(*) = 2, count(*)::text || ' sur 2'
from pg_constraint
where conname in ('booking_attempts_provenance_forme', 'gift_cards_provenance_forme')
union all
select '3 index',
  count(*) = 2, count(*)::text || ' sur 2'
from pg_indexes
where schemaname = 'public'
  and indexname in ('booking_attempts_resa_idx', 'booking_attempts_compte_date_idx')
union all
select '4 fonction ventes_par_source',
  count(*) = 1, count(*)::text || ' sur 1'
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'ventes_par_source'
union all
select '5 fermee au navigateur',
  not has_function_privilege('anon', 'public.ventes_par_source(uuid, date, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.ventes_par_source(uuid, date, date)', 'execute'),
  'anon et authenticated sans EXECUTE';

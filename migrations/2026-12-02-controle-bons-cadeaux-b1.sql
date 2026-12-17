-- Controle de la migration
-- 2026-12-02-bons-cadeaux-b1
-- LECTURE SEULE. Les 7 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une table absente ne
-- prouve rien (REVIEW.md regle 16).
select '1 deux tables, RLS active'
  as controle,
  count(*) = 2
    and bool_and(c.relrowsecurity) as ok,
  coalesce(string_agg(c.relname || ':' ||
    case when c.relrowsecurity
      then 'rls' else 'RLS OFF' end, ', '),
    'absentes') as detail
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('gift_card_holds',
    'gift_card_code_checks')
union all
select '2 politiques service seul (2)',
  count(*) = 2,
  coalesce(string_agg(policyname, ', '),
    'aucune')
from pg_policies
where schemaname = 'public'
  and policyname in (
    'gift_card_holds_service_only',
    'gift_card_code_checks_service_only')
union all
select '3 anon et authenticated sans acces',
  count(*) = 2 and bool_and(
    not has_table_privilege('anon', c.oid,
      'select,insert,update,delete')
    and not has_table_privilege(
      'authenticated', c.oid,
      'select,insert,update,delete')),
  coalesce(string_agg(c.relname, ', '),
    'absentes')
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('gift_card_holds',
    'gift_card_code_checks')
union all
select '4 colonnes neuves (4)',
  count(*) = 4,
  coalesce(string_agg(table_name || '.'
    || column_name, ', '), 'absentes')
from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'booking_attempts'
    and column_name in ('gift_card_id',
      'gift_card_cents'))
  or (table_name = 'gift_card_movements'
    and column_name in (
      'booking_attempt_id', 'hold_id')))
union all
select '5 part carte bornee (contrainte)',
  count(*) = 1,
  coalesce(max(conname), 'absente')
from pg_constraint
where conrelid = to_regclass(
    'public.booking_attempts')
  and conname =
    'booking_attempts_carte_cadeau'
union all
select '6 index uniques (3)',
  -- UNIQUES, pas seulement presents.
  count(*) = 3 and bool_and(i.indisunique),
  coalesce(string_agg(ic.relname, ', '),
    'absents')
from pg_class ic
join pg_index i on i.indexrelid = ic.oid
join pg_namespace n
  on n.oid = ic.relnamespace
where n.nspname = 'public'
  and ic.relname in (
    'gift_card_holds_tentative_idx',
    'gift_card_movements_utilisation_idx',
    'gift_card_movements_recredit_idx')
union all
select '7 fonctions (7), fermees au public',
  count(*) = 7 and bool_and(
    not has_function_privilege('anon',
      p.oid, 'execute')
    and not has_function_privilege(
      'authenticated', p.oid, 'execute')),
  coalesce(string_agg(p.proname, ', '),
    'absentes')
from pg_proc p
join pg_namespace n
  on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('bon_tenu_ailleurs',
    'bon_verifier_utilisable', 'bon_tenir',
    'bon_lever_tenue', 'bon_convertir_tenue',
    'bon_debiter_tentative',
    'bon_recrediter');

-- Controle de la migration
-- 2026-11-30-bons-cadeaux
-- LECTURE SEULE. Chaque ligne doit dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une table absente ne
-- prouve rien (REVIEW.md regle 16).
select '1 quatre tables, RLS active'
  as controle,
  count(*) = 4
    and bool_and(c.relrowsecurity) as ok,
  string_agg(c.relname || ':' ||
    case when c.relrowsecurity
      then 'rls' else 'RLS OFF' end, ', ')
    as detail
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('gift_card_offers',
    'gift_card_offer_properties',
    'gift_cards', 'gift_card_movements')
union all
select '2 politiques service seul (4)',
  count(*) = 4,
  coalesce(string_agg(policyname, ', '),
    'aucune')
from pg_policies
where schemaname = 'public'
  and policyname in (
    'gift_card_offers_service_only',
    'gift_card_offer_properties_service_only',
    'gift_cards_service_only',
    'gift_card_movements_service_only')
union all
select '3 anon et authenticated sans acces',
  -- FAUX si les tables manquent : « aucun
  -- droit » sur rien ne prouve rien.
  count(*) = 0
    and to_regclass('public.gift_cards')
      is not null
    and to_regclass(
      'public.gift_card_movements')
      is not null,
  coalesce(string_agg(grantee || ' ' ||
    table_name, ', '), 'aucun')
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'authenticated')
  and table_name in ('gift_card_offers',
    'gift_card_offer_properties',
    'gift_cards', 'gift_card_movements')
union all
select '4 journal immuable (2 triggers)',
  count(*) = 2,
  coalesce(string_agg(tgname, ', '),
    'aucun')
from pg_trigger
where tgrelid = to_regclass(
    'public.gift_card_movements')
  and tgname like
    'gift_card_movements_immuable%'
union all
select '5 coherence des biens de l''offre',
  count(*) = 1,
  coalesce(max(tgname), 'absent')
from pg_trigger
where tgrelid = to_regclass(
    'public.gift_card_offer_properties')
  and tgname =
    'gift_card_offer_properties_coherence'
union all
select '6 fonctions, fermees au public',
  count(*) = 2 and bool_and(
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
  and p.proname in ('bon_creer',
    'bon_appliquer_remboursement')
union all
select '7 index uniques du bon (4)',
  count(*) = 4,
  coalesce(string_agg(indexname, ', '),
    'absents')
from pg_indexes
where schemaname = 'public'
  and indexname in ('gift_cards_code_hash_idx',
    'gift_cards_session_idx',
    'gift_cards_pi_idx',
    'gift_cards_print_idx')
union all
select '8 liaison dans la liste de transfert',
  public.transfert_tables_uuid()::text
    like '%gift_card_offer_properties%',
  'transfert_tables_uuid';

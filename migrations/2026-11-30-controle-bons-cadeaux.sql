-- Controle de la migration
-- 2026-11-30-bons-cadeaux
-- LECTURE SEULE. Les 9 lignes doivent dire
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
  -- droit » sur rien ne prouve rien. Lu par
  -- has_table_privilege, qui voit TOUS les
  -- droits, pas seulement ceux de l'executant
  -- (review 3, constat 9).
  count(*) = 4 and bool_and(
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
  and c.relname in ('gift_card_offers',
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
  -- UNIQUES, pas seulement presents
  -- (review 3, constat 9).
  count(*) = 4 and bool_and(i.indisunique),
  coalesce(string_agg(ic.relname, ', '),
    'absents')
from pg_class ic
join pg_index i on i.indexrelid = ic.oid
join pg_namespace n
  on n.oid = ic.relnamespace
where n.nspname = 'public'
  and ic.relname in (
    'gift_cards_code_hash_idx',
    'gift_cards_session_idx',
    'gift_cards_pi_idx',
    'gift_cards_print_idx')
union all
select '8 liste de transfert complete (6)',
  -- La liste ENTIERE : les cinq d'avant ont
  -- survecu au `create or replace`, plus la
  -- liaison (review 3, constat 9).
  public.transfert_tables_uuid() = array[
    array['calendar_inventory',
          'property_id'],
    array['booking_links', 'property_id'],
    array['booking_attempts',
          'property_id'],
    array['ota_reviews', 'property_id'],
    array['airbnb_connect_sessions',
          'property_id'],
    array['gift_card_offer_properties',
          'property_id']]::text[][],
  'transfert_tables_uuid'
union all
select '9 colonnes du bon (3)',
  -- Ajoutees apres la premiere version :
  -- une base qui l'a recue doit les avoir.
  count(*) = 3,
  coalesce(string_agg(column_name, ', '),
    'absentes')
from information_schema.columns
where table_schema = 'public'
  and table_name = 'gift_cards'
  and column_name in ('buyer_email_at',
    'host_email_at', 'livemode');

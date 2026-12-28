-- Migration 2026-12-27-provenance-ventes
-- Lot « Provenance des ventes directes » (decision de Thierry du 27 decembre
-- 2026, option B). Spec : docs/specs/spec-provenance-ventes.md
-- KB  : docs/kb/provenance-ventes.md
--
-- 1. booking_attempts.provenance : d'ou vient la vente du moteur (utm_*, ref,
--    ref_page, referrer), ecrite par api/book-pay.js APRES nettoyage
--    (lib/provenance.js). La reservation creee s'y rattache par
--    provider_booking_id.
-- 2. gift_cards.provenance : la meme chose pour une carte cadeau vendue, ecrite
--    par le webhook (lib/bons-cadeaux/webhook.js). `source` reste (cartes
--    d'avant le lot, et compatibilite).
-- 3. ventes_par_source : l'agregat que l'app « Reservation directe » lit, sur
--    une periode, pour UN compte. Fermee au navigateur (service_role seul).
--
-- ⚠ AUCUNE DONNEE PERSONNELLE dans ces colonnes : des noms de campagne et des
-- noms de domaine. La contrainte ci-dessous borne la taille du document.

alter table public.booking_attempts
  add column if not exists provenance jsonb;
alter table public.booking_attempts
  drop constraint if exists booking_attempts_provenance_forme;
alter table public.booking_attempts
  add constraint booking_attempts_provenance_forme
  check (provenance is null
    or (jsonb_typeof(provenance) = 'object' and length(provenance::text) <= 1200));

alter table public.gift_cards
  add column if not exists provenance jsonb;
alter table public.gift_cards
  drop constraint if exists gift_cards_provenance_forme;
alter table public.gift_cards
  add constraint gift_cards_provenance_forme
  check (provenance is null
    or (jsonb_typeof(provenance) = 'object' and length(provenance::text) <= 1200));

-- La fiche et l'e-mail retrouvent la tentative par la reservation creee.
create index if not exists booking_attempts_resa_idx
  on public.booking_attempts (user_id, provider_booking_id)
  where provider_booking_id is not null;

-- Le bilan : les ventes d'un compte sur une periode.
create index if not exists booking_attempts_compte_date_idx
  on public.booking_attempts (user_id, created_at)
  where status = 'booked' and cancelled_at is null;

-- ─── L'agregat ───────────────────────────────────────────────────────────────
-- Une ligne par (type, provenance) : `resa` = reservation du moteur creee
-- (`booked`, non annulee : `cancelled_at` nul), montant = la part PAYEE PAR CARTE BANCAIRE (amount_cents moins
-- gift_card_cents : la part carte cadeau a deja ete comptee a la vente de la
-- carte) ; `carte` = carte cadeau vendue en mode reel (livemode), non annulee.
-- Dates en heure de Paris, bornes incluses.
create or replace function public.ventes_par_source(
  p_user uuid, p_debut date, p_fin date
) returns table (
  type text, utm_source text, utm_medium text, utm_campaign text,
  ref text, referrer text, source_ancienne text,
  ventes integer, montant_cents bigint, devise text
)
language sql stable
set search_path = public
as $$
  select 'resa'::text,
    a.provenance->>'utm_source', a.provenance->>'utm_medium', a.provenance->>'utm_campaign',
    a.provenance->>'ref', a.provenance->>'referrer', null::text,
    count(*)::integer,
    sum(greatest(a.amount_cents - coalesce(a.gift_card_cents, 0), 0))::bigint,
    upper(coalesce(a.currency, 'EUR'))
  from public.booking_attempts a
  where a.user_id = p_user and a.status = 'booked' and a.cancelled_at is null
    -- bornes brutes d'abord (index), puis le jour de Paris exact
    and a.created_at >= (p_debut::timestamp at time zone 'Europe/Paris') - interval '1 day'
    and a.created_at < ((p_fin + 1)::timestamp at time zone 'Europe/Paris') + interval '1 day'
    and (a.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin
  group by 2, 3, 4, 5, 6, 10
  union all
  select 'carte'::text,
    g.provenance->>'utm_source', g.provenance->>'utm_medium', g.provenance->>'utm_campaign',
    g.provenance->>'ref', g.provenance->>'referrer',
    case when g.provenance is null then nullif(g.source, '') end,
    count(*)::integer, sum(g.initial_cents)::bigint, upper(coalesce(g.currency, 'EUR'))
  from public.gift_cards g
  where g.user_id = p_user and g.livemode is true and g.status <> 'cancelled'
    and (g.created_at at time zone 'Europe/Paris')::date between p_debut and p_fin
  group by 2, 3, 4, 5, 6, 7, 10
$$;

-- `create or replace` laisserait EXECUTE a anon/authenticated sur une base ou
-- la fonction n'existait pas : elle prend le compte en parametre, on la referme.
revoke all on function public.ventes_par_source(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.ventes_par_source(uuid, date, date)
  to service_role;

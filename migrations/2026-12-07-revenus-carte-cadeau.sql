-- migrations/2026-12-07-revenus-carte-cadeau.sql
-- Spec : docs/specs/spec-bons-cadeaux.md §7.2 et §17 (lot B2)
-- KB : docs/kb/bons-cadeaux.md §3.16
--
-- LOT B2 : LA PART CARTE CADEAU D'UN SEJOUR EST « RECUE ».
-- Decision de Thierry D14 (29 novembre 2026), precisee le
-- 7 decembre 2026 : un sejour paye 50 € par carte cadeau et
-- 70 € par carte bancaire reste a 120 € dans son mois ; les
-- 70 € sont « a venir » jusqu'au versement, les 50 € sont
-- « recus » tout de suite — l'argent est deja encaisse, a la
-- vente de la carte. Le chiffre d'affaires ne change pas :
-- il est rattache au sejour (la prestation), pas a la vente
-- de la carte.
--
-- ⚠ AUCUNE COLONNE DU COEUR NE CHANGE. La part carte vit
-- dans `booking_attempts.gift_card_cents` (lot B1) ; les
-- deux agregats la LISENT, par la reference provider de la
-- reservation (`provider_booking_id` = `booking_id`). Le
-- writer de `bookings_snapshot` n'est pas touche.
--
-- ⚠ LA PART CARTE EST BORNEE : jamais plus que le montant
-- du sejour, jamais negative. Un montant inconnu (NULL)
-- reste NULL et sort des deux colonnes, comme avant.
-- ⚠ ET `least`/`greatest` IGNORENT LES NULL EN POSTGRES :
-- `least(5000, NULL)` vaut 5000, pas NULL. Ecrite
-- `least(carte, net)`, la part carte d'un sejour SANS
-- montant passait « recue » — 50 € comptes sur un total
-- de 0 € (mesure par le test, 7 decembre 2026). D'ou
-- `greatest(net, 0)` : un net NULL y vaut 0, donc la part
-- aussi.
--
-- Rejouable (`create or replace`, `if not exists`) : les
-- droits d'execution poses le 27 octobre 2026
-- (revenus-droits-anon) survivent a un `create or replace`.
-- Controle : 2026-12-07-controle-revenus-carte-cadeau.sql.

-- ─── 1. Retrouver la tentative d'une reservation ─────────
-- Peu de lignes (une par vente du moteur payee en partie
-- par carte) : un index partiel, a la mesure du besoin.
create index if not exists
  booking_attempts_carte_resa_idx
  on public.booking_attempts
  (user_id, provider_booking_id)
  where gift_card_cents > 0
    and provider_booking_id is not null;

-- ─── 2. Les revenus d'un mois ────────────────────────────
-- Meme contrat que la version du 27 octobre 2026
-- (2026-10-27-est-blocage.sql) : memes parametres, memes
-- colonnes, memes filtres. Seul le partage recu / a venir
-- change, et `total_cents` ne change pas.
create or replace function public.revenus_du_mois(
  p_user_id uuid,
  p_mois text,
  p_aujourdhui date,
  p_refs uuid[] default null
)
returns table (
  property_uuid uuid,
  sejours bigint,
  recu_cents bigint,
  a_venir_cents bigint,
  total_cents bigint,
  bruts bigint,
  sans_montant bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    b.property_uuid,
    count(*) as sejours,
    coalesce(sum(case
      when b.date_versement <= p_aujourdhui
      then b.montant_net_cents
      else least(
        greatest(coalesce(c.carte_cents, 0), 0),
        greatest(b.montant_net_cents, 0)) end), 0),
    coalesce(sum(case
      when b.date_versement > p_aujourdhui
      then b.montant_net_cents - least(
        greatest(coalesce(c.carte_cents, 0), 0),
        greatest(b.montant_net_cents, 0))
      else 0 end), 0),
    coalesce(sum(b.montant_net_cents), 0),
    count(*) filter
      (where b.montant_est_brut is true),
    count(*) filter
      (where b.montant_net_cents is null)
  from public.bookings_snapshot b
  left join (
    select a.provider_booking_id,
      max(a.gift_card_cents) as carte_cents
    from public.booking_attempts a
    where a.user_id = p_user_id
      and a.gift_card_cents > 0
      and a.provider_booking_id is not null
    group by a.provider_booking_id
  ) c on c.provider_booking_id = b.booking_id
  where b.user_id = p_user_id
    and b.statut_canonique = 'confirmed'
    and b.est_blocage is not true
    and b.date_versement is not null
    and b.date_versement
        >= (p_mois || '-01')::date
    and b.date_versement
        < ((p_mois || '-01')::date
           + interval '1 month')
    and (p_refs is null
         or b.property_uuid = any(p_refs))
  group by b.property_uuid
$$;

-- ─── 3. Les 24 mois de la vue Annee ──────────────────────
-- Meme contrat que 2026-10-27-revenus-annee.sql ; meme
-- partage que revenus_du_mois ci-dessus.
create or replace function public.revenus_annee(
  p_user_id uuid,
  p_annee integer,
  p_aujourdhui date,
  p_refs uuid[] default null
)
returns table (
  property_uuid uuid,
  annee integer,
  mois integer,
  sejours bigint,
  recu_cents bigint,
  a_venir_cents bigint,
  total_cents bigint,
  bruts bigint,
  sans_montant bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    b.property_uuid,
    extract(year from b.date_versement)::integer,
    extract(month from b.date_versement)::integer,
    count(*),
    coalesce(sum(case
      when b.date_versement <= p_aujourdhui
      then b.montant_net_cents
      else least(
        greatest(coalesce(c.carte_cents, 0), 0),
        greatest(b.montant_net_cents, 0)) end), 0),
    coalesce(sum(case
      when b.date_versement > p_aujourdhui
      then b.montant_net_cents - least(
        greatest(coalesce(c.carte_cents, 0), 0),
        greatest(b.montant_net_cents, 0))
      else 0 end), 0),
    coalesce(sum(b.montant_net_cents), 0),
    count(*) filter
      (where b.montant_est_brut is true),
    count(*) filter
      (where b.montant_net_cents is null)
  from public.bookings_snapshot b
  left join (
    select a.provider_booking_id,
      max(a.gift_card_cents) as carte_cents
    from public.booking_attempts a
    where a.user_id = p_user_id
      and a.gift_card_cents > 0
      and a.provider_booking_id is not null
    group by a.provider_booking_id
  ) c on c.provider_booking_id = b.booking_id
  where b.user_id = p_user_id
    and b.statut_canonique = 'confirmed'
    and b.est_blocage is not true
    and b.date_versement is not null
    and b.date_versement
        >= make_date(p_annee - 1, 1, 1)
    and b.date_versement
        < make_date(p_annee + 1, 1, 1)
    and (p_refs is null
         or b.property_uuid = any(p_refs))
  group by
    b.property_uuid,
    extract(year from b.date_versement),
    extract(month from b.date_versement)
$$;

-- ─── 4. Les droits, rejoues ──────────────────────────────
-- `create or replace` garde les droits d'une fonction qui
-- existe deja ; mais sur une base ou elle n'existerait pas
-- encore, Supabase donnerait EXECUTE a `anon` et a
-- `authenticated` a la creation (mesure du 27 octobre
-- 2026). Les deux fonctions prennent `p_user_id` en
-- parametre : ouvertes au navigateur, elles laisseraient
-- choisir le compte a lire. On les referme donc ici, quoi
-- qu'il en soit.
revoke all on function
  public.revenus_du_mois(uuid, text, date, uuid[])
  from public, anon, authenticated;
revoke all on function
  public.revenus_annee(uuid, integer, date, uuid[])
  from public, anon, authenticated;
grant execute on function
  public.revenus_du_mois(uuid, text, date, uuid[])
  to service_role;
grant execute on function
  public.revenus_annee(uuid, integer, date, uuid[])
  to service_role;

notify pgrst, 'reload schema';

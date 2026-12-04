-- migrations/2026-12-02-bons-cadeaux-b1.sql
-- Spec : docs/specs/spec-bons-cadeaux.md
--   §5.3 a §5.6, §7.1, §16
-- KB : docs/kb/bons-cadeaux.md
--
-- LOT B1 : la carte cadeau au paiement du
-- moteur de reservation.
-- ORDRE : AVANT le code. Sans le code, les
-- tables restent vides : rien ne change.
-- Rejouable. Lignes courtes : collage manuel.
-- Controle : 2026-12-02-controle-bons-cadeaux-b1.
--
-- ⚠ LA CARTE N'EST DEBITEE QUE PAR CES
-- FONCTIONS. Chacune prend p_user et refuse
-- une carte d'un autre compte (security
-- definer : la RLS ne joue pas), verrouille
-- la carte AVANT toute autre ligne (meme
-- ordre partout : pas d'interblocage), et
-- ecrit le mouvement et le solde ensemble.

-- ─── 1. La part carte cadeau d'une tentative ─
alter table public.booking_attempts
  add column if not exists gift_card_id uuid
    references public.gift_cards(id)
    on delete restrict;
alter table public.booking_attempts
  add column if not exists gift_card_cents
    integer not null default 0;

alter table public.booking_attempts
  drop constraint if exists
    booking_attempts_carte_cadeau;
-- Une carte et une part > 0, ou ni l'une
-- ni l'autre ; jamais plus que le sejour.
alter table public.booking_attempts
  add constraint booking_attempts_carte_cadeau
  check ((gift_card_id is null
      and gift_card_cents = 0)
    or (gift_card_id is not null
      and gift_card_cents > 0
      and gift_card_cents <= amount_cents));

-- ─── 2. Les tenues ──────────────────────────
-- Seule table du module dont les lignes
-- changent d'etat ; elle ne porte aucun
-- solde (spec §3.5, §5.4).
create table if not exists
  public.gift_card_holds (
  id uuid primary key
    default gen_random_uuid(),
  gift_card_id uuid not null
    references public.gift_cards(id)
    on delete restrict,
  user_id uuid not null,
  booking_attempt_id uuid not null
    references public.booking_attempts(id)
    on delete restrict,
  amount_cents integer not null,
  -- MEME echeance que la tenue des nuits.
  expires_at timestamptz not null,
  status text not null default 'active',
  created_at timestamptz not null
    default now(),
  updated_at timestamptz not null
    default now(),
  constraint gift_card_holds_montant
    check (amount_cents > 0),
  constraint gift_card_holds_statut
    check (status in ('active',
      'convertie', 'levee'))
);

-- Une seule tenue vivante par tentative.
create unique index if not exists
  gift_card_holds_tentative_idx
  on public.gift_card_holds
  (booking_attempt_id)
  where status in ('active', 'convertie');

create index if not exists
  gift_card_holds_carte_idx
  on public.gift_card_holds (gift_card_id)
  where status = 'active';

-- ─── 3. Les essais de code faux ─────────────
-- UN SEUL COMPTEUR pour toutes les portes
-- (page de reservation, sites vitrines) :
-- par adresse IP hachee (spec §16, D27).
create table if not exists
  public.gift_card_code_checks (
  id bigint generated always as identity
    primary key,
  ip_hash text not null,
  -- D'ou venait l'essai, pour le diagnostic.
  scope text not null,
  created_at timestamptz not null
    default now()
);

create index if not exists
  gift_card_code_checks_ip_idx
  on public.gift_card_code_checks
  (ip_hash, created_at);

-- ─── 4. Le journal rattache a la tentative ──
alter table public.gift_card_movements
  add column if not exists
    booking_attempt_id uuid
    references public.booking_attempts(id)
    on delete restrict;
alter table public.gift_card_movements
  add column if not exists hold_id uuid
    references public.gift_card_holds(id)
    on delete restrict;

-- Une seule utilisation par tentative, et un
-- seul re-credit AUTOMATIQUE par tentative
-- (spec §3.6) : un rejeu ne paie pas deux
-- fois, et ne rend pas deux fois.
create unique index if not exists
  gift_card_movements_utilisation_idx
  on public.gift_card_movements
  (booking_attempt_id)
  where kind = 'utilisation'
    and booking_attempt_id is not null;

create unique index if not exists
  gift_card_movements_recredit_idx
  on public.gift_card_movements
  (booking_attempt_id)
  where kind = 'recredit'
    and booking_attempt_id is not null;

-- ─── 5. RLS : service seul ──────────────────
alter table public.gift_card_holds
  enable row level security;
alter table public.gift_card_code_checks
  enable row level security;

drop policy if exists
  gift_card_holds_service_only
  on public.gift_card_holds;
create policy gift_card_holds_service_only
  on public.gift_card_holds
  to authenticated
  using (false) with check (false);

drop policy if exists
  gift_card_code_checks_service_only
  on public.gift_card_code_checks;
create policy
  gift_card_code_checks_service_only
  on public.gift_card_code_checks
  to authenticated
  using (false) with check (false);

revoke all on public.gift_card_holds
  from anon, authenticated;
revoke all on public.gift_card_code_checks
  from anon, authenticated;

-- ─── 6. Ce qui est tenu ailleurs ────────────
-- Une tenue compte tant qu'elle est active
-- et qu'elle n'a pas expire depuis plus
-- d'une heure : le paiement a pu se faire
-- juste avant l'echeance, et son webhook
-- arriver apres. Au-dela, elle ne retient
-- plus rien (aucun cron).
create or replace function
  public.bon_tenu_ailleurs(
  p_bon uuid,
  p_tentative uuid
)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(h.amount_cents), 0)
    ::integer
    from public.gift_card_holds h
   where h.gift_card_id = p_bon
     and h.status = 'active'
     and h.booking_attempt_id
       is distinct from p_tentative
     and h.expires_at
       > now() - interval '1 hour';
$$;

-- Le jour, a Paris : une carte est valable
-- jusqu'a son dernier jour COMPRIS (D1, D17).
create or replace function
  public.bon_aujourdhui()
returns date
language sql
stable
as $$
  select (now() at time zone
    'Europe/Paris')::date;
$$;

-- Les controles de D1 et du mode, en un
-- seul endroit. Leve le motif du refus.
create or replace function
  public.bon_verifier_utilisable(
  v public.gift_cards,
  p_livemode boolean
)
returns void
language plpgsql
stable
as $$
begin
  if v.status <> 'active' then
    raise exception 'bon_inactif';
  end if;
  if public.bon_aujourdhui() < v.starts_on
  then
    raise exception 'bon_pas_encore';
  end if;
  if public.bon_aujourdhui() > v.expires_on
  then
    raise exception 'bon_expire';
  end if;
  -- Une carte payee en mode test ne vaut
  -- rien sur un moteur en mode reel, et
  -- l'inverse. Nul = emise par l'hote.
  if v.livemode is not null
     and v.livemode is distinct from
       p_livemode then
    raise exception 'bon_autre_mode';
  end if;
end;
$$;

-- ─── 7. Tenir une part de la carte ──────────
-- Pose (ou repose) LA tenue de la tentative :
-- toute tenue active de cette tentative est
-- levee d'abord, sur quelque carte que ce
-- soit (un code par reservation, D5). Le
-- montant est min(disponible, p_total),
-- calcule SOUS VERROU : le navigateur ne
-- choisit rien.
create or replace function public.bon_tenir(
  p_user uuid,
  p_bon uuid,
  p_tentative uuid,
  p_total integer,
  p_expire timestamptz,
  p_livemode boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.gift_cards%rowtype;
  v_dispo integer;
  v_montant integer;
  v_id uuid;
begin
  select * into v
    from public.gift_cards
   where id = p_bon and user_id = p_user
   for update;
  if not found then
    raise exception 'bon_introuvable';
  end if;
  perform 1
    from public.booking_attempts a
   where a.id = p_tentative
     and a.user_id = p_user
     and a.status = 'pending';
  if not found then
    raise exception 'bon_tentative_invalide';
  end if;
  if p_total is null or p_total <= 0 then
    raise exception 'bon_montant_invalide';
  end if;
  perform public.bon_verifier_utilisable(
    v, p_livemode);

  update public.gift_card_holds
     set status = 'levee', updated_at = now()
   where booking_attempt_id = p_tentative
     and status = 'active';

  v_dispo := v.balance_cents
    - public.bon_tenu_ailleurs(v.id,
        p_tentative);
  -- Tenue par un autre paiement en cours :
  -- ce n'est pas une carte epuisee.
  if v_dispo <= 0 and v.balance_cents > 0 then
    raise exception 'bon_tenu';
  end if;
  if v_dispo <= 0 then
    raise exception 'bon_epuise';
  end if;
  v_montant := least(v_dispo, p_total);

  insert into public.gift_card_holds (
    gift_card_id, user_id,
    booking_attempt_id, amount_cents,
    expires_at)
  values (v.id, p_user, p_tentative,
    v_montant, p_expire)
  returning id into v_id;

  return jsonb_build_object(
    'hold_id', v_id,
    'montant', v_montant,
    'disponible', v_dispo);
end;
$$;

-- ─── 8. Lever la tenue d'une tentative ──────
-- Abandon, changement de code, echec avant
-- conversion. Rend le nombre de tenues
-- levees ; sans effet sur une tenue deja
-- convertie.
create or replace function
  public.bon_lever_tenue(
  p_user uuid,
  p_tentative uuid
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update public.gift_card_holds
     set status = 'levee', updated_at = now()
   where booking_attempt_id = p_tentative
     and user_id = p_user
     and status = 'active';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ─── 9. Convertir la tenue en utilisation ───
-- Au paiement de la part carte bancaire.
-- ⚠ NI DATE NI STATUT CONTROLES ICI (spec
-- §5.6) : la tenue a ete posee sur une carte
-- valable, et le paiement a eu lieu pendant
-- la tenue. Seul compte le solde : s'il ne
-- couvre plus la tenue (tenue expiree depuis
-- plus d'une heure, reprise par une autre
-- vente), on le DIT, on ne debite rien.
-- Idempotent : une tenue deja convertie rend
-- `deja`.
create or replace function
  public.bon_convertir_tenue(
  p_user uuid,
  p_tentative uuid,
  p_actor text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bon uuid;
  v public.gift_cards%rowtype;
  h public.gift_card_holds%rowtype;
  v_solde integer;
begin
  select gift_card_id into v_bon
    from public.gift_card_holds
   where booking_attempt_id = p_tentative
     and user_id = p_user
     and status in ('active', 'convertie');
  if not found then
    return jsonb_build_object('ok', false,
      'raison', 'tenue_introuvable');
  end if;
  -- La carte d'abord, la tenue ensuite :
  -- meme ordre que bon_tenir.
  select * into v
    from public.gift_cards
   where id = v_bon and user_id = p_user
   for update;
  select * into h
    from public.gift_card_holds
   where booking_attempt_id = p_tentative
     and user_id = p_user
     and status in ('active', 'convertie')
   for update;
  if not found then
    return jsonb_build_object('ok', false,
      'raison', 'tenue_introuvable');
  end if;
  if h.status = 'convertie' then
    return jsonb_build_object('ok', true,
      'deja', true,
      'montant', h.amount_cents,
      'solde', v.balance_cents);
  end if;
  if v.status = 'cancelled'
     or v.balance_cents < h.amount_cents then
    update public.gift_card_holds
       set status = 'levee',
           updated_at = now()
     where id = h.id;
    return jsonb_build_object('ok', false,
      'raison', 'bon_insuffisant',
      'montant', h.amount_cents,
      'solde', v.balance_cents);
  end if;

  v_solde := v.balance_cents - h.amount_cents;
  update public.gift_cards
     set balance_cents = v_solde,
         status = case when v_solde = 0
           then 'spent' else status end,
         updated_at = now()
   where id = v.id;
  insert into public.gift_card_movements (
    gift_card_id, user_id, kind,
    amount_cents, balance_after_cents,
    booking_attempt_id, hold_id, actor)
  values (v.id, p_user, 'utilisation',
    -h.amount_cents, v_solde,
    p_tentative, h.id,
    coalesce(p_actor, 'moteur'));
  update public.gift_card_holds
     set status = 'convertie',
         updated_at = now()
   where id = h.id;

  return jsonb_build_object('ok', true,
    'deja', false,
    'montant', h.amount_cents,
    'solde', v_solde);
end;
$$;

-- ─── 10. Payer TOUT le sejour par la carte ──
-- Part carte bancaire = 0 : aucun paiement
-- Stripe. Le debit et le passage de la
-- tentative en `paid` sont dans la MEME
-- transaction (spec §5.6) : un arret entre
-- les deux laisserait une carte debitee et
-- des nuits qui se relachent, sans alarme.
create or replace function
  public.bon_debiter_tentative(
  p_user uuid,
  p_bon uuid,
  p_tentative uuid,
  p_total integer,
  p_livemode boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.gift_cards%rowtype;
  v_dispo integer;
  v_solde integer;
  n integer;
begin
  select * into v
    from public.gift_cards
   where id = p_bon and user_id = p_user
   for update;
  if not found then
    raise exception 'bon_introuvable';
  end if;
  perform public.bon_verifier_utilisable(
    v, p_livemode);
  v_dispo := v.balance_cents
    - public.bon_tenu_ailleurs(v.id,
        p_tentative);
  if p_total is null or p_total <= 0
     or v_dispo < p_total then
    raise exception 'bon_insuffisant';
  end if;

  update public.booking_attempts
     set status = 'paid',
         paid_at = now(),
         gift_card_id = v.id,
         gift_card_cents = p_total,
         updated_at = now()
   where id = p_tentative
     and user_id = p_user
     and status = 'pending'
     and amount_cents = p_total;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'bon_tentative_invalide';
  end if;

  update public.gift_card_holds
     set status = 'levee', updated_at = now()
   where booking_attempt_id = p_tentative
     and status = 'active';

  v_solde := v.balance_cents - p_total;
  update public.gift_cards
     set balance_cents = v_solde,
         status = case when v_solde = 0
           then 'spent' else status end,
         updated_at = now()
   where id = v.id;
  insert into public.gift_card_movements (
    gift_card_id, user_id, kind,
    amount_cents, balance_after_cents,
    booking_attempt_id, actor)
  values (v.id, p_user, 'utilisation',
    -p_total, v_solde, p_tentative, 'moteur');

  return jsonb_build_object('ok', true,
    'montant', p_total, 'solde', v_solde);
end;
$$;

-- ─── 11. Re-crediter l'utilisation d'une ────
-- tentative : creation refusee avec
-- certitude, ou annulation dans le delai de
-- la politique (D6). Unique par tentative.
-- ⚠ NI DATE NI STATUT EXIGES (§5.6) : une
-- carte `spent` repasse `active`, et une
-- date de fin plus proche que dans 3 mois
-- est repoussee a aujourd'hui + 3 mois (D12).
-- Une carte ANNULEE (remboursee dans Stripe)
-- ne recoit rien : `alarme`.
create or replace function
  public.bon_recrediter(
  p_user uuid,
  p_tentative uuid,
  p_reason text,
  p_actor text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  u public.gift_card_movements%rowtype;
  v public.gift_cards%rowtype;
  v_solde integer;
  v_fin date;
begin
  if p_reason is null
     or p_reason not in ('echec_crs',
       'annulation_politique') then
    raise exception 'bon_motif_invalide';
  end if;
  select * into u
    from public.gift_card_movements
   where booking_attempt_id = p_tentative
     and user_id = p_user
     and kind = 'utilisation';
  if not found then
    return jsonb_build_object(
      'applique', 0,
      'raison', 'aucune_utilisation');
  end if;
  select * into v
    from public.gift_cards
   where id = u.gift_card_id
     and user_id = p_user
   for update;
  perform 1
    from public.gift_card_movements
   where booking_attempt_id = p_tentative
     and kind = 'recredit';
  if found then
    return jsonb_build_object(
      'applique', 0, 'deja', true);
  end if;
  if v.status = 'cancelled' then
    return jsonb_build_object(
      'applique', 0, 'alarme', true,
      'raison', 'bon_annule');
  end if;

  v_solde := v.balance_cents - u.amount_cents;
  v_fin := greatest(v.expires_on,
    (public.bon_aujourdhui()
      + interval '3 months')::date);
  update public.gift_cards
     set balance_cents = v_solde,
         status = 'active',
         expires_on = v_fin,
         updated_at = now()
   where id = v.id;
  insert into public.gift_card_movements (
    gift_card_id, user_id, kind,
    amount_cents, balance_after_cents,
    corrige_movement_id,
    booking_attempt_id, reason, actor)
  values (v.id, p_user, 'recredit',
    -u.amount_cents, v_solde, u.id,
    p_tentative, p_reason,
    coalesce(p_actor, 'moteur'));

  return jsonb_build_object(
    'applique', -u.amount_cents,
    'solde', v_solde,
    'fin_le', v_fin,
    'prolongee', v_fin <> v.expires_on);
end;
$$;

-- ─── 12. Fermer au public ───────────────────
-- Supabase expose toute fonction en RPC a
-- n'importe quel visiteur : on retire tout.
revoke execute on function
  public.bon_tenu_ailleurs(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function
  public.bon_verifier_utilisable(
    public.gift_cards, boolean)
  from public, anon, authenticated;
revoke execute on function
  public.bon_tenir(uuid, uuid, uuid,
    integer, timestamptz, boolean)
  from public, anon, authenticated;
revoke execute on function
  public.bon_lever_tenue(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function
  public.bon_convertir_tenue(uuid, uuid,
    text)
  from public, anon, authenticated;
revoke execute on function
  public.bon_debiter_tentative(uuid, uuid,
    uuid, integer, boolean)
  from public, anon, authenticated;
revoke execute on function
  public.bon_recrediter(uuid, uuid, text,
    text)
  from public, anon, authenticated;

grant execute on function
  public.bon_tenir(uuid, uuid, uuid,
    integer, timestamptz, boolean)
  to service_role;
grant execute on function
  public.bon_lever_tenue(uuid, uuid)
  to service_role;
grant execute on function
  public.bon_convertir_tenue(uuid, uuid,
    text)
  to service_role;
grant execute on function
  public.bon_debiter_tentative(uuid, uuid,
    uuid, integer, boolean)
  to service_role;
grant execute on function
  public.bon_recrediter(uuid, uuid, text,
    text)
  to service_role;

notify pgrst, 'reload schema';

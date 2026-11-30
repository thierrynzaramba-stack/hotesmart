-- ═══ Bons cadeaux, lot A1 : vendre un bon
-- Spec : docs/specs/spec-bons-cadeaux.md §5, §6.1
-- KB   : docs/kb/bons-cadeaux.md
--
-- CE QUE CE FICHIER CREE
-- 1. gift_card_offers : l'offre que l'hote vend
--    (« Rien que nous deux »). Son jeton sert les
--    pages publiques /offrir et /utiliser.
-- 2. gift_card_offer_properties : les biens de
--    l'offre, et le lien de reservation de
--    chacun. Les bons SUIVENT l'offre (D3).
-- 3. gift_cards : un bon vendu (code hache,
--    solde, dates).
-- 4. gift_card_movements : le journal IMMUABLE.
--    Le solde du bon en est la copie.
-- 5. bon_creer, bon_appliquer_remboursement :
--    les SEULS chemins d'ecriture d'un solde
--    au lot A1.
-- 6. transfert_tables_uuid : la liaison des
--    biens suit un bien bascule vers une fiche
--    neuve.
--
-- ⚠ SERVICE SEUL, ET C'EST UNE EXCEPTION ECRITE
-- A REVIEW.md REGLE 5 (spec §5.7) : une
-- politique « par compte » laisserait le
-- navigateur lire le code chiffre et reecrire
-- le solde. Meme modele que booking_links et
-- booking_attempts.
--
-- ORDRE : AVANT le code. Sans le code, les
-- tables restent vides : rien ne change.
-- Rejouable. Lignes courtes : collage manuel.
-- Controle : 2026-11-30-controle-bons-cadeaux.

-- ─── 1. Les offres ──────────────────────────
create table if not exists
  public.gift_card_offers (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null,
  -- 43 caracteres, comme booking_links : il
  -- route, il n'autorise rien d'autre que
  -- voir l'offre et l'acheter.
  token text not null,
  -- 'montant' seul code ; 'coffret' viendra
  -- (spec D11).
  kind text not null default 'montant',
  name text not null,
  code_prefix text not null,
  min_cents integer not null default 5000,
  max_cents integer not null default 50000,
  suggested_cents integer[] not null
    default '{}',
  validity_months integer not null
    default 12,
  -- Delai maximum entre l'achat et la date
  -- de debut choisie par l'acheteur (D16).
  max_start_days integer not null
    default 365,
  currency text not null default 'EUR',
  -- Textes du bon, de l'e-mail et des pages,
  -- PAR LANGUE : { fr: {...}, es: {...},
  -- en: {...} }.
  content jsonb not null default '{}',
  -- ON VEND. N'a AUCUN effet sur les bons
  -- deja vendus (spec §3.12).
  sale_active boolean not null
    default false,
  -- Date affichee par la page « Utiliser mon
  -- bon » tant que le moteur n'accepte pas
  -- le code (spec §4.4).
  redeem_opens_on date,
  created_at timestamptz not null
    default now(),
  updated_at timestamptz not null
    default now(),
  constraint gift_card_offers_token_forme
    check (token ~ '^[A-Za-z0-9_-]{43}$'),
  constraint gift_card_offers_kind
    check (kind in ('montant')),
  constraint gift_card_offers_prefixe
    check (code_prefix ~ '^[A-Z]{2,6}$'),
  constraint gift_card_offers_montants
    check (min_cents >= 100
      and max_cents >= min_cents
      and max_cents <= 1000000),
  constraint gift_card_offers_validite
    check (validity_months between 1
      and 60),
  constraint gift_card_offers_debut
    check (max_start_days between 0
      and 730),
  constraint gift_card_offers_devise
    check (currency ~ '^[A-Z]{3}$')
);

create unique index if not exists
  gift_card_offers_token_idx
  on public.gift_card_offers (token);

create index if not exists
  gift_card_offers_user_idx
  on public.gift_card_offers (user_id);

-- ─── 2. Les biens de l'offre ────────────────
-- ⚠ TABLE DE LIAISON AVEC VRAIE CLE ETRANGERE,
-- et pas un tableau d'UUID : la bascule d'un
-- bien vers une fiche neuve
-- (transfert_tables_uuid, plus bas) ne sait
-- deplacer que des colonnes property_id.
create table if not exists
  public.gift_card_offer_properties (
  offer_id uuid not null
    references public.gift_card_offers(id)
    on delete cascade,
  property_id uuid not null
    references public.properties(id)
    on delete cascade,
  -- Le lien vers lequel « Utiliser mon bon »
  -- envoie : son coefficient et sa
  -- provenance s'appliquent au sejour.
  booking_link_id uuid
    references public.booking_links(id)
    on delete set null,
  user_id uuid not null,
  created_at timestamptz not null
    default now(),
  primary key (offer_id, property_id)
);

create index if not exists
  gift_card_offer_properties_bien_idx
  on public.gift_card_offer_properties
  (property_id);

-- ⚠ UN SEUL COMPTE PAR LIGNE. L'offre, le bien
-- et le lien doivent appartenir au compte de
-- la ligne, et le lien au bien. Sans cette
-- garde, un SQL colle avec un UUID d'un autre
-- compte rendrait un bon valable chez lui.
create or replace function
  public.gift_card_offer_properties_coherence()
returns trigger
language plpgsql
as $$
declare
  v_offre uuid;
  v_bien uuid;
  v_lien_bien uuid;
begin
  select user_id into v_offre
    from public.gift_card_offers
   where id = new.offer_id;
  select user_id into v_bien
    from public.properties
   where id = new.property_id;
  if v_offre is distinct from new.user_id
     or v_bien is distinct from new.user_id
  then
    raise exception
      'bon_offre_compte_incoherent';
  end if;
  if new.booking_link_id is not null then
    select property_id into v_lien_bien
      from public.booking_links
     where id = new.booking_link_id;
    if v_lien_bien is distinct from
       new.property_id then
      raise exception
        'bon_offre_lien_autre_bien';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists
  gift_card_offer_properties_coherence
  on public.gift_card_offer_properties;

create trigger
  gift_card_offer_properties_coherence
  before insert or update
  on public.gift_card_offer_properties
  for each row execute function
  public.gift_card_offer_properties_coherence();

-- ─── 3. Les bons ────────────────────────────
create table if not exists
  public.gift_cards (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null,
  offer_id uuid not null
    references public.gift_card_offers(id)
    on delete restrict,
  -- 'stripe' : achete en ligne. 'hote' :
  -- emis a la main (lot C).
  origin text not null default 'stripe',
  -- ⚠ LE CODE N'EST JAMAIS EN CLAIR. HMAC pour
  -- le retrouver, chiffre pour refaire le PDF,
  -- 4 derniers signes pour l'affichage.
  code_hash text not null,
  code_chiffre text not null,
  code_fin text not null,
  initial_cents integer not null,
  balance_cents integer not null,
  -- Cumul des remboursements Stripe deja
  -- appliques : l'ecart avec le cumul Stripe
  -- rend chaque rejeu sans effet.
  refunded_cents integer not null
    default 0,
  currency text not null default 'EUR',
  purchased_at timestamptz not null
    default now(),
  starts_on date not null,
  -- INCLUSE : valable jusqu'a ce jour compris.
  expires_on date not null,
  -- « pas encore valable » et « expire » se
  -- LISENT des dates : aucun cron.
  status text not null default 'active',
  buyer_name text,
  buyer_email text,
  recipient_names text,
  from_name text,
  message text,
  lang text not null default 'fr',
  source text,
  checkout_session_id text,
  payment_intent_id text,
  -- Le mode Stripe du paiement (review 3,
  -- constat 2) : un bon paye en mode TEST ne
  -- vaut rien. Vrai seulement si l'evenement
  -- le dit ; nul pour un bon emis par l'hote.
  livemode boolean,
  print_token_hash text not null,
  buyer_email_status text,
  buyer_email_at timestamptz,
  buyer_email_detail text,
  host_email_status text,
  host_email_at timestamptz,
  created_at timestamptz not null
    default now(),
  updated_at timestamptz not null
    default now(),
  constraint gift_cards_origin
    check (origin in ('stripe', 'hote')),
  constraint gift_cards_stripe_session
    check (origin <> 'stripe'
      or checkout_session_id is not null),
  constraint gift_cards_montants
    check (initial_cents > 0
      and balance_cents >= 0
      and refunded_cents >= 0),
  constraint gift_cards_dates
    check (expires_on > starts_on),
  constraint gift_cards_statut
    check (status in
      ('active', 'spent', 'cancelled')),
  constraint gift_cards_langue
    check (lang in ('fr', 'es', 'en')),
  constraint gift_cards_email_statut
    check (buyer_email_status is null
      or buyer_email_status in
      ('en_cours', 'envoye', 'repli',
       'incertain', 'echec'))
);

-- Rejouable par-dessus une version anterieure
-- de cette migration (staging, 30 novembre) :
-- `create table if not exists` n'ajoute pas
-- de colonne a une table qui existe.
alter table public.gift_cards
  add column if not exists host_email_at
    timestamptz;
alter table public.gift_cards
  add column if not exists livemode boolean;

create unique index if not exists
  gift_cards_code_hash_idx
  on public.gift_cards (code_hash);

create unique index if not exists
  gift_cards_session_idx
  on public.gift_cards
  (checkout_session_id)
  where checkout_session_id is not null;

create unique index if not exists
  gift_cards_pi_idx
  on public.gift_cards (payment_intent_id)
  where payment_intent_id is not null;

create unique index if not exists
  gift_cards_print_idx
  on public.gift_cards (print_token_hash);

-- La liste de l'hote, paginee par curseur.
create index if not exists
  gift_cards_user_idx
  on public.gift_cards
  (user_id, created_at desc, id);

-- ─── 4. Le journal ──────────────────────────
create table if not exists
  public.gift_card_movements (
  id uuid primary key
    default gen_random_uuid(),
  gift_card_id uuid not null
    references public.gift_cards(id)
    on delete restrict,
  user_id uuid not null,
  kind text not null,
  -- Signe : + credite le bon, - le debite.
  amount_cents integer not null,
  balance_after_cents integer not null,
  -- Un re-credit designe l'utilisation qu'il
  -- corrige (spec §3.6).
  corrige_movement_id uuid
    references public.gift_card_movements(id),
  reason text,
  note text,
  -- UUID du profil, ou 'webhook', 'moteur'.
  actor text not null,
  created_at timestamptz not null
    default now(),
  constraint gift_card_movements_kind
    check (kind in ('achat', 'emission',
      'utilisation', 'recredit',
      'annulation', 'remboursement')),
  constraint gift_card_movements_solde
    check (balance_after_cents >= 0)
);

create index if not exists
  gift_card_movements_bon_idx
  on public.gift_card_movements
  (gift_card_id, created_at);

-- Un seul achat par bon.
create unique index if not exists
  gift_card_movements_achat_idx
  on public.gift_card_movements
  (gift_card_id)
  where kind = 'achat';

-- ⚠ IMMUABLE POUR DE VRAI. La RLS ne suffit
-- pas : la service key la contourne. Une
-- erreur se corrige par un mouvement inverse.
create or replace function
  public.gift_card_movements_immuable()
returns trigger
language plpgsql
as $$
begin
  raise exception
    'gift_card_movements est immuable';
end;
$$;

drop trigger if exists
  gift_card_movements_immuable
  on public.gift_card_movements;

create trigger gift_card_movements_immuable
  before update or delete
  on public.gift_card_movements
  for each row execute function
  public.gift_card_movements_immuable();

drop trigger if exists
  gift_card_movements_immuable_tronque
  on public.gift_card_movements;

create trigger
  gift_card_movements_immuable_tronque
  before truncate
  on public.gift_card_movements
  for each statement execute function
  public.gift_card_movements_immuable();

-- ─── 5. RLS : service seul ──────────────────
alter table public.gift_card_offers
  enable row level security;
alter table
  public.gift_card_offer_properties
  enable row level security;
alter table public.gift_cards
  enable row level security;
alter table public.gift_card_movements
  enable row level security;

drop policy if exists
  gift_card_offers_service_only
  on public.gift_card_offers;
create policy gift_card_offers_service_only
  on public.gift_card_offers
  to authenticated
  using (false) with check (false);

drop policy if exists
  gift_card_offer_properties_service_only
  on public.gift_card_offer_properties;
create policy
  gift_card_offer_properties_service_only
  on public.gift_card_offer_properties
  to authenticated
  using (false) with check (false);

drop policy if exists
  gift_cards_service_only
  on public.gift_cards;
create policy gift_cards_service_only
  on public.gift_cards
  to authenticated
  using (false) with check (false);

drop policy if exists
  gift_card_movements_service_only
  on public.gift_card_movements;
create policy
  gift_card_movements_service_only
  on public.gift_card_movements
  to authenticated
  using (false) with check (false);

revoke all on public.gift_card_offers
  from anon, authenticated;
revoke all on
  public.gift_card_offer_properties
  from anon, authenticated;
revoke all on public.gift_cards
  from anon, authenticated;
revoke all on public.gift_card_movements
  from anon, authenticated;

-- ─── 6. Creer un bon ────────────────────────
-- Idempotent par checkout_session_id : un
-- rejeu de Stripe rend le bon deja cree
-- (cree = false), sans rien ecrire.
-- La date de FIN se calcule ICI, depuis
-- l'offre : une seule source.
create or replace function public.bon_creer(
  p_user uuid,
  p_bon jsonb
)
returns table (bon_id uuid, cree boolean,
  fin_le date)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_offre public.gift_card_offers%rowtype;
  v_debut date;
  v_fin date;
  v_montant integer;
  v_id uuid;
  v_session text;
begin
  select * into v_offre
    from public.gift_card_offers o
   where o.id = (p_bon->>'offer_id')::uuid
     and o.user_id = p_user;
  if not found then
    raise exception 'bon_offre_inconnue';
  end if;

  v_session := p_bon->>'checkout_session_id';
  if v_session is not null then
    select g.id, g.expires_on
      into v_id, v_fin
      from public.gift_cards g
     where g.checkout_session_id = v_session
       and g.user_id = p_user;
    if found then
      return query select v_id, false, v_fin;
      return;
    end if;
  end if;

  v_montant :=
    (p_bon->>'initial_cents')::integer;
  if v_montant is null or v_montant <= 0
  then
    raise exception 'bon_montant_invalide';
  end if;
  v_debut := (p_bon->>'starts_on')::date;
  v_fin := (v_debut + make_interval(
    months => v_offre.validity_months))
    ::date;

  insert into public.gift_cards (
    user_id, offer_id, origin,
    code_hash, code_chiffre, code_fin,
    initial_cents, balance_cents,
    currency, starts_on, expires_on,
    buyer_name, buyer_email,
    recipient_names, from_name, message,
    lang, source, checkout_session_id,
    payment_intent_id, livemode,
    print_token_hash)
  values (
    p_user, v_offre.id,
    coalesce(p_bon->>'origin', 'stripe'),
    p_bon->>'code_hash',
    p_bon->>'code_chiffre',
    p_bon->>'code_fin',
    v_montant, v_montant,
    coalesce(p_bon->>'currency',
      v_offre.currency),
    v_debut, v_fin,
    p_bon->>'buyer_name',
    p_bon->>'buyer_email',
    p_bon->>'recipient_names',
    p_bon->>'from_name',
    p_bon->>'message',
    coalesce(p_bon->>'lang', 'fr'),
    p_bon->>'source',
    v_session,
    p_bon->>'payment_intent_id',
    (p_bon->>'livemode')::boolean,
    p_bon->>'print_token_hash')
  -- ⚠ DEUX LIVRAISONS SIMULTANEES du meme
  -- evenement passent toutes deux la lecture
  -- ci-dessus. La seconde ne cree rien ici,
  -- et rend le bon de la premiere.
  on conflict (checkout_session_id)
    where checkout_session_id is not null
    do nothing
  returning id into v_id;

  if v_id is null then
    select g.id, g.expires_on
      into v_id, v_fin
      from public.gift_cards g
     where g.checkout_session_id = v_session
       and g.user_id = p_user;
    return query select v_id, false, v_fin;
    return;
  end if;

  insert into public.gift_card_movements (
    gift_card_id, user_id, kind,
    amount_cents, balance_after_cents,
    actor)
  values (v_id, p_user, 'achat',
    v_montant, v_montant,
    coalesce(p_bon->>'actor', 'webhook'));

  return query select v_id, true, v_fin;
end;
$$;

-- ─── 7. Appliquer un remboursement Stripe ───
-- p_cumul = amount_refunded de la Charge, donc
-- le CUMUL. Seul l'ecart avec refunded_cents
-- s'applique : un rejeu ne fait rien.
-- Rend { applique, solde, statut, alarme,
-- utilise }. `alarme` = de l'argent a ete
-- rendu pour une valeur deja consommee.
create or replace function
  public.bon_appliquer_remboursement(
  p_user uuid,
  p_bon uuid,
  p_cumul integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.gift_cards%rowtype;
  v_delta integer;
  v_retire integer;
  v_solde integer;
  v_statut text;
  v_utilise integer;
  v_alarme boolean := false;
begin
  select * into v
    from public.gift_cards
   where id = p_bon and user_id = p_user
   for update;
  if not found then
    raise exception 'bon_introuvable';
  end if;

  v_delta := coalesce(p_cumul, 0)
    - v.refunded_cents;
  if v_delta <= 0 then
    return jsonb_build_object(
      'applique', 0,
      'solde', v.balance_cents,
      'statut', v.status,
      'alarme', false, 'utilise', 0);
  end if;

  select coalesce(-sum(amount_cents), 0)
    into v_utilise
    from public.gift_card_movements
   where gift_card_id = v.id
     and kind in ('utilisation',
       'recredit');

  if v.status = 'cancelled' then
    -- Deja annule (bouton Annuler) : on
    -- enregistre le cumul, rien d'autre.
    update public.gift_cards
       set refunded_cents = p_cumul,
           updated_at = now()
     where id = v.id;
    return jsonb_build_object(
      'applique', 0,
      'solde', v.balance_cents,
      'statut', v.status,
      'alarme', false,
      'utilise', v_utilise);
  end if;

  v_retire := least(v_delta,
    v.balance_cents);
  v_solde := v.balance_cents - v_retire;
  v_statut := v.status;

  if p_cumul >= v.initial_cents
     or v_delta > v.balance_cents
     or v_solde = 0 then
    -- Rien ne reste a depenser : le bon est
    -- annule, et son reste GELE.
    -- ⚠ L'ALARME = PLUS RENDU QU'IL NE
    -- RESTAIT. Un remboursement qui solde
    -- exactement le reste d'un bon entame est
    -- coherent : rien n'a ete paye deux fois.
    v_alarme := v_delta > v.balance_cents;
    v_retire := v.balance_cents;
    v_solde := 0;
    v_statut := 'cancelled';
  end if;

  update public.gift_cards
     set balance_cents = v_solde,
         refunded_cents = p_cumul,
         status = v_statut,
         updated_at = now()
   where id = v.id;

  if v_retire > 0 then
    insert into public.gift_card_movements (
      gift_card_id, user_id, kind,
      amount_cents, balance_after_cents,
      reason, actor)
    values (v.id, p_user,
      case when v_statut = 'cancelled'
        then 'annulation'
        else 'remboursement' end,
      -v_retire, v_solde,
      'remboursement_stripe', 'webhook');
  end if;

  return jsonb_build_object(
    'applique', v_retire,
    'solde', v_solde,
    'statut', v_statut,
    'alarme', v_alarme,
    'utilise', v_utilise);
end;
$$;

revoke execute on function
  public.bon_creer(uuid, jsonb)
  from public, anon, authenticated;
revoke execute on function
  public.bon_appliquer_remboursement(
    uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function
  public.bon_creer(uuid, jsonb)
  to service_role;
grant execute on function
  public.bon_appliquer_remboursement(
    uuid, uuid, integer)
  to service_role;

-- ─── 8. La bascule vers une fiche neuve ─────
-- Meme liste que 2026-09-10, plus la liaison
-- des biens de l'offre.
create or replace function
  public.transfert_tables_uuid()
returns text[][]
language sql
immutable
as $$
  select array[
    array['calendar_inventory',      'property_id'],
    array['booking_links',           'property_id'],
    array['booking_attempts',        'property_id'],
    array['ota_reviews',             'property_id'],
    array['airbnb_connect_sessions', 'property_id'],
    array['gift_card_offer_properties',
          'property_id']
  ]::text[][];
$$;

notify pgrst, 'reload schema';

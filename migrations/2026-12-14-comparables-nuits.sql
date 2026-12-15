-- ═══ comparables_nuits : les comparables,
-- NUIT PAR NUIT (sous-lot 4c, ecran Evenements)
-- Spec : docs/specs/spec-yf-ecran-evenements.md
-- §20.3.
--
-- Un RESUME, pas une mesure : il se recalcule
-- depuis les calendriers que le releve mensuel
-- paie deja (aucun appel AirROI de plus). Un
-- logement ne garde que son DERNIER releve.
--
-- Writer unique : lib/marche/comparables-nuits.js
-- Lecteur : GET /api/ecran/evenements (etape 2).
--
-- ⚠ RLS ACTIVE, AUCUNE POLICY, revoke all : tout
-- passe par le serveur (cle de service), apres
-- ses gardes. Ni anon ni authenticated.
-- ⚠ LE MOTIF VIT AVEC LE NULL : une mediane
-- absente porte toujours sa raison.
--
-- ORDRE : AVANT le code. Sans le code, la table
-- reste vide et lue par personne.
-- Rejouable. Lignes courtes : collage manuel.
-- Controle : 2026-12-14-controle-comparables-nuits

create table if not exists
  public.comparables_nuits (
  property_id uuid not null
    references public.properties(id)
    on delete cascade,
  nuit date not null,
  -- La capture la plus ANCIENNE du lot : la
  -- page dit « releve le … » sans rajeunir.
  releve_le date not null,
  mediane_cents integer
    check (mediane_cents > 0),
  min_cents integer
    check (min_cents > 0),
  max_cents integer
    check (max_cents > 0),
  -- Annonces dont le calendrier porte la nuit.
  comparables_mesures integer not null
    check (comparables_mesures > 0),
  comparables_avec_prix integer not null
    check (comparables_avec_prix >= 0),
  indisponibles integer not null
    check (indisponibles >= 0),
  -- Annonces du lot (« mes 8 comparables »).
  comparables_total integer not null
    check (comparables_total > 0),
  motif text,
  created_at timestamptz not null
    default now(),
  primary key (property_id, nuit, releve_le),
  check (indisponibles
    <= comparables_mesures),
  check (comparables_avec_prix
    <= comparables_mesures),
  check (comparables_mesures
    <= comparables_total),
  -- Une mediane absente dit pourquoi.
  check (mediane_cents is not null
    or motif is not null),
  check (min_cents is null
    or max_cents is null
    or min_cents <= max_cents)
);

comment on table public.comparables_nuits is
  'Resume par nuit des calendriers des '
  'comparables (releve mensuel). Writer : '
  'lib/marche/comparables-nuits.js. Spec : '
  'spec-yf-ecran-evenements §20.';

alter table public.comparables_nuits
  enable row level security;

revoke all on public.comparables_nuits
  from anon, authenticated;

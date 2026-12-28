-- Les blocs periodiques de la fiche menage
-- (lot 3b du chantier fiches menage,
-- 28-29 decembre 2026).
-- Spec : docs/specs/spec-fiches-menage.md
-- §5.1 a §5.4 et §5.7.
-- Lignes < 60 car. : collage manuel.
-- Controle : 2026-12-29-controle-blocs-
-- periodiques.sql (lecture seule, a coller
-- APRES ; 8 lignes a ok).
-- REJOUABLE : la recoller ne change rien.
-- PREREQUIS : les migrations des lots 1, 2
-- et 3a (2026-12-22-menage-fiches.sql,
-- 2026-12-27-menage-controles.sql,
-- 2026-12-28-menage-fiche-blocs.sql) et
-- celle des menages sans reservation
-- (2026-12-03-menages-sans-reservation.sql).
--
-- QUOI (decisions D6, D7, D11, D18, D19).
-- Tout bloc de la fiche — fixe ou ajoute —
-- peut revenir tous les X jours, semaines ou
-- mois : inclus dans un menage de depart, ou
-- « a part » (un menage « Periodique » cree
-- pour la personne choisie).
--
-- ⚠ UN SEUL WRITER : lib/cleaning/
-- periodiques.js. Le cron quotidien et
-- l'enregistrement d'un reglage y passent.
-- ⚠ AUCUN ACCES CLIENT, comme aux lots 1-3.

-- ── 1. Le reglage, un par bloc et logement ─
-- `depuis` : le jour ou la periodicite a ete
-- cochee. L'echeance part du plus recent de
-- `depuis` et `derniere_fois` (spec §5.7).
-- `dernier_passage` : le dernier menage ou le
-- bloc est passe (fait, pas fait, ou menage
-- « a part » supprime) — le suivant vient
-- APRES ce jour (D11).
-- `blocage` : ce qui empeche le placement,
-- dit a l'hote (personne sans acces, aucun
-- jour libre sur 60 jours).
create table if not exists
  public.blocs_periodiques (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')
      or rubrique ~ ('^bloc-[0-9a-f]{8}-'
        || '[0-9a-f]{4}-[0-9a-f]{4}-'
        || '[0-9a-f]{4}-[0-9a-f]{12}$')),
  actif boolean not null default true,
  intervalle_n int not null,
  intervalle_unite text not null
    check (intervalle_unite in
      ('jour', 'semaine', 'mois')),
  mode text not null
    check (mode in ('inclus', 'a_part')),
  pendant_sejour boolean not null
    default false,
  provider_id uuid
    references public.profiles (id)
    on delete set null,
  depuis date not null,
  derniere_fois date,
  dernier_passage date,
  blocage text
    check (blocage is null or blocage in
      ('personne', 'aucun_jour')),
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  maj_par uuid,
  constraint blocs_periodiques_un_par_bloc
    unique (user_id, property_id, rubrique),
  constraint blocs_periodiques_intervalle
    check (
      (intervalle_unite = 'jour'
        and intervalle_n between 1 and 365)
      or (intervalle_unite = 'semaine'
        and intervalle_n between 1 and 52)
      or (intervalle_unite = 'mois'
        and intervalle_n between 1 and 24))
);

alter table public.blocs_periodiques
  enable row level security;
revoke all on public.blocs_periodiques
  from anon, authenticated;

-- ── 2. Le suivi : un bloc dans un menage ───
-- `jour` : le jour du menage (suivi quand
-- l'hote le deplace). `par` : le profil de
-- la prestataire qui a repondu ; vide = pas
-- de reponse (un « pas fait » sans `par`
-- cede a une reponse arrivee ensuite).
-- `titre` : copie au rendu pour un bloc
-- ajoute (C9). `reglage_le` : l'heure du
-- reglage (`maj_le`) sous lequel la ligne a
-- ete posee ; une ligne d'un reglage modifie
-- depuis se libere (review 2, R2).
create table if not exists
  public.blocs_periodiques_suivi (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  bloc_periodique_id uuid not null
    references public.blocs_periodiques (id)
    on delete cascade,
  menage_id uuid not null
    references public.menages (id)
    on delete cascade,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')
      or rubrique ~ ('^bloc-[0-9a-f]{8}-'
        || '[0-9a-f]{4}-[0-9a-f]{4}-'
        || '[0-9a-f]{4}-[0-9a-f]{12}$')),
  mode text not null
    check (mode in ('inclus', 'a_part')),
  jour date not null,
  statut text not null default 'prevu'
    check (statut in ('prevu', 'fait',
      'pas_fait', 'annule')),
  par uuid,
  le timestamptz,
  titre text
    check (titre is null
      or char_length(titre) between 1
        and 60),
  reglage_le timestamptz,
  cree_le timestamptz not null default now(),
  constraint blocs_periodiques_suivi_un
    unique (menage_id, bloc_periodique_id)
);

-- Rejouable apres une version sans elle.
alter table public.blocs_periodiques_suivi
  add column if not exists reglage_le
    timestamptz;

-- ⚠ AU PLUS UN MENAGE PREVU PAR BLOC, TENU
-- EN BASE : le cron et un enregistrement
-- simultanes ne placent pas deux fois.
create unique index if not exists
  blocs_periodiques_suivi_un_prevu
  on public.blocs_periodiques_suivi
  (bloc_periodique_id)
  where statut = 'prevu';

create index if not exists
  idx_blocs_periodiques_suivi_bien
  on public.blocs_periodiques_suivi
  (user_id, property_id, statut);

alter table public.blocs_periodiques_suivi
  enable row level security;
revoke all on public.blocs_periodiques_suivi
  from anon, authenticated;

-- ── 3. Le type « periodique » des menages ──
-- Un menage « a part » est un menage de
-- l'hote (`hote-…`) de type `periodique`.
-- Seul le writer des blocs periodiques le
-- cree : l'hote ne le choisit pas a l'ajout.
alter table public.menages
  drop constraint if exists
    menages_type_valide;
alter table public.menages
  add constraint menages_type_valide check (
    type is null or type in (
      'controle', 'supplementaire',
      'controle_qualite', 'periodique'));

-- ── 4. PostgREST relit le schema ───────────
-- Sans lui, les tables neuves restent
-- invisibles a l'API (PGRST205) jusqu'au
-- rechargement suivant (vecu au lot 3a).
notify pgrst, 'reload schema';

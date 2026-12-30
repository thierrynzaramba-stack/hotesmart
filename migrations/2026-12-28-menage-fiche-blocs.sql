-- Les blocs ajoutes de la fiche menage (lot 3a
-- du chantier fiches menage, 28 decembre 2026).
-- Spec : docs/specs/spec-fiches-menage.md §5.5
-- Lignes < 60 car. : collage manuel.
-- Controle : 2026-12-28-controle-menage-fiche-blocs.sql
-- (lecture seule, a coller APRES ; 7 lignes a ok).
-- REJOUABLE : la recoller ne change rien.
-- PREREQUIS : les migrations des lots 1 et 2
-- (2026-12-22-menage-fiches.sql,
-- 2026-12-27-menage-controles.sql).
--
-- QUOI (decision D18 de Thierry). En plus des
-- quatre blocs fixes, l'hote ajoute ses blocs
-- (« Vitres », « Four »). Un bloc ajoute se
-- remplit comme les autres : introduction,
-- etapes, photos, controle.
--
-- ⚠ L'IDENTIFIANT D'UN BLOC AJOUTE EST
-- `bloc-<uuid>`, range dans la colonne
-- `rubrique` des tables des lots 1 et 2 : les
-- six contraintes `rubrique in (...)`
-- s'elargissent a ce motif. Le motif ne suffit
-- pas : le serveur relit le bloc ici avant
-- d'ecrire.
--
-- ⚠ AUCUN ACCES CLIENT, comme aux lots 1 et 2.

-- ── 1. Les blocs ajoutes ─────────────────────
-- `supprime_le` : un bloc supprime est MARQUE,
-- pas efface. Son titre reste lisible dans
-- l'historique des controles ; il ne compte
-- plus dans les huit.
create table if not exists
  public.menage_fiche_blocs (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  titre text not null
    check (char_length(titre) between 1
      and 60),
  ordre int not null default 0,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  maj_par uuid,
  supprime_le timestamptz
);

create index if not exists
  idx_menage_fiche_blocs_bien
  on public.menage_fiche_blocs
  (user_id, property_id, ordre)
  where supprime_le is null;

alter table public.menage_fiche_blocs
  enable row level security;
revoke all on public.menage_fiche_blocs
  from anon, authenticated;

-- Huit blocs ajoutes au plus par logement,
-- TENU EN BASE (deux onglets ajouteraient
-- chacun le 8e). Un bloc supprime ne compte pas.
create or replace function
  public.menage_fiche_blocs_max()
returns trigger
language plpgsql
set search_path = public
as $$
declare n int;
begin
  perform pg_advisory_xact_lock(
    hashtext('blocs|' || new.user_id::text
      || '|' || new.property_id));
  select count(*) into n
    from public.menage_fiche_blocs
   where user_id = new.user_id
     and property_id = new.property_id
     and supprime_le is null;
  if n >= 8 then
    raise exception 'menage_fiche_blocs_max'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

revoke execute on function
  public.menage_fiche_blocs_max()
  from public, anon, authenticated;

drop trigger if exists menage_fiche_blocs_max
  on public.menage_fiche_blocs;
create trigger menage_fiche_blocs_max
  before insert on public.menage_fiche_blocs
  for each row execute function
  public.menage_fiche_blocs_max();

-- ── 2. Les six contraintes de bloc ───────────
-- Elles acceptaient les quatre blocs fixes ;
-- elles acceptent aussi `bloc-<uuid>`. Le nom
-- est celui que Postgres a donne a la
-- contrainte de colonne : <table>_rubrique_check.
alter table public.menage_fiches
  drop constraint if exists
    menage_fiches_rubrique_check;
alter table public.menage_fiches
  add constraint menage_fiches_rubrique_check
  check (rubrique in ('acces', 'deroule',
    'equipements', 'mise_en_place')
    or rubrique ~ ('^bloc-[0-9a-f]{8}-'
      || '[0-9a-f]{4}-[0-9a-f]{4}-'
      || '[0-9a-f]{4}-[0-9a-f]{12}$'));

alter table public.menage_fiche_etapes
  drop constraint if exists
    menage_fiche_etapes_rubrique_check;
alter table public.menage_fiche_etapes
  add constraint
    menage_fiche_etapes_rubrique_check
  check (rubrique in ('acces', 'deroule',
    'equipements', 'mise_en_place')
    or rubrique ~ ('^bloc-[0-9a-f]{8}-'
      || '[0-9a-f]{4}-[0-9a-f]{4}-'
      || '[0-9a-f]{4}-[0-9a-f]{12}$'));

alter table public.controle_reglages
  drop constraint if exists
    controle_reglages_rubrique_check;
alter table public.controle_reglages
  add constraint
    controle_reglages_rubrique_check
  check (rubrique in ('acces', 'deroule',
    'equipements', 'mise_en_place')
    or rubrique ~ ('^bloc-[0-9a-f]{8}-'
      || '[0-9a-f]{4}-[0-9a-f]{4}-'
      || '[0-9a-f]{4}-[0-9a-f]{12}$'));

alter table public.controle_lignes
  drop constraint if exists
    controle_lignes_rubrique_check;
alter table public.controle_lignes
  add constraint
    controle_lignes_rubrique_check
  check (rubrique in ('acces', 'deroule',
    'equipements', 'mise_en_place')
    or rubrique ~ ('^bloc-[0-9a-f]{8}-'
      || '[0-9a-f]{4}-[0-9a-f]{4}-'
      || '[0-9a-f]{4}-[0-9a-f]{12}$'));

alter table public.controle_tirages
  drop constraint if exists
    controle_tirages_rubrique_check;
alter table public.controle_tirages
  add constraint
    controle_tirages_rubrique_check
  check (rubrique in ('acces', 'deroule',
    'equipements', 'mise_en_place')
    or rubrique ~ ('^bloc-[0-9a-f]{8}-'
      || '[0-9a-f]{4}-[0-9a-f]{4}-'
      || '[0-9a-f]{4}-[0-9a-f]{12}$'));

alter table public.controle_reponses
  drop constraint if exists
    controle_reponses_rubrique_check;
alter table public.controle_reponses
  add constraint
    controle_reponses_rubrique_check
  check (rubrique in ('acces', 'deroule',
    'equipements', 'mise_en_place')
    or rubrique ~ ('^bloc-[0-9a-f]{8}-'
      || '[0-9a-f]{4}-[0-9a-f]{4}-'
      || '[0-9a-f]{4}-[0-9a-f]{12}$'));

-- ── 3. Le titre d'un bloc, copie au rendu ────
-- Decision de Thierry du 28 decembre 2026
-- (review 1, C9) : renommer un bloc ne
-- reetiquette pas les controles deja rendus.
-- Ecrit au « Fait » pour un bloc ajoute ; null
-- pour un bloc fixe (son titre est traduit).
alter table public.controle_tirages
  add column if not exists titre text;
alter table public.controle_tirages
  drop constraint if exists
    controle_tirages_titre_check;
alter table public.controle_tirages
  add constraint controle_tirages_titre_check
  check (titre is null
    or char_length(titre) between 1 and 60);

-- ── 4. L'API relit le schema ─────────────────
-- Recette du 28 decembre 2026 sur staging : la
-- table existait pour Postgres, pas pour l'API
-- (PGRST205), donc toute fiche repondait 503.
notify pgrst, 'reload schema';

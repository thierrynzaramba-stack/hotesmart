-- La fiche menage d'un logement (lot 1 du
-- chantier fiches menage, 22 decembre 2026).
-- Spec : docs/specs/spec-fiches-menage.md §3
-- Lignes < 60 car. : collage manuel dans l'editeur.
-- Controle : 2026-12-22-controle-menage-fiches.sql
-- (lecture seule, a coller APRES).
-- REJOUABLE : la recoller ne change rien.
--
-- QUOI. Quatre rubriques fixes par logement
-- (Acces, Deroule du menage, Equipements, Mise
-- en place), chacune un texte d'introduction et
-- jusqu'a 12 etapes (texte, photo facultative).
-- L'hote ecrit depuis l'app Menages, la
-- prestataire lit dans son app.
--
-- ⚠ AUCUN CODE D'ACCES (decision D2 de Thierry) :
-- il n'y a pas de colonne pour un code, et la
-- rubrique Acces dit seulement le chemin et
-- l'emplacement des cles.

-- ── 1. Les rubriques ─────────────────────────
-- ⚠ `property_id` est du TEXT : la reference
-- provider, comme `menages`, `menage_done` et le
-- perimetre de la prestataire
-- (`public_tokens.property_ids`). Pas de FK vers
-- `properties` (meme raison que `menages`).
create table if not exists public.menage_fiches (
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')),
  texte text not null default ''
    check (char_length(texte) <= 2000),
  maj_le timestamptz not null default now(),
  -- Qui a ecrit : l'identite de session, pas
  -- le compte (un membre delegue peut ecrire).
  maj_par uuid,
  primary key (user_id, property_id, rubrique)
);

-- ⚠ AUCUN ACCES CLIENT : tout passe par la cle
-- service des deux endpoints (/api/menages pour
-- l'hote, /api/menages-public pour la
-- prestataire), derriere leurs gardes.
alter table public.menage_fiches
  enable row level security;
revoke all on public.menage_fiches
  from anon, authenticated;

-- ── 1 bis. L'ancien modele, retire ────────────
-- Avant la decision D13, chaque bloc portait une
-- galerie de photos (`menage_fiche_photos`).
-- Cette table n'a existe QUE sur staging, avec
-- des donnees de recette, jamais en production :
-- en production ces deux lignes ne font rien.
-- Ses fichiers restent orphelins dans le bucket
-- prive de staging (aucune ligne ne les montre).
-- La supprimer emporte aussi son trigger.
drop table if exists public.menage_fiche_photos;
drop function if exists
  public.menage_fiche_photos_max();

-- ── 2. Les ETAPES d'un bloc ─────────────────
-- Decision D13 de Thierry (23 decembre 2026) :
-- chaque bloc = un texte d'introduction (la
-- table ci-dessus) PUIS une suite d'etapes, dans
-- l'ordre. Une etape = un texte d'action
-- (obligatoire) et une photo FACULTATIVE.
create table if not exists
  public.menage_fiche_etapes (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')),
  texte text not null
    check (char_length(texte) between 1
      and 500),
  -- La photo, dans le bucket prive
  -- `menage-fiches` : <uuid>.jpg, sans le
  -- compte (l'URL signee le montrerait).
  -- NULL : etape sans photo.
  chemin text unique,
  ordre int not null default 0,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  -- Qui a ecrit : l'identite de session.
  maj_par uuid
);

create index if not exists
  idx_menage_fiche_etapes_bien
  on public.menage_fiche_etapes
  (user_id, property_id, rubrique, ordre);

alter table public.menage_fiche_etapes
  enable row level security;
revoke all on public.menage_fiche_etapes
  from anon, authenticated;

-- ── 3. Douze etapes au plus par bloc ─────────
-- ⚠ TENU EN BASE, PAS SEULEMENT PAR LE WRITER :
-- deux ajouts simultanes (deux onglets) liraient
-- chacun 11 et ecriraient chacun la 12e. Le
-- verrou par bloc serialise les ajouts.
-- `search_path` FIXE, comme toutes les fonctions
-- du depot (avertissement Supabase
-- function_search_path_mutable sinon).
create or replace function
  public.menage_fiche_etapes_max()
returns trigger
language plpgsql
set search_path = public
as $$
declare n int;
begin
  perform pg_advisory_xact_lock(
    hashtext(new.user_id::text || '|'
      || new.property_id || '|'
      || new.rubrique));
  select count(*) into n
    from public.menage_fiche_etapes
   where user_id = new.user_id
     and property_id = new.property_id
     and rubrique = new.rubrique;
  if n >= 12 then
    raise exception 'menage_fiche_etapes_max'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

revoke execute on function
  public.menage_fiche_etapes_max()
  from public, anon, authenticated;

drop trigger if exists
  menage_fiche_etapes_max
  on public.menage_fiche_etapes;
create trigger menage_fiche_etapes_max
  before insert
  on public.menage_fiche_etapes
  for each row execute function
  public.menage_fiche_etapes_max();

-- ── 4. Le bucket des photos ──────────────────
-- PRIVE, et AUCUNE policy storage : seule la cle
-- service y ecrit (photo recue par /api/menages,
-- JPEG verifie, 2 Mo au plus) et y lit (URL
-- signees de courte duree). Une photo de
-- l'emplacement des cles ne doit pas etre
-- lisible par qui aurait l'adresse.
insert into storage.buckets (
  id, name, public,
  file_size_limit, allowed_mime_types)
values (
  'menage-fiches', 'menage-fiches', false,
  2097152, array['image/jpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types =
    excluded.allowed_mime_types;

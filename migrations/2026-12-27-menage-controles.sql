-- Le controle de fin de menage (lot 2 du
-- chantier fiches menage, 27 decembre 2026).
-- Spec : docs/specs/spec-fiches-menage.md §4
-- Lignes < 60 car. : collage manuel.
-- Controle : 2026-12-27-controle-menage-controles.sql
-- (lecture seule, a coller APRES).
-- REJOUABLE : la recoller ne change rien.
-- PREREQUIS : 2026-12-22-menage-fiches.sql (lot 1),
-- dont les etapes sont des lignes de controle.
--
-- QUOI (decisions D14 a D17 de Thierry). Chaque
-- bloc de la fiche peut etre controle a la fin
-- du menage, au « Fait » : des lignes a cocher
-- (Fait / Pas fait) et des photos. L'hote regle,
-- bloc par bloc, la FREQUENCE et les LIGNES : les
-- etapes du bloc et des points ajoutes.
--
-- ⚠ AUCUN ACCES CLIENT, comme au lot 1 : tout
-- passe par la cle service de /api/menages (hote)
-- et de /api/menages-public (prestataire).

-- ── 1. La frequence d'un bloc ────────────────
create table if not exists
  public.controle_reglages (
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')),
  -- D16 : en toutes lettres. « un_sur_2 » et
  -- « un_sur_3 » sont tires au hasard ; « jour »,
  -- « deux_jours », « semaine » : le premier
  -- menage au moins 1, 2 ou 7 jours apres le
  -- dernier controle du bloc.
  frequence text not null default 'jamais'
    check (frequence in ('jamais', 'chaque',
      'un_sur_2', 'un_sur_3', 'jour',
      'deux_jours', 'semaine')),
  maj_le timestamptz not null default now(),
  maj_par uuid,
  primary key (user_id, property_id, rubrique)
);

alter table public.controle_reglages
  enable row level security;
revoke all on public.controle_reglages
  from anon, authenticated;

-- ── 2. Les lignes controlees d'un bloc ───────
-- D15 : une ETAPE du bloc (source 'etape', son
-- texte vient de l'etape) ou un POINT ajoute par
-- l'hote (source 'point', son propre libelle et
-- sa photo modele facultative). Une etape « pas
-- controlee » n'a pas de ligne.
create table if not exists
  public.controle_lignes (
  id uuid primary key
    default gen_random_uuid(),
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')),
  source text not null
    check (source in ('etape', 'point')),
  -- Supprimer l'etape emporte sa ligne.
  etape_id uuid unique
    references public.menage_fiche_etapes (id)
    on delete cascade,
  libelle text,
  -- La photo modele d'un point, dans le bucket
  -- prive `menage-controles` : <uuid>.jpg.
  modele_chemin text unique,
  forme text not null
    check (forme in ('case', 'photo')),
  ordre int not null default 0,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  maj_par uuid,
  constraint controle_lignes_source check (
    (source = 'etape' and etape_id is not null
      and libelle is null
      and modele_chemin is null)
    -- `libelle is not null` : sans lui, un
    -- libelle nul passerait (char_length(null)
    -- vaut null, et un check null est accepte).
    or (source = 'point' and etape_id is null
      and libelle is not null
      and char_length(libelle) between 1
        and 200))
);

create index if not exists
  idx_controle_lignes_bloc
  on public.controle_lignes
  (user_id, property_id, rubrique, ordre);

alter table public.controle_lignes
  enable row level security;
revoke all on public.controle_lignes
  from anon, authenticated;

-- Douze points ajoutes au plus par bloc, TENU EN
-- BASE (deux onglets ajouteraient chacun le 12e).
-- Les etapes ne comptent pas : le lot 1 les borne.
create or replace function
  public.controle_points_max()
returns trigger
language plpgsql
set search_path = public
as $$
declare n int;
begin
  if new.source <> 'point' then
    return new;
  end if;
  perform pg_advisory_xact_lock(
    hashtext('ctl|' || new.user_id::text
      || '|' || new.property_id
      || '|' || new.rubrique));
  select count(*) into n
    from public.controle_lignes
   where user_id = new.user_id
     and property_id = new.property_id
     and rubrique = new.rubrique
     and source = 'point';
  if n >= 12 then
    raise exception 'controle_points_max'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

revoke execute on function
  public.controle_points_max()
  from public, anon, authenticated;

drop trigger if exists controle_points_max
  on public.controle_lignes;
create trigger controle_points_max
  before insert on public.controle_lignes
  for each row execute function
  public.controle_points_max();

-- ── 3. Le tirage, une fois par menage et bloc ─
-- Fait par le serveur le jour du menage, au
-- premier passage ; il ne se rejoue pas. `jour`
-- est la date du menage : « tous les 2 jours »
-- se compte en dates. `valide_le` : le controle a
-- ete rendu, au « Fait ».
create table if not exists
  public.controle_tirages (
  menage_id uuid not null
    references public.menages (id)
    on delete cascade,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')),
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  jour date not null,
  demande boolean not null,
  frequence text not null,
  tire_le timestamptz not null default now(),
  valide_le timestamptz,
  primary key (menage_id, rubrique)
);

create index if not exists
  idx_controle_tirages_dernier
  on public.controle_tirages
  (user_id, property_id, rubrique, jour)
  where valide_le is not null;

alter table public.controle_tirages
  enable row level security;
revoke all on public.controle_tirages
  from anon, authenticated;

-- ── 4. Les reponses ──────────────────────────
-- Une ligne par ligne controlee d'un menage. Le
-- LIBELLE et la FORME sont COPIES au moment du
-- controle : reecrire l'etape ensuite ne change
-- pas l'historique. Une photo prise avant la
-- validation y vit deja (reponse vide) : elle se
-- reprend tant que le menage n'est pas valide.
create table if not exists
  public.controle_reponses (
  id uuid primary key
    default gen_random_uuid(),
  menage_id uuid not null
    references public.menages (id)
    on delete cascade,
  user_id uuid not null
    references auth.users (id)
    on delete cascade,
  property_id text not null,
  rubrique text not null
    check (rubrique in ('acces', 'deroule',
      'equipements', 'mise_en_place')),
  ligne_id uuid
    references public.controle_lignes (id)
    on delete set null,
  libelle text not null
    check (char_length(libelle) between 1
      and 500),
  forme text not null
    check (forme in ('case', 'photo')),
  reponse text
    check (reponse in ('fait', 'pas_fait')),
  pourquoi text
    check (char_length(pourquoi) <= 200),
  -- Bucket prive `menage-controles`. Efface
  -- apres 6 mois (D8) : `photo_efface_le` dit
  -- pourquoi elle manque.
  chemin text unique,
  photo_efface_le timestamptz,
  repondu_le timestamptz not null
    default now(),
  provider_id uuid,
  unique (menage_id, ligne_id)
);

create index if not exists
  idx_controle_reponses_menage
  on public.controle_reponses (menage_id);
create index if not exists
  idx_controle_reponses_purge
  on public.controle_reponses (repondu_le)
  where chemin is not null;

alter table public.controle_reponses
  enable row level security;
revoke all on public.controle_reponses
  from anon, authenticated;

-- ── 5. Le bucket des photos ──────────────────
-- PRIVE, et AUCUNE policy storage : seule la cle
-- service y ecrit (photos recues par les deux
-- endpoints, JPEG verifie, 2 Mo au plus) et y
-- lit (URL signees de courte duree).
insert into storage.buckets (
  id, name, public,
  file_size_limit, allowed_mime_types)
values (
  'menage-controles', 'menage-controles',
  false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types =
    excluded.allowed_mime_types;

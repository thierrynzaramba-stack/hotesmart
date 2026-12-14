-- migrations/2026-12-15-messages-pieces.sql
-- Les photos des messages (spec
-- spec-messages-photos.md §3). Writer unique :
-- lib/messages/pieces.js. Lignes < 60 caracteres :
-- cette migration se colle a la main dans
-- l'editeur. Rejouable.
--
-- UNE LIGNE PAR PIECE JOINTE d'un message du coeur.
-- `source_url` : l'adresse chez le partenaire
-- (Channex, seule source acceptee par le writer).
-- `chemin` : le fichier copie dans l'espace prive
-- `messages-photos`, pose quand statut = 'copiee'.
-- Un echec se reessaie au passage suivant du cron
-- messages ; apres 5 echecs, statut = 'echec'.
--
-- ⚠ FERMEE AU NAVIGATEUR, comme
-- messages_traductions : RLS activee, aucune
-- policy, aucun droit. Seule la cle de service la
-- lit (/api/messages) et l'ecrit (le writer).

create table if not exists public.messages_pieces (
  id uuid primary key
    default gen_random_uuid(),
  message_id uuid not null
    references public.messages (id)
    on delete cascade,
  user_id uuid not null,
  ordre integer not null default 0,
  source_url text not null,
  statut text not null default 'a_copier',
  chemin text,
  type_mime text,
  octets integer,
  echecs integer not null default 0,
  motif text,
  cree_le timestamptz not null default now(),
  copiee_le timestamptz,
  constraint msg_piece_unique
    unique (message_id, source_url),
  constraint msg_piece_statut check (
    statut in ('a_copier', 'copiee', 'echec')),
  constraint msg_piece_copiee check (
    (statut = 'copiee') = (
      chemin is not null
      and copiee_le is not null
      and type_mime is not null
      and octets is not null)),
  constraint msg_piece_source check (
    char_length(source_url) <= 2048),
  constraint msg_piece_echecs check (
    echecs >= 0),
  constraint msg_piece_ordre check (
    ordre >= 0)
);

-- La file de copie : les pieces a copier, les
-- plus recentes d'abord (lib/messages/pieces.js).
create index if not exists
  messages_pieces_a_copier_idx
  on public.messages_pieces (cree_le desc)
  where statut = 'a_copier';

alter table public.messages_pieces
  enable row level security;

revoke all on table public.messages_pieces
  from public, anon, authenticated;

comment on table public.messages_pieces is
  'Photos des messages, copiees dans l''espace '
  'prive messages-photos. Writer unique : '
  'lib/messages/pieces.js. Fermee au navigateur.';

-- L'espace prive des photos. AUCUNE policy de
-- storage : seule la cle de service y ecrit et y
-- lit. La page recoit des adresses signees d'une
-- heure (/api/messages). 10 Mo par fichier.
insert into storage.buckets (
  id, name, public,
  file_size_limit, allowed_mime_types)
values (
  'messages-photos', 'messages-photos', false,
  10485760,
  array['image/jpeg', 'image/png',
        'image/webp', 'image/heic',
        'image/heif'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types =
    excluded.allowed_mime_types;

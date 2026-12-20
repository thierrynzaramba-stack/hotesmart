-- migrations/2026-12-20-aide.sql
-- L'aide HôteSmart, lot 1 (spec
-- docs/specs/spec-aide-hotesmart.md §5).
-- Writer unique : lib/aide/ecriture.js. Lignes
-- < 60 caracteres : cette migration se colle a la
-- main dans l'editeur. Rejouable.
--
-- Trois tables : la conversation, ses messages,
-- et le ticket transmis au fondateur. La quatrieme
-- de la spec (aide_lectures, le journal des
-- lectures de donnees) vient avec le lot 2 : au
-- lot 1, l'aide ne lit AUCUNE donnee du compte.
--
-- ⚠ FERMEES AU NAVIGATEUR : RLS activee, aucune
-- policy, aucun droit. Seule la cle de service les
-- lit et les ecrit (/api/aide pour l'hote,
-- /api/admin-rur5dlryc0 pour le fondateur).
--
-- ⚠ `compte` = le compte sur lequel l'utilisateur
-- travaille (titulaire ou compte delegue) ;
-- `auteur` = la personne qui ecrit. Un membre et
-- son titulaire ne lisent JAMAIS les conversations
-- l'un de l'autre : la lecture se fait par auteur.

create table if not exists public.aide_conversations (
  id uuid primary key
    default gen_random_uuid(),
  compte uuid not null,
  auteur uuid not null,
  ecran text,
  appareil text,
  langue text,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  constraint aide_conv_appareil check (
    appareil is null
    or appareil in ('ordinateur', 'telephone')),
  constraint aide_conv_ecran check (
    ecran is null or char_length(ecran) <= 40),
  constraint aide_conv_langue check (
    langue is null or char_length(langue) <= 8)
);

-- La derniere conversation d'un auteur sur un
-- compte (la fenetre la reprend a l'ouverture).
create index if not exists
  aide_conversations_auteur_idx
  on public.aide_conversations
  (auteur, compte, maj_le desc);

create table if not exists public.aide_messages (
  id uuid primary key
    default gen_random_uuid(),
  conversation_id uuid not null
    references public.aide_conversations (id)
    on delete cascade,
  compte uuid not null,
  role text not null,
  texte text not null,
  ecran text,
  niveau smallint,
  etapes jsonb,
  classement jsonb,
  utile boolean,
  cout_usd numeric(12, 6),
  cree_le timestamptz not null default now(),
  constraint aide_msg_role check (
    role in ('hote', 'ia', 'fondateur')),
  constraint aide_msg_texte check (
    char_length(texte) between 1 and 8000),
  constraint aide_msg_niveau check (
    niveau is null or niveau between 1 and 3),
  constraint aide_msg_cout check (
    cout_usd is null or cout_usd >= 0),
  constraint aide_msg_utile check (
    utile is null or role = 'ia')
);

create index if not exists
  aide_messages_conversation_idx
  on public.aide_messages
  (conversation_id, cree_le);

-- Les plafonds de cout (D12, D13) : la somme du
-- jour par compte, et celle du mois pour tous.
create index if not exists
  aide_messages_cout_idx
  on public.aide_messages (cree_le, compte)
  where cout_usd is not null;

create table if not exists public.aide_tickets (
  id uuid primary key
    default gen_random_uuid(),
  numero bigint generated always as identity,
  conversation_id uuid not null
    references public.aide_conversations (id)
    on delete cascade,
  compte uuid not null,
  auteur uuid not null,
  type text not null,
  theme text not null,
  urgence text not null default 'normale',
  origine text not null,
  resume text not null,
  ecran text,
  appareil text,
  erreurs jsonb,
  etat text not null default 'a_traiter',
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  regle_le timestamptz,
  constraint aide_ticket_numero unique (numero),
  constraint aide_ticket_type check (
    type in ('depannage', 'evolution',
             'question')),
  constraint aide_ticket_urgence check (
    urgence in ('normale', 'urgente')),
  constraint aide_ticket_origine check (
    origine in ('ia', 'hote')),
  constraint aide_ticket_etat check (
    etat in ('a_traiter', 'repondu', 'regle')),
  constraint aide_ticket_regle check (
    (etat = 'regle') = (regle_le is not null)),
  constraint aide_ticket_resume check (
    char_length(resume) between 1 and 600),
  constraint aide_ticket_theme check (
    char_length(theme) <= 40)
);

-- UN ticket ouvert par conversation : une
-- seconde demande sur la meme conversation met le
-- ticket a jour au lieu d'en ouvrir un autre.
create unique index if not exists
  aide_tickets_ouvert_idx
  on public.aide_tickets (conversation_id)
  where etat <> 'regle';

-- La console : les tickets par etat, recents
-- d'abord.
create index if not exists
  aide_tickets_etat_idx
  on public.aide_tickets (etat, cree_le desc);

alter table public.aide_conversations
  enable row level security;
alter table public.aide_messages
  enable row level security;
alter table public.aide_tickets
  enable row level security;

revoke all on table public.aide_conversations
  from public, anon, authenticated;
revoke all on table public.aide_messages
  from public, anon, authenticated;
revoke all on table public.aide_tickets
  from public, anon, authenticated;

comment on table public.aide_conversations is
  'Aide HoteSmart : une conversation. Writer '
  'unique lib/aide/ecriture.js. Fermee au '
  'navigateur.';
comment on table public.aide_messages is
  'Aide HoteSmart : messages (hote, ia, '
  'fondateur) et cout de chaque reponse de '
  'l''IA. Writer unique lib/aide/ecriture.js.';
comment on table public.aide_tickets is
  'Aide HoteSmart : tickets transmis au '
  'fondateur. Writer unique '
  'lib/aide/ecriture.js. Lus par le fondateur '
  'seul.';

-- ── Les depenses (D12 : 1 EUR par compte et par
-- jour ; D13 : 150 EUR par mois, tous comptes).
-- Une somme en base : la lecture des lignes cote
-- serveur serait tronquee a 1000 sans erreur.
create or replace function
  public.aide_depenses(
    p_compte uuid,
    p_jour timestamptz,
    p_mois timestamptz)
returns table (
  jour_usd numeric, mois_usd numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select
    coalesce(sum(m.cout_usd) filter (
      where m.compte = p_compte
        and m.cree_le >= p_jour), 0),
    coalesce(sum(m.cout_usd) filter (
      where m.cree_le >= p_mois), 0)
  from aide_messages m
  where m.cout_usd is not null
    and m.cree_le >= least(p_jour, p_mois);
$$;

revoke execute on function
  public.aide_depenses(
    uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function
  public.aide_depenses(
    uuid, timestamptz, timestamptz)
  to service_role;

notify pgrst, 'reload schema';

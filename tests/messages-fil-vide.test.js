// tests/messages-fil-vide.test.js
//
// Spec docs/specs/spec-messages-reservation-directe.md — écrire au voyageur
// d'une réservation directe qui n'a pas encore de fil (décisions de Thierry
// des 7 et 8 décembre 2026 : la fiche du calendrier ET la liste de Messages).
//
// ⚠ LE DOUBLE DE LA BASE APPLIQUE VRAIMENT LES FILTRES de la lecture dédiée
// (compte, source, départ, curseur, périmètre) : un filtre oublié rendrait un
// autre ensemble, et le test le verrait. Il distingue aussi les trois lectures
// de `bookings_snapshot` par leurs colonnes, pour compter celles de chaque chemin.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')

const PROD = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '44444444-4444-4444-8444-444444444444'
const BIEN = '22222222-2222-4222-8222-222222222222'
const AUTRE_BIEN = '33333333-3333-4333-8333-333333333333'
const JOUR = 86400000
const jourParis = (dec = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' })
  .format(new Date(Date.now() + dec * JOUR))
const RECENT = new Date(Date.now() - JOUR).toISOString()
const MODULES = ['../api/messages', '../lib/require-permission', '../lib/permissions', '../lib/cron-shared',
  '../lib/cron-arrival-code', '../lib/biens-vivants', '../lib/messages/fil-vide']

// Une vente du moteur : source Offline, e-mail, confirmée, à venir.
const directe = (over = {}) => ({
  provider: 'channex', source: 'Offline', status: 'confirmed',
  firstName: 'Voyageuse', lastName: 'Recette', guestEmail: 'voyageuse@exemple.test',
  arrival: jourParis(10), departure: jourParis(11), ...over
})
const ligne = (booking_id, snapshot, over = {}) => ({
  id: 'id-' + booking_id, booking_id, property_id: BIEN, user_id: PROD,
  created_at: '2026-12-07T21:30:00.000Z', snapshot, ...over
})
const MSG = (booking_id) => ({ booking_id, property_id: BIEN, provider: 'channex', sender: 'guest',
  direction: 'inbound', body: 'Bonjour', sent_at: RECENT, kind: 'message' })

// ─── Le double ────────────────────────────────────────────────────────────────
// `membre` : un membre délégué du compte PROD, en lecture sur Messages, limité
// aux biens de `membre.perimetre`. `properties` : pour la lecture des biens
// archivés. `panneMessagesPour` : la lecture d'existence échoue pour le paquet
// qui contient cette réservation.
function preparer ({ messages = [], snaps = [], panneSnaps = false, membre = null, properties = [], panneMessagesPour = null } = {}) {
  const journal = []
  // Le filtre `.or(col.in.(a,b))` appliqué comme PostgREST le ferait.
  const passeOr = (r, expr) => {
    if (!expr) return true
    const m = expr.match(/^property_id\.in\.\(([^)]*)\)$/)
    if (!m) throw new Error('double : filtre de périmètre inattendu ' + expr)
    return m[1].split(',').map(v => v.trim()).includes(String(r.property_id))
  }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: membre ? MEMBRE : PROD } }, error: null }) },
    from (nom) {
      const q = { nom, select: '', eq: {}, in: {}, ilike: {}, gte: {}, gt: {}, not: [], or: null, limit: null }
      const val = (r, k) => {
        if (k.startsWith('snapshot->>')) return String((r.snapshot || {})[k.slice(11)] ?? '')
        return r[k]
      }
      const garde = r => Object.entries(q.eq).every(([k, v]) => String(val(r, k)) === String(v))
        && Object.entries(q.in).every(([k, v]) => v.map(String).includes(String(val(r, k))))
        && Object.entries(q.ilike).every(([k, v]) => String(val(r, k)).toLowerCase() === String(v).toLowerCase())
        && Object.entries(q.gte).every(([k, v]) => String(val(r, k)) >= String(v))
        && Object.entries(q.gt).every(([k, v]) => String(val(r, k)) > String(v))
        && q.not.every(k => (r[k] ?? null) !== null)
        && passeOr(r, q.or)
      const executer = () => {
        journal.push({ ...q })
        if (nom === 'profiles') {
          const l = { id: 'p1', account_user_id: PROD, member_user_id: MEMBRE, is_owner: false, active: true, accepted_at: '2026-09-01' }
          return { data: membre ? [l] : [], error: null }
        }
        if (nom === 'profile_permissions') {
          return { data: membre ? { profile_id: 'p1', property_scope: 'selected', property_ids: [], property_refs: membre.perimetre,
            messages: 'read', reservations: 'read', menages: 'none', prestataires: 'none', avis: 'none', reglages: 'none',
            facturation: 'none', equipe: 'none', self_availability: 'none', self_view_reviews: false } : null, error: null }
        }
        if (nom === 'properties') {
          return { data: properties.filter(p => Object.entries(q.in).every(([k, v]) => v.map(String).includes(String(p[k])))
            && q.not.every(k => (p[k] ?? null) !== null)), error: null }
        }
        if (nom === 'bookings_snapshot') {
          if (panneSnaps && q.select.includes('created_at')) return { data: null, error: { message: 'panne' } }
          let r = snaps.filter(garde).sort((a, b) => String(a.id).localeCompare(String(b.id)))
          if (q.limit != null) r = r.slice(0, q.limit)
          return { data: r, error: null }
        }
        if (nom === 'messages') {
          if (panneMessagesPour && (q.in.booking_id || []).includes(panneMessagesPour)) return { data: null, error: { message: 'panne' } }
          let r = messages.map(m => ({ user_id: PROD, ...m })).filter(garde)
          if (q.limit != null) r = r.slice(0, q.limit)
          return { data: r, error: null }
        }
        return { data: [], error: null }
      }
      const c = {
        select (s) { q.select = String(s || ''); return c },
        eq (k, v) { q.eq[k] = v; return c },
        in (k, v) { q.in[k] = v; return c },
        ilike (k, v) { q.ilike[k] = v; return c },
        gte (k, v) { if (nom !== 'messages') q.gte[k] = v; return c },
        gt (k, v) { q.gt[k] = v; return c },
        or (f) { q.or = f; return c },
        not (k, op, v) {
          if (op !== 'is' || v !== null) throw new Error('double : seul .not(…, "is", null) est simulé')
          q.not.push(k); return c
        },
        neq () { return c }, order () { return c },
        limit (n) { q.limit = n; return c },
        maybeSingle: async () => { const r = executer(); return { data: Array.isArray(r.data) ? (r.data[0] || null) : (r.data || null), error: r.error } },
        single: async () => { const r = executer(); return { data: Array.isArray(r.data) ? (r.data[0] || null) : (r.data || null), error: r.error } },
        then (ok, ko) { return Promise.resolve(executer()).then(ok, ko) }
      }
      return c
    }
  }
  const absShared = require.resolve(path.join(__dirname, '..', 'lib/cron-shared'))
  const mShared = new Module(absShared); mShared.exports = { supabase: client, anthropic: null }; mShared.loaded = true
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  require.cache[absShared] = mShared
  return { client, journal }
}
function reponse () { const r = { code: null, body: null }; r.status = c => { r.code = c; return r }; r.json = b => { r.body = b; return r }; r.setHeader = () => {}; return r }
const lire = (query = {}, compte = null) => ({ method: 'GET', query, body: null,
  headers: { authorization: 'Bearer j', ...(compte ? { 'x-compte': compte } : {}) } })
async function appeler (r) { const res = reponse(); await require('../api/messages')(r, res); return res }

// ─── 1. La règle, une condition à la fois ────────────────────────────────────
test('LE TEST QUI COMPTE : la règle du fil vide, condition par condition (spec §3)', () => {
  preparer()
  const { motifSansFilVide } = require('../lib/messages/fil-vide')
  const auj = jourParis(0)
  assert.equal(motifSansFilVide(directe(), auj), null, 'une vente du moteur à venir, avec e-mail')
  assert.equal(motifSansFilVide(directe({ arrival: jourParis(-2), departure: auj }), auj), null, 'en cours : départ aujourd\'hui')
  assert.equal(motifSansFilVide(directe({ guestEmail: undefined }), auj), 'pas_d_email')
  assert.equal(motifSansFilVide(directe({ guestEmail: '   ' }), auj), 'pas_d_email', 'une adresse vide n\'est pas une adresse')
  assert.equal(motifSansFilVide(directe({ source: 'Airbnb' }), auj), 'messagerie_ota', 'un fil OTA a sa messagerie')
  assert.equal(motifSansFilVide(directe({ source: '' }), auj), 'sans_canal', 'une directe Beds24 n\'a pas de canal')
  assert.equal(motifSansFilVide(directe({ status: 'cancelled' }), auj), 'annulee')
  assert.equal(motifSansFilVide(directe({ arrival: jourParis(-5), departure: jourParis(-1) }), auj), 'terminee')
  assert.equal(motifSansFilVide(directe({ departure: 'demain' }), auj), 'terminee', 'un départ illisible ne prouve rien')
  assert.equal(motifSansFilVide(null, auj), 'introuvable')
})

// ─── 2. La lecture dédiée : bornée, filtrée en SQL, paginée par curseur ──────
test('LE TEST QUI COMPTE : la lecture des candidats se pagine par curseur au-delà d\'une page (règle des 1000 lignes)', async () => {
  const { client, journal } = preparer({
    snaps: Array.from({ length: 503 }, (_, i) => ligne('BK-' + String(i).padStart(4, '0'), directe()))
  })
  const { lireCandidats, PAGE } = require('../lib/messages/fil-vide')
  assert.equal(PAGE, 500)
  const r = await lireCandidats(client, { userId: PROD, filtreOr: null, aujourdHui: jourParis(0) })
  assert.equal(r.erreur, null)
  assert.equal(r.lignes.length, 503, 'les trois dernières lignes sont perdues sans la seconde page')
  const lectures = journal.filter(q => q.nom === 'bookings_snapshot')
  assert.equal(lectures.length, 2)
  assert.equal(lectures[1].gt.id, 'id-BK-0499', 'la seconde page repart APRÈS la dernière ligne lue')
})

test('la lecture des candidats filtre en SQL : compte, source directe, départ à venir, bien présent, et périmètre', async () => {
  const { client } = preparer({
    snaps: [
      ligne('BK-OK', directe()),
      ligne('BK-HORS', directe(), { property_id: AUTRE_BIEN }),
      ligne('BK-SANS-BIEN', directe(), { property_id: null }),
      ligne('BK-OTA', directe({ source: 'Airbnb' })),
      ligne('BK-PASSE', directe({ departure: jourParis(-1) })),
      ligne('BK-AUTRE', directe(), { user_id: '99999999-9999-4999-8999-999999999999' })
    ]
  })
  const { lireCandidats } = require('../lib/messages/fil-vide')
  const r = await lireCandidats(client, { userId: PROD, filtreOr: `property_id.in.(${BIEN})`, aujourdHui: jourParis(0) })
  assert.deepEqual(r.lignes.map(l => l.booking_id), ['BK-OK'], 'le bien hors périmètre, ou sans bien, ne doit pas sortir')
  // Le TITULAIRE n'a pas de filtre de périmètre : c'est le filtre SQL du bien
  // qui écarte la ligne sans bien, pas le périmètre.
  const t = await lireCandidats(client, { userId: PROD, filtreOr: null, aujourdHui: jourParis(0) })
  assert.deepEqual(t.lignes.map(l => l.booking_id).sort(), ['BK-HORS', 'BK-OK'])
})

// ─── 3. Les messages : un fil qui en a n'est pas vide, et le doute ferme ─────
test('LE TEST QUI COMPTE : une réservation qui a DÉJÀ un message n\'est pas un fil vide — même hors de la fenêtre de la liste', async () => {
  const { client } = preparer({
    snaps: [ligne('BK-VIDE', directe()), ligne('BK-ANCIEN', directe())],
    messages: [{ ...MSG('BK-ANCIEN'), sent_at: '2025-01-01T10:00:00Z' }]
  })
  const { filsVides } = require('../lib/messages/fil-vide')
  const vides = await filsVides(client, {
    userId: PROD, filtreOr: null, aujourdHui: jourParis(0), dejaDansLaListe: new Set(),
    fabriquer: (l) => ({ bookId: String(l.booking_id), messages: [] })
  })
  assert.deepEqual(vides.map(v => v.bookId), ['BK-VIDE'])
  assert.equal(vides[0].filVide, true)
})

test('existence des messages INCERTAINE (borne atteinte) : aucun fil vide — on n\'affiche pas « aucun message » sur un fil qui en a', async () => {
  const { client } = preparer({
    snaps: [ligne('BK-1', directe()), ligne('BK-2', directe())],
    messages: Array.from({ length: 1000 }, () => MSG('BK-1'))
  })
  const { filsVides } = require('../lib/messages/fil-vide')
  const vides = await filsVides(client, {
    userId: PROD, filtreOr: null, aujourdHui: jourParis(0), dejaDansLaListe: new Set(),
    fabriquer: (l) => ({ bookId: String(l.booking_id), messages: [] })
  })
  assert.deepEqual(vides, [])
})

// ─── 4. La fiche du calendrier : peut-on écrire ? ────────────────────────────
test('LE TEST QUI COMPTE : la fiche apprend qu\'une vente du moteur sans message PEUT recevoir un message', async () => {
  preparer({ snaps: [ligne('BK-VIDE', directe())] })
  const res = await appeler(lire({ booking_id: 'BK-VIDE' }))
  assert.equal(res.code, 200)
  assert.equal(res.body.has_conversation, false)
  assert.equal(res.body.peut_ecrire, true)
  assert.equal(res.body.motif, undefined)
})

test('la fiche dit POURQUOI on ne peut pas écrire : pas d\'e-mail, séjour terminé, réservation inconnue', async () => {
  preparer({ snaps: [ligne('BK-SANS', directe({ guestEmail: undefined })), ligne('BK-FINI', directe({ departure: jourParis(-1) }))] })
  const a = await appeler(lire({ booking_id: 'BK-SANS' }))
  assert.deepEqual([a.body.peut_ecrire, a.body.motif], [false, 'pas_d_email'])
  const b = await appeler(lire({ booking_id: 'BK-FINI' }))
  assert.deepEqual([b.body.peut_ecrire, b.body.motif], [false, 'terminee'])
  const c = await appeler(lire({ booking_id: 'BK-INCONNUE' }))
  assert.deepEqual([c.body.peut_ecrire, c.body.motif], [false, 'introuvable'])
})

test('une conversation qui existe : peut_ecrire, et AUCUNE lecture de plus (budget §7)', async () => {
  const { journal } = preparer({ messages: [MSG('BK-FIL')], snaps: [ligne('BK-FIL', directe())] })
  const res = await appeler(lire({ booking_id: 'BK-FIL' }))
  assert.deepEqual([res.body.has_conversation, res.body.peut_ecrire], [true, true])
  assert.equal(journal.filter(q => q.nom === 'bookings_snapshot').length, 0)
})

// ─── 5. La liste de Messages ─────────────────────────────────────────────────
test('LE TEST QUI COMPTE : la liste montre le fil vide, sans message, à la date de sa vente', async () => {
  preparer({
    messages: [MSG('BK-DEJA')],
    snaps: [ligne('BK-VIDE', directe()), ligne('BK-DEJA', directe())]
  })
  const res = await appeler(lire({ limit: '10' }))
  assert.equal(res.code, 200)
  const vide = res.body.conversations.find(c => c.bookId === 'BK-VIDE')
  assert.ok(vide, 'le fil vide n\'est pas dans la liste')
  assert.equal(vide.filVide, true)
  assert.deepEqual(vide.messages, [])
  assert.equal(vide.lastTime, '2026-12-07T21:30:00.000Z', 'rangé à son entrée dans le cœur')
  assert.equal(vide.propertyId, BIEN, 'le bien Channex : l\'envoi passe par /api/channel-message')
  assert.equal(vide.guestName, 'Voyageuse Recette')
  assert.deepEqual([vide.platform, vide.ota], ['direct', 'Direct'], 'une vente directe s\'affiche « Direct », pas « Offline »')
  const deja = res.body.conversations.filter(c => c.bookId === 'BK-DEJA')
  assert.equal(deja.length, 1, 'une vente directe qui a déjà un fil n\'est pas doublée par un fil vide')
  assert.equal(deja[0].filVide, undefined)
})

test('le fil vide est TOUJOURS en première page, et les pages suivantes ne le redonnent pas', async () => {
  // Sept fils plus récents que la vente, pages de cinq : sans la règle, le fil
  // vide tomberait en page 2 — et c'est en page 2 qu'il ne doit pas revenir.
  const messages = Array.from({ length: 7 }, (_, i) => ({ ...MSG('BK-' + i), sent_at: new Date(Date.now() - i * 60000).toISOString() }))
  preparer({ messages, snaps: [ligne('BK-VIDE', directe(), { created_at: '2026-01-01T00:00:00.000Z' })] })
  const p1 = await appeler(lire({ limit: '5' }))
  assert.ok(p1.body.conversations.some(c => c.bookId === 'BK-VIDE'), 'le lien ?conv= de la fiche n\'ouvrirait rien')
  const p2 = await appeler(lire({ limit: '5', before: p1.body.next_before, before_id: p1.body.next_before_id }))
  assert.ok(!p2.body.conversations.some(c => c.bookId === 'BK-VIDE'))
  // Review 2, constat 4 : aucun fil ordinaire perdu ni rendu deux fois.
  const ordinaires = [...p1.body.conversations, ...p2.body.conversations].filter(c => !c.filVide).map(c => c.bookId)
  assert.deepEqual(ordinaires.sort(), Array.from({ length: 7 }, (_, i) => 'BK-' + i).sort())
})

test('une panne de la lecture dédiée ne casse pas la liste : on perd les fils vides, pas les fils', async () => {
  preparer({ messages: [MSG('BK-1')], snaps: [ligne('BK-VIDE', directe())], panneSnaps: true })
  const res = await appeler(lire({ limit: '10' }))
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.conversations.map(c => c.bookId), ['BK-1'])
})

// ─── 6. Les écrans ───────────────────────────────────────────────────────────
const sansCommentaires = s => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/^\s*\/\/.*$/, '')).join('\n')
const page = n => sansCommentaires(fs.readFileSync(path.join(__dirname, '..', n), 'utf8'))

test('LE TEST QUI COMPTE : la fiche du calendrier allume le bouton sur la décision du SERVEUR (peut_ecrire)', () => {
  const src = page('pages/calendrier.html')
  assert.ok(/rep\.has_conversation \|\| rep\.peut_ecrire/.test(src), 'le bouton reste éteint sur un fil vide')
  assert.ok(src.includes("'cal.thread_empty_email'") && src.includes("'cal.thread_no_email'"), 'la note dit pourquoi')
})

test('Messages : la mention du fil vide, l\'aide sans adresse, et pas de « Proposer une réponse »', () => {
  const src = page('pages/messages.html')
  assert.ok(src.includes('const filSansMessage = (c) => c.filVide === true && !c.messages.length'))
  assert.ok(src.includes("'messages.thread_empty'") && src.includes("t('messages.thread_empty_hint')"))
  assert.ok(/btnIA\.hidden = c\.filVide === true && !c\.messages\.length/.test(src), 'proposer une réponse à un fil sans message du voyageur')
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared/i18n', l + '.json'), 'utf8'))
    for (const k of ['cal.thread_empty_email', 'cal.thread_no_email', 'messages.thread_empty', 'messages.thread_empty_hint', 'messages.thread_empty_read']) {
      assert.ok(d[k], `${l} : ${k} manque`)
    }
    assert.ok(!/@/.test(d['messages.thread_empty_hint']), 'l\'aide ne montre pas d\'adresse')
  }
})

// ─── 7. Review 1 : ce qui manquait ───────────────────────────────────────────
test('LE TEST QUI COMPTE (review 1, constat 1) : un membre limité au bien A n\'apprend RIEN d\'une vente directe du bien B', async () => {
  preparer({
    membre: { perimetre: [BIEN] },
    snaps: [ligne('BK-A', directe({ guestPhone: '+33600000001' })), ligne('BK-B', directe(), { property_id: AUTRE_BIEN })]
  })
  const fiche = await appeler(lire({ booking_id: 'BK-B' }, PROD))
  assert.equal(fiche.code, 200)
  assert.deepEqual([fiche.body.peut_ecrire, fiche.body.motif], [false, 'introuvable'], 'la même réponse qu\'une réservation qui n\'existe pas')
  const liste = await appeler(lire({ limit: '10' }, PROD))
  assert.equal(liste.code, 200)
  assert.deepEqual(liste.body.conversations.map(c => c.bookId), ['BK-A'])
  assert.equal(liste.body.conversations[0].guestPhone, null, 'les coordonnées restent au titulaire (constat 3)')
})

test('review 2, constat 4 : la lecture des candidats part UNE fois, avant l\'existence des messages — et pas pour une page suivante', async () => {
  const { journal } = preparer({ snaps: [ligne('BK-VIDE', directe())], messages: [MSG('BK-1')] })
  await appeler(lire({ limit: '10' }))
  const candidats = journal.map((q, i) => ({ q, i })).filter(x => x.q.nom === 'bookings_snapshot' && x.q.select.includes('created_at'))
  assert.equal(candidats.length, 1, 'relue en série si l\'endpoint ne passe pas sa lecture parallèle')
  const existence = journal.findIndex(q => q.nom === 'messages' && q.in.booking_id)
  assert.ok(existence > candidats[0].i)
  journal.length = 0
  await appeler(lire({ limit: '10', before: '2026-12-01T00:00:00.000Z', before_id: 'x' }))
  assert.equal(journal.filter(q => q.nom === 'bookings_snapshot' && q.select.includes('created_at')).length, 0, 'constat 3')
})

test('le titulaire, lui, reçoit le téléphone du fil vide', async () => {
  preparer({ snaps: [ligne('BK-A', directe({ guestPhone: '+33600000001' }))] })
  const liste = await appeler(lire({ limit: '10' }))
  assert.equal(liste.body.conversations[0].guestPhone, '+33600000001')
})

test('un fil vide sur un bien ARCHIVÉ ne sort pas (décision du 6 novembre 2026)', async () => {
  preparer({
    snaps: [ligne('BK-VIF', directe()), ligne('BK-RANGE', directe(), { property_id: AUTRE_BIEN })],
    properties: [{ user_id: PROD, provider_property_id: AUTRE_BIEN, archive_le: '2026-11-03T10:00:00Z' }]
  })
  const res = await appeler(lire({ limit: '10' }))
  assert.deepEqual(res.body.conversations.map(c => c.bookId), ['BK-VIF'])
})

test('LE TEST QUI COMPTE (review 1, constat 2) : les fils vides ne font pas annoncer une page suivante vide', async () => {
  const messages = Array.from({ length: 4 }, (_, i) => ({ ...MSG('BK-' + i), sent_at: new Date(Date.now() - i * 60000).toISOString() }))
  const snaps = ['V1', 'V2', 'V3'].map(id => ligne('BK-' + id, directe(), { created_at: '2026-01-01T00:00:00.000Z' }))
  preparer({ messages, snaps })
  const p1 = await appeler(lire({ limit: '5' }))
  assert.equal(p1.body.has_more, false, 'quatre fils ordinaires tiennent dans une page de cinq')
  assert.equal(p1.body.conversations.length, 7)
})

test('l\'ordre des motifs : une vente annulée ou passée SANS adresse dit pourquoi elle est fermée, pas l\'adresse (constat 10)', () => {
  preparer()
  const { motifSansFilVide } = require('../lib/messages/fil-vide')
  const auj = jourParis(0)
  assert.equal(motifSansFilVide(directe({ guestEmail: undefined, status: 'cancelled' }), auj), 'annulee')
  assert.equal(motifSansFilVide(directe({ guestEmail: undefined, departure: jourParis(-3) }), auj), 'terminee')
  assert.equal(motifSansFilVide(directe({ guestEmail: undefined, source: 'Booking.com' }), auj), 'messagerie_ota')
})

test('sans bien rattaché, on n\'ouvre pas : l\'envoi serait refusé (constat 5)', async () => {
  preparer({ snaps: [ligne('BK-NUL', directe(), { property_id: null })] })
  const { motifSansFilVide } = require('../lib/messages/fil-vide')
  assert.equal(motifSansFilVide(directe(), jourParis(0), null), 'sans_bien')
  assert.equal(motifSansFilVide(directe(), jourParis(0), BIEN), null)
  const res = await appeler(lire({ booking_id: 'BK-NUL' }))
  assert.deepEqual([res.body.peut_ecrire, res.body.motif], [false, 'sans_bien'])
})

test('l\'existence des messages se lit par paquets de 100, et un paquet en panne ne retire que les siens (constat 9)', async () => {
  const snaps = Array.from({ length: 150 }, (_, i) => ligne('BK-' + String(i).padStart(4, '0'), directe()))
  const { client, journal } = preparer({ snaps, panneMessagesPour: 'BK-0000' })
  const { filsVides } = require('../lib/messages/fil-vide')
  const vides = await filsVides(client, {
    userId: PROD, filtreOr: null, aujourdHui: jourParis(0), dejaDansLaListe: new Set(),
    fabriquer: (l) => ({ bookId: String(l.booking_id), messages: [] })
  })
  assert.equal(vides.length, 50, 'le premier paquet est incertain et retiré, le second reste')
  const lectures = journal.filter(q => q.nom === 'messages')
  assert.equal(lectures.length, 2)
  assert.ok(lectures.every(q => q.in.booking_id.length <= 100))
})

test('ce qu\'on ouvre, c\'est ce qu\'on peut envoyer : tout fil vide part par l\'e-mail de l\'envoi', () => {
  preparer()
  const { motifSansFilVide } = require('../lib/messages/fil-vide')
  const { canalPour } = require('../lib/canal-voyageur')
  for (const s of [directe(), directe({ source: 'offline' }), directe({ departure: jourParis(0) })]) {
    assert.equal(motifSansFilVide(s, jourParis(0), BIEN), null)
    assert.equal(canalPour(s).canal, 'email')
  }
  // Et la page choisit /api/channel-message pour un bien Channex (référence UUID).
  const src = page('pages/messages.html')
  assert.ok(src.includes("const isChannex = String(c.propertyId || '').includes('-')"))
  assert.ok(src.includes("isChannex ? '/api/channel-message' : '/api/beds24'"))
})

test('les écrans : aucun compteur ne s\'allume sur un fil vide, et la promesse d\'envoi ne s\'affiche qu\'à qui peut écrire', () => {
  const src = page('pages/messages.html')
  // « non lu » exige un message entrant : un fil vide n'en a aucun.
  assert.ok(/const nonLue = \(c\) => \{\s*const dernierEntrant = \[\.\.\.c\.messages\]\.reverse\(\)\.find\(m => m\.direction === 'inbound'\)\s*if \(!dernierEntrant\) return false/.test(src))
  assert.ok(src.includes('if (filSansMessage(c) && peutEcrireMessages())'), 'constat 6')
  // Review 2, constats 1 et 2 : à un membre en lecture, des textes NEUTRES et vrais.
  assert.ok(page('pages/calendrier.html').includes("rep && rep.peut_ecrire ? (peutEcrire('messages') ? 'cal.thread_empty_email' : 'cal.no_thread')"))
  assert.ok(src.includes("t(peutEcrireMessages() ? 'messages.thread_empty' : 'messages.thread_empty_read')"))
})

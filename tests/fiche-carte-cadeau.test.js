// tests/fiche-carte-cadeau.test.js
// LA CARTE CADEAU SUR LA FICHE DE RÉSERVATION — dette 179 (deuxième partie du
// lot B2). Spec : docs/specs/spec-bons-cadeaux.md §17.6 — KB :
// docs/kb/bons-cadeaux.md §3.17.
//
// Trois étages, chacun exécuté pour de vrai :
//   1. la règle pure (lib/bons-cadeaux/fiche.js `etatDuRecredit`, et le module
//      commun shared/calendrier-resa.js `presentationCarteCadeau`) ;
//   2. `GET /api/calendar?booking=`, sur une base factice qui honore les
//      filtres : la carte arrive dans la réponse EXISTANTE ;
//   3. LA PAGE, par le banc qui exécute le vrai module de pages/calendrier.html
//      (tests/outils/banc-calendrier.js) : ordinateur ET téléphone.
//
// Dates : la règle pure reçoit tout (arrivée, jour de l'annulation) — dates
// FIGÉES. L'endpoint et la page lisent l'horloge — dates RELATIVES.

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'
process.env.CHANNEL_BASE_URL = process.env.CHANNEL_BASE_URL || 'https://exemple.invalid/api/v1'
process.env.CHANNEL_API_KEY = process.env.CHANNEL_API_KEY || 'k'

const FC = require('../lib/bons-cadeaux/fiche')
const B = require('./outils/banc-calendrier.js')
const moduleResa = () => import('data:text/javascript,' + encodeURIComponent(
  fs.readFileSync(path.join(__dirname, '..', 'shared', 'calendrier-resa.js'), 'utf8')))

const A = '11111111-1111-4111-8111-111111111111'        // titulaire
const AUTRE = '22222222-2222-4222-8222-222222222222'    // un autre compte
const M_LECTURE = '33333333-3333-4333-8333-333333333333' // membre : réservations en lecture
const M_ICI = '44444444-4444-4444-8444-444444444444'     // membre : réservations en lecture, La bulle seulement
const M_AILLEURS = '55555555-5555-4555-8555-555555555555' // membre : réservations en lecture, Cœur de vie 23 seulement
const BIEN = 'aaaaaaaa-0000-4000-8000-000000000001'
const BIEN_2 = 'aaaaaaaa-0000-4000-8000-000000000002'
const BIEN_AUTRE = 'bbbbbbbb-0000-4000-8000-000000000001'
const T1 = 'cccccccc-0000-4000-8000-000000000001'
const CARTE = 'dddddddd-0000-4000-8000-000000000001'

const dans = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const ilYa = (min) => new Date(Date.now() - min * 60000).toISOString()

// ═══════════════════════════════════════════════════════════════════════════
// 1. LA RÈGLE PURE
// ═══════════════════════════════════════════════════════════════════════════

const TENTATIVE = { id: T1, arrival: '2027-03-20', cancellation_policy: 'j7' }
const EV = (created_at, processed_at = '2027-01-01T10:05:00Z') => ({ type: 'cancelled', created_at, processed_at })

test('LE TEST QUI COMPTE : un recrédit écrit se DIT, avec son montant et son instant — même si la réservation a été rétablie', () => {
  const mvt = { amount_cents: 5000, created_at: '2027-01-01T10:05:00Z' }
  assert.deepEqual(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: mvt, evenements: [], annulee: true }),
    { etat: 'recreditee', montant_cents: 5000, le: '2027-01-01T10:05:00Z' })
  // Rétablie après le recrédit : l'argent est revenu sur la carte, on le dit.
  assert.equal(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: mvt, evenements: null, annulee: false }).etat, 'recreditee')
  // Un mouvement négatif par erreur de signe ne s'affiche jamais « −50 € ».
  assert.equal(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: { amount_cents: -5000 }, annulee: true }).montant_cents, 5000)
})

test('une réservation confirmée, sans recrédit : rien à dire', () => {
  assert.equal(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: null, annulee: false }), null)
})

test('annulée : en cours tant que le dispatcher n\'a pas traité l\'annulation', () => {
  assert.deepEqual(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: [EV('2027-01-01T10:00:00Z', null)], annulee: true }),
    { etat: 'en_cours' })
})

test('LE TEST QUI COMPTE : annulée hors délai et traitée — « hors délai », par la règle du dispatcher (politique figée, jour à Paris)', () => {
  // j7, arrivée le 20 mars : gratuit jusqu'au 13 mars COMPRIS.
  assert.deepEqual(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: [EV('2027-03-14T09:00:00Z')], annulee: true }),
    { etat: 'hors_delai' })
  // ⚠ Le jour est celui de PARIS : 13 mars 23 h 30 UTC = 14 mars à Paris.
  assert.equal(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: [EV('2027-03-13T23:30:00Z')], annulee: true }).etat, 'hors_delai')
  // Non remboursable : toujours hors délai.
  assert.equal(FC.etatDuRecredit({ tentative: { ...TENTATIVE, cancellation_policy: 'non_remboursable' }, recredit: null,
    evenements: [EV('2026-12-01T09:00:00Z')], annulee: true }).etat, 'hors_delai')
})

test('LE TEST QUI COMPTE : annulée DANS le délai, traitée, et pas de recrédit — « à vérifier », jamais « hors délai »', () => {
  // 13 mars 22 h 30 UTC = 13 mars 23 h 30 à Paris : encore dans le délai.
  assert.deepEqual(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: [EV('2027-03-13T22:30:00Z')], annulee: true }),
    { etat: 'a_verifier' })
  // Aucune trace de l'annulation dans le journal du cœur : on ne devine pas.
  assert.deepEqual(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: [], annulee: true }), { etat: 'a_verifier' })
  // Deux annulations (annulée, rétablie, annulée) : une seule dans le délai suffit.
  assert.equal(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null,
    evenements: [EV('2027-03-15T09:00:00Z'), EV('2027-03-01T09:00:00Z')], annulee: true }).etat, 'a_verifier')
})

test('une lecture du journal en panne : « indisponible », jamais « hors délai » ni « à vérifier »', () => {
  assert.deepEqual(FC.etatDuRecredit({ tentative: TENTATIVE, recredit: null, evenements: null, annulee: true }), { etat: 'indisponible' })
})

test('module commun : des CLÉS et des valeurs brutes, une ligne par part, la fin du code seulement si le serveur l\'a donnée', async () => {
  const M = await moduleResa()
  assert.deepEqual(M.presentationCarteCadeau(null), [])
  assert.deepEqual(M.presentationCarteCadeau(undefined), [])
  assert.deepEqual(M.presentationCarteCadeau({ indisponible: true }), [{ libelle: 'cal.gc_libelle', texte: 'cal.gc_indisponible' }])
  const l = M.presentationCarteCadeau({ carte_cents: 5000, banque_cents: 5900, devise: 'EUR', code_fin: 'AB12', recredit: null })
  assert.deepEqual(l, [
    { libelle: 'cal.gc_paye_carte', centimes: 5000, codeFin: 'AB12', codeIndisponible: false },
    { libelle: 'cal.gc_paye_banque', centimes: 5900 }
  ])
  assert.equal(M.presentationCarteCadeau({ carte_cents: 5000, banque_cents: 0 })[0].codeFin, null, 'sans fin de code (membre), rien')
  assert.equal(M.presentationCarteCadeau({ carte_cents: 5000, banque_cents: 0 })[0].codeIndisponible, false)
  assert.equal(M.presentationCarteCadeau({ carte_cents: 5000, banque_cents: 0, code_indisponible: true })[0].codeIndisponible, true,
    'au titulaire, une fin de code illisible se DIT')
  for (const [etat, cle] of [['en_cours', 'cal.gc_en_cours'], ['hors_delai', 'cal.gc_hors_delai'], ['a_verifier', 'cal.gc_a_verifier'],
    ['indisponible', 'cal.gc_indisponible'], ['inconnu', 'cal.gc_indisponible']]) {
    const x = M.presentationCarteCadeau({ carte_cents: 1, banque_cents: 1, recredit: { etat } })[2]
    assert.deepEqual(x, { libelle: 'cal.gc_libelle', texte: cle, centimes: null, jour: null }, etat)
  }
  const r = M.presentationCarteCadeau({ carte_cents: 5000, banque_cents: 0, recredit: { etat: 'recreditee', montant_cents: 5000, le: '2026-12-09T13:25:00Z' } })[2]
  assert.equal(r.texte, 'cal.gc_recreditee')
  assert.equal(r.centimes, 5000)
  assert.match(r.jour, /^2026-12-(09|10)$/, 'le jour LOCAL de l\'instant')
  // Sans instant lisible : une autre phrase, jamais « le » suivi de rien.
  for (const le of [null, 'pas une date']) {
    const x = M.presentationCarteCadeau({ carte_cents: 5000, banque_cents: 0, recredit: { etat: 'recreditee', montant_cents: 5000, le } })[2]
    assert.deepEqual(x, { libelle: 'cal.gc_libelle', texte: 'cal.gc_recreditee_sans_date', centimes: 5000, jour: null }, String(le))
  }
  // Au centime : un montant d'argent n'est pas arrondi à l'euro comme un prix.
  assert.equal(M.centimesIntl(5950, 'EUR', 'fr').replace(/[  ]/g, ' '), '59,50 €')
  assert.equal(M.centimesIntl(null, 'EUR', 'fr'), '')
})

test('les onze textes existent dans les trois langues', () => {
  const cles = ['cal.gc_a_verifier', 'cal.gc_code', 'cal.gc_code_indisponible', 'cal.gc_en_cours', 'cal.gc_hors_delai', 'cal.gc_indisponible',
    'cal.gc_libelle', 'cal.gc_paye_banque', 'cal.gc_paye_carte', 'cal.gc_recreditee', 'cal.gc_recreditee_sans_date']
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'i18n', l + '.json'), 'utf8'))
    for (const c of cles) assert.ok(d[c], `${l} : ${c}`)
    assert.match(d['cal.gc_code'], /\{fin\}/)
    assert.match(d['cal.gc_recreditee'], /\{montant\}.*\{date\}|\{date\}.*\{montant\}/)
  }
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. L'ENDPOINT, SUR UNE BASE FACTICE QUI HONORE LES FILTRES
// ═══════════════════════════════════════════════════════════════════════════

function decouper (cols) {
  const out = []; let prof = 0; let cour = ''
  for (const ch of String(cols || '*')) {
    if (ch === '(') prof++
    if (ch === ')') prof--
    if (ch === ',' && !prof) { out.push(cour.trim()); cour = ''; continue }
    cour += ch
  }
  if (cour.trim()) out.push(cour.trim())
  return out
}

function baseFactice (tables, { panne = {}, retard = {} } = {}) {
  const etat = { tables: {}, requetes: [], evenements: [] }
  for (const [t, l] of Object.entries(tables)) etat.tables[t] = l.map(x => ({ ...x }))
  const lignesDe = (t) => (etat.tables[t] = etat.tables[t] || [])
  function from (table) {
    const q = { table, f: [], dans: [], sup: [], ou: null, cols: '*', unique: null, opts: [] }
    etat.requetes.push(q)
    const correspond = (r) => q.f.every(([c, v]) => String(r[c] ?? null) === String(v)) &&
      q.dans.every(([c, l]) => l.map(String).includes(String(r[c]))) &&
      q.sup.every(([c, v]) => Number(r[c]) > Number(v)) &&
      (!q.ou || q.ou.some(([c, v]) => String(r[c]) === String(v)))
    function projeter (r) {
      const out = {}
      for (const c of decouper(q.cols)) {
        if (c === '*') { Object.assign(out, r); continue }
        const emb = /^([a-z_]+)\((.*)\)$/.exec(c)
        if (emb) {
          assert.equal(emb[1], 'factures_voyageur_jetons', 'embarquement inattendu')
          out[emb[1]] = lignesDe(emb[1]).filter(x => x.demande_id === r.id)
          continue
        }
        out[c] = r[c] ?? null
      }
      return out
    }
    async function executer () {
      etat.evenements.push('debut:' + table)
      if (retard[table]) await new Promise(ok => setTimeout(ok, retard[table]))
      const resultat = (() => {
        if (panne[table]) return { data: null, error: { message: 'panne ' + table } }
        let res = lignesDe(table).filter(correspond)
        const ordre = q.opts.find(o => o.type === 'order' && !o.ref)
        if (ordre) res = res.slice().sort((a, b) => (ordre.asc ? 1 : -1) * String(a[ordre.col]).localeCompare(String(b[ordre.col])))
        const borne = q.opts.find(o => o.type === 'limit' && !o.ref)
        if (borne) res = res.slice(0, borne.n)
        res = res.map(projeter)
        if (q.unique === 'maybe') return res.length > 1 ? { data: null, error: { message: 'plusieurs' } } : { data: res[0] || null, error: null }
        if (q.unique === 'single') return res.length === 1 ? { data: res[0], error: null } : { data: null, error: { message: 'pas une' } }
        return { data: res, error: null }
      })()
      etat.evenements.push('fin:' + table)
      return resultat
    }
    const ch = {
      select (c) { q.cols = c || '*'; return ch },
      eq (c, v) { q.f.push([c, v]); return ch },
      in (c, l) { q.dans.push([c, l]); return ch },
      gt (c, v) { q.sup.push([c, v]); return ch },
      is (c, v) { q.f.push([c, v === null ? 'null' : v]); return ch },
      not () { return ch },
      or (e) { q.ou = e.split(',').map(p => { const [c, , ...v] = p.split('.'); return [c, v.join('.')] }); return ch },
      order (col, o = {}) { q.opts.push({ type: 'order', col, asc: o.ascending !== false, ref: o.referencedTable || null }); return ch },
      limit (nb, o = {}) { q.opts.push({ type: 'limit', n: nb, ref: o.referencedTable || null }); return ch },
      gte () { return ch }, lte () { return ch }, neq () { return ch }, range () { return ch },
      maybeSingle () { q.unique = 'maybe'; return ch },
      single () { q.unique = 'single'; return ch },
      then (ok, ko) { return executer().then(ok, ko) }
    }
    return ch
  }
  return { db: { from, rpc: async () => { throw new Error('aucune rpc attendue') } }, etat }
}

const PERM = (id, membre, perms) => ({
  profil: { id, account_user_id: A, member_user_id: membre, active: true, accepted_at: '2026-10-01T00:00:00Z' },
  permissions: { profile_id: id, property_scope: 'all', property_ids: [], property_refs: [], reservations: 'none', messages: 'none',
    menages: 'none', prestataires: 'none', avis: 'none', reglages: 'none', facturation: 'none', equipe: 'none', ...perms }
})
const MEMBRES = [
  PERM('p-lec', M_LECTURE, { reservations: 'read', messages: 'read' }),
  PERM('p-ici', M_ICI, { reservations: 'read', property_scope: 'list', property_ids: [BIEN], property_refs: ['P1'] }),
  PERM('p-ailleurs', M_AILLEURS, { reservations: 'read', property_scope: 'list', property_ids: [BIEN_2], property_refs: ['P2'] })
]

const SNAP = (extra = {}) => ({ provider: 'channex', status: 'confirmed', firstName: 'Léa', arrival: dans(30), departure: dans(32),
  source: 'Offline', amount: 109, currency: 'EUR', ...extra })
const RAW_MOTEUR = { meta: { source: 'hotesmart-engine' } }

function PARC ({ tentatives, mouvements = [], evenements = [], snapshots } = {}) {
  return {
    properties: [
      { id: BIEN, user_id: A, name: 'La bulle', provider: 'channex', provider_property_id: 'P1', migration_target_property_id: null, archive_le: null },
      { id: BIEN_2, user_id: A, name: 'Cœur de vie 23', provider: 'channex', provider_property_id: 'P2', migration_target_property_id: null, archive_le: null },
      { id: BIEN_AUTRE, user_id: AUTRE, name: 'Chez un autre', provider: 'channex', provider_property_id: 'PB', migration_target_property_id: null, archive_le: null }
    ],
    bookings_snapshot: snapshots || [
      { user_id: A, booking_id: 'R1', property_id: 'P1', snapshot: SNAP(), raw: RAW_MOTEUR },
      { user_id: A, booking_id: 'R_AIRBNB', property_id: 'P1', snapshot: SNAP({ source: 'Airbnb' }), raw: {} },
      { user_id: A, booking_id: 'R_SANS', property_id: 'P1', snapshot: SNAP(), raw: RAW_MOTEUR },
      // Une réservation directe SAISIE À LA MAIN (pas de marque du moteur) ;
      // une directe dont le payload n'est pas au cœur.
      { user_id: A, booking_id: 'R_MANUELLE', property_id: 'P1', snapshot: SNAP(), raw: { meta: {} } },
      { user_id: A, booking_id: 'R_SANS_RAW', property_id: 'P1', snapshot: SNAP(), raw: null }
    ],
    booking_attempts: tentatives || [
      { id: T1, user_id: A, property_id: BIEN, provider_booking_id: 'R1', arrival: dans(30), amount_cents: 10900,
        gift_card_id: CARTE, gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7' },
      // Une vente SANS carte : jamais lue par la fiche.
      { id: 'cccccccc-0000-4000-8000-000000000002', user_id: A, property_id: BIEN, provider_booking_id: 'R_SANS', arrival: dans(30),
        amount_cents: 10900, gift_card_id: null, gift_card_cents: 0, currency: 'EUR', cancellation_policy: 'j7' }
    ],
    gift_cards: [
      { id: CARTE, user_id: A, code_fin: 'AB12' },
      { id: 'dddddddd-0000-4000-8000-000000000002', user_id: AUTRE, code_fin: 'ZZ99' }
    ],
    gift_card_movements: mouvements,
    booking_change_events: evenements,
    factures_voyageur: [],
    factures_voyageur_jetons: [],
    profiles: MEMBRES.map(m => m.profil),
    profile_permissions: MEMBRES.map(m => m.permissions),
    api_keys: []
  }
}

const JETONS = { 'jeton-a': A, 'jeton-autre': AUTRE, 'jeton-lecture': M_LECTURE, 'jeton-ici': M_ICI, 'jeton-ailleurs': M_AILLEURS }
const RECHARGES = ['../api/calendar', '../lib/require-permission', '../lib/permissions', '../lib/factures-voyageur',
  '../lib/calendrier-writer', '../lib/bons-cadeaux/fiche']

function monter ({ tables = PARC(), panne = {}, retard = {} } = {}) {
  const { db, etat } = baseFactice(tables, { panne, retard })
  const client = {
    auth: { getUser: async (j) => (JETONS[j] ? { data: { user: { id: JETONS[j] } }, error: null } : { data: null, error: { message: 'invalide' } }) },
    from: (t) => db.from(t),
    rpc: (nm, a) => db.rpc(nm, a)
  }
  const factices = {
    'node_modules/@supabase/supabase-js': { createClient: () => client },
    'lib/cron-shared': { supabase: client }
  }
  const avant = {}
  for (const [rel, exp] of Object.entries(factices)) {
    const abs = require.resolve(path.join(__dirname, '..', rel))
    avant[abs] = require.cache[abs]
    const m = new Module(abs); m.exports = exp; m.loaded = true
    require.cache[abs] = m
  }
  for (const m of RECHARGES) delete require.cache[require.resolve(m)]
  const handler = require('../api/calendar')
  const fini = () => {
    for (const [abs, m] of Object.entries(avant)) { if (m) require.cache[abs] = m; else delete require.cache[abs] }
    for (const m of RECHARGES) delete require.cache[require.resolve(m)]
  }
  async function appeler ({ jeton = 'jeton-a', booking = 'R1', biens = BIEN } = {}) {
    const r = { code: null, corps: null, entetes: {} }
    r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v; return r }
    r.status = (c) => { r.code = c; return r }
    r.json = (b) => { r.corps = b; return r }
    const query = { property_ids: biens, start: dans(0), end: dans(40), booking }
    await handler({ method: 'GET', headers: { authorization: `Bearer ${jeton}` }, query, body: {} }, r)
    return r
  }
  return { appeler, etat, fini }
}
const lectures = (etat, table) => etat.requetes.filter(q => q.table === table)
const nbRequetes = (r) => Number(/^db;desc="(\d+) req/.exec(r.entetes['server-timing'] || '')[1])
const appelSeul = async (o = {}, m = {}) => {
  const x = monter(m)
  try { return { r: await x.appeler(o), etat: x.etat } } finally { x.fini() }
}

// La tentative lue POUR LA CARTE (filtre `gift_card_cents > 0`) ; la lecture de
// la PROVENANCE (lot du 27 decembre 2026) est l'autre, et elle ne lit qu'une
// colonne, bornee au compte, a la reservation et aux biens.
const lecturesCarte = (etat) => lectures(etat, 'booking_attempts').filter(q => (q.sup || []).length)
function verifierLectureProvenance (etat, resa) {
  const autres = lectures(etat, 'booking_attempts').filter(q => !(q.sup || []).length)
  assert.equal(autres.length, 1, 'une seule lecture de provenance')
  const [p] = autres
  assert.equal(p.cols, 'provenance')
  assert.deepEqual(p.f.find(([c]) => c === 'user_id'), ['user_id', A])
  assert.deepEqual(p.f.find(([c]) => c === 'provider_booking_id'), ['provider_booking_id', resa])
  assert.deepEqual(p.dans, [['property_id', [BIEN]]])
}

test('LE TEST QUI COMPTE : la fiche du TITULAIRE reçoit les deux parts et la fin du code, DANS la réponse existante', async () => {
  const { r, etat } = await appelSeul()
  assert.equal(r.code, 200, JSON.stringify(r.corps))
  assert.deepEqual(r.corps.carteCadeau, { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', recredit: null, code_fin: 'AB12' })
  // La tentative : bornée au compte, à la réservation, aux biens de la garde,
  // et seulement si elle porte une carte (l'index partiel du lot B2).
  // Deux lectures de la tentative, EN PARALLELE : la carte (index partiel) et,
  // depuis le 27 decembre 2026, la provenance (colonne seule, memes bornes).
  const [q] = lecturesCarte(etat)
  assert.equal(lecturesCarte(etat).length, 1)
  verifierLectureProvenance(etat, 'R1')
  assert.deepEqual(q.f.find(([c]) => c === 'user_id'), ['user_id', A])
  assert.deepEqual(q.f.find(([c]) => c === 'provider_booking_id'), ['provider_booking_id', 'R1'])
  assert.deepEqual(q.sup, [['gift_card_cents', 0]])
  assert.deepEqual(q.dans, [['property_id', [BIEN]]])
  assert.ok(!/guest_|payment_intent|email/.test(q.cols), 'aucune donnée du voyageur ni du paiement n\'est lue')
  // La carte : bornée au compte ; seule la FIN du code est lue.
  const [c] = lectures(etat, 'gift_cards')
  assert.equal(c.cols, 'code_fin')
  assert.deepEqual(c.f, [['user_id', A], ['id', CARTE]])
  // Le recrédit : borné au compte et à la tentative.
  const [m] = lectures(etat, 'gift_card_movements')
  assert.deepEqual(m.f, [['user_id', A], ['booking_attempt_id', T1], ['kind', 'recredit']])
  // Confirmée : le journal des annulations n'est pas lu.
  assert.equal(lectures(etat, 'booking_change_events').length, 0)
})

test('LE TEST QUI COMPTE : une fiche Airbnb ne paie qu\'UNE requête de plus, et rien d\'autre n\'est lu', async () => {
  const { r, etat } = await appelSeul({ booking: 'R_AIRBNB' })
  assert.equal(r.code, 200)
  assert.equal(r.corps.carteCadeau, null)
  assert.equal(lecturesCarte(etat).length, 1)
  verifierLectureProvenance(etat, 'R_AIRBNB')
  for (const t of ['gift_cards', 'gift_card_movements', 'booking_change_events']) assert.equal(lectures(etat, t).length, 0, t)
  // Le compte de requêtes porté par Server-Timing : la carte en ajoute 2 au
  // titulaire (fin du code, recrédit), 3 après une annulation.
  const carte = await appelSeul()
  assert.equal(nbRequetes(carte.r), nbRequetes(r) + 2)
})

test('une vente directe SANS carte : rien (la tentative sans carte n\'est même pas lue)', async () => {
  const { r, etat } = await appelSeul({ booking: 'R_SANS' })
  assert.equal(r.code, 200)
  assert.equal(r.corps.carteCadeau, null)
  assert.equal(lectures(etat, 'gift_cards').length, 0)
})

test('LE TEST QUI COMPTE : la lecture de la tentative part EN PARALLÈLE de celle de la réservation', async () => {
  // Les deux lectures prennent 40 ms. En parallèle, chacune COMMENCE avant
  // que l'autre FINISSE ; l'une après l'autre (un `await` de trop), non —
  // quel que soit leur ordre (review de la dette 179, constat 1).
  const { etat } = await appelSeul({}, { retard: { bookings_snapshot: 40, booking_attempts: 40 } })
  const ev = etat.evenements
  const i = (x) => ev.indexOf(x)
  assert.ok(i('debut:booking_attempts') >= 0 && i('debut:booking_attempts') < i('fin:bookings_snapshot'), ev.join(' '))
  assert.ok(i('debut:bookings_snapshot') >= 0 && i('debut:bookings_snapshot') < i('fin:booking_attempts'), ev.join(' '))
})

test('un membre en LECTURE : les montants et l\'état, jamais la fin du code — et la carte n\'est même pas lue', async () => {
  const { r, etat } = await appelSeul({ jeton: 'jeton-lecture' })
  assert.equal(r.code, 200, JSON.stringify(r.corps))
  assert.deepEqual(r.corps.carteCadeau, { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', recredit: null })
  assert.ok(!JSON.stringify(r.corps).includes('AB12'))
  assert.equal(lectures(etat, 'gift_cards').length, 0)
})

test('un membre limité à UN bien : la carte de son bien, sans le code ; la fiche d\'un autre bien est refusée AVANT toute lecture', async () => {
  const ici = await appelSeul({ jeton: 'jeton-ici' })
  assert.equal(ici.r.code, 200, JSON.stringify(ici.r.corps))
  assert.deepEqual(ici.r.corps.carteCadeau, { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', recredit: null })
  assert.equal(lectures(ici.etat, 'gift_cards').length, 0)
  const ailleurs = await appelSeul({ jeton: 'jeton-ailleurs' })
  assert.equal(ailleurs.r.code, 403)
  assert.equal(ailleurs.r.corps.carteCadeau, undefined)
  for (const t of ['booking_attempts', 'gift_cards', 'gift_card_movements', 'booking_change_events']) {
    assert.equal(lectures(ailleurs.etat, t).length, 0, t)
  }
  // Un autre compte, sur ce bien : refusé aussi.
  const autre = await appelSeul({ jeton: 'jeton-autre' })
  assert.equal(autre.r.code, 403)
  assert.equal(lectures(autre.etat, 'booking_attempts').length, 0)
})

test('une tentative d\'un AUTRE bien du compte, ou d\'un autre compte : pas affichée sur cette fiche', async () => {
  // Même référence, autre bien : la tentative est lue (bien dans la garde) mais écartée.
  const autreBien = await appelSeul({ biens: `${BIEN},${BIEN_2}` }, { tables: PARC({ tentatives: [
    { id: T1, user_id: A, property_id: BIEN_2, provider_booking_id: 'R1', arrival: dans(30), amount_cents: 10900,
      gift_card_id: CARTE, gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7' }] }) })
  assert.equal(autreBien.r.code, 200)
  assert.equal(autreBien.r.corps.carteCadeau, null)
  // Même référence, autre compte : le filtre `user_id` la laisse dehors.
  const autreCompte = await appelSeul({}, { tables: PARC({ tentatives: [
    { id: T1, user_id: AUTRE, property_id: BIEN, provider_booking_id: 'R1', arrival: dans(30), amount_cents: 10900,
      gift_card_id: CARTE, gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7' }] }) })
  assert.equal(autreCompte.r.corps.carteCadeau, null)
})

test('deux tentatives pour la même réservation : « indisponible », on ne choisit pas', async () => {
  const t = { user_id: A, property_id: BIEN, provider_booking_id: 'R1', arrival: dans(30), amount_cents: 10900,
    gift_card_id: CARTE, gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7' }
  const { r } = await appelSeul({}, { tables: PARC({ tentatives: [{ ...t, id: T1 }, { ...t, id: 'cccccccc-0000-4000-8000-000000000009' }] }) })
  assert.deepEqual(r.corps.carteCadeau, { indisponible: true })
})

const ANNULEE = (extra = {}) => [
  { user_id: A, booking_id: 'R1', property_id: 'P1', snapshot: SNAP({ status: 'cancelled', ...extra }), raw: RAW_MOTEUR }
]

test('LE TEST QUI COMPTE : annulée et recréditée — le montant et l\'instant du recrédit, lus dans le journal de la carte', async () => {
  const { r, etat } = await appelSeul({}, { tables: PARC({ snapshots: ANNULEE(),
    mouvements: [
      { gift_card_id: CARTE, user_id: A, kind: 'recredit', amount_cents: 5000, booking_attempt_id: T1, created_at: ilYa(3) },
      // Le recrédit d'une AUTRE tentative ne compte pas.
      { gift_card_id: CARTE, user_id: A, kind: 'recredit', amount_cents: 999, booking_attempt_id: 'autre', created_at: ilYa(9) }
    ],
    evenements: [{ user_id: A, booking_id: 'R1', property_id: 'P1', type: 'cancelled', created_at: ilYa(5), processed_at: ilYa(3) }] }) })
  assert.equal(r.code, 200)
  assert.equal(r.corps.carteCadeau.recredit.etat, 'recreditee')
  assert.equal(r.corps.carteCadeau.recredit.montant_cents, 5000)
  assert.ok(Math.abs(Date.parse(r.corps.carteCadeau.recredit.le) - (Date.now() - 3 * 60000)) < 5000)
  // Annulée : le journal des annulations est lu, borné au compte et à la réservation.
  const [e] = lectures(etat, 'booking_change_events')
  assert.deepEqual(e.f, [['user_id', A], ['booking_id', 'R1'], ['property_id', 'P1'], ['type', 'cancelled']])
  const airbnb = await appelSeul({ booking: 'R_AIRBNB' })
  assert.equal(nbRequetes(r), nbRequetes(airbnb.r) + 3)
})

test('annulée, le dispatcher ne l\'a pas encore traitée : « en cours »', async () => {
  const { r } = await appelSeul({}, { tables: PARC({ snapshots: ANNULEE(),
    evenements: [{ user_id: A, booking_id: 'R1', property_id: 'P1', type: 'cancelled', created_at: ilYa(2), processed_at: null }] }) })
  assert.deepEqual(r.corps.carteCadeau.recredit, { etat: 'en_cours' })
})

test('annulée hors délai (arrivée dans 3 jours, politique j7) et traitée : « hors délai »', async () => {
  const { r } = await appelSeul({}, { tables: PARC({ snapshots: ANNULEE(),
    tentatives: [{ id: T1, user_id: A, property_id: BIEN, provider_booking_id: 'R1', arrival: dans(3), amount_cents: 10900,
      gift_card_id: CARTE, gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7' }],
    evenements: [{ user_id: A, booking_id: 'R1', property_id: 'P1', type: 'cancelled', created_at: ilYa(10), processed_at: ilYa(8) }] }) })
  assert.deepEqual(r.corps.carteCadeau.recredit, { etat: 'hors_delai' })
})

test('annulée dans le délai, traitée, sans recrédit (échec ou carte annulée) : « à vérifier »', async () => {
  const { r } = await appelSeul({}, { tables: PARC({ snapshots: ANNULEE(),
    evenements: [{ user_id: A, booking_id: 'R1', property_id: 'P1', type: 'cancelled', created_at: ilYa(10), processed_at: ilYa(8) },
      // Une annulation d'une AUTRE réservation, ou d'un autre compte, ne compte pas.
      { user_id: A, booking_id: 'R_AUTRE', property_id: 'P1', type: 'cancelled', created_at: ilYa(10), processed_at: null },
      { user_id: AUTRE, booking_id: 'R1', property_id: 'P1', type: 'cancelled', created_at: ilYa(10), processed_at: null }] }) })
  assert.deepEqual(r.corps.carteCadeau.recredit, { etat: 'a_verifier' })
})

test('LE TEST QUI COMPTE : une panne n\'est jamais une absence — et ne fait jamais tomber la fiche', async () => {
  // La tentative illisible, sur une vente DIRECTE : « indisponible ».
  const direct = await appelSeul({}, { panne: { booking_attempts: true } })
  assert.equal(direct.r.code, 200)
  assert.deepEqual(direct.r.corps.carteCadeau, { indisponible: true })
  // La même panne sur une fiche Airbnb, ou sur une réservation SAISIE À LA
  // MAIN : rien — ni l'une ni l'autre n'est jamais payée par carte (review de
  // la dette 179, constat 2).
  for (const booking of ['R_AIRBNB', 'R_MANUELLE']) {
    const x = await appelSeul({ booking }, { panne: { booking_attempts: true } })
    assert.equal(x.r.code, 200, booking)
    assert.equal(x.r.corps.carteCadeau, null, booking)
  }
  // Une directe dont le payload manque au cœur : on ne sait pas, on le dit.
  const sansRaw = await appelSeul({ booking: 'R_SANS_RAW' }, { panne: { booking_attempts: true } })
  assert.deepEqual(sansRaw.r.corps.carteCadeau, { indisponible: true })
  // Le recrédit illisible : les montants restent, l'état dit « indisponible ».
  const mvt = await appelSeul({}, { tables: PARC({ snapshots: ANNULEE() }), panne: { gift_card_movements: true } })
  assert.deepEqual(mvt.r.corps.carteCadeau, { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', code_fin: 'AB12', recredit: { etat: 'indisponible' } })
  // Le journal des annulations illisible : « indisponible », pas « à vérifier ».
  const ev = await appelSeul({}, { tables: PARC({ snapshots: ANNULEE() }), panne: { booking_change_events: true } })
  assert.deepEqual(ev.r.corps.carteCadeau.recredit, { etat: 'indisponible' })
  // La carte illisible : les montants et l'état restent, et la fin du code
  // manquante se DIT au titulaire (review de la dette 179, constat 3).
  const code = await appelSeul({}, { panne: { gift_cards: true } })
  assert.deepEqual(code.r.corps.carteCadeau, { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', recredit: null, code_indisponible: true })
  // Au membre, rien à dire : il ne reçoit jamais la fin du code.
  const membre = await appelSeul({ jeton: 'jeton-lecture' }, { panne: { gift_cards: true } })
  assert.deepEqual(membre.r.corps.carteCadeau, { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', recredit: null })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. LA PAGE (ordinateur et téléphone), par le banc
// ═══════════════════════════════════════════════════════════════════════════

const BIEN_PAGE = { id: 'B1', name: 'La bulle', provider: 'channex', capacity: 2, currency: 'EUR', pilote_tarifaire: 'calendrier',
  provider_property_id: 'P1', base_price: null, included_guests: 2, extra_guest_fee: 0 }
const attendre = () => new Promise(r => setTimeout(r, 0))
const n = (s) => String(s).replace(/[  ]/g, ' ').replace(/\s+/g, ' ')

function bancFiche ({ large = true, carteCadeau } = {}) {
  return B.monter({ large, appel: async (chemin) => {
    if (chemin.startsWith('/api/calendar?') && chemin.includes('booking=')) {
      return { booking_id: 'R1', currency: 'EUR', totalVoyageur: { valeur: 109 }, carteCadeau }
    }
    if (chemin.startsWith('/api/messages')) return { has_conversation: false }
    return {}
  } })
}
async function ouvrirFiche (b, { large = true } = {}) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1)
  const mois = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  const jours = B.peupler(b, large ? { biens: [BIEN_PAGE], jours: 1 } : { biens: [BIEN_PAGE], jours: 3, mois })
  const debut = large ? jours[3] : `${mois}-10`
  const fin = large ? jours[5] : `${mois}-12`
  b.cal.etat.bookings = { B1: [{ booking_id: 'R1', checkin: debut, checkout: fin, guest_name: 'Léa', source: 'Offline',
    metaSource: 'hotesmart-engine', status: 'confirmed', amount: 109, currency: 'EUR' }] }
  b.cal.construireEtats(jours[0], jours[jours.length - 1])
  b.cal.renderTout()
  const barre = b.doc.querySelector('[data-resa="R1"]')
  assert.ok(barre, 'la barre de la réservation est rendue')
  barre.dispatchEvent(new b.window.MouseEvent('click', { bubbles: true }))
  for (let i = 0; i < 6; i++) await attendre()
  const zone = b.doc.querySelector('[data-fiche-detail]')
  assert.ok(zone, 'la fiche porte la zone du détail')
  return zone
}
// Les lignes du « Détail du prix » : [libellé, valeur].
const lignes = (zone) => [...zone.querySelectorAll('.cal-rub--fiche .cal-fiche__ligne')]
  .map(l => [...l.children].map(x => n(x.textContent)))

for (const large of [true, false]) {
  const ecran = large ? 'ordinateur' : 'téléphone'

  test(`${ecran} — LE TEST QUI COMPTE : sous le total payé, les deux parts au centime et la fin du code ; AUCUN appel de plus`, async () => {
    const b = bancFiche({ large, carteCadeau: { carte_cents: 5000, banque_cents: 5950, devise: 'EUR', code_fin: 'AB12', recredit: null } })
    try {
      const zone = await ouvrirFiche(b, { large })
      const l = lignes(zone)
      const i = l.findIndex(([x]) => x === 'Total payé par le voyageur')
      assert.ok(i >= 0, JSON.stringify(l))
      assert.deepEqual(l[i + 1], ['Payé par carte cadeau', '50,00 € (code …AB12)'])
      assert.deepEqual(l[i + 2], ['Payé par carte bancaire', '59,50 €'])
      assert.equal(l.filter(([x]) => x === 'Carte cadeau').length, 0, 'confirmée : pas de ligne d\'état')
      assert.deepEqual(b.envois.filter(e => /^\/api\//.test(e.chemin)).map(e => e.chemin.split('?')[0]).sort(),
        ['/api/calendar', '/api/messages'], 'les deux appels d\'AVANT, et eux seuls')
    } finally { b.fermer() }
  })

  test(`${ecran} — annulée : l'état de la carte se lit sous les deux parts`, async () => {
    const cas = [
      [{ etat: 'recreditee', montant_cents: 5000, le: '2026-12-09T11:25:00Z' }, /^recréditée de 50,00 € le 9 déc\. 2026$/],
      [{ etat: 'en_cours' }, /^recrédit en cours$/],
      [{ etat: 'hors_delai' }, /^non recréditée \(annulation hors délai\)$/],
      [{ etat: 'a_verifier' }, /^non recréditée — à vérifier$/],
      [{ etat: 'indisponible' }, /^détail indisponible$/]
    ]
    for (const [recredit, attendu] of cas) {
      const b = bancFiche({ large, carteCadeau: { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', recredit } })
      try {
        const zone = await ouvrirFiche(b, { large })
        const l = lignes(zone)
        const etat = l.find(([x]) => x === 'Carte cadeau')
        assert.ok(etat, JSON.stringify(l))
        assert.match(etat[1], attendu, recredit.etat)
        assert.deepEqual(l.find(([x]) => x === 'Payé par carte cadeau'), ['Payé par carte cadeau', '50,00 €'], 'sans fin de code : le montant seul')
      } finally { b.fermer() }
    }
  })

  test(`${ecran} — une fin de code piégée s'affiche en TEXTE ; une fin de code illisible se dit ; un recrédit sans date ne finit pas sur « le »`, async () => {
    const piege = '<img src=x onerror="window.__pirate=1">'
    const b = bancFiche({ large, carteCadeau: { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', code_fin: piege,
      recredit: { etat: 'recreditee', montant_cents: 5000, le: null } } })
    try {
      const zone = await ouvrirFiche(b, { large })
      assert.equal(zone.querySelector('img'), null, 'aucune balise injectée')
      assert.equal(b.window.__pirate, undefined)
      const l = lignes(zone)
      assert.deepEqual(l.find(([x]) => x === 'Payé par carte cadeau'), ['Payé par carte cadeau', n(`50,00 € (code …${piege})`)])
      assert.deepEqual(l.find(([x]) => x === 'Carte cadeau'), ['Carte cadeau', 'recréditée de 50,00 €'])
    } finally { b.fermer() }
    const b2 = bancFiche({ large, carteCadeau: { carte_cents: 5000, banque_cents: 5900, devise: 'EUR', code_indisponible: true, recredit: null } })
    try {
      const l = lignes(await ouvrirFiche(b2, { large }))
      assert.deepEqual(l.find(([x]) => x === 'Payé par carte cadeau'), ['Payé par carte cadeau', '50,00 € (code indisponible)'])
    } finally { b2.fermer() }
  })

  test(`${ecran} — une lecture en panne se DIT ; une vente sans carte n'affiche rien`, async () => {
    const b = bancFiche({ large, carteCadeau: { indisponible: true } })
    try {
      const l = lignes(await ouvrirFiche(b, { large }))
      assert.deepEqual(l.find(([x]) => x === 'Carte cadeau'), ['Carte cadeau', 'détail indisponible'])
      assert.equal(l.filter(([x]) => /^Payé par/.test(x)).length, 0)
    } finally { b.fermer() }
    const sans = bancFiche({ large, carteCadeau: null })
    try {
      const l = lignes(await ouvrirFiche(sans, { large }))
      assert.equal(l.filter(([x]) => /^Payé par|^Carte cadeau/.test(x)).length, 0, JSON.stringify(l))
    } finally { sans.fermer() }
  })
}

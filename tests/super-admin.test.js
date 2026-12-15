// tests/super-admin.test.js — la page super admin V1 (api/admin-rur5dlryc0.js,
// lib/admin-comptes.js). Spec : docs/specs/spec-super-admin.md.
//
// ⚠ CE QUE CES TESTS GARDENT, PAR ORDRE DE COÛT D'UNE ERREUR :
//  1. LE FONDATEUR SEUL, ET EN SILENCE : tout autre appelant reçoit 404
//     « Introuvable » (D3 : ne pas révéler l'adresse), AVANT toute lecture en
//     base, avec l'en-tête privé posé.
//  2. L'ISOLATION ENTRE COMPTES (REVIEW.md règle 1) : un canal ne compte pour
//     un compte que si LUI et SON BIEN portent ce compte ; un bien archivé ne
//     porte pas de canal.
//  3. `null` N'EST JAMAIS 0 : un CA illisible est `null`, une liste tronquée
//     est refusée, jamais rendue comme complète.
//  4. RIEN N'EST ÉCRIT.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { baseEnregistreuse } = require('./outils/base-enregistreuse')

const FONDATEUR = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const HOTE_A = '76dd9e9e-ec14-429f-a806-0deacb5f01e4'
const HOTE_B = '18920ead-f936-4e26-b62e-9a5f52b5e657'
const EMAIL = 'fondateur@exemple.test'

const BIEN_A1 = { id: 'aa000000-0000-4000-8000-000000000001', user_id: HOTE_A, archive_le: null }
const BIEN_A2 = { id: 'aa000000-0000-4000-8000-000000000002', user_id: HOTE_A, archive_le: '2026-10-31T10:00:00Z' }
const BIEN_B1 = { id: 'bb000000-0000-4000-8000-000000000001', user_id: HOTE_B, archive_le: null }

const TITULAIRES = [
  { id: 'p-f', account_user_id: FONDATEUR, first_name: 'Thierry', last_name: null, email: EMAIL, phone: '0600000000', created_at: '2026-08-12T10:00:00Z' },
  { id: 'p-a', account_user_id: HOTE_A, first_name: 'Jean', last_name: 'Exemple', email: 'a@exemple.test', phone: null, created_at: '2026-11-03T10:00:00Z' },
  { id: 'p-b', account_user_id: HOTE_B, first_name: 'b', last_name: '', email: 'b@exemple.test', phone: null, created_at: '2026-12-09T10:00:00Z' }
]
const UTILISATEURS = [
  { id: FONDATEUR, email: EMAIL, phone: '', created_at: '2026-08-12T10:00:00Z', last_sign_in_at: '2026-12-14T22:40:00Z' },
  { id: HOTE_A, email: 'a@exemple.test', phone: '0611111111', created_at: '2026-11-03T10:00:00Z', last_sign_in_at: '2026-12-12T08:00:00Z' },
  { id: HOTE_B, email: 'b@exemple.test', phone: '', created_at: '2026-12-09T10:00:00Z', last_sign_in_at: null }
]
const CANAUX = [
  { id: 'c1', user_id: HOTE_A, property_id: BIEN_A1.id, ota: 'airbnb' },
  { id: 'c2', user_id: HOTE_A, property_id: BIEN_A1.id, ota: 'booking' },
  // Sur un bien ARCHIVÉ : ne compte pas.
  { id: 'c3', user_id: HOTE_A, property_id: BIEN_A2.id, ota: 'expedia' },
  // ⚠ LE LEURRE D'ISOLATION : une ligne qui porte le compte B sur un bien de A.
  { id: 'c4', user_id: HOTE_B, property_id: BIEN_A1.id, ota: 'vrbo' }
]

function doubler (chemin, exports) {
  const abs = require.resolve(chemin)
  const m = new Module(abs); m.exports = exports; m.loaded = true
  require.cache[abs] = m
}

// ⚠ CHAQUE STATUT EST ENREGISTRÉ, ET UNE SECONDE RÉPONSE LÈVE, comme Node
// (constat 1 de la review 2). Le premier double gardait le DERNIER statut :
// une porte qui laisserait la garde partagée écrire son 401 sur la vraie
// réponse — puis le 404 par-dessus — restait verte, alors qu'en production
// le 401 partirait seul et dirait que l'adresse existe.
function reponse () {
  const r = { code: null, body: null, entetes: {}, codes: [] }
  r.headersSent = false
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v }
  r.status = (c) => { r.code = c; r.codes.push(c); return r }
  r.json = (b) => {
    if (r.headersSent) throw new Error('ERR_HTTP_HEADERS_SENT : seconde réponse')
    r.body = b; r.headersSent = true; return r
  }
  return r
}

/**
 * Charge l'endpoint avec une base enregistreuse. `rpc(nom, args)` rend le CA.
 */
function charger ({ lignes = {}, utilisateurs = UTILISATEURS, getUser = null, listUsers = null, rpc = null, env = {} } = {}) {
  const { client, requetes, rpcs } = baseEnregistreuse((r) => {
    if (r.op !== 'select') return { data: null, error: null }
    if (lignes[r.table] === 'PANNE') return { data: null, error: { message: 'panne' } }
    let rows = (lignes[r.table] || []).slice()
    for (const f of r.filtres) {
      if (f[0] === 'gt') rows = rows.filter(l => String(l[f[1]]) > String(f[2]))
    }
    return { data: rows, error: null }
  }, { rpc: rpc || (() => ({ data: [], error: null })) })
  const appelsAuth = []
  client.auth = {
    getUser: async (jeton) => {
      appelsAuth.push(['getUser', jeton])
      if (getUser) return getUser(jeton)
      if (jeton === 'jeton-fondateur') return { data: { user: { id: FONDATEUR, email: 'Fondateur@Exemple.test' } }, error: null }
      if (jeton === 'jeton-hote') return { data: { user: { id: HOTE_A, email: 'a@exemple.test' } }, error: null }
      return { data: null, error: { message: 'invalide' } }
    },
    admin: {
      listUsers: async (o) => {
        appelsAuth.push(['listUsers', o])
        if (listUsers) return listUsers(o)
        return { data: { users: o.page === 1 ? utilisateurs : [] }, error: null }
      }
    }
  }
  const absSdk = require.resolve('@supabase/supabase-js')
  require('@supabase/supabase-js')
  require.cache[absSdk].exports.createClient = () => client
  // La garde partagée, doublée : session par `client.auth.getUser`, domaine
  // `titulaire` sans ressource (donc aucune lecture en base), 401 sinon.
  const gardes = []
  doubler('../lib/require-permission', {
    posterEnTetesPrives: (res) => { res.setHeader('Cache-Control', 'private, no-store') },
    requirePermission: async (req, res, opts) => {
      gardes.push(opts)
      const jeton = String((req.headers || {}).authorization || '').replace(/^Bearer\s+/i, '')
      if (!jeton) { res.status(401).json({ error: 'Non autorisé' }); return { ok: false } }
      const { data, error } = await client.auth.getUser(jeton)
      if (error || !data || !data.user) { res.status(401).json({ error: 'Session invalide' }); return { ok: false } }
      return { ok: true, userId: data.user.id, email: data.user.email, accountUserId: data.user.id }
    },
    UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  })
  delete require.cache[require.resolve('../lib/admin-comptes')]
  delete require.cache[require.resolve('../api/admin-rur5dlryc0')]
  const avant = { ...process.env }
  process.env.FOUNDER_EMAIL = EMAIL
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v
  }
  const handler = require('../api/admin-rur5dlryc0')
  const appeler = async ({ methode = 'GET', jeton = 'jeton-fondateur', corps = null, entetes = {} } = {}) => {
    const req = { method: methode, headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...entetes }, body: corps, query: {} }
    const res = reponse()
    await handler(req, res)
    return res
  }
  const restaurer = () => { process.env = avant }
  return { appeler, requetes, rpcs, appelsAuth, gardes, restaurer }
}

const BASE = {
  profiles: TITULAIRES,
  properties: [BIEN_A1, BIEN_A2, BIEN_B1],
  canaux_du_bien: CANAUX
}

// ─── 1. La porte : 404, en silence, avant toute lecture ─────────────────────

for (const [cas, opts] of [
  ['sans jeton', { jeton: null }],
  ['jeton invalide', { jeton: 'jeton-faux' }],
  ['un hôte', { jeton: 'jeton-hote' }],
  ['le fondateur sur un compte basculé', { entetes: { 'x-compte': HOTE_A } }],
  ['une méthode inconnue', { methode: 'DELETE' }]
]) {
  test(`porte : ${cas} -> 404 Introuvable, aucune lecture`, async () => {
    const h = charger({ lignes: BASE })
    try {
      const res = await h.appeler(opts)
      assert.deepEqual(res.codes, [404], 'UN seul statut, le 404 — jamais le 401 de la garde')
      assert.deepEqual(res.body, { error: 'Introuvable' })
      assert.equal(res.entetes['cache-control'], 'private, no-store', 'en-tête privé AVANT le refus')
      assert.equal(h.requetes.length, 0, 'aucune lecture en base')
      assert.equal(h.rpcs.length, 0, 'aucun agrégat')
      assert.ok(!h.appelsAuth.some(a => a[0] === 'listUsers'), 'aucune lecture des utilisateurs')
    } finally { h.restaurer() }
  })
}

test('porte : FOUNDER_EMAIL absent -> 404 même pour le fondateur', async () => {
  const h = charger({ lignes: BASE, env: { FOUNDER_EMAIL: undefined } })
  try {
    const res = await h.appeler()
    assert.equal(res.code, 404)
    assert.equal(h.requetes.length, 0)
  } finally { h.restaurer() }
})

test('porte : le fondateur passe, e-mail comparé sans la casse', async () => {
  const h = charger({ lignes: BASE })
  try {
    const res = await h.appeler()
    assert.equal(res.code, 200)
    assert.ok(Array.isArray(res.body.comptes))
    // La garde PARTAGÉE, en domaine `titulaire`, sans ressource ni délégation :
    // c'est ce qui garantit qu'elle ne lit rien en base avant de refuser.
    assert.deepEqual(h.gardes, [{ domaine: 'titulaire' }])
  } finally { h.restaurer() }
})

// ─── 2. La liste ────────────────────────────────────────────────────────────

test('liste : une ligne par compte titulaire, colonnes de la maquette', async () => {
  const caA = [
    { property_uuid: BIEN_A1.id, annee: 2025, mois: 12, total_cents: 99999, bruts: 0, sans_montant: 0 },
    { property_uuid: BIEN_A1.id, annee: 'ANNEE', mois: 3, total_cents: 120000, bruts: 0, sans_montant: 0 },
    { property_uuid: BIEN_A2.id, annee: 'ANNEE', mois: 4, total_cents: 30000, bruts: 0, sans_montant: 1 }
  ]
  const h = charger({
    lignes: BASE,
    rpc: (nom, args) => {
      assert.equal(nom, 'revenus_annee')
      if (args.p_user_id !== HOTE_A) return { data: [], error: null }
      return { data: caA.map(l => ({ ...l, annee: l.annee === 'ANNEE' ? args.p_annee : l.annee })), error: null }
    }
  })
  try {
    const res = await h.appeler()
    assert.equal(res.code, 200)
    const { comptes, annee, indisponibles } = res.body
    assert.equal(comptes.length, 3)
    assert.deepEqual(indisponibles, [])
    // Tri : les plus récents en tête.
    assert.deepEqual(comptes.map(c => c.id), [HOTE_B, HOTE_A, FONDATEUR])
    const a = comptes.find(c => c.id === HOTE_A)
    assert.equal(a.email, 'a@exemple.test')
    assert.equal(a.fondateur, 'Jean Exemple')
    assert.equal(a.contact, '0611111111', 'repli sur le téléphone Auth')
    assert.equal(a.cree_le, '2026-11-03T10:00:00Z')
    assert.equal(a.derniere_connexion, '2026-12-12T08:00:00Z')
    assert.equal(a.biens, 1, 'le bien archivé ne compte pas')
    assert.equal(a.biens_archives, 1)
    assert.deepEqual(a.canaux, ['airbnb', 'booking'], 'ni le canal du bien archivé, ni la ligne de B')
    assert.equal(a.ca_cents, 150000, "seule l'année en cours, archivés compris")
    assert.equal(a.ca_partiel, true, 'un séjour sans montant le dit')
    assert.ok(Number.isInteger(annee))
    const b = comptes.find(c => c.id === HOTE_B)
    assert.deepEqual(b.canaux, [], "la ligne c4 porte B mais vise un bien de A : elle ne compte pour personne")
    assert.equal(b.derniere_connexion, null)
    assert.equal(b.connexion_connue, true, 'jamais connecté est un fait, pas une panne')
    assert.equal(b.ca_cents, 0, "l'agrégat a répondu : zéro est un fait")
    // Un appel d'agrégat PAR COMPTE, compte sans bien compris (logement supprimé).
    assert.deepEqual(h.rpcs.map(r => r.args.p_user_id).sort(), [FONDATEUR, HOTE_A, HOTE_B].sort())
    for (const r of h.rpcs) assert.equal(r.args.p_refs, null)
  } finally { h.restaurer() }
})

test('liste : les lectures filtrent ce qu’elles doivent (titulaires, canaux actifs et présents)', async () => {
  const h = charger({ lignes: BASE })
  try {
    await h.appeler()
    const profils = h.requetes.find(r => r.table === 'profiles')
    assert.ok(profils.filtres.some(f => f[0] === 'eq' && f[1] === 'is_owner' && f[2] === true))
    const canaux = h.requetes.find(r => r.table === 'canaux_du_bien')
    assert.ok(canaux.filtres.some(f => f[0] === 'eq' && f[1] === 'actif' && f[2] === true))
    assert.ok(canaux.filtres.some(f => f[0] === 'is' && f[1] === 'disparu_le' && f[2] === null))
    // Par curseur : ordre et borne posés sur chaque lecture.
    for (const t of ['profiles', 'properties', 'canaux_du_bien']) {
      const r = h.requetes.find(x => x.table === t)
      assert.equal(r.limite, 1000, `${t} : borne de page`)
      assert.deepEqual(r.ordre[0], ['id', true], `${t} : ordre du curseur`)
    }
    assert.ok(h.requetes.every(r => r.op === 'select'), 'RIEN N’EST ÉCRIT')
  } finally { h.restaurer() }
})

test('liste : un CA illisible est null, JAMAIS 0, et se dit', async () => {
  const h = charger({
    lignes: BASE,
    rpc: (nom, args) => args.p_user_id === HOTE_A ? { data: null, error: { message: 'panne' } } : { data: [], error: null }
  })
  try {
    const res = await h.appeler()
    const a = res.body.comptes.find(c => c.id === HOTE_A)
    assert.equal(a.ca_cents, null)
    assert.ok(res.body.indisponibles.includes('ca'))
  } finally { h.restaurer() }
})

test('liste : un CA de 1 000 lignes est peut-être tronqué -> null', async () => {
  const h = charger({
    lignes: BASE,
    rpc: (nom, args) => ({ data: Array.from({ length: 1000 }, () => ({ annee: args.p_annee, total_cents: 1 })), error: null })
  })
  try {
    const res = await h.appeler()
    assert.ok(res.body.comptes.every(c => c.ca_cents === null))
  } finally { h.restaurer() }
})

test('liste : sans les comptes, pas de liste (503), jamais une liste vide', async () => {
  const h = charger({ lignes: { ...BASE, profiles: 'PANNE' } })
  try {
    const res = await h.appeler()
    assert.equal(res.code, 503)
    assert.equal(res.body.comptes, undefined)
  } finally { h.restaurer() }
})

test('liste : sans les biens, pas de liste (503)', async () => {
  const h = charger({ lignes: { ...BASE, properties: 'PANNE' } })
  try {
    assert.equal((await h.appeler()).code, 503)
  } finally { h.restaurer() }
})

test('liste : canaux illisibles -> la liste reste, la colonne dit « inconnu » (null), pas « aucun »', async () => {
  const h = charger({ lignes: { ...BASE, canaux_du_bien: 'PANNE' } })
  try {
    const res = await h.appeler()
    assert.equal(res.code, 200)
    assert.ok(res.body.indisponibles.includes('canaux'))
    assert.ok(res.body.comptes.every(c => c.canaux === null))
  } finally { h.restaurer() }
})

test('liste : Auth illisible -> la liste reste, les connexions se disent inconnues', async () => {
  const h = charger({ lignes: BASE, listUsers: () => ({ data: null, error: { message: 'panne' } }) })
  try {
    const res = await h.appeler()
    assert.equal(res.code, 200)
    assert.ok(res.body.indisponibles.includes('connexions'))
    const b = res.body.comptes.find(c => c.id === HOTE_B)
    assert.equal(b.connexion_connue, false, 'une panne ne se lit pas « jamais connecté »')
    assert.equal(b.email, 'b@exemple.test', "repli sur l'e-mail du profil")
  } finally { h.restaurer() }
})

// ─── 3. « Voir » ─────────────────────────────────────────────────────────────

test('voir : un compte existant -> son nom et son e-mail, aucune écriture', async () => {
  const h = charger({ lignes: BASE })
  try {
    const res = await h.appeler({ methode: 'POST', corps: { action: 'voir', compte: HOTE_A.toUpperCase() } })
    assert.equal(res.code, 200)
    assert.deepEqual(res.body, { ok: true, compte: HOTE_A, nom: 'Jean Exemple', email: 'a@exemple.test' })
    const r = h.requetes.find(x => x.table === 'profiles')
    assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'account_user_id' && f[2] === HOTE_A))
    assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'is_owner' && f[2] === true))
    assert.ok(h.requetes.every(x => x.op === 'select'))
  } finally { h.restaurer() }
})

test('voir : identifiant invalide 400, compte inconnu 404, son propre compte « propre »', async () => {
  const h = charger({ lignes: BASE })
  try {
    assert.equal((await h.appeler({ methode: 'POST', corps: { action: 'voir', compte: '1,2)' } })).code, 400)
    assert.equal((await h.appeler({ methode: 'POST', corps: { action: 'voir', compte: '99999999-0000-4000-8000-000000000000' } })).code, 404)
    const propre = await h.appeler({ methode: 'POST', corps: { action: 'voir', compte: FONDATEUR } })
    assert.deepEqual(propre.body, { ok: true, propre: true })
    assert.equal((await h.appeler({ methode: 'POST', corps: { action: 'autre' } })).code, 400)
  } finally { h.restaurer() }
})

test('voir : un hôte qui appelle « voir » reçoit 404, sans lecture', async () => {
  const h = charger({ lignes: BASE })
  try {
    const res = await h.appeler({ jeton: 'jeton-hote', methode: 'POST', corps: { action: 'voir', compte: HOTE_B } })
    assert.equal(res.code, 404)
    assert.equal(h.requetes.length, 0)
  } finally { h.restaurer() }
})

// ─── 4. Les lectures par curseur ────────────────────────────────────────────

test('lireParCurseur : pagine par `gt` jusqu’à une page courte', async () => {
  const A = require('../lib/admin-comptes')
  const tout = Array.from({ length: 2500 }, (_, i) => ({ id: String(i).padStart(5, '0') }))
  const { client, requetes } = baseEnregistreuse((r) => {
    let rows = tout.slice()
    const gt = r.filtres.find(f => f[0] === 'gt')
    if (gt) rows = rows.filter(l => l.id > gt[2])
    return { data: rows.slice(0, r.limite), error: null }
  })
  const lu = await A.lireParCurseur(client, 'properties', 'id')
  assert.equal(lu.lignes.length, 2500)
  assert.equal(requetes.length, 3)
})

test('lireParCurseur : au-delà du plafond, `tronque` — jamais une liste rendue comme complète', async () => {
  const A = require('../lib/admin-comptes')
  let k = 0
  const { client } = baseEnregistreuse((r) => ({
    data: Array.from({ length: r.limite }, () => ({ id: String(k++).padStart(9, '0') })), error: null
  }))
  const lu = await A.lireParCurseur(client, 'properties', 'id')
  assert.deepEqual(lu, { tronque: true })
})

test('lireUtilisateurs : toutes les pages, jusqu’à une page courte', async () => {
  const A = require('../lib/admin-comptes')
  const pages = []
  const client = { auth: { admin: { listUsers: async ({ page, perPage }) => {
    pages.push(page)
    const n = page === 1 ? perPage : 3
    return { data: { users: Array.from({ length: n }, (_, i) => ({ id: `u${page}-${i}`, email: `${page}-${i}@x` })) }, error: null }
  } } } }
  const lu = await A.lireUtilisateurs(client)
  assert.deepEqual(pages, [1, 2])
  assert.equal(lu.parId.size, 1003)
})

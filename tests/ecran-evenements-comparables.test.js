// tests/ecran-evenements-comparables.test.js — les comparables dans chaque nuit
// de « Ce qui fait bouger vos prix » (sous-lot 4c, etape 2 : le serveur).
// Spec : docs/specs/spec-yf-ecran-evenements.md §20.5.
//
// ⚠ LA VRAIE GARDE ET LE VRAI LECTEUR (`lib/marche/comparables-nuits.js`) ; la
// base est doublee, l'assemblee du calcul aussi (elle a son banc dans
// tests/ecran-evenements.test.js). Ce qu'on veut voir ici : ce que l'ecran
// ajoute aux nuits, ce qu'il dit quand la lecture tombe, et qu'il ne lit rien
// avant ses gardes.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

const TITULAIRE = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const BIEN_A = { id: 'aa11bb22-cc33-4dd4-8ee5-ff6677889900', user_id: TITULAIRE, name: 'Colomiers', provider: 'channex', provider_property_id: 'ref-a', zone_scolaire: 'C', archive_le: null }
const BIEN_B = { id: 'bb22cc33-dd44-4ee5-8ff6-001122334455', user_id: TITULAIRE, name: 'La bulle', provider: 'channex', provider_property_id: 'ref-b', zone_scolaire: 'C', archive_le: null }
const PROFIL = { id: 'profil-1', account_user_id: TITULAIRE, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' }
const MODULES = ['../api/ecran/evenements', '../lib/require-permission', '../lib/permissions', '../lib/compte-requetes', '../lib/marche/comparables-nuits']

// ⚠ LE JOUR DE PARIS, COMME L'ENDPOINT : les nuits du double partent de lui.
// Dates relatives : l'endpoint lit l'horloge (regle du depot).
const jourParis = (decalage = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + decalage * 864e5))

const ligne = (property_id, nuit, o = {}) => ({
  property_id, nuit, releve_le: '2026-12-01', mediane_cents: 12800, min_cents: 9500, max_cents: 16000,
  comparables_mesures: 8, comparables_avec_prix: 7, indisponibles: 5, comparables_total: 8, motif: null, ...o
})

function preparer ({ user = TITULAIRE, profil = null, permissions = null, nuitsComp = [], choisis = 8, panneComparables = false, assembler = null, sansCalcul = null, delaiComparables = 0 } = {}) {
  const etat = { tables: [], fetchs: 0, assemblees: 0 }
  globalThis.fetch = async () => { etat.fetchs++; return { ok: true } }
  const viaFetch = chemin => globalThis.fetch(process.env.SUPABASE_URL + chemin)
  const client = {
    auth: { getUser: async () => { await viaFetch('/auth/v1/user'); return user ? { data: { user: { id: user } }, error: null } : { data: null, error: { message: 'x' } } } },
    from (nom) {
      etat.tables.push(nom)
      const f = { eq: {}, gte: null, or: null, head: false }
      const chaine = {
        select (c, o) { f.head = !!(o && o.head); return chaine },
        eq (c, v) { f.eq[c] = v; return chaine },
        is (c, v) { f.eq[c] = v; return chaine },
        gte (c, v) { f.gte = v; return chaine },
        or (e) { f.or = e; return chaine },
        in () { return chaine }, order () { return chaine }, limit () { return chaine },
        maybeSingle: async () => { const r = await lire(); return { data: (r.data || [])[0] || null, error: r.error } },
        then (ok, ko) { return lire().then(ok, ko) }
      }
      async function lire () {
        // Une lecture LENTE des comparables : elle ne passe par `fetch` qu'apres
        // le delai — une reponse rendue sans l'attendre ne la compterait pas.
        if (delaiComparables && nom.startsWith('comparables_')) await new Promise(r => setTimeout(r, delaiComparables))
        await viaFetch('/rest/v1/' + nom)
        if (nom === 'properties') {
          let c = [BIEN_A, BIEN_B].filter(b => f.eq.user_id == null || b.user_id === f.eq.user_id)
          if ('archive_le' in f.eq) c = c.filter(b => b.archive_le === f.eq.archive_le)
          if (f.eq.id) c = c.filter(b => b.id === f.eq.id)
          return { data: c, error: null }
        }
        if (nom === 'profiles') {
          const ok = profil && profil.account_user_id === f.eq.account_user_id && profil.member_user_id === f.eq.member_user_id
          return { data: ok ? [profil] : [], error: null }
        }
        if (nom === 'profile_permissions') return { data: permissions && profil ? [{ ...permissions, profile_id: profil.id }] : [], error: null }
        if (nom === 'comparables_retenus') {
          if (panneComparables) return { count: null, error: { message: 'relation comparables_retenus : panne 10.0.0.12' } }
          // ⚠ LE FILTRE `actif` EST EXIGE : sans lui, le double ne compte rien.
          return { count: f.eq.property_id === BIEN_A.id && f.eq.actif === true ? choisis : 0, error: null }
        }
        if (nom === 'comparables_nuits') {
          if (panneComparables) return { data: null, error: { message: 'relation comparables_nuits : panne 10.0.0.12' } }
          if (f.or) return { data: [], error: null }
          return { data: nuitsComp.filter(l => l.property_id === f.eq.property_id && l.nuit >= f.gte), error: null }
        }
        return { data: [], error: null }
      }
      return chaine
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  const absE = require.resolve('../lib/yield/ecran-evenements')
  const e = new Module(absE)
  const nuitsDe = opt => [0, 1, 2].map(i => ({ date: jourParis(i), niveau: 'Moyen', prix: 120 }))
  e.exports = {
    assemblerEcranEvenements: async (s, bien, compte, opt) => {
      etat.assemblees++
      if (assembler) return assembler(bien, opt)
      return { fenetre: { debut: opt.aujourdHui, fin: opt.aujourdHui }, niveaux: null, evenements: [], nuits: nuitsDe(opt), reglages_position: { lignes: [], sans_nuit: [], hors_zone: [] } }
    },
    assemblerSansCalcul: async (s, bien, opt) => {
      if (sansCalcul) return sansCalcul(bien, opt)
      throw new Error('liste : panne')
    }
  }
  e.loaded = true
  require.cache[absE] = e
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  return etat
}
function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v; return r }
  return r
}
async function appeler (opts, query = {}, compte = null) {
  const etat = preparer(opts)
  const handler = require('../api/ecran/evenements')
  const res = reponse()
  await handler({ method: 'GET', query, body: null, headers: { authorization: 'Bearer jeton', ...(compte ? { 'x-compte': compte } : {}) } }, res)
  return { res, etat }
}

test('LE TEST QUI COMPTE : chaque nuit porte ses comparables en euros, et la racine dit le relevé', async () => {
  const nuitsComp = [ligne(BIEN_A.id, jourParis(0)), ligne(BIEN_A.id, jourParis(1), { mediane_cents: null, min_cents: null, max_cents: null, comparables_avec_prix: 2, motif: 'moins_de_3_comparables' })]
  const { res } = await appeler({ nuitsComp }, { bien: BIEN_A.id })
  assert.equal(res.code, 200)
  const [n0, n1, n2] = res.body.nuits
  assert.deepEqual(n0.comparables, { mediane: 128, min: 95, max: 160, mesures: 8, avec_prix: 7, indisponibles: 5, motif: null })
  assert.equal(n1.comparables.mediane, null)
  assert.equal(n1.comparables.motif, 'moins_de_3_comparables', 'une médiane absente arrive avec son motif')
  // ⚠ NUIT NON COUVERTE : `null`, que la page dit « pas encore relevé ».
  assert.equal(n2.comparables, null)
  assert.deepEqual(res.body.comparables_releve, { releve_le: '2026-12-01', comparables: 8 })
  assert.equal(res.body.comparables_choisis, 8)
  assert.equal(res.body.comparables_indisponibles, undefined)
  // Les nuits gardent tout ce que le calcul y avait mis.
  assert.deepEqual([n0.niveau, n0.prix], ['Moyen', 120])
})

test('LE TEST QUI COMPTE : des comparables choisis mais pas encore relevés ne sont pas « aucun comparable »', async () => {
  const choisis = await appeler({ nuitsComp: [], choisis: 5 }, { bien: BIEN_A.id })
  assert.deepEqual([choisis.res.body.comparables_choisis, choisis.res.body.comparables_releve], [5, null])
  assert.ok(choisis.res.body.nuits.every(n => n.comparables === null))
  // Un logement sans aucun comparable choisi : 0, la page mène à « Choisir vos comparables ».
  const aucun = await appeler({}, { bien: BIEN_B.id })
  assert.deepEqual([aucun.res.body.comparables_choisis, aucun.res.body.comparables_releve], [0, null])
})

test('LE TEST QUI COMPTE : les comparables d’un AUTRE logement ne passent jamais', async () => {
  const nuitsComp = [ligne(BIEN_B.id, jourParis(0), { mediane_cents: 99900 })]
  const { res } = await appeler({ nuitsComp }, { bien: BIEN_A.id })
  assert.ok(res.body.nuits.every(n => n.comparables === null))
  assert.equal(res.body.comparables_releve, null)
})

test('LE TEST QUI COMPTE : lecture en panne — la page reste, sans la couche, avec un motif et sans message de la base', async () => {
  const { res, etat } = await appeler({ panneComparables: true }, { bien: BIEN_A.id })
  assert.equal(res.code, 200)
  assert.equal(res.body.comparables_indisponibles, 'lecture_impossible')
  assert.equal(res.body.comparables_releve, null)
  assert.equal(res.body.comparables_choisis, null, 'une panne ne se confond pas avec « aucun comparable »')
  assert.ok(res.body.nuits.every(n => n.comparables === null))
  assert.ok(!JSON.stringify(res.body).includes('10.0.0.12'))
  assert.equal(etat.assemblees, 1, 'le calcul de l’écran n’a pas été arrêté par la panne')
  assert.deepEqual(res.body.nuits.map(n => n.niveau), ['Moyen', 'Moyen', 'Moyen'])
})

test('LE TEST QUI COMPTE — dette 138 : la liste sans calcul garde les comparables', async () => {
  const nuitsComp = [ligne(BIEN_A.id, jourParis(0))]
  const sansCalcul = (b, opt) => ({ fenetre: { debut: opt.aujourdHui, fin: opt.aujourdHui }, niveaux: null, niveaux_non_calculables: 'calcul_impossible',
    evenements: [], nuits: [{ date: jourParis(0), niveau: null, prix: null, non_calculable: ['calcul_impossible'] }],
    reglages_position: { lignes: [], sans_nuit: [], hors_zone: [] }, calcul_indisponible: 'calcul_impossible' })
  const { res } = await appeler({ nuitsComp, assembler: () => { throw new Error('bookings_snapshot : panne') }, sansCalcul }, { bien: BIEN_A.id })
  assert.equal(res.body.calcul_indisponible, 'calcul_impossible')
  assert.equal(res.body.nuits[0].comparables.mediane, 128)
  assert.deepEqual(res.body.comparables_releve, { releve_le: '2026-12-01', comparables: 8 })
})

test('LE TEST QUI COMPTE : rien n’est lu des comparables avant les gardes', async () => {
  const MEMBRE_SANS = { user: MEMBRE, profil: PROFIL, permissions: { reservations: 'none', reglages: 'none', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: ['ref-a'] } }
  const refus = await appeler(MEMBRE_SANS, { bien: BIEN_A.id }, TITULAIRE)
  assert.equal(refus.res.code, 403)
  assert.ok(!refus.etat.tables.some(t => t.startsWith('comparables_')), 'lu avant le refus')
  // Un membre limité à A demande B : 404, et aucune lecture des comparables de B.
  const MEMBRE_A = { user: MEMBRE, profil: PROFIL, permissions: { reservations: 'read', reglages: 'none', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: ['ref-a'] } }
  const hors = await appeler(MEMBRE_A, { bien: BIEN_B.id }, TITULAIRE)
  assert.equal(hors.res.code, 404)
  assert.ok(!hors.etat.tables.some(t => t.startsWith('comparables_')))
})

test('LE TEST QUI COMPTE (§20.8) : `Server-Timing` compte aussi la lecture des comparables', async () => {
  const { res, etat } = await appeler({ nuitsComp: [ligne(BIEN_A.id, jourParis(0))] }, { bien: BIEN_A.id })
  const n = Number(res.entetes['server-timing'].match(/"(\d+) requêtes"/)[1])
  assert.equal(n, etat.fetchs)
  assert.ok(etat.tables.includes('comparables_nuits') && etat.tables.includes('comparables_retenus'))
  // Une page de nuits + le compte des choisis : deux lectures, en parallèle du calcul.
  assert.equal(etat.tables.filter(t => t === 'comparables_nuits').length, 1)
  assert.equal(etat.tables.filter(t => t === 'comparables_retenus').length, 1)
})

test('LE TEST QUI COMPTE : calcul ET liste en panne — la lecture des comparables se termine AVANT la réponse', async () => {
  // Review de l'etape 2, constat 4 : sans l'attente, la reponse partait et la
  // lecture continuait derriere elle, hors du compte de `Server-Timing`.
  const { res, etat } = await appeler({ delaiComparables: 30, assembler: () => { throw new Error('panne') } }, { bien: BIEN_A.id })
  assert.equal(res.body.indisponible, 'calcul_impossible')
  await new Promise(r => setTimeout(r, 80))
  const n = Number(res.entetes['server-timing'].match(/"(\d+) requêtes"/)[1])
  assert.equal(n, etat.fetchs, `${etat.fetchs - n} lecture(s) faite(s) après la réponse`)
})

// tests/endpoints-groupe4.test.js
// Groupe FINAL de l'etape 3 : les 7 derniers endpoints.
//
//   grok                 wrapper IA — n'avait AUCUNE authentification
//   serrures             codes d'acces Seam — repli sur la cle PLATEFORME
//   stripe               facturation, domaine non delegable
//   property-automation  kill switch par bien
//   simulate             simulation de message voyageur
//   extract-kb           base de connaissances
//   menages              planning menage de l'hote (collection)

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_x'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const PROD = 'compte-prod', AUTRE = 'compte-autre', MEMBRE = 'membre'

const BIEN_A = { id: '58001ed1-e194-498a-94b4-606eece8f33d', user_id: PROD, name: 'La bulle',
                 provider: 'beds24', provider_property_id: '209413', automation_paused: false }
const BIEN_TIERS = { id: '9f3c0000-3333-4444-9999-bbbbbbbbbbbb', user_id: AUTRE, name: 'Chez un autre',
                     provider: 'beds24', provider_property_id: '999999', automation_paused: false }
const BIENS = [BIEN_A, BIEN_TIERS]

const MODULES = ['../lib/require-permission', '../lib/permissions', '../lib/providers/seam',
                 '../api/grok', '../api/serrures', '../api/property-automation',
                 '../api/simulate', '../api/extract-kb', '../api/menages']

// `cleSeam` : ligne api_keys du compte PROD (null = compte sans cle configuree).
function preparer ({ user = MEMBRE, profil = null, permissions = null,
                     cleSeam = { seam_api_key: 'cle-du-compte', seam_enabled: true },
                     fetchStub = null, liens = [] } = {}) {
  const etat = { ecritures: [], appels: [], filtresOr: [] }

  const client = {
    auth: { getUser: async () => (user ? { data: { user: { id: user, email: user + '@exemple.fr' } }, error: null }
                                       : { data: null, error: { message: 'x' } }) },
    from (nom) {
      const q = {
        _f: {}, _in: null, _or: null,
        select () { return q },
        eq (c, v) { q._f[c] = v; return q },
        or (e) { q._or = e; etat.filtresOr.push({ table: nom, expression: e }); return q },
        in (c, v) { q._in = { c, v }; return q },
        neq () { return q }, not () { return q }, is () { return q },
        order () { return q }, limit () { return q }, gte () { return q }, lte () { return q },
        insert (r) { etat.ecritures.push({ table: nom, row: r }); return { select: () => ({ single: async () => ({ data: { id: 'x' }, error: null }) }) } },
        upsert (r) { etat.ecritures.push({ table: nom, row: r }); return Promise.resolve({ error: null }) },
        update (r) { etat.ecritures.push({ table: nom, row: r }); return q },
        delete () { etat.ecritures.push({ table: nom, row: 'DELETE' }); return q },
        single: async () => rep(nom, q), maybeSingle: async () => rep(nom, q),
        then (ok, ko) { return Promise.resolve(rep(nom, q, true)).then(ok, ko) }
      }
      function rep (nom, q, tableau = false) {
        if (nom === 'properties') {
          if (q._or) {
            // La garde interroge trois colonnes possibles ; `migration_target_property_id`
            // en fait partie (un bien en migration se designe par sa propriete cible).
            const clause = (col) => (String(q._or).match(new RegExp('(^|,)' + col + '\\.eq\\.([^,]+)')) || [])[2]
            const parId = clause('id')
            const parRef = clause('provider_property_id')
            const parCible = clause('migration_target_property_id')
            assert.ok(parRef || parCible, 'filtre .or() inattendu : ' + q._or)
            if (parId) assert.match(parId, /^[0-9a-f]{8}-/i, 'un identifiant non-UUID ne doit JAMAIS atteindre id.eq')
            const b = BIENS.find(x => (parId && x.id === parId)
              || (parRef && x.provider_property_id === parRef)
              || (parCible && x.migration_target_property_id === parCible)) || null
            return { data: tableau ? (b ? [b] : []) : b, error: null }
          }
          if (q._f.id != null) assert.match(String(q._f.id), /^[0-9a-f]{8}-/i, '.eq(id) recoit un non-UUID')
          const cands = BIENS.filter(b =>
            (q._f.id == null || b.id === q._f.id) &&
            (q._f.provider_property_id == null || b.provider_property_id === q._f.provider_property_id) &&
            (q._f.user_id == null || b.user_id === q._f.user_id))
          return { data: tableau ? cands : (cands[0] || null), error: null }
        }
        if (nom === 'profiles') {
          const ok = profil && profil.account_user_id === q._f.account_user_id &&
                              profil.member_user_id === q._f.member_user_id
          return { data: ok ? profil : null, error: null }
        }
        if (nom === 'profile_permissions') return { data: permissions, error: null }
        if (nom === 'api_keys') {
          return { data: q._f.user_id === PROD ? { api_key: 'beds24', ...(cleSeam || {}) } : null, error: null }
        }
        if (nom === 'accounts') return { data: null, error: null }
        // Le cœur des serrures (Réglages V5, étape 3) : `property_locks` → `locks`.
        if (nom === 'property_locks') {
          return { data: liens
            .filter(l => q._f.user_id === undefined || l.user_id === q._f.user_id)
            .filter(l => !q._in || (q._in.c === 'lock_id' ? q._in.v.includes(l.locks && l.locks.id) : q._in.v.includes(l.property_id)))
            .map(l => ({ ...l, lock_id: l.locks && l.locks.id })), error: null }
        }
        return { data: tableau ? [] : null, error: null }
      }
      return q
    }
  }

  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }

  globalThis.fetch = async (url, opts) => {
    etat.appels.push({ url: String(url), method: opts?.method || 'GET' })
    if (fetchStub) { const r = await fetchStub(String(url), opts); if (r) return r }
    return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' }
  }
  return etat
}

// Double ou un provider_property_id est porte par DEUX comptes.
function preparerAmbigu () {
  const doublons = [BIEN_A, { ...BIEN_TIERS, provider_property_id: BIEN_A.provider_property_id }]
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: PROD } }, error: null }) },
    from () {
      const q = {
        select () { return q }, eq () { return q }, or () { return q }, in () { return q },
        order () { return q }, limit () { return q },
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: null, error: null }),
        then (ok, ko) { return Promise.resolve({ data: doublons, error: null }).then(ok, ko) }
      }
      return q
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
}

function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v }
  r.end = () => r
  return r
}
const profilActif = (o = {}) => ({ id: 'p1', account_user_id: PROD, member_user_id: MEMBRE,
                                   active: true, accepted_at: '2026-09-01', ...o })
const perms = (o = {}) => ({ profile_id: 'p1', property_scope: 'all', property_ids: [], property_refs: [],
                             reservations: 'none', menages: 'none', prestataires: 'none', messages: 'none',
                             avis: 'none', reglages: 'none', facturation: 'none', equipe: 'none', ...o })
const req = (o = {}) => ({ method: 'GET', headers: { authorization: 'Bearer tok' }, query: {}, body: {}, ...o })

// ─── grok : le relais IA etait grand ouvert ─────────────────────────────────

test('grok : SANS jeton -> 401, aucun appel a Claude', async () => {
  // ⚠ L'endpoint n'avait AUCUNE authentification : n'importe qui sur Internet
  // pouvait consommer la cle Claude de la plateforme.
  const etat = preparer({ user: null })
  const res = reponse()
  await require('../api/grok')({ method: 'POST', headers: {}, body: {
    messages: [{ role: 'user', content: 'salut' }] } }, res)
  assert.strictEqual(res.code, 401)
  assert.deepStrictEqual(etat.appels, [])
})

test('grok : jeton invalide -> 401', async () => {
  preparer({ user: null })
  const res = reponse()
  await require('../api/grok')(req({ method: 'POST', body: { messages: [{ role: 'user', content: 'x' }] } }), res)
  assert.strictEqual(res.code, 401)
})

test('grok : requete demesuree -> 400 (le cout par appel est borne)', async () => {
  preparer({ user: PROD })
  const res = reponse()
  await require('../api/grok')(req({ method: 'POST', body: {
    messages: [{ role: 'user', content: 'x'.repeat(250000) }] } }), res)
  assert.strictEqual(res.code, 400)
})

test('grok : messages absents -> 400', async () => {
  preparer({ user: PROD })
  const res = reponse()
  await require('../api/grok')(req({ method: 'POST', body: {} }), res)
  assert.strictEqual(res.code, 400)
})

// ─── serrures : le repli sur la cle plateforme ──────────────────────────────

test('seam : un compte SANS cle propre n\'emprunte PAS la cle plateforme', async () => {
  // ⚠ LA FUITE : `data?.seam_api_key || process.env.SEAM_API_KEY` faisait
  // partager un meme compte Seam a tous les hotes sans cle — devices/list leur
  // listait les serrures des uns et des autres, et access_codes/delete acceptait
  // n'importe quel code_id.
  process.env.SEAM_API_KEY = 'cle-plateforme'
  try {
    preparer({ user: PROD, cleSeam: { seam_api_key: null, seam_enabled: true } })
    const { getSeamKey } = require('../lib/providers/seam')
    assert.strictEqual(await getSeamKey(PROD), null)
  } finally { delete process.env.SEAM_API_KEY }
})

test('seam : la cle du compte est bien rendue quand elle existe', async () => {
  preparer({ user: PROD })
  const { getSeamKey } = require('../lib/providers/seam')
  assert.strictEqual(await getSeamKey(PROD), 'cle-du-compte')
})

test('seam : seam_enabled=false -> aucune cle', async () => {
  preparer({ user: PROD, cleSeam: { seam_api_key: 'cle-du-compte', seam_enabled: false } })
  const { getSeamKey } = require('../lib/providers/seam')
  assert.strictEqual(await getSeamKey(PROD), null)
})

test('serrures : compte sans cle -> 400, aucun appel a Seam', async () => {
  // Réglages V5, étape 3 : l'action est celle de la fiche du logement.
  process.env.SEAM_API_KEY = 'cle-plateforme'
  try {
    const etat = preparer({ user: PROD, cleSeam: { seam_api_key: null, seam_enabled: true } })
    const res = reponse()
    await require('../api/serrures')(req({ query: { action: 'logement', bien: BIEN_A.id } }), res)
    assert.strictEqual(res.code, 400)
    // Le MOTIF, pas seulement le statut : « Action non reconnue » rend 400 aussi.
    assert.deepStrictEqual(res.body, { error: 'Clé Seam non configurée' })
    assert.deepStrictEqual(etat.appels.filter(a => a.url.includes('getseam')), [])
  } finally { delete process.env.SEAM_API_KEY }
})

test('serrures : les codes d\'un logement demandent `reservations` EN ÉCRITURE sur ce logement — un membre en lecture est refusé avant Seam', async () => {
  // Décision de Thierry (9 décembre 2026) : « un membre qui peut modifier les
  // réservations de ce logement peut aussi voir et générer ses codes ». Un
  // code ouvre la porte : le LIRE demande l'écriture.
  for (const [action, methode] of [['logement', 'GET'], ['genererCode', 'POST'], ['supprimerCode', 'POST']]) {
    const etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: perms({ reservations: 'read', reglages: 'write' }) })
    const res = reponse()
    const r = methode === 'GET'
      ? req({ query: { action, bien: BIEN_A.id } })
      : req({ method: 'POST', body: { action, bien: BIEN_A.id, serrure: 'l1', code: 'c1' } })
    await require('../api/serrures')(r, res)
    assert.strictEqual(res.code, 403, action)
    assert.deepStrictEqual(etat.appels.filter(a => a.url.includes('getseam')), [], action)
  }
})

test('serrures : un membre AVEC `reservations` en écriture sur le logement l\'atteint — avec la clé du TITULAIRE (la délégation voulue)', async () => {
  const etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: perms({ reservations: 'write' }) })
  const res = reponse()
  await require('../api/serrures')(req({ query: { action: 'logement', bien: BIEN_A.id } }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body, { serrures: [] }, 'aucune serrure rattachée dans ce banc')
})

test('serrures : le logement d\'un AUTRE compte est refusé, et un logement absent de la demande aussi', async () => {
  preparer({ user: PROD })
  const tiers = reponse()
  await require('../api/serrures')(req({ query: { action: 'logement', bien: BIEN_TIERS.id } }), tiers)
  assert.ok([403, 404].includes(tiers.code), `logement d'un autre compte : ${tiers.code}`)
  const sans = reponse()
  await require('../api/serrures')(req({ query: { action: 'logement' } }), sans)
  assert.strictEqual(sans.code, 400)
})

test('serrures : les anciennes actions à identifiant d\'appareil libre sont RETIRÉES (Réglages V5, étape 3)', async () => {
  // `locks`, `codes`, `generateCode`, `deleteCode` prenaient un `device_id`
  // venu du client, borné par la seule clé Seam. Leur écran, /apps/serrures,
  // est un renvoi.
  for (const [action, methode] of [['locks', 'GET'], ['codes', 'GET'], ['generateCode', 'POST'], ['deleteCode', 'POST']]) {
    const etat = preparer({ user: PROD })
    const res = reponse()
    const r = methode === 'GET' ? req({ query: { action, lock_id: 'dev-1' } })
      : req({ method: 'POST', body: { action, lock_id: 'dev-1', code_id: 'abc', starts_at: 'x', ends_at: 'y' } })
    await require('../api/serrures')(r, res)
    assert.strictEqual(res.code, 400, action)
    assert.deepStrictEqual(res.body, { error: 'Action non reconnue' }, action)
    assert.deepStrictEqual(etat.appels.filter(a => a.url.includes('getseam')), [], action)
  }
})

// Le banc Seam du logement : une serrure en ligne (dev-boite) et une hors ligne
// (dev-porte), rattachées à La bulle ; une troisième, d'un autre logement.
const LIENS_BULLE = [
  { user_id: PROD, property_id: '209413', role: 'entree', locks: { id: 'lk-1', label: 'Porte', brand: 'igloohome', seam_device_id: 'dev-porte', user_id: PROD } },
  { user_id: PROD, property_id: '209413', role: 'boite', locks: { id: 'lk-2', label: 'Boîte', brand: 'nuki', seam_device_id: 'dev-boite', user_id: PROD } },
  { user_id: PROD, property_id: '777777', role: 'entree', locks: { id: 'lk-3', label: 'Ailleurs', brand: 'nuki', seam_device_id: 'dev-ailleurs', user_id: PROD } }
]
function seamBanc (cles, creations = []) {
  const json = (d, status = 200) => ({ ok: status < 400, status, json: async () => d, text: async () => JSON.stringify(d) })
  const CODES = {
    'c-porte': { access_code_id: 'c-porte', device_id: 'dev-porte', name: 'Marie', code: '1234', is_offline_access_code: true },
    'c-boite': { access_code_id: 'c-boite', device_id: 'dev-boite', name: 'Paul', code: '9876', is_offline_access_code: false }
  }
  return async (url, opts) => {
    if (!url.includes('getseam')) return null
    cles.push((opts && opts.headers && opts.headers.Authorization) || '')
    const u = new URL(url)
    if (u.pathname.endsWith('/devices/get')) {
      const id = u.searchParams.get('device_id')
      return json({ device: { device_id: id, properties: { locked: true, battery_level: 0.6 },
        capabilities_supported: id === 'dev-boite' ? ['online_access_codes'] : [] } })
    }
    if (u.pathname.endsWith('/access_codes/list')) {
      const id = u.searchParams.get('device_id')
      return json({ access_codes: Object.values(CODES).filter(c => c.device_id === id) })
    }
    if (u.pathname.endsWith('/access_codes/get')) {
      const c = CODES[u.searchParams.get('access_code_id')]
      return c ? json({ access_code: c }) : json({ error: { message: 'not found' } }, 404)
    }
    if (u.pathname.endsWith('/access_codes/delete')) return json({ ok: true })
    if (u.pathname.endsWith('/access_codes/create')) {
      const corps = JSON.parse((opts && opts.body) || '{}')
      creations.push(corps)
      return json({ access_code: { access_code_id: 'n1', device_id: corps.device_id, code: '4821', name: corps.name } })
    }
    return null
  }
}

test('serrures : lecture d\'un logement — Server-Timing compte les requêtes ET les appels Seam, réponse privée, aucun identifiant d\'appareil', async () => {
  const cles = []
  const etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: perms({ reservations: 'write' }), liens: LIENS_BULLE, fetchStub: seamBanc(cles) })
  const res = reponse()
  await require('../api/serrures')(req({ query: { action: 'logement', bien: BIEN_A.id } }), res)
  assert.strictEqual(res.code, 200)
  assert.match(String(res.entetes['cache-control']), /private/)
  assert.match(String(res.entetes['cache-control']), /no-store/)
  assert.match(String(res.entetes['server-timing']), /total;dur=\d+;desc="\d+ requêtes, 4 appels Seam"/)
  assert.deepStrictEqual(res.body.serrures.map(s => s.id), ['lk-1', 'lk-2'], 'la serrure d\'un autre logement n\'apparaît pas')
  assert.ok(!JSON.stringify(res.body).includes('dev-'), 'aucun identifiant d\'appareil Seam ne sort')
  assert.strictEqual(res.body.serrures[0].etat.hors_ligne, true)
  assert.strictEqual(res.body.serrures[1].etat.hors_ligne, false)
  assert.strictEqual(etat.appels.filter(a => a.url.includes('getseam')).length, 4)
  assert.ok(cles.length && cles.every(c => c === 'Bearer cle-du-compte'), 'la clé est celle du TITULAIRE du logement')
})

test('serrures : supprimer un code HORS LIGNE → 409, et rien n\'est supprimé chez Seam', async () => {
  const etat = preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: seamBanc([]) })
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'supprimerCode', bien: BIEN_A.id, serrure: 'lk-1', code: 'c-porte' } }), res)
  assert.strictEqual(res.code, 409)
  assert.deepStrictEqual(res.body, { error: 'hors_ligne' })
  assert.ok(!etat.appels.some(a => a.url.includes('/access_codes/delete')))
})

test('serrures : supprimer le code d\'une AUTRE serrure → 404, et rien n\'est supprimé', async () => {
  // c-boite est sur dev-boite ; on le désigne par la serrure lk-1 (dev-porte).
  const etat = preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: seamBanc([]) })
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'supprimerCode', bien: BIEN_A.id, serrure: 'lk-1', code: 'c-boite' } }), res)
  assert.strictEqual(res.code, 404)
  assert.ok(!etat.appels.some(a => a.url.includes('/access_codes/delete')))
})

test('serrures : supprimer un code en ligne de CETTE serrure → 200, un seul delete', async () => {
  const etat = preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: seamBanc([]) })
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'supprimerCode', bien: BIEN_A.id, serrure: 'lk-2', code: 'c-boite' } }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.appels.filter(a => a.url.includes('/access_codes/delete')).length, 1)
})

test('serrures : une méthode à contre-sens est refusée en 405, en-tête privé déjà posé', async () => {
  for (const [r, nom] of [[req({ method: 'POST', body: { action: 'logement', bien: BIEN_A.id } }), 'POST logement'],
                          [req({ query: { action: 'genererCode', bien: BIEN_A.id } }), 'GET genererCode']]) {
    preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: seamBanc([]) })
    const res = reponse()
    await require('../api/serrures')(r, res)
    assert.strictEqual(res.code, 405, nom)
    assert.match(String(res.entetes['cache-control']), /no-store/, nom)
  }
})

test('serrures : un membre limité à UN AUTRE logement est refusé en 403 sur les trois actions, sans appel Seam', async () => {
  // La promesse du §15.5 : « un membre limité à un logement ne touche plus aux
  // serrures des autres » (constat 12 de la relecture 1 : aucun test ne la tenait).
  const ailleurs = perms({ reservations: 'write', property_scope: 'selected',
    property_ids: ['00000000-0000-4000-8000-000000000999'], property_refs: ['555555'] })
  for (const [action, methode] of [['logement', 'GET'], ['genererCode', 'POST'], ['supprimerCode', 'POST']]) {
    const etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: ailleurs, liens: LIENS_BULLE, fetchStub: seamBanc([]) })
    const res = reponse()
    const r = methode === 'GET' ? req({ query: { action, bien: BIEN_A.id } })
      : req({ method: 'POST', body: { action, bien: BIEN_A.id, serrure: 'lk-2', code: 'c-boite', debut: new Date(Date.now() + 864e5).toISOString(), fin: new Date(Date.now() + 3 * 864e5).toISOString() } })
    await require('../api/serrures')(r, res)
    assert.strictEqual(res.code, 403, action)
    assert.deepStrictEqual(etat.appels.filter(a => a.url.includes('getseam')), [], action)
  }
})

test('serrures : générer un code traverse le VRAI fournisseur — appareil du cœur, nom suffixé, numéro rendu', async () => {
  // Le chemin api/serrures.js → lib/serrures/du-logement.js → lib/providers/seam.js
  // n'était exécuté par aucun test (constat 12).
  const creations = []
  const debut = new Date(Date.now() + 864e5).toISOString()
  const fin = new Date(Date.now() + 3 * 864e5).toISOString()
  preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: seamBanc([], creations) })
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'genererCode', bien: BIEN_A.id, serrure: 'lk-2', voyageur: 'Marie', debut, fin } }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body, { success: true, code: { id: 'n1', nom: 'Marie', code: '4821', debut, fin } })
  assert.strictEqual(creations.length, 1)
  assert.strictEqual(creations[0].device_id, 'dev-boite')
  assert.strictEqual(creations[0].name, 'Marie - HôteSmart')
  assert.strictEqual(creations[0].starts_at, debut)
  assert.strictEqual(creations[0].ends_at, fin)
})

test('serrures : une méthode à contre-sens rend 405 AVANT la lecture de la clé — même sur un compte sans clé', async () => {
  // Constat 7 : le 405 arrivait après `getSeamKey`, donc 400 « clé » sur un compte sans clé.
  preparer({ user: PROD, cleSeam: { seam_api_key: null, seam_enabled: true }, liens: LIENS_BULLE })
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'logement', bien: BIEN_A.id } }), res)
  assert.strictEqual(res.code, 405)
})

test('serrures : `Server-Timing` chronomètre et compte la requête ENTIÈRE (session, garde, clé, lecture)', () => {
  // Constat 6. Le banc ne passe pas par `fetch` pour Supabase : on tient la
  // forme — chrono pris en tête du handler, tout le traitement compté.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'api', 'serrures.js'), 'utf8')
  assert.match(src, /module\.exports = async \(req, res\) => \{\n  const t0 = Date\.now\(\)\n  await compterRequetes\(\(\) => gerer\(req, res, t0\)\)\n\}/)
  assert.match(src, /requetesJusquIci\(\)\} requêtes, \$\{resultat\.appelsSeam\} appels Seam/)
})

test('Q12 : un membre limité à La bulle ne voit ni n\'atteint une serrure rattachée AUSSI à un autre logement', async () => {
  // Scénario du constat 1 : la serrure d'un autre logement (dev-ailleurs)
  // rattachée en plus à La bulle.
  const liens = [...LIENS_BULLE, { user_id: PROD, property_id: '209413', role: 'entree', locks: LIENS_BULLE[2].locks }]
  const limite = perms({ reservations: 'write', property_scope: 'selected', property_ids: [BIEN_A.id], property_refs: ['209413'] })
  let etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: limite, liens, fetchStub: seamBanc([]) })
  let res = reponse()
  await require('../api/serrures')(req({ query: { action: 'logement', bien: BIEN_A.id } }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.serrures.map(s => s.id), ['lk-1', 'lk-2'])
  assert.ok(!etat.appels.some(a => a.url.includes('dev-ailleurs')), 'aucun appel Seam sur la serrure écartée')
  etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: limite, liens, fetchStub: seamBanc([]) })
  res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'genererCode', bien: BIEN_A.id, serrure: 'lk-3',
    debut: new Date(Date.now() + 864e5).toISOString(), fin: new Date(Date.now() + 3 * 864e5).toISOString() } }), res)
  assert.strictEqual(res.code, 404)
  assert.ok(!etat.appels.some(a => a.url.includes('getseam')))
  // Le titulaire, lui, garde la porte partagée.
  preparer({ user: PROD, liens, fetchStub: seamBanc([]) })
  res = reponse()
  await require('../api/serrures')(req({ query: { action: 'logement', bien: BIEN_A.id } }), res)
  assert.deepStrictEqual(res.body.serrures.map(s => s.id), ['lk-1', 'lk-2', 'lk-3'])
})

test('relecture 2, constat 6 : supprimer un code INCONNU de Seam → 404 ; une PANNE de Seam → 503 — par le vrai fournisseur', async () => {
  // La distinction repose sur `e.status`, posé par lib/providers/seam.js.
  let etat = preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: seamBanc([]) })
  let res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'supprimerCode', bien: BIEN_A.id, serrure: 'lk-2', code: 'c-inconnu' } }), res)
  assert.strictEqual(res.code, 404)
  assert.ok(!etat.appels.some(a => a.url.includes('/access_codes/delete')))
  const panne = async (url) => (url.includes('/access_codes/get')
    ? { ok: false, status: 500, json: async () => ({ error: { message: 'boom' } }), text: async () => '' } : null)
  etat = preparer({ user: PROD, liens: LIENS_BULLE, fetchStub: panne })
  res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'supprimerCode', bien: BIEN_A.id, serrure: 'lk-2', code: 'c-boite' } }), res)
  assert.strictEqual(res.code, 503)
  assert.deepStrictEqual(res.body, { error: 'seam' })
  assert.ok(!etat.appels.some(a => a.url.includes('/access_codes/delete')))
})

test('serrures : action inconnue -> 400', async () => {
  preparer({ user: PROD })
  const res = reponse()
  await require('../api/serrures')(req({ query: { action: 'nimporte' } }), res)
  assert.strictEqual(res.code, 400)
})

test('serrures : action heritee d\'Object.prototype -> 400', async () => {
  preparer({ user: PROD })
  const res = reponse()
  await require('../api/serrures')(req({ query: { action: 'constructor' } }), res)
  assert.strictEqual(res.code, 400)
})

test('serrures : saveConfig CREE la ligne quand elle n\'existe pas', async () => {
  // ⚠ `update` sur une ligne inexistante ne leve pas d'erreur : l'hote lisait
  // « enregistre » sans qu'aucune cle ne soit stockee. Mais refuser n'etait pas
  // la reponse : la ligne api_keys n'est creee que par beds24-setup et par sms,
  // donc un hote Channex sans SMS n'aurait JAMAIS pu enregistrer sa serrure.
  const etat = preparer({ user: AUTRE })   // aucune ligne api_keys pour ce compte
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'saveConfig', apiKey: 'x' } }), res)
  assert.strictEqual(res.code, 200)
  const ecr = etat.ecritures.find(e => e.table === 'api_keys')
  assert.ok(ecr, 'la ligne doit etre creee')
  assert.strictEqual(ecr.row.user_id, AUTRE, 'creee sur le compte de l\'appelant')
})

test('serrures : toggleConfig sans cle enregistree -> 409 (le front le lit)', async () => {
  preparer({ user: AUTRE })
  const res = reponse()
  await require('../api/serrures')(req({ method: 'POST', body: { action: 'toggleConfig', enabled: true } }), res)
  assert.strictEqual(res.code, 409)
})

test('garde : un provider_property_id porte par DEUX comptes -> 409, pas 503', async () => {
  // ⚠ `provider_property_id` n'est pas unique entre comptes. `.maybeSingle()`
  // echouait en PGRST116, transforme en 503 permanent : le kill switch et la
  // simulation devenaient inutilisables pour ces biens.
  preparerAmbigu()
  const { resoudreBien } = require('../lib/require-permission')
  const r = await resoudreBien('209413')
  assert.strictEqual(r.ambigu, true)
  assert.notStrictEqual(r.erreur, true, 'une ambiguite n\'est pas une panne')
})

// ─── property-automation : kill switch ──────────────────────────────────────

test('property-automation : bien d\'un AUTRE compte -> 403, aucune ecriture', async () => {
  const etat = preparer({ user: PROD })
  const res = reponse()
  await require('../api/property-automation')(req({ method: 'POST', body: {
    provider_property_id: BIEN_TIERS.provider_property_id, paused: true } }), res)
  assert.strictEqual(res.code, 403)
  assert.deepStrictEqual(etat.ecritures, [])
})

test('property-automation : membre sans droit reglages -> 403', async () => {
  const etat = preparer({ profil: profilActif(), permissions: perms({ reglages: 'read' }) })
  const res = reponse()
  await require('../api/property-automation')(req({ method: 'POST', body: {
    provider_property_id: BIEN_A.provider_property_id, paused: true } }), res)
  assert.strictEqual(res.code, 403)
  assert.deepStrictEqual(etat.ecritures, [])
})

test('property-automation : bien non materialise -> 409 explicite, pas 404', async () => {
  // Le message dit a l'hote d'attendre le cron ; un 404 lui laisserait croire a
  // une erreur de sa part.
  preparer({ user: PROD })
  const res = reponse()
  await require('../api/property-automation')(req({ method: 'POST', body: {
    provider_property_id: '777777', paused: true } }), res)
  assert.strictEqual(res.code, 409)
})

test('property-automation : titulaire -> bascule acceptee', async () => {
  const etat = preparer({ user: PROD })
  const res = reponse()
  await require('../api/property-automation')(req({ method: 'POST', body: {
    provider_property_id: BIEN_A.provider_property_id, paused: true } }), res)
  assert.notStrictEqual(res.code, 403)
  assert.ok(etat.ecritures.some(e => e.table === 'properties' && e.row.automation_paused === true))
})

test('property-automation : sans jeton -> 401', async () => {
  preparer({ user: null })
  const res = reponse()
  await require('../api/property-automation')({ method: 'GET', headers: {}, query: {}, body: {} }, res)
  assert.strictEqual(res.code, 401)
})

// ─── simulate ───────────────────────────────────────────────────────────────

test('simulate : bien d\'un AUTRE compte -> 403, aucune ecriture', async () => {
  const etat = preparer({ user: PROD })
  const res = reponse()
  await require('../api/simulate')(req({ method: 'POST', body: {
    message: 'bonjour', propertyId: BIEN_TIERS.provider_property_id } }), res)
  assert.strictEqual(res.code, 403)
  assert.deepStrictEqual(etat.ecritures, [])
})

test('simulate : membre sans droit messages -> 403', async () => {
  preparer({ profil: profilActif(), permissions: perms({ messages: 'read' }) })
  const res = reponse()
  await require('../api/simulate')(req({ method: 'POST', body: {
    message: 'bonjour', propertyId: BIEN_A.provider_property_id } }), res)
  assert.strictEqual(res.code, 403)
})

test('simulate : sans jeton -> 401', async () => {
  preparer({ user: null })
  const res = reponse()
  await require('../api/simulate')({ method: 'POST', headers: {}, query: {}, body: {
    message: 'x', propertyId: BIEN_A.id } }, res)
  assert.strictEqual(res.code, 401)
})

// ─── extract-kb ─────────────────────────────────────────────────────────────

test('extract-kb : un membre travaille sur SON compte, pas celui du titulaire', async () => {
  // Meme portee que serrures : sans identifiant de ressource, le compte cible est
  // l'appelant. Sa cle Beds24 n'existe pas -> 400, et rien n'est ecrit.
  const etat = preparer({ user: MEMBRE, profil: profilActif(), permissions: perms({ reglages: 'write' }) })
  const res = reponse()
  await require('../api/extract-kb')(req({ method: 'POST', body: {} }), res)
  assert.strictEqual(res.code, 400)
  assert.deepStrictEqual(etat.ecritures, [])
})

test('extract-kb : sans jeton -> 401', async () => {
  preparer({ user: null })
  const res = reponse()
  await require('../api/extract-kb')({ method: 'POST', headers: {}, query: {}, body: {} }, res)
  assert.strictEqual(res.code, 401)
})

// ─── menages ────────────────────────────────────────────────────────────────

test('menages : un membre ne voit pas le planning du compte auquel il appartient', async () => {
  // Collection : compte cible = appelant. Il n'a aucun bien, donc planning vide —
  // conséquence fonctionnelle assumee jusqu'a l'etape 5, pas une fuite.
  preparer({ user: MEMBRE, profil: profilActif(), permissions: perms({ menages: 'write' }) })
  const res = reponse()
  await require('../api/menages')(req({ method: 'GET' }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.properties, [])
  assert.deepStrictEqual(res.body.bookings, [])
})

test('menages : titulaire -> 200, aucun filtre de perimetre', async () => {
  const etat = preparer({ user: PROD })
  const res = reponse()
  await require('../api/menages')(req({ method: 'GET' }), res)
  assert.strictEqual(res.code, 200)
  assert.ok(!etat.filtresOr.some(f => f.table === 'properties' && /provider_property_id\.in/.test(f.expression)),
    'le titulaire ne doit pas etre filtre')
})

test('menages : sans jeton -> 401', async () => {
  preparer({ user: null })
  const res = reponse()
  await require('../api/menages')({ method: 'GET', headers: {}, query: {}, body: {} }, res)
  assert.strictEqual(res.code, 401)
})

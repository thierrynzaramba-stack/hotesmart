// tests/lecture-admin.test.js — la LECTURE ADMIN du super admin V1
// (lib/require-permission.js : `compteDemande`, `profilLectureAdmin`,
// `requirePermission`, `contexteDEcran`). Spec : docs/specs/spec-super-admin.md §3.
//
// ⚠ CE QUE CES TESTS GARDENT :
//  1. Le fondateur REGARDE le compte que nomme `X-Compte`, en lecture, sur
//     tous les domaines ;
//  2. il n'y ÉCRIT JAMAIS : toute garde `write` et le domaine `titulaire`
//     refusent en 403 ;
//  3. sans l'en-tête, il n'obtient RIEN de plus qu'avant ; avec l'en-tête sur
//     A, un bien de B reste refusé ;
//  4. un autre appelant avec le même en-tête reste refusé ;
//  5. une panne Auth est un 503, jamais un accès, jamais un refus muet ;
//  6. un profil RÉEL l'emporte toujours sur la lecture admin.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

const FONDATEUR = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const HOTE_A = '76dd9e9e-ec14-429f-a806-0deacb5f01e4'
const HOTE_B = '18920ead-f936-4e26-b62e-9a5f52b5e657'
const INTRUS = '5a5a5a5a-0000-4000-8000-000000000009'
const EMAIL = 'fondateur@exemple.test'

const BIEN_A = { id: 'aa000000-0000-4000-8000-000000000001', user_id: HOTE_A, name: 'Chez A', provider: 'channex', provider_property_id: 'ref-a' }
const BIEN_B = { id: 'bb000000-0000-4000-8000-000000000001', user_id: HOTE_B, name: 'Chez B', provider: 'channex', provider_property_id: 'ref-b' }

const EMAILS = { [FONDATEUR]: EMAIL, [INTRUS]: 'intrus@exemple.test', [HOTE_A]: 'a@exemple.test' }

function charger ({ user = FONDATEUR, profils = [], permissions = [], panneAuth = false, founderEmail = EMAIL } = {}) {
  const appels = { getUserById: 0 }
  const client = {
    auth: {
      getUser: async () => (user ? { data: { user: { id: user, email: EMAILS[user] } }, error: null } : { data: null, error: { message: 'invalide' } }),
      admin: {
        getUserById: async (id) => {
          appels.getUserById++
          if (panneAuth) return { data: null, error: { message: 'Auth indisponible' } }
          return { data: { user: { id, email: EMAILS[id] || null } }, error: null }
        }
      }
    },
    from (nom) {
      const q = {
        _f: {},
        select () { return q },
        eq (c, v) { q._f[c] = v; return q },
        or (expr) { q._or = expr; return q },
        then (ok, ko) {
          // La branche TEXTE de resoudreBien (référence provider).
          if (nom === 'properties') {
            const ors = String(q._or || '')
            const v = (ors.match(/(^|,)provider_property_id\.eq\.([^,]+)/) || [])[2]
            return Promise.resolve({ data: [BIEN_A, BIEN_B].filter(b => b.provider_property_id === v), error: null }).then(ok, ko)
          }
          return Promise.resolve({ data: [], error: null }).then(ok, ko)
        },
        maybeSingle: async () => {
          if (nom === 'properties') {
            const ors = String(q._or || '')
            const id = (ors.match(/(^|,)id\.eq\.([^,]+)/) || [])[2]
            return { data: [BIEN_A, BIEN_B].find(b => b.id === id) || null, error: null }
          }
          if (nom === 'profiles') {
            const p = profils.find(x => x.account_user_id === q._f.account_user_id && x.member_user_id === q._f.member_user_id)
            return { data: p || null, error: null }
          }
          if (nom === 'profile_permissions') {
            return { data: permissions.find(x => x.profile_id === q._f.profile_id) || null, error: null }
          }
          return { data: null, error: null }
        }
      }
      return q
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  delete require.cache[require.resolve('../lib/require-permission')]
  // `null` : la variable ABSENTE (un `undefined` prendrait la valeur par défaut).
  if (founderEmail === null) delete process.env.FOUNDER_EMAIL
  else process.env.FOUNDER_EMAIL = founderEmail
  return { mod: require('../lib/require-permission'), appels }
}

const req = (h = {}, method = 'GET') => ({ method, headers: { authorization: 'Bearer tok', ...h }, query: {} })
function reponse () {
  const r = { code: null, body: null, entetes: {}, headersSent: false }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v }
  r.status = (c) => { r.code = c; return r }
  r.json = (b) => { r.body = b; r.headersSent = true; return r }
  return r
}

// ─── 1. Le fondateur regarde, en lecture ────────────────────────────────────

test('fondateur + X-Compte = A, collection en lecture : accordé, sur A, droits LECTURE', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(g.ok, true)
  assert.equal(g.accountUserId, HOTE_A)
  assert.equal(g.contexte.permissions.reservations, 'read')
  assert.equal(g.contexte.profil.lecture_admin, true)
  const P = require('../lib/permissions')
  assert.equal(P.peutEcrire(g.contexte, 'reservations'), false, 'aucune écriture, même calculée à part')
  assert.equal(P.refsDuPerimetre(g.contexte), null, 'tout le compte, sans restriction de biens')
})

test('fondateur + X-Compte = A, bien de A désigné : accordé en lecture', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', bien: BIEN_A.id, bienRequis: true })
  assert.equal(g.ok, true)
  assert.equal(g.accountUserId, HOTE_A)
})

// ─── 2. Il n'écrit jamais ───────────────────────────────────────────────────

for (const domaine of ['reservations', 'messages', 'menages', 'reglages', 'avis', 'prestataires', 'equipe', 'facturation']) {
  test(`fondateur en lecture admin : écriture « ${domaine} » refusée en 403`, async () => {
    const { mod } = charger()
    const res = reponse()
    const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine, niveau: 'write', compteDelegue: true })
    assert.equal(g.ok, false)
    assert.equal(res.code, 403)
  })
}

test('fondateur en lecture admin : écriture sur un BIEN de A refusée en 403', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'write', bien: BIEN_A.id, bienRequis: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
})

test('fondateur en lecture admin : domaine `titulaire` refusé, avec ou sans bien', async () => {
  const { mod } = charger()
  const r1 = reponse()
  assert.equal((await mod.requirePermission(req({ 'x-compte': HOTE_A }), r1, { domaine: 'titulaire', compteDelegue: true })).ok, false)
  assert.equal(r1.code, 403)
  const r2 = reponse()
  assert.equal((await mod.requirePermission(req({ 'x-compte': HOTE_A }), r2, { domaine: 'titulaire', bien: BIEN_A.id, bienRequis: true })).ok, false)
  assert.equal(r2.code, 403)
})

// ─── 3. Rien de plus sans l'en-tête, rien hors du compte nommé ──────────────

test('fondateur SANS X-Compte : un bien de A reste refusé (rien de changé), sans appel Auth', async () => {
  const { mod, appels } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req(), res, { domaine: 'reservations', niveau: 'read', bien: BIEN_A.id, bienRequis: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
  assert.equal(appels.getUserById, 0)
})

test('fondateur + X-Compte = A : un bien de B reste refusé', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', bien: BIEN_B.id, bienRequis: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
})

test('fondateur + X-Compte = A : un bien de B désigné par sa RÉFÉRENCE reste refusé', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', bien: 'ref-b', bienRequis: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
})

test('fondateur + X-Compte = son propre compte : titulaire, comme avant', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': FONDATEUR }), res, { domaine: 'reservations', niveau: 'write', compteDelegue: true })
  assert.equal(g.ok, true)
  assert.equal(g.accountUserId, FONDATEUR)
})

// ─── 4. Un autre appelant avec le même en-tête ──────────────────────────────

test('un intrus + X-Compte = A : refusé en 403, comme avant', async () => {
  const { mod } = charger({ user: INTRUS })
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
  const res2 = reponse()
  const g2 = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res2, { domaine: 'reservations', niveau: 'read', bien: BIEN_A.id, bienRequis: true })
  assert.equal(g2.ok, false)
  assert.equal(res2.code, 403)
})

test('FOUNDER_EMAIL absent : personne n’a la lecture admin, sans appel Auth', async () => {
  const { mod, appels } = charger({ founderEmail: null })
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
  assert.equal(appels.getUserById, 0)
})

test('un X-Compte mal formé reste refusé, même pour le fondateur', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': 'pas-un-uuid' }), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403)
})

// ─── 5. Une panne Auth est un 503 ───────────────────────────────────────────

test('panne Auth pendant la vérification du fondateur (e-mail inconnu) : 503, jamais un accès', async () => {
  // `userId` fourni par l'endpoint (session déjà vérifiée ailleurs) : l'e-mail
  // n'est pas connu, il faut le demander à Auth — et Auth est en panne.
  const { mod } = charger({ panneAuth: true })
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true, userId: FONDATEUR })
  assert.equal(g.ok, false)
  assert.equal(res.code, 503)
})

test('constat 5 : e-mail de session connu -> aucun appel Auth admin, même pour refuser un intrus', async () => {
  const { mod, appels } = charger({ user: INTRUS, panneAuth: true })
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403, "une panne d'Auth admin ne transforme pas le refus en 503")
  assert.equal(appels.getUserById, 0)
})

// ─── 6. Un profil réel l'emporte ────────────────────────────────────────────

test('le fondateur MEMBRE RÉEL de A en écriture garde ses droits réels (pas la lecture admin)', async () => {
  const profil = { id: 'p1', account_user_id: HOTE_A, member_user_id: FONDATEUR, active: true, accepted_at: '2026-09-01' }
  const perms = { profile_id: 'p1', property_scope: 'all', property_ids: [], property_refs: [], reservations: 'write' }
  const { mod } = charger({ profils: [profil], permissions: [perms] })
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }), res, { domaine: 'reservations', niveau: 'write', compteDelegue: true })
  assert.equal(g.ok, true)
  assert.notEqual(g.contexte.profil.lecture_admin, true)
})

// ─── 7. L'écran (contexteDEcran) ────────────────────────────────────────────

test('contexteDEcran : fondateur + X-Compte = A -> contexte en lecture sur A', async () => {
  const { mod, appels } = charger()
  const res = reponse()
  const c = await mod.contexteDEcran(req({ 'x-compte': HOTE_A }), res)
  assert.equal(c.ok, true)
  assert.equal(c.accountUserId, HOTE_A)
  const P = require('../lib/permissions')
  assert.equal(P.peutLire(c.contexte, 'messages'), true)
  assert.equal(P.peutEcrire(c.contexte, 'messages'), false)
  assert.equal(appels.getUserById, 0, "l'e-mail de la session suffit : aucun appel Auth admin")
  assert.equal(c.lectureAdmin, true)
})

test('contexteDEcran : un intrus + X-Compte = A -> 403', async () => {
  const { mod } = charger({ user: INTRUS })
  const res = reponse()
  const c = await mod.contexteDEcran(req({ 'x-compte': HOTE_A }), res)
  assert.equal(c.ok, false)
  assert.equal(res.code, 403)
})

test('contexteDEcran : un intrus sans profil n’entraîne aucun appel Auth admin (Auth en panne : 403, pas 503)', async () => {
  const { mod, appels } = charger({ user: INTRUS, panneAuth: true })
  const res = reponse()
  const c = await mod.contexteDEcran(req({ 'x-compte': HOTE_A }), res)
  assert.equal(c.ok, false)
  assert.equal(res.code, 403)
  assert.equal(appels.getUserById, 0)
})

// ─── 8. Constat 1 de la review : la MÉTHODE, en plus du niveau ──────────────

for (const methode of ['POST', 'PUT', 'PATCH', 'DELETE']) {
  test(`constat 1 : lecture admin + ${methode} sur une garde \`read\` -> 403 « Lecture seule »`, async () => {
    const { mod } = charger()
    const res = reponse()
    const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }, methode), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
    assert.equal(g.ok, false)
    assert.equal(res.code, 403)
    assert.deepEqual(res.body, { error: 'Lecture seule' })
  })
  test(`constat 1 : lecture admin + ${methode} sur un bien de A en \`read\` -> 403`, async () => {
    const { mod } = charger()
    const res = reponse()
    const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }, methode), res, { domaine: 'reservations', niveau: 'read', bien: BIEN_A.id, bienRequis: true })
    assert.equal(g.ok, false)
    assert.equal(res.code, 403)
  })
  test(`constat 2 : contexteDEcran en lecture admin + ${methode} -> 403 « Lecture seule »`, async () => {
    const { mod } = charger()
    const res = reponse()
    const c = await mod.contexteDEcran(req({ 'x-compte': HOTE_A }, methode), res)
    assert.equal(c.ok, false)
    assert.equal(res.code, 403)
    assert.deepEqual(res.body, { error: 'Lecture seule' })
  })
}

test('constat 1 : HEAD passe comme GET, et la garde le DIT (`lectureAdmin`)', async () => {
  const { mod } = charger()
  const res = reponse()
  const g = await mod.requirePermission(req({ 'x-compte': HOTE_A }, 'HEAD'), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(g.ok, true)
  assert.equal(g.lectureAdmin, true)
})

test('constat 1 : un intrus en POST garde son refus ordinaire (il n’apprend pas « lecture seule »)', async () => {
  const { mod } = charger({ user: INTRUS })
  const res = reponse()
  await mod.requirePermission(req({ 'x-compte': HOTE_A }, 'POST'), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
  assert.equal(res.code, 403)
  assert.deepEqual(res.body, { error: 'Droits insuffisants sur ce compte' })
})

test('constat 4 (review 2) : un intrus en POST sur un BIEN de A garde « Droits insuffisants »', async () => {
  // Le chemin `bien` : `compteDemande` n'est pas appelé, c'est l'étape 5 qui
  // tranche — l'identité doit y être jugée AVANT la méthode.
  const { mod } = charger({ user: INTRUS })
  const res = reponse()
  await mod.requirePermission(req({ 'x-compte': HOTE_A }, 'POST'), res, { domaine: 'reservations', niveau: 'read', bien: BIEN_A.id, bienRequis: true })
  assert.equal(res.code, 403)
  assert.deepEqual(res.body, { error: 'Droits insuffisants' })
})

test('constat 6 (review 2) : une méthode ABSENTE n’est pas un GET', async () => {
  const { mod } = charger()
  for (const methode of [undefined, null, '']) {
    // Construite à la main : le `req()` du fichier remplacerait `undefined` par GET.
    const brut = () => ({ method: methode, headers: { authorization: 'Bearer tok', 'x-compte': HOTE_A }, query: {} })
    const res = reponse()
    const g = await mod.requirePermission(brut(), res, { domaine: 'reservations', niveau: 'read', compteDelegue: true })
    assert.equal(g.ok, false, `méthode ${JSON.stringify(methode)}`)
    assert.equal(res.code, 403)
    const res2 = reponse()
    assert.equal((await mod.contexteDEcran(brut(), res2)).ok, false)
  }
})

test('constat 5 (review 2) : verifierSession puis requirePermission({ userId }) — l’e-mail est réutilisé', async () => {
  // Comme api/menages.js : la session d'abord, la garde ensuite avec `userId`.
  const { mod, appels } = charger({ user: INTRUS, panneAuth: true })
  const r = req({ 'x-compte': HOTE_A })
  const id = await mod.verifierSession(r, reponse())
  const res = reponse()
  const g = await mod.requirePermission(r, res, { domaine: 'menages', niveau: 'read', compteDelegue: true, userId: id })
  assert.equal(g.ok, false)
  assert.equal(res.code, 403, 'Auth admin en panne : toujours 403, pas 503')
  assert.equal(appels.getUserById, 0)
  // Et le fondateur, par le même chemin, est reconnu sans appel Auth admin.
  const f = charger()
  const rf = req({ 'x-compte': HOTE_A })
  const idf = await f.mod.verifierSession(rf, reponse())
  const gf = await f.mod.requirePermission(rf, reponse(), { domaine: 'menages', niveau: 'read', compteDelegue: true, userId: idf })
  assert.equal(gf.ok, true)
  assert.equal(f.appels.getUserById, 0)
})

test('un titulaire sur son propre compte n’a pas `lectureAdmin`', async () => {
  const { mod } = charger({ user: HOTE_A })
  const res = reponse()
  const g = await mod.requirePermission(req({}, 'POST'), res, { domaine: 'reservations', niveau: 'write' })
  assert.equal(g.ok, true)
  assert.equal(g.lectureAdmin, false)
})

// ─── 9. Constat 4 : un profil RÉEL inactif reste un refus ───────────────────

for (const [cas, profil] of [
  ['désactivé', { id: 'p9', account_user_id: HOTE_A, member_user_id: FONDATEUR, active: false, accepted_at: '2026-09-01' }],
  ['invitation en attente', { id: 'p9', account_user_id: HOTE_A, member_user_id: FONDATEUR, active: true, accepted_at: null }]
]) {
  test(`constat 4 : fondateur avec un profil réel ${cas} sur A -> 403 partout`, async () => {
    const { mod } = charger({ profils: [profil], permissions: [{ profile_id: 'p9', property_scope: 'all', reservations: 'write' }] })
    const r1 = reponse()
    assert.equal((await mod.requirePermission(req({ 'x-compte': HOTE_A }), r1, { domaine: 'reservations', niveau: 'read', compteDelegue: true })).ok, false)
    assert.equal(r1.code, 403)
    const r2 = reponse()
    assert.equal((await mod.contexteDEcran(req({ 'x-compte': HOTE_A }), r2)).ok, false)
    assert.equal(r2.code, 403)
  })
}

// ─── 10. Constat 3 : `compteDemande` hors des gardes (api/grok.js) ──────────

test('constat 3 : compteDemande sans option refuse le fondateur (l’appel IA reste imputé à lui)', async () => {
  const { mod } = charger()
  const d = await mod.compteDemande(req({ 'x-compte': HOTE_A }), FONDATEUR)
  assert.deepEqual(d, { refus: true })
})

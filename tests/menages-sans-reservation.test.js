// tests/menages-sans-reservation.test.js
// Le menage pose par l'hote, sans reservation : controle, supplementaire,
// controle qualite (spec docs/specs/spec-menage-sans-reservation.md ;
// decisions de Thierry des 30 novembre et 1er decembre 2026).
//
// Trois gestes, l'hote seul (`api/menages.js`) : creer, modifier, supprimer.
// ⚠ LES DATES SUIVENT L'HORLOGE : l'endpoint lit le jour de Paris pour refuser
// le passe. Regle du depot : dates relatives si le test lit l'horloge.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')

const PROD = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const REGINA = 'aaaa1111-1111-4111-8111-111111111111'
const ANNA = 'bbbb2222-2222-4222-8222-222222222222'
const HOTE = 'hote-5d0b9c1e-0000-4000-8000-000000000042'

// Le jour de Paris decale de `n` jours — la MEME regle que l'endpoint.
function jourParis (n = 0) {
  const d = new Date(Date.now() + n * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

function preparer ({ user = PROD, profil = null, permissions = null,
                     bien = { name: 'La bulle', archive_le: null },
                     prestataires = {
                       [REGINA]: { id: REGINA, first_name: 'Régina', active: true, pwa_token: 'tk-regina' },
                       [ANNA]: { id: ANNA, first_name: 'Anna', active: true, pwa_token: 'tk-anna' }
                     },
                     liens = { 'tk-regina': { property_ids: [] }, 'tk-anna': { property_ids: ['209413'] } },
                     menage = { id: 'mh', provider_id: REGINA, status: 'accepted', type: 'controle' },
                     faits = [], erreurInsert = null, erreurNote = null,
                     // Les relectures de la cle (`limit` sur `menages`), dans l'ordre.
                     vus = [] } = {}) {
  let lectureCle = 0
  const etat = { inseres: [], majs: [], notes: [], notesDeplacees: [], journal: [], notifs: [], retraits: [], lus: [] }
  const client = {
    auth: { getUser: async () => (user ? { data: { user: { id: user } }, error: null }
                                       : { data: null, error: { message: 'x' } }) },
    from (table) {
      const a = { table, f: {} }
      etat.lus.push(a)
      const chain = {
        select () { return chain },
        eq (c, v) { a.f[c] = v; return chain },
        in () { return chain }, is () { return chain }, not () { return chain },
        neq () { return chain }, gte () { return chain }, lte () { return chain },
        order () { return chain }, like () { return chain },
        limit () {
          if (table === 'menage_done') return Promise.resolve({ data: faits, error: null })
          if (table === 'menages') return Promise.resolve({ data: vus[lectureCle++] || [], error: null })
          return Promise.resolve({ data: [], error: null })
        },
        insert (row) {
          if (table === 'menages') {
            etat.inseres.push(row)
            return { select: () => ({ single: async () => erreurInsert
              ? { data: null, error: erreurInsert } : { data: { id: 'm-neuf' }, error: null } }) }
          }
          if (table === 'menage_assignment_log') etat.journal.push(row)
          return Promise.resolve({ error: null })
        },
        upsert (row) {
          if (table === 'menage_comments') etat.notes.push(row)
          return Promise.resolve({ error: erreurNote })
        },
        update (row) {
          const u = { table, row, f: {} }
          const c2 = {
            eq (c, v) {
              u.f[c] = v
              if (table === 'menages' && c === 'id') { etat.majs.push(u); return Promise.resolve({ error: null }) }
              if (table === 'menage_comments' && Object.keys(u.f).length === 3) {
                etat.notesDeplacees.push(u); return Promise.resolve({ error: null })
              }
              return c2
            }
          }
          return c2
        },
        maybeSingle () {
          if (table === 'profiles') {
            if (a.f.id) return Promise.resolve({ data: prestataires[a.f.id] || null, error: null })
            return Promise.resolve({ data: profil, error: null })
          }
          if (table === 'profile_permissions') return Promise.resolve({ data: permissions, error: null })
          if (table === 'properties') return Promise.resolve({ data: bien, error: null })
          if (table === 'public_tokens') return Promise.resolve({ data: liens[a.f.token] || null, error: null })
          if (table === 'menages') return Promise.resolve({ data: menage, error: null })
          return Promise.resolve({ data: null, error: null })
        },
        then (ok, ko) { return Promise.resolve({ data: [], error: null }).then(ok, ko) }
      }
      return chain
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of ['../lib/require-permission', '../lib/permissions', '../api/menages',
                     '../lib/cleaning/notifier-prestataire']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  const absNotif = require.resolve(path.join(__dirname, '..', 'lib/cleaning/notifier-prestataire.js'))
  const mnotif = new Module(absNotif)
  mnotif.exports = {
    notifierAssignation: async (o) => { etat.notifs.push({ ...o, majsAvant: etat.majs.length, insAvant: etat.inseres.length }); return { push: 1, sms: false, email: false } },
    notifierProposition: async () => ({ push: 0, sms: false, email: false }),
    notifierRetrait: async (o) => { etat.retraits.push({ ...o, majsAvant: etat.majs.length }); return { push: 1, sms: false, email: false } }
  }
  mnotif.loaded = true
  require.cache[absNotif] = mnotif
  return { handler: require('../api/menages'), etat }
}

function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v }
  r.json = b => { r.body = b; return r }
  return r
}
const poster = async (handler, body, entetes = {}) => {
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer x', ...entetes }, query: {}, body }, res)
  return res
}
const MEMBRE_PROFIL = { id: 'pr1', account_user_id: PROD, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' }
const CREER = (o = {}) => ({ action: 'creer_hote', property_id: '209413', departure_date: jourParis(2),
  provider_id: REGINA, type: 'controle_qualite', consigne: 'Verifier le jacuzzi', ...o })

// ─── CRÉER ─────────────────────────────────────────────────────────────────

test('créer : le ménage naît PORTÉ par la personne choisie, dans l’état qu’écrit « Assigner »', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, CREER())
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  const row = etat.inseres[0]
  assert.ok(String(row.booking_id).startsWith('hote-'), 'identité synthétique, jamais une référence provider')
  assert.strictEqual(row.status, 'accepted')
  assert.strictEqual(row.assigned_by, 'manual', 'le moteur ne touche pas un verrou manuel')
  assert.strictEqual(row.provider_id, REGINA)
  assert.strictEqual(row.type, 'controle_qualite')
  assert.strictEqual(row.user_id, PROD)
  assert.ok(row.accepted_at)
  assert.strictEqual(res.body.booking_id, row.booking_id)
})

test('créer : deux ménages du même jour ont deux identités', async () => {
  const { handler, etat } = preparer()
  await poster(handler, CREER())
  await poster(handler, CREER({ type: 'supplementaire' }))
  assert.notStrictEqual(etat.inseres[0].booking_id, etat.inseres[1].booking_id)
})

test('créer : la consigne est LA NOTE du ménage, sur son identité', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, CREER())
  assert.strictEqual(etat.notes.length, 1)
  const n = etat.notes[0]
  assert.strictEqual(n.booking_id, res.body.booking_id)
  assert.strictEqual(n.departure_date, jourParis(2))
  assert.strictEqual(n.property_id, '209413')
  assert.strictEqual(n.comment, 'Verifier le jacuzzi')
  assert.strictEqual(res.body.consigne, true)
})

test('créer : sans consigne, aucune note n’est écrite', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, CREER({ consigne: '   ' }))
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.inseres.length, 1, 'le ménage est créé')
  assert.strictEqual(etat.notes.length, 0)
})

test('créer : une consigne non enregistrée se DIT, et le ménage reste (le recréer en ferait deux)', async () => {
  const { handler, etat } = preparer({ erreurNote: { message: 'timeout' } })
  const res = await poster(handler, CREER())
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.consigne, false)
  assert.strictEqual(etat.inseres.length, 1)
})

test('créer : elle est prévenue APRÈS l’écriture, avec l’étiquette', async () => {
  const { handler, etat } = preparer()
  await poster(handler, CREER())
  assert.strictEqual(etat.notifs.length, 1)
  const n = etat.notifs[0]
  assert.strictEqual(n.providerId, REGINA)
  assert.strictEqual(n.insAvant, 1, 'prévenue après la création')
  assert.strictEqual(n.nature.sms, 'controle qualite')
  assert.strictEqual(n.nature.texte, 'contrôle qualité')
  assert.strictEqual(n.propertyName, 'La bulle')
  assert.ok(etat.journal.some(l => l.event === 'manual_assign' && l.actor === 'host' && l.to_provider_id === REGINA))
})

test('créer : la personne est OBLIGATOIRE (décision du 1er décembre)', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, CREER({ provider_id: null }))
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.error, 'Choisissez la personne')
  assert.strictEqual(etat.inseres.length, 0)
})

test('créer : un type inconnu est refusé', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, CREER({ type: 'grand_menage' }))
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.error, 'Type de ménage inconnu')
  assert.strictEqual(etat.inseres.length, 0)
})

test('créer : un jour PASSÉ est refusé, aujourd’hui est accepté', async () => {
  const p1 = preparer()
  assert.strictEqual((await poster(p1.handler, CREER({ departure_date: jourParis(-1) }))).code, 400)
  assert.strictEqual(p1.etat.inseres.length, 0)
  const p2 = preparer()
  assert.strictEqual((await poster(p2.handler, CREER({ departure_date: jourParis(0) }))).code, 200)
})

test('créer : un logement ARCHIVÉ ne reçoit plus de ménage', async () => {
  const { handler, etat } = preparer({ bien: { name: 'Colomiers', archive_le: '2026-11-01' } })
  assert.strictEqual((await poster(handler, CREER())).code, 409)
  assert.strictEqual(etat.inseres.length, 0)
})

test('créer : une personne dont le lien ne COUVRE PAS ce logement est refusée — elle ne le verrait pas', async () => {
  const { handler, etat } = preparer({ liens: { 'tk-regina': { property_ids: ['999'] } } })
  const res = await poster(handler, CREER())
  assert.strictEqual(res.code, 400)
  assert.match(res.body.error, /pas accès/)
  assert.strictEqual(etat.inseres.length, 0)
})

test('créer : un lien « tous les biens » (liste vide) couvre ce logement', async () => {
  const { handler } = preparer({ liens: { 'tk-regina': { property_ids: [] } } })
  assert.strictEqual((await poster(handler, CREER())).code, 200)
})

test('créer : une prestataire désactivée, inconnue, ou sans lien est refusée', async () => {
  for (const [prestataires, motif] of [
    [{ [REGINA]: { id: REGINA, first_name: 'Régina', active: false, pwa_token: 'tk-regina' } }, /désactivé/],
    [{}, /^Prestataire inconnu$/],
    [{ [REGINA]: { id: REGINA, first_name: 'Régina', active: true, pwa_token: null } }, /pas accès/]
  ]) {
    const { handler, etat } = preparer({ prestataires })
    const res = await poster(handler, CREER())
    assert.strictEqual(res.code, 400)
    assert.match(res.body.error, motif)
    assert.strictEqual(etat.inseres.length, 0)
  }
})

test('créer : la colonne `type` absente (migration pas collée) se DIT en 503', async () => {
  // ⚠ C'EST `PGRST204` QU'UN INSERT REND, pas 42703 (review 1, constat 5 ; même
  // constat que lib/record-message.js). Le test injectait 42703 et passait pour
  // une raison qui n'était pas la sienne.
  const { handler } = preparer({ erreurInsert: { code: 'PGRST204',
    message: "Could not find the 'type' column of 'menages' in the schema cache" } })
  const res = await poster(handler, CREER())
  assert.strictEqual(res.code, 503)
  assert.match(res.body.error, /pas encore disponible/)
})

test('créer : la CLÉ du formulaire fait l\'identité — un second clic retombe sur le même ménage, sans second SMS', async () => {
  const CLE = '0f8e3a9c-1b2d-4c5e-8f70-123456789abc'
  const p1 = preparer()
  const r1 = await poster(p1.handler, CREER({ cle: CLE }))
  assert.strictEqual(r1.code, 200)
  assert.strictEqual(p1.etat.inseres[0].booking_id, 'hote-' + CLE)
  // Le même geste rejoué : la clé est déjà en base, sur ce bien et ce jour.
  // ⚠ ON DIT CE QUI EST EN BASE (review 2, constat 2) : la personne a changé
  // entre les deux essais, la réponse nomme celle qui porte vraiment le ménage.
  const ligne = { property_id: '209413', departure_date: jourParis(2), provider_id: ANNA, type: 'controle', status: 'accepted' }
  const p2 = preparer({ vus: [[ligne]] })
  const r2 = await poster(p2.handler, CREER({ cle: CLE }))
  assert.strictEqual(r2.code, 200)
  assert.strictEqual(r2.body.deja, true)
  assert.strictEqual(r2.body.booking_id, 'hote-' + CLE)
  assert.strictEqual(r2.body.provider_id, ANNA)
  assert.strictEqual(r2.body.prenom, 'Anna')
  assert.strictEqual(r2.body.type, 'controle')
  assert.strictEqual(r2.body.notification, null, 'on ne sait pas si le premier SMS est parti : on le dit')
  assert.strictEqual(p2.etat.inseres.length, 0, 'rien de créé')
  assert.strictEqual(p2.etat.notifs.length, 0, 'pas de second SMS')
  assert.strictEqual(p2.etat.journal.length, 0)
  assert.strictEqual(p2.etat.notes.length, 1, 'la consigne se rejoue : le premier essai a pu mourir avant elle')
  assert.strictEqual(r2.body.consigne, true)
})

test('créer : une clé déjà vue sur un AUTRE logement ou un AUTRE jour est refusée — jamais deux ménages pour une clé', async () => {
  // Review 2, constat 1 : `menages_identite` porte le bien et le jour. Sans
  // cette relecture, deux ménages auraient partagé le même `booking_id`, et
  // leurs consignes, leurs « faits » côté PWA et leurs notes se seraient mêlés.
  const CLE = '0f8e3a9c-1b2d-4c5e-8f70-123456789abc'
  for (const ailleurs of [{ property_id: '169567', departure_date: jourParis(2) },
                          { property_id: '209413', departure_date: jourParis(5) }]) {
    const { handler, etat } = preparer({ vus: [[{ ...ailleurs, provider_id: REGINA, type: 'controle', status: 'accepted' }]] })
    const res = await poster(handler, CREER({ cle: CLE }))
    assert.strictEqual(res.code, 409, JSON.stringify(ailleurs))
    assert.strictEqual(etat.inseres.length + etat.notes.length + etat.notifs.length, 0)
  }
})

test('créer : deux clics simultanés — la base tranche (23505), et on relit la ligne retenue', async () => {
  const CLE = '0f8e3a9c-1b2d-4c5e-8f70-123456789abc'
  const ligne = { property_id: '209413', departure_date: jourParis(2), provider_id: REGINA, type: 'controle_qualite', status: 'accepted' }
  const { handler, etat } = preparer({ vus: [[], [ligne]],
    erreurInsert: { code: '23505', message: 'duplicate key value violates unique constraint "menages_identite"' } })
  const res = await poster(handler, CREER({ cle: CLE }))
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.deja, true)
  assert.strictEqual(etat.notifs.length + etat.journal.length, 0)
})

test('créer : une clé qui n\'est pas un UUID est ignorée (jamais une identité choisie par le client)', async () => {
  const { handler, etat } = preparer()
  await poster(handler, CREER({ cle: 'b1' }))
  assert.match(etat.inseres[0].booking_id, /^hote-[0-9a-f-]{36}$/)
  assert.notStrictEqual(etat.inseres[0].booking_id, 'hote-b1')
})

test('créer : la CONSIGNE garde le droit de la note — `menages: write` (review 1, constat 11)', async () => {
  const membre = { user: MEMBRE, profil: MEMBRE_PROFIL,
    permissions: { menages: 'read', prestataires: 'write', property_scope: 'all' } }
  const p1 = preparer(membre)
  const r1 = await poster(p1.handler, CREER(), { 'x-compte': PROD })
  assert.strictEqual(r1.code, 403)
  assert.strictEqual(p1.etat.inseres.length, 0, 'refusé AVANT d\'écrire : pas de demi-geste')
  const p2 = preparer(membre)
  const r2 = await poster(p2.handler, CREER({ consigne: '' }), { 'x-compte': PROD })
  assert.strictEqual(r2.code, 200, 'sans consigne, le droit `prestataires: write` suffit')
})

test('créer : la garde est celle d’« Assigner » — un membre sans `prestataires: write` est refusé', async () => {
  const { handler, etat } = preparer({ user: MEMBRE, profil: MEMBRE_PROFIL,
    permissions: { menages: 'write', prestataires: 'read', property_scope: 'all' } })
  const res = await poster(handler, CREER(), { 'x-compte': PROD })
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.inseres.length, 0)
})

test('créer : un membre `prestataires: write` crée SUR LE COMPTE DU TITULAIRE', async () => {
  const { handler, etat } = preparer({ user: MEMBRE, profil: MEMBRE_PROFIL,
    permissions: { menages: 'write', prestataires: 'write', property_scope: 'all' } })
  const res = await poster(handler, CREER(), { 'x-compte': PROD })
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  assert.strictEqual(etat.inseres[0].user_id, PROD, 'jamais sur le compte du membre')
})

test('créer : un logement HORS PÉRIMÈTRE est refusé', async () => {
  const { handler, etat } = preparer({ user: MEMBRE, profil: MEMBRE_PROFIL,
    permissions: { prestataires: 'write', property_scope: 'selected', property_ids: ['uuid-a'], property_refs: ['999999'] } })
  const res = await poster(handler, CREER(), { 'x-compte': PROD })
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.inseres.length, 0)
})

test('`private, no-store` est posé AVANT le premier refus — le 405 de méthode compris (dette 90)', async () => {
  // `verifierSession` le pose pour tout ce qui passe par elle ; le 405, lui,
  // part avant elle.
  const { handler } = preparer()
  const res = reponse()
  await handler({ method: 'PUT', headers: { authorization: 'Bearer x' }, query: {}, body: CREER() }, res)
  assert.strictEqual(res.code, 405)
  assert.strictEqual(res.entetes['cache-control'], 'private, no-store')
  const res401 = await poster(preparer({ user: null }).handler, CREER())
  assert.strictEqual(res401.code, 401)
  assert.strictEqual(res401.entetes['cache-control'], 'private, no-store')
})

// ─── MODIFIER ──────────────────────────────────────────────────────────────

const MODIFIER = (o = {}) => ({ action: 'modifier_hote', property_id: '209413', booking_id: HOTE,
  departure_date: jourParis(2), ...o })

test('modifier : un ménage de RÉSERVATION ne passe pas par ici', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, MODIFIER({ booking_id: 'b1', provider_id: ANNA }))
  assert.strictEqual(res.code, 400)
  assert.strictEqual(etat.majs.length, 0)
})

test('modifier : changer de personne — celle qui le perd et celle qui le reçoit sont prévenues, après l’écriture', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, MODIFIER({ provider_id: ANNA }))
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  const maj = etat.majs[0]
  assert.strictEqual(maj.f.id, 'mh')
  assert.strictEqual(maj.f.user_id, PROD, 'l\'écriture se borne au compte, comme la lecture')
  assert.strictEqual(maj.row.provider_id, ANNA)
  assert.strictEqual(maj.row.relance_vu_j1_le, null, 'la nouvelle personne reçoit ses rappels « Vu »')
  assert.strictEqual(maj.row.relance_vu_j0_le, null)
  assert.strictEqual(maj.row.status, 'accepted')
  assert.strictEqual(maj.row.departure_date, undefined, 'le jour ne bouge pas')
  assert.deepStrictEqual(etat.retraits.map(r => [r.providerId, r.majsAvant]), [[REGINA, 1]])
  assert.deepStrictEqual(etat.notifs.map(n => [n.providerId, n.majsAvant, n.deplaceDu]), [[ANNA, 1, null]])
})

test('modifier : changer de JOUR déplace la consigne, efface « Vu », et dit qu’il a bougé', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, MODIFIER({ nouveau_jour: jourParis(5) }))
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  const maj = etat.majs[0]
  assert.strictEqual(maj.row.departure_date, jourParis(5))
  assert.strictEqual(maj.row.vu_le, null)
  assert.strictEqual(maj.row.vu_par, null)
  // Review 1, constat 4 : le jour change SUR PLACE — sans cela, plus aucun
  // rappel « Vu » ni alerte au nouveau jour.
  assert.strictEqual(maj.row.relance_vu_j1_le, null)
  assert.strictEqual(maj.row.relance_vu_j0_le, null)
  assert.strictEqual(etat.notesDeplacees.length, 1)
  assert.strictEqual(etat.notesDeplacees[0].row.departure_date, jourParis(5))
  assert.strictEqual(etat.notesDeplacees[0].f.departure_date, jourParis(2))
  assert.strictEqual(etat.notesDeplacees[0].f.booking_id, HOTE)
  assert.deepStrictEqual(etat.notifs.map(n => [n.providerId, n.departureDate, n.deplaceDu]),
    [[REGINA, jourParis(5), jourParis(2)]])
  assert.strictEqual(etat.retraits.length, 0, 'la même personne : pas de « ne vous est plus confié »')
})

test('modifier : un ménage DÉJÀ FAIT ne change plus de jour', async () => {
  const { handler, etat } = preparer({ faits: [{ id: 'd1' }] })
  const res = await poster(handler, MODIFIER({ nouveau_jour: jourParis(5) }))
  assert.strictEqual(res.code, 409)
  assert.strictEqual(etat.majs.length, 0)
})

test('modifier : pas de déplacement vers le passé', async () => {
  const { handler, etat } = preparer()
  assert.strictEqual((await poster(handler, MODIFIER({ nouveau_jour: jourParis(-1) }))).code, 400)
  assert.strictEqual(etat.majs.length, 0)
})

test('modifier : l’étiquette seule ne prévient personne', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, MODIFIER({ type: 'supplementaire' }))
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.type, 'supplementaire')
  assert.ok(!('relance_vu_j1_le' in etat.majs[0].row), 'l\'étiquette seule ne relance rien')
  assert.strictEqual(etat.notifs.length + etat.retraits.length, 0)
})

test('modifier : un ménage supprimé ne se modifie plus', async () => {
  const { handler, etat } = preparer({ menage: { id: 'mh', provider_id: REGINA, status: 'cancelled', type: 'controle' } })
  const res = await poster(handler, MODIFIER({ provider_id: ANNA }))
  assert.strictEqual(res.code, 409)
  assert.strictEqual(res.body.error, 'Ce ménage a été supprimé')
  assert.strictEqual(etat.majs.length, 0)
})

// ─── SUPPRIMER ─────────────────────────────────────────────────────────────

test('supprimer : annulé (pas effacé), journalisé, et sa porteuse prévenue après l’écriture', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, { action: 'supprimer_hote', property_id: '209413', booking_id: HOTE, departure_date: jourParis(2) })
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.status, 'cancelled')
  assert.strictEqual(etat.majs[0].f.user_id, PROD)
  assert.ok(etat.journal.some(l => l.event === 'cancelled' && l.actor === 'host'))
  assert.deepStrictEqual(etat.retraits.map(r => [r.providerId, r.majsAvant]), [[REGINA, 1]])
})

test('supprimer : un ménage passé ne réveille personne', async () => {
  const { handler, etat } = preparer()
  await poster(handler, { action: 'supprimer_hote', property_id: '209413', booking_id: HOTE, departure_date: jourParis(-3) })
  assert.strictEqual(etat.majs[0].row.status, 'cancelled')
  assert.strictEqual(etat.retraits.length, 0)
})

test('supprimer : un ménage de RÉSERVATION est refusé (le writer le ressusciterait sans sa prestataire)', async () => {
  const { handler, etat } = preparer()
  const res = await poster(handler, { action: 'supprimer_hote', property_id: '209413', booking_id: 'b1', departure_date: jourParis(2) })
  assert.strictEqual(res.code, 400)
  assert.strictEqual(etat.majs.length, 0)
})

// ─── LES GESTES D'ASSIGNATION SONT REFUSÉS ─────────────────────────────────

test('« Proposer », « Assigner », « Personne » sont refusés sur un ménage de l’hôte — côté SERVEUR', async () => {
  for (const corps of [{ provider_id: ANNA }, { provider_id: ANNA, mode: 'assigner' }, { provider_id: null }]) {
    const { handler, etat } = preparer()
    const res = await poster(handler, { property_id: '209413', booking_id: HOTE, departure_date: jourParis(2), ...corps })
    assert.strictEqual(res.code, 409, JSON.stringify(corps))
    assert.strictEqual(etat.majs.length, 0)
  }
})

test('le rattrapage des ménages sans personne écarte les ménages de l’hôte', () => {
  // `rattraperMenagesSansPersonne` n'est pas exporté : on vérifie qu'il filtre
  // par le module partagé, sur sa lecture.
  const src = fs.readFileSync(path.join(__dirname, '..', 'api/menages.js'), 'utf8')
  const debut = src.indexOf('async function rattraperMenagesSansPersonne')
  const corps = src.slice(debut, src.indexOf('\nasync function', debut + 10))
  assert.ok(corps.includes('menageHote.sansMenagesDeLHote(menagesLus)'))
})

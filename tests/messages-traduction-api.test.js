// tests/messages-traduction-api.test.js — ce que `/api/messages` sert de la
// traduction d'un message (spec-messages-traduction.md §4.3).
//
// ⚠ ON VERIFIE CE QUI SORT : la version de la langue de lecture SEULE, a jour,
// rien pour un message deja dans cette langue, rien du tout sans la table — et
// la lecture des traductions recentes seulement quand la page la demande.
// Le double rend la ligne embarquee comme PostgREST (`traduction`), et ne la
// rend que si la lecture la demande.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const crypto = require('node:crypto')
const Module = require('node:module')

const PROD = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const MODULES = ['../lib/require-permission', '../lib/permissions', '../lib/biens-vivants', '../lib/messages/traduction', '../api/messages']
const MIN = 60000
const il = (ms) => new Date(Date.now() - ms).toISOString()
const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')

const ES = 'Hola, llegamos a las 18h'
const FR = 'Merci, à demain'
const trad = (body, textes) => ({ empreinte: md5(body), textes })
const T_ES = { source: 'es', fr: 'Bonjour, nous arrivons à 18h', en: 'Hi, we arrive at 18h' }
const T_FR = { source: 'fr', en: 'Thanks, see you tomorrow', es: 'Gracias, hasta mañana' }

const ligne = (body, direction, ilYa, traduction) => ({
  id: 'id-' + md5(body).slice(0, 6), user_id: PROD, booking_id: 'B1', property_id: '209413',
  sender: direction === 'inbound' ? 'guest' : 'host', direction, body,
  sent_at: il(ilYa), created_at: il(ilYa), kind: 'message', origine: null, traduction
})

const MEMBRE = '18920ead-1111-2222-3333-444444444444'

function preparer ({ lignes, sansTable = false, membre = false, perimetre = ['209413'], archives = [] } = {}) {
  const etat = { lectures: [] }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: membre ? MEMBRE : PROD } }, error: null }) },
    from (nom) {
      const q = { colonnes: '', eq: {}, neq: {}, gte: {}, gt: {}, or: null, ordre: null, limite: null }
      // ⚠ LE DOUBLE APPLIQUE VRAIMENT `.or(col.in.(…))` (review 1, constat 4) :
      // un filtre de perimetre retire d'une lecture doit se VOIR ici.
      const passeOr = (ligne) => {
        if (!q.or) return true
        const m = q.or.match(/(\w+)\.in\.\(([^)]*)\)/)
        if (!m) throw new Error('double : filtre .or inattendu — ' + q.or)
        return m[2].split(',').includes(String(ligne[m[1]]))
      }
      const executer = () => {
        etat.lectures.push({ table: nom, ...q })
        if (nom === 'profiles') {
          return { data: [{ id: 'p1', account_user_id: PROD, member_user_id: MEMBRE, is_owner: false, active: true, accepted_at: '2026-09-01' }], error: null }
        }
        if (nom === 'profile_permissions') {
          return { data: { profile_id: 'p1', property_scope: 'selected', property_ids: [], property_refs: perimetre, messages: 'read', reservations: 'read' }, error: null }
        }
        if (nom === 'properties') {
          return { data: archives.map(ref => ({ user_id: PROD, provider_property_id: ref, archive_le: '2026-11-01T00:00:00Z' })), error: null }
        }
        if (nom !== 'messages') return { data: [], error: null }
        const veutTrad = /messages_traductions/.test(q.colonnes)
        if (veutTrad && sansTable) {
          return { data: null, error: { code: 'PGRST200', message: "Could not find a relationship between 'messages' and 'messages_traductions' in the schema cache" } }
        }
        let rows = lignes
          .filter(r => Object.entries(q.eq).every(([k, v]) => String(r[k]) === String(v)))
          .filter(r => Object.entries(q.neq).every(([k, v]) => String(r[k]) !== String(v)))
          .filter(r => Object.entries(q.gte).every(([k, v]) => new Date(r[k]) >= new Date(v)))
          .filter(r => Object.entries(q.gt).every(([k, v]) => new Date(r[k]) > new Date(v)))
          .filter(passeOr)
        if (/messages_traductions!inner/.test(q.colonnes)) rows = rows.filter(r => r.traduction)
        if (q.ordre) {
          const [col, asc] = q.ordre
          rows = [...rows].sort((a, b) => (new Date(a[col]) - new Date(b[col])) * (asc ? 1 : -1))
        }
        if (q.limite != null) rows = rows.slice(0, q.limite)
        rows = rows.map(r => {
          const o = { ...r }
          if (!veutTrad) delete o.traduction
          else o.traduction = r.traduction || null
          return o
        })
        return { data: rows, error: null }
      }
      const un = (r) => ({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error })
      const c = {
        select (col) { q.colonnes = String(col || ''); return c },
        eq (k, v) { q.eq[k] = v; return c },
        gte (k, v) { q.gte[k] = v; return c },
        gt (k, v) { q.gt[k] = v; return c },
        or (e) { q.or = e; return c },
        in () { return c }, not () { return c }, is () { return c },
        lte () { return c }, lt () { return c }, ilike () { return c }, like () { return c },
        range () { return c }, filter () { return c }, contains () { return c },
        neq (k, v) { q.neq[k] = v; return c },
        order (col, o) { if (!q.ordre) q.ordre = [col, !o || o.ascending !== false]; return c },
        limit (n) { q.limite = n; return c },
        single: async () => un(executer()),
        maybeSingle: async () => un(executer()),
        then (ok, ko) { return Promise.resolve(executer()).then(ok, ko) }
      }
      return c
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  return etat
}

function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v }
  return r
}
async function appeler (query) {
  const res = reponse()
  await require('../api/messages')({ method: 'GET', query, body: null, headers: { authorization: 'Bearer j', 'x-compte': PROD } }, res)
  return res
}

const LIGNES = [
  ligne(ES, 'inbound', 10 * MIN, trad(ES, T_ES)),
  ligne(FR, 'outbound', 8 * MIN, trad(FR, T_FR)),
  // Le texte a change depuis la traduction : elle est PERIMEE.
  ligne('Hola, llegamos a las 19h', 'inbound', 6 * MIN, trad(ES, T_ES)),
  // Pas encore traduit.
  ligne('¿Hay toallas?', 'inbound', 4 * MIN, null)
]

test('LE TEST QUI COMPTE : en direct, la page recoit la version de SA langue, a jour, et rien d\'autre', async () => {
  preparer({ lignes: LIGNES })
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr' })
  assert.equal(res.code, 200)
  const [es, fr, perime, attente] = res.body.messages
  assert.deepEqual(es.traduction, { source: 'es', texte: T_ES.fr })
  assert.equal('traduction' in fr, false, 'deja en francais : rien')
  assert.equal('traduction' in perime, false, 'traduction perimee : jamais servie')
  assert.equal('traduction' in attente, false)
  // Aucune version d'une autre langue ne passe sur le reseau.
  const brut = JSON.stringify(res.body)
  assert.ok(!brut.includes(T_ES.en) && !brut.includes(T_FR.es), brut)
  // La forme des messages ne change pas pour ceux qui n'ont rien.
  assert.deepEqual(Object.keys(fr).sort(), ['body', 'direction', 'kind', 'origine', 'sender', 'sent_at'])
})

test('la langue de lecture change ce qui sort ; une langue inconnue vaut le francais', async () => {
  preparer({ lignes: LIGNES })
  const es = await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'es' })
  assert.equal('traduction' in es.body.messages[0], false, 'deja en espagnol')
  assert.deepEqual(es.body.messages[1].traduction, { source: 'fr', texte: T_FR.es })
  preparer({ lignes: LIGNES })
  const de = await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'de' })
  assert.deepEqual(de.body.messages[0].traduction, { source: 'es', texte: T_ES.fr })
})

test('sans la table (migration en attente) : la page est servie, sans traduction', async () => {
  const etat = preparer({ lignes: LIGNES, sansTable: true })
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr' })
  assert.equal(res.code, 200)
  assert.equal(res.body.messages.length, 4)
  assert.ok(res.body.messages.every(m => !('traduction' in m)))
  const lus = etat.lectures.filter(l => l.table === 'messages' && l.eq.booking_id === 'B1')
  assert.equal(lus.length, 2, 'un essai avec la traduction, puis la relecture sans')
})

test('LE TEST QUI COMPTE : les traductions recentes ne sont lues QUE sur demande (traductions=1)', async () => {
  const etat = preparer({ lignes: LIGNES })
  const sans = await appeler({ direct: '1', fil: 'B1', depuis: il(1 * MIN), langue: 'fr' })
  assert.equal('traductions' in sans.body, false)
  const lecturesSans = etat.lectures.filter(l => l.table === 'messages').length

  const etat2 = preparer({ lignes: LIGNES })
  const avec = await appeler({ direct: '1', fil: 'B1', depuis: il(1 * MIN), langue: 'fr', traductions: '1' })
  assert.equal(etat2.lectures.filter(l => l.table === 'messages').length, lecturesSans + 1, 'une lecture de plus, une seule')
  // Le message deja chez la page recoit sa traduction ; le francais, a jour
  // sans rien a montrer, est REGLE (la page cesse de le demander) ; le perime
  // n'a rien a recevoir, il attend le cron.
  assert.deepEqual(avec.body.traductions, [
    { direction: 'inbound', sent_at: LIGNES[0].sent_at, body: ES, traduction: { source: 'es', texte: T_ES.fr } },
    { direction: 'outbound', sent_at: LIGNES[1].sent_at, body: FR, reglee: true }
  ])
  const lecture = etat2.lectures.find(l => /!inner/.test(l.colonnes))
  assert.equal(lecture.eq.user_id, PROD)
  assert.equal(lecture.eq.booking_id, 'B1')
  assert.ok(Date.now() - new Date(lecture.gte.created_at).getTime() <= 15 * MIN + 5000, 'bornee a 15 minutes')
  assert.equal(lecture.limite, 20)
})

test('une panne de la lecture des traductions recentes ne fait jamais tomber le direct', async () => {
  preparer({ lignes: LIGNES, sansTable: true })
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr', traductions: '1' })
  assert.equal(res.code, 200)
  assert.equal('traductions' in res.body, false)
  assert.equal(res.body.messages.length, 4)
})

test('la liste des conversations porte la meme traduction, dans la langue de lecture', async () => {
  preparer({ lignes: LIGNES })
  const res = await appeler({ limit: '50', langue: 'fr' })
  assert.equal(res.code, 200, JSON.stringify(res.body))
  const conv = (res.body.conversations || []).find(c => String(c.bookId) === 'B1')
  assert.ok(conv, 'la conversation B1 est servie')
  const parTexte = Object.fromEntries(conv.messages.map(m => [m.body, m]))
  assert.deepEqual(parTexte[ES].traduction, { source: 'es', texte: T_ES.fr })
  assert.equal('traduction' in parTexte[FR], false)
  assert.equal('traduction' in parTexte['Hola, llegamos a las 19h'], false)
  assert.ok(!JSON.stringify(res.body).includes(T_ES.en))
})

// ─── Review 1 ───────────────────────────────────────────────────────────────

const AUTRE_BIEN = (body, ilYa) => ({ ...ligne(body, 'inbound', ilYa, trad(body, { source: 'es', fr: 'SECRET TRADUIT DU BIEN B', en: 'x' })),
  booking_id: 'B2', property_id: '169567' })

test('⚠ SECURITE (review 1, constat 4) : un membre limite au bien A ne recoit AUCUNE traduction du bien B, meme en demandant son fil', async () => {
  const lignes = [...LIGNES, AUTRE_BIEN('Hola desde el otro piso', 2 * MIN)]
  preparer({ lignes, membre: true, perimetre: ['209413'] })
  const res = await appeler({ direct: '1', fil: 'B2', depuis: il(60 * MIN), langue: 'fr', traductions: '1' })
  const brut = JSON.stringify(res.body)
  assert.ok(!brut.includes('SECRET TRADUIT') && !brut.includes('otro piso'), 'une donnee du bien B est sortie : ' + brut)
  assert.equal('traductions' in res.body, false)
  // Et sur son propre fil, le membre recoit bien les siennes.
  preparer({ lignes, membre: true, perimetre: ['209413'] })
  const sien = await appeler({ direct: '1', fil: 'B1', depuis: il(1 * MIN), langue: 'fr', traductions: '1' })
  assert.deepEqual(sien.body.traductions.map(x => x.body), [ES, FR])
})

test('un bien archive ne rend pas ses traductions recentes (review 1, constat 5)', async () => {
  preparer({ lignes: LIGNES, archives: ['209413'] })
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(1 * MIN), langue: 'fr', traductions: '1' })
  assert.equal('traductions' in res.body, false, JSON.stringify(res.body))
})

test('sans la table, l\'absence est retenue : la lecture suivante ne la redemande pas (review 1, constat 10)', async () => {
  const etat = preparer({ lignes: LIGNES, sansTable: true })
  await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr', traductions: '1' })
  const avant = etat.lectures.length
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr', traductions: '1' })
  assert.equal(res.code, 200)
  const secondes = etat.lectures.slice(avant)
  assert.ok(secondes.every(l => !/messages_traductions/.test(l.colonnes)), 'la table absente a ete redemandee')
  assert.equal(secondes.filter(l => l.table === 'messages' && l.eq.booking_id === 'B1').length, 1, 'une seule lecture du fil')
})

test('l\'absence retenue EXPIRE : passe dix minutes, la table est redemandee (review 2, constat 5)', async () => {
  const etat = preparer({ lignes: LIGNES, sansTable: true })
  await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr' })
  const vrai = Date.now
  try {
    const decale = vrai() + 10 * MIN + 1000
    Date.now = () => decale
    const avant = etat.lectures.length
    await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr' })
    assert.ok(etat.lectures.slice(avant).some(l => /messages_traductions/.test(l.colonnes)), 'la table n\'a pas ete redemandee apres dix minutes')
  } finally { Date.now = vrai }
})

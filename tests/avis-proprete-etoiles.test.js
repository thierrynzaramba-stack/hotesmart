// tests/avis-proprete-etoiles.test.js
// La propreté d'un avis Airbnb se lit aussi par ses ÉTOILES (décisions de
// Thierry du 20 décembre 2026, docs/specs/spec-avis-proprete-etoiles.md) :
// 5 positif, 4 neutre, 3 ou moins remarque, et un reproche l'emporte.
//
// Les cas de bout en bout reprennent les lignes de la mesure de production du
// 20 décembre 2026 (spec §1) : ce sont elles que la règle reclasse.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { etoilesProprete, verdictDesEtoiles, combinerAvecEtoiles } = require('../lib/avis/etoiles-proprete')
const { classerUnAvis, classerAvis } = require('../lib/cron-reviews-classify')

const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

// ─── 1. Les étoiles ─────────────────────────────────────────────────────────

test('étoiles : Airbnb livre sur 10, une étoile vaut 2', () => {
  for (const [s, n] of [[10, 5], [8, 4], [6, 3], [4, 2], [2, 1]]) {
    assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: s }), n, `note ${s}`)
  }
  // Une note numérique en chaîne (PostgREST rend `numeric` en chaîne selon
  // la configuration) se lit pareil.
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: '10' }), 5)
})

test('étoiles : jamais de demi-étoile, jamais hors de 1 à 5', () => {
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: 9 }), 5)
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: 7 }), 4)
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: 1 }), 1)
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: 0.4 }), 1)
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: 20 }), 5)
})

test('étoiles : une note absente ou NULLE n\'est pas une étoile (avis masqué, objet vide)', () => {
  // Lire 0 comme « 0 étoile » ferait une remarque adressée à la prestataire
  // pour un avis que personne n'a écrit.
  for (const s of [null, undefined, '', 0, -2, 'abc', NaN]) {
    assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: s }), null, `note ${String(s)}`)
  }
  assert.strictEqual(etoilesProprete({ ota: 'airbnb', score_clean: 10, is_hidden: true }), null)
  assert.strictEqual(etoilesProprete(null), null)
})

test('étoiles : Airbnb seulement — Booking et une saisie directe n\'en ont pas', () => {
  assert.strictEqual(etoilesProprete({ ota: 'booking', provider: 'beds24', score_clean: 10 }), null)
  assert.strictEqual(etoilesProprete({ ota: 'booking', provider: 'channex', score_clean: 10 }), null)
  assert.strictEqual(etoilesProprete({ ota: 'direct', provider: 'manuel', score_clean: 10 }), null)
  assert.strictEqual(etoilesProprete({ score_clean: 10 }), null)
})

test('verdict des étoiles : 5 positif, 4 neutre, 3 ou moins remarque', () => {
  assert.strictEqual(verdictDesEtoiles(5), 'positif')
  assert.strictEqual(verdictDesEtoiles(4), 'rien_signale')
  for (const n of [3, 2, 1]) assert.strictEqual(verdictDesEtoiles(n), 'remarque')
})

// ─── 2. La combinaison ──────────────────────────────────────────────────────

test('combinaison : une remarque reste une remarque, extrait compris (R4)', () => {
  const r = { verdict: 'remarque', extrait: 'un peu de poussière', voie: 'ia' }
  assert.deepStrictEqual(combinerAvecEtoiles(r, 5), r)
  assert.deepStrictEqual(combinerAvecEtoiles(r, 4), r)
})

test('combinaison : 5 étoiles — positif ; l\'extrait d\'un texte élogieux est gardé', () => {
  const r = { verdict: 'positif', extrait: 'très propre', voie: 'ia' }
  assert.deepStrictEqual(combinerAvecEtoiles(r, 5), r)
  const neutre = combinerAvecEtoiles({ verdict: 'rien_signale', extrait: null, voie: 'sans_texte' }, 5)
  assert.strictEqual(neutre.verdict, 'positif')
  assert.strictEqual(neutre.extrait, null)
  assert.strictEqual(neutre.par_etoiles, true)
})

test('combinaison : 4 étoiles — neutre même avec un compliment, sans extrait (R2)', () => {
  const r = combinerAvecEtoiles({ verdict: 'positif', extrait: 'très propre', voie: 'ia' }, 4)
  assert.strictEqual(r.verdict, 'rien_signale')
  assert.strictEqual(r.extrait, null, 'un « rien signalé » n\'a jamais d\'extrait')
})

test('combinaison : 3 étoiles ou moins — remarque, quoi qu\'ait conclu le texte (R3)', () => {
  for (const v of ['positif', 'rien_signale']) {
    const r = combinerAvecEtoiles({ verdict: v, extrait: v === 'positif' ? 'propre' : null }, 3)
    assert.strictEqual(r.verdict, 'remarque')
    assert.strictEqual(r.extrait, null)
  }
})

test('combinaison : sans étoiles, rien ne change', () => {
  const r = { verdict: 'rien_signale', extrait: null }
  assert.strictEqual(combinerAvecEtoiles(r, null), r)
  assert.strictEqual(combinerAvecEtoiles(null, 5), null)
})

test('combinaison : la règle appliquée à son propre résultat le laisse tel (migration rejouable)', () => {
  for (const v of ['positif', 'rien_signale', 'remarque']) {
    for (const n of [1, 2, 3, 4, 5]) {
      const une = combinerAvecEtoiles({ verdict: v, extrait: null }, n)
      const deux = combinerAvecEtoiles({ verdict: une.verdict, extrait: une.extrait }, n)
      assert.strictEqual(deux.verdict, une.verdict, `${v} à ${n} étoiles`)
    }
  }
})

// ─── 3. La classification, de bout en bout ─────────────────────────────────

function base () {
  const journal = []
  const sb = {
    from (table) {
      const appel = { table, filtres: [], neq: [] }
      journal.push(appel)
      const ch = {
        update (row) { appel.row = row; return ch },
        eq (c, v) { appel.filtres.push([c, v]); return ch },
        neq (c, v) { appel.neq.push([c, v]); return ch },
        then (r) { return Promise.resolve({ error: null }).then(r) }
      }
      return ch
    }
  }
  return { sb, journal }
}

function ia (reponse) {
  const appels = []
  return {
    appels,
    anthropic: { messages: { create: async (p) => {
      appels.push(p)
      return { content: [{ type: 'text', text: JSON.stringify(reponse) }] }
    } } }
  }
}

const TAG_POS = 'guest_review_host_positive_spotless_furniture_and_linens'
const TAG_NEG = 'guest_review_host_negative_dirty_or_dusty'
const TAG_SANS_POLARITE = 'guest_review_host_cleanliness_other'

async function classer (avis, reponseIA = { verdict: 'rien_signale', extrait: null }) {
  const { sb, journal } = base()
  const modele = ia(reponseIA)
  const r = await classerUnAvis(sb, { id: 'av1', user_id: 'u1', provider: 'channex', tags: [], ...avis },
    { anthropic: modele.anthropic, now: () => Date.parse('2026-12-20T10:00:00Z') })
  const maj = journal.find(a => a.row)
  return { r, maj, appelsIA: modele.appels.length }
}

test('R1 : 5 étoiles sans texte — positif, sans appel IA (197 avis en production)', async () => {
  const { r, maj, appelsIA } = await classer({ ota: 'airbnb', score_clean: 10 })
  assert.strictEqual(r.verdict, 'positif')
  assert.strictEqual(appelsIA, 0)
  assert.strictEqual(maj.row.ai_clean_verdict, 'positif')
  assert.strictEqual(maj.row.ai_clean_excerpt, null)
})

test('R1 : 5 étoiles, texte qui ne parle pas de propreté — positif', async () => {
  const { r, appelsIA } = await classer({ ota: 'airbnb', score_clean: 10, content_public: 'Super séjour, merci !' })
  assert.strictEqual(appelsIA, 1, 'le texte est lu : c\'est lui qui verrait un reproche')
  assert.strictEqual(r.verdict, 'positif')
})

test('R4 : 5 étoiles, reproche dans le texte — remarque, avec son extrait', async () => {
  const texte = 'Très bien situé, un peu de poussière sous le lit.'
  const { r, maj } = await classer({ ota: 'airbnb', score_clean: 10, content_private: texte },
    { verdict: 'remarque', extrait: 'un peu de poussière sous le lit' })
  assert.strictEqual(r.verdict, 'remarque')
  assert.strictEqual(maj.row.ai_clean_excerpt, 'un peu de poussière sous le lit')
})

test('R4 : 5 étoiles, mention négative cochée — remarque, sans appel IA', async () => {
  const { r, appelsIA } = await classer({ ota: 'airbnb', score_clean: 10, tags: [TAG_NEG], content_public: 'Parfait' })
  assert.strictEqual(r.verdict, 'remarque')
  assert.strictEqual(appelsIA, 0)
})

test('R2 : 4 étoiles avec un compliment de propreté — neutre, sans extrait (38 avis en production)', async () => {
  const { r, maj } = await classer({ ota: 'airbnb', score_clean: 8, content_public: 'Logement impeccable' },
    { verdict: 'positif', extrait: 'Logement impeccable' })
  assert.strictEqual(r.verdict, 'rien_signale')
  assert.strictEqual(maj.row.ai_clean_verdict, 'rien_signale')
  assert.strictEqual(maj.row.ai_clean_excerpt, null)
})

test('R2 : 4 étoiles avec une mention positive cochée — neutre, sans appel IA', async () => {
  const { r, appelsIA } = await classer({ ota: 'airbnb', score_clean: 8, tags: [TAG_POS] })
  assert.strictEqual(r.verdict, 'rien_signale')
  assert.strictEqual(appelsIA, 0)
})

test('R2 : 4 étoiles sans texte — neutre ; avec un reproche — remarque', async () => {
  assert.strictEqual((await classer({ ota: 'airbnb', score_clean: 8 })).r.verdict, 'rien_signale')
  const texte = 'Salle de bain pas nette.'
  const { r } = await classer({ ota: 'airbnb', score_clean: 8, content_public: texte },
    { verdict: 'remarque', extrait: 'Salle de bain pas nette.' })
  assert.strictEqual(r.verdict, 'remarque')
})

test('R3 : 3 étoiles sans mention — remarque, sans appel IA', async () => {
  const { r, appelsIA } = await classer({ ota: 'airbnb', score_clean: 6, content_public: 'Bien' })
  assert.strictEqual(r.verdict, 'remarque')
  assert.strictEqual(appelsIA, 0)
})

test('R3 : 3 étoiles avec une mention sans polarité que le texte juge neutre — remarque (1 avis en production)', async () => {
  const { r, appelsIA } = await classer({ ota: 'airbnb', score_clean: 6, tags: [TAG_SANS_POLARITE], content_public: 'Correct' })
  assert.strictEqual(appelsIA, 1)
  assert.strictEqual(r.verdict, 'remarque')
})

test('R3 : 3 étoiles avec une mention positive — remarque', async () => {
  const { r } = await classer({ ota: 'airbnb', score_clean: 6, tags: [TAG_POS] })
  assert.strictEqual(r.verdict, 'remarque')
})

test('R4 : 5 étoiles ET mention positive, mais reproche dans le retour privé — l\'IA lit, remarque', async () => {
  // Revue du lot, constat 1 : la mention positive tranchait sans lire le texte,
  // et le reproche écrit n'était jamais vu (330 avis à relire en production).
  const texte = 'il y avait de la poussière partout'
  const { r, appelsIA, maj } = await classer({ ota: 'airbnb', score_clean: 10, tags: [TAG_POS], content_private: texte },
    { verdict: 'remarque', extrait: 'il y avait de la poussière partout' })
  assert.strictEqual(appelsIA, 1, 'le texte est lu malgré la mention positive')
  assert.strictEqual(r.verdict, 'remarque')
  assert.strictEqual(maj.row.ai_clean_excerpt, 'il y avait de la poussière partout')
})

test('R1 : 5 étoiles ET mention positive, texte élogieux — positif avec sa citation ; texte muet — positif sans', async () => {
  const eloge = await classer({ ota: 'airbnb', score_clean: 10, tags: [TAG_POS], content_public: 'Logement très propre' },
    { verdict: 'positif', extrait: 'Logement très propre' })
  assert.strictEqual(eloge.r.verdict, 'positif')
  assert.strictEqual(eloge.maj.row.ai_clean_excerpt, 'Logement très propre')
  const muet = await classer({ ota: 'airbnb', score_clean: 10, tags: [TAG_POS], content_public: 'Super séjour' })
  assert.strictEqual(muet.r.verdict, 'positif')
  assert.strictEqual(muet.maj.row.ai_clean_excerpt, null)
})

test('R2 : 4 étoiles ET mention positive avec un texte — lu, et neutre faute de reproche', async () => {
  const { r, appelsIA } = await classer({ ota: 'airbnb', score_clean: 8, tags: [TAG_POS], content_public: 'Très propre' },
    { verdict: 'positif', extrait: 'Très propre' })
  assert.strictEqual(appelsIA, 1)
  assert.strictEqual(r.verdict, 'rien_signale')
})

test('mention positive : pas de lecture à 3 étoiles (remarque acquise) ni sans étoiles (inchangé)', async () => {
  const trois = await classer({ ota: 'airbnb', score_clean: 6, tags: [TAG_POS], content_public: 'Très propre' })
  assert.strictEqual(trois.appelsIA, 0)
  assert.strictEqual(trois.r.verdict, 'remarque')
  const sans = await classer({ ota: 'airbnb', score_clean: null, tags: [TAG_POS], content_public: 'Très propre' })
  assert.strictEqual(sans.appelsIA, 0)
  assert.strictEqual(sans.r.verdict, 'positif')
})

test('mention positive à 5 étoiles : un échec de l\'IA n\'écrit RIEN (l\'avis repassera)', async () => {
  const { sb, journal } = base()
  const r = await classerUnAvis(sb, { id: 'av1', user_id: 'u1', provider: 'channex', ota: 'airbnb', score_clean: 10,
    tags: [TAG_POS], content_public: 'Bien' },
    { anthropic: { messages: { create: async () => ({ content: [{ type: 'text', text: 'pas du JSON' }] }) } } })
  assert.strictEqual(r, null)
  assert.ok(!journal.some(a => a.row), 'aucune écriture : ai_analyzed_at reste nul')
})

test('une note de propreté NULLE n\'est pas une note basse (objet révélé vide)', () => {
  const { classerParRegle } = require('../lib/cron-reviews-classify')
  assert.strictEqual(classerParRegle({ ota: 'airbnb', provider: 'channex', score_clean: 0, tags: [] }), null)
  assert.strictEqual(classerParRegle({ provider: 'beds24', ota: 'booking', score_clean: 0, tags: [] }), null)
})

test('masqué (sans note, sans texte) — inchangé : rien signalé (61 avis en production)', async () => {
  const { r } = await classer({ ota: 'airbnb', score_clean: null, is_hidden: true })
  assert.strictEqual(r.verdict, 'rien_signale')
  assert.strictEqual(r.voie, 'sans_texte')
})

test('Booking via Beds24 noté 10 sans mention — inchangé : rien signalé (pas d\'étoiles)', async () => {
  const { r } = await classer({ ota: 'booking', provider: 'beds24', score_clean: 10, content_public: 'Bien' })
  assert.strictEqual(r.verdict, 'rien_signale')
})

test('Booking via Beds24 noté 4 — inchangé : remarque par le seuil de note', async () => {
  const { r } = await classer({ ota: 'booking', provider: 'beds24', score_clean: 4 })
  assert.strictEqual(r.verdict, 'remarque')
})

test('l\'écriture garde ses gardes : user_id, id, jamais un verdict humain', async () => {
  const { maj } = await classer({ ota: 'airbnb', score_clean: 10 })
  assert.ok(maj.filtres.some(([c, v]) => c === 'user_id' && v === 'u1'))
  assert.ok(maj.filtres.some(([c, v]) => c === 'id' && v === 'av1'))
  assert.ok(maj.neq.some(([c, v]) => c === 'verdict_source' && v === 'humain'))
})

test('le passage du cron compte les verdicts posés par les étoiles', async () => {
  const file = [{ id: 'x1', user_id: 'u1', provider: 'channex', ota: 'airbnb', tags: [], score_clean: 10 }]
  const client = {
    from () {
      const ch = {
        select () { return ch }, eq () { return ch }, is () { return ch }, neq () { return ch },
        order () { return ch }, update () { return ch },
        limit () { return Promise.resolve({ data: file, error: null }) },
        upsert () { return Promise.resolve({ error: null }) },
        then (r) { return Promise.resolve({ data: file, error: null, count: 0 }).then(r) }
      }
      return ch
    }
  }
  const bilan = await classerAvis(null, { supabase: client, forcer: true })
  assert.strictEqual(bilan.positif, 1)
  assert.strictEqual(bilan.par_etoiles, 1)
})

test('la file lit la note de propreté, l\'OTA et le masquage', () => {
  const src = lire('lib/cron-reviews-classify.js')
  const select = src.slice(src.indexOf(".select('id, user_id"), src.indexOf("')", src.indexOf(".select('id, user_id")))
  for (const col of ['ota', 'score_clean', 'is_hidden']) assert.ok(select.includes(col), col)
})

// ─── 4. L'historique : la migration suit la même table ─────────────────────

test('migration : jamais un verdict humain, jamais un avis masqué ou non classé, Airbnb seul', () => {
  const sql = lire('migrations/2026-12-20-avis-proprete-etoiles.sql').replace(/--[^\n]*/g, '')
  assert.ok(/where\s+ota\s*=\s*'airbnb'/.test(sql))
  assert.ok(/is_hidden\s*=\s*false/.test(sql))
  assert.ok(/score_clean\s*>\s*0/.test(sql))
  assert.ok(/ai_analyzed_at\s+is\s+not\s+null/.test(sql))
  // La garde humaine dans la sous-requête et dans l'UPDATE du verdict, puis
  // dans la remise en file.
  assert.strictEqual((sql.match(/coalesce\(\s*(r\.)?verdict_source,\s*'auto'\s*\)\s*<>\s*'humain'/g) || []).length, 3)
  // Le trigger de réanalyse ne se déclenche que sur un texte : la migration
  // n'en écrit aucun.
  for (const col of ['content', 'content_public', 'content_private', 'ai_analyzed_at']) {
    assert.ok(!new RegExp(`set[\\s\\S]*\\b${col}\\s*=`).test(sql.slice(sql.indexOf('set'), sql.indexOf('from'))), col)
  }
})

test('migration : la table SQL est celle du module (5 positif, 4 neutre, sinon remarque ; remarque d\'abord)', () => {
  const sql = lire('migrations/2026-12-20-avis-proprete-etoiles.sql').replace(/--[^\n]*/g, '').replace(/\s+/g, ' ')
  const cas = sql.slice(sql.indexOf('case'), sql.indexOf('end as verdict'))
  const ordre = ["ai_clean_verdict = 'remarque' then 'remarque'", ">= 5 then 'positif'", "= 4 then 'rien_signale'", "else 'remarque'"]
  let pos = -1
  for (const o of ordre) {
    const i = cas.indexOf(o)
    assert.ok(i > pos, `« ${o} » absent ou mal placé`)
    pos = i
  }
  assert.ok(/round\(score_clean \/ 2\)/.test(cas), 'une étoile vaut 2 points')
  // L'extrait ne survit qu'à un verdict inchangé — et l'UPDATE n'écrit QUE
  // les lignes qui changent : il l'efface donc toujours.
  assert.ok(/ai_clean_excerpt = null/.test(sql))
  assert.ok(/n\.verdict <> r\.ai_clean_verdict/.test(sql))
})

test('migration, remise en file : les MÊMES motifs que la classification, et rien d\'autre n\'est écrit', () => {
  const sql = lire('migrations/2026-12-20-avis-proprete-etoiles.sql').replace(/--[^\n]*/g, '')
  const file = sql.slice(sql.indexOf('set ai_analyzed_at = null'))
  assert.ok(file.length > 30, 'la remise en file existe')
  // Seul `ai_analyzed_at` est écrit : le verdict reste affiché jusqu'à la relecture.
  assert.strictEqual(file.slice(0, file.indexOf('where')).trim(), 'set ai_analyzed_at = null')
  // Le motif du sujet, recollé, est EXACTEMENT celui du module.
  const sujet = file.slice(file.indexOf("t ~* ('"), file.indexOf("')", file.indexOf("t ~* ('")) + 1)
  const recolle = [...sujet.matchAll(/'([^']*)'/g)].map(m => m[1]).join('')
  const src = lire('lib/cron-reviews-classify.js')
  const js = src.match(/const SUJET_PROPRETE = \/(.+)\/i\n/)[1]
  assert.strictEqual(recolle, js, 'le sujet « propreté » a divergé entre le SQL et le module')
  assert.ok(/t ~\* '_positive_'/.test(file) && /t ~\* '_negative_'/.test(file), 'la polarité se lit dans la mention')
  assert.ok(/const POLARITE_POSITIVE = \/_positive_\/i/.test(src) && /const POLARITE_NEGATIVE = \/_negative_\/i/.test(src))
  // Les gardes : Airbnb, visible, noté 4 ou 5, classé, jamais humain, un texte à lire.
  for (const g of [/ota = 'airbnb'/, /is_hidden = false/, /score_clean > 0/, /\)\)\) >= 4/,
                   /ai_analyzed_at is not null/, /~ '\\S'/]) assert.ok(g.test(file), String(g))
  assert.strictEqual(sujet.split('\n').length > 1, true, 'motif coupé en lignes courtes (collage manuel)')
})

test('contrôle : lecture seule', () => {
  const sql = lire('migrations/2026-12-20-controle-avis-proprete-etoiles.sql').replace(/--[^\n]*/g, '').toLowerCase()
  for (const mot of ['update ', 'insert ', 'delete ', 'alter ', 'drop ', 'truncate ']) {
    assert.ok(!sql.includes(mot), mot.trim())
  }
})

// ─── 5. L'affichage (R5) ────────────────────────────────────────────────────

const { assemblerCartes } = require('../lib/avis/cartes')
const vm = require('node:vm')

test('carte d\'avis : les étoiles d\'un avis Airbnb visible descendent, rien pour un masqué ou hors Airbnb', () => {
  const av = (id, extra) => ({ id, provider: 'channex', ota: 'airbnb', content: 'Bien', content_public: 'Bien',
    overall_score: 10, received_at: '2026-12-10T10:00:00Z', ai_clean_verdict: 'rien_signale', ai_clean_excerpt: null,
    ai_analyzed_at: '2026-12-10T11:00:00Z', property_id_ref: 'R1', statut: 'confirme', verdict_source: 'auto',
    booking_uid: id, cache: false, ...extra })
  const r = assemblerCartes({ avis: [av('a', { score_clean: 8 }), av('b', { score_clean: 10, cache: true }),
                                     av('c', { ota: 'booking', score_clean: 10 })],
                              sejours: new Map(), nomBien: () => 'La bulle', voitSejours: false,
                              maintenant: Date.parse('2026-12-20T10:00:00Z') })
  const tous = [...r.attente, ...r.recents, ...r.anciens].flatMap(c => c.avis)
  const par = id => tous.find(a => a.id === id)
  assert.strictEqual(par('a').etoiles_proprete, 4)
  assert.strictEqual(par('b').etoiles_proprete, null, 'un avis masqué ne montre que sa présence')
  assert.strictEqual(par('c').etoiles_proprete, null)
})

test('carte d\'avis : la lecture des cartes demande la note de propreté, la liste non', () => {
  const src = lire('api/avis.js')
  const i = src.indexOf("supabase.from('ota_reviews')", src.indexOf('const lirePage'))
  const select = src.slice(src.indexOf('.select(', i), src.indexOf('\n', src.indexOf('.select(', i)))
  assert.ok(select.includes('score_clean'), select)
  const champs = src.slice(src.indexOf('const CHAMPS ='), src.indexOf('`', src.indexOf('const CHAMPS =') + 20))
  assert.ok(!champs.includes('score_clean'), '`lister` ne l\'affiche pas, donc ne le lit pas')
})

test('carte d\'avis (page) : « Propreté 4/5 » à côté du classement, rien sans étoiles', async () => {
  const { JSDOM } = require('jsdom')
  const { rendre } = await import('../core/avis/cartes.js')
  const carte = (avis) => ({ cle: 'sejour:u1', section: 'recents', bien: 'La bulle', plateforme: { cle: 'airbnb' },
    voyageur: null, avis: [{ id: 'a1', masque: false, note_sur_5: 4.6, texte: 'Bien', extrait: null,
      verdict: 'rien_signale', verdict_source: 'auto', analyse: true, detecte: false, ...avis }], evaluation: null })
  const page = avis => new JSDOM(`<div>${rendre({ cartes: { attente: [], recents: [carte(avis)], anciens: null }, anciens_total: 0 },
    { peutEcrire: false })}</div>`).window.document
  const d = page({ etoiles_proprete: 4 })
  const e = d.querySelector('.avp-son .avp-ligne .avp-etoiles')
  assert.ok(e, 'les étoiles sont sur la ligne de « Son avis »')
  assert.strictEqual(e.textContent, 'Propreté 4/5')
  assert.ok(e.getAttribute('title'))
  assert.strictEqual(page({ etoiles_proprete: null }).querySelector('.avp-etoiles'), null)
  assert.strictEqual(page({ etoiles_proprete: 7 }).querySelector('.avp-etoiles'), null)
})

// Les fonctions de pages/menages.html, telles qu'elles tournent dans la page.
const PAGE = lire('pages/menages.html')
function extraire (nom) {
  const debut = PAGE.indexOf(`function ${nom} (`)
  assert.notStrictEqual(debut, -1, `${nom} introuvable dans pages/menages.html`)
  let i = PAGE.indexOf('(', debut), par = 0
  for (; i < PAGE.length; i++) {
    if (PAGE[i] === '(') par++
    else if (PAGE[i] === ')') { par--; if (par === 0) { i++; break } }
  }
  let p = 0
  for (let j = PAGE.indexOf('{', i); j < PAGE.length; j++) {
    if (PAGE[j] === '{') p++
    else if (PAGE[j] === '}') { p--; if (p === 0) return PAGE.slice(debut, j + 1) }
  }
  throw new Error(`accolades non refermées pour ${nom}`)
}
function menages () {
  const ctx = {
    t: (k, v) => v ? `${k}${JSON.stringify(v)}` : k,
    icone: n => `<svg data-i="${n}"></svg>`,
    esc: s => String(s),
    extraitDuRetour: r => `<extrait>${r.extrait}</extrait>`
  }
  vm.createContext(ctx)
  for (const f of ['retourParle', 'etoilesDuRetour', 'texteDuRetour', 'blocRetourFiche']) vm.runInContext(extraire(f), ctx)
  return ctx
}

test('fiche ménage : un neutre noté montre ses étoiles SEULES, sans pouce', () => {
  const p = menages()
  const html = p.blocRetourFiche({ verdict: 'rien_signale', etoiles: 4, extrait: null })
  assert.ok(html.includes('menages.retour_etoiles{"n":4}'))
  assert.ok(html.includes('men-fiche__retour--etoiles'))
  assert.ok(!/i-thumb/.test(html), 'jamais de pouce pour un neutre')
})

test('fiche ménage : un retour qui parle garde son pouce et son extrait, ses étoiles en plus', () => {
  const p = menages()
  const html = p.blocRetourFiche({ verdict: 'remarque', etoiles: 5, extrait: 'la douche', prive: false })
  assert.ok(html.includes('data-i="i-thumb-down"'))
  assert.ok(html.includes('menages.retour_mauvais'))
  assert.ok(html.includes('menages.retour_etoiles{"n":5}'))
  assert.ok(html.includes('<extrait>la douche</extrait>'))
  const sans = p.blocRetourFiche({ verdict: 'positif', etoiles: null, extrait: null })
  assert.ok(sans.includes('i-thumb-up') && !sans.includes('retour_etoiles'))
  assert.strictEqual(p.blocRetourFiche(null), '')
})

test('case du planning : l\'infobulle dit les étoiles ; le pouce n\'apparaît que sur un retour qui parle', () => {
  const p = menages()
  assert.strictEqual(p.texteDuRetour({ verdict: 'rien_signale', etoiles: 4 }), ' · menages.retour_etoiles{"n":4}')
  assert.strictEqual(p.texteDuRetour({ verdict: 'positif', etoiles: 5 }), ' · menages.retour_bon · menages.retour_etoiles{"n":5}')
  assert.strictEqual(p.texteDuRetour(null), '')
  assert.strictEqual(p.retourParle({ verdict: 'rien_signale', etoiles: 4 }), false)
  // La pastille de la case passe par `retourParle` : un neutre n'a pas de pouce.
  assert.ok(PAGE.includes("const retour = (e === 'fait' && retourParle(m.retour))"))
})

test('carte d\'avis (page) : un neutre noté se dit « Neutre », pas « Propreté non évoquée » — pastille et menu', async () => {
  const { JSDOM } = require('jsdom')
  const { rendre } = await import('../core/avis/cartes.js')
  const carte = (avis) => ({ cle: 'sejour:u1', section: 'recents', bien: 'La bulle', plateforme: { cle: 'airbnb' },
    voyageur: null, avis: [{ id: 'a1', masque: false, note_sur_5: 4.6, texte: 'Bien', extrait: null,
      verdict: 'rien_signale', verdict_source: 'auto', analyse: true, detecte: false, ...avis }], evaluation: null })
  const page = (avis, peutEcrire) => new JSDOM(`<div>${rendre({ cartes: { attente: [], recents: [carte(avis)], anciens: null }, anciens_total: 0 },
    { peutEcrire })}</div>`).window.document
  assert.strictEqual(page({ etoiles_proprete: 4 }, false).querySelector('span.avp-prop').textContent, 'Neutre')
  assert.strictEqual(page({ etoiles_proprete: null }, false).querySelector('span.avp-prop').textContent, 'Propreté non évoquée')
  const menu = page({ etoiles_proprete: 4 }, true).querySelector('select[data-requalif] option[value="rien_signale"]')
  assert.strictEqual(menu.textContent, 'Neutre')
  // Un positif noté garde son libellé.
  assert.strictEqual(page({ etoiles_proprete: 5, verdict: 'positif' }, false).querySelector('span.avp-prop').textContent, 'Propreté saluée')
})

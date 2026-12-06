// tests/attribution-prestataire.test.js
// Qui a fait quel ménage — et surtout, quand on ne le sait PAS.
//
// ⚠ Le risque de ce module n'est pas de rater une attribution : c'est d'en
// inventer une. Un reproche qui tombe sur la mauvaise personne coûte plus cher
// qu'un reproche qui ne tombe sur personne. Ces tests fixent d'abord ce que le
// module doit REFUSER d'attribuer.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const { avisDuPrestataire, dateDeRattachement, dansLaPeriode, BASCULE } = require('../lib/attribution-prestataire')

const U = 'compte-1', P_REGINA = 'profil-regina', P_TIPH = 'profil-tiphaine'

// ─── La date qui situe l'avis ───────────────────────────────────────────────
test('dateDeRattachement : stay_end prime sur received_at', () => {
  // Un ménage précède le séjour ; l'avis peut tomber des semaines après. Se
  // fier à la date de l'avis rattacherait un séjour de juillet à la période
  // d'août.
  assert.strictEqual(dateDeRattachement({ stay_end: '2026-07-20', received_at: '2026-08-15T00:00:00Z' }), '2026-07-20')
})

test('dateDeRattachement : repli sur received_at quand le séjour est inconnu', () => {
  // 136 des 168 avis réels n'ont pas de séjour résolu. Approximation assumée.
  assert.strictEqual(dateDeRattachement({ stay_end: null, received_at: '2026-08-15T00:00:00Z' }), '2026-08-15')
  assert.strictEqual(dateDeRattachement({}), null)
})

test('dansLaPeriode : bornes INCLUSIVES', () => {
  const p = { debut: '2026-01-01', fin: '2026-07-31' }
  assert.strictEqual(dansLaPeriode('2026-07-31', p), true, 'le dernier jour compte')
  assert.strictEqual(dansLaPeriode('2026-08-01', p), false)
  assert.strictEqual(dansLaPeriode('2026-01-01', p), true)
  assert.strictEqual(dansLaPeriode('2025-12-31', p), false)
})

test('dansLaPeriode : une borne absente ne borne rien', () => {
  assert.strictEqual(dansLaPeriode('1999-01-01', { debut: null, fin: null }), true)
  assert.strictEqual(dansLaPeriode('2026-09-01', { debut: null, fin: '2026-07-31' }), false)
})

test('dansLaPeriode : un avis sans date n\'est JAMAIS attribué', () => {
  // Sans date, rien ne permet de dire s'il tombe dans la période. On ne devine
  // pas.
  assert.strictEqual(dansLaPeriode(null, { debut: null, fin: null }), false)
})

// ─── Le double ──────────────────────────────────────────────────────────────
// La semantique PostgREST que ce double doit honorer (embed `!inner`), partagee.
const FAUX = require('./faux-postgrest')
function fauxClient (d = {}, journal = []) {
  // `menages` : les EVENEMENTS (voie 1, `menage_events`). `menagesEntite` : la
  // table `menages` (voie 0, le menage qui a prepare le sejour).
  // `erreurPrepare` : la lecture de la voie 0 en panne (ou sa migration absente).
  const { profils = [], menages = [], menagesEntite = [], periodes = [], avis = [], erreurPrepare = null } = d
  return {
    from (table) {
      const a = { table, f: {}, ins: [], ors: [] }
      journal.push(a)
      const chain = {
        select (c) { a.select = c; return chain },
        eq (c, v) { a.f[c] = v; return chain },
        neq (c, v) { (a.neqs = a.neqs || {})[c] = v; return chain },
        not () { return chain },
        in (c, v) { a.ins.push({ c, v: (v || []).map(String) }); return chain },
        // ⚠ `or` EST EVALUE, et une expression inconnue LEVE (faux-postgrest) :
        // le bornage par ere ne peut pas disparaitre sans qu'un test rougisse.
        or (e) { a.ors.push(String(e)); return chain },
        // ⚠ `order` ET `limit` SONT HONORES. Le code TRONQUE apres avoir trie
        // cote base : un double qui rend les lignes dans l'ordre d'insertion
        // coupe les mauvaises, et le test echoue — ou pire, passe — pour une
        // raison qui n'existe pas en production.
        // ⚠ ET `nullsFirst` : en Postgres, un tri DESC met les NULL en TETE
        // par defaut. Un double qui les range toujours a la fin rendrait
        // invisible l'oubli de `nullsFirst: false`.
        order (c, o) { a.order = { c, asc: !(o && o.ascending === false), nullsFirst: o && o.nullsFirst }; return chain },
        limit (n) { a.limit = n; return Promise.resolve(rep()) },
        maybeSingle () { const r = rep(); return Promise.resolve({ data: (r.data || [])[0] || null, error: r.error }) },
        then (r) { return Promise.resolve(rep()).then(r) }
      }
      function rep () {
        const filtre = (l) => Object.entries(a.f).every(([c, v]) =>
          // ⚠ Les colonnes de l'EMBED ne sont pas des colonnes d'`ota_reviews` :
          // `passeEmbed` les traite. Les comparer ici rendait le filtre toujours
          // faux — un test rouge pour la mauvaise raison.
          c.startsWith('menage_events.') || c.startsWith('menages.') ? true
          : c === 'statut' ? (l.statut || 'confirme') === v : String(l[c]) === String(v))
        const dansIn = (l) => a.ins.every(f => f.v.includes(String(l[f.c])))
        // ⚠ L'embed `menage_events!inner(token, user_id)` : jointure INTERNE et
        // cloisonnement par compte. Une seule implementation, partagee avec les
        // autres doubles d'`ota_reviews` — trois copies auraient diverge.
        const embed = (l) => FAUX.passeEmbed(l, a.f, menages) &&
          FAUX.passeEmbedMenage(l, a.f, menagesEntite, { select: a.select, neqs: a.neqs })
        const ors = (l) => a.ors.every(e => FAUX.evaluerOr(l, e))
        if (table === 'profiles') return { data: profils.filter(filtre), error: null }
        if (table === 'menage_events') return { data: menages.filter(filtre), error: null }
        if (table === 'prestataire_periodes') return { data: periodes.filter(filtre), error: null }
        if (table === 'ota_reviews') {
          if (erreurPrepare && /menages!inner\(/.test(String(a.select || ''))) return { data: null, error: erreurPrepare }
          let d = avis.filter(l => filtre(l) && dansIn(l) && embed(l) && ors(l))
          if (a.order) {
            const k = a.order.c
            const nullsEnTete = a.order.nullsFirst === undefined ? !a.order.asc : a.order.nullsFirst
            d = [...d].sort((x, y) => {
              const nx = x[k] == null, ny = y[k] == null
              if (nx !== ny) return (nx ? -1 : 1) * (nullsEnTete ? 1 : -1)
              const r = String(x[k] || '').localeCompare(String(y[k] || ''))
              return a.order.asc ? r : -r
            })
          }
          if (a.limit != null) d = d.slice(0, a.limit)
          return { data: d, error: null }
        }
        return { data: [], error: null }
      }
      return chain
    }
  }
}

const REGINA = { id: P_REGINA, account_user_id: U, pwa_token: 'regina-x', active: true }
const TIPHAINE = { id: P_TIPH, account_user_id: U, pwa_token: null, active: false }

// ─── Ce qui ne doit PAS être attribué ───────────────────────────────────────
test('sans ménage NI période, une prestataire n\'a AUCUN avis', async () => {
  // Elle ne doit surtout pas hériter du ratio de l'hôte.
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    avis: [{ id: 'a1', user_id: U, property_id_ref: '209413', received_at: '2026-08-01T00:00:00Z' }]
  }), { userId: U, prestataireId: P_REGINA })
  assert.deepStrictEqual(r.ids, [])
})

test('le profil doit appartenir AU COMPTE', async () => {
  // Sans ce filtre, l'identifiant d'une prestataire d'un autre hôte rendrait
  // ses ménages (REVIEW.md règles 1 et 11).
  const journal = []
  const r = await avisDuPrestataire(fauxClient({
    profils: [{ ...REGINA, account_user_id: 'autre-compte' }]
  }, journal), { userId: U, prestataireId: P_REGINA })
  assert.deepStrictEqual(r.ids, [])
  assert.strictEqual(journal[0].f.account_user_id, U)
})

test('sans prestataireId, rien n\'est attribué et aucune requête n\'est faite', async () => {
  const journal = []
  const r = await avisDuPrestataire(fauxClient({}, journal), { userId: U })
  assert.deepStrictEqual(r.ids, [])
  assert.strictEqual(journal.length, 0)
})

test('un avis HORS de la période déclarée n\'est pas attribué', async () => {
  // C'est la borne du 31 juillet : après, seul le ménage précis compte.
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: '2026-07-31' }],
    avis: [
      { id: 'avant', user_id: U, property_id_ref: 'COL', stay_start: '2026-07-10', stay_end: '2026-07-15' },
      { id: 'apres', user_id: U, property_id_ref: 'COL', stay_start: '2026-08-05', stay_end: '2026-08-10' }
    ]
  }), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, ['avant'])
})

test('un avis d\'un AUTRE bien n\'est pas attribué', async () => {
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: null }],
    avis: [{ id: 'x', user_id: U, property_id_ref: 'AUTRE', stay_start: '2026-07-10', stay_end: '2026-07-15' }]
  }), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, [])
})

// ─── Les deux voies ─────────────────────────────────────────────────────────
test('voie 1 : le ménage précis attribue, même sans période', async () => {
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [{ id: 'm1', user_id: U, token: 'regina-x' }],
    avis: [{ id: 'a1', user_id: U, menage_event_id: 'm1', property_id_ref: '209413', received_at: '2026-08-01T00:00:00Z' }]
  }), { userId: U, prestataireId: P_REGINA })
  assert.deepStrictEqual(r.ids, ['a1'])
  assert.strictEqual(r.parMenage, 1)
  assert.strictEqual(r.parPeriode, 0)
})

test('une prestataire SANS token n\'a aucun ménage — et c\'est correct', async () => {
  // Identité d'attribution historique : elle ne travaille plus, elle n'a jamais
  // eu de lien PWA. Seules ses périodes déclarées comptent.
  const journal = []
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    menages: [{ id: 'm1', user_id: U, token: 'regina-x' }],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: null }],
    avis: [{ id: 'a1', user_id: U, property_id_ref: 'COL', stay_start: '2026-04-28', stay_end: '2026-05-01' }]
  }, journal), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, ['a1'])
  assert.strictEqual(r.parPeriode, 1)
  assert.ok(!journal.some(j => j.table === 'menage_events'), 'aucune requête ménage sans token')
})

test('un avis pris par les DEUX voies n\'est compté qu\'une fois', async () => {
  // Et c'est le ménage précis qui prime : il est plus fiable qu'une période
  // déclarée.
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [{ id: 'm1', user_id: U, token: 'regina-x' }],
    periodes: [{ user_id: U, provider_id: P_REGINA, property_id_ref: '209413', debut: null, fin: null }],
    avis: [{ id: 'a1', user_id: U, menage_event_id: 'm1', property_id_ref: '209413', stay_start: '2026-04-28', stay_end: '2026-05-01' }]
  }), { userId: U, prestataireId: P_REGINA })
  assert.deepStrictEqual(r.ids, ['a1'])
  assert.strictEqual(r.parMenage, 1)
  assert.strictEqual(r.parPeriode, 0, 'le ménage précis prime sur la période déclarée')
})

test('le repli received_at attribue quand le séjour est inconnu', async () => {
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: '2026-07-31' }],
    avis: [{ id: 'a1', user_id: U, property_id_ref: 'COL', stay_end: null, received_at: '2026-06-10T00:00:00Z' }]
  }), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, ['a1'])
})

test('les avis NON confirmés ne sont jamais attribués', async () => {
  const journal = []
  await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: null }],
    avis: [{ id: 'a1', user_id: U, property_id_ref: 'COL', stay_end: '2026-05-01', statut: 'detecte' }]
  }, journal), { userId: U, prestataireId: P_TIPH })
  // ⚠ Hors la SONDE de la voie 0 (`limit(0)`, zéro ligne lue) : chaque lecture
  // d'avis filtre les confirmés.
  const lectures = journal.filter(j => j.table === 'ota_reviews' && j.limit !== 0)
  assert.ok(lectures.length >= 2)
  for (const l of lectures) assert.strictEqual(l.f.statut, 'confirme')
})

test('une panne se signale, elle ne rend pas « aucun avis »', async () => {
  const sb = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({
    maybeSingle: async () => ({ data: null, error: { message: 'timeout' } }) }) }) }) }) }
  const r = await avisDuPrestataire(sb, { userId: U, prestataireId: P_REGINA })
  assert.strictEqual(r.erreur, true)
})

// ─── Le cloisonnement, avec des données de DEUX comptes ────────────────────
// ⚠ POURQUOI CES TESTS EXISTENT. Toutes les fixtures portaient `user_id: U` :
// les quatre requêtes pouvaient perdre leur filtre de compte sans qu'un test
// bronche. Le module revendique la règle 1 dans ses commentaires ; le test ne
// la vérifiait pas.

const AUTRE = 'compte-2'

test('les ménages d\'un AUTRE compte ne sont jamais lus', async () => {
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [{ id: 'm-autre', user_id: AUTRE, token: 'regina-x' }],
    avis: [{ id: 'a-autre', user_id: AUTRE, menage_event_id: 'm-autre', property_id_ref: '209413', received_at: '2026-08-01T00:00:00Z' }]
  }), { userId: U, prestataireId: P_REGINA })
  assert.deepStrictEqual(r.ids, [], 'même token, autre compte : rien')
})

test('les périodes d\'un AUTRE compte ne s\'appliquent pas', async () => {
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: AUTRE, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: null }],
    avis: [{ id: 'a1', user_id: U, property_id_ref: 'COL', stay_start: '2026-04-28', stay_end: '2026-05-01' }]
  }), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, [])
})

test('les avis d\'un AUTRE compte ne sont jamais attribués', async () => {
  // La défense principale : la service key contourne la RLS.
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: null }],
    avis: [
      { id: 'mien', user_id: U,     property_id_ref: 'COL', stay_start: '2026-04-28', stay_end: '2026-05-01' },
      { id: 'autre', user_id: AUTRE, property_id_ref: 'COL', stay_start: '2026-04-28', stay_end: '2026-05-01' }
    ]
  }), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, ['mien'])
})

// ─── Ce que la LISTE promet : les plus récents, et elle le dit quand elle coupe ─

test('voie 1 : la troncature lève le drapeau, elle ne se tait plus', async () => {
  // ⚠ CONSTAT DE REVIEW, ET IL ANNULAIT LE CORRECTIF PRÉCÉDENT.
  // La voie 1 tronquait sans jamais poser `tronque`, contrairement à la voie 2.
  // Depuis que le COMPTEUR est exact, l'écran affichait « 577 avis pris en
  // compte » au-dessus d'une liste amputée présentée comme complète — la
  // contradiction exacte que ce chantier dit fermer.
  const { MAX_IDS } = require('../lib/attribution-prestataire')
  const avis = Array.from({ length: MAX_IDS + 5 }, (_, i) => ({
    id: 'a' + i, user_id: U, statut: 'confirme', menage_event_id: 'e1',
    received_at: '2026-08-' + String((i % 28) + 1).padStart(2, '0') + 'T00:00:00Z'
  }))
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [{ id: 'e1', user_id: U, token: 'regina-x' }],
    periodes: [], avis
  }), { userId: U, prestataireId: P_REGINA })
  assert.strictEqual(r.ids.length, MAX_IDS, 'la liste reste bornée')
  assert.strictEqual(r.tronque, true, 'et elle le DIT')
})

test('la borne globale garde les plus RÉCENTS, toutes voies confondues', async () => {
  // ⚠ La `Map` se remplit voie 1 puis voie 2 : trancher sur ses clés prenait
  // TOUTE la voie 1 avant de regarder la voie 2. Un avis de période plus récent
  // qu'un avis de ménage n'entrait donc jamais dans la liste. Les `order` posés
  // dans chaque voie n'ordonnent qu'à l'intérieur d'une voie.
  const { MAX_IDS } = require('../lib/attribution-prestataire')
  // La voie 1 sature la borne, mais avec des avis ANCIENS.
  const anciens = Array.from({ length: MAX_IDS }, (_, i) => ({
    id: 'vieux' + i, user_id: U, statut: 'confirme', menage_event_id: 'e1',
    received_at: '2024-01-01T00:00:00Z'
  }))
  const recent = { id: 'recent', user_id: U, statut: 'confirme',
                   property_id_ref: 'COL', received_at: '2026-09-01T00:00:00Z' }
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [{ id: 'e1', user_id: U, token: 'regina-x' }],
    periodes: [{ user_id: U, provider_id: P_REGINA, property_id_ref: 'COL',
                 debut: null, fin: null }],
    avis: [...anciens, recent]
  }), { userId: U, prestataireId: P_REGINA })
  assert.strictEqual(r.ids.length, MAX_IDS)
  assert.ok(r.ids.includes('recent'),
    'l\'avis le plus récent doit entrer, même s\'il vient de la seconde voie')
  assert.strictEqual(r.tronque, true)
})

test('la borne globale trie sur la MÊME clé que les requêtes', async () => {
  // ⚠ CONSTAT DE REVIEW, et c'est la même famille que le défaut que le tri
  // global venait corriger. Les deux voies trient et TRONQUENT côté base sur
  // `received_at` ; le tri global se faisait sur `dateDeRattachement`
  // (`stay_end ?? received_at`). Au-delà de la borne, les 150 gardés par une
  // voie n'étaient donc pas les 150 premiers du tri final : la promesse « les
  // plus récents » ne tenait toujours pas.
  //
  // Le cas qui les sépare : un avis RÉCEMMENT REÇU dont le séjour est ANCIEN.
  // Trié par date de rattachement il part au fond ; par date de réception il
  // remonte — et c'est la réception que la PWA affiche (`recuLe`).
  const { MAX_IDS } = require('../lib/attribution-prestataire')
  const remplissage = Array.from({ length: MAX_IDS }, (_, i) => ({
    id: 'p' + i, user_id: U, statut: 'confirme', property_id_ref: 'COL',
    stay_end: '2026-06-15', received_at: '2026-06-20T00:00:00Z'
  }))
  const recentMaisVieuxSejour = {
    id: 'recu-hier', user_id: U, statut: 'confirme', property_id_ref: 'COL',
    stay_end: '2020-01-01',                       // séjour très ancien
    received_at: '2026-09-01T00:00:00Z'           // mais reçu en dernier (ère d'avant)
  }
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [],
    periodes: [{ user_id: U, provider_id: P_REGINA, property_id_ref: 'COL',
                 debut: null, fin: null }],
    avis: [...remplissage, recentMaisVieuxSejour]
  }), { userId: U, prestataireId: P_REGINA })
  assert.strictEqual(r.ids.length, MAX_IDS)
  assert.ok(r.ids.includes('recu-hier'),
    'l\'avis reçu hier doit entrer, même si son séjour est de 2020')
  assert.strictEqual(r.tronque, true)
})

// ─── La voie 0 : le ménage qui a PRÉPARÉ le séjour (spec-attribution-avis-menage) ─
// ⚠ LE CAS RÉEL DU 6 DÉCEMBRE 2026. Sur Ofuro Futari, Lena Lou avait préparé
// 24 séjours notés, 10 compliments, et n'en voyait AUCUN ; Tiphaine, par une
// période ouverte « sans fin », les comptait tous. Ces tests reproduisent ce
// bien : trois personnes, une période ouverte, des ménages de la table `menages`.

const P_LENA = 'profil-lena'
const LENA = { id: P_LENA, account_user_id: U, pwa_token: 'lena-z', active: true }
const TIPH_ACTIVE = { ...TIPHAINE, pwa_token: 'tiph-y', active: true }
const OFURO = 'OFURO'
// `status` : la colonne est NOT NULL en base, et la voie 0 ecarte les annules.
const MEN_LENA = { id: 'men-lena', user_id: U, provider_id: P_LENA, status: 'accepted' }
const MEN_TIPH = { id: 'men-tiph', user_id: U, provider_id: P_TIPH, status: 'accepted' }
const PERIODE_OUVERTE = { user_id: U, provider_id: P_TIPH, property_id_ref: OFURO, debut: '2026-09-14', fin: null }
const prepareePar = (id, menageId, jour = '2026-10-10') => ({
  id, user_id: U, property_id_ref: OFURO, menage_id: menageId,
  stay_start: jour, received_at: jour + 'T12:00:00Z'
})
const donneesOfuro = () => ({
  profils: [LENA, TIPH_ACTIVE],
  menagesEntite: [MEN_LENA, MEN_TIPH],
  periodes: [PERIODE_OUVERTE],
  avis: [prepareePar('par-lena', 'men-lena'), prepareePar('par-tiph', 'men-tiph', '2026-10-20')]
})

test('voie 0 : l\'avis va à la personne du ménage qui a PRÉPARÉ le séjour', async () => {
  const r = await avisDuPrestataire(fauxClient(donneesOfuro()), { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['par-lena'])
  assert.strictEqual(r.parMenage, 1)
})

test('après la bascule, une période ouverte ne compte PLUS le travail des autres', async () => {
  const r = await avisDuPrestataire(fauxClient(donneesOfuro()), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(r.ids, ['par-tiph'], 'Tiphaine garde le sien, pas celui de Lena Lou')
  assert.strictEqual(r.parPeriode, 0)
})

test('voie 0 : SANS jeton, la personne garde ses ménages', async () => {
  // Une prestataire qui n'a jamais ouvert sa page a quand même fait le ménage.
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(), profils: [{ ...LENA, pwa_token: null }] }),
    { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['par-lena'])
})

test('après la bascule, le lien par ÉVÉNEMENT ne compte plus', async () => {
  // Il visait le ménage d'APRÈS le séjour : la personne prévenue du départ.
  const r = await avisDuPrestataire(fauxClient({
    profils: [REGINA],
    menages: [{ id: 'e1', user_id: U, token: 'regina-x' }],
    avis: [{ id: 'a1', user_id: U, menage_event_id: 'e1', property_id_ref: '209413',
             stay_start: '2026-10-01', received_at: '2026-10-08T00:00:00Z' }]
  }), { userId: U, prestataireId: P_REGINA })
  assert.deepStrictEqual(r.ids, [])
})

test('avant la bascule, la voie 0 ne compte pas : les deux ères sont DISJOINTES', async () => {
  // Le même ménage, de part et d'autre de la bascule (en dur : la veille).
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    avis: [prepareePar('vieux', 'men-lena', '2026-09-02'), prepareePar('nouveau', 'men-lena', '2026-09-03')] }),
  { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['nouveau'])
  assert.strictEqual(BASCULE, '2026-09-03', 'la bascule est le jour où `menages` est née')
})

test('le jour de la bascule appartient à l\'ère des ménages', async () => {
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(), avis: [prepareePar('pile', 'men-lena', BASCULE)] }),
    { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['pile'])
})

test('sans séjour connu, c\'est la RÉCEPTION qui situe l\'avis', async () => {
  const sansSejour = (id, recu) => ({ id, user_id: U, property_id_ref: OFURO, menage_id: 'men-lena', stay_start: null, received_at: recu })
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(), avis: [
    sansSejour('recu-apres', '2026-09-03T00:00:00Z'), sansSejour('recu-avant', '2026-09-02T23:59:59Z')] }),
  { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['recu-apres'])
})

test('un avis SANS aucune date n\'est d\'aucune ère, donc à personne', async () => {
  // Le même ménage, deux avis : celui qui a une date lui revient, l'autre non.
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    avis: [{ id: 'muet', user_id: U, property_id_ref: OFURO, menage_id: 'men-lena' },
           prepareePar('date', 'men-lena')] }),
  { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['date'])
})

test('voie 0 : le ménage d\'un AUTRE compte n\'attribue rien', async () => {
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    menagesEntite: [{ ...MEN_LENA, user_id: AUTRE }, { id: 'men-lena-2', user_id: U, provider_id: P_LENA, status: 'accepted' }],
    avis: [prepareePar('autre-compte', 'men-lena'), prepareePar('le-sien', 'men-lena-2', '2026-10-12')] }),
  { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['le-sien'])
})

test('voie 0 : un ménage RÉASSIGNÉ emporte son avis', async () => {
  // La personne se lit sur le ménage à chaque affichage, jamais figée sur l'avis.
  // Sans période ici : seul le ménage peut attribuer.
  const d = donneesOfuro()
  d.periodes = []
  d.menagesEntite = [{ ...MEN_LENA, provider_id: P_TIPH }, MEN_TIPH]
  const lena = await avisDuPrestataire(fauxClient(d), { userId: U, prestataireId: P_LENA })
  const tiph = await avisDuPrestataire(fauxClient(d), { userId: U, prestataireId: P_TIPH })
  assert.deepStrictEqual(lena.ids, [])
  assert.deepStrictEqual(tiph.ids.sort(), ['par-lena', 'par-tiph'])
})

test('voie 0 : la troncature lève le drapeau', async () => {
  const { MAX_IDS } = require('../lib/attribution-prestataire')
  const avis = Array.from({ length: MAX_IDS + 3 }, (_, i) => prepareePar('l' + i, 'men-lena',
    '2026-1' + (i % 2) + '-' + String((i % 28) + 1).padStart(2, '0')))
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(), avis }), { userId: U, prestataireId: P_LENA })
  assert.strictEqual(r.ids.length, MAX_IDS)
  assert.strictEqual(r.tronque, true)
})

// ─── Constats de la revue du 6 décembre 2026 ────────────────────────────────

test('voie 0 : un ménage ANNULÉ n\'attribue plus rien, même avant le passage du cron', async () => {
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    menagesEntite: [{ ...MEN_LENA, status: 'cancelled' }, MEN_TIPH] }),
  { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, [])
})

test('migration ABSENTE : la voie 0 est sautée, les voies d\'avant la bascule marchent encore', async () => {
  const r = await avisDuPrestataire(fauxClient({
    profils: [TIPHAINE],
    periodes: [{ user_id: U, provider_id: P_TIPH, property_id_ref: 'COL', debut: null, fin: null }],
    avis: [{ id: 'vieux', user_id: U, property_id_ref: 'COL', stay_start: '2026-05-01', stay_end: '2026-05-03' }],
    erreurPrepare: { code: 'PGRST200', message: "Could not find a relationship between 'ota_reviews' and 'menages'" }
  }), { userId: U, prestataireId: P_TIPH })
  assert.strictEqual(r.erreur, undefined)
  assert.deepStrictEqual(r.ids, ['vieux'])
})

test('une AUTRE panne de la voie 0 reste une panne', async () => {
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    erreurPrepare: { code: '57014', message: 'timeout' } }), { userId: U, prestataireId: P_LENA })
  assert.strictEqual(r.erreur, true)
})

test('l\'ère se lit sur la FIN du séjour quand l\'arrivée manque', async () => {
  const finSeule = (id, fin) => ({ id, user_id: U, property_id_ref: OFURO, menage_id: 'men-lena', stay_start: null, stay_end: fin })
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    avis: [finSeule('fin-apres', '2026-10-01'), finSeule('fin-avant', '2026-08-01')] }),
  { userId: U, prestataireId: P_LENA })
  assert.deepStrictEqual(r.ids, ['fin-apres'])
})

test('voie 0 : la borne garde les avis DATÉS les plus récents, pas les non datés', async () => {
  const { MAX_IDS } = require('../lib/attribution-prestataire')
  const dates = Array.from({ length: MAX_IDS }, (_, i) => prepareePar('d' + i, 'men-lena',
    '2026-1' + (i % 2) + '-' + String((i % 28) + 1).padStart(2, '0')))
  const sansDate = { id: 'sans-date', user_id: U, property_id_ref: OFURO, menage_id: 'men-lena',
    stay_start: '2026-10-05', received_at: null }
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(), avis: [sansDate, ...dates] }),
    { userId: U, prestataireId: P_LENA })
  assert.strictEqual(r.ids.length, MAX_IDS)
  assert.ok(!r.ids.includes('sans-date'), 'un avis sans date de réception passe en dernier')
  assert.strictEqual(r.tronque, true)
})

test('une colonne MANQUANTE dans l\'embed n\'est pas une migration absente : c\'est une panne', async () => {
  // Constat 2 de la seconde revue : seule l'absence de la RELATION saute la
  // voie 0. Une colonne renommée la sauterait pour toujours, en silence.
  const r = await avisDuPrestataire(fauxClient({ ...donneesOfuro(),
    erreurPrepare: { code: '42703', message: 'column menages_1.status does not exist' } }), { userId: U, prestataireId: P_LENA })
  assert.strictEqual(r.erreur, true)
})

test('la voie 0 n\'est sondée qu\'UNE fois par client', async () => {
  const journal = []
  const sb = fauxClient(donneesOfuro(), journal)
  await avisDuPrestataire(sb, { userId: U, prestataireId: P_LENA })
  await avisDuPrestataire(sb, { userId: U, prestataireId: P_TIPH })
  const sondes = journal.filter(j => j.table === 'ota_reviews' && j.limit === 0)
  assert.strictEqual(sondes.length, 1)
})

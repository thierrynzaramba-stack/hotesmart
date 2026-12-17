// tests/avis-cartes-endpoint.test.js — l'action `cartes` de api/avis.js (recette
// de Thierry du 7 octobre 2026) : une carte par sejour, trois sections, les
// compteurs sans les avis masques, et LES MEMES GARDES que `list` et
// `evaluations` (domaine avis, perimetre par bien, sejour sous `reservations`).
//
// ⚠ La route lit l'horloge : dates RELATIVES a aujourd'hui (regle du depot).

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'

const { evaluerOr } = require('./faux-postgrest')
const { OR_VOYAGEUR_A_ECRIT } = require('../lib/avis/naissance')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

const PROD = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const TIERS = '33333333-3333-4333-8333-333333333333'
const REF_A = '0544fd9a-6579-44e7-b75e-19c63a2019ba'
const REF_B = '209413'
const BIEN_A = { id: 'aa11bb22-cc33-4dd4-8ee5-ff6677889900', user_id: PROD, name: 'Colomiers', provider: 'channex', provider_property_id: REF_A }
const BIEN_B = { id: 'bb22cc33-dd44-4ee5-8ff6-001122334455', user_id: PROD, name: 'La bulle', provider: 'beds24', provider_property_id: REF_B }
const MODULES = ['../api/avis', '../lib/require-permission', '../lib/permissions', '../lib/cron-reviews-classify', '../lib/cron-shared', '../lib/stats-avis']

const jour = n => new Date(Date.now() + n * 86400000).toISOString()
const j10 = n => jour(n).slice(0, 10)

function preparer ({ user = PROD, profil = null, permissions = null, avis = [], evaluations = [], snapshots = [], menages = [], prestataires = [], relationTraduction = true,
                     // La personne du menage qui a PREPARE chaque sejour, rendue par la
                     // fonction SQL `preparateurs_des_sejours` (spec-attribution-avis-menage).
                     prepares = [] } = {}) {
  // `resume_bien_avis` : vide tant qu'un test ne l'a pas rempli par le VRAI
  // writer (`remplirResume`) — l'ecran lit les chiffres, il ne les calcule plus.
  const resume = []
  const etat = { requetes: [], resume }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
    rpc (nom, args) {
      etat.rpcs = etat.rpcs || []
      etat.rpcs.push({ nom, args })
      if (nom !== 'preparateurs_des_sejours') return Promise.resolve({ data: [], error: null })
      const demandes = new Set((args.p_sejours || []).map(x => x.booking_id))
      // Comme la fonction : le nom vient du profil DU COMPTE.
      const profil = id => prestataires.find(p => p.id === id && p.account_user_id === args.p_user)
      return Promise.resolve({ data: prepares.filter(p => p.user_id === args.p_user && demandes.has(p.reservation) && profil(p.prestataire))
        .map(({ reservation, prestataire }) => ({ reservation, prestataire,
          prenom: profil(prestataire).first_name, nom: profil(prestataire).last_name })), error: null })
    },
    from (nom) {
      const q = { table: nom, _f: {}, _ins: [], _neq: {} }
      etat.requetes.push(q)
      const chain = {
        select (c, o) { q._col = c; q._count = o && o.count; q._head = !!(o && o.head); return chain },
        eq (c, v) { q._f[c] = v; return chain },
        neq (c, v) { q._neq[c] = v; return chain },
        // ⚠ LES `or` S'ACCUMULENT. Il n'y en avait qu'un — le perimetre — et le
        // double le traitait comme tel. Depuis le 20 octobre 2026,
        // `ratioProprete` en pose un second (« le voyageur a ecrit ») : garder
        // un seul champ faisait que le dernier ecrasait le premier, et toutes
        // les lignes etaient filtrees.
        or (e) { (q._ors = q._ors || []).push(String(e)); q._or = e; return chain },
        gte (c, v) { q._gte = [c, v]; return chain },
        // ⚠ `gt` EST HONORE : `requeteDesNotes` filtre les notes exploitables
        // en SQL (`.gt('overall_score', 0)`, meme predicat que `microSurCinq`).
        // Sans cette ligne, le double levait et l'action rendait 500.
        gt (c, v) { (q._gts = q._gts || []).push([c, v]); return chain },
        in (c, v) { q._ins.push([c, (v || []).map(String)]); return chain },
        is () { return chain }, not (c, op, v) { if (op === 'is' && v === null) q._nonNul = c; return chain },
        order () { return chain }, limit () { return chain },
        range (a, z) { q._range = [a, z]; return chain },
        maybeSingle: async () => { const r = await rep(); return { data: (r.data || [])[0] || null, error: r.error } },
        then (ok, ko) { return rep().then(ok, ko) },
      }
      const garde = (l) => Object.entries(q._f).every(([c, v]) => (c === 'statut' ? (l.statut || 'confirme') === v : c === 'is_hidden' ? (l.is_hidden === true) === v : String(l[c]) === String(v)))
        && q._ins.every(([c, vs]) => vs.includes(String(l[c])))
        && Object.entries(q._neq).every(([c, v]) => (c === 'statut' ? (l.statut || 'confirme') : l[c]) !== v)
        && (!q._gte || String(l[q._gte[0]] || '') >= String(q._gte[1]))
        && (q._gts || []).every(([c, v]) => {
          const a = Number(l[c]); const b = Number(v)
          if (Number.isFinite(a) && Number.isFinite(b)) return a > b
          return l[c] != null && String(l[c]) > String(v)
        })
        // ⚠ LES DEUX APPORTS : le curseur (`_gts`) vient du lot « notes en un
        // appel », l'accumulation des `or` du lot « objet vide ». Garder un
        // seul `_or` faisait ecraser le perimetre par la population, et toutes
        // les lignes etaient filtrees.
        && (q._ors || []).every(e => e === OR_VOYAGEUR_A_ECRIT
          // La population : evaluee par le meme modele que les autres tests.
          ? evaluerOr(l, e)
          // Le perimetre : la liste des references autorisees.
          : e.includes(String(l.property_id_ref || l.provider_property_id)))
        && (!q._nonNul || l[q._nonNul] != null)
      function rep () {
        let lignes
        // Avant la migration du 11 novembre 2026, PostgREST ne connait pas la
        // relation embarquee : PGRST200, comme en vrai.
        if (nom === 'ota_reviews' && !relationTraduction && /avis_traductions/.test(String(q._col || ''))) {
          return Promise.resolve({ data: null, error: { code: 'PGRST200', message: "Could not find a relationship between 'ota_reviews' and 'avis_traductions'" } })
        }
        if (nom === 'properties') lignes = [BIEN_A, BIEN_B]
        else if (nom === 'ota_reviews') {
          // La traduction n'arrive que si la lecture l'embarque, comme en vrai.
          const embarquee = /avis_traductions/.test(String(q._col || ''))
          lignes = avis.map(a => {
            const l = { ...a, cache: a.is_hidden === true ? true : a.is_hidden === false ? false : undefined }
            if (!embarquee) delete l.traduction
            return l
          })
        }
        else if (nom === 'guest_evaluations') lignes = evaluations
        else if (nom === 'bookings_snapshot') lignes = snapshots
        else if (nom === 'menages') lignes = menages
        else if (nom === 'resume_bien_avis') lignes = resume
        else if (nom === 'profiles') {
          // Deux usages : la garde (profil du membre) et le nom des prestataires.
          if (q._ins.length) lignes = prestataires
          else lignes = profil && profil.account_user_id === q._f.account_user_id && profil.member_user_id === q._f.member_user_id ? [profil] : []
          if (!q._ins.length) return Promise.resolve({ data: lignes, error: null })
        } else if (nom === 'profile_permissions') {
          const table = [{ profile_id: 'profil-tiers', avis: 'write', property_scope: 'all' }]
          if (permissions && profil) table.push({ ...permissions, profile_id: profil.id })
          return Promise.resolve({ data: table.filter(r => q._f.profile_id == null || r.profile_id === q._f.profile_id), error: null })
        } else lignes = []
        let c = lignes.filter(garde)
        if (q._count === 'exact') return Promise.resolve({ data: q._head ? null : c, count: c.length, error: null })
        if (q._range) c = c.slice(q._range[0], q._range[1] + 1)
        return Promise.resolve({ data: c, error: null })
      }
      return chain
    },
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  etat.client = client
  return etat
}

// ⚠ LES CHIFFRES DE LA PAGE SONT CEUX DU WRITER (lot Avis V5, etape 2). Ce
// test les fait ecrire par le VRAI `calculerResumeAvis`, sur les memes avis que
// les cartes : les regles de population (masque, objet vide) restent donc
// prouvees de bout en bout, de la ligne d'avis au chiffre servi.
async function remplirResume (etat, userId = PROD) {
  const { calculerResumeAvis } = require('../lib/avis/resume')
  const r = await calculerResumeAvis(etat.client, { userId, aBlanc: true, alarme: async () => {} })
  etat.resume.push(...r.lignes.map(l => ({ ...l, user_id: userId, calcule_le: r.calcule_le })))
  return r
}
const reponse = () => { const r = { code: null, body: null }; r.status = c => { r.code = c; return r }; r.json = b => { r.body = b; return r }; r.setHeader = () => {}; return r }
const appeler = async (query, headers = {}) => {
  const res = reponse()
  await require('../api/avis')({ method: 'GET', query: { action: 'cartes', ...query }, body: null, headers: { authorization: 'Bearer jeton', ...headers } }, res)
  return res
}

const avisDe = (id, extra = {}) => ({ id, user_id: PROD, provider: 'channex', ota: 'airbnb', statut: 'confirme', property_id_ref: REF_A, content: 'Top', content_public: 'Top', overall_score: 10, ai_clean_verdict: 'positif', ai_analyzed_at: jour(-2), received_at: jour(-2), is_hidden: false, ...extra })
const MASQUE = avisDe('m', { is_hidden: true, overall_score: 0, content: null, content_public: null, booking_uid: 'u-masque' })
const EVAL = { id: 'e1', user_id: PROD, booking_uid: 'u-masque', property_id: BIEN_A.id, property_id_ref: REF_A, ota: 'airbnb', status: 'a_remplir', deadline_at: jour(5), published_at: null, public_text: null, ota_review_id: 'm', created_at: jour(-3) }
const SNAP = { user_id: PROD, booking_id: 'u-masque', property_id: REF_A, snapshot: { firstName: 'Angela', lastName: 'X', arrival: j10(-4), departure: j10(-3) } }

test('LE TEST QUI COMPTE (points A, C, E) : le titulaire — une carte par sejour, trois sections, et le masque ne compte ni au total ni a la note', async () => {
  const etat = preparer({ avis: [avisDe('a1', { overall_score: 8 }), MASQUE, avisDe('vieux', { received_at: jour(-90), overall_score: 10 })], evaluations: [EVAL], snapshots: [SNAP] })
  await remplirResume(etat)
  const r = await appeler({ periode: 'toujours' })
  assert.equal(r.code, 200)
  assert.deepEqual(r.body.cartes.attente.map(c => c.cle), ['sejour:u-masque'])
  const c = r.body.cartes.attente[0]
  assert.equal(c.avis[0].masque, true)
  assert.equal(c.avis[0].note_sur_5, null)
  assert.deepEqual(c.voyageur, { prenom: 'Angela', nom: 'X' })
  assert.deepEqual(r.body.cartes.recents.map(x => x.cle), ['avis:a1'])
  assert.equal(r.body.cartes.anciens, null, 'les anciens ne partent que sur demande')
  assert.equal(r.body.anciens_total, 1)
  assert.equal(r.body.stats.total, 2, 'le masque est hors du total')
  // ⚠ SUR 5 (decision de Thierry, 20 octobre 2026) : 8 et 10 sur l echelle du
  // coeur font 4,0 et 5,0, donc 4,5. Et le 0 du masque ne compte toujours pas —
  // ni comme avis masque, ni comme objet vide.
  assert.equal(r.body.stats.note_sur_5, 4.5, 'note de 8 et 10 : ni le 0 du masque')
  assert.equal(r.body.stats.moyenne, undefined, 'plus de moyenne sur 10 : elle invitait a rediviser')
  const avec = await appeler({ periode: 'toujours', anciens: '1' })
  assert.deepEqual(avec.body.cartes.anciens.map(x => x.cle), ['avis:vieux'])
})

test('SECURITE : un avis d un AUTRE compte n apparait jamais', async () => {
  preparer({ avis: [avisDe('a1'), avisDe('tiers', { user_id: TIERS })] })
  const r = await appeler({ anciens: '1' })
  const toutes = [...r.body.cartes.attente, ...r.body.cartes.recents, ...r.body.cartes.anciens]
  assert.deepEqual(toutes.map(c => c.cle), ['avis:a1'])
})

const membre = (permissions) => ({
  user: MEMBRE,
  profil: { id: 'profil-1', account_user_id: PROD, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' },
  permissions,
})
const enTantQueMembre = q => appeler(q, { 'x-compte': PROD })

test('SECURITE : un membre limite a un bien ne voit que ses cartes ; l autre bien demande est REFUSE', async () => {
  preparer({ ...membre({ avis: 'read', reservations: 'read', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: [REF_A] }),
    avis: [avisDe('a1'), avisDe('b1', { property_id_ref: REF_B, provider: 'beds24', ota: 'booking' })] })
  const r = await enTantQueMembre({ anciens: '1' })
  assert.equal(r.code, 200)
  assert.deepEqual([...r.body.cartes.recents, ...r.body.cartes.anciens].map(c => c.cle), ['avis:a1'])
  assert.deepEqual(r.body.biens.map(b => b.provider_property_id), [REF_A])
  assert.equal((await enTantQueMembre({ bien: REF_B })).code, 403)
})

test('SECURITE : un membre `avis: read` / `reservations: none` ne recoit ni le nom ni les dates du sejour d un avis seul', async () => {
  preparer({ ...membre({ avis: 'read', reservations: 'none', property_scope: 'all' }),
    avis: [avisDe('a1', { booking_uid: 'u1', guest_name: 'Fanny D.', stay_start: j10(-5), stay_end: j10(-3) })],
    snapshots: [{ user_id: PROD, booking_id: 'u1', property_id: REF_A, snapshot: { firstName: 'Fanny', lastName: 'D.', arrival: j10(-5), departure: j10(-3) } }] })
  const r = await enTantQueMembre({})
  assert.equal(r.code, 200)
  const c = r.body.cartes.recents[0]
  assert.equal(c.voyageur, null)
  assert.equal(c.depart, null)
  assert.ok(!JSON.stringify(r.body).includes('Fanny'), 'le nom ne sort nulle part')
  assert.ok(!JSON.stringify(r.body).includes(j10(-5)) && !JSON.stringify(r.body).includes(j10(-3)), 'ni les dates du sejour')
  assert.ok(!JSON.stringify(r.body).includes('u1'), 'ni l identifiant de la reservation')
})

test('SECURITE : un membre `avis: none` est refuse', async () => {
  preparer({ ...membre({ avis: 'none', property_scope: 'all' }), avis: [avisDe('a1')] })
  assert.equal((await enTantQueMembre({})).code, 403)
})

test('SECURITE : une EVALUATION d un autre bien n apparait pas chez un membre limite', async () => {
  preparer({ ...membre({ avis: 'read', reservations: 'read', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: [REF_A] }),
    evaluations: [EVAL, { ...EVAL, id: 'e2', booking_uid: 'u-b', property_id: BIEN_B.id, property_id_ref: REF_B, ota_review_id: null }] })
  const r = await enTantQueMembre({ anciens: '1' })
  const toutes = [...r.body.cartes.attente, ...r.body.cartes.recents, ...r.body.cartes.anciens]
  assert.deepEqual(toutes.map(c => c.cle), ['sejour:u-masque'])
})

test('LE TEST QUI COMPTE : un objet d avis VIDE ne fait PAS de carte, et ne compte pas', async () => {
  // Decision de Thierry du 20 octobre 2026 : « un objet d'avis vide ne compte
  // nulle part (compte, ratio, cartes), meme regle que Logements ». L'objet
  // Channex nait cache et vide ; s'il arrive REVELE et vide (la mesure du
  // 18 novembre 2026 dit qu'il reste plutot masque), il avait une carte a lui, « 1 avis
  // recu » dans la tuile, et « 0/10 » affiche — pendant que /logements disait
  // « Aucun avis » pour le meme bien.
  const VIDE = avisDe('objet-vide', { overall_score: null, content: null, content_public: null, is_hidden: false })
  const etat = preparer({ avis: [avisDe('a1', { overall_score: 8 }), VIDE] })
  await remplirResume(etat)
  const r = await appeler({ periode: 'toujours', anciens: '1' })
  assert.equal(r.code, 200)
  const toutes = [...r.body.cartes.attente, ...r.body.cartes.recents, ...(r.body.cartes.anciens || [])]
  assert.deepEqual(toutes.flatMap(c => c.avis.map(a => a.id)), ['a1'],
    'l objet vide ne fait pas de carte')
  assert.equal(r.body.stats.total, 1, '« 1 avis recu » pour un objet vide etait le defaut')
  assert.equal(r.body.stats.note_sur_5, 4, '8 / 10 = 4 / 5')
})

test('un avis MASQUE, lui, garde sa carte : c est un avis DEPOSE', async () => {
  // La contre-epreuve du test precedent. Masque et vide n'ont ni note ni texte
  // VISIBLES — mais le masque est un avis bel et bien depose, que la carte dit
  // « masque par Airbnb jusqu a votre evaluation ». Ecarter les deux ferait
  // disparaitre une evaluation a faire.
  preparer({ avis: [MASQUE], evaluations: [EVAL], snapshots: [SNAP] })
  const r = await appeler({ periode: 'toujours' })
  assert.deepEqual(r.body.cartes.attente.map(c => c.cle), ['sejour:u-masque'])
  assert.equal(r.body.cartes.attente[0].avis[0].masque, true)
  assert.equal(r.body.cartes.attente[0].avis[0].note_sur_5, null, 'jamais « 0 / 5 » sur un masque')
})

test('LE TEST QUI COMPTE : plus AUCUN « /10 » ne descend vers l ecran', async () => {
  preparer({ avis: [avisDe('a1', { overall_score: 9 })] })
  const r = await appeler({ periode: 'toujours' })
  const brut = JSON.stringify(r.body)
  assert.ok(!/"note":/.test(brut), 'le champ `note` sur 10 ne descend plus : il invitait a reconvertir')
  const carte = [...r.body.cartes.recents, ...r.body.cartes.attente][0]
  assert.equal(carte.avis[0].note_sur_5, 4.5)
})

// ─── Les chiffres viennent du résumé (lot Avis V5, étape 2 ; spec §10.5) ────
test('LE TEST QUI COMPTE : les chiffres sont LUS dans le résumé — plus aucun comptage d avis à la lecture', async () => {
  const etat = preparer({ avis: [avisDe('a1', { overall_score: 8 })] })
  const ecrit = await remplirResume(etat)
  etat.requetes.length = 0
  const r = await appeler({ periode: '30j' })
  assert.equal(r.code, 200)
  assert.equal(r.body.stats.total, 1)
  assert.equal(r.body.stats.calcule_le, ecrit.calcule_le, 'l heure du calcul part avec les chiffres')
  const comptages = etat.requetes.filter(q => q.table === 'ota_reviews' && (q._head || q._count === 'exact'))
  assert.equal(comptages.length, 0, 'aucun comptage d avis : les quatre comptages de ratioProprete ont disparu')
  const notes = etat.requetes.filter(q => q.table === 'ota_reviews' && (q._gts || []).some(([c]) => c === 'overall_score'))
  assert.equal(notes.length, 0, 'aucune lecture des notes : notesDuPerimetre a disparu de l ecran')
  assert.equal(etat.requetes.filter(q => q.table === 'resume_bien_avis').length, 1, 'une lecture du résumé')
})

test('sans résumé : « pas encore calculé », jamais un zéro', async () => {
  preparer({ avis: [avisDe('a1')] })
  const r = await appeler({ periode: '30j' })
  assert.equal(r.code, 200)
  assert.deepEqual(r.body.stats, { periode: '30j', motif: 'pas_encore_calcule' })
})

test('SECURITE : un membre limité ne lit que les lignes de SES biens, et un bien demandé seul ne lit que la sienne', async () => {
  const etat = preparer({ ...membre({ avis: 'read', reservations: 'read', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: [REF_A] }),
    avis: [avisDe('a1', { overall_score: 10 }), avisDe('b1', { property_id_ref: REF_B, provider: 'beds24', ota: 'booking', overall_score: 2, ai_clean_verdict: 'remarque' })] })
  await remplirResume(etat)
  const r = await enTantQueMembre({ periode: 'toujours' })
  assert.equal(r.code, 200)
  assert.deepEqual([r.body.stats.total, r.body.stats.positif, r.body.stats.remarque, r.body.stats.note_sur_5], [1, 1, 0, 5], JSON.stringify(r.body.stats))
  const lecture = etat.requetes.find(q => q.table === 'resume_bien_avis')
  // Le perimetre part DANS la requete, tel que les cartes le posent : uuid et
  // reference melanges (le trigger tient les deux), jamais la reference de B.
  assert.equal(lecture._ins.length, 1)
  assert.equal(lecture._ins[0][0], 'property_id_ref')
  assert.ok(lecture._ins[0][1].includes(REF_A) && !lecture._ins[0][1].includes(REF_B), 'le périmètre part dans la requête')
  assert.equal(lecture._f.user_id, PROD, 'le compte cible, jamais l identite du membre')
})

test('un bien demandé sans ligne (logement neuf) : « pas encore calculé », pas les chiffres des autres', async () => {
  const etat = preparer({ avis: [avisDe('a1')] })
  await remplirResume(etat)
  etat.resume.splice(0, etat.resume.length, ...etat.resume.filter(l => l.property_id_ref !== REF_B))
  const r = await appeler({ periode: 'toujours', bien: REF_B })
  assert.equal(r.code, 200)
  assert.equal(r.body.stats.motif, 'pas_encore_calcule')
})

// ─── Le retour privé (décisions de Thierry du 11 novembre 2026) ─────────────
// Spec : docs/specs/avis-v5/spec-retour-prive.md. Il sort sous le droit `avis`
// (Q1 = B : le titulaire ET les membres `avis`), sur le perimetre de biens.
const toutesLesCartes = (body) => [...(body.cartes.attente || []), ...(body.cartes.recents || []), ...(body.cartes.anciens || [])]
const avisParId = (body) => Object.fromEntries(toutesLesCartes(body).flatMap(c => c.avis).map(a => [a.id, a]))

// ⚠ PAS D'ASSERTION « RIEN POUR BOOKING » ICI (revue du lot, constat 5) : aucun
// code de la page ne filtre par canal, c'est le WRITER qui ne pose jamais de
// retour prive pour Booking (`extraireContenu`, lib/cron-channel-reviews.js).
// Une fixture deja nulle ne prouvait que la fixture.
test('LE TEST QUI COMPTE : la carte porte le retour privé ; rien pour un avis masqué ni pour un texte blanc', async () => {
  const etat = preparer({ avis: [
    avisDe('a1', { content_private: 'Le chauffage ne marchait pas.' }),
    avisDe('vide', { content_private: '   ' }),
    { ...MASQUE, content_private: 'Ne doit pas sortir.' }
  ] })
  const r = await appeler({ periode: 'toujours' })
  assert.equal(r.code, 200)
  const a = avisParId(r.body)
  assert.equal(a.a1.texte_prive, 'Le chauffage ne marchait pas.')
  assert.equal(a.vide.texte_prive, null, 'un texte blanc n est pas un retour')
  assert.equal(a.m.texte_prive, null, 'un avis masqué ne montre rien')
  assert.doesNotMatch(JSON.stringify(r.body), /Ne doit pas sortir/)
  // ⚠ LE DOUBLE RENVOIE LA LIGNE ENTIERE, quelle que soit la selection : sans
  // cette assertion, retirer la colonne de la lecture restait vert (mesure par
  // mutation). C'est la lecture REELLE qui doit la demander.
  const lecture = etat.requetes.find(q => q.table === 'ota_reviews' && /\bbooking_uid\b/.test(String(q._col || '')))
  assert.ok(lecture, 'la lecture des avis pour les cartes')
  assert.match(String(lecture._col), /\bcontent_private\b/)
})

test('SECURITE : un membre « avis » lit le retour privé de SES biens, jamais celui des autres', async () => {
  preparer({ ...membre({ avis: 'read', reservations: 'none', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: [REF_A] }),
    avis: [avisDe('a1', { content_private: 'Privé de A' }),
           avisDe('b1', { property_id_ref: REF_B, content_private: 'Privé de B' })] })
  const r = await enTantQueMembre({ periode: 'toujours' })
  assert.equal(r.code, 200)
  assert.equal(avisParId(r.body).a1.texte_prive, 'Privé de A')
  assert.doesNotMatch(JSON.stringify(r.body), /Privé de B/)
})

// ─── La traduction (décisions de Thierry du 11 novembre 2026) ──────────────
// Spec : docs/specs/avis-v5/spec-traduction-avis.md. Elle arrive TOUTE FAITE,
// embarquee dans la lecture de l'avis : l'ecran ne traduit rien.
const { empreinteAvis } = require('../lib/avis/traduction')
const TEXTES_EN = { public: { source: 'en', fr: 'Super séjour', es: 'Estancia genial' }, prive: { source: 'en', fr: 'Le chauffage était faible', es: 'La calefacción era débil' } }
const avisAnglais = (id, extra = {}) => {
  const a = avisDe(id, { content: 'Great stay', content_public: 'Great stay', content_private: 'The heating was weak', ...extra })
  return { ...a, traduction: { empreinte: empreinteAvis(a), textes: TEXTES_EN } }
}

test('LE TEST QUI COMPTE : la carte porte la traduction de la langue demandée, lue DANS la lecture des avis', async () => {
  const etat = preparer({ avis: [avisAnglais('a1')] })
  const fr = await appeler({ periode: 'toujours' })
  assert.equal(fr.code, 200)
  assert.deepEqual(avisParId(fr.body).a1.traduction, {
    public: { source: 'en', texte: 'Super séjour' }, prive: { source: 'en', texte: 'Le chauffage était faible' } })
  assert.equal(avisParId(fr.body).a1.texte, 'Great stay', 'l’original reste servi : il est à un clic')
  const lecture = etat.requetes.find(q => q.table === 'ota_reviews' && /\bbooking_uid\b/.test(String(q._col || '')))
  assert.match(String(lecture._col), /traduction:avis_traductions\(empreinte, textes\)/)
  assert.equal(etat.requetes.filter(q => q.table === 'avis_traductions').length, 0, 'aucune lecture à part')

  preparer({ avis: [avisAnglais('a1')] })
  const es = await appeler({ periode: 'toujours', langue: 'es' })
  assert.equal(avisParId(es.body).a1.traduction.public.texte, 'Estancia genial')
  preparer({ avis: [avisAnglais('a1')] })
  const en = await appeler({ periode: 'toujours', langue: 'en' })
  assert.equal(avisParId(en.body).a1.traduction, null, 'déjà dans la langue de lecture')
  preparer({ avis: [avisAnglais('a1')] })
  const inconnue = await appeler({ periode: 'toujours', langue: 'de' })
  assert.equal(avisParId(inconnue.body).a1.traduction.public.texte, 'Super séjour', 'une langue inconnue vaut le français')
})

test('⚠ une traduction PÉRIMÉE ne sort pas, ni celle d’un avis masqué', async () => {
  const perimee = { ...avisAnglais('a1'), content_private: 'The heating was weak, and the Wi-Fi was down' }
  const masque = { ...avisAnglais('m2', { booking_uid: 'u-m2' }), is_hidden: true }
  preparer({ avis: [perimee, masque] })
  const r = await appeler({ periode: 'toujours' })
  assert.equal(avisParId(r.body).a1.traduction, null)
  assert.equal(avisParId(r.body).m2.traduction, null)
  assert.doesNotMatch(JSON.stringify(r.body), /Le chauffage était faible/)
})

test('avant la migration : la page reste juste, SANS traduction (une relecture sans la relation)', async () => {
  const etat = preparer({ avis: [avisAnglais('a1')], relationTraduction: false })
  const r = await appeler({ periode: 'toujours' })
  assert.equal(r.code, 200)
  assert.equal(avisParId(r.body).a1.texte, 'Great stay')
  assert.equal(avisParId(r.body).a1.traduction, null)
  const lectures = etat.requetes.filter(q => q.table === 'ota_reviews' && /\bbooking_uid\b/.test(String(q._col || '')))
  assert.equal(lectures.length, 2, 'une tentative avec, une relecture sans')
  assert.doesNotMatch(String(lectures[1]._col), /avis_traductions/)
})

// ─── Pas d'avis du voyageur (décisions de Thierry des 18 et 19 novembre 2026)
// Un avis Airbnb encore masqué et vide plus de 16 jours après sa réception
// (fenêtre Airbnb de 14 jours + 2 jours de marge) est un voyageur qui n'a rien
// écrit : l'objet Channex naît au départ, vide. La carte le dit ; rien de l'avis
// ne sort de plus, et aucun chiffre ne change.
// Les âges sont pris à DEMI-JOUR du seuil, pour que la granularité de `jour()`
// et l'horloge décalée ne les fassent jamais basculer ; le bord exact, lui, se
// teste plus bas sur la fonction pure, à `maintenant` figé.
test('LE TEST QUI COMPTE : masqué depuis plus de 16 jours → sans_avis ; 15,5 jours, révélé ou sans date → non ; seul, sans évaluation → plus de carte', async () => {
  preparer({ evaluations: [{ ...EVAL, id: 'e-v', booking_uid: 'u-v', ota_review_id: 'vieux' }], avis: [
    avisDe('vieux', { is_hidden: true, overall_score: 0, content: null, content_public: null, received_at: jour(-16.5), booking_uid: 'u-v' }),
    avisDe('seul', { is_hidden: true, overall_score: 0, content: null, content_public: null, received_at: jour(-40), booking_uid: 'u-seul' }),
    avisDe('jeune', { is_hidden: true, overall_score: 0, content: null, content_public: null, received_at: jour(-15.5), booking_uid: 'u-j' }),
    avisDe('sansdate', { is_hidden: true, overall_score: 0, content: null, content_public: null, received_at: null, booking_uid: 'u-s' }),
    avisDe('revele', { received_at: jour(-30), booking_uid: 'u-r' })
  ] })
  const r = await appeler({ periode: 'toujours', anciens: '1' })
  assert.equal(r.code, 200)
  const a = avisParId(r.body)
  assert.equal(a.vieux.sans_avis, true)
  assert.equal(a.vieux.masque, true, 'toujours masqué : rien de lui ne sort')
  assert.equal(a.vieux.note_sur_5, null)
  assert.equal(a.jeune.sans_avis, false, 'dans la marge de transmission, il peut encore arriver')
  assert.equal(a.sansdate.sans_avis, false, 'sans date, on ne conclut rien')
  assert.equal(a.revele.sans_avis, false)
  // Décision du 19 novembre 2026 : sans évaluation, la carte qui n'aurait dit
  // que « Pas d'avis du voyageur » n'existe pas, et ne compte pas.
  assert.equal(a.seul, undefined, 'la carte vide a disparu')
  assert.equal(r.body.anciens_total, r.body.cartes.anciens.length)
  assert.ok(r.body.cartes.anciens.some(c => c.avis.some(x => x.id === 'revele')), 'les autres anciens restent')
})

// Le bord exact, sur la fonction pure, à `maintenant` FIGÉ (constat 5 de la
// relecture : le test HTTP ci-dessus lit l'horloge, il ne peut pas viser le bord).
test('le bord : 16 jours tout juste → non ; une seconde de plus → oui ; et les trois conditions strictes', () => {
  const { assemblerCartes } = require('../lib/avis/cartes')
  const RECU = '2026-11-01T10:00:00Z'
  const T0 = Date.parse(RECU)
  const SEIZE_JOURS = 16 * 86400000
  const masque = (id, extra = {}) => ({ id, provider: 'channex', ota: 'airbnb', cache: true, overall_score: 0, content: null, content_public: null, received_at: RECU, booking_uid: `u-${id}`, ...extra })
  // Chaque avis porte son évaluation : sans elle, une carte « pas d'avis »
  // disparaît (test suivant), et le drapeau ne se lirait plus.
  const evDe = a => ({ id: `e-${a.id}`, booking_uid: a.booking_uid, property_id: 'P1', property_id_ref: 'R1', ota: a.ota, status: 'a_remplir', deadline_at: '2027-01-15T12:00:00Z', published_at: null, public_text: null, ota_review_id: a.id, created_at: RECU })
  const drapeau = (a, maintenant) => {
    const s = assemblerCartes({ avis: [a], evaluations: [evDe(a)], maintenant })
    const vu = [...s.attente, ...s.recents, ...s.anciens].flatMap(c => c.avis).find(x => x.id === a.id)
    assert.ok(vu, `l’avis ${a.id} a sa carte`)
    return vu.sans_avis
  }
  assert.equal(drapeau(masque('bord'), T0 + SEIZE_JOURS), false, '16 jours tout juste : pas encore')
  assert.equal(drapeau(masque('bord'), T0 + SEIZE_JOURS + 1000), true, 'une seconde de plus')
  assert.equal(drapeau(masque('quinze'), T0 + 15 * 86400000), false, 'dans la marge de deux jours')
  // Une date SANS fuseau est en UTC (instantUTC), pas dans le fuseau de la machine.
  assert.equal(drapeau(masque('sansfuseau', { received_at: '2026-11-01T10:00:00' }), T0 + SEIZE_JOURS + 1000), true)
  assert.equal(drapeau(masque('sansfuseau', { received_at: '2026-11-01T10:00:00' }), T0 + SEIZE_JOURS), false)
  // Masqué par prudence seulement (`cache` absent) : on ne conclut rien.
  assert.equal(drapeau(masque('doute', { cache: undefined }), T0 + 30 * 86400000), false)
  // Un objet masqué qui porte une note ou un texte n'est pas vide.
  assert.equal(drapeau(masque('note', { overall_score: 8 }), T0 + 30 * 86400000), false)
  assert.equal(drapeau(masque('texte', { content: 'Super' }), T0 + 30 * 86400000), false)
  // Booking n'a pas de double aveugle : jamais « pas d'avis », même avec `cache` vrai.
  assert.equal(drapeau(masque('booking', { ota: 'booking', overall_score: 8 }), T0 + 30 * 86400000), false)
  // Un objet masqué qui ne porte qu'un texte public, ou qu'un retour privé, n'est pas vide.
  assert.equal(drapeau(masque('public', { content_public: 'Super' }), T0 + 30 * 86400000), false)
  assert.equal(drapeau(masque('prive', { content_private: 'Merci' }), T0 + 30 * 86400000), false)
})

// La règle elle-même, sans passer par l'assemblage : un objet VIDE d'une autre
// source n'atteint jamais `avisPourCarte` (l'assemblage l'écarte comme objet
// vide), donc seul un appel direct prouve que `estMasque` mord encore (constat 3
// de la relecture du 19 novembre 2026).
test('la règle seule : un objet vide Booking, une saisie manuelle → jamais « pas d’avis », même avec `cache` vrai', () => {
  const { sansAvisDuVoyageur } = require('../lib/avis/cartes')
  const RECU = '2026-11-01T10:00:00Z'
  const tard = Date.parse(RECU) + 30 * 86400000
  const vide = extra => ({ provider: 'channex', ota: 'airbnb', cache: true, overall_score: 0, content: null, content_public: null, received_at: RECU, ...extra })
  assert.equal(sansAvisDuVoyageur(vide(), tard), true, 'témoin : l’objet Airbnb vide et ancien')
  assert.equal(sansAvisDuVoyageur(vide({ ota: 'booking' }), tard), false)
  assert.equal(sansAvisDuVoyageur(vide({ provider: 'manuel', ota: null }), tard), false)
  assert.equal(sansAvisDuVoyageur(vide(), NaN), false, 'sans `maintenant`, on ne conclut rien')
})

// Décision de Thierry du 19 novembre 2026 (option A) : une carte SANS évaluation
// dont tous les avis sont « Pas d'avis du voyageur » n'existe pas.
test('une carte sans évaluation qui ne dirait que « Pas d’avis du voyageur » disparaît ; toute autre carte reste', () => {
  const { assemblerCartes } = require('../lib/avis/cartes')
  const RECU = '2026-08-22T10:00:00Z'
  const maintenant = Date.parse('2026-11-19T12:00:00Z')
  const vide = (id, extra = {}) => ({ id, provider: 'channex', ota: 'airbnb', cache: true, overall_score: 0, content: null, content_public: null, received_at: RECU, booking_uid: `u-${id}`, ...extra })
  const ev = (uid, avisId) => ({ id: `e-${uid}`, booking_uid: uid, property_id: 'P1', property_id_ref: 'R1', ota: 'airbnb', status: 'publiee', deadline_at: '2026-09-05T10:00:00Z', published_at: '2026-09-01T10:00:00Z', public_text: 'Merci', ota_review_id: avisId, created_at: RECU })
  const s = assemblerCartes({
    maintenant,
    avis: [
      vide('seul'),
      vide('evalue'),
      vide('jeune', { received_at: '2026-11-05T10:00:00Z' }),
      vide('doute', { cache: undefined }),
      vide('double-a', { booking_uid: 'u-double' }),
      vide('double-b', { booking_uid: 'u-double', cache: false, overall_score: 9, content: 'Parfait' })
    ],
    evaluations: [ev('u-evalue', 'evalue')]
  })
  const cartes = [...s.attente, ...s.recents, ...s.anciens]
  const avecAvis = id => cartes.find(c => c.avis.some(a => a.id === id))
  assert.equal(avecAvis('seul'), undefined, 'masqué, vide, ancien, sans évaluation : plus de carte')
  assert.ok(avecAvis('evalue'), 'avec une évaluation, la carte reste')
  assert.equal(avecAvis('evalue').avis[0].sans_avis, true, 'et elle dit « Pas d’avis du voyageur »')
  assert.ok(avecAvis('jeune'), 'dans le délai, rien ne change')
  assert.ok(avecAvis('doute'), 'masqué par prudence seulement : rien ne change')
  assert.ok(avecAvis('double-a'), 'un autre avis du même séjour garde la carte')
  assert.equal(cartes.length, 4)
})

test('la carte nomme celle qui a PRÉPARÉ le séjour (décision de Thierry du 6 décembre 2026)', async () => {
  // « L'avis propreté compte pour la personne qui a fait le ménage avant
  // l'arrivée du locataire, point. » Le ménage du DÉPART n'est plus lu.
  const etat = preparer({ avis: [MASQUE], evaluations: [EVAL], snapshots: [SNAP],
    menages: [{ user_id: PROD, booking_id: 'u-masque', provider_id: 'p-depart', status: 'accepted' }],
    prestataires: [{ id: 'p-prep', account_user_id: PROD, first_name: 'Lena', last_name: 'Lou' },
                   { id: 'p-depart', account_user_id: PROD, first_name: 'Ana', last_name: null }],
    prepares: [{ user_id: PROD, reservation: 'u-masque', prestataire: 'p-prep' }] })
  const r = await appeler({})
  assert.equal(r.code, 200)
  const c = r.body.cartes.attente.find(x => x.cle === 'sejour:u-masque')
  assert.equal(c.menage_par, 'Lena Lou')
  const appel = etat.rpcs.find(x => x.nom === 'preparateurs_des_sejours')
  assert.deepEqual(appel.args.p_sejours, [{ booking_id: 'u-masque', bien: REF_A, arrivee: j10(-4) }])
  assert.equal(appel.args.p_user, PROD)
})

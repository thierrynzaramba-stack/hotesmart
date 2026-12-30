// tests/menages-public-filtre-presta.test.js
// api/menages-public.js — le planning PWA filtre par PRESTATAIRE (spec §11.5).
//
// ⚠ CE QUE CE FILTRE FERME. Tant que la PWA filtrait par
// `public_tokens.property_ids`, deux prestataires sur un même bien voyaient
// chacune TOUS les ménages de l'autre — les noms des voyageurs, les dates, les
// occupants. C'est le cas qui motive tout ce chantier : une seconde femme de
// ménage arrive en renfort sur les mêmes biens.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const U = 'compte-1', TOKEN = 'regina-x', REGINA = 'p-regina', NOUVELLE = 'p-nouvelle'

const BIENS = [{ provider_property_id: '209413', name: 'La bulle', provider: 'beds24' }]

// ⚠ DES DATES RELATIVES, PARCE QUE CE TEST LIT L'HORLOGE (17 octobre 2026).
// C'est la règle du dépôt : dates relatives si le test lit l'horloge, dates
// figées s'il injecte le temps. Celui-ci n'injecte rien — `api/menages-public.js`
// calcule sa fenêtre avec `new Date()` — et ses séjours étaient figés au
// 1er-5 septembre 2026. Le 21 septembre, ils sont sortis de la fenêtre J−14 du
// fil d'actualités, et quatre tests de CLOISONNEMENT sont devenus rouges sans
// qu'une ligne de production ait bougé. Un test qui rougit tout seul au
// calendrier n'est plus une barrière : on apprend à ignorer sa couleur.
//
// ⚠ MIDI, ET EN HEURE LOCALE. Le serveur borne sa fenêtre avec
// `new Date(); setHours(0,0,0,0)`, donc en heure locale : un `toISOString()`
// décalerait d'un jour chaque nuit entre minuit et 02 h en France, et le test
// serait instable aux heures où l'on travaille le moins bien. Midi met aussi
// le calcul hors d'atteinte des bascules d'heure d'été.
const jour = (n) => {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// Le séjour d'Alice part AUJOURD'HUI : c'est le cas qui compte, celui d'un
// ménage qu'elle a encore à faire. Celui de Bruno part quatre jours après.
const ARR_A = jour(-4), DEP_A = jour(0)
const ARR_B = jour(1), DEP_B = jour(4)

// Deux séjours sur le MÊME bien, l'un à Régina, l'autre à la nouvelle.
const SNAPS = [
  { booking_id: 'b1', property_id: '209413',
    snapshot: { status: 'confirmed', arrival: ARR_A, departure: DEP_A,
                firstName: 'Alice', lastName: 'Martin', provider: 'beds24' } },
  { booking_id: 'b2', property_id: '209413',
    snapshot: { status: 'confirmed', arrival: ARR_B, departure: DEP_B,
                firstName: 'Bruno', lastName: 'Durand', provider: 'beds24' } }
]

function preparer ({ profil = { id: REGINA, first_name: 'Régina', active: true, access_mode: 'lien' },
                     menages = null, erreurProfil = null, erreurMenages = null,
                     tokenPropIds = ['209413'], done = [], events = [],
                     erreurUpdate = null, biens = BIENS } = {}) {
  const journal = []
  const client = {
    from (table) {
      const a = { table, f: {}, journal }
      journal.push(a)
      const chain = {
        select (c) { a.colonnes = c; return chain },
        // ⚠ LES ECRITURES SONT CAPTUREES, pas avalees : c'est ce qui rend
        // l'horodatage « derniere ouverture de sa page » eprouvable. Un double
        // sans `update` laissait le code lever, donc le test passait sans rien
        // garantir.
        update (v) { a.update = v; if (erreurUpdate) a.erreurUpdate = erreurUpdate; return chain },
        eq (c, v) { a.f[c] = v; return chain },
        neq (c, v) { a.neq = { c, v }; return chain },
        is (c, v) { (a.is = a.is || []).push({ c, v }); return chain },
        or (e) { a.or = e; return chain },
        in (c, v) { a.ins = { c, v }; return chain },
        gte (c, v) { a.gte = { c, v }; return chain },
        lte (c, v) { a.lte = { c, v }; return chain },
        // ⚠ `not ... like` EST HONORE (menage sans reservation, 3 decembre 2026) :
        // c'est le filtre qui garde les menages de l'hote hors de « a prendre ».
        not (c, op, v) { (a.not = a.not || []).push({ c, op, v }); return chain }, order () { return chain },
        limit () { return Promise.resolve(rep()) },
        maybeSingle () {
          if (table === 'public_tokens') {
            return Promise.resolve({ data: a.f.token === TOKEN
              ? { user_id: U, label: 'Régina', property_ids: tokenPropIds, visibility_days: 30, ratio_periode: 'toujours' }
              : null, error: null })
          }
          if (table === 'profiles') {
            // ⚠ LE DOUBLE HONORE `access_mode`. Sans cela, le `.eq('access_mode','lien')`
            // de `profilActifDuJeton` serait indetectable : on pourrait le retirer
            // sans qu'un test bronche, et un jeton pose par erreur sur un profil
            // titulaire ouvrirait la PWA a un compte entier.
            if (a.f.access_mode !== undefined && profil && profil.access_mode !== a.f.access_mode) {
              return Promise.resolve({ data: null, error: erreurProfil })
            }
            return Promise.resolve({ data: profil, error: erreurProfil })
          }
          const r = rep(); return Promise.resolve({ data: (r.data || [])[0] || null, error: r.error })
        },
        then (ok, ko) { return Promise.resolve(rep()).then(ok, ko) }
      }
      function rep () {
        if (a.update) return { data: null, error: a.erreurUpdate || null }
        if (table === 'properties') return { data: biens, error: null }
        if (table === 'bookings_snapshot') return { data: SNAPS, error: null }
        if (table === 'menage_done') return { data: done, error: null }
        if (table === 'menage_events') return { data: events, error: null }
        if (table === 'menages') {
          if (erreurMenages) return { data: null, error: erreurMenages }
          // ⚠ Les filtres sont HONORES. Un double qui rend la liste entiere
          // quel que soit le `.eq('provider_id')` ou le `.is(..., null)`
          // laisserait passer exactement la fuite que ce fichier garde.
          // ⚠ Le `.or()` est HONORE : c'est lui qui fait remonter les DEUX
          // familles — ce qu'elle porte, et ce qu'on lui propose. Un double qui
          // l'ignore rendrait le filtre indetectable.
          const d = (menages || []).filter(m => {
            for (const n of (a.not || [])) {
              if (n.op === 'like' && String(m[n.c] ?? '').startsWith(String(n.v).replace(/%$/, ''))) return false
            }
            if (a.or) {
              // ⚠ TOUT TERME EST APPLIQUE, pas seulement ceux qu'on attend.
              // Extraire les seuls `provider_id`/`proposee_a` rendait
              // INDETECTABLE l'ajout d'un terme : `,status.eq.offered` aurait
              // fait voir a chaque prestataire tous les menages proposes du
              // compte, sans qu'un test bronche.
              const termes = String(a.or).split(',').map(t => t.trim()).filter(Boolean)
              return termes.some(t => {
                const [col, op, val] = t.split('.')
                // `cs` : la liste contient (spec proposition-par-rang : « on lui
                // propose » = elle est dans `proposee_a`).
                if (op === 'cs') {
                  const voulus = String(val).replace(/[{}]/g, '').split(',').filter(Boolean)
                  return Array.isArray(m[col]) && voulus.every(v => m[col].map(String).includes(v))
                }
                if (op !== 'eq') return true   // opérateur non modélisé : on ne masque pas
                return String(m[col] === undefined ? '' : (m[col] ?? '')) === val
              })
            }
            if (a.f.provider_id !== undefined && m.provider_id !== a.f.provider_id) return false
            for (const c of (a.is || [])) {
              if (c.v === null && m[c.c] != null) return false
            }
            return true
          })
          return { data: d, error: null }
        }
        return { data: [], error: null }
      }
      return chain
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of ['../api/menages-public', '../lib/cron-property-status',
                     '../lib/bookings-snapshot', '../lib/stats-avis',
                     '../lib/attribution-prestataire']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  return journal
}

function reponse () {
  const r = { code: null, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = () => {}
  r.end = () => r
  return r
}
const req = () => ({ method: 'GET', query: { token: TOKEN }, headers: {} })

const MENAGE = (booking, provider, depart, over = {}) => ({
  booking_id: booking, property_id: '209413', departure_date: depart,
  provider_id: provider, status: 'accepted', offered_to: null, proposee_a: null, offer_expires_at: null, ...over
})

// ─── Le filtre par personne ────────────────────────────────────────────────

test("LE TEST QUI COMPTE : la lecture des biens DEMANDE archive_le", async () => {
  // ⚠ CE TEST A CHANGE DE SENS LE JOUR MEME, ET C'EST NOTE EXPRES. Sa premiere
  // version exigeait `archive_le is null` dans la requete — l'ancienne
  // decision, « un bien archive disparait des menages ». Thierry l'a AFFINEE
  // quelques heures plus tard : les menages des sejours deja vendus restent
  // visibles jusqu'au dernier depart. Un test qui aurait survecu a ce
  // changement aurait FIGE la decision perimee et fait rougir le correctif.
  //
  // Ce qui se prouve ici est donc le CABLAGE : la colonne est-elle lue ? La
  // regle elle-meme (`archivesEpuisees`) est pure et prouvee dans
  // `tests/biens-vivants.test.js` ; son EFFET sur ce planning-ci est prouve
  // plus bas dans ce fichier (« un menage A PRENDRE d'un bien archive… »).
  // ⚠ IL L'ETAIT « par `tests/menages-endpoint.test.js` », et c'etait faux
  // (constat 8 de la revue du 7 novembre 2026) : l'entree n'est pas la meme
  // ici — les sejours sont reduits a ceux de la prestataire —, et c'est
  // exactement par cet ecart que le constat 2 passait au vert.
  //
  // ⚠ ET LE CABLAGE EST LA MOITIE QUI MANQUE TOUJOURS : la regle est pure, elle
  // juge l'objet qu'on lui donne. Sans `archive_le` au `select`, elle voit
  // `undefined` partout — donc aucun bien archive, donc aucun retrait — et
  // l'effet mesure ailleurs resterait vert puisque son banc injecte la colonne
  // a la main.
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, null, 'la lecture a échoué : ce test ne mesure rien')

  const lectures = journal.filter(a => a.table === 'properties')
  assert.ok(lectures.length >= 1, 'aucune lecture de properties : ce test ne mesure rien')
  const demande = lectures.some(a => /\barchive_le\b/.test(String(a.colonnes || a.champs || '')))
  assert.ok(demande,
    `la lecture des biens ne demande pas archive_le : ${lectures.map(a => a.colonnes || a.champs).join(' | ')}`)
})

test('la prestataire ne voit QUE les ménages qui lui sont assignés', async () => {
  preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, null)
  assert.deepStrictEqual(res.body.bookings.map(b => b.id), ['b1'])
})

test('le séjour de l\'AUTRE prestataire ne sort pas — ni le nom du voyageur', async () => {
  // Le filtre porte sur la réponse entière : un champ imprévu qui laisserait
  // fuiter « Bruno Durand » serait attrapé ici.
  preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  const brut = JSON.stringify(res.body)
  assert.ok(!brut.includes('Bruno'), 'le voyageur de l\'autre prestataire ne doit pas sortir')
  assert.ok(!brut.includes('Durand'))
  assert.ok(brut.includes('Alice'), 'le sien, si')
})

test('aucun ménage assigné : planning VIDE, pas le planning du bien', async () => {
  // Sans le filtre, elle verrait les deux séjours d'un bien où elle n'intervient
  // plus.
  preparer({ menages: [] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual(res.body.bookings, [])
})

test('un ménage ANNULÉ ne revient pas au planning', async () => {
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  await handler(req(), reponse())
  // ⚠ LA LECTURE DE SA LISTE, celle qui porte le `.or()` (constat C2 de la
  // re-review du 23 décembre 2026) : la première lecture de `menages` est
  // désormais celle des fiches (`biensConfies`), et ce test ne vérifiait plus
  // qu'elle — retirer le `neq` du planning le laissait vert.
  const q = journal.find(a => a.table === 'menages' && a.or)
  assert.ok(q, 'les ménages doivent être lus')
  assert.deepStrictEqual(q.neq, { c: 'status', v: 'cancelled' })
})

test('la lecture des ménages est filtrée par COMPTE et par PERSONNE', async () => {
  // ⚠ Sans `user_id`, la service key contourne la RLS et rien ne cloisonne.
  // Le filtre par personne, lui, porte désormais sur les DEUX colonnes : ce
  // qu'elle porte, et ce qu'on lui propose.
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  await handler(req(), reponse())
  // ⚠ LE PLANNING LIT `menages` DEUX FOIS depuis le lot 1 des fiches ménage :
  // sa liste (le `.or()`), et les logements dont elle peut lire la fiche
  // (`biensConfies`, ménages qu'elle PORTE). Les deux sont cloisonnées.
  const lectures = journal.filter(a => a.table === 'menages')
  assert.ok(lectures.length >= 1)
  for (const l of lectures) {
    assert.strictEqual(l.f.user_id, U, 'chaque lecture des ménages est bornée au compte')
    assert.ok(l.or || l.f.provider_id === REGINA, 'chaque lecture des ménages est bornée à la personne')
  }
  const q = lectures.find(a => a.or)
  assert.ok(q.or.includes(`provider_id.eq.${REGINA}`), 'ce qu\'elle porte')
  assert.ok(q.or.includes(`proposee_a.cs.{${REGINA}}`), 'et ce qu\'on lui propose (elle est dans le tour)')
})

test('un ménage PROPOSÉ à quelqu\'un d\'autre reste dans SON planning', async () => {
  // ⚠ LA RÈGLE DU 4 SEPTEMBRE. La proposition ne lui retire rien : tant que
  // personne n'a accepté, le ménage reste sa responsabilité, avec la mention.
  preparer({ menages: [MENAGE('b1', REGINA, DEP_A,
    { proposee_a: [NOUVELLE], offer_expires_at: '2026-09-04T16:00:00Z' })] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual(res.body.bookings.map(b => b.id), ['b1'], 'il reste à l\'écran')
  assert.strictEqual(res.body.menages[0].role, 'porteur')
  assert.strictEqual(res.body.menages[0].propose, true, 'avec la mention')
})

test('le prénom de la personne sollicitée n\'est PAS renvoyé à la porteuse', async () => {
  // Savoir qu'une proposition est en cours lui suffit ; le nom de sa collègue ne
  // la regarde pas plus que l'organisation de l'hôte.
  preparer({ menages: [MENAGE('b1', REGINA, DEP_A,
    { proposee_a: [NOUVELLE], offer_expires_at: '2026-09-04T16:00:00Z' })] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.ok(!JSON.stringify(res.body).includes(NOUVELLE), 'aucun identifiant de la sollicitée')
})

test('un ménage PROPOSÉ à elle porte son délai, et le rôle « propose »', async () => {
  preparer({ menages: [MENAGE('b1', null, DEP_A,
    { proposee_a: [REGINA], offer_expires_at: '2026-09-04T16:00:00Z', status: 'offered' })] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.body.menages[0].role, 'propose')
  assert.strictEqual(res.body.menages[0].expire_le, '2026-09-04T16:00:00Z')
})

// ─── Le pont de convergence est FERMÉ (14 septembre 2026) ──────────────────
//
// ⚠ L'INCIDENT QUE CES TESTS FERMENT, ET IL S'EST PRODUIT.
// Le pont laissait un jeton sans profil retomber sur l'ANCIEN filtrage — par
// bien — pour ne voir « que ce qui n'est assigné à personne ». Mais les
// RÉSERVATIONS, elles, n'étaient filtrées par rien d'autre : en production, le
// lien de Tiphaine (profil inactif, sans `pwa_token`, « identité historique sans
// accès ») rendait 200 avec 11 séjours d'Ofuro Futari, prénoms et noms des
// voyageurs compris. Sa ligne `public_tokens` d'avant la convergence lui
// survivait, et elle suffisait.
// La règle n'a plus d'exception : PAS DE PROFIL ACTIF, PAS D'ACCÈS.

test('un jeton SANS profil est refusé — et ne laisse fuir AUCUN séjour', async () => {
  // ⚠ LE CAS DANGEREUX, PAS SA VERSION CONFORTABLE (REVIEW.md règle 8) : le
  // ménage `b2` n'est à personne. C'est précisément celui que l'ancien chemin
  // laissait passer, et avec lui le séjour de Bruno Durand.
  preparer({ profil: null, menages: [
    MENAGE('b1', REGINA, DEP_A),
    { ...MENAGE('b2', null, DEP_B), status: 'unassigned' }
  ] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 401)
  const corps = JSON.stringify(res.body)
  assert.ok(!corps.includes('Alice') && !corps.includes('Bruno'),
    'aucun nom de voyageur ne sort d\'un lien sans personne')
  assert.ok(!corps.includes('b1') && !corps.includes('b2'),
    'ni aucune réservation')
})

test('un lien legacy SANS profil ne fonctionne plus, même sur un bien sans assignation', async () => {
  // ⚠ CE TEST ACTE UNE DÉCISION, il ne constate pas un effet de bord. Le pont
  // servait ce cas — un bien dont personne n'est assigné — et c'est lui qu'on
  // ferme : un lien qui ne désigne personne n'ouvre plus rien. Le prix est
  // connu et assumé (product owner, 14 septembre 2026) ; le remède est de
  // recréer la prestataire depuis sa fiche, ce qui pose un profil.
  preparer({ profil: null, menages: [
    { ...MENAGE('b1', null, DEP_A), status: 'unassigned' },
    { ...MENAGE('b2', null, DEP_B), status: 'unassigned' }
  ] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 401)
})

test('un profil DÉSACTIVÉ est refusé comme un profil absent', async () => {
  // C'est l'état exact de Tiphaine et des deux profils de test en production :
  // `active = false`. Un profil désactivé ne porte aucune assignation — son
  // jeton ne doit pas pour autant redevenir une clé passe-partout.
  preparer({ profil: { id: REGINA, first_name: 'Régina', active: false, access_mode: 'lien' },
             menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 401)
  assert.ok(!JSON.stringify(res.body).includes('Alice'))
})

test('un profil de type `compte` portant un jeton n\'ouvre PAS la PWA', async () => {
  // Défense en profondeur : aucun profil `compte` n'a de `pwa_token` aujourd'hui,
  // mais la garde ne doit pas dépendre de cet état de fait — un jeton posé par
  // erreur sur un titulaire ouvrirait sinon la PWA à un compte entier.
  preparer({ profil: { id: REGINA, first_name: 'Régina', active: true, access_mode: 'compte' },
             menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 401)
})

// ─── Les pannes coupent, elles n'élargissent pas ───────────────────────────

test('PANNE de lecture du profil : 503, jamais le planning de tout le monde', async () => {
  // Sans cette garde, un timeout PostgREST rendrait `profil` null et la
  // prestataire verrait de nouveau les ménages des autres sur ses biens.
  preparer({ erreurProfil: { message: 'timeout' } })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 503)
})

test('PANNE de lecture des ménages : 503, jamais « rien à faire »', async () => {
  // Une liste vide par panne serait indiscernable d'« aucun ménage », et elle en
  // conclurait qu'elle n'a rien à faire aujourd'hui.
  preparer({ erreurMenages: { message: 'timeout' } })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 503)
})

// ─── Ce que la réponse porte en plus ───────────────────────────────────────

test('le statut d\'assignation est renvoyé, pour distinguer proposé et engagé', async () => {
  preparer({ menages: [{ ...MENAGE('b1', REGINA, DEP_A), status: 'offered' }] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.body.menages.length, 1)
  assert.strictEqual(res.body.menages[0].status, 'offered')
  assert.strictEqual(res.body.prenom, 'Régina')
})

test('la liste des ménages FAITS suit la personne, pas les biens du token', async () => {
  // ⚠ Elle était calculée sur les biens du token : les `booking_id` et les dates
  // des ménages terminés par l'autre prestataire traversaient le filtre que ce
  // lot vient d'installer.
  preparer({
    menages: [MENAGE('b1', REGINA, DEP_A)],
    done: [
      { booking_id: 'b1', property_id: '209413', departure_date: DEP_A, done_at: 'x' },
      { booking_id: 'b2', property_id: '209413', departure_date: DEP_B, done_at: 'y' }
    ]
  })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual(res.body.done.map(d => d.booking_id), ['b1'],
    'le ménage fait par l\'autre ne doit pas sortir')
})

// ─── Le fil d'actualités : la porte que le filtre laissait ouverte ─────────

test('le fil d\'actualités ne porte QUE ses ménages', async () => {
  // ⚠ LA FUITE QUE CE TEST FERME. `menage_events` est diffusé PAR BIEN
  // (lib/cleaning/sync-menages.js) : tout token dont `property_ids` couvre le
  // bien reçoit une ligne, la table n'ayant aucun `provider_id`. Lu par
  // `.eq('token', …)` seul, le bandeau affichait à une nouvelle prestataire le
  // NOM DU VOYAGEUR, l'arrivée et le départ de chaque réservation du bien —
  // pendant que `bookings` et `done`, eux, étaient bien filtrés. Filtrer les
  // réservations ne servait à rien tant que cette porte restait ouverte.
  preparer({
    menages: [MENAGE('b1', REGINA, DEP_A)],
    events: [
      { id: 'e1', token: TOKEN, property_id: '209413', booking_id: 'b1', event_type: 'new',
        event_data: { guestName: 'Alice Martin', arrival: ARR_A, departure: DEP_A } },
      { id: 'e2', token: TOKEN, property_id: '209413', booking_id: 'b2', event_type: 'new',
        event_data: { guestName: 'Bruno Durand', arrival: ARR_B, departure: DEP_B } }
    ]
  })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual(res.body.events.map(e => e.id), ['e1'])
  assert.ok(!JSON.stringify(res.body).includes('Bruno'), 'le voyageur de l\'autre ne doit pas sortir')
})

test('les notes de l\'hôte passent, elles ne désignent aucune réservation', async () => {
  // Contre-épreuve : fermer la porte ne doit pas faire disparaître les messages
  // que l'hôte adresse au porteur du lien.
  preparer({
    menages: [],
    events: [{ id: 'n1', token: TOKEN, property_id: '209413', booking_id: null,
               event_type: 'note', event_data: { note: 'Penser aux draps' } }]
  })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual(res.body.events.map(e => e.id), ['n1'])
})

test('un lien SANS profil ne voit pas davantage un ménage SOUS PROPOSITION', async () => {
  // Le chemin legacy gardait ici une garde `.is('offered_to', null)` : elle
  // n'existe plus, parce que le chemin n'existe plus. Le refus est en amont.
  preparer({ profil: null, menages: [
    { ...MENAGE('b1', null, DEP_A), status: 'offered', proposee_a: [NOUVELLE],
      offer_expires_at: '2026-09-04T16:00:00Z' },
    { ...MENAGE('b2', null, DEP_B), status: 'unassigned' }
  ] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 401)
})

test('le `.or()` ne ramène QUE ses deux colonnes', async () => {
  // ⚠ Un terme supplémentaire ferait voir à chaque prestataire des ménages qui
  // ne la concernent pas. Le double applique tous les termes : ajouter
  // `status.eq.offered` fait tomber ce test.
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  await handler(req(), reponse())
  // La lecture de SA LISTE est celle qui porte le `.or()` (l'autre, celle des
  // fiches, est tenue par le test du cloisonnement ci-dessus).
  const q = journal.find(a => a.table === 'menages' && a.or)
  const termes = String(q.or).split(',').map(t => t.split('.')[0])
  assert.deepStrictEqual(termes.sort(), ['proposee_a', 'provider_id'])
})

// ─── « Derniere ouverture de sa page » : le writer unique est ICI ───────────
//
// ⚠ POURQUOI UN SEUL ENDROIT. L'hote assigne un menage pour apres-demain sans
// aucun moyen de savoir si elle l'a vu. L'horodatage est ecrit par le SERVEUR,
// au succes du GET planning, et par personne d'autre : ni le navigateur (une
// PWA hors ligne peint un cache qui ne contient pas le menage neuf), ni un
// localStorage (il ne remonte jamais), ni un acquittement de notification
// (`menage_events.read` est un booleen sans date, pose seulement si elle TAPE
// sur son fil).

test('un chargement reussi du planning horodate sa derniere ouverture', async () => {
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  const avant = Date.now()
  await handler(req(), res)
  assert.strictEqual(res.code, null, 'la page repond normalement')
  const w = journal.find(a => a.table === 'public_tokens' && a.update)
  assert.ok(w, 'une ecriture part sur public_tokens')
  assert.strictEqual(w.f.token, TOKEN, 'et sur CE jeton, jamais sur un autre')
  assert.deepStrictEqual(Object.keys(w.update), ['pwa_vue_le'],
    'un seul champ : ce chemin ne touche a rien d\'autre du jeton')
  const quand = Date.parse(w.update.pwa_vue_le)
  assert.ok(quand >= avant && quand <= Date.now() + 1000, 'c\'est l\'instant du serveur')
})

test('une PANNE d\'horodatage ne casse PAS sa page', async () => {
  // Ne pas savoir quand elle a regarde est un confort pour l'hote ; ses
  // menages du jour, non. Un 500 ici lui laisserait un ecran noir.
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)],
                             erreurUpdate: { message: 'timeout' } })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, null, 'pas de 503, pas de 500')
  assert.ok(Array.isArray(res.body.bookings), 'et son planning est bien la')
  assert.ok(journal.find(a => a.table === 'public_tokens' && a.update), 'l\'ecriture a bien ete tentee')
})

test('un jeton REFUSE n\'horodate rien', async () => {
  // Un porteur de lien revoque ne doit pas pouvoir ecrire une ligne, meme
  // anodine : « pas de profil actif, pas d'ecriture » ne souffre pas
  // d'exception. Et l'horodatage servirait a faire croire qu'elle a regarde.
  const journal = preparer({ profil: null, menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, 401)
  assert.strictEqual(journal.find(a => a.table === 'public_tokens' && a.update), undefined)
})

test('le mode APERÇU de l\'hôte n\'horodate RIEN', async () => {
  // ⚠ L'hôte ouvre sa page dans un cadre, depuis sa fiche, pour voir ce
  // qu'elle voit. Si cette lecture posait la date, elle ferait croire qu'ELLE
  // a regardé — et l'alerte « Ménage non reçu » se tairait à tort, juste parce
  // que l'hôte s'est inquiété.
  const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler({ ...req(), query: { ...req().query, apercu: '1' } }, res)
  assert.strictEqual(res.code, null, 'la page se sert normalement')
  assert.ok(Array.isArray(res.body.bookings))
  assert.strictEqual(journal.find(a => a.table === 'public_tokens' && a.update), undefined)
})

test('... et une valeur autre que `1` horodate comme d\'habitude', async () => {
  // La garde est une ÉGALITÉ stricte : `apercu=0`, `apercu=oui` ou un champ
  // vide ne doivent pas faire taire l'horodatage par accident.
  for (const v of ['0', 'oui', '']) {
    const journal = preparer({ menages: [MENAGE('b1', REGINA, DEP_A)] })
    const handler = require('../api/menages-public')
    await handler({ ...req(), query: { ...req().query, apercu: v } }, reponse())
    assert.ok(journal.find(a => a.table === 'public_tokens' && a.update), `apercu=${v}`)
  }
})

// ─── Un bien ARCHIVE : le dernier depart est celui du BIEN ──────────────────
// Constat 2 de la revue du 7 novembre 2026. Les departs passes a
// `archivesEpuisees` etaient ceux des seuls menages de la prestataire : sans
// menage sur le bien, elle le voyait « epuise », et le menage a prendre — que
// personne ne porte — disparaissait de sa page.
const BIEN_ARCHIVE = [{ ...BIENS[0], archive_le: '2026-11-03T10:00:00Z' }]
const ORPHELIN = MENAGE('b2', null, DEP_B, { status: 'orphaned' })

test("LE TEST QUI COMPTE : un menage A PRENDRE d'un bien archive reste propose tant qu'un depart est a venir", async () => {
  preparer({ biens: BIEN_ARCHIVE, menages: [ORPHELIN] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, null, `la lecture a échoué (${res.code}) : ce test ne mesure rien`)
  const pris = (res.body.a_prendre || []).map(m => m.booking_id)
  assert.deepStrictEqual(pris, ['b2'],
    'le menage a prendre a disparu : le bien a ete juge epuise sur les seuls menages de la prestataire')
  // Et rien de l'AUTRE sejour ne sort pour autant : le calcul lit les sejours
  // du bien, la reponse ne porte toujours que les siens.
  assert.deepStrictEqual(res.body.bookings, [])
})

test("le meme menage a prendre sur un bien VIVANT : propose aussi (temoin)", async () => {
  preparer({ menages: [ORPHELIN] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual((res.body.a_prendre || []).map(m => m.booking_id), ['b2'])
})


// ─── LE MENAGE DE L'HOTE, SANS RESERVATION (spec menage-sans-reservation) ───
// Aucune reservation ne le porte : sans le bloc dedie, la jointure le faisait
// disparaitre de la page de la personne a qui l'hote venait de le confier.
const HOTE_ID = 'hote-5d0b9c1e-0000-4000-8000-000000000042'

test("LE TEST QUI COMPTE : le menage que l'hote lui confie apparait sur sa page, SANS donnee de sejour", async () => {
  preparer({ menages: [MENAGE(HOTE_ID, REGINA, DEP_B, { type: 'controle_qualite', assigned_by: 'manual' })] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, null, `la lecture a échoué (${res.code}) : ce test ne mesure rien`)
  const b = res.body.bookings.find(x => x.id === HOTE_ID)
  assert.ok(b, 'le menage de l hote a disparu de sa page')
  assert.strictEqual(b.origine, 'hote')
  assert.strictEqual(b.type, 'controle_qualite')
  assert.strictEqual(b.departure, DEP_B)
  assert.strictEqual(b.propId, '209413')
  assert.strictEqual(b.propName, 'La bulle')
  assert.strictEqual(b.arrival, null)
  assert.strictEqual(b.firstName, '')
  assert.strictEqual(b.lastName, '')
  assert.strictEqual(b.numAdult, null)
})

test("le menage de l'hote d'une COLLEGUE ne sort pas", async () => {
  preparer({ menages: [MENAGE(HOTE_ID, NOUVELLE, DEP_B, { type: 'controle' })] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual(res.body.bookings, [])
})

test("le menage de l'hote d'un bien HORS de son lien ne sort pas", async () => {
  preparer({ menages: [MENAGE(HOTE_ID, REGINA, DEP_B, { type: 'controle', property_id: '555' })] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.strictEqual(res.code, null)
  assert.deepStrictEqual(res.body.bookings, [])
})

test("la CONSIGNE du menage de l'hote est lue avec les autres notes", async () => {
  const journal = preparer({ menages: [MENAGE(HOTE_ID, REGINA, DEP_B, { type: 'controle' })] })
  const handler = require('../api/menages-public')
  await handler(req(), reponse())
  const notes = journal.filter(a => a.table === 'menage_comments')
  assert.ok(notes.some(a => a.ins && a.ins.c === 'booking_id' && a.ins.v.includes(HOTE_ID)),
    'la consigne n est pas demandee : sa page montrerait le menage sans ce que l hote attend')
})

test("un menage de l'hote dont la personne s'est retiree n'est PAS « a prendre » ; le temoin, si", async () => {
  // L'hote a choisi la personne (decision du 30 novembre) : il le reattribue.
  preparer({ menages: [MENAGE(HOTE_ID, null, DEP_B, { status: 'orphaned', type: 'controle', assigned_by: 'manual' }),
                       ORPHELIN] })
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler(req(), res)
  assert.deepStrictEqual((res.body.a_prendre || []).map(m => m.booking_id), ['b2'])
})

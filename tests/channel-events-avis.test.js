// tests/channel-events-avis.test.js
// Event `updated_review` sur le 2e webhook (api/channel-events.js).
//
// Ce webhook n'est PAS la source de vérité : le poll quotidien l'est. Il n'apporte
// que la fraîcheur. Deux propriétés comptent donc plus que tout : il écrit par le
// MÊME writer que le poll (donc mêmes gardes de cloisonnement, même idempotence),
// et il ne casse rien quand il reçoit autre chose que ce qu'il attend.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CHANNEL_BASE_URL = process.env.CHANNEL_BASE_URL || 'https://api.exemple'
process.env.CHANNEL_API_KEY = process.env.CHANNEL_API_KEY || 'cle-test'
process.env.CHANNEL_WEBHOOK_SECRET = 'secret-de-test'
// api/channel-events.js charge lib/billing.js, qui construit un client Stripe
// au chargement du module. Une valeur factice suffit : rien ne l'appelle ici.
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_factice'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const PROD = 'compte-prod'
const REF_CHANNEX = '0544fd9a-6579-44e7-b75e-19c63a2019ba'
const BIEN = { id: 'aa11bb22-cc33-4dd4-8ee5-ff6677889900', user_id: PROD,
               provider: 'channex', provider_property_id: REF_CHANNEX }

const MODULES = ['../api/channel-events', '../lib/cron-channel-reviews',
                 '../lib/cron-shared', '../lib/channels', '../lib/bookings-snapshot',
                 '../lib/billing']

function avisChannex (over = {}) {
  return {
    id: 'rev-9', type: 'review',
    attributes: {
      id: 'rev-9', ota: 'AirBNB', overall_score: 9,
      scores: [{ category: 'clean', score: 9 }],
      tags: [], content: 'Parfait', raw_content: { public_review: 'Parfait' },
      reply: {}, is_replied: false, is_hidden: false,
      ota_reservation_id: 'HMCODE1', received_at: '2026-08-30T18:29:33Z',
      expired_at: '2026-09-29T18:29:33Z', is_expired: false,
      updated_at: '2026-08-30T18:29:55Z', guest_name: 'Fanny D.',
      ...over
    },
    relationships: { property: { data: { id: REF_CHANNEX } } }
  }
}

// `biens` : ce que renvoie la table properties. Vide = bien non rattaché.
function preparer ({ biens = [BIEN], snapshots = [], fetchStub = null } = {}) {
  const etat = { ecritures: [], appels: [] }

  const client = {
    auth: { getUser: async () => ({ data: { user: { id: PROD } }, error: null }) },
    from (nom) {
      const q = {
        _f: {},
        select () { return q },
        eq (c, v) { q._f[c] = v; return q },
        in (c, v) { q._in = { col: c, valeurs: v }; return q },
        or (expr) { q._or = expr; return q },
        is () { return q }, not () { return q }, order () { return q },
        limit () { return Promise.resolve(rep(nom, true)) },
        upsert (r, o) { etat.ecritures.push({ table: nom, row: r, opts: o }); return Promise.resolve({ error: null }) },
        update () { return q },
        maybeSingle: async () => rep(nom, false),
        then (ok, ko) { return Promise.resolve(rep(nom, true)).then(ok, ko) }
      }
      function rep (nom, tableau) {
        if (nom === 'properties') {
          // Le bien se resout desormais sur les DEUX identifiants (un bien en
          // migration porte ses canaux sur sa propriete cible) et sur une LISTE
          // de providers (il a encore celui de son ancien provider).
          const clause = (col) => (String(q._or || '').match(new RegExp('(^|,)' + col + '\\.eq\\.([^,]+)')) || [])[2]
          const parRef = clause('provider_property_id') || q._f.provider_property_id
          const parCible = clause('migration_target_property_id')
          const c = biens.filter(b =>
            ((parRef == null && parCible == null)
              || (parRef && b.provider_property_id === parRef)
              || (parCible && b.migration_target_property_id === parCible)) &&
            (q._f.provider == null || b.provider === q._f.provider) &&
            (q._in == null || q._in.valeurs.includes(b[q._in.col])))
          return { data: tableau ? c : (c[0] || null), error: null }
        }
        if (nom === 'bookings_snapshot') {
          const rows = snapshots.filter(s => q._f.user_id == null || s.user_id === q._f.user_id)
          return { data: tableau ? rows : (rows[0] || null), error: null }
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
    return { ok: true, status: 200, text: async () => '{}' }
  }
  return etat
}

function reponse () {
  const r = { code: null, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = () => {}
  return r
}

function requete (body, secret = 'secret-de-test') {
  return { method: 'POST', headers: { 'x-channel-webhook-secret': secret }, body }
}

// ─── Le cas nominal ─────────────────────────────────────────────────────────
test('updated_review : l\'avis est écrit par le writer commun', async () => {
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { data: avisChannex() } }), res)

  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.written, 1)
  const ecr = etat.ecritures.find(e => e.table === 'ota_reviews')
  assert.ok(ecr, 'la ligne doit être écrite')
  // MÊME contrainte que le poll : rejouer l'event est sans effet.
  assert.strictEqual(ecr.opts.onConflict, 'user_id,provider,external_review_id')
  const ligne = Array.isArray(ecr.row) ? ecr.row[0] : ecr.row
  assert.strictEqual(ligne.user_id, PROD)
  assert.strictEqual(ligne.property_id, BIEN.id)
  assert.strictEqual(ligne.property_id_ref, REF_CHANNEX)
  assert.strictEqual(ligne.external_review_id, 'rev-9')
  assert.strictEqual(ligne.provider, 'channex')
})

test('updated_review : la réponse de l\'hôte est actualisée sur la ligne existante', async () => {
  // Actualiser, c'est tout l'intérêt de ce webhook face au poll quotidien :
  // l'hôte répond, l'avis change, la ligne suit sans attendre le lendemain.
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: {
    data: avisChannex({ reply: { reply: 'Merci de votre séjour' }, is_replied: true })
  } }), res)

  const ligne = etat.ecritures.find(e => e.table === 'ota_reviews').row[0]
  assert.strictEqual(ligne.reply, 'Merci de votre séjour')
  assert.strictEqual(ligne.is_replied, true)
})

test('updated_review : le séjour est dénormalisé quand la réservation est connue', async () => {
  const etat = preparer({ snapshots: [
    { user_id: PROD, booking_id: 321, snapshot: { otaReservationCode: 'HMCODE1', arrival: '2026-08-10', departure: '2026-08-14' } }
  ] })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { data: avisChannex() } }), res)

  assert.strictEqual(res.body.resolved, true)
  // upsertAvis normalise en lot : le webhook envoie un tableau d'un element.
  const ligne = etat.ecritures.find(e => e.table === 'ota_reviews').row[0]
  assert.strictEqual(ligne.booking_uid, '321')
  assert.strictEqual(ligne.stay_start, '2026-08-10')
})

// ─── Le payload qui ne porte qu'un identifiant ──────────────────────────────
test('updated_review : un payload réduit à un id déclenche la relecture provider', async () => {
  const etat = preparer({ fetchStub: async (url) => {
    if (url.includes('/reviews/rev-9')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: avisChannex() }) }
    }
    return null
  } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { review_id: 'rev-9' } }), res)

  assert.ok(etat.appels.some(a => a.url.includes('/reviews/rev-9')), 'l\'avis doit être relu chez le provider')
  assert.strictEqual(res.body.written, 1)
})

test('updated_review : un avis illisible chez le provider ne fait pas échouer le webhook', async () => {
  // Un 500 ferait rejouer l'event par le provider ; le poll quotidien rattrape
  // de toute façon. On répond 200 en disant pourquoi.
  const etat = preparer({ fetchStub: async () => ({ ok: false, status: 404, text: async () => '{}' }) })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { review_id: 'inconnu' } }), res)

  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.reason, 'review_illisible')
  assert.strictEqual(etat.ecritures.filter(e => e.table === 'ota_reviews').length, 0)
})

test('updated_review : un payload sans avis ni identifiant n\'écrit rien', async () => {
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: {} }), res)

  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.reason, 'review_sans_id')
  assert.strictEqual(etat.ecritures.filter(e => e.table === 'ota_reviews').length, 0)
})

// ─── Cloisonnement : la garde du writer commun s'applique ───────────────────
test('updated_review : un avis dont le bien n\'est pas rattaché n\'est jamais écrit', async () => {
  // Une seule clé Channex voit les avis de TOUS les comptes de la plateforme.
  const etat = preparer({ biens: [] })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { data: avisChannex() } }), res)

  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.reason, 'ignored:bien_inconnu')
  assert.strictEqual(etat.ecritures.filter(e => e.table === 'ota_reviews').length, 0)
})

test('updated_review : deux comptes sur la même référence -> rien n\'est écrit', async () => {
  const etat = preparer({ biens: [
    { id: 'a', user_id: 'compte-a', provider: 'channex', provider_property_id: REF_CHANNEX },
    { id: 'b', user_id: 'compte-b', provider: 'channex', provider_property_id: REF_CHANNEX }
  ] })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { data: avisChannex() } }), res)

  assert.strictEqual(res.body.reason, 'ignored:bien_ambigu')
  assert.strictEqual(etat.ecritures.filter(e => e.table === 'ota_reviews').length, 0)
})

// ─── Ce qui n'est pas un avis ───────────────────────────────────────────────
test('un événement inconnu est ignoré sans erreur', async () => {
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'un_event_que_personne_ne_connait', payload: { x: 1 } }), res)

  assert.strictEqual(res.code, 200, 'un event inconnu ne doit jamais faire échouer le webhook')
  assert.strictEqual(res.body.reason, 'ignored:un_event_que_personne_ne_connait')
  assert.strictEqual(etat.ecritures.length, 0)
})

test('updated_review ne déclenche PAS la chaîne de mapping des canaux', async () => {
  // La chaîne canal résout un canal, tire les réservations et importe les
  // messages : un avis ne doit rien avoir à faire là-dedans.
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { data: avisChannex() } }), res)

  assert.ok(!etat.appels.some(a => a.url.includes('/channels')), 'aucun appel canal ne doit partir')
  assert.strictEqual(etat.ecritures.filter(e => e.table === 'bookings_snapshot').length, 0)
})

test('le secret partagé garde aussi les avis', async () => {
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { data: avisChannex() } }, 'mauvais-secret'), res)

  assert.strictEqual(res.code, 401)
  assert.strictEqual(etat.ecritures.length, 0)
})

// ─── Enregistrement du webhook : la zone que la suite ne regardait pas ──────
// Le constat le plus grave de la review du lot 3 est tombé ici : `callback_url`
// vient du client, et rien ne validait la ressource visée par le PUT.

const URL_MOI = 'https://hotesmart.vercel.app/api/channel-events'
const URL_CERTIFIE = 'https://hotesmart.vercel.app/api/channel-webhook'

function webhooksExistants () {
  return { data: [
    { id: 'wh-certifie', attributes: { callback_url: URL_CERTIFIE, event_mask: 'booking;message' } },
    { id: 'wh-moi', attributes: { callback_url: URL_MOI, event_mask: 'new_channel;updated_channel;activate_channel' } }
  ] }
}

function preparerRegister ({ webhooks = webhooksExistants(), listeOk = true } = {}) {
  return preparer({ fetchStub: async (url, opts) => {
    const method = opts?.method || 'GET'
    if (url.endsWith('/webhooks') && method === 'GET') {
      return { ok: listeOk, status: listeOk ? 200 : 500, text: async () => JSON.stringify(listeOk ? webhooks : {}) }
    }
    if (url.includes('/webhooks/') && method === 'PUT') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { id: 'maj' } }) }
    }
    if (url.endsWith('/webhooks') && method === 'POST') {
      return { ok: true, status: 201, text: async () => JSON.stringify({ data: { id: 'cree' } }) }
    }
    return null
  } })
}

function requeteRegister (callbackUrl) {
  return { method: 'POST', headers: { authorization: 'Bearer jeton', host: 'hotesmart.vercel.app' },
           body: { action: 'register', callback_url: callbackUrl } }
}

test('register : le webhook CERTIFIÉ ne peut pas être ciblé par une session quelconque', async () => {
  // Sans cette garde, n'importe quel hôte connecté réécrivait le masque du
  // webhook certifié : plus aucune réservation ni message voyageur en temps
  // réel, pour TOUS les hôtes Channex, avec une réponse « succès ». L'URL du
  // webhook certifié est publique (elle figure dans pages/diagnostic.html).
  const etat = preparerRegister({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_CERTIFIE), res)

  assert.strictEqual(res.code, 400)
  assert.ok(!etat.appels.some(a => a.method === 'PUT'),
    'aucun PUT ne doit partir vers un webhook qui n\'est pas le nôtre')
})

test('register : un webhook portant booking/message est refusé même s\'il passe l\'URL', async () => {
  // Filet redondant et voulu : si une URL changeait un jour et passait la
  // première garde, le masque existant trahit encore le webhook certifié.
  const etat = preparerRegister({ webhooks: { data: [
    { id: 'wh-piege', attributes: { callback_url: URL_MOI, event_mask: 'booking;message' } }
  ] } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  assert.strictEqual(res.code, 409)
  assert.ok(!etat.appels.some(a => a.method === 'PUT'))
})

test('register : le masque de NOTRE webhook est mis à jour, pas dupliqué', async () => {
  const etat = preparerRegister({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.updated, true)
  const put = etat.appels.find(a => a.method === 'PUT')
  assert.ok(put && put.url.includes('/webhooks/wh-moi'), 'le PUT doit viser NOTRE webhook')
  assert.ok(!etat.appels.some(a => a.method === 'POST' && a.url.endsWith('/webhooks')),
    'aucune création : elle produirait un doublon et une double livraison')
})

test('register : le PUT renvoie le secret partagé et les request_params', async () => {
  // Si le gestionnaire remplace l'objet au lieu de le fusionner, omettre les
  // headers ferait perdre le secret : toutes les livraisons suivantes seraient
  // rejetées en 401 par notre propre garde. Webhook mort, pas seulement masque
  // cassé.
  let corps = null
  const etat = preparer({ fetchStub: async (url, opts) => {
    const method = opts?.method || 'GET'
    if (url.endsWith('/webhooks') && method === 'GET') {
      return { ok: true, status: 200, text: async () => JSON.stringify(webhooksExistants()) }
    }
    if (method === 'PUT') {
      corps = JSON.parse(opts.body)
      return { ok: true, status: 200, text: async () => '{"data":{}}' }
    }
    return null
  } })
  const handler = require('../api/channel-events')
  await handler(requeteRegister(URL_MOI), reponse())

  assert.ok(corps.webhook.headers['X-Channel-Webhook-Secret'], 'le secret doit être renvoyé')
  assert.ok(corps.webhook.event_mask.includes('updated_review'))
  assert.ok(corps.webhook.event_mask.includes('activate_channel'), 'les events canal restent')
})

test('register : liste des webhooks illisible -> aucune création à l\'aveugle', async () => {
  // Créer sans savoir si le webhook existe produirait un doublon : chaque event
  // livré deux fois, donc runPostMapping exécuté deux fois.
  const etat = preparerRegister({ listeOk: false })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  assert.strictEqual(res.body.ok, false)
  assert.ok(!etat.appels.some(a => a.method === 'POST' && a.url.endsWith('/webhooks')))
})

test('register : sans session, rien ne part', async () => {
  const etat = preparer({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler({ method: 'POST', headers: {}, body: { action: 'register', callback_url: URL_MOI } }, res)

  assert.strictEqual(res.code, 401)
  assert.strictEqual(etat.appels.length, 0)
})

// ─── Le chemin d'exception, jamais exercé jusqu'ici ─────────────────────────
test('updated_review : une exception réseau ne produit PAS un 500', async () => {
  // Un 500 fait retenter le provider : boucle de rejeu, et reportIncident
  // réveille le canal fondateur pour une panne que le poll rattrape seul.
  const etat = preparer({ fetchStub: async () => { throw new Error('ECONNRESET') } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requete({ event: 'updated_review', payload: { review_id: 'rev-9' } }), res)

  assert.strictEqual(res.code, 200, 'une coupure réseau ne doit pas déclencher de rejeu')
  assert.strictEqual(res.body.reason, 'review_exception')
  assert.strictEqual(etat.ecritures.filter(e => e.table === 'ota_reviews').length, 0)
})

// ─── La cible du webhook est construite par le serveur ──────────────────────
// Deuxième constat de sécurité, trouvé sur le correctif du premier : valider le
// seul CHEMIN du callback_url laissait l'hôte libre. Le corps envoyé au
// gestionnaire contient CHANNEL_WEBHOOK_SECRET et le bypass Vercel : livrer ce
// corps chez un hôte choisi par l'appelant, c'est lui donner les deux secrets —
// puis de quoi forger des events sur le webhook certifié.

const HOTES_REFUSES = [
  'https://evil.example.com/api/channel-events',            // hôte étranger, chemin valide
  'https://hotesmart.vercel.app.evil.com/api/channel-events', // sous-domaine trompeur
  'http://127.0.0.1:9/api/channel-events',                  // boucle locale
  'x/api/channel-events'                                    // même pas une URL
]

for (const url of HOTES_REFUSES) {
  test(`register : cible refusée, et aucun secret n'est envoyé — ${url.slice(0, 42)}`, async () => {
    const etat = preparerRegister({})
    const handler = require('../api/channel-events')
    const res = reponse()
    await handler(requeteRegister(url), res)

    assert.strictEqual(res.code, 400, 'le chemin seul ne suffit pas à valider une cible')
    assert.strictEqual(etat.appels.length, 0, 'aucun appel ne doit partir vers le gestionnaire')
  })
}

test('register : sans callback_url, le serveur détermine la cible et enregistre', async () => {
  // La donnée client n'est plus nécessaire : elle n'est plus utilisée.
  const etat = preparerRegister({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer jeton', host: 'hotesmart.vercel.app' },
                  body: { action: 'register' } }, res)

  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.updated, true)
  const put = etat.appels.find(a => a.method === 'PUT')
  assert.ok(put.url.includes('/webhooks/wh-moi'))
})

test('register : un webhook existant sans identifiant ne provoque pas de doublon', async () => {
  // Cette entrée sautait la garde du masque et tombait sur la création : deux
  // webhooks sur la même URL, donc chaque event livré deux fois.
  const etat = preparerRegister({ webhooks: { data: [
    { attributes: { callback_url: URL_MOI, event_mask: 'booking;message' } }
  ] } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  assert.strictEqual(res.body.ok, false)
  assert.ok(!etat.appels.some(a => a.method === 'POST' && a.url.endsWith('/webhooks')))
})

test('register : le filet booking/message ignore la casse', async () => {
  const etat = preparerRegister({ webhooks: { data: [
    { id: 'wh-x', attributes: { callback_url: URL_MOI, event_mask: 'BOOKING;MESSAGE' } }
  ] } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  assert.strictEqual(res.code, 409)
  assert.ok(!etat.appels.some(a => a.method === 'PUT'))
})

// ─── Le secret partagé ne sort jamais dans la réponse ───────────────────────
test('register : la réponse ne contient jamais le secret partagé', async () => {
  // Le gestionnaire renvoie le webhook complet, HEADERS COMPRIS. Les relayer
  // exposait X-Channel-Webhook-Secret et le bypass Vercel dans la réponse HTTP —
  // onglet réseau, historique, copier-coller d'un rapport de diagnostic. Masquer
  // à l'affichage n'aurait rien changé : le secret avait déjà quitté le serveur.
  const SECRET = process.env.CHANNEL_WEBHOOK_SECRET
  preparer({ fetchStub: async (url, opts) => {
    const method = opts?.method || 'GET'
    if (url.endsWith('/webhooks') && method === 'GET') {
      return { ok: true, status: 200, text: async () => JSON.stringify(webhooksExistants()) }
    }
    if (method === 'PUT') {
      // Réponse réaliste du gestionnaire : il rend ce qu'on lui a envoyé.
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { id: 'wh-moi', attributes: {
        callback_url: URL_MOI, event_mask: 'x',
        headers: { 'X-Channel-Webhook-Secret': SECRET },
        request_params: { 'x-vercel-protection-bypass': 'BYPASS' }
      } } }) }
    }
    return null
  } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  const brut = JSON.stringify(res.body)
  assert.ok(!brut.includes(SECRET), 'le secret partagé ne doit pas être dans la réponse')
  assert.ok(!brut.includes('BYPASS'), 'le bypass Vercel non plus')
  // Les NOMS d'en-têtes restent : le diagnostic doit pouvoir dire qu'ils existent.
  assert.deepStrictEqual(res.body.webhook.attributes.headers, ['X-Channel-Webhook-Secret'])
})

test('register : à la création aussi, la réponse est nettoyée', async () => {
  const SECRET = process.env.CHANNEL_WEBHOOK_SECRET
  preparer({ fetchStub: async (url, opts) => {
    const method = opts?.method || 'GET'
    if (url.endsWith('/webhooks') && method === 'GET') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) }
    }
    if (method === 'POST') {
      return { ok: true, status: 201, text: async () => JSON.stringify({ data: {
        id: 'cree', attributes: { headers: { 'X-Channel-Webhook-Secret': SECRET } }
      } }) }
    }
    return null
  } })
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler(requeteRegister(URL_MOI), res)

  assert.strictEqual(res.code, 201)
  assert.ok(!JSON.stringify(res.body).includes(SECRET))
})

// ─── Le jeton de bypass ne part jamais vers un domaine de production ────────
// Constat du 1er octobre 2026 : `VERCEL_BYPASS_TOKEN` existe sur le projet de
// production, et ce fichier l'envoyait au gestionnaire des que la variable
// existait. La cible est toujours un domaine de production, qui n'est pas
// derriere le mur : le jeton n'y servait a rien, et il ouvre toutes les
// previews. L'etape 4 de la rotation 2 l'aurait depose chez le gestionnaire.
// La variable est lue au CHARGEMENT du module : elle se pose avant `require`.

// L'appelant www.hotesmart.com (spec domaines, D1) est eprouve aussi : le bypass
// depend de la CIBLE, jamais de l'hote appelant (review 2, constat 1).
for (const [chemin, webhooks, methode, hote] of [
  ['mise a jour', webhooksExistants(), 'PUT', 'hotesmart.vercel.app'],
  ['creation', { data: [] }, 'POST', 'hotesmart.vercel.app'],
  ['mise a jour, depuis www', webhooksExistants(), 'PUT', 'www.hotesmart.com'],
  ['creation, depuis www', { data: [] }, 'POST', 'www.hotesmart.com']
]) {
  test(`register (${chemin}) : jeton de bypass present, request_params reste vide`, async () => {
    const avant = process.env.VERCEL_BYPASS_TOKEN
    process.env.VERCEL_BYPASS_TOKEN = 'jeton-bypass-de-test'
    try {
      let corps = null
      preparer({ fetchStub: async (url, opts) => {
        const m = opts?.method || 'GET'
        if (url.endsWith('/webhooks') && m === 'GET') {
          return { ok: true, status: 200, text: async () => JSON.stringify(webhooks) }
        }
        if (m === methode) {
          corps = JSON.parse(opts.body)
          return { ok: true, status: m === 'POST' ? 201 : 200, text: async () => '{"data":{"id":"x"}}' }
        }
        return null
      } })
      const handler = require('../api/channel-events')
      const res = reponse()
      await handler({ ...requeteRegister(URL_MOI), headers: { authorization: 'Bearer jeton', host: hote } }, res)

      assert.ok(corps, `le ${methode} doit etre parti`)
      assert.strictEqual(corps.webhook.callback_url, URL_MOI, 'la cible reste hotesmart.vercel.app')
      assert.deepStrictEqual(corps.webhook.request_params, {},
        'aucun parametre de bypass vers un domaine de production')
      assert.ok(!JSON.stringify(corps).includes('jeton-bypass-de-test'),
        'le jeton ne doit figurer nulle part dans le corps envoye')
      // Le secret partage, lui, doit toujours partir : sans lui, 401 en boucle.
      assert.ok(corps.webhook.headers['X-Channel-Webhook-Secret'])
    } finally {
      if (avant === undefined) delete process.env.VERCEL_BYPASS_TOKEN
      else process.env.VERCEL_BYPASS_TOKEN = avant
    }
  })
}

// ─── Un echec du gestionnaire ne fait pas sortir le secret ──────────────────
// Revue de 6b7f011 : `detail` recopiait la reponse d'echec telle quelle. Si le
// gestionnaire recopie le corps envoye dans son message, le secret partage —
// a l'etape 4 de la rotation, le NOUVEAU — sortait dans la reponse HTTP.

for (const [chemin, webhooks, methode] of [
  ['mise a jour', webhooksExistants(), 'PUT'],
  ['creation', { data: [] }, 'POST']
]) {
  test(`register (${chemin}) : un refus qui recopie le corps ne laisse pas sortir le secret`, async () => {
    const SECRET = process.env.CHANNEL_WEBHOOK_SECRET
    preparer({ fetchStub: async (url, opts) => {
      const m = opts?.method || 'GET'
      if (url.endsWith('/webhooks') && m === 'GET') {
        return { ok: true, status: 200, text: async () => JSON.stringify(webhooks) }
      }
      if (m === methode) {
        // Refus qui recopie le corps recu, secret enchasse dans une chaine.
        return { ok: false, status: 422, text: async () => JSON.stringify({ errors: {
          title: 'invalide', details: `corps recu : ${opts.body}` } }) }
      }
      return null
    } })
    const handler = require('../api/channel-events')
    const res = reponse()
    await handler(requeteRegister(URL_MOI), res)

    assert.strictEqual(res.body.ok, false)
    assert.ok(res.body.detail, 'le detail du refus reste lisible')
    assert.ok(!JSON.stringify(res.body).includes(SECRET), 'le secret ne doit pas sortir')
  })
}

// ─── L'action refuse de tourner hors des domaines applicatifs ───────────────
// Lancee depuis staging, elle posait dans le compte de canal de staging un
// webhook pointant sur la PRODUCTION avec le secret de STAGING : 401 en boucle,
// et une etape 8 de rotation qui semblait reussie. Meme regle que
// channel-webhook.js. Le webhook de staging s'enregistre a la main.

for (const hote of ['hotesmart-staging.vercel.app', 'hotesmart-git-x-equipe.vercel.app', '']) {
  test(`register : refuse depuis « ${hote || '(sans hote)'} », et rien ne part`, async () => {
    const etat = preparerRegister({})
    const handler = require('../api/channel-events')
    const res = reponse()
    await handler({ method: 'POST', headers: { authorization: 'Bearer jeton', host: hote },
                    body: { action: 'register' } }, res)

    assert.strictEqual(res.code, 409)
    assert.strictEqual(res.body.ok, false)
    assert.strictEqual(etat.appels.length, 0, 'aucun appel ne doit partir vers le gestionnaire')
  })
}

test('register : depuis la production, avec un port, l action passe', async () => {
  // Contre-epreuve : sans elle, une garde qui refuse TOUT passerait les tests
  // du dessus, et plus personne ne pourrait enregistrer le webhook.
  const etat = preparerRegister({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer jeton', host: 'hotesmart.vercel.app:443' },
                  body: { action: 'register' } }, res)

  assert.strictEqual(res.code, 200)
  assert.ok(etat.appels.find(a => a.method === 'PUT'))
})

test('register : depuis www.hotesmart.com, l action passe et la CIBLE reste hotesmart.vercel.app', async () => {
  // Spec domaines (D1, 7 dec. 2026) : les pages de l'ancienne adresse
  // renvoient vers www.hotesmart.com, donc la page de diagnostic et la rotation
  // du secret appellent depuis www — meme deploiement, memes secrets. L'appelant
  // est accepte ; la cible ne bouge pas : le PUT vise NOTRE webhook existant
  // (callback sur hotesmart.vercel.app), aucun nouveau webhook n'est cree.
  const etat = preparerRegister({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer jeton', host: 'www.hotesmart.com' },
                  body: { action: 'register', callback_url: URL_MOI } }, res)

  assert.strictEqual(res.code, 200)
  assert.ok(etat.appels.find(a => a.method === 'PUT' && a.url.endsWith('/webhooks/wh-moi')),
    'le webhook existant sur hotesmart.vercel.app est celui mis a jour')
  assert.ok(!etat.appels.some(a => a.method === 'POST'), 'aucun webhook neuf vers www')
})

test('register : la liste des appelants ne lit PAS APP_URL (staging reste refuse)', async () => {
  // Meme garde que channel-webhook.js (review 2, constat 2) : APP_URL vaut
  // l'adresse de staging sur le projet staging, et ne doit jamais l'ouvrir.
  const avant = process.env.APP_URL
  process.env.APP_URL = 'https://hotesmart-staging.vercel.app'
  try {
    const etat = preparerRegister({})
    const handler = require('../api/channel-events')
    const res = reponse()
    await handler({ method: 'POST', headers: { authorization: 'Bearer jeton', host: 'hotesmart-staging.vercel.app' },
                    body: { action: 'register' } }, res)
    assert.strictEqual(res.code, 409)
    assert.strictEqual(etat.appels.length, 0)
  } finally {
    if (avant === undefined) delete process.env.APP_URL; else process.env.APP_URL = avant
  }
})

test('register : l adresse sans www n est PAS un appelant accepte', async () => {
  // Vercel la renvoie en 308 vers www avant toute fonction ; si une requete y
  // arrivait quand meme, elle ne doit rien ouvrir de plus que la liste.
  const etat = preparerRegister({})
  const handler = require('../api/channel-events')
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer jeton', host: 'hotesmart.com' },
                  body: { action: 'register' } }, res)
  assert.strictEqual(res.code, 409)
  assert.strictEqual(etat.appels.length, 0)
})

// ─── Un SUCCES de forme inattendue ne fait pas sortir le secret ─────────────
// `webhookSansSecrets` masque par CLE, au premier niveau `attributes` : une
// enveloppe differente, ou un corps non JSON (`{ raw }`), passait intact.

const FORMES_DE_SUCCES = {
  'enveloppe webhook': (s) => JSON.stringify({ webhook: { headers: { 'X-Channel-Webhook-Secret': s } } }),
  'corps non JSON': (s) => `ok secret=${s}`,
  'secret dans un message': (s) => JSON.stringify({ data: { id: 'w', attributes: { note: `entete ${s}` } } })
}

for (const [forme, corps] of Object.entries(FORMES_DE_SUCCES)) {
  for (const [chemin, webhooks, methode] of [
    ['mise a jour', webhooksExistants(), 'PUT'],
    ['creation', { data: [] }, 'POST']
  ]) {
    test(`register (${chemin}) : succes « ${forme} », le secret ne sort pas`, async () => {
      const SECRET = process.env.CHANNEL_WEBHOOK_SECRET
      preparer({ fetchStub: async (url, opts) => {
        const m = opts?.method || 'GET'
        if (url.endsWith('/webhooks') && m === 'GET') {
          return { ok: true, status: 200, text: async () => JSON.stringify(webhooks) }
        }
        if (m === methode) return { ok: true, status: m === 'POST' ? 201 : 200, text: async () => corps(SECRET) }
        return null
      } })
      const handler = require('../api/channel-events')
      const res = reponse()
      await handler(requeteRegister(URL_MOI), res)

      assert.strictEqual(res.body.ok, true)
      assert.ok(!JSON.stringify(res.body).includes(SECRET), 'le secret ne doit pas sortir')
    })
  }
}

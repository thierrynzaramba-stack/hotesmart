// lib/channels/channex.js
// Moteur Channex. Même contrat que beds24.js.
// Marque blanche absolue : variables CHANNEL_* (jamais CHANNEX_*),
// aucune mention "channex" exposée côté utilisateur.
// credentials : non utilisé (clé API globale via env), gardé pour le contrat.
// ctx.propertyId = properties.provider_property_id (uuid Channex)

const { createClient } = require('@supabase/supabase-js')
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)
const { recordMessage } = require('../record-message')
const { enregistrerFil } = require('../demandes/fils')
const BASE = process.env.CHANNEL_BASE_URL          // ex: https://staging.channex.io/api/v1
const KEY  = process.env.CHANNEL_API_KEY

// ⚠ LE POST N'EST JAMAIS REESSAYE, ET C'EST DELIBERE.
// `fetch` rejette aussi APRES que le serveur a traite la requete : une socket
// coupee pendant la lecture de la reponse est indiscernable d'une requete jamais
// partie. Rejouer un POST /bookings creerait alors une SECONDE reservation sur les
// memes nuits — deux resas, dispo fermee deux fois, deux revisions dans le feed —
// et Channex n'oppose aucune defense a la surreservation (mesure du protocole).
// Un echec visible vaut mieux qu'un doublon silencieux : l'appelant decidera.
// GET et PUT sont idempotents, eux : les rejouer est sans consequence.
const METHODES_REJOUABLES = new Set(['GET', 'PUT', 'HEAD', 'DELETE'])

// Base du backoff, injectable pour que les tests n'attendent pas reellement.
const BACKOFF_MS = Number(process.env.CHANNEL_BACKOFF_MS ?? 1000)

// Vraies pannes reseau : le code vient de `e.cause` (undici). Une URL invalide ou
// un corps non serialisable ne sont PAS des pannes reseau — les rejouer ferait
// d'une variable d'environnement manquante un timeout de fonction Vercel de 15 s
// au lieu d'un echec immediat, en accusant le reseau dans les logs.
const CODES_RESEAU = new Set([
  'EAI_AGAIN', 'ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE',
  'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT'
])
const estPanneReseau = e => CODES_RESEAU.has(e?.cause?.code) || CODES_RESEAU.has(e?.code)

// `sansRejeu` / `delaiMaxMs` (dette 169, review 1, constat 1) : pour un
// appelant qui a une ÉCHÉANCE — la relecture d'un fil, faite DANS le cycle du
// cron, avant les codes d'accès. Un 429 y est un échec immédiat, jamais une
// attente de `Retry-After` (sans limite) ni quatre essais ; et l'appel entier
// tient dans le temps restant. Par défaut, rien ne change.
// ⚠ `delaiMaxMs` SUPPRIME AUSSI LES REJEUX (review 2, constat 4) : chaque
// rejeu recréerait un délai complet, et l'attente de `Retry-After` n'a pas de
// borne — « l'appel entier tient dans le temps restant » serait faux.
// ⚠ ET LE REJEU RÉSEAU AVEC (review 2, constat 3, assumé) : une coupure isolée
// (ECONNRESET sur une connexion réutilisée) fait échouer la relecture, et le
// lot attend le passage suivant — un retard, jamais un envoi à tort.
// ⚠ `options` reste un paramètre SIMPLE, lu dans le corps : la signature ne
// porte aucune accolade, parce que tests/reponse-partenaire-execution.test.js
// extrait cette fonction en comptant les accolades depuis la première.
async function channelCall(method, path, body, _attempt = 0, options) {
  const sansRejeu = !!(options && options.sansRejeu)
  const delaiMaxMs = options && options.delaiMaxMs != null ? options.delaiMaxMs : null
  // Serialise AVANT le try : un corps non serialisable est une faute de
  // programmation, pas un incident reseau, et doit echouer tout de suite.
  const corps = body ? JSON.stringify(body) : undefined
  const rejouable = !sansRejeu && delaiMaxMs == null && METHODES_REJOUABLES.has(String(method).toUpperCase())

  let r
  try {
    r = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'user-api-key': KEY, 'Content-Type': 'application/json' },
      body: corps,
      // Le corps se lit sous le même signal : une coupure pendant la lecture
      // est bornée aussi.
      ...(delaiMaxMs != null ? { signal: AbortSignal.timeout(Math.max(1, Math.floor(delaiMaxMs))) } : {})
    })
    // La LECTURE DU CORPS est dans le try : une coupure a cet instant leve aussi,
    // et laisser cette ligne dehors rendait l'exception nue que ce bloc pretend
    // supprimer — l'appelant teste `ok`, il ne doit jamais avoir a attraper.
    var text = await r.text()
  } catch (e) {
    if (estPanneReseau(e) && rejouable && _attempt < 4) {
      await new Promise(res => setTimeout(res, Math.min(BACKOFF_MS * Math.pow(2, _attempt), 8 * BACKOFF_MS)))
      return channelCall(method, path, body, _attempt + 1, options)
    }
    // Une échéance dépassée (`delaiMaxMs`) rejette une DOMException
    // `TimeoutError` dont `code` vaut 23 : le nom se lit en premier.
    const cause = e?.name === 'TimeoutError' ? 'timeout' : (e?.cause?.code || e?.code || 'inconnue')
    console.error(`[channel] ${method} ${path} echec (${cause}) apres ${_attempt + 1} essai(s) :`, e.message)
    return {
      ok: false, status: 0,
      json: { errors: { code: estPanneReseau(e) ? 'network_error' : (cause === 'timeout' ? 'timeout' : 'call_error'), title: e.message, cause } }
    }
  }

  if ((r.status === 429 || r.status >= 500) && rejouable && _attempt < 4) {
    const retryAfter = parseInt(r.headers.get('retry-after') || '0', 10)
    const waitMs = retryAfter > 0 ? retryAfter * 1000 : Math.min(BACKOFF_MS * Math.pow(2, _attempt), 8 * BACKOFF_MS)
    await new Promise(res => setTimeout(res, waitMs))
    return channelCall(method, path, body, _attempt + 1, options)
  }
  // ⚠ UNE REPONSE SE VERIFIE, ELLE NE SE COERCE PAS (19 octobre 2026).
  // Avant ce guard, un corps non-JSON etait range en `{ raw: text }` et le
  // succes restait celui du code HTTP. Un `200` portant une page HTML — URL
  // mal reglee, page d'erreur d'un pare-feu, maintenance — devenait donc une
  // reponse VALIDE annoncant une liste vide : « ce compte n'a rien » pour une
  // lecture, « c'est fait » pour une ecriture. Inventaire des consequences :
  // docs/kb/reponse-200-sans-json.md.
  //
  // ⚠ ET LES DEUX BORDS COMPTENT AUTANT QUE LE GUARD. Un compte sans canal
  // rend `data: []` : c'est une reponse, pas une panne. Un `DELETE` rend 204
  // sans corps : c'est un succes, pas une panne. Les deux sont tenus par des
  // tests dans tests/channel-reponse-verifiee.test.js.
  // ⚠ UNE LECTURE EXIGE SA DONNEE, UNE ECRITURE N'EXIGE QUE SON STATUT. C'est
  // la seule asymetrie de ce guard, et elle est deliberee :
  //   · sur un GET, l'absence de donnee EST le defaut qu'on corrige. Un
  //     « 200 sans corps » rendait `data: []`, donc « ce bien n'a aucune
  //     reservation », donc — par `getPropertyRaw` et le backfill des fiches —
  //     une fiche complete ecrasee par une fiche amputee. Constat de la revue
  //     de 5739d02 : la ligne qui tolerait le corps vide rouvrait le defaut
  //     ferme juste au-dessus d'elle.
  //   · sur une ecriture, le partenaire rend ce qu'il veut — un objet de
  //     tache, un corps vide, parfois `{}` —, et c'est le code HTTP qui dit
  //     si elle a eu lieu. Exiger une forme la casserait sur des reponses
  //     legitimes qu'on n'a pas mesurees (`POST /applications/install` en est
  //     un cas ouvert). Un corps NON-JSON reste refuse pour tout le monde :
  //     c'est lui, et non la forme, qui signe la page d'erreur.
  const lecture = String(method).toUpperCase() === 'GET'
  const SANS_CORPS = [204, 205, 304]
  // ⚠ ET LA REFERENCE NOTE AUSSI. Elle REFUSE deja ces reponses — c'est elle
  // qui a ferme le defaut —, mais sans trace : on ne saurait pas que le cas se
  // produit, ni a quelle frequence. L'observation est la meme pour les
  // dix-huit copies.
  const refus = async (code, titre) => {
    // ⚠ L'EXTRAIT DU CORPS VA AU JOURNAL, PAS DANS LA REPONSE. Un appelant le
    // renvoyait au navigateur (api/channel-message.js) : une page d'erreur du
    // partenaire porte plausiblement sa marque, et le nom du partenaire ne
    // sort JAMAIS vers l'hote. Notre journal, lui, est l'endroit ou on
    // diagnostique. Constat de la revue de 5739d02.
    console.error(`[channel] ${method} ${path} : reponse ${r.status} ${titre} —`,
                  String(text).slice(0, 300).replace(/\s+/g, ' '))
    // ⚠ ATTENDU, PAS LANCE. Sur Vercel, une promesse encore en vol quand le
    // handler rend est ABANDONNEE : la trace de la frequence — la seule chose
    // que ce fichier gagne ici — serait perdue sur les chemins courts qui
    // rendent aussitot. Constat de la revue de 4dada3e.
    await noter(code)
    return avecDelai({ ok: false, status: r.status,
             json: { errors: { code, title: `reponse ${r.status} ${titre}` } } })
  }
  // ⚠ LE DELAI QUE DEMANDE LE PARTENAIRE SUR UNE LIMITE DE DEBIT REMONTE A
  // L'APPELANT (refus « trop de requetes », decembre 2026). Les POST ne sont
  // jamais rejoues ici, donc un 429 sur un envoi au voyageur sort tel quel : sans
  // ce champ, l'incident ne gardait que la chaine `http_too_many_requests`, et
  // on ne pouvait pas savoir ce que le partenaire demandait d'attendre. Mesure
  // seulement : aucune decision n'est prise sur cette valeur.
  const avecDelai = (o) => {
    if (!r || r.status !== 429 || !r.headers || typeof r.headers.get !== 'function') return o
    const v = r.headers.get('retry-after')
    return v == null || v === '' ? o : { ...o, retryAfter: String(v) }
  }
  // Observation, jamais bloquante : `surveillerReponse` ne leve pas, et son
  // resultat n'est pas attendu par la valeur rendue.
  const noter = async (code) => {
    try {
      const { surveillerReponse } = require('../reponse-partenaire')
      return await surveillerReponse({ fichier: 'lib/channels/channex.js', methode: method,
                                       chemin: path, statut: r.status, texte: text })
    } catch (e) {
      // Le module absent, ou une panne de l'observation, ne doit jamais faire
      // echouer l'appel au partenaire.
      console.error('[channel] observation non enregistree :', e.message)
    }
  }

  if (String(text || '').trim() === '') {
    // ⚠ ET UN GET A 204 EST ENCORE UNE LECTURE SANS DONNEE. Le test du statut
    // passait avant celui de la methode : un `GET` + 204 ressortait en succes a
    // liste vide — la porte 204 du defaut meme que ce guard ferme. Aucun GET du
    // partenaire ne rend 204 ; 304 est garde parce qu'il n'a par definition pas
    // de corps, et qu'on n'emet aucune requete conditionnelle. Constat de la
    // re-revue.
    if (!lecture || r.status === 304) {
      return avecDelai({ ok: r.ok, status: r.status, json: {} })
    }
    return refus('reponse_vide', 'sans corps sur une lecture')
  }

  let json
  try {
    json = JSON.parse(text)
  } catch {
    return refus('reponse_non_json', `illisible (${text.length} car.)`)
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return refus('forme_inattendue', 'qui n est pas un objet')
  }
  // ⚠ LA CLE PRESENTE NE SUFFIT PAS : `{"data": null}` passait pour un succes,
  // et les lecteurs de listes le coercaient en liste vide — le defaut, encore,
  // par une troisieme porte. Constat de la revue de 5739d02.
  if ('data' in json && json.data === null) {
    return refus('forme_inattendue', 'dont `data` est nul')
  }
  // La forme JSON:API du partenaire : `data` pour une donnee, `meta` pour une
  // pagination seule, `errors` pour un refus. Sur une LECTURE, rien de tout
  // cela veut dire qu'on ne sait pas a qui on parle.
  if (lecture && !('data' in json || 'meta' in json || 'errors' in json)) {
    return refus('forme_inattendue', 'sans data/meta/errors')
  }
  return avecDelai({ ok: r.ok, status: r.status, json })
}
// Récupère les réservations d'un bien (représentation "dernière révision connue").
// NB : le flux entrant temps réel passe par le webhook + feed (api/channel-webhook.js
// et lib/cron-channel-feed.js). Cette fonction sert aux relectures ponctuelles.
//
// ⚠ PAGINE. L'API plafonne par defaut a DIX reservations par page et annonce le
// reste dans `meta.total` — mesure sur Colomiers : 10 rendues sur 18 existantes.
// Sans pagination, `api/channel-events.js` (import initial a l'activation d'un
// bien) n'ecrivait donc que les dix dernieres reservations dans le coeur, en
// silence : un hote activant un bien a cinquante reservations n'en aurait vu que
// dix, et les quarante autres n'auraient exist  qu'au passage d'une revision.
// Meme famille que la troncature de fetchBookingsHistory cote Beds24.
const PAGE_LIMITE = 100
const PAGE_MAX = 50          // 5 000 reservations : borne de securite, jamais atteinte

async function getReservations(ctx) {
  const { propertyId } = ctx
  const out = []
  for (let page = 1; page <= PAGE_MAX; page++) {
    const r = await channelCall('GET',
      `/bookings?filter[property_id]=${propertyId}&pagination[page]=${page}&pagination[limit]=${PAGE_LIMITE}`)
    if (!r.ok) {
      console.error('[channel] getReservations echec', r.status, r.json)
      return out                     // ce qui est deja lu n'est pas perdu
    }
    const lot = Array.isArray(r.json?.data) ? r.json.data : []
    out.push(...lot.map(b => ({ id: b.id, ...b.attributes })))

    // ⚠ `meta.total` est teste EN PREMIER, et c'est deliberé. Si Channex plafonne
    // ou ignore `pagination[limit]` — son defaut est 10 —, la page 1 rend moins de
    // PAGE_LIMITE lignes et une sortie sur ce seul critere retournerait un
    // resultat tronque, exactement le defaut qu'on corrige ici. On ne s'arrete sur
    // une page courte qu'apres avoir constate qu'on a bien tout, et on CRIE sinon.
    const total = r.json?.meta?.total
    // Tout est la : on s'arrete.
    if (typeof total === 'number' && out.length >= total) return out
    // Page vide : plus rien a lire, et c'est la SEULE sortie sure quand `total`
    // manque. Sans elle, une API qui ignore `pagination[page]` ferait empiler
    // 50 fois la meme page.
    if (!lot.length) return out
    // Page courte MAIS `total` annonce davantage : c'est le cas ou Channex plafonne
    // ou ignore `pagination[limit]` (son defaut est 10). On CONTINUE — s'arreter
    // ici rendrait 10 reservations sur 18, la troncature meme qu'on corrige.
    if (lot.length < PAGE_LIMITE && typeof total !== 'number') return out
  }
  console.warn(`[channel] getReservations ${propertyId} : plafond de ${PAGE_MAX} pages atteint`)
  return out
}

// Envoi d'un message au voyageur, au niveau du booking.
// bookingId = bookings_snapshot.booking_id (id booking Channex).
// Prérequis : app "messages" installée sur la propriété (fait au provisioning).
// Erreurs notables : 403 = app messages absente, 422 = OTA sans support messages.
async function sendMessage(ctx, { bookingId, message }) {
  const r = await channelCall('POST', `/bookings/${bookingId}/messages`, {
    message: { message }
  })
  if (!r.ok) {
    const code = r.json?.errors?.code || ('HTTP ' + r.status)
    console.error('[channel] sendMessage echec', bookingId, code)
  }
  // ⚠ `incertain` REMONTE JUSQU'A L'APPELANT. `channelCall` met `status: 0`
  // quand le `fetch` a LEVE : `network_error` veut dire que la requete a pu
  // arriver et sa reponse se perdre — le message a donc PEUT-ETRE ete recu.
  // `lib/envoi-ota.js` en fait une issue INCERTAINE, qui ne se rejoue jamais
  // a l'aveugle. Sans ce drapeau, l'appelant devrait lire une chaine d'erreur
  // pour decider d'un envoi au voyageur.
  const code = r.json?.errors?.code
  return {
    // ⚠ UN CORPS QUI PORTE `errors` N'EST PAS UN SUCCES, MEME EN 2xx.
    // `channelCall` calcule `ok` sur le STATUT seul pour une ecriture : un
    // partenaire qui repondrait 200 avec un refus en corps serait pris pour
    // une livraison, et le message serait marque envoye au voyageur. La
    // direction de ce filet est sure : au pire on ne marque pas un envoi qui a
    // reussi, et le cron reessaie.
    success: r.ok && !r.json?.errors, status: r.status, data: r.json,
    incertain: r.status === 0 && code === 'network_error',
    permanent: r.status === 0 && code === 'call_error',
    // Le delai demande par le partenaire sur un refus « trop de requetes »
    // (en secondes, tel qu'il l'ecrit). Absent sinon.
    ...(r.retryAfter != null ? { retryAfter: r.retryAfter } : {})
  }
}

// ─── Envoi d'une PHOTO au voyageur (spec-messages-photos.md §5) ─────────────
// Deux appels, dans cet ordre, comme la doc Channex le prescrit :
//   1. `POST /attachments` : la photo deposee (base64), qui rend `data.id` ;
//   2. `POST /bookings/:id/messages` avec `{ message: { attachment_id } }`.
// ⚠ SANS CHAMP `message` A COTE : « If `message` field will be present,
// attachment will be ignored » (doc Channex). Un texte et une photo sont donc
// DEUX envois ; c'est la page qui envoie le texte d'abord.
// ⚠ AUCUN DES DEUX N'EST REJOUE (POST, cf. METHODES_REJOUABLES). Une coupure
// pendant le DEPOT ne fait rien partir : la photo n'est pas encore un message,
// l'echec est sur. Une coupure pendant l'ENVOI, elle, est INCERTAINE : la photo
// a pu partir. `etape` dit lequel des deux a echoue.
// Rend, en cas de succes, l'identifiant du message chez Channex (`messageId`)
// — la cle qui rend l'import idempotent sur la ligne que nous ecrirons —, son
// fil et son instant, tels que Channex les donne. Absents, ils valent null :
// l'appelant decide.
// ⚠ UN SEUL BUDGET POUR LES DEUX APPELS, SOUS LA DUREE DE LA FONCTION (review 2,
// constat 3). `api/channel-message.js` n'a pas de duree declaree : la
// plateforme peut la couper avant 15 s. 20 s par appel ne se declenchaient
// donc jamais, et un depot qui calait devenait un 504 « peut-etre envoyee »
// alors que rien n'etait parti. 6 s + 7 s laissent la place a l'ecriture.
const DELAI_DEPOT_MS = 6000
const DELAI_ENVOI_MS = 7000
async function sendPhoto(ctx, { bookingId, photoBase64, fileName = 'photo.jpg', fileType = 'image/jpeg' }) {
  // Chaque appel est BORNE (review 1, M1) : sans borne, un partenaire muet
  // laissait la plateforme couper la fonction, et la page ne savait plus rien.
  const depot = await channelCall('POST', '/attachments', {
    attachment: { file: photoBase64, file_name: fileName, file_type: fileType }
  }, 0, { delaiMaxMs: DELAI_DEPOT_MS })
  const idDepot = depot.ok && !depot.json?.errors && depot.json?.data?.id
  if (!idDepot) {
    const code = depot.json?.errors?.code || ('HTTP ' + depot.status)
    console.error('[channel] sendPhoto depot echec', bookingId, code)
    return {
      success: false, etape: 'depot', status: depot.status,
      // Rien n'est parti : le depot n'est pas un message. Jamais incertain.
      incertain: false,
      ...(depot.retryAfter != null ? { retryAfter: depot.retryAfter } : {})
    }
  }
  const attachmentId = String(idDepot)
  const r = await channelCall('POST', `/bookings/${bookingId}/messages`, {
    message: { attachment_id: attachmentId }
  }, 0, { delaiMaxMs: DELAI_ENVOI_MS })
  const code = r.json?.errors?.code
  if (!r.ok || r.json?.errors) {
    console.error('[channel] sendPhoto envoi echec', bookingId, code || ('HTTP ' + r.status))
    return {
      success: false, etape: 'envoi', status: r.status, attachmentId,
      // Meme lecture que `sendMessage` : une requete partie dont la reponse
      // s'est perdue — coupure, ou delai depasse — a PEUT-ETRE livre la photo.
      incertain: r.status === 0 && (code === 'network_error' || code === 'timeout'),
      ...(r.retryAfter != null ? { retryAfter: r.retryAfter } : {})
    }
  }
  const d = (r.json && r.json.data) || {}
  const texte = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null)
  const fil = d.relationships && d.relationships.message_thread && d.relationships.message_thread.data
  return {
    success: true, status: r.status, attachmentId,
    messageId: texte(d.id),
    threadId: fil ? texte(fil.id) : null,
    // Meme frontiere que l'import : l'instant Channex est rendu sans fuseau.
    sentAt: d.attributes && texte(d.attributes.inserted_at) ? enUTC(d.attributes.inserted_at) : null
  }
}

// Lecture des messages d'un booking (sender: 'guest' | 'property').
async function getMessages(ctx, bookingId) {
  const r = await channelCall('GET', `/bookings/${bookingId}/messages`)
  if (!r.ok) {
    console.error('[channel] getMessages echec', bookingId, r.status)
    return []
  }
  return Array.isArray(r.json?.data) ? r.json.data.map(m => ({ id: m.id, ...m.attributes })) : []
}

// Push ARI : dispo (0/1 pour whole), tarifs.
// ari = [{ room_type_id, date_from, date_to, availability?, rate? }]
async function updateAvailability(ctx, ari) {
  const { propertyId } = ctx
  const values = (Array.isArray(ari) ? ari : [ari]).map(v => ({
    property_id: propertyId,
    ...v
  }))
  const r = await channelCall('POST', '/availability', { values })
  if (!r.ok) console.error('[channel] updateAvailability echec', r.status, r.json)
  return { success: r.ok, data: r.json }
}

// Clé API statique : pas de refresh OAuth.
async function refreshToken(ctx) {
  return { success: true }
}

// Grain propriete pour Channex : les messages arrivent par webhook push
// (handleMessage les ecrit dans conversations). On lit donc la base, pas l API.
// ⚠ CETTE FONCTION LISAIT `conversations` ET ETIQUETAIT TOUT EN 'guest'.
// C'etait le vrai defaut « repondre deux fois au voyageur », mesure le
// 14 septembre 2026. `conversations` ne porte que les messages du VOYAGEUR en
// attente de reponse : l'agent IA ne voyait donc JAMAIS ce que l'hote avait
// ecrit lui-meme depuis l'app Airbnb. Pire, le `sender: 'guest'` etait en dur,
// si bien que la garde de l'appelant — « si le dernier message du fil vient de
// l'hote, il n'y a rien a traiter » — ne pouvait PAS se declencher pour un bien
// Channex. Elle existait, elle etait juste, et elle etait morte.
//
// On lit desormais le COEUR (`messages`), qui porte les deux sens depuis que
// l'import rapatrie les reponses de l'hote. C'est la regle du depot : provider
// -> coeur -> app, jamais l'app qui devine.
//
// ⚠ LE COMPTE EST OBLIGATOIRE. `property_id` est la cle PROVIDER, qui n'a
// aucune unicite globale : sans `user_id`, le fil d'un hote pourrait etre servi
// a l'agent d'un autre. L'ancienne version ne le filtrait pas — elle lisait
// `conversations` de la meme facon. Corrige au passage.
//
// ⚠ ET UNE FENETRE, parce qu'on ne relit plus « ce qui attend une reponse »
// mais TOUT le fil : un bien actif porte des milliers de messages, et le
// cap PostgREST a 1000 lignes tronquerait EN SILENCE.
//
// ⚠ ON LIT LES PLUS RECENTS, PAS LES PLUS ANCIENS. La version precedente
// ordonnait en ASCENDANT avec la meme limite : elle rendait donc les 500 plus
// VIEUX messages de la fenetre, et laissait tomber les plus recents — la
// troncature silencieuse qu'elle disait empecher, a l'autre bout. L'appelant
// calcule `lastGuestTime` la-dessus : avec un fil ampute de sa fin, la garde
// `derniere reponse >= dernier message du voyageur` se satisfait a tort et
// l'agent SE TAIT sur un fil qui attend. Muet, donc invisible.
// On trie desormais en DESCENDANT — la limite mord sur le vieux, qui ne sert
// a rien ici — puis on rend l'ordre chronologique attendu par l'appelant.
const JOURS_DE_FIL = 30
const MESSAGES_MAX = 500

async function getPropertyMessages(ctx) {
  const propId = ctx.providerPropertyId || ctx.propertyId
  const userId = ctx.userId
  if (!userId) {
    console.error('[channel] getPropertyMessages sans userId — refus (cloisonnement par compte)')
    return []
  }
  const depuis = new Date(Date.now() - JOURS_DE_FIL * 24 * 60 * 60 * 1000).toISOString()
  // Dette 169 : le fil (`provider_thread_id`, posé par la dette 129) est rendu
  // avec chaque message — c'est la clé de la relecture chez le partenaire — et
  // la lecture peut se limiter à UNE réservation, pour reconstruire un seul fil
  // après cette relecture.
  let q = supabase
    .from('messages')
    .select('booking_id, direction, sender, body, sent_at, provider_thread_id')
    .eq('user_id', userId)
    .eq('property_id', String(propId))
    .gte('sent_at', depuis)
  if (ctx.bookingId != null) q = q.eq('booking_id', String(ctx.bookingId))
  const { data, error } = await q
    .order('sent_at', { ascending: false })
    .limit(MESSAGES_MAX)
  if (error) { console.error('[channel] getPropertyMessages echec', error.message); return [] }
  // Remis en ordre chronologique : le tri descendant ne sert qu'a choisir QUELS
  // messages la limite garde, jamais dans quel ordre l'appelant les recoit.
  return (data || []).slice().reverse().map(m => ({
    bookingId: m.booking_id || null,
    // ⚠ LE SENS FAIT FOI POUR LE VOYAGEUR ; LE LIBELLE, POUR NOUS.
    // `sender` vaut 'guest' | 'host' | 'ai' | 'auto' | 'system'.
    // Jusqu'au 2 octobre 2026, tout message sortant devenait 'host' : un modele
    // automatique (J-1, arrivee, code) passait pour une REPONSE de l'hote. Une
    // question posee a 10:00 et suivie d'un modele parti a 10:05 n'etait plus
    // « en attente » — l'agent se taisait (constat M2, review du lot 1 de
    // l'audit GuestFlow). Decision de Thierry : un message de modele automatique
    // ne compte JAMAIS comme une reponse de l'hote. On rend donc 'auto' et 'ai'
    // tels quels ; l'appelant decide ce qui vaut reponse (`REPONSES_HOTE`).
    sender: m.direction === 'inbound' ? 'guest'
      : (m.sender === 'auto' || m.sender === 'ai' ? m.sender : 'host'),
    message: m.body || '',
    time: m.sent_at || null,
    threadId: m.provider_thread_id || null
  }))
}

// ⚠ UN INSTANT SANS FUSEAU EST AMBIGU. Channex rend `inserted_at` sous la forme
// « 2026-07-22T15:50:10.405 », sans Z ni décalage. Tout consommateur qui fait
// `new Date()` dessus le lit en heure LOCALE : a Paris, deux heures d'ecart avec
// la meme valeur relue depuis Postgres (« …+00:00 »). Mesure du 14 septembre
// 2026 : 83 messages de Colomiers dupliques par l'import pour cette seule raison.
// On rend le fuseau explicite au point d'entree, une fois, plutot que dans
// chaque lecteur.
// ⚠ LE MOTIF TOLERE LES MINUTES ABSENTES — CORRECTIF DE REVIEW.
// Ma premiere version exigeait `[+-]\d{2}:?\d{2}`, donc elle ne reconnaissait pas
// « …+02 » (decalage aux heures seules), qui est legal en ISO 8601 et accepte
// par Postgres. Elle y collait un Z : « …+02Z » — une valeur VALIDE transformee
// en valeur invalide, que Postgres refuse, donc un message PERDU. Un
// normalisateur pose a une frontiere provider est precisement l'endroit ou l'on
// ne parie pas sur la forme du lendemain.
//
// ⚠ ET IL REND `null` TEL QUEL. `String(null)` donne « null », a quoi on
// aurait ajoute un Z. Le seul site d'appel garde deja contre le nul, mais une
// fonction exportee ne se repose pas sur la prudence de ses appelants.
function enUTC (v) {
  if (v == null) return null
  const s = String(v)
  // ⚠ UNE DATE SEULE N'EST PAS UN DECALAGE. « 2026-07-22 » se termine par
  // « -22 », que le motif de decalage reconnait a tort. Sans consequence — une
  // date seule est lue en UTC par ECMA-262 — mais une regle qui se trompe par
  // chance ne tient pas au prochain format. On la traite donc a part.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  // Decalage deja present : Z, ±HH:MM, ±HHMM, ou ±HH (legal en ISO 8601, et
  // accepte par Postgres — le mutiler en « …+02Z » ferait REFUSER la ligne).
  return /(Z|[+-]\d{2}(:?\d{2})?)$/.test(s) ? s : s + 'Z'
}

// Normalise le provider d'un message_thread Channex vers notre vocabulaire ota.
function normOta(provider) {
  switch (provider) {
    case 'BookingCom': return 'booking'
    case 'Airbnb':     return 'airbnb'
    case 'Expedia':    return 'expedia'
    default:           return provider ? String(provider).toLowerCase() : null
  }
}

// Un message Channex tel que le coeur l'enregistre — UNE seule traduction,
// partagee par l'import et par la relecture d'un fil (dette 169). Deux copies
// divergeraient : c'est par le fil et l'identifiant que la reconciliation
// reconnait un message deja ecrit.
function versLeCoeur (m, { userId, propId, bookingId, filId, ota }) {
  const ma = (m && m.attributes) || {}
  const isGuest = ma.sender === 'guest'
  return {
    userId,
    provider:      'channex',
    propertyId:    propId,
    bookingId,
    direction:     isGuest ? 'inbound' : 'outbound',
    sender:        isGuest ? 'guest' : 'host',
    body:          ma.message || '',
    providerMsgId: (m && m.id) || null,
    // Dette 129 : le fil du message, avec ou sans reservation. C'est la cle
    // d'une DEMANDE (fil sans reservation).
    threadId:      filId ? String(filId) : null,
    ota,
    // ⚠ CHANNEX REND UN INSTANT SANS FUSEAU (« 2026-07-22T15:50:10.405 »).
    // Transmis tel quel, il est lu en heure LOCALE par `new Date()` chez tout
    // consommateur — 83 messages de Colomiers ont ete dupliques pour cette
    // seule raison le 14 septembre 2026. On le rend explicite ICI, au point
    // d'entree du provider, pour qu'aucun consommateur n'ait a deviner. La base,
    // elle, l'interpretait deja correctement en UTC : le defaut ne se voyait
    // donc QUE dans les comparaisons en memoire.
    sentAt:        ma.inserted_at ? enUTC(ma.inserted_at) : null,
    kind:          'message',
    // Les photos du message (spec-messages-photos.md §4.1) : les adresses que
    // Channex rend dans `attachments`. Le writer ne garde que les pieces
    // Channex d'apres la mise en service. Pose seulement quand il y en a : un
    // message sans piece se traduit exactement comme avant.
    ...(Array.isArray(ma.attachments) && ma.attachments.length ? { pieces: ma.attachments } : {})
  }
}

// Import de l'historique des messages d'un bien (equivalent "Pull" pour les messages).
// Flux : GET /message_threads?filter[property_id] (pagine) -> pour chaque thread,
// GET /message_threads/:id/messages (pagine) -> recordMessage (idempotent via
// provider_msg_id = id du message Channex). Re-executable sans doublon.
// Prerequis : app messages installee (sinon 403 -> error 'messages_app_absent').
// ctx.userId = proprietaire HoteSmart (requis) ; ctx.propertyId = provider_property_id.
// ctx.debug=true -> capture les reponses brutes du 1er thread-list et du 1er
// thread-messages (validation filtre property_id + egalite thread.booking.id).
async function importMessages(ctx) {
  const propId = ctx.propertyId || ctx.providerPropertyId
  const userId = ctx.userId
  if (!userId || !propId) {
    console.error('[channel] importMessages params manquants', { userId, propId })
    return { imported: 0, skipped: 0, error: 'missing_params' }
  }

  const debug = ctx.debug ? { threads_raw: null, first_thread_messages_raw: null } : null
  const LIMIT = 100
  let imported = 0
  let skipped = 0
  let threadPage = 1

  // ⚠ IMPORT INCREMENTAL : `depuis` ecarte les fils qui n'ont pas bouge.
  // Un import complet des quatre biens coute 49 appels et 3,9 s — inacceptable
  // toutes les cinq minutes sur un cycle deja a 40-56 s pour un plafond de 60.
  // Les fils Channex portent un `updated_at` : lister coute UN appel par bien,
  // et on ne va chercher les messages que des fils qui ont bouge. En regime
  // courant c'est zero a deux fils, soit ~300 ms pour tout le parc.
  const depuis = ctx.depuis ? new Date(enUTC(ctx.depuis)).getTime() : null
  // ⚠ BUDGET MUR : une echeance absolue, pas un compteur d'appels. Le cycle a
  // un plafond dur de 60 s et l'import passe APRES les codes d'acces : s'il
  // deborde, ce sont les etapes SUIVANTES qui sautent. Il s'arrete de lui-meme.
  const echeance = ctx.echeance || null
  const depasse = () => echeance != null && Date.now() > echeance
  let filsVus = 0
  let filsLus = 0
  let filsIgnores = 0
  let interrompu = null
  let plusRecent = null
  let annonceFaite = false
  // ⚠ REPRISE A L'INTERIEUR D'UN FIL — LE DEFAUT QUI BLOQUAIT LA PRODUCTION.
  // Le marqueur ne bougeait QUE si la passe allait au bout, et le budget est de
  // 2,5 s. Un bien a UN SEUL fil de 56 messages (La bulle, mesure le
  // 15 septembre 2026) : ~3 aller-retours Supabase par message, donc plus de
  // 2,5 s, donc passe tronquee, donc marqueur immobile, donc RE-IMPORT COMPLET
  // au cycle suivant. 125 abstentions d'affilee sur quatre biens, et l'annonce
  // d'ecriture de masse repartait a chaque cycle avec le meme compte. Le fil
  // n'entrait jamais en base, et le seul signal qui le disait — l'incident
  // « import suspendu » — ne partait qu'UNE fois, 125 cycles plus tot.
  //
  // ⚠ REPRENDRE EST SUR ICI, ET LA RAISON COMPTE : on reprend le MEME fil a la
  // MEME page. Les pages d'un fil sont ordonnees et stables ; ce qui arrive
  // apres coup fait bouger `updated_at` du fil, qui repassera par le marqueur
  // d'anteriorite. On ne saute donc rien — on ne recommence simplement pas.
  // ⚠ L'ORDRE DES PAGES EST UNE HYPOTHESE, PAS UNE MESURE — ET CE FICHIER
  // MESURE L'INVERSE A COTE. `getReservations` note que Channex « plafonne ou
  // ignore `pagination[limit]` ». Si les messages sortent du plus RECENT au plus
  // ancien, les messages arrives entre deux cycles se placent en TETE : ils
  // passent sous l'offset de reprise, ne sont jamais lus, et le fil est declare
  // complet — la perte definitive que le marqueur existe pour empecher.
  //
  // ⚠ ON NE POSTULE DONC PAS, ON VERIFIE (REVIEW.md regle 13). Le point de
  // reprise retient le `message_count` du fil au moment de la coupure — une
  // valeur que le listing porte deja, sans aucun appel supplementaire. Si le
  // compte a bouge, le fil a change : on repart de sa page 1. Le pire cas
  // redevient « on recommence », jamais « on perd ».
  const reprise = ctx.reprise && ctx.reprise.fil ? ctx.reprise : null
  let repriseUtilisee = false
  let repriseSuivante = null

  while (true) {
    const tr = await channelCall('GET', `/message_threads?filter[property_id]=${propId}&pagination[page]=${threadPage}&pagination[limit]=${LIMIT}`)
    if (debug && threadPage === 1) debug.threads_raw = tr.json
    if (!tr.ok) {
      const code = tr.json?.errors?.code || ('HTTP ' + tr.status)
      if (tr.status === 403) return { imported, skipped, error: 'messages_app_absent', _debug: debug }
      console.error('[channel] importMessages threads echec', tr.status, code)
      return { imported, skipped, error: code, _debug: debug }
    }
    const threads = Array.isArray(tr.json?.data) ? tr.json.data : []
    if (threads.length === 0) break

    for (const th of threads) {
      const attr = th.attributes || {}
      const bookingId = th.relationships?.booking?.data?.id || null
      const ota = normOta(attr.provider)
      filsVus++

      const bouge = attr.updated_at ? new Date(enUTC(attr.updated_at)).getTime() : null

      // ⚠ LE BUDGET SE CONSULTE AVANT LE `continue`, PAS APRES — BLOQUANT 2.
      // Il etait teste apres le saut des fils inchanges : une page entiere de
      // fils ignores ne le consultait donc JAMAIS, et `if (interrompu) break`
      // ne pouvait pas etre vrai. Mesure de la review : 40 pages de fils, 41
      // appels, aucune interruption — soit ~3,3 s pour un seul bien, x4 biens,
      // bien au-dela du budget du parc, sans abstention ni incident.
      if (depasse()) { interrompu = 'budget'; break }

      if (depuis != null && bouge != null && bouge <= depuis) {
        filsIgnores++
        // ⚠ UN FIL IGNORE EST UN FIL VU EN ENTIER : son instant peut faire
        // avancer le marqueur. C'est meme indispensable, sinon le marqueur
        // resterait bloque au premier fil inchange et l'import relirait
        // indefiniment la meme fenetre.
        if (bouge != null && (plusRecent == null || bouge > plusRecent)) plusRecent = bouge
        continue
      }
      filsLus++

      // ⚠ L'ANNONCE TOMBE AVANT LA PREMIERE ECRITURE, JAMAIS APRES.
      // Regle de Thierry, 14 septembre 2026 : une ecriture de masse deliberee
      // s'annonce, sinon sa seule facon de distinguer notre geste d'une boucle
      // d'ecriture est de nous le demander. Ce jour-la, 173 lignes creees en une
      // heure ont declenche l'alerte « croissance anormale » dix minutes apres
      // qu'on lui ait dit que tout allait bien.
      // L'estimation vient de `message_count`, que Channex porte sur le fil :
      // elle est disponible SANS aucun appel supplementaire, et avant d'ecrire.
      // ⚠ UNE REPRISE NE SE RE-ANNONCE PAS. Le preavis d'ecriture de masse
      // prepare l'alerte de croissance ; le lot est le MEME, et le re-annoncer a
      // chaque cycle est precisement ce qui a noye le signal pendant 125 cycles.
      // On annonce quand on COMMENCE, pas quand on continue.
      if (!annonceFaite && !reprise && typeof ctx.avantEcriture === 'function') {
        annonceFaite = true
        const estimation = threads
          .filter(t => {
            const b = t.attributes?.updated_at ? new Date(enUTC(t.attributes.updated_at)).getTime() : null
            return depuis == null || b == null || b > depuis
          })
          .reduce((n, t) => n + (Number(t.attributes?.message_count) || 0), 0)
        try { await ctx.avantEcriture({ fils: filsVus, messages: estimation }) }
        catch (e) { console.error('[channel] annonce prealable echouee, import poursuivi :', e.message) }
      }

      // DETTE 129 — LE FIL ENTRE AU COEUR (fils_provider, writer unique
      // ⚠ APRES l'annonce d'ecriture de masse, jamais avant (review 1 du lot).
      // lib/demandes/fils.js). Il porte ce que ses messages ne portent pas : le
      // NOM d'une demande, la reservation rattachee, l'etat ferme. Fail-safe :
      // un echec coute un nom a l'ecran, jamais l'import.
      // ⚠ PAS POUR UN FIL D'UN AUTRE BIEN. La cle du partenaire est globale :
      // un fil qui ne designe pas CE bien (ou ne designe rien) n'est pas ecrit
      // sous ce compte — meme regle que `listerFils` (reviews 1 et 2, S1).
      const bienDuFil = th.relationships?.property?.data?.id
      if (bienDuFil != null && String(bienDuFil) === String(propId)) {
        await enregistrerFil({
          userId, provider: 'channex', propertyId: propId,
          fil: {
            id: String(th.id),
            titre: attr.title == null ? null : String(attr.title),
            booking: bookingId,
            ota,
            ferme: attr.is_closed === true,
            derniere: dernierMouvement(attr),
          },
        })
      }

      // ⚠ ET DANS LA PAGINATION DES MESSAGES — BLOQUANT 1, LE PLUS GRAVE.
      // `depasse()` n'etait consulte qu'ENTRE deux fils : une fois entre dans un
      // fil, la boucle etait sans garde. Mesure de la review : echeance a +30 ms
      // sur un fil de 6000 messages -> 362 ms, 62 appels, et la passe se
      // declarait COMPLETE. Avec le vrai Supabase (~3 aller-retours par message)
      // c'est plusieurs MINUTES. Le cycle est deja a 40-56 s pour un plafond de
      // 60 : ce qui saute, c'est tout ce qui SUIT — file ARI, poll du feed,
      // sondes d'alerting, et le heartbeat `cron_logs`. La panne du 10 septembre
      // par le timeout au lieu de l'exception, avec la surveillance aveugle en
      // prime.
      let filComplet = true
      // ⚠ ON NE REPREND QUE LE FIL QU'ON AVAIT QUITTE, et une seule fois.
      // Appliquer l'offset a un autre fil sauterait ses premieres pages — la
      // perte definitive que le marqueur existe pour empecher.
      let msgPage = 1
      const compteFil = Number(attr.message_count)
      if (reprise && !repriseUtilisee && String(th.id) === String(reprise.fil)) {
        repriseUtilisee = true
        const compteConnu = Number(reprise.count)
        const filInchange = Number.isFinite(compteConnu) && Number.isFinite(compteFil)
          ? compteConnu === compteFil
          : false                      // compte inconnu : on ne prend aucun risque
        if (filInchange) msgPage = Math.max(1, Number(reprise.page) || 1)
        else console.warn('[channel] reprise ecartee, le fil a bouge :', th.id,
                          compteConnu, '->', compteFil)
      }
      const premierePage = msgPage
      while (true) {
        if (depasse()) {
          interrompu = 'budget'; filComplet = false
          // ⚠ ON NOTE OU ON S'ARRETE. Sans ca, le cycle suivant recommence ce
          // fil depuis sa page 1 : sur un fil plus long que le budget, on ne
          // depasse JAMAIS la premiere page, et l'import ne finit jamais.
          repriseSuivante = { fil: String(th.id), page: msgPage,
                              count: Number.isFinite(compteFil) ? compteFil : null }
          break
        }
        const mr = await channelCall('GET', `/message_threads/${th.id}/messages?pagination[page]=${msgPage}&pagination[limit]=${LIMIT}`)
        if (debug && debug.first_thread_messages_raw === null) debug.first_thread_messages_raw = mr.json
        if (!mr.ok) {
          // 422 = OTA sans support messages, 403 = app absente : on saute ce thread.
          console.error('[channel] importMessages messages echec', th.id, mr.status)
          // ⚠ ET LE FIL EST INCOMPLET — RELEVE EN REVIEW. Un 500 sur la page 2
          // laissait le fil compte comme lu, son instant dans le marqueur, et la
          // passe declaree complete : les 100 messages suivants — dont la reponse
          // de l'hote — n'entraient JAMAIS dans le coeur et n'auraient PLUS
          // JAMAIS ete relus. Seule trace : un `console.error`. C'est exactement
          // la perte definitive que le marqueur est cense empecher.
          filComplet = false
          // ⚠ MEME FAMILLE QUE LE BUDGET : sans point de reprise, ce fil sera
          // relu depuis sa page 1 au cycle suivant, et un 500 recurrent sur la
          // page 2 l'y bloquerait indefiniment.
          repriseSuivante = { fil: String(th.id), page: msgPage,
                              count: Number.isFinite(compteFil) ? compteFil : null }
          break
        }
        const msgs = Array.isArray(mr.json?.data) ? mr.json.data : []
        if (msgs.length === 0) {
          // ⚠ UNE PAGE VIDE A L'ENTREE D'UNE REPRISE N'EST PAS UNE PREUVE DE
          // COMPLETUDE. Elle veut dire que l'offset designe au-dela de la fin —
          // parce que le fil a change de taille, ou parce que la limite de
          // pagination n'est plus la meme. Sortir avec `filComplet` ferait
          // entrer l'instant de ce fil dans le marqueur alors que RIEN n'a ete
          // lu : le fil serait saute pour toujours.
          if (msgPage > premierePage) break
          filComplet = false
          repriseSuivante = null       // on repartira de la page 1
          break
        }

        for (const m of msgs) {
          // ⚠ LE BUDGET SE CONSULTE ICI AUSSI — MESURE EN REEL LE 16 SEPTEMBRE
          // 2026. Il n'etait teste qu'entre deux PAGES : une page de 100
          // messages, c'est ~300 aller-retours Supabase sans un seul controle.
          // Le cron dedie est mort en `FUNCTION_INVOCATION_TIMEOUT` a 60 s, donc
          // sans rendre son bilan ET sans ecrire l'etat du bien en cours : la
          // passe ne laissait aucune trace, et le cycle suivant recommencait.
          // Une garde entre les pages ne borne rien quand le travail est DANS la
          // page.
          // ⚠ ON REPREND A LA MEME PAGE, pas a la suivante : les messages deja
          // ecrits sont absorbes par la deduplication de `recordMessage`, et le
          // cout du rejeu est borne a UNE page. Une reprise au message pres
          // demanderait un curseur que l'API ne donne pas.
          if (depasse()) {
            interrompu = 'budget'; filComplet = false
            repriseSuivante = { fil: String(th.id), page: msgPage,
                                count: Number.isFinite(compteFil) ? compteFil : null }
            break
          }
          const res = await recordMessage(versLeCoeur(m, { userId, propId, bookingId, filId: th.id, ota }))
          if (res && res.skipped) skipped++
          else if (res && res.ok) imported++
        }

        // ⚠ Sorti du lot par le budget : on ne passe pas a la page suivante.
        if (interrompu) break
        const meta = mr.json?.meta || {}
        const limit = meta.limit || msgs.length
        if (msgs.length < limit) break
        msgPage++
      }

      // Le marqueur ne retient que ce qui a ete vu EN ENTIER.
      if (filComplet && bouge != null && (plusRecent == null || bouge > plusRecent)) {
        plusRecent = bouge
      }
      if (!filComplet && !interrompu) interrompu = 'fil_incomplet'
      if (interrompu) break
    }

    if (interrompu) break

    const meta = tr.json?.meta || {}
    const limit = meta.limit || threads.length
    if (threads.length < limit) break
    threadPage++
  }

  // ⚠ LE MARQUEUR N'AVANCE QUE SI LA PASSE EST ALLEE AU BOUT. Interrompue par
  // le budget, elle a pu sauter des fils qui avaient bouge : avancer quand meme
  // les perdrait DEFINITIVEMENT — on ne les relirait jamais. Une passe tronquee
  // ne coute qu'un cycle de retard ; un marqueur avance a tort coute un fil.
  // ⚠ UNE REPRISE NE REGRESSE PAS. Sur un bien a plusieurs fils, le cycle
  // suivant relit les fils deja finis — le marqueur d'anteriorite n'a pas
  // bouge — et peut mourir DEDANS : le nouveau point de reprise designerait
  // alors un fil ANTERIEUR a celui qu'on avait atteint, et on n'arriverait
  // jamais au bout. On garde le point le plus AVANCE des deux.
  if (repriseSuivante && reprise && String(repriseSuivante.fil) !== String(reprise.fil) &&
      !repriseUtilisee) {
    repriseSuivante = reprise
  }

  return {
    imported, skipped, interrompu,
    fils: { vus: filsVus, lus: filsLus, ignores: filsIgnores },
    jusqua: interrompu ? null : (plusRecent != null ? new Date(plusRecent).toISOString() : null),
    // ⚠ OU REPRENDRE AU PROCHAIN CYCLE. `null` quand la passe est allee au bout :
    // le point de reprise doit alors etre EFFACE, sinon on rejouerait a jamais
    // un fil deja importe.
    reprise: repriseSuivante,
    _debug: debug
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ÉCRITURE CRS — reservation directe (spec-reservation-manuelle.md §3)
// ═══════════════════════════════════════════════════════════════════════════
//
// Primitive d'ecriture partagee par la saisie manuelle (phase 2) et le futur
// moteur de reservation direct (phase 3). Aucun module metier n'appelle Channex
// en direct : tout passe par ici.
//
// TOUT CE BLOC EST MESURE, pas suppose — protocole CRS du 6 septembre 2026 sur le
// staging « test 2 ». Les six comportements verifies :
//   1. creation      -> la dispo se ferme sur les nuits occupees (bornes libres)
//   2. modification  -> anciennes nuits rouvertes, nouvelles fermees
//   3. annulation    -> dispo restauree ; la REPONSE ne porte ni dates ni rooms,
//                       mais la revision du feed les porte
//   4. feed          -> new / modified / cancelled, comme une revision OTA normale
//   5. surreservation-> ACCEPTEE (HTTP 200, stock a -1) : aucune defense provider
//   6. meta custom   -> rendu intact dans le feed (cles triees), absent de la reponse

// `ota_name` d'une reservation directe. Mesure : « Offline » est accepte et
// Channex genere un unique_id prefixe `OFL-` (distinct de `BDC-`/`ABB-`), donc il
// la traite comme un canal a part entiere. « Direct », « Website », « Manual »,
// « Booking CRS » et « Channex » sont TOUS refuses en `unknown provider` — d'ou
// la tentation d'emprunter le nom d'un OTA reel, qui polluerait les statistiques
// par canal. Ne pas y revenir.
const OTA_DIRECT = 'Offline'

// ⚠ PAYLOAD TOUJOURS COMPLET, MEME POUR ANNULER.
// Mesure : un PUT d'annulation dont `rooms[].days` est partiel est rejete en 422
// (« departure_date is not equal to maximum date + 1 day in rooms.days »).
// Channex revalide l'integralite du payload a chaque ecriture ; il n'existe pas
// de mise a jour partielle. Cette fonction est donc la seule forme autorisee.
//
// `days` : le prix NUIT PAR NUIT, de l'arrivee au dernier soir. La nuit de depart
// n'en fait pas partie — c'est ce qui laisse la borne libre pour l'arrivee
// suivante (verifie au point 1 : sejour 12->15, seules les nuits 12, 13 et 14
// passent a 0).
// ⚠ LES CHAMPS OBLIGATOIRES SONT REFUSES ICI, PAS AU CRS.
// `JSON.stringify` SUPPRIME les cles `undefined` : un champ oublie disparaissait
// du payload et revenait en 422 opaque — ou pire, passait. Et `String(undefined)`
// envoie la chaine « undefined » dans un champ de montant. Cette fonction est
// l'unique primitive d'ecriture du produit : ce qui manque doit se voir ici.
//
// `currency` est EXIGE, jamais devine : un bien en GBP dont l'appelant oublie la
// devise creerait une reservation au meme montant numerique en EUR, sans signal.
//
// `otaReservationCode` est EXIGE parce qu'il est notre seule cle de
// deduplication cote Channex — sans lui, impossible de savoir si un POST parti
// deux fois a cree deux reservations.
const CHAMPS_REQUIS = ['roomTypeId', 'ratePlanId', 'arrival', 'departure', 'amount', 'currency', 'otaReservationCode']

function montant (valeur, champ) {
  const n = Number(valeur)
  if (!Number.isFinite(n) || n < 0) throw new Error(`[channel] ${champ} invalide : ${JSON.stringify(valeur)}`)
  // Deux decimales : un total flottant donnerait « 0.30000000000000004 ».
  return n.toFixed(2)
}

function payloadCRS (propertyId, resa, statut) {
  if (!propertyId) throw new Error('[channel] payloadCRS : propertyId manquant')
  const r = resa || {}
  const manquants = CHAMPS_REQUIS.filter(c => r[c] === undefined || r[c] === null || r[c] === '')
  if (manquants.length) throw new Error(`[channel] payloadCRS : champ(s) manquant(s) — ${manquants.join(', ')}`)
  if (!r.days || !Object.keys(r.days).length) throw new Error('[channel] payloadCRS : `days` vide (prix nuit par nuit obligatoire)')

  const {
    roomTypeId, ratePlanId, arrival, departure,
    days, amount, currency,
    customer = {}, occupancy = {}, meta, otaReservationCode, arrivalHour
  } = r

  const jours = {}
  for (const [d, v] of Object.entries(days)) jours[d] = montant(v, `days[${d}]`)

  const booking = {
    property_id:          propertyId,
    ota_name:             OTA_DIRECT,
    ota_reservation_code: otaReservationCode,
    arrival_date:         arrival,
    departure_date:       departure,
    currency,
    customer: {
      name:     customer.name || '',
      surname:  customer.surname || '',
      mail:     customer.mail || null,
      phone:    customer.phone || null,
      country:  customer.country || null,
      language: customer.language || 'fr'
    },
    occupancy: {
      adults:   occupancy.adults ?? 1,
      children: occupancy.children ?? 0,
      infants:  occupancy.infants ?? 0
    },
    amount: montant(amount, 'amount'),
    rooms: [{
      room_type_id: roomTypeId,
      rate_plan_id: ratePlanId,
      days: jours,
      occupancy: {
        adults:   occupancy.adults ?? 1,
        children: occupancy.children ?? 0,
        infants:  occupancy.infants ?? 0
      },
      amount: montant(amount, 'amount')
    }]
  }
  // `meta` porte la SOUS-origine (saisie hote vs moteur direct), jamais l'origine :
  // celle-ci est deja dans ota_name. Omis s'il est vide, pour ne pas ecrire `{}`.
  if (meta && Object.keys(meta).length) booking.meta = meta
  if (arrivalHour) booking.arrival_hour = arrivalHour
  if (statut) booking.status = statut
  return { booking }
}

// Forme de retour unique des trois fonctions : { ok, id, status, erreurs, json }.
// ⚠ AUCUNE ERREUR N'EST AVALEE (lecon des reviews du chantier historique) : un
// echec est LOGGE et remonte avec son detail, jamais transforme en succes vide.
// Le cœur n'est PAS ecrit ici : la reservation y entrera par le feed/webhook
// standard. La reponse ne sert qu'a obtenir l'id et a detecter un echec — elle
// n'est pas une source fiable (a l'annulation elle ne porte ni dates ni rooms).
function resultat (op, r) {
  if (!r.ok) {
    const details = r.json?.errors ? JSON.stringify(r.json.errors) : String(r.status)
    console.error(`[channel] ${op} echec ${r.status} : ${details.slice(0, 300)}`)
    return { ok: false, status: r.status, erreurs: r.json?.errors || null, json: r.json }
  }
  return { ok: true, status: r.status, id: r.json?.data?.id || null, json: r.json }
}

// ⚠ POST NON REJOUE (cf. METHODES_REJOUABLES) : une panne reseau rend un echec,
// jamais un doublon. L'appelant qui veut reessayer doit d'abord verifier, via
// `ota_reservation_code`, qu'aucune reservation n'a ete creee entre-temps.
async function createBooking (propertyId, resa) {
  return resultat('createBooking', await channelCall('POST', '/bookings', payloadCRS(propertyId, resa)))
}

async function updateBooking (bookingId, propertyId, resa) {
  return resultat('updateBooking', await channelCall('PUT', `/bookings/${bookingId}`, payloadCRS(propertyId, resa)))
}

// L'annulation est un PUT porteur de `status: cancelled` et du payload COMPLET :
// `DELETE /bookings/:id` et `PUT /bookings/:id/cancel` n'existent pas (404 mesure).
async function cancelBooking (bookingId, propertyId, resa) {
  return resultat('cancelBooking', await channelCall('PUT', `/bookings/${bookingId}`, payloadCRS(propertyId, resa, 'cancelled')))
}

// L'app `booking_crs` doit etre installee sur le bien, sinon POST /bookings rend
// 403 (mesure). A appeler au provisioning d'un bien Channex, comme l'app messages.
async function installerCRS (propertyId) {
  return resultat('installerCRS', await channelCall('POST', '/applications/install', {
    application_installation: { property_id: propertyId, application_code: 'booking_crs' }
  }))
}

// ─── La fiche du bien, brute (etape 1B) ──────────────────────────────────────
// Ce que Channex sait du bien, tel qu'il le sert. On rapatrie la propriete, ses
// room_types et ses rate_plans : les trois portent la commercialisation, et un
// bien sans ses plans tarifaires n'est pas une fiche, c'est un nom.
//
// ⚠ AUCUN ELAGAGE. C'est le principe du rapatriement : ce qu'on ne sait pas
// encore lire aujourd'hui doit rester lisible demain.
async function getPropertyRaw (ctx) {
  const { propertyId } = ctx
  const p = await channelCall('GET', `/properties/${propertyId}`)
  if (!p.ok) {
    console.error('[channel] getPropertyRaw echec', p.status, p.json)
    return null
  }
  const bien = p.json?.data
  if (!bien) return null

  const out = { id: bien.id, type: bien.type, ...(bien.attributes || {}) }

  // ⚠ UNE FICHE PARTIELLE NE DEVIENT JAMAIS LA VERITE DU COEUR.
  // Constat de review : rendre `out` ampute quand un sous-appel echoue faisait
  // ECRASER en base une fiche complete par une fiche sans ses plans tarifaires
  // — brut perdu, `updated_at` qui ment, `raw_hash` qui oscille d'un passage a
  // l'autre. Un rapatriement incomplet doit ressembler a un echec, pas a une
  // fiche. On rend `null` : le writer ne verra rien a ecrire.
  const rt = await listeComplete(`/room_types?filter[property_id]=${propertyId}`)
  if (!rt) { console.error('[channel] getPropertyRaw : room_types indisponibles, fiche abandonnee'); return null }
  out.room_types = rt

  const rp = await listeComplete(`/rate_plans?filter[property_id]=${propertyId}`)
  if (!rp) { console.error('[channel] getPropertyRaw : rate_plans indisponibles, fiche abandonnee'); return null }
  out.rate_plans = rp

  return out
}

// ⚠ CHANNEX PLAFONNE A 10 PAR DEFAUT, ET NE LE DIT PAS.
// C'est ecrit deux fois dans ce fichier (getReservations) et ca a deja coute
// une troncature silencieuse en production. Un bien qui depasse 10 rate_plans
// — un plan de base plus les derives par canal, c'est vite atteint apres une
// migration OTA — verrait ses plans coupes SANS que rien ne bouge : l'empreinte
// resterait stable, le compte de champs plausible, et la fiche fausse pour
// toujours. La troncature stable est pire que la bruyante.
//
// Rend `null` sur echec — jamais une liste partielle qu'on prendrait pour
// complete.
const PAGE_FICHE = 100
const PAGES_MAX_FICHE = 20

async function listeComplete (chemin) {
  const sep = chemin.includes('?') ? '&' : '?'
  const out = []
  for (let page = 1; page <= PAGES_MAX_FICHE; page++) {
    const r = await channelCall('GET', `${chemin}${sep}pagination[page]=${page}&pagination[limit]=${PAGE_FICHE}`)
    if (!r.ok) { console.error('[channel] listeComplete echec', chemin, r.status); return null }
    const lot = Array.isArray(r.json?.data) ? r.json.data : []
    out.push(...lot.map(x => ({ id: x.id, ...(x.attributes || {}) })))

    const total = r.json?.meta?.total
    if (typeof total === 'number' && out.length >= total) return out
    if (!lot.length) return out
    // Page courte sans `total` : rien d'autre a lire de sur.
    if (lot.length < PAGE_FICHE && typeof total !== 'number') return out
  }
  // Plafond atteint : on ne rend PAS une liste qu'on sait peut-etre tronquee.
  console.error('[channel] listeComplete : plafond de pages atteint sur', chemin)
  return null
}

// ─── Evaluation du VOYAGEUR par l'hote (Airbnb) ─────────────────────────────
// Mesure d'etape 0 du 24 septembre 2026 : Channex cree l'objet `review` le jour
// du depart, cache et vide, et c'est SON id qui sert de cle au POST. On ne cree
// donc jamais un avis, on remplit celui qui existe.
//
// ⚠ CE POST N'EST JAMAIS REJOUE AUTOMATIQUEMENT (garde-fou §3 de la spec
// evaluation-voyageur, meme regle que la creation CRS). D'ou les deux
// fonctions : `lireAvis` sert a VERIFIER l'etat chez le provider avant une
// nouvelle tentative decidee a la main. `channelCall` ne rejoue de lui-meme que
// les methodes idempotentes, et POST n'en est pas.

// Lit l'objet review. Sert de preuve avant toute seconde tentative : si
// l'avis est deja parti, on ne le renvoie pas.
async function lireAvis (reviewId) {
  const r = await channelCall('GET', `/reviews/${reviewId}`)
  if (!r.ok) {
    return { ok: false, status: r.status, erreur: r.json?.errors?.title || `HTTP ${r.status}`, brut: r.json }
  }
  const a = r.json?.data?.attributes
  // ⚠ « JE NE SAIS PAS » N'EST PAS « NON ». `Boolean(...)` rendait TOUJOURS un
  // booleen, donc la garde de lib/avis/publication.js (« le provider ne dit pas
  // si l'avis est deja parti ») etait inatteignable sur toute reponse 200. Si
  // Channex renomme le champ, le range ailleurs ou pagine sa reponse, on
  // affirmait « non, ce n'est pas parti » avec aplomb — et un second avis
  // partait chez Airbnb, ou il ne se reprend pas. Constat de review.
  //
  // Trois etats, pas deux : parti, pas parti, et on ne sait pas. Le troisieme
  // rend `undefined`, ce que publication.js refuse explicitement.
  // ⚠ COLLISION DE NOM, SIGNALEE EN REVIEW. `ota_reviews.is_replied` existe
  // deja en base et veut dire l'INVERSE de proche : « l'hote a repondu a l'avis
  // que le VOYAGEUR a laisse ». Ici, « l'hote a publie son evaluation DU
  // voyageur ». Le nom est garde parce que lib/avis/publication.js le lit ainsi
  // et qu'un renommage toucherait deux modules deja revus ; le piege est note
  // pour qui lira les deux.
  //
  // `expire_le` n'a pas encore d'appelant : il servira aux relances du lot 6
  // (spec §10), ou le delai de l'OTA decide quand une evaluation expire.
  // ⚠ L'EVALUATION PARTIE VIT DANS `reply.guest_review` (mesure en production
  // du 2 octobre 2026 : les huit evaluations publiees ce soir-la la portent la,
  // et aucune n'a de champ `guest_review` a la racine). L'ancienne lecture ne
  // trouvait jamais rien et rendait toujours « je ne sais pas ».
  //
  // ⚠ ET SEULE LA PREUVE DIT « PARTIE » ; SON ABSENCE NE DIT PAS « PAS PARTIE »
  // (constat de securite de la revue de 9f76ae2). Juste apres un POST accepte,
  // `reply` peut encore etre vide : lire « non » y autoriserait un second envoi
  // chez Airbnb, ou il ne se reprend pas. Sans `reply.guest_review` : on ne
  // sait pas, et lib/avis/publication.js refuse. L'hote a le bouton « Deja
  // evaluee sur Airbnb » pour sortir d'un echec qu'il sait abouti.
  const partie = Boolean(a && a.reply && typeof a.reply === 'object' && a.reply.guest_review)
  return {
    ok: true,
    status: r.status,
    is_replied: partie ? true : undefined,
    expire_le: (a && a.expired_at) || null,
    json: r.json,
  }
}

// Publie l'evaluation du voyageur. `charge` est construite par
// lib/avis/publication.js — ce module ne juge rien, il transporte.
async function publierAvisVoyageur (reviewId, charge) {
  // ⚠ On rend la forme brute { ok, status, json } : c'est celle que
  // lib/avis/publication.js lit pour composer son motif d'echec. Ne pas la
  // simplifier ici — un echec deviendrait « provider ? {} ».
  const r = await channelCall('POST', `/reviews/${reviewId}/guest_review`, charge)
  return { ok: r.ok, status: r.status, json: r.json }
}

// ─── Les fils de messages d'un bien, en LECTURE SEULE (dette 129) ───────────
//
// Une DEMANDE Airbnb est un fil Channex sans reservation : ses `relationships`
// portent le bien et le canal, pas de `booking`. L'import des messages lit ces
// fils mais n'en garde pas l'identifiant ; ces deux lecteurs servent a MESURER
// ce qui existe (controle de diagnostic, etape 0), puis au rattrapage.
// Aucun des deux n'ecrit quoi que ce soit, ni chez Channex ni dans le coeur.
//
// ⚠ ON S'ARRETE SUR UNE PAGE VIDE, JAMAIS SUR UNE PAGE COURTE : `getReservations`
// mesure que Channex plafonne ou ignore `pagination[limit]`. Et une page qui
// recommence par le meme premier element que la precedente veut dire que le
// parametre de page est ignore : on s'arrete en disant la liste INCOMPLETE,
// au lieu de boucler jusqu'au plafond en comptant cent fois le meme fil.
//
// ⚠ ET UN IDENTIFIANT NE SE COMPTE QU'UNE FOIS (review 1, J4). Channex trie du
// plus recent au plus ancien : un fil ou un message arrive entre deux pages
// decale la liste d'un cran, et la page suivante recommence par le dernier
// element de la precedente — que la garde du « meme premier element » ne voit
// pas, puisque ce n'est pas le premier de la page d'avant.
//
// ⚠ L'ECHEANCE EST UNE HEURE ABSOLUE (`ctx.echeance`, en ms) : `channelCall`
// rejoue les 429 et les 5xx avec des attentes croissantes, et un diagnostic
// qui finit en FUNCTION_INVOCATION_TIMEOUT ne dit plus rien. Depassee, la
// lecture s'arrete et se declare incomplete.
const MAX_PAGES_FILS = 50
const MAX_PAGES_MESSAGES = 20

// Le dernier mouvement CONNU d'un fil : le plus recent des trois instants que
// Channex porte (review 1, J2). `last_message_received_at` seul ne dit pas si
// les messages de l'hote y comptent ; le filtre par date de la mesure n'est
// juste que si cet instant est posterieur a TOUS les messages du fil.
function dernierMouvement (a) {
  const candidats = [a.last_message_received_at, a.updated_at, a.last_message && a.last_message.inserted_at]
    .map(v => enUTC(v))
    .filter(v => v && Number.isFinite(Date.parse(v)))
  if (!candidats.length) return null
  return candidats.reduce((m, v) => Date.parse(v) > Date.parse(m) ? v : m)
}

async function listerFils (ctx) {
  const propId = ctx && (ctx.propertyId || ctx.providerPropertyId)
  if (!propId) return { ok: false, erreur: 'missing_params', fils: [], complet: false, autres_biens: 0, sans_bien: 0 }
  const echeance = (ctx && ctx.echeance) || null
  const fils = []
  const vus = new Set()
  let autresBiens = 0
  let sansBien = 0
  let premierPrecedent = null
  for (let page = 1; page <= MAX_PAGES_FILS; page++) {
    if (echeance != null && Date.now() > echeance) return { ok: true, fils, complet: false, interrompu: true, autres_biens: autresBiens, sans_bien: sansBien }
    const r = await channelCall('GET', `/message_threads?filter[property_id]=${encodeURIComponent(propId)}&pagination[page]=${page}&pagination[limit]=100`)
    if (!r.ok) {
      return { ok: false, erreur: r.status === 403 ? 'messages_app_absent' : (r.json?.errors?.code || ('HTTP ' + r.status)), fils, complet: false, autres_biens: autresBiens, sans_bien: sansBien }
    }
    const data = Array.isArray(r.json?.data) ? r.json.data : []
    if (data.length === 0) return { ok: true, fils, complet: true, autres_biens: autresBiens, sans_bien: sansBien }
    const premier = String(data[0]?.id || '')
    if (premierPrecedent !== null && premier === premierPrecedent) return { ok: true, fils, complet: false, autres_biens: autresBiens, sans_bien: sansBien }
    premierPrecedent = premier
    for (const th of data) {
      if (!th || !th.id || vus.has(String(th.id))) continue
      vus.add(String(th.id))
      // ⚠ LA CLE CHANNEX EST GLOBALE — MARQUE BLANCHE (review 1, S1). Le filtre
      // `filter[property_id]` n'est pas documente : s'il etait ignore un jour,
      // la liste porterait les fils et les noms de voyageurs de TOUS les
      // clients. Un fil qui designe un autre bien est donc ecarte ici, et
      // compte : un nombre non nul dit que le filtre ne tient plus.
      // ⚠ ET UN FIL QUI NE DIT PAS SON BIEN EST ECARTE AUSSI (review 2, S1) :
      // le garder « faute de preuve contraire » laissait sortir, filtre ignore,
      // les fils d'autres clients sans relation `property` — compteur a zero.
      // On refuse par defaut, et on le compte a part : un `sans_bien` non nul
      // dit que le partenaire a change la forme de ses fils, pas qu'il fuit.
      const bienDuFil = th.relationships?.property?.data?.id
      if (bienDuFil == null || String(bienDuFil) === '') { sansBien++; continue }
      if (String(bienDuFil) !== String(propId)) { autresBiens++; continue }
      const a = th.attributes || {}
      fils.push({
        id: String(th.id),
        ota: normOta(a.provider),
        titre: a.title == null ? null : String(a.title),
        booking: th.relationships?.booking?.data?.id || null,
        ferme: a.is_closed === true,
        nbMessages: Number.isFinite(Number(a.message_count)) ? Number(a.message_count) : null,
        derniere: dernierMouvement(a),
      })
    }
  }
  return { ok: true, fils, complet: false, autres_biens: autresBiens, sans_bien: sansBien }
}

// Les identifiants Channex des messages d'UN fil — rien d'autre : ni texte, ni
// expediteur. C'est la cle de l'import (`provider_msg_id`), donc ce qui permet
// de dire quelles lignes du coeur appartiennent a ce fil.
async function idsDesMessagesDuFil (filId, { echeance = null } = {}) {
  if (!filId) return { ok: false, erreur: 'missing_params', ids: [], complet: false }
  const ids = []
  const vus = new Set()
  let premierPrecedent = null
  for (let page = 1; page <= MAX_PAGES_MESSAGES; page++) {
    if (echeance != null && Date.now() > echeance) return { ok: true, ids, complet: false, interrompu: true }
    const r = await channelCall('GET', `/message_threads/${encodeURIComponent(filId)}/messages?pagination[page]=${page}&pagination[limit]=100`)
    if (!r.ok) return { ok: false, erreur: r.json?.errors?.code || ('HTTP ' + r.status), ids, complet: false }
    const data = Array.isArray(r.json?.data) ? r.json.data : []
    if (data.length === 0) return { ok: true, ids, complet: true }
    const premier = String(data[0]?.id || '')
    if (premierPrecedent !== null && premier === premierPrecedent) return { ok: true, ids, complet: false }
    premierPrecedent = premier
    for (const m of data) {
      if (!m || !m.id || vus.has(String(m.id))) continue
      vus.add(String(m.id))
      ids.push(String(m.id))
    }
  }
  return { ok: true, ids, complet: false }
}

// ─── Dette 169 : relire UN fil chez le partenaire avant de classer ─────────
// Spec docs/specs/spec-info-manquante-reponse-hote.md §2 B. Vécu le 23 novembre
// 2026 sur La bulle : l'hôte répond depuis l'appli à 16:57, l'import (toutes les
// 10 minutes) ne l'apporte qu'après le passage du cron de 17:00 — qui classe un
// fil où manque la réponse de l'hôte. Avant d'appeler le modèle, le cron relit
// donc le fil ici et l'écrit au cœur par le MÊME writer que l'import
// (`recordMessage`, traduction `versLeCoeur`).
//
// - Paginé comme `idsDesMessagesDuFil` : arrêt sur page vide, sur page répétée
//   (pagination ignorée), et au plafond de pages — alors `complet: false`.
// - `depuis` : seuls les messages à partir de cet instant sont écrits. Le reste
//   du fil est déjà au cœur ou ne change rien au lot, et chaque écriture coûte
//   des allers-retours à la base.
// - `complet: false` (panne, plafond, échéance) : l'appelant ne classe pas sur
//   un fil peut-être incomplet — la règle des 10 minutes est la sienne.
async function relireFil (ctx, { filId, bookingId = null, ota = null, depuis = null, echeance = null } = {}) {
  const propId = ctx && (ctx.propertyId || ctx.providerPropertyId)
  const userId = ctx && ctx.userId
  if (!userId || !propId || !filId) return { ok: false, erreur: 'missing_params', complet: false, lus: 0, ecrits: 0 }
  const borne = depuis ? Date.parse(enUTC(depuis)) : null
  const vus = new Set()
  let lus = 0
  let ecrits = 0
  let premierPrecedent = null
  for (let page = 1; page <= MAX_PAGES_MESSAGES; page++) {
    const reste = echeance != null ? echeance - Date.now() : null
    if (reste != null && reste <= 0) return { ok: true, complet: false, interrompu: true, lus, ecrits }
    // ⚠ SANS REJEU ET BORNÉ (review 1, constat 1). Avec les rejeux par défaut,
    // un 429 faisait dormir `Retry-After` quatre fois : mesuré, 5 appels et
    // 12 s pour une échéance de 5 s — et un `Retry-After: 30` tuait le cycle au
    // mur de 60 s, AVANT les codes d'accès. Ici, un refus est un échec tout de
    // suite : l'appelant applique sa règle des 10 minutes.
    const r = await channelCall('GET', `/message_threads/${encodeURIComponent(filId)}/messages?pagination[page]=${page}&pagination[limit]=100`,
      undefined, 0, { sansRejeu: true, delaiMaxMs: reste })
    if (!r.ok) {
      return { ok: false, erreur: r.json?.errors?.code || ('HTTP ' + r.status), status: r.status, complet: false, lus, ecrits }
    }
    const data = Array.isArray(r.json?.data) ? r.json.data : []
    if (data.length === 0) return { ok: true, complet: true, lus, ecrits }
    const premier = String(data[0]?.id || '')
    if (premierPrecedent !== null && premier === premierPrecedent) return { ok: true, complet: false, lus, ecrits }
    premierPrecedent = premier
    for (const m of data) {
      if (!m || !m.id || vus.has(String(m.id))) continue
      vus.add(String(m.id))
      lus++
      const t = Date.parse(enUTC(m.attributes?.inserted_at))
      if (borne != null && Number.isFinite(t) && t < borne) continue
      // `ota` : celui de la réservation, que l'appelant connaît, normalisé comme
      // l'import (review 1, constat 8). Absent, `recordMessage` le résout
      // depuis le cœur, une lecture par message.
      const res = await recordMessage(versLeCoeur(m, { userId, propId, bookingId, filId, ota: ota ? normOta(ota) : null }))
      // ⚠ UNE ÉCRITURE REFUSÉE N'EST PAS UNE RELECTURE (review 1, constat 3).
      // `recordMessage` ne lève jamais : il rend `ok: false`. Ignoré, le fil se
      // déclarait complet sans la réponse de l'hôte, et l'IA répondait sous
      // elle — le défaut même de cette dette, sans trace.
      if (!res || res.ok === false) {
        return { ok: false, erreur: 'ecriture_coeur', complet: false, lus, ecrits }
      }
      if (!res.skipped) ecrits++
    }
    // ⚠ UNE PAGE COURTE N'EST PAS UNE FIN (review 1 de la dette 129, T1) : on
    // va jusqu'à la page VIDE, comme `idsDesMessagesDuFil`. Une page de plus,
    // vide, contre un fil déclaré complet sans avoir lu la suite.
  }
  return { ok: true, complet: false, lus, ecrits }
}

module.exports = {
  // Exporte POUR ETRE EPROUVE. Sans ca, aucun test ne pouvait l'appeler : le
  // seul test qui le visait lisait le fichier et asserait huit espaces
  // d'alignement du site d'appel — il rougissait sur un reformatage et restait
  // vert quand on vidait la fonction. Releve en review le 14 septembre 2026.
  enUTC,
  getReservations, getPropertyMessages, sendMessage, sendPhoto, getMessages, updateAvailability,
  getPropertyRaw,
  // Expose pour l'assistant de migration (lib/migration-provisionner.js) : la
  // regle du depot veut que tout code canal passe par lib/channels, donc
  // l'etape ne peut pas reimplementer son propre appel HTTP.
  channelCall,
  refreshToken, importMessages,
  listerFils, idsDesMessagesDuFil, relireFil, versLeCoeur,
  lireAvis, publierAvisVoyageur,
  createBooking, updateBooking, cancelBooking, installerCRS, payloadCRS, OTA_DIRECT
}

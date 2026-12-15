// api/channel-events.js
// 2e webhook SEPARE — events CANAL + AVIS.
//
// Le webhook booking/message reste dans api/channel-webhook.js : code CERTIFIE
// Channex, NON modifie, et la certification PMS est en revue. C'est la raison
// d'etre de ce fichier, et c'est aussi pourquoi les avis atterrissent ici.
//
// ELARGISSEMENT DU PROPOS ASSUME. Ce fichier ne traite plus seulement le canal :
// il route aussi `updated_review` vers ota_reviews. Le choix a ete pese contre un
// 3e webhook dedie, plus propre semantiquement. Deux raisons l'ont emporte : le
// gestionnaire de canaux peut refuser un webhook de plus (ce fichier prevoit deja
// ce refus pour le 2e), et le poll quotidien de lib/cron-channel-reviews.js
// reste la source de verite — ce webhook n'apporte que la fraicheur.
//
// Events traites : new_channel, updated_channel, activate_channel, updated_review.
//
// But : quand l'hote mappe + active un canal dans l'iframe Channex, automatiser
// le post-mapping SANS action manuelle :
//   resolution du bien -> pull bookings -> import messages -> channel_ready=true.
//
// Securite : meme secret partage que channel-webhook.js (header x-channel-webhook-secret).

const { ADRESSE_PUBLIQUE_PAR_DEFAUT } = require('../lib/adresse-publique')
const { createClient } = require('@supabase/supabase-js')
const { getProvider } = require('../lib/channels')
const { proprieteChezLeProvider, estEnMigration } = require('../lib/rate-sync')
const { trouverBienParIdProvider } = require('../lib/bien-du-provider')
// Writer unique de bookings_snapshot (audit E3/E4/E5).
const { saveBookingSnapshots } = require('../lib/bookings-snapshot')
const billing = require('../lib/billing')
// Writer commun avec le poll quotidien : un seul endroit ecrit ota_reviews, et
// un seul connait la contrainte d'idempotence.
const { preparerAvis, upsertAvis } = require('../lib/cron-channel-reviews')
// Naissance des evaluations du voyageur : meme chemin que le poll (decision D2).
const { rattacherObjetsRecus } = require('../lib/avis/naissance')

const { surveillerReponse } = require('../lib/reponse-partenaire')
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

const CHANNEL_API = process.env.CHANNEL_BASE_URL
const CHANNEL_KEY = process.env.CHANNEL_API_KEY
const WEBHOOK_SECRET = process.env.CHANNEL_WEBHOOK_SECRET
const VERCEL_BYPASS = process.env.VERCEL_BYPASS_TOKEN

// Domaines sous lesquels cette application est servie. La cible du webhook est
// construite ICI, a partir de cette liste, et JAMAIS fournie par le client.
//
// ⚠ Pourquoi c'est vital : le corps du webhook envoye au gestionnaire contient
// CHANNEL_WEBHOOK_SECRET et le bypass de protection Vercel. Laisser le client
// choisir l'hote, c'est lui laisser faire livrer ces deux secrets chez lui —
// puis, avec le secret partage, forger des events sur le webhook certifie.
// Valider le seul CHEMIN ne suffit pas : "https://evil.example.com/api/
// channel-events" a un chemin parfaitement valide.
const DOMAINES_APP = ['hotesmart.vercel.app']

// ⚠ D'OÙ L'ACTION PEUT ÊTRE LANCÉE, À NE PAS CONFONDRE AVEC SA CIBLE.
// Depuis le 7 décembre 2026 (spec-domaines-hotesmart-com.md, D1), les pages de
// hotesmart.vercel.app renvoient vers www.hotesmart.com : la page de diagnostic
// et la rotation du secret (docs/specs/rotation-deroule.md, étapes 4 et 5)
// appellent donc cette action depuis www.hotesmart.com — le même déploiement
// de production, avec les mêmes secrets. On l'accepte comme APPELANT.
// La CIBLE, elle, reste DOMAINES_APP[0] : `urlWebhookDeCeFichier` ne rend
// qu'un domaine de DOMAINES_APP, et DOMAINES_APP n'est pas élargi. Staging et
// les previews restent refusés comme avant.
const HOTES_APPELANTS = [...DOMAINES_APP, new URL(ADRESSE_PUBLIQUE_PAR_DEFAUT).hostname]

// Le gestionnaire renvoie le webhook complet, HEADERS COMPRIS — donc
// X-Channel-Webhook-Secret et le bypass Vercel. Les relayer au client les
// exposait dans la reponse HTTP : onglet reseau, historique, copier-coller d'un
// rapport de diagnostic. Masquer a l'affichage n'aurait rien change, le secret
// ayant deja quitte le serveur. On le retire donc de la reponse.
function webhookSansSecrets (w) {
  if (!w || typeof w !== 'object') return w
  const attributs = w.attributes && typeof w.attributes === 'object' ? w.attributes : null
  const nettoyer = (o) => {
    const { headers, request_params, ...reste } = o
    return {
      ...reste,
      headers: headers ? Object.keys(headers) : undefined,          // noms seuls
      request_params: request_params ? Object.keys(request_params) : undefined
    }
  }
  return attributs
    ? { ...w, attributes: nettoyer(attributs) }
    : nettoyer(w)
}

// ⚠ LES ECHECS DU GESTIONNAIRE SORTAIENT TELS QUELS (revue de 6b7f011, 1er
// octobre 2026) : `detail` et les journaux d'erreur recopiaient sa reponse. S'il
// recopie le corps envoye dans son message d'erreur, le secret partage sortait
// dans la reponse HTTP — a l'etape 4 de la rotation, le NOUVEAU. Meme balayage
// par valeur que `channel-webhook.js`, chaines comprises : le secret peut etre
// enchasse dans un message.
function sansSecrets (rep) {
  const secrets = [WEBHOOK_SECRET, VERCEL_BYPASS].filter(v => typeof v === 'string' && v.length >= 8)
  if (!secrets.length) return rep
  const nettoyer = (v) => {
    if (typeof v === 'string') {
      let r = v
      for (const s of secrets) if (r.includes(s)) r = r.split(s).join('***RETIRE***')
      return r
    }
    if (Array.isArray(v)) return v.map(nettoyer)
    if (v && typeof v === 'object') {
      const out = {}
      for (const [k, x] of Object.entries(v)) out[k] = nettoyer(x)
      return out
    }
    return v
  }
  return nettoyer(rep)
}

function urlWebhookDeCeFichier (req) {
  const host = String(req.headers?.host || '').toLowerCase().split(':')[0]
  const domaine = DOMAINES_APP.includes(host) ? host : DOMAINES_APP[0]
  return `https://${domaine}/api/channel-events`
}

// ⚠ LE JETON DE BYPASS SUIT LA CIBLE, JAMAIS L'ENVIRONNEMENT D'EXECUTION.
// Il etait envoye des que `VERCEL_BYPASS_TOKEN` existait. Or la variable existe
// sur le projet de production (constat du 1er octobre 2026), et la cible est
// TOUJOURS un domaine de production, qui n'est pas derriere le mur : chaque
// enregistrement deposait donc chez le gestionnaire un jeton qui ouvre toutes
// les previews, sans aucun usage. Le releve du meme jour montrait `{}` chez lui ;
// l'etape 4 de la rotation l'aurait rempli. Meme regle que `channel-webhook.js`.
function parametresDeRequete (cible) {
  const hote = (() => { try { return new URL(cible).host } catch { return '' } })()
  // Un domaine applicatif n'est pas protege par le mur : aucun parametre.
  if (DOMAINES_APP.includes(hote)) return {}
  // Tout autre hote serait une preview. Inatteignable aujourd'hui —
  // `urlWebhookDeCeFichier` ne rend qu'un domaine de DOMAINES_APP — mais si la
  // liste s'ouvre un jour, le bypass suivra la cible, pas l'appelant.
  return VERCEL_BYPASS ? { 'x-vercel-protection-bypass': VERCEL_BYPASS } : {}
}

// Events canal ecoutes par ce 2e webhook.
// ⚠ Elargir ce masque ne suffit PAS sur un webhook deja enregistre : il faut le
// mettre a jour cote Channex (PUT), ce que fait l'action 'register' ci-dessous.
const CHANNEL_EVENTS = 'new_channel;updated_channel;activate_channel;updated_review'

async function channelCall(method, path, body) {
  const res = await fetch(`${CHANNEL_API}${path}`, {
    method,
    headers: { 'user-api-key': CHANNEL_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = { raw: text } }
  // ⚠ OBSERVATION SEULE (etape 1 du chantier « 200 sans JSON »). Un 2xx
  // dont le corps n'est pas exploitable est NOTE et sonne, et c'est tout :
  // la valeur rendue ci-dessous ne change pas d'un caractere. Les chemins
  // qui en tirent une conclusion destructrice se corrigent ensuite, un par
  // un. docs/kb/reponse-200-sans-json.md.
  await surveillerReponse({ fichier: 'api/channel-events.js', methode: method, chemin: path,
                            statut: res.status, texte: text })
  return { ok: res.ok, status: res.status, json }
}

// Bien HoteSmart derriere un identifiant de propriete Channex.
// Sur les DEUX colonnes : un bien en migration porte ses canaux sur sa propriete
// cible (lib/bien-du-provider.js).
async function ownerOfProperty(providerPropertyId) {
  return trouverBienParIdProvider(supabase, providerPropertyId, {
    colonnes: 'id, user_id, provider, provider_property_id, migration_target_property_id, name'
  })
}

// Snapshot bookings_snapshot : ecriture via le writer unique lib/bookings-snapshot.js.
// Le mapping Channex (fromChannex) est partage avec le webhook et le feed : plus de
// duplication de schema, plus de divergence possible (audit E3/E4).

// Chaine post-mapping, idempotente, pour un bien deja resolu.
async function runPostMapping(owner) {
  // ⚠ DEUX IDENTIFIANTS, DEUX ROLES — et les confondre ici a un cout immediat.
  // `cleDuCoeur` est la cle sous laquelle le coeur range ses lignes ; `idChezLeProvider`
  // est l'endroit ou l'on va chercher les reservations. Pendant une migration, ce
  // sont deux valeurs differentes, et `owner.provider` vaut encore 'beds24' :
  // interroger le provider INSCRIT SUR LE BIEN avec la cle source serait alle tirer
  // les reservations CHEZ BEDS24 pour les ecrire avec `provider: 'channex'`, puis
  // poser `channel_ready` et declencher la facturation. Ce chemin etait
  // inatteignable avant que le bien soit retrouvable par sa propriete cible.
  const cleDuCoeur = owner.provider_property_id
  const idChezLeProvider = proprieteChezLeProvider(owner)

  // ⚠ UN BIEN ENCORE EN MIGRATION NE DECLENCHE PAS LA CHAINE D'ACTIVATION.
  // Depuis qu'il est retrouvable par sa propriete cible, la creation du canal
  // Booking INACTIF (phase 1.1 du plan) atteint ce code : il poserait
  // `channel_ready`, `active_at` — donc le DEBUT DE LA FACTURATION, dont le
  // trial compte au premier `active_at` — et lancerait le rattrapage des messages
  // chez Channex pour un bien dont les fils sont encore chez Beds24. La chaine
  // post-mapping appartient a l'APRES-bascule (re-keying, phase 2.8).
  // ⚠ `out` EST DECLARE AVANT LA PREMIERE SORTIE, ET C'EST LE CORRECTIF.
  // Il etait declare APRES la garde de migration ci-dessous, qui lui ecrivait
  // pourtant `out.reason` : `const` en zone morte temporelle, donc
  // « ReferenceError: Cannot access 'out' before initialization » sur TOUT bien
  // en migration — les deux biens de Bagneres aujourd'hui. L'exception etait
  // rattrapee par le `catch` du handler : HTTP 500, Channex qui retente en
  // boucle, un incident fondateur `webhook_error`, et surtout la boucle du
  // batch ABANDONNEE — les autres biens du meme lot n'etaient pas traites.
  // Trouve en review le 10 septembre 2026, introduit par 7467840.
  const out = { property_id: cleDuCoeur, bookings: 0, messages: null, ready: false }

  if (estEnMigration(owner)) {
    console.log('[channel-events] bien en migration : post-mapping differe jusqu au re-keying', cleDuCoeur)
    out.reason = 'migration_en_cours'
    return out
  }
  // L'evenement vient de Channex : c'est Channex qu'on interroge, quel que soit
  // le provider encore inscrit sur le bien.
  const provider = getProvider('channex')
  if (!idChezLeProvider) {
    console.error('[channel-events] post-mapping impossible : aucune propriete chez le provider')
    return out
  }

  // 1) PULL bookings -> upsert bookings_snapshot (onConflict user_id,booking_id -> idempotent).
  let bookings = []
  try {
    bookings = await provider.getReservations({ propertyId: idChezLeProvider })
  } catch (e) {
    console.error('[channel-events] getReservations echec', e.message)
  }
  if (bookings.length) {
    // Reserve : confirmer les noms d'attributs bookings au 1er passage reel.
    console.log('[channel-events] 1er booking keys:', Object.keys(bookings[0] || {}))
  }
  // Import initial : ecriture par lot (une seule relecture groupee cote writer).
  // initialImport -> les changements sont materialises DEJA traites. getReservations
  // n'a aucune fenetre de date : sans ce drapeau, activer un bien enverrait un
  // message de bienvenue a chaque reservation a venir prise il y a des mois.
  const saved = await saveBookingSnapshots(supabase, {
    userId:     owner.user_id,
    // ⚠ La cle du COEUR, pas celle du provider : tous les lecteurs
    // (calendrier, menage, `nuitsOccupees`) interrogent par `provider_property_id`.
    propertyId: cleDuCoeur,
    provider:   'channex',
    bookings,
    initialImport: true
  })
  // Les lignes deja a jour comptent : a la reactivation d'un bien deja importe,
  // tout est identique et `saved` vaut 0 — annoncer « 0 reservation » ferait
  // croire a un import rate.
  out.bookings = saved.saved + (saved.inchanges || 0)
  if (saved.failed) console.error('[channel-events] upsert booking echec x' + saved.failed)

  // 2) IMPORT messages (dedup interne provider_msg_id -> idempotent).
  if (typeof provider.importMessages === 'function') {
    try {
      const r = await provider.importMessages({
        userId: owner.user_id,
        // `propertyId` sert de cle d'ecriture cote coeur ; `providerPropertyId`
        // designe l'endroit ou lire chez le provider. Pendant une migration, ce
        // ne sont pas les memes.
        propertyId: cleDuCoeur,
        providerPropertyId: idChezLeProvider
      })
      out.messages = r && typeof r === 'object' ? { imported: r.imported, skipped: r.skipped, error: r.error } : r
    } catch (e) {
      console.error('[channel-events] importMessages echec', e.message)
    }
  }

  // 3) Marque le bien pret + horodate l'activation et REARME le rattrapage messages.
  // channel_ready_at = fenetre de rattrapage cron (les threads OTA arrivent en differe).
  // messages_backfilled=false a CHAQUE activation : rejoue l'import pour cette activation
  // (idempotent via provider_msg_id). Non bloquant si les colonnes manquent encore.
  const { error: readyErr } = await supabase
    .from('properties')
    .update({ channel_ready: true, channel_ready_at: new Date().toISOString(), messages_backfilled: false })
    .eq('id', owner.id)
  if (readyErr) console.error('[channel-events] channel_ready update echec', readyErr.message)
  else out.ready = true

  // active_at = 1re activation reussie du bien (base de la facturation). First-write-wins :
  // le filtre .is('active_at', null) garantit qu'on ne reecrit JAMAIS une valeur existante,
  // meme si le bien est reactive plus tard (contrairement a channel_ready_at, reecrit a chaque fois).
  // Non bloquant si la colonne manque encore.
  const { data: activated, error: activeErr } = await supabase
    .from('properties')
    .update({ active_at: new Date().toISOString() })
    .eq('id', owner.id)
    .is('active_at', null)
    .select('id')
  if (activeErr) console.error('[channel-events] active_at update echec', activeErr.message)

  // 1re activation de CE bien -> aligne la facturation du compte (no-op si beta).
  if (activated && activated.length) {
    try { await billing.syncAccountBilling(owner.user_id) }
    catch (e) { console.error('[channel-events] billing sync echec', e.message) }
  }

  return out
}

// ─── Avis voyageur (event `updated_review`) ─────────────────────────────────
// Le payload du webhook n'est pas documente : selon la forme, il porte l'avis
// complet ou seulement son identifiant. On accepte les deux et on relit chez le
// provider quand on n'a qu'un id — la relecture donne de toute facon l'etat le
// plus frais, ce qui est le seul interet de ce webhook face au poll.
function extraireAvisDuPayload(payload) {
  const p = payload || {}
  // Forme JSON:API complete : { data: { id, attributes, relationships } }
  if (p.data?.attributes) return { item: p.data }
  if (p.attributes) return { item: p }
  // Sinon on cherche un identifiant.
  const id = p.review_id || p.id || p.data?.id
  return id ? { id: String(id) } : {}
}

async function traiterAvis(payload, res) {
  const trouve = extraireAvisDuPayload(payload)
  let item = trouve.item

  if (!item) {
    if (!trouve.id) {
      console.error('[channel-events] updated_review sans avis ni identifiant exploitable')
      return res.status(200).json({ ok: true, reason: 'review_sans_id' })
    }
    const r = await channelCall('GET', `/reviews/${trouve.id}`)
    if (!r.ok) {
      // 200 volontaire : un webhook en erreur serait rejoue par le provider, et
      // le poll quotidien rattrapera cet avis de toute facon.
      console.error('[channel-events] relecture de l\'avis echouee', trouve.id, r.status)
      return res.status(200).json({ ok: false, reason: 'review_illisible', channel_status: r.status })
    }
    item = r.json?.data
    if (!item) return res.status(200).json({ ok: true, reason: 'review_vide' })
  }

  // MEME writer que le poll quotidien : meme resolution du bien (donc meme garde
  // de cloisonnement), meme resolution de la reservation, meme contrainte
  // d'idempotence. Rejouer un avis deja recu est sans effet.
  const prep = await preparerAvis(supabase, item)
  if (prep.erreur) {
    console.error('[channel-events] avis non preparable')
    return res.status(200).json({ ok: false, reason: 'review_non_preparable' })
  }
  if (prep.ignore) {
    // bien_inconnu / bien_ambigu : on n'ecrit pas, et ce n'est pas une erreur.
    return res.status(200).json({ ok: true, reason: 'ignored:' + prep.ignore })
  }

  const ecriture = await upsertAvis(supabase, prep.ligne)
  if (ecriture.error) {
    console.error('[channel-events] upsert avis echec', ecriture.error.message)
    return res.status(200).json({ ok: false, reason: 'upsert_echec' })
  }

  console.log('[channel-events] avis ecrit', prep.ligne.external_review_id,
              '| resolu:', prep.resolu === true)
  // Meme naissance que le poll, et elle ne peut pas faire echouer la reception.
  await rattacherObjetsRecus(supabase, prep.ligne)
  return res.status(200).json({ ok: true, written: 1, resolved: prep.resolu === true })
}

module.exports = async function handler(req, res) {
  // ===== REGISTER du 2e webhook (appel authentifie user, comme channel-webhook 'register') =====
  if (req.method === 'POST' && req.body?.action === 'register') {
    const token = req.headers.authorization?.replace('Bearer ', '')
    if (!token) return res.status(401).json({ error: 'Non autorise' })
    const { data: u } = await supabase.auth.getUser(token)
    if (!u?.user) return res.status(401).json({ error: 'Session invalide' })

    // ⚠ L'ACTION REFUSE DE TOURNER HORS DES DOMAINES APPLICATIFS. Meme regle
    // que `channel-webhook.js`, portee le 1er octobre 2026 avant la rotation 2.
    // `urlWebhookDeCeFichier` ne rend que l'URL de production : lancee depuis le
    // projet STAGING, l'action posait, dans le compte de canal de staging, un
    // webhook global pointant sur la PRODUCTION et portant le secret de STAGING.
    // La production refusait chaque livraison en 401, le gestionnaire retentait
    // en boucle, et l'etape 8 de la rotation semblait reussie. Le webhook de
    // staging s'enregistre a la main, dans l'interface du compte de staging.
    const hoteAppelant = String(req.headers?.host || '').toLowerCase().split(':')[0]
    if (!HOTES_APPELANTS.includes(hoteAppelant)) {
      console.error(`[channel-events] register refuse depuis « ${hoteAppelant} » : hors HOTES_APPELANTS`)
      return res.status(409).json({
        ok: false, registered: false, updated: false,
        error: 'Cette action ne s execute que depuis un domaine applicatif',
        reason: `Appele depuis « ${hoteAppelant} ». La cible du webhook est toujours ${DOMAINES_APP[0]} :`
          + ` lance d ailleurs, cet appel enregistrerait un webhook pointant sur la production`
          + ` avec le secret de l environnement appelant. Relancez depuis la production.`,
        attendu: HOTES_APPELANTS,
      })
    }

    // ⚠ GARDE 1 — la cible est construite cote serveur, pas recue.
    // Une premiere version validait le `callback_url` du client par son chemin.
    // Insuffisant : le chemin de "https://evil.example.com/api/channel-events"
    // est valide, et le POST de creation y aurait fait livrer, en clair,
    // CHANNEL_WEBHOOK_SECRET et le bypass Vercel — de quoi ensuite forger des
    // events sur le webhook certifie. On ne valide donc plus une donnee client :
    // on ne l'utilise pas (REVIEW.md regle 11).
    const callbackUrl = urlWebhookDeCeFichier(req)

    // Le front envoie deja cette constante. Un ecart signale un appelant qui se
    // trompe de cible : on le dit plutot que de l'ignorer en silence.
    const demande = req.body.callback_url
    if (demande && String(demande) !== callbackUrl) {
      return res.status(400).json({
        error: 'callback_url non conforme',
        reason: "Cet endpoint n'enregistre que son propre webhook ; la cible est determinee par le serveur.",
        attendu: callbackUrl
      })
    }

    // Le webhook de ce fichier est probablement DEJA enregistre avec un masque
    // plus etroit : un POST creerait un doublon ou serait refuse, et le nouvel
    // event ne serait jamais recu. On cherche donc l'existant pour le mettre a
    // jour (PUT), et on ne cree qu'a defaut.
    let existant = null
    let masqueExistant = ''
    const liste = await channelCall('GET', '/webhooks')
    if (!liste.ok) {
      // On ne cree PAS a l'aveugle : sans la liste, impossible de savoir si le
      // webhook existe deja, et un POST produirait un doublon — donc double
      // livraison de chaque event et double execution de runPostMapping.
      console.error('[channel-events] lecture des webhooks impossible', liste.status, JSON.stringify(sansSecrets(liste.json)))
      return res.status(200).json({
        ok: false, registered: false, updated: false,
        channel_status: liste.status,
        reason: "Impossible de lire les webhooks existants : on n'en cree pas a l'aveugle (risque de doublon et de double livraison). Reessayer plus tard."
      })
    }
    const tous = liste.json?.data || []
    const trouve = tous.find(w =>
      (w.attributes?.callback_url || w.callback_url) === callbackUrl)
    if (trouve) {
      existant = trouve.id || trouve.attributes?.id
      masqueExistant = String(trouve.attributes?.event_mask || trouve.event_mask || '')
      // Une entree trouvee mais sans identifiant sautait la garde 2 et tombait
      // sur la creation, donc sur un doublon. On s'arrete au lieu de continuer.
      if (!existant) {
        console.error('[channel-events] webhook trouve sans identifiant exploitable')
        return res.status(200).json({
          ok: false, registered: false, updated: false,
          reason: "Un webhook existe deja sur cette URL mais son identifiant est illisible : creation refusee pour ne pas produire de doublon."
        })
      }
    }

    if (existant) {
      // ⚠ GARDE 2, redondante et voulue — ne jamais toucher au webhook certifie.
      // Si une URL changeait un jour et passait la garde 1, ce filet reste : un
      // webhook qui porte booking ou message est celui de channel-webhook.js.
      if (/\bbooking\b|\bmessage\b/i.test(masqueExistant)) {
        console.error('[channel-events] refus de modifier un webhook portant booking/message')
        return res.status(409).json({
          ok: false, registered: false, updated: false,
          reason: "Ce webhook porte les events booking/message : c'est celui du code certifie, il n'est pas modifiable ici."
        })
      }

      // Le PUT renvoie headers et request_params : si le gestionnaire remplace
      // l'objet au lieu de le fusionner, les omettre ferait perdre le secret
      // partage — toutes les livraisons suivantes seraient alors rejetees en
      // 401 par notre propre garde — et le bypass de protection Vercel.
      const maj = await channelCall('PUT', `/webhooks/${existant}`, {
        webhook: {
          callback_url: callbackUrl,
          event_mask: CHANNEL_EVENTS,
          property_id: null,
          is_global: true,
          is_active: true,
          send_data: true,
          headers: { 'X-Channel-Webhook-Secret': WEBHOOK_SECRET },
          request_params: parametresDeRequete(callbackUrl)
        }
      })
      // Meme reserve que pour la creation : un refus doit etre lisible, pas un
      // crash. Sans cette mise a jour, `updated_review` n'arrive jamais et le
      // poll quotidien reste seul — degrade, pas casse.
      if (!maj.ok) {
        console.error('[channel-events] mise a jour du masque refusee', maj.status, JSON.stringify(sansSecrets(maj.json)))
        return res.status(200).json({
          ok: false,
          registered: false,
          updated: false,
          channel_status: maj.status,
          reason: "Le gestionnaire de canaux a refuse la mise a jour du masque d'events (ajout de updated_review). Les avis continueront d'arriver par le poll quotidien.",
          detail: sansSecrets(maj.json?.errors || maj.json)
        })
      }
      return res.status(200).json({
        ok: true, registered: true, updated: true,
        event_mask: CHANNEL_EVENTS, webhook: sansSecrets(webhookSansSecrets(maj.json?.data || maj.json))
      })
    }

    const reg = await channelCall('POST', '/webhooks', {
      webhook: {
        callback_url: callbackUrl,
        event_mask: CHANNEL_EVENTS,
        property_id: null,
        is_global: true,
        is_active: true,
        send_data: true,
        headers: { 'X-Channel-Webhook-Secret': WEBHOOK_SECRET },
        request_params: parametresDeRequete(callbackUrl)
      }
    })

    // Reserve "plusieurs webhooks autorises ?" : si Channex refuse un 2e webhook,
    // message clair, pas de crash (200 + registered:false).
    if (!reg.ok) {
      console.error('[channel-events] register 2e webhook refuse', reg.status, JSON.stringify(sansSecrets(reg.json)))
      return res.status(200).json({
        ok: false,
        registered: false,
        channel_status: reg.status,
        reason: "Le gestionnaire de canaux a refuse l'enregistrement du 2e webhook (events canal). Verifier s'il autorise plusieurs webhooks par compte.",
        detail: sansSecrets(reg.json?.errors || reg.json)
      })
    }
    return res.status(201).json({ ok: true, registered: true, event_mask: CHANNEL_EVENTS, webhook: sansSecrets(webhookSansSecrets(reg.json?.data || reg.json)) })
  }

  // ===== RECEPTION d'un event canal =====
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Methode non autorisee' })
  }

  // Secret partage (meme mecanisme que channel-webhook.js).
  const got = req.headers['x-channel-webhook-secret']
  if (!WEBHOOK_SECRET || got !== WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'secret invalide' })
  }

  const { event, payload } = req.body || {}
  if (!event) return res.status(400).json({ error: 'event manquant' })

  // Log complet au 1er passage (reserves : property_id / channel_id presents ? forme du payload ?).
  console.log('[channel-events] event recu:', event, '| payload keys:', Object.keys(payload || {}))
  console.log('[channel-events] payload complet:', JSON.stringify(payload || {}))

  try {
    // ===== AVIS VOYAGEUR =====
    // Traite AVANT la garde des events canal : ce n'est pas un event de mapping,
    // il ne doit pas passer par la chaine de resolution de canal.
    //
    // ⚠ try/catch PROPRE, qui ne rejoint pas le catch global du handler. Celui-ci
    // repond 500, donc "retente" cote provider : une coupure reseau vers le
    // gestionnaire ou une exception Supabase aurait suffi a lancer une boucle de
    // rejeu, et a reveiller le canal fondateur (reportIncident webhook_error)
    // pour un incident qui n'en est pas un. Le poll quotidien rattrape.
    if (event === 'updated_review') {
      try {
        return await traiterAvis(payload, res)
      } catch (e) {
        console.error('[channel-events] exception sur updated_review:', e.message)
        return res.status(200).json({ ok: false, reason: 'review_exception' })
      }
    }

    // Seuls les events de mapping/activation declenchent la chaine (idempotents entre eux).
    if (event !== 'new_channel' && event !== 'updated_channel' && event !== 'activate_channel') {
      return res.status(200).json({ ok: true, reason: 'ignored:' + event })
    }

    // Resolution du/des provider_property_id du canal.
    // Le payload activate_channel ne porte PAS de property_id (seulement
    // {title, channel_id, ota_name}) -> fallback : lire l'objet canal.
    // Structure reelle (test 7) : data.attributes.properties = [UUID...] et
    // data.relationships.properties.data[].id = memes UUID = nos provider_property_id.
    let providerPropertyIds = []
    if (payload?.property_id) {
      providerPropertyIds = [payload.property_id]
    } else if (payload?.channel_id) {
      const ch = await channelCall('GET', `/channels/${payload.channel_id}`)
      if (!ch.ok) console.error('[channel-events] GET /channels echec', ch.status, JSON.stringify(ch.json))
      const d = ch.json?.data || {}
      const fromAttrs = Array.isArray(d.attributes?.properties) ? d.attributes.properties : []
      const fromRel = Array.isArray(d.relationships?.properties?.data)
        ? d.relationships.properties.data.map(x => x && x.id) : []
      providerPropertyIds = [...new Set([...fromAttrs, ...fromRel])].filter(Boolean)
    }

    if (!providerPropertyIds.length) {
      console.warn('[channel-events] property_id introuvable (payload + canal), event', event, 'channel_id', payload?.channel_id)
      return res.status(200).json({ ok: true, reason: 'no_property_id' })
    }

    // Un canal peut porter plusieurs proprietes : on traite chacune (idempotent).
    const results = []
    for (const ppid of providerPropertyIds) {
      const owner = await ownerOfProperty(ppid)
      if (!owner) {
        console.warn('[channel-events] bien inconnu', ppid)
        results.push({ property_id: ppid, reason: 'unknown_property' })
        continue
      }
      // Meme traitement que le webhook : l'ambiguite se refuse, elle ne se
      // traverse pas en laissant partir des `undefined` dans les UPDATE.
      if (owner.ambigu) {
        console.error('[channel-events] identifiant AMBIGU, evenement non traite', ppid)
        results.push({ property_id: ppid, reason: 'ambiguous_property' })
        continue
      }
      // ⚠ UN BIEN QUI ECHOUE N'EMPORTE PAS LE LOT.
      // Sans ce try, une exception sur le premier bien abandonnait la boucle :
      // les autres proprietes du meme canal n'etaient jamais traitees, et
      // l'appelant recevait un 500 qui faisait retenter Channex en boucle sur
      // l'ensemble. C'est ce qu'a produit le `ReferenceError` sur `out`
      // (corrige plus haut) : un seul bien en migration suffisait a bloquer
      // tous les autres. Trouve en review le 10 septembre 2026.
      try {
        const r = await runPostMapping(owner)
        console.log('[channel-events]', event, 'traite', JSON.stringify(r))
        results.push(r)
      } catch (e) {
        console.error('[channel-events] post-mapping echoue pour', ppid, ':', e.message)
        results.push({ property_id: ppid, reason: 'post_mapping_error', error: e.message })
      }
    }
    // ⚠ SI TOUS LES BIENS ONT ECHOUE, ON LE SIGNALE.
    // Le try par bien fait rendre 200 meme sur un echec total : Channex ne
    // retente plus, et le `reportIncident('webhook_error')` du catch externe
    // ne part plus sur ce chemin. C'est voulu pour un echec PARTIEL (le
    // post-mapping est idempotent, le cron */5 resynchronise les
    // reservations), mais un echec COMPLET est un signal qu'on ne doit pas
    // perdre : c'est exactement ce que le `ReferenceError` sur `out`
    // produisait, en silence. Releve a la seconde review du 10 septembre.
    const echecs = results.filter(r => r && r.reason === 'post_mapping_error')
    if (echecs.length && echecs.length === results.length) {
      // Meme forme d'appel que le catch externe : `reportIncident(type, opts)`,
      // et le meme `threshold: 3` — un hoquet isole ne reveille pas le
      // fondateur, une panne installee si.
      try {
        await require('../lib/founder-notify').reportIncident('webhook_error', {
          threshold: 3,
          detail: `channel-events ${event} : post-mapping echoue sur les `
            + `${results.length} bien(s) — `
            + echecs.map(r => `${r.property_id}: ${r.error}`).join(' | ')
        })
      } catch (e) { console.error('[channel-events] reportIncident echoue', e.message) }
    }
    return res.status(200).json({ ok: true, event, results })
  } catch (err) {
    console.error('[channel-events]', err.message)
    try { await require('../lib/founder-notify').reportIncident('webhook_error', { threshold: 3, detail: `channel-events: ${err.message}` }) } catch (e) {}
    return res.status(500).json({ ok: false })   // 5xx -> Channex retente
  }
}

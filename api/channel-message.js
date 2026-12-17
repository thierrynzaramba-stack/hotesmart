// api/channel-message.js
// Envoi d'un message sortant (hote -> voyageur) via le provider channel (Channex).
// POST { bookingId, message } -> getProvider('channex').sendMessage
//
// ⚠ FUITE ENTRE COMPTES CORRIGEE (2 septembre 2026). Cet endpoint ne verifiait
// que la validite de la session : le `bookingId` venait du client SANS aucune
// verification de propriete. Tout utilisateur connecte pouvait envoyer un
// message, EN SON NOM, au voyageur de n'importe quelle reservation Channex de
// n'importe quel compte. C'est une ecriture ET un envoi reel a un tiers.
//
// ⚠ IL NE PARLE PLUS SEULEMENT A CHANNEX. Depuis l'etape 3 du canal e-mail, cet
// endpoint route comme le cron : par la SOURCE de la reservation. Une resa
// `Offline` n'a pas de fil chez Channex (HTTP 422 `not_supported`) — le message
// de l'hote part par e-mail au voyageur. Le nom du fichier ment un peu ; le
// renommer casserait le front, et un renommage n'est pas une correction.
const { createClient } = require('@supabase/supabase-js')
const { getProvider } = require('../lib/channels')
const { CANAL, MOTIF, canalPour } = require('../lib/canal-voyageur')
const { envoyerEmailVoyageur, sujetPour } = require('../lib/email-guestflow')
// Double ecriture vers la table source de verite `messages` (etape 2 messagerie unifiee).
const { recordMessage } = require('../lib/record-message')
const { requirePermission } = require('../lib/require-permission')
const { typeDeLImage } = require('../lib/messages/pieces')
const { normaliserOta } = require('../lib/canaux-du-bien')

// ─── La PHOTO (spec-messages-photos.md §5) ───────────────────────────────────
// La page la reduit a 1 600 px en JPEG avant l'envoi : quelques centaines de
// Ko. 3 Mo d'octets, soit 4 Mo en base64, restent sous la limite d'une requete
// Vercel (4,5 Mo) — au-dela, la plateforme refuserait avant nous, sans un mot.
const PHOTO_MAX_OCTETS = 3 * 1024 * 1024
const PHOTO_MAX_BASE64 = Math.ceil(PHOTO_MAX_OCTETS / 3) * 4
const PHOTO_MAX_BOOKING = 1024 * 1024
// Les canaux dont Channex porte la messagerie (doc Channex, Messages : « only
// these 3 channels are supported currently »).
const OTA_PHOTO = new Set(['airbnb', 'booking', 'expedia'])

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Methode non autorisee' })

  const { bookingId, message, propertyId, photo } = req.body || {}
  // Dette 66 : l'origine vient du GESTE a l'ecran — liste fermee, defaut
  // hote. `ia_auto` est reserve au cron : une page ne peut pas le poser.
  const ORIGINES_PAGE = new Set(['ia_validee', 'ia_modifiee', 'hote'])
  const origine = ORIGINES_PAGE.has(req.body && req.body.origine) ? req.body.origine : 'hote'
  // Une photo part SEULE : Channex ignore la piece d'un message qui porte aussi
  // un texte. La page envoie le texte d'abord, puis chaque photo.
  if (photo != null) {
    if (message) return res.status(400).json({ error: 'Une photo part seule, sans texte' })
    if (typeof photo !== 'string' || !photo || photo.length > PHOTO_MAX_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) {
      return res.status(400).json({ error: 'Photo invalide', motif: 'photo_invalide' })
    }
  } else if (!message) return res.status(400).json({ error: 'message requis' })

  // La reservation designe le compte ET le bien : un bookingId d'un autre compte
  // donne 404, une reservation hors perimetre 403 — avant tout envoi.
  const garde = await requirePermission(req, res, {
    domaine: 'messages', niveau: 'write',
    booking: bookingId, bookingRequis: true,
    bien: propertyId || null
  })
  if (!garde.ok) return

  if (photo != null) return envoyerPhoto(res, garde, { bookingId, photo, origine })

  try {
    // ⚠ LE SNAPSHOT DE LA GARDE, PAS UNE SECONDE LECTURE. `requirePermission` a
    // deja resolu la reservation pour verifier le perimetre : c'est la meme ligne
    // du coeur, et elle porte la source et l'adresse du voyageur.
    const snap = garde.booking?.snapshot || {}
    const decision = canalPour({ id: bookingId, ...snap })

    // ⚠ ON NE REFUSE QUE CE QU'ON SAIT IMPOSSIBLE — `pas_d_email`, c'est-a-dire
    // une reservation Offline sans adresse : il n'existe litteralement aucune
    // destination.
    //
    // `sans_canal`, LUI, PASSE QUAND MEME, et c'est un correctif de review.
    // Le normaliseur Channex ecrit `source: ota_name || 'direct'`, et `'direct'`
    // compte parmi les sources sans canal cote Beds24 : une reservation Channex
    // sans `ota_name` (ou dont le snapshot est vide) se serait vu refuser
    // l'ecriture, alors que l'appel Channex fonctionnait tres bien avant. Ce
    // filtre a ete ecrit pour des bookings Beds24 ; l'appliquer a un snapshot
    // Channex retirait a l'hote la possibilite d'ecrire a son voyageur.
    // En cas de doute, on laisse le provider trancher — c'est lui l'autorite.
    if (decision.motif === MOTIF.PAS_D_EMAIL) {
      // On le dit a l'hote au lieu de laisser le provider rendre un 422 illisible.
      console.warn('[channel-message] aucune adresse', bookingId)
      return res.status(422).json({ success: false, motif: decision.motif,
        error: 'Cette réservation n\'a pas d\'adresse e-mail : aucun message ne peut partir.' })
    }

    if (decision.canal === CANAL.EMAIL) {
      const envoi = await envoyerEmailVoyageur({
        // Le compte PROPRIETAIRE du bien : sa cle Brevo, ses credits. Jamais
        // l'appelant, qui peut etre un membre delegue.
        userId: garde.accountUserId,
        destinataire: decision.destinataire,
        sujet: sujetPour(null, garde.bien?.name),
        texte: message,
        // Le fil doit revenir ici, pas dans la boite de l'hote.
        bookingId
      })
      if (!envoi.ok) {
        console.error('[channel-message] echec e-mail', bookingId, envoi.raison)
        return res.status(502).json({ success: false, canal: 'email', error: 'Envoi e-mail échoué',
          detail: envoi.raison })
      }
      await recordMessage({
        userId:        garde.accountUserId,
        provider:      'channex',
        propertyId:    garde.booking.property_id,
        bookingId:     bookingId,
        direction:     'outbound',
        sender:        'host',
        body:          message,
        providerMsgId: envoi.id || null,
        ota:           null,
        sentAt:        null,
        kind:          'message',
        canal:         'email',
        origine
      })
      return res.status(200).json({ success: true, canal: 'email' })
    }

    const r = await getProvider('channex').sendMessage({}, { bookingId, message })
    if (!r.success) {
      console.error('[channel-message] echec', bookingId, r.status)
      return res.status(502).json({ success: false, error: 'Envoi channel echoue', status: r.status, detail: r.data })
    }

    // DOUBLE ECRITURE (etape 2) : message manuel hote sortant dans `messages`,
    // sans toucher au flux d'envoi ni a l'INSERT conversations (fait cote front).
    // Fail-safe : recordMessage ne throw jamais, n'affecte pas la reponse.
    // ota null -> lookup bookings_snapshot (snapshot.source). providerMsgId null
    // -> dedup logique.
    await recordMessage({
      // Le compte propriétaire de la reservation, pas l'appelant : c'est lui qui
      // possede le fil de messages.
      userId:        garde.accountUserId,
      provider:      'channex',
      // property_id de la RESERVATION, jamais celui envoye par le client : c'est
      // elle qui designe le fil de messages. `garde.bien` peut etre null si le
      // bien n'est plus materialise — la reference du snapshot reste valable.
      propertyId:    garde.booking.property_id,
      bookingId:     bookingId,
      direction:     'outbound',
      sender:        'host',
      body:          message,
      providerMsgId: null,
      ota:           null,
      sentAt:        null,
      kind:          'message',
      origine
    })

    return res.status(200).json({ success: true })
  } catch (e) {
    console.error('[channel-message] exception', e.message)
    return res.status(500).json({ success: false, error: e.message })
  }
}

// ─── L'envoi d'une photo, APRES la garde de l'envoi d'un texte ─────────────
// ⚠ LE SERVEUR REFUSE CE QUE LA PAGE MASQUE (regle « un masquage ne suffit
// jamais ») : le bouton n'apparait que pour une reservation Airbnb, Booking.com
// ou Expedia d'un logement Channex ; une requete faite a la main ailleurs recoit
// 422, et rien ne part.
async function envoyerPhoto (res, garde, { bookingId, photo, origine }) {
  try {
    const octets = Buffer.from(photo, 'base64')
    if (!octets.length || octets.length > PHOTO_MAX_OCTETS) {
      return res.status(413).json({ success: false, motif: 'trop_lourde', error: 'Photo trop lourde' })
    }
    // Le TYPE LU DANS LES OCTETS, jamais un nom de fichier : la page envoie du
    // JPEG, et c'est ce que l'on depose chez Channex et dans le coeur.
    const type = typeDeLImage(octets)
    // Et sa FIN (review 1, M4) : un JPEG se termine par FF D9 — ce que rend
    // toujours la toile du navigateur. Un contenu qui n'en a que l'en-tete
    // n'est pas une photo.
    const finJpeg = octets.length >= 4 && octets[octets.length - 2] === 0xff && octets[octets.length - 1] === 0xd9
    if (!type || type.mime !== 'image/jpeg' || !finJpeg) {
      return res.status(415).json({ success: false, motif: 'pas_une_photo', error: 'Format de photo refuse' })
    }
    const snap = (garde.booking && garde.booking.snapshot) || {}
    const decision = canalPour({ id: bookingId, ...snap })
    const bien = garde.bien
    // Le bien designe doit etre CELUI de la reservation, et un logement Channex :
    // la photo part par la messagerie Channex, et par elle seule.
    const memeBien = bien && garde.booking && [bien.provider_property_id, bien.migration_target_property_id]
      .some(ref => ref != null && String(ref) === String(garde.booking.property_id))
    if (!bien || bien.provider !== 'channex' || !memeBien || decision.canal !== CANAL.OTA || !OTA_PHOTO.has(normaliserOta(snap.source))) {
      return res.status(422).json({ success: false, motif: 'photo_indisponible',
        error: 'Les photos ne partent que vers un voyageur Airbnb, Booking.com ou Expedia.' })
    }

    // Booking.com refuse une piece de plus de 1 Mo (doc Booking, Messaging
    // API) : on le dit a l'hote au lieu de la laisser se perdre chez eux.
    if (normaliserOta(snap.source) === 'booking' && octets.length > PHOTO_MAX_BOOKING) {
      return res.status(413).json({ success: false, motif: 'trop_lourde', error: 'Photo trop lourde pour Booking.com' })
    }
    const r = await getProvider('channex').sendPhoto({}, {
      bookingId, photoBase64: octets.toString('base64'), fileName: 'photo.jpg', fileType: 'image/jpeg'
    })
    if (!r.success) {
      console.error('[channel-message] photo non envoyee', bookingId, r.etape, r.status)
      // `incertain` : la photo a peut-etre ete recue (coupure apres l'envoi).
      return res.status(502).json({ success: false, etape: r.etape || null, incertain: !!r.incertain,
        error: 'Envoi de la photo échoué' })
    }
    if (!r.messageId) {
      // Partie, mais sans identifiant : l'ecrire la ferait confondre avec une
      // autre photo sans texte (`recordMessage`, cas 2). L'import l'apportera.
      console.warn('[channel-message] photo envoyee sans identifiant de message', bookingId)
      return res.status(200).json({ success: true, enregistree: false })
    }
    const rec = await recordMessage({
      userId:        garde.accountUserId,
      provider:      'channex',
      propertyId:    garde.booking.property_id,
      bookingId:     bookingId,
      direction:     'outbound',
      sender:        'host',
      body:          '',
      providerMsgId: r.messageId,
      threadId:      r.threadId,
      ota:           null,
      sentAt:        r.sentAt,
      kind:          'message',
      origine,
      pieceEnvoyee:  { attachmentId: r.attachmentId, octets }
    })
    return res.status(200).json({ success: true, enregistree: !!(rec && rec.ok), piece: (rec && rec.piece) || null })
  } catch (e) {
    console.error('[channel-message] photo exception', e.message)
    return res.status(500).json({ success: false, error: 'Erreur interne' })
  }
}

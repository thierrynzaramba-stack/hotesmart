import { supabase } from '/shared/supabase.js'
import { logger } from '/shared/logger.js'

// ⚠ IMPORT PARESSEUX, et pas par confort : shared/compte-courant.js importe ce
// module. Un import statique creerait un cycle, et le compte n'est de toute
// facon connu qu'apres le chargement du contexte.
let lireCompteCourant = null
async function compteAEnvoyer () {
  try {
    if (!lireCompteCourant) {
      const m = await import('/shared/compte-courant.js')
      lireCompteCourant = m.compteCourant
    }
    return lireCompteCourant()
  } catch { return null }
}

// ⚠ `refusGeres` : les statuts que L'ECRAN APPELANT dit lui-meme (un champ
// refuse sous son champ, une panne dans sa fenetre). Ils sont journalises avec
// `gere: true`, et la barre d'erreur (shared/error-handler.js) ne les repete
// pas — sinon l'hote lit deux messages pour un refus, dont un « Une erreur est
// survenue » qui fait croire a une panne (recette des entites juridiques,
// 9 novembre 2026). Defaut : aucun, donc rien ne change pour les autres ecrans.
async function apiCall(endpoint, method = 'GET', body = null, { refusGeres = [] } = {}) {
  try {
    // Récupère le token de session automatiquement
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token

    // ⚠ X-Compte : le compte sur lequel on travaille, DEMANDE au serveur qui le
    // revalide (lib/require-permission.js). Il n'est envoye que s'il differe de
    // l'appelant — un hote seul n'emet donc jamais cet en-tete, et rien ne change
    // pour lui. Une ressource designee (bien, reservation) prime toujours dessus.
    const compte = await compteAEnvoyer()
    const enteteCompte = (compte && session?.user?.id && compte !== session.user.id)
      ? { 'X-Compte': compte } : {}

    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { 'Authorization': `Bearer ${token}` }),
        ...enteteCompte
      }
    }

    if (body) options.body = JSON.stringify(body)

    logger.info('API', `${method} /api/${endpoint}`)

    const res = await fetch(`/api/${endpoint}`, options)
    const data = await res.json()

    if (!res.ok) {
      const gere = Array.isArray(refusGeres) && refusGeres.includes(res.status)
      logger.error('API', data.error || 'Erreur serveur', { endpoint, status: res.status, ...(gere ? { gere: true } : {}) })
      // ⚠ Le STATUT est porte par l'erreur. Sans lui, les appelants devaient
      // deviner la nature de l'echec en testant le TEXTE du message — et
      // « Non autorisé » (401, session expiree) se confondait avec « Droits
      // insuffisants » (403). Un titulaire dont le jeton expire lisait alors
      // « vous n'avez pas accès à ce compte ».
      const erreur = new Error(data.error || 'Erreur serveur')
      erreur.status = res.status
      // ⚠ UN 403 JETTE LE CACHE DE LA LISTE DES COMPTES, et c'est le filet de
      // sa fenetre de trois minutes. Un acces revoque il y a moins de trois
      // minutes laisse la personne sur un compte que le serveur refuse : sans
      // ce geste, elle verrait un ecran casse jusqu'a expiration du cache. On
      // jette, et le prochain chargement relit la liste pour de vrai.
      // Import PARESSEUX : `shared/api-client.js` est charge par des pages qui
      // n'ont pas de contexte de compte, et un import en tete creerait un cycle
      // (compte-courant importe api-client).
      // ⚠ SEULEMENT LE REFUS DU COMPTE DEMANDE, ET C'EST UN CONSTAT DE REVIEW.
      // Ma premiere version jetait le cache sur TOUT 403. Or le depot traite
      // certains 403 comme un etat NORMAL d'un membre delegue — `properties.js`
      // (« un refus de droits n'est pas une panne »), `settings.html` (domaine
      // `equipe` non accorde), `logements-liste.js`, `logement-fiche.js`,
      // `menages.html`. Un membre sans `reservations` aurait donc vide le cache
      // a CHAQUE chargement de page : le gain du lot disparaissait pour les
      // comptes multiples, c'est-a-dire pour la seule population que l'appel
      // sert. Le refus qui dit vraiment « ta liste de comptes est perimee » est
      // celui que pose `lib/require-permission.js` sur l'en-tete X-Compte.
      if (res.status === 403 && data.error === 'Droits insuffisants sur ce compte') {
        import('/shared/compte-courant.js')
          .then(m => m.oublierCacheComptes && m.oublierCacheComptes())
          .catch(() => { /* module indisponible : le cache expirera seul */ })
      }
      // ⚠ CERTAINS REFUS PORTENT UN CODE DANS `error` ET LA PHRASE DANS
      // `message`. `PATCH /api/channel-property` rend par exemple
      // `{ error: 'plancher_au_dessus_du_prix_de_base', message: 'Le prix
      // plancher (120 €) depasse…' }` : un ecran qui n'affiche que `error`
      // montre un identifiant machine a l'hote. On ATTACHE, sans rien changer a
      // `message` (d'autres ecrans le lisent) : `code` pour decider, `details`
      // pour afficher.
      erreur.code = data.error || null
      erreur.details = typeof data.message === 'string' ? data.message : null
      // Le CHAMP refuse, quand le serveur le nomme (entites juridiques) : l'ecran
      // pose le message sous ce champ-la.
      erreur.champ = typeof data.champ === 'string' ? data.champ : null
      if (gere) erreur.gere = true
      throw erreur
    }

    logger.info('API', `Réponse OK /api/${endpoint}`)
    return data

  } catch (err) {
    logger.error('API', err.message, { endpoint, ...(err && err.gere ? { gere: true } : {}) })
    throw err
  }
}

export const api = {
  // La liste V5 des logements et la fiche d'un bien (lot Logements V5, etape 0).
  // ⚠ LECTURE SEULE : cet endpoint n'ecrit rien, n'appelle aucun partenaire, et
  // ne descend aucun identifiant du partenaire. Les actions passent par les
  // endpoints existants (channel-property PATCH/DELETE, photo, automation).
  logement: {
    liste: () => apiCall('logement', 'GET'),
    fiche: (id) => apiCall(`logement?id=${encodeURIComponent(id)}`, 'GET'),
    // Ce que la suppression effacerait, en nombres. Garde par `reglages:write`
    // sur le bien, comme le DELETE lui-meme : ces nombres sont ceux d'une
    // action, pas d'une lecture.
    compterSuppression: (id) =>
      apiCall(`logement?id=${encodeURIComponent(id)}&compter=suppression`, 'GET'),
    // Ce que l'archivage va faire, AVANT de le faire : sejours a venir, taches
    // en vol, pilote actif. Meme garde que l'archivage lui-meme.
    compterArchivage: (id) =>
      apiCall(`logement?id=${encodeURIComponent(id)}&compter=archivage`, 'GET'),
    // ⚠ L'ARCHIVAGE A SON PROPRE ENDPOINT, et il est le writer UNIQUE des
    // colonnes d'archive. Deux ecrans qui ecriraient `archive_le` divergeraient
    // au premier correctif — c'est le defaut que ce depot a paye sur
    // `public_tokens.property_ids`.
    archiver: (id, motif) => apiCall('logement-archive', 'POST', { id, motif }),
    reactiver: (id) => apiCall('logement-archive', 'POST', { id, action: 'reactiver' })
  },
  // Les codes d'accès d'UN logement (fiche du logement, Réglages V5, étape 3).
  // ⚠ JAMAIS D'IDENTIFIANT D'APPAREIL SEAM : le logement et la serrure du cœur
  // suffisent, le serveur en déduit l'appareil (lib/serrures/du-logement.js).
  // ⚠ LA FENÊTRE DIT ELLE-MÊME SES REFUS (clé absente, dates, code hors ligne,
  // panne) : ils sont déclarés gérés, sinon la barre globale s'ajoute à son
  // message — deux messages pour un refus (constat 2 de la relecture 1).
  serrures: {
    lire: (bien) => apiCall(`serrures?action=logement&bien=${encodeURIComponent(bien)}`, 'GET', null, { refusGeres: [400, 409, 500, 503] }),
    generer: ({ bien, serrure, voyageur, debut, fin }) =>
      apiCall('serrures', 'POST', { action: 'genererCode', bien, serrure, voyageur, debut, fin }, { refusGeres: [400, 409, 500, 503] }),
    supprimer: ({ bien, serrure, code }) =>
      apiCall('serrures', 'POST', { action: 'supprimerCode', bien, serrure, code }, { refusGeres: [400, 404, 409, 500, 503] })
  },
  // Les ECRITURES de la fiche passent par les endpoints existants, inchanges.
  bien: {
    modifier: (id, champs) =>
      apiCall('channel-property', 'PATCH', { property_id: id, ...champs }),
    supprimer: (id) => apiCall('channel-property', 'DELETE', { property_id: id }),
    // ⚠ `provider_property_id` ACCEPTE L'UUID (`resoudreBien` resout `id`,
    // `provider_property_id` et `migration_target_property_id`). On envoie donc
    // l'UUID : la fiche ne descend aucun identifiant du partenaire, et ce lot ne
    // commencera pas a en faire sortir un pour un nom de parametre.
    pause: (id, paused) =>
      apiCall('property-automation', 'POST', { provider_property_id: id, paused }),
    // La photo part en base64 dans du JSON, comme l'ecran d'aujourd'hui :
    // `api/property-photo.js` lit `{ property_id, data }`, SEUL writer du
    // bucket et de `properties.photo_url`.
    photo: (id, base64) =>
      apiCall('property-photo', 'POST', { property_id: id, data: base64 })
  },
  beds24: {
    getProperties: () => apiCall('beds24', 'POST', { action: 'getProperties' }),
    getBookings: (propertyId) => apiCall('beds24', 'POST', { action: 'getBookings', propertyId }),
    getMessages: (propertyId) => apiCall('beds24', 'POST', { action: 'getMessages', propertyId }),
    sendMessage: (bookingId, message) => apiCall('beds24', 'POST', { action: 'sendMessage', bookingId, message })
  },
  auth: {
    saveKey: (service, key) => apiCall('auth', 'POST', { action: 'saveKey', service, key }),
    getKey: (service) => apiCall('auth', 'POST', { action: 'getKey', service })
  },
  channel: {
    listProperties: () => apiCall('channel-property', 'GET'),
    createProperty: (data) => apiCall('channel-property', 'POST', data),
    getToken: (propertyId) => apiCall('channel-token', 'POST', { property_id: propertyId }),
    // Connexion OAuth : renvoie { iframe_url } vers la page /channels (marque blanche).
    // propertyId = UUID HoteSmart (channel-connect verifie l'ownership par id).
    connect: (propertyId) => apiCall(`channel-connect?property_id=${encodeURIComponent(propertyId)}`, 'GET'),
    // OAuth Airbnb lien-direct : renvoie { oauth_url } (airbnb.com/oauth2/auth...).
    // propertyUuid = UUID HoteSmart. channelId (option) = flux de re-connexion : on ajoute
    // le bien a un canal Airbnb existant au lieu d'en creer un nouveau (multi-biens/compte).
    airbnbConnect: (propertyUuid, { channelId = '' } = {}) =>
      apiCall('channel-airbnb-connect', 'POST',
        { property_id: propertyUuid, ...(channelId ? { channel_id: channelId } : {}) }),
    // Le compte du user a-t-il deja une connexion Airbnb (via ses autres biens) ?
    // Renvoie { existing_channels: [{ id, title, is_active, via_property }] }.
    airbnbAccountStatus: (propertyUuid) =>
      apiCall('channel-airbnb-connect?action=account_status', 'POST', { property_id: propertyUuid }),
    // Retour Airbnb : valide token+channel_id (resolution par TOKEN, pas la session).
    // Renvoie { property_id, provider_property_id, name, channel_id }.
    airbnbValidate: (token, channelId) =>
      apiCall('channel-airbnb-connect?action=validate', 'POST', { token, channel_id: channelId }),
    // Actions de mapping (channel-mapping). ATTENTION : property_id = provider_property_id
    // (UUID Channex du bien), PAS l'UUID HoteSmart. dry_run=false = ecriture reelle.
    mapping: {
      // Liste les annonces OTA du compte connecte (ecran de choix, ancien iframe).
      listListings: (providerPropertyId, channelId = '') =>
        apiCall(`channel-mapping?action=list_listings&property_id=${encodeURIComponent(providerPropertyId)}`
          + (channelId ? `&channel_id=${encodeURIComponent(channelId)}` : ''), 'GET'),
      // Annonces Airbnb via GET /channels/:id/action/listings (parcours lien-direct).
      actionListings: (providerPropertyId, channelId = '') =>
        apiCall(`channel-mapping?action=action_listings&property_id=${encodeURIComponent(providerPropertyId)}`
          + (channelId ? `&channel_id=${encodeURIComponent(channelId)}` : ''), 'GET'),
      // Etat des canaux du bien (polling detection fin OAuth).
      channels: (providerPropertyId) =>
        apiCall(`channel-mapping?action=channels&property_id=${encodeURIComponent(providerPropertyId)}`, 'GET'),
      // Lie notre rate plan au listing choisi (POST /channels/:id/mappings).
      map: (providerPropertyId, channelId, listingId, { dryRun = false, force = false } = {}) =>
        apiCall(`channel-mapping?action=map&property_id=${encodeURIComponent(providerPropertyId)}`
          + `&channel_id=${encodeURIComponent(channelId)}&listing_id=${encodeURIComponent(listingId)}`
          + `&dry_run=${dryRun}${force ? '&force=1' : ''}`, 'GET'),
      // Passe le canal live (POST /channels/:id/activate). Idempotent : no-op si deja actif.
      activate: (providerPropertyId, channelId, { dryRun = false, force = false } = {}) =>
        apiCall(`channel-mapping?action=activate&property_id=${encodeURIComponent(providerPropertyId)}`
          + `&channel_id=${encodeURIComponent(channelId)}&dry_run=${dryRun}${force ? '&force=1' : ''}`, 'GET'),
      // Tire les resas d'un listing rejoignant un canal (POST action/load_future_reservations).
      loadReservations: (providerPropertyId, channelId, listingId) =>
        apiCall(`channel-mapping?action=load_reservations&property_id=${encodeURIComponent(providerPropertyId)}`
          + `&channel_id=${encodeURIComponent(channelId)}&listing_id=${encodeURIComponent(listingId)}`, 'GET'),
      // Deconnecte CE bien de son annonce OTA : demappe le bien, supprime le canal seulement
      // s'il devient vide (protege les autres biens d'un compte Airbnb partage). dry_run=false.
      disconnect: (providerPropertyId, channelId = '') =>
        apiCall(`channel-mapping?action=disconnect&property_id=${encodeURIComponent(providerPropertyId)}`
          + (channelId ? `&channel_id=${encodeURIComponent(channelId)}` : '') + `&dry_run=false`, 'GET')
    },
    // Booking.com (channel-bcom*.js). hotel_id = ID etablissement Booking ; property_id =
    // provider_property_id (UUID Channex). Ecritures via GET + dry_run explicite (comme mapping).
    bcom: {
      testConnection: (hotelId) =>
        apiCall(`channel-bcom?action=test_connection&hotel_id=${encodeURIComponent(hotelId)}`, 'GET'),
      mappingDetails: (hotelId) =>
        apiCall(`channel-bcom?action=mapping_details&hotel_id=${encodeURIComponent(hotelId)}`, 'GET'),
      connectionDetails: (hotelId) =>
        apiCall(`channel-bcom?action=connection_details&hotel_id=${encodeURIComponent(hotelId)}`, 'GET'),
      ourOptions: (providerPropertyId) =>
        apiCall(`channel-bcom?action=our_options&property_id=${encodeURIComponent(providerPropertyId)}`, 'GET'),
      // create : mapping seul, is_active:false force serveur. room_type_code/rate_plan_code
      // viennent de mappingDetails (ecran B). occupancy omis -> serveur = capacity du bien.
      create: (providerPropertyId, { hotelId, roomTypeCode, ratePlanCode, occupancy, pricingType = 'Standard', dryRun = true } = {}) =>
        apiCall(`channel-bcom-write?action=create&property_id=${encodeURIComponent(providerPropertyId)}`
          + `&hotel_id=${encodeURIComponent(hotelId)}&room_type_code=${encodeURIComponent(roomTypeCode)}`
          + `&rate_plan_code=${encodeURIComponent(ratePlanCode)}`
          + (occupancy != null ? `&occupancy=${encodeURIComponent(occupancy)}` : '')
          + `&pricing_type=${encodeURIComponent(pricingType)}&dry_run=${dryRun}`, 'GET'),
      // map : pose le mapping sur un canal DEJA CREE. Les codes viennent de
      // l'ecran B, comme pour create.
      // ⚠ CETTE METHODE MANQUAIT, et l'ecran de liaison en payait le prix : son
      // ecran C appelait toujours `create`, meme quand le bien avait deja un
      // canal Booking inactif. Channex refuse le doublon, le front affichait
      // « la connexion n'a pas pu etre finalisee », et « Reessayer » rejouait le
      // meme refus. `action=map` existait cote serveur depuis le debut de la
      // phase 1 : il n'etait simplement branche nulle part.
      map: (channelId, { roomTypeCode, ratePlanCode, occupancy, pricingType = 'Standard', dryRun = true } = {}) =>
        apiCall(`channel-bcom-write?action=map&channel_id=${encodeURIComponent(channelId)}`
          + `&room_type_code=${encodeURIComponent(roomTypeCode)}`
          + `&rate_plan_code=${encodeURIComponent(ratePlanCode)}`
          + (occupancy != null ? `&occupancy=${encodeURIComponent(occupancy)}` : '')
          + `&pricing_type=${encodeURIComponent(pricingType)}&dry_run=${dryRun}`, 'GET'),
      remove: (channelId, { dryRun = true } = {}) =>
        apiCall(`channel-bcom-write?action=delete&channel_id=${encodeURIComponent(channelId)}&dry_run=${dryRun}`, 'GET'),
      activate: (channelId, { dryRun = true } = {}) =>
        apiCall(`channel-bcom-activate?action=activate&channel_id=${encodeURIComponent(channelId)}&dry_run=${dryRun}`, 'GET'),
      deactivate: (channelId, { dryRun = true } = {}) =>
        apiCall(`channel-bcom-activate?action=deactivate&channel_id=${encodeURIComponent(channelId)}&dry_run=${dryRun}`, 'GET'),
      ari: (channelId) =>
        apiCall(`channel-bcom-activate?action=ari&channel_id=${encodeURIComponent(channelId)}`, 'GET')
    },
    // Rate plans derives par canal (channel-rateplan.js). Regle = coef prix + min stay.
    rateplan: {
      rules: (providerPropertyId) =>
        apiCall(`channel-rateplan?action=rules&property_id=${encodeURIComponent(providerPropertyId)}`, 'GET'),
      // percent : nombre (0/negatif OK). minStay : entier, '' => retour a l'heritage base.
      setRule: (providerPropertyId, channel, { percent, minStay, dryRun = false } = {}) => {
        let u = `channel-rateplan?action=set_rule&property_id=${encodeURIComponent(providerPropertyId)}`
          + `&channel=${encodeURIComponent(channel)}&dry_run=${dryRun}`
        if (percent != null && percent !== '') u += `&percent=${encodeURIComponent(percent)}`
        if (minStay != null && minStay !== '') u += `&min_stay=${encodeURIComponent(minStay)}`
        return apiCall(u, 'GET')
      }
    }
  },
  // ─── Reservation directe (Channex CRS) ────────────────────────────────────
  // Passe par apiCall comme tout le reste : Authorization et X-Compte sont donc
  // poses automatiquement, et la delegation de compte fonctionne sans que la
  // page ait a y penser.
  messages: {
    // Existence d'un fil pour UNE reservation : sert a activer ou griser
    // « Ouvrir la conversation » dans la fiche du calendrier. Une reservation a
    // la fois — `messages` est un journal, un lot depasserait le plafond de
    // lignes de PostgREST sans le dire.
    aUneConversation: (bookingId) =>
      apiCall(`messages?booking_id=${encodeURIComponent(bookingId)}`, 'GET')
  },
  // La base de connaissance V5 (lot 3) : UN endpoint d'ecran, qui peint tout
  // l'ecran en GET et ecrit une entree a la fois en POST. La page telephone
  // (/connaissance) passe par ici ; le volet de Messages, par l'`appel` de sa
  // page — les deux visent le meme endpoint.
  connaissance: {
    lire: (params = '') => apiCall(`ecran/connaissance${params ? '?' + params : ''}`, 'GET'),
    ecrire: (corps) => apiCall('ecran/connaissance', 'POST', corps),
    // « Suggérer depuis mes conversations » : l'IA lit les messages du cœur et
    // PROPOSE ; rien n'est écrit (api/connaissance-suggestions.js). Chacun de
    // ces refus a sa phrase dans le bloc de l'écran : la barre rouge générique
    // en ferait un double message (relecture 1, constat 7).
    suggerer: (corps) => apiCall('connaissance-suggestions', 'POST', corps, { refusGeres: [409, 429, 500, 502, 503] })
  },
  // Les entites juridiques (facture voyageur, etape 1) : UN endpoint, qui peint
  // tout l'ecran en GET et porte un geste a la fois en POST.
  // La fenetre « Facturation » de la fiche d'un logement (D2 bis) : tout passe
  // par le logement. Ses refus et ses pannes sont dits DANS la fenetre.
  entitesJuridiques: {
    lire: (bien) => apiCall(`entites-juridiques?bien=${encodeURIComponent(bien)}`, 'GET', null, { refusGeres: [400, 404, 409, 503] }),
    ecrire: (corps) => apiCall('entites-juridiques', 'POST', corps, { refusGeres: [400, 404, 409, 503] })
  },
  reservationDirecte: {
    creer:   (payload)   => apiCall('reservation-directe', 'POST', payload),
    // `modifier` : dates, prix vendu et voyageurs d'une reservation « Offline ».
    // Un champ absent du payload garde la valeur du cœur — le serveur repart du
    // snapshot complet, Channex revalidant tout le payload a chaque ecriture.
    modifier: (payload)  => apiCall('reservation-directe', 'PUT', payload),
    annuler: (payload)   => apiCall('reservation-directe', 'DELETE', payload)
  },
  calendar: {
    load: (propertyIds, start, end) =>
      apiCall(`calendar?property_ids=${encodeURIComponent(propertyIds.join(','))}&start=${start}&end=${end}`, 'GET'),
    // `extra` : { prix_hote: true } — la main de l'hote sur un bien pilote par
    // YieldFlow (arbitrage A bis), envoyee par la page « Prix jour par jour ».
    save: (propertyId, segments, extra = {}) =>
      apiCall('calendar', 'POST', { action: 'save', property_id: propertyId, segments, ...extra }),
    retirerPrixHote: (propertyId, dates) =>
      apiCall('calendar', 'POST', { action: 'retirer_prix_hote', property_id: propertyId, dates }),
    fullsync: (propertyId) =>
      apiCall('calendar', 'POST', { action: 'fullsync', property_id: propertyId }),
    // Les fermetures de l'hote (lot 4.6.2) : l'objet (debut, fin, raison) qui
    // ECRIT stop_sell par le meme chemin que tout geste du calendrier.
    fermer: (propertyId, debut, fin, raison) =>
      apiCall('calendar', 'POST', { action: 'fermer', property_id: propertyId, debut, fin, raison }),
    modifierFermeture: (propertyId, id, debut, fin, raison) =>
      apiCall('calendar', 'POST', { action: 'modifier_fermeture', property_id: propertyId, id, debut, fin, raison }),
    rouvrirFermeture: (propertyId, id) =>
      apiCall('calendar', 'POST', { action: 'rouvrir_fermeture', property_id: propertyId, id })
  },
  // Page « Equipe et droits ». Toutes les actions passent par POST : un jeton
  // d'acces n'a rien a faire dans une URL, qui finit dans les journaux du serveur
  // et l'historique du navigateur.
  membres: {
    list:       ()    => apiCall('membres', 'POST', { action: 'list' }),
    lien:       (id)  => apiCall('membres', 'POST', { action: 'lien', profile_id: id }),
    creer:      (p)   => apiCall('membres', 'POST', { action: 'create', ...p }),
    modifier:   (p)   => apiCall('membres', 'POST', { action: 'update', ...p }),
    desactiver: (id)  => apiCall('membres', 'POST', { action: 'deactivate', profile_id: id }),
    reactiver:  (id)  => apiCall('membres', 'POST', { action: 'reactivate', profile_id: id }),
    regenerer:  (id)  => apiCall('membres', 'POST', { action: 'regenerate', profile_id: id }),
    mesComptes: ()    => apiCall('membres', 'POST', { action: 'mes_comptes' }),
    apercu:     (t)   => apiCall('membres', 'POST', { action: 'preview', token: t }),
    accepter:   (t)   => apiCall('membres', 'POST', { action: 'accept', token: t })
  },
  // Aide HôteSmart (lot 1) : la fenêtre d'aide, shared/aide/fenetre.js.
  // `options.refusGeres` : les refus que la fenêtre affiche elle-même.
  aide: {
    lire:    (params, options) => apiCall(`aide?${params}`, 'GET', null, options),
    envoyer: (corps, options)  => apiCall('aide', 'POST', corps, options)
  }
}
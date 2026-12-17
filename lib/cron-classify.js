const { supabase, anthropic, getPropertyMode, lireReglagesDuBien, isAutomationPaused } = require('./cron-shared')
const { replisDuBien } = require('./balises')
const { delaiDeReponse, echeanceDeReponse } = require('./guestflow/delais-contrat')
const { journaliserReponseIA } = require('./guestflow/journal-envoi-ia')
const { avecContexteIA } = require('./ia/journal')
// `sendViaBeds24` n'est plus importe : depuis la fermeture de la dette 3, ce
// module n'envoie plus rien lui-meme — il passe par `sendGuestMessage`, qui
// route par la source puis par le provider. Garder l'import aurait laisse
// croire qu'un second chemin d'envoi subsiste ici.
const { fetchMessages, fetchBookingsHistory } = require('./cron-beds24')
const { sendAlertNotifications } = require('./alert-notify')
// Double ecriture vers la table source de verite `messages` (etape 2 messagerie unifiee).
const { recordMessage } = require('./record-message')
const { estCleMigree } = require('./cles-migrees')
const { estLimiteDeDebit, raisonLimite, echeanceApresLimite } = require('./limite-debit')

// ─── Borne de reprise (les deux chemins) ─────────────────────────────────────
// ⚠ AVANT CETTE DATE, L'AGENT N'A JAMAIS PARLE SUR UN FIL CHANNEX. Du 20 aout au
// 20 septembre 2026, `hasNewerTaskOrConv` prenait l'ECHO du message du voyageur
// (la ligne `conversations` sans `agent_reply` que le webhook Channex et le
// webhook e-mail ecrivent a la reception) pour un traitement : chaque fil etait
// ecarte en silence, sans log ni tache. Mesure en production : 0 reponse IA sur
// Channex en 45 jours, 56 fils sur 58 portant cet echo sur 7 jours.
//
// Le correctif de la garde ROUVRE tous ces fils d'un coup — 30 jours de
// messages, dont des sejours termines. Une reponse IA sur « merci, bonne
// soiree » trois semaines apres le depart n'est pas un rattrapage, c'est une
// nuisance. Decision de Thierry (20 septembre 2026) : on ne reprend que les
// messages POSTERIEURS au deploiement ; les fils reels encore ouverts a cette
// date sont traites a la main depuis la messagerie.
//
// Cette borne ne peut jamais rien ecarter de neuf : tout message futur lui est
// posterieur. Elle ferme le passe, rien d'autre.
// ⚠ DIX MINUTES DE MARGE AVANT LE PUSH. Constat de review : un message arrive
// entre le dernier tick de l'ancien code et le deploiement du nouveau ; borne
// a l'instant exact du push, il tombait entre les deux — perdu, sans log, sur
// un chemin (Beds24) qui n'avait rien. Deux ticks de marge couvrent ce vol ;
// un message vieux de dix minutes n'est pas une reponse tardive.
//
// ⚠ A RETIRER — PAS AVANT LE 21 OCTOBRE 2026, ET EN VERIFIANT BEDS24. Cote
// Channex, `getPropertyMessages` ne lit que 30 jours (JOURS_DE_FIL) : passe ce
// delai, plus rien d'anterieur ne peut lui parvenir. Cote Beds24, `fetchMessages`
// rend les 100 DERNIERS messages du bien, sans borne de date : un bien calme
// peut encore porter septembre en novembre. On retire donc quand les deux
// fenetres ont tourne — et tout tient dans `avantReprise` : une constante, une
// fonction, deux appels.
const REPRISE_DEPUIS = new Date('2026-09-20T21:58:06Z')

// Vrai si le message est anterieur a la borne. Compte ce qu'il ecarte : un
// fil ecarte en silence est exactement le defaut que ce fichier vient de payer.
function avantReprise (guestAt, results) {
  if (!(guestAt < REPRISE_DEPUIS)) return false
  if (results) results.avantReprise = (results.avantReprise || 0) + 1
  return true
}
// Une ligne par bien et par cycle, pas une par fil : lisible, pas bruyante.
function signalerAvantReprise (property, results, avant) {
  const n = (results?.avantReprise || 0) - avant
  if (n > 0) console.log(`[Classify] ${n} fil(s) anterieur(s) a la borne de reprise ignore(s) — ${property.name}`)
}

// ─── Modele de la reponse au voyageur (lot 2b de l'audit GuestFlow) ──────────
// Reglable SANS toucher au code : variable Vercel `GUESTFLOW_MODEL`
// (ex. `claude-sonnet-5-5`), prise en compte au deploiement suivant.
// Absente ou vide → le modele d'HoteSmart (lib/ia/modele.js : Haiku 5.5 depuis
// la decision du 21 novembre 2026). Retour arriere : poser la variable sur
// l'ancien modele et redeployer.
//
// ⚠ LES MODELES NE PRENNENT PAS LES MEMES PARAMETRES. Haiku 4.5 rejette
// `output_config.effort` (400). Les modeles a raisonnement (Haiku 5.5,
// Sonnet 5.5, Opus) placent un bloc `thinking` AVANT le texte — d'ou la lecture
// du premier bloc `text` plus bas — et consomment des tokens de raisonnement :
// sans marge, `max_tokens` couperait le JSON. Effort `low` pour Sonnet et
// Opus : mesure de l'audit du 2 octobre 2026 (Sonnet 5.5 : 0 invention sur 44
// cas reels, ≈ 0,01 $/appel). Haiku 5.5 garde l'effort PAR DEFAUT : c'est
// celui qui a ete mesure au Labo IA (98/99, 6 alertes sur 6) — un effort bas
// serait un autre modele, non eprouve.
const { MODELE: MODELE_PAR_DEFAUT, raisonne, maxTokens } = require('./ia/modele')
function modeleConfigure () {
  return String(process.env.GUESTFLOW_MODEL || '').trim() || MODELE_PAR_DEFAUT
}
// `sortie` : la longueur de la REPONSE attendue, sans le raisonnement — 1000
// pour la reponse a un voyageur ; les suggestions de base de connaissance et
// les reponses pretes en demandent plus. ⚠ La marge du raisonnement s'ajoute
// a CETTE longueur (review du lot Haiku 5.5, constat 2) : un appelant qui
// relevait le plafond par `Math.max(req.max_tokens, 3000)` laissait a
// Haiku 5.5 mille tokens pour reflechir sur douze mois de conversations, et
// la reponse etait coupee.
function requeteClassification (prompt, modele = modeleConfigure(), sortie = 1000) {
  const req = { model: modele, max_tokens: maxTokens(modele, sortie), messages: [{ role: 'user', content: prompt }] }
  if (raisonne(modele) && !/haiku/i.test(modele)) req.output_config = { effort: 'low' }
  return req
}
// ⚠ UNE FAUTE DE FRAPPE DANS VERCEL NE DOIT PAS COUPER L'AGENT. Si le modele
// configure est refuse (400/404 : identifiant inconnu, parametre non supporte),
// on repasse sur Haiku POUR CET APPEL et on le dit dans le bilan du cycle.
// Pas de repli sur une panne de credit : le compte est le meme, Haiku
// echouerait pareil — l'erreur remonte telle quelle (incident facturation).
// Un modele refuse l'est pour le CYCLE (porte par `results`) : on ne re-tente
// pas, et on ne re-signale pas, a chaque fil. Surtout PAS en variable de
// module : sur Fluid Compute l'instance chaude sert les ticks suivants, et un
// 400 isole aurait abandonne le modele configure pendant des heures, sans trace
// (constat de review).
async function appelerModele (prompt, results) {
  const refuses = results ? (results.modelesRefuses = results.modelesRefuses || []) : []
  const voulu = modeleConfigure()
  const modele = refuses.includes(voulu) ? MODELE_PAR_DEFAUT : voulu
  try {
    return await anthropic.messages.create(requeteClassification(prompt, modele))
  } catch (e) {
    const texte = String(e?.message)
    // Pas de repli sur ce que Haiku refuserait aussi : credit, facturation,
    // prompt trop long — ce serait deux appels par fil pour la meme erreur.
    const refuse = (e?.status === 400 || e?.status === 404)
      && !/credit balance|billing|quota|prompt is too long/i.test(texte)
    if (modele === MODELE_PAR_DEFAUT || !refuse) throw e
    refuses.push(voulu)
    console.error(`[Classify] GUESTFLOW_MODEL « ${voulu} » refuse (${e.status}) — repli sur ${MODELE_PAR_DEFAUT}`)
    results?.errors?.push({ context: 'guestflow_model_refuse', modele: voulu, error: texte.slice(0, 200) })
    return await anthropic.messages.create(requeteClassification(prompt, MODELE_PAR_DEFAUT))
  }
}

// Les tâches que la CLASSIFICATION produit — et elle seule. Les autres types
// (`auto_message` des modeles et des codes d'acces, `email_non_rattache`) ne
// disent rien du fil : voir hasNewerTaskOrConv.
// ─── Les trois gardes d'un fil, demandees POUR TOUT LE BIEN ──────────────────
// Mesure du 22 octobre 2026 en production : `biens_channel` porte 76 % des
// requetes du cron, et 129 d'entre elles sont ces trois gardes posees fil par
// fil, toutes les 5 minutes, sur 52 fils — pour decouvrir que 51 n'attendent
// rien. Groupees par bien, elles tiennent en TROIS requetes.
//
// ⚠ LES VALEURS VIENNENT DE `lib/gardes-des-fils.js`, UN MODULE SANS EFFET DE
// BORD. Elles vivaient ici, mais les scripts qui doivent les lire chargeaient
// alors tout ce fichier — donc le client Anthropic et sa cle facturable.
// Constat 15 de la review.
const {
  TYPES_CLASSIFICATION,
  PREFIXE_AUTO,
  FENETRE_CONVERSATIONS,
  FENETRE_TACHES_PAUSE,
  PLAFOND_POSTGREST,
  MOTIF_PAUSE
} = require('./gardes-des-fils')

// Ce qui vaut REPONSE au voyageur : l'hote, ou l'agent. JAMAIS un message de
// modele automatique (`auto` : J-1, arrivee, code d'acces) — decision de
// Thierry du 2 octobre 2026 (constat M2). Une question posee a 10:00 puis
// suivie d'un modele parti a 10:05 attend toujours une reponse.
const REPONSES_HOTE = ['host', 'ai']

// Taille d'un lot d'identifiants dans un `in(...)` : elle borne la longueur de
// l'URL. La troncature, elle, est ecartee autrement — voir la lecture.
const SNAPSHOTS_PAR_LOT = 100

// ─── M2, chemin Beds24 : reconnaitre nos propres envois ──────────────────────
// L'API Beds24 rend tout message sortant en `host` : elle ne sait pas qu'il
// vient d'un de nos modeles. Le cœur, lui, le sait — chaque envoi y est ecrit
// avec `sender: 'auto'` ou `'ai'`. On rapproche par reservation et par texte.
// La signature GuestFlow est ajoutee a l'envoi et absente du cœur : on l'ote.
const normaliserCorps = (t) => String(t || '')
  .replace(/—\s*propulsé par GuestFlow\s*$/i, '')
  .replace(/\s+/g, ' ').trim()
const PLAFOND_INDEX_ENVOIS = 1000
async function nosEnvoisBeds24 (userId, propertyId, { bookingIds = null, results = null } = {}) {
  const index = new Map()
  try {
    const depuis = new Date(Date.now() - 180 * 864e5).toISOString()
    let q = supabase
      .from('messages')
      .select('booking_id, sender, body')
      .eq('user_id', userId)
      .eq('property_id', String(propertyId))
      .eq('direction', 'outbound')
      .in('sender', ['auto', 'ai'])
      .gte('created_at', depuis)
    // ⚠ BORNÉ AUX RÉSERVATIONS DU FIL LU (review 2 de la dette 166, constat 2) :
    // sur 180 jours et tout le bien, un bien actif atteignait le plafond — et
    // l'index devenait non fiable pour de bon, sans bruit.
    if (Array.isArray(bookingIds) && bookingIds.length) q = q.in('booking_id', bookingIds.map(String))
    const { data, error } = await q.order('created_at', { ascending: false }).limit(PLAFOND_INDEX_ENVOIS)
    if (error) throw new Error(error.message)
    for (const m of data || []) index.set(`${m.booking_id}|${normaliserCorps(m.body)}`, m.sender)
    // ⚠ `lisible` : l'index est COMPLET. Au plafond, des envois ont pu tomber
    // hors de la réponse — ils seraient lus comme `host`.
    index.lisible = (data || []).length < PLAFOND_INDEX_ENVOIS
    if (!index.lisible) {
      results?.errors?.push({ context: 'index_envois_beds24', property_id: String(propertyId),
        error: `plafond de ${PLAFOND_INDEX_ENVOIS} lignes atteint` })
    }
  } catch (e) {
    // Sans l'index, un modele reste lu comme `host` : la dette 166 ne ferme
    // alors rien et DÉSARME au lieu d'envoyer (voir `hoteFiable`).
    console.error('[Classify] index des envois automatiques indisponible :', e.message)
    results?.errors?.push({ context: 'index_envois_beds24', property_id: String(propertyId), error: e.message })
  }
  return index
}

// ─── Traitement messages Agent AI pour une propriété ─────────────────────────
// Fetch tous les messages et bookings (6 mois), groupe par booking, ignore ceux
// déjà traités, puis classifie le dernier message guest de chaque thread.
async function processProperty(userId, beds24Key, property, results) {
  // ⚠ LA PORTE QUE J'AVAIS MANQUEE, TROUVEE EN REVIEW LE 10 SEPTEMBRE 2026.
  // J'avais garde `detectBookingChanges` en croyant fermer l'ecriture des
  // snapshots. C'est FAUX : ce chemin-ci est le SECOND writer de
  // `bookings_snapshot` (dette connue au KB, « 2 writers Beds24, source non
  // deterministe ») via `getProvider('beds24').syncBookings`. Les 106 sejours
  // de La bulle repartis sous `209413` passaient donc par ici, et mon
  // correctif ne les arretait pas.
  //
  // Et il ne fait pas que reecrire : `sendViaBeds24` ENVOIE au voyageur,
  // `recordMessage` ecrit `messages`, `agent_tasks` et `conversations` se
  // remplissent sous l'ancienne cle, et un appel Haiku part par thread —
  // 100 messages fetches a chaque cycle. Sa deduplication
  // (`hasNewerTaskOrConv`) filtre sur `agent_tasks`/`conversations` de
  // l'ANCIENNE cle, que le transfert a justement deplaces : elle ne trouve donc
  // rien et tout repasse en classification.
  //
  // ⚠ AUCUNE EMPREINTE DE SEJOUR NE COUVRE CE CHEMIN. `classifyAndHandle` ne
  // lit ni n'ecrit `message_sent_log`. Le repli ouvert de `clesMigrees` n'etait
  // donc pas defendable tant que cette porte restait ouverte.
  if (await estCleMigree(supabase, userId, property.id, 'beds24')) return

  const allMessages = await fetchMessages(beds24Key, property.id, 100)

  // Copies : `allMessages` part tel quel vers `syncMessages`, on ne le mute pas.
  const envois = await nosEnvoisBeds24(userId, property.id,
    { bookingIds: [...new Set(allMessages.map(m => String(m.bookingId)))], results })
  // ⚠ SANS INDEX FIABLE, `host` NE VEUT PLUS DIRE « L'HÔTE » (review 1 de la
  // dette 166, constat 3). Un modèle ou une réponse de l'IA y redevient `host` :
  // « jamais pire » tant que `host` ne faisait que sauter un passage, mais la
  // dette 166 FERME des questions et RETIRE des réponses sur un `host`.
  // ⚠ ET DANS LE DOUTE, ON DÉSARME, ON N'ENVOIE PAS (review 2, constat 2). Couper
  // simplement la règle laissait partir le brouillon que l'hôte venait peut-être
  // de rendre inutile — une lecture en panne qui AUTORISE l'envoi, l'inverse de
  // la règle du lot. Donc, sur ce bien et pour ce passage : aucune question
  // fermée, les brouillons différés dépassés par ce `host` incertain rendus à
  // l'hôte, et un remerciement qui le suit proposé, jamais envoyé.
  const hoteFiable = envois.lisible === true
  const byBooking = {}
  allMessages.forEach(brut => {
    const msg = brut.source === 'host'
      ? { ...brut, source: envois.get(`${brut.bookingId}|${normaliserCorps(brut.message)}`) || 'host' }
      : brut
    if (!byBooking[msg.bookingId]) byBooking[msg.bookingId] = []
    byBooking[msg.bookingId].push(msg)
  })

  const { data: knowledge } = await supabase
    .from('knowledge')
    .select('*')
    .eq('user_id', userId)
    .eq('property_id', String(property.id))
  // Les replis du bien : l'IA lit ce que le voyageur recevrait (adresse de la
  // fiche, horaires synchronises) — spec Accueil du voyageur, S3.
  const knowledgeText = buildKnowledgeText(knowledge || [], { replis: replisDuBien(property) })

  // Fenetre VOLONTAIREMENT plus large que celle de lib/cron-bookings.js
  // (-1j/+90j) : arrivalFrom -6 mois, SANS borne haute. Une reservation prise
  // tres en avance etait sinon detectee avec des mois de retard — le prestataire
  // n'apprenait le sejour qu'a l'approche de la date.
  //
  // Deux gardes rendent cet elargissement sur : la garde d'anciennete de
  // lib/booking-changes.js (aucun evenement pour un sejour termine depuis plus
  // de 7 jours) borne le passe, et le drapeau initialImport
  // (lib/bookings-snapshot.js) empeche qu'un premier import massif ne distribue
  // quoi que ce soit. Sans elles, cette fenetre produirait un envoi de masse.
  const bookingsData = await fetchBookingsHistory(beds24Key, property.id, 6)
  const bookingsMap = {}
  bookingsData.forEach(b => { bookingsMap[String(b.id)] = b })

  // ETAPE 3 : persister les messages entrants guest Beds24 dans `messages`
  // (idempotence base via provider_msg_id). Reutilise allMessages + bookingsMap
  // deja en memoire -> aucun fetch Beds24 supplementaire. Independant de la
  // classification ci-dessous ; fail-safe (syncMessages ne throw pas).
  const { getProvider } = require('./channels')
  await getProvider('beds24').syncMessages({
    userId,
    propertyId: property.id,
    messages: allMessages,
    bookingsMap
  })
  // ETAPE 4a : persister les reservations Beds24 dans bookings_snapshot (metadonnees
  // guestName/dates/statut/ota pour l'endpoint de lecture). Reutilise bookingsData
  // deja en memoire -> aucun fetch supplementaire. Fail-safe.
  await getProvider('beds24').syncBookings({
    userId,
    propertyId: property.id,
    // Ne persister que les bookings du bien courant : fetchBookingsHistory ne
    // filtre pas par bien (contrairement a fetchBookings), donc bookingsData
    // contient toutes les proprietes. Meme champ que le filtre de cron-arrival-code.
    bookings: bookingsData.filter(b => String(b.propertyId || b.propId) === String(property.id))
  })

  let processed = 0
  const avantRepriseInitial = results?.avantReprise || 0
  for (const [bookingId, msgs] of Object.entries(byBooking)) {
    try {
      // Déduplication robuste : bloque si une tâche existe déjà (N'IMPORTE QUEL
      // status : pending, pending_validation, done, ignored) créée APRÈS le
      // dernier message guest du thread. Autrement dit : on ne crée une
      // nouvelle tâche que s'il y a un vrai nouveau message guest depuis la
      // dernière tâche créée.
      //
      // ATTENTION : ne JAMAIS utiliser .maybeSingle() ici — il lève une erreur
      // silencieuse si plusieurs lignes existent, ce qui a causé ~107 doublons.
      //
      // Même logique appliquée à la table conversations pour couvrir le cas où
      // une réponse a été envoyée (mode auto) mais aucune tâche créée.
      const lastGuestMsg = [...msgs]
        .filter(m => m.source === 'guest')
        .sort((a, b) => new Date(b.time) - new Date(a.time))[0]
      if (!lastGuestMsg) continue
      const lastGuestTime = new Date(lastGuestMsg.time)
      // Le passe est ferme sur ce chemin aussi. Beds24 n'etait pas muet, mais
      // la garde des taches vient de changer (elle ne compte plus
      // `auto_message`) : un fil que cette tache seule faisait taire ne doit
      // pas recevoir une reponse tardive. Mesure du 20 septembre sur `messages`
      // (30 jours) : aucun fil dans ce cas — mais `fetchMessages` lit les 100
      // derniers, sans date, et peut remonter plus loin. La borne est la ceinture.
      if (avantReprise(lastGuestTime, results)) continue

      await fermerTachesPause(userId, property.id, bookingId, msgs, results)
      // Dette 166 : la réponse de l'hôte ferme les questions et retire les
      // réponses de l'IA en attente. Avant les gardes, comme la pause.
      await fermerApresReponseHote(userId, property.id, bookingId, msgs, results, { incertain: !hoteFiable })

      if (await hasNewerTaskOrConv(userId, property.id, bookingId, lastGuestTime)) continue

      // Skip si le dernier message du thread est du host (on n'a plus rien à
      // traiter jusqu'à ce que le guest réponde).
      const lastMsg = [...msgs].sort((a, b) => new Date(b.time) - new Date(a.time))[0]
      if (REPONSES_HOTE.includes(lastMsg.source)) continue

      const booking    = bookingsMap[String(bookingId)]
      const guestName  = booking ? `${booking.firstName || ''} ${booking.lastName || ''}`.trim() : 'Voyageur'
      const guestPhone = booking?.phone || booking?.mobile || ''
      const arrival    = booking?.arrival || ''
      const departure  = booking?.departure || ''
      // OTA pour la double ecriture messages (affichage). Brut provider, la
      // normalisation marque blanche se fera a l'affichage (etape 4).
      const ota        = booking ? (booking.channel || booking.apiSource || booking.referer || null) : null

      const handled = await classifyAndHandle(
        userId, beds24Key, property, bookingId,
        guestName, guestPhone, arrival, departure,
        msgs, knowledgeText, results, ota,
        // Le booking BRUT de l'API Beds24 : il porte `channel`/`apiSource`, ce
        // dont `canalPour` a besoin pour reconnaitre un fil OTA.
        booking ? { id: bookingId, ...booking } : { id: bookingId },
        { hoteFiable }
      )
      if (handled) processed++

    } catch (err) {
      console.error(`[Classify] Erreur booking ${bookingId}:`, err.message)
      results.errors.push({ booking_id: bookingId, error: err.message })
    }
  }

  signalerAvantReprise(property, results, avantRepriseInitial)
  results.totalMessages += processed
  results.properties.push({
    property_id: property.id,
    property_name: property.name,
    processed
  })
}

// ─── Classification et traitement intelligent ────────────────────────────────
// 4 types : sympathy / info_known / info_unknown / intervention
// → sympathy + info_known : auto_reply (direct en mode auto, validation en test)
// Charge les consignes de prompting de l hote.
// Retourne { global: string, propertyOverride: string }.
// Les globales s appliquent a tous les biens, l override du bien prime en
// cas de conflit (passe tel quel a Claude Haiku dans le prompt).
async function loadPromptingInstructions(userId, propertyId) {
  const { supabase } = require('./cron-shared')

  const { data: globalRow } = await supabase
    .from('agent_prompting')
    .select('instructions')
    .eq('user_id', userId)
    .is('property_id', null)
    .maybeSingle()

  const { data: propertyRow } = await supabase
    .from('agent_prompting')
    .select('instructions')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .maybeSingle()

  return {
    global: (globalRow?.instructions || '').trim(),
    propertyOverride: (propertyRow?.instructions || '').trim()
  }
}

// → info_unknown + intervention : tâche To-do
// Traitement messages IA pour un bien Channex. Parallele a processProperty (Beds24),
// mais source messages = getPropertyMessages (table `messages` du coeur) et source bookings =
// bookings_snapshot. beds24Key=null : l envoi route deja sur property.provider.
async function processChannelPropertyMessages(userId, property, results) {
  const { getProvider } = require('./channels')
  const provider = getProvider('channex')
  // ⚠ `userId` EST OBLIGATOIRE : la lecture est indexee sur la cle PROVIDER,
  // qui n'a aucune unicite globale. Sans lui, le fil d'un hote pourrait etre
  // servi a l'agent d'un autre.
  const msgs = await provider.getPropertyMessages({ userId, providerPropertyId: property.id })
  const byBooking = {}
  msgs.forEach(m => {
    const bid = m.bookingId || 'unknown'
    if (!byBooking[bid]) byBooking[bid] = []
    byBooking[bid].push({ source: m.sender, message: m.message, time: m.time, threadId: m.threadId || null })
  })
  const { data: knowledge } = await supabase
    .from('knowledge').select('*')
    .eq('user_id', userId).eq('property_id', String(property.id))
  const knowledgeText = buildKnowledgeText(knowledge || [], { replis: replisDuBien(property) })
  // ⚠ LA LECTURE DU COEUR EST BORNEE PAR LES FILS EN MAIN, ET CLOISONNEE PAR
  // COMPTE. Elle demandait TOUT l'historique du bien — `eq('property_id')`
  // seul, sans `user_id`, sans fenetre, sans limite, et sans lire `error`.
  // Trois defauts dans une requete :
  //   · PostgREST coupe a 1000 lignes SANS ERREUR. Mesure du 22 octobre 2026
  //     en production : La bulle 827 lignes, Coeur de vie 23 651. A 173 lignes
  //     du plafond — et ce qui disparaitrait d'abord est le nom, l'arrivee et
  //     le depart passes au modele, donc la « liste faussement vide » que ce
  //     fichier a deja payee deux fois.
  //   · `property_id` est une cle PROVIDER, sans aucune unicite globale. Sans
  //     `user_id`, le snapshot d'un AUTRE compte portant la meme cle pouvait
  //     nommer le voyageur de celui-ci. C'est le defaut que la review du
  //     20 septembre 2026 a ferme sur le pre-scan `conversations`, resté ouvert
  //     ici.
  //   · une lecture tombee rendait `snaps` null — donc un fil sans nom ni
  //     dates, donc un prompt appauvri, donc une reponse au voyageur fondee
  //     sur rien. Un `null` silencieux n'est pas « aucune reservation ».
  // On ne demande donc que les reservations des fils en main (au plus
  // MESSAGES_MAX identifiants, quelques dizaines en pratique).
  //
  // ⚠ ET L'ECHEC NE REMONTE PAS : IL ARRETE LA CLASSIFICATION, PAS LE BIEN.
  // L'appelant enveloppe `processMessageTemplates`, cette fonction ET les codes
  // d'acces dans un SEUL `try` : une exception ici emporterait
  // `processArrivalCodes`, donc le PIN du voyageur. C'est l'incident du
  // 10 septembre 2026, et l'en-tete de `lib/cron-channel-props.js` le dit —
  // une surveillance qui tombe ne doit jamais couter un code d'acces.
  // ⚠ DEUX LISTES, ET C'ETAIT LE CONSTAT 1 DE LA REVIEW.
  // `idsDesFils` sert la lecture du COEUR : un fil sans identifiant de
  // reservation ('unknown', un e-mail non rattache) n'a pas de snapshot a
  // chercher. Mais les GARDES, elles, doivent le couvrir : `classifyAndHandle`
  // ecrit bel et bien `agent_tasks.book_id = 'unknown'`, et la boucle plus bas
  // traite ce fil comme les autres. L'exclure des gardes groupees faisait
  // repondre « pas encore traite » a CHAQUE cycle — donc reclassification IA
  // toutes les 5 minutes (la regression « FIX CONSO TOKENS, ~3500 appels/jour »
  // deja payee) et, en Mode Auto, un SECOND message au meme voyageur. C'est
  // exactement le verdict invente que l'en-tete de `chargerLesGardesDesFils`
  // interdit, introduit par la porte d'a cote.
  const idsDesGardes = Object.keys(byBooking)
  const idsDesFils = idsDesGardes.filter(b => b && b !== 'unknown')
  const snapMap = {}
  // ⚠ « FICHE ILLISIBLE » N'ARRETE QUE LA CLASSIFICATION, PAS LA BOUCLE.
  // Constat 11 : mon premier correctif rendait la main tout de suite, ce qui
  // emportait AUSSI la fermeture des taches « recu pendant la pause » — une
  // decision du 9 octobre 2026 qui ne lit ni snapshot ni fiche, seulement le
  // fil et `agent_tasks`. L'hote repondait au voyageur et sa tache restait
  // ouverte dans « A valider ». On traverse donc la boucle, on ferme ce qui
  // doit l'etre, et on s'arrete avant le modele.
  let ficheIllisible = false
  for (let i = 0; i < idsDesFils.length; i += SNAPSHOTS_PAR_LOT) {
    const lot = idsDesFils.slice(i, i + SNAPSHOTS_PAR_LOT)
    const { data: snaps, error: eSnap } = await supabase
      .from('bookings_snapshot').select('booking_id, snapshot')
      .eq('user_id', userId)
      .eq('property_id', String(property.id))
      .in('booking_id', lot)
    if (eSnap) {
      console.error(`[ChannelClassify] bookings_snapshot illisible pour ${property.id} :`, eSnap.message)
      results?.errors?.push({ context: 'classify_snapshots', property_id: String(property.id), error: eSnap.message })
      ficheIllisible = true
      break
    }
    // ⚠ ON CONSTATE CE QU'ON PEUT CONSTATER, PAS CE QUI RASSURE. Ma premiere
    // version comparait au plafond de PostgREST (1000) : avec un lot de 100
    // identifiants et l'unicite `(user_id, booking_id)` de `bookings_snapshot`,
    // ce seuil est ARITHMETIQUEMENT inatteignable — du code mort qui donnait
    // l'impression que la classe de defauts etait fermee partout (constat 9).
    // Ce qui se verifie vraiment, c'est l'hypothese : plus de lignes que
    // d'identifiants demandes voudrait dire que l'unicite ne tient pas, et la
    // suite ne serait plus fiable.
    if ((snaps || []).length > lot.length) {
      console.error(`[ChannelClassify] bookings_snapshot : ${snaps.length} lignes pour ${lot.length} identifiants (${property.id}) — classification abandonnee`)
      results?.errors?.push({ context: 'classify_snapshots_en_double', property_id: String(property.id), error: `${snaps.length} lignes pour ${lot.length} identifiants` })
      ficheIllisible = true
      break
    }
    ;(snaps || []).forEach(sn => { snapMap[String(sn.booking_id)] = sn.snapshot || {} })
  }
  // ⚠ PLUS DE PRE-SCAN « derniere reponse par booking » ICI. Il lisait
  // `conversations` sur la seule cle PROVIDER du bien, SANS `user_id` — or
  // cette cle n'a aucune unicite globale (voir plus haut) : la reponse d'un
  // AUTRE compte sur la meme cle faisait taire ce fil-ci. Constat de review du
  // 20 septembre 2026. Depuis que `hasNewerTaskOrConv` ne compte que les
  // conversations AVEC reponse, elle pose exactement la meme question, filtree
  // par compte : le pre-scan ne pouvait plus que la contredire.
  // Les trois gardes du bien, d'un coup. `null` = la lecture groupee n'a pas
  // abouti, et chaque fil repose alors sa question lui-meme : le repli est le
  // code d'avant ce lot, pas une absence de garde.
  const gardes = await chargerLesGardesDesFils(userId, String(property.id), idsDesGardes, results)

  let processed = 0
  const avantRepriseInitial = results?.avantReprise || 0
  for (const [bookingId, threadMsgs] of Object.entries(byBooking)) {
    try {
      // ⚠ LE DERNIER MESSAGE DU VOYAGEUR, PAS LE DERNIER MESSAGE TOUT COURT.
      // Tant que `getPropertyMessages` etiquetait tout en 'guest', les deux
      // revenaient au meme et ce `reduce` sans filtre etait juste par accident.
      // Depuis qu'il rend le vrai sens, prendre le maximum sur TOUS les messages
      // ferait passer une reponse de l'hote pour une sollicitation du voyageur :
      // `hasNewerTaskOrConv` comparerait une tache a l'heure de NOTRE reponse, et
      // la garde se relacherait au lieu de se resserrer.
      const lastGuestTime = threadMsgs.reduce(
        (mx, m) => (m.source === 'guest' && m.time && m.time > mx ? m.time : mx), '')
      // Un fil ou le voyageur n'a jamais rien ecrit n'attend rien de nous.
      if (!lastGuestTime) continue
      const guestAt = new Date(lastGuestTime)
      // Voir REPRISE_DEPUIS : le passe est ferme, on ne reprend pas.
      if (avantReprise(guestAt, results)) continue

      // Une reponse (hote ou agent) est partie apres un message recu en pause :
      // la tache « reçu pendant la pause » se ferme d'elle-meme (decision de
      // Thierry du 9 octobre 2026). AVANT les gardes : elles sortent sans voir
      // la reponse.
      await fermerTachesPause(userId, property.id, bookingId, threadMsgs, results, gardes)
      // Dette 166 : meme place, meme raison — les gardes sortent sans voir la
      // reponse de l'hote. Une lecture par fil SEULEMENT si l'hote a repondu
      // dans les deux dernieres heures.
      await fermerApresReponseHote(userId, property.id, bookingId, threadMsgs, results)

      // La fiche du voyageur n'a pas pu etre lue : on ne batit pas un prompt
      // sur un nom et des dates absents. La fermeture ci-dessus, elle, a eu
      // lieu — elle n'en dependait pas.
      if (ficheIllisible) continue

      // FIX CONSO TOKENS (aout 2026) : le chemin Channex n'avait AUCUNE garde
      // basee sur les taches — seulement les reponses envoyees. Les threads
      // info_unknown/sympathy-test ne creent jamais de reponse, donc ils
      // etaient reclassifies par l'IA a CHAQUE tick (~3500 appels/jour
      // inutiles), le doublon n'etant detecte qu'APRES l'appel via
      // pendingTaskExists. On applique ici la MEME garde temporelle que le
      // chemin Beds24 : tache de classification ou conversation avec reponse
      // creee apres le dernier message guest -> thread deja traite, skip AVANT
      // tout appel IA.
      if (await hasNewerTaskOrConv(userId, property.id, bookingId, guestAt, gardes)) continue

      // ⚠ LA GARDE QUI EMPECHE DE REPONDRE DEUX FOIS — ET QUI ETAIT MORTE.
      // Si le dernier message du fil vient de l'hote, il n'y a rien a traiter
      // jusqu'a la prochaine sollicitation du voyageur. Cette regle existait et
      // etait juste, mais `getPropertyMessages` etiquetait TOUT en 'guest' :
      // elle ne pouvait pas se declencher pour un bien Channex. Concretement,
      // Thierry repondait depuis l'app Airbnb, l'agent ne le voyait pas, et
      // pouvait repondre une seconde fois au meme voyageur.
      // Depuis que le coeur porte les deux sens (import des messages de l'hote,
      // 14 septembre 2026), elle mord vraiment.
      const lastMsg = [...threadMsgs].sort((a, b) => new Date(b.time) - new Date(a.time))[0]
      if (lastMsg && REPONSES_HOTE.includes(lastMsg.source)) continue

      const snap = snapMap[bookingId] || {}
      const guestName = [snap.firstName, snap.lastName].filter(Boolean).join(' ') || 'Voyageur'
      const arrival = snap.arrival || ''
      const departure = snap.departure || ''
      const ota = snap.source || null
      const handled = await classifyAndHandle(
        userId, null, property, bookingId,
        guestName, '', arrival, departure,
        threadMsgs, knowledgeText, results, ota,
        // Le snapshot du cœur : `source` et `guestEmail` en viennent.
        { id: bookingId, ...snap },
        // Dette 169 : relire ce fil chez le partenaire avant d'appeler le
        // modèle. La fonction n'est appelée que si un lot attend vraiment.
        // Gardent le comportement d'avant : un fil sans réservation ('unknown'),
        // qui n'a pas de lecture ciblée au cœur ; un connecteur sans
        // `relireFil` ; et une résa DIRECTE dont aucun message ne porte
        // d'identifiant de fil — l'e-mail (`api/inbound-email.js`) n'est pas un
        // fil Channex, la spec ne la vise pas (review 1, constat 2 : elle
        // attendait 10 minutes son premier classement). Voir `relecteurPour`.
        { relireFil: relecteurPour({ provider, userId, property, bookingId, ota, snap, threadMsgs, results }) }
      )
      if (handled) processed++
    } catch (err) {
      console.error('[ChannelClassify] Erreur booking ' + bookingId + ':', err.message)
      results.errors.push({ booking_id: bookingId, error: err.message })
    }
  }
  signalerAvantReprise(property, results, avantRepriseInitial)
  results.totalMessages += processed
}

// Les trois gardes du bien, en trois requetes.
//
// Rend `{ tache, reponse, pause }` — trois Map sur `book_id` — ou `null` si la
// lecture groupee n'a pas abouti.
//
// ⚠ `null` VEUT DIRE « RETOURNE A LA LECTURE PAR FIL », JAMAIS « AUCUNE
// GARDE ». C'est la condition posee par Thierry, et c'est la seule qui compte
// sur ce chemin : une garde qui repond « pas encore traite » faute d'avoir lu
// fait repondre l'IA UNE SECONDE FOIS au meme voyageur. Le cout d'un repli est
// 129 requetes sur un cycle ; le cout d'un verdict invente est un message de
// trop chez le voyageur.
//
// ⚠ ET LE REPLI SE COMPTE. Sans compteur, un repli permanent — fonction absente
// apres un retour arriere de migration, droits non accordes — serait invisible :
// le cron tournerait juste, et plus cher, sans que rien ne le dise. `results`
// porte le motif, et la mesure du cout le montre au classement.
async function chargerLesGardesDesFils (userId, propertyId, bookIds, results) {
  const vide = { tache: new Map(), reponse: new Map(), pause: new Map() }
  if (!bookIds.length) return vide
  const commun = {
    p_user_id: userId,
    p_property_id: String(propertyId),
    p_book_ids: bookIds
  }
  let t, r, p
  try {
    ;[t, r, p] = await Promise.all([
      supabase.rpc('cron_derniere_tache_classif', { ...commun, p_types: TYPES_CLASSIFICATION }),
      supabase.rpc('cron_derniere_reponse_hote', { ...commun, p_prefixe_auto: PREFIXE_AUTO, p_fenetre: FENETRE_CONVERSATIONS }),
      supabase.rpc('cron_taches_pause_ouvertes', { ...commun, p_motif: MOTIF_PAUSE, p_fenetre: FENETRE_TACHES_PAUSE })
    ])
  } catch (e) {
    console.error('[ChannelClassify] gardes groupees : appel tombe, retour a la lecture par fil —', e.message)
    if (results) results.gardesParFil = (results.gardesParFil || 0) + 1
    return null
  }
  const echec = t.error || r.error || p.error
  if (echec) {
    console.error('[ChannelClassify] gardes groupees illisibles, retour a la lecture par fil —', echec.message)
    if (results) results.gardesParFil = (results.gardesParFil || 0) + 1
    return null
  }
  // ⚠ UNE SEULE DES TROIS PEUT ETRE TRONQUEE, ET L'EN-TETE DE LA MIGRATION
  // AFFIRMAIT LE CONTRAIRE. Constat 2 : les deux gardes « derniere » rendent
  // une ligne par reservation (`distinct on`, `limit 1`), donc au plus autant
  // de lignes qu'on a demande d'identifiants. `cron_taches_pause_ouvertes`,
  // elle, rend jusqu'a FENETRE_TACHES_PAUSE lignes PAR reservation : 300 fils
  // porteurs de taches de pause font 6000 lignes, et PostgREST en rend 1000
  // SANS ERREUR. Les taches des fils tombes hors de la reponse ne se
  // fermeraient jamais, alors que l'hote a repondu.
  // On CONSTATE donc le plafond, et on retombe sur la lecture par fil — qui,
  // elle, demande fil par fil et ne peut pas etre coupee.
  // ⚠ ET LE REPLI EST PARTIEL, PAS TOTAL (re-review). Mon premier correctif
  // jetait les TROIS gardes des que celle des taches de pause touchait le
  // plafond — y compris les deux dont le meme bloc explique qu'elles ne
  // peuvent pas etre tronquees. Or 50 fils x 20 taches de pause font 1000
  // lignes, et une tache de pause ne se ferme QUE si l'hote repond : un bien
  // peut y stationner. Il aurait alors paye les 3 requetes par fil pour
  // toujours — la regression meme que ce lot existe pour supprimer, et sur
  // 300 fils au lieu de 52. Seule la garde coupee retombe par fil.
  const pauseTronquee = (p.data || []).length >= PLAFOND_POSTGREST
  if (pauseTronquee) {
    console.error(`[ChannelClassify] cron_taches_pause_ouvertes au plafond (${PLAFOND_POSTGREST} lignes pour ${bookIds.length} fils) — SEULE cette garde retombe par fil`)
    if (results) results.gardesPauseParFil = (results.gardesPauseParFil || 0) + 1
  }
  // Les deux autres ne peuvent pas depasser le nombre d'identifiants demandes.
  // Si elles le font, l'hypothese « une ligne par reservation » est fausse et
  // on ne batit rien dessus.
  for (const [nom, r2] of [['cron_derniere_tache_classif', t], ['cron_derniere_reponse_hote', r]]) {
    if ((r2.data || []).length > bookIds.length) {
      console.error(`[ChannelClassify] ${nom} rend ${r2.data.length} lignes pour ${bookIds.length} fils — retour a la lecture par fil`)
      if (results) results.gardesParFil = (results.gardesParFil || 0) + 1
      return null
    }
  }

  // `pause: null` dit « celle-la, demande-la fil par fil ».
  const gardes = { tache: new Map(), reponse: new Map(), pause: pauseTronquee ? null : new Map() }
  ;(t.data || []).forEach(x => gardes.tache.set(String(x.book_id), x.created_at))
  ;(r.data || []).forEach(x => gardes.reponse.set(String(x.book_id), x.created_at))
  if (gardes.pause) {
    ;(p.data || []).forEach(x => {
      const cle = String(x.book_id)
      if (!gardes.pause.has(cle)) gardes.pause.set(cle, [])
      gardes.pause.get(cle).push({ id: x.id, created_at: x.created_at })
    })
  }
  return gardes
}

// Garde temporelle COMMUNE (Beds24 + Channex) : une tache (N'IMPORTE QUEL status)
// ou une conversation AVEC REPONSE a-t-elle ete creee APRES le dernier message
// guest du thread ? Si oui -> le thread est deja traite, on skip AVANT tout
// appel IA (economie tokens).
// ATTENTION : limit(1) + order desc, JAMAIS maybeSingle (piege historique ~107 doublons).
//
// ⚠ UNE CONVERSATION SANS `agent_reply` N'EST PAS UN TRAITEMENT. Les webhooks
// entrants (Channex, e-mail) ecrivent une ligne `conversations` vide a la
// reception de chaque message du voyageur, datee de la RECEPTION — donc
// toujours apres l'instant du message lui-meme. Lue sans ce filtre, la garde
// prenait cet echo pour une reponse et rendait l'agent muet sur tout le chemin
// Channex (constat du 20 septembre 2026, un mois apres sa pose). Seule une
// ligne qui porte une reponse — IA, auto ou manuelle — dit que le fil a ete
// traite.
//
// ⚠ ET UNE TACHE `auto_message` NON PLUS. Meme constat, meme review : les
// modeles (J-1, arrivee, depart) et les codes d'acces deposent en Mode Test
// une tache `auto_message` a valider — et `processMessageTemplates` tourne dans
// le MEME cycle, juste avant la classification. Un modele du a 10:05 aurait
// fait taire la question posee a 10:00, sans log. Ne comptent que les taches
// que la classification a elle-meme produites.
async function hasNewerTaskOrConv(userId, propertyId, bookingId, lastGuestTime, gardes = null) {
  // Lecture groupee disponible : la MEME question, deja posee pour tout le bien.
  // Les deux branches rendent le meme verdict — c'est ce que
  // `scripts/parite-gardes-des-fils.js` verifie sur les fils REELS.
  if (gardes) {
    const t = gardes.tache.get(String(bookingId))
    if (t && new Date(t) >= lastGuestTime) return true
    const r = gardes.reponse.get(String(bookingId))
    if (r && new Date(r) >= lastGuestTime) return true
    return false
  }

  const { data: recentTasks } = await supabase
    .from('agent_tasks')
    .select('id, created_at')
    .eq('user_id', userId)
    .eq('book_id', String(bookingId))
    .eq('property_id', String(propertyId))
    .in('task_type', TYPES_CLASSIFICATION)
    .order('created_at', { ascending: false })
    .limit(1)
  if (recentTasks && recentTasks.length > 0) {
    if (new Date(recentTasks[0].created_at) >= lastGuestTime) return true
  }

  // ⚠ ET UNE LIGNE `[AUTO: …]` NON PLUS (M2, decision de Thierry du
  // 2 octobre 2026). En Mode Auto, chaque modele envoye (J-1, arrivee, code)
  // ecrit une conversation `guest_message: '[AUTO: <event>]'` AVEC agent_reply :
  // une question posee a 10:00 puis suivie du J-1 a 10:05 etait tenue pour
  // repondue, sans log. Un modele automatique n'est jamais une reponse.
  // Filtre cote JS, sur les plus recentes : les modeles sont rares par fil.
  const { data: recentConv } = await supabase
    .from('conversations')
    .select('id, created_at, guest_message')
    .eq('user_id', userId)
    .eq('book_id', String(bookingId))
    .eq('property_id', String(propertyId))
    .not('agent_reply', 'is', null)
    .order('created_at', { ascending: false })
    // ⚠ LES MEMES VALEURS QUE LA BRANCHE GROUPEE, PAS DES LITTERAUX.
    // Constat 3 : la fenetre et le prefixe etaient ecrits en dur ici alors que
    // les fonctions SQL les recevaient en parametres. Changer l'une des deux
    // valeurs faisait diverger les deux branches — donc, selon laquelle tourne,
    // l'agent repondait ou se taisait, sans qu'un test rougisse.
    .limit(FENETRE_CONVERSATIONS)
  const derniereReponse = (recentConv || []).find(c => !String(c.guest_message || '').startsWith(PREFIXE_AUTO))
  if (derniereReponse && new Date(derniereReponse.created_at) >= lastGuestTime) return true

  return false
}

// Garde d'unicite (ceinture+bretelles, EN COMPLEMENT de la garde temporelle) :
// une tache active (pending/pending_validation) de meme book_id + type existe-t-elle deja ?
// Robuste quel que soit le parsing de date. Fail-safe : en cas d'erreur SELECT, on
// ne bloque pas (false) -> on retombe sur la garde temporelle existante.
// `depuis` : seules comptent les taches du lot en cours (posterieures a la
// derniere reponse de l'hote). Sans cette borne, une escalade d'un lot DEJA
// repondu bloquait l'insertion de la tache du nouveau lot — le piege M1.
async function pendingTaskExists(userId, propertyId, bookingId, taskType, depuis = null) {
  try {
    let q = supabase
      .from('agent_tasks')
      .select('id')
      .eq('user_id', userId)
      .eq('property_id', String(propertyId))
      .eq('book_id', String(bookingId))
      .eq('task_type', taskType)
      .in('status', ['pending', 'pending_validation'])
    if (depuis) q = q.gte('created_at', depuis)
    const { data } = await q.limit(1)
    return !!(data && data.length)
  } catch (e) {
    console.error('[Classify] pendingTaskExists echec:', e.message)
    return false
  }
}

// ─── Etat REEL des envois automatiques (lot 2a de l'audit GuestFlow) ─────────
// Le modele DEDUISAIT de l'historique si les codes etaient partis. Deux fois en
// production il a ecrit « les codes vous ont ete envoyes, vous pouvez entrer »
// alors que rien n'etait parti — un voyageur a attendu devant la porte.
//
// ⚠ `message_sent_log` EST UN ANTI-DOUBLON, PAS UNE PREUVE D'ENVOI (constat de
// review). Il est ecrit aussi en Mode Test, au moment ou la tache « a valider »
// est creee, et quand le code n'a PAS pu partir (« envoi impossible, a
// transmettre manuellement »). Le lire seul affichait « ENVOYE » pour un code
// jamais parti : l'incident, reproduit par son correctif.
// Donc la TACHE `auto_message` du modele, si elle existe, decide :
//   pending_validation → non envoye, en attente de l'hote ;
//   envoi impossible   → non envoye, l'hote doit le transmettre ;
//   envoi incertain    → coupure PENDANT l'envoi : PEUT-ETRE recu (dette 144) ;
//   ignored            → non envoye, ecarte par l'hote (sauf un envoi
//                        incertain : l'hote a seulement refuse de le RENVOYER) ;
//   done               → traite par l'hote (validation ou « Traite » : l'envoi
//                        n'est pas garanti, et on le dit).
// Sans tache, une ligne de journal vaut « marque envoye par le systeme » — pas
// davantage : un echec OTA apres l'ecriture du journal reste invisible ici.
const LIBELLES_MODELES = {
  booking_confirmed: 'Confirmation de réservation',
  arrival: 'Message avant l\'arrivée',
  menage_done: 'Code d\'accès (envoyé quand le ménage est terminé)',
  departure: 'Message de départ'
}
// Les marqueurs `guest_message` des taches auto_message, par type de modele.
// Ceux du code d'acces non abouti viennent de leur ecrivain : recopies ici, un
// marqueur neuf serait ignore sans un mot, et l'agent dirait « marqué envoyé ».
const { MARQUEUR_CODE_IMPOSSIBLE, MARQUEUR_CODE_INCERTAIN } = require('./marqueurs-code-acces')
const MARQUEURS_TACHE = {
  menage_done: ['[AUTO: menage_done]', '[AUTO: arrival_code]', MARQUEUR_CODE_IMPOSSIBLE, MARQUEUR_CODE_INCERTAIN]
}
// ⚠ UN ENVOI INCERTAIN N'EST NI « ENVOYÉ » NI « NON ENVOYÉ » (dette 144). Dire
// « NON ENVOYÉ » faisait annoncer au voyageur un code qu'il avait peut-etre
// deja ; dire « envoyé », lui faire chercher un message qu'il n'a peut-etre
// pas. L'agent ne tranche donc pas, et un voyageur qui dit ne pas l'avoir
// recu est cru — meme regle que pour un message marque envoye.
// ⚠ LE FAIT AVANT LA CONSIGNE (review 1, constat 2) : la mention de la
// proposition ecartee se place AVANT, et elle reste un fait (« écartée ») —
// pas une intention prêtée a l'hote, qui a pu donner le code par telephone.
const CONSIGNE_CODE_INCERTAIN = 'coupure pendant l\'envoi automatique, le voyageur l\'a peut-être reçu. '
  + 'N\'affirme ni qu\'il est parti ni qu\'il ne l\'est pas ; s\'il dit ne pas l\'avoir reçu, c\'est une intervention'
const ETAT_CODE_INCERTAIN = `ENVOI INCERTAIN — ${CONSIGNE_CODE_INCERTAIN}`
const ETAT_CODE_INCERTAIN_ECARTE = `ENVOI INCERTAIN (proposition de renvoi écartée par l'hôte) — ${CONSIGNE_CODE_INCERTAIN}`
const incertaine = (x) => x.guest_message === MARQUEUR_CODE_INCERTAIN
const heureParis = (iso) => new Date(iso).toLocaleString('fr-FR', {
  timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
})
// Les taches ne portent pas de template_id : deux modeles du meme type (deux
// serrures, deux `menage_done`) lisent les memes. On retient donc l'etat le
// PLUS PRUDENT : une tache en attente ou ecartee l'emporte sur une tache
// traitee. Pas d'heure pour « traite » : `updated_at` n'est pas tenu par la
// messagerie, elle aurait affiche l'heure de creation (constat de review).
function etatDuModele (eventType, envoye, taches) {
  const marqueurs = MARQUEURS_TACHE[eventType] || [`[AUTO: ${eventType}]`]
  const siennes = taches.filter(x => marqueurs.includes(x.guest_message))
  const enAttente = siennes.filter(x => x.status === 'pending_validation' || x.status === 'pending')
  const ecartees = siennes.filter(x => x.status === 'ignored')
  // ⚠ UN « NON ENVOYÉ » SÛR L'EMPORTE SUR UN ENVOI INCERTAIN, QUEL QUE SOIT
  // SON STATUT (review 1, constat 1) : deux modeles de code, l'un coupe
  // pendant l'envoi (en attente), l'autre refuse puis ecarte par l'hote — le
  // second n'est sûrement pas parti, et l'agent doit le savoir. Sans tache
  // incertaine, l'ordre d'avant est inchange : en attente, puis ecartee.
  const attenteSure = enAttente.filter(x => !incertaine(x))
  if (attenteSure.length) {
    return attenteSure.some(x => x.guest_message === MARQUEUR_CODE_IMPOSSIBLE)
      ? 'NON ENVOYÉ — envoi automatique impossible, l\'hôte doit le transmettre lui-même'
      : 'NON ENVOYÉ — en attente de validation par l\'hôte'
  }
  if (ecartees.some(x => !incertaine(x))) return 'NON ENVOYÉ — écarté par l\'hôte'
  if (enAttente.length) return ETAT_CODE_INCERTAIN
  // Ecarter la proposition d'un envoi incertain, c'est refuser de le RENVOYER :
  // ce n'est pas « non envoyé ».
  if (ecartees.length) return ETAT_CODE_INCERTAIN_ECARTE
  if (siennes.some(x => x.status === 'done')) return 'traité par l\'hôte (envoi non garanti)'
  return envoye ? `marqué envoyé par le système le ${heureParis(envoye)}` : 'PAS ENCORE ENVOYÉ'
}
async function etatDesEnvois (userId, propertyId, bookingId, maintenant = new Date()) {
  const lignes = [`- Date et heure actuelles : ${heureParis(maintenant.toISOString())} (heure de Paris)`]
  const [modeles, envois, taches] = await Promise.all([
    supabase.from('message_templates').select('id, event_type, active')
      .eq('user_id', userId).eq('property_id', String(propertyId)).eq('active', true),
    supabase.from('message_sent_log').select('template_id, sent_at')
      .eq('user_id', userId).eq('booking_id', String(bookingId)),
    supabase.from('agent_tasks').select('guest_message, status, created_at, updated_at')
      .eq('user_id', userId).eq('book_id', String(bookingId)).eq('task_type', 'auto_message')
  ])
  const erreur = modeles.error || envois.error || taches.error
  if (erreur) {
    // Ne jamais laisser croire a un etat qu'on n'a pas lu.
    console.error('[Classify] etat des envois illisible :', erreur.message)
    lignes.push('- État des envois automatiques : INDISPONIBLE. Ne présume d\'aucun envoi (code, accès, consignes).')
    return lignes.join('\n')
  }
  const parModele = new Map((envois.data || []).map(e => [e.template_id, e.sent_at]))
  const ordre = Object.keys(LIBELLES_MODELES)
  const tries = (modeles.data || []).slice().sort((a, b) => ordre.indexOf(a.event_type) - ordre.indexOf(b.event_type))
  if (!tries.length) lignes.push('- Aucun message automatique configuré pour ce logement.')
  for (const m of tries) {
    const libelle = LIBELLES_MODELES[m.event_type] || `Message automatique « ${m.event_type} »`
    lignes.push(`- ${libelle} : ${etatDuModele(m.event_type, parModele.get(m.id), taches.data || [])}`)
  }
  return lignes.join('\n')
}

// Les taches de classification ACTIVES du fil, posterieures a `depuis` (la
// derniere reponse cote hote) s'il est fourni. Rend `null` si la lecture
// echoue : supabase-js ne leve pas, il faut lire `error`.
async function tachesActivesDuLot(userId, propertyId, bookingId, depuis) {
  let q = supabase
    .from('agent_tasks')
    .select('id, status, task_type, summary, guest_message, created_at')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .eq('book_id', String(bookingId))
    .in('task_type', TYPES_CLASSIFICATION)
    .in('status', ['pending', 'pending_validation'])
  if (depuis) q = q.gte('created_at', depuis)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(20)
  if (error) { console.error('[Classify] taches du lot illisibles :', error.message); return null }
  return data || []
}

// ⚠ `booking` : l'objet de la RESERVATION, pas seulement son identifiant.
// C'est lui qui porte `source` et `guestEmail`, donc le CANAL de sortie. Sans
// lui, `sendGuestMessage` ne peut que router par provider — le comportement
// d'avant le chantier canal-email. Les deux appelants le fournissent.
// ─── Le lot en attente (pur, partage avec le simulateur) ─────────────────────
// Trie le fil, le met en forme pour le prompt et isole les messages du
// voyageur posterieurs a la derniere reponse cote hote.
function preparerLot (thread, guestName) {
  const sortedThread = [...thread].sort((a, b) => new Date(a.time) - new Date(b.time))
  const threadFormatted = sortedThread.map(m => {
    const source = m.source === 'guest' ? `👤 ${guestName}`
                 : m.source === 'host'  ? '🏠 Hôte'
                 : m.source === 'ai'    ? '🏠 Hôte (réponse automatique)'
                 : m.source === 'auto'  ? '⚙️ Message automatique (modèle)'
                 : '⚙️ Système'
    // Heure de Paris, comme le bloc ETAT DES ENVOIS : sur Vercel (UTC), deux
    // fuseaux cote a cote faisaient comparer « code envoye 15:02 » a « 13:10 ».
    const time = new Date(m.time).toLocaleDateString('fr-FR', {
      timeZone: 'Europe/Paris', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    })
    return `[${time}] ${source} : "${m.message}"`
  }).join('\n')

  // ⚠ TOUS LES MESSAGES EN ATTENTE, PAS LE DERNIER SEUL (audit GuestFlow du
  // 2 octobre 2026). Le prompt ne donnait au modele que le dernier message du
  // voyageur : « où est la télécommande ? » suivi de « Merci beaucoup » recevait
  // 🙏, la question etait perdue — et le voyageur relancait « ? 🤔 ». Meme
  // mecanique pour une prolongation suivie de « je paierai avant 13h » : 👍
  // valait accord commercial. Un « merci » qui suit une question ne la referme pas.
  // En attente = les messages du voyageur posterieurs a la derniere reponse cote
  // hote. Liste POSITIVE (`host`, `ai`) : un message `system` Beds24, ou une
  // source inconnue, ne repond a rien et ne doit pas clore l'attente.
  const dernierCoteHote = sortedThread.map(m => REPONSES_HOTE.includes(m.source)).lastIndexOf(true)
  const enAttente = sortedThread.slice(dernierCoteHote + 1).filter(m => m.source === 'guest')
  const lastGuestMsg = enAttente[enAttente.length - 1] || [...thread]
    .filter(m => m.source === 'guest')
    .sort((a, b) => new Date(b.time) - new Date(a.time))[0]
  // `message` alimente la tache (guest_message) : l'hote doit y lire tout ce
  // qui attend, pas seulement la derniere ligne.
  const message = enAttente.length > 1
    ? enAttente.map(m => m.message).join('\n')
    : (lastGuestMsg?.message || '')
  // Rien n'attend : l'hote a repondu apres le dernier message du voyageur (cas
  // Beds24 : voyageur, hote, puis un message `system` — l'appelant ne voit pas
  // un dernier message `host` et laisse passer). Reclassifier presenterait une
  // question deja repondue comme « en attente ». Aucun appel IA.
  const blocEnAttente = enAttente.map(m => `- "${m.message}"`).join('\n')
  return { sortedThread, threadFormatted, dernierCoteHote, enAttente, message, blocEnAttente }
}

// ─── La classification (partagee avec le simulateur) ─────────────────────────
// Prompt, appel au modele configure, lecture de la sortie, garde emoji. N'ECRIT
// RIEN : les ecritures (taches, envoi) restent a l'appelant. C'est ce qui permet
// au simulateur de montrer EXACTEMENT ce que l'agent reel deciderait.
async function classifierLot ({ userId, property, bookingId, guestName, guestPhone, arrival, departure, knowledgeText, results, lot, blocEtat, fonctionIA = 'guestflow' }) {
  const { threadFormatted, enAttente, message, blocEnAttente } = lot
  console.log(`[Classify] Booking ${bookingId}: "${message.substring(0, 60)}..."`)

  // Date de PARIS (YYYY-MM-DD) : en UTC, entre minuit et 2 h, « Arrive demain »
  // cotoyait une date actuelle qui disait deja le jour J.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
  let sejourStatus = ''
  if (arrival && departure) {
    // Comparaison en string YYYY-MM-DD (evite les pieges de timezone).
    if (today < arrival) {
      const diff = Math.round((new Date(arrival) - new Date(today)) / 86400000)
      const label = diff === 1 ? 'demain' : `dans ${diff} jour(s)`
      sejourStatus = `Arrive ${label} (${arrival})`
    } else if (today === arrival) {
      sejourStatus = `Arrive aujourd'hui (${arrival})`
    } else if (today <= departure) {
      sejourStatus = `Séjour en cours (${arrival} → ${departure})`
    } else {
      sejourStatus = `Séjour terminé (${arrival} → ${departure})`
    }
  }

  // Charge les consignes de ton/longueur/style de l hote
  const prompting = await loadPromptingInstructions(userId, property.id)

  // Construction du bloc de consignes pour le prompt (si au moins une existe)
  let promptingBlock = ''
  if (prompting.global || prompting.propertyOverride) {
    promptingBlock = '\nCONSIGNES DE L HOTE (a respecter en priorite absolue) :\n'
    if (prompting.global) {
      promptingBlock += '\n--- Consignes generales ---\n' + prompting.global + '\n'
    }
    if (prompting.propertyOverride) {
      promptingBlock += '\n--- Consignes specifiques a ce logement (prime en cas de conflit) ---\n' + prompting.propertyOverride + '\n'
    }
    promptingBlock += '\n'
  }

  const classificationPrompt = `Tu es le concierge virtuel d'un hôte de location courte durée.
Tu réponds au voyageur comme si tu étais l'hôte lui-même.

DEUX MONDES SÉPARÉS — NE LES MÉLANGE JAMAIS
- auto_reply = ce que le voyageur va lire. Soigne le ton.
- sub_tasks[].suggested_reply = NOTE INTERNE pour l'hôte. Le voyageur ne le verra JAMAIS. Pas de "Bonjour", pas de salutation, juste une indication factuelle pour aider l'hôte à répondre.

QUAND RÉPONDRE AU VOYAGEUR
- sympathy : oui, 1-2 phrases chaleureuses
- info_known : oui, réponse directe basée sur la base de connaissance
- info_unknown : NON, auto_reply = null
- intervention : NON, auto_reply = null

MESSAGES EN ATTENTE — TRAITE-LES ENSEMBLE
Tous les messages listés dans « MESSAGES EN ATTENTE » attendent une réponse. Un « merci » qui suit une question ne referme pas la question. Ne classe en sympathy que si AUCUN d'eux ne contient de question, de demande ou de signalement.

RÈGLE MULTI-SUJETS
Si les messages en attente contiennent au moins une question dont la réponse n'est pas dans la base de connaissance, tout bascule en info_unknown (auto_reply = null). Ne réponds pas partiellement. L'hôte traitera l'ensemble.

TOUJOURS intervention (auto_reply = null), même formulé poliment
- une demande qui engage l'hôte : départ tardif, prolongation, changement de dates, annulation, remboursement, prix, geste commercial ;
- un signalement : panne, équipement manquant ou cassé, propreté, odeur, sécurité — même au départ, même « ce n'est pas grave » ;
- une relance d'un voyageur qui attend (« ?? », « svp », « toujours pas reçu ») ;
- un message qui ne vient pas d'un voyageur (démarchage, publicité).
Une question dont la réponse est écrite dans la base reste info_known (ex. l'heure de départ, une arrivée dans le créneau normal).

ARRIVÉE ANTICIPÉE (décision de l'hôte : ces demandes sont trop nombreuses pour toutes lui revenir)
- Si la base contient une règle sur l'arrivée anticipée (ou « avant l'heure d'arrivée »), réponds en reprenant CETTE règle fidèlement : info_known. N'y ajoute rien : ni heure, ni garantie, ni promesse de rappel qu'elle ne contient pas.
- Une règle sur l'arrivée TARDIVE (boîte à clé, code valable jusqu'à minuit, horaires flexibles le soir) ne vaut PAS accord pour arriver plus tôt : ne la transforme jamais en « vous pouvez arriver avant ».
- Si la base ne dit rien de l'arrivée anticipée : info_unknown, l'hôte décide.
- Si le voyageur insiste ou redemande après avoir reçu la règle (« donc c'est ok pour 16h ? ») : intervention, l'hôte décide. Ne répète pas la règle, n'improvise pas d'accord.

EXACTITUDE
N'affirme que ce qui est écrit dans la base ou visible dans l'historique. Ce qui est parti ou non se lit dans « ÉTAT DES ENVOIS AUTOMATIQUES » : si le code d'accès n'y est pas marqué envoyé, ne dis jamais qu'il l'a été ni que le logement est accessible — sauf si l'hôte l'a donné lui-même dans l'historique. Si le voyageur dit ne pas avoir reçu un message pourtant marqué envoyé, crois le voyageur : c'est une intervention. Pour parler d'un jour (aujourd'hui, demain), pars de la date actuelle indiquée. Ne promets ni heure, ni présence, ni rencontre que la base ne prévoit pas.

LANGUE
Réponds dans la langue des messages en attente du voyageur (anglais, espagnol, italien…), même si la base et l'historique sont en français. reason et sub_tasks restent en français.

STYLE QUAND TU RÉPONDS (auto_reply uniquement)
- Tutoiement ou vouvoiement : suis les consignes de l'hôte ; sans consigne, vouvoie
- Court : pas de phrases inutiles, pas de "N'hésitez pas", pas de "Bonjour" si la conversation est déjà en cours
- Pas de Markdown (le voyageur lit dans Beds24/SMS)
- Émojis : 1 max par réponse, choisi avec intention

RÈGLE D'OR
Si tu hésites entre info_known et info_unknown → info_unknown.
Si la réponse exacte n'est PAS écrite dans la base, c'est info_unknown.

${promptingBlock}
BASE DE CONNAISSANCE DU LOGEMENT :
${knowledgeText || 'Aucune information disponible'}

BIEN : ${property.name}
VOYAGEUR : ${guestName}${guestPhone ? ` · Tél: ${guestPhone}` : ''}
${sejourStatus ? `SÉJOUR : ${sejourStatus}` : ''}

ÉTAT DES ENVOIS AUTOMATIQUES (selon le système — ne le déduis pas de l'historique) :
${blocEtat}

HISTORIQUE COMPLET DE LA CONVERSATION :
${threadFormatted}

MESSAGES EN ATTENTE (à traiter ensemble) :
${blocEnAttente}

IMPORTANT : Tiens compte de tout l'historique pour éviter de répéter des informations déjà données.

Réponds UNIQUEMENT en JSON valide :
{
  "type": "sympathy" | "info_known" | "info_unknown" | "intervention",
  "reason": "explication courte en français",
  "auto_reply": "message pour le voyageur OU null",
  "sub_tasks": [{"question": "...", "summary": "...", "suggested_reply": "note interne pour l hote, jamais pour le voyageur"}]
}`

  // Journal des appels IA : le Simulateur s'etiquette a part (`guestflow_simulateur`)
  // — un test de l'hote ne compte pas dans le quota d'un voyageur.
  const response = await avecContexteIA({ fonction: fonctionIA, userId, propertyId: property.id, bookingId },
    () => appelerModele(classificationPrompt, results))

  // ⚠ UNE SORTIE ILLISIBLE NE FAIT PLUS DISPARAITRE LE MESSAGE.
  // Avant : `return false`, une ligne de log, rien d'autre — ni reponse, ni
  // tache. Le voyageur n'etait jamais traite, et le fil repassait a l'IA a
  // chaque tick (aucune tache ne fermait la garde temporelle) : appel facture
  // toutes les 5 minutes pour rien. L'audit du 2 octobre a trouve deux plaintes
  // de depart sans aucune trace, cause compatible. Desormais le message devient
  // une tache info_unknown : l'hote le voit, et la garde se referme.
  //
  // Le texte est le premier bloc `text`, pas `content[0]` : un modele a
  // raisonnement place un bloc `thinking` en tete, et `content[0].text` serait
  // vide a chaque appel.
  let classification
  const modeleUtilise = response?.model || null
  const texte = (response.content || []).find(b => b.type === 'text')?.text || ''
  try {
    const clean = texte.replace(/```json|```/g, '').trim()
    const debut = clean.indexOf('{'), fin = clean.lastIndexOf('}')
    classification = JSON.parse(debut >= 0 && fin > debut ? clean.slice(debut, fin + 1) : clean)
    if (!TYPES_CLASSIFICATION.includes(classification?.type)) throw new Error(`type inconnu : ${classification?.type}`)
  } catch (err) {
    // Le message de `JSON.parse` cite un extrait du texte recu, donc possiblement
    // le voyageur : on ne journalise que la nature de l'echec.
    // `stop_reason` distingue tokens epuises (max_tokens), refus (refusal) et
    // JSON simplement mal forme (end_turn).
    const nature = `${err instanceof SyntaxError ? 'JSON invalide' : err.message} (stop_reason ${response?.stop_reason || '?'})`
    console.error(`[Classify] Sortie IA illisible booking ${bookingId} : ${nature}`)
    results?.errors?.push({ context: 'classification_illisible', property_id: String(property.id),
      booking_id: String(bookingId), error: nature })
    classification = {
      type: 'info_unknown',
      reason: 'Réponse de l\'IA illisible : message à traiter à la main.',
      auto_reply: null,
      sub_tasks: [{ question: message, summary: 'Réponse de l\'IA illisible', suggested_reply: null }]
    }
  }

  // ⚠ GARDE : UN EMOJI NE REPOND PAS A UNE QUESTION. Ceinture du prompt, pour
  // le cas ou le modele classe quand meme en accuse de reception un fil dont un
  // message en attente demande quelque chose (« ?? », « où est… ? »). Vu en
  // production : 👍 a « ?? », 🙏 a une question suivie d'un merci. La garde ne
  // regarde que le « ? » : une demande sans point d'interrogation reste a la
  // charge du prompt.
  const emojiSeul = s => typeof s === 'string' && s.trim() !== '' && !/[\p{L}\p{N}]/u.test(s)
  if (emojiSeul(classification.auto_reply) && enAttente.some(m => String(m.message || '').includes('?'))) {
    console.log(`[Classify] Garde emoji : question en attente, escalade booking ${bookingId}`)
    classification = {
      type: 'info_unknown',
      reason: `Question en attente, un emoji ne suffit pas (proposé : ${classification.auto_reply}).`,
      auto_reply: null,
      sub_tasks: [{ question: message, summary: 'Question restée sans réponse', suggested_reply: null }]
    }
  }

  // Le modele REELLEMENT utilise (repli Haiku compris), pour le journal des
  // appels (lib/guestflow-garde.js). Non enumerable : rien en aval ne le recopie.
  Object.defineProperty(classification, 'modele', { value: modeleUtilise, enumerable: false })
  return classification
}

// ─── Incident du 8 octobre 2026 : une trace apres CHAQUE appel IA ────────────
// Trois chemins appelaient l'IA puis n'ecrivaient rien — bien en pause (reponse
// gelee), reponse automatique vide, tache deja en attente en Mode Test — ainsi
// que l'envoi en echec en Mode Auto. Sans trace, `hasNewerTaskOrConv` ne voyait
// pas le fil traite, et il repartait a l'IA a CHAQUE cycle : 48 appels par heure
// sur quatre fils, jusqu'a epuiser le credit Anthropic.
// La trace est une tache `ignored` du type classe : invisible comme action a
// faire, mais elle ferme la garde temporelle jusqu'au prochain message du
// voyageur. Son echec se dit (le garde-fou de lib/guestflow-garde.js borne
// alors le cout).
// ⚠ DATEE DU DERNIER MESSAGE DU LOT, pas de l'insertion (revue de ecce019) : un
// message du voyageur ecrit PENDANT l'appel IA (quelques secondes) serait
// anterieur a une trace datee « maintenant », et `hasNewerTaskOrConv` le ferait
// taire pour toujours. Datee du lot, elle ne couvre que ce que l'IA a lu.
const dateDuLot = (lot) => {
  const t = (lot?.enAttente || []).map(m => Date.parse(m.time)).filter(Number.isFinite)
  return t.length ? new Date(Math.max(...t)).toISOString() : undefined
}

async function marquerLotTraite ({ userId, property, bookingId, guestName, message, type, motif, threadJson, results, lot }) {
  const quand = dateDuLot(lot)
  const { error } = await supabase.from('agent_tasks').insert({
    ...(quand ? { created_at: quand } : {}),
    user_id: userId,
    property_id: String(property.id),
    book_id: String(bookingId),
    guest_name: guestName,
    guest_message: message,
    task_type: type,
    summary: motif,
    status: 'ignored',
    source_thread: threadJson,
    sub_tasks: [],
  })
  if (error) {
    console.error(`[Classify] trace du lot non ecrite booking ${bookingId} :`, error.message)
    results?.errors?.push({ context: 'trace_lot', property_id: String(property.id), booking_id: String(bookingId), error: error.message })
  }
}

// La tache VISIBLE posee au plafond d'appels (revue de ecce019, B2). Une seule
// par lot : un nouveau message met a jour celle qui attend (comme l'escalade du
// meme type), et l'hote est alerte comme pour une escalade.
// ⚠ LE CHIFFRE SUIT `PLAFOND_JOUR` (lib/guestflow-garde.js) : 3 jusqu'au
// 17 novembre 2026, 6 depuis (dette 146). Une tache posee AVANT porte encore
// l'ancien texte : elle reste reconnue comme la tache d'arret du lot
// (`MOTIFS_ARRET`), sinon le cycle suivant en poserait une SECONDE pour le
// meme fil. (L'alerte, elle, repart a chaque nouveau message recu au plafond,
// sur les deux chemins — c'est voulu, revue de ecce019, B2.) A la mise a jour,
// son texte passe au chiffre du jour (review de la dette 146, constat 2).
const MOTIF_ARRET = 'L’agent IA s’est arrêté sur ce fil (6 appels en 24 h) : répondez au voyageur à la main.'
const MOTIF_ARRET_AVANT_146 = 'L’agent IA s’est arrêté sur ce fil (3 appels en 24 h) : répondez au voyageur à la main.'
const MOTIFS_ARRET = [MOTIF_ARRET, MOTIF_ARRET_AVANT_146]
async function tacheArretAgent ({ userId, property, bookingId, guestName, guestPhone, arrival, departure, lot, tachesDuLot, results }) {
  const { message } = lot
  const existante = (tachesDuLot || []).find(x => x.status === 'pending' && MOTIFS_ARRET.includes(String(x.summary || '')))
  const ecriture = existante
    ? supabase.from('agent_tasks').update({ guest_message: message, summary: MOTIF_ARRET, updated_at: new Date().toISOString() }).eq('id', existante.id)
    : supabase.from('agent_tasks').insert({
      ...(dateDuLot(lot) ? { created_at: dateDuLot(lot) } : {}),
      user_id: userId, property_id: String(property.id), book_id: String(bookingId),
      guest_name: guestName, guest_message: message, guest_phone: guestPhone,
      arrival: arrival || null, departure: departure || null,
      task_type: 'info_unknown', summary: MOTIF_ARRET, status: 'pending',
      sub_tasks: [{ question: message, summary: MOTIF_ARRET, suggested_reply: null }],
    })
  const { error } = await ecriture
  if (error) {
    results?.errors?.push({ context: 'tache_arret_agent', property_id: String(property.id), booking_id: String(bookingId), error: error.message })
    return
  }
  try {
    await sendAlertNotifications({ type: 'info_unknown', propertyId: String(property.id),
      task: { user_id: userId, guest_phone: guestPhone, arrival, departure, summary: MOTIF_ARRET } })
  } catch (e) { console.error(`[Classify] Erreur alert-notify: ${e.message}`) }
  // PWA lot 2c-2 : « information manquante », variante « l'IA s'est arretee ».
  await require('./notifications/evenements-messages').notifierEscalade({
    compte: userId, propertyId: String(property.id), bookingId, type: 'info_unknown',
    guestName, arrival, departure, arret: true
  })
}

// La tache VISIBLE d'un message recu pendant la pause du bien (decision de
// Thierry du 9 octobre 2026). Une seule par lot ; la reponse que l'agent aurait
// envoyee est jointe comme NOTE (sous-tache), jamais envoyee.
// ⚠ LA TACHE A REPRENDRE EST CELLE DU LOT EN COURS (revue de ad4a21b) : cherchee
// dans `tachesDuLot`, borne par la derniere reponse de l'hote. Une tache d'un lot
// deja repondu (ou d'une pause precedente) n'est jamais reecrite : sinon le lot
// n'etait jamais ferme et l'IA repartait a chaque cycle.
// Type `info_unknown` : l'ecran l'affiche comme une information a traiter, pas
// comme « Intervention requise » pour un simple merci.
async function tacheRecuEnPause ({ userId, property, bookingId, guestName, guestPhone, arrival, departure, lot, tachesDuLot, propose, threadJson, results }) {
  const { message } = lot
  const existante = (tachesDuLot || []).find(x => x.status === 'pending' && String(x.summary || '') === MOTIF_PAUSE)
  const sousTaches = [{ question: message, summary: MOTIF_PAUSE, suggested_reply: propose || null }]
  const ecriture = existante
    ? supabase.from('agent_tasks').update({ guest_message: message, source_thread: threadJson, sub_tasks: sousTaches, updated_at: new Date().toISOString() }).eq('id', existante.id)
    : supabase.from('agent_tasks').insert({
      ...(dateDuLot(lot) ? { created_at: dateDuLot(lot) } : {}),
      user_id: userId, property_id: String(property.id), book_id: String(bookingId),
      guest_name: guestName, guest_message: message, guest_phone: guestPhone,
      arrival: arrival || null, departure: departure || null,
      task_type: 'info_unknown', summary: MOTIF_PAUSE, status: 'pending', source_thread: threadJson,
      sub_tasks: sousTaches,
    })
  const { error } = await ecriture
  if (error) results?.errors?.push({ context: 'tache_pause', property_id: String(property.id), booking_id: String(bookingId), error: error.message })
}

// Ferme (status `done`, comme le bouton « Traité ») les taches « reçu pendant la
// pause » du sejour auxquelles une reponse — de l'hote ou de l'agent — a
// succede. Une lecture legere par cycle pour chaque fil qui contient au moins
// une reponse (n'importe ou dans le fil). Fail-safe : son echec ne bloque pas
// le fil.
// ⚠ `surFermeture` : LE SCRIPT DE PARITE A BESOIN DE LA LISTE, PAS DE L'ECRIT.
// Sans ce crochet il refaisait la requete a la main et oubliait le `order by`
// — donc il comparait deux questions differentes et aurait refuse la recette
// sur un faux defaut (re-review du 22 octobre 2026). Quand il est fourni, on
// RAPPORTE les identifiants et on n'ecrit rien : un script de lecture seule
// doit pouvoir eprouver une decision d'ecriture sans la poser.
async function fermerTachesPause (userId, propertyId, bookingId, thread, results, gardes = null, { surFermeture = null } = {}) {
  const reponses = (thread || []).filter(m => REPONSES_HOTE.includes(m.source) && Number.isFinite(Date.parse(m.time)))
  if (!reponses.length) return
  const derniere = Math.max(...reponses.map(m => Date.parse(m.time)))
  try {
    let data
    if (gardes && gardes.pause) {
      // Deja lu pour tout le bien. Aucune requete ici.
      data = gardes.pause.get(String(bookingId)) || []
    } else {
      // ⚠ LE TRI EST OBLIGATOIRE POUR QUE LES DEUX BRANCHES SOIENT COMPARABLES.
      // Constat 7 : sans `order by`, les 20 lignes rendues sont ARBITRAIRES,
      // la fonction SQL rend les 20 PLUS ANCIENNES, et les deux branches
      // fermaient donc des taches differentes selon que le RPC avait abouti.
      // Pire, `scripts/parite-gardes-des-fils.js` comptait cet ecart comme une
      // divergence BLOQUANTE : il aurait refuse la recette sur un faux defaut.
      // Les plus anciennes sont de toute facon les seules eligibles — ce sont
      // celles qui precedent la derniere reponse de l'hote.
      const lu = await supabase.from('agent_tasks').select('id, created_at')
        .eq('user_id', userId).eq('property_id', String(propertyId)).eq('book_id', String(bookingId))
        .eq('status', 'pending').eq('summary', MOTIF_PAUSE)
        .order('created_at', { ascending: true }).limit(FENETRE_TACHES_PAUSE)
      if (lu.error) throw lu.error
      data = lu.data
    }
    const aFermer = (data || []).filter(t => Date.parse(t.created_at) < derniere).map(t => t.id)
    if (surFermeture) { surFermeture(aFermer); return }
    if (!aFermer.length) return
    const { error: eU } = await supabase.from('agent_tasks').update({ status: 'done', updated_at: new Date().toISOString() })
      .in('id', aFermer).eq('status', 'pending')
    if (eU) throw eU
    console.log(`[Classify] ${aFermer.length} tache(s) « reçu pendant la pause » fermee(s) : reponse partie, booking ${bookingId}`)
  } catch (e) {
    results?.errors?.push({ context: 'fermer_tache_pause', booking_id: String(bookingId), error: e.message })
  }
}

// ─── Dette 169 : relire le fil chez le partenaire avant de classer ─────────
// Spec docs/specs/spec-info-manquante-reponse-hote.md §2 B.
// Au-delà de cette durée après le dernier message du voyageur, une relecture
// impossible n'empêche plus le classement : l'import (toutes les 10 minutes)
// est passé entre-temps.
const ATTENTE_RELECTURE_MS = 10 * 60 * 1000
// Marge sous le premier message en attente : un message de l'hôte écrit à la
// même seconde, ou un écart d'horloge, n'est pas laissé hors de la relecture.
const MARGE_RELECTURE_MS = 2 * 60 * 1000
// Plafond d'une relecture. Le cycle a un mur à 60 s (`maxDuration`) qu'il
// frôle déjà (api/cron.js) : une relecture coûte d'ordinaire deux appels (la
// page, puis la page vide qui prouve la fin), et elle se fait par lot à classer.
const BUDGET_RELECTURE_MS = 5 * 1000
// ⚠ ET UN PLAFOND POUR TOUT LE CYCLE (review 2, constat 1). Le disjoncteur ne
// coupe qu'après un ÉCHEC : un partenaire qui répond lentement mais répond
// faisait payer près de 5 s à CHAQUE lot — mesuré, quatre relectures à 2,3 s
// par appel, 18,4 s. Au-delà de ce budget, compté depuis la première
// relecture du cycle, les lots suivants suivent la règle des 10 minutes.
const BUDGET_CYCLE_RELECTURES_MS = 8 * 1000

// La relecture d'un fil, ou `null` quand ce fil garde le comportement d'avant.
// ⚠ UN FIL SANS IDENTIFIANT : LA NATURE DE LA RÉSERVATION TRANCHE, PAS
// L'ABSENCE (review 2, constat 5). Une résa directe (`Offline`, règle unique
// `estDirecte`) n'a pas de fil Channex : elle se classe tout de suite, comme
// avant (review 1, constat 2). Une résa OTA sans identifiant, elle, garde la
// relecture — qui répond `fil_inconnu`, donc l'attente bornée à 10 minutes que
// l'import comble : la classer tout de suite rouvrirait le défaut de la dette.
function relecteurPour ({ provider, userId, property, bookingId, ota, snap, threadMsgs, results }) {
  if (bookingId === 'unknown' || !provider || typeof provider.relireFil !== 'function') return null
  if (!threadMsgs.some(m => m && m.threadId) && require('./notif-hote-resa').estDirecte(snap)) {
    // Compté là où la relecture aurait eu lieu — un lot qui attend vraiment —,
    // pas à chaque passage (review 2, constat 6).
    return async () => {
      if (results) results.relecturesSansFil = (results.relecturesSansFil || 0) + 1
      return { ok: true, sansRelecture: true }
    }
  }
  return relecteurDuFil({ provider, userId, property, bookingId, ota, threadMsgs, results })
}

// ⚠ LE DISJONCTEUR DU CYCLE (review 1, constat 1). Une relecture refusée par
// le partenaire (429, panne, échéance dépassée) le marque en panne pour le
// reste du cycle : les lots suivants n'appellent plus, ils suivent la règle des
// 10 minutes. Un cycle ne paie donc qu'UNE attente, au plus
// `BUDGET_RELECTURE_MS`, quel que soit le nombre de lots — le mur est à 60 s,
// et les codes d'accès passent après la classification.
// Une écriture refusée au cœur n'est pas une panne du partenaire : elle ne
// coupe rien.
const ECHECS_PARTENAIRE = new Set(['http_too_many_requests', 'timeout', 'network_error', 'call_error'])
const partenaireEnPanne = (r) => !!r && (ECHECS_PARTENAIRE.has(r.erreur) || r.status === 429 || r.status >= 500 || r.interrompu === true)

// Rend la fonction que `classifyAndHandle` appelle quand un lot attend : elle
// relit le fil chez le partenaire (`relireFil`, lib/channels/channex.js), puis
// reconstruit le fil de CETTE réservation depuis le cœur.
// Rend `{ ok: true, thread }` ou `{ ok: false, motif }`.
function relecteurDuFil ({ provider, userId, property, bookingId, ota = null, threadMsgs, results }) {
  return async (lot) => {
    if (!provider || typeof provider.relireFil !== 'function') return { ok: false, motif: 'relecture_indisponible' }
    // Le fil vient du cœur (dette 129, lot 1) : le plus récent porté par un
    // message de cette réservation.
    const filId = [...threadMsgs].reverse().map(m => m && m.threadId).find(Boolean) || null
    if (!filId) return { ok: false, motif: 'fil_inconnu' }
    if (results && results.relecturePartenaireEnPanne) return { ok: false, motif: 'partenaire_en_panne_ce_cycle' }
    if (results && results.finRelectures == null) results.finRelectures = Date.now() + BUDGET_CYCLE_RELECTURES_MS
    const echeance = Math.min(Date.now() + BUDGET_RELECTURE_MS, (results && results.finRelectures) || Infinity)
    if (echeance <= Date.now()) return { ok: false, motif: 'budget_relecture_epuise' }
    const premier = lot && lot.enAttente && lot.enAttente[0] ? Date.parse(lot.enAttente[0].time) : NaN
    const depuis = Number.isFinite(premier) ? new Date(premier - MARGE_RELECTURE_MS).toISOString() : null
    let r
    try {
      r = await provider.relireFil({ userId, propertyId: property.id }, { filId, bookingId, ota,
        depuis, echeance })
    } catch (e) {
      if (results) results.relecturePartenaireEnPanne = true
      return { ok: false, motif: e.message }
    }
    if (partenaireEnPanne(r) && results) results.relecturePartenaireEnPanne = true
    if (!r || !r.ok) return { ok: false, motif: (r && r.erreur) || 'relecture_echouee' }
    if (!r.complet) return { ok: false, motif: r.interrompu ? 'relecture_hors_delai' : 'relecture_incomplete' }
    if (results) results.relecturesFil = (results.relecturesFil || 0) + 1
    // Reconstruit depuis le cœur, par le même lecteur que le cycle.
    const frais = await provider.getPropertyMessages({ userId, providerPropertyId: property.id, bookingId })
    if (!Array.isArray(frais) || !frais.length) return { ok: false, motif: 'fil_relu_illisible' }
    return { ok: true, thread: frais.map(m => ({ source: m.sender, message: m.message, time: m.time, threadId: m.threadId || null })) }
  }
}

// ─── La réponse de l'hôte ferme tout (dette 166, spec info-manquante-reponse-hote §2 A) ─
// ⚠ CETTE RÈGLE REMPLACE CELLE DU 10 NOVEMBRE 2026 (« le cron ne clôt jamais une
// tâche `pending` quand l'hôte répond à la main ») : décision de Thierry du
// 23 novembre 2026. Vécu le même jour sur La bulle : l'hôte avait répondu depuis
// l'appli Airbnb, la carte « Information manquante » s'est remontrée, et l'agent
// a envoyé « 👍 » sous sa réponse.
//
// À chaque passage, pour un fil où l'HÔTE (`host` seul : ni l'IA ni un modèle) a
// répondu récemment :
//   - A1 : toute tâche `info_unknown` ouverte, créée AVANT sa dernière réponse,
//     passe en `done`. Ni les tâches `intervention` (l'hôte les solde lui-même)
//     ni les tâches système (pause, arrêt de l'agent) ne sont touchées.
//   - A2 : toute réponse de l'IA en attente (`sympathy` / `info_known` en
//     `pending_validation`, proposition Mode Test ou brouillon différé) dont le
//     voyageur n'a rien écrit depuis la réponse de l'hôte passe en `expired`,
//     pas en proposition à valider : l'hôte a déjà traité le fil. La passe
//     d'envoi relit la même règle à l'échéance (`lib/guestflow/brouillons-dus.js`).
// Même place et même forme que `fermerTachesPause` : AVANT les gardes, qui
// sortent dès qu'elles voient la réponse de l'hôte en dernier.
//
// ⚠ BORNÉ AUX RÉPONSES RÉCENTES, ET C'EST UN CHOIX DE COÛT. Sans borne, chaque
// fil où l'hôte a répondu un jour paierait une lecture à chaque passage, pour
// toujours — la régression que les gardes groupées (`chargerLesGardesDesFils`)
// existent pour supprimer. Deux heures couvrent l'import des réponses tapées
// dans l'appli (10 minutes) et plusieurs passages manqués ; au-delà, l'écran
// garde son propre filet (A3, `shared/info-manquante.js`).
const FENETRE_REPONSE_HOTE_MS = 2 * 60 * 60 * 1000
const TYPES_PROPOSITION_IA = ['sympathy', 'info_known']
// Assez pour un fil réel : une tâche par lot, un lot par réponse de l'hôte.
const PLAFOND_TACHES_FIL = 50

// `incertain` (Beds24, index de nos envois illisible) : `host` peut être un de nos
// modèles. Rien n'est fermé ni retiré ; seuls les brouillons DIFFÉRÉS qui
// seraient retirés sont désarmés — rendus à l'hôte, échéance vidée — pour que
// rien ne parte sur un doute (review 2 de la dette 166, constat 2).
async function fermerApresReponseHote (userId, propertyId, bookingId, thread, results, { maintenant = Date.now(), incertain = false } = {}) {
  const { derniereReponseHote, questionRepondue, propositionDepassee, RESUME_RETIREE, RESUME_DESARME, filSansReservation } = require('./guestflow/reponse-hote')
  // Dette 176 : le pseudo-fil des messages sans réservation mêle plusieurs
  // voyageurs — la réponse à l'un ne ferme rien chez les autres.
  if (filSansReservation(bookingId)) return
  const derniere = derniereReponseHote(thread)
  if (derniere == null || maintenant - derniere > FENETRE_REPONSE_HOTE_MS) return
  try {
    const lu = await supabase.from('agent_tasks')
      .select('id, status, task_type, summary, created_at, source_thread, send_after')
      .eq('user_id', userId).eq('property_id', String(propertyId)).eq('book_id', String(bookingId))
      .in('status', ['pending', 'pending_validation'])
      .in('task_type', ['info_unknown', ...TYPES_PROPOSITION_IA])
      .order('created_at', { ascending: true }).limit(PLAFOND_TACHES_FIL)
    if (lu.error) throw lu.error
    const systeme = new Set([MOTIF_PAUSE, ...MOTIFS_ARRET])
    const depassees = (lu.data || []).filter(t => t.status === 'pending_validation'
      && TYPES_PROPOSITION_IA.includes(t.task_type) && propositionDepassee(t, derniere))
    const maj = new Date(maintenant).toISOString()
    if (incertain) {
      const aDesarmer = depassees.filter(t => t.send_after != null).map(t => t.id)
      if (!aDesarmer.length) return
      const { error } = await supabase.from('agent_tasks')
        .update({ send_after: null, summary: RESUME_DESARME, updated_at: maj })
        .in('id', aDesarmer).eq('status', 'pending_validation')
      if (error) throw error
      console.log(`[Classify] ${aDesarmer.length} brouillon(s) desarme(s) : reponse de l'hote non verifiable, booking ${bookingId}`)
      return
    }
    const aFermer = (lu.data || []).filter(t => t.status === 'pending' && t.task_type === 'info_unknown'
      && !systeme.has(String(t.summary || '')) && questionRepondue(t, derniere)).map(t => t.id)
    const aRetirer = depassees.map(t => t.id)
    if (aFermer.length) {
      // Le statut dans le filtre : un clic de l'hôte entre la lecture et
      // l'écriture garde le sien.
      const { error } = await supabase.from('agent_tasks').update({ status: 'done', updated_at: maj })
        .in('id', aFermer).eq('status', 'pending')
      if (error) throw error
      console.log(`[Classify] ${aFermer.length} question(s) fermee(s) : l'hote a repondu, booking ${bookingId}`)
    }
    if (aRetirer.length) {
      // ⚠ `pending_validation` DANS LE FILTRE, ET C'EST LA COURSE AVEC L'ENVOI.
      // La passe différée réclame un brouillon en le passant à `sending` : s'il
      // est déjà parti en envoi, cette écriture ne le touche pas.
      const { error } = await supabase.from('agent_tasks')
        .update({ status: 'expired', send_after: null, summary: RESUME_RETIREE, updated_at: maj })
        .in('id', aRetirer).eq('status', 'pending_validation')
      if (error) throw error
      console.log(`[Classify] ${aRetirer.length} reponse(s) de l'IA retiree(s) : l'hote a repondu, booking ${bookingId}`)
    }
  } catch (e) {
    results?.errors?.push({ context: 'fermer_apres_reponse_hote', booking_id: String(bookingId), error: e.message })
  }
}

// A4 : un remerciement qui suit une réponse de l'HÔTE ne reçoit aucune réponse
// automatique. Après un message de l'IA, rien ne change (le « 👍 » du voyageur
// à l'IA reste une conversation entre eux). Écrit dans le code, pas dans le
// prompt : la règle se teste sans modèle.
// ⚠ LE MESSAGE QUI PRÉCÈDE IMMÉDIATEMENT LE LOT, PAS LE DERNIER CÔTÉ HÔTE
// (review 1, constat 2). `dernierCoteHote` saute les modèles (`auto`) : un
// « merci » qui répond au message d'arrivée restait sans réponse dès que l'hôte
// avait écrit un jour à la main — contraire à l'Inventaire de la spec (« A4 ne
// vise que le merci qui suit l'hôte »).
// ⚠ ET EN SAUTANT CE QUI N'EST NI `host`, NI `ai`, NI `auto` (review 2,
// constat 1). Un message `system` Beds24 (« Booking modified ») entre la réponse
// de l'hôte et le « merci » faisait rater la règle, et l'émoji repartait sous
// l'hôte — le symptôme même du 23 novembre. Un `system` ne parle à personne.
const AUTEURS_COTE_HOTE = ['host', 'ai', 'auto']
function remerciementApresHote (lot, classification) {
  if (!classification || classification.type !== 'sympathy') return false
  const { sortedThread, enAttente } = lot || {}
  if (!Array.isArray(sortedThread) || !Array.isArray(enAttente) || !enAttente.length) return false
  let i = sortedThread.indexOf(enAttente[0]) - 1
  while (i >= 0 && !AUTEURS_COTE_HOTE.includes(sortedThread[i] && sortedThread[i].source)) i--
  return i >= 0 && sortedThread[i].source === 'host'
}

async function classifyAndHandle(userId, beds24Key, property, bookingId, guestName, guestPhone, arrival, departure, thread, knowledgeText, results, ota = null, booking = null, { hoteFiable = true, relireFil = null } = {}) {
  const lot = preparerLot(thread, guestName)
  const { sortedThread, dernierCoteHote, enAttente, message } = lot
  // Rien n'attend : voir preparerLot. Aucun appel IA.
  if (!enAttente.length) return false

  // ⚠ ANTI-REJEU : UN APPEL IA PAR NOUVEAU MESSAGE, JAMAIS DEUX (M1).
  // Avant : une tache info_unknown attend ; le voyageur ecrit encore. La garde
  // temporelle ne mord pas (la tache est plus vieille que le message), l'IA est
  // appelee, `pendingTaskExists` voit la tache et sort SANS RIEN ECRIRE. Au tick
  // suivant, rebelote : un appel facture toutes les 5 minutes jusqu'a ce que
  // l'hote cloture la tache — et le nouveau message n'apparaissait nulle part.
  // Preexistant au lot 1 (garde d'unicite d'aout), rendu plus frequent par lui.
  //
  // On n'ecrase PAS le nouveau message dans l'ancienne tache sans le lire :
  // « Fuite d'eau sous l'evier ! » arrive apres « Le linge est fourni ? » —
  // il doit etre classe (intervention) et alerter (constat de review). Donc :
  //   - le lot en cours = messages du voyageur depuis la derniere reponse cote
  //     hote ; une tache de ce lot dont `guest_message` est deja exactement ce
  //     lot l'a traite → rien de neuf, AUCUN appel ;
  //   - sinon UN appel ; l'escalade met a jour la tache du meme type (et
  //     realerte) ou en cree une ; c'est cette ecriture qui marque le lot traite ;
  //   - une proposition Mode Test du lot est perimee (ecrite avant le dernier
  //     message : la valider enverrait 👍 a une question) : on l'ecarte d'abord.
  // Une tache anterieure a une reponse de l'hote appartient a un lot deja
  // repondu : on n'y touche pas.
  const repereHote = dernierCoteHote >= 0 ? sortedThread[dernierCoteHote].time : null
  const dateRepere = repereHote ? new Date(repereHote) : null
  const depuisHote = dateRepere && !isNaN(dateRepere) ? dateRepere.toISOString() : null
  const tachesDuLot = await tachesActivesDuLot(userId, property.id, bookingId, depuisHote)
  if (tachesDuLot === null) {
    // Lecture impossible : on ne sait pas si le lot est traite. On attend le
    // tick suivant plutot que de payer un appel et risquer un doublon.
    results?.errors?.push({ context: 'anti_rejeu_lecture', property_id: String(property.id), booking_id: String(bookingId) })
    return false
  }
  if (tachesDuLot.some(x => x.guest_message === message)) return false

  // ⚠ LE GARDE-FOU DES APPELS (incident du 8 octobre 2026) : au plus 6 appels
  // IA REUSSIS par fil sur 24 h, et un delai croissant apres un echec — un
  // credit coupe n'est jamais rejoue a chaque cycle.
  // ⚠ AVANT d'ecarter les propositions perimees (revue de ecce019, B3) : sans
  // appel, rien ne les remplacerait, et l'hote perdrait la seule trace du fil.
  const { peutAppeler, noterAppel } = require('./guestflow-garde')
  const garde = await peutAppeler(supabase, { userId, propertyId: property.id, bookingId, results,
    signaler: (type, o) => require('./founder-notify').reportIncident(type, { ...o, propertyName: property.name }),
    // Consultee SEULEMENT si le plafond est atteint : en pause volontaire,
    // l'hote repond deja a la main a chaque message, donc l'incident ne lui
    // apprend rien. Le plafond, lui, s'applique, et la tache visible est posee.
    enPause: () => isAutomationPaused(userId, String(property.id)) })
  if (!garde.ok) {
    console.log(`[Classify] garde-fou ${garde.motif} booking ${bookingId}${garde.prochain ? ` (prochain essai ${garde.prochain})` : ''} : aucun appel IA`)
    if (results) results.guestflowRetenus = (results.guestflowRetenus || 0) + 1
    // ⚠ AU PLAFOND, LE MESSAGE NE DISPARAIT PAS (revue de ecce019, B2) : un
    // voyageur qui ecrit encore apres le plafond (« il y a une fuite ! »)
    // devient une tache VISIBLE, et l'hote est alerte. Elle ferme aussi le lot.
    if (garde.motif === 'plafond') {
      await tacheArretAgent({ userId, property, bookingId, guestName, guestPhone, arrival, departure, lot, tachesDuLot, results })
    }
    return false
  }

  // ─── Dette 169 : le fil est-il complet ? On le relit chez le partenaire ──
  // APRÈS l'anti-rejeu (un lot déjà traité ne coûte aucune relecture) et APRÈS
  // le garde-fou des appels : un fil retenu (délai croissant après un échec,
  // jusqu'à 6 h) ne relit pas chez le partenaire à chaque cycle — c'est la
  // limite de débit Channex qui a coûté un code d'accès le 1er décembre
  // (dette 162). `peutAppeler` ne consomme rien : une relecture qui montre la
  // réponse de l'hôte n'entame pas le budget du fil.
  // Au plafond, pas de relecture : la tache d'arrêt est posée sur le fil du
  // cœur ; l'import (10 minutes) y apporte la réponse de l'hôte ensuite.
  if (typeof relireFil === 'function') {
    const relu = await relireFil(lot)
    if (!relu || !relu.ok) {
      // ⚠ RELECTURE IMPOSSIBLE : ON NE CLASSE PAS UN FIL PEUT-ÊTRE INCOMPLET —
      // sauf au-delà de 10 minutes après le dernier message du voyageur :
      // l'import est passé entre-temps, et un partenaire en panne ne doit pas
      // rendre l'agent muet (spec §2 B).
      const dernier = Date.parse(enAttente[enAttente.length - 1] && enAttente[enAttente.length - 1].time)
      const recent = !Number.isFinite(dernier) || Date.now() - dernier < ATTENTE_RELECTURE_MS
      results?.errors?.push({ context: 'relecture_fil', property_id: String(property.id), booking_id: String(bookingId),
        error: (relu && relu.motif) || 'relecture impossible', suite: recent ? 'reporte' : 'classe_quand_meme' })
      if (recent) {
        console.log(`[Classify] Relecture du fil impossible (${(relu && relu.motif) || '?'}) — classement reporte, booking ${bookingId}`)
        return false
      }
    } else if (Array.isArray(relu.thread)) {
      const frais = preparerLot(relu.thread, guestName)
      if (!frais.enAttente.length) {
        // La réponse de l'hôte était chez le partenaire, pas encore au cœur :
        // rien à classer. Ses effets (dette 166) tout de suite.
        console.log(`[Classify] Relecture : l'hote a deja repondu — aucun appel IA, booking ${bookingId}`)
        await fermerApresReponseHote(userId, property.id, bookingId, relu.thread, results)
        return false
      }
      if (frais.message !== message) {
        // Le lot a changé : on repart du fil relu, une fois, sans relecture.
        console.log(`[Classify] Relecture : le lot a change — reclassement sur le fil relu, booking ${bookingId}`)
        await fermerApresReponseHote(userId, property.id, bookingId, relu.thread, results)
        return classifyAndHandle(userId, beds24Key, property, bookingId, guestName, guestPhone, arrival, departure,
          relu.thread, knowledgeText, results, ota, booking, { hoteFiable })
      }
    }
  }

  for (const perimee of tachesDuLot.filter(x => x.status === 'pending_validation')) {
    const { error } = await supabase.from('agent_tasks')
      .update({ status: 'ignored', summary: `Remplacée : le voyageur a écrit depuis. ${perimee.summary || ''}`.trim(),
        updated_at: new Date().toISOString() })
      .eq('id', perimee.id)
      .eq('status', 'pending_validation')
    if (error) {
      results?.errors?.push({ context: 'anti_rejeu_ecarter', property_id: String(property.id), booking_id: String(bookingId), error: error.message })
      return false
    }
    console.log(`[Classify] Proposition perimee ecartee (tache ${perimee.id}) booking ${bookingId}`)
  }

  const blocEtat = await etatDesEnvois(userId, property.id, bookingId)
  let classification
  try {
    classification = await classifierLot({ userId, property, bookingId, guestName, guestPhone,
      arrival, departure, knowledgeText, results, lot, blocEtat })
  } catch (err) {
    await noterAppel(supabase, { userId, propertyId: property.id, bookingId, ok: false, erreur: err?.message })
    throw err
  }
  await noterAppel(supabase, { userId, propertyId: property.id, bookingId, ok: true, modele: classification.modele || null })

  console.log(`[Classify] Type: ${classification.type} booking ${bookingId}`)

  const threadJson = sortedThread.map(m => ({
    source: m.source, message: m.message, time: m.time
  }))

  if (classification.type === 'sympathy' || classification.type === 'info_known') {
    if (classification.auto_reply) {
      // ⚠ UNE SEULE LECTURE POUR LE MODE ET LE DELAI (chantier « delai de
      // reponse IA », lot 2). `getPropertyMode` ferait une seconde requete pour
      // la meme ligne de `agent_alert_config` : ce chemin en fait deja une par
      // bien et par passe, on n'en ajoute pas.
      const reglages = await lireReglagesDuBien(userId, String(property.id))
      const delai = delaiDeReponse(reglages)
      // ⚠ UN DELAI DIFFERE EMPRUNTE LA BRANCHE « TACHE », PAS LA BRANCHE
      // « ENVOI ». Mon premier jet ecrivait `delai.manuel ? 'test' : 'auto'` :
      // un delai de 15 minutes rendait donc 'auto' et le message partait TOUT
      // DE SUITE, l'echeance n'etant jamais atteinte puisque aucune tache
      // n'etait posee. C'est le defaut que ce lot existe pour empecher, et ce
      // sont ses propres tests qui l'ont trouve.
      //
      // Trois cas, deux branches :
      //   · manuel  -> tache SANS echeance  (ancien Mode Test)
      //   · differe -> tache AVEC echeance   (nouveau)
      //   · immediat -> envoi dans le tour    (ancien Mode Auto)
      // ⚠ UN REMERCIEMENT QUI SUIT UN `host` INCERTAIN (Beds24, index illisible)
      // N'EST NI ÉCARTÉ NI ENVOYÉ : il devient une proposition à valider, sans
      // échéance (review 2 de la dette 166, constat 2). Le doute empêche l'envoi.
      // Dette 176 : pas de règle A4 sur le pseudo-fil sans réservation — le
      // « merci » d'un voyageur n'y suit pas forcément la réponse que l'hôte
      // lui a faite à LUI.
      const remerciement = !require('./guestflow/reponse-hote').filSansReservation(bookingId) && remerciementApresHote(lot, classification)
      const forcerManuel = remerciement && !hoteFiable
      const propMode = (forcerManuel || delai.manuel || delai.differe) ? 'test' : 'auto'
      const paused = await isAutomationPaused(userId, String(property.id))

      if (paused) {
        // Kill switch : aucun envoi, ni maintenant ni a la reprise (decision de
        // Thierry du 9 octobre 2026 : pas de reponse automatique tardive). Le
        // message reste VISIBLE pour l'hote : une tache « reçu pendant la pause »,
        // une seule par lot (un nouveau message la met a jour), qui ferme aussi
        // le lot pour l'agent.
        console.log(`[Classify] Kill switch actif — reponse auto gelee booking ${bookingId}`)
        await tacheRecuEnPause({ userId, property, bookingId, guestName, guestPhone, arrival, departure, lot,
          tachesDuLot, propose: classification.auto_reply, threadJson, results })
      } else if (remerciement && hoteFiable) {
        // A4 (dette 166) : pas d'émoji sous la réponse de l'hôte, ni envoyé ni
        // proposé. APRÈS la pause, et c'est voulu : en pause, la décision du
        // 9 octobre 2026 tient — tout message reçu devient une tâche visible,
        // et aucune réponse ne part de toute façon. Le lot est marqué traité,
        // comme une proposition sans réponse : le passage suivant ne le
        // reclasse pas.
        console.log(`[Classify] Remerciement apres la reponse de l'hote — aucune reponse automatique booking ${bookingId}`)
        await marquerLotTraite({ userId, property, bookingId, guestName, message, type: classification.type, threadJson, results, lot,
          motif: 'Remerciement après votre réponse : pas de réponse automatique.' })
      } else if (propMode === 'test') {
        if (await pendingTaskExists(userId, property.id, bookingId, classification.type, depuisHote)) {
          console.log(`[Classify] tache deja existante, skip booking ${bookingId} type ${classification.type}`)
          await marquerLotTraite({ userId, property, bookingId, guestName, message, type: classification.type, threadJson, results, lot,
            motif: 'Une proposition du même type attend déjà votre validation.' })
        } else {
          // ⚠ L'ECHEANCE, ET C'EST TOUT CE QUI CHANGE ICI (lot 2). Trois cas,
          // dont deux sont les comportements d'avant, octet pour octet :
          //   · validation manuelle -> `send_after` NUL, la proposition attend
          //     l'hote indefiniment, comme l'ancien Mode Test ;
          //   · delai de N minutes  -> `send_after` pose, et la passe
          //     `brouillons-dus` la fera partir si l'hote ne fait rien.
          // Le cas « immediat » (0) ne passe pas ici : il part par la branche
          // d'envoi plus bas, comme l'ancien Mode Auto.
          //
          // ⚠ `send_after` NUL EST LE REPLI SUR : en cas de doute sur le
          // reglage, rien ne part tout seul.
          const echeance = (delai.differe && !forcerManuel)
            ? echeanceDeReponse(delai.minutes, Date.now())
            : null
          const { error: eBrouillon } = await supabase.from('agent_tasks').insert({
            user_id: userId,
            property_id: String(property.id),
            book_id: String(bookingId),
            guest_name: guestName,
            guest_message: message,
            guest_phone: guestPhone,
            arrival: arrival || null,
            departure: departure || null,
            task_type: classification.type,
            summary: classification.reason,
            suggested_reply: classification.auto_reply,
            status: 'pending_validation',
            source_thread: threadJson,
            sub_tasks: [],
            send_after: echeance
          })
          console.log(`[Classify] ${echeance ? `Differe (${delai.minutes} min, echeance ${echeance})` : 'Validation manuelle'}`
            + ` : ${classification.type} booking ${bookingId}`)
          // PWA lot 2c-2 : « reponse a valider » — seulement si la proposition
          // existe vraiment (une insertion refusee ne previent personne).
          if (eBrouillon) {
            results?.errors?.push({ context: 'brouillon_ia', property_id: String(property.id), booking_id: String(bookingId), error: eBrouillon.message })
          } else {
            await require('./notifications/evenements-messages').notifierBrouillon({
              compte: userId, propertyId: String(property.id), bookingId, guestName, arrival, departure,
              differe: !!echeance
            })
          }
        }
      } else {
        // ⚠ LE ROUTAGE COMMUN, PLUS JAMAIS LE PROVIDER EN DIRECT.
        // Ce bloc appelait `channex.sendMessage` lui-meme, SANS lire le retour,
        // puis ecrivait dans `messages` inconditionnellement. Sur une
        // reservation `Offline`, Channex rend HTTP 422 `not_supported` : le
        // voyageur ne recevait rien, et le cœur affirmait le contraire — le faux
        // vert exact que le chantier canal-email a ferme partout ailleurs.
        //
        // Sans objet tant qu'aucune Offline n'avait de fil ; l'inbound e-mail
        // vient d'en creer. C'est la dette 3, et c'est ici qu'elle se solde.
        const { sendGuestMessage } = require('./cron-messages')
        const envoi = await sendGuestMessage(beds24Key, property, booking || bookingId,
          classification.auto_reply, { userId, eventType: 'reponse_ia' })

        // ⚠ LE RETOUR SE LIT. Ne pas le lire, c'est promettre au fil ce qu'on
        // n'a pas tenu — et priver l'hote du seul signal qui lui dirait que son
        // voyageur attend toujours.
        if (!envoi?.ok) {
          // ⚠ UN REFUS « TROP DE REQUETES » DEVIENT UN BROUILLON DIFFERE, DU DANS
          // 5 MINUTES (decision de Thierry du 1er decembre 2026 ; motif et mesure
          // dans lib/envoi-ota.js). Rien n'est parti et la limite se leve : la
          // passe `brouillons-dus` le renverra au passage suivant, en relisant
          // pause, reglage et annulation, et elle tient le compte des refus
          // suivants — au-dela du budget, c'est elle qui rend la reponse « NON
          // DELIVREE » a l'hote. Ici, ni alerte ni notification : il n'y a
          // encore rien a faire pour personne.
          // Si le brouillon ne peut pas etre pose, on retombe sur le chemin
          // d'avant, juste en dessous : la reponse ne doit pas disparaitre.
          // L'identifiant du brouillon pose sur un 429 : la « NON DELIVREE » qui
          // suit eventuellement le reprend (review 2, constat 1, plus bas).
          let idBrouillon429 = null
          if (estLimiteDeDebit(envoi)) {
            const echeance = echeanceApresLimite(Date.now())
            // ⚠ L'IDENTIFIANT EST POSE ICI (review 1 du correctif, constats 3 et
            // 5). Il sert deux fois : la cle du compteur de refus — le premier
            // 429 compte, comme les suivants, et il porte la mesure du
            // `Retry-After` —, et la relecture si l'insert rend une erreur alors
            // que la ligne est entree : sans elle, un brouillon arme ET une
            // « NON DELIVREE » coexistaient, et le voyageur pouvait recevoir deux
            // reponses.
            const idBrouillon = require('node:crypto').randomUUID()
            idBrouillon429 = idBrouillon
            const { error: eLimite } = await supabase.from('agent_tasks').insert({
              ...(dateDuLot(lot) ? { created_at: dateDuLot(lot) } : {}),
              id: idBrouillon,
              user_id: userId, property_id: String(property.id), book_id: String(bookingId),
              guest_name: guestName, guest_message: message, guest_phone: guestPhone,
              arrival: arrival || null, departure: departure || null,
              task_type: classification.type,
              summary: classification.reason,
              suggested_reply: classification.auto_reply,
              status: 'pending_validation', source_thread: threadJson, sub_tasks: [],
              send_after: echeance
            })
            let pose = !eLimite
            if (eLimite) {
              results?.errors?.push({ context: 'reponse_ia_limite', property_id: String(property.id),
                booking_id: String(bookingId), error: eLimite.message })
              const { data: relu, error: eRelu } = await supabase.from('agent_tasks')
                .select('id').eq('id', idBrouillon).maybeSingle()
              pose = !eRelu && !!(relu && relu.id)
            }
            if (pose) {
              // Compte et mesure, sous la cle que la passe `brouillons-dus` lira.
              // Charge ici seulement : `lib/envoi-ota.js` ouvre un client Supabase
              // a son chargement. Une panne de consignation ne change rien au
              // brouillon, qui partira de toute facon.
              try {
                await require('./envoi-ota').noterRefusOta({
                  userId, propertyId: String(property.id), propertyName: property.name,
                  bookingId: String(bookingId), templateId: `reponse-ia:${idBrouillon}`,
                  raison: raisonLimite(envoi)
                })
              } catch (e) { console.error('[Classify] refus 429 non consigne :', e.message) }
              console.warn(`[Classify] Reponse IA booking ${bookingId} : ${raisonLimite(envoi)}`
                + ` — brouillon differe, nouvel essai a ${echeance}`)
              return true
            }
          }
          // ⚠ UNE PROPOSITION VISIBLE, PAS UNE TRACE (revue de ecce019, B1) : la
          // reponse non delivree attend l'hote, qui la renvoie d'un clic. Elle
          // ferme le lot — l'envoi n'est plus retente seul a chaque cycle — sans
          // que personne l'ignore.
          const { error: eT } = await supabase.from('agent_tasks').insert({
            ...(dateDuLot(lot) ? { created_at: dateDuLot(lot) } : {}),
            // ⚠ LE MEME IDENTIFIANT QUE LE BROUILLON 429, S'IL Y EN A EU UN
            // (review 2, constat 1). Insert entre mais reponse perdue, PUIS
            // relecture en panne : sans cela, un brouillon arme et cette
            // « NON DELIVREE » coexistaient — deux reponses possibles. Avec la
            // meme cle primaire, les deux lignes s'excluent en base.
            ...(idBrouillon429 ? { id: idBrouillon429 } : {}),
            user_id: userId, property_id: String(property.id), book_id: String(bookingId),
            guest_name: guestName, guest_message: message, guest_phone: guestPhone,
            arrival: arrival || null, departure: departure || null,
            task_type: classification.type,
            summary: `Réponse automatique NON DÉLIVRÉE (${String(envoi?.error || 'inconnu').slice(0, 150)}) : vérifiez-la et renvoyez-la.`,
            suggested_reply: classification.auto_reply,
            status: 'pending_validation', source_thread: threadJson, sub_tasks: [],
          })
          // Le conflit de cle veut dire : le brouillon 429 est en base, il partira
          // seul. Rien a rendre a l'hote, personne a reveiller.
          if (eT && idBrouillon429 && (eT.code === '23505' || /duplicate key|already exists/i.test(eT.message || ''))) {
            console.warn(`[Classify] Reponse IA booking ${bookingId} : brouillon 429 deja en base`
              + ` (${idBrouillon429}) — pas de « NON DELIVREE »`)
            return true
          }
          if (eT) results?.errors?.push({ context: 'reponse_ia_tache', property_id: String(property.id), booking_id: String(bookingId), error: eT.message })
          else {
            // PWA lot 2c-2 : la reponse non delivree attend l'hote — il doit le savoir.
            await require('./notifications/evenements-messages').notifierBrouillon({
              compte: userId, propertyId: String(property.id), bookingId, guestName, arrival, departure,
              nonDelivree: true
            })
          }
          console.error(`[Classify] ECHEC envoi reponse IA booking ${bookingId} : `
            + `${envoi?.error || 'inconnu'}${envoi?.permanent ? ' (definitif)' : ''}`)
          results?.errors?.push({ context: 'reponse_ia', property_id: String(property.id),
            booking_id: String(bookingId), error: envoi?.error || 'echec envoi' })
          try {
            const { reportIncident } = require('./founder-notify')
            await reportIncident('send_failure', {
              userId, propertyId: String(property.id), propertyName: property.name,
              // Au 1er echec : la boucle qui fournissait la 2e occurrence n'existe plus.
              threshold: 1,
              detail: `Reponse automatique NON DELIVREE (booking ${bookingId}) : `
                + `${envoi?.error || 'inconnu'}. Le voyageur attend toujours.`
            })
          } catch (e) { console.error('[Classify] incident non enregistre', e.message) }
          // Ni fil, ni `messages` : rien ne doit affirmer qu'une reponse est
          // partie quand elle ne l'est pas.
          return true
        }

        // ⚠ LES QUATRE ECRITURES DU CŒUR VIVENT DESORMAIS DANS UN MODULE
        // PARTAGE (lib/guestflow/journal-envoi-ia.js), et c'est un constat
        // GRAVE de la revue du 27 octobre 2026 qui l'a impose : le chemin
        // DIFFERE du lot 2 ne les faisait PAS. Le voyageur recevait la
        // reponse, et elle n'existait nulle part dans le cœur — donc l'IA
        // pouvait repondre une seconde fois a la meme question.
        // Une seule copie : elles ne peuvent plus divergir.
        await journaliserReponseIA(supabase, {
          userId, property, bookingId,
          guestName, guestMessage: message,
          texte: classification.auto_reply,
          canal: envoi.canal, ota, origine: 'ia_auto',
          results, fermerPause: fermerTachesPause
        })
        console.log(`[Classify] Mode Auto — envoyé (${envoi.canal}): ${classification.type} booking ${bookingId}`)
        // Compte les reponses REELLEMENT envoyees : le compteur montait aussi en
        // pause et en Mode Test (« 3 reponses » par cycle le 8 octobre, sans
        // qu'aucune ne parte).
        results.totalAutoReplies++
      }
    } else if (await isAutomationPaused(userId, String(property.id))) {
      // En pause, meme sans reponse proposee : le message reste VISIBLE.
      await tacheRecuEnPause({ userId, property, bookingId, guestName, guestPhone, arrival, departure, lot,
        tachesDuLot, propose: null, threadJson, results })
    } else {
      // Pas de reponse proposee : le lot est quand meme MARQUE traite.
      await marquerLotTraite({ userId, property, bookingId, guestName, message, type: classification.type, threadJson, results, lot,
        motif: classification.reason ? `Aucune réponse proposée : ${String(classification.reason).slice(0, 200)}` : 'Aucune réponse proposée.' })
    }

  } else if (classification.type === 'info_unknown' || classification.type === 'intervention') {
    const subTasks = classification.sub_tasks || [{
      question: message,
      summary: classification.reason,
      suggested_reply: null
    }]
    // Une escalade du MEME type attend deja dans ce lot : on la complete au lieu
    // de sortir sans rien ecrire (le piege M1). `guest_message` = le lot entier,
    // ce qui marque le lot traite pour l'anti-rejeu ; et l'hote est realerte,
    // puisque le voyageur a ecrit quelque chose de neuf.
    const memeType = tachesDuLot.find(x => x.status === 'pending' && x.task_type === classification.type)
    let escaladeEcrite = true
    if (memeType) {
      const { error } = await supabase.from('agent_tasks').update({
        guest_message: message,
        summary: classification.reason,
        suggested_reply: subTasks[0]?.suggested_reply || null,
        source_thread: threadJson,
        sub_tasks: subTasks,
        updated_at: new Date().toISOString()
      }).eq('id', memeType.id).eq('status', 'pending') // l'hote a pu la clore entre-temps
      if (error) {
        results?.errors?.push({ context: 'anti_rejeu_completer', property_id: String(property.id), booking_id: String(bookingId), error: error.message })
        return false
      }
      console.log(`[Classify] Tache ${memeType.id} completee (${classification.type}) booking ${bookingId}`)
    } else {
      const { error: eEscalade } = await supabase.from('agent_tasks').insert({
        user_id: userId,
        property_id: String(property.id),
        book_id: String(bookingId),
        guest_name: guestName,
        guest_message: message,
        guest_phone: guestPhone,
        arrival: arrival || null,
        departure: departure || null,
        task_type: classification.type,
        summary: classification.reason,
        suggested_reply: subTasks[0]?.suggested_reply || null,
        status: 'pending',
        source_thread: threadJson,
        sub_tasks: subTasks
      })

      if (eEscalade) {
        escaladeEcrite = false
        results?.errors?.push({ context: 'escalade', property_id: String(property.id), booking_id: String(bookingId), error: eEscalade.message })
      } else {
        results.totalTasks++
        console.log(`[Classify] Tâche créée: ${classification.type} booking ${bookingId}`)
      }
    }

    // SMS d alerte a l hote (intervention urgente / info manquante).
    // sendAlertNotifications lit agent_alert_config et envoie via Twilio.
    // Erreur silencieuse pour ne pas bloquer le cron si Twilio est down.
    try {
      await sendAlertNotifications({
        type: classification.type,
        task: {
          user_id: userId,
          guest_phone: guestPhone,
          arrival, departure,
          summary: classification.reason
        },
        propertyId: String(property.id)
      })
    } catch (alertErr) {
      console.error(`[Classify] Erreur alert-notify: ${alertErr.message}`)
    }
    // PWA lot 2c-2 (docs/kb/pwa.md §11.2) : le titulaire et les membres qui ont
    // le domaine `messages` sur ce bien, chacun selon ses reglages — une
    // notification par conversation, qui remplace la precedente et sonne.
    // Seulement si l'escalade est ECRITE : une insertion refusee est rejouee au
    // cycle suivant, et prevenait a chaque fois (constat de review).
    // Ne leve jamais. Les listes ci-dessus restent jusqu'au lot 2c-3.
    if (escaladeEcrite) {
      await require('./notifications/evenements-messages').notifierEscalade({
        compte: userId, propertyId: String(property.id), bookingId, type: classification.type,
        guestName, arrival, departure
      })
    }
  }

  return true
}

// ─── Construction du texte de connaissance pour le prompt ────────────────────
function buildKnowledgeText(knowledge, { replis = null } = {}) {
  // ⚠ « HORS IA » NE VAUT QUE SI LE CONTEXTE DU MODELE L'APPLIQUE, et c'est ICI
  // qu'il s'applique, pour les QUATRE appelants (cron Beds24, cron Channex,
  // proposition a la demande, simulateur). Base de connaissance V5, lot 3 :
  // l'ecran pose un cadenas « Hors IA » sur une entree ; sans ce filtre, le
  // cadenas mentirait, et la valeur partirait quand meme au modele — donc au
  // voyageur. Seul un FAUX explicite exclut : la colonne `lisible_par_ia` est
  // absente tant que la migration n'est pas passee, et son absence vaut le
  // comportement d'avant (l'IA lit tout), jamais l'inverse.
  const lisibles = (knowledge || []).filter(k => k && k.lisible_par_ia !== false)
  // ⚠ L'IA LIT CE QUE LE VOYAGEUR RECEVRAIT (spec Accueil du voyageur, S3).
  // Les infos d'accueil ont quitte la base pour la fiche du logement, et
  // l'adresse n'existe plus que dans la fiche : sans les REPLIS du bien, l'IA
  // aurait perdu l'adresse le jour ou la ligne de la base disparait, et elle
  // ignorait deja les horaires synchronises. La regle est CELLE du remplaceur
  // (`valeurEffective`) : la base, puis la fiche, puis le defaut — l'adresse,
  // fiche seule. Une info « Hors IA » le reste, fiche comprise.
  const { DE_LA_BASE, valeurEffective } = require('./balises')
  const horsIa = new Set((knowledge || []).filter(k => k && k.type === 'fixed' && k.lisible_par_ia === false).map(k => k.key))
  let fixed = lisibles.filter(k => k.type === 'fixed' && k.value && !DE_LA_BASE.includes(k.key))
  if (replis) {
    const connaissance = Object.fromEntries(lisibles.filter(k => k.type === 'fixed').map(k => [k.key, k.value]))
    // ⚠ PAS DE TELEPHONE DE REPLI POUR L'IA (review finale du lot, constat 1).
    // Seul l'objet de l'API Beds24 en porte un (`phone`) ; la fiche, la
    // proposition a la demande et le simulateur lisent `properties`, qui n'en a
    // pas. L'IA du cron Beds24 aurait donne un numero que la fiche dit « A
    // remplir » et que le simulateur ignore (S1). Avant le lot, l'IA ne le
    // lisait pas : on garde ce comportement, la base seule fait foi pour elle.
    const replisIa = { ...replis, telephone_hote: undefined }
    const effectives = DE_LA_BASE
      .filter(cle => !horsIa.has(cle))
      .map(cle => ({ key: cle, value: valeurEffective(cle, connaissance, replisIa) }))
      .filter(f => f.value)
    fixed = [...effectives, ...fixed]
  } else {
    // Sans le bien (appelant ancien) : la base seule, comme avant — sauf
    // l'adresse, qui n'y est plus lue.
    fixed = [...lisibles.filter(k => k.type === 'fixed' && k.value && DE_LA_BASE.includes(k.key) && k.key !== 'adresse'), ...fixed]
  }
  const faqs  = lisibles.filter(k => k.type === 'faq')
  if (!fixed.length && !faqs.length) return ''
  let text = ''
  if (fixed.length) {
    text += 'Informations fixes :\n'
    fixed.forEach(f => { text += `- ${f.key} : ${f.value}\n` })
    text += '\n'
  }
  if (faqs.length) {
    text += 'FAQ :\n'
    faqs.forEach(f => { text += `Q: ${f.key}\nR: ${f.value}\n\n` })
  }
  return text
}

module.exports = {
  processProperty,
  processChannelPropertyMessages,
  classifyAndHandle,
  buildKnowledgeText,
  loadPromptingInstructions,
  hasNewerTaskOrConv,
  chargerLesGardesDesFils,
  fermerTachesPause,
  fermerApresReponseHote,
  relecteurDuFil,
  relecteurPour,
  ATTENTE_RELECTURE_MS,
  BUDGET_CYCLE_RELECTURES_MS,
  remerciementApresHote,
  FENETRE_REPONSE_HOTE_MS,
  // Ce qui vaut REPONSE de l'hote. A change le 2 octobre 2026 pour distinguer
  // 'auto' : un script qui le recopie compare des fils que le cron ne voit pas.
  REPONSES_HOTE,
  etatDesEnvois,
  preparerLot,
  classifierLot,
  modeleConfigure,
  MODELE_PAR_DEFAUT,
  requeteClassification,
  REPRISE_DEPUIS,
  TYPES_CLASSIFICATION
}

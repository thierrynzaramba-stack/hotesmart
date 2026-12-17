// ⚠️ DOC : comportement documenté dans docs/kb/guestflow.md — si tu modifies/ajoutes/supprimes une fonctionnalité ici, mets à jour ce(s) kb (MÊME COMMIT).
// ⚠ `formatDate` N'EST PLUS IMPORTE ICI, ET C'EST UN CONSTAT DE REVIEW : il
// restait dans la portee lexicale du fichier sans aucun usage, donc le second
// format (« 02 novembre 2026 ») revenait en une ligne, sans conflit et sans
// test rouge — la redivergence meme que le lot 1b dit avoir fermee.
const { supabase, anthropic, getPropertyMode, isAutomationPaused } = require('./cron-shared')
const { avecContexteIA } = require('./ia/journal')
const { MODELE: MODELE_IA, maxTokens: maxTokensIA, effortBas: effortBasIA } = require('./ia/modele')
const { reportIncident } = require('./founder-notify')
const { fetchBookings, sendViaBeds24 } = require('./cron-beds24')
const { getStatus } = require('./cron-property-status')
// Double ecriture vers la table source de verite `messages` (etape 2 messagerie unifiee).
const { recordMessage } = require('./record-message')
const { codeOtaBrut, isActiveStatus } = require('./bookings-snapshot')
// ⚠ IMPORT MANQUANT PENDANT 24 H, ET IL A TOUT COUPE.
// La garde `estCleMigree` a ete posee ligne 168 le 10 septembre 2026 (e3e480a)
// SANS ce require. `processMessageTemplates` levait donc un ReferenceError pour
// CHAQUE bien, a CHAQUE cycle, des deux providers — et l'erreur etait avalee
// par le `try/catch` par bien de `api/cron.js` et de `cron-channel-props.js`.
// Consequences mesurees le 11 septembre : plus aucun message automatique, et
// surtout — dans la boucle Channex, `processMessageTemplates` est appele EN
// PREMIER dans le try, donc son throw emportait aussi
// `processChannelPropertyMessages`, `fetchChannelBookings` et
// `processArrivalCodes`. Aucun code d'acces n'a plus ete cree. C'est ce qui a
// mis une voyageuse devant une porte fermee.
const { motifNonSyncPourBien } = require('./cles-migrees')
// Par ou sort un message au voyageur — decision pure, sans effet de bord.
const { CANAL, MOTIF, MOTIF_LISIBLE, ENVOI_EMAIL_BRANCHE, canalPour } = require('./canal-voyageur')
const { ISSUE, classerEnvoiOta, noterRefusOta, noterAVerifierOta,
  noterArretOta, tenirEnvoi, relacherEnvoi, porteOta } = require('./envoi-ota')
const { envoyerEmailVoyageur, sujetPour, compterEchecs, noterEchecEmail,
        MAX_TENTATIVES_EMAIL } = require('./email-guestflow')

// Formatte l'erreur renvoyee par sendGuestMessage/sendViaBeds24 pour le log :
// `error` peut etre un objet/array (erreurs API Beds24) -> "[object Object]" en
// interpolation. On en extrait un texte exploitable (message, JSON, ou fallback).
function fmtSendErr(res) {
  const e = res && (res.error != null ? res.error : res.reason)
  if (e == null) return 'inconnu'
  if (typeof e === 'string') return e
  try { return JSON.stringify(e) } catch (_) { return String(e) }
}

// ⚠ `hasMessagingThread` A ETE SUPPRIMEE ICI — elle mentait, et c'est
// `lib/canal-voyageur.js` qui repond desormais.
// Elle rendait « oui, il y a un fil » pour toute source non vide et differente de
// 'direct' — donc OUI pour `Offline`, le nom que Channex donne a une reservation
// entree par le CRS. GuestFlow tentait l'envoi, Channex repondait HTTP 422
// `not_supported` (verifie chez le provider le 16 septembre 2026), et comme
// `message_sent_log` etait ecrit AVANT l'envoi, trois reservations portent un
// `booking_confirmed` marque envoye que le voyageur n'a jamais recu. Le fil cote
// hote affichait un message livre : un faux vert, pas une panne — c'est pire,
// parce que personne ne cherche.
//
// La regle des canaux Beds24 (channel / apiSource / referer) y est reprise TELLE
// QUELLE dans `aUnCanalDeVente` : la changer couperait des envois OTA qui marchent.

// ─── Routage dual-provider ───────────────────────────────────────────────────
// property.provider = 'channex' → source bookings_snapshot + envoi moteur channel.
// sinon (beds24 / non defini)   → comportement historique inchange.

// Bookings d'un bien channel depuis bookings_snapshot (fenetre -7j/+30j SUR
// L'ARRIVEE).
//
// ⚠ LIMITE CONNUE, PRE-EXISTANTE, signalee en review le 7 septembre 2026 et
// LAISSEE TELLE QUELLE ce jour-la. La fenetre porte sur `arrival` seulement.
// Un sejour long, commence il y a plus de 7 jours et encore en cours, sort donc
// de la fenetre — et ne recevra jamais son message reference sur le DEPART
// (`checkAndSendTemplate`, reference 'departure').
//
// Le comportement est INCHANGE : l'ancien filtre JavaScript excluait exactement
// les memes sejours. Le deplacer dans la requete ne l'a ni cree ni aggrave.
// L'elargir a un chevauchement (`departure >= from AND arrival <= to`) enverrait
// des messages qui ne partaient pas jusqu'ici : c'est un changement de
// comportement d'un cron d'envoi, pas un correctif d'incident. A trancher a
// part.
// Mappe vers le format attendu par le metier : { id, firstName, lastName, arrival, departure }.
// ⚠ L'ANTI-DOUBLON DOIT S'ECRIRE, MEME SI L'EMPREINTE NE PASSE PAS.
// Ce journal est la SEULE chose qui empeche un message de repartir a chaque tick
// du cron */5. Or `stay_key` est une colonne recente : deployer ce code avant sa
// migration ferait rejeter l'upsert entier par PostgREST (PGRST204, colonne
// absente du cache de schema) — le message vient d'etre envoye, et rien ne le
// note. Le voyageur le recevrait toutes les cinq minutes.
//
// On tente donc AVEC l'empreinte, et on retombe SANS elle si la colonne n'existe
// pas encore. Le repli protege moins bien (il ne survit pas a un remapping),
// mais il protege — et il le DIT, au lieu de se taire.
async function noterEnvoi (supabase, { userId, bookingId, templateId, empreinte, sentAt }) {
  const base = { user_id: userId, booking_id: String(bookingId), template_id: templateId }
  if (sentAt) base.sent_at = sentAt
  const opts = { onConflict: 'user_id,booking_id,template_id', ignoreDuplicates: true }

  const { error } = await supabase.from('message_sent_log')
    .upsert({ ...base, stay_key: empreinte || null }, opts)
  if (!error) return true

  console.error(`[message_sent_log] ecriture avec empreinte refusee (${error.message})`
    + ' — repli sans empreinte')
  const { error: e2 } = await supabase.from('message_sent_log').upsert(base, opts)
  if (e2) {
    // Ici, plus rien ne protege : on le hurle.
    console.error(`[message_sent_log] ECHEC TOTAL pour booking ${bookingId} / template `
      + `${templateId} : ${e2.message}. LE MESSAGE PEUT REPARTIR AU PROCHAIN TICK.`)
    try {
      const { reportIncident } = require('./founder-notify')
      await reportIncident('anti_doublon_message_hs', {
        userId, propertyId: null, propertyName: null, threshold: 1,
        detail: `message_sent_log inecrivable (booking ${bookingId}, template ${templateId}) : `
          + `${e2.message}. Un message deja envoye peut repartir a chaque cycle.`
      })
    } catch (e) { console.error('[message_sent_log] alerte non partie :', e.message) }
    return false
  }
  return true
}

async function fetchChannelBookings(userId, property) {
  const from = new Date(); from.setDate(from.getDate() - 7)
  const to   = new Date(); to.setDate(to.getDate() + 30)
  const isoFrom = from.toISOString().slice(0, 10)
  const isoTo   = to.toISOString().slice(0, 10)

  // ⚠ LA FENETRE EST DANS LA REQUETE. INCIDENT DU 7 SEPTEMBRE 2026.
  // L'en-tete de cette fonction annonce « fenetre -7j/+30j » depuis toujours,
  // mais elle etait appliquee en JavaScript APRES avoir tout charge. PostgREST
  // plafonne un rendu a 1000 lignes SANS ERREUR : au-dela, les reservations les
  // plus recentes disparaissaient — donc les messages voyageurs correspondants
  // n'etaient jamais envoyes, en silence.
  // Meme defaut que celui trouve sur api/menages-public.js le meme jour.
  const { data: rows, error } = await supabase
    .from('bookings_snapshot')
    .select('booking_id, snapshot')
    .eq('user_id', userId)
    .eq('property_id', String(property.id))
    .gte('snapshot->>arrival', isoFrom)
    .lte('snapshot->>arrival', isoTo)
  // ⚠ L'ERREUR ETAIT AVALEE. Constat de review du 7 septembre.
  // Une panne transitoire rendait `rows` null, donc AUCUNE reservation, donc
  // « rien a envoyer » : ni message de bienvenue, ni message d'arrivee, ni
  // message de depart pour ce bien sur ce cycle — sans une ligne de journal, et
  // avec un rapport de cron reussi. C'est la meme « liste faussement vide » que
  // l'incident du jour, par une autre porte.
  if (error) {
    console.error('[cron-messages] lecture bookings_snapshot echec', String(property.id), error.message)
    throw new Error(`bookings_snapshot : ${error.message}`)
  }

  return (rows || [])
    // provider : porte par le snapshot depuis l'unification ; force ici pour les
    // lignes ecrites AVANT, sinon leur statut serait lu avec la table du mauvais
    // provider par les consommateurs a source mixte (cron-arrival-code).
    .map(r => {
      const snap = r.snapshot || {}
      return { id: r.booking_id, ...snap, provider: snap.provider || property.provider || 'channex' }
    })
    .filter(b => b.arrival && isActiveStatus(b))
    .filter(b => {
      const a = new Date(b.arrival)
      return a >= from && a <= to
    })
}

// Envoi message voyageur.
//
// DEUX ROUTAGES, DANS CET ORDRE :
//   1. par la SOURCE de la reservation — quel canal de sortie (lib/canal-voyageur.js)
//   2. par le PROVIDER du bien        — par quelle API, quand c'est la messagerie OTA
//
// Le premier est celui qui manquait : sans lui, une reservation `Offline` partait
// vers l'API messages de Channex, qui rend HTTP 422 `not_supported`.
//
// ⚠ LE 3e ARGUMENT EST LE BOOKING, PLUS SEULEMENT SON ID. C'est lui qui porte la
// source et l'adresse. Un appelant qui passe encore un identifiant nu garde
// exactement le comportement d'avant (routage par provider) : aucune regression,
// mais aucune correction non plus — les appelants du depot passent tous l'objet.
//
// Retour NORMALISE sur { ok } : channex.sendMessage renvoie { success }, sendViaBeds24
// renvoie { ok }. Sans cette normalisation, tout test `.ok` cote Channex vaut undefined
// (bug historique : echecs d'envoi Channex silencieux). On expose toujours { ok, error }.
async function sendGuestMessage(beds24Key, property, booking, message, options = {}) {
  const estObjet = booking && typeof booking === 'object'
  const bookingId = estObjet ? String(booking.id) : String(booking)

  // Un identifiant nu ne dit rien de la source : on ne peut que faire comme avant.
  const decision = estObjet ? canalPour(booking) : { canal: CANAL.OTA, motif: MOTIF.MESSAGERIE_OTA }

  if (decision.canal === CANAL.AUCUN) {
    return { ok: false, canal: decision.canal, motif: decision.motif,
             error: MOTIF_LISIBLE[decision.motif] || decision.motif }
  }

  if (decision.canal === CANAL.EMAIL) {
    if (!ENVOI_EMAIL_BRANCHE) {
      // Garde de survie : l'interrupteur est ouvert depuis l'etape 3, mais le
      // refermer doit rester un geste sans danger, pas une panne.
      return { ok: false, differe: true, canal: decision.canal, motif: decision.motif,
               destinataire: decision.destinataire, error: 'canal e-mail coupe' }
    }

    // ⚠ LE COMPTE PROPRIETAIRE DU BIEN, PAS L'APPELANT. C'est sa cle Brevo, ses
    // credits, son domaine d'expedition. Sans `userId`, on n'envoie pas : deviner
    // le compte ici ferait partir un message sur la cle de quelqu'un d'autre.
    const userId = options.userId || property?.user_id || null
    if (!userId) {
      return { ok: false, canal: decision.canal, motif: decision.motif, permanent: true,
               error: 'compte proprietaire inconnu — envoi e-mail impossible' }
    }

    const envoi = await envoyerEmailVoyageur({
      userId,
      destinataire: decision.destinataire,
      sujet: options.sujet || sujetPour(options.eventType, property?.name),
      texte: message,
      // Pour qu'un quota Brevo epuise s'annonce AVEC le bien concerne.
      propertyId: property?.id, propertyName: property?.name,
      // ⚠ SANS LUI, PAS D'ADRESSE DE REPONSE : le voyageur repondrait a l'hote
      // dans sa boite, et sa reponse n'entrerait jamais dans le fil.
      bookingId
    })
    return {
      ok: envoi.ok === true,
      canal: decision.canal,
      destinataire: decision.destinataire,
      expediteur: envoi.expediteur || null,
      // `permanent` commande l'abandon cote appelant : une adresse invalide ne
      // deviendra pas valide en reessayant toutes les cinq minutes.
      permanent: envoi.ok ? false : envoi.permanent === true,
      // ⚠ `quota` DOIT TRAVERSER. Il etait perdu ici, donc la branche « quota »
      // de `faut_il_abandonner_email` etait morte : un forfait Brevo journalier
      // epuise se faisait COMPTER comme un echec ordinaire et le message etait
      // abandonne au bout de 25 minutes, alors que le quota repart a minuit.
      // Constat de review — le test du 429 n'exercait que le module d'envoi,
      // jamais le chemin qui le traverse.
      quota: envoi.ok ? false : envoi.quota === true,
      // ⚠ `incertain` AUSSI (dette 141, review 3, constat 1) : Brevo coupe
      // PENDANT le POST, le voyageur a peut-etre recu le message. Perdu ici, le
      // code d'acces d'une reservation Offline s'annoncait « NON ENVOYÉ : a lui
      // transmettre vous-meme » — un double envoi au voyageur.
      incertain: envoi.ok ? false : envoi.incertain === true,
      error: envoi.ok ? null : envoi.raison
    }
  }

  if (property.provider === 'channex' || property.provider === 'channel') {
    const channelEngine = require('./channels/channex')
    const r = await channelEngine.sendMessage({}, { bookingId, message })
    return {
      ok:    r?.success === true,
      canal: CANAL.OTA,
      status: r?.status,
      // ⚠ LES DEUX DRAPEAUX TRAVERSENT, et sans eux `lib/envoi-ota.js` devrait
      // deviner une issue a partir d'un code HTTP seul — ce qu'il ne peut pas
      // faire : `status: 0` couvre a la fois la panne reseau (incertain) et le
      // corps non serialisable (permanent).
      incertain: r?.incertain === true,
      permanent: r?.permanent === true,
      error: r?.success ? null : (r?.data?.errors?.code || ('HTTP ' + r?.status)),
      // Le delai demande par le partenaire sur un refus « trop de requetes » :
      // mesure seulement, il entre dans l'incident (lib/envoi-ota.js).
      ...(r?.retryAfter != null ? { retryAfter: r.retryAfter } : {}),
      raw:   r?.data
    }
  }
  const r = await sendViaBeds24(beds24Key, bookingId, message)
  return { ...r, canal: CANAL.OTA }
}

// ─── Qu'un e-mail rate ne parte pas en boucle, ni en silence ─────────────────
// Rend `true` quand l'appelant doit ABANDONNER (et donc journaliser pour arreter
// le rejeu), `false` quand il doit laisser le message repartir au prochain tick.
//
// Trois issues, et elles ne se confondent pas :
//   PERMANENT  (adresse invalide, expediteur non verifie, rien de configure)
//              -> aucun essai n'y changera rien. On abandonne tout de suite et on
//                 previent l'hote : c'est un geste de sa part qu'il faut.
//   QUOTA      (429/402) -> on repassera. NON COMPTE : un forfait journalier
//              epuise rend 429 toute la journee, et un plafond l'abandonnerait en
//              vingt minutes alors qu'il se retablit a minuit. Il a deja son
//              signalement propre, qui ne sonne qu'une fois.
//   TRANSITOIRE (5xx, reseau) -> on repassera, mais on COMPTE. Au plafond, on
//              abandonne et on le dit : un message qui rate depuis 24 h ne part
//              plus, et personne ne doit l'apprendre par hasard.
async function faut_il_abandonner_email (sendRes, { userId, property, bookingId, templateId, quoi }) {
  const { reportIncident } = require('./founder-notify')
  const detail = `${quoi} (réservation ${bookingId}) : ${fmtSendErr(sendRes)}`

  if (sendRes?.permanent) {
    console.error(`[Messages] e-mail ABANDONNE (echec definitif) ${bookingId} : ${fmtSendErr(sendRes)}`)
    await reportIncident('email_voyageur_abandon', {
      userId, propertyId: property?.id != null ? String(property.id) : null,
      propertyName: property?.name, threshold: 1,
      detail: `${detail} — echec definitif, le message NE PARTIRA PAS sans un geste de votre part.`
    })
    return true
  }

  if (sendRes?.quota) {
    console.warn(`[Messages] e-mail reporte (quota Brevo) ${bookingId} — non compte dans le plafond`)
    return false
  }

  await noterEchecEmail({
    userId, propertyId: property?.id, propertyName: property?.name,
    bookingId, templateId, raison: fmtSendErr(sendRes)
  })
  const tentatives = await compterEchecs(bookingId, templateId)
  if (tentatives >= MAX_TENTATIVES_EMAIL) {
    console.error(`[Messages] e-mail ABANDONNE apres ${tentatives} tentatives ${bookingId}`)
    await reportIncident('email_voyageur_abandon', {
      userId, propertyId: property?.id != null ? String(property.id) : null,
      propertyName: property?.name, threshold: 1,
      detail: `${detail} — ${tentatives} tentatives en 24 h, on arrete. Le message NE PARTIRA PAS.`
    })
    return true
  }
  console.warn(`[Messages] e-mail en echec ${bookingId} (tentative ${tentatives}/${MAX_TENTATIVES_EMAIL}) : ${fmtSendErr(sendRes)}`)
  return false
}

// ─── UN SEUL ENDROIT POUR LES TROIS ISSUES D'UN ENVOI ───────────────────────
// ⚠ APPELE PAR LES DEUX SITES D'ENVOI, ET C'EST LA MOITIE DU CORRECTIF.
// `cron-messages.js` envoie a deux endroits — `checkAndSendTemplate` (messages
// programmes) et `triggerTemplates` (sur evenement) — et le defaut du
// 29 octobre 2026 vivait dans les DEUX, recopie a l'identique. Corriger un seul
// site est le motif que ce depot paie en boucle : on factorise.
//
// CE QUI CHANGE : plus rien n'est ecrit AVANT l'envoi, sur aucun canal.
//   · LIVRE      -> journal + fil, et c'est la seule issue qui ecrit.
//   · REFUS      -> le provider a repondu : rien n'est ecrit, on COMPTE, et le
//                   cron reessaiera au palier suivant (plafond a 5 en 24 h).
//   · INCERTAIN  -> l'appel a leve : le message a PEUT-ETRE ete recu. Rien
//                   n'est ecrit, et AUCUN rejeu — une ligne « a verifier »
//                   bloque les tentatives jusqu'a un geste humain.
//   · PERMANENT  -> rien n'y changera : on abandonne et on le dit.
// Le fil ne montre jamais comme parti un message non delivre.
// ⚠ `rejouable` : TOUS LES ENVOIS N'ONT PAS DE SECONDE CHANCE. Les messages
// programmes repassent a chaque tick de cron tant que le sejour court — le
// plafond et les paliers ont un sens. Un envoi SUR EVENEMENT, lui, est
// one-shot : `triggerTemplates` marque l'evenement traite juste apres, quoi
// qu'il arrive. Y attendre cinq tentatives qui ne viendront jamais, c'est ne
// jamais alerter — on previent donc tout de suite, et on ne compte pas.
async function envoyerEtJournaliser ({ userId, beds24Key, property, booking, message,
  template, eventType, guestName, decision, results, rejouable = true }) {
  const bookingId = String(booking.id)
  const estOta = decision.canal !== CANAL.EMAIL
  const commun = { userId, propertyId: property.id, propertyName: property.name,
    bookingId, templateId: template.id, eventType, voyageur: guestName }

  // ⚠ IL N'Y A PLUS DE PORTE ICI, ET C'EST LE CORRECTIF DU CONSTAT HAUT.
  // La porte est consultee par les DEUX moteurs avant la generation, et c'est
  // elle qui pose l'arret au plafond (`porteOta`, lib/envoi-ota.js). En garder
  // une seconde copie ici produisait trois lectures Supabase de plus par
  // message pour une branche que l'amont rendait inatteignable.

  // ⚠ LE VERROU AVANT L'APPEL AU PROVIDER. Ne plus rien ecrire avant l'envoi a
  // emporte la protection anti-doublon que le defaut procurait par accident :
  // deux passages concurrents liraient « aucun journal » et enverraient les
  // deux. Le verrou la rend explicite.
  const tenue = estOta ? await tenirEnvoi({ userId, bookingId, templateId: template.id }) : { ok: true }
  if (!tenue.ok) {
    console.log(`[Messages] ${eventType} ${bookingId} non tente (${tenue.motif})`)
    return { livre: false, motif: tenue.motif }
  }

  let sendRes
  try {
    sendRes = await sendGuestMessage(beds24Key, property, booking, message,
      { userId, eventType })
  } finally {
    // ⚠ RELACHE DANS TOUS LES CAS, y compris si l'envoi leve : un verrou non
    // relache bloquerait ce message jusqu'a son expiration pour rien. Et il est
    // relache AVANT le journal : si l'ecriture du journal echoue, c'est le
    // blocage « a verifier » qui prend le relais, pas une tenue qui expire.
    // ⚠ AVEC SON JETON : on ne supprime que SA propre tenue.
    await relacherEnvoi(tenue.key, tenue.token)
  }

  if (sendRes?.ok) {
    // Envoi reussi : MAINTENANT on note, et le fil dit la verite.
    await supabase.from('conversations').insert({
      user_id: userId,
      property_id: String(property.id),
      guest_name: guestName,
      guest_message: `[AUTO: ${eventType}]`,
      agent_reply: message,
      book_id: bookingId
    })
    const note = await noterEnvoi(supabase, { userId, bookingId, templateId: template.id,
      empreinte: codeOtaBrut(booking) })
    // ⚠ ENVOI REUSSI MAIS JOURNAL INECRIVABLE : LE MESSAGE REPARTIRAIT AU TICK
    // SUIVANT. `noterEnvoi` le hurle deja depuis septembre (« LE MESSAGE PEUT
    // REPARTIR AU PROCHAIN TICK ») sans que rien ne l'empeche — defaut
    // ANTERIEUR a ce correctif, que je ferme ici parce que c'est le meme risque
    // irreversible : un voyageur qui recoit deux fois le meme message. On pose
    // le blocage « a verifier », qui ne se rejoue jamais seul.
    if (note === false && estOta) {
      await noterAVerifierOta({ ...commun, message,
        raison: 'envoi REUSSI mais anti-doublon inecrivable — bloque pour ne pas renvoyer' })
    }
    console.log(`[Messages] Mode Auto — ${eventType} envoyé booking ${bookingId} (${decision.canal})`)
    return { livre: true, motif: ISSUE.LIVRE }
  }

  results?.errors?.push({ context: 'send_message', property_id: String(property.id),
    booking_id: bookingId, error: sendRes?.error || 'echec envoi' })

  // L'e-mail garde son propre cycle de vie, inchange : trois issues deja
  // distinguees (permanent / quota non compte / transitoire compte).
  if (!estOta) {
    // ⚠ UN E-MAIL ONE-SHOT N'ATTEND PAS LE PLAFOND (constat d'une revue : ma
    // factorisation avait emporte cette distinction, et l'assertion qui la
    // tenait). `faut_il_abandonner_email` COMPTE les tentatives pour decider
    // quand renoncer ; ce chemin-ci n'en aura JAMAIS qu'une, l'evenement etant
    // marque traite juste apres. Attendre cinq tentatives qui ne viendront pas,
    // c'est ne jamais alerter — et avant ce chantier, l'alerte partait des la
    // deuxieme occurrence. Un echec ici est un abandon par nature, quota
    // compris : le quota se retablira, pas l'evenement.
    if (!rejouable) {
      results?.errors?.push({ context: 'send_message_one_shot', property_id: String(property.id),
        booking_id: bookingId,
        error: `${eventType} non envoye et NON REJOUABLE : ${sendRes?.error || 'echec envoi e-mail'}` })
      if (!sendRes?.differe) {
        await reportIncident('email_voyageur_abandon', {
          userId, propertyId: String(property.id), propertyName: property.name, threshold: 1,
          detail: `E-mail « ${eventType} » (réservation ${bookingId}) : ${fmtSendErr(sendRes)} — `
            + 'cet envoi n\'a pas de seconde chance, le message NE PARTIRA PAS.'
        })
      }
      return { livre: false, motif: 'email_one_shot' }
    }
    const abandon = sendRes?.differe
      ? false
      : await faut_il_abandonner_email(sendRes, { userId, property, bookingId,
          templateId: template.id, quoi: `E-mail « ${eventType} »` })
    // ⚠ L'ABANDON S'ECRIT. Sans cette ligne, un message qu'on a decide de ne
    // plus envoyer repartirait quand meme a chaque tick.
    if (abandon) {
      await noterEnvoi(supabase, { userId, bookingId, templateId: template.id,
        empreinte: codeOtaBrut(booking) })
    }
    return { livre: false, motif: 'email' }
  }

  const issue = classerEnvoiOta(sendRes)
  // ⚠ LE STATUT DU PROVIDER ENTRE DANS L'INCIDENT, et ce n'est pas du confort.
  // Les cinq echecs du 29 octobre 2026 n'ont laisse que la chaine
  // `http_too_many_requests` : impossible de savoir, apres coup, si Channex
  // avait repondu 429, 422 ou 200 avec un refus en corps — donc impossible de
  // trancher la cause en lecture seule. La prochaine occurrence portera son
  // statut.
  const raison = Number.isFinite(Number(sendRes?.status)) && Number(sendRes?.status) !== 0
    ? `${fmtSendErr(sendRes)} (HTTP ${sendRes.status})`
    : fmtSendErr(sendRes)
  console.error(`[Messages] ECHEC envoi ${eventType} booking ${bookingId}`
    + ` [${issue}] : ${raison}`)

  if (issue === ISSUE.INCERTAIN) {
    await noterAVerifierOta({ ...commun, message, raison })
    return { livre: false, motif: ISSUE.INCERTAIN }
  }
  if (issue === ISSUE.PERMANENT) {
    // ⚠ L'ARRET EST CE QUI MANQUAIT, et la regle est ecrite dix lignes plus
    // haut pour l'e-mail : « sans cette ligne, un message qu'on a decide de ne
    // plus envoyer repartirait quand meme a chaque tick ». Sans lui, le
    // provider etait rappele a chaque passage et un NOUVEL incident insere.
    await noterArretOta({ ...commun, raison })
    return { livre: false, motif: ISSUE.PERMANENT }
  }

  // REFUS : le provider a repondu, le message n'est pas parti.
  if (!rejouable) {
    // One-shot : c'est un abandon par nature, et il doit s'annoncer tout de
    // suite — pas au bout d'un plafond qu'on n'atteindra jamais.
    results?.errors?.push({ context: 'send_message_one_shot', property_id: String(property.id),
      booking_id: bookingId,
      error: `${eventType} non envoye et NON REJOUABLE : ${sendRes?.error || 'echec envoi'}` })
    await noterArretOta({ ...commun,
      raison: raison + ' — envoi sur evenement, sans seconde chance' })
    return { livre: false, motif: ISSUE.REFUS }
  }
  // Rejouable : on COMPTE, et le cron reessaiera au palier suivant.
  await noterRefusOta({ ...commun, raison })
  await reportIncident('send_failure', { userId, propertyId: property.id,
    propertyName: property.name, threshold: 2,
    detail: `Echec envoi ${eventType} (booking ${bookingId}) : ${raison}` })
  return { livre: false, motif: ISSUE.REFUS }
}

// ─── Process messages automatiques pour une propriété ────────────────────────
// Récupère les templates actifs arrival/departure, fetch les bookings dans une
// fenêtre -7j/+30j, et checkAndSendTemplate pour chaque combinaison.
async function processMessageTemplates(userId, beds24Key, property, results) {
  // ⚠ LA GARDE LA PLUS IMPORTANTE DU LOT : UN BIEN MIGRE N'ENVOIE PLUS RIEN
  // DEPUIS LE COTE BEDS24.
  // `api/cron.js` boucle sur la liste LIVE du compte Beds24, ou le bien migre
  // figure toujours. Sans elle, le voyageur recoit ses messages DEUX FOIS :
  // une par la chaine Channex, une par celle de Beds24. C'est la regle gravee
  // par Thierry — « il ne faut pas envoyer des messages deja envoyes au
  // voyageur ». L'empreinte de sejour (`message_sent_log.stay_key`) reste le
  // filet, mais un filet n'est pas une garde : elle ne couvre pas un template
  // que l'autre chaine n'a pas encore envoye.
  // ⚠ CETTE FONCTION SERT LES DEUX BOUCLES — Beds24 ET Channex. La garde ne
  // s'adresse qu'aux biens Beds24 : demander a une cle Channex si elle est une
  // cle Beds24 migree n'a pas de sens, et une garde AVEUGLE (repli ferme) y
  // repondait « oui », suspendant messages et codes d'acces sur des biens sains.
  // Constat de Thierry le 14 septembre 2026, apres le premier « Gateway
  // Timeout » reel. Voir [cles-migrees].
  if (await motifNonSyncPourBien(supabase, userId, property, 'beds24')) return

  // Kill switch : bien en pause -> aucun message auto (ni envoi, ni tache). La synchro
  // (bookings_snapshot) a deja tourne en amont dans le cron, elle n'est pas touchee.
  if (await isAutomationPaused(userId, String(property.id))) return

  const { data: templates } = await supabase
    .from('message_templates')
    .select('*')
    .eq('user_id', userId)
    .eq('property_id', String(property.id))
    .eq('active', true)
    .in('event_type', ['arrival', 'departure'])

  if (!templates?.length) return

  // Le chemin Channex filtre deja par isActiveStatus (fetchChannelBookings) ;
  // le chemin Beds24 s'appuyait sur le fait que l'API exclut les annulations par
  // defaut. Ce n'est plus une garantie a laquelle se fier : fetchBookings sait
  // desormais les demander (`includeCancelled`, active par lib/cron-bookings.js).
  // On filtre ici pour que les deux chemins disent la meme chose, et pour qu'une
  // future activation de l'option n'envoie pas « bienvenue » a un voyageur dont
  // le sejour est annule.
  const bookings = (property.provider === 'channex' || property.provider === 'channel')
    ? await fetchChannelBookings(userId, property)
    : (await fetchBookings(beds24Key, property.id, { daysBefore: 7, daysAfter: 30 }))
        .filter(b => isActiveStatus(b, 'beds24'))

  for (const booking of bookings) {
    for (const template of templates) {
      await checkAndSendTemplate(userId, beds24Key, property, booking, template, results)
    }
  }
}

// ─── Vérif et envoi d'un template arrival/departure ──────────────────────────
async function checkAndSendTemplate(userId, beds24Key, property, booking, template, results) {
  const bookingId = String(booking.id)

  // ─── PAR OU CE MESSAGE SORT-IL ? ───────────────────────────────────────────
  // La decision est prise ICI, avant tout le reste, parce qu'elle commande
  // l'ORDRE du journal anti-doublon plus bas : ecrit AVANT l'envoi pour la
  // messagerie OTA (comportement historique, anti-boucle), APRES un succes pour
  // l'e-mail (decision de Thierry, 16 septembre 2026 — un echec Brevo ne doit pas
  // condamner le message).
  const decision = canalPour(booking)

  // Aucun canal : on ne tente rien, et on n'ecrit rien. `pas_d_email` se voit sur
  // la fiche de la reservation (badge), pas dans une alerte qui sonnerait toutes
  // les heures sans qu'aucun geste ne la fasse taire — un etat n'est pas une panne.
  // Silencieux a dessein : ce chemin repasse a chaque tick.
  if (decision.canal === CANAL.AUCUN) return

  // ⚠ SORTIE AVANT LA GENERATION, TANT QUE L'ENVOI N'EXISTE PAS (etape 3).
  // Constat de review : le retour anticipe etait place APRES `generateAutoMessage`,
  // donc un appel Claude Haiku partait pour CHAQUE reservation Offline et CHAQUE
  // template, a CHAQUE tick du cron */5, sur toute la fenetre -7j/+30j — pour un
  // message qui ne partait pas. Avant ce chantier, le journal ecrit en amont
  // court-circuitait des le second passage ; en le deplacant apres l'envoi, on a
  // ouvert la porte a une depense repetee. Le depot vient de payer un 504 sur ce
  // meme budget de cron.
  //
  // Rien n'est ecrit : ni journal, ni tache de validation. Le message partira pour
  // de bon a l'etape 3 — ce chemin-ci est rejouable, le cron le reexamine a chaque
  // tick (ce qui n'est PAS vrai de `triggerTemplates`, voir la note la-bas).
  if (decision.canal === CANAL.EMAIL && !ENVOI_EMAIL_BRANCHE) {
    if (results) results.emailEnAttente = (results.emailEnAttente || 0) + 1
    return
  }
  const now       = new Date()
  const today     = now.toISOString().split('T')[0]

  let refDate = null
  if (template.reference === 'arrival')   refDate = booking.arrival
  if (template.reference === 'departure') refDate = booking.departure
  if (!refDate) return

  const targetDate = new Date(refDate)
  targetDate.setDate(targetDate.getDate() + (template.offset_days || 0))
  const targetDateStr = targetDate.toISOString().split('T')[0]

  // RATTRAPAGE : eligible tant que ca a du sens ET pas encore envoye (le
  // message_sent_log plus bas reste l'anti-doublon). On ne se limite plus au
  // seul jour cible : si le cron a rate la fenetre, on rattrape aux ticks
  // suivants tant que le sejour n'est pas termine.
  //   borne basse : jour cible atteint (targetDateStr <= today)
  //   borne haute : voyageur encore present (departure >= today)
  const isToday     = targetDateStr === today
  const isReached   = targetDateStr <= today
  const stayOngoing = !booking.departure || booking.departure >= today
  if (!isReached || !stayOngoing) return

  // Garde-fou horaire : uniquement le jour cible. En rattrapage (jour cible
  // deja passe), on envoie sans attendre l'heure configuree.
  const [sendHour] = (template.send_time || '10:00').split(':').map(Number)
  if (isToday && now.getHours() < sendHour) return

  // ANTI-BOUCLE : limit(1), PAS maybeSingle. maybeSingle renvoie { data:null, error:PGRST116 }
  // des qu'il existe >=2 lignes (message_sent_log peut en accumuler sur une course) -> alreadySent
  // falsy -> le message repart a CHAQUE tick cron, la table gonfle, la dedup ne tient plus jamais.
  // limit(1) : des qu'au moins une ligne existe, on skip (robuste quel que soit le nombre de lignes).
  const { data: sentRows } = await supabase
    .from('message_sent_log')
    .select('id')
    .eq('user_id', userId)
    .eq('booking_id', bookingId)
    .eq('template_id', template.id)
    .limit(1)
  if (sentRows && sentRows.length) return

  // ⚠ SECONDE GARDE : L'EMPREINTE DE SEJOUR, QUI SURVIT AU CHANGEMENT D'ID.
  // `booking_id` ne traverse PAS un changement de channel manager : au remapping
  // d'un logement, l'OTA rend ses sejours a venir avec de NOUVEAUX identifiants,
  // le journal ne les reconnait pas, et tous les messages repartent. Mesure du
  // 10 septembre 2026 sur les deux biens de Bagneres : 13 messages DEJA RECUS
  // auraient ete renvoyes aux voyageurs des 11 sejours a venir.
  //
  // Le code de reservation de l'OTA, lui, est le meme des deux cotes — c'est ce
  // sur quoi le plan de bascule fonde sa reconciliation, et ce qui rattache
  // deja les avis voyageurs.
  //
  // Une reservation DIRECTE n'en a pas : elle garde la seule garde par
  // `booking_id`, ce qui suffit — aucun OTA ne la reimportera.
  const empreinte = codeOtaBrut(booking)
  if (empreinte) {
    const { data: dejaVu } = await supabase
      .from('message_sent_log')
      .select('id')
      .eq('user_id', userId)
      .eq('stay_key', empreinte)
      .eq('template_id', template.id)
      .limit(1)
    if (dejaVu && dejaVu.length) {
      // ⚠ UNE TRACE, PARCE QU'UN MESSAGE SUPPRIME DOIT SE VOIR.
      // Sans elle, rien ne distingue « protege correctement » de « etouffe a
      // tort » — et cette garde est muette par nature : elle empeche un envoi.
      console.log(`[Messages] ${template.event_type} deja envoye pour le sejour ${empreinte} `
        + `(booking ${bookingId}) — empreinte reconnue, envoi supprime`)
      return
    }
  }

  // ⚠ LA PORTE DU REJEU AVANT L'APPEL PAYANT A HAIKU (constat d'une revue
  // independante). `generateAutoMessage` est un appel Anthropic : un message en
  // palier, au plafond ou ARRETE en payait un a chaque tick. Avant ce
  // chantier, le `message_sent_log` ecrit avant l'envoi court-circuitait des le
  // second tick — le correctif avait retire ce frein sans le remplacer.
  //
  // ⚠ ELLE EST APPELEE AUX DEUX SITES, ET C'EST LE PRIX ASSUME : la factoriser
  // dans `envoyerEtJournaliser` la mettait APRES la generation. La decision
  // elle-meme reste dans un seul module ; seuls trois lignes d'appel sont en
  // double, et un test verifie l'ordre dans les deux moteurs.

  // Blocage conditionnel : si le template exige un logement en statut 'ready'
  // (typiquement pour envoyer le code d'acces), on attend que le menage soit
  // termine. Skip silencieux, le cron reessaiera au prochain tour (5 min).
  if (template.require_ready_status) {
    const propStatus = await getStatus(userId, String(property.id))
    if (!propStatus || propStatus.status !== 'ready') {
      console.log(`[Messages] Template "${template.event_type}" bloque : logement ${property.id} n'est pas 'ready' (actuel: ${propStatus?.status || 'aucun'})`)
      return
    }
  }

  const guestName = `${booking.firstName || ''} ${booking.lastName || ''}`.trim() || 'Voyageur'

  // ⚠ LE MODE DU BIEN SE LIT AVANT LA PORTE, ET C'EST UN CONSTAT DE REVUE.
  // J'avais place la porte plus haut, donc AVANT de savoir si le bien est en
  // Auto : un message arrete etouffait aussi la PROPOSITION du mode Test, et
  // l'hote perdait le chemin manuel — le seul qui lui restait pour envoyer ce
  // message a la main. En mode Test il n'y a pas d'envoi, donc pas de rejeu a
  // plafonner : la porte n'a rien a y faire.
  const propMode = await getPropertyMode(userId, String(property.id))

  // ⚠ LA PORTE DU REJEU AVANT L'APPEL PAYANT A HAIKU (constat d'une revue
  // independante). `generateAutoMessage` est un appel Anthropic : un message en
  // palier, au plafond ou ARRETE en payait un a chaque tick. Avant ce
  // chantier, le `message_sent_log` ecrit avant l'envoi court-circuitait des le
  // second tick — le correctif avait retire ce frein sans le remplacer.
  //
  // ⚠ ELLE REÇOIT TOUT LE CONTEXTE, parce qu'elle POSE l'arret au plafond.
  // Une porte qui se contentait de refuser laissait le plafond sans alarme et
  // le message repartait a l'expiration de la fenetre (voir `porteOta`).
  if (propMode === 'auto' && decision.canal !== CANAL.EMAIL) {
    const avant = await porteOta({ userId, propertyId: property.id,
      propertyName: property.name, bookingId, templateId: template.id,
      eventType: template.event_type, voyageur: guestName })
    if (!avant.ok) {
      console.log(`[Messages] ${template.event_type} ${bookingId} non tente avant generation `
        + `(${avant.motif}) : ${avant.detail || ''}`)
      return
    }
  }
  // ⚠ UNE PANNE DE LECTURE ARRETE L'ENVOI. Sans ca, le message partirait marque
  // `[TÉLÉPHONE HÔTE]` en accusant la configuration de l'hote au lieu de la panne.
  let k
  try { k = await knowledgeDuBien(userId, String(property.id)) }
  catch (e) { console.error(`[Messages] ${property.id} : ${e.message} — envoi suspendu`); return }
  // ⚠ LA LANGUE DU VOYAGEUR, LUE SEULEMENT QUAND LE MESSAGE VA ETRE PREPARE :
  // `generateAutoMessage` n'appelle cette fonction qu'apres ses gardes (spec
  // §5.1, review 1 constat 7). Le mode Test aussi — sa proposition est dans sa
  // langue (decision de Thierry du 14 decembre 2026). Inconnue ou fr : null.
  const langue    = () => langueDuMessage({ userId, booking })
  const message   = await generateAutoMessage(template, booking, property, guestName, k, userId, langue)
  if (!message) return

  // ⚠ UN CODE NON RESOLU NE PART PAS, MAIS LE MESSAGE EST PREPARE — decision de
  // Thierry du 3 novembre 2026 (lot 1b), corrigee apres review : ma premiere
  // version refusait la GENERATION, donc elle fermait aussi la proposition que
  // l'hote complete a la main. Ici, on bascule simplement vers le chemin de la
  // validation manuelle : l'hote relit, colle le code, envoie. C'est le seul
  // chemin qui existe pour un code — la base de connaissance ne le porte pas.
  const codeARemplir = hasUnresolvedCode(message)
  // ⚠ L'ALERTE NE PART QUE SI UN ENVOI ALLAIT AVOIR LIEU — constat de review.
  // En mode Test rien ne partait de toute facon : alerter y annoncerait un
  // « non envoye » qui n'a pas eu lieu. ⚠ Et le cout est pire que le bruit :
  // `reportIncident` anti-spamme par TYPE et par BIEN (1 par heure), donc une
  // alerte inutile ici AVALE le `message_non_envoye` d'un vrai defaut dans
  // l'heure qui suit — un telephone vide, une variable inconnue — et l'hote ne
  // saurait pas que son voyageur n'a rien recu.
  if (propMode === 'auto' && codeARemplir) await prevenirCodeARemplir(userId, property, template, booking)

  if (propMode === 'auto' && !codeARemplir) {
    // ⚠ L'ORDRE DEPEND DU CANAL, ET C'EST LE CŒUR DE CETTE ETAPE.
    //
    // MESSAGERIE OTA — journal AVANT l'envoi, comme depuis toujours. C'est
    // l'anti-boucle : un envoi qui part et n'est pas note repart au tick suivant,
    // toutes les cinq minutes. On assume l'inverse (un echec n'est pas rejoue) —
    // l'incident `send_failure` le dit a l'hote.
    //
    // E-MAIL — journal APRES un succes. Le canal n'a pas la meme physique : un
    // 400 Brevo est definitif et doit pouvoir etre corrige (adresse saisie,
    // expediteur verifie) puis rejoue. Noter avant condamnerait le message,
    // exactement comme le 422 de Channex l'a fait pour trois reservations.
    // ⚠ PLUS RIEN N'EST ECRIT AVANT L'ENVOI, SUR AUCUN CANAL. Les trois issues
    // vivent dans `envoyerEtJournaliser`, partage avec l'autre site d'envoi.
    const envoi = await envoyerEtJournaliser({ userId, beds24Key, property, booking,
      message, template, eventType: template.event_type, guestName, decision, results })

    // ⚠ ET LA DOUBLE ECRITURE SUIT LE MEME SORT. `recordMessage` pose une ligne
    // SORTANTE dans `messages` : la laisser partir sur un echec remettait a
    // l'ecran le message que le voyageur n'a pas recu — le faux vert par
    // l'autre porte.
    if (!envoi.livre) return

    // DOUBLE ECRITURE (etape 2) : message auto sortant dans `messages`, sans
    // toucher a l'INSERT conversations ci-dessus. body = texte REEL envoye
    // (pas la sentinelle [AUTO:]). providerMsgId null -> dedup logique.
    const msgProvider = (property.provider === 'channex' || property.provider === 'channel') ? 'channex' : 'beds24'
    const ota = msgProvider === 'channex'
      ? (booking.source || null)
      : (booking.channel || booking.apiSource || booking.referer || null)
    await recordMessage({
      userId,
      provider:      msgProvider,
      propertyId:    property.id,
      bookingId:     bookingId,
      direction:     'outbound',
      sender:        'auto',
      body:          message,
      providerMsgId: null,
      ota:           ota,
      sentAt:        null,
      kind:          'auto',
      // Le chemin reellement emprunte, pas le provider du bien.
      canal:         decision.canal === CANAL.EMAIL ? 'email' : 'ota'
    })
  } else {
    await supabase.from('agent_tasks').insert({
      user_id: userId,
      property_id: String(property.id),
      book_id: String(bookingId),
      guest_name: guestName,
      guest_message: `[AUTO: ${template.event_type}]`,
      task_type: 'auto_message',
      // ⚠ LE RESUME NOMME LE CODE — constat de review : l'hote ouvrait une
      // proposition dont le resume ne disait rien du marqueur, cliquait Envoyer
      // sans editer, et le voyageur recevait « [CODE À INSÉRER] ». La garde
      // deplacait la porte, elle ne la fermait pas.
      summary: codeARemplir
        ? `Message automatique "${template.event_type}" : COMPLÉTEZ LE CODE D'ACCÈS avant d'envoyer`
        : `Message automatique "${template.event_type}" à valider avant envoi`,
      suggested_reply: message,
      status: 'pending_validation',
      sub_tasks: []
    })
    await noterEnvoi(supabase, { userId, bookingId, templateId: template.id,
      empreinte: codeOtaBrut(booking) })
    // ⚠ LE MEME JOURNAL MENTEUR QU'A L'AUTRE SITE, et mon correctif n'en avait
    // traite qu'UN : mesure sur staging le 3 novembre 2026, un bien en mode
    // AUTO dont l'envoi etait retenu faute de code journalisait « Mode Test ».
    // ⚠ ET L'INVERSE ETAIT FAUX AUSSI (constat de review du lot 3) : un bien en
    // TEST dont le code manque journalisait « Code a remplir », ce qui cachait
    // le mode. Le code ne retient l'envoi qu'en AUTO.
    console.log(`[Messages] ${propMode === 'auto' && codeARemplir ? 'Code a remplir' : 'Mode Test'} — `
      + `${template.event_type} en attente booking ${bookingId}`)
  }

  results.totalAutoMessages++
}

// ─── Trigger templates sur événement (booking_confirmed, menage_done...) ─────
async function triggerTemplates(userId, beds24Key, property, booking, eventType, results) {
  // Kill switch : bien en pause -> aucun message auto evenementiel.
  if (await isAutomationPaused(userId, String(property.id))) return

  const { data: templates } = await supabase
    .from('message_templates')
    .select('*')
    .eq('user_id', userId)
    .eq('property_id', String(property.id))
    .eq('event_type', eventType)
    .eq('active', true)

  if (!templates?.length) return

  const bookingId = String(booking.id)
  const guestName = `${booking.firstName || ''} ${booking.lastName || ''}`.trim() || 'Voyageur'

  // ─── PAR OU CE MESSAGE SORT-IL ? ───────────────────────────────────────────
  // Meme decision, meme raison qu'en tete de `checkAndSendTemplate` : elle
  // commande l'ordre du journal anti-doublon.
  const decision = canalPour(booking)
  if (decision.canal === CANAL.AUCUN) {
    console.log(`[Messages] ${eventType} ignoré booking ${bookingId} : `
      + `${MOTIF_LISIBLE[decision.motif] || decision.motif}`)
    return
  }

  // ⚠ ICI, UN « DIFFERE » EST UNE PERTE SECHE, ET IL FAUT LE DIRE.
  // Constat de review, et c'est le defaut le plus grave trouve sur cette etape.
  // `triggerTemplates` n'a qu'un seul appelant : `consommateurTemplates`, dans le
  // dispatcher, qui consomme un evenement ONE-SHOT et le marque `processed_at`
  // juste apres, quel que soit le resultat. Rien ne le rejouera jamais. Le message
  // de bienvenue d'une reservation Offline creee tant que `ENVOI_EMAIL_BRANCHE`
  // vaut `false` n'est donc pas « en attente » : il est PERDU pour cette
  // reservation. (`checkAndSendTemplate`, lui, est rejoue a chaque tick du cron :
  // le meme mot n'y a pas le meme sens.)
  //
  // On ne le maquille pas en information rassurante : ca part dans les erreurs du
  // cycle, la ou un rapport de cron se lit. C'est la lecon de l'erreur avalee —
  // un cron a 200 qui ne dit rien est un cron qui ment.
  if (decision.canal === CANAL.EMAIL && !ENVOI_EMAIL_BRANCHE) {
    const dit = `${eventType} NON ENVOYE et NON REJOUABLE pour la reservation ${bookingId} : `
      + 'le canal e-mail n\'est pas encore branche (etape 3) et cet evenement est '
      + 'consomme une seule fois. A rattraper a la main si ce sejour compte.'
    console.error(`[Messages] ${dit}`)
    results?.errors?.push({ context: 'email_non_branche', property_id: String(property.id),
      booking_id: bookingId, error: dit })
    return
  }

  // Lue au premier message vraiment prepare, puis gardee pour les suivants.
  let langueLue = null
  const langueT = () => (langueLue = langueLue || langueDuMessage({ userId, booking }))
  for (const template of templates) {
    // ANTI-BOUCLE : limit(1), PAS maybeSingle (cf. checkAndSendTemplate) — sinon >=2 lignes
    // cassent la dedup et le template repart a chaque tick.
    const { data: sentRows } = await supabase
      .from('message_sent_log')
      .select('id')
      .eq('user_id', userId)
      .eq('booking_id', bookingId)
      .eq('template_id', template.id)
      .limit(1)
    if (sentRows && sentRows.length) continue

    // ⚠ ET L'EMPREINTE, ICI AUSSI. Ce second moteur d'envoi ECRIVAIT
    // l'empreinte sans jamais la LIRE : le template `booking_confirmed` — le
    // message de bienvenue — serait reparti aux 11 voyageurs au remapping,
    // exactement le dommage que ce mecanisme existe pour empecher. Trouve en
    // review ; le test qui devait le couvrir cherchait la chaine dans le fichier
    // entier, et le premier moteur suffisait a le satisfaire.
    const empreinteT = codeOtaBrut(booking)
    if (empreinteT) {
      const { data: dejaVuT } = await supabase
        .from('message_sent_log')
        .select('id')
        .eq('user_id', userId)
        .eq('stay_key', empreinteT)
        .eq('template_id', template.id)
        .limit(1)
      if (dejaVuT && dejaVuT.length) {
        console.log(`[Messages] ${eventType} deja envoye pour le sejour ${empreinteT} `
          + `(booking ${bookingId}) — empreinte reconnue, envoi supprime`)
        continue
      }
    }

    // ⚠ LE MODE AVANT LA PORTE, ICI AUSSI : en mode Test il n'y a pas d'envoi,
    // donc rien a plafonner, et un arret ne doit pas etouffer la proposition.
    const propMode = await getPropertyMode(userId, String(property.id))

    // ⚠ LA PORTE AVANT L'APPEL PAYANT, ICI AUSSI. Voir la note du premier
    // moteur : un message arrete payait un appel Anthropic a chaque tick. Et
    // elle reçoit tout le contexte, parce que c'est elle qui pose l'arret.
    if (propMode === 'auto' && decision.canal !== CANAL.EMAIL) {
      const avant = await porteOta({ userId, propertyId: property.id,
        propertyName: property.name, bookingId, templateId: template.id,
        eventType, voyageur: guestName })
      if (!avant.ok) {
        console.log(`[Messages] ${eventType} ${bookingId} non tente avant generation `
          + `(${avant.motif}) : ${avant.detail || ''}`)
        continue
      }
    }

    let k
    try { k = await knowledgeDuBien(userId, String(property.id)) }
    catch (e) { console.error(`[Messages] ${property.id} : ${e.message} — envoi suspendu`); continue }
    // La langue du voyageur : lue une fois pour l'evenement, et seulement quand
    // un message va vraiment etre prepare (spec §5.1) — la promesse est gardee.
    const message = await generateAutoMessage(template, booking, property, guestName, k, userId, langueT)
    if (!message) continue

    // ⚠ UN CODE NON RESOLU NE PART PAS, MAIS LE MESSAGE EST PREPARE — decision de
    // Thierry du 3 novembre 2026 (lot 1b), corrigee apres review : ma premiere
    // version refusait la GENERATION, donc elle fermait aussi la proposition que
    // l'hote complete a la main. Ici, on bascule simplement vers le chemin de la
    // validation manuelle : l'hote relit, colle le code, envoie. C'est le seul
    // chemin qui existe pour un code — la base de connaissance ne le porte pas.
    const codeARemplir = hasUnresolvedCode(message)
    // Meme regle qu'au premier site : pas d'alerte la ou rien ne partait.
    if (propMode === 'auto' && codeARemplir) await prevenirCodeARemplir(userId, property, template, booking)

    if (propMode === 'auto' && !codeARemplir) {
      // ⚠ PLUS RIEN N'EST ECRIT AVANT L'ENVOI. Les trois issues vivent dans
      // `envoyerEtJournaliser`, partage avec `checkAndSendTemplate` — le defaut
      // du 29 octobre 2026 vivait dans les DEUX sites, recopie a l'identique.
      //
      // ⚠ `rejouable: false` : ICI L'EVENEMENT EST ONE-SHOT. Rien ne rejouera
      // ce `booking_confirmed` — il est marque traite juste apres, quoi qu'il
      // arrive. Un refus y est donc un abandon par nature, et il s'annonce tout
      // de suite plutot qu'au bout d'un plafond inatteignable.
      const envoi = await envoyerEtJournaliser({ userId, beds24Key, property, booking,
        message, template, eventType, guestName, decision, results, rejouable: false })

      // ⚠ ET LA DOUBLE ECRITURE SUIT LE MEME SORT : c'est elle qui a menti, avec
      // trois lignes « outbound/auto » annoncant un message que Channex avait
      // refuse par un 422.
      if (!envoi.livre) continue

      // DOUBLE ECRITURE (etape 2) : message auto sortant dans `messages`.
      // body = texte REEL envoye (pas la sentinelle [AUTO:]).
      const msgProvider = (property.provider === 'channex' || property.provider === 'channel') ? 'channex' : 'beds24'
      // `source` en dernier recours cote Beds24 : depuis l'unification, le booking
      // reconstruit depuis le snapshot n'a plus channel/apiSource/referer separes
      // (fromBeds24 les fond dans `source`). Sans ce repli, messages.ota serait
      // null pour tous les envois auto Beds24. 'direct' n'est pas un OTA -> null.
      const sourceOta = booking.source && booking.source !== 'direct' ? booking.source : null
      const ota = msgProvider === 'channex'
        ? (booking.source || null)
        : (booking.channel || booking.apiSource || booking.referer || sourceOta)
      await recordMessage({
        userId,
        provider:      msgProvider,
        propertyId:    property.id,
        bookingId:     bookingId,
        direction:     'outbound',
        sender:        'auto',
        body:          message,
        providerMsgId: null,
        ota:           ota,
        sentAt:        null,
        kind:          'auto',
        canal:         decision.canal === CANAL.EMAIL ? 'email' : 'ota'
      })
    } else {
      await supabase.from('agent_tasks').insert({
        user_id: userId,
        property_id: String(property.id),
        book_id: String(bookingId),
        guest_name: guestName,
        guest_message: `[AUTO: ${eventType}]`,
        task_type: 'auto_message',
        // ⚠ LE RESUME NOMME LE CODE — constat de review : l'hote ouvrait une
        // proposition dont le resume ne disait rien du marqueur, cliquait Envoyer
        // sans editer, et le voyageur recevait « [CODE À INSÉRER] ». La garde
        // deplacait la porte, elle ne la fermait pas.
        summary: codeARemplir
          ? `Message automatique "${eventType}" : COMPLÉTEZ LE CODE D'ACCÈS avant d'envoyer`
          : `Message automatique "${eventType}" à valider avant envoi`,
        suggested_reply: message,
        status: 'pending_validation',
        sub_tasks: []
      })
      await noterEnvoi(supabase, { userId, bookingId, templateId: template.id,
        empreinte: codeOtaBrut(booking) })
      // ⚠ LE JOURNAL DISAIT « Mode Test » POUR UN BIEN EN AUTO — constat de
      // review : depuis le lot 1b, cette branche est aussi celle d'un envoi
      // retenu faute de code. Un diagnostic de cron y lisait un mode que le
      // bien n'a pas. Et l'inverse : un bien en TEST garde « Mode Test » (le code
      // ne retient l'envoi qu'en AUTO).
      console.log(`[Messages] ${propMode === 'auto' && codeARemplir ? 'Code a remplir' : 'Mode Test'} — `
        + `${eventType} en attente booking ${bookingId}`)
    }

    results.totalAutoMessages++
  }
}

// ─── Base de connaissance du bien ────────────────────────────────────────────
// ⚠ C'EST LA QUE VIVENT `telephone_hote`, `adresse`, `checkin`, `checkout`.
// L'hote les regle dans l'app GuestFlow (apps/agent-ai/knowledge.html), et
// `lib/message-builder.js` les lit deja ainsi. Ce chemin-ci ne les lisait pas.
// La cle est l'identifiant PROVIDER, comme partout dans `knowledge`.
// ⚠ UNE FOIS PAR BIEN, PAS PAR MESSAGE. Constat de review : la lecture etait
// dans `generateAutoMessage`, donc une requete par (template x reservation) —
// alors que la donnee est constante pour un couple (hote, bien). Sur un parc de
// plusieurs biens, ca multipliait les requetes a chaque cycle de 5 minutes,
// dans une fonction plafonnee a 60 s.
//
// Le cache vit le temps de l'invocation : une fonction Vercel est courte, et la
// base de connaissance ne change pas au milieu d'un cycle.
const _knowledge = new Map()

async function knowledgeDuBien (userId, propertyId) {
  const cle = `${userId}|${propertyId}`
  if (_knowledge.has(cle)) return _knowledge.get(cle)
  const k = await chargerKnowledge(userId, propertyId)
  _knowledge.set(cle, k)
  return k
}

async function chargerKnowledge(userId, propertyId) {
  const { data, error } = await supabase.from('knowledge')
    .select('key, value')
    .eq('user_id', userId).eq('property_id', String(propertyId)).eq('type', 'fixed')
  // ⚠ L'ERREUR SE LIT DANS `error`, PAS DANS UN `catch` : supabase-js NE LEVE
  // PAS. Constat de review. Avalee, une panne transitoire rendait `{}`, tous les
  // messages du cycle partaient marques `[TÉLÉPHONE HÔTE]`, et le seul journal
  // emis accusait la configuration de l'hote au lieu de la panne.
  if (error) throw new Error(`knowledge : ${error.message}`)
  const k = {}
  ;(data || []).forEach(r => { k[r.key] = r.value })
  return k
}

// ─── L'hote doit savoir qu'un message n'est pas parti ────────────────────────
// L'anti-spam de `reportIncident` (1 par type et par bien et par heure) suffit :
// un bien mal configure ne doit pas produire une alerte par reservation et par
// cycle de 5 minutes.
// ⚠ UNE SEULE TABLE, ET ELLE VIT DANS `lib/balises.js` — constat de review.
// Celle-ci ne portait que `telephone_hote` et `adresse` : depuis que le wifi
// peut entrer dans les manquants (c'est l'objet de ce lot), l'alerte envoyee a
// l'hote disait « A renseigner dans wifi_mdp » — un nom technique a la place du
// chemin. Les deux tables divergeaient deja sur le libelle du telephone.
const { OU_REMPLIR: OU_RENSEIGNER, etiquetteDe, replisDuBien } = require('./balises')

// Une variable INCONNUE se corrige dans le MODELE, pas dans la base de
// connaissance (revue de fbd316e) : le message le dit.
// ⚠ UN GABARIT A PART POUR LE CODE, ET C'EST UN CONSTAT DE REVIEW. Celui de
// `prevenirManque` dit « A renseigner dans X. Le message repartira au prochain
// cycle une fois l'information saisie. » — faux deux fois pour un code : rien
// ne se saisit (il vient de la serrure), et un `booking_confirmed` est one-shot,
// donc le message n'est pas en attente, il est PERDU. Ici on dit ce qui s'est
// reellement passe et ce que l'hote peut faire.
async function prevenirCodeARemplir (userId, property, template, booking) {
  if (!userId) return
  try {
    await reportIncident('message_non_envoye', {
      userId, propertyId: String(property.id), propertyName: property.name || String(property.id), threshold: 1,
      detail: `Message « ${template.event_type || 'auto'} » NON ENVOYE au voyageur `
        + `${booking.firstName || ''} ${booking.lastName || ''} : il demande le CODE D'ACCÈS, `
        + `qui n'existe pas encore au moment de l'envoi. Le message vous attend dans Messages, `
        + `à valider : complétez le code et envoyez-le. `
        // ⚠ ON DIT QUE CELUI-CI NE REPARTIRA PAS — constat de review : la
        // bascule note l'envoi dans `message_sent_log`, donc l'anti-doublon
        // l'a deja compte. Un hote qui corrige son modele et attend le cycle
        // suivant attendrait pour toujours.
        + `⚠ Ce message-ci ne repartira pas tout seul, même si vous corrigez le modèle. `
        + `Pour les prochains, retirez la balise du modèle — le code part avec « ménage fait ».`
    })
  } catch (e) {
    console.error('[Messages] alerte « code a remplir » non partie :', e.message)
  }
}

async function prevenirVariableInconnue (userId, property, template, booking, restes) {
  if (!userId) return
  try {
    const { reportIncident } = require('./founder-notify')
    await reportIncident('message_non_envoye', {
      userId, propertyId: String(property.id), propertyName: property.name || String(property.id), threshold: 1,
      detail: `Message « ${template.event_type || 'auto'} » NON ENVOYE au voyageur ` +
        `${booking.firstName || ''} ${booking.lastName || ''} (${booking.arrival} → ${booking.departure}). ` +
        `Variable(s) inconnue(s) dans le modèle : ${restes.join(', ')}. A corriger dans GuestFlow → Messages.`
    })
  } catch (e) {
    console.error('[Messages] alerte « variable inconnue » non partie :', e.message)
  }
}

async function prevenirManque (userId, property, template, booking, manquants) {
  if (!userId) return
  try {
    const { reportIncident } = require('./founder-notify')
    // Le chemin nomme LE logement (spec Accueil du voyageur, S5) : « Logements
    // → La bulle → Accueil du voyageur → Nom wifi », pas un gabarit.
    const nom = property.name || String(property.id)
    const ou = manquants.map(m => String(OU_RENSEIGNER[m] || m).replace('<nom du logement>', () => nom)).join(' · ')
    await reportIncident('message_non_envoye', {
      userId, propertyId: String(property.id), propertyName: property.name || String(property.id),
      threshold: 1,
      detail: `Message « ${template.event_type || 'auto'} » NON ENVOYE au voyageur ` +
        `${booking.firstName || ''} ${booking.lastName || ''} (${booking.arrival} → ${booking.departure}). ` +
        // ⚠ LE NOM DE L'INFORMATION, PAS SA CLE — constat de la seconde review :
        // le « ou le remplir » etait repare, mais la phrase commencait toujours
        // par « Manque : wifi_mdp ». `etiquetteDe` existe pour ca.
        `Manque : ${manquants.map(etiquetteDe).join(', ')}. A renseigner dans ${ou}. ` +
        `Le message repartira au prochain cycle une fois l'information saisie.`
    })
  } catch (e) {
    console.error('[Messages] alerte « message non envoye » non partie :', e.message)
  }
}

// ⚠ UN SEUL REMPLACEUR DANS LE DEPOT (lot 1 du chantier « Base de connaissance
// V5 ») : la substitution, la regle du prenom neutre et le motif des variables
// inconnues vivent dans `lib/balises.js`. Ce fichier en portait une COPIE, qui
// avait deja diverge : elle ne lisait jamais la base pour `{wifi_nom}` et
// `{wifi_mdp}`, et posait le marqueur sans le compter dans les manquants —
// donc « [WIFI NOM] » serait parti au voyageur.
const { remplacerBalises, hasUnresolvedCode, VARIABLE, VARIABLES } = require('./balises')
const { langueDuMessage, sortieValable, consigneDAmelioration, OPTIONS_APPEL } = require('./messages/langue-voyageur')

// ─── Génération message auto (substitution variables + amélioration Haiku) ───
//
// ⚠ `langue` (etape 2 du chantier traduction, spec §5) : le code de la langue
// du voyageur quand ce n'est pas le francais, sinon null — ou une fonction qui
// le lit, appelee SEULEMENT apres les gardes (review 1, constat 7 : un message
// bloque faute d'information relisait la langue a chaque tick). Le MEME appel
// ameliore le message et l'ecrit dans cette langue : aucun appel de plus. Le
// repli reste le texte francais substitue, deja verifie.
async function generateAutoMessage(template, booking, property, guestName, k = {}, userId = null, langue = null) {
  try {
    let text = template.template_text || ''

    // ⚠ TROIS SOURCES, DANS CET ORDRE : la base de connaissance de l'hote, puis
    // l'objet du provider, puis un defaut. Le remplaceur commun applique cette
    // regle ; les REPLIS, eux, sont propres a ce chemin et restent ici.
    //
    // Le defaut constate : `property.phone` n'existe QUE sur le chemin Beds24
    // (l'API le rend). Sur le chemin Channex, l'objet est construit a la main
    // dans lib/cron-channel-props.js et ne porte ni telephone ni horaires —
    // `{telephone_hote}` partait donc VIDE au voyageur, et les horaires
    // retombaient sur 18:00/10:00 quels que soient ceux du bien.
    const { texte, manquants, inconnues, codeNonResolu, fixes } = remplacerBalises(text, {
      reservation: {
        prenom: booking.firstName, nom: booking.lastName,
        arrivee: booking.arrival, depart: booking.departure,
        logement: property.name
      },
      connaissance: k,
      // ⚠ PLUS DE FORMAT PROPRE A CE CHEMIN — lot 1b, decision de Thierry :
      // « lundi 2 novembre » partout. Ce chemin rendait « 02 novembre 2026 ».
      // Les replis du bien viennent du module commun (spec Accueil du
      // voyageur, S1) : la fiche, la base, l'IA et ce chemin lisent la meme
      // chose. La chaine `checkInStart` → `checkin_time` y est gardee.
      replis: replisDuBien(property)
      // ⚠ PAS DE `codeAcces` ICI : au moment ou un message programme est bati,
      // la serrure n'a pas encore genere le code. Le marqueur est donc pose, et
      // c'est `hasUnresolvedCode` — appele AUX DEUX SITES D'ENVOI de ce
      // fichier, bien plus haut — qui bascule le message vers la validation
      // manuelle au lieu de l'envoyer. Depuis le lot 1b, ce n'est plus la
      // serrure qui porte seule cette garde.
    })
    text = texte

    if (!text.trim()) return null

    // ⚠ UN MESSAGE MARQUE NE PART PAS AU VOYAGEUR.
    // Constat de review, et c'est la regle deja posee pour le code d'acces
    // (lib/cron-arrival-code.js refuse l'envoi sur `hasUnresolvedCode`).
    // « Appelez-moi au [TÉLÉPHONE HÔTE] » est pire que pas de message : le texte
    // passe en plus par Haiku, qui peut le reformuler ou l'inventer.
    // On ne bloque QUE sur ce que le template demande vraiment — un template
    // sans `{telephone_hote}` part normalement, meme si l'hote n'a rien regle.
    if (manquants.length) {
      console.error(`[Messages] ENVOI ANNULE — bien ${property.id} : ` +
        `${manquants.join(', ')} manque(nt) dans la base de connaissance, et le template les utilise.`)
      // ⚠ ET JAMAIS EN SILENCE (exigence Thierry, 8 septembre 2026).
      // « Un voyageur prive de messages sans que l'hote le sache, c'est le bug
      // de Regina en pire. » Le blocage protege le voyageur d'un message troue ;
      // il ne doit pas priver l'hote de l'information qui le repare.
      // Le message dit QUOI, OU, et OU LE CORRIGER — pas seulement « ca a rate ».
      await prevenirManque(userId, property, template, booking, manquants)
      return null
    }

    // ⚠ UNE VARIABLE {…} RESTEE DANS LE MODELE (inconnue de la substitution) : le
    // message est RETENU et l'hote prevenu — AVANT l'appel IA (revue de
    // fbd316e : sinon un appel paye a chaque cycle pour un message jete).
    if (inconnues.length) {
      const restes = inconnues
      console.error(`[Messages] ENVOI ANNULE — bien ${property.id} : variable(s) inconnue(s) ${restes.join(', ')}`)
      await prevenirVariableInconnue(userId, property, template, booking, restes)
      return null
    }

    // ⚠ L'AMELIORATION PAR L'IA EST UN BONUS, JAMAIS UNE CONDITION. Vecu du
    // 8 octobre 2026 : credit Anthropic epuise, l'appel echouait, et le repli
    // rendait le MODELE BRUT (`template.template_text`) — « Bonjour {prenom} »
    // est parti a deux voyageurs, et tout autre marqueur (adresse, code) aurait
    // pu partir de meme. Le repli est le texte SUBSTITUE, deja verifie.
    // La langue, maintenant que le message va vraiment etre prepare.
    // Jamais bloquant : une lecture qui leve laisse le message en francais.
    let lg = null
    try { lg = typeof langue === 'function' ? await langue() : langue }
    catch (e) { console.error('[Messages] langue du voyageur illisible, message en francais :', e.message) }

    let final = text
    try {
      const response = await avecContexteIA({ fonction: 'message_auto', userId, propertyId: property?.id,
        bookingId: booking && typeof booking === 'object' ? booking.id : booking }, () => anthropic.messages.create({
        // Le modele d'HoteSmart (lib/ia/modele.js) : il raisonne avant de
        // repondre — plafond avec la marge du raisonnement, effort BAS (la
        // limite de 8 s d'OPTIONS_APPEL), texte lu par TYPE de bloc dans
        // `sortieValable`.
        model: MODELE_IA,
        // Une traduction est plus longue que l'original : la marge double.
        max_tokens: maxTokensIA(MODELE_IA, lg ? 1000 : 500),
        ...effortBasIA(MODELE_IA),
        messages: [{
          role: 'user',
          content: lg
            ? consigneDAmelioration(text, lg, fixes)
            : `Tu es un assistant de conciergerie LCD. Améliore légèrement ce message sans changer son contenu ni ajouter d'informations. Rends-le naturel et chaleureux. Réponds UNIQUEMENT avec le message final, sans commentaire.\n\nMessage : "${text}"`
        }]
        // ⚠ UNE LIMITE DE DUREE, SANS RELANCE (review 1, constat 3) : une IA
        // lente ne doit pas manger le cycle du cron. Au-dela, le francais part.
      }, OPTIONS_APPEL))
      // ⚠ LA GARDE DES ELEMENTS PROTEGES, AUSSI POUR LE FRANCAIS (spec §5.1).
      // Un chiffre, une adresse ou un lien que l'IA modifie — un horaire, un
      // telephone, un lien d'acces — ne part pas : c'est le texte substitue qui
      // part. Et une reponse coupee par la limite de jetons non plus : elle
      // partait tronquee au voyageur.
      const v = sortieValable(text, response, { fixes })
      if (v.ok) final = v.texte
      else console.error(`[Messages] reponse IA refusee (${v.motif}), texte substitue envoye en francais`)
    } catch (err) {
      console.error('[Messages] amelioration IA indisponible, texte substitue envoye tel quel :', err.message)
    }

    // ⚠ GARDE FINALE : une variable {…} reintroduite par l'IA ne part pas — on
    // renvoie le texte substitue.
    //
    // ⚠ ET L'IA PEUT EFFACER LE MARQUEUR DU CODE, ce qu'un test a trouve avant
    // moi : Haiku reecrit le message, « [CODE À INSÉRER] » disparait, et la
    // garde du site d'envoi — qui lit le texte FINAL — ne voit plus rien a
    // bloquer. Un message sans code serait parti au voyageur, par la porte
    // meme que le lot 1b vient de fermer. C'est le drapeau du REMPLACEUR qui
    // fait foi, pas une relecture du texte apres coup.
    if (VARIABLE.test(final)) final = text
    if (codeNonResolu && !hasUnresolvedCode(final)) final = text
    return final
  } catch (err) {
    // Une erreur inattendue ne fait jamais partir le modele brut : rien ne part.
    // ⚠ ET JAMAIS EN SILENCE (revue de fbd316e) : un message a evenement unique
    // (`booking_confirmed`) n'est PAS retente — l'hote doit le savoir.
    console.error('[Messages] Erreur génération auto:', err.message)
    try {
      await reportIncident('message_non_envoye', {
        userId, propertyId: String(property?.id), propertyName: property?.name || String(property?.id), threshold: 1,
        detail: `Message « ${template?.event_type || 'auto'} » NON ENVOYE (erreur de preparation : ${String(err.message).slice(0, 120)}). Envoyez-le a la main si besoin.`,
      })
    } catch (e) { console.error('[Messages] incident non enregistre :', e.message) }
    return null
  }
}

module.exports = {
  noterEnvoi,
  // ⚠ EXPORTEE POUR ETRE TESTEE, et c'est un constat de review : son `detail`
  // est la SEULE chose que l'hote voit quand un message est retenu faute de
  // code, et rien ne le mesurait — vider son corps laissait la suite verte.
  prevenirCodeARemplir,
  // Exportee pour les scripts de rattrapage : recopier la requete `knowledge`
  // ailleurs, c'est perdre son filtre `type = 'fixed'` et son « je leve plutot
  // que de rendre {} » — deux gardes payees cher (cf. l'en-tete de la fonction).
  knowledgeDuBien,
  processMessageTemplates,
  checkAndSendTemplate,
  triggerTemplates,
  generateAutoMessage,
  fetchChannelBookings,
  sendGuestMessage
}

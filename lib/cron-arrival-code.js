// ⚠️ DOC : comportement documenté dans docs/kb/codes-acces.md ET docs/kb/menage.md (conditionnement ménage→code) — si tu modifies/ajoutes/supprimes une fonctionnalité ici, mets à jour ces kb (MÊME COMMIT).
// ═══════════════════════════════════════════════════════════════════════════
// HôteSmart — Cron arrival code (architecture découplée en 2 phases)
// ═══════════════════════════════════════════════════════════════════════════
//
// PHASE 1 — CRÉATION DU CODE
//   Pour chaque booking arrivant aujourd'hui et sans access_codes :
//     - Crée le code côté Seam (asynchrone côté Seam)
//     - Insert access_codes avec code=null, seam_code_id, status='pending'
//     - NE FAIT RIEN D'AUTRE (pas d'envoi message)
//
// PHASE 2 — RÉCUPÉRATION DU PIN + ENVOI DU MESSAGE
//   Pour chaque access_codes 'pending' dont le booking arrive aujourd'hui :
//   Conditions cumulatives pour envoyer :
//     - now >= access_codes.created_at + délai de sécurité Seam
//     - now >= earliest_send_time du template (Europe/Paris)
//     - Pas déjà dans message_sent_log
//     - Ménage du booking précédent validé (last_menage_at > prev departure)
//     - Contrôle qualité de l'hôte prévu entre ce départ et l'arrivée : fait
//       (docs/specs/spec-menage-sans-reservation.md §3.9)
//   Si toutes OK :
//     - Si code=null : GET Seam pour récupérer le PIN, update en base
//     - Build message, envoi via le provider du bien, log message_sent_log
//     - Update access_codes.status='active'
//
// DUAL-PROVIDER : l'envoi passe par sendGuestMessage (cron-messages), qui
// route Beds24 ou channel manager selon property.provider. La source des
// bookings est passée en paramètre par l'appelant (boucle Beds24 ou channel).
// ═══════════════════════════════════════════════════════════════════════════

const { supabase, getPropertyMode, isAutomationPaused } = require('./cron-shared')
const { motifNonSyncPourBien } = require('./cles-migrees')
const { reportIncident } = require('./founder-notify')
const { sendGuestMessage } = require('./cron-messages')
const { CANAL, canalPour } = require('./canal-voyageur')
const { buildMessageDetaille, hasUnresolvedCode } = require('./message-builder')
const { BALISES, OU_REMPLIR, etiquetteDe, heureDeLaFiche, VARIABLE } = require('./balises')
const { langueDuMessage, traduireAvantEnvoi } = require('./messages/langue-voyageur')
const { generateCode, getSeamKey: getSeamKeyFromProvider } = require('./providers/seam')
const { alertMissingAccessCode } = require('./alert-notify')
// Double ecriture vers la table source de verite `messages` (etape 2 messagerie unifiee).
const { recordMessage } = require('./record-message')
const { codeOtaBrut, isActiveStatus } = require('./bookings-snapshot')
const { PREFIXE: PREFIXE_HOTE } = require('./cleaning/menage-hote')
const { colonneAbsente } = require('./colonne-absente')
// Le journal d'envoi s'ecrit par le MEME chemin que les autres messages : deux
// facons d'ecrire l'anti-doublon auraient fini par ne pas se proteger pareil.
const { noterEnvoi } = require('./cron-messages')
const { estLimiteDeDebit, reessaierApresLimite } = require('./envoi-ota')
const { MARQUEUR_CODE_IMPOSSIBLE, MARQUEUR_CODE_INCERTAIN } = require('./marqueurs-code-acces')

// Délai minimum entre la création du code Seam et son envoi au voyageur.
// Garantit que Seam a eu le temps de générer le PIN pour les serrures offline.
// En pratique, Seam retourne le PIN en quelques secondes, donc 5 min est une
// marge largement suffisante. Overridable via env TEST_MIN_DELAY_MS pour les
// tests locaux ou pour ajuster sans re-déployer si besoin un jour.
const MIN_DELAY_AFTER_CREATION_MS = Number(process.env.TEST_MIN_DELAY_MS) || 5 * 60 * 1000

// Seuil avant d'alerter l'hôte quand le PIN reste indisponible, modulé par la
// proximité de l'arrivée : imminente/passée → alerter vite (le voyageur va se
// présenter) ; lointaine → laisser le retry Seam résoudre plus longtemps.
function pinAlertThresholdMs(arrivalDateTime, now) {
  if (!arrivalDateTime) return 5 * 60 * 1000 // arrivée inconnue → prudence
  const hoursToArrival = (arrivalDateTime.getTime() - now.getTime()) / 3600000
  if (hoursToArrival <= 2) return 5 * 60 * 1000   // imminente ou déjà arrivée
  if (hoursToArrival <= 6) return 15 * 60 * 1000
  return 30 * 60 * 1000
}

// Faut-il alerter l'hôte que le PIN reste indisponible ? true si le code est null
// depuis AU MOINS le seuil (modulé par la proximité de l'arrivée) — évite le faux
// positif au 1er null (le PIN igloohome met normalement quelques minutes à se poser).
// ⚠ L'HEURE D'ARRIVEE EST CELLE DE LA FICHE (spec heures-logement, S1) : la
// base n'en porte plus. A defaut, celle de la reservation, puis 15:00 — le
// repli PRUDENT de ce chemin (une arrivee supposee tot alerte plus vite).
// ⚠ `now` INJECTABLE (constat 2 de la relecture 2) : sans lui, le test ne
// gardait son intention que de 23 h a 14 h, heure de Paris.
function pinAlertDue(accessCode, todayArrival, property, now = new Date()) {
  const checkinTime = heureDeLaFiche(property, 'checkin') || todayArrival.checkInStart || '15:00'
  const arrivalDateTime = combineDateAndTime(todayArrival.arrival, checkinTime)
  const ageMs = accessCode?.created_at
    ? now.getTime() - new Date(accessCode.created_at).getTime()
    : Infinity
  return ageMs >= pinAlertThresholdMs(arrivalDateTime, now)
}

// ─── Helpers timezone ──────────────────────────────────────────────────────
function getParisOffsetMinutes(date) {
  const parisParts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  }).formatToParts(date)
  const get = (type) => Number(parisParts.find(p => p.type === type)?.value || 0)
  const parisAsUTC = Date.UTC(
    get('year'), get('month') - 1, get('day'),
    get('hour'), get('minute'), get('second')
  )
  return (parisAsUTC - date.getTime()) / (60 * 1000)
}

function combineDateAndTime(dateStr, timeStr) {
  if (!dateStr) return null
  const [hStr, mStr] = (timeStr || '00:00').trim().split(':')
  const h = Number(hStr) || 0
  const m = Number(mStr) || 0
  const iso = `${dateStr}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`
  const naive = new Date(iso)
  const offsetMin = getParisOffsetMinutes(naive)
  return new Date(naive.getTime() - offsetMin * 60 * 1000)
}

// ─── FENETRE DE VALIDITE DU CODE ──────────────────────────────────────────
// Pure, `maintenant` injecte : la regle du depot veut une horloge injectee des
// qu'un test doit figer les dates.
//
// ⚠ UNE FENETRE REVOLUE NE DONNE PAS UN CODE, ELLE DONNE UNE ALERTE INUTILE.
// Releve en review le 11 septembre 2026. Le voyageur qui part reste « present »
// jusqu'a minuit le jour de son depart : a 15 h, la fin de fenetre (checkout
// 11:00 + 1 h) est DEJA PASSEE. On creait alors chez Seam un code deja expire,
// la ligne restait `pending`, le PIN ne revenait jamais, et
// `alertMissingAccessCode` reveillait l'hote pour un voyageur parti depuis
// quatre heures. Avant le correctif du dos-a-dos ce cas etait rare (le sortant
// n'etait traite que s'il etait l'elu de `.find()`) ; maintenant il est
// systematique.
function fenetreDuCode (departure, checkoutTime, maintenant = new Date()) {
  const startsAt = new Date(maintenant.getTime())
  const checkoutMoment = combineDateAndTime(departure, (checkoutTime || '11:00').trim())
  const endsAt = checkoutMoment
    ? new Date(checkoutMoment.getTime() + 60 * 60 * 1000)
    : new Date(maintenant.getTime() + 72 * 60 * 60 * 1000)
  return { startsAt, endsAt, revolue: endsAt <= startsAt }
}

function nowParisHHMM() {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date())
}

function todayParisISO() {
  return new Intl.DateTimeFormat('fr-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date())
}

// ─── Chargement knowledge (placeholders fixes) ─────────────────────────────
// ⚠ UNE LECTURE RATEE SE MARQUE (review 1 du lot dette 137, constat 4). Le
// contrat reste un objet — la base vide en cas de panne, comme avant —, mais
// le symbole `BASE_ILLISIBLE` le dit a l'alerte, qui ne doit pas accuser
// l'hote d'un oubli. Un symbole : ni `Object.keys` ni le remplaceur ne le voient.
const BASE_ILLISIBLE = Symbol('base-illisible')
async function loadKnowledge(userId, propertyId) {
  const { data, error } = await supabase
    .from('knowledge')
    .select('key, value')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .eq('type', 'fixed')
  const knowledge = {}
  if (error) {
    console.error(`[ArrivalCode] lecture de la base de connaissance en echec (bien ${propertyId}) :`, error.message)
    knowledge[BASE_ILLISIBLE] = true
  }
  ;(data || []).forEach(r => { knowledge[r.key] = r.value })
  return knowledge
}

// ─── Vérification : ménage précédent validé ? ──────────────────────────────
// `provider` : provider du bien, utilise comme defaut pour lire le statut des
// lignes anterieures a l'unification (statut brut, sans champ provider).
async function isMenageValidated(userId, propertyId, todayArrival, provider) {
  const etat = await etatMenage(userId, propertyId, todayArrival, provider)
  // « Rien ne bloque » : fait, ou aucun menage requis. Un etat inconnu (lecture
  // tombee) bloque, comme avant : on n'envoie pas un code sur un doute.
  // ⚠ LISTE BLANCHE, PAS LISTE NOIRE : un etat neuf (`controle_a_faire`, le
  // 3 decembre 2026) bloque sans qu'on ait a y penser ici.
  return etat === 'fait' || etat === 'premier_sejour' || etat === 'sans_suivi'
}

// ─── Contrôle qualité de l'hôte (spec menage-sans-reservation §3.9) ─────────
// Decision de Thierry du 1er decembre 2026 : si un « controle qualite » est
// prevu entre le depart precedent et l'arrivee, le code n'est envoye qu'une
// fois LES DEUX faits — le menage de depart ET le controle qualite.
//
// Rend `true` (un controle de la fenetre n'est pas fait), `false` (aucun, ou
// tous faits), `null` (lecture tombee : l'appelant rend « inconnu », qui
// retient le code — on n'envoie pas un code sur un doute).
//
// ⚠ LE « FAIT » SE LIT PAR IDENTITE dans `menage_done`, pas par
// `last_menage_at` : un menage de l'hote n'ecrit jamais cette date
// (lib/cleaning/menage-fait), et c'est voulu — elle ne dit pas QUEL menage a
// ete fait, donc elle laisserait partir le code des le premier des deux.
//
// ⚠ BORNES COMPRISES : un controle le jour du depart (apres le menage) ou le
// jour de l'arrivee (avant le voyageur) est dans la fenetre.
const LOT_CONTROLES = 50
async function controleQualiteAFaire (userId, propertyId, depart, arrivee) {
  const { data: controles, error } = await supabase.from('menages')
    .select('booking_id, departure_date')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .like('booking_id', `${PREFIXE_HOTE}%`)
    .eq('type', 'controle_qualite')
    .neq('status', 'cancelled')
    .gte('departure_date', depart)
    .lte('departure_date', arrivee)
    .limit(LOT_CONTROLES)
  if (error) {
    // ⚠ LA COLONNE ABSENTE N'EST PAS UNE PANNE : la migration se colle a la main
    // apres le push, et sans `type` aucun menage de l'hote n'a pu naitre (sa
    // creation l'ecrit). Lire « inconnu » ici retiendrait TOUS les codes de
    // TOUS les biens entre le push et le collage — pour une fonction qui
    // n'existe pas encore.
    if (colonneAbsente(error)) return false
    console.error('[arrival-code] lecture des controles qualite echec:', error.message)
    return null
  }
  // ⚠ UN LOT PLEIN EST UN DOUTE : le controle non fait est peut-etre au-dela.
  if ((controles || []).length >= LOT_CONTROLES) return null
  if (!(controles || []).length) return false

  const { data: faits, error: errFaits } = await supabase.from('menage_done')
    .select('booking_id, departure_date')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .in('booking_id', controles.map(c => String(c.booking_id)))
  if (errFaits) {
    console.error('[arrival-code] lecture des controles faits echec:', errFaits.message)
    return null
  }
  const faitsCles = new Set((faits || []).map(f =>
    `${String(f.booking_id)}|${String(f.departure_date).slice(0, 10)}`))
  return controles.some(c =>
    !faitsCles.has(`${String(c.booking_id)}|${String(c.departure_date).slice(0, 10)}`))
}

// Le MOTIF, pour qui doit l'afficher (messagerie : « menage fait ? »). Un vrai
// « fait » ne se confond pas avec « pas de menage requis » : un ecran qui
// dirait « menage fait » d'un logement que personne n'a nettoye rassurerait a
// tort. Valeurs : 'fait' | 'a_faire' | 'controle_a_faire' | 'premier_sejour' |
// 'sans_suivi' | 'inconnu'.
async function etatMenage(userId, propertyId, todayArrival, provider) {
  const etat = await etatDuMenageDeDepart(userId, propertyId, todayArrival, provider)
  // ⚠ LE CONTROLE QUALITE NE SE LIT QUE SI LE DEPART EST REGLE. « a_faire » dit
  // deja ce qui manque en premier ; « inconnu » retient deja le code ;
  // « premier_sejour » n'a pas de depart precedent, donc pas de fenetre.
  if (!etat || etat.etat === 'a_faire' || etat.etat === 'inconnu' || etat.etat === 'premier_sejour') {
    return etat ? etat.etat : 'inconnu'
  }
  // ⚠ « sans_suivi » COMPRIS : un controle qualite que l'hote a prevu retient
  // le code meme sur un bien sans prestataire attitree. La garde peut retenir
  // plus qu'avant, jamais moins.
  const aFaire = await controleQualiteAFaire(userId, propertyId, etat.depart, todayArrival.arrival)
  if (aFaire === null) return 'inconnu'
  return aFaire ? 'controle_a_faire' : etat.etat
}

// L'etat du menage de DEPART seul (la regle d'avant le 3 decembre 2026, telle
// quelle), avec le jour de ce depart pour la fenetre du controle qualite.
async function etatDuMenageDeDepart(userId, propertyId, todayArrival, provider) {
  const today = todayArrival.arrival

  // Tri par DATE DE DEPART, pas par updated_at.
  //
  // Cette fonction cherche le depart le plus recent avant `today` : c'est donc
  // sur `departure` qu'il faut trier et borner. Le tri par `updated_at` ne
  // fonctionnait que par effet de bord — le cron reecrivait toutes les lignes a
  // chaque cycle, leurs updated_at etaient quasi identiques et l'ordre de fait
  // arbitraire, si bien que le limit(50) attrapait le bon depart par chance.
  // Des que les lignes inchangees cessent d'etre reecrites, les reservations
  // terminees (justement celles qu'on cherche) sortent du top 50 : plus de
  // depart precedent trouve -> retour `true` -> code d'acces envoye SANS
  // attendre la validation du menage.
  //
  // nullsFirst:false : en tri descendant, Postgres remonte les NULL en premier ;
  // les lignes sans date de depart occuperaient tout le lot.
  const { data: pastSnapshots, error: errSejours } = await supabase
    .from('bookings_snapshot')
    .select('snapshot')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .lte('snapshot->>departure', today)
    .order('snapshot->>departure', { ascending: false, nullsFirst: false })
    .limit(50)
  // ⚠ UNE PANNE N'EST PAS UN PREMIER SEJOUR (review 1 du lot
  // menage-sans-reservation, constat 3 ; defaut anterieur au lot). Erreur
  // avalee, `pastSnapshots` valait `undefined`, donc aucun depart precedent,
  // donc « premier_sejour » — et le CODE partait sans que ni le menage de
  // depart ni le controle qualite soient faits. La garde vaut sa lecture la
  // plus faible ; celle-ci etait la premiere.
  if (errSejours) {
    console.error('[arrival-code] lecture des sejours precedents echec:', errSejours.message)
    return { etat: 'inconnu' }
  }

  const previousDeparture = (pastSnapshots || [])
    .map(r => r.snapshot)
    .filter(s => s && s.departure && isActiveStatus(s, provider))
    .filter(s => s.departure <= today && String(s.bookingId || s.id) !== String(todayArrival.id))
    .sort((a, b) => b.departure.localeCompare(a.departure))[0]

  if (!previousDeparture) return { etat: 'premier_sejour' } // premier voyageur, pas de ménage requis
  const depart = previousDeparture.departure

  // Un suivi ménage existe-t-il pour ce bien ? = un prestataire y est affecté
  // (public_tokens.property_ids inclut le bien, ou token « tous les biens ») OU un ménage a
  // déjà été validé (last_menage_at). Lecture 100 % tables HôteSmart, aucun provider.
  // ⚠ UN JETON NE COUVRE RIEN S'IL NE DESIGNE PERSONNE (14 septembre 2026).
  // Depuis la fermeture du pont de convergence, `api/menages-public.js` rend 401
  // a un lien sans profil ACTIF : son porteur ne peut plus appeler `markDone`,
  // donc plus rien n'ecrit `property_status.last_menage_at` — `markReady` en est
  // le seul writer, et le « marquer fait » de l'ecran hote ne vit que dans le
  // localStorage du navigateur.
  //
  // Compter un tel jeton comme « prestataire affecte » bloquerait alors les
  // CODES D'ARRIVEE du bien pour toujours, sans aucun ecran pour debloquer : la
  // garde exigerait un menage que personne ne peut plus valider. Constat de
  // review, latent et non atteint — aucun jeton orphelin n'existe aujourd'hui —
  // mais silencieux le jour ou il le serait.
  //
  // La regle est donc la meme des deux cotes : pas de profil actif, pas de
  // couverture. On ne bloque pas au nom de quelqu'un qui n'existe pas.
  // ⚠ LES TROIS LECTURES DE CETTE GARDE COUPENT, PAS UNE SEULE. Constat de
  // review, et il visait juste : le commit precedent avait pose la garde sur la
  // lecture qu'il AJOUTAIT (`profiles`) en laissant sa VOISINE ouverte. Or elles
  // se composent — `tokens` null donne exactement le meme resultat que `profils`
  // null : aucun porteur actif, donc `prestataireCouvre` faux, donc
  // « ni prestataire ni menage valide -> ne pas bloquer », donc le CODE
  // D'ARRIVEE part sans que le menage ait ete valide.
  // Corriger une lecture et pas l'autre, c'est nommer le principe sans
  // l'appliquer : la garde vaut ce que vaut sa lecture la plus faible.
  const { data: tokens, error: errTokens } = await supabase
    .from('public_tokens')
    .select('token, property_ids')
    .eq('user_id', userId)
  if (errTokens) {
    console.error('[arrival-code] lecture des liens echec:', errTokens.message)
    return { etat: 'inconnu' }
  }
  let porteursActifs = []
  if ((tokens || []).length) {
    const { data: profils, error: errProfils } = await supabase
      .from('profiles')
      .select('pwa_token')
      .eq('account_user_id', userId).eq('access_mode', 'lien').eq('active', true)
      .not('pwa_token', 'is', null)
    // ⚠ LA PANNE COUPE, ELLE N'OUVRE PAS — constat de review, sur une lecture que
    // CE lot venait d'ajouter. Erreur avalee, `profils` vaut `null`, donc aucun
    // porteur actif, donc `prestataireCouvre` faux : sur un bien qui a une vraie
    // prestataire mais pas encore de `last_menage_at`, la ligne
    // « ni prestataire ni menage valide -> ne pas bloquer » envoyait le CODE
    // D'ARRIVEE au voyageur sans attendre la validation du menage. C'est
    // exactement ce que cette garde existe pour empecher, et ajouter une lecture
    // sur ce chemin, c'etait ajouter une occasion de tomber du mauvais cote.
    // On rend `false` : le code attend. Un logement pas encore prepare coute
    // moins cher qu'un logement ouvert a un voyageur avant le menage.
    if (errProfils) {
      console.error('[arrival-code] lecture des profils echec:', errProfils.message)
      return { etat: 'inconnu' }
    }
    const vivants = new Set((profils || []).map(p => p.pwa_token))
    porteursActifs = (tokens || []).filter(t => vivants.has(t.token))
  }
  const prestataireCouvre = porteursActifs.some(t => {
    const ids = (t.property_ids || []).map(String)
    return ids.length === 0 || ids.includes(String(propertyId))
  })

  // ⚠ LA TROISIEME, pour la meme raison : `propStatus` null se lit « aucun menage
  // jamais valide », ce qui ouvre la porte quand aucun prestataire ne couvre le
  // bien. Une panne ne doit pas se lire comme un fait.
  const { data: propStatus, error: errStatut } = await supabase
    .from('property_status')
    .select('last_menage_at')
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .maybeSingle()
  if (errStatut) {
    console.error('[arrival-code] lecture du statut du bien echec:', errStatut.message)
    return { etat: 'inconnu' }
  }

  // Aucun suivi ménage (ni prestataire affecté, ni ménage déjà validé) -> NE PAS bloquer
  // l'envoi du code (déblocage dual-provider : biens sans app ménage, ex. Channex).
  if (!prestataireCouvre && !propStatus?.last_menage_at) return { etat: 'sans_suivi', depart }

  // Suivi ménage actif -> exiger la validation du ménage du séjour précédent.
  // (Prestataire affecté mais rien encore validé => on bloque, comme attendu.)
  if (!propStatus?.last_menage_at) return { etat: 'a_faire', depart }

  const menageMoment = new Date(propStatus.last_menage_at)
  const prevDepartureDate = new Date(previousDeparture.departure + 'T00:00:00Z')
  return { etat: menageMoment > prevDepartureDate ? 'fait' : 'a_faire', depart }
}

// ─── PHASE 1 : création du code si absent (CLAIM-avant-Seam) ─────────────────
// Ordre anti-doublon : on RESERVE d'abord la ligne access_codes (INSERT pending,
// sans seam_code_id mais AVEC starts_at/ends_at — colonnes NOT NULL, la fenêtre
// de validité est calculée avant le claim), PUIS on appelle Seam, PUIS on UPDATE
// la ligne avec le code. L'UPDATE repose starts_at/ends_at recalculés : couvre la
// reprise d'un claim ancien (fenêtre rafraîchie au moment réel de la création Seam).
// L'index unique partiel (booking_id, lock_id) hors deleted garantit qu'un 2e tick
// tombe en conflit 23505 et s'ABSTIENT d'appeler Seam. Avant, l'INSERT se faisait
// APRES generateCode (qui bloquait ~40s a poller le PIN) : un run tue dans cette
// fenetre laissait le code Seam orphelin (sans ligne) et le tick suivant en recreait
// un second -> saturation igloohome. generateCode est desormais appele en NON
// bloquant (pollForPin:false) ; le PIN est recupere en PHASE 2.
async function ensureCodeCreated(userId, property, todayArrival, template) {
  if (!template.lock_id) return null // pas de serrure configurée, rien à créer

  const bookingId = String(todayArrival.id)
  const lockId = template.lock_id

  // Ligne active existante ? (au plus une, garantie par l'index unique partiel)
  const { data: existingRows } = await supabase
    .from('access_codes')
    .select('id, seam_code_id, code, starts_at, ends_at, status, created_at')
    .eq('booking_id', bookingId)
    .eq('lock_id', lockId)
    .neq('status', 'deleted')
    .order('created_at', { ascending: false })
    .limit(1)

  let row = existingRows?.[0] || null

  // Deja un seam_code_id -> rien a creer, PHASE 2 gere le PIN.
  if (row && row.seam_code_id) return row

  // Fenêtre de validité du code : maintenant → departure + checkout + 1h.
  // CALCULÉE AVANT LE CLAIM : access_codes.starts_at/ends_at sont NOT NULL,
  // le claim doit donc porter des dates dès l'INSERT (fix bug starts_at null
  // qui faisait échouer tous les claims après ajout de la contrainte).
  // ⚠ LA FENETRE DU CODE FINIT A L'HEURE DE DEPART DE LA FICHE (spec
  // heures-logement, S3) : la MEME que celle du message qui porte le PIN
  // (`lib/message-builder.js`, `heureDeLaFiche`). Elle la lisait dans la base :
  // une heure corrigee dans la fiche aurait ete annoncee au voyageur sans que
  // le code la suive. Fiche vide : 11:00 + 1 h, toujours apres le depart
  // annonce par defaut (10:00).
  const { startsAt, endsAt, revolue } = fenetreDuCode(todayArrival.departure, heureDeLaFiche(property, 'checkout'))
  if (revolue) {
    console.log(`[ArrivalCode] fenetre revolue pour booking ${bookingId}`
      + ` (fin ${endsAt.toISOString()}) — aucun code cree`)
    return row
  }

  // Aucune ligne -> CLAIM : on reserve le slot AVANT tout appel Seam.
  if (!row) {
    const { data: claimed, error: claimErr } = await supabase
      .from('access_codes')
      .insert({
        lock_id: lockId,
        booking_id: bookingId,
        property_id: String(property.id),
        seam_code_id: null,
        code: null,
        status: 'pending',
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString()
      })
      .select()
      .single()

    if (claimErr) {
      // 23505 = un autre tick vient de claim ce (booking, lock) -> on N'appelle PAS
      // Seam, on relit sa ligne et on la renvoie (PHASE 2 / retry s'en chargeront).
      if (claimErr.code === '23505') {
        const { data: r2 } = await supabase
          .from('access_codes')
          .select('id, seam_code_id, code, starts_at, ends_at, status, created_at')
          .eq('booking_id', bookingId).eq('lock_id', lockId).neq('status', 'deleted')
          .order('created_at', { ascending: false }).limit(1)
        return r2?.[0] || null
      }
      console.error(`[ArrivalCode] Erreur claim access_codes booking ${bookingId}:`, claimErr.message)
      // GARDE-FOU : un claim qui echoue = aucun code ne sera jamais genere pour ce
      // voyageur, silencieusement. On remonte un incident fondateur (dedup par
      // reportIncident) pour ne plus decouvrir ce genre de panne via un voyageur bloque.
      await reportIncident('claim_failure', {
        userId,
        propertyId: property.id,
        propertyName: property.name,
        threshold: 1,
        detail: `Claim access_codes échoué (booking ${bookingId}) : ${claimErr.message}`
      })
      return null
    }
    row = claimed
  }

  // Ici : `row` est notre ligne pending SANS seam_code_id (claim neuf, ou reprise d'un
  // claim dont le create Seam avait echoue/ete tue). On (re)tente Seam puis UPDATE la
  // MEME ligne. Jamais un nouvel INSERT -> jamais un 2e code par ce chemin.
  const { data: lock } = await supabase
    .from('locks').select('seam_device_id').eq('id', lockId).single()
  if (!lock?.seam_device_id) {
    console.warn(`[ArrivalCode] Serrure ${lockId} sans seam_device_id`)
    return row // la ligne pending reste, retry au prochain tick
  }

  // ⚠ Cle absente = AUCUN code d'arrivee, indefiniment : la ligne reste `pending`,
  // le voyageur n'a pas de PIN et personne n'est prevenu. Depuis que le repli sur
  // la cle plateforme est retire (lib/providers/seam.js), ce chemin est le seul
  // qui reste pour un compte mal configure — il doit crier, pas chuchoter.
  let apiKey = null
  try {
    apiKey = await getSeamKeyFromProvider(userId)
  } catch (e) {
    console.error(`[ArrivalCode] lecture cle Seam impossible (user ${userId}) : ${e.message}`)
    return row   // panne de lecture : on retente au prochain tick, sans alerter
  }
  if (!apiKey) {
    console.warn(`[ArrivalCode] Clé Seam manquante pour user ${userId}`)
    await reportIncident('seam_key_missing', {
      userId,
      detail: { booking_id: row?.booking_id || null,
                message: 'Aucune clé Seam sur ce compte : le code d\'arrivée ne peut pas être généré.' }
    }).catch(() => {})
    return row
  }

  // (fenêtre startsAt/endsAt déjà calculée avant le claim, réutilisée telle quelle)
  const guestName = `${todayArrival.firstName || ''} ${todayArrival.lastName || ''}`.trim() || 'Voyageur'

  let seamResult = null
  try {
    seamResult = await generateCode({
      seamDeviceId: lock.seam_device_id,
      guestName,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      apiKey,
      pollForPin: false // NON bloquant : le PIN est recupere en PHASE 2
    })
  } catch (err) {
    console.error(`[ArrivalCode] Erreur création Seam booking ${bookingId}:`, err.message)
    await reportIncident('seam_failure', { userId, propertyId: property.id, propertyName: property.name, threshold: 1, detail: `Création code serrure échouée (booking ${bookingId}) : ${err.message}` })
    // La ligne pending RESTE (seam_code_id null) -> retry en UPDATE au prochain tick.
    return row
  }

  if (!seamResult?.seam_code_id) {
    console.warn(`[ArrivalCode] Seam n'a pas retourné d'access_code_id booking ${bookingId}`)
    return row // pending reste, retry plus tard
  }

  // UPDATE la ligne claim avec le code Seam (le PIN peut etre null -> PHASE 2 le fetch).
  const { data: updated } = await supabase
    .from('access_codes')
    .update({
      seam_code_id: seamResult.seam_code_id,
      code: seamResult.code || null,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString()
    })
    .eq('id', row.id)
    .select()
    .single()

  console.log(`[ArrivalCode] PHASE 1 — code Seam créé booking ${bookingId} (${seamResult.code ? 'PIN dispo' : 'PIN async, PHASE 2'})`)
  return updated || { ...row, seam_code_id: seamResult.seam_code_id, code: seamResult.code || null }
}

// ─── Dette 137 : le code est parti, mais avec un trou ──────────────────────
// Meme canal et meme forme que `prevenirManque` (lib/cron-messages.js) — QUOI,
// OU le renseigner, avec le nom du logement —, mais un autre TYPE : celui-la
// dit « NON ENVOYE », et ici le message est parti (ou attend dans les taches
// si le canal l'a refuse). Un type a part a aussi son propre anti-spam : une
// alerte de message programme dans l'heure ne fait pas taire celle-ci.
// ⚠ LE SMS EST COUPE A 300 CARACTERES, libelle et nom du logement compris
// (reviews 1 et 2, constats 3 et 1) : le texte commence par ce qui manque et
// l'action du jour ; le chemin de saisie suit, et peut ne vivre que dans
// l'e-mail quand les noms sont longs.
// ⚠ UNE PANNE DE LECTURE N'EST PAS UN OUBLI DE L'HOTE (review 1, constat 4) :
// base illisible, le wifi et le telephone tombent dans les manquants alors
// qu'ils sont peut-etre renseignes. L'alerte le dit au lieu d'accuser l'hote
// (meme defaut que celui corrige dans lib/cron-messages.js). L'adresse vient
// de la fiche, pas de la base.
// Ne leve jamais : l'envoi du code est deja fait quand on arrive ici.
// ⚠ LE MOTIF DU CANAL EST LISIBLE (dette 141, review 2, constat 4) : Beds24 rend
// `errors` en tableau ou en objet, et le SMS disait « [object Object] ».
function motifDe (res) {
  const e = res && (res.reason != null ? res.reason : res.error)
  if (e == null) return 'inconnu'
  if (typeof e === 'string') return e
  try { return JSON.stringify(e) } catch (_) { return String(e) }
}

async function prevenirCodeIncomplet (userId, property, booking, { manquants = [], inconnues = [], parti, incertain = false, motif = null, baseIllisible = false, modeleId = null }) {
  if (!userId) return
  try {
    if (!manquants.length && !inconnues.length) return
    const nom = property.name || String(property.id)
    const qui = `${booking.firstName || ''} ${booking.lastName || ''}`.trim() || 'Voyageur'
    const quand = `(${booking.arrival} → ${booking.departure})`
    const ouDe = (liste) => liste.map(m => String(OU_REMPLIR[m] || m).replace('<nom du logement>', () => nom)).join(' · ')
    // ⚠ CE QUI VIENT DE LA FICHE NE PASSE JAMAIS POUR UNE PANNE (review 2,
    // constat 2) : la fiche a ete lue meme quand la base ne l'a pas ete, donc
    // une adresse vide manque VRAIMENT et garde sa consigne de saisie.
    const panne = baseIllisible ? manquants.filter(m => !(BALISES[m] && BALISES[m].fiche)) : []
    const aSaisir = manquants.filter(m => !panne.includes(m))
    const quoi = [...manquants.map(etiquetteDe), ...inconnues].join(', ')
    // ⚠ L'ACTION DU JOUR D'ABORD (review 2, constat 1) : le SMS est coupe a
    // 300 caracteres. Ce que l'hote doit faire MAINTENANT pour ce voyageur
    // passe avant le chemin de saisie, qui sert aux suivants.
    // ⚠ UN ENVOI INCERTAIN N'EST PAS UN REFUS (dette 141, review 2, constat 3) :
    // la coupure est survenue PENDANT l'envoi, le voyageur a peut-etre le code.
    const parts = [parti
      ? `Code d'accès ENVOYÉ à ${qui} ${quand}, il y manque ${quoi} : envoyez-le-lui depuis Messages.`
      : incertain
        // Court : c'est la branche la plus longue, et « vérifiez le fil » doit
        // tenir dans le SMS de 300 caracteres (review 3, constat 4).
        ? `Code d'accès de ${qui} ${quand} PEUT-ÊTRE REÇU (coupure), il y manque ${quoi} : vérifiez le fil avant de le compléter dans vos tâches.`
        : `Code d'accès de ${qui} ${quand} NON ENVOYÉ par le canal, il y manque ${quoi} : complétez-le dans vos tâches avant l'envoi.`]
    if (aSaisir.length) parts.push(`À renseigner dans ${ouDe(aSaisir)}.`)
    if (panne.length) parts.push(`La base de connaissance n'a pas pu être lue à l'envoi : ${panne.map(etiquetteDe).join(', ')} est peut-être bien renseigné (${ouDe(panne)}).`)
    if (inconnues.length) parts.push(`Variable inconnue dans le modèle : ${inconnues.join(', ')}, à corriger dans GuestFlow → Messages.`)
    // Le motif en DERNIER : le SMS est coupe a 300 caracteres, l'action d'abord.
    if (!parti) parts.push(`Motif du canal : ${motif || 'inconnu'} (réservation ${booking.id}).`)
    // Anti-spam PAR RESERVATION ET PAR MODELE (review 2, constat 1 ; review 3,
    // constat 2) — la maille de `message_sent_log` : l'alerte « ENVOYÉ, il y
    // manque » d'un voyageur, ou d'un autre modele de code, ne tait plus le
    // code NON ENVOYÉ du suivant.
    await reportIncident('message_envoye_incomplet', {
      userId, propertyId: String(property.id), propertyName: nom, threshold: 1, detail: parts.join(' '),
      cle: `code_incomplet:${booking.id}:${modeleId}`
    })
  } catch (e) {
    console.error('[ArrivalCode] alerte « code incomplet » non partie :', e.message)
  }
}

// ─── PHASE 2 : récupération du PIN si manquant + envoi du message ──────────
async function sendArrivalMessage(userId, beds24Key, property, todayArrival, template, accessCode, knowledge) {
  const now = new Date()
  const guestName = `${todayArrival.firstName || ''} ${todayArrival.lastName || ''}`.trim() || 'Voyageur'

  // Vérif délai après création du code
  if (accessCode?.created_at) {
    const createdAt = new Date(accessCode.created_at)
    const elapsed = now.getTime() - createdAt.getTime()
    if (elapsed < MIN_DELAY_AFTER_CREATION_MS) {
      const remainingMin = Math.ceil((MIN_DELAY_AFTER_CREATION_MS - elapsed) / 60000)
      console.log(`[ArrivalCode] Délai non atteint booking ${todayArrival.id} (encore ${remainingMin} min)`)
      return
    }
  }

  // Vérif earliest_send_time du template — uniquement le jour d'arrivée.
  // En rattrapage (arrivée déjà passée, voyageur présent), on n'attend plus
  // l'heure configurée : le créneau du jour J est révolu.
  const isArrivalToday = todayArrival.arrival === todayParisISO()
  const earliest = template.earliest_send_time || '15:00'
  if (isArrivalToday && nowParisHHMM() < earliest) {
    console.log(`[ArrivalCode] Trop tôt pour ${todayArrival.id} (${nowParisHHMM()} < ${earliest})`)
    return
  }

  // Déjà envoyé ? ANTI-BOUCLE : limit(1), PAS maybeSingle (meme piege que ensureCodeCreated) —
  // maybeSingle casse des >=2 lignes message_sent_log et le message repart a chaque tick.
  const { data: sentRows } = await supabase
    .from('message_sent_log')
    .select('id')
    .eq('user_id', userId)
    .eq('booking_id', String(todayArrival.id))
    .eq('template_id', template.id)
    .limit(1)
  if (sentRows && sentRows.length) return

  // ⚠ SECONDE GARDE : L'EMPREINTE DE SEJOUR, QUI SURVIT AU CHANGEMENT D'ID.
  // `booking_id` ne traverse pas un remapping : l'OTA rend le sejour avec un
  // NOUVEL identifiant, et le code d'arrivee repart a un voyageur qui l'a deja.
  // C'est le message ou ce defaut coute le plus cher. Meme regle que
  // lib/cron-messages.js.
  const empreinte = codeOtaBrut(todayArrival)
  if (empreinte) {
    const { data: dejaVu } = await supabase
      .from('message_sent_log')
      .select('id')
      .eq('user_id', userId)
      .eq('stay_key', empreinte)
      .eq('template_id', template.id)
      .limit(1)
    if (dejaVu && dejaVu.length) {
      // Une trace : cette garde empeche un envoi, elle doit se voir.
      console.log(`[ArrivalCode] code deja envoye pour le sejour ${empreinte} `
        + `(booking ${todayArrival.id}) — empreinte reconnue, envoi supprime`)
      return
    }
  }

  // Ménage validé ?
  const menageOk = await isMenageValidated(userId, property.id, todayArrival, property.provider || 'beds24')
  if (!menageOk) {
    console.log(`[ArrivalCode] Ménage non validé pour booking ${todayArrival.id}, envoi différé`)
    return
  }

  // Récupérer le PIN si pas encore en base (access_codes.code = null)
  let seamCode = accessCode?.code || null
  if (accessCode && !seamCode && accessCode.seam_code_id) {
    try {
      const apiKey = await getSeamKeyFromProvider(userId)
      if (apiKey) {
        const r = await fetch(
          `https://connect.getseam.com/access_codes/get?access_code_id=${accessCode.seam_code_id}`,
          { headers: { 'Authorization': `Bearer ${apiKey}` } }
        )
        const d = await r.json()
        seamCode = d.access_code?.code || null
        if (seamCode) {
          await supabase
            .from('access_codes')
            .update({ code: seamCode })
            .eq('id', accessCode.id)
          console.log(`[ArrivalCode] PIN récupéré depuis Seam pour booking ${todayArrival.id}: ${seamCode}`)
        } else {
          console.warn(`[ArrivalCode] PIN toujours null côté Seam pour booking ${todayArrival.id}, réessai au prochain tick`)
          // Le code Seam existe mais l'algoPIN igloohome n'est pas encore posé. Au-delà du
          // seuil de proximité, on prévient l'hôte (email compte + tâche in-app, dédup par
          // booking) pour transmission manuelle. Sinon on retente en silence au prochain tick.
          if (pinAlertDue(accessCode, todayArrival, property)) {
            await alertMissingAccessCode({ userId, propertyId: property.id, booking: todayArrival })
          }
          return
        }
      }
    } catch (err) {
      console.error(`[ArrivalCode] Erreur récupération PIN booking ${todayArrival.id}:`, err.message)
      return
    }
  }

  // Construire et envoyer le message
  const bati = buildMessageDetaille(template, todayArrival, guestName, seamCode, knowledge, property)
  let message = bati ? bati.texte : null
  if (!message) return

  // GARDE : ne JAMAIS envoyer un message avec un code non résolu (PIN Seam null).
  // Le message est RETENU (retry au prochain tick — le PIN arrive souvent après),
  // et l'hôte est alerté au-delà d'un seuil modulé par la proximité de l'arrivée.
  if (hasUnresolvedCode(message)) {
    if (pinAlertDue(accessCode, todayArrival, property)) {
      await alertMissingAccessCode({ userId, propertyId: property.id, booking: todayArrival })
    }
    const ageMs = accessCode?.created_at ? Date.now() - new Date(accessCode.created_at).getTime() : Infinity
    console.warn(`[ArrivalCode] Code non résolu booking ${todayArrival.id} — message RETENU (age ${ageMs === Infinity ? '∞' : Math.round(ageMs / 60000) + 'min'})`)
    return
  }

  // ⚠ DANS LA LANGUE DU VOYAGEUR (etape 2 du chantier traduction, spec §5.1),
  // en mode Auto comme en mode Test (decision de Thierry du 14 decembre 2026).
  // Ce message ne passe pas par l'IA : il gagne UN appel de traduction, et
  // seulement pour un voyageur qui ne parle pas francais. Le code est un
  // chiffre, donc protege : s'il ne ressort pas a l'identique — comme toute
  // panne, toute reponse vide ou coupee — c'est le texte francais, deja
  // verifie, qui part. Le message n'est jamais bloque pour une traduction.
  // La garde des variables reste ici : une balise {…} reintroduite renvoie au
  // francais, comme dans lib/cron-messages.js.
  // ⚠ Un message qui porte DEJA une balise inconnue part quand meme (dette
  // 137), en francais : payer une traduction pour la jeter ensuite n'a pas de
  // sens (review 1, constat 7). Le PIN, le wifi, l'adresse et le nom du
  // logement (`bati.fixes`) doivent sortir mot pour mot (review 1, constat 2).
  const langueCode = VARIABLE.test(message) ? null : await langueDuMessage({ userId, booking: todayArrival })
  if (langueCode) {
    const traduit = await traduireAvantEnvoi(message, langueCode, { userId, propertyId: property.id,
      bookingId: todayArrival.id, fonction: 'code_arrivee_traduction', fixes: bati.fixes || [] })
    if (!VARIABLE.test(traduit) && !hasUnresolvedCode(traduit)) message = traduit
  }

  // Detection mode auto vs test (cf. pattern de cron-messages.js).
  // En mode 'auto' : envoi direct via le provider du bien (Beds24 ou channel).
  // Sinon (test/manuel) : la tache atterrit dans la to-do agent_tasks pour
  // validation manuelle par l hote avant envoi.
  const propMode = await getPropertyMode(userId, String(property.id))
  let aPrevenir = null
  let echecAPrevenir = null

  try {
    if (propMode === 'auto') {
      // ⚠ LE FIL NE DOIT PAS DIRE « ENVOYE » AVANT QUE CE SOIT VRAI.
      // Constat de review : cet INSERT et le `recordMessage` plus bas etaient
      // inconditionnels. Sur une reservation Offline, le fil cote hote affichait
      // donc le code d'acces comme delivre alors que rien n'etait parti — le faux
      // vert exact que cette etape ferme ailleurs, reproduit ici.
      //
      // Le chemin OTA ecrit son fil y compris quand l'envoi echoue : c'est le
      // comportement documente « fin des abandons silencieux ». Seuls les canaux
      // non-OTA attendent la preuve de l'envoi. Depuis le 1er decembre 2026,
      // l'ecriture OTA vient APRES l'envoi, pour qu'un refus rejoue n'en laisse
      // aucune (voir le rejeu plus bas) ; le nom `filAvantEnvoi` est garde, il
      // dit « le fil n'attend pas la preuve ».
      const decisionCanal = canalPour(todayArrival)
      const filAvantEnvoi = decisionCanal.canal === CANAL.OTA

      const ligneDuFil = {
        user_id: userId,
        property_id: String(property.id),
        guest_name: guestName,
        guest_message: '[AUTO: arrival_code]',
        agent_reply: message,
        book_id: String(todayArrival.id)
      }

      // ⚠ LE BOOKING, PAS SON ID : c'est lui qui porte la source et l'adresse,
      // donc le canal de sortie (lib/canal-voyageur.js). Avec l'identifiant nu,
      // une reservation Offline repartait vers l'API messages de Channex, qui
      // rend 422 — le code d'acces n'arrivait jamais au voyageur.
      const sendResult = await sendGuestMessage(beds24Key, property, todayArrival, message,
        { userId, eventType: 'arrival_code' })

      // ⚠ UN REFUS « TROP DE REQUETES » SE REJOUE AU PASSAGE SUIVANT, ET RIEN
      // NE S'ECRIT AVANT (decision de Thierry du 1er decembre 2026 ; detail et
      // mesure dans lib/envoi-ota.js, `reessaierApresLimite`). Vecu ce jour-la
      // a 15:00 sur La bulle : un 429 de Channex, traite comme definitif, a
      // range le code en tache « a transmettre manuellement » ; la voyageuse
      // l'a reclame a 18:04 et l'hote l'a envoye a la main.
      // On sort donc AVANT le fil, le journal d'envoi, la tache et le passage
      // du code en `active` : au tick suivant, rien ne l'arrete, et il repart.
      // Au-dela du budget de refus, on retombe sur le chemin d'avant (tache a
      // l'hote, alerte, journal) — la porte ne doit pas rester fermee.
      // ⚠ La cle porte le prefixe `code:` : le compteur des messages programmes
      // (lib/envoi-ota.js) est cle sur le MODELE, et ce chemin ne doit jamais
      // compter dans le sien.
      if (estLimiteDeDebit(sendResult)) {
        const rejeu = await reessaierApresLimite({
          userId, propertyId: property.id, propertyName: property.name,
          bookingId: String(todayArrival.id), templateId: `code:${template.id}`,
          sendRes: sendResult
        })
        if (rejeu.reessayer) {
          console.warn(`[ArrivalCode] Trop de requetes chez le partenaire, booking ${todayArrival.id}`
            + ` — refus ${rejeu.refus}, code renvoye au passage suivant`)
          return
        }
        console.warn(`[ArrivalCode] Trop de requetes, booking ${todayArrival.id} : plus de rejeu`
          + ` (${rejeu.motif}, ${rejeu.refus == null ? 'compte illisible' : rejeu.refus + ' refus'}) — tache a l'hote`)
      }

      // ⚠ LE FIL OTA S'ECRIT APRES L'ENVOI DESORMAIS, ET C'EST LA CONDITION DU
      // REJEU : ecrit avant, chaque passage refuse aurait ajoute une ligne
      // `conversations` de plus pour le meme code. Ce qui ne change pas, c'est
      // le comportement documente « fin des abandons silencieux » : sur le canal
      // OTA, la ligne est ecrite que l'envoi ait reussi ou non (refus definitif
      // compris) — seul un refus qui va etre rejoue ne l'ecrit pas.
      if (filAvantEnvoi) await supabase.from('conversations').insert(ligneDuFil)

      // FIN DES ABANDONS SILENCIEUX : certaines réservations n'ont pas de canal
      // messagerie (ex: import iCal — Beds24 renvoie ok:false). L'envoi auto est
      // structurellement impossible. On ne boucle pas : message_sent_log est
      // écrit juste après (stoppe tout retraitement) et on crée UNE alerte hôte
      // dans la to-do pour transmission manuelle du code. L'unicité est garantie
      // par message_sent_log (au tick suivant, `alreadySent` court-circuite).
      //
      // ⚠ CE FILET VAUT AUSSI POUR LE CANAL E-MAIL, ET C'EST VOULU.
      // Les moteurs de templates, eux, n'ecrivent RIEN quand l'e-mail n'est pas
      // parti : un message de bienvenue attend, il ne se perd pas. Un CODE
      // D'ACCES, non — la porte est fermee devant le voyageur ce soir-la. On
      // prefere donc ici la tache a l'hote et la ligne de journal, quitte a ce
      // que le code ne parte pas par e-mail a l'etape 3 pour ces reservations-la.
      // L'asymetrie est la decision, pas un oubli.
      if (sendResult && sendResult.ok === false) {
        // ⚠ UN ENVOI INCERTAIN N'EST PAS UN REFUS, POUR L'AGENT IA NON PLUS
        // (dette 144, decision de Thierry du 18 novembre 2026 : « corriger
        // l'IA seulement »). Le MARQUEUR change, parce que c'est lui que lit
        // l'etat des envois de l'agent (`etatDuModele`, lib/cron-classify.js) :
        // avec « envoi impossible », l'agent croyait le code NON ENVOYE et
        // pouvait le dire au voyageur, qui l'avait peut-etre deja.
        // Pour l'hote, RIEN NE CHANGE, et c'est la decision : la tache reste
        // une proposition « Envoyer », sans avertissement — un code recu deux
        // fois ne gene personne, un code manquant laisse le voyageur devant
        // une porte fermee. Le resume dit seulement la verite (il n'est
        // affiche ni dans Messages ni dans Aujourd'hui, qui montrent le texte).
        const incertain = sendResult.incertain === true
        await supabase.from('agent_tasks').insert({
          user_id: userId,
          property_id: String(property.id),
          book_id: String(todayArrival.id),
          guest_name: guestName,
          guest_message: incertain ? MARQUEUR_CODE_INCERTAIN : MARQUEUR_CODE_IMPOSSIBLE,
          task_type: 'auto_message',
          summary: incertain
            ? `Code d'accès généré pour ${guestName} : ${seamCode || '(voir serrure)'} — envoi automatique interrompu (coupure pendant l'envoi) : il a peut-être été reçu. Dans le doute, à transmettre manuellement.`
            : `Code d'accès généré pour ${guestName} : ${seamCode || '(voir serrure)'} — envoi automatique impossible (pas de messagerie pour cette réservation), à transmettre manuellement.`,
          suggested_reply: message,
          status: 'pending_validation',
          sub_tasks: []
        })
        console.warn(`[ArrivalCode] Envoi impossible booking ${todayArrival.id} (${sendResult.reason || sendResult.error}) — alerte hôte créée`)
        // ⚠ PAS D'ALERTE FONDATEUR POUR UN ETAT QU'ON CONNAIT DEJA.
        // Constat de review : `differe` veut dire « le canal e-mail n'est pas
        // encore branche », pas « l'envoi a echoue ». Reveiller quelqu'un pour ca
        // a chaque arrivee Offline, c'est fabriquer l'alarme qu'on apprend a
        // ignorer — et le jour ou un VRAI echec d'envoi arrive, il se noie dedans.
        // La tache a l'hote, elle, reste : le code doit atteindre le voyageur.
        //
        // ⚠ L'ALERTE EST NOTEE ICI, ET PART EN TOUTE FIN (dette 141). Attendue
        // ici, AVANT `noterEnvoi`, une plateforme d'alerte lente — l'envoi SMS
        // et e-mail n'a pas de delai maximum, le cron est coupe a 60 s —
        // laissait la fonction coupee sans journal anti-doublon : au cycle
        // suivant, le code etait retraite comme jamais envoye, seconde tache
        // a l'hote et seconde tentative au canal. Meme regle que l'alerte du
        // code incomplet (dette 137, review 1, constat 2).
        //
        // ⚠ ET UN ENVOI INCERTAIN N'EST PAS UN REFUS (review 2, constat 2) : une
        // coupure APRES le POST rend `incertain`, le code a peut-etre ete recu.
        // L'alerte le dit, et la tache porte le marqueur « incertain » que lit
        // l'agent IA (dette 144, plus haut).
        if (!sendResult.differe) {
          echecAPrevenir = { detail: sendResult.incertain
            ? `Code d'accès de ${guestName} PEUT-ÊTRE REÇU (coupure pendant l'envoi) : vérifiez le fil avant de le lui transmettre, code et texte dans vos tâches. Motif : ${motifDe(sendResult)} (réservation ${todayArrival.id}).`
            : `Code d'accès de ${guestName} NON ENVOYÉ par le canal : à lui transmettre vous-même, code et texte dans vos tâches. Motif : ${motifDe(sendResult)} (réservation ${todayArrival.id}).` }
        }
      }

      // Canal non-OTA : le fil n'a ete ecrit nulle part avant l'envoi. On ne
      // l'ecrit que si le voyageur a reellement recu le code.
      if (!filAvantEnvoi && sendResult && sendResult.ok) {
        await supabase.from('conversations').insert(ligneDuFil)
      }

      // ⚠ L'EMPREINTE DE SEJOUR, ET C'EST ICI QU'ELLE COMPTE LE PLUS : le code
      // d'arrivee est precisement le message qu'il ne faut pas renvoyer. Le
      // helper retombe sans empreinte si la colonne n'existe pas encore — un
      // upsert rejete en silence ferait repartir le code a chaque tick.
      await noterEnvoi(supabase, {
        userId,
        bookingId: String(todayArrival.id),
        templateId: template.id,
        empreinte: codeOtaBrut(todayArrival),
        sentAt: new Date().toISOString()
      })

      console.log(`[ArrivalCode] Mode Auto — code ${sendResult && sendResult.ok === false ? 'généré (envoi impossible, alerte hôte)' : 'envoye'} booking ${todayArrival.id} (template ${template.id})`)

      // ⚠ DETTE 137, OPTION (a) — decision de Thierry du 9 novembre 2026 : le
      // message du code part MEME s'il lui manque une information (l'adresse
      // d'une fiche vide, typiquement), parce que sans lui la porte reste
      // fermee ; mais l'hote est PREVENU, au lieu de l'apprendre par le
      // voyageur. En mode Test, pas d'alerte : la tache a valider montre le
      // texte a l'hote avant tout envoi. L'alerte est seulement NOTEE ici, et
      // partie en toute fin (plus bas).
      if (bati.manquants.length || bati.inconnues.length) {
        aPrevenir = { parti: !(sendResult && sendResult.ok === false),
          incertain: !!(sendResult && sendResult.incertain), motif: sendResult && sendResult.ok === false ? motifDe(sendResult) : null }
      }

      // DOUBLE ECRITURE (etape 2) : message auto sortant (arrival_code) dans
      // `messages`, sans toucher a l'INSERT conversations ci-dessus.
      // Dual-provider (sendGuestMessage route par property.provider).
      // body = texte REEL (message), pas la sentinelle [AUTO:].
      // providerMsgId null -> dedup logique.
      const msgProvider = (property.provider === 'channex' || property.provider === 'channel') ? 'channex' : 'beds24'
      const ota = msgProvider === 'channex'
        ? (todayArrival.source || null)
        : (todayArrival.channel || todayArrival.apiSource || todayArrival.referer || null)
      // Meme regle que pour le fil : sur un canal non-OTA, `messages` ne porte une
      // ligne « sortante » que si elle est reellement sortie.
      if (filAvantEnvoi || (sendResult && sendResult.ok)) {
        await recordMessage({
          userId,
          provider:      msgProvider,
          propertyId:    property.id,
          bookingId:     todayArrival.id,
          direction:     'outbound',
          sender:        'auto',
          body:          message,
          providerMsgId: null,
          ota:           ota,
          sentAt:        null,
          kind:          'auto',
          canal:         decisionCanal.canal === CANAL.EMAIL ? 'email' : 'ota'
        })
      }
    } else {
      // Mode TEST/MANUEL : creation d une tache pending_validation dans la to-do.
      // Le message_sent_log est insere AUSSI pour empecher le cron de re-creer
      // une tache au prochain tick. La to-do hote sert de point de validation.
      await supabase.from('agent_tasks').insert({
        user_id: userId,
        property_id: String(property.id),
        book_id: String(todayArrival.id),
        guest_name: guestName,
        guest_message: '[AUTO: arrival_code]',
        task_type: 'auto_message',
        summary: 'Message automatique "arrival_code" a valider avant envoi',
        suggested_reply: message,
        status: 'pending_validation',
        sub_tasks: []
      })

      // ⚠ L'EMPREINTE DE SEJOUR, ET C'EST ICI QU'ELLE COMPTE LE PLUS : le code
      // d'arrivee est precisement le message qu'il ne faut pas renvoyer. Le
      // helper retombe sans empreinte si la colonne n'existe pas encore — un
      // upsert rejete en silence ferait repartir le code a chaque tick.
      await noterEnvoi(supabase, {
        userId,
        bookingId: String(todayArrival.id),
        templateId: template.id,
        empreinte: codeOtaBrut(todayArrival),
        sentAt: new Date().toISOString()
      })

      console.log(`[ArrivalCode] Mode Test — code en attente booking ${todayArrival.id} (template ${template.id})`)
    }

    // Quel que soit le mode, on bascule l access_code en 'active' pour ne pas
    // re-tenter de l envoyer plus tard. L hote peut l envoyer manuellement via la to-do.
    if (accessCode) {
      await supabase
        .from('access_codes')
        .update({ status: 'active' })
        .eq('id', accessCode.id)
    }

    // ⚠ L'ALERTE EN DERNIER (review 1, constat 2). L'envoi SMS et e-mail n'a
    // pas de delai maximum, et le cron est coupe a 60 s : attendue plus haut,
    // une plateforme lente laissait le message hors du fil de Messages — la ou
    // l'alerte dit d'aller — et le code en `pending`, sans rattrapage possible
    // puisque `noterEnvoi` etait deja ecrit. Ici, tout ce qui compte est fait.
    //
    // ⚠ LE FONDATEUR EST PREVENU DES LE PREMIER REFUS (dette 141, decision de
    // Thierry du 10 novembre 2026) : type `code_acces_non_envoye`, seuil 1.
    // Avant, `send_failure` (seuil 2) consignait un refus isole sans rien
    // envoyer. UNE alerte par refus : s'il manque aussi une information, c'est
    // celle du code incomplet qui part — son texte dit deja « NON ENVOYÉ par le
    // canal » et ce qu'il faut completer ; deux SMS pour un meme code, non.
    // Le try/catch est une ceinture : `reportIncident` ne leve pas.
    if (echecAPrevenir && !aPrevenir) {
      try {
        // Anti-spam PAR RESERVATION ET PAR MODELE (review 2, constat 1 ; review
        // 3, constat 2) : deux codes refuses sur le meme logement le meme jour,
        // ou deux modeles de code d'une meme reservation, alertent chacun.
        await reportIncident('code_acces_non_envoye', { userId, propertyId: property.id, propertyName: property.name, threshold: 1, detail: echecAPrevenir.detail,
          cle: `code_acces:${todayArrival.id}:${template.id}` })
      } catch (e) {
        console.error('[ArrivalCode] alerte « code non envoyé » non partie :', e.message)
      }
    }
    if (aPrevenir) {
      await prevenirCodeIncomplet(userId, property, todayArrival, {
        manquants: bati.manquants, inconnues: bati.inconnues, parti: aPrevenir.parti,
        incertain: aPrevenir.incertain, motif: aPrevenir.motif, modeleId: template.id,
        baseIllisible: !!(knowledge && knowledge[BASE_ILLISIBLE])
      })
    }
  } catch (err) {
    console.error(`[ArrivalCode] Erreur envoi booking ${todayArrival.id}:`, err.message)
  }
}

// ─── ORCHESTRATEUR — appelé par le cron pour chaque propriété ──────────────
// ─── SELECTION DES SEJOURS A TRAITER ──────────────────────────────────────
// ⚠ INCIDENT DU 11 SEPTEMBRE 2026, PREMIERE ARRIVEE REELLE POST-MIGRATION.
// Cette selection etait un `.find()` — UN seul sejour. La fenetre de
// rattrapage (`arrival <= today && departure >= today`, commit c6b9b24 du
// 7 juillet) est satisfaite par TOUS les voyageurs presents ce jour-la, et un
// jour de dos-a-dos en compte deux : celui qui part et celui qui arrive.
// `.find()` rendait le premier du tableau — le SORTANT, qui avait deja son
// code et sa ligne de journal. Le chemin se terminait donc sans rien faire, et
// l'ARRIVANTE n'etait jamais examinee : ni code sur la serrure, ni PIN envoye.
// La voyageuse s'est presentee devant une porte fermee et a du ecrire.
//
// ⚠ ET UN TRI NE CORRIGE RIEN : privilegier l'arrivee du jour recreerait le
// meme angle mort a l'envers (le sejour en cours cesserait d'etre rattrape,
// alors que c'est precisement ce que la fenetre de rattrapage vise). La seule
// reponse juste est de tous les traiter.
//
// Pure et exportee : c'est la fonction que le test peut tenir.
function sejoursPresents (bookings, today, property) {
  return (bookings || [])
    .filter(b => {
      // Appartenance au bien : les bookings Beds24 portent propertyId/propId ;
      // les bookings issus de bookings_snapshot (channel) n'ont pas ce champ
      // car la source est deja filtree par property_id -> reputes appartenir.
      const hasPropField = b.propertyId != null || b.propId != null
      const belongs = hasPropField
        ? String(b.propertyId || b.propId) === String(property.id)
        : true
      //   borne basse : arrivee atteinte (arrival <= today)
      //   borne haute : sejour non termine (departure >= today)
      return belongs &&
        b.arrival && b.arrival <= today &&
        (!b.departure || b.departure >= today) &&
        // Source mixte : bookings Beds24 bruts (sans champ provider) et
        // snapshots channel. Defaut = provider du bien ; le provider porte par
        // un snapshot reste prioritaire.
        isActiveStatus(b, property.provider || 'beds24')
    })
    // Ordre DETERMINISTE, pour que deux ticks fassent la meme chose dans le
    // meme ordre. Il ne selectionne rien : tous sont traites.
    .sort((a, b) =>
      String(a.arrival).localeCompare(String(b.arrival)) ||
      String(a.id ?? '').localeCompare(String(b.id ?? '')))
}

async function processArrivalCodes(userId, beds24Key, property, bookings, results) {
  // ⚠ CLE MIGREE : NI CODE SUR LA SERRURE, NI PIN AU VOYAGEUR.
  // Porte trouvee en review le 10 septembre 2026. Ce chemin fait
  // `ensureCodeCreated` — un code REEL sur la serrure physique via Seam, plus
  // un INSERT `access_codes` — puis `sendArrivalMessage`, qui envoie le PIN.
  // Sur un bien migre, la chaine Channex fait deja les deux : le voyageur
  // recevrait deux PIN, et deux codes vivraient sur la serrure.
  //
  // ⚠ CE QUI LE PROTEGEAIT AUJOURD'HUI N'ETAIT PAS UNE GARDE, mais un effet de
  // bord : la recherche de template sur l'ancienne cle ne rend rien parce que
  // `transferer_bien` a DEPLACE `message_templates`. Un template recree sur
  // l'ancienne cle, ou une migration qui ne passe pas par cette fonction,
  // rearmait le chemin en silence. Une protection accidentelle n'est pas une
  // protection.
  // ⚠ CETTE FONCTION SERT LES DEUX BOUCLES — Beds24 ET Channex. La garde ne
  // s'adresse qu'aux biens Beds24 : demander a une cle Channex si elle est une
  // cle Beds24 migree n'a pas de sens, et une garde AVEUGLE (repli ferme) y
  // repondait « oui », suspendant messages et codes d'acces sur des biens sains.
  // Constat de Thierry le 14 septembre 2026, apres le premier « Gateway
  // Timeout » reel. Voir [cles-migrees].
  if (await motifNonSyncPourBien(supabase, userId, property, 'beds24')) return

  // Kill switch : bien en pause -> ni creation physique du code Seam, ni envoi du
  // message contenant le PIN. Contrairement au Mode Test (qui cree le code et retient
  // seulement le message), le kill switch gele AUSSI la creation sur la serrure.
  if (await isAutomationPaused(userId, String(property.id))) return

  const today = todayParisISO()

  const presents = sejoursPresents(bookings, today, property)
  if (!presents.length) return

  const { data: templates } = await supabase
    .from('message_templates')
    .select('*')
    .eq('user_id', userId)
    .eq('property_id', String(property.id))
    .eq('event_type', 'menage_done')
    .eq('active', true)

  if (!templates?.length) return

  const knowledge = await loadKnowledge(userId, property.id)

  for (const template of templates) {
    // ⚠ CHAQUE SEJOUR PRESENT, PAS LE PREMIER. Un jour de dos-a-dos en porte
    // deux, et l'un d'eux n'aurait jamais de code (cf. l'en-tete de
    // `sejoursPresents`). L'anti-doublon reste par (booking, template) dans
    // `message_sent_log` : boucler ne peut pas renvoyer deux fois le meme.
    for (const sejour of presents) {
      // Phase 1 : s'assurer que le code existe (création si absent). La
      // fenetre lit l'heure de depart de la FICHE (`property`), plus la base.
      const accessCode = await ensureCodeCreated(userId, property, sejour, template)

      // Phase 2 : tenter l'envoi si conditions réunies
      await sendArrivalMessage(userId, beds24Key, property, sejour, template, accessCode, knowledge)

      results.totalAutoMessages = (results.totalAutoMessages || 0) + 0 // compté à l'envoi réel
    }
  }
}

module.exports = { processArrivalCodes, isMenageValidated, etatMenage, sejoursPresents, fenetreDuCode, pinAlertDue }

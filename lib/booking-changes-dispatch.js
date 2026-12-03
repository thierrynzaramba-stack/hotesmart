// lib/booking-changes-dispatch.js
// DOC : docs/kb/booking-changes.md (modif = MEME COMMIT)
//
// Distribue les changements de reservation (table booking_change_events, produits
// par le writer lib/bookings-snapshot.js) aux trois consommateurs, dans l'ordre :
//   1. menages        -> lib/cleaning/sync-menages.js  (menage_events)
//   2. codes d'acces  -> lib/cron-access.js            (cancel / refresh)
//   3. templates      -> lib/cron-messages.js          (booking_confirmed sur 'new')
//   (3 bis, 3 ter, 4 : notification hote, notifications, journal des prix)
//   5. carte cadeau   -> bon_recrediter a l'annulation dans le delai (lot B1)
//
// GARDE ANTI-BOUCLE (la regle la plus importante de ce module) : un evenement est
// marque processed_at MEME SI un consommateur echoue. L'echec est trace dans
// automation_incidents et dans processing_errors, mais l'evenement n'est JAMAIS
// rejoue automatiquement. Un retraitement en boucle sur une erreur permanente
// couterait bien plus cher qu'une notification manquee — c'est la lecon des
// 79 350 faux menage_events.

const { supabase } = require('./cron-shared')
const { reportIncident } = require('./founder-notify')
const { isActiveStatus, estAnnulationVoyageur } = require('./bookings-snapshot-status')
const { syncMenageEvent, loadContext, cle } = require('./cleaning/sync-menages')
const { cancelAccessCode, refreshAccessCode } = require('./cron-access')
const { triggerTemplates } = require('./cron-messages')
const { cloturerVente, rouvrirApresAnnulation } = require('./price-log')

// Lot volontairement petit : chaque evenement 'new' peut declencher un appel
// Haiku (~2 s) et un appel Seam, et api/cron.js est plafonne a maxDuration 60 s
// (vercel.json). Un lot de 200 epuisait le budget avant les sondes d'alerting et
// le heartbeat cron_logs. Le reliquat part au cycle suivant, 5 minutes plus tard.
const LOT_MAX = 25
// Budget mur : on arrete proprement plutot que de se faire tuer par Vercel au
// milieu d'un evenement (entre les consommateurs et le marquage processed_at,
// ce qui rejouerait l'evenement indefiniment).
const BUDGET_MS = 25000

// Reconstruit l'objet « booking » attendu par les consommateurs historiques a
// partir du snapshot unifie. Les champs utilises sont : id, propertyId,
// firstName, lastName, arrival, departure, source et guestEmail (le routage de
// `lib/canal-voyageur.js`), otaReservationCode (la garde d'empreinte).
function bookingDepuisSnapshot(event, snapshot) {
  const s = snapshot || {}
  return {
    id:         event.booking_id,
    propertyId: event.property_id,
    firstName:  s.firstName || '',
    lastName:   s.lastName || '',
    arrival:    s.arrival || null,
    departure:  s.departure || null,
    source:     s.source || null,
    // ⚠ SANS CE CHAMP, TOUTE LA GARDE D'EMPREINTE EST INERTE SUR CE CHEMIN.
    // `triggerTemplates` calcule l'empreinte par `codeOtaBrut(booking)`, qui
    // lit `apiReference` / `ota_reservation_code` / `otaReservationCode`. Cet
    // objet-ci n'en portait AUCUN : l'empreinte valait donc `null`, la garde
    // etait sautee entierement, et `message_sent_log` etait ecrit avec
    // `stay_key = NULL` — donc invisible a la garde suivante.
    //
    // MESURE DU 10 SEPTEMBRE 2026, 21:10. Au mapping Airbnb de La bulle,
    // Channex a livre trois sejours qui existaient deja sous la cle Beds24.
    // Le message `booking_confirmed` — LE MESSAGE DE BIENVENUE — est reparti
    // aux TROIS voyageurs, qui l'avaient recu les 5, 7 et 9 septembre. Leurs
    // lignes de journal portaient pourtant la bonne empreinte
    // (`stay_key = HMXJPMDJEN`, etc.) : la garde ne l'a pas lue parce qu'elle
    // n'avait rien a comparer.
    //
    // C'est exactement le dommage que l'empreinte de sejour existe pour
    // empecher, et la regle que Thierry a gravee : « il ne faut pas envoyer
    // des messages deja envoyes au voyageur ». Le mecanisme etait bon ; il
    // etait branche sur un objet amputé.
    otaReservationCode: s.otaReservationCode || null,
    // ⚠ ET LE MEME PIEGE, UNE SECONDE FOIS, SUR LE MEME OBJET.
    // Ce booking est reconstruit champ par champ : tout ce qui n'est pas cite ici
    // n'existe pas pour les consommateurs. `canalPour` (lib/canal-voyageur.js) lit
    // `guestEmail` pour decider si une reservation Offline part par e-mail —
    // sans cette ligne, elle rendrait `pas_d_email` pour TOUTES, y compris celles
    // dont le coeur porte l'adresse, et le message de bienvenue ne partirait
    // jamais. La garde d'empreinte a deja ete inerte sur ce chemin pour la meme
    // raison (voir juste au-dessus) : un objet ampute rend muet un mecanisme sain.
    guestEmail: s.guestEmail || null
  }
}

// ─── Consommateur 2 : codes d'acces ──────────────────────────────────────────
// Memes regles qu'avant l'unification : annulation -> suppression du code ;
// modification de dates -> regeneration. Un changement du nombre de voyageurs
// ne touche pas au code.
async function consommateurCodesAcces(event, booking) {
  if (event.type === 'cancelled') {
    await cancelAccessCode(String(event.booking_id), event.user_id)
    return
  }
  if (event.type === 'modified') {
    const c = event.changes || {}
    if (c.arrival || c.departure) {
      await refreshAccessCode(String(event.booking_id), booking, event.user_id)
    }
  }
}

// Reconstruit le bien au format attendu par les consommateurs historiques, qui
// recevaient auparavant l'objet BRUT de l'API Beds24.
//   - `provider` commande le routage d'envoi (lib/cron-messages.js sendGuestMessage) :
//     sans lui, un hote Channex-only partirait vers sendViaBeds24 sans cle -> echec
//     silencieux, et message_sent_log etant ecrit AVANT l'envoi, jamais rejoue.
//   - address / phone / checkin / checkout alimentent les placeholders des
//     templates ({adresse}, {telephone_hote}, {checkin}, {checkout}).
function propertyDepuisContexte(event, ctx) {
  const k = cle(event.user_id, event.property_id)
  const p = ctx.propsByKey[k] || {}
  const kb = ctx.knowledgeByKey[k] || {}
  return {
    id:           event.property_id,
    name:         p.name || null,
    provider:     p.provider || event.provider || null,
    // ⚠ UNE SEULE ADRESSE, CELLE DE LA FICHE (decision de Thierry du 8 novembre
    // 2026) : une ligne `adresse` restee dans la base ne passe plus devant.
    address:      p.address || '',
    // L'adresse envoyée assemble rue, code postal et ville (`adresseDeLaFiche`).
    zip_code:     p.zip_code || '',
    city:         p.city || '',
    phone:        kb.telephone_hote || '',
    // ⚠ LES HEURES DE LA FICHE, ET ELLES SEULES (spec heures-logement, S1,
    // decision de Thierry du 22 novembre 2026). La base de connaissance ne
    // porte plus d'heure : une ligne `checkin` restee la-bas passerait devant
    // celle que l'hote corrige dans sa fiche, et ce message-ci dirait une autre
    // heure que le message d'arrivee et que l'alerte du menage. Une fiche vide
    // retombe sur le defaut du remplaceur (18:00 / 10:00), comme partout.
    // `checkInStart` / `checkOutEnd` gardent leur nom pour les consommateurs
    // historiques, mais portent la MEME heure.
    checkin_time:  p.checkin_time  || null,
    checkout_time: p.checkout_time || null,
    checkInStart:  p.checkin_time  || null,
    checkOutEnd:   p.checkout_time || null
  }
}

// ─── Consommateur 3 : templates evenementiels ────────────────────────────────
async function consommateurTemplates(event, booking, ctx, snapshot) {
  if (event.type !== 'new') return

  // La detection et l'effet sont decouples par la file : entre les deux, la
  // reservation a pu etre annulee (le feed Channex draine plusieurs revisions
  // en une passe, et un evenement peut attendre jusqu'a 5 minutes). Sans cette
  // re-verification, on souhaite la bienvenue a un voyageur dont la reservation
  // n'existe plus — et message_sent_log rend l'envoi non rejouable.
  if (snapshot && !isActiveStatus(snapshot, event.provider)) {
    console.log(`[dispatch] booking_confirmed ignore ${event.booking_id} : reservation plus active`)
    return
  }

  const property = propertyDepuisContexte(event, ctx)
  await triggerTemplates(event.user_id, ctx.beds24KeyByUser[event.user_id] || null, property, booking, 'booking_confirmed', ctx.results)
}

// ─── Consommateur 3 bis : prevenir l'hote d'une nouvelle reservation ─────────
// Une reservation Airbnb ou Booking, l'hote l'apprend par la plateforme. Une
// reservation DIRECTE, personne ne la lui annoncait : il devait ouvrir HoteSmart
// pour savoir qu'il avait vendu.
//
// ⚠ SUR `new` SEULEMENT. Un `modified` ou un `cancelled` a sa propre histoire —
// et annoncer « nouvelle reservation » sur une modification serait faux.
//
// ⚠ ET LE MODULE FILTRE LUI-MEME SUR LA SOURCE. On pourrait tester `Offline`
// ici ; on ne le fait pas, pour que la regle « OTA non, direct oui » vive a UN
// seul endroit. Deux gardes d'accord aujourd'hui, c'est une garde oubliee demain.
async function consommateurNotifHote (event, ctx, snapshot) {
  if (event.type !== 'new') return

  // Meme re-verification que pour les templates : entre la detection et l'effet,
  // la reservation a pu etre annulee. Annoncer une vente defaite serait pire que
  // ne rien annoncer.
  if (snapshot && !isActiveStatus(snapshot, event.provider)) return

  const k = cle(event.user_id, event.property_id)
  const p = ctx.propsByKey[k] || {}

  // ⚠ CHARGEMENT PARESSEUX, et la cause n'est pas celle qu'on croit.
  // Ce module-ci utilise le client partage de `cron-shared`, que les tests
  // stubent deja. C'est sa dependance `lib/email-guestflow.js` qui cree SON
  // PROPRE client a l'import : le requerir en tete faisait echouer le simple
  // CHARGEMENT du dispatcher des que l'environnement n'etait pas complet — 20
  // tests tombes d'un coup sur « supabaseUrl is required ».
  // Un consommateur ne doit pas imposer ses dependances au moment ou on lit le
  // module qui l'appelle. (Faire passer `email-guestflow` au client partage
  // rendrait ce paresseux inutile : note, pas fait — il a ses propres tests.)
  const { notifierNouvelleResa, estDirecte } = require('./notif-hote-resa')

  // ⚠ LE RELEVE SUIT LES REGLAGES DU TITULAIRE (decision de Thierry du
  // 8 novembre 2026, lib/notifications/releve.js) : e-mail de « Nouvelle
  // reservation » decoche → rien ; heures calmes → la file, et il part SEUL a la
  // fin de la plage. La file en panne ne rend pas muet : il part tout de suite.
  if (estDirecte(snapshot)) {
    const releve = require('./notifications/releve')
    const s = snapshot || {}
    const d = await releve.decisionDuReleve({
      compte: event.user_id,
      sejour: s.arrival ? { arrivee: s.arrival, depart: s.departure || s.arrival } : null
    })
    if (d.envoyer === 'non') {
      console.log(`[dispatch] releve ${event.booking_id} non envoye : ${d.motif} (reglages du titulaire)`)
      return
    }
    if (d.envoyer === 'plus_tard') {
      const f = await releve.differer({
        compte: event.user_id, bookingId: event.booking_id, propertyId: event.property_id, provider: event.provider, a: d.a
      })
      if (f.ok) {
        console.log(`[dispatch] releve ${event.booking_id} differe a la fin des heures calmes (${new Date(d.a).toISOString()})`)
        // Le titulaire RECEVRA le releve : le 3 ter lui retire l'e-mail court.
        ctx.releveEnvoye = ctx.releveEnvoye || new Set()
        ctx.releveEnvoye.add(event.id)
        return
      }
      console.error(`[dispatch] releve non differe ${event.booking_id} (${f.motif}) : envoi immediat`)
    }
  }

  const r = await notifierNouvelleResa({
    userId: event.user_id,
    bookingId: event.booking_id,
    propertyId: event.property_id,
    bien: p.name || null,
    snapshot: snapshot || {},
    politique: p.cancellation_policy || null
  })

  if (r.ok) {
    if (!r.ignore && !r.deja) {
      console.log(`[dispatch] hote prevenu de la reservation ${event.booking_id}`)
    }
    // Le titulaire A le releve (envoye maintenant, ou deja) : le consommateur
    // 3 ter lui retire alors l'e-mail du point d'envoi — et seulement alors.
    if (!r.ignore) {
      ctx.releveEnvoye = ctx.releveEnvoye || new Set()
      ctx.releveEnvoye.add(event.id)
    }
    return
  }

  // ⚠ JAMAIS AVALE. L'hote croit etre prevenu de ses ventes : s'il ne l'est pas,
  // il doit l'apprendre autrement que par un client qui se presente a sa porte.
  console.error(`[dispatch] notification hote NON envoyee ${event.booking_id} : ${r.raison}`)
  // ⚠ PROTEGE, comme les quatre autres appels de ce fichier. Si l'alerting lui-meme
  // leve, le `throw` ci-dessous n'est jamais atteint et `processing_errors`
  // enregistre l'erreur d'ALERTING a la place de la vraie raison — on perdrait le
  // diagnostic au moment precis ou il sert. Constat de review.
  try {
    await reportIncident('notif_hote_non_envoyee', {
      userId: event.user_id, propertyId: String(event.property_id),
      propertyName: p.name || null, threshold: 1,
      detail: `Nouvelle reservation ${event.booking_id} non annoncee : ${r.raison}. `
        + 'Elle est bien enregistree — c\'est l\'e-mail qui n\'est pas parti.'
    })
  } catch (e) { console.error('[dispatch] incident notif hote non enregistre', e.message) }
  throw new Error(`notif hote : ${r.raison}`)
}

// ─── Consommateur 3 ter : les notifications de l'hote et de son equipe ──────
// PWA lot 2c-2 (docs/kb/pwa.md §11). Une nouvelle reservation (f), une
// annulation ou une modification (g) partent par le POINT D'ENVOI UNIQUE
// (lib/notifications/notifier.js) : le titulaire et les membres qui ont le
// domaine `reservations` sur ce bien, chacun selon ses reglages et ses heures.
//
// ⚠ UNE RESERVATION ANCIENNE N'EST PAS UNE NOUVELLE RESERVATION. Un bien qu'on
// connecte, une migration de canal, un `demapped` font arriver des `new` pour
// des sejours vendus depuis longtemps : sans garde, l'hote recevrait une
// notification par reservation existante. On ne previent que d'une vente
// RECENTE — date de vente FIABLE (une importee porte la date de migration), de
// trois jours au plus (lib/yield/eclatement.js, la seule regle de date de vente
// du depot) ; une date inconnue ne previent pas (la plateforme, elle, a deja
// prevenu l'hote).
//
// ⚠ « ANNULEE » VEUT DIRE ANNULEE. `cancelled` couvre aussi une reservation
// passee en blocage ou revenue en demande (lib/booking-changes.js) : le menage
// doit le savoir, l'hote ne recoit pas « reservation annulee » pour son propre
// blocage. Seule une vraie annulation previent.
//
// ⚠ UN PLAFOND D'ANNULATIONS ET DE MODIFICATIONS PAR COMPTE ET PAR CYCLE : dix.
// Une rafale technique (un bien demappe) ne devient pas une rafale de
// notifications. Le reliquat n'est PAS envoye, et il est TRACE comme un echec
// (processing_errors, incident fondateur) : une rafale est une anomalie a voir.
// Le plafond borne un cycle, pas une journee — soixante annulations font trois
// cycles de dix. Les ventes n'y entrent pas : leur garde est la date de vente.
//
// ⚠ UNE RESERVATION DIRECTE : le titulaire recoit le releve detaille (3 bis) —
// l'e-mail du point d'envoi lui est retire quand CE releve est parti ou attend
// dans la file, la notification reste.
const PLAFOND_NOTIFS_PAR_COMPTE = 10
const JOURS_VENTE_RECENTE = 3

async function venteRecente (event, maintenant = Date.now()) {
  const { data, error } = await supabase.from('bookings_snapshot')
    .select('snapshot, raw')
    .eq('user_id', event.user_id)
    .eq('booking_id', String(event.booking_id))
    .maybeSingle()
  if (error) {
    // Dit, jamais avale : une base en panne rendrait toutes les ventes muettes.
    console.error(`[dispatch] date de vente illisible ${event.booking_id} : ${error.message}`)
    return false
  }
  if (!data) return false
  const { dateDeVente } = require('./yield/eclatement')
  const v = dateDeVente(data.snapshot, data.raw, event.provider)
  if (!v || !v.fiable || !v.valeur) return false
  const limite = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(maintenant - JOURS_VENTE_RECENTE * 86400000))
  return v.valeur >= limite
}

async function consommateurNotifications (event, ctx, snapshot) {
  const s = snapshot || {}
  let code
  if (event.type === 'new') {
    if (!isActiveStatus(s, event.provider)) return
    code = 'reservation'
  } else if (event.type === 'cancelled') {
    if (!estAnnulationVoyageur(s, event.provider)) return
    code = 'annulation_modification'
  } else if (event.type === 'modified') {
    code = 'annulation_modification'
  } else return

  // Le meme evenement journalise deux fois dans le cycle ne previent qu'une fois.
  ctx.notifsVues = ctx.notifsVues || new Set()
  const vu = `${event.user_id}|${event.booking_id}|${event.type}`
  if (ctx.notifsVues.has(vu)) return
  ctx.notifsVues.add(vu)

  if (code === 'reservation') {
    if (!(await venteRecente(event))) return
  } else {
    ctx.notifsParCompte = ctx.notifsParCompte || {}
    const n = ctx.notifsParCompte[event.user_id] || 0
    if (n >= PLAFOND_NOTIFS_PAR_COMPTE) {
      throw new Error(`plafond du cycle atteint (${PLAFOND_NOTIFS_PAR_COMPTE} par compte) : notification non envoyee`)
    }
    ctx.notifsParCompte[event.user_id] = n + 1
  }

  const p = ctx.propsByKey[cle(event.user_id, event.property_id)] || {}
  // Chargement paresseux : le dispatcher ne doit pas imposer les dependances du
  // point d'envoi au moment ou on le lit (meme raison que le consommateur 3 bis).
  const { notifier } = require('./notifications/notifier')
  const releve = code === 'reservation' && ctx.releveEnvoye && ctx.releveEnvoye.has(event.id)
  const b = await notifier({
    compte: event.user_id,
    code,
    bien: { ref: String(event.property_id), id: p.id || undefined },
    sejour: s.arrival ? { arrivee: s.arrival, depart: s.departure || s.arrival } : null,
    donnees: {
      // Sans nom, le texte dit « votre logement » (review de rattrapage, constat 6).
      bien: p.name || null,
      prenom: s.firstName || null,
      arrivee: s.arrival || null,
      depart: s.departure || null,
      canal: s.source || null,
      annulation: event.type === 'cancelled',
      changements: event.changes || null
    },
    chemin: '/calendrier',
    // Le meme sujet pour toute la vie de la reservation : une annulation REMPLACE
    // la notification de la vente, et sonne (rappel).
    sujet: `resa:${event.booking_id}`,
    rappel: code === 'annulation_modification',
    exclusions: releve ? { [event.user_id]: ['email'] } : null
  })
  if (!b.ok) throw new Error(`notifications : ${(b.erreurs || []).join(',')}`)
}

// ─── Consommateur 4 : journal des prix affiches ──────────────────────────────
// Fige le prix affiche des nuits qui viennent d'etre vendues.
// Spec : docs/specs/spec-yieldflow-v1.md §4 — docs/kb/price-log.md
//
// ⚠ AUCUN APPEL PROVIDER (regle 6). Tout vient du snapshot deja ecrit par la
// couche sync : c'est precisement pourquoi ce travail est ici, dans le
// dispatcher, et pas dans un cron qui reinterrogerait Beds24 ou Channex.
//
// ⚠ LE DISPATCHER PORTE LA CLE PROVIDER, LE JOURNAL PORTE L'UUID.
// `event.property_id` est le `provider_property_id` (regle 10) ; le journal est
// cle sur `properties.id` (decision E6). Passer l'un pour l'autre ne leverait
// aucune erreur — un `update ... eq('property_id', '169567')` sur une colonne
// uuid ne rend simplement AUCUNE ligne — et le journal resterait vide sans que
// rien ne le signale. On resout par le contexte, et on refuse de travailler si
// la resolution echoue.
async function consommateurJournalPrix (event, ctx, snapshot) {
  // Seule une reservation qui OCCUPE la nuit la retire de la vente. Un
  // `blocked`, un `request` ou une annulation ne ferment aucune ligne.
  //
  // ⚠ `modified` COMPTE AUSSI, DES QUE LES DATES BOUGENT — releve en review.
  // Une reservation prolongee du 15 au 18 vend les nuits 16 et 17 qui
  // n'existaient pas au `new` : leur ligne resterait courante indefiniment et
  // le moteur les compterait « affichees, jamais vendues ». C'est exactement la
  // condition que `consommateurCodesAcces` applique deja quelques lignes plus
  // haut pour regenerer un code — les memes dates, la meme raison.
  //
  // `cloturerVente` est idempotent : il ne ferme que des lignes COURANTES, donc
  // repasser sur les nuits deja figees au `new` ne les touche pas.
  const datesOntBouge = event.type === 'modified' &&
    !!(event.changes?.arrival || event.changes?.departure)
  const estAnnulation = event.type === 'cancelled'
  if (event.type !== 'new' && !datesOntBouge && !estAnnulation) return
  // Une annulation n'a evidemment pas de statut actif : on ne l'exige que pour
  // les chemins qui FERMENT des nuits.
  if (!estAnnulation && (!snapshot || !isActiveStatus(snapshot, event.provider))) return

  const bien = ctx.propsByKey[cle(event.user_id, event.property_id)]
  if (!bien?.id) {
    // On le DIT plutot que de sortir en silence : un journal qui ne se ferme
    // jamais ressemble trait pour trait a un journal sans vente.
    console.warn(`[dispatch] journal des prix : bien introuvable pour ${event.property_id}`)
    return
  }

  // ─── Annulation : on ne ressuscite pas la vente, on rouvre la nuit ────────
  // Decision de Thierry : la ligne vendue dit la verite (cette nuit A ETE
  // vendue a ce prix), on n'y touche pas. On ouvre une NOUVELLE ligne courante
  // au dernier prix connu du calendrier — ce que l'OTA re-affiche des que la
  // dispo rouvre.
  if (estAnnulation) {
    // `calendar_inventory` est clee sur l'UUID (exception a la regle 10, comme
    // ce journal) : on ne passe PAS `event.property_id`, qui est la cle
    // provider.
    const bilan = await rouvrirApresAnnulation(supabase, {
      propertyId:   bien.id,
      bookingUid:   event.booking_id,
      basePriceEur: bien.base_price
    })
    if (bilan.rouvertes || bilan.sans_prix) {
      console.log(`[dispatch] journal des prix, annulation : ${JSON.stringify(bilan)}`)
    }
    return
  }

  const bilan = await cloturerVente(supabase, {
    propertyId: bien.id,
    arrival:    snapshot.arrival,
    departure:  snapshot.departure,
    bookingUid: event.booking_id
  })
  // Zero ligne fermee n'est PAS une anomalie : le journal n'est pas retroactif,
  // et une nuit vendue sans prix pousse depuis sa creation n'a rien a fermer.
  // On ne trace que ce qui a bouge.
  if (bilan.fermees) {
    console.log(`[dispatch] journal des prix : ${bilan.fermees}/${bilan.nuits} nuit(s) figee(s)`)
  }
}

// ─── Consommateur 5 : la carte cadeau d'une reservation annulee ─────────────
// Lot B1, decisions D6 et D25 (spec bons cadeaux §3.6, §16.5). Une reservation
// du MOTEUR payee en partie (ou en tout) par carte cadeau est annulee : si
// l'annulation tombe dans le delai de la politique FIGEE sur la tentative, la
// part de la carte est re-creditee — une seule fois par tentative
// (`bon_recrediter` est unique). Hors delai : rien, la carte reste debitee. La
// part carte bancaire reste le geste manuel de l'hote dans Stripe (§3.6).
//
// ⚠ UNE VRAIE ANNULATION SEULEMENT (`estAnnulationVoyageur`) : un blocage ou un
// retour en demande ne rend pas une carte.
// ⚠ LA DATE D'ANNULATION est celle ou le coeur l'a apprise (`created_at` de
// l'evenement, le feed passe toutes les 5 minutes), lue a PARIS.
// ⚠ AUCUN APPEL PROVIDER : la tentative est retrouvee par la reference provider
// que le moteur y a ecrite a la creation (`provider_booking_id`), sur le compte.
// ⚠ UN ECHEC SONNE (seuil 1) : l'evenement ne sera jamais rejoue (garde
// anti-boucle), et une carte non rendue ne se rattrape pas seule.
async function consommateurCarteCadeau (event, ctx, snapshot) {
  if (event.type !== 'cancelled') return
  if (!estAnnulationVoyageur(snapshot || {}, event.provider)) return
  // Seule une reservation DIRECTE (`Offline`) peut venir du moteur : une
  // annulation Airbnb ou Booking ne lit rien, et ne sonne donc jamais a tort
  // sur une panne de lecture (review 2 du lot B1, constat 4). La regle
  // « directe » vit a UN endroit ; chargement paresseux, comme au 3 bis.
  const { estDirecte } = require('./notif-hote-resa')
  if (!estDirecte(snapshot)) return

  const p = ctx.propsByKey[cle(event.user_id, event.property_id)] || {}
  // ⚠ DEFINIE AVANT LA PREMIERE LECTURE (review 1 du lot B1, constat 4) : une
  // tentative illisible ne doit pas tomber dans l'incident generique au
  // seuil 3, qui ne previent personne d'une panne isolee — l'evenement ne
  // sera jamais rejoue, et la carte ne serait jamais examinee.
  const sonner = async (detail) => {
    try {
      await reportIncident('carte_cadeau_non_recreditee', {
        userId: event.user_id, propertyId: String(event.property_id), propertyName: p.name || null,
        threshold: 1, detail
      })
    } catch (e) { console.error('[dispatch] incident carte cadeau non enregistre', e.message) }
  }

  const { data: t, error } = await supabase.from('booking_attempts')
    .select('id, user_id, arrival, cancellation_policy, gift_card_id, gift_card_cents')
    .eq('user_id', event.user_id)
    .eq('provider_booking_id', String(event.booking_id))
    .maybeSingle()
  if (error) {
    await sonner(`Reservation ${event.booking_id} annulee : la tentative du moteur est ILLISIBLE (${error.message}). `
      + 'Si elle a ete payee avec une carte cadeau, la carte n a PAS ete examinee : A VERIFIER A LA MAIN.')
    throw new Error(`tentative de la reservation : ${error.message}`)
  }
  if (!t || !t.gift_card_id || !(Number(t.gift_card_cents) > 0)) return

  const R = require('./bons-cadeaux/regles')
  const annuleeLe = R.aujourdhuiParis(new Date(event.created_at || Date.now()))
  if (!R.annulationDansLeDelai(t.cancellation_policy, t.arrival, annuleeLe)) {
    console.log(`[dispatch] carte cadeau NON re-creditee ${event.booking_id} : annulee le ${annuleeLe}, hors delai (${t.cancellation_policy})`)
    return
  }

  const { data: r, error: eR } = await supabase.rpc('bon_recrediter', {
    p_user: event.user_id, p_tentative: t.id, p_reason: 'annulation_politique', p_actor: 'dispatcher'
  })
  if (eR) {
    await sonner(`Reservation ${event.booking_id} annulee dans le delai : la carte cadeau (${(Number(t.gift_card_cents) / 100).toFixed(2)} EUR) N'A PAS ete re-creditee (${eR.message}). A TRAITER A LA MAIN.`)
    throw new Error(`carte cadeau : ${eR.message}`)
  }
  if (r && r.alarme) {
    await sonner(`Reservation ${event.booking_id} annulee dans le delai, mais la carte cadeau a ete annulee entre-temps : rien n'a ete re-credite.`)
    return
  }
  if (r && r.applique > 0) console.log(`[dispatch] carte cadeau re-creditee ${event.booking_id} : ${r.applique} centimes`)
}

// ─── Boucle principale ───────────────────────────────────────────────────────
async function dispatchBookingChanges(results) {
  const out = { traites: 0, menageEvents: 0, echecs: 0 }

  const { data: events, error } = await supabase
    .from('booking_change_events')
    .select('*')
    .is('processed_at', null)
    .order('created_at', { ascending: true })
    .limit(LOT_MAX)

  if (error) {
    // Table absente (migration non appliquee) : no-op silencieux, le cron continue.
    console.error('[dispatch] lecture booking_change_events echec', error.message)
    return out
  }
  if (!events?.length) return out

  // Contexte commun : prestataires, noms de biens, cles Beds24 (une seule lecture).
  const userIds     = [...new Set(events.map(e => e.user_id))]
  const propertyIds = [...new Set(events.map(e => String(e.property_id)))]
  const { tokens, propsByKey, knowledgeByKey } = await loadContext(userIds, propertyIds)

  const { data: keys, error: keysErr } = await supabase
    .from('api_keys').select('user_id, api_key').in('user_id', userIds).not('api_key', 'is', null)
  if (keysErr) {
    // Sans les cles, tout evenement Beds24 partirait vers un envoi voue a
    // l'echec — en ayant deja paye l'appel Haiku et ecrit message_sent_log, qui
    // interdit definitivement le renvoi. On preserve le lot pour le cycle suivant.
    console.error('[dispatch] lecture api_keys echec, lot reporte', keysErr.message)
    try { await reportIncident('booking_change_dispatch', { threshold: 1, detail: `lecture api_keys echec : ${keysErr.message}` }) } catch (e) {}
    return out
  }
  const beds24KeyByUser = {}
  ;(keys || []).forEach(k => { beds24KeyByUser[k.user_id] = k.api_key })

  // Snapshots des bookings concernes (etat courant, deja ecrit par le writer).
  // Indexes par user_id|booking_id : la cle primaire de bookings_snapshot est
  // (user_id, booking_id), deux hotes peuvent donc porter le meme booking_id.
  // Une map indexee sur le seul booking_id enverrait le voyageur d'un hote dans
  // le message et le code d'acces d'un autre.
  const { data: snapRows, error: snapErr } = await supabase
    .from('bookings_snapshot')
    .select('user_id, booking_id, snapshot')
    .in('user_id', userIds)
    .in('booking_id', [...new Set(events.map(e => String(e.booking_id)))])
  if (snapErr) {
    // Sans les snapshots, les consommateurs travailleraient sur des donnees
    // vides (voyageur « Voyageur », dates nulles) et les evenements seraient
    // pourtant marques traites. On reporte le lot au cycle suivant.
    console.error('[dispatch] lecture bookings_snapshot echec, lot reporte', snapErr.message)
    try { await reportIncident('booking_change_dispatch', { threshold: 1, detail: `lecture bookings_snapshot echec : ${snapErr.message}` }) } catch (e) {}
    return out
  }
  const snapByBooking = {}
  ;(snapRows || []).forEach(r => { snapByBooking[cle(r.user_id, r.booking_id)] = r.snapshot || {} })

  const ctx = { tokens, propsByKey, knowledgeByKey, beds24KeyByUser, results }

  const debut = Date.now()
  for (const event of events) {
    // Arret propre avant le plafond Vercel : etre tue entre les consommateurs et
    // le marquage processed_at rejouerait l'evenement a chaque cycle.
    if (Date.now() - debut > BUDGET_MS) {
      console.log(`[dispatch] budget atteint, ${out.traites} evenements traites, reliquat au prochain cycle`)
      break
    }
    const snapshot = snapByBooking[cle(event.user_id, event.booking_id)] || null
    const booking  = bookingDepuisSnapshot(event, snapshot)
    const erreurs  = []

    // 1. Menages
    try {
      const r = await syncMenageEvent(event, {
        snapshot,
        propertyName: (propsByKey[cle(event.user_id, event.property_id)] || {}).name || null,
        tokens
      })
      out.menageEvents += r.written || 0
    } catch (e) {
      // Compte partiel : certains prestataires ont pu etre notifies avant l'echec.
      out.menageEvents += e.written || 0
      erreurs.push({ consommateur: 'menages', erreur: e.message })
    }

    // 2. Codes d'acces
    try { await consommateurCodesAcces(event, booking) }
    catch (e) { erreurs.push({ consommateur: 'codes_acces', erreur: e.message }) }

    // 3. Templates
    try { await consommateurTemplates(event, booking, ctx, snapshot) }
    catch (e) { erreurs.push({ consommateur: 'templates', erreur: e.message }) }

    // 3 bis. Prevenir l'HOTE d'une nouvelle reservation directe.
    // ⚠ ICI, ET PAS DANS LE MOTEUR NI DANS LA SAISIE MANUELLE. Les deux creent
    // des reservations `Offline` et passent toutes deux par le feed, donc par ce
    // dispatcher : le brancher une fois ici couvre les deux sources, et la
    // prochaine. Le brancher deux fois en amont aurait donne deux
    // implementations a maintenir — et un jour, une seule des deux corrigee.
    //
    // Son echec ne doit emporter personne : il est trace comme les autres et
    // n'empeche ni le menage, ni le code d'acces, ni le message de bienvenue.
    try { await consommateurNotifHote(event, ctx, snapshot) }
    catch (e) { erreurs.push({ consommateur: 'notif_hote', erreur: e.message }) }

    // 3 ter. Les notifications de l'hote et de son equipe (PWA lot 2c-2). Comme
    // le 3 bis : son echec est trace, et n'emporte personne.
    try { await consommateurNotifications(event, ctx, snapshot) }
    catch (e) { erreurs.push({ consommateur: 'notifications', erreur: e.message }) }

    // 4. Journal des prix affiches (YieldFlow etape 1)
    // En dernier, et c'est deliberé : ce consommateur ne touche NI le voyageur
    // NI le prestataire. Son echec ne doit jamais retarder un message de
    // bienvenue ou un code d'arrivee — il est trace dans processing_errors
    // comme les autres, et la ligne de journal se rattrape a la main.
    try { await consommateurJournalPrix(event, ctx, snapshot) }
    catch (e) { erreurs.push({ consommateur: 'journal_prix', erreur: e.message }) }

    // 5. La carte cadeau d'une reservation annulee (lot B1, D25). Son echec
    // SONNE de lui-meme (seuil 1) et n'emporte personne.
    try { await consommateurCarteCadeau(event, ctx, snapshot) }
    catch (e) { erreurs.push({ consommateur: 'carte_cadeau', erreur: e.message }) }

    // Marquage INCONDITIONNEL (garde anti-boucle).
    const { error: markErr } = await supabase
      .from('booking_change_events')
      .update({
        processed_at:     new Date().toISOString(),
        processing_errors: erreurs.length ? erreurs : null
      })
      .eq('id', event.id)
    if (markErr) {
      // Le marquage EST la garde anti-boucle : s'il echoue, l'evenement revient
      // au prochain cycle et les effets sont rejoues. Ne jamais laisser passer
      // en silence.
      console.error('[dispatch] marquage echec', event.id, markErr.message)
      try {
        await reportIncident('booking_change_dispatch', {
          userId: event.user_id, propertyId: event.property_id, threshold: 1,
          detail: `marquage processed_at echec (evenement ${event.id}) : ${markErr.message} — RISQUE DE REJEU`
        })
      } catch (e) {}
    }

    if (erreurs.length) {
      out.echecs++
      try {
        // userId/propertyId renseignes : sans eux, founder-notify regroupe tous
        // les hotes dans un seul seau anti-spam — le premier incident d'un hote
        // masquerait pendant une heure ceux de tous les autres.
        await reportIncident('booking_change_dispatch', {
          userId:     event.user_id,
          propertyId: event.property_id,
          threshold:  3,
          detail: `booking ${event.booking_id} (${event.type}) : ` +
                  erreurs.map(e => `${e.consommateur}=${e.erreur}`).join(' | ')
        })
      } catch (e) { /* l'alerting ne doit jamais bloquer le cycle */ }
    }
    out.traites++
  }

  console.log(`[dispatch] evenements=${out.traites} menage_events=${out.menageEvents} echecs=${out.echecs}`)
  if (results) {
    results.totalBookingEvents = (results.totalBookingEvents || 0) + out.menageEvents
    results.totalBookingChanges = (results.totalBookingChanges || 0) + out.traites
  }
  return out
}

module.exports = { dispatchBookingChanges, bookingDepuisSnapshot, consommateurCodesAcces, consommateurNotifications, consommateurCarteCadeau, propertyDepuisContexte }

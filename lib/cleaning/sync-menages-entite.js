// lib/cleaning/sync-menages-entite.js
// DOC : docs/kb/menage.md (modif = MEME COMMIT)
//
// WRITER UNIQUE de la table `menages`. Conception : spec §11.1, puis §12 (la
// garde du jour) depuis le lot 3.3.
//
// Le menage n'existait nulle part : la PWA le DERIVAIT a la volee de
// `bookings_snapshot.departure`. Il est desormais une ligne, et cette fonction
// est la seule a l'ecrire — c'est la regle du coeur de donnees
// (docs/kb/coeur-de-donnees.md) : un writer, une verite, toutes les apps lisent
// la meme chose.
//
// ⚠ NE PAS CONFONDRE AVEC `lib/cleaning/sync-menages.js`, qui ecrit
// `menage_events` : celle-la est un journal de NOTIFICATIONS (une ligne par
// prestataire notifiee ET par type d'evenement). Les deux coexistent et ne
// portent pas la meme chose.
//
// ⚠ CE QUE CE WRITER N'ECRIT PAS : le fait qu'un menage soit FAIT. `menage_done`
// reste la seule verite la-dessus (writer = la PWA, file hors ligne qui en
// depend, 118 lignes en production).
//
// Reconciliateur, pas reactif : il balaye les reservations de la fenetre a
// chaque cycle. Idempotent — deux passages consecutifs sans changement
// n'ecrivent rien.
//
// ⚠ QUI FAIT LE MENAGE SE DECIDE PAR JOURNEE (lot 3.3, §12). Le writer ne
// demande plus « qui est le rang 1 de ce bien » mais « qui est de garde CE
// JOUR-LA » — attitree (`weekdays`) et disponible (RRULE + exceptions). Un bien
// dont la titulaire ne prend pas les mardis n'a plus de titulaire le mardi, et
// c'est un resultat, pas une panne.
//
// ⚠ LES MENAGES DEJA DECIDES NE SONT JAMAIS RECALCULES (§12.5). Le nouveau
// moteur se reconnait a `assignment_mode = 'garde'` : les lignes anterieures
// portent `'priorite'` et aucun chemin de ce fichier ne les reprend. Recalculer
// un menage accepte reviendrait a defaire un engagement pris avec quelqu'un.

const { supabase } = require('../cron-shared')
const { isActiveStatus } = require('../bookings-snapshot')
const { sansMenagesDeLHote } = require('./menage-hote')
const { chargerLiaisons, chargerDisponibilites, chargerRefus, deciderParGarde,
        dansLaFenetreDeProposition,
        horodatages, echeanceOffre, SANS_OFFRE, JOURS_PROPOSITION, proposeesDe, lireTout } = require('./assign')
const { notifierProposition, notifierAnnulation, notifierRetour, notifierAssignation } = require('./notifier-prestataire')
const { aEtePrevenue } = require('./bilan-notification')
const { perdants, participants, aVenir, jourDeParis } = require('./menage-perdants')
// L'heure de la relance « Vu » : un `nouveau` se tait quand elle part dans le
// meme passage (Q52, review constat 1).
const { HEURE_DE_RELANCE } = require('./relance-validation')
const { tourAuDessus, annoncerALaPorteuse, cacheALaPorteuse, cachesEnBase,
        tourQuePoseraitLeMoteur, departImminent } = require('./cache-a-la-porteuse')

// Les avis du moteur sur un menage annule ou revenu (PWA lot 3) : au plus ce
// temps-la par cycle, en plus du plafond de nombre. Les autres taches qui
// envoient du cycle ont la leur (15 a 20 s) ; celle-ci passe AVANT les
// propositions et le dispatch, dans un cycle de 60 s.
const BUDGET_AVIS_MS = 15000
const { reportIncident } = require('../founder-notify')
const { clesArchivees, cleDuBien } = require('../biens-vivants')
const { adressePublique } = require('../adresse-publique')

// ⚠ SEUL UN SEJOUR ACTIF GENERE UN MENAGE — et le statut se lit avec
// `isActiveStatus`, JAMAIS par comparaison de texte a 'confirmed'.
//
// Une ligne ecrite AVANT l'unification du 31 aout porte le statut BRUT du
// provider (`new`, `black`...) et aucun champ `provider` : la comparer a
// 'confirmed' faisait passer une reservation vivante pour disparue, et le
// writer ANNULAIT son menage — pendant que le planning de l'hote, qui lit le
// statut canonique, continuait de l'afficher. Les snapshots Beds24 ne sont
// reecrits que pour les arrivees dans [J-1, J+90] : ces lignes existent encore.
//
// ⚠ Le `provider` DU BIEN est obligatoire en 2e argument : sans lui,
// `canonicalStatus('black', undefined)` ne trouve aucune table de
// correspondance et retombe sur 'confirmed' — le blocage proprietaire
// redeviendrait un menage fantome. C'est le meme commentaire que dans les deux
// lecteurs (api/menages.js, api/menages-public.js), et pour la meme raison.

// Fenetre de reconciliation, en jours autour d'aujourd'hui. En arriere pour
// rattraper un menage recent qu'un cycle aurait manque ; en avant pour que la
// prestataire voie venir. Au-dela, on ne balaye pas l'historique a chaque
// cycle : il ne change plus.
const JOURS_ARRIERE = 30
const JOURS_AVANT   = 180

// Plafond de securite, GLOBAL a la plateforme — pas par compte. Il n'y a ni
// curseur ni offset : le reliquat ne revient PAS de lui-meme au cycle suivant,
// il attend que la fenetre glisse. C'est acceptable parce qu'au-dela du plafond
// on cesse d'annuler (voir plus bas) : le pire cas est un menage cree en retard,
// jamais un menage supprime a tort. A remplacer par une pagination le jour ou un
// compte s'en approche.
const LOT_MAX = 500
// Les deux autres lectures ont leur propre plafond : elles portent sur d'autres
// volumes (un menage par depart, un bien par logement) et se tronquer en silence
// serait aussi grave.
const LOT_MENAGES = 2000
const LOT_BIENS = 1000
// Les propositions dues d'un cycle.
//
// ⚠ PLAFOND GLOBAL A LA PLATEFORME, PAS PAR COMPTE — comme `LOT_MAX`, et avec la
// meme dette : il n'y a ni curseur ni offset, et la requete ramene AUSSI les
// menages deja regles (une porteuse, aucune candidate a solliciter), qui
// consomment le budget sans rien produire. Trie par depart croissant, ce sont
// les departs les plus PROCHES qui passent — le bon ordre si le plafond mord,
// mais les plus lointains de la fenetre attendraient un cycle. A remplacer par
// une pagination le jour ou un compte s'en approche ; a deux comptes et sept
// jours de fenetre, on en est loin. Une troncature se voit dans les logs.
const LOT_PROPOSITIONS = 200
// ⚠ PLAFOND D'ENVOIS PAR CYCLE (REVIEW.md regle 2). La fenetre de proposition
// borne deja la source, mais une bascule de masse — un hote qui passe vingt
// biens en `requires_ack` d'un coup — ne doit pas pouvoir vider la cle Brevo
// d'un compte en un cycle. Le reliquat part au cycle suivant : les propositions
// restent posees en base, seule la notification attend cinq minutes.
const MAX_NOTIFS_PAR_CYCLE = 30
// ⚠ PLAFOND D'ECRITURES PAR CYCLE. La pose se fait ligne par ligne — sa condition
// d'atomicite (`.is('offered_to', null)`) l'impose — dans une fonction plafonnee
// a 60 s ou le dispatch, poste le plus lourd, passe juste apres. Le reliquat part
// au cycle suivant : cinq minutes de retard sur une proposition valable 48 h.
const MAX_POSES_PAR_CYCLE = 50

function jour (decalage, maintenant = Date.now()) {
  const d = new Date(maintenant + decalage * 24 * 3600 * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const j = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${j}`
}

// ⚠ Cle composite OBLIGATOIRE : ni `booking_id` ni `provider_property_id` n'ont
// d'unicite globale (REVIEW.md regle 1).
function cle (m) {
  return `${m.user_id}|${String(m.property_id)}|${String(m.booking_id)}|${m.departure_date}`
}

async function journaliser (lignes) {
  if (!lignes.length) return
  const { error } = await supabase.from('menage_assignment_log').insert(lignes)
  // Le journal est une trace, pas une garde : son echec ne doit pas empecher
  // l'assignation elle-meme. Mais il se voit dans les logs.
  if (error) console.error('[sync-menages-entite] journal echec:', error.message)
}

// Le bien tel que la garde le demande : ses liaisons, et le contexte de
// disponibilite de tout le compte.
//
// ⚠ Les maps de disponibilite sont indexees `user_id|provider_id` (REVIEW.md
// regle 1) : `garde.js` les lit avec `bien.userId`, jamais avec le seul
// `provider_id`. Une prestataire homonyme d'un autre compte ne peut donc pas
// mettre celle-ci en conge.
function bienDeGarde (userId, propertyId, liaisonsParBien, dispos) {
  return {
    userId, propertyId: String(propertyId),
    liaisons: liaisonsParBien.get(`${userId}|${String(propertyId)}`) || [],
    regles: dispos.regles, exceptions: dispos.exceptions, conges: dispos.conges
  }
}

// Les colonnes d'assignation d'un choix, pour les trois chemins qui les
// ecrivent (creation, resurrection, rattrapage).
//
// ⚠ UN SEUL ENDROIT QUI TRADUIT UN CHOIX EN COLONNES. Les trois chemins les
// composaient chacun de leur cote, avec la meme garde d'echeance recopiee : la
// resurrection en avait oublie une version, et un menage se retrouvait
// `cancelled` pour toujours parce que l'update violait `menages_offre_datee`.
// ⚠ LE TOUR EST UNE LISTE (spec proposition-par-rang, 2 octobre 2026) :
// `proposee_a` porte TOUTES les candidates du rang sollicite, `offered_to` n'est
// plus ecrit (il reste a null). L'echeance partage le temps restant entre les
// rangs a venir (`echeanceOffre`).
function colonnesAssignation (choix, departureDate, maintenant) {
  const liste = Array.isArray(choix.proposees) ? choix.proposees : (choix.offeredTo ? [choix.offeredTo] : [])
  const echeance = liste.length ? echeanceOffre(departureDate, maintenant, choix.rangsRestants) : null
  // ⚠ Une proposition sans delai de reponse n'est pas une proposition : plutot
  // qu'une offre morte-nee, on ecrit l'etat sans elle et l'hote tranchera.
  const offre = !!(liste.length && echeance)
  const statut = offre ? choix.status
    : (choix.providerId ? 'accepted' : (choix.status === 'offered' ? 'unassigned' : choix.status))
  const effectif = { ...choix, proposees: offre ? liste : [], offeredTo: offre ? liste[0] : null, status: statut }
  return {
    provider_id: choix.providerId,
    proposee_a: offre ? liste : null,
    offered_to: null,
    offer_expires_at: offre ? echeance : null,
    status: statut,
    assigned_by: choix.assignedBy,
    assignment_reason: offre || !liste.length ? choix.raison
      : 'Trop tard pour proposer : le menage reste en l\'etat.',
    assignment_mode: 'garde',
    ...horodatages(effectif, new Date(maintenant))
  }
}

// L'evenement du journal qui correspond a ce qui vient d'etre ecrit.
// ⚠ LA PROPOSITION L'EMPORTE SUR L'ASSIGNATION dans la trace : un menage porte
// d'office ET propose est, du point de vue de l'escalade, une proposition en
// cours. Tracer `assigned` masquerait le seul evenement auquel quelqu'un doit
// repondre.
function evenementDe (ligne) {
  if (proposeesDe(ligne).length) return 'offered'
  if (ligne.provider_id) return 'assigned'
  return 'created'
}


// ⚠ UNE LIGNE DE JOURNAL PAR PERSONNE SOLLICITEE : le journal est la memoire
// des refus et des expirations, personne par personne (`chargerRefus`). Un tour
// a deux personnes s'y ecrit en deux lignes.
function lignesDeJournal (ligne, base) {
  const qui = proposeesDe(ligne)
  if (!qui.length) return [{ ...base, to_provider_id: ligne.provider_id || null }]
  return qui.map(id => ({ ...base, to_provider_id: id }))
}

// ⚠ DEUX OPTIONS FACULTATIVES POUR LE GESTE D'ARCHIVAGE (demande de Thierry du
// 3 novembre 2026), et elles ne changent RIEN quand elles sont absentes : le
// cron appelle cette fonction sans argument et se comporte exactement comme
// avant.
//
//   `opts.joursAvant`    — elargit la fenetre de depart. L'archivage la pousse
//                          tres loin pour creer les menages de TOUS les sejours
//                          a venir, y compris au-dela des 180 jours du cron.
//   `opts.borneAuBien`   — { userId, propertyId } : restreint la lecture a UN
//                          bien. Sans elle, elargir la fenetre ferait travailler
//                          la fonction sur tout le parc de tous les comptes, et
//                          un geste d'hote declencherait un balayage general.
//
// ⚠ POURQUOI ON REUTILISE CETTE FONCTION PLUTOT QUE DE RECOPIER SA REGLE : elle
// EST la regle. Un second createur de menages dans `lib/logement/archive.js`
// divergerait au premier changement — et c'est exactement ce que le depot
// appelle un second writer.
//
// ⚠ ELLE FAIT PLUS QUE CREER, ET L'APPELANT DOIT LE SAVOIR : sur le perimetre
// qu'on lui donne, elle annule aussi les menages dont la reservation a disparu,
// ressuscite ceux qui reviennent, et assigne. Borne a un bien, c'est ce qu'on
// veut — « la meme regle que le cron » —, mais ce n'est pas une creation seule.
async function synchroniserMenages (results = null, opts = {}) {
  const maintenant = opts.maintenant || Date.now()
  // Les avis du cycle (ne ou repris dans la fenetre, annule, revenu), envoyes
  // ENSEMBLE apres le journal.
  const avisDuCycle = []

  // ⚠ UNE PROPOSITION OU UNE ATTRIBUTION POSEE PAR CE WRITER DANS LA FENETRE
  // S'ANNONCE (Q52 de Thierry, 29 novembre 2026, recette du lot 3 PWA ; review,
  // constats 1 a 4). `colonnesAssignation` pose une proposition DANS la fenetre
  // sur trois chemins — creation, resurrection, rattrapage — et la pose
  // differee (`poserNouveauxTours`) saute ensuite le menage, puisqu'il est deja
  // propose : rien ne partait, et la proposition expirait comme un refus.
  //   - `proposition` a chaque sollicitee, avec l'echeance ECRITE (celle de la
  //     ligne qu'on vient d'ecrire, pas de la ligne lue avant) ; fenetre J-1 a
  //     J+7, comme la pose differee — et un depart PASSE n'a plus de tour du
  //     tout depuis le 30 novembre 2026 (`deciderParGarde`), donc rien a
  //     annoncer ;
  //   - `nouveau` a une porteuse d'office SEULEMENT s'il n'y a pas de tour : avec
  //     un tour, la sollicitee peut la remplacer, et la pose differee ne
  //     previent pas la porteuse non plus. Et a venir seulement ;
  //   - ⚠ PAS DE `nouveau` QUAND LA RELANCE « VU » DE CE PASSAGE S'EN CHARGE :
  //     depart aujourd'hui ou demain, apres l'heure de relance. Elle tourne juste
  //     apres dans le meme cron, et dit deja « un menage vous a ete attribue » —
  //     deux SMS en une minute sinon. Avant l'heure, l'avis part, comme pour un
  //     « Assigner » de l'hote.
  // Seulement dans la fenetre : c'est la garde d'envoi de masse d'une premiere
  // activation (le writer cree de J-30 a J+180) ou d'une liaison posee apres
  // coup (le rattrapage en assigne des centaines).
  const jourParisAujourdhui = jourDeParis(maintenant)
  const jourParisDemain = (() => {
    const d = new Date(`${jourParisAujourdhui}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + 1)
    return d.toISOString().slice(0, 10)
  })()
  // ⚠ `formatToParts`, PAS `format` : en `fr-FR`, l'heure s'ecrit « 10 h », et
  // `Number('10 h')` vaut NaN — donc jamais « apres 9 h ». Trouve par son test.
  const heureParis = Number((new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(maintenant)).find(p => p.type === 'hour') || {}).value)
  const relanceDuPassage = (depart) =>
    heureParis >= HEURE_DE_RELANCE && String(depart).slice(0, 10) <= jourParisDemain
  function annoncer (m, colonnes, { attribution = true } = {}) {
    if (!dansLaFenetreDeProposition(m.departure_date, maintenant)) return
    const tour = proposeesDe(colonnes).map(String)
    if (tour.length) {
      for (const qui of tour) {
        avisDuCycle.push({ type: 'proposition', m, qui, expireLe: colonnes.offer_expires_at || null,
                           tour, porteuse: colonnes.provider_id || null })
      }
      return
    }
    if (!attribution || !colonnes.provider_id || !aVenir(m.departure_date, maintenant)) return
    if (relanceDuPassage(m.departure_date)) return
    avisDuCycle.push({ type: 'nouveau', m, qui: String(colonnes.provider_id) })
  }
  const bilan = { lus: 0, crees: 0, annules: 0, ressuscites: 0, assignes_apres_coup: 0,
                  non_assignes: 0, alertes: 0, erreurs: 0, tronque: false }

  const avant = Number.isFinite(opts.joursAvant) ? Number(opts.joursAvant) : JOURS_AVANT
  const debut = jour(-JOURS_ARRIERE, maintenant)
  const fin   = jour(avant, maintenant)

  // ⚠ Le filtre de date porte sur le JSON du snapshot : `departure` est une date
  // nue « YYYY-MM-DD », donc la comparaison textuelle est exacte et ordonnee.
  let qSnaps = supabase.from('bookings_snapshot')
    .select('user_id, property_id, booking_id, snapshot')
    .gte('snapshot->>departure', debut)
    .lte('snapshot->>departure', fin)
  // ⚠ LA CLE EST COMPOSITE ICI AUSSI : `provider_property_id` n'a aucune
  // unicite globale, donc borner sur la seule cle provider prendrait les
  // reservations d'un bien homonyme d'un autre compte.
  if (opts.borneAuBien && opts.borneAuBien.userId && opts.borneAuBien.propertyId) {
    qSnaps = qSnaps
      .eq('user_id', String(opts.borneAuBien.userId))
      .eq('property_id', String(opts.borneAuBien.propertyId))
  }
  const { data: snaps, error } = await qSnaps
    // ⚠ ORDRE EXPLICITE. Sans lui, PostgREST rend un sous-ensemble different a
    // chaque cycle quand la limite mord : les menages annules a tort n'etaient
    // meme pas les memes d'un passage a l'autre.
    .order('snapshot->>departure', { ascending: true })
    .limit(LOT_MAX)
  if (error) {
    console.error('[sync-menages-entite] lecture snapshots echec:', error.message)
    results?.errors?.push({ context: 'sync_menages_entite', error: error.message })
    return { ...bilan, interrompu: 'db' }
  }

  // ⚠ LES RESERVATIONS D'UN BIEN ARCHIVE SORTENT ICI, et c'est le chemin qui a
  // produit 3 780 incidents `menage_non_assigne` sur le premier cas reel
  // (mesure du 30 octobre 2026). Cette boucle ne part PAS de `properties` :
  // elle lit `bookings_snapshot` sur une fenetre de dates, donc le bien n'est
  // jamais « choisi » — il arrive par ses reservations, et aucun filtre de
  // selection ne pouvait l'ecarter.
  // ⚠ ET L'ECART SE FAIT AVANT `bilan.lus`, pour que le bilan compte ce qu'on
  // a VRAIMENT traite : un bilan qui compte des lignes ecartees ensuite ferait
  // croire a un travail qui n'a pas eu lieu.
  const brutes = (snaps || []).filter(s => s.snapshot?.departure)
  // ⚠ LA CLE EST COMPOSITE (constat 6 de la revue de 320aa4f8) : deux comptes
  // peuvent porter la MEME cle provider. Filtrer sur la seule cle ecartait les
  // reservations d'un bien VIVANT du compte B parce que le compte A en avait un
  // archive sous le meme numero — et ce fichier grave la regle vingt lignes
  // plus bas : « `provider_property_id` n'a aucune unicite globale ».
  // ⚠ ET UNE LECTURE INCOMPLETE N'ECARTE RIEN (constat 8). Meme raisonnement
  // que la garde `tronque` : un Set tronque ferait passer un bien archive pour
  // vivant, donc on recreerait ses menages. On s'abstient, et on le dit.
  const arch = await clesArchivees(supabase, brutes.map(l => l.user_id))
  // ⚠ ON ECARTE AVEC CE QU'ON SAIT, MEME INCOMPLET (constat 3 de la revue de
  // 26339835). Jeter des cles JUSTES parce qu'il en manque d'autres ferait
  // recreer les menages de tous les biens archives. La garde d'annulation plus
  // bas lit le MEME Set : un bien qui y figure est ecarte ET protege.
  const lignes = arch.cles.size
    ? brutes.filter(l => !arch.cles.has(cleDuBien(l.user_id, l.property_id)))
    : brutes
  if (!arch.complet) {
    bilan.archives_illisibles = true
    console.warn('[sync-menages-entite] liste des biens archives INCOMPLETE : ecart partiel')
    // ⚠ ET CA SORT DANS `results.errors` (constat 6) : le diagnostic d'un cron
    // se lit par `results.errors`, pas par son code HTTP — 24 h de panne totale
    // invisible, le 2 octobre 2026. Un champ de bilan ne remonte nulle part.
    results?.errors?.push({ context: 'sync_menages_entite', error: 'liste des biens archives incomplete' })
  }
  if (lignes.length !== brutes.length) {
    bilan.ecartes_archives = brutes.length - lignes.length
    console.log(`[sync-menages-entite] ${bilan.ecartes_archives} reservation(s) de bien(s) archive(s) ecartee(s)`)
  }
  bilan.lus = lignes.length
  // ⚠ LECTURE TRONQUEE = ON N'ANNULE RIEN.
  // `LOT_MAX` est un plafond GLOBAL, pas par compte. Une plateforme qui depasse
  // ce nombre de departs dans la fenetre voyait `vivants` construit sur un
  // sous-ensemble, et TOUT menage absent de ce sous-ensemble etait annule —
  // alors que sa reservation est vivante, simplement pas lue. Reproduit : 501
  // reservations vivantes, un menage annule par cycle, et jamais ressuscite
  // parce que la boucle sautait les lignes deja connues.
  // Creer reste sur : un menage manquant sera cree, au pire au cycle suivant.
  const tronque = (snaps || []).length >= LOT_MAX
  if (tronque) {
    console.warn(`[sync-menages-entite] lecture TRONQUEE a ${LOT_MAX} : aucune annulation ce cycle`)
    bilan.tronque = true
  }
  if (!lignes.length) return bilan

  // Les menages deja en base sur la meme fenetre.
  const userIds = [...new Set(lignes.map(l => l.user_id))]
  // ⚠ PLAFONNE, comme la lecture des snapshots. PostgREST tronque a 1000 lignes
  // par defaut, SANS erreur : une troncature ici ferait recreer des menages qui
  // existent (l'upsert `ignoreDuplicates` l'absorbe) mais surtout annuler ceux
  // qu'on n'a pas lus — d'ou la meme garde `tronque` que plus haut.
  // ⚠ LA BORNE AU BIEN VAUT AUSSI POUR LES MENAGES EXISTANTS — constat 1 de la
  // revue du 7 novembre 2026, et c'etait le plus grave du lot. La borne ne
  // restreignait que les RESERVATIONS : `vivants` ne portait donc que celles du
  // bien qu'on archive, pendant que les menages lus ici couvraient TOUT le
  // compte. Mesure de la revue : archiver A annulait `mB1` (assigne a la main)
  // et `mB2` (accepte) du bien B, avec le motif faux « Reservation annulee ».
  // Le cron les ressuscitait au passage suivant — mais SANS leur prestataire.
  // ⚠ DEUX BARRIERES : la lecture bornee ici, ET la garde de l'annulation plus
  // bas. On ne peut annuler que ce dont on a lu les reservations.
  const borne = (opts.borneAuBien && opts.borneAuBien.userId && opts.borneAuBien.propertyId)
    ? { userId: String(opts.borneAuBien.userId), propertyId: String(opts.borneAuBien.propertyId) }
    : null
  let qExistants = supabase.from('menages')
    .select('id, user_id, property_id, booking_id, departure_date, status, provider_id, assigned_by, offered_to, proposee_a, offer_expires_at, assignment_reason')
    .in('user_id', userIds)
  if (borne) qExistants = qExistants.eq('property_id', borne.propertyId)
  const { data: existantsLus, error: errEx } = await qExistants
    .gte('departure_date', debut)
    .lte('departure_date', fin)
    .order('departure_date', { ascending: true })
    .limit(LOT_MENAGES)
  if (errEx) {
    console.error('[sync-menages-entite] lecture menages echec:', errEx.message)
    results?.errors?.push({ context: 'sync_menages_entite', error: errEx.message })
    return { ...bilan, interrompu: 'db' }
  }
  if ((existantsLus || []).length >= LOT_MENAGES) {
    console.warn(`[sync-menages-entite] lecture des menages TRONQUEE a ${LOT_MENAGES} : aucune annulation ce cycle`)
    bilan.tronque = true
  }
  // ⚠ LES MENAGES DE L'HOTE SORTENT ICI, ET POUR TOUT CE QUI SUIT (spec
  // menage-sans-reservation §3.5). Aucune reservation ne les porte : sans ce
  // filtre, `aAnnuler` les annulait au premier passage (« Reservation annulee »)
  // et la boucle des menages sans personne pouvait les reattribuer. Un seul
  // filtre a la source couvre l'annulation, la resurrection et la
  // reassignation de cette fonction — et aucune reservation ne pouvant porter
  // leur identifiant, la creation ne peut pas les rencontrer non plus.
  // La troncature, elle, se juge sur ce qui a ete LU : un lot plein reste plein.
  const existants = sansMenagesDeLHote(existantsLus)
  const dejaLa = new Map((existants || []).map(m => [cle(m), m]))

  // Les liaisons de tous les biens du lot, et les disponibilites du lot, en une
  // passe chacune.
  //
  // ⚠ UNE PANNE DE LECTURE DES DISPONIBILITES COUPE LE CYCLE. Retomber sur des
  // maps vides ferait paraitre tout le monde disponible — « aucune regle =
  // disponible » — et les menages partiraient a des gens en conge, sans que rien
  // ne le signale. Une panne coupe, elle n'ouvre pas.
  let liaisonsParBien, dispos
  try {
    liaisonsParBien = await chargerLiaisons(supabase, lignes.map(l => ({
      userId: l.user_id, propertyId: l.property_id
    })))
    dispos = await chargerDisponibilites(supabase, userIds, { du: debut, au: fin })
  } catch (e) {
    console.error('[sync-menages-entite]', e.message)
    results?.errors?.push({ context: 'sync_menages_entite', error: e.message })
    return { ...bilan, interrompu: 'db' }
  }

  const aCreer = []
  const aRessusciter = []
  const aReassigner = []
  const journal = []
  const alertes = []

  // Le provider de chaque bien, indispensable pour lire le statut canonique
  // d'une ligne anterieure a l'unification. Cle composite : `provider_property_id`
  // n'a aucune unicite globale.
  const providerParBien = new Map()
  // Le nom de chaque bien, pour les avis d'annulation (PWA lot 3) : lu dans la
  // MEME requete, aucune lecture de plus.
  const nomParBien = new Map()
  {
    // ⚠ Une troncature ICI est la pire des trois : `providerParBien` incomplet
    // fait passer un bien pour inconnu. Depuis le correctif, un bien inconnu est
    // SAUTE — donc on cree moins, jamais a tort. C'etait l'inverse avant : le
    // provider manquant faisait retomber 'black' sur 'confirmed'.
    const { data: biens, error: errBiens } = await supabase.from('properties')
      .select('user_id, provider_property_id, provider, name')
      .in('user_id', userIds)
      .not('provider_property_id', 'is', null)
      .limit(LOT_BIENS)
    // ⚠ Une panne ici COUPE le cycle : sans le provider, `isActiveStatus`
    // retombe sur 'confirmed' pour un blocage proprietaire — le menage fantome
    // que tout ce garde-fou existe pour empecher.
    if (errBiens) {
      console.error('[sync-menages-entite] lecture des biens echec:', errBiens.message)
      results?.errors?.push({ context: 'sync_menages_entite', error: errBiens.message })
      return { ...bilan, interrompu: 'db' }
    }
    for (const b of (biens || [])) {
      providerParBien.set(`${b.user_id}|${String(b.provider_property_id)}`, b.provider || null)
      nomParBien.set(`${b.user_id}|${String(b.provider_property_id)}`, b.name || null)
    }
  }
  // Ce qui EXISTE encore cote reservations : sert a reperer les menages devenus
  // sans objet (resa annulee, ou date de depart deplacee — la date fait partie
  // de l'identite, donc un deplacement fait naitre un autre menage).
  const vivants = new Set()

  for (const l of lignes) {
    const depart = l.snapshot.departure
    const k = `${l.user_id}|${String(l.property_id)}|${String(l.booking_id)}|${depart}`

    // ⚠ BIEN INCONNU = ON PASSE. `canonicalStatus('black', undefined)` ne trouve
    // aucune table de correspondance et retombe sur 'confirmed' : sans ce garde,
    // un blocage proprietaire redevenait un menage des que le bien n'avait plus
    // de ligne `properties` — cas atteignable, les snapshots n'etant purges par
    // rien quand un hote retire un bien. Les deux LECTEURS ne rencontrent jamais
    // ce cas : ils bornent par `.in('property_id', …)`. Le writer, lui, lit tout.
    const cleBien = `${l.user_id}|${String(l.property_id)}`
    if (!providerParBien.has(cleBien)) continue
    if (!isActiveStatus(l.snapshot, providerParBien.get(cleBien))) continue
    vivants.add(k)

    const existant = dejaLa.get(k)
    if (existant) {
      // ⚠ RESSUSCITER un menage annule a tort. `dejaLa` porte AUSSI les
      // `cancelled` : sans ce chemin, un menage annule par erreur — une lecture
      // tronquee, un statut mal lu — ne revenait JAMAIS, et disparaissait de la
      // PWA de la prestataire pour de bon.
      if (existant.status === 'cancelled') aRessusciter.push(existant)
      continue                                    // sinon : rien a faire, idempotent
    }

    // ⚠ LA DATE DE DEPART EST LE JOUR DE GARDE. Un depart deplace du samedi au
    // mardi fait naitre un AUTRE menage (la date est dans l'identite), donc
    // recalcule par la garde du mardi : la titulaire du week-end n'herite pas
    // d'un menage un jour ou elle ne prend pas.
    const bien = bienDeGarde(l.user_id, l.property_id, liaisonsParBien, dispos)
    const choix = deciderParGarde(bien, depart, { maintenant })

    aCreer.push({
      user_id: l.user_id,
      property_id: String(l.property_id),
      booking_id: String(l.booking_id),
      departure_date: depart,
      ...colonnesAssignation(choix, depart, maintenant)
    })

    if (!choix.providerId) bilan.non_assignes++
    // ⚠ ON N'ALERTE QUE SUR UN MENAGE QUE PERSONNE NE PEUT PRENDRE (§12.6).
    //   - `aucuneLiaison` : le bien n'est pas gere par l'app menage. Ce n'est pas
    //     une panne, et alerter a chaque depart noierait les vraies alertes sous
    //     du bruit permanent (decision du product owner, 3 septembre 2026) ;
    //   - proposition en cours ou differee : quelqu'un est identifie, rien n'est
    //     decouvert ;
    //   - TROU DE GARDE : le bien a des prestataires, et personne ce jour-la.
    //     Un menage existe et personne ne peut le faire : c'est le seul cas.
    //   - SANS JOURS ATTITRES REGLES : des personnes a confirmer sont liees, mais
    //     aucune n'a de jours regles, donc aucune n'est sollicitee (restriction du
    //     4 septembre). Personne ne porte ce menage : le silence porte sur le SMS,
    //     pas sur le fait qu'un logement n'a personne.
    if (choix.trouDeGarde || choix.sansJoursAttitres) {
      alertes.push({ userId: l.user_id, propertyId: String(l.property_id), depart,
                     motif: choix.sansJoursAttitres ? 'jours' : 'garde', creation: true })
    }
  }

  // ⚠ LES MENAGES NON ASSIGNES SONT REEVALUES A CHAQUE CYCLE.
  // Le writer ne reconciliait que l'EXISTENCE : un menage cree avant que l'hote
  // ne lie sa femme de menage restait orphelin pour toujours, sans alerte —
  // `aucuneLiaison` etait vrai a la creation, donc rien n'avait ete signale.
  // C'est le cas de tout nouvel hote qui branche son PMS avant de configurer.
  //
  // ⚠ ON NE TOUCHE QU'AUX MENAGES SANS PERSONNE ET SANS VERROU : jamais un
  // `assigned_by='manual'` (verrou du §3), jamais une offre en cours ou une
  // assignation acceptee — les reassigner reviendrait a defaire une decision.
  for (const m of (existants || [])) {
    // ⚠ `orphaned` = quelqu'un a REFUSE, ou toutes les candidates du jour ont ete
    // sollicitees sans suite. Le reassigner reviendrait a le rendre a la personne
    // qui vient de dire non, qui refuserait encore : une boucle dont personne ne
    // sortirait. Ce statut appelle une decision humaine — l'hote a ete alerte.
    // ⚠ Une PROPOSITION en cours n'est pas un menage sans personne : la
    // reassigner effacerait une sollicitation a laquelle quelqu'un s'apprete
    // peut-etre a repondre.
    if (m.provider_id || proposeesDe(m).length || m.assigned_by === 'manual') continue
    if (m.status === 'cancelled' || m.status === 'orphaned') continue
    if (!vivants.has(cle(m))) continue
    const bien = bienDeGarde(m.user_id, m.property_id, liaisonsParBien, dispos)
    const choix = deciderParGarde(bien, m.departure_date, { maintenant })
    // ⚠ `providerId` SEUL NE SUFFIT PAS. Un bien dont aucune candidate n'est
    // d'office rend `providerId: null` et `offeredTo: <la responsable du jour>` :
    // tester le seul porteur faisait sauter TOUS ces cas, et les menages d'un
    // hote qui ne lie que des personnes « a confirmer » n'etaient plus jamais
    // proposes a personne.
    if (!choix.providerId && !(choix.proposees || []).length) {
      // ⚠ UN MENAGE DEJA EN BASE MERITE LA MEME ALERTE QU'UN MENAGE NEUF.
      // L'alerte n'etait poussee que dans la boucle de CREATION : un menage cree
      // avant que le probleme n'apparaisse — un depart lointain devenu proche, un
      // conge pose depuis, une restriction de jours introduite apres — restait
      // sans personne et sans que rien ne le signale, jusqu'au jour du depart.
      // La spec et le guide promettent le contraire a l'hote.
      // ⚠ SEULEMENT DANS LA FENETRE DE PROPOSITION, ET C'EST UNE GARDE
      // ANTI-REJEU. Ces menages restent `unassigned` par conception : ils
      // repassent donc ici a CHAQUE cycle, toutes les cinq minutes. Or
      // `reportIncident` n'anti-spamme que l'ENVOI — il insere une ligne
      // `automation_incidents` a tous les coups. Sans borne, trois biens
      // concernes produisaient ~860 lignes par jour et deux requetes chacune,
      // dans une fonction plafonnee a 60 s : la sonde `table_growth` existe
      // precisement pour attraper ce genre de boucle d'ecriture.
      // Borner a l'approche du depart ne perd rien : c'est le moment ou l'hote
      // peut encore agir, et c'est aussi la fenetre ou la proposition serait
      // partie.
      if ((choix.trouDeGarde || choix.sansJoursAttitres) &&
          dansLaFenetreDeProposition(m.departure_date, maintenant)) {
        alertes.push({ userId: m.user_id, propertyId: String(m.property_id),
                       depart: m.departure_date,
                       motif: choix.sansJoursAttitres ? 'jours' : 'garde' })
      }
      continue
    }
    aReassigner.push({ menage: m, choix })
  }

  // Les menages REELLEMENT crees : l'hote n'est prevenu que d'un menage qui
  // existe (PWA lot 2c-2, constat de review).
  let crees = []
  if (aCreer.length) {
    // `ignoreDuplicates` : deux cycles concurrents ne doivent pas se marcher
    // dessus, et la contrainte d'identite est la garde finale.
    const { data: inseres, error: errIns } = await supabase.from('menages')
      .upsert(aCreer, { onConflict: 'user_id,property_id,booking_id,departure_date', ignoreDuplicates: true })
      .select('id, user_id, provider_id, offered_to, proposee_a, offer_expires_at, status, property_id, departure_date')
    if (errIns) {
      console.error('[sync-menages-entite] insert echec:', errIns.message)
      results?.errors?.push({ context: 'sync_menages_entite', error: errIns.message })
      bilan.erreurs++
    } else {
      bilan.crees = (inseres || []).length
      crees = inseres || []
      for (const m of (inseres || [])) {
        journal.push(...lignesDeJournal(m, {
          user_id: m.user_id, menage_id: m.id,
          event: evenementDe(m),
          actor: 'cron',
          reason: (m.provider_id || proposeesDe(m).length) ? null : 'Aucun prestataire assigne a la creation.'
        }))
        // ⚠ UN MENAGE QUI NAIT PRES DU DEPART PREVIENT SES PRESTATAIRES (Q52) :
        // seules les lignes REELLEMENT inserees reviennent de l'upsert
        // (`ignoreDuplicates` = ON CONFLICT DO NOTHING ... RETURNING).
        annoncer(m, m)
      }
    }
  }

  // Rattrapage des menages annules a tort : leur reservation est bien la.
  // ⚠ UNE RESURRECTION REND UNE LIGNE COHERENTE, PAS UN STATUT REPEINT.
  // Ecrire `status:'unassigned'` seul laissait `provider_id` et un `accepted_at`
  // perime : la PWA remontrait le menage a la prestataire pendant que son statut
  // disait « personne », l'ecran hote affichait une pastille sur un statut qui la
  // contredit, et la boucle de rattrapage — qui saute toute ligne a
  // `provider_id` renseigne — ne reparait jamais rien. On recalcule l'assignation
  // comme a la creation, avec la garde DU JOUR de ce menage.
  // ⚠ LA PORTEUSE D'UN MENAGE VERROUILLE DOIT ETRE ENCORE ACTIVE (review du
  // correctif du 29 novembre 2026, constat 1). Desactiver une prestataire ne
  // touche aucune ligne `menages` : la rendre porteuse d'un menage revenu le
  // laissait couvert par personne, sans avis (le notificateur l'ecarte) et sans
  // alerte chez l'hote (quelqu'un « porte »). UNE lecture groupee ; si elle
  // echoue, ces lignes restent annulees et reviennent au cycle suivant — un
  // menage ressuscite chez une inconnue ne se corrige pas tout seul.
  const porteusesVerrou = [...new Set(aRessusciter
    .filter(m => m.assigned_by === 'manual' && m.provider_id).map(m => String(m.provider_id)))]
  const porteusesActives = new Set()
  let porteusesIllisibles = false
  if (porteusesVerrou.length) {
    const { data: profs, error: errProfs } = await supabase.from('profiles')
      .select('id, account_user_id, active, access_mode').in('id', porteusesVerrou)
    if (errProfs) {
      porteusesIllisibles = true
      console.error('[sync-menages-entite] lecture des porteuses echec:', errProfs.message)
      results?.errors?.push({ context: 'sync_menages_entite_porteuses', error: errProfs.message })
    } else {
      for (const p of profs || []) {
        if (p.active !== false && p.access_mode === 'lien') porteusesActives.add(`${p.account_user_id}|${p.id}`)
      }
    }
  }
  for (const m of aRessusciter) {
    // ⚠ UN VERROU MANUEL SURVIT A L'ANNULATION. Recalculer l'assignation d'un
    // menage verrouille — refuse par une prestataire, laisse sans personne ou
    // CONFIE A LA MAIN par l'hote — reviendrait a defaire sa decision par la
    // bande : il suffisait que la date de depart bouge puis revienne. On le
    // ressuscite tel qu'il etait, et toujours verrouille.
    // ⚠ « TEL QU'IL ETAIT » GARDE SA PORTEUSE (recette du lot 3 PWA, 29 novembre
    // 2026). Cette branche vidait `provider_id` : elle ne pensait qu'au refus et
    // a « Personne ». Or « Assigner » pose AUSSI le verrou : un menage confie a la
    // main revenait sans personne, et sa porteuse — prevenue de l'annulation —
    // n'apprenait jamais son retour, contre Q47. `provider_id` survit a
    // l'annulation (docs/kb/menage.md) : c'est la decision a rendre. Une ligne
    // sans porteuse reste sans porteuse ; `accepted_at` d'une porteuse n'est pas
    // reecrit.
    const verrouille = m.assigned_by === 'manual'
    if (verrouille && m.provider_id && porteusesIllisibles) continue
    let colonnes
    let choixReserve = null
    if (verrouille) {
      const desactivee = !!m.provider_id && !porteusesActives.has(`${m.user_id}|${m.provider_id}`)
      const porteuse = m.provider_id && !desactivee ? m.provider_id : null
      colonnes = { provider_id: porteuse, ...SANS_OFFRE, status: porteuse ? 'accepted' : 'orphaned',
                   assigned_by: 'manual', assignment_mode: 'garde',
                   assignment_reason: desactivee ? 'Porteuse desactivee depuis l\'annulation.'
                     : (m.assignment_reason || 'Decision humaine, conservee.'),
                   ...(porteuse ? {} : { accepted_at: null }) }
    } else {
      const bien = bienDeGarde(m.user_id, m.property_id, liaisonsParBien, dispos)
      colonnes = colonnesAssignation(
        deciderParGarde(bien, m.departure_date, { maintenant }), m.departure_date, maintenant)
      // Avant la fenetre : le tour du dessus que la pose differee posera.
      choixReserve = tourQuePoseraitLeMoteur(bien, m.departure_date, { maintenant })
    }
    // ⚠ LE « VU » EST EFFACE (Q47 de Thierry, 19 novembre 2026). Elle a recu
    // « annule » : sa validation d'avant ne vaut plus pour ce menage revenu.
    // Garde, il laissait l'hote lire « Vu » et faisait taire les relances,
    // alors que la personne venait d'apprendre que le menage n'existait plus.
    const { error: errRes } = await supabase.from('menages')
      .update({ ...colonnes, vu_le: null, vu_par: null, updated_at: new Date(maintenant).toISOString() })
      .eq('id', m.id)
    if (errRes) { console.error('[sync-menages-entite] resurrection echec:', errRes.message); bilan.erreurs++; continue }
    bilan.ressuscites++
    // ⚠ ET LA PORTEUSE EST PREVENUE (Q47), pour un menage a venir : « de
    // nouveau prevu » si elle en etait (elle a recu « annule »), « nouveau
    // menage » si la garde le donne a quelqu'un d'autre.
    // ⚠ SAUF SI LE MENAGE LUI EST CACHE (decisions de Thierry du 17 decembre
    // 2026, docs/specs/spec-menages-rang-et-vu.md §3) : celles classees au-dessus
    // d'elle peuvent encore le prendre, elle ne le voit pas dans son app, et
    // l'avis lui annoncerait un menage introuvable. Elle sera prevenue a la fin
    // du tour du dessus, s'il reste a elle.
    const cacheALaPorteuseIci = !!colonnes.provider_id && cacheALaPorteuse(
      { ...m, ...colonnes },
      { liaisons: liaisonsParBien.get(`${m.user_id}|${String(m.property_id)}`) || [],
        choix: choixReserve, maintenant })
    if (colonnes.provider_id && aVenir(m.departure_date, maintenant) && !cacheALaPorteuseIci) {
      const qui = String(colonnes.provider_id)
      avisDuCycle.push({ type: participants(m).includes(qui) ? 'retour' : 'nouveau', m, qui })
    }
    // ⚠ ET LE TOUR REPOSE PAR LA RESURRECTION S'ANNONCE AUSSI (Q52, review
    // constat 3) : sans quoi la sollicitee, qui a recu « annule », croit le
    // menage disparu pendant qu'une proposition court a son nom. L'attribution,
    // elle, vient d'etre annoncee juste au-dessus (Q47).
    annoncer(m, colonnes, { attribution: false })
    journal.push(...lignesDeJournal(colonnes, { user_id: m.user_id, menage_id: m.id, event: 'created', actor: 'cron',
                   reason: 'Menage reactive : la reservation existe toujours.' }))
  }

  // Assignation rattrapee des menages restes sans personne.
  //
  // ⚠ GROUPEE PAR DESTINATION **ET PAR ECHEANCE**. Un UPDATE par ligne, en
  // sequentiel, dans une fonction plafonnee a 60 s : le cas nominal — un hote qui
  // lie sa femme de menage apres avoir branche son PMS — en trouve des centaines
  // d'un coup, et c'est le dispatch, le poste le plus lourd du cycle, qui vient
  // juste apres.
  // ⚠ L'ECHEANCE FAIT PARTIE DE LA CLE. Elle etait calculee sur le PREMIER
  // menage du groupe et appliquee a tous : deux departs de dates differentes
  // partageaient la meme, et une proposition pouvait expirer APRES le depart
  // qu'elle concerne. Comme l'echeance vaut « maintenant + 48 h » pour tout
  // depart eloigne, le groupement reste large dans le cas nominal.
  const parDestination = new Map()
  for (const { menage, choix } of aReassigner) {
    const colonnes = colonnesAssignation(choix, menage.departure_date, maintenant)
    const k = `${colonnes.provider_id}|${JSON.stringify(colonnes.proposee_a)}|${colonnes.status}|${colonnes.offer_expires_at}`
    if (!parDestination.has(k)) parDestination.set(k, { colonnes, menages: [] })
    parDestination.get(k).menages.push(menage)
  }
  for (const { colonnes, menages } of parDestination.values()) {
    const { error: errAff } = await supabase.from('menages')
      .update({ ...colonnes, updated_at: new Date(maintenant).toISOString() })
      .in('id', menages.map(m => m.id))
    if (errAff) { console.error('[sync-menages-entite] assignation differee echec:', errAff.message); bilan.erreurs++; continue }
    bilan.assignes_apres_coup += menages.length
    for (const menage of menages) {
      journal.push(...lignesDeJournal(colonnes, { user_id: menage.user_id, menage_id: menage.id,
                     event: evenementDe(colonnes),
                     actor: 'cron',
                     reason: 'Prestataire de garde trouvee apres la creation du menage.' }))
      // Q52, review constat 3 : le cas nominal est la liaison posee APRES le
      // branchement du PMS — le seul chemin qui propose ces menages.
      annoncer(menage, colonnes)
    }
  }

  // Les menages devenus sans objet. On ne les SUPPRIME pas : une prestataire a
  // pu s'organiser autour, et l'historique de qualite s'appuie dessus.
  // ⚠ AUCUNE ANNULATION SUR UNE LECTURE TRONQUEE (voir plus haut).
  // ⚠ ON N'ANNULE PAS CE QU'ON N'A PAS PU JUGER.
  // Sauter un bien inconnu de `properties` (correctif ci-dessus) le retire aussi
  // de `vivants` : ses menages paraissaient alors disparus, et etaient annules
  // en masse. Un bien qu'on ne sait pas lire n'est pas un bien dont les sejours
  // ont disparu — c'est un bien sur lequel on ne se prononce pas.
  // Defaut trouve en ecrivant la contre-epreuve du correctif precedent, pas par
  // la review.
  // ⚠ UN BIEN ARCHIVE N'EST PAS UN BIEN DONT LES SEJOURS ONT DISPARU (constat 7
  // de la revue de 320aa4f8). Ecarter ses reservations les retire de `vivants` :
  // sans cette garde, TOUS ses menages de la fenetre etaient annules — y compris
  // ceux qu'une prestataire avait acceptes et ceux assignes a la main —, avec au
  // journal un motif FAUX : « Reservation annulee ou date de depart deplacee ».
  // La reservation est vivante ; le bien est RANGE. C'est exactement le
  // raisonnement que les quatre lignes ci-dessus appliquent a un bien inconnu.
  const aAnnuler = tronque ? [] : (existants || []).filter(m =>
    m.status !== 'cancelled' &&
    // ⚠ BORNE AU BIEN : seconde barriere du constat 1 (voir la lecture).
    (!borne || (String(m.user_id) === borne.userId && String(m.property_id) === borne.propertyId)) &&
    providerParBien.has(`${m.user_id}|${String(m.property_id)}`) &&
    !(arch.complet && arch.cles.has(cleDuBien(m.user_id, m.property_id))) &&
    !vivants.has(cle(m)))
  if (aAnnuler.length) {
    const { error: errAnn } = await supabase.from('menages')
      .update({ status: 'cancelled', updated_at: new Date(maintenant).toISOString() })
      .in('id', aAnnuler.map(m => m.id))
    if (errAnn) {
      console.error('[sync-menages-entite] annulation echec:', errAnn.message)
      bilan.erreurs++
    } else {
      bilan.annules = aAnnuler.length
      for (const m of aAnnuler) {
        journal.push({
          user_id: m.user_id, menage_id: m.id, event: 'cancelled',
          from_provider_id: m.provider_id, actor: 'cron',
          reason: 'Reservation annulee ou date de depart deplacee.'
        })
      }
    }
  }

  await journaliser(journal)

  // ⚠ PREVENIR CELLES QUI PERDENT UN MENAGE ANNULE (PWA lot 3, Q40 et Q44) :
  // sa porteuse, et chaque prestataire a qui il etait propose. APRES l'ecriture
  // et le journal, et best-effort : un envoi en echec ne defait pas l'annulation.
  // ⚠ SEULEMENT UN MENAGE A VENIR (depart aujourd'hui ou plus tard, a Paris) :
  // un menage passe, annule par une correction de l'historique, ne reveille
  // personne.
  // ⚠ SAUF LA PORTEUSE A QUI LE MENAGE ETAIT CACHE (review 1 du lot
  // menages-rang-et-vu, constat 2 ; docs/specs/spec-menages-rang-et-vu.md) :
  // celles classees au-dessus d'elle pouvaient encore le prendre, elle ne l'a
  // jamais vu dans son app — « annule » lui parlerait d'un menage inconnu. Le
  // cas le plus frequent : une annulation, ou un changement de dates. Juge sur
  // l'etat D'AVANT l'annulation (les lignes lues). Une panne ne cache rien :
  // l'avis part comme avant ce lot.
  if (aAnnuler.length && bilan.annules) {
    const aVenirAnnules = aAnnuler.filter(m => aVenir(m.departure_date, maintenant))
    const cachesAvant = aVenirAnnules.length
      ? await cachesEnBase(supabase, aVenirAnnules, { maintenant }) : new Set()
    for (const m of aVenirAnnules) {
      for (const qui of perdants(m, null)) {
        if (cachesAvant.has(m) && String(qui) === String(m.provider_id)) continue
        avisDuCycle.push({ type: 'annulation', m, qui })
      }
    }
  }

  // ⚠ LES AVIS DU CYCLE — nes pres du depart (Q52), annules et revenus — PARTENT
  // ENSEMBLE, SOUS UN PLAFOND
  // DE NOMBRE ET UNE LIMITE DE DUREE (garde d'envoi de masse, REVIEW.md regle 2 ;
  // review de l'etape 4, constats 2 et 3). Ce qui les declenche en nombre : la
  // perte PARTIELLE des reservations d'un bien (une lecture provider incomplete),
  // qui annule d'un coup des menages vivants. Les plus proches d'abord.
  // ⚠ CE QUI N'EST PAS ENVOYE EST PERDU (au cycle suivant, le menage est deja
  // annule ou revenu) : le compte remonte dans `results.errors`, la ou se lit le
  // diagnostic du cron — pas seulement dans un champ de bilan.
  if (avisDuCycle.length) {
    // Les plus proches d'abord ; a date egale, l'annulation (quelqu'un se
    // deplacerait pour rien), puis la demande, puis le retour, puis l'attribution
    // (review de Q52, constat 5). Le tri est stable.
    const RANG_AVIS = { annulation: 0, proposition: 1, retour: 2, nouveau: 3 }
    avisDuCycle.sort((x, y) => String(x.m.departure_date).localeCompare(String(y.m.departure_date)) ||
                               (RANG_AVIS[x.type] ?? 9) - (RANG_AVIS[y.type] ?? 9))
    const base = adressePublique()
    const budget = Number.isFinite(opts.budgetAvisMs) ? opts.budgetAvisMs : BUDGET_AVIS_MS
    const fin = Date.now() + budget
    // `proposition` (Q52) : l'echeance est dans le texte, comme pour la pose
    // differee — celle que ce cycle vient d'ecrire.
    const ENVOI = { annulation: notifierAnnulation, retour: notifierRetour, nouveau: notifierAssignation,
                    proposition: notifierProposition }
    bilan.avis_prevenues = 0
    let tentes = 0
    for (const { type, m, qui, expireLe } of avisDuCycle) {
      if (tentes >= MAX_NOTIFS_PAR_CYCLE || Date.now() >= fin) break
      tentes++
      try {
        const notif = await ENVOI[type]({
          userId: m.user_id, providerId: qui,
          propertyName: nomParBien.get(`${m.user_id}|${String(m.property_id)}`) || null,
          propertyId: String(m.property_id),
          departureDate: m.departure_date,
          expireLe: expireLe || null,
          lien: `${base}/apps/menages/public`
        })
        if (aEtePrevenue(notif)) bilan.avis_prevenues++
      } catch (e) { console.error(`[sync-menages-entite] avis ${type} echec:`, e.message) }
    }
    const coupes = avisDuCycle.slice(tentes)
    bilan.avis_non_envoyes = coupes.length
    if (coupes.length) {
      const parType = {}
      for (const e of coupes) parType[e.type] = (parType[e.type] || 0) + 1
      const detail = Object.entries(parType).map(([t, n]) => `${n} ${t}`).join(', ')
      const msg = `${coupes.length} avis non envoyes (${detail}) : plafond de ${MAX_NOTIFS_PAR_CYCLE} ou ${budget / 1000} s par cycle atteint`
      console.error(`[sync-menages-entite] ${msg}`)
      results?.errors?.push({ context: 'sync_menages_entite_avis', error: msg })
    }

    // ⚠ UNE PROPOSITION QUE PERSONNE N'A ANNONCEE EST RETIREE (review de Q52,
    // constat 2). Laissee en place, elle expirait 48 h plus tard comme un REFUS :
    // la personne etait exclue de ce menage (`chargerRefus` compte `expired`),
    // et l'hote recevait l'alerte « sans personne ». Retiree, la pose differee
    // (`poserNouveauxTours`, quelques secondes plus tard dans le meme cron, ou
    // au passage suivant) la repose AVEC son avis et une echeance neuve.
    // Seulement si AUCUNE personne du tour n'a ete prevenue : un tour en partie
    // annonce reste, celle qui l'a recu peut y repondre. Ecriture CONDITIONNELLE
    // sur le tour exact : une reponse arrivee entre-temps n'est pas effacee.
    const tenteParMenage = new Map()
    avisDuCycle.forEach((e, i) => {
      if (e.type !== 'proposition') return
      const k = String(e.m.id)
      const avant = tenteParMenage.get(k)
      tenteParMenage.set(k, { e, tente: (avant ? avant.tente : false) || i < tentes })
    })
    for (const [id, { e, tente }] of tenteParMenage) {
      if (tente || !e.m.id) continue
      const { data: retires, error: errRet } = await supabase.from('menages')
        .update({ ...SANS_OFFRE, status: e.porteuse ? 'accepted' : 'unassigned',
                  updated_at: new Date(maintenant).toISOString() })
        .eq('id', id).neq('status', 'cancelled')
        .contains('proposee_a', e.tour).containedBy('proposee_a', e.tour)
        .select('id')
      if (errRet) {
        console.error('[sync-menages-entite] retrait de proposition non annoncee echec:', errRet.message)
        bilan.erreurs++
      } else if ((retires || []).length) {
        bilan.propositions_retirees = (bilan.propositions_retirees || 0) + 1
      }
    }
  }

  // ⚠ Une alerte PAR BIEN, pas par menage : trois departs sans personne de garde
  // sur le meme bien sont un seul probleme. `reportIncident` porte deja son
  // propre anti-spam horaire par (type, bien).
  const biensAlertes = new Set()
  for (const a of alertes) {
    const k = `${a.userId}|${a.propertyId}`
    if (biensAlertes.has(k)) continue
    biensAlertes.add(k)
    try {
      await reportIncident('menage_non_assigne', {
        userId: a.userId, propertyId: a.propertyId,
        detail: { message: a.motif === 'jours'
          ? `Menage du ${a.depart} : personne n'est assignee d'office sur ce bien, et aucune des prestataires liees n'a de jours attitres regles — aucune n'a donc ete sollicitee.`
          : `Menage du ${a.depart} : personne n'est de garde ce jour-la sur ce bien (ni attitree, ni disponible).` }
      })
      bilan.alertes++
    } catch (e) {
      console.error('[sync-menages-entite] alerte echec:', e.message)
    }
  }

  // PWA lot 2c-2 (docs/kb/pwa.md §11.3) : l'HOTE et les membres qui ont le
  // domaine `menages` sur ce bien, chacun selon ses reglages — une fois par
  // (bien, jour) (la memoire est dans le module), pas a chaque cycle. Par
  // MENAGE et non par bien : deux departs sans personne sont deux logements a
  // confier. Ne leve jamais.
  // ⚠ SEULEMENT DANS LA FENETRE DE PROPOSITION (constat de review) : la boucle
  // de CREATION alerte de J-30 a J+180. Prevenir des six mois a l'avance usait
  // la memoire « une fois » bien avant le moment ou l'hote peut agir, et une
  // reimportation de reservations aurait fait pleuvoir des h, menages passes
  // compris. La boucle des menages en base reprend celui-ci quand il entre dans
  // la fenetre. Et SEULEMENT pour un menage qui existe : une creation refusee
  // ne previent personne.
  const creesCles = new Set(crees.map(m => `${m.user_id}|${String(m.property_id)}|${String(m.departure_date).slice(0, 10)}`))
  await require('../notifications/evenements-menages').notifierMenagesSansPersonne({
    db: supabase,
    liste: alertes
      .filter(a => dansLaFenetreDeProposition(a.depart, maintenant))
      .filter(a => !a.creation || creesCles.has(`${a.userId}|${a.propertyId}|${String(a.depart).slice(0, 10)}`))
      .map(a => ({ compte: a.userId, propertyId: a.propertyId, jour: a.depart, motif: a.motif }))
  })

  console.log(`[sync-menages-entite] lus=${bilan.lus} crees=${bilan.crees} annules=${bilan.annules} ressuscites=${bilan.ressuscites} rattrapes=${bilan.assignes_apres_coup} non_assignes=${bilan.non_assignes} alertes=${bilan.alertes}${bilan.tronque ? ' TRONQUE' : ''}`)
  return bilan
}

// ─── Expiration des propositions ────────────────────────────────────────────
//
// ⚠ UNE PROPOSITION QUI EXPIRE NE CHANGE RIEN AU PORTEUR. Elle s'efface, et le
// menage reste chez la porteuse comme si de rien n'etait — elle l'a toujours eu.
// C'est tout l'interet du modele parallele : rien n'est decouvert, et il n'y a
// donc rien a alerter en urgence.
//
// ⚠ L'ESCALADE VIENT APRES, PAS ICI. `poserPropositionsDues` tourne dans le meme
// cycle et sollicite la candidate suivante — l'expiration se contente de liberer
// la place, et le journal (`expired`) est ce qui empeche de reproposer a la
// personne qui n'a pas repondu.
//
// Le seul cas qui merite une alerte forte est celui d'un menage que PERSONNE ne
// porte : un bien sans porteuse dont la proposition expire. La, il devient
// `orphaned` et appelle une decision humaine.
async function expirerPropositions (results = null, opts = {}) {
  const maintenant = opts.maintenant || Date.now()
  const bilan = { expirees: 0, orphelins: 0, erreurs: 0 }
  // Avant tout : les propositions posees par l'ANCIEN code entrent dans la liste.
  bilan.rattrapees = await rattraperBascule(maintenant)

  const { data: expireesLues, error } = await supabase.from('menages')
    .select('id, user_id, property_id, booking_id, departure_date, provider_id, offered_to, proposee_a, assigned_by, assignment_mode')
    .not('proposee_a', 'is', null)
    .lt('offer_expires_at', new Date(maintenant).toISOString())
    // ⚠ L'annulation n'efface pas la proposition : sans ce filtre, un menage
    // ANNULE dont l'offre expire repassait en `orphaned`, reapparaissait au
    // planning avec la pastille « refusé », et declenchait une alerte pour une
    // reservation qui n'existe plus.
    .neq('status', 'cancelled')
    .limit(200)
  if (error) {
    console.error('[expirer-offres] lecture echec:', error.message)
    results?.errors?.push({ context: 'expirer_offres', error: error.message })
    return { ...bilan, interrompu: 'db' }
  }
  // ⚠ JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.5). Il ne
  // porte pas de proposition — aucun geste n'en pose — mais c'est un effet de
  // bord, pas une garde : le jour ou un geste en poserait une, son expiration
  // le passerait `orphaned` et le rendrait au moteur.
  const expirees = sansMenagesDeLHote(expireesLues)
  if (!expirees.length) return bilan

  // Deux sorts differents, selon qu'il reste ou non quelqu'un pour le faire.
  const portes = expirees.filter(m => m.provider_id)
  const sansPersonne = expirees.filter(m => !m.provider_id)

  if (portes.length) {
    const { error: e1 } = await supabase.from('menages')
      .update({ ...SANS_OFFRE, updated_at: new Date(maintenant).toISOString() })
      .in('id', portes.map(m => m.id))
    if (e1) { console.error('[expirer-offres] maj echec:', e1.message); bilan.erreurs++ }
    else bilan.expirees += portes.length
  }

  if (sansPersonne.length) {
    // ⚠ PAS DE VERROU `manual` ICI. Une expiration n'est pas une decision
    // humaine : `poserPropositionsDues` doit pouvoir solliciter la candidate
    // suivante au meme cycle. C'est le REFUS qui verrouille, pas le silence.
    const { error: e2 } = await supabase.from('menages')
      .update({ ...SANS_OFFRE, status: 'orphaned',
                assignment_reason: 'Proposition expiree, et personne ne porte ce menage.',
                updated_at: new Date(maintenant).toISOString() })
      .in('id', sansPersonne.map(m => m.id))
    if (e2) { console.error('[expirer-offres] maj orphelins echec:', e2.message); bilan.erreurs++ }
    else { bilan.expirees += sansPersonne.length; bilan.orphelins += sansPersonne.length }
  }

  // ⚠ On ne journalise QUE ce qui a reellement ete ecrit : une ligne `expired`
  // posee malgre une panne affirmerait que la proposition est levee alors
  // qu'elle est toujours la.
  const ecrits = new Set()
  if (bilan.expirees) {
    for (const m of expirees) if (!bilan.erreurs) ecrits.add(m.id)
  }
  // ⚠ UNE LIGNE `expired` PAR PERSONNE DU TOUR : c'est la memoire qui empeche de
  // resolliciter celles qui n'ont pas repondu (`chargerRefus`). Une seule ligne
  // pour un tour de deux laisserait la seconde redevenir candidate.
  const journal = expirees.filter(m => ecrits.has(m.id)).flatMap(m => proposeesDe(m).map(qui => ({
    user_id: m.user_id, menage_id: m.id, event: 'expired',
    from_provider_id: qui, actor: 'cron',
    reason: m.provider_id
      ? 'Proposition expiree : le menage reste chez son porteur.'
      : 'Proposition expiree, et personne ne porte ce menage.'
  })))
  await journaliser(journal)

  // ⚠ LA PORTEUSE EN RESERVE APPREND QUE LE MENAGE EST A ELLE (decisions de
  // Thierry du 17 decembre 2026, R2 ; docs/specs/spec-menages-rang-et-vu.md §3).
  // Le menage lui etait cache tant que celles classees au-dessus d'elle
  // pouvaient le prendre ; leur tour vient d'expirer. S'il ne reste plus de
  // rang au-dessus d'elle a solliciter, elle le decouvre maintenant — sinon le
  // tour suivant, pose au meme cycle, le lui cache encore.
  bilan.porteuses_prevenues = await annoncerFinDuTourDuDessus(
    portes.filter(m => ecrits.has(m.id)), maintenant)

  // ⚠ L'HOTE N'EST ALERTE QUE S'IL NE RESTE PERSONNE (decision 3 de Thierry,
  // spec proposition-par-rang). Un tour expire n'est plus la fin : s'il reste un
  // rang a solliciter, `poserPropositionsDues` le fait au meme cycle, et l'alerte
  // serait du bruit. Le meme moteur que l'escalade tranche, avec la memoire des
  // refus A JOUR (le journal vient d'etre ecrit).
  const restants = await quiResteASolliciter(sansPersonne.filter(m => ecrits.has(m.id)), maintenant)

  // ⚠ Alerte SEULEMENT pour ce que plus personne ne porte. Alerter sur une
  // proposition expiree dont la porteuse garde la charge serait du bruit : rien
  // n'est decouvert, et l'hote finirait par ne plus lire ces messages.
  const biens = new Set()
  for (const m of sansPersonne) {
    if (!ecrits.has(m.id) || restants.has(String(m.id))) continue
    const k = `${m.user_id}|${String(m.property_id)}`
    if (biens.has(k)) continue
    biens.add(k)
    try {
      await reportIncident('menage_non_assigne', {
        userId: m.user_id, propertyId: String(m.property_id),
        detail: { message: `Menage du ${m.departure_date} : proposition expiree et personne ne le porte.` }
      })
    } catch (e) { console.error('[expirer-offres] alerte echec:', e.message) }
  }
  // PWA lot 2c-2 : l'hote et son equipe (§11.3). ⚠ SANS LA MEMOIRE « une
  // fois » (constat de review) : une expiration n'arrive qu'une fois
  // (`proposee_a` est vide apres), et c'est un NOUVEL episode — l'h d'un
  // episode precedent (jours non regles, depuis regles) ne doit pas le faire taire.
  const { notifierMenageSansPersonne } = require('../notifications/evenements-menages')
  for (const m of sansPersonne) {
    if (!ecrits.has(m.id) || restants.has(String(m.id))) continue
    await notifierMenageSansPersonne({ compte: m.user_id, propertyId: String(m.property_id), jour: m.departure_date, uneFois: false, db: supabase })
  }

  console.log(`[expirer-offres] expirees=${bilan.expirees} orphelins=${bilan.orphelins}`)
  return bilan
}

// ─── La bascule `offered_to` -> `proposee_a` (spec proposition-par-rang) ──────
//
// ⚠ ENTRE LA MIGRATION ET LE DEPLOIEMENT, L'ANCIEN CODE ECRIT ENCORE `offered_to`.
// Une proposition posee dans cet intervalle n'existerait pas pour le nouveau code
// (il ne lit que `proposee_a`) : elle n'expirerait jamais, et la personne ne la
// verrait plus. On la reprend ici, a chaque cycle, AVANT l'expiration : elle
// entre dans la liste avec son echeance intacte. La migration fait la meme
// reprise une fois ; ceci couvre les minutes d'apres. Conditionnel : une ligne
// deja convertie, ou modifiee entre-temps, n'est pas touchee. A retirer avec la
// colonne `offered_to` (lot ulterieur).
async function rattraperBascule (maintenant) {
  const { data, error } = await supabase.from('menages')
    .select('id, booking_id, offered_to')
    .not('offered_to', 'is', null)
    .is('proposee_a', null)
    .neq('status', 'cancelled')
    .limit(200)
  if (error) { console.error('[bascule-propositions] lecture echec:', error.message); return 0 }
  let n = 0
  // ⚠ JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.5) : reprendre
  // une proposition dans `proposee_a`, c'est la remettre au moteur.
  for (const m of sansMenagesDeLHote(data)) {
    const { data: ok, error: e } = await supabase.from('menages')
      .update({ proposee_a: [String(m.offered_to)], offered_to: null, updated_at: new Date(maintenant).toISOString() })
      .eq('id', m.id).eq('offered_to', m.offered_to).is('proposee_a', null).select('id')
    if (e) { console.error('[bascule-propositions] reprise echec:', e.message); continue }
    if (ok && ok.length) n++
  }
  if (n) console.log(`[bascule-propositions] ${n} proposition(s) d'avant la bascule reprise(s) dans proposee_a`)
  return n
}

// LA FIN DU TOUR DU DESSUS PAR ECHEANCE (spec menages-rang-et-vu §3, R2).
// `portes` : les menages a porteuse dont la proposition vient d'expirer (lignes
// lues AVANT l'effacement : `proposee_a` y est encore). Pour chacun dont le
// tour visait uniquement des personnes classees au-dessus de sa porteuse, le
// moteur dit, avec la memoire des refus A JOUR, si un autre rang au-dessus
// d'elle sera sollicite au meme cycle ; sinon, elle est prevenue maintenant.
// Rend le nombre d'avis partis. Ne leve jamais : un avis manque, la relance
// « Vu » de J-1 le rattrape.
async function annoncerFinDuTourDuDessus (portes, maintenant) {
  const liste = (portes || []).filter(m => m && m.provider_id && aVenir(m.departure_date, maintenant))
  if (!liste.length) return 0
  let n = 0
  try {
    const liaisonsParBien = await chargerLiaisons(supabase, liste.map(m => ({
      userId: m.user_id, propertyId: m.property_id })))
    const liaisonsDe = (m) => liaisonsParBien.get(`${m.user_id}|${String(m.property_id)}`) || []
    // Cache AVANT l'echeance : un tour au-dessus d'elle, et un depart a plus de
    // 48 h (a moins, elle le voyait deja). `cacheALaPorteuse` ne peut pas le
    // dire ici : le tour est echu, il ne cache plus.
    const caches = liste.filter(m => !departImminent(m.departure_date, maintenant) &&
      tourAuDessus(proposeesDe(m), m.provider_id, liaisonsDe(m)))
    if (!caches.length) return 0
    const dates = caches.map(m => String(m.departure_date).slice(0, 10)).sort()
    const dispos = await chargerDisponibilites(supabase, [...new Set(caches.map(m => m.user_id))],
      { du: dates[0], au: dates[dates.length - 1] })
    const refus = await chargerRefus(supabase, caches.map(m => m.id))
    const nomParBien = new Map()
    {
      const { data: biens, error: errB } = await supabase.from('properties')
        .select('user_id, provider_property_id, name')
        .in('user_id', [...new Set(caches.map(m => m.user_id))])
        .not('provider_property_id', 'is', null).limit(LOT_BIENS)
      if (errB) console.error('[expirer-offres] noms des biens illisibles:', errB.message)
      for (const b of (biens || [])) nomParBien.set(`${b.user_id}|${String(b.provider_property_id)}`, b.name)
    }
    const base = adressePublique()
    for (const m of caches) {
      const choix = deciderParGarde(bienDeGarde(m.user_id, m.property_id, liaisonsParBien, dispos),
        m.departure_date, { exclus: refus.get(String(m.id)) || null, maintenant })
      // Un rang au-dessus d'elle reste a solliciter : le tour suivant, pose au
      // meme cycle, le lui cache encore.
      // ⚠ SEULEMENT SI LA POSE DIFFEREE LE POSERA (review 1, constat 3) :
      // `poserNouveauxTours` ne touche qu'aux menages `auto` en mode `garde`.
      // Un menage confie a la main revenait visible sans un mot.
      const suivra = m.assigned_by === 'auto' && (m.assignment_mode == null || m.assignment_mode === 'garde') &&
        tourAuDessus(choix.proposees || [], m.provider_id, liaisonsDe(m))
      if (suivra) continue
      const r = await annoncerALaPorteuse(supabase, {
        userId: m.user_id, propertyId: m.property_id, bookingId: m.booking_id,
        departureDate: m.departure_date, providerId: m.provider_id,
        propertyName: nomParBien.get(`${m.user_id}|${String(m.property_id)}`) || null,
        lien: `${base}/apps/menages/public`, maintenant
      })
      if (r.envoye) n++
    }
  } catch (e) {
    console.error('[expirer-offres] avis aux porteuses en reserve echec:', e.message)
  }
  return n
}

// Les menages (parmi ceux donnes) pour lesquels il reste quelqu'un a solliciter
// — un rang suivant, ou une proposition simplement differee. En cas de panne de
// lecture, on considere qu'il reste quelqu'un : l'alerte attendra plutot que de
// partir a tort, et `poserPropositionsDues` dira la verite au cycle suivant.
async function quiResteASolliciter (menages, maintenant) {
  const reste = new Set()
  if (!menages.length) return reste
  try {
    const liaisonsParBien = await chargerLiaisons(supabase, menages.map(m => ({
      userId: m.user_id, propertyId: m.property_id })))
    const dates = menages.map(m => m.departure_date).sort()
    const dispos = await chargerDisponibilites(supabase, [...new Set(menages.map(m => m.user_id))],
      { du: dates[0], au: dates[dates.length - 1] })
    const refus = await chargerRefus(supabase, menages.map(m => m.id))
    for (const m of menages) {
      const bien = bienDeGarde(m.user_id, m.property_id, liaisonsParBien, dispos)
      const choix = deciderParGarde(bien, m.departure_date, { exclus: refus.get(String(m.id)) || null, maintenant })
      // ⚠ Une porteuse d'office designee par la garde FERME la reprise
      // (constat de review) : `poserPropositionsDues` saute ce cas, et le writer
      // ne reprend pas un `orphaned`. Le compter comme « il reste quelqu'un »
      // laissait le menage sans personne ET sans alerte.
      if (!choix.providerId && ((choix.proposees || []).length || choix.differee)) reste.add(String(m.id))
    }
  } catch (e) {
    console.error('[expirer-offres] calcul de la suite echec:', e.message)
    for (const m of menages) reste.add(String(m.id))
  }
  return reste
}

// ─── Les propositions DUES ──────────────────────────────────────────────────
//
// ⚠ POURQUOI CE JOB EXISTE. Une proposition expire en 48 h au plus. Posee a la
// creation d'un menage qui part dans six mois, elle serait morte deux jours plus
// tard et la responsable du jour n'aurait plus jamais l'occasion de le prendre.
// La proposition est donc posee QUAND LE DEPART APPROCHE (`JOURS_PROPOSITION`),
// jamais a la creation d'un depart lointain. C'est aussi la garde d'envoi de
// masse de REVIEW.md regle 2 : sans elle, la premiere activation d'un compte
// Channex aurait envoye un SMS par reservation future de l'historique.
//
// ⚠ C'EST AUSSI LE CHEMIN D'ESCALADE. Apres un refus ou une expiration, la
// candidate suivante du jour est sollicitee ici — en sautant celles que le
// journal connait (`declined`, `expired`). Quand la file est epuisee, le menage
// reste chez sa porteuse : c'est l'invariant du §12.4, et l'escalade se termine
// d'elle-meme.
//
// ⚠ JAMAIS LES MENAGES ANTERIEURS AU LOT 3.3. Le filtre `assignment_mode='garde'`
// les ecarte : les 179 menages `accepted` du 4 septembre portent `'priorite'` et
// ne sont jamais repris — recalculer un menage accepte defairait un engagement.
async function poserPropositionsDues (results = null, opts = {}) {
  const bilan = await poserNouveauxTours(results, opts)
  // ⚠ ICI, ET PAS DANS api/cron.js (genere en fichier complet, jamais patche) :
  // les tours en cours s'elargissent dans la meme etape, apres la pose. Le
  // plafond de SMS par cycle est PARTAGE.
  if (bilan.interrompu) return bilan
  try {
    const e = await elargirToursEnCours(results, { ...opts,
      plafondNotifs: Math.max(0, MAX_NOTIFS_PAR_CYCLE - (bilan.notifiees || 0)) })
    bilan.elargis = e.elargis || 0
    bilan.notifiees = (bilan.notifiees || 0) + (e.notifiees || 0)
  } catch (e) {
    console.error('[elargir-tours]', e.message)
    results?.errors?.push({ context: 'elargir_tours', error: e.message })
  }
  return bilan
}

async function poserNouveauxTours (results = null, opts = {}) {
  const maintenant = opts.maintenant || Date.now()
  const bilan = { examines: 0, proposees: 0, notifiees: 0, erreurs: 0 }

  // ⚠ Le PASSE PROCHE reste dedans (J-1) : un menage d'hier peut encore etre a
  // faire. Au-dela, proposer n'a plus d'objet.
  // ⚠ MAIS UN MENAGE D'HIER N'EST PLUS PROPOSE (decision de Thierry, 30 novembre
  // 2026 ; docs/specs/spec-menages-passes-et-annules.md) : l'hote l'attribue avec
  // « Assigner ». La lecture garde sa borne, et c'est `deciderParGarde` qui rend
  // un tour vide pour un depart passe — une seule garde pour tous les chemins
  // qui proposent, plutot qu'une borne de plus a tenir ici et dans
  // `elargirToursEnCours`.
  const debut = jour(-1, maintenant)
  const fin = jour(JOURS_PROPOSITION, maintenant)

  const { data: menagesLus, error } = await supabase.from('menages')
    .select('id, user_id, property_id, booking_id, departure_date, provider_id, status')
    .eq('assignment_mode', 'garde')
    // ⚠ JAMAIS UN VERROU MANUEL : l'hote a tranche, et poser une proposition
    // par-dessus rouvrirait une decision qu'il a fermee.
    .eq('assigned_by', 'auto')
    .is('proposee_a', null)
    // `accepted` = quelqu'un porte, on peut proposer a cote. `unassigned` =
    // personne, la proposition est le seul chemin. `cancelled` n'a plus d'objet.
    //
    // ⚠ `orphaned` EST INCLUS, ET C'EST ESSENTIEL. Une proposition qui expire sur
    // un bien sans porteuse y passe le menage (`expirerPropositions`) : l'exclure
    // ici arretait l'escalade dans le SEUL cas ou elle compte — deux candidates a
    // confirmer, la premiere ne repond pas, la seconde n'etait jamais sollicitee
    // alors qu'elle est attitree et disponible. Rien ne ressuscite ce statut
    // ailleurs.
    // ⚠ Ce qui distingue les deux `orphaned`, c'est le VERROU, pas le statut :
    // un REFUS pose `assigned_by = 'manual'` (une decision humaine, qu'on ne
    // rouvre pas) ; une EXPIRATION ne le pose pas (le silence n'est pas une
    // decision). Le filtre `assigned_by = 'auto'` ci-dessus fait donc le tri.
    .in('status', ['accepted', 'unassigned', 'orphaned'])
    .gte('departure_date', debut)
    .lte('departure_date', fin)
    .order('departure_date', { ascending: true })
    .limit(LOT_PROPOSITIONS)
  if (error) {
    console.error('[propositions-dues] lecture echec:', error.message)
    results?.errors?.push({ context: 'propositions_dues', error: error.message })
    return { ...bilan, interrompu: 'db' }
  }
  // ⚠ JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.5). Le filtre
  // `assigned_by = 'auto'` l'ecarte aujourd'hui, mais par effet de bord : le
  // jour ou un chemin le repasserait en automatique, on lui poserait un tour.
  // Le plafond se juge sur ce qui a ete LU.
  const menages = sansMenagesDeLHote(menagesLus)
  if (!menages.length) return bilan
  bilan.examines = menages.length
  if ((menagesLus || []).length >= LOT_PROPOSITIONS) {
    console.warn(`[propositions-dues] lecture au plafond de ${LOT_PROPOSITIONS} : des departs de la fenetre attendent le cycle suivant`)
  }

  const userIds = [...new Set(menages.map(m => m.user_id))]
  let liaisonsParBien, dispos, refus
  try {
    liaisonsParBien = await chargerLiaisons(supabase, menages.map(m => ({
      userId: m.user_id, propertyId: m.property_id
    })))
    dispos = await chargerDisponibilites(supabase, userIds, { du: debut, au: fin })
    // ⚠ SANS LE JOURNAL, L'ESCALADE BOUCLE : on reproposerait a la personne qui
    // vient de refuser, qui refuserait encore, toutes les cinq minutes.
    refus = await chargerRefus(supabase, menages.map(m => m.id))
  } catch (e) {
    console.error('[propositions-dues]', e.message)
    results?.errors?.push({ context: 'propositions_dues', error: e.message })
    return { ...bilan, interrompu: 'db' }
  }

  // Le nom des biens, pour que le SMS dise DE QUOI il parle. Une panne ici ne
  // coupe pas : un message sans nom de bien vaut mieux qu'aucun message.
  const nomParBien = new Map()
  {
    const { data: biens, error: errB } = await supabase.from('properties')
      .select('user_id, provider_property_id, name')
      .in('user_id', userIds).not('provider_property_id', 'is', null).limit(LOT_BIENS)
    if (errB) console.error('[propositions-dues] noms des biens illisibles:', errB.message)
    for (const b of (biens || [])) nomParBien.set(`${b.user_id}|${String(b.provider_property_id)}`, b.name)
  }

  const base = adressePublique()
  const journal = []

  for (const m of menages) {
    if (bilan.proposees >= MAX_POSES_PAR_CYCLE) {
      console.warn(`[propositions-dues] plafond de ${MAX_POSES_PAR_CYCLE} atteint : reliquat au cycle suivant`)
      break
    }
    const bien = bienDeGarde(m.user_id, m.property_id, liaisonsParBien, dispos)
    const choix = deciderParGarde(bien, m.departure_date, {
      exclus: refus.get(String(m.id)) || null, maintenant
    })
    // ⚠ LE TOUR ENTIER (spec proposition-par-rang) : toutes les candidates du
    // rang. ON NE SE PROPOSE PAS A SOI-MEME (`menages_proposee_pas_a_soi`) : la
    // porteuse actuelle peut tres bien etre dans le rang sollicite.
    // ⚠ SI LA PORTEUSE EST DANS CE RANG, LE TOUR A DEJA ETE GAGNE (constat de
    // review) : c'est elle qui l'a accepte. Retirer seulement elle reproposait le
    // menage a sa collegue du meme rang, qui pouvait l'accepter a son tour — puis
    // le cycle suivant le renvoyait a la premiere, toutes les cinq minutes.
    if (m.provider_id && (choix.proposees || []).some(id => String(id) === String(m.provider_id))) continue
    const tour = (choix.proposees || []).filter(id => !m.provider_id || String(id) !== String(m.provider_id))
    if (!tour.length) continue
    // ⚠ CE JOB NE TOUCHE JAMAIS AU PORTEUR. Un menage sans personne alors que la
    // garde en designe une d'office releve du writer, pas d'ici : le solliciter
    // laisserait un `offered` sans porteur alors qu'une porteuse est disponible.
    if (!m.provider_id && choix.providerId) continue

    const echeance = echeanceOffre(m.departure_date, maintenant, choix.rangsRestants)
    if (!echeance) continue

    const maj = {
      proposee_a: tour,
      offered_to: null,
      offered_at: new Date(maintenant).toISOString(),
      offer_expires_at: echeance,
      assignment_reason: choix.raison,
      updated_at: new Date(maintenant).toISOString()
    }
    // Personne ne porte : le menage passe `offered`. Quelqu'un porte : son statut
    // ne bouge pas — la proposition vit A COTE de l'assignation.
    if (!m.provider_id) maj.status = 'offered'

    // ⚠ CONDITION ATOMIQUE `.is('proposee_a', null)` : entre la lecture et
    // l'ecriture, l'hote a pu proposer le menage a quelqu'un depuis son planning.
    // Zero ligne = quelqu'un a ete plus rapide, et c'est un resultat normal.
    const { data: ecrit, error: errMaj } = await supabase.from('menages')
      .update(maj).eq('id', m.id).is('proposee_a', null).select('id')
    if (errMaj) {
      console.error('[propositions-dues] maj echec:', errMaj.message); bilan.erreurs++; continue
    }
    if (!ecrit || !ecrit.length) continue
    bilan.proposees++
    for (const qui of tour) {
      journal.push({ user_id: m.user_id, menage_id: m.id, event: 'offered',
                     from_provider_id: m.provider_id || null, to_provider_id: qui,
                     actor: 'cron',
                     reason: `Proposition posee a l'approche du depart, au rang ${choix.rang}.` })
    }

    // ⚠ NOTIFIER, MAIS APRES AVOIR ECRIT, ET BEST-EFFORT. La proposition est
    // deja en base : un envoi rate ne la defait pas. Muette, en revanche, elle
    // expirerait sans que la personne ait su qu'on lui demandait quelque chose.
    // ⚠ UN MESSAGE PAR PERSONNE DU TOUR, toujours sous le plafond par cycle
    // (garde d'envoi de masse, REVIEW.md regle 2).
    for (const qui of tour) {
      if (bilan.notifiees >= MAX_NOTIFS_PAR_CYCLE) break
      try {
        const notif = await notifierProposition({
          userId: m.user_id, providerId: qui,
          propertyName: nomParBien.get(`${m.user_id}|${String(m.property_id)}`) || null,
          propertyId: String(m.property_id),
          departureDate: m.departure_date, expireLe: echeance,
          lien: `${base}/apps/menages/public`
        })
        // Une notification reçue compte (PWA lot 3) : `push` à côté de sms/email.
        if (aEtePrevenue(notif)) bilan.notifiees++
      } catch (e) { console.error('[propositions-dues] notification echec:', e.message) }
    }
  }

  await journaliser(journal)
  console.log(`[propositions-dues] examines=${bilan.examines} proposees=${bilan.proposees} notifiees=${bilan.notifiees}`)
  return bilan
}

// ─── Un tour EN COURS s'elargit a qui devient disponible ─────────────────────
//
// ⚠ LE CAS REEL (Ofuro Futari, 2 octobre 2026). Le menage du mercredi 7 est
// propose a 13 h 20 a Lena seule : Tiphaine, du meme rang, n'etait pas de garde
// ce mercredi-la. A 18 h 09 elle s'ouvre le 7 depuis sa PWA — et rien ne
// l'ajoutait au tour, calcule une fois pour toutes a la pose. Le cas inverse
// (devenir INDISPONIBLE) etait deja traite (`apres-changement-regles`).
//
// ⚠ UN SEUL POINT, LE CRON, PAS CHAQUE CHEMIN. On devient disponible par une
// exception (la sienne ou celle de l'hote), une absence retiree, une regle de
// jours, un conge supprime, un rang change sur la fiche. Brancher chacun aurait
// fait cinq copies ; ici le MEME moteur (`deciderParGarde`, avec la memoire des
// refus) recalcule chaque tour en cours toutes les cinq minutes, et l'ajout
// arrive au plus cinq minutes apres le geste.
//
// ⚠ ON AJOUTE, ON NE RETIRE JAMAIS, ET L'ECHEANCE NE BOUGE PAS. Retirer
// quelqu'un d'un tour est le travail d'`apres-changement-regles` (et de
// l'expiration) ; repousser l'echeance prolongerait le tour de celles qui y
// sont deja. La nouvelle venue a le temps qui reste.
//
// ⚠ ON N'ELARGIT QUE CE QUE LE JOURNAL PROUVE ETRE UN TOUR DU MOTEUR (constat
// de securite de la review). La premiere version elargissait tout tour SAUF
// ceux que le journal disait poses par l'hote : une ligne de journal manquante
// (insert en echec, ou lecture du cron entre l'update et l'insert) faisait
// passer le choix de l'hote pour un tour automatique, et tout le rang recevait
// un SMS. On renverse la preuve : chaque personne du tour doit avoir sa ligne
// `offered`/`created` d'acteur `cron` posee DEPUIS `offered_at`, et aucune ligne
// d'un autre acteur. Sans preuve, on n'elargit pas — le sens prudent.
//
// ⚠ QUI A DEJA ETE SOLLICITEE DANS CE TOUR NE REVIENT PAS. Une personne qui a
// sa ligne depuis `offered_at` et n'est plus dans la liste en a ete retiree :
// refus (meme si la ligne `declined` a manque), ou jour perdu
// (`apres-changement-regles`). La rajouter annulerait ce retrait, avec un SMS.
//
// ⚠ JAMAIS AU-DELA DU RANG DU TOUR. Le moteur peut designer un rang plus loin
// si une personne du tour est devenue indisponible sans en etre retiree (une
// absence datee) ; l'ajouter escaladerait avant l'epuisement du tour. Un rang
// PLUS PRIORITAIRE, lui, est ajoute : la premiere qui accepte l'a.
//
// ⚠ PAS DANS LA DERNIERE HEURE. Ajoutee a quatre minutes de l'echeance, elle
// expirerait avec le tour, entrerait dans la memoire des refus et perdrait ce
// menage pour de bon — alors qu'a l'expiration, la pose lui donnerait un tour
// entier. Le plancher est celui d'`echeanceOffre` : une heure.
const LOT_TOURS = 200
const ACTEURS_DU_MOTEUR = new Set(['cron'])
async function elargirToursEnCours (results = null, opts = {}) {
  const maintenant = opts.maintenant || Date.now()
  const plafondNotifs = Number.isInteger(opts.plafondNotifs) ? opts.plafondNotifs : MAX_NOTIFS_PAR_CYCLE
  const bilan = { examines: 0, elargis: 0, ajoutees: 0, notifiees: 0, erreurs: 0 }
  const debut = jour(-1, maintenant)
  const fin = jour(JOURS_PROPOSITION, maintenant)
  const iso = new Date(maintenant).toISOString()
  const plancher = new Date(maintenant + 3600 * 1000).toISOString()

  const { data: toursLus, error } = await supabase.from('menages')
    .select('id, user_id, property_id, booking_id, departure_date, provider_id, proposee_a, offered_at, offer_expires_at')
    .eq('assignment_mode', 'garde')
    .eq('assigned_by', 'auto')
    .not('proposee_a', 'is', null)
    .gt('offer_expires_at', plancher)
    .neq('status', 'cancelled')
    .gte('departure_date', debut)
    .lte('departure_date', fin)
    .order('departure_date', { ascending: true })
    .limit(LOT_TOURS)
  if (error) {
    console.error('[elargir-tours] lecture echec:', error.message)
    results?.errors?.push({ context: 'elargir_tours', error: error.message })
    return { ...bilan, interrompu: 'db' }
  }
  // ⚠ JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.5) : il n'a
  // pas de tour, et l'elargir lui en donnerait un.
  const tours = sansMenagesDeLHote(toursLus)
  if (!tours.length) return bilan
  bilan.examines = tours.length
  if ((toursLus || []).length >= LOT_TOURS) {
    console.warn(`[elargir-tours] lecture au plafond de ${LOT_TOURS} : des tours attendent le cycle suivant`)
  }

  let liaisonsParBien, dispos, refus, lignes
  try {
    liaisonsParBien = await chargerLiaisons(supabase, tours.map(m => ({ userId: m.user_id, propertyId: m.property_id })))
    dispos = await chargerDisponibilites(supabase, [...new Set(tours.map(m => m.user_id))], { du: debut, au: fin })
    refus = await chargerRefus(supabase, tours.map(m => m.id))
    lignes = await lignesDesTours(tours.map(m => m.id))
  } catch (e) {
    console.error('[elargir-tours]', e.message)
    results?.errors?.push({ context: 'elargir_tours', error: e.message })
    return { ...bilan, interrompu: 'db' }
  }

  const nomParBien = new Map()
  {
    const { data: biens, error: errB } = await supabase.from('properties')
      .select('user_id, provider_property_id, name')
      .in('user_id', [...new Set(tours.map(m => m.user_id))]).not('provider_property_id', 'is', null).limit(LOT_BIENS)
    if (errB) console.error('[elargir-tours] noms des biens illisibles:', errB.message)
    for (const b of (biens || [])) nomParBien.set(`${b.user_id}|${String(b.provider_property_id)}`, b.name)
  }
  const base = adressePublique()
  const journal = []
  let envoisTentes = 0

  for (const m of tours) {
    // ⚠ LE PLAFOND AVANT D'ECRIRE (constat de review) : ajoutee sans SMS, elle
    // serait deja dans la liste au cycle suivant, et plus personne ne la
    // previendrait. Le reliquat attend le cycle suivant, entier.
    if (envoisTentes >= plafondNotifs) break
    const liste = (m.proposee_a || []).map(String)

    // La preuve du journal : chaque personne du tour a sa ligne du moteur
    // depuis la pose, et aucune ligne d'un autre acteur.
    const depuis = m.offered_at ? Date.parse(m.offered_at) : NaN
    if (!Number.isFinite(depuis)) continue
    const duTour = (lignes.get(String(m.id)) || []).filter(l => Date.parse(l.created_at) >= depuis)
    if (duTour.some(l => !ACTEURS_DU_MOTEUR.has(l.actor))) continue
    const dejaSollicitees = new Set(duTour.map(l => String(l.to_provider_id)))
    if (!liste.every(id => dejaSollicitees.has(id))) continue

    const bien = bienDeGarde(m.user_id, m.property_id, liaisonsParBien, dispos)
    const choix = deciderParGarde(bien, m.departure_date, { exclus: refus.get(String(m.id)) || null, maintenant })
    // ⚠ Meme garde que la pose : personne ne porte mais la garde designe une
    // porteuse d'office — c'est au writer de la poser, pas a nous de solliciter.
    if (!m.provider_id && choix.providerId) continue
    const sollicitees = (choix.proposees || []).map(String)
    // Si la porteuse est elle-meme dans le rang sollicite, ce rang est gagne.
    if (m.provider_id && sollicitees.includes(String(m.provider_id))) continue
    // Jamais au-dela du rang du tour (le plus prioritaire de ses membres).
    const rangDe = id => {
      const l = (bien.liaisons || []).find(x => String(x.provider_id) === id)
      return l ? Number(l.rang) : Infinity
    }
    const rangDuTour = Math.min(...liste.map(rangDe))
    if (!(Number(choix.rang) <= rangDuTour)) continue
    const nouvelles = sollicitees.filter(id => !liste.includes(id) && !dejaSollicitees.has(id) &&
                                              id !== String(m.provider_id || ''))
      .slice(0, Math.max(0, plafondNotifs - envoisTentes))
    if (!nouvelles.length) continue

    const tour = [...liste, ...nouvelles]
    const { data: ecrit, error: errMaj } = await supabase.from('menages')
      .update({ proposee_a: tour, offered_to: null, updated_at: iso })
      // ⚠ LE TOUR EXACT LU : si une collegue a accepte ou refuse entre-temps,
      // on n'ecrase pas sa reponse — le cycle suivant reprendra.
      .eq('id', m.id).eq('user_id', m.user_id)
      .contains('proposee_a', liste).containedBy('proposee_a', liste)
      .gt('offer_expires_at', plancher)
      .neq('status', 'cancelled')
      .select('id')
    if (errMaj) { console.error('[elargir-tours] maj echec:', errMaj.message); bilan.erreurs++; continue }
    if (!ecrit || !ecrit.length) continue
    bilan.elargis++
    bilan.ajoutees += nouvelles.length
    for (const qui of nouvelles) {
      journal.push({ user_id: m.user_id, menage_id: m.id, event: 'offered',
                     from_provider_id: m.provider_id || null, to_provider_id: qui, actor: 'cron',
                     reason: `A rejoint le tour en cours (rang ${choix.rang}) : de garde ce jour-la depuis la pose.` })
    }
    for (const qui of nouvelles) {
      envoisTentes++
      try {
        const notif = await notifierProposition({
          userId: m.user_id, providerId: qui,
          propertyName: nomParBien.get(`${m.user_id}|${String(m.property_id)}`) || null,
          propertyId: String(m.property_id),
          departureDate: m.departure_date, expireLe: m.offer_expires_at,
          lien: `${base}/apps/menages/public`
        })
        // Une notification reçue compte (PWA lot 3) : `push` à côté de sms/email.
        if (aEtePrevenue(notif)) bilan.notifiees++
      } catch (e) { console.error('[elargir-tours] notification echec:', e.message) }
    }
  }

  await journaliser(journal)
  if (bilan.elargis) console.log(`[elargir-tours] examines=${bilan.examines} elargis=${bilan.elargis} ajoutees=${bilan.ajoutees} notifiees=${bilan.notifiees}`)
  return bilan
}

// Les lignes de proposition du journal (`offered`, et `created` quand le writer
// pose un tour a la naissance du menage), par menage. ⚠ PAGINEE (`lireTout`) :
// une lecture tronquee ferait manquer une ligne d'hote — le sens dangereux.
// Une panne LEVE : sans cette preuve, on n'elargit rien.
async function lignesDesTours (ids) {
  const parMenage = new Map()
  if (!ids.length) return parMenage
  const data = await lireTout(() => supabase.from('menage_assignment_log')
    .select('menage_id, actor, to_provider_id, created_at')
    .in('menage_id', ids.map(String))
    .in('event', ['offered', 'created']), 'journal des propositions', 'created_at')
  for (const l of (data || [])) {
    if (!l.to_provider_id) continue
    const k = String(l.menage_id)
    if (!parMenage.has(k)) parMenage.set(k, [])
    parMenage.get(k).push(l)
  }
  return parMenage
}

module.exports = { synchroniserMenages, expirerPropositions, poserPropositionsDues, rattraperBascule,
                   elargirToursEnCours,
                   JOURS_ARRIERE, JOURS_AVANT, LOT_MAX,
                   MAX_NOTIFS_PAR_CYCLE, MAX_POSES_PAR_CYCLE }

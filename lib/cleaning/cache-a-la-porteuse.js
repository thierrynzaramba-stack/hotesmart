// lib/cleaning/cache-a-la-porteuse.js — LA PORTEUSE EN RESERVE NE VOIT PAS
// UN MENAGE QUE CELLES CLASSEES AU-DESSUS D'ELLE PEUVENT ENCORE PRENDRE.
//
// Decisions de Thierry du 17 decembre 2026 (docs/specs/spec-menages-rang-et-vu.md) :
// « elle le voit quand il n'est pas pris par les personnes du rang au-dessus
// d'elle ». Elle le voit, et recoit sa notification, quand la proposition se
// termine sans preneuse ; pendant ce temps, pas d'alerte « Pas vu » sur elle.
//
// ⚠ VECU EN PRODUCTION LE 17 DECEMBRE 2026. Sophia porte d'office le menage
// d'Ofuro Futari du 18 ; le moteur le propose le matin meme a Tiphaine et a
// Lena, classees au-dessus d'elle. Son app affichait a la fois « propose a
// quelqu'un », la coche « Vu » et « il reste le votre tant que personne ne
// l'a accepte » — et Thierry : « on ne comprend pas si elle a le menage ou pas ».
//
// ⚠ UNE SEULE REGLE, ECRITE ICI. Sa liste, l'ecran de l'hote, la relance « Vu »
// et les trois fins de tour la lisent toutes : deux copies auraient fini par
// cacher un menage d'un cote et le relancer de l'autre.
//
// ⚠ DANS LE DOUTE, ON MONTRE. Sans les liaisons du bien (panne de lecture), la
// regle rend « visible » : l'app retombe sur l'affichage d'avant ce lot. Un
// menage cache par erreur est un logement qu'elle ne preparera pas. Un tour
// echu ne cache plus. (Et l'avis, lui, se tait dans le doute : voir
// `annoncerALaPorteuse`.)

const { proposeesDe, deciderParGarde, dansLaFenetreDeProposition,
        chargerLiaisons, chargerDisponibilites, chargerRefus } = require('./assign')
const { estMenageDeLHote } = require('./menage-hote')
const { aVenir, jourDeParis } = require('./menage-perdants')

const jourDe = (d) => String(d || '').slice(0, 10)
const cleDuBien = (userId, propertyId) => `${userId}|${String(propertyId)}`

// ⚠ A MOINS DE 48 HEURES DU DEPART, ON NE CACHE JAMAIS (decision de Thierry du
// 17 decembre 2026, apres la review 1 : « ok pour les menages de moins de
// 48h »). Une proposition peut courir jusqu'a minuit le jour du depart : cache
// jusqu'a sa fin, le menage serait decouvert trop tard pour etre fait. Elle le
// voit alors avec la mention « propose a quelqu'un ».
// ⚠ LA MEME BORNE QUE L'ALERTE « PAS VU » (shared/menages-a-traiter.js,
// JOURS_IMMINENT) : deux jours CALENDAIRES a Paris — aujourd'hui, demain,
// apres-demain —, ce que « moins de 48 h » veut dire pour qui lit l'ecran.
const JOURS_IMMINENT = 2
function departImminent (date, maintenant = Date.now()) {
  const d = new Date(`${jourDeParis(maintenant)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + JOURS_IMMINENT)
  const j = jourDe(date)
  return !!j && j <= d.toISOString().slice(0, 10)
}

// Le rang de chacune sur CE bien, liaisons actives seulement. Une personne
// liee deux fois garde son meilleur rang.
function rangsDesLiaisons (liaisons) {
  const rangs = new Map()
  for (const l of (Array.isArray(liaisons) ? liaisons : [])) {
    if (!l || l.active === false || l.provider_id == null) continue
    const r = Number(l.rang)
    if (!Number.isFinite(r)) continue
    const id = String(l.provider_id)
    if (!rangs.has(id) || r < rangs.get(id)) rangs.set(id, r)
  }
  return rangs
}

// Le tour vise-t-il UNIQUEMENT des personnes classees strictement au-dessus de
// la porteuse ? Une sollicitee sans liaison, ou de meme rang, ou en dessous
// (une proposition de l'hote), laisse le menage visible.
function tourAuDessus (tour, porteuse, liaisons) {
  const t = (Array.isArray(tour) ? tour : []).map(String).filter(Boolean)
  if (!t.length || !porteuse) return false
  const rangs = rangsDesLiaisons(liaisons)
  const r = rangs.get(String(porteuse))
  if (!Number.isFinite(r)) return false
  return t.every(q => {
    const rq = rangs.get(q)
    return Number.isFinite(rq) && rq < r
  })
}

// Quelqu'un de classe au-dessus d'elle doit-il VALIDER sur ce bien ? C'est la
// seule configuration ou un tour peut un jour lui passer devant : sans elle,
// inutile de lire les disponibilites ni de consulter le moteur.
function quelquUnAuDessusAValider (porteuse, liaisons) {
  const rangs = rangsDesLiaisons(liaisons)
  const r = rangs.get(String(porteuse || ''))
  if (!Number.isFinite(r)) return false
  return (liaisons || []).some(l => l && l.active !== false &&
    String(l.provider_id) !== String(porteuse) &&
    l.requires_ack !== false && Number(l.rang) < r)
}

// Ce menage a-t-il besoin du moteur pour savoir s'il est cache ? Seulement
// avant la fenetre de proposition, sans tour, attribue par le moteur : la, le
// tour du dessus n'est pas encore parti, et seul `deciderParGarde` sait s'il
// partira. Dans la fenetre, la base dit la verite (le cron pose les tours).
function aBesoinDuMoteur (m, maintenant = Date.now()) {
  if (!m || !m.provider_id || estMenageDeLHote(m)) return false
  // ⚠ `auto` SEULEMENT, comme la pose differee (`poserNouveauxTours`) : c'est
  // elle qui fera partir le tour du dessus, et elle ne touche qu'aux menages
  // attribues par le moteur. Un menage confie a la main n'aura jamais de tour.
  if (proposeesDe(m).length || m.assigned_by !== 'auto') return false
  if (m.assignment_mode !== undefined && m.assignment_mode !== null && m.assignment_mode !== 'garde') return false
  const date = jourDe(m.departure_date)
  return aVenir(date, maintenant) && !dansLaFenetreDeProposition(date, maintenant)
}

// LE TOUR QUE LE MOTEUR POSERAIT, fenetre de proposition ignoree, memoire des
// refus comprise : c'est exactement ce que la pose differee
// (`poserNouveauxTours`) posera quand le depart entrera dans la fenetre.
// ⚠ PAS `differee` (review 1, constats 1 et 6) : il etait calcule SANS la
// memoire des refus — un tour du dessus deja epuise a la main par l'hote
// cachait encore le menage jusqu'a J-7 — et AVANT le filtre des jours
// attitres — une suppleante sans jours regles, que personne ne sollicitera
// jamais, le cachait pendant des mois.
function tourQuePoseraitLeMoteur (bien, date, { exclus = null, maintenant = Date.now() } = {}) {
  return deciderParGarde(bien, jourDe(date), { exclus, maintenant, fenetre: Infinity })
}

// LA REGLE (spec §2). `liaisons` : celles du bien du menage ; `choix` : le tour
// que le moteur poserait (`tourQuePoseraitLeMoteur`), utile avant la fenetre.
function cacheALaPorteuse (m, { liaisons = null, choix = null, maintenant = Date.now() } = {}) {
  if (!m || !m.provider_id) return false
  if (estMenageDeLHote(m)) return false
  if (departImminent(m.departure_date, maintenant)) return false
  // ⚠ Sans liaisons lues, on ne sait rien des rangs : visible.
  if (!Array.isArray(liaisons)) return false
  const tour = proposeesDe(m)
  if (tour.length) {
    // ⚠ UN TOUR ECHU NE CACHE PLUS (review 1, constat 5). Le cron l'efface
    // toutes les 5 minutes ; en retard ou en panne (deja vecu), un menage dont
    // l'offre est morte restait cache — jusqu'au jour du depart compris. La
    // bulle de l'hote traite deja une offre echue comme morte.
    const fin = m.offer_expires_at ? Date.parse(m.offer_expires_at) : NaN
    if (Number.isFinite(fin) && fin <= maintenant) return false
    return tourAuDessus(tour, m.provider_id, liaisons)
  }
  // L'hote l'a choisie (ou rien ne dit que le moteur l'a fait) : il n'y a
  // personne devant elle. `aBesoinDuMoteur` porte la condition.
  if (!aBesoinDuMoteur(m, maintenant)) return false
  // ⚠ LE MOTEUR DOIT DESIGNER CETTE MEME PORTEUSE. Si les liaisons ont change
  // depuis l'attribution, sa decision ne parle plus de ce menage-la.
  return !!choix && String(choix.providerId || '') === String(m.provider_id) &&
    tourAuDessus(choix.proposees || [], m.provider_id, liaisons)
}

// Le bien tel que le moteur le lit (meme forme que `bienDeGarde` de la synchro).
function bienPourLeMoteur (userId, propertyId, liaisons, dispos) {
  return {
    userId, propertyId: String(propertyId),
    liaisons: liaisons || [],
    regles: dispos.regles, exceptions: dispos.exceptions, conges: dispos.conges
  }
}

// LA REGLE SUR DES LIGNES DE LA BASE, en lot. Rend l'ensemble des menages
// (les objets recus) caches a leur porteuse.
// Chaque ligne porte `id`, `user_id`, `property_id`, `booking_id`,
// `departure_date`, `provider_id`, `proposee_a` (ou `offered_to`),
// `offer_expires_at` et `assigned_by`.
// Lectures : une pour les liaisons des biens concernes ; quatre de plus
// (regles, exceptions et conges de disponibilite, memoire des refus)
// SEULEMENT si un menage avant la fenetre a quelqu'un au-dessus de sa porteuse
// qui doit valider. Aucune si aucune ligne n'a de porteuse.
// ⚠ UNE PANNE NE CACHE RIEN : l'erreur est journalisee et l'ensemble rendu
// vide — `onErreur` permet a l'appelant de la remonter.
async function cachesEnBase (sb, menages, { maintenant = Date.now(), onErreur = null } = {}) {
  const caches = new Set()
  const portes = (Array.isArray(menages) ? menages : [])
    .filter(m => m && m.provider_id && m.user_id && m.property_id != null && !estMenageDeLHote(m))
  if (!portes.length) return caches
  let liaisonsParBien
  try {
    liaisonsParBien = await chargerLiaisons(sb, portes.map(m => ({ userId: m.user_id, propertyId: m.property_id })))
  } catch (e) {
    console.error('[cache-a-la-porteuse] lecture des liaisons echec:', e.message)
    if (onErreur) onErreur(e)
    return caches
  }
  const liaisonsDe = (m) => liaisonsParBien.get(cleDuBien(m.user_id, m.property_id)) || []

  const duMoteur = portes.filter(m => aBesoinDuMoteur(m, maintenant) &&
    quelquUnAuDessusAValider(m.provider_id, liaisonsDe(m)))
  const choixDe = new Map()
  if (duMoteur.length) {
    try {
      const dates = duMoteur.map(m => jourDe(m.departure_date)).sort()
      const dispos = await chargerDisponibilites(sb, [...new Set(duMoteur.map(m => String(m.user_id)))],
        { du: dates[0], au: dates[dates.length - 1] })
      const ids = duMoteur.map(m => m.id).filter(Boolean)
      const refus = ids.length ? await chargerRefus(sb, ids) : new Map()
      for (const m of duMoteur) {
        choixDe.set(m, tourQuePoseraitLeMoteur(
          bienPourLeMoteur(m.user_id, m.property_id, liaisonsDe(m), dispos),
          m.departure_date, { exclus: (m.id && refus.get(String(m.id))) || null, maintenant }))
      }
    } catch (e) {
      // ⚠ Sans disponibilites ni refus, le moteur ne peut rien dire : ces
      // menages restent visibles. Les autres (tour en cours) se jugent sans lui.
      console.error('[cache-a-la-porteuse] lecture des disponibilites ou des refus echec:', e.message)
      if (onErreur) onErreur(e)
    }
  }
  for (const m of portes) {
    if (cacheALaPorteuse(m, { liaisons: liaisonsDe(m), choix: choixDe.get(m) || null, maintenant })) caches.add(m)
  }
  return caches
}

// ⚠ PAS D'AVIS QUAND LA RELANCE « VU » DE CE PASSAGE S'EN CHARGE : depart
// aujourd'hui ou demain, a partir de 9 h, menage pas encore vu par elle, et
// relance du jour PAS ENCORE PARTIE. Elle part dans le meme cron et dit deja
// « un menage vous a ete attribue » — deux messages en une minute sinon (meme
// garde que la synchronisation, Q52).
// ⚠ LE MARQUEUR COMPTE (review 1, constat 4) : la relance de la veille est
// partie a 9 h, le menage a ete cache a 10 h, son tour expire a 17 h — se
// taire « parce que la relance s'en charge » le laissait revenir sans un mot
// jusqu'au lendemain 9 h. Un marqueur absent de la ligne vaut « pas parti ».
// `require` paresseux : relance-validation lit ce module (cycle de chargement).
function relanceDuPassage (m, maintenant = Date.now()) {
  const { HEURE_DE_RELANCE } = require('./relance-validation')
  const heure = Number((new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(maintenant)).find(p => p.type === 'hour') || {}).value)
  const aujourdhui = jourDeParis(maintenant)
  const d = new Date(`${aujourdhui}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  const demain = d.toISOString().slice(0, 10)
  const vuParElle = !!(m && m.vu_le && (!('vu_par' in m) || String(m.vu_par || '') === String(m.provider_id || '')))
  const jour = jourDe(m && m.departure_date)
  if (heure < HEURE_DE_RELANCE || vuParElle || jour > demain || jour < aujourdhui) return false
  const marqueur = jour === aujourdhui ? m.relance_vu_j0_le : m.relance_vu_j1_le
  return !marqueur
}

// LA FIN DU TOUR DU DESSUS, ANNONCEE A LA PORTEUSE (R2). Le menage lui etait
// cache ; personne au-dessus ne l'a pris ; elle le decouvre maintenant, avec
// le meme avis qu'un « Assigner » de l'hote. Best-effort, APRES l'ecriture :
// un envoi en echec ne defait rien, et la relance « Vu » de J-1 rattrapera.
// Rend `{ envoye, motif }` — jamais ne leve.
// `deps.notifier` : injectable pour les tests.
// ⚠ LA LIGNE EST RELUE, ET LA REGLE REJUGEE SUR ELLE (review 1, constat 1).
// L'appelant juge la fin du tour sur ce qu'il vient d'ecrire ; seule la base
// dit si le menage est VRAIMENT visible maintenant — un menage avant la
// fenetre, dont le moteur posera un tour du dessus a J-7, recevait l'avis
// « attribue » et restait cache. On ne previent que d'un menage qu'elle voit.
// ⚠ ET DANS LE DOUTE, ON SE TAIT : une relecture en panne ne previent pas
// (review 1, constat 7). Un avis pour un menage introuvable dans son app est
// exactement le defaut que ce lot ferme ; la relance de J-1 rattrapera.
async function annoncerALaPorteuse (sb, { userId, propertyId, bookingId, departureDate, providerId,
                                          propertyName = null, lien, maintenant = Date.now() }, deps = {}) {
  try {
    if (!providerId || !aVenir(jourDe(departureDate), maintenant)) return { envoye: false, motif: 'passe' }
    let ligne = null
    try {
      const { data, error } = await sb.from('menages')
        .select('id, provider_id, status, proposee_a, offered_to, offer_expires_at, assigned_by, assignment_mode, ' +
                'vu_le, vu_par, relance_vu_j0_le, relance_vu_j1_le')
        .eq('user_id', userId).eq('property_id', String(propertyId))
        .eq('booking_id', String(bookingId)).eq('departure_date', jourDe(departureDate))
        .maybeSingle()
      if (error) throw new Error(error.message)
      ligne = data
    } catch (e) {
      console.error('[cache-a-la-porteuse] relecture du menage echec:', e.message)
      return { envoye: false, motif: 'lecture' }
    }
    if (!ligne || ligne.status === 'cancelled') return { envoye: false, motif: 'introuvable' }
    // Le menage a change de main entre-temps : ce n'est plus a elle qu'on parle.
    if (String(ligne.provider_id || '') !== String(providerId)) return { envoye: false, motif: 'autre_porteuse' }
    const relue = { ...ligne, user_id: userId, property_id: String(propertyId),
                    booking_id: String(bookingId), departure_date: jourDe(departureDate) }
    let panne = false
    const caches = await cachesEnBase(sb, [relue], { maintenant, onErreur: () => { panne = true } })
    if (panne) return { envoye: false, motif: 'lecture' }
    if (caches.has(relue)) return { envoye: false, motif: 'encore_cache' }
    if (relanceDuPassage(relue, maintenant)) return { envoye: false, motif: 'relance' }
    const notifier = deps.notifier || require('./notifier-prestataire').notifierAssignation
    const r = await notifier({ userId, providerId, propertyName, propertyId: String(propertyId),
                               departureDate: jourDe(departureDate), lien })
    return { envoye: true, resultat: r }
  } catch (e) {
    console.error('[cache-a-la-porteuse] avis de fin de tour echec:', e.message)
    return { envoye: false, motif: 'erreur' }
  }
}

module.exports = {
  cacheALaPorteuse, cachesEnBase, tourAuDessus, quelquUnAuDessusAValider, tourQuePoseraitLeMoteur,
  departImminent, JOURS_IMMINENT,
  aBesoinDuMoteur, rangsDesLiaisons, relanceDuPassage, annoncerALaPorteuse
}

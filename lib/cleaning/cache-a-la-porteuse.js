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
// menage cache par erreur est un logement qu'elle ne preparera pas.

const { proposeesDe, deciderParGarde, dansLaFenetreDeProposition,
        chargerLiaisons, chargerDisponibilites } = require('./assign')
const { estMenageDeLHote } = require('./menage-hote')
const { aVenir, jourDeParis } = require('./menage-perdants')

const jourDe = (d) => String(d || '').slice(0, 10)
const cleDuBien = (userId, propertyId) => `${userId}|${String(propertyId)}`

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
  const date = jourDe(m.departure_date)
  return aVenir(date, maintenant) && !dansLaFenetreDeProposition(date, maintenant)
}

// LA REGLE (spec §2). `liaisons` : celles du bien du menage ; `choix` : la
// decision du moteur pour ce jour (`deciderParGarde`), utile avant la fenetre.
function cacheALaPorteuse (m, { liaisons = null, choix = null, maintenant = Date.now() } = {}) {
  if (!m || !m.provider_id) return false
  if (estMenageDeLHote(m)) return false
  // ⚠ Sans liaisons lues, on ne sait rien des rangs : visible.
  if (!Array.isArray(liaisons)) return false
  const tour = proposeesDe(m)
  if (tour.length) return tourAuDessus(tour, m.provider_id, liaisons)
  // L'hote l'a choisie (ou rien ne dit que le moteur l'a fait) : il n'y a
  // personne devant elle. `aBesoinDuMoteur` porte la condition.
  if (!aBesoinDuMoteur(m, maintenant)) return false
  // ⚠ LE MOTEUR DOIT DESIGNER CETTE MEME PORTEUSE. Si les liaisons ont change
  // depuis l'attribution, sa decision ne parle plus de ce menage-la.
  return !!choix && String(choix.providerId || '') === String(m.provider_id) &&
    choix.differee === true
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
// Chaque ligne porte `user_id`, `property_id`, `booking_id`, `departure_date`,
// `provider_id`, `proposee_a` (ou `offered_to`) et `assigned_by`.
// Lectures : une pour les liaisons des biens concernes, une de plus pour les
// disponibilites SEULEMENT si un menage avant la fenetre a quelqu'un au-dessus
// de sa porteuse qui doit valider. Aucune si aucune ligne n'a de porteuse.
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
      for (const m of duMoteur) {
        choixDe.set(m, deciderParGarde(
          bienPourLeMoteur(m.user_id, m.property_id, liaisonsDe(m), dispos),
          jourDe(m.departure_date), { maintenant }))
      }
    } catch (e) {
      // ⚠ Sans disponibilites, le moteur ne peut rien dire : ces menages
      // restent visibles. Les autres (tour en cours) se jugent sans lui.
      console.error('[cache-a-la-porteuse] lecture des disponibilites echec:', e.message)
      if (onErreur) onErreur(e)
    }
  }
  for (const m of portes) {
    if (cacheALaPorteuse(m, { liaisons: liaisonsDe(m), choix: choixDe.get(m) || null, maintenant })) caches.add(m)
  }
  return caches
}

// ⚠ PAS D'AVIS QUAND LA RELANCE « VU » DE CE PASSAGE S'EN CHARGE : depart
// aujourd'hui ou demain, a partir de 9 h, menage pas encore vu par elle. Elle
// part dans le meme cron et dit deja « un menage vous a ete attribue » — deux
// messages en une minute sinon (meme garde que la synchronisation, Q52).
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
  return heure >= HEURE_DE_RELANCE && jourDe(m && m.departure_date) <= demain && !vuParElle
}

// LA FIN DU TOUR DU DESSUS, ANNONCEE A LA PORTEUSE (R2). Le menage lui etait
// cache ; personne au-dessus ne l'a pris ; elle le decouvre maintenant, avec
// le meme avis qu'un « Assigner » de l'hote. Best-effort, APRES l'ecriture :
// un envoi en echec ne defait rien, et la relance « Vu » de J-1 rattrapera.
// Rend `{ envoye, motif }` — jamais ne leve.
// `deps.notifier` : injectable pour les tests.
async function annoncerALaPorteuse (sb, { userId, propertyId, bookingId, departureDate, providerId,
                                          propertyName = null, lien, maintenant = Date.now() }, deps = {}) {
  try {
    if (!providerId || !aVenir(jourDe(departureDate), maintenant)) return { envoye: false, motif: 'passe' }
    // « Vu » se relit en base : un menage qu'elle avait deja vu avant d'etre
    // cache (vecu : Sophia, le 17 decembre) ne serait jamais relance a 9 h.
    // ⚠ Une colonne absente ou une panne vaut « pas vu » : on prefere un
    // message de trop a un menage qu'elle ignore.
    let ligne = null
    try {
      const { data, error } = await sb.from('menages')
        .select('vu_le, vu_par, provider_id')
        .eq('user_id', userId).eq('property_id', String(propertyId))
        .eq('booking_id', String(bookingId)).eq('departure_date', jourDe(departureDate))
        .maybeSingle()
      if (!error) ligne = data
    } catch (e) {
      console.error('[cache-a-la-porteuse] relecture du « Vu » echec:', e.message)
    }
    // Le menage a change de main entre-temps : ce n'est plus a elle qu'on parle.
    if (ligne && ligne.provider_id && String(ligne.provider_id) !== String(providerId)) {
      return { envoye: false, motif: 'autre_porteuse' }
    }
    const pourLaRelance = { departure_date: departureDate, provider_id: providerId,
                            vu_le: ligne ? ligne.vu_le : null, vu_par: ligne ? ligne.vu_par : null }
    if (relanceDuPassage(pourLaRelance, maintenant)) return { envoye: false, motif: 'relance' }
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
  cacheALaPorteuse, cachesEnBase, tourAuDessus, quelquUnAuDessusAValider,
  aBesoinDuMoteur, rangsDesLiaisons, relanceDuPassage, annoncerALaPorteuse
}

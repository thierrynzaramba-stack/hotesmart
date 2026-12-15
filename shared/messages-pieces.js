// shared/messages-pieces.js — les photos d'un message, cote page
// (spec docs/specs/spec-messages-photos.md §4.3).
//
// Les regles vivent ICI, testees sans navigateur ; la page Messages n'en fait
// que l'appel et le rendu. Le serveur rend, pour chaque piece, un etat :
//   { etat: 'prete', url }   — adresse signee d'une heure, vers NOTRE espace
//   { etat: 'en_cours' }     — pas encore copiee (au plus 10 minutes)
//   { etat: 'indisponible' } — abandonnee apres 5 echecs, ou non signee

// Au plus une demande `pieces=1` par minute, comme les traductions.
export const ECART_PIECES_MS = 60 * 1000
// Les adresses vivent une heure : on les renouvelle a 45 minutes.
export const RENOUVELER_APRES_MS = 45 * 60 * 1000
// Un message SANS texte et sans photo connue, de moins de 30 minutes : sa
// photo peut arriver apres lui (review 1, constat 1).
export const FENETRE_VIDE_MS = 30 * 60 * 1000
// Une image qui echoue avec des adresses signees il y a moins que ca : ce
// n'est pas l'expiration, la redemander n'y changerait rien (review 1,
// constat 2).
export const ERREUR_EXPIRATION_APRES_MS = 5 * 60 * 1000

const piecesDuMessage = (m) => (m && Array.isArray(m.pieces) ? m.pieces : [])
// ⚠ LA PAGE N'AFFICHE QU'UNE ADRESSE HTTPS. Le serveur n'en rend pas
// d'autre ; ce controle-ci tient le jour ou une forme inattendue arriverait.
const urlPhotoSure = (u) => typeof u === 'string' && /^https:\/\//i.test(u)

/**
 * Le HTML des photos d'une bulle, ou '' sans photo.
 * ⚠ SUR UNE SEULE LIGNE, SANS BLANC ENTRE LES BALISES : `.bulle` est en
 * `pre-wrap`, un retour a la ligne s'y verrait.
 * @param {object[]} pieces  ce que le serveur a rendu
 * @param {{ esc: (s: string) => string, t: (k: string) => string }} outils
 */
export function htmlDesPieces (pieces, { esc, t }) {
  if (!Array.isArray(pieces) || !pieces.length) return ''
  const morceaux = pieces.map(p => {
    // Le HEIC (photo d'iPhone) : Safari l'affiche, Chrome et Firefox non. Un
    // lien pour l'ouvrir, plutot qu'une image cassee.
    if (p && p.etat === 'prete' && p.format === 'heic' && urlPhotoSure(p.url)) {
      return `<a class="bulle__photo bulle__photo--etat" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(t('messages.photo.heic'))}</a>`
    }
    if (p && p.etat === 'prete' && urlPhotoSure(p.url)) {
      const u = esc(p.url)
      return `<button type="button" class="bulle__photo" data-photo="${u}" aria-label="${esc(t('messages.photo.agrandir'))}"><img src="${u}" alt="${esc(t('messages.photo.alt'))}" loading="lazy" decoding="async" data-photo-img></button>`
    }
    if (p && p.etat === 'en_cours') {
      return `<span class="bulle__photo bulle__photo--etat" data-photo-etat="en_cours">${esc(t('messages.photo.en_cours'))}</span>`
    }
    return `<span class="bulle__photo bulle__photo--etat" data-photo-etat="indisponible">${esc(t('messages.photo.indisponible'))}</span>`
  })
  return `<span class="bulle__photos">${morceaux.join('')}</span>`
}

/**
 * Faut-il demander les photos du fil (`pieces=1`) a CE cycle ?
 * Oui quand une photo est en cours de recuperation, ou quand des photos
 * pretes ont des adresses de plus de 45 minutes — et au plus une fois par
 * minute (`demandeesLe`, la derniere demande). Une heure qui recule (sortie
 * de veille) ne bloque pas.
 */
export function piecesARelire (c, { maintenant = Date.now(), demandeesLe = 0 } = {}) {
  if (!c) return false
  const messages = c.messages || []
  const toutes = messages.flatMap(piecesDuMessage)
  const enCours = toutes.some(p => p && p.etat === 'en_cours')
  const lues = Number(c._piecesLuesLe) || 0
  const aRenouveler = toutes.some(p => p && p.etat === 'prete') && (maintenant - lues >= RENOUVELER_APRES_MS || maintenant < lues)
  // ⚠ UN MESSAGE VIDE ET RECENT PEUT RECEVOIR SA PHOTO APRES COUP (review 1,
  // constat 1) : arrive par le webhook sans ses pieces, il les recoit quand
  // l'import le relit — sur la MEME ligne, donc sans que la relecture en
  // direct le rende de nouveau.
  const videRecent = messages.some(m => m && !m._local && !String(m.body || '').trim()
    && !piecesDuMessage(m).length && maintenant - (instantPhoto(m.sent_at) ?? 0) <= FENETRE_VIDE_MS)
  if (!enCours && !aRenouveler && !videRecent) return false
  const ecart = maintenant - demandeesLe
  if (demandeesLe && ecart >= 0 && ecart < ECART_PIECES_MS) return false
  return true
}

function instantPhoto (v) {
  const n = new Date(v).getTime()
  return Number.isFinite(n) ? n : null
}
const empreintePhotos = (pieces) => JSON.stringify((pieces || []).map(p => [p && p.etat, p && p.url]))

/**
 * Pose sur les messages deja affiches les photos rendues par `pieces=1`,
 * reconnus par leur sens, leur instant et leur texte (comme les traductions).
 * @returns {number} le nombre de messages dont les photos ont change
 */
export function poserPieces (messages, liste) {
  let change = 0
  for (const n of liste || []) {
    if (!n || !Array.isArray(n.pieces)) continue
    const tn = instantPhoto(n.sent_at)
    const m = (messages || []).find(x => x && !x._local && x.direction === n.direction
      && instantPhoto(x.sent_at) === tn && (x.body || '') === (n.body || ''))
    if (!m) continue
    if (empreintePhotos(m.pieces) === empreintePhotos(n.pieces)) continue
    m.pieces = n.pieces
    change++
  }
  return change
}

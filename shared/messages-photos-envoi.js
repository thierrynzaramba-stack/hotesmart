// shared/messages-photos-envoi.js — l'envoi de photos depuis Messages
// (docs/specs/spec-messages-photos.md §5, étape 2).
//
// Les règles pures (à quel voyageur, combien, à quelle taille) se testent sans
// navigateur. La réduction elle-même (`reduirePhoto`) a besoin d'un vrai
// navigateur : elle prend ses outils en paramètre, pour être doublée en test.

// Cinq photos au plus par envoi (décision de Thierry du 14 décembre 2026).
export const MAX_PHOTOS = 5
// 1 600 px au plus sur le grand côté, en JPEG : quelques centaines de Ko, loin
// de la limite d'une requête (4,5 Mo), et le voyageur ne reçoit pas 8 Mo.
export const COTE_MAX = 1600
export const QUALITE_JPEG = 0.85
// Booking.com refuse une piece de plus de 1 Mo (doc Booking, Messaging API).
// Une photo tres detaillee peut depasser a 0,85 : on redescend la qualite,
// par paliers, jusqu'a passer sous ce poids.
export const OCTETS_VISES = 900 * 1024
const QUALITES = [QUALITE_JPEG, 0.7, 0.55, 0.4]
// Le poids des octets d'un base64 (sans en-tete).
export const octetsDuBase64 = (b64) => Math.floor(String(b64 || '').replace(/=+$/, '').length * 3 / 4)

// Les canaux dont le partenaire porte la messagerie avec photos.
const CANAUX_PHOTO = ['airbnb', 'booking', 'expedia']

/**
 * Le bouton « Photo » s'affiche-t-il pour cette conversation ?
 * Une réservation Airbnb, Booking.com ou Expedia d'un logement relié par le
 * partenaire de canal — reconnu comme `posterMessage` le reconnaît (identifiant
 * de logement à tirets). ⚠ Ce n'est qu'un confort : le serveur refuse tout le
 * reste (422), quoi que la page affiche.
 */
export function photoPossible (c) {
  if (!c || c.bookId == null || c.bookId === '') return false
  return String(c.propertyId || '').includes('-') && CANAUX_PHOTO.includes(String(c.platform || ''))
}

/** Les dimensions réduites, proportions gardées ; jamais agrandies. */
export function dimensionsReduites (largeur, hauteur, max = COTE_MAX) {
  const l = Math.max(1, Math.round(Number(largeur) || 0))
  const h = Math.max(1, Math.round(Number(hauteur) || 0))
  const grand = Math.max(l, h)
  if (grand <= max) return { largeur: l, hauteur: h }
  const k = max / grand
  return { largeur: Math.max(1, Math.round(l * k)), hauteur: Math.max(1, Math.round(h * k)) }
}

/**
 * Combien de fichiers choisis on garde : la place qui reste jusqu'à
 * `MAX_PHOTOS`. `refuses` : ceux qu'on laisse, pour le dire à l'hôte.
 */
export function placeRestante (dejaChoisies, fichiers) {
  const place = Math.max(0, MAX_PHOTOS - (Number(dejaChoisies) || 0))
  const liste = Array.from(fichiers || [])
  return { gardes: liste.slice(0, place), refuses: Math.max(0, liste.length - place) }
}

/** Le contenu base64 d'une adresse `data:` (sans son en-tête), ou null. */
export function base64DeDataUrl (url) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(url || ''))
  return m ? m[1] : null
}

/**
 * Réduit une photo choisie sur l'appareil, en JPEG.
 * @param {Blob} fichier
 * @param {{ decoder: (Blob) => Promise<{ width, height, close? }>,
 *           toile: (l, h) => { getContext, toDataURL } }} outils
 * @returns {Promise<{ donnees: string, apercu: string }>} base64 sans en-tête,
 *   et l'adresse `data:` de l'aperçu (la même image que celle qui part).
 * Lève si l'image est illisible (un HEIC dans un navigateur qui ne le lit pas).
 */
export async function reduirePhoto (fichier, { decoder, toile }) {
  const image = await decoder(fichier)
  try {
    const { largeur, hauteur } = dimensionsReduites(image.width, image.height)
    const c = toile(largeur, hauteur)
    const ctx = c.getContext('2d')
    ctx.drawImage(image, 0, 0, largeur, hauteur)
    let apercu = null, donnees = null
    for (const q of QUALITES) {
      apercu = c.toDataURL('image/jpeg', q)
      donnees = base64DeDataUrl(apercu)
      if (!donnees) throw new Error('photo_illisible')
      if (octetsDuBase64(donnees) <= OCTETS_VISES) break
    }
    return { donnees, apercu }
  } finally {
    if (image && typeof image.close === 'function') image.close()
  }
}

/** Les outils du navigateur pour `reduirePhoto`. */
export function outilsDuNavigateur (win) {
  return {
    // `imageOrientation: 'from-image'` : une photo de téléphone prise en
    // portrait reste en portrait (orientation EXIF appliquée).
    decoder: (f) => win.createImageBitmap(f, { imageOrientation: 'from-image' }),
    toile: (l, h) => {
      const c = win.document.createElement('canvas')
      c.width = l; c.height = h
      return c
    }
  }
}

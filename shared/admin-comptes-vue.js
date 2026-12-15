// shared/admin-comptes-vue.js — LE RENDU DE LA LISTE DES COMPTES DU SUPER ADMIN
// Spec : docs/specs/spec-super-admin.md §8 (lot 2, téléphone). Doc :
// docs/kb/super-admin.md.
//
// ⚠ UN SEUL RENDU POUR LES DEUX ÉCRANS (règle « le mobile suit l'ordinateur ») :
// la ligne du tableau (ordinateur) et la carte (téléphone) lisent LES MÊMES
// formats, la même échappée et les mêmes règles d'affichage (« — » pour une
// lecture en échec, « Jamais » pour un fait, « indisponible » pour un CA
// illisible). Deux copies divergeraient : c'est ainsi qu'un écran finit par
// dire 0 € là où l'autre dit « indisponible ».
//
// ⚠ TOUT CE QUI VIENT D'UN HÔTE PASSE PAR `echapper` (e-mail, nom, téléphone,
// identifiant, canal). Les nombres (`biens`, `biens_archives`) sont calculés
// par le serveur.
//
// ⚠ L'ADRESSE DE LA PAGE ADMIN N'EST PAS ÉCRITE ICI (décision D3) : ce fichier
// est servi comme les autres ; seule la page l'importe.

export const echapper = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const date = (iso) => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}
export const dateHeure = (iso) => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null
    : d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
export const euros = (c) => (c === null || c === undefined) ? null
  : (c / 100).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' €'
export const idCourt = (id) => { const s = String(id || ''); return s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s }
const NOMS_CANAUX = { airbnb: 'Airbnb', booking: 'Booking', expedia: 'Expedia', vrbo: 'Vrbo' }
export const nomCanal = (o) => NOMS_CANAUX[o] || (String(o).charAt(0).toUpperCase() + String(o).slice(1))

const TIRET = '<span class="gris">—</span>'

// Les morceaux communs aux deux rendus.
function morceaux (c) {
  const canaux = c.canaux === null
    ? TIRET
    : (c.canaux.length
      ? `<div class="adm-canaux">${c.canaux.map(o => `<span class="adm-canal">${echapper(nomCanal(o))}</span>`).join('')}</div>`
      : '<span class="gris">Aucun</span>')
  // `null` + connexion inconnue = Auth illisible (« — ») ; `null` + connue =
  // jamais connecté, un FAIT (« Jamais »).
  const connexion = !c.connexion_connue ? TIRET
    : (c.derniere_connexion ? (echapper(dateHeure(c.derniere_connexion)) || TIRET) : '<span class="gris">Jamais</span>')
  // Un CA illisible n'est JAMAIS 0.
  const ca = c.ca_cents === null || c.ca_cents === undefined
    ? '<span class="gris" title="Lecture du CA en échec">indisponible</span>'
    : echapper(euros(c.ca_cents)) + (c.ca_partiel ? ' <span title="Partiel : des séjours n’ont pas de montant net">*</span>' : '')
  const nb = Number(c.biens_archives) || 0
  const archives = nb ? `<span class="petit">+ ${nb} archivé${nb > 1 ? 's' : ''}</span>` : ''
  const contact = c.contact ? `<a href="tel:${echapper(c.contact)}">${echapper(c.contact)}</a>` : TIRET
  return {
    canaux, connexion, ca, archives, contact,
    email: c.email ? echapper(c.email) : TIRET,
    fondateur: c.fondateur ? echapper(c.fondateur) : TIRET,
    // Une date illisible n'est pas une case vide (constat 3 de la review).
    creeLe: (c.cree_le && echapper(date(c.cree_le))) || TIRET,
    biens: String(Number(c.biens) || 0),
    id: echapper(c.id),
    idCourt: echapper(idCourt(c.id))
  }
}

/** Une ligne du tableau (ordinateur). */
export function ligneTableau (c) {
  const m = morceaux(c)
  return `<tr>
      <td><span class="id" title="${m.id}">${m.idCourt}</span></td>
      <th scope="row">${m.email}</th>
      <td>${m.fondateur}</td>
      <td>${m.contact}</td>
      <td>${m.creeLe}</td>
      <td>${m.connexion}</td>
      <td class="num">${m.biens}${m.archives}</td>
      <td>${m.canaux}</td>
      <td class="num">${m.ca}</td>
      <td><button type="button" class="btn btn--secondary" data-voir="${m.id}">Voir</button></td>
    </tr>`
}

/**
 * Une carte (téléphone) : les MÊMES informations que la ligne.
 * ⚠ Le montant tient dans UN élément : `.adm-carte__ca` est une colonne flex,
 * où le texte et l'astérisque du CA partiel seraient sinon deux lignes
 * (mesuré au banc à 390 px).
 */
export function carte (c, annee = '') {
  const m = morceaux(c)
  const titreCa = `CA ${echapper(annee)}`.trim()
  return `<article class="adm-carte">
      <div class="adm-carte__tete">
        <div class="adm-carte__qui"><strong>${m.email}</strong><span class="petit">${m.fondateur}</span></div>
        <div class="adm-carte__ca num"><span>${m.ca}</span><span class="petit">${titreCa}</span></div>
      </div>
      <dl class="adm-carte__infos">
        <div><dt>Contact</dt><dd>${m.contact}</dd></div>
        <div><dt>Biens</dt><dd>${m.biens}${m.archives}</dd></div>
        <div><dt>Créé le</dt><dd>${m.creeLe}</dd></div>
        <div><dt>Dernière connexion</dt><dd>${m.connexion}</dd></div>
        <div><dt>Canaux actifs</dt><dd>${m.canaux}</dd></div>
        <div><dt>ID</dt><dd><span class="id" title="${m.id}">${m.idCourt}</span></dd></div>
      </dl>
      <button type="button" class="btn btn--secondary btn--block" data-voir="${m.id}">Voir le compte</button>
    </article>`
}

/** Les totaux de la liste visible, communs au pied du tableau et au résumé des cartes. */
export function totaux (visibles) {
  const n = visibles.length
  const biens = visibles.reduce((s, c) => s + (Number(c.biens) || 0), 0)
  const caInconnu = visibles.some(c => c.ca_cents === null || c.ca_cents === undefined)
  const ca = visibles.reduce((s, c) => s + (Number(c.ca_cents) || 0), 0)
  return {
    comptes: `${n} compte${n > 1 ? 's' : ''}`,
    biens: `${biens}`,
    // « au moins » : un CA illisible ne s'additionne pas comme un zéro.
    ca: `${caInconnu ? 'au moins ' : ''}${echapper(euros(ca))}`
  }
}

export function piedTableau (visibles) {
  const t = totaux(visibles)
  return `<tr>
      <td></td><th scope="row">${t.comptes}</th>
      <td></td><td></td><td></td><td></td>
      <td class="num">${t.biens}</td><td></td>
      <td class="num">${t.ca}</td><td></td>
    </tr>`
}

export function resumeCartes (visibles) {
  const t = totaux(visibles)
  return `${t.comptes} · ${t.biens} bien${t.biens === '1' || t.biens === '0' ? '' : 's'} · CA ${t.ca}`
}

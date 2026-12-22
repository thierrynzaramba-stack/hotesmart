// shared/bande-jours.js — LA bande de dates des plannings (mois + jours),
// factorisée à la demande de Thierry (recette du 13 octobre 2026) : le
// Calendrier est la référence visuelle, la page Ménages en REPREND le
// composant au lieu de l'imiter. Deux copies divergeraient (règle CLAUDE.md).
//
// Classes rendues : cal-bande__mois + cal-bande__mois--debut (UNE cellule par
// mois, étalée sur ses jours), cal-bande__mois-nom (le nom, collant),
// cal-bande__jour, cal-we / cal-we--debut / cal-we--fin (liserés week-end),
// cal-auj (aujourd'hui). Les deux lignes DOIVENT vivre dans un conteneur GRID
// à colonnes de même largeur (`.cal-bande__l`, 46 px) : la cellule d'un mois
// porte `grid-column: span N`, qui n'aligne rien en flex.

// La règle du marquage week-end, UNE fois (décision du 30 septembre :
// trois copies avaient divergé).
export function classesWE (jourSemaine) {
  return (jourSemaine === 0 || jourSemaine === 6)
    ? ' cal-we' + (jourSemaine === 6 ? ' cal-we--debut' : ' cal-we--fin') : ''
}

// ⚠ UNE CELLULE PAR MOIS, ÉTALÉE SUR SES JOURS — PAS UNE PAR JOUR (demande de
// Thierry, 22 décembre 2026). Le nom du mois n'était écrit qu'au-dessus du
// PREMIER jour : dès qu'on faisait défiler vers la droite, il sortait de
// l'écran, et au téléphone on ne savait plus dans quel mois on était.
// Désormais le mois occupe toutes ses colonnes (`grid-column: span N`) et son
// nom vit dans `.cal-bande__mois-nom`, COLLANT au bord de départ (ui.css) : il
// suit le défilement tant que son mois est à l'écran, et le mois suivant le
// pousse en arrivant. Le collant ne peut pas sortir de sa cellule — c'est ce
// qui fait la poussée, et c'est pourquoi la cellule doit couvrir le mois.
// La somme des N vaut toujours `jours.length` : les colonnes restent alignées
// sur la ligne des jours.
export function bandeJoursHtml ({ jours, langue, aujourdhui, esc }) {
  const fmtMois = new Intl.DateTimeFormat(langue, { month: 'long', year: 'numeric' })
  const fmtJour = new Intl.DateTimeFormat(langue, { weekday: 'narrow' })
  const blocs = []
  let bande = ''
  for (const iso of jours) {
    const d = new Date(iso + 'T12:00:00')
    const m = iso.slice(0, 7)
    const dernier = blocs[blocs.length - 1]
    if (dernier && dernier.m === m) dernier.n++
    else blocs.push({ m, n: 1, nom: fmtMois.format(d) })
    bande += `<span class="cal-bande__jour${classesWE(d.getDay())}${iso === aujourdhui ? ' cal-auj' : ''}">${esc(fmtJour.format(d))}<b>${d.getDate()}</b></span>`
  }
  const mois = blocs.map(b =>
    `<span class="cal-bande__mois cal-bande__mois--debut" style="grid-column: span ${b.n}"><span class="cal-bande__mois-nom">${esc(b.nom)}</span></span>`
  ).join('')
  return { mois, jours: bande }
}

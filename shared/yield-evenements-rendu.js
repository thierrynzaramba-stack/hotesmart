// shared/yield-evenements-rendu.js — LE RENDU DE « CE QUI FAIT BOUGER VOS PRIX ».
// Lot 4 du chantier, sous-lot 4a : étape 2 (la lecture), étape 3 (les gestes).
// Spec : docs/specs/spec-yf-ecran-evenements.md §4, §5, §6, §9, §12 à §14.
// La page : apps/yield/evenements.html. Les données : GET /api/ecran/evenements.
//
// ⚠ FONCTIONS PURES : ni réseau, ni horloge, ni DOM. Elles reçoivent la réponse
// de l'appel d'écran et rendent du HTML. Les tests les appellent directement.
//
// ⚠ AUCUN CALCUL DE PRIX NI DE POSITION ICI. Le niveau et le prix de chaque
// nuit viennent du serveur (`prixDeLaNuit`, la porte du moteur) ; la position
// de chaque nuit aussi (`positions`, `week_ends`). Ce module RANGE et MONTRE.
//
// ⚠ RÈGLES V5 : aucun hexa, aucun texte en dur (tout passe par `t`), et le
// niveau colore la PASTILLE ou la CASE, jamais la ligne (règle 1 de Thierry) ;
// le CHIFFRE du niveau est toujours écrit (règle 2) : « 3 · Haut ».

import { titreFerie, titrePont, titreWeekEnd } from './yield-libelles-feries.js'
import { nomVacances, nomCourtVacances, nomCommercial } from './yield-noms-moteur.js'
import { familleSource, estOffline, LIBELLE_CANAL } from './calendrier-resa.js'

// ⚠ LES NOMS DU MOTEUR (lib/yield/suggestion.js, `NIVEAUX`), recopiés parce
// qu'un module du navigateur ne lit pas le serveur — et un test exige l'égalité.
export const NIVEAUX = ['Base', 'Moyen', 'Haut', 'Très haut', 'Exceptionnel']
export const rangNiveau = nom => NIVEAUX.indexOf(nom)

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']
const JOUR_MS = 86400000

const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const enMs = iso => Date.parse(`${iso}T00:00:00Z`)
const versIso = ms => new Date(ms).toISOString().slice(0, 10)
const decaler = (iso, n) => versIso(enMs(iso) + n * JOUR_MS)
// 0 = lundi … 6 = dimanche
const jourSemaine = iso => (new Date(enMs(iso)).getUTCDay() + 6) % 7
// Une date ISO lue comme un jour LOCAL, pour l'afficher (I18n.date).
const dateLocale = iso => { const [a, m, j] = iso.split('-').map(Number); return new Date(a, m - 1, j) }

/** « 3 · Haut » — le chiffre d'abord, toujours (règle 2). */
export function etiquetteNiveau (nom, t) {
  const i = rangNiveau(nom)
  return i < 0 ? '' : `${i + 1} · ${t('yfe.niveau_' + (i + 1))}`
}
/** La classe de la pastille d'un niveau (shared/yield-evenements.css). */
export const classeNiveau = nom => (rangNiveau(nom) < 0 ? 'yfe-niv' : `yfe-niv yfe-niv--${rangNiveau(nom) + 1}`)

/**
 * Le nom affiché d'un événement : le nom brut du serveur, composé selon son type.
 * ⚠ EN FRANÇAIS, LES FÉRIÉS PASSENT PAR LA TABLE (`shared/yield-libelles-feries.js`,
 * décision de Thierry du 2 novembre 2026 : « 11 novembre », « Pont de
 * l’Ascension », « Week-end de Pâques », jamais « Week-end du Armistice 1918 »).
 * ⚠ ET DANS LA LANGUE DE L'HÔTE DEPUIS LE LOT 3c (décision de Thierry du
 * 20 décembre 2026, « avec les noms ») : hors du français, la MÊME table passe
 * par le dictionnaire (« Ascension bridge day », « Puente de la Ascensión »),
 * comme les vacances (« Christmas holidays ») et les dates commerciales
 * (« Valentine’s Day »). Un nom que la table ne connaît pas garde la
 * composition i18n d'avant (« Bridge day — … »). En français, le rendu ne
 * dépend d'aucun dictionnaire : la table seule, comme avant.
 */
export function nomEvenement (e, t, francais = false) {
  const nom = e.nom || e.cle
  const tr = francais ? null : t
  if (e.type === 'vacances_zone') return t('yfe.nom_vacances_zone', { nom: nomVacances(nom, tr) })
  if (e.type === 'vacances_autre') return t('yfe.nom_vacances_autre', { nom: nomVacances(nom, tr) })
  if (e.type === 'ferie') return titreFerie(e.nom, tr) || nom
  if (e.type === 'pont') return titrePont(e.nom, tr) || t('yfe.nom_pont', { nom })
  if (e.type === 'week_end_prolonge') return (e.nom ? titreWeekEnd(e.nom, francais ? null : t) : null) || t('yfe.nom_week_end_prolonge', { nom })
  if (e.type === 'commercial') return nomCommercial(e.cle || e.segment, nom, tr)
  return nom
}

/** Les nuits de la réponse, rangées par date. */
export const indexerNuits = nuits => new Map((nuits || []).map(n => [n.date, n]))

// Le niveau le plus fréquent d'une liste ; à égalité, le plus haut.
function modeNiveau (noms) {
  const compte = new Map()
  for (const n of noms) if (rangNiveau(n) >= 0) compte.set(n, (compte.get(n) || 0) + 1)
  let meilleur = null
  for (const [n, c] of compte) {
    if (!meilleur || c > compte.get(meilleur) || (c === compte.get(meilleur) && rangNiveau(n) > rangNiveau(meilleur))) meilleur = n
  }
  return meilleur
}

/**
 * LE TITRE D'UNE PÉRIODE = SON NIVEAU, RÉGLAGES PAR NUIT COMPRIS (spec §6 :
 * l'ancien écran calculait le titre sans les nuits posées à la main).
 * Le week-end, ce sont les nuits de vendredi et de samedi (registre §3).
 * @returns { semaine, weekend, max, regle } — `regle` : une nuit de l'événement
 *          ou de son rayonnement porte un réglage de CET événement.
 */
export function resumeEvenement (e, idx) {
  const semaine = []
  const weekend = []
  let max = null
  for (const d of e.nuits || []) {
    const n = idx.get(d)
    if (!n || rangNiveau(n.niveau) < 0) continue
    const j = jourSemaine(d)
    ;(j === 4 || j === 5 ? weekend : semaine).push(n.niveau)
    if (max === null || rangNiveau(n.niveau) > rangNiveau(max)) max = n.niveau
  }
  const regle = (e.positions || []).some(p => { const n = idx.get(p.date); return !!(n && n.regle && n.regle.cle === e.cle) })
  return { semaine: modeNiveau(semaine), weekend: modeNiveau(weekend), max, regle }
}

/** Les mois de la fenêtre (le 13e partiel compris), placés en % de la frise. */
export function moisDeLaFenetre (fenetre) {
  const total = (enMs(fenetre.fin) - enMs(fenetre.debut)) / JOUR_MS + 1
  const out = []
  let cur = `${fenetre.debut.slice(0, 7)}-01`
  while (cur <= fenetre.fin) {
    const [a, m] = cur.split('-').map(Number)
    const suivant = versIso(Date.UTC(a, m, 1))
    const d0 = cur < fenetre.debut ? fenetre.debut : cur
    out.push({ cle: cur.slice(0, 7), date: dateLocale(cur), gauche: (enMs(d0) - enMs(fenetre.debut)) / JOUR_MS / total * 100 })
    cur = suivant
  }
  return out
}

// ─── LA FRISE (spec §18, décision de Thierry du 29 novembre 2026) ───────────
//
// ⚠ ELLE SE DESSINE EN PIXELS, PAS EN POURCENTS : mesuré en production le
// 29 novembre 2026 (La bulle, 1 066 px), 27 barres sur 34 faisaient 13 px et
// n'écrivaient qu'une ou deux lettres de leur nom. La largeur de la frise
// décide donc de ce qui s'écrit : le nom s'il tient, sinon le chiffre du niveau.
// Sans largeur connue (premier rendu, jsdom), on suppose `LARGEUR_PAR_DEFAUT`.
export const LARGEUR_PAR_DEFAUT = 1000
// Une barre d'une ou deux nuits devient une pastille : assez large pour un
// chiffre (le minimum d'avant était 13 px). 16 et pas 20 : décembre porte
// cinq dates en quinze jours (vacances, deux réveillons, Noël, 1er janvier),
// et à 20 px elles s'empilaient sur quatre couloirs dès 1 066 px — mesuré sur
// le banc : 16 px → trois couloirs à partir de 1 000 px.
export const PASTILLE_PX = 16
const ECART_PX = 2
// Ce que la barre prend autour de son texte (feuille : `padding: 0 6px`).
const MARGE_BARRE_PX = 12
// Entre deux noms de mois, et le retrait du nom dans son mois (feuille).
const ECART_MOIS_PX = 8
const RETRAIT_MOIS_PX = 6

/**
 * La largeur ESTIMÉE d'un texte, quand la page ne peut pas la mesurer (jsdom,
 * ou un appel sans page). La page mesure les vrais caractères avec une sonde.
 * `genre` : 'barre' (11 px, demi-gras) ou 'mois' (12 px, medium).
 */
export function estimerLargeur (texte, genre = 'barre') {
  return String(texte == null ? '' : texte).length * (genre === 'mois' ? 7 : 6.6)
}

// ⚠ UNE OCCASION = UN FÉRIÉ, SON PONT, SON WEEK-END PROLONGÉ (§18.1, point 1).
// Ils portent le même férié dans leur clé (`ferie:victoire_1945`,
// `pont:pont_victoire_1945`, `week_end_prolonge:victoire_1945`) et se suivent
// à quelques jours. Le « pont » du calendrier SCOLAIRE (`vacances_zone`) est un
// autre objet : il garde sa barre.
const TYPES_OCCASION = new Set(['ferie', 'pont', 'week_end_prolonge'])
const ferieDe = e => String(e.cle || '').split(':').slice(1).join(':').replace(/^pont_/, '')
// Une fenêtre de treize mois peut porter deux fois le même férié (11 novembre
// 2026 et 2027) : seuls des membres à moins d'une semaine se regroupent.
const JOURS_MAX_ENTRE_MEMBRES = 7

/**
 * Les OCCASIONS de la frise : les événements pris en compte, le férié, son
 * pont et son week-end prolongé réunis. `ancre` = ce qu'ouvre un clic : le
 * férié, à défaut le premier membre.
 */
export function occasionsDeLaFrise (evenements) {
  const actifs = [...(evenements || [])].filter(x => x.actif).sort((a, b) => a.debut.localeCompare(b.debut) || a.fin.localeCompare(b.fin))
  const out = []
  const ouvertes = new Map()
  for (const e of actifs) {
    const cle = TYPES_OCCASION.has(e.type) ? ferieDe(e) : null
    const o = cle ? ouvertes.get(cle) : null
    if (o && enMs(e.debut) <= enMs(o.fin) + JOURS_MAX_ENTRE_MEMBRES * JOUR_MS) {
      o.membres.push(e)
      if (e.fin > o.fin) o.fin = e.fin
      if (e.type === 'ferie' && o.ancre.type !== 'ferie') o.ancre = e
      continue
    }
    const neuve = { membres: [e], debut: e.debut, fin: e.fin, ancre: e }
    out.push(neuve)
    if (cle) ouvertes.set(cle, neuve)
  }
  return out
}

/**
 * LA FRISE : une barre par OCCASION prise en compte, placée au jour près, sur
 * des couloirs qui ne se chevauchent pas. Couleur = le niveau le plus haut de
 * ses nuits (la maquette), et d'une occasion, le plus haut de ses membres.
 * `largeur` : celle de la frise en pixels.
 * `b.e` est l'événement qu'ouvre la barre (l'ancre) ; `b.membres`, ce qu'elle
 * couvre.
 */
export function barresDeLaFrise (evenements, idx, fenetre, { largeur } = {}) {
  const L = largeur > 0 ? largeur : LARGEUR_PAR_DEFAUT
  const total = (enMs(fenetre.fin) - enMs(fenetre.debut)) / JOUR_MS + 1
  const couloirs = []
  const out = []
  for (const o of occasionsDeLaFrise(evenements)) {
    const a = Math.max(0, (enMs(o.debut) - enMs(fenetre.debut)) / JOUR_MS)
    const b = Math.min(total, (enMs(o.fin) - enMs(fenetre.debut)) / JOUR_MS + 1)
    if (b <= 0 || a >= total) continue
    // ⚠ LA FIN D'UNE BARRE EST CELLE QU'ON DESSINE, PAS CELLE DES NUITS : une
    // date d'une nuit s'élargit en pastille pour rester lisible et touchable,
    // et c'est cette largeur qui doit tenir le couloir (sinon l'Ascension et la
    // Victoire 1945, à deux jours l'une de l'autre, se recouvraient).
    const largeurPx = Math.min(L, Math.max(PASTILLE_PX, (b - a) / total * L))
    // ⚠ UNE PASTILLE ÉLARGIE NE DÉBORDE PAS À DROITE : la Toussaint, dernière
    // date de la fenêtre, sortait de la frise au téléphone (310 + 20 > 320 px).
    const gauchePx = Math.max(0, Math.min(a / total * L, L - largeurPx))
    let c = couloirs.findIndex(fin => fin <= gauchePx)
    if (c < 0) { c = couloirs.length; couloirs.push(0) }
    couloirs[c] = gauchePx + largeurPx + ECART_PX
    let niveau = null
    for (const m of o.membres) {
      const n = resumeEvenement(m, idx).max
      if (n && (niveau === null || rangNiveau(n) > rangNiveau(niveau))) niveau = n
    }
    out.push({ e: o.ancre, membres: o.membres, couloir: c, gauche: gauchePx / L * 100, largeur: largeurPx / L * 100, largeurPx, niveau })
  }
  return { barres: out, couloirs: couloirs.length }
}

/** Les événements rangés par mois de leur première nuit dans la fenêtre. */
export function groupesParMois (evenements, fenetre, filtre = 'tous') {
  const groupes = new Map()
  for (const e of evenements) {
    if (filtre !== 'tous' && e.famille !== filtre) continue
    const d = e.debut < fenetre.debut ? fenetre.debut : e.debut
    const cle = d.slice(0, 7)
    if (!groupes.has(cle)) groupes.set(cle, [])
    groupes.get(cle).push(e)
  }
  return [...groupes.entries()].sort((x, y) => x[0].localeCompare(y[0]))
    .map(([cle, liste]) => ({ cle, date: dateLocale(`${cle}-01`), evenements: liste }))
}

/** La zone AFFICHÉE de chaque côté : la largeur posée, 0 sans largeur. */
export function largeurAffichee (e) {
  const l = e.largeur || {}
  return { avant: Number.isInteger(l.avant) ? l.avant : 0, apres: Number.isInteger(l.apres) ? l.apres : 0 }
}

/** Les week-ends de la zone affichée (rang ≤ largeur de leur côté). */
export function weekEndsAffiches (e) {
  const l = largeurAffichee(e)
  return (e.week_ends || []).filter(w => w.rang <= (w.zone === 'avant' ? l.avant : l.apres))
}

/**
 * LE CALENDRIER D'UN ÉVÉNEMENT OUVERT : des semaines entières, lundi →
 * dimanche (la maquette). Il montre les nuits de l'événement, les week-ends de
 * la zone AFFICHÉE (la largeur posée ; sans largeur, aucun), et toute nuit
 * réglée par cet événement au-delà de la zone — la décision A du 7 novembre
 * 2026 interdit qu'un prix réglé soit hors de la vue de l'hôte.
 * @returns [{ debut, fin, jours: [{ date, zone, nuit }] }]
 *   zone : 'evenement' | 'rayonnement' | 'hors_zone' | 'hors'
 */
export function semainesDeLEvenement (e, idx) {
  const { avant, apres } = largeurAffichee(e)
  const dedans = new Set(e.nuits || [])
  const zoneDe = new Map()
  for (const w of e.week_ends || []) {
    const affiche = w.rang <= (w.zone === 'avant' ? avant : apres)
    for (const d of w.nuits) zoneDe.set(d, affiche ? 'rayonnement' : 'hors_zone')
  }
  const montrees = [...dedans]
  for (const [d, z] of zoneDe) {
    const n = idx.get(d)
    if (z === 'rayonnement' || (n && n.regle && n.regle.cle === e.cle)) montrees.push(d)
  }
  if (!montrees.length) return []
  montrees.sort()
  let debut = decaler(montrees[0], -2)
  let fin = decaler(montrees[montrees.length - 1], 2)
  debut = decaler(debut, -jourSemaine(debut))
  fin = decaler(fin, 6 - jourSemaine(fin))
  const semaines = []
  for (let lundi = debut; lundi <= fin; lundi = decaler(lundi, 7)) {
    const jours = []
    for (let i = 0; i < 7; i++) {
      const date = decaler(lundi, i)
      const zone = dedans.has(date) ? 'evenement' : (zoneDe.get(date) || 'hors')
      jours.push({ date, zone, nuit: idx.get(date) || null })
    }
    semaines.push({ debut: lundi, fin: decaler(lundi, 6), jours })
  }
  return semaines
}

/** Le libellé d'une ligne de réglage par position (« le 2e samedi »…). */
export function libellePosition (l, t, jourLong) {
  if (l.nuit) return t('yfe.pos_nuit_' + l.nuit)
  const jour = l.jour ? jourLong(l.jour) : null
  if (l.zone === 'evenement') return l.rang && jour ? t('yfe.pos_evenement', { rang: l.rang, jour }) : t('yfe.pos_tout')
  const sens = l.zone === 'avant' ? 'avant' : 'apres'
  if (!l.rang) return t('yfe.pos_' + sens + '_sans_rang')
  return jour ? t('yfe.pos_' + sens + '_jour', { rang: l.rang, jour }) : t('yfe.pos_' + sens, { rang: l.rang })
}

// ─── Les gestes (étape 3) ───────────────────────────────────────────────────
//
// ⚠ LA PAGE NE CALCULE AUCUNE POSITION, ET AUCUNE PRÉCISION DE LIGNE. Elle
// renvoie les positions que le serveur lui a données (`positions[]`,
// `week_ends[]`), et pour retirer elle choisit parmi les lignes que le serveur
// dit couvrir chaque nuit (`positions[].lignes`, de la plus précise à la plus
// large — `couvrirLesPositions`). Le compte « N nuits vont changer de prix »
// vient du serveur (`PUT … simuler`) : la page ne le devine jamais.

/** = `POSITIONS_PAR_GESTE` de `api/yield-evenements.js` (un test exige l'égalité). */
export const POSITIONS_PAR_GESTE = 120
/** « Rendue au calcul » : une ligne qui arrête la recherche (lib/yield/positions.js). */
export const CALCUL = 'calcul'

const vide = v => v === undefined || v === null || v === ''
/** La clé d'une position — le format de `cleDePosition` (lib/yield/simuler-positions.js) ; un test exige l'égalité. */
export const cleDePosition = p => [p.evenement, p.zone, vide(p.rang) ? '' : Number(p.rang), p.jour || '', p.nuit || ''].join('|')
const positionDe = (evenement, p) => ({
  evenement, zone: p.zone, rang: vide(p.rang) ? null : Number(p.rang), jour: p.jour || null, nuit: p.nuit || null
})

/** Les positions de l'événement, par date. */
export const positionsParDate = e => new Map((e.positions || []).map(p => [p.date, p]))

/**
 * Les deux sélections larges (spec §4) : « tout l'événement » = ses nuits ;
 * « tout le rayonnement » = les nuits des week-ends de la zone AFFICHÉE.
 */
export function selectionTout (e, quoi) {
  if (quoi === 'evenement') return (e.positions || []).filter(p => p.zone === 'evenement').map(p => p.date)
  return weekEndsAffiches(e).flatMap(w => w.nuits)
}

/**
 * LE GESTE « DONNER UN NIVEAU » : les positions à écrire.
 * - une nuit → SA position (« le 2e samedi », `nuit: date`) : la plus précise
 *   qui soit, donc aucune ligne de l'événement ne la bat ;
 * - un week-end du rayonnement choisi EN ENTIER (ses deux nuits) → une ligne `{ zone, rang }`
 *   (spec §4 : « une ligne par week-end », jamais un joker). Les lignes d'une
 *   nuit de ce week-end se retirent dans le même geste : elles battraient la
 *   ligne du week-end, et l'hôte a choisi tout le week-end.
 * ⚠ « tout l'événement » = une ligne PAR NUIT (Q2, B) : c'est le cas général.
 * @param lignes `reglages_position.lignes` — pour ne retirer qu'une ligne qui existe
 */
export function operationsPourNiveau (e, choix, niveau, lignes = []) {
  const parDate = positionsParDate(e)
  const posees = new Set((lignes || []).map(cleDePosition))
  const ops = new Map()
  const poser = (pos, n) => ops.set(cleDePosition(pos), { ...pos, niveau: n })
  const faites = new Set()
  for (const w of e.week_ends || []) {
    // ⚠ UN WEEK-END COUPÉ (une seule nuit : l'événement commence un samedi)
    // s'écrit par sa nuit : une ligne de week-end prendrait aussi, une autre
    // année, la nuit que l'hôte n'a pas vue (même raison que Q2, B).
    if (w.nuits.length < 2 || !w.nuits.every(d => choix.has(d))) continue
    const weekEnd = positionDe(e.cle, { zone: w.zone, rang: w.rang })
    poser(weekEnd, niveau)
    for (const d of w.nuits) {
      faites.add(d)
      const p = parDate.get(d)
      // La ligne de CETTE nuit, si elle est posée : dans le rayonnement, la
      // seule qui batte celle du week-end (une ligne sans rang n'agit pas).
      if (p) {
        const exacte = positionDe(e.cle, p)
        if (cleDePosition(exacte) !== cleDePosition(weekEnd) && posees.has(cleDePosition(exacte))) poser(exacte, null)
      }
    }
  }
  for (const d of [...choix].sort()) {
    const p = parDate.get(d)
    if (p && !faites.has(d)) poser(positionDe(e.cle, p), niveau)
  }
  return [...ops.values()]
}

/**
 * LE GESTE « REMETTRE EN AUTOMATIQUE » : chaque nuit choisie revient au
 * calcul, et AUCUNE autre ne change — ni dans cette occurrence, ni une autre
 * année (une ligne de position vaut chaque année).
 * Pour chaque nuit, les lignes de l'événement qui la couvrent, de la plus
 * précise à la plus large (`positions[].lignes`, par le serveur) :
 * - la ligne de SA position (« le 2e samedi ») se retire : elle ne désigne
 *   que cette position, d'une année à l'autre ;
 * - la ligne d'un week-end du rayonnement se retire si ses DEUX nuits sont
 *   choisies — l'hôte a choisi tout le week-end ;
 * - toute ligne PLUS LARGE (le week-end dont une nuit seulement est choisie,
 *   « toutes les nuits », « tous les samedis ») reste : elle décide d'autres
 *   nuits, cette année ou une autre (constat de review : « tout l'événement »
 *   des Salons de mars retirait la ligne, et le jeudi d'octobre — position
 *   absente en mars — perdait son niveau). La nuit est rendue au calcul par SA
 *   position (`calcul`), comme Q2, B le veut pour un niveau ;
 * - une ligne « au calcul » rencontrée : la nuit y est déjà ;
 * - enfin, si un AUTRE événement reprendrait la nuit (`relais`), elle est
 *   rendue au calcul par sa position ici — sinon retirer le réveillon
 *   donnait le 24 aux vacances de Noël, et l'hôte croyait l'inverse. Quand
 *   un autre événement PASSE AVANT (`devant`), rien de ce qu'on écrit ici ne
 *   s'appliquerait : la page le dit (`nuitsTenuesAilleurs`).
 * @param lignes `reglages_position.lignes` (id → evenement, zone, rang, jour, nuit, niveau)
 */
export function operationsPourRetrait (e, choix, lignes) {
  const parDate = positionsParDate(e)
  const parId = new Map((lignes || []).map(l => [l.id, l]))
  const weekEndsChoisis = new Set((e.week_ends || [])
    .filter(w => w.nuits.length === 2 && w.nuits.every(d => choix.has(d)))
    .map(w => cleDePosition(positionDe(e.cle, { zone: w.zone, rang: w.rang }))))
  const ops = new Map()
  for (const d of [...choix].sort()) {
    const p = parDate.get(d)
    if (!p) continue
    const exacte = positionDe(e.cle, p)
    const kExacte = cleDePosition(exacte)
    let auCalcul = false
    let tenue = false
    for (const id of p.lignes || []) {
      const l = parId.get(id)
      if (!l) continue
      if (l.niveau === CALCUL) { auCalcul = true; break }
      const k = cleDePosition(positionDe(e.cle, l))
      if (k === kExacte || weekEndsChoisis.has(k)) { ops.set(k, { ...positionDe(e.cle, l), niveau: null }); continue }
      tenue = true
      break
    }
    if (auCalcul) continue
    if (tenue || (p.relais && !p.devant)) ops.set(kExacte, { ...exacte, niveau: CALCUL })
  }
  return [...ops.values()]
}

/**
 * LES NUITS CHOISIES QU'UN AUTRE ÉVÉNEMENT RÈGLE ET QUI PASSE AVANT (`devant`,
 * par le serveur) : ni un niveau ni « automatique » posé ici ne s'y
 * appliquerait. L'éditeur les nomme, avec l'événement qui les tient.
 * @returns [{ date, cle, auCalcul }]
 */
export function nuitsTenuesAilleurs (e, choix, idx = null) {
  const parDate = positionsParDate(e)
  // `auCalcul` : l'autre événement la tient « au calcul » — elle est déjà en
  // automatique (constat de la re-review : la page disait de l'y remettre).
  const auCalcul = d => { const n = idx && typeof idx.get === 'function' ? idx.get(d) : null; return !!(n && n.regle && n.regle.niveau === CALCUL) }
  return [...choix].sort().map(d => parDate.get(d)).filter(p => p && p.devant).map(p => ({ date: p.date, cle: p.devant, auCalcul: auCalcul(p.date) }))
}

/** Retirer UNE ligne (une ligne sans nuit, ou sans événement cette année). */
export const operationsPourLigne = l => [{ ...positionDe(l.evenement, l), niveau: null }]

/** « 3 nuits, du 19 déc. au 21 déc. » — ce que l'éditeur annonce du choix. */
export function resumeDuChoix (choix, fmt) {
  const dates = [...choix].sort()
  if (!dates.length) return ''
  const opts = { day: 'numeric', month: 'short' }
  const n = fmt.t('yfe.nuits', { n: dates.length })
  return dates.length === 1
    ? `${n} · ${fmt.date(dateLocale(dates[0]), { weekday: 'long', ...opts })}`
    : `${n} · ${fmt.t('yfe.dates', { debut: fmt.date(dateLocale(dates[0]), opts), fin: fmt.date(dateLocale(dates[dates.length - 1]), opts) })}`
}

/**
 * CE QUE LE GESTE CHANGERAIT, en une phrase — la réponse de `simuler` (lot 2c).
 * ⚠ SUR UN BIEN NON PILOTÉ, AUCUN MOT SUR L'ENVOI AU CANAL (observation de la
 * recette 2c, spec §4) ; sur une ouverture illisible, on ne promet rien.
 */
export function effetDuGeste (apercu, fmt, { retrait = false } = {}) {
  const c = (apercu && apercu.confirmation) || {}
  const out = []
  if (!c.pilote) out.push(fmt.t('yfe.effet_non_pilote'))
  else if (c.ouverture_inconnue) out.push(fmt.t('yfe.effet_ouverture_inconnue'))
  else if (c.nuits > 0) {
    const opts = { day: 'numeric', month: 'long' }
    // ⚠ PAS DE TEXTE DANS LES BRANCHES D'UN PLURIEL (le socle i18n ne lit qu'un
    // niveau d'accolades) : « à 120 € » et « toutes à 120 € » sont deux clés.
    const prix = c.min == null ? fmt.t('yfe.prix_non_calculable')
      : c.min !== c.max ? fmt.t('yfe.effet_prix_de_a', { min: fmt.money(c.min), max: fmt.money(c.max) })
        : fmt.t(c.nuits > 1 ? 'yfe.effet_prix_toutes' : 'yfe.effet_prix_une', { prix: fmt.money(c.min) })
    out.push(c.du && c.du === c.au
      ? fmt.t('yfe.effet_une_nuit', { du: fmt.date(dateLocale(c.du), opts), prix })
      : fmt.t('yfe.effet_nuits', { n: c.nuits, du: fmt.date(dateLocale(c.du), opts), au: fmt.date(dateLocale(c.au), opts), prix }))
    // Singulier pour une nuit (promis au chef de file le 10 novembre 2026).
    out.push(fmt.t('yfe.effet_envoi', { n: c.nuits }))
  } else out.push(fmt.t(retrait ? 'yfe.effet_aucune_retrait' : 'yfe.effet_aucune'))
  const sansNuit = ((apercu && apercu.sans_nuit) || []).length
  if (sansNuit) out.push(fmt.t('yfe.effet_sans_nuit', { n: sansNuit }))
  return out
}

/** Ce que dit la page après l'enregistrement — `envoi` ne parle que d'un bien piloté. */
export function phraseEnregistre (reponse, fmt) {
  const c = (reponse && reponse.confirmation) || {}
  if (!c.pilote || c.ouverture_inconnue || !(c.nuits > 0)) return fmt.t('yfe.enregistre')
  return fmt.t(reponse.envoi === 'passage_quotidien' ? 'yfe.enregistre_quotidien' : 'yfe.enregistre_5min')
}

// ─── Le HTML ────────────────────────────────────────────────────────────────
//
// `fmt` : { t, money(n), date(Date, opts), heure(Date), francais (bool),
//           motif(code) → { titre, quoi } | null }
// ⚠ `motif` traduit les codes du moteur par sa table (`shared/yield-motifs.js`,
// dérivée du moteur et testée) — en français seulement ; ailleurs il rend `null`
// et la page dit « non calculable » sans plus. « Un `null` dit pourquoi » est
// la règle de YieldFlow (docs/kb/restitution-yield.md).

const nomDe = (e, fmt) => nomEvenement(e, fmt.t, fmt.francais)
const motifDe = (code, fmt) => (code && typeof fmt.motif === 'function' ? fmt.motif(code) : null)
const prixOuMotif = (p, fmt) => (p != null ? fmt.money(p) : fmt.t('yfe.prix_non_calculable'))

export function rendreLegende (niveaux, motif, fmt) {
  // ⚠ CALCUL EN PANNE : LA LÉGENDE SE TAIT (review de l'étape 4, constat 2).
  // L'alerte de la page dit déjà la panne ; la phrase générique ci-dessous
  // (« pas encore assez de nuits vendues ») en donnerait une fausse cause.
  if (motif === 'calcul_impossible') return ''
  if (!niveaux || !niveaux.length) {
    const m = motifDe(motif, fmt)
    return `<p class="yfe-alerte">${esc(fmt.t('yfe.niveaux_non_calculables'))}${m ? ' ' + esc(m.quoi) : ''}</p>`
  }
  return niveaux.map(n => `<span class="${classeNiveau(n.nom)} yfe-niv--legende">${esc(etiquetteNiveau(n.nom, fmt.t))} <span class="yfe-niv__prix num">${esc(fmt.money(n.prix))}</span></span>`).join('')
}

/**
 * LES NOMS DES MOIS QUI TIENNENT (§18.1, point 5). De gauche à droite, un mois
 * s'écrit s'il ne chevauche pas le précédent ; un mois PARTIEL (premier ou
 * dernier) seulement si son nom tient dans sa propre largeur — mesuré le
 * 29 novembre 2026 : le premier mois faisait un jour, et « nov. 2026 »
 * s'écrivait sur « déc. ».
 * ⚠ L'ANNÉE SUR LE PREMIER MOIS ÉCRIT, SUR LE PREMIER ÉCRIT DE CHAQUE ANNÉE ET
 * SUR LE DERNIER : treize mois portent deux fois « nov. », et sans l'année on
 * ne sait pas lequel est lequel. Au téléphone, la même règle espace les noms
 * d'elle-même (elle remplace le « un mois sur deux » de la feuille).
 */
export function etiquettesDesMois (fenetre, fmt, { largeur, mesure } = {}) {
  const L = largeur > 0 ? largeur : LARGEUR_PAR_DEFAUT
  const mesurer = typeof mesure === 'function' ? mesure : estimerLargeur
  const mois = moisDeLaFenetre(fenetre)
  const debutPartiel = fenetre.debut.slice(8) !== '01'
  const finPartiel = decaler(fenetre.fin, 1).slice(8) !== '01'
  const out = []
  let finPrecedente = -Infinity
  let anneePrecedente = null
  mois.forEach((m, i) => {
    const x = m.gauche / 100 * L
    const xSuivant = i < mois.length - 1 ? mois[i + 1].gauche / 100 * L : L
    const dernier = i === mois.length - 1
    const annee = m.cle.slice(0, 4)
    const avecAnnee = anneePrecedente === null || annee !== anneePrecedente || dernier
    const texte = fmt.date(m.date, avecAnnee ? { month: 'short', year: 'numeric' } : { month: 'short' })
    const fin = x + RETRAIT_MOIS_PX + mesurer(texte, 'mois')
    const partiel = (i === 0 && debutPartiel) || (dernier && finPartiel)
    // ⚠ UN MOIS PARTIEL LAISSE LA PLACE AU SUIVANT (review du 29 novembre
    // 2026) : un premier mois de 21 à 26 nuits dont le nom tenait tout juste
    // faisait taire le mois plein d'après — « nov. 2026 | janv. 2027 », sans
    // décembre, environ trois jours par mois puisque la fenêtre glisse.
    const chevauche = x < finPrecedente + ECART_MOIS_PX
    const tient = partiel ? (!chevauche && fin + ECART_MOIS_PX <= xSuivant && fin <= L) : (!chevauche && fin <= L)
    if (!tient) return
    out.push({ cle: m.cle, gauche: m.gauche, texte })
    finPrecedente = fin
    anneePrecedente = annee
  })
  return out
}

// ⚠ LE NOM D'UNE BARRE EST COURT, PARCE QU'IL DOIT TENIR DANS QUELQUES PIXELS.
// Les vacances perdent « Vacances de » (la maquette : « Noël », « Hiver ») ;
// le nom complet reste dans l'infobulle et le nom accessible. Le nom brut des
// vacances est celui du calendrier officiel, en français ; hors du français,
// le nom court connu vient du dictionnaire (« Christmas », « Navidad », lot 3c),
// et un nom inconnu garde la coupe d'avant.
const PREFIXE_VACANCES = /^vacances\s+(?:de\s+la\s+|de\s+l['’]\s*|des\s+|de\s+|d['’]\s*|du\s+)/i
function nomDeLaBarre (e, fmt) {
  if (e.type === 'vacances_zone' || e.type === 'vacances_autre') {
    const brut = String(e.nom || '')
    const court = brut.replace(PREFIXE_VACANCES, '')
    if (court && court !== brut) {
      const connu = fmt.francais ? null : nomCourtVacances(brut, fmt.t)
      const nom = connu || court.charAt(0).toUpperCase() + court.slice(1)
      return e.type === 'vacances_autre' ? fmt.t('yfe.frise_autre_zone', { nom }) : nom
    }
  }
  return nomDe(e, fmt)
}

/**
 * `opts.largeur` : la largeur de la frise en pixels ; `opts.mesure(texte,
 * genre)` : la largeur d'un texte (la page la mesure ; à défaut, estimée).
 */
export function rendreFrise (data, idx, ouvert, fmt, { largeur, mesure } = {}) {
  const L = largeur > 0 ? largeur : LARGEUR_PAR_DEFAUT
  const mesurer = typeof mesure === 'function' ? mesure : estimerLargeur
  const mois = moisDeLaFenetre(data.fenetre)
  const { barres, couloirs } = barresDeLaFrise(data.evenements || [], idx, data.fenetre, { largeur: L })
  const etiquettes = etiquettesDesMois(data.fenetre, fmt, { largeur: L, mesure: mesurer })
    .map(m => `<span class="yfe-frise__mois" style="inset-inline-start:${m.gauche.toFixed(3)}%">${esc(m.texte)}</span>`).join('')
  const traits = mois.map(m => `<span class="yfe-frise__trait" style="inset-inline-start:${m.gauche.toFixed(3)}%"></span>`).join('')
  const lignes = barres.map(b => {
    const id = idEvenement(b.e)
    // L'infobulle et le nom accessible disent TOUT : chaque membre d'une
    // occasion, puis le niveau, chiffre compris (règle 2).
    const noms = b.membres.map(m => nomDe(m, fmt)).join(', ')
    const etiquette = b.niveau ? `${noms} · ${etiquetteNiveau(b.niveau, fmt.t)}` : noms
    // ⚠ LE NOM S'IL TIENT, SINON LE CHIFFRE DU NIVEAU — jamais un nom coupé
    // (§18.1, point 2). Une barre sans niveau calculable n'écrit rien : son
    // nom est dans l'infobulle, et un tiret dirait un fait qui n'existe pas.
    const court = nomDeLaBarre(b.e, fmt)
    const tient = mesurer(court, 'barre') + MARGE_BARRE_PX <= b.largeurPx
    const rang = rangNiveau(b.niveau)
    const texte = tient ? court : (rang >= 0 ? String(rang + 1) : '')
    // ⚠ `aria-expanded` DIT CE QUE LE BOUTON OUVRE — le férié — et rien
    // d'autre (review du 29 novembre 2026) : allumé pour le week-end ouvert
    // depuis sa carte, il annonçait « développé » à un lecteur d'écran, et
    // l'activer pour replier OUVRAIT le férié. Qu'un AUTRE membre soit ouvert
    // se voit par la classe `yfe-barre--membre-ouvert`, le même trait.
    const ouverte = ouvert === id
    const membreOuvert = !ouverte && b.membres.some(m => idEvenement(m) === ouvert)
    return `<button type="button" class="${classeNiveau(b.niveau)} yfe-barre${tient ? '' : ' yfe-barre--chiffre'}${membreOuvert ? ' yfe-barre--membre-ouvert' : ''}" data-ouvrir="${esc(id)}" aria-expanded="${ouverte}"`
      + ` style="inset-inline-start:${b.gauche.toFixed(3)}%;width:${b.largeur.toFixed(3)}%;top:${b.couloir * 22 + 4}px"`
      + ` title="${esc(etiquette)}" aria-label="${esc(fmt.t('yfe.ouvrir_aria', { nom: etiquette }))}">${esc(texte)}</button>`
  }).join('')
  return `<div class="yfe-frise__mois-ligne">${etiquettes}</div>`
    + `<div class="yfe-frise__piste" style="height:${Math.max(1, couloirs) * 22 + 8}px">${traits}${lignes}</div>`
}

/** L'identifiant d'un événement dans la page (une clé peut revenir deux années). */
export const idEvenement = e => `${e.cle}|${e.debut}`

function resumeHtml (r, fmt) {
  if (!r.max) return `<span class="yfe-resume muted">${esc(fmt.t('yfe.non_calculable'))}</span>`
  const pastille = (nom, cle) => `<span class="${classeNiveau(nom)}">${esc(cle ? fmt.t(cle, { niveau: etiquetteNiveau(nom, fmt.t) }) : etiquetteNiveau(nom, fmt.t))}</span>`
  if (r.semaine && r.weekend && r.semaine !== r.weekend) return pastille(r.semaine, 'yfe.semaine') + pastille(r.weekend, 'yfe.weekend')
  return pastille(r.semaine || r.weekend || r.max)
}

function datesHtml (e, fmt) {
  const opts = { day: 'numeric', month: 'short', year: 'numeric' }
  const debut = fmt.date(dateLocale(e.debut), opts)
  const n = (e.nuits || []).length
  const quand = e.debut === e.fin ? debut : fmt.t('yfe.dates', { debut, fin: fmt.date(dateLocale(e.fin), opts) })
  return `${quand} · ${fmt.t('yfe.nuits', { n })}`
}

function crans (n, fmt) {
  const signe = n > 0 ? '+' : n < 0 ? '−' : ''
  return signe + fmt.t('yfe.crans', { n: Math.abs(n) })
}

/**
 * CE QUE DIT UNE NUIT, en phrases : la case ne peut en montrer qu'une partie,
 * le détail (sous le calendrier) et le nom accessible de la case disent tout.
 * ⚠ PAS DANS UN `title` SEULEMENT (review de l'étape 2) : un `title` n'existe
 * ni au toucher ni au clavier, et c'est sur le téléphone que l'hôte regarde.
 */
export function phrasesDeLaNuit (j, e, data, fmt, eteintes = []) {
  const n = j.nuit
  const out = []
  if (!n) return [fmt.t('yfe.hors_periode'), ...phrasesDeLaPile(pileDeLaNuit(j.date, e, data, eteintes), fmt)]
  if (rangNiveau(n.niveau) < 0) {
    const m = motifDe((n.non_calculable || [])[0], fmt)
    out.push(m ? `${fmt.t('yfe.non_calculable')} — ${m.quoi}` : fmt.t('yfe.non_calculable'))
  } else {
    out.push(`${etiquetteNiveau(n.niveau, fmt.t)} · ${prixOuMotif(n.prix, fmt)}`)
  }
  if (n.reglage_non_applique) {
    const m = motifDe(n.reglage_non_applique.motif, fmt)
    out.push(fmt.t('yfe.reglage_non_applique', { niveau: etiquetteNiveau(n.reglage_non_applique.niveau, fmt.t) || n.reglage_non_applique.niveau })
      + (m ? ` — ${m.quoi}` : ''))
  }
  if (n.regle && n.regle.cle === e.cle) {
    if (n.sans_reglage) {
      out.push(fmt.t('yfe.sans_reglage', {
        niveau: etiquetteNiveau(n.sans_reglage.niveau, fmt.t) || fmt.t('yfe.non_calculable'),
        prix: prixOuMotif(n.sans_reglage.prix, fmt)
      }))
    }
    if (n.regle.hors_zone_affichee) out.push(fmt.t('yfe.hors_zone_titre'))
  } else if (n.regle) {
    // Réglée par un AUTRE événement (le réveillon dans les vacances de Noël) :
    // la nuit le dit, et nomme lequel, pour que l'hôte sache où la régler.
    const autre = (data.evenements || []).find(x => x.cle === n.regle.cle && (x.nuits || []).includes(j.date))
      || (data.evenements || []).find(x => x.cle === n.regle.cle)
    out.push(fmt.t('yfe.regle_ailleurs', { nom: autre ? nomDe(autre, fmt) : n.regle.cle }))
  }
  if (n.prix_hote != null) out.push(fmt.t('yfe.prix_main_titre', { prix: fmt.money(n.prix_hote) }))
  if (n.vendue) out.push(fmt.t('yfe.vendue'))
  // 4b : les séjours de la pile, en mots — au toucher (le téléphone n'a pas
  // de survol) comme au lecteur d'écran.
  out.push(...phrasesDeLaPile(pileDeLaNuit(j.date, e, data, eteintes, { occupee: !!n.vendue }), fmt))
  // 4c : les comparables, en mots — au toucher (le téléphone n'a pas de
  // survol), au clavier et au lecteur d'écran.
  const comp = phraseComparables(ligneComparables(n, data, eteintes), data, fmt)
  if (comp) out.push(comp)
  return out
}

// ─── 4b : LES SÉJOURS DE QUATRE ANNÉES (spec §16.2) ─────────────────────────
// ⚠ LE SERVEUR A TOUT CALCULÉ : le séjour, son prix par nuit, son délai, le
// DÉCALAGE de chaque année (calé sur l'événement, S1 ; date exacte pour une
// date fixe, S4) et le bilan de chaque pastille. La page met en face de chaque
// nuit affichée la nuit `date − décalage`, et RIEN d'autre.

/** Les couches, en clés relatives (« l'an dernier », pas « 2025 ») — les mêmes que le serveur. */
export const COUCHE_DU_RECUL = { 1: 'n1', 2: 'n2', 3: 'n3' }

// L'index nuit → séjour, une fois par réponse (une case le demande sept fois
// par semaine, sur quatre lignes).
const indexDesReponses = new WeakMap()
function indexDesSejours (data) {
  const s = data && data.sejours
  if (!s || !Array.isArray(s.liste)) return null
  let m = indexDesReponses.get(s)
  if (!m) {
    m = new Map()
    // Premier arrivé, premier servi : la même règle que le serveur.
    for (const x of s.liste) {
      if (!x || typeof x.debut !== 'string' || typeof x.fin !== 'string') continue
      for (let d = x.debut; d <= x.fin; d = decaler(d, 1)) if (!m.has(d)) m.set(d, x)
    }
    indexDesReponses.set(s, m)
  }
  return m
}

/**
 * Les années passées d'un événement que la page sait dessiner : un recul de 1,
 * 2 ou 3, rien d'autre. ⚠ C'EST LA SEULE PORTE (review de l'étape 2, constat
 * 12) : le recul entre dans une classe et dans `data-couche` ; une valeur
 * inconnue (cache d'une autre version, réponse altérée) n'y entre pas.
 */
function anneesValides (e) {
  return (e && Array.isArray(e.annees) ? e.annees : []).filter(a => a && [1, 2, 3].includes(a.recul))
}

/** Les années passées allumées d'un événement, dans l'ordre (N-1 d'abord). */
export function anneesAllumees (e, eteintes = []) {
  return anneesValides(e).filter(a => !eteintes.includes(COUCHE_DU_RECUL[a.recul]))
}

/**
 * LES LIGNES DE LA PILE D'UNE NUIT : cette année d'abord, toujours ; puis
 * chaque année passée allumée. Toujours dans le même ordre, et toujours
 * présentes, pour que les cases d'une semaine s'alignent.
 * ⚠ SANS LA LISTE DES SÉJOURS, PAS DE PILE (null) : un écran peint depuis le
 * cache n'en a pas (§16.7, point 3), et une ligne de « — » y dirait « pas
 * encore réservée » d'une nuit peut-être vendue.
 * ⚠ L'ANNÉE DE LA LIGNE DU HAUT EST CELLE DE L'OCCURRENCE (`e.annee`, servie
 * par le serveur), jamais l'année civile de la nuit (review de l'étape 2,
 * constat 3) : sous les vacances de Noël 2026, le lundi 4 janvier 2027 dit
 * « 26 / 25 / 24 », comme le lundi d'avant.
 * @param o.occupee la nuit est prise sans séjour vendu (un blocage de l'hôte
 *   compte comme vendue dans `nuitsOccupees`) : la ligne du haut ne dit alors
 *   ni « vendue » ni « pas encore réservée » (constat 4).
 * @returns null | [{ recul, annee, etat, sejour?, debut?, fin? }] — etat :
 *   'vendue' | 'vide' | 'occupee' | 'avant' (le bien ne vendait pas encore) |
 *   'a_venir' (la nuit passée n'est pas encore jouée)
 */
export function pileDeLaNuit (date, e, data, eteintes = [], o = {}) {
  const index = indexDesSejours(data)
  if (!index) return null
  const auj = data.aujourdhui || (data.fenetre && data.fenetre.debut) || null
  const premiere = data.sejours.premiere_nuit || null
  const ligne = (recul, annee, decalage) => {
    const p = decaler(date, -decalage)
    const base = { recul, annee }
    if (recul > 0) {
      if (auj && p >= auj) return { ...base, etat: 'a_venir' }
      if (!premiere || p < premiere) return { ...base, etat: 'avant' }
    }
    const s = index.get(p)
    if (!s && recul === 0 && o.occupee) return { ...base, etat: 'occupee' }
    if (!s) return { ...base, etat: 'vide', passee: !!(auj && p < auj) }
    return { ...base, etat: 'vendue', sejour: s, debut: p === s.debut, fin: p === s.fin }
  }
  const anneeOcc = Number(e && e.annee)
  return [ligne(0, Number.isInteger(anneeOcc) && anneeOcc > 0 ? anneeOcc : Number(date.slice(0, 4)), 0),
    ...anneesAllumees(e, eteintes).map(a => ligne(a.recul, a.annee, a.decalage))]
}

function libelleCanalDe (source, fmt) {
  if (!source) return null
  const fam = familleSource(source)
  // ⚠ « DIRECT » EST UN MOT, PAS UNE MARQUE : il se traduit, quelle que soit la
  // source qui le porte (`Offline` ou `direct` — review de l'étape 2, constat
  // 8). `LIBELLE_CANAL` ne sert qu'aux marques (Airbnb, Booking.com).
  if (estOffline(source) || (fam === 'direct' && String(source).toLowerCase().includes('direct'))) return fmt.t('yfe.canal_direct')
  // Une source inconnue s'affiche telle quelle plutôt que d'être rangée en « Direct ».
  return fam !== 'direct' ? LIBELLE_CANAL[fam] : String(source)
}

/** La phrase d'une ligne : au survol, dans le détail de la nuit, et pour un lecteur d'écran. */
export function phraseDeLigne (l, fmt) {
  // Une nuit prise sans séjour : la marque « vendue » de la case l'a déjà dit.
  if (l.etat === 'occupee') return null
  const an = String(l.annee)
  if (l.etat === 'a_venir') return fmt.t('yfe.sejour_a_venir', { annee: an })
  if (l.etat === 'avant') return fmt.t('yfe.sejour_avant', { annee: an })
  if (l.etat === 'vide') return fmt.t(l.recul === 0 && !l.passee ? 'yfe.sejour_libre' : 'yfe.sejour_vide', { annee: an })
  const s = l.sejour
  const morceaux = [an, fmt.t('yfe.sejour_nuits', { n: s.nuits }),
    s.prix_nuit != null ? fmt.t('yfe.sejour_prix', { prix: fmt.money(s.prix_nuit) }) : fmt.t('yfe.sejour_prix_inconnu')]
  const canal = libelleCanalDe(s.canal, fmt)
  if (canal) morceaux.push(canal)
  morceaux.push(s.delai != null ? fmt.t('yfe.sejour_delai_long', { n: s.delai }) : fmt.t('yfe.sejour_delai_inconnu'))
  return morceaux.join(' · ')
}

/** Les phrases d'une pile, sans les lignes qui n'ont rien à dire. */
function phrasesDeLaPile (pile, fmt) {
  return (pile || []).map(l => phraseDeLigne(l, fmt)).filter(Boolean)
}

function rendreLigne (l, date, fmt) {
  const js = jourSemaine(date)
  const classes = ['yfe-sejour', 'yfe-sejour--a' + Number(l.recul), 'yfe-sejour--' + l.etat]
  // L'année sur le LUNDI seulement (registre §1) : la ligne se lit sur la semaine.
  const an = js === 0 ? `<span class="yfe-sejour__an" aria-hidden="true">${esc(String(l.annee).slice(-2))}</span>` : ''
  let corps = ''
  if (l.etat === 'vendue') {
    const s = l.sejour
    // Une barre CONTINUE d'une case à l'autre ; arrondie à ses vraies
    // extrémités seulement, et coupée — pas finie — au bord d'une semaine.
    if (!l.debut && js !== 0) classes.push('yfe-sejour--suite-avant')
    if (!l.fin && js !== 6) classes.push('yfe-sejour--suite-apres')
    if (l.debut) classes.push('yfe-sejour--debut')
    if (l.fin) classes.push('yfe-sejour--fin')
    corps = `<span class="yfe-sejour__prix num">${esc(s.prix_nuit != null ? fmt.money(s.prix_nuit) : fmt.t('yfe.sejour_prix_court_inconnu'))}</span>`
      + (l.fin && s.delai != null ? `<span class="yfe-sejour__delai num">${esc(fmt.t('yfe.sejour_delai', { n: s.delai }))}</span>` : '')
  } else if (l.etat === 'vide') {
    corps = `<span class="yfe-sejour__prix">${esc(fmt.t('yfe.sejour_vide_court'))}</span>`
  }
  const titre = phraseDeLigne(l, fmt)
  return `<span class="${classes.join(' ')}"${titre ? ` title="${esc(titre)}"` : ''}>${an}${corps}</span>`
}

// ─── 4c : LES COMPARABLES, NUIT PAR NUIT (spec §20.4) ───────────────────────
// ⚠ LE SERVEUR A TOUT LU : la page ne calcule que le pourcentage et le verdict,
// à partir de ce que la réponse porte (`nuits[].comparables`,
// `comparables_releve`, `comparables_choisis`). Rien n'est deviné.

/** La clé de la couche, la même que le serveur (`COUCHES`). */
export const COUCHE_COMPARABLES = 'comparables'
/** Le verdict : moins de −8 % « moins cher », plus de +8 % « plus cher » (décision C3). */
export const SEUIL_VERDICT = 0.08
/** Au-delà, le relevé se signale (relevés refusés par le plafond, spec §20.4). */
export const JOURS_RELEVE_ANCIEN = 45

/**
 * Où en sont les comparables de l'écran.
 * ⚠ L'ORDRE DE LECTURE EST CELUI DE LA SPEC (§20.5, review de l'étape 2) :
 * une panne d'abord ; puis « aucun comparable choisi » (0), qui passe avant
 * tout relevé ; et des champs ABSENTS (écran sans nuits, réponse d'une autre
 * version gardée en cache) ne valent jamais 0 — `null`, pas d'information.
 * @returns null | 'indisponible' | 'aucun' | 'non_releve' | 'releve'
 */
export function etatComparables (data) {
  if (!data || typeof data !== 'object') return null
  if (data.comparables_indisponibles) return 'indisponible'
  const n = data.comparables_choisis
  if (!Number.isInteger(n) || n < 0) return null
  if (n === 0) return 'aucun'
  const r = data.comparables_releve
  return r && typeof r.releve_le === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.releve_le) ? 'releve' : 'non_releve'
}

/**
 * La ligne « C » d'une nuit, ou `null` quand il n'y a rien à dire (couche
 * éteinte, aucun comparable, panne).
 * @returns null | { etat: 'hors' } | { etat: 'non_releve' } | { etat: 'sans_mediane', part, c }
 *   | { etat: 'mesure', part, c, verdict: null|'moins_cher'|'dans_le_marche'|'plus_cher' }
 */
export function ligneComparables (n, data, eteintes = []) {
  const etat = etatComparables(data)
  if (etat !== 'releve' && etat !== 'non_releve') return null
  if (eteintes.includes(COUCHE_COMPARABLES)) return null
  // ⚠ JOUR HORS PÉRIODE (review de l'étape 3, constat 1) : la ligne RESTE,
  // vide et muette. La pile est posée au fond de la case : un jour sans la
  // ligne C ferait descendre d'un cran toutes ses lignes, et une barre de
  // séjour qui le traverse ferait une marche. Elle porte aussi la lettre du
  // lundi, sinon une semaine qui commence hors période perd son « C ».
  if (!n) return { etat: 'hors' }
  const c = n.comparables
  // Nuit non couverte (C4) : la ligne reste, vide, et le survol le dit.
  if (etat === 'non_releve' || !c || typeof c !== 'object') return { etat: 'non_releve' }
  const part = Number.isFinite(c.mesures) && c.mesures > 0 && Number.isFinite(c.indisponibles)
    ? Math.round(100 * c.indisponibles / c.mesures) : null
  if (!(typeof c.mediane === 'number' && c.mediane > 0)) return { etat: 'sans_mediane', part, c }
  // ⚠ LE PRIX EN VENTE, PAS LE PRIX DU MOTEUR (décision de Thierry du
  // 17 décembre 2026, question de la review de l'étape 3) : sur une nuit au
  // prix posé à la main (✎), le moteur ne touche rien et le voyageur voit le ✎.
  // Si les ✎ n'ont pas pu être lus, on ne sait pas quel prix est en vente :
  // pas de verdict. Et PRIX INCONNU : pas de verdict, jamais deviné (C3).
  let verdict = null
  const enVente = data.prix_hote_illisibles ? null : (n.prix_hote != null ? n.prix_hote : n.prix)
  if (typeof enVente === 'number' && Number.isFinite(enVente) && enVente > 0) {
    const ecart = (enVente - c.mediane) / c.mediane
    verdict = ecart < -SEUIL_VERDICT ? 'moins_cher' : ecart > SEUIL_VERDICT ? 'plus_cher' : 'dans_le_marche'
  }
  return { etat: 'mesure', part, c, verdict }
}

const dateLongue = (iso, fmt) => fmt.date(dateLocale(iso), { day: 'numeric', month: 'long' })

/** La phrase de la ligne « C » : au survol, dans le détail de la nuit, et pour un lecteur d'écran. */
export function phraseComparables (l, data, fmt) {
  if (!l || l.etat === 'hors') return null
  if (l.etat === 'non_releve') return fmt.t('yfe.comp_non_releve')
  const r = data.comparables_releve
  const nb = Number.isInteger(r && r.comparables) ? r.comparables : data.comparables_choisis
  const morceaux = []
  const part = l.part != null ? l.part : '—'
  if (l.etat === 'mesure') {
    morceaux.push(fmt.t('yfe.comp_phrase', {
      n: nb, mediane: fmt.money(l.c.mediane),
      min: l.c.min != null ? fmt.money(l.c.min) : '—', max: l.c.max != null ? fmt.money(l.c.max) : '—', part
    }))
    if (l.verdict) morceaux.push(fmt.t('yfe.comp_verdict_' + l.verdict))
  } else {
    morceaux.push(fmt.t('yfe.comp_phrase_sans_mediane', { n: nb, part }))
  }
  morceaux.push(fmt.t('yfe.comp_releve_le', { date: dateLongue(r.releve_le, fmt) }))
  return morceaux.join(' · ')
}

function rendreLigneComparables (l, date, data, fmt) {
  const classes = ['yfe-sejour', 'yfe-sejour--comp', 'yfe-sejour--comp-' + l.etat]
  // La lettre sur le LUNDI seulement, comme l'année des autres lignes (registre §1).
  const lettre = jourSemaine(date) === 0 ? `<span class="yfe-sejour__an" aria-hidden="true">${esc(fmt.t('yfe.comp_lettre'))}</span>` : ''
  let corps = ''
  if (l.etat === 'mesure') corps = fmt.t('yfe.comp_court', { mediane: fmt.money(l.c.mediane), part: l.part != null ? l.part : '—' })
  else if (l.etat === 'sans_mediane') corps = fmt.t('yfe.comp_court_part', { part: l.part != null ? l.part : '—' })
  const titre = phraseComparables(l, data, fmt)
  return `<span class="${classes.join(' ')}"${titre ? ` title="${esc(titre)}"` : ''}>${lettre}`
    + (corps ? `<span class="yfe-sejour__prix num">${esc(corps)}</span>` : '') + `</span>`
}

/** La pastille, les alertes et le renvoi des comparables, au-dessus du calendrier. */
function couchesComparables (data, ui, fmt) {
  const etat = etatComparables(data)
  if (etat === 'indisponible') return { bouton: '', notes: [fmt.t('yfe.comp_indisponibles')], lien: '' }
  if (etat === 'aucun') {
    const id = typeof data.bien === 'string' ? data.bien : ''
    const href = '/apps/yield/comparables' + (id ? '?bien=' + encodeURIComponent(id) : '')
    return { bouton: '', notes: [], lien: `<p class="caption muted">${esc(fmt.t('yfe.comp_aucun'))} <a href="${esc(href)}">${esc(fmt.t('yfe.comp_choisir'))}</a></p>` }
  }
  if (etat !== 'releve' && etat !== 'non_releve') return { bouton: '', notes: [], lien: '' }
  const eteintes = (ui.couches && ui.couches.eteintes) || []
  const on = !eteintes.includes(COUCHE_COMPARABLES)
  const r = data.comparables_releve
  const nb = etat === 'releve' && Number.isInteger(r.comparables) ? r.comparables : data.comparables_choisis
  const quand = etat === 'releve'
    ? fmt.t('yfe.couche_comparables_releve', { date: fmt.date(dateLocale(r.releve_le), { day: 'numeric', month: 'short' }) })
    : fmt.t('yfe.couche_comparables_non_releve')
  const bouton = `<button type="button" class="yfe-couche yfe-couche--comp" data-couche="${COUCHE_COMPARABLES}" aria-pressed="${on}">`
    + `<span class="yfe-couche__pastille" aria-hidden="true"></span>${esc(fmt.t('yfe.couche_comparables', { n: nb }) + ' · ' + quand)}</button>`
  const notes = []
  const auj = data.aujourdhui || (data.fenetre && data.fenetre.debut) || null
  if (etat === 'releve' && typeof auj === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(auj)) {
    const age = Math.round((Date.parse(auj + 'T00:00:00Z') - Date.parse(r.releve_le + 'T00:00:00Z')) / 864e5)
    if (age > JOURS_RELEVE_ANCIEN) notes.push(fmt.t('yfe.comp_releve_ancien', { date: dateLongue(r.releve_le, fmt) }))
  }
  return { bouton, notes, lien: '' }
}

/**
 * LES PASTILLES DES ANNÉES (« Afficher dans chaque nuit ») : une par année
 * passée présente, avec son bilan sur la zone affichée. Le choix est gardé
 * par personne et par compte (S2) ; la page l'écrit, le serveur ne le devine
 * pas.
 */
export function rendreCouches (e, ui, fmt, data = null) {
  const annees = anneesValides(e)
  // 4c : la pastille des comparables vit avec celles des années ; sans année
  // passée, elle tient la barre seule.
  const comp = couchesComparables(data, ui, fmt)
  if (!annees.length && !comp.bouton && !comp.notes.length && !comp.lien) return ''
  const eteintes = (ui.couches && ui.couches.eteintes) || []
  const boutons = annees.map(a => {
    const cle = COUCHE_DU_RECUL[a.recul]
    const on = !eteintes.includes(cle)
    const label = [String(a.annee), fmt.money(a.ca), fmt.t('yfe.couche_nuits', { n: a.nuits })].join(' · ')
    return `<button type="button" class="yfe-couche yfe-couche--a${a.recul}" data-couche="${esc(cle)}" aria-pressed="${on}">`
      + `<span class="yfe-couche__pastille" aria-hidden="true"></span>${esc(label)}</button>`
  }).join('')
  const notes = []
  for (const a of annees) {
    if (a.prix_inconnus) notes.push(fmt.t('yfe.couche_prix_inconnus', { annee: String(a.annee), n: a.prix_inconnus }))
    // ⚠ LE REPLI SE DIT (S1) : sans l'événement cette année-là, la ligne
    // compare à 52 semaines avant — pas « au même événement ».
    if (a.alignement === 'semaines') notes.push(fmt.t('yfe.couche_repli', { annee: String(a.annee), n: a.recul * 52 }))
  }
  const garde = ui.couches && ui.couches.lisibles === false ? 'yfe.couches_illisibles' : 'yfe.couches_garde'
  // ⚠ SANS RÔLE (review de l'étape 2, constat 11) : la liste se repeint à
  // chaque toucher, et une région vivante déjà remplie y était réannoncée.
  // L'annonce se fait UNE fois, par la région de la page (`couches-annonce`).
  const echec = ui.couchesMessage ? `<p class="yfe-message">${esc(ui.couchesMessage)}</p>` : ''
  notes.push(...comp.notes)
  const tousBoutons = boutons + comp.bouton
  return `<div class="yfe-couches" role="group" aria-label="${esc(fmt.t('yfe.couches_aria'))}">`
    + (tousBoutons ? `<span class="small muted">${esc(fmt.t('yfe.couches_titre'))}</span>${tousBoutons}`
      + `<p class="caption muted yfe-couches__garde">${esc(fmt.t(garde))}</p>` : '')
    + notes.map(n => `<p class="caption muted">${esc(n)}</p>`).join('') + comp.lien + echec + `</div>`
}

// ⚠ DEUX MODES POUR UNE CASE. En lecture, toucher une nuit ouvre son détail
// (`aria-pressed` = la nuit détaillée). Pour qui peut régler, toucher une nuit
// qui a une position la CHOISIT (`aria-pressed` = choisie) — le détail suit la
// dernière touchée ; une case sans position (hors de l'événement et de son
// rayonnement) n'est pas un interrupteur, et n'en porte pas l'attribut.
function etatDeLaCase (j, sel) {
  if (!sel.ecrire) return ` aria-pressed="${sel.nuit === j.date}"`
  return sel.positions.has(j.date) ? ` aria-pressed="${sel.choix.has(j.date)}"` : ''
}

function rendreJour (j, e, data, sel, fmt) {
  const d = dateLocale(j.date)
  const num = d.getDate()
  const mois = num === 1 || jourSemaine(j.date) === 0 ? fmt.date(d, { month: 'short' }) : ''
  const n = j.nuit
  const classes = ['yfe-jour', 'yfe-jour--' + j.zone]
  let corps = ''
  if (!n) {
    classes.push('yfe-jour--vide')
    corps = `<span class="yfe-jour__vide">${esc(fmt.t('yfe.hors_periode'))}</span>`
  } else if (rangNiveau(n.niveau) < 0) {
    const m = motifDe((n.non_calculable || [])[0], fmt)
    corps = `<span class="yfe-jour__vide">${esc(m ? m.titre : fmt.t('yfe.non_calculable'))}</span>`
  } else {
    corps = `<span class="${classeNiveau(n.niveau)}">${esc(etiquetteNiveau(n.niveau, fmt.t))}</span>`
      + `<span class="yfe-jour__prix num">${esc(prixOuMotif(n.prix, fmt))}</span>`
  }
  const marques = []
  if (n && n.regle && n.regle.cle === e.cle) { classes.push('yfe-jour--regle'); marques.push(fmt.t('yfe.regle_court')) }
  if (n && n.prix_hote != null) marques.push(fmt.t('yfe.prix_main', { prix: fmt.money(n.prix_hote) }))
  if (n && n.vendue) marques.push(fmt.t('yfe.vendue'))
  const eteintes = sel.eteintes || []
  const nomAccessible = [fmt.date(d, { weekday: 'long', day: 'numeric', month: 'long' }), ...phrasesDeLaNuit(j, e, data, fmt, eteintes)].join(' · ')
  const pile = pileDeLaNuit(j.date, e, data, eteintes, { occupee: !!(n && n.vendue) })
  // 4c : la ligne « C » TOUJOURS SOUS les années passées (spec §20.4), et
  // présente même quand la pile ne l'est pas (écran peint depuis le cache :
  // les comparables ne sont pas des réservations, ils s'y gardent).
  const comp = ligneComparables(n, data, eteintes)
  const lignes = (pile || []).map(l => rendreLigne(l, j.date, fmt))
  if (comp) lignes.push(rendreLigneComparables(comp, j.date, data, fmt))
  return `<button type="button" class="${classes.join(' ')}" data-nuit="${esc(j.date)}"${etatDeLaCase(j, sel)} aria-label="${esc(nomAccessible)}">`
    + `<span class="yfe-jour__tete"><span class="yfe-jour__num num">${num}</span><span class="yfe-jour__mois">${esc(mois)}</span></span>`
    + `<span class="yfe-jour__corps">${corps}</span>`
    + (marques.length ? `<span class="yfe-jour__marques">${marques.map(m => `<span>${esc(m)}</span>`).join('')}</span>` : '')
    // ⚠ LA PILE EST DANS LE BOUTON MAIS MUETTE : le nom accessible de la case
    // dit déjà chaque ligne en mots ; la lire deux fois noierait la nuit.
    + (lignes.length ? `<span class="yfe-pile" aria-hidden="true">${lignes.join('')}</span>` : '')
    + `</button>`
}

function rendreCalendrier (e, idx, data, sel, fmt) {
  const choisie = sel.nuit
  const semaines = semainesDeLEvenement(e, idx)
  if (!semaines.length) return ''
  const lundi = semaines[0].debut
  const tete = Array.from({ length: 7 }, (_, i) => `<span>${esc(fmt.date(dateLocale(decaler(lundi, i)), { weekday: 'short' }))}</span>`).join('')
  const corps = semaines.map(s => {
    const etiquette = fmt.t('yfe.semaine_du', { debut: fmt.date(dateLocale(s.debut), { day: 'numeric', month: 'short' }), fin: fmt.date(dateLocale(s.fin), { day: 'numeric', month: 'short' }) })
    return `<span class="yfe-cal__sep">${esc(etiquette)}</span><div class="yfe-cal__semaine">${s.jours.map(j => rendreJour(j, e, data, sel, fmt)).join('')}</div>`
  }).join('')
  // ⚠ LE DÉTAIL DE LA NUIT TOUCHÉE, EN TEXTE VISIBLE : c'est lui qui porte
  // « sans votre réglage », le prix posé à la main, le motif d'un « non
  // calculable » — au toucher comme au clavier.
  const jour = choisie ? semaines.flatMap(s => s.jours).find(j => j.date === choisie) : null
  const detail = jour
    ? `<div class="yfe-detail" role="status"><p class="yfe-detail__date">${esc(fmt.date(dateLocale(jour.date), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</p>`
      + phrasesDeLaNuit(jour, e, data, fmt, sel.eteintes || []).map(x => `<p>${esc(x)}</p>`).join('') + `</div>`
    : `<p class="caption muted">${esc(fmt.t(sel.ecrire ? 'yfe.toucher_pour_choisir' : 'yfe.toucher_une_nuit'))}</p>`
  return `<div class="yfe-cal"><div class="yfe-cal__tete">${tete}</div>${corps}</div>${detail}`
}

const desactive = occupe => (occupe ? ' disabled' : '')

/**
 * LA ZONE DE CONFIRMATION D'UN GESTE (spec §4 : « N nuits vont changer de
 * prix » AVANT d'appliquer). `g` : { etat: calcul | confirmer | envoi |
 * erreur | rien, libelle, apercu?, relance?, message? }.
 * ⚠ ELLE PARLE (`aria-live`) : le compte arrive après un aller-retour, et un
 * lecteur d'écran doit l'entendre sans aller le chercher.
 */
export function rendreGeste (g, fmt) {
  if (!g) return ''
  const tete = `<p class="yfe-geste__quoi">${esc(g.libelle)}</p>`
  const fermer = `<button type="button" class="btn btn--secondary" data-geste-annuler>${esc(fmt.t('yfe.fermer'))}</button>`
  let corps = ''
  if (g.etat === 'calcul') corps = `<p class="muted small">${esc(fmt.t('yfe.calcul_en_cours'))}</p>`
  else if (g.etat === 'rien') corps = `<p class="small">${esc(g.message || fmt.t('yfe.rien_a_remettre'))}</p><div class="yfe-geste__actions">${fermer}</div>`
  else if (g.etat === 'erreur') corps = `<p class="yfe-alerte">${esc(g.message)}</p><div class="yfe-geste__actions">${fermer}</div>`
  else {
    const envoi = g.etat === 'envoi'
    corps = (g.relance ? `<p class="yfe-alerte">${esc(fmt.t('yfe.a_confirmer_relance'))}</p>` : '')
      + effetDuGeste(g.apercu, fmt, { retrait: !!g.retrait }).map(x => `<p class="small">${esc(x)}</p>`).join('')
      + `<div class="yfe-geste__actions">`
      + `<button type="button" class="btn btn--primary" data-geste-appliquer${desactive(envoi)}>${esc(fmt.t(envoi ? 'yfe.enregistrement' : 'yfe.appliquer'))}</button>`
      + `<button type="button" class="btn btn--secondary" data-geste-annuler${desactive(envoi)}>${esc(fmt.t('yfe.annuler'))}</button></div>`
  }
  return `<div class="yfe-geste" aria-live="polite">${tete}${corps}</div>`
}

/** Le nom d'un événement désigné par sa clé — celui de sa carte, sinon sa clé lisible. */
export function nomDeCle (cle, data, fmt) {
  const e = (data.evenements || []).find(x => x.cle === cle)
  return e ? nomDe(e, fmt) : cleLisible(cle)
}

// Les nuits choisies qu'un autre événement tient, en le nommant (`devant`).
function rendreTenuesAilleurs (e, data, choix, fmt) {
  const ailleurs = nuitsTenuesAilleurs(e, choix)
  if (!ailleurs.length) return ''
  const noms = [...new Set(ailleurs.map(x => nomDeCle(x.cle, data, fmt)))].join(' », « ')
  return `<p class="yfe-alerte">${esc(fmt.t('yfe.tenues_ailleurs', { n: ailleurs.length, noms }))}</p>`
}

/**
 * LES GESTES SUR L'ÉVÉNEMENT OUVERT, pour qui peut régler (spec §2, 4a) :
 * la zone affichée (+ / −), les deux sélections larges, et l'éditeur de
 * niveau quand des nuits sont choisies. `ui` : { choix, geste, occupe }.
 */
export function rendreGestes (e, data, ui, fmt) {
  const occ = desactive(ui.occupe)
  const l = largeurAffichee(e)
  const max = Number.isInteger(data.rayonnement_max) ? data.rayonnement_max : 4
  // ⚠ LA LARGEUR NE CHANGE AUCUN PRIX (décision A du 7 novembre 2026) : elle
  // montre des week-ends, que l'hôte règle ensuite. Pas de confirmation.
  const zone = ['avant', 'apres'].map(cote => {
    const n = l[cote]
    return `<span class="yfe-larg"><span class="small">${esc(fmt.t('yfe.zone_' + cote, { n }))}</span>`
      + `<button type="button" class="btn btn--secondary btn--icon yfe-larg__btn" data-largeur="${cote}" data-pas="-1"${desactive(ui.occupe || n <= 0)} aria-label="${esc(fmt.t('yfe.zone_moins_' + cote))}">${esc(fmt.t('yfe.moins'))}</button>`
      + `<button type="button" class="btn btn--secondary btn--icon yfe-larg__btn" data-largeur="${cote}" data-pas="1"${desactive(ui.occupe || n >= max)} aria-label="${esc(fmt.t('yfe.zone_plus_' + cote))}">${esc(fmt.t('yfe.plus'))}</button></span>`
  }).join('')
  const larges = `<button type="button" class="btn btn--secondary" data-tout="evenement"${occ}>${esc(fmt.t('yfe.tout_evenement'))}</button>`
    + (weekEndsAffiches(e).length ? `<button type="button" class="btn btn--secondary" data-tout="rayonnement"${occ}>${esc(fmt.t('yfe.tout_rayonnement'))}</button>` : '')
  let editeur = ''
  if (ui.choix.size) {
    const niveaux = data.niveaux && data.niveaux.length ? data.niveaux : NIVEAUX.map(nom => ({ nom, prix: null }))
    const pastilles = niveaux.map(n => `<button type="button" class="${classeNiveau(n.nom)} yfe-editeur__niv" data-niveau="${esc(n.nom)}"${occ}>`
      + `${esc(etiquetteNiveau(n.nom, fmt.t))}${n.prix != null ? ` <span class="num">${esc(fmt.money(n.prix))}</span>` : ''}</button>`).join('')
    editeur = `<div class="yfe-editeur" role="group" aria-label="${esc(fmt.t('yfe.editeur_aria'))}">`
      + `<p class="yfe-editeur__choix"><strong>${esc(resumeDuChoix(ui.choix, fmt))}</strong>`
      + ` <button type="button" class="btn btn--secondary" data-choix-vider${occ}>${esc(fmt.t('yfe.choix_vider'))}</button></p>`
      + `<div class="yfe-editeur__niveaux">${pastilles}</div>`
      + rendreTenuesAilleurs(e, data, ui.choix, fmt)
      + `<button type="button" class="btn btn--secondary" data-auto${occ}>${esc(fmt.t('yfe.remettre_auto'))}</button>`
      // Q2, B : ce que veut dire un réglage par position, dit AU MOMENT du geste.
      + `<p class="caption muted">${esc(fmt.t('yfe.chaque_annee_aide'))}</p>`
      + rendreGeste(ui.geste && ui.geste.source === 'choix' ? ui.geste : null, fmt) + `</div>`
  }
  // ⚠ L'ÉDITEUR EST UN FRÈRE DU BLOC DES GESTES, PAS SON ENFANT (recette du
  // 10 novembre 2026). Collé en bas d'écran (`sticky`), il ne peut monter que
  // dans son parent : enfermé dans `.yfe-gestes`, qui commence SOUS le
  // calendrier, il restait sous le bas d'un écran de portable — l'hôte devait
  // défiler pour atteindre les niveaux de nuits qu'il venait de choisir. Posé
  // dans `.yfe-ev__detail`, il reste visible tant que le calendrier l'est.
  return `<div class="yfe-gestes"><div class="yfe-zone-ctl" role="group" aria-label="${esc(fmt.t('yfe.zone_aria'))}">${zone}</div>`
    + `<p class="caption muted">${esc(fmt.t('yfe.zone_aide'))}</p>`
    + `<div class="yfe-larges">${larges}</div></div>${editeur}`
}

function rendreSansNuit (e, data, fmt, jourLong, ui = {}) {
  const rp = data.reglages_position || {}
  const lignes = new Map((rp.lignes || []).map(l => [l.id, l]))
  // ⚠ UNE LIGNE `rang_requis` N'A PAS D'OCCURRENCE (le résolveur ne sait pas
  // quel week-end elle vise) mais SON ÉVÉNEMENT existe : elle reste sur sa carte
  // (re-review de l'étape 2), elle ne part pas dans « pas d'événement ».
  const miennes = (rp.sans_nuit || []).filter(x => x.cle === e.cle &&
    (x.occurrence ? x.occurrence.debut === e.debut : x.motif === 'rang_requis'))
  if (!miennes.length) return ''
  const items = miennes.map(x => {
    const l = lignes.get(x.ligne)
    const quoi = l ? libellePosition(l, fmt.t, jourLong) : ''
    return `<li>${esc(quoi)} — ${esc(fmt.t('yfe.motif_' + x.motif))}${boutonRetirer(l, ui, fmt)}</li>`
  }).join('')
  return `<div class="yfe-sans-nuit"><p class="small">${esc(fmt.t('yfe.sans_nuit_titre'))}</p><ul>${items}</ul></div>`
}

// Spec §5 : une ligne sans nuit se liste « avec son motif et un bouton pour la retirer ».
function boutonRetirer (l, ui, fmt) {
  if (!ui.ecrire || !l || l.id == null) return ''
  return ` <button type="button" class="btn btn--secondary yfe-retirer" data-retirer-ligne="${esc(l.id)}"${desactive(ui.occupe)}>${esc(fmt.t('yfe.retirer'))}</button>`
}

const cleLisible = cle => {
  const brut = String(cle || '').split(':').slice(1).join(' ').replace(/_/g, ' ').trim()
  return brut ? brut.charAt(0).toUpperCase() + brut.slice(1) : String(cle || '')
}

/**
 * LES RÉGLAGES QUI N'ONT AUCUN ÉVÉNEMENT CETTE ANNÉE (le pont de l'Armistice
 * quand le 11 novembre tombe un samedi, un événement non reconduit). Ils n'ont
 * pas de carte : sans ce bloc, la page tairait ce que le serveur signale
 * (décision 8 du registre : « un réglage sans cible est SIGNALÉ »).
 */
export const ID_SANS_EVENEMENT = 'sans-evenement'

export function rendreSansEvenement (data, fmt, jourLong, ui = {}) {
  const rp = data.reglages_position || {}
  const lignes = new Map((rp.lignes || []).map(l => [l.id, l]))
  const presents = new Set((data.evenements || []).map(e => e.cle))
  const orphelines = (rp.sans_nuit || []).filter(x => !x.occurrence && (x.motif === 'evenement_absent' || !presents.has(x.cle)))
  // Le dernier réglage retiré emporte la section : « Enregistré » reste dit.
  if (!orphelines.length) {
    return ui.message && ui.message.ev === ID_SANS_EVENEMENT ? `<p class="yfe-message yfe-sans-evenement" role="status" tabindex="-1">${esc(ui.message.texte)}</p>` : ''
  }
  const items = orphelines.map(x => {
    const l = lignes.get(x.ligne)
    // ⚠ UN ÉVÉNEMENT DE L'HÔTE ABSENT DES DONNÉES LUES n'a pas de nom au
    // serveur : on rend sa clé lisible (« evenement:festival_jazz » →
    // « Festival jazz ») plutôt que la clé brute — moins juste que le nom saisi,
    // mais c'est lui qu'elle désigne.
    const nom = nomDe({ cle: x.cle, nom: x.nom || cleLisible(x.cle), type: x.type }, fmt)
    const quoi = l ? libellePosition(l, fmt.t, jourLong) : ''
    return `<li>${esc(nom)}${quoi ? ' · ' + esc(quoi) : ''} — ${esc(fmt.t('yfe.motif_' + x.motif))}${boutonRetirer(l, ui, fmt)}</li>`
  }).join('')
  const g = ui.geste && ui.geste.ev === ID_SANS_EVENEMENT ? ui.geste : null
  const m = ui.message && ui.message.ev === ID_SANS_EVENEMENT ? ui.message : null
  return `<section class="yfe-sans-nuit yfe-sans-evenement"><p class="small">${esc(fmt.t('yfe.sans_evenement_titre'))}</p><ul>${items}</ul>`
    + (m ? `<p class="yfe-message" role="status" tabindex="-1">${esc(m.texte)}</p>` : '') + rendreGeste(g, fmt) + `</section>`
}

/**
 * « CHAQUE ANNÉE » (spec §6, registre §5) : sur toute période qui porte un
 * réglage de l'hôte — une nuit de cette occurrence tenue par un de SES
 * réglages (selon le résolveur, `nuits[].regle`), ou un réglage d'avant en
 * crans —, jamais sur une période automatique. Un réglage par position ne
 * porte pas de date : il vaut pour toutes les occurrences.
 * ⚠ UNE LIGNE QUI N'AGIT PAS NE COMPTE PAS (constat de review) : « au
 * calcul », sans nuit cette année, ou `rang_requis` — le badge dirait réglée
 * une période dont aucune nuit ne l'est.
 */
export function porteUnReglage (e, idx) {
  if (e.reglage_d_avant) return true
  return (e.positions || []).some(p => {
    const n = idx && typeof idx.get === 'function' ? idx.get(p.date) : null
    return !!(n && n.regle && n.regle.cle === e.cle && n.regle.niveau !== CALCUL)
  })
}

function rendreCransDAvant (e, ui, fmt) {
  const r = e.reglage_d_avant
  if (!r) return ''
  const texte = `<p class="small">${esc(fmt.t(r.partage ? 'yfe.crans_avant_partage' : 'yfe.crans_avant', { crans: crans(r.crans, fmt) }))}</p>`
  if (!ui.ecrire) return texte
  const id = idEvenement(e)
  // Q6, A : l'écran ne pose plus de crans, il retire ceux d'avant — avec une
  // confirmation, parce que le retrait change les prix de toute la période (et
  // de toutes les périodes du même type quand le réglage est commun).
  if (ui.cransConfirmer === id) {
    return `<div class="yfe-geste">${texte}<p class="small">${esc(fmt.t(r.partage ? 'yfe.crans_retirer_partage' : 'yfe.crans_retirer_avertir'))}</p>`
      + `<div class="yfe-geste__actions"><button type="button" class="btn btn--primary" data-crans-confirmer${desactive(ui.occupe)}>${esc(fmt.t('yfe.remettre_auto'))}</button>`
      + `<button type="button" class="btn btn--secondary" data-crans-annuler${desactive(ui.occupe)}>${esc(fmt.t('yfe.annuler'))}</button></div></div>`
  }
  return `<div class="yfe-crans">${texte}<button type="button" class="btn btn--secondary" data-crans-retirer${desactive(ui.occupe)}>${esc(fmt.t('yfe.remettre_auto'))}</button></div>`
}

// ─── 4d : les gestes sur l'événement lui-même (spec §19) ─────────────────────
// Ajouter, ne plus appliquer / appliquer à nouveau, supprimer. Le serveur
// existe (`POST`, `PATCH { segment, actif }`, `DELETE` de
// `/api/yield-evenements`) ; la page ne fait que le rendre atteignable ici.

/** Le brouillon du formulaire « Nouvel événement », vide. */
export const BROUILLON_VIDE = Object.freeze({ ouvert: false, nom: '', recurrent: false, sorte: 'fixe', debut: '', fin: '', probables: false, rappel: '', message: null, invalide: null })

/**
 * L'interrupteur et la sorte de dates, traduits en récurrence du writer
 * (`lib/yield/evenements.js`, `RECURRENCES`) — décision de Thierry du
 * 2 décembre 2026 (spec §19.1, 3) : désactivé → une seule fois ; date fixe →
 * `annuelle_fixe` ; date variable (un festival) → `annuelle_ajustable`.
 */
export function recurrenceDuBrouillon (b) {
  if (!b || !b.recurrent) return 'ponctuelle'
  return b.sorte === 'variable' ? 'annuelle_ajustable' : 'annuelle_fixe'
}

const JOUR_ISO = /^\d{4}-\d{2}-\d{2}$/

/**
 * Le corps du `POST`, ou la raison de ne pas l'envoyer. Ce contrôle est un
 * confort : le writer revalide tout (nom, dates, durée, doublon), et son refus
 * se dit par `erreurDAjout`. ⚠ Ni le logement ni le compte ne sont ici : la
 * page ajoute le logement affiché, le serveur tranche le compte.
 * @returns { corps } ou { erreur, valeurs, champ } — `champ` : 'nom' ou
 *          'dates', celui à marquer invalide.
 */
export function corpsDeLAjout (b, limites = {}) {
  const nom = String((b && b.nom) || '').trim()
  if (!nom) return { erreur: 'yfe.ajout_err_nom', champ: 'nom' }
  const max = Number.isInteger(limites && limites.nom_max) ? limites.nom_max : 80
  if (nom.length > max) return { erreur: 'yfe.ajout_err_nom_long', valeurs: { max }, champ: 'nom' }
  if (!JOUR_ISO.test(String(b.debut || '')) || !JOUR_ISO.test(String(b.fin || ''))) return { erreur: 'yfe.ajout_err_dates', champ: 'dates' }
  if (b.fin < b.debut) return { erreur: 'yfe.ajout_err_ordre', champ: 'dates' }
  const recurrence = recurrenceDuBrouillon(b)
  const corps = { nom, debut: b.debut, fin: b.fin, recurrence }
  // 4d, étape 3 (décision 4) : une date variable dont les dates ne sont pas
  // encore sûres. Le rappel laissé vide vaut trois mois avant le début — c'est
  // le SERVEUR qui le calcule (`rappelParDefaut`), la page ne recopie pas la règle.
  if (recurrence === 'annuelle_ajustable' && probablesDuBrouillon(b)) {
    corps.dates_probables = true
    const rappel = String(b.rappel || '').trim()
    if (rappel) {
      if (!JOUR_ISO.test(rappel)) return { erreur: 'yfe.rappel_err_invalide', champ: 'rappel' }
      corps.rappel = rappel
    }
  }
  return { corps }
}

/** Le brouillon demande-t-il une période probable ? (date variable seulement) */
export function probablesDuBrouillon (b) {
  return !!(b && b.recurrent && b.sorte === 'variable' && b.probables)
}

/**
 * Le refus du writer, dit à l'hôte. Les codes sont ceux de
 * `api/yield-evenements.js` (POST) : `evenement_en_double`,
 * `periode_trop_longue`, ou le message nu du writer (« nom requis »,
 * « periode invalide », « nom trop long »…).
 */
export function erreurDAjout (r, t, limites = {}) {
  if (!r) return t('yfe.err_reseau')
  if (r.status === 401) return t('yfe.err_session')
  if (r.status === 403) return t('yfe.err_refus')
  const code = String((r.data && r.data.error) || '')
  if (code === 'evenement_en_double') return t('yfe.ajout_err_doublon')
  if (code === 'periode_trop_longue') return t('yfe.ajout_err_trop_long', { max: (limites && limites.duree_max_jours) || 200 })
  if (/^nom requis/.test(code)) return t('yfe.ajout_err_nom')
  if (/^nom trop long/.test(code)) return t('yfe.ajout_err_nom_long', { max: (limites && limites.nom_max) || 80 })
  if (/^periode invalide/.test(code)) return t('yfe.ajout_err_dates')
  const rappel = erreurDeRappel(code, t)
  if (rappel) return rappel
  return t('yfe.err_ecriture')
}

// Les refus de la date de rappel (4d, étape 3), communs à l'ajout et au pied.
function erreurDeRappel (code, t) {
  if (code === 'rappel_dans_le_passe') return t('yfe.rappel_err_passe')
  if (code === 'rappel_apres_la_fin') return t('yfe.rappel_err_fin')
  if (code === 'rappel_invalide' || code === 'rappel_requis') return t('yfe.rappel_err_invalide')
  if (code === 'dates_deja_connues') return t('yfe.err_dates_connues')
  if (code === 'dates_probables_periode_passee') return t('yfe.ajout_err_probable_passe')
  if (code === 'dates_probables_a_preciser') return t('yfe.rec_err_probables')
  return null
}

/** Le champ que le refus désigne, pour `aria-invalid`. */
export function champDuRefus (code) {
  const c = String(code || '')
  if (/^rappel_/.test(c)) return 'rappel'
  if (/^(periode|chevauche|evenement_en_double|dates_probables_periode_passee)/.test(c)) return 'dates'
  return null
}

/**
 * Le panneau « Nouvel événement » (maquette). `ui` : { occupe }.
 * ⚠ LE BROUILLON SURVIT À UN REFUS : le panneau est redessiné depuis lui, et
 * un refus ne le vide pas (règle de l'ancienne fenêtre, review du 28 octobre
 * 2026 : « le texte n'est jamais perdu »).
 */
export function rendreNouvelEvenement (b, limites, ui, fmt) {
  const t = fmt.t
  const max = Number.isInteger(limites && limites.nom_max) ? limites.nom_max : 80
  const occ = desactive(ui && ui.occupe)
  // Le champ fautif le dit à qui ne voit pas la couleur : `aria-invalid`, et
  // le message relié par `aria-describedby`.
  const fautif = (quoi) => (b.message && b.invalide === quoi ? ' aria-invalid="true" aria-describedby="yfe-nouvel-message"' : '')
  const radio = (valeur, cle) => `<label class="yfe-nouvel__choix"><input type="radio" name="yfe-nouvel-sorte" value="${valeur}" data-nouvel-champ="sorte"${b.sorte === valeur ? ' checked' : ''}${occ}>`
    + `<span>${esc(t(cle))}</span></label>`
  return `<section class="yfe-nouvel" aria-labelledby="yfe-nouvel-titre">`
    + `<h2 id="yfe-nouvel-titre" class="yfe-nouvel__titre">${esc(t('yfe.nouvel_titre'))}</h2>`
    + `<p class="small muted">${esc(t('yfe.nouvel_aide'))}</p>`
    + `<div class="yfe-nouvel__champs">`
    + `<label class="yfe-nouvel__champ yfe-nouvel__champ--nom"><span>${esc(t('yfe.nouvel_nom'))}</span>`
    + `<input type="text" data-nouvel-champ="nom" maxlength="${max}" value="${esc(b.nom || '')}" placeholder="${esc(t('yfe.nouvel_nom_exemple'))}" autocomplete="off" required${fautif('nom')}${occ}></label>`
    + `<label class="yfe-nouvel__champ"><span>${esc(t('yfe.nouvel_du'))}</span><input type="date" data-nouvel-champ="debut" value="${esc(b.debut || '')}" required${fautif('dates')}${occ}></label>`
    + `<label class="yfe-nouvel__champ"><span>${esc(t('yfe.nouvel_au'))}</span><input type="date" data-nouvel-champ="fin" value="${esc(b.fin || '')}" required${fautif('dates')}${occ}></label>`
    + `</div>`
    + `<label class="yfe-nouvel__case"><input type="checkbox" data-nouvel-champ="recurrent"${b.recurrent ? ' checked' : ''}${occ}><span>${esc(t('yfe.nouvel_recurrent'))}</span></label>`
    + `<fieldset class="yfe-nouvel__sorte" data-nouvel-sorte${b.recurrent ? '' : ' hidden'}><legend class="small">${esc(t('yfe.nouvel_sorte'))}</legend>`
    + radio('fixe', 'yfe.nouvel_fixe') + radio('variable', 'yfe.nouvel_variable') + `</fieldset>`
    // 4d, étape 3 : sur une date variable, « je ne connais pas encore les
    // dates exactes » — les dates saisies deviennent une période probable, avec
    // un rappel. Montré seulement pour « elles changent chaque année ».
    + `<div class="yfe-nouvel__probable" data-nouvel-probable${b.recurrent && b.sorte === 'variable' ? '' : ' hidden'}>`
    + `<label class="yfe-nouvel__case"><input type="checkbox" data-nouvel-champ="probables"${b.probables ? ' checked' : ''}${occ}><span>${esc(t('yfe.nouvel_probables'))}</span></label>`
    + `<label class="yfe-nouvel__champ" data-nouvel-rappel${b.probables ? '' : ' hidden'}><span>${esc(t('yfe.nouvel_rappel'))}</span>`
    + `<input type="date" data-nouvel-champ="rappel" value="${esc(b.rappel || '')}" aria-describedby="yfe-nouvel-rappel-aide"${fautif('rappel')}${occ}>`
    + `<span class="caption muted" id="yfe-nouvel-rappel-aide">${esc(t('yfe.nouvel_rappel_aide'))}</span></label>`
    + `</div>`
    + (b.message ? `<p class="yfe-message yfe-message--refus" id="yfe-nouvel-message" role="alert">${esc(b.message)}</p>` : '')
    + `<div class="yfe-geste__actions">`
    + `<button type="button" class="btn btn--primary" data-nouvel-creer${occ}>${esc(t('yfe.nouvel_creer'))}</button>`
    + `<button type="button" class="btn btn--secondary" data-nouvel-annuler${occ}>${esc(t('yfe.annuler'))}</button>`
    + `</div></section>`
}

// ─── 4d, étape 2 : modifier les dates, l'interrupteur (spec §19.9) ───────────
// Serveur : `PATCH /api/yield-evenements { id, debut, fin }` et
// `{ id, recurrence, confirme }`. L'interrupteur vaut pour l'ÉVÉNEMENT (toutes
// ses éditions) ; couper retire, après confirmation, les éditions revenues
// toutes seules et pas encore commencées (décision 8 de Thierry).

/** Une période d'édition, dans la langue de la page. */
export function periodeLisible (debut, fin, fmt) {
  const opts = { day: 'numeric', month: 'short', year: 'numeric' }
  const d = fmt.date(dateLocale(debut), opts)
  return debut === fin ? d : fmt.t('yfe.dates', { debut: d, fin: fmt.date(dateLocale(fin), opts) })
}
export const periodesLisibles = (liste, fmt) => (liste || []).map(p => periodeLisible(p.debut, p.fin, fmt)).join(', ')

/** L'interrupteur et la sorte, lus dans la récurrence du writer. */
export function etatRecurrence (recurrence) {
  return {
    recurrent: recurrence === 'annuelle_fixe' || recurrence === 'annuelle_ajustable',
    sorte: recurrence === 'annuelle_ajustable' ? 'variable' : 'fixe'
  }
}

/** Le corps du `PATCH` de dates, ou la raison de ne pas l'envoyer (confort : le writer revalide). */
export function corpsDesDates (b) {
  if (!b || !JOUR_ISO.test(String(b.debut || '')) || !JOUR_ISO.test(String(b.fin || ''))) return { erreur: 'yfe.ajout_err_dates', champ: 'dates' }
  if (b.fin < b.debut) return { erreur: 'yfe.ajout_err_ordre', champ: 'dates' }
  return { corps: { debut: b.debut, fin: b.fin } }
}

/** Le refus du `PATCH { id }`, dit à l'hôte. Codes : `api/yield-evenements.js`. */
export function erreurDeModif (r, t, limites = {}) {
  if (!r) return t('yfe.err_reseau')
  if (r.status === 401) return t('yfe.err_session')
  if (r.status === 403) return t('yfe.err_refus')
  // Une panne : la page a relu l'écran — « rien n'a changé » serait faux.
  if (r.status >= 500) return t('yfe.err_panne_relue')
  const code = String((r.data && r.data.error) || '')
  if (code === 'evenement_introuvable') return t('yfe.dates_err_introuvable')
  if (code === 'chevauche_une_autre_edition') return t('yfe.dates_err_chevauche')
  if (code === 'evenement_en_double') return t('yfe.ajout_err_doublon')
  if (code === 'periode_trop_longue') return t('yfe.ajout_err_trop_long', { max: (limites && limites.duree_max_jours) || 200 })
  if (/^periode invalide/.test(code)) return t('yfe.ajout_err_dates')
  const rappel = erreurDeRappel(code, t)
  if (rappel) return rappel
  return t('yfe.err_ecriture')
}

/** Un jour seul, dans la langue de la page (« 12 avril 2027 »). */
export function jourLisible (iso, fmt) {
  if (!JOUR_ISO.test(String(iso || ''))) return ''
  return fmt.date(dateLocale(iso), { day: 'numeric', month: 'long', year: 'numeric' })
}

/**
 * Ce qu'on ajoute au message d'un ajout réussi : la période probable et son
 * rappel (étape 3), l'édition revenue tout de suite (étape 2). Vide sinon.
 */
export function suiteDeLAjout (data, fmt) {
  const t = fmt.t
  const cree = (data && data.evenement) || {}
  const rv = data && data.revenue
  const parts = []
  if (cree.dates_probables === true && cree.rappel_le) {
    parts.push(t('yfe.ajout_probable', { rappel: jourLisible(cree.rappel_le, fmt) }))
  }
  if (rv && rv.debut && rv.fin) {
    parts.push(rv.dates_probables
      ? t('yfe.ajout_revenue_probable', { periode: periodeLisible(rv.debut, rv.fin, fmt), rappel: jourLisible(rv.rappel, fmt) })
      : t('yfe.ajout_revenue', { periode: periodeLisible(rv.debut, rv.fin, fmt) }))
  }
  return parts.length ? ' ' + parts.join(' ') : ''
}

/**
 * Ce qu'on dit après des dates modifiées : l'édition, et celles qui suivent ou
 * non. `etaitProbable` : l'édition était une période probable — la resserrer
 * éteint son alerte (étape 3, décision 14).
 */
export function messageDates (data, nom, fmt, etaitProbable = false) {
  const t = fmt.t
  const suivies = (data && data.suivies) || []
  const non = (data && data.non_suivies) || []
  return [t('yfe.dates_fait', { nom }),
    etaitProbable ? t('yfe.dates_fait_probable') : '',
    suivies.length ? t(suivies.length > 1 ? 'yfe.dates_suit_plusieurs' : 'yfe.dates_suit_une', { periodes: periodesLisibles(suivies, fmt) }) : '',
    non.length ? t('yfe.dates_non_suivie', { periodes: periodesLisibles(non, fmt) }) : ''].filter(Boolean).join(' ')
}

/** Ce qu'on dit après l'interrupteur. */
export function messageRecurrence (data, nom, fmt) {
  const t = fmt.t
  const rec = data && data.recurrence
  const creee = data && data.creee
  const base = rec === 'annuelle_fixe'
    ? (creee ? t('yfe.rec_fait_fixe_creee', { nom, periode: periodeLisible(creee.debut, creee.fin, fmt) }) : t('yfe.rec_fait_fixe', { nom }))
    : rec === 'annuelle_ajustable'
      ? (creee ? t('yfe.rec_fait_variable_creee', { nom, periode: periodeLisible(creee.debut, creee.fin, fmt), rappel: jourLisible(creee.rappel, fmt) })
        : t('yfe.rec_fait_variable', { nom }))
      : t('yfe.rec_fait_ponctuelle', { nom })
  const retirees = (data && data.retirees) || []
  return [base,
    retirees.length ? t('yfe.rec_fait_retirees', { periodes: periodesLisibles(retirees, fmt) }) : '',
    data && data.retour_differe ? t('yfe.rec_differe') : ''].filter(Boolean).join(' ')
}

// L'interrupteur d'un événement déclaré : il s'applique dès qu'on le touche
// (une confirmation s'intercale seulement quand une édition serait retirée).
function rendreRecurrence (e, ui, fmt) {
  const t = fmt.t
  // ⚠ ALLUMER DEMANDE D'ABORD LA SORTE (constat 10 de la review du 7 décembre
  // 2026) : appliquer « date fixe » d'office créait l'édition suivante, qu'un
  // hôte voulant « date variable » devait ensuite confirmer de retirer. Tant que
  // la sorte n'est pas choisie, la case est cochée, aucun choix ne l'est, et
  // rien ne part au serveur.
  const enAttente = !!(ui.rec && ui.rec.ev === idEvenement(e))
  const s = enAttente ? { recurrent: true, sorte: null } : etatRecurrence(e.recurrence)
  const occ = desactive(ui.occupe)
  const radio = (valeur, cle) => `<label class="yfe-nouvel__choix"><input type="radio" name="yfe-pied-sorte" value="${valeur}" data-pied-rec="sorte"${s.sorte === valeur ? ' checked' : ''}${occ}>`
    + `<span>${esc(t(cle))}</span></label>`
  return `<div class="yfe-pied-rec" role="group" aria-label="${esc(t('yfe.nouvel_recurrent'))}">`
    + `<label class="yfe-nouvel__case"><input type="checkbox" data-pied-rec="recurrent"${s.recurrent ? ' checked' : ''}${occ}><span>${esc(t('yfe.nouvel_recurrent'))}</span></label>`
    + `<fieldset class="yfe-nouvel__sorte" data-pied-rec-sorte${s.recurrent ? '' : ' hidden'}><legend class="small">${esc(t('yfe.nouvel_sorte'))}</legend>`
    + radio('fixe', 'yfe.nouvel_fixe') + radio('variable', 'yfe.nouvel_variable') + `</fieldset></div>`
}

// Le formulaire « Modifier les dates » : il remplace les boutons du pied, un
// seul geste à la fois. `b` : { debut, fin, message, invalide }.
function rendreDates (b, ui, fmt) {
  const t = fmt.t
  const occ = desactive(ui.occupe)
  const fautif = b.message && b.invalide === 'dates' ? ' aria-invalid="true" aria-describedby="yfe-dates-message"' : ''
  return `<div class="yfe-geste yfe-pied-dates" role="group" aria-labelledby="yfe-dates-aide">`
    + `<p class="small muted" id="yfe-dates-aide">${esc(t('yfe.dates_aide'))}</p>`
    + `<div class="yfe-nouvel__champs">`
    + `<label class="yfe-nouvel__champ"><span>${esc(t('yfe.nouvel_du'))}</span><input type="date" data-dates-champ="debut" value="${esc(b.debut || '')}" required${fautif}${occ}></label>`
    + `<label class="yfe-nouvel__champ"><span>${esc(t('yfe.nouvel_au'))}</span><input type="date" data-dates-champ="fin" value="${esc(b.fin || '')}" required${fautif}${occ}></label>`
    + `</div>`
    + (b.message ? `<p class="yfe-message yfe-message--refus" id="yfe-dates-message" role="alert">${esc(b.message)}</p>` : '')
    + `<div class="yfe-geste__actions">`
    + `<button type="button" class="btn btn--primary" data-dates-enregistrer${occ}>${esc(t('yfe.dates_enregistrer'))}</button>`
    + `<button type="button" class="btn btn--secondary" data-dates-annuler${occ}>${esc(t('yfe.annuler'))}</button>`
    + `</div></div>`
}

// 4d, étape 3 : le formulaire « Changer la date de rappel ». `b` : { valeur, message }.
function rendreRappel (b, ui, fmt) {
  const t = fmt.t
  const occ = desactive(ui.occupe)
  const fautif = b.message ? ' aria-invalid="true" aria-describedby="yfe-rappel-message"' : ''
  return `<div class="yfe-geste yfe-pied-rappel" role="group" aria-labelledby="yfe-rappel-aide">`
    + `<p class="small muted" id="yfe-rappel-aide">${esc(t('yfe.rappel_aide'))}</p>`
    + `<div class="yfe-nouvel__champs">`
    + `<label class="yfe-nouvel__champ"><span>${esc(t('yfe.rappel_champ'))}</span><input type="date" data-rappel-champ value="${esc(b.valeur || '')}" required${fautif}${occ}></label>`
    + `</div>`
    + (b.message ? `<p class="yfe-message yfe-message--refus" id="yfe-rappel-message" role="alert">${esc(b.message)}</p>` : '')
    + `<div class="yfe-geste__actions">`
    + `<button type="button" class="btn btn--primary" data-rappel-enregistrer${occ}>${esc(t('yfe.rappel_enregistrer'))}</button>`
    + `<button type="button" class="btn btn--secondary" data-rappel-annuler${occ}>${esc(t('yfe.annuler'))}</button>`
    + `</div></div>`
}

// La ligne d'une édition probable : ce qu'elle est, et quand l'hôte sera prévenu.
function rendreProbable (e, ui, fmt) {
  const t = fmt.t
  const occ = desactive(ui.occupe)
  return `<div class="yfe-pied-probable" role="group" aria-labelledby="yfe-probable-ligne">`
    + `<p class="small" id="yfe-probable-ligne">${esc(t('yfe.probable_ligne', { rappel: jourLisible(e.rappel_le, fmt) }))}</p>`
    + `<div class="yfe-pied">`
    + `<button type="button" class="yfe-pied__lien" data-pied="dates_bonnes"${occ}>${esc(t('yfe.pied_dates_bonnes'))}</button>`
    + `<button type="button" class="yfe-pied__lien" data-pied="rappel"${occ}>${esc(t('yfe.pied_rappel'))}</button>`
    + `</div></div>`
}

/**
 * Le pied de l'événement ouvert : les gestes que son ORIGINE permet
 * (`DROITS`, `lib/yield/calendrier-pilotage.js`) — une date commerciale se
 * coupe et se reprend, un événement déclaré se supprime, un officiel ni l'un
 * ni l'autre. `ui` : { ecrire, occupe, pied: { ev, quoi, retirees? } | null,
 * dates: { ev, debut, fin, message, invalide } | null }.
 * 4d, étape 2 : un événement déclaré a en plus « Modifier les dates » et
 * l'interrupteur « Revient chaque année ».
 * ⚠ MASQUER N'EST PAS PROTÉGER : sans `ecrire`, rien ne s'affiche, et le
 * serveur refuse de toute façon en 403 (`reglages: write`).
 */
export function rendrePied (e, ui, fmt) {
  if (!ui || !ui.ecrire || !e) return ''
  const t = fmt.t
  const d = e.droits || {}
  const id = idEvenement(e)
  const occ = desactive(ui.occupe)
  const nom = nomDe(e, fmt)
  const conf = ui.pied && ui.pied.ev === id ? ui.pied.quoi : null
  // Décision 10 (7 décembre 2026) : supprimer une édition à date fixe arrête son
  // retour — l'avertissement le dit. Une date variable aussi depuis l'étape 3 :
  // elle revient seule sur sa période probable.
  const avertirSuppr = e.recurrence === 'annuelle_fixe' || e.recurrence === 'annuelle_ajustable'
    ? 'yfe.pied_supprimer_avertir_fixe' : 'yfe.pied_supprimer_avertir'
  // Un événement DÉCLARÉ, avec sa ligne : le seul qui se modifie.
  const declare = !!(d.supprimable && e.id)
  if (conf === 'retrait') {
    const ret = (ui.pied && ui.pied.retirees) || []
    // Étape 3 : changer de SORTE retire aussi — mais l'événement revient
    // toujours, sous l'autre sorte. « Ne reviendra plus » serait faux.
    const change = ui.pied && ui.pied.recurrence && ui.pied.recurrence !== 'ponctuelle'
    const cle = change ? (ret.length > 1 ? 'yfe.rec_change_plusieurs' : 'yfe.rec_change_une')
      : (ret.length > 1 ? 'yfe.rec_retrait_plusieurs' : 'yfe.rec_retrait_une')
    return `<div class="yfe-geste yfe-pied" role="group" aria-labelledby="yfe-pied-avertir">`
      + `<p class="small" id="yfe-pied-avertir">${esc(t(cle, { nom, periodes: periodesLisibles(ret, fmt) }))}</p>`
      + `<div class="yfe-geste__actions">`
      + `<button type="button" class="btn btn--primary" data-pied-confirmer aria-describedby="yfe-pied-avertir"${occ}>${esc(t('yfe.rec_retrait_ok'))}</button>`
      + `<button type="button" class="btn btn--secondary" data-pied-annuler${occ}>${esc(t('yfe.annuler'))}</button>`
      + `</div></div>`
  }
  if (declare && ui.dates && ui.dates.ev === id) return rendreDates(ui.dates, ui, fmt)
  if (declare && e.dates_probables && ui.rappel && ui.rappel.ev === id) return rendreRappel(ui.rappel, ui, fmt)
  // La confirmation remplace les boutons : un seul geste à la fois.
  if (conf === 'couper' || conf === 'supprimer') {
    // Le groupe est nommé par son avertissement, et le bouton qui reçoit le
    // focus y renvoie : « leurs prix vont changer » est lu avant de confirmer.
    return `<div class="yfe-geste yfe-pied" role="group" aria-labelledby="yfe-pied-avertir">`
      + `<p class="small" id="yfe-pied-avertir">${esc(t(conf === 'couper' ? 'yfe.pied_couper_avertir' : avertirSuppr, { nom }))}</p>`
      + `<div class="yfe-geste__actions">`
      + `<button type="button" class="btn btn--primary" data-pied-confirmer aria-describedby="yfe-pied-avertir"${occ}>${esc(t(conf === 'couper' ? 'yfe.pied_couper_ok' : 'yfe.pied_supprimer_ok'))}</button>`
      + `<button type="button" class="btn btn--secondary" data-pied-annuler${occ}>${esc(t('yfe.annuler'))}</button>`
      + `</div></div>`
  }
  const boutons = []
  if (d.desactivable) boutons.push(e.actif
    ? `<button type="button" class="yfe-pied__lien" data-pied="couper"${occ}>${esc(t('yfe.pied_couper'))}</button>`
    : `<button type="button" class="yfe-pied__lien" data-pied="reprendre"${occ}>${esc(t('yfe.pied_reprendre'))}</button>`)
  if (declare) boutons.push(`<button type="button" class="yfe-pied__lien" data-pied="dates"${occ}>${esc(t('yfe.pied_dates'))}</button>`)
  if (d.supprimable && e.id) boutons.push(`<button type="button" class="yfe-pied__lien" data-pied="supprimer"${occ}>${esc(t('yfe.pied_supprimer'))}</button>`)
  // L'interrupteur ne s'affiche que si l'écran connaît la récurrence : sans
  // elle (serveur d'avant l'étape 2), il mentirait sur l'état.
  const rec = declare && e.recurrence ? rendreRecurrence(e, ui, fmt) : ''
  // Étape 3 : une période probable se dit d'abord, avec ses deux gestes.
  const probable = declare && e.dates_probables ? rendreProbable(e, ui, fmt) : ''
  return probable + rec + (boutons.length ? `<div class="yfe-pied">${boutons.join('')}</div>` : '')
}

/**
 * La liste, par mois. `ui` : { filtre, ouvert (id d'événement ou null),
 * nuit (date touchée dans l'événement ouvert, ou null), ecrire (bool),
 * choix (Set de dates), geste, message, occupe, cransConfirmer }.
 * ⚠ `ecrire` VIENT DU SERVEUR (`droits_ecriture`) ET D'UNE RÉPONSE FRAÎCHE :
 * la page le refuse à un écran peint depuis le cache. Masquer les gestes est un
 * confort ; le refus, c'est le 403 de `PUT` / `PATCH` (règle du masquage).
 * @param jourLong (nomFrancaisDuJour) → nom du jour dans la langue de la page
 */
export function rendreListe (data, idx, ui, fmt, jourLong) {
  const ecrire = !!ui.ecrire
  // Pas `instanceof Set` : un Set d'un autre domaine (une iframe, le banc de
  // test) n'en serait pas un, et le choix disparaîtrait de l'écran sans un mot.
  const choix = ui.choix && typeof ui.choix.has === 'function' ? ui.choix : new Set()
  const groupes = groupesParMois(data.evenements || [], data.fenetre, ui.filtre)
  const orphelines = rendreSansEvenement(data, fmt, jourLong, { ...ui, ecrire })
  if (!groupes.length) return `<p class="muted">${esc(fmt.t((data.evenements || []).length ? 'yfe.aucun_dans_filtre' : 'yfe.vide'))}</p>` + orphelines
  return groupes.map(g => {
    const cartes = g.evenements.map(e => {
      const id = idEvenement(e)
      const ouvert = ui.ouvert === id
      const r = resumeEvenement(e, idx)
      const badges = [`<span class="yfe-badge">${esc(fmt.t('yfe.famille_' + e.famille))}</span>`]
      if (r.regle) badges.push(`<span class="yfe-badge yfe-badge--regle">${esc(fmt.t('yfe.regle_par_vous'))}</span>`)
      if (e.actif && porteUnReglage(e, idx)) badges.push(`<span class="yfe-badge">${esc(fmt.t('yfe.chaque_annee'))}</span>`)
      if (!e.actif) badges.push(`<span class="yfe-badge">${esc(fmt.t('yfe.coupe'))}</span>`)
      // 4d, étape 2 : une édition créée par le retour automatique le dit.
      if (e.reconduit_auto) badges.push(`<span class="yfe-badge">${esc(fmt.t('yfe.revenu_seul'))}</span>`)
      // 4d, étape 3 : des dates probables le disent, pour tous (lecture comprise).
      if (e.dates_probables) badges.push(`<span class="yfe-badge yfe-badge--probable">${esc(fmt.t('yfe.dates_probables'))}</span>`)
      let detail = ''
      if (ouvert) {
        // Une date coupée ne se règle pas (elle se reprend au pied, 4d), et un
        // événement que son origine dirait non ajustable non plus.
        const reglable = ecrire && e.actif && !(e.droits && e.droits.ajustable === false)
        const g2 = ui.geste && ui.geste.ev === id ? ui.geste : null
        const eteintes = (ui.couches && ui.couches.eteintes) || []
        const sel = { ecrire: reglable, nuit: ui.nuit || null, choix, positions: reglable ? positionsParDate(e) : new Map(), eteintes }
        const uiCarte = { ...ui, ecrire: reglable, choix, geste: g2 }
        const legende = `<p class="yfe-legende-zones caption"><span class="yfe-lz yfe-lz--evenement"></span>${esc(fmt.t('yfe.legende_evenement'))}`
          + `<span class="yfe-lz yfe-lz--rayonnement"></span>${esc(fmt.t('yfe.legende_rayonnement'))}`
          + `<span class="yfe-lz yfe-lz--regle"></span>${esc(fmt.t('yfe.legende_regle'))}</p>`
        const message = ui.message && ui.message.ev === id ? `<p class="yfe-message" role="status">${esc(ui.message.texte)}</p>` : ''
        detail = `<div class="yfe-ev__detail">`
          // 4b : les pastilles des années, au-dessus du calendrier qu'elles
          // remplissent (maquette) — pour tous, réglage ou non : c'est un
          // affichage.
          + (e.actif ? rendreCouches(e, ui, fmt, data) + legende + rendreCalendrier(e, idx, data, sel, fmt) : `<p class="muted small">${esc(fmt.t('yfe.coupe_detail'))}</p>`)
          + message
          + (reglable ? rendreGestes(e, data, uiCarte, fmt) : '')
          + rendreCransDAvant(e, { ...uiCarte, ecrire: ecrire && e.actif }, fmt)
          + rendreSansNuit(e, data, fmt, jourLong, uiCarte)
          + rendreGeste(g2 && g2.source === 'ligne' ? g2 : null, fmt)
          // 4d : le pied — couper, reprendre, supprimer. `ecrire` (droits frais
          // du serveur), pas `reglable` : une date coupée se REPREND.
          + rendrePied(e, { ecrire, occupe: ui.occupe, pied: ui.pied || null, dates: ui.dates || null, rec: ui.rec || null, rappel: ui.rappel || null }, fmt)
          + `</div>`
      }
      return `<article class="yfe-ev${ouvert ? ' yfe-ev--ouvert' : ''}" data-ev="${esc(id)}">`
        + `<button type="button" class="yfe-ev__tete" data-ouvrir="${esc(id)}" aria-expanded="${ouvert}">`
        + `<span class="yfe-ev__titre"><span class="yfe-ev__nom">${esc(nomDe(e, fmt))}</span>${badges.join('')}</span>`
        + `<span class="yfe-ev__dates small muted">${esc(datesHtml(e, fmt))}</span>`
        + `<span class="yfe-ev__resume">${e.actif ? resumeHtml(r, fmt) : ''}</span>`
        + `</button>${detail}</article>`
    }).join('')
    return `<section class="yfe-mois"><h2 class="yfe-mois__titre">${esc(fmt.date(g.date, { month: 'long', year: 'numeric' }))}</h2>${cartes}</section>`
  }).join('') + orphelines
}

/** Le nom d'un jour (« samedi ») dans la langue de la page, par une date de référence. */
export function jourLongPar (date) {
  // Le lundi 3 janvier 2028 : une référence quelconque, seul le jour compte.
  return jour => {
    const i = JOURS.indexOf(jour)
    return i < 0 ? jour : date(new Date(2028, 0, 3 + i), { weekday: 'long' })
  }
}

/**
 * Ce qu'on garde dans le cache du navigateur : jamais l'état d'une nuit
 * (vendue, ouverte, ✎), et jamais les SÉJOURS (4b) — ce sont des
 * réservations : elles se relisent, elles ne s'affichent pas depuis un cache
 * (spec §16.7, point 3). Le cache garde le reste de l'écran, dont le bilan des
 * années passées (`evenements[].annees`).
 */
export function pourLeCache (data) {
  if (!data || typeof data !== 'object') return data
  const { sejours, ...reste } = data
  if (!Array.isArray(reste.nuits)) return reste
  return { ...reste, nuits: reste.nuits.map(({ vendue, ouverte, prix_hote, prix_calendrier, ...r }) => r) }
}

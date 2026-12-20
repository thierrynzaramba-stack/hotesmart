// shared/yield-noms-moteur.js
// LES NOMS QUE LE MOTEUR ENVOIE, DANS LA LANGUE DE L'HÔTE — POUR L'AFFICHAGE
// SEULEMENT (lot 3c, décisions de Thierry du 20 décembre 2026).
//
// ⚠⚠ RIEN ICI NE TOUCHE AU MOTEUR. Le moteur nomme ses périodes en français, et
// ces noms restent ses clés : `libelle` d'une nuit (« Vacances de Noël »,
// « pont Ascension », « week-end prolongé (Lundi de Pâques) »), `nom` d'une
// entrée du calendrier (« Vacances d'Hiver — votre zone »), `nom` d'une date
// commerciale (« Saint-Valentin »). Ce module ne fait que les ÉCRIRE pour
// l'écran.
//
// ⚠ CE QUI N'EST PAS UN NOM DU MOTEUR RESTE TEL QUEL. Un événement déclaré par
// l'hôte porte le nom qu'IL a tapé : on ne le traduit pas, même s'il ressemble
// à une date connue. Le segment le dit (`evenement:…`), pas le texte.
//
// ⚠ UN NOM INCONNU RESTE TEL QUEL, en français : mieux vaut un nom honnêtement
// non traduit qu'un nom à moitié traduit (même règle que
// shared/yield-libelles-feries.js).
//
// ⚠ LE FRANÇAIS DE CE FICHIER EST LA SOURCE : `fr.json` en porte la copie
// exacte, comparée au caractère par tests/yield-moteur-i18n.test.js.

import { titreFerie, titrePont, titreWeekEnd } from './yield-libelles-feries.js'
import { cleCourte } from './yield-motifs.js'

// Les vacances du calendrier scolaire officiel (import `vacances_scolaires`),
// par leur nom court — celui de `nomCourt` dans lib/yield/reference.js, mis en
// clé par `cleCourte`. `nom` : le nom officiel, tel que le moteur l'envoie ;
// `court` : le nom court, tel que `nomSegment` l'écrivait avant le lot 3c
// (« Noël », « Pont de l'ascension ») — le français ne bouge pas.
// ⚠ « Début des Vacances d'Été » est un MARQUEUR d'un jour, présent en
// production (dette 33) : il n'a pas le préfixe « Vacances de », donc sa clé
// garde « debut_des ». Relevé en revue du lot 3c, constat 1.
export const VACANCES = {
  toussaint: { nom: 'Vacances de la Toussaint', court: 'Toussaint' },
  noel: { nom: 'Vacances de Noël', court: 'Noël' },
  hiver: { nom: 'Vacances d\'Hiver', court: 'Hiver' },
  printemps: { nom: 'Vacances de Printemps', court: 'Printemps' },
  pont_de_l_ascension: { nom: 'Pont de l\'Ascension', court: 'Pont de l\'ascension' },
  ete: { nom: 'Vacances d\'Été', court: 'Été' },
  debut_des_vacances_d_ete: { nom: 'Début des Vacances d\'Été', court: 'Début des vacances d\'été' }
}

// Les dates commerciales (lib/yield/dates-commerciales.js), par leur clé de
// segment (`commercial:<clé>`). Le test vérifie la liste contre le moteur.
export const COMMERCIALES = {
  saint_valentin: 'Saint-Valentin',
  reveillon_nouvel_an: 'Réveillon du Nouvel An',
  reveillon_noel: 'Réveillon de Noël'
}

const PREFIXE_VACANCES = /^vacances\s+(?:de\s+la\s+|de\s+l['’]\s*|des\s+|de\s+|d['’]\s*|du\s+)/i
const SUFFIXE_ZONE = / — (votre zone|autre zone)$/

// La clé d'un nom officiel de vacances : `nomCourt` du moteur, puis `cleCourte`.
export const cleVacances = nom => cleCourte(String(nom || '').replace(PREFIXE_VACANCES, ''))

function traduit (t, cle, francais, vars) {
  if (typeof t !== 'function') return francais
  const v = t(cle, vars)
  return typeof v === 'string' && v && v !== cle ? v : francais
}

/** Le nom officiel d'une période de vacances, dans la langue de l'hôte. */
export function nomVacances (nom, t = null) {
  const cle = cleVacances(nom)
  return VACANCES[cle] ? traduit(t, `ymv.${cle}`, nom) : nom
}

/** Le nom court (frise d'Événements) : « Noël », « Christmas », « Navidad ». */
export function nomCourtVacances (nom, t = null) {
  const cle = cleVacances(nom)
  return VACANCES[cle] ? traduit(t, `ymvc.${cle}`, VACANCES[cle].court) : null
}

/** Le nom d'une date commerciale, par sa clé de segment (`commercial:<clé>`). */
export function nomCommercial (segment, nom, t = null) {
  const cle = String(segment || '').split(':')[1]
  return COMMERCIALES[cle] ? traduit(t, `ymc.${cle}`, nom || COMMERCIALES[cle]) : nom
}

/**
 * Le nom à l'écran d'une période nommée par le moteur.
 * @param {{ segment: string, nom: string }} p  le segment de la nuit ou de
 *   l'entrée, et le nom que le moteur a posé (`libelle` d'une nuit, `nom`
 *   d'une entrée du calendrier).
 * @param t  la fonction de traduction de la page ; sans elle, les formes
 *   françaises de la table (« Pont de l’Ascension », « Week-end de Pâques »).
 * @returns le nom, ou `null` s'il n'y en a pas.
 */
export function nomDuMoteur ({ segment, nom } = {}, t = null) {
  if (!nom) return null
  const base = String(segment || '').split(':')[0]
  const brut = String(nom)
  if (base === 'ferie') return titreFerie(brut, t) || brut
  if (base === 'pont') {
    const m = /^pont\s+(.+)$/i.exec(brut)
    return titrePont(m ? m[1] : brut, t) || brut
  }
  if (base === 'week_end_prolonge') {
    const m = /^week-end prolongé \((.+)\)$/i.exec(brut)
    return (m && titreWeekEnd(m[1], typeof t === 'function' ? t : null)) || brut
  }
  if (base === 'vacances_zone_du_bien' || base === 'vacances_autre_zone') {
    const z = SUFFIXE_ZONE.exec(brut)
    const officiel = z ? brut.slice(0, z.index) : brut
    const traduitNom = nomVacances(officiel, t)
    if (!z) return traduitNom
    // Le suffixe de zone : les chaînes d'Événements, qui le disent déjà dans
    // les trois langues.
    const cle = z[1] === 'votre zone' ? 'yfe.nom_vacances_zone' : 'yfe.nom_vacances_autre'
    return traduit(t, cle, `${traduitNom} — ${z[1]}`, { nom: traduitNom })
  }
  if (base === 'commercial') return nomCommercial(segment, brut, t)
  return brut
}

// Ce que `fr.json` doit porter au caractère pour ces noms.
export function textesFrancais () {
  const out = {}
  for (const [cle, v] of Object.entries(VACANCES)) { out[`ymv.${cle}`] = v.nom; out[`ymvc.${cle}`] = v.court }
  for (const [cle, nom] of Object.entries(COMMERCIALES)) out[`ymc.${cle}`] = nom
  return out
}

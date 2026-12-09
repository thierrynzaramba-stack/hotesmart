// tests/yf-ecran-periodes.test.js
// L'ECRAN « QUAND VOS PRIX BOUGENT » — la refonte du 28 octobre 2026.
// Spec : docs/specs/spec-yf-ecran-periodes.md
//
// ⚠ LA POP-UP EST RETIREE LE 9 DECEMBRE 2026 (sous-lot 4d, etape 4, spec
// docs/specs/spec-yf-ecran-evenements.md §19.13) : « Quand vos prix bougent »
// MENE desormais a la page des evenements, qui porte tout son inventaire (§7 et
// §19.4). Restent ici les CINQ garde-fous du serveur et du moteur, qui ne
// dependaient pas de la pop-up. Les vingt-sept garde-fous de RENDU de la pop-up
// sont partis avec elle ; chacun est soit TRANSPOSE (un test de la page tient la
// meme promesse), soit SANS OBJET (la fonction est retiree par decision). Le
// tableau, un par un, est au §19.13 de la spec — un garde-fou ne disparait pas
// sans une ligne qui dit ou il est passe. Le module de la pastille
// (`shared/yield-niveau-periode.js`), que plus aucune page n'importait, est
// retire avec elle.
//
// ⚠ POURQUOI CE FICHIER EST EN PARTIE SOURCE, ET POURQUOI C'EST DIT.
// `apps/yield/prix.html` n'a pas de banc : c'est une page de 2 000 lignes sans
// i18n et sans module extractible en bloc. Le depot teste deja cette page au
// SOURCE (tests/pilote-fenetre.test.js, tests/prix-hote.test.js), et ce
// fichier suit la meme pratique — mais il EXECUTE ce qui porte de la logique :
// les dates en toutes lettres et les cinq etats d'effet sont extraits de la
// page et lances pour de vrai. Un test qui ne ferait que grep dirait que le
// code CONTIENT quelque chose, pas qu'il le FAIT.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8')
const PAGE = () => lire('apps/yield/prix.html')
const sansCommentaires = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/^[ \t]*\/\/.*$/gm, ' ')

// ═══════════════════════════════════════════════════════════════════════════
// 1. DOUZE MOIS, EN UN SEUL APPEL
// ═══════════════════════════════════════════════════════════════════════════

test('LE TEST QUI COMPTE : `crans = 0` n est pas `crans = null` — DEUX tests, un pour chacun', () => {
  // ⚠⚠ PRECISION DE THIERRY DU 3 NOVEMBRE 2026, mot pour mot : « crans = 0
  // n'est pas crans = null. 0 = mesure sans effet → la pastille affiche le
  // niveau ORDINAIRE du bien. null = inconnu → "Automatique", sans niveau
  // invente. Un test pour chacun. »
  //
  // ⚠ ET ON MESURE LE SERVEUR, PAS UNE COPIE. L'ancien test lisait deux
  // fonctions de la PAGE (`effetClasse`, `effetMot`) qui traduisaient les
  // crans en mots inventes. Ces mots sont partis ; ce qui porte la difference
  // est maintenant `niveaux_jour`, pose par lib/yield/calendrier-pilotage.js
  // avec la formule du moteur. C'est donc lui qu'on interroge.
  const { calendrier } = require('../lib/yield/calendrier-pilotage.js')
  const R = require('../lib/yield/reference.js')
  const ctx = R.construireContexte({ zoneBien: 'A', vacances: [], evenements: [], debut: '2026-11-01', fin: '2026-12-31' })
  // Une structure ordinaire a RELIEF : la semaine a Moyen (1), le week-end a
  // Haut (2). C'est ce relief que le cran doit conserver.
  const pj = new Map()
  for (const j of R.JOURS_SEMAINE) {
    pj.set(`${R.SEGMENTS.HORS_VACANCES}|${j}`,
      { fiable: true, indice: (j === 'samedi' || j === 'dimanche') ? 2 : 1 })
  }
  const lire = (cransFerie) => {
    const pos = new Map([
      [R.SEGMENTS.HORS_VACANCES, { fiable: true, indice: 1, niveau: 'Moyen', crans: 0, mediane: 100, echantillon: 50 }],
      ['ferie', cransFerie === null
        ? { fiable: false, indice: null, niveau: null, crans: null, echantillon: 0 }
        : { fiable: true, indice: 1 + cransFerie, niveau: 'x', crans: cransFerie, mediane: 120, echantillon: 20 }]
    ])
    const l = calendrier({ contexte: ctx, debut: '2026-11-01', fin: '2026-12-31',
      positions: pos, positions_jour: pj, evenements: [] })
    return l.find(e => e.segment === 'ferie')
  }

  // ── crans = 0 : une MESURE, qui dit « cette periode ne pousse rien » ──
  const zero = lire(0)
  assert.ok(zero, 'le ferie doit etre dans la liste')
  assert.equal(zero.crans, 0, 'le cas teste est bien 0, pas null')
  assert.ok(zero.niveaux_jour, 'a 0 crans, la pastille a bien un niveau : celui du bien')
  assert.equal(zero.niveaux_jour.lundi, 'Moyen', 'la semaine garde le niveau ordinaire')
  assert.equal(zero.niveaux_jour.samedi, 'Haut', 'et le week-end le sien : le relief est conserve')

  // ── crans = null : l ABSENCE de mesure, et on n invente rien ──────────
  const inconnu = lire(null)
  assert.ok(inconnu, 'le ferie doit etre dans la liste meme sans mesure')
  assert.equal(inconnu.crans, null, 'le cas teste est bien null, pas 0')
  assert.equal(inconnu.niveaux_jour, null,
    'sans mesure, AUCUN niveau — un niveau affiche sans mesure serait un chiffre faux')

  // ── et les deux ne se confondent jamais ──────────────────────────────
  assert.notDeepEqual(zero.niveaux_jour, inconnu.niveaux_jour,
    '0 et null doivent rendre deux choses differentes, sinon la distinction est perdue')

  // (La pastille de la pop-up — « 2 · Moyen » d'un cote, rien de l'autre —
  // est partie avec elle le 9 decembre 2026, et son module avec.)
})

test('LE TEST QUI COMPTE : un cran POUSSE la structure en gardant ses reliefs', () => {
  // La formule du moteur, montree a l ecran :
  //   niveau de la nuit = niveau(hors vacances | son jour) + crans
  // Un bien a relief (semaine Moyen, week-end Haut) pousse de 2 crans donne
  // Tres haut en semaine ET Exceptionnel le week-end — le meme cran, l ecart
  // conserve. C'est ce que le vocabulaire invente aplatissait.
  const { calendrier } = require('../lib/yield/calendrier-pilotage.js')
  const R = require('../lib/yield/reference.js')
  const ctx = R.construireContexte({ zoneBien: 'A', vacances: [], evenements: [], debut: '2026-11-01', fin: '2026-12-31' })
  const pj = new Map()
  for (const j of R.JOURS_SEMAINE) {
    pj.set(`${R.SEGMENTS.HORS_VACANCES}|${j}`,
      { fiable: true, indice: (j === 'samedi' || j === 'dimanche') ? 2 : 1 })
  }
  const pos = new Map([
    [R.SEGMENTS.HORS_VACANCES, { fiable: true, indice: 1, niveau: 'Moyen', crans: 0, mediane: 100, echantillon: 50 }],
    ['ferie', { fiable: true, indice: 3, niveau: 'Très haut', crans: 2, mediane: 160, echantillon: 20 }]
  ])
  const e = calendrier({ contexte: ctx, debut: '2026-11-01', fin: '2026-12-31',
    positions: pos, positions_jour: pj, evenements: [] }).find(x => x.segment === 'ferie')
  assert.equal(e.niveaux_jour.mardi, 'Très haut', 'Moyen + 2 crans')
  assert.equal(e.niveaux_jour.samedi, 'Exceptionnel', 'Haut + 2 crans — le relief est garde')

  // (La pastille, le nom des jours qui different et la borne des fleches ▲ ▼
  // vivaient dans `shared/yield-niveau-periode.js`, le module de la pop-up :
  // retire avec elle le 9 decembre 2026. Les fleches l'etaient deja, par
  // decision — Q6, 9 novembre 2026.)
})

test('LE TEST QUI COMPTE : le serveur sert positions_jour, et l ecran ne le recalcule pas', () => {
  // ⚠ ZERO REQUETE DE PLUS, ZERO APPEL DE PLUS. grilleDuBien la calcule deja
  // dans le meme appel (lib/yield/suggestion.js) et l endpoint la JETAIT.
  // Precedent etabli : api/yield-prix.js la sert deja.
  const api = lire('api/yield-evenements.js')
  assert.match(api, /positionsJour = g\.grille\.positions_jour/,
    'l endpoint doit prendre positions_jour dans la reponse qu il a deja')
  assert.match(api, /positions_jour: positionsJour/,
    'et la passer a calendrier()')
  // Et il n y a qu UN appel a grilleDuBien : si la mesure en demandait un
  // second, la case PERFORMANCE du lot serait fausse.
  assert.equal((api.match(/await grilleDuBien\(/g) || []).length, 1,
    'un seul appel a la grille, comme avant le lot')

  // ⚠ ET LA FORMULE N EST PAS REECRITE DANS L ECRAN. Si la page recalculait un
  // niveau a partir des crans, elle ferait un second moteur, qui divergerait
  // au premier changement de l autre.
  const src = sansCommentaires(PAGE())
  assert.doesNotMatch(src, /indice \+ crans|crans \+ indice/,
    'la page ne recompose jamais un niveau : elle lit niveaux_jour')
  const moteur = lire('lib/yield/calendrier-pilotage.js')
  // ⚠ LES QUATRE BRANCHES DU MOTEUR, PAS UNE SEULE — constat de review, et
  // c'etait le defaut que mon propre commentaire disait vouloir eviter. Le
  // moteur fait passer la MESURE PROPRE du couple segment|jour avant le
  // modele en crans : sans elle, un ferie du samedi mesure a Base s affichait
  // « Tres haut » dans la pop-up pendant que Prediction de prix rendait
  // « Base, 80 € ». Trois niveaux d ecart sur la meme nuit, entre deux ecrans.
  assert.match(moteur, /const indiceModele = structure \? borne\(structure\.indice \+ \(e\.crans \|\| 0\)\) : null/,
    'le modele en crans, comme dans suggestion.js')
  assert.match(moteur, /const indiceMesure = fiable\(mesure\) \? mesure\.indice : null/,
    'ET la mesure propre du couple, que le moteur fait passer AVANT')
  assert.match(moteur, /structure = fiable\(structJour\) \? structJour : \(fiable\(structSeg\) \? structSeg : null\)/,
    'ET le repli du moteur quand le jour n est pas fiable')
  assert.match(moteur, /if \(e\.crans == null\) return null/,
    'ET la regle de Thierry par-dessus : null n est jamais un niveau')
})

test('LE TEST QUI COMPTE : le repli du moteur joue, et on le MESURE', () => {
  // ⚠ UNE ASSERTION DE TEXTE NE SUFFISAIT PAS, et la mutation l'a prouve :
  // la chaine \`fiable(structSeg) ? structSeg : null\` apparait DEUX fois — dans
  // niveauxDuJour et dans structureDuJour. En retirer une laissait le test
  // vert. On execute donc, au lieu de lire.
  const { calendrier } = require('../lib/yield/calendrier-pilotage.js')
  const R = require('../lib/yield/reference.js')
  const ctx = R.construireContexte({ zoneBien: 'A', vacances: [], evenements: [], debut: '2026-08-01', fin: '2026-09-30' })
  // AUCUN jour ordinaire fiable — seul le segment « hors vacances » l'est.
  const pj = new Map()
  for (const j of R.JOURS_SEMAINE) pj.set(`${R.SEGMENTS.HORS_VACANCES}|${j}`, { fiable: false, indice: null })
  const pos = new Map([
    [R.SEGMENTS.HORS_VACANCES, { fiable: true, indice: 1, niveau: 'Moyen', crans: 0, mediane: 100, echantillon: 50 }],
    ['ferie', { fiable: true, indice: 2, niveau: 'Haut', crans: 1, mediane: 120, echantillon: 20 }]
  ])
  const e = calendrier({ contexte: ctx, debut: '2026-08-01', fin: '2026-09-30',
    positions: pos, positions_jour: pj, evenements: [] }).find(x => x.segment === 'ferie')
  // Le moteur replie sur la position du segment ordinaire : Moyen + 1 = Haut.
  assert.ok(e.niveaux_jour, 'sans le repli, la pastille dirait « Automatique » a cote d un « +1 cran »')
  assert.equal(e.niveaux_jour.lundi, 'Haut', 'Moyen (repli du segment) + 1 cran')
  // Et la structure servie a la fleche replie de la meme facon.
  assert.ok(e.structure_jour, 'la structure doit replier aussi, sinon la fleche ne promet rien')
  assert.equal(e.structure_jour.lundi, 1, 'l indice ordinaire vient du segment')
})

test('LE TEST QUI COMPTE : `private, no-store` AVANT le premier refus de yield-evenements', () => {
  // ⚠ La case performance de la spec s'y etait ENGAGEE, et je ne l avais pas
  // fait. Cette reponse porte DOUZE MOIS de reglages tarifaires d un compte
  // en un seul appel depuis ce lot : sur le defaut de Vercel
  // (`public, max-age=0, must-revalidate`), un cache partage est AUTORISE a
  // la stocker.
  const src = lire('api/yield-evenements.js')
  const i = src.indexOf('module.exports = async (req, res) => {')
  const j = src.indexOf('return res.status(400)')
  assert.ok(i > 0 && j > i, 'le handler est introuvable')
  const avantLePremierRefus = src.slice(i, j)
  assert.match(avantLePremierRefus, /res\.setHeader\('cache-control', 'private, no-store'\)/,
    'l en-tete doit etre pose avant le PREMIER refus, pas avant la garde')
  assert.match(avantLePremierRefus, /res\.setHeader\('vary', 'authorization, x-compte'\)/,
    'la reponse depend du jeton ET du compte choisi')
})

// ═══════════════════════════════════════════════════════════════════════════
// 7. LA FENETRE PASSE AU-DESSUS DU ☰
// ═══════════════════════════════════════════════════════════════════════════

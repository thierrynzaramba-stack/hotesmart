// lib/yield/contexte-du-bien.js — TOUT CE QUI FAIT LE PRIX D'UN BIEN, LU UNE FOIS.
// Lot 4.6.4 (moteur de prix). Spec : docs/specs/spec-yieldflow-v1.md §2 ter.
//
// ⚠ POURQUOI CE FICHIER EXISTE. `api/yield-prix.js` assemble, pour l'ecran, la
// grille du bien, le contexte (vacances, feries, evenements, dates
// commerciales, reglages), la pression par mois, l'ouverture et les nuits
// vendues — puis appelle `S.suggerer` nuit par nuit. Le moteur de prix a
// besoin EXACTEMENT de la meme matiere, avec les memes bornes : un prix
// calcule par le moteur et un prix suggere a l'ecran doivent etre le meme
// chiffre, sinon l'hote lit deux verites. Ce module est cette matiere, en un
// seul endroit ; `preparerContexte` ne decide de rien, `prixDeLaNuit` applique
// la regle des modules purs.
//
// ⚠ UNE SEULE ASSEMBLEE (dette 17, soldee au lot V2.0.1). `api/yield-prix.js`
// — l'ecran « Prediction de prix » — appelle CE module et `prixDeLaNuit` : il
// n'assemble plus rien lui-meme. Avant, il gardait sa propre assemblee
// (lot 4.4) ; mesure du 23 septembre 2026 (`scripts/verifier-parite-prix.js`) :
// 0 divergence sur 155 nuits. La fenetre de contexte differe (l'ecran l'etend
// a son radar) sans consequence : la segmentation d'une nuit ne depend pas des
// bornes du contexte — verifie sur un pont, un week-end prolonge et un
// evenement qui les depassent, et sur un contexte de plus de 2000 jours
// (tests/parite-ecran-moteur.test.js). ⚠ Ce dernier cas etait FAUX jusqu'au
// lot V2.0.1 : au-dela de 2000 jours, ponts et week-ends prolonges
// disparaissaient en silence (`lib/yield/reference.js`, `parTranches`). Ce que
// l'ecran a EN PLUS (radar, sejours, N-1 affiche), il le demande par options ;
// ce qui fait le PRIX ne vit qu'ici.
//
// ⚠ CE MODULE LIT, IL N'ECRIT RIEN.

const { estJourISO, joursOuverts } = require('./capacite')
const { grilleDuBien } = require('./grille-du-bien')
const { grilleHoteDuBien, appliquerGrilleHote } = require('./grille-hote')
const { evenementsDuBien } = require('./evenements')
const { datesCommerciales } = require('./dates-commerciales')
const { reglagesDuBien, reglagePour } = require('./reglages-segment')
const { lignesDuBien } = require('./reglages-position')
const { positionsDuContexte } = require('./positions')
const { lireVacances } = require('./vacances')
const { pickup, DRAPEAUX } = require('./pickup')
const { nuitsOccupees } = require('../nuits-occupees')
const R = require('./reference')
const S = require('./suggestion')
const { nuitComparable } = require('./comparable')

const ANS_REFERENCE = 3
const JOURS_COMPARABLES = 364 + 40

function decaler (iso, n) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
function reculerAns (iso, n) {
  const [a, m, j] = iso.split('-')
  const c = `${Number(a) - n}-${m}-${j}`
  if (estJourISO(c)) return c
  const repli = `${Number(a) - n}-${m}-28`
  return estJourISO(repli) ? repli : null
}
const finDeMois = c => {
  const [a, m] = c.split('-').map(Number)
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)
}

/**
 * Prepare tout ce qu'il faut pour tarifer les nuits de [debut, fin].
 *
 * @param bien     ligne `properties` complete (select('*'))
 * @param compte   user_id du compte (les reservations se lisent PAR COMPTE)
 * @param options  { aujourdHui, debut, fin, lignesCal?, finContexte?, mois?, vendues? }
 *   - lignesCal   les lignes calendar_inventory deja lues par l'appelant, sur
 *                 une plage qui couvre les mois de la pression ET leurs N-1
 *                 (evite une relecture) ;
 *   - finContexte borne haute SUPPLEMENTAIRE du contexte (l'ecran : la fin de
 *                 son radar, pour segmenter les douze mois qu'il montre) ;
 *   - mois        les mois ('YYYY-MM') dont la pression est calculee ; par
 *                 defaut, ceux de [debut, fin] ;
 *   - vendues     les nuits occupees deja lues (`nuitsOccupees`), sur une
 *                 plage qui couvre [debut, fin].
 * @returns ctx = { auj, bien, grille, contexte, evenements, reglages,
 *                  pressionParMois, pickupParMois, capacitesMois, ouverts,
 *                  ouvertureConnue,
 *                  motifOuverture, vendues, parDate, eclatements, duBien,
 *                  debut, fin, debutHistorique, finRef, debutContexte,
 *                  finContexte }
 */
/**
 * LA MATIERE DES EVENEMENTS D'UN BIEN, sur [debut, fin] : vacances, evenements
 * declares, dates commerciales (moins celles que l'hote a coupees), reglages
 * d'evenement et reglages de position. Aucune reservation, aucune grille.
 *
 * ⚠ UNE SEULE LECTURE POUR LE MOTEUR ET POUR L'ECRAN SANS CALCUL (dette 138,
 * sous-lot 4d etape 4) : `preparerContexte` l'appelle, et l'ecran des
 * evenements l'appelle seule quand le calcul tombe — la liste reste, ses
 * niveaux se disent « non calculables ». Deux copies de cette lecture
 * divergeraient au premier reglage nouveau.
 */
async function lireLesEvenementsDuBien (supabase, bien, debut, fin) {
  const vacances = await lireVacances(supabase, debut, fin)
  const declares = await evenementsDuBien(supabase, bien.id, debut, fin)
  // Les reglages d'evenement et les reglages de position (lot 2), lus ensemble :
  // une requete de plus, pas un aller-retour de plus.
  const [reglages, lignesPosition] = await Promise.all([
    reglagesDuBien(supabase, bien.id), lignesDuBien(supabase, bien.id)])
  const coupees = new Set()
  for (const [cle, r] of reglages) if (r.actif === false) coupees.add(cle)
  const commerciales = datesCommerciales(debut, fin, { desactivees: coupees })
  return { vacances, declares, reglages, lignesPosition, evenements: [...declares, ...commerciales] }
}

/**
 * LES BORNES DE LA LECTURE DU CONTEXTE — une seule fonction pour le moteur et
 * pour l'ecran sans calcul (dette 138, review de l'etape 4, constat 1).
 * ⚠ L'ECRAN SANS CALCUL LISAIT DEPUIS LE 1er DU MOIS : un evenement fini dans
 * les cinq semaines d'avant rayonne encore dans la fenetre, et il n'etait pas
 * lu — ses nuits perdaient leur reglage, et sa ligne se disait « ne s'applique
 * nulle part », avec un bouton Retirer. Les memes bornes, par construction.
 */
function bornesDuContexte ({ aujourdHui, debut, fin, finContexte } = {}) {
  if (!estJourISO(aujourdHui) || !estJourISO(debut) || !estJourISO(fin) || fin < debut) {
    throw new Error('[contexte] fenetre invalide')
  }
  const debutHistorique = reculerAns(aujourdHui, ANS_REFERENCE)
  if (!debutHistorique) throw new Error('[contexte] historique invalide')
  return {
    debutHistorique,
    debutContexte: [debutHistorique, decaler(debut, -JOURS_COMPARABLES)].sort()[0],
    finContexte: [fin, aujourdHui, estJourISO(finContexte) ? finContexte : aujourdHui].sort()[2]
  }
}

async function preparerContexte (supabase, bien, compte, options = {}) {
  const { aujourdHui, debut, fin } = options
  const { debutHistorique, debutContexte, finContexte } = bornesDuContexte(options)
  const auj = aujourdHui
  const finRef = decaler(auj, -1)

  // Le contexte : vacances, evenements declares, dates commerciales (moins
  // celles que l'hote a coupees), reglages d'evenement et de position.
  const { vacances, reglages, lignesPosition, evenements } =
    await lireLesEvenementsDuBien(supabase, bien, debutContexte, finContexte)
  const contexte = R.construireContexte({
    zoneBien: bien.zone_scolaire, vacances, evenements,
    debut: debutContexte, fin: finContexte
  })
  // ⚠ LE NIVEAU QUE L'HOTE A POSE NUIT PAR NUIT (lot 2 « Ce qui fait bouger vos
  // prix »), resolu UNE fois pour toute la fenetre : quelle nuit chaque ligne
  // designe cette annee, et lesquelles n'en designent aucune. `prixDeLaNuit`
  // le consulte ; l'ecran et le moteur lisent donc la meme chose.
  // ⚠ DEPUIS LE 1er DU MOIS COURANT AU PLUS TARD, pas depuis `debut` (review
  // du lot 2b) : l'ecran tarife par `prixDeLaNuit` les tuiles du radar a partir
  // du mois courant, quel que soit le mois demande. Resolu depuis `debut`, le
  // 26 decembre comptait au calcul dans la tuile de decembre vue depuis
  // fevrier, et Exceptionnel une fois le mois ouvert.
  // La MATIERE de la resolution est gardee dans le contexte : simuler un geste
  // (lib/yield/simuler-positions.js) la rejoue avec d'autres lignes, sans
  // relire la base — meme matiere, seule la ligne touchee change.
  const materiauxPositions = { reglages, zoneBien: bien.zone_scolaire, vacances, evenements,
    debut: debutDesPositions(debut, auj), fin: finContexte }
  const positions = positionsDuContexte({ ...materiauxPositions, lignes: lignesPosition })

  // La grille, sur l'historique ancre sur aujourd'hui. Les nuits en exception
  // ou en fermeture sont MARQUEES sur toute la fenetre du contexte : la grille
  // n'en lit que l'historique (elle est la meme), les sejours et le N-1 de
  // l'ecran lisent le reste.
  const { eclatements, grille: grilleCalculee, duBien } = await grilleDuBien(supabase, bien, compte, {
    contexte, debut: debutHistorique, fin: finRef,
    exclus: { debut: debutContexte, fin: finContexte }
  })
  // ⚠ LES NIVEAUX FIXES PAR L'HOTE (lot 4.6.7), ICI ET NULLE PART AILLEURS :
  // apres le positionnement des contextes (ils gardent leur niveau), avant
  // tout prix (les ajustements s'appliquent par-dessus). `options.grilleHote`
  // (Map) remplace la lecture : c'est ainsi que la confirmation simule une
  // grille qui n'est pas encore enregistree.
  const fixes = options.grilleHote instanceof Map ? options.grilleHote : await grilleHoteDuBien(supabase, bien.id)
  const grille = appliquerGrilleHote(grilleCalculee, fixes)

  // La memoire d'intention, sur la fenetre ET sur les mois N-1 dont la
  // pression a besoin.
  const mois = Array.isArray(options.mois) && options.mois.length ? [...options.mois] : []
  if (!mois.length) for (let c = debut.slice(0, 7); c <= fin.slice(0, 7); c = decaler(`${c}-01`, 32).slice(0, 7)) mois.push(c)
  const clesCapacite = new Set()
  for (const c of mois) { clesCapacite.add(c); clesCapacite.add(`${Number(c.slice(0, 4)) - 1}-${c.slice(5)}`) }
  const triCap = [...clesCapacite].sort()
  const debutCal = `${triCap[0]}-01`
  const finCal = finDeMois(triCap[triCap.length - 1])
  let lignesCal = options.lignesCal || null
  if (!lignesCal) {
    lignesCal = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('calendar_inventory')
        .select('date, rate, avail, stop_sell').eq('property_id', bien.id)
        .gte('date', debutCal).lte('date', finCal).order('date').range(from, from + 999)
      if (error) throw new Error(`calendar_inventory : ${error.message}`)
      lignesCal.push(...(data || []))
      if (!data || data.length < 1000) break
    }
  }

  // La pression, par mois (pickup vs N-1) — un ecart sur un denominateur
  // partiel ne deplace pas un prix (`fiable: false`).
  const capacitesMois = new Map()
  for (const c of triCap) {
    capacitesMois.set(c, await joursOuverts(supabase, bien, `${c}-01`, finDeMois(c),
      { aujourdHui: auj, estimerLePasse: true, lignes: lignesCal }))
  }
  const pressionParMois = new Map()
  const pickupParMois = new Map()
  for (const cle of mois) {
    const pk = pickup(eclatements, { periode: cle, pivot: auj, granularite: 'mois',
      capacites: capacitesMois, capacitePersonnes: bien.capacity })
    pickupParMois.set(cle, pk)
    const c = pk.vs_n1 && pk.vs_n1.ca ? pk.vs_n1.ca : null
    // ⚠ UN ECART CALCULE SUR UN DENOMINATEUR PARTIEL NE DEPLACE PAS UN PRIX
    // (releve en review, 13 septembre 2026) : ces deux drapeaux laissent le
    // chiffre montrable mais SOUS-COMPTE par construction ; le moteur n'a pas
    // le droit de bouger dessus. `fiable: false` voyage avec.
    const degrade = (pk.drapeaux || []).find(x =>
      x === DRAPEAUX.PORTEFEUILLE_RECONSTRUIT || x === DRAPEAUX.DATES_INCOMPLETES_N1)
    pressionParMois.set(cle, {
      ecart: c && c.variation != null ? c.variation : null,
      fiable: !degrade, motif_non_fiable: degrade || null,
      // Ce que l'ecran montre du mois (radar, bandeau) ; aucun ne fait le prix.
      ca: c ? c.valeur : null, ca_n1: c ? c.n1 : null,
      ca_a_date: pk.a_date && pk.a_date.ca != null ? pk.a_date.ca : null,
      ca_a_date_n1: pk.a_date_n1 && pk.a_date_n1.ca != null ? pk.a_date_n1.ca : null,
      ca_non_calculable: c && c.non_calculable ? c.non_calculable : null,
      drapeaux: pk.drapeaux || []
    })
  }

  // L'ouverture, telle que la capacite la lit (une seule regle).
  const capacite = await joursOuverts(supabase, bien, debut, fin,
    { aujourdHui: auj, estimerLePasse: false, lignes: lignesCal })
  const ouvertureConnue = !!(capacite && capacite.calculable && capacite.detail)
  const ouverts = new Set(ouvertureConnue ? capacite.detail : [])
  const parDate = new Map(lignesCal.map(l => [l.date, l]))
  const vendues = options.vendues && typeof options.vendues === 'object' ? options.vendues
    : await nuitsOccupees(supabase, bien.provider_property_id, debut, fin, { userId: compte })

  // Ce que chaque nuit a rapporte, pour la PREUVE de la fourchette Exceptionnel
  // (lot V2.0.7) : le prix obtenu l'an dernier sur la nuit comparable. Une
  // nuit hors reference (exception, fermeture) ou d'un long sejour degressif
  // ne prouve pas ce qu'une nuit vaut : elle est gardee, marquee.
  const ventesParDate = ventesParDateDe(eclatements)

  // `grilleCalculee` : la grille SANS les niveaux fixes par l'hote — la
  // confirmation (lib/yield/simuler-grille.js) la rejoue avec deux jeux de
  // niveaux fixes sur la meme matiere.
  return { auj, bien, grille, grilleCalculee, contexte, evenements, reglages, positions, lignesPosition, materiauxPositions, pressionParMois, pickupParMois,
    capacitesMois, ouverts, ouvertureConnue, ventesParDate,
    motifOuverture: ouvertureConnue ? null : (capacite ? capacite.raison : 'capacite_non_calculable'),
    vendues, parDate, eclatements, duBien, debut, fin,
    debutHistorique, finRef, debutContexte, finContexte }
}

/** La premiere nuit dont les positions sont resolues : `debut`, ou le 1er du mois courant s'il est plus tot. */
function debutDesPositions (debut, auj) {
  const mois = `${String(auj).slice(0, 7)}-01`
  return debut < mois ? debut : mois
}

/**
 * Le prix d'UNE nuit, par la regle du moteur de suggestion — la meme que
 * l'ecran. `ouverte` est fourni par l'appelant : le moteur d'ouverture sait
 * qu'il va ouvrir la nuit, l'entretien lit la memoire.
 * @returns sortie de `S.suggerer` : { prix (euros) | null, non_calculable: [motifs], ... }
 */
function prixDeLaNuit (ctx, date, { ouverte = null, vendue = null } = {}) {
  const seg = R.segmenterJour(date, ctx.contexte)
  const pr = ctx.pressionParMois.get(date.slice(0, 7)) || null
  const delai = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${ctx.auj}T00:00:00Z`)) / 86400000)
  const estVendue = vendue != null ? vendue
    : (ctx.vendues[date] || []).length >= Math.max(1, Number(ctx.bien.inventory_units) || 1)
  return S.suggerer({
    date, grille: ctx.grille, contexte: ctx.contexte, ouverte, vendue: estVendue, delaiJours: delai,
    pression: pr && pr.ecart != null ? { ecart: pr.ecart, fiable: pr.fiable !== false, motif_non_fiable: pr.motif_non_fiable || null } : null,
    reglage: reglagePour(ctx.reglages, seg),
    // Le niveau pose par l'hote pour CETTE nuit, s'il y en a un (lot 2).
    reglagePosition: ctx.positions && ctx.positions.parNuit ? (ctx.positions.parNuit.get(date) || null) : null,
    // Le reglage de la nuit SOUS-JACENTE, quand un evenement sans historique
    // s'y replie (« vacances de Noel : +1 cran » vaut pour le reveillon).
    reglageDe: s => reglagePour(ctx.reglages, s),
    // La preuve N-1 (fourchette Exceptionnel ET plancher N-1 a tous les
    // niveaux) : une fonction, appelee au plus une fois par nuit — la cascade
    // ne tourne pas pour une nuit vendue, fermee ou sans prix.
    preuveN1: () => preuveN1(ctx, date),
    bien: ctx.bien
  })
}

/**
 * Ce que chaque nuit a rapporte. Une reservation qui ne COMPTE pas (annulee,
 * non confirmee) n'est pas une vente. ⚠ Une nuit vendue SANS prix exploitable
 * (reservation recreee a une migration de canal) reste une vente, `prix: null`
 * — la jeter ferait dire « non vendue » a une nuit vendue (review V2.0.7).
 */
function ventesParDateDe (eclatements) {
  const out = new Map()
  for (const e of eclatements || []) {
    if (!e || !e.compte) continue
    for (const n of e.nuits || []) {
      const valide = n.prix != null && Number.isFinite(n.prix) && n.prix > 0
      if (!out.has(n.date)) out.set(n.date, [])
      out.get(n.date).push({ prix: valide ? n.prix : null,
        hors_reference: !!(n.hors_reference || e.long_sejour) })
    }
  }
  return out
}

/**
 * LA PREUVE : la nuit comparable de l'an dernier (la cascade de l'ecran, une
 * seule regle) et ce qu'elle a rapporte. Plusieurs ventes le meme jour (bien a
 * plusieurs unites) : la plus BASSE — chaque unite s'est vendue au moins a ce
 * prix, c'est ce qui est prouve.
 */
function preuveN1 (ctx, date) {
  const cmp = nuitComparable(date, { contexte: ctx.contexte })
  if (!cmp || !cmp.date) return null
  // ⚠ UNE NUIT COMPARABLE A VENIR NE PROUVE RIEN (review V2.0.7) : au-dela
  // d'un an de fenetre, la cascade rend une date future ; reservee, son prix
  // est peut-etre celui que YieldFlow vient de poser — « prix obtenu » serait
  // faux ; libre, « non vendue » serait « je ne sais pas » dit « non ».
  const finRef = ctx.finRef || ctx.auj
  if (finRef && cmp.date > finRef) {
    return { date: cmp.date, meme_segment: !!cmp.meme_segment, alignement: cmp.alignement,
      prix: null, pas_encore_passee: true, hors_reference: false, ventes: 0 }
  }
  const v = (ctx.ventesParDate && ctx.ventesParDate.get(cmp.date)) || []
  const chiffrees = v.filter(x => x.prix != null)
  const valides = chiffrees.filter(x => !x.hors_reference)
  const liste = valides.length ? valides : chiffrees
  return {
    date: cmp.date,
    meme_segment: !!cmp.meme_segment,
    alignement: cmp.alignement,
    prix: liste.length ? Math.min(...liste.map(x => x.prix)) : null,
    prix_inconnu: v.length > 0 && !chiffrees.length,
    hors_reference: !valides.length && chiffrees.length > 0,
    ventes: valides.length
  }
}

module.exports = { preparerContexte, lireLesEvenementsDuBien, bornesDuContexte, prixDeLaNuit, preuveN1, ventesParDateDe, debutDesPositions, ANS_REFERENCE, JOURS_COMPARABLES }

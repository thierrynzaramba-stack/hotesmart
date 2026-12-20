// shared/prix-depart-jours.js — LE PRIX DE DEPART JOUR PAR JOUR, a cote du prix
// existant, sur l'ecran « Prediction de prix » (apps/yield/prix.html). Spec
// §22.13 de docs/kb/chantier-nouveau-bien.md (decisions de Thierry du 6 octobre
// 2026).
//
// ⚠ AFFICHAGE SEUL : ce module ne lit ni n'ecrit rien. Il compose des donnees
// deja servies — le niveau de chaque jour et les 8 cases (/api/marche-comparables
// ?jours=1), les evenements de l'hote (/api/yield-evenements) et le prix
// existant (/api/yield-prix). Aucune ecriture au calendrier, aucune poussee de
// prix (tests/v2-marche-aucune-ecriture-calendrier.test.js).
// ⚠ Fonctions PURES ; tout texte qui sort en HTML passe par ech().
// ⚠ AUCUN `import` ICI : le module est chargé tel quel par trois bancs de test
// (copie en .mjs hors du dépôt, `Function`, évaluation sans imports). Le nom
// d'un événement dans la langue de l'hôte vient donc de la page, par
// `L.nomEvenement` (shared/yield-noms-moteur.js, lot 3c).

// ⚠ UN SEUL VOCABULAIRE A L'ECRAN (recette de Thierry, 6 octobre 2026) : les 5
// tranches de YieldFlow. Le calcul garde ses noms (creux…pic) ; l'ecran ne
// montre que ceux-ci. « Exceptionnel » est reserve aux jours touches par un
// evenement DECLARE par l'hote. ⚠ SON PRIX (decision de Thierry, 6 octobre
// 2026) : le prix Tres haut + l'ecart Haut -> Tres haut du MEME type de jour
// (semaine / week-end), selon la strategie, PLAFONNE au haut de la fourchette
// des comparables de la case Tres haut — jamais hors marche. Affiche seulement.
export const TRANCHE = { creux: 'Base', modere: 'Moyen', favorable: 'Haut', pic: 'Très haut' }
export const EXCEPTIONNEL = 'Exceptionnel'
// ⚠ LA TRANCHE SUIT LE PRIX FINAL DU JOUR, comme YieldFlow (option A, decision
// de Thierry du 6 octobre 2026) : c'est la tranche ou tombe le prix sur
// l'ECHELLE DE LA SEMAINE de la strategie (la plus haute dont le prix de semaine
// est atteint ; a prix egal, la plus haute). Un vendredi de saison moyenne a
// 206 € s'affiche donc « Tres haut » si la semaine Tres haut vaut 193 €. La
// saison et le week-end restent dans le detail.
// ⚠ SANS ECHELLE (aucune case de semaine calculee pour cette strategie), on ne
// dit pas « Base » au hasard (review de 0899942) : la tranche retombe sur le
// niveau de la case du jour (`repli`).
export function trancheDuPrix (prix, cases, strategie, repli = null) {
  let t = null
  let echelle = false
  for (const n of ORDRE) {
    const c = (cases || []).find(x => x.niveau === n && x.type === 'semaine' && x.statut === 'calcule')
    const v = c && c.strategies ? c.strategies[strategie] : undefined
    if (!Number.isFinite(v)) continue
    echelle = true
    if (prix >= v) t = n
  }
  if (!echelle) return TRANCHE[repli] || TRANCHE.creux
  return TRANCHE[t || 'creux']
}
export const NOM_SOURCE = { mesure: 'mesuré', estime: 'estimé', marche: 'marché' }
const ORDRE = ['creux', 'modere', 'favorable', 'pic']

// ⚠ LA REGLE DES EVENEMENTS (decision de Thierry) — un evenement RELEVE le
// niveau du jour, il ne l'abaisse JAMAIS ; plusieurs regles le meme jour : la
// plus haute, sans cumul.
//   - evenement DECLARE par l'hote (festival, saison thermale…) : au moins pic ;
//   - jour ferie, pont, week-end prolonge, date commerciale : un niveau de plus,
//     sans depasser pic ;
//   - vacances scolaires : aucun relevement (les prix des comparables les
//     integrent deja — relever compterait deux fois), affichees comme raison.
const PLUS_UN = new Set(['ferie', 'pont', 'week_end_prolonge'])
export function effetEvenement (e) {
  if (!e) return null
  if (e.origine === 'declare') return { plancher: 'pic', texte: 'événement déclaré', exceptionnel: true }
  if (e.origine === 'calendrier' || PLUS_UN.has(e.segment)) return { plus: 1, texte: '+1 tranche de saison' }
  return { texte: null }
}

export function niveauAvecEvenements (niveau, evenements) {
  if (!ORDRE.includes(niveau)) return niveau
  let i = ORDRE.indexOf(niveau)
  let haut = i
  for (const e of evenements || []) {
    const f = effetEvenement(e)
    if (!f) continue
    if (f.plancher) haut = Math.max(haut, ORDRE.indexOf(f.plancher))
    if (f.plus) haut = Math.max(haut, Math.min(3, i + f.plus))
  }
  return ORDRE[haut]
}

// Les evenements qui touchent un jour (entrees du calendrier : { debut, fin, nom,
// origine, segment }). ⚠ Une date que l'hote a DESACTIVEE (`actif: false`,
// remise dans la liste par /api/yield-evenements pour pouvoir la reactiver) ne
// releve rien (review de 789549c).
const evenementsDu = (calendrier, j) => (calendrier || []).filter(e => e && e.actif !== false && e.debut <= j && e.fin >= j)

/**
 * @param prix       la sortie de prixDeDepart (cases, strategie, jours, statut, motif)
 * @param calendrier les evenements de /api/yield-evenements (`calendrier`)
 * @param existants  Map date -> prix existant en euros (prix au calendrier), ou null
 * @returns Map date -> { date, type, niveau_base, niveau, source, prix, raisons,
 *                        ecart_eur, ecart_pct, statut, motif }
 */
export function composerJours ({ prix, calendrier = [], existants = new Map() }) {
  const out = new Map()
  if (!prix || prix.statut !== 'calcule' || !Array.isArray(prix.jours)) return out
  const caseDe = (n, t) => (prix.cases || []).find(c => c.niveau === n && c.type === t)
  for (const j of prix.jours) {
    const evs = evenementsDu(calendrier, j.date)
    const base = { date: j.date, type: j.type, niveau_base: j.niveau, source: j.source }
    // `motif_cle` : le même motif, pour l'écrire dans la langue de l'hôte
    // (lot 3c). Un motif venu du SERVEUR (`c.motif`) n'en a pas : il reste dans
    // la langue du serveur.
    if (!j.niveau) { out.set(j.date, { ...base, statut: 'non_calcule', motif: 'aucune saison mesurée ce jour-là (trop peu de comparables qui changent leurs prix ont un prix, ou jour hors des saisons du marché)', motif_cle: 'aucune_saison' }); continue }
    const niveau = niveauAvecEvenements(j.niveau, evs)
    const c = caseDe(niveau, j.type)
    if (!c || c.statut !== 'calcule') { out.set(j.date, { ...base, niveau, statut: 'non_calcule', motif: c && c.motif ? c.motif : 'case non calculée', motif_cle: c && c.motif ? null : 'case_non_calculee' }); continue }
    const exceptionnel = evs.some(e => { const f = effetEvenement(e); return f && f.exceptionnel })
    let p = c.strategies[prix.strategie]
    let surcroit = null
    if (exceptionnel) {
      const haut = caseDe('favorable', j.type)
      if (haut && haut.statut === 'calcule') {
        const ecart = Math.max(0, p - haut.strategies[prix.strategie])
        const plafond = c.fourchette && Number.isFinite(c.fourchette.haut) ? c.fourchette.haut : Infinity
        const brut = p + ecart
        const tresHaut = p
        p = Math.round(Math.min(brut, plafond))
        // Ce qui est VRAIMENT ajoute (apres plafond), pas l'ecart nominal.
        surcroit = { ecart: p - tresHaut, plafonne: brut > plafond }
      } else surcroit = { ecart: null }
    }
    const tranche = exceptionnel ? EXCEPTIONNEL : trancheDuPrix(p, prix.cases, prix.strategie, niveau)
    // La SAISON de base (avant tout relevement) ; chaque evenement dit son effet.
    // ⚠ DEUX FORMES DES MÊMES RAISONS (lot 3c). `raisons` : les phrases
    // françaises d'avant, au caractère. `raisons_l` : les mêmes, en données —
    // ce que `detailDepart` écrit dans la langue de l'hôte. Un test les tient
    // ensemble : la forme française rendue depuis `raisons_l` est `raisons`.
    const raisons = [`saison ${TRANCHE[j.niveau] || j.niveau} (${NOM_SOURCE[j.source] || j.source})`]
    const raisonsL = [{ k: 'saison', niveau: j.niveau, source: j.source }]
    if (j.type === 'weekend') { raisons.push('week-end'); raisonsL.push({ k: 'week_end' }) }
    for (const e of evs) {
      const f = effetEvenement(e)
      // Un jour Exceptionnel : un « +1 tranche » n'y fait plus rien, il ne se dit pas.
      const sansEffet = exceptionnel && f && f.plus
      // Un « +1 tranche » sur une saison deja au plus haut ne change rien : on le dit.
      const auPlusHaut = !exceptionnel && f && f.plus && j.niveau === 'pic'
      raisons.push(auPlusHaut ? `${e.nom} (déjà au plus haut)` : f && f.texte && !sansEffet ? `${e.nom} (${f.texte})` : e.nom)
      const effet = auPlusHaut ? 'au_plus_haut' : f && f.texte && !sansEffet ? (f.exceptionnel ? 'declare' : 'plus_un') : null
      raisonsL.push({ k: 'evenement', nom: e.nom, segment: e.segment || null, effet })
    }
    if (surcroit) {
      raisons.push(surcroit.ecart === null ? 'écart Haut → Très haut non mesurable : prix Très haut'
        : surcroit.ecart > 0 ? `majoré de ${surcroit.ecart} € (écart Haut → Très haut)${surcroit.plafonne ? ', plafonné au haut du marché' : ''}`
          : 'aucune majoration : Haut et Très haut au même prix, ou plafond du marché atteint')
      raisonsL.push(surcroit.ecart === null ? { k: 'non_mesurable' }
        : surcroit.ecart > 0 ? { k: 'majore', ecart: surcroit.ecart, plafonne: !!surcroit.plafonne }
          : { k: 'aucune_majoration' })
    }
    const ex = existants.get(j.date)
    const ecart = Number.isFinite(ex) && ex > 0 ? { ecart_eur: Math.round(p - ex), ecart_pct: Math.round((p / ex - 1) * 100) } : { ecart_eur: null, ecart_pct: null }
    out.set(j.date, { ...base, niveau, tranche, prix: p, raisons, raisons_l: raisonsL, ...ecart, statut: 'calcule' })
  }
  return out
}

const ech = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const signe = v => (v > 0 ? `+${v}` : `${v}`)

// ⚠ LA LANGUE DE L'ECRAN (pages V5, lot 3b) : `L` = { t, nomTranche, euros,
// eurosSigne, pctSigne }, fourni par la page « Prediction de prix ». Il traduit
// ce que CE MODULE ecrit pour l'ecran (le libelle, la tranche, l'ecart, « non
// calcule »). Les RAISONS (`jour.raisons`) et les MOTIFS viennent du calcul
// (`composerJours`, le serveur) : ils restent en francais, comme tout ce que
// le moteur ecrit (decision de Thierry du 20 decembre 2026). Sans `L`, le rendu
// d'avant, au caractere.

// Le DETAIL d'un jour, en une phrase : tranche, source, raisons, ecart. Il vit
// dans l'info-bulle (survol) et dans le panneau de la ligne (toucher).
export function detailDepart (jour, L = null) {
  if (!jour) return ''
  if (jour.statut !== 'calcule') {
    if (!L) return `Prix de départ non calculé : ${jour.motif}`
    const motif = MOTIFS_DEPART[jour.motif_cle] ? traduit(L, MOTIFS_DEPART[jour.motif_cle], null, jour.motif) : jour.motif
    return L.t('yp.depart_non_calcule', { motif })
  }
  const ecart = jour.ecart_eur == null ? null
    : L ? L.t('yp.depart_ecart', { eur: L.eurosSigne(jour.ecart_eur), pct: L.pctSigne(jour.ecart_pct) })
      : `écart avec votre prix : ${signe(jour.ecart_eur)} € (${signe(jour.ecart_pct)} %)`
  const tete = L ? L.t('yp.depart_detail', { prix: L.euros(jour.prix), tranche: L.nomTranche(jour.tranche) })
    : `Prix de départ ${jour.prix} € · ${jour.tranche}`
  const raisons = L && Array.isArray(jour.raisons_l) ? jour.raisons_l.map((r, i) => raisonEcrite(r, L, (jour.raisons || [])[i])) : jour.raisons
  return [tete, ...raisons, ecart].filter(Boolean).join(' · ')
}

// Une raison, dans la langue de l'écran (lot 3c). Les clés `yp.dr_*` portent,
// en français, les phrases de `composerJours` au caractère.
// Les clés en toutes lettres : un test vérifie que chaque clé yp.* sert.
const SOURCES = { mesure: 'yp.dr_source_mesure', estime: 'yp.dr_source_estime', marche: 'yp.dr_source_marche' }
const EFFETS = { au_plus_haut: 'yp.dr_ev_au_plus_haut', declare: 'yp.dr_ev_declare', plus_un: 'yp.dr_ev_plus_un' }
const MOTIFS_DEPART = { aucune_saison: 'yp.dm_aucune_saison', case_non_calculee: 'yp.dm_case_non_calculee' }
// ⚠ UNE CLÉ ABSENTE RETOMBE SUR LE FRANÇAIS, JAMAIS SUR LA CLÉ (revue du lot
// 3c, constat 3) : même règle que `shared/yield-motifs.js`. Le repli d'une
// raison est sa phrase française d'avant (`raisons`, même rang).
function traduit (L, cle, vars, francais) {
  const v = L.t(cle, vars || undefined)
  return typeof v === 'string' && v && v !== cle ? v : francais
}
function raisonEcrite (r, L, francais = '') {
  const tranche = n => L.nomTranche(TRANCHE[n] || n)
  if (r.k === 'saison') {
    const source = SOURCES[r.source] ? traduit(L, SOURCES[r.source], null, NOM_SOURCE[r.source]) : r.source
    return traduit(L, 'yp.dr_saison', { tranche: tranche(r.niveau), source }, francais)
  }
  if (r.k === 'week_end') return traduit(L, 'yp.dr_week_end', null, francais)
  if (r.k === 'evenement') {
    const nom = (typeof L.nomEvenement === 'function' && L.nomEvenement({ segment: r.segment, nom: r.nom })) || r.nom
    return EFFETS[r.effet] ? traduit(L, EFFETS[r.effet], { nom }, francais) : nom
  }
  const haut = tranche('favorable')
  const tresHaut = tranche('pic')
  if (r.k === 'non_mesurable') return traduit(L, 'yp.dr_non_mesurable', { haut, tres_haut: tresHaut }, francais)
  if (r.k === 'majore') {
    return traduit(L, r.plafonne ? 'yp.dr_majore_plafonne' : 'yp.dr_majore', { ecart: L.euros(r.ecart), haut, tres_haut: tresHaut }, francais)
  }
  if (r.k === 'aucune_majoration') return traduit(L, 'yp.dr_aucune_majoration', { haut, tres_haut: tresHaut }, francais)
  return francais
}

// La cellule de la colonne « Prix de départ », ALLEGEE (recette de Thierry) : le
// prix et la tranche, c'est tout ; le detail en info-bulle. `classes` : la
// table des teintes de l'ecran (tranche -> classe), une seule pour tout l'ecran.
//
// ⚠ `chiffres` EST LA SECONDE MOITIE, ET SON ABSENCE A ETE UN DEFAUT REEL.
// Regle 2 de Thierry (3 novembre 2026) : le chiffre est toujours ecrit, la
// couleur n'est qu'un repere. Cette pastille-ci etait la QUATRIEME de l'ecran
// et la seule a montrer le nom NU : sur la meme ligne, la suggestion disait
// « 3 · Haut » et le prix de depart « Haut ». Releve en review.
// ⚠ A L'AFFICHAGE SEULEMENT : `jour.tranche` garde son nom, ici comme dans
// tout ce que le module calcule.
export function celluleDepart (jour, classes = {}, chiffres = {}, L = null) {
  if (!jour) return '<td class="yp-depart non-calc">—</td>'
  if (jour.statut !== 'calcule') return `<td class="yp-depart non-calc" title="${ech(detailDepart(jour, L))}">${ech(L ? L.t('yp.depart_non_calcule_court') : 'non calculé')}</td>`
  const chiffre = chiffres[jour.tranche]
  const prix = L ? ech(L.euros(jour.prix)) : `${ech(jour.prix)}&nbsp;€`
  return `<td class="yp-depart" title="${ech(detailDepart(jour, L))}"><span class="yp-depart-p">${prix}</span> `
    + `<span class="yp-niv-badge ${ech(classes[jour.tranche] || '')}">${chiffre ? `${chiffre} · ` : ''}${ech(L ? L.nomTranche(jour.tranche) : jour.tranche)}</span></td>`
}

// Toute la colonne non calculee (bien sans comparables, sans strategie…) : la
// raison, sans erreur.
// `t` : la traduction de la page (lot 3b) ; le message et le motif du serveur
// restent dans sa langue.
export function motifNonCalcule (pd, t = null) {
  const dit = motif => t ? t('yp.depart_motif', { motif }) : `prix de départ non calculé : ${motif}`
  if (!pd) return t ? t('yp.depart_sans_comparables') : 'prix de départ non calculé : les prix de vos comparables ne sont pas disponibles'
  if (pd.etat && pd.etat !== 'calcule') return dit(pd.message || (t ? t('yp.depart_a_choisir') : 'comparables ou stratégie à choisir'))
  if (pd.prix && pd.prix.statut !== 'calcule') return dit(pd.prix.motif || (t ? t('yp.depart_insuffisant') : 'données insuffisantes'))
  return null
}

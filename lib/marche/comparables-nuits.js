// lib/marche/comparables-nuits.js — LES COMPARABLES, NUIT PAR NUIT (sous-lot 4c
// de l'ecran Evenements). Seul writer de `comparables_nuits` (migration
// 2026-12-14-comparables-nuits.sql). Spec : docs/specs/spec-yf-ecran-evenements.md
// §20.
//
// ⚠ UN RESUME, PAS UNE MESURE NOUVELLE. Il se calcule sur les calendriers que
// le RELEVE MENSUEL paie deja (`releverSiDu`, comparables-releves.js) : aucun
// appel AirROI de plus (decision C1 de Thierry, 14 decembre 2026). La regle
// « donnee non urgente = resume » interdit de lire les calendriers bruts a
// l'ouverture de la page (huit JSON de ~30 Ko, parses a chaque visite).
//
// ⚠ « INDISPONIBLE », PAS « RESERVEE » (decision C2) : `available = false`
// confond une nuit vendue, une nuit fermee par l'hote et une nuit bloquee par
// un sejour minimum (docs/kb/pickup-yield.md). La colonne s'appelle comme ce
// qu'elle mesure.
//
// ⚠ LE MOTIF VIT AVEC LE NULL : une mediane absente dit toujours pourquoi.
//
// Le calcul est PUR (ni base, ni reseau, ni horloge) ; l'ecriture est a part,
// et la relecture du cache aussi (le rattrapage, sans appel paye).

const { cleCanonique } = require('../airroi/client')
const { lireJson } = require('../airroi/json')

const ENDPOINT_CAL = 'GET /listings/live/calendar'

// Moins de trois prix : pas de mediane. Le seuil de `prix-depart.js`
// (`HOTES_MIN_DATE`) : une mediane de deux annonces est l'une des deux.
const PRIX_MIN = 3
const MOTIF_PEU_DE_PRIX = 'moins_de_3_comparables'

// ⚠ UN JOUR QUI EXISTE, pas un jour qui en a la forme : `2027-02-30` a la
// forme et Postgres le refuse — et UNE ligne refusee fait refuser le lot
// entier (review du 14 decembre).
const estJour = (d) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === d
}
// La borne de la colonne `integer` : au-dela, Postgres leve « integer out of
// range » et refuse le lot entier. Ce n'est pas un plafond de prix choisi,
// c'est la limite du type.
const INT_MAX = 2147483647
// Le meme arrondi que `comparables-releves.js` : un prix est en euros chez
// AirROI, en centimes chez nous.
const cents = (v) => {
  if (v === null || v === undefined || typeof v === 'boolean' || (typeof v === 'string' && v.trim() === '')) return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  const c = Math.round(n * 100)
  return c <= INT_MAX ? c : null
}

// Le jour d'un instant, A PARIS : le meme fuseau que `jourDeInstant` du
// releve, sinon une capture faite entre minuit et 2 h serait datee de la veille.
const jourDeParis = (iso) => {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d)
}
const listeEchappee = vs => `(${vs.map(v => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`

function mediane (valeurs) {
  const v = [...valeurs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}

/**
 * Le resume, nuit par nuit, des calendriers d'un logement. PURE.
 *
 * @param o.calendriers [{ listingId, jours: [{ date, available, rate }], releveLe }]
 *   — un calendrier par comparable, tel que le releve vient de le lire.
 * @returns { releveLe, total, nuits: [{ nuit, mediane_cents, min_cents,
 *   max_cents, comparables_mesures, comparables_avec_prix, indisponibles,
 *   motif }] } — ou null si aucun calendrier n'est lisible.
 */
function resumerLesNuits ({ calendriers } = {}) {
  const lisibles = (Array.isArray(calendriers) ? calendriers : [])
    .filter(c => c && Array.isArray(c.jours) && c.jours.length && estJour(c.releveLe))
  if (!lisibles.length) return null
  // ⚠ LA CAPTURE LA PLUS ANCIENNE DATE LE LOT : la page dira « releve le … »,
  // et un lot fait de captures d'ages differents ne se rajeunit pas.
  const releveLe = lisibles.map(c => c.releveLe).sort()[0]
  const parNuit = new Map()
  for (const c of lisibles) {
    // Une annonce compte UNE fois par nuit, meme si AirROI repetait un jour.
    const vues = new Set()
    for (const j of c.jours) {
      const nuit = j && j.date
      // ⚠ LE PASSE DE CHAQUE CALENDRIER EST ECARTE, sur SA propre capture :
      // AirROI rend des jours deja ecoules au moment ou il a releve.
      if (!estJour(nuit) || nuit < c.releveLe || vues.has(nuit)) continue
      vues.add(nuit)
      if (!parNuit.has(nuit)) parNuit.set(nuit, { mesures: 0, indispo: 0, prix: [] })
      const b = parNuit.get(nuit)
      b.mesures++
      // ⚠ `=== false` ET NON `!j.available` : un champ ABSENT n'est pas une
      // nuit indisponible (meme regle que `lignesFutures`).
      if (j.available === false) b.indispo++
      // Le prix AFFICHE, disponible ou non : c'est le prix que le voyageur
      // voit, pas un prix vendu.
      const p = cents(j.rate)
      if (p !== null && p > 0) b.prix.push(p)
    }
  }
  const nuits = []
  for (const [nuit, b] of [...parNuit.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const assez = b.prix.length >= PRIX_MIN
    nuits.push({
      nuit,
      mediane_cents: assez ? mediane(b.prix) : null,
      min_cents: assez ? Math.min(...b.prix) : null,
      max_cents: assez ? Math.max(...b.prix) : null,
      comparables_mesures: b.mesures,
      comparables_avec_prix: b.prix.length,
      indisponibles: b.indispo,
      motif: assez ? null : MOTIF_PEU_DE_PRIX
    })
  }
  // ⚠ AUCUNE NUIT MESUREE = RIEN A RESUMER. Un lot vide ecrirait zero ligne
  // et purgerait quand meme le releve en place (review du 14 decembre).
  if (!nuits.length) return null
  return { releveLe, total: lisibles.length, nuits }
}

/**
 * Ecrit le resume d'un logement, puis retire ses releves precedents : un
 * logement ne garde que son DERNIER releve (§20.3), lu tel quel par la page.
 *
 * ⚠ L'ORDRE COMPTE : on ecrit d'abord, on purge ensuite. Dans l'autre ordre,
 * une ecriture en echec laisserait le logement sans aucune ligne. Une purge en
 * echec, elle, laisse deux releves cote a cote — et le lecteur prend le plus
 * recent nuit par nuit.
 *
 * ⚠ ET ON LIT D'ABORD LE LOT EN PLACE (une requete, une ligne) :
 *  - un lot PLUS RECENT en place n'est jamais remplace par un plus ancien —
 *    le rattrapage relit un cache qui peut etre plus vieux que le dernier
 *    releve du cron ;
 *  - le MEME lot (meme capture, meme nombre de calendriers) n'est pas reecrit.
 *    Le releve peut repasser plusieurs fois sur un logement servi par le cache
 *    (review du 14 decembre, constat 9) : sans ce garde, ~365 lignes reecrites
 *    et une purge a chaque passage.
 * `forcer` passe outre le second garde seulement (un recalcul voulu, apres un
 * changement de la regle de calcul) — jamais le premier.
 *
 * @returns { ecrites, purge: 'faite'|'en_echec'|'sans_objet', erreur?, garde? }
 */
async function ecrireLesNuits (sb, { propertyId, resume, forcer = false } = {}) {
  if (!sb) throw new Error('[comparables-nuits] client supabase requis')
  if (!propertyId) throw new Error('[comparables-nuits] logement requis')
  if (!resume || !Array.isArray(resume.nuits) || !resume.nuits.length) return { ecrites: 0, purge: 'sans_objet' }
  const { data: enPlace, error: errL } = await sb.from('comparables_nuits')
    .select('releve_le, comparables_total')
    .eq('property_id', propertyId)
    .order('releve_le', { ascending: false })
    .limit(1)
  if (errL) throw new Error(`[comparables-nuits] lecture du lot en place : ${errL.message}`)
  const place = Array.isArray(enPlace) && enPlace[0]
  if (place && place.releve_le > resume.releveLe) {
    return { ecrites: 0, purge: 'sans_objet', garde: 'plus_recent_en_place' }
  }
  if (!forcer && place && place.releve_le === resume.releveLe && Number(place.comparables_total) === resume.total) {
    return { ecrites: 0, purge: 'sans_objet', garde: 'deja_a_jour' }
  }
  const lignes = resume.nuits.map(n => ({
    property_id: propertyId,
    releve_le: resume.releveLe,
    comparables_total: resume.total,
    ...n
  }))
  // UNE requete : ~360 lignes par logement. Le lot entre en entier, ou pas.
  const { data, error } = await sb.from('comparables_nuits')
    .upsert(lignes, { onConflict: 'property_id,nuit,releve_le' })
    .select('nuit')
  if (error) throw new Error(`[comparables-nuits] ecriture : ${error.message}`)
  const ecrites = Array.isArray(data) ? data.length : 0
  const { error: errP } = await sb.from('comparables_nuits')
    .delete()
    .eq('property_id', propertyId)
    .neq('releve_le', resume.releveLe)
  if (errP) return { ecrites, purge: 'en_echec', erreur: errP.message }
  return { ecrites, purge: 'faite' }
}

/**
 * Les calendriers d'annonces DEJA EN CACHE, sans aucun appel AirROI : la
 * matiere du rattrapage (`scripts/resumer-comparables-nuits.js`).
 *
 * ⚠ LA MEME CLE QUE LE CLIENT : `cleCanonique` de lib/airroi/client.js, avec
 * les memes parametres que `calendrierAnnonce`. Une cle recopiee a la main ne
 * trouverait rien, en silence.
 * ⚠ LA FRAICHEUR EST CELLE DU RELEVE, ET L'APPELANT LA DONNE : le releve
 * passe `fraicheurMaxJours: FRAICHEUR_RELEVE_JOURS` (28) au client, et rachete
 * au-dela. J'avais pris celle du cache (90 jours) : le rattrapage reprenait le
 * calendrier d'une annonce retiree, vieux de deux mois, et faisait reculer
 * « releve le » d'autant (review du 14 decembre). Le parametre est
 * OBLIGATOIRE : une valeur par defaut serait une recopie de plus.
 *
 * @returns [{ listingId, jours, releveLe }] — un calendrier par annonce trouvee.
 */
async function calendriersDuCache (sb, listings, { maintenant = new Date(), fraicheurJours } = {}) {
  if (!(Number.isFinite(fraicheurJours) && fraicheurJours > 0)) throw new Error('[comparables-nuits] fraicheurJours requis')
  const ids = [...new Set((listings || []).map(String))]
  if (!ids.length) return []
  const cles = new Map(ids.map(id => [cleCanonique(ENDPOINT_CAL, { listing_id: id, currency: 'native' }), id]))
  const { data, error } = await sb.from('airroi_cache')
    .select('cle, reponse, recupere_le')
    .filter('cle', 'in', listeEchappee([...cles.keys()]))
  if (error) throw new Error(`[comparables-nuits] airroi_cache : ${error.message}`)
  const out = []
  for (const l of data || []) {
    const id = cles.get(l.cle)
    if (!id) continue
    if ((maintenant - new Date(l.recupere_le)) / 86400000 > fraicheurJours) continue
    let d
    try { d = lireJson(l.reponse) } catch (e) { continue }
    const releveLe = jourDeParis(l.recupere_le)
    if (d && Array.isArray(d.results) && releveLe) out.push({ listingId: id, jours: d.results, releveLe })
  }
  return out
}

// ─── LA LECTURE PAR L'ECRAN (etape 2 du 4c, spec §20.5) ──────────────────────
// La page Evenements ne fait que LIRE ce resume : aucun calcul a l'ouverture
// (regle « donnee non urgente = resume »).

// Une page de lecture : bien sous les 1000 lignes que PostgREST rend SANS
// erreur au-dela.
const PAGE = 500

const euros = c => (c == null ? null : c / 100)

/**
 * Les comparables d'un logement, nuit par nuit, a partir d'un jour.
 *
 * ⚠ PAGINEE PAR CURSEUR (regle 6), meme pour ~366 lignes : deux releves cote a
 * cote (purge en echec) en font ~730. Le curseur est COMPOSITE (nuit, releve) :
 * un curseur sur la seule nuit sauterait la seconde ligne d'une nuit coupee en
 * bout de page.
 * ⚠ LE DERNIER RELEVE SEULEMENT (§20.5) : le writer ne garde que lui, mais une
 * purge en echec en laisse deux — le lecteur ne s'y fie pas, et ECARTE les
 * lignes de l'ancien. Une nuit que seul l'ancien couvrait serait sinon servie
 * avec ses valeurs a lui, sous la date et le nombre de comparables du nouveau
 * annonces a la racine (review de l'etape 2, constat 5). Le nouveau lot, pris
 * plus tard, couvre de toute facon les nuits a venir de l'ancien.
 * ⚠ LE NOMBRE DE COMPARABLES CHOISIS SE LIT A PART : un logement qui en a
 * choisi mais n'a pas encore de releve (« pas encore releve ») n'est pas un
 * logement qui n'en a choisi aucun (« Choisir vos comparables »). Et un
 * compte illisible LEVE : un inconnu ne devient pas 0 (constat 8).
 * ⚠ AUCUN COMPARABLE ACTIF, AUCUN RELEVE SERVI : un lot resume sur un jeu de
 * comparables que l'hote a retire depuis ne decrit plus son marche, et le
 * releve mensuel ne le remplacera pas (il ne releve que les biens qui en ont).
 * La page ne recoit alors ni releve ni nuits (constat 6).
 *
 * @returns { choisis, releve: { releve_le, comparables } | null,
 *            parNuit: Map(nuit -> { mediane, min, max, mesures, avec_prix,
 *            indisponibles, motif }) } — montants en EUROS, comme `nuits[].prix`.
 */
async function lireLesNuits (sb, propertyId, { depuis } = {}) {
  if (!sb) throw new Error('[comparables-nuits] client supabase requis')
  if (!propertyId) throw new Error('[comparables-nuits] logement requis')
  if (!estJour(depuis)) throw new Error('[comparables-nuits] depuis invalide')
  const compter = sb.from('comparables_retenus')
    .select('listing_id', { count: 'exact', head: true })
    .eq('property_id', propertyId).eq('actif', true)
  const lignes = async () => {
    const tout = []
    let apres = null
    for (;;) {
      let q = sb.from('comparables_nuits')
        .select('nuit, releve_le, mediane_cents, min_cents, max_cents, comparables_mesures, comparables_avec_prix, indisponibles, comparables_total, motif')
        .eq('property_id', propertyId)
        .gte('nuit', depuis)
      // Les deux dates du curseur viennent de la base, et se verifient quand
      // meme : elles entrent dans un filtre ecrit en texte.
      if (apres) {
        if (!estJour(apres.nuit) || !estJour(apres.releve_le)) throw new Error('[comparables-nuits] curseur illisible')
        q = q.or(`nuit.gt.${apres.nuit},and(nuit.eq.${apres.nuit},releve_le.gt.${apres.releve_le})`)
      }
      const { data, error } = await q.order('nuit', { ascending: true }).order('releve_le', { ascending: true }).limit(PAGE)
      if (error) throw new Error(`[comparables-nuits] lecture : ${error.message}`)
      const page = data || []
      tout.push(...page)
      if (page.length < PAGE) return tout
      apres = page[page.length - 1]
    }
  }
  const [compte, rangs] = await Promise.all([compter, lignes()])
  if (compte.error) throw new Error(`[comparables-nuits] comparables choisis : ${compte.error.message}`)
  const choisis = Number(compte.count)
  if (compte.count == null || !Number.isInteger(choisis) || choisis < 0) {
    throw new Error('[comparables-nuits] comparables choisis : compte illisible')
  }
  const parNuit = new Map()
  if (!choisis) return { choisis: 0, releve: null, parNuit }
  const dernier = rangs.reduce((d, l) => (l.releve_le > d ? l.releve_le : d), '')
  let releve = null
  for (const l of rangs) {
    if (l.releve_le !== dernier) continue
    parNuit.set(l.nuit, {
      mediane: euros(l.mediane_cents),
      min: euros(l.min_cents),
      max: euros(l.max_cents),
      mesures: l.comparables_mesures,
      avec_prix: l.comparables_avec_prix,
      indisponibles: l.indisponibles,
      motif: l.motif || null
    })
    if (!releve) releve = { releve_le: l.releve_le, comparables: l.comparables_total }
  }
  return { choisis, releve, parNuit }
}

module.exports = { resumerLesNuits, ecrireLesNuits, calendriersDuCache, lireLesNuits, PRIX_MIN, MOTIF_PEU_DE_PRIX }

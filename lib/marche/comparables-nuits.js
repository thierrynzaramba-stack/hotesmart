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
const { FRAICHEUR_JOURS } = require('../airroi/cout')

const ENDPOINT_CAL = 'GET /listings/live/calendar'

// Moins de trois prix : pas de mediane. Le seuil de `prix-depart.js`
// (`HOTES_MIN_DATE`) : une mediane de deux annonces est l'une des deux.
const PRIX_MIN = 3
const MOTIF_PEU_DE_PRIX = 'moins_de_3_comparables'

const estJour = (d) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(d || ''))
// Le meme arrondi que `comparables-releves.js` : un prix est en euros chez
// AirROI, en centimes chez nous.
const cents = (v) => {
  if (v === null || v === undefined || typeof v === 'boolean' || (typeof v === 'string' && v.trim() === '')) return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : null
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
 * @returns { ecrites, purge: 'faite'|'en_echec', erreur? }
 */
async function ecrireLesNuits (sb, { propertyId, resume } = {}) {
  if (!sb) throw new Error('[comparables-nuits] client supabase requis')
  if (!propertyId) throw new Error('[comparables-nuits] logement requis')
  if (!resume || !Array.isArray(resume.nuits) || !resume.nuits.length) return { ecrites: 0, purge: 'sans_objet' }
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
 * ⚠ LA MEME FRAICHEUR QUE LE CLIENT : au-dela, le releve repaierait ; le
 * rattrapage ne doit pas resumer ce que le releve ne lirait plus.
 *
 * @returns [{ listingId, jours, releveLe }] — un calendrier par annonce trouvee.
 */
async function calendriersDuCache (sb, listings, maintenant = new Date()) {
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
    if ((maintenant - new Date(l.recupere_le)) / 86400000 > FRAICHEUR_JOURS[ENDPOINT_CAL]) continue
    let d
    try { d = lireJson(l.reponse) } catch (e) { continue }
    const releveLe = jourDeParis(l.recupere_le)
    if (d && Array.isArray(d.results) && releveLe) out.push({ listingId: id, jours: d.results, releveLe })
  }
  return out
}

module.exports = { resumerLesNuits, ecrireLesNuits, calendriersDuCache, PRIX_MIN, MOTIF_PEU_DE_PRIX }

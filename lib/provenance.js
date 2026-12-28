// lib/provenance.js
// DOC : docs/kb/provenance-ventes.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-provenance-ventes.md
//
// D'OU VIENT UNE VENTE DIRECTE — reservation du moteur (/book/<jeton>) ou carte
// cadeau (/offrir/<jeton>). Decision de Thierry du 27 decembre 2026 (option B).
//
// ⚠ UNE SEULE REGLE POUR TOUT LE DEPOT : la page lit l'adresse et le referent
// (shared/provenance-page.js), le SERVEUR decide ce qu'il garde, ici. Ce qui
// arrive du navigateur n'est qu'une proposition.
//
// ⚠ LISTE BLANCHE, PAS LISTE NOIRE. Huit cles connues, des caracteres connus,
// 100 au plus. Une valeur hors regle est IGNOREE, sans erreur : une vente ne se
// refuse jamais pour un parametre de pub mal forme.
//
// ⚠ AUCUNE DONNEE PERSONNELLE, ET JAMAIS LE CODE D'UNE CARTE. Le lien
// « Reserver » d'une carte porte son code dans l'adresse : aucune cle lue ici
// ne le porte, et `ref_page` comme `referrer` refusent `?`, `#`, `=` et `&` —
// un chemin ou un nom de domaine, rien d'autre.

const CLES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'ref_page', 'referrer']
const MAX = 100

// Domaines qui ne sont jamais une provenance : HoteSmart lui-meme et Stripe
// (retour de paiement). Meme liste que la page, verifiee ici une seconde fois.
const NEUTRES = [/(^|\.)hotesmart\.(com|fr)$/, /^hotesmart[a-z0-9-]*\.vercel\.app$/, /(^|\.)stripe\.com$/]

const MOTIF_TEXTE = /^[A-Za-z0-9._~+\-:/ ]+$/
const MOTIF_DOMAINE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/
const MOTIF_CHEMIN = /^\/[A-Za-z0-9._~\-/]*$/

function domaine (v) {
  let d = String(v || '').trim().toLowerCase()
  // Une adresse complete donnee par erreur : on n'en garde que le nom d'hote.
  d = d.replace(/^[a-z]+:\/\//, '').split('/')[0].replace(/^www\./, '')
  if (!d || d.length > MAX || !MOTIF_DOMAINE.test(d)) return null
  if (NEUTRES.some(r => r.test(d))) return null
  return d
}

// Rend l'objet propre (cles valides seulement), ou null s'il ne reste rien.
function nettoyer (brut) {
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null
  const out = {}
  for (const cle of CLES) {
    const v = brut[cle]
    if (v == null || v === '') continue
    if (typeof v !== 'string' && typeof v !== 'number') continue
    let s = String(v).trim()
    if (!s || s.length > MAX) continue
    if (cle === 'ref' || cle === 'referrer') {
      const d = domaine(s)
      if (d) out[cle] = d
      continue
    }
    if (cle === 'ref_page') {
      if (MOTIF_CHEMIN.test(s)) out[cle] = s
      continue
    }
    if (!MOTIF_TEXTE.test(s)) continue
    if (cle === 'utm_source' || cle === 'utm_medium') s = s.toLowerCase()
    out[cle] = s
  }
  return Object.keys(out).length ? out : null
}

// ─── Les metadata Stripe (carte cadeau) ──────────────────────────────────────
// La carte nait au webhook : la provenance voyage dans la Session, une cle par
// champ (`prov_<cle>`), et elle est RE-NETTOYEE a l'arrivee.
function versMetadata (prov) {
  const p = nettoyer(prov)
  const m = {}
  if (p) for (const k of Object.keys(p)) m[`prov_${k}`] = p[k]
  return m
}
function depuisMetadata (m) {
  if (!m) return null
  const brut = {}
  for (const k of CLES) if (m[`prov_${k}`] != null) brut[k] = m[`prov_${k}`]
  return nettoyer(brut)
}

// ─── Le libelle lisible ──────────────────────────────────────────────────────
// Convention UTM des campagnes (marketing, 28 decembre 2026) :
//   google / cpc → « Google Ads (<campagne>) » ; meta / paid_social → « Meta Ads
//   (<campagne>) » ; instagram → « Instagram » ; facebook → « Facebook » ;
//   email → « E-mail » ; qr → « QR code (logement) ». Toute autre valeur
//   s'affiche telle quelle. Seules les PUBS portent la campagne dans le libelle ;
//   le bilan, lui, garde la campagne de chaque ligne a part.
const PAYANT = new Set(['cpc', 'ppc', 'paid', 'ads', 'paid_search', 'paidsearch', 'sem', 'display', 'paid_social', 'paidsocial'])
const PUBS = { google: 'Google Ads', meta: 'Meta Ads', facebook: 'Meta Ads', instagram: 'Meta Ads', fb: 'Meta Ads', ig: 'Meta Ads', bing: 'Microsoft Ads' }
const CONNUS = {
  google: 'Google', instagram: 'Instagram', ig: 'Instagram', facebook: 'Facebook', fb: 'Facebook',
  meta: 'Meta', tiktok: 'TikTok', pinterest: 'Pinterest', linkedin: 'LinkedIn',
  youtube: 'YouTube', bing: 'Bing', newsletter: 'E-mail', email: 'E-mail',
  mail: 'E-mail', brevo: 'E-mail', qr: 'QR code (logement)', chatgpt: 'ChatGPT', openai: 'ChatGPT',
  perplexity: 'Perplexity', airbnb: 'Airbnb', booking: 'Booking', whatsapp: 'WhatsApp', sms: 'SMS'
}
const REFERENTS = [
  [/(^|\.)google\.[a-z.]+$/, 'Google (naturel)'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)(gemini\.google\.com|bard\.google\.com)$/, 'Gemini'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)facebook\.com$/, 'Facebook'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)airbnb\.[a-z.]+$/, 'Airbnb'],
  [/(^|\.)booking\.com$/, 'Booking']
]
const INCONNU = 'Direct / inconnu'

// Le CANAL seul (sans la campagne) : c'est la cle de regroupement du bilan.
function canal (prov) {
  const p = prov || {}
  const s = p.utm_source
  if (s) {
    if (PUBS[s] && PAYANT.has(p.utm_medium || '')) return PUBS[s]
    if (CONNUS[s]) return CONNUS[s]
    if (s.includes('.')) return `Site ${s.replace(/^www\./, '')}`
    return s
  }
  if (p.ref) return `Site ${p.ref}`
  if (p.referrer) {
    const trouve = REFERENTS.find(([r]) => r.test(p.referrer))
    return trouve ? trouve[1] : `Site ${p.referrer}`
  }
  return INCONNU
}

// « Google Ads (c1) », « Instagram », « Site ofurofutari.fr », « Direct / inconnu ».
// La campagne n'entre dans le libelle que pour une PUB (convention du 28 dec.).
function estPub (prov) {
  return !!(prov && PUBS[prov.utm_source] && PAYANT.has(prov.utm_medium || ''))
}
function libelle (prov) {
  const c = canal(prov)
  return estPub(prov) && prov.utm_campaign ? `${c} (${prov.utm_campaign})` : c
}

// ─── Lecture : la provenance d'une reservation du moteur ─────────────────────
// Par la reservation creee chez le provider (`provider_booking_id`), bornee au
// compte (et aux biens quand l'appelant les connait). Rend :
//   { ok:true, trouvee:false }                 pas une vente du moteur (saisie
//                                              manuelle, OTA) : on n'affiche rien
//   { ok:true, trouvee:true, provenance, libelle }
//   { ok:false, raison }                       lecture en echec : on n'affiche
//                                              rien, on ne dit pas « inconnu »
// Ne leve jamais.
async function lirePourReservation (db, { compte, bookingId, biens }) {
  try {
    let q = db.from('booking_attempts')
      .select('provenance')
      .eq('user_id', compte)
      .eq('provider_booking_id', String(bookingId))
    if (Array.isArray(biens)) q = q.in('property_id', biens)
    const { data, error } = await q.limit(1)
    if (error) return { ok: false, raison: error.message }
    const l = data && data[0]
    if (!l) return { ok: true, trouvee: false }
    const p = nettoyer(l.provenance)
    return { ok: true, trouvee: true, provenance: p, libelle: libelle(p) }
  } catch (e) {
    return { ok: false, raison: e.message }
  }
}

// ─── Le bilan par source (app « Reservation directe ») ───────────────────────
// Lit l'agregat SQL `ventes_par_source` (une requete, indexee) et regroupe par
// CANAL lisible, puis par campagne. Rend { ok, lignes, total } ou { ok:false }.
// Une carte d'avant le lot n'a que `source_ancienne` : lue comme un utm_source
// (ou un site si c'est un domaine), comme dans l'e-mail.
const MAX_JOURS_BILAN = 400
function jourValide (v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z')) }
function periodeValide (debut, fin) {
  if (!jourValide(debut) || !jourValide(fin)) return null
  const jours = (Date.parse(fin) - Date.parse(debut)) / 86400000
  if (jours < 0 || jours > MAX_JOURS_BILAN) return null
  return { debut, fin }
}
function regrouper (rangs) {
  const parCle = new Map()
  for (const r of rangs || []) {
    let prov = nettoyer({ utm_source: r.utm_source, utm_medium: r.utm_medium, utm_campaign: r.utm_campaign, ref: r.ref, referrer: r.referrer })
    if (!prov && r.source_ancienne) {
      const src = String(r.source_ancienne)
      prov = nettoyer(src.includes('.') ? { ref: src } : { utm_source: src })
    }
    const c = canal(prov)
    const camp = (prov && prov.utm_source && prov.utm_campaign) || null
    const devise = r.devise || 'EUR'
    const cle = [c, camp || '', devise].join('|')
    if (!parCle.has(cle)) parCle.set(cle, { canal: c, campagne: camp, devise, reservations: 0, reservations_cents: 0, cartes: 0, cartes_cents: 0 })
    const l = parCle.get(cle)
    const n = Number(r.ventes) || 0
    const m = Number(r.montant_cents) || 0
    if (r.type === 'carte') { l.cartes += n; l.cartes_cents += m } else { l.reservations += n; l.reservations_cents += m }
  }
  return [...parCle.values()].sort((a, b) =>
    (b.reservations_cents + b.cartes_cents) - (a.reservations_cents + a.cartes_cents) || a.canal.localeCompare(b.canal))
}
async function lireBilan (db, { compte, debut, fin }) {
  const per = periodeValide(debut, fin)
  if (!per) return { ok: false, raison: 'periode_invalide' }
  const { data, error } = await db.rpc('ventes_par_source', { p_user: compte, p_debut: per.debut, p_fin: per.fin })
  if (error) return { ok: false, raison: error.message }
  return { ok: true, debut: per.debut, fin: per.fin, lignes: regrouper(data) }
}

module.exports = {
  MAX_JOURS_BILAN, periodeValide, regrouper, lireBilan,
  CLES, MAX, INCONNU, nettoyer, domaine, versMetadata, depuisMetadata,
  canal, libelle, lirePourReservation
}

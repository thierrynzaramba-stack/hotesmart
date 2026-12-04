// lib/bons-cadeaux/utilisation.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §7.1 (points 1 et 2), §16 (D26, D27)
//
// UNE CARTE SAISIE : QUE VAUT-ELLE ICI ?
// Un seul module pour toutes les portes — la page de reservation, le paiement,
// les sites vitrines. Aucune regle n'est recopiee ailleurs.
//
// ⚠ UN SEUL COMPTEUR D'ESSAIS FAUX, PAR ADRESSE IP HACHEE, POUR TOUTES LES
// PORTES (D27). Deux portes a deux compteurs, ce serait deux fois plus d'essais :
// la page « Utiliser ma carte » ne montrait pas de solde pour cette raison
// (KB §3). 5 codes faux en 15 minutes, puis plus rien.
//
// ⚠ UN CODE FAUX ET UN CODE QUI NE VAUT PAS ICI SE RESSEMBLENT. Code inconnu,
// carte d'un autre compte, logement hors de l'offre, carte d'un autre mode
// (test ou reel) : meme reponse, `code_invalide`, et chacun compte comme un
// essai faux. Seul le porteur d'un code reel apprend autre chose (pas encore
// valable, expiree, epuisee, annulee).

const R = require('./regles')
const { formePlausible, hacherCode, hacherIp, normaliser } = require('./code')

const ESSAIS_MAX = 5
const FENETRE_MS = 15 * 60 * 1000

// ⚠ LISTE FERMEE : ni `code_hash`, ni `code_chiffre`, ni l'acheteur.
const CHAMPS_CARTE = 'id, user_id, offer_id, balance_cents, currency, starts_on, expires_on, status, livemode, code_fin'

// Vercel ECRASE `x-forwarded-for` a l'entree (anti-usurpation) et en recopie la
// valeur dans `x-vercel-forwarded-for` ; c'est donc l'adresse vue par Vercel,
// pas une valeur fournie par le client. Repli sur la socket hors de Vercel.
function ipDe (req) {
  const h = (req && req.headers) || {}
  const premier = v => String(Array.isArray(v) ? v[0] : (v || '')).split(',')[0].trim()
  return premier(h['x-vercel-forwarded-for']) || premier(h['x-real-ip']) ||
    premier(h['x-forwarded-for']) || (req && req.socket && req.socket.remoteAddress) || ''
}

function empreinteIp (req) {
  return hacherIp(ipDe(req))
}

// ⚠ FERME EN CAS DE DOUTE : une lecture ratee leve, et l'appelant refuse
// (`indisponible`). Laisser passer sur une panne, ce serait ouvrir la porte aux
// essais pendant la panne.
async function tropDEssais (supabase, ipHash, maintenant = Date.now()) {
  const depuis = new Date(maintenant - FENETRE_MS).toISOString()
  const { count, error } = await supabase.from('gift_card_code_checks')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash).gte('created_at', depuis)
  if (error) throw new Error(`lecture des essais : ${error.message}`)
  return (count || 0) >= ESSAIS_MAX
}

async function noterEssaiFaux (supabase, ipHash, scope) {
  const { error } = await supabase.from('gift_card_code_checks')
    .insert({ ip_hash: ipHash, scope: String(scope || '').slice(0, 60) })
  if (error) throw new Error(`essai non note : ${error.message}`)
  // Menage : ce qui a plus d'un jour ne compte plus pour personne. Au mieux.
  try {
    await supabase.from('gift_card_code_checks').delete()
      .lt('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())
  } catch (e) { /* le menage n'empeche rien */ }
}

// Le mode de la cle Stripe de l'hote, lu en base. `null` si aucun compte.
async function modeDeLHote (supabase, userId) {
  const { data, error } = await supabase.from('stripe_accounts')
    .select('mode').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`mode de l hote : ${error.message}`)
  return data ? data.mode : null
}

// Une carte emise par l'hote (livemode nul) vaut dans les deux modes ; une
// carte payee en test ne vaut qu'en test, et une carte payee en reel qu'en reel.
function modeCompatible (carte, livemode) {
  if (carte.livemode === null || carte.livemode === undefined) return true
  return carte.livemode === (livemode === true)
}

async function bienDansLOffre (supabase, carte, propertyId) {
  const { data, error } = await supabase.from('gift_card_offer_properties')
    .select('property_id').eq('offer_id', carte.offer_id)
    .eq('property_id', propertyId).eq('user_id', carte.user_id).maybeSingle()
  if (error) throw new Error(`biens de l offre : ${error.message}`)
  return !!data
}

// ─── La verification, commune a toutes les portes ────────────────────────────
// `ici` dit ce que la porte sait :
//   - le moteur : `{ userId, propertyId, livemode, devise }` (le lien de reservation) ;
//   - un site vitrine : `{}` — le mode est alors celui de l'hote de la carte.
// Rend `{ ok: true, carte }`, ou `{ erreur, carte? }`. Ne leve que sur une panne.
async function verifier (supabase, { saisie, ipHash, scope, ici = {}, maintenant = new Date() }) {
  if (await tropDEssais(supabase, ipHash, maintenant.getTime())) return { erreur: 'trop_d_essais' }

  const faux = async () => {
    await noterEssaiFaux(supabase, ipHash, scope)
    return { erreur: 'code_invalide' }
  }
  if (!formePlausible(saisie)) return faux()

  const { data: carte, error } = await supabase.from('gift_cards')
    .select(CHAMPS_CARTE).eq('code_hash', hacherCode(saisie)).maybeSingle()
  if (error) throw new Error(`lecture de la carte : ${error.message}`)
  if (!carte) return faux()

  if (ici.userId && String(carte.user_id) !== String(ici.userId)) return faux()
  if (ici.propertyId && !(await bienDansLOffre(supabase, carte, ici.propertyId))) return faux()
  const livemode = ici.livemode !== undefined
    ? ici.livemode === true
    : (await modeDeLHote(supabase, carte.user_id)) === 'live'
  if (!modeCompatible(carte, livemode)) return faux()
  // ⚠ LA DEVISE (review 1 du lot B1, constat 9) : une carte en EUR sur un
  // logement en CHF deduirait 100 CHF pour 100 EUR. Le meme refus qu'un code
  // inconnu, comme pour un logement hors de l'offre.
  if (ici.devise && String(carte.currency || 'EUR').toUpperCase() !== String(ici.devise).toUpperCase()) return faux()

  const etat = R.etatDuBon(carte, maintenant)
  if (etat !== 'actif') return { erreur: etat, carte }
  return { ok: true, carte }
}

// ⚠ LE RESTE A PAYER PAR CARTE BANCAIRE NE DESCEND JAMAIS SOUS LE MINIMUM DE
// STRIPE (0,50 en EUR, CHF, USD ; review 1 du lot B1, constat 2). Une Checkout
// Session de 0,30 EUR est refusee a chaque essai : le voyageur ne pourrait
// payer qu'en retirant sa carte. La carte paie donc soit TOUT, soit au plus
// `total - RESTE_MINIMUM_CENTS`. ⚠ La meme regle vit dans `pages/book.html`
// (`partCarteCentimes`), qui est autonome : les deux se suivent.
const RESTE_MINIMUM_CENTS = 50

// La part que la carte paiera d'un sejour, a partir de ce dont elle dispose.
function partPayable (dispoCents, totalCents) {
  const dispo = Math.max(0, Number(dispoCents) || 0)
  const total = Math.max(0, Number(totalCents) || 0)
  const part = Math.min(dispo, total)
  if (part < total && total - part < RESTE_MINIMUM_CENTS) return Math.max(0, total - RESTE_MINIMUM_CENTS)
  return part
}

// La part que la carte paiera d'un sejour, d'apres son solde. Ce n'est qu'un
// AFFICHAGE : au paiement, `bon_tenir` la recalcule sous verrou, en retirant ce
// que d'autres ventes tiennent deja.
function partCarte (carte, totalCents) {
  return partPayable(carte && carte.balance_cents, totalCents)
}

// Le code tel qu'on le montre : `RQND-7KQ2M-X9HTA`.
function codeLisible (saisie) {
  const n = normaliser(saisie)
  const corps = n.slice(-10)
  const prefixe = n.slice(0, -10)
  return `${prefixe}-${corps.slice(0, 5)}-${corps.slice(5)}`
}

module.exports = {
  ESSAIS_MAX, FENETRE_MS, CHAMPS_CARTE,
  ipDe, empreinteIp, tropDEssais, noterEssaiFaux, modeDeLHote, modeCompatible,
  bienDansLOffre, verifier, partCarte, partPayable, RESTE_MINIMUM_CENTS, codeLisible
}

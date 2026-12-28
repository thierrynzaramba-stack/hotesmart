// api/bon-public.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §6.1
//
// LES PAGES PUBLIQUES DES BONS CADEAUX. Aucune session : comme /book, le jeton
// est le seul droit.
//
//   GET  ?offre=<jeton>&page=offrir|utiliser  -> l'offre, pour la page
//   POST { action: 'acheter', ... }            -> Checkout Session, chez l'HOTE
//   POST { action: 'lire', jeton }             -> le bon imprimable
//   POST { action: 'verifier', code, lien? }   -> ce que vaut une carte (lot B1)
//
// ⚠ L'ARGENT VA CHEZ L'HOTE. La Session est creee avec la cle restreinte du
// PROPRIETAIRE DE L'OFFRE (lib/stripe-hote.js) — jamais un compte plateforme.
//
// ⚠ RIEN N'EST STOCKE AVANT LE PAIEMENT (§3.1). Les champs de l'acheteur
// voyagent dans les metadata de la Session ; le bon nait au webhook, avec la
// valeur que Stripe a REELLEMENT encaissee.
//
// ⚠ CE QUI N'EST JAMAIS CRU DU NAVIGATEUR : l'offre (resolue par son jeton),
// le compte (celui de l'offre), les URL de retour (bâties ici, REVIEW.md
// regle 11), le montant (controle contre l'offre).
//
// ⚠ CORS : SEULE L'ACTION `verifier` EN PORTE, et seulement pour les sites
// declares dans une offre (D27 : les sites vitrines verifient eux-memes une
// carte). Les autres actions restent au meme domaine que les pages, comme /book
// (KB moteur §6) : une page d'un autre site ne lit pas leur reponse.

const crypto = require('crypto')
const P = require('../lib/provenance')

// La provenance revient avec un paiement annule (spec bons cadeaux §19) : la
// page la relit dans l'adresse. Le referent, que la page ne peut plus lire au
// retour de Stripe, revient comme `ref`. Valeurs deja nettoyees.
function retourProvenance (prov, utm) {
  const q = new URLSearchParams()
  const p = prov || {}
  if (p.utm_source || utm) q.set('utm_source', p.utm_source || utm)
  for (const k of ['utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref_page']) if (p[k]) q.set(k, p[k])
  if (p.ref || p.referrer) q.set('ref', p.ref || p.referrer)
  const t = q.toString()
  return t ? `&${t}` : ''
}
const { createClient } = require('@supabase/supabase-js')
const { cleDeLHote, API_VERSION } = require('../lib/stripe-hote')
const { sansSecrets, dechiffrer } = require('../lib/chiffrement')
const R = require('../lib/bons-cadeaux/regles')
const { JETON_FORME, hacherJeton } = require('../lib/bons-cadeaux/code')
const { contenuDuBon, libelles, texteOffre, cartesDesBiens, dateLongue, urlDuSite } = require('../lib/bons-cadeaux/contenu')
const U = require('../lib/bons-cadeaux/utilisation')
const { conditionsDesLangues, acceptationValide } = require('../lib/bons-cadeaux/conditions-vente')
const { resoudreLien } = require('../lib/moteur-coeur')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

// La reservation par carte OUVRE avec le lot B1 : le moteur accepte le code a
// l'etape du paiement (api/book-pay.js). La page « Utiliser ma carte » et la
// verification des sites vitrines rendent alors le lien de reservation de
// chaque logement, le code dans le FRAGMENT.
// ⚠ A REMETTRE A `false` si le moteur cesse d'accepter le code : un lien vers le
// moteur ferait alors payer le plein prix (spec §4.4).
const RESERVATION_PAR_BON_OUVERTE = true

// ⚠ UNE SEULE CHAINE LITTERALE, pas une concatenation : c'est la forme que
// tests/outils/colonnes-selectionnees sait resoudre, et une lecture d'une ligne
// dont la liste n'est pas resolue echappe a la garde des colonnes selectionnees
// (tests/garde-colonne-selectionnee.test.js).
const CHAMPS_OFFRE = 'id, user_id, token, kind, name, code_prefix, min_cents, max_cents, suggested_cents, validity_months, max_start_days, currency, content, sale_active, redeem_opens_on'

function corps (req) {
  if (!req.body) return {}
  if (typeof req.body === 'object') return req.body
  try { return JSON.parse(req.body) } catch (e) { return null }
}

// Un refus ne dit rien de plus qu'un jeton inconnu : une offre retiree de la
// vente ou un jeton faux se ressemblent, pour qui n'en est pas le detenteur.
async function offreParJeton (jeton) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(jeton || ''))) return { erreur: 'introuvable' }
  const { data, error } = await supabase.from('gift_card_offers')
    .select(CHAMPS_OFFRE).eq('token', String(jeton)).maybeSingle()
  if (error) { console.error('[bon-public] lecture offre', error.message); return { erreur: 'indisponible' } }
  if (!data) return { erreur: 'introuvable' }
  return { offre: data }
}

// `lien` : le jeton du lien de reservation du logement (`booking_links.token`),
// public par nature — c'est celui que les sites vitrines publient deja. Un lien
// desactive n'est pas rendu : il menerait a « ce lien n'est plus valide ».
async function biensDeLOffre (offre) {
  const { data, error } = await supabase.from('gift_card_offer_properties')
    .select('property_id, properties(name), booking_links(token, active)')
    .eq('offer_id', offre.id).eq('user_id', offre.user_id)
  if (error) throw new Error(error.message)
  return (data || []).map(r => ({
    property_id: r.property_id,
    name: (r.properties && r.properties.name) || '',
    lien: (r.booking_links && r.booking_links.active === true && r.booking_links.token) || null
  }))
}

// ─── Les sites qui peuvent verifier une carte (D27) ──────────────────────────
// Ceux que les offres DECLARENT, par le site de chacun de leurs logements
// (`site`, passe par urlDuSite : https sur seulement). Aucune liste a tenir a
// la main : un hote qui ajoute son site a une offre (lot C) l'ouvre du meme
// coup. Le nom avec et sans `www.` : le site declare est l'un, le visiteur
// arrive souvent par l'autre.
// Lu par pages de 500 (REVIEW performance, regle 6 : jamais de lecture
// tronquee en silence), et garde 5 minutes par instance de la fonction.
const ORIGINES_TTL_MS = 5 * 60 * 1000
let originesEnCache = { a: 0, hotes: null }

async function hotesDesSites () {
  if (originesEnCache.hotes && Date.now() - originesEnCache.a < ORIGINES_TTL_MS) return originesEnCache.hotes
  const hotes = new Set()
  const PAGE = 500
  for (let depuis = 0; ; depuis += PAGE) {
    const { data, error } = await supabase.from('gift_card_offers')
      .select('id, content').order('id').range(depuis, depuis + PAGE - 1)
    if (error) throw new Error(`sites des offres : ${error.message}`)
    for (const o of data || []) {
      for (const l of R.LANGUES) {
        const biens = (o.content && o.content[l] && o.content[l].biens) || {}
        for (const b of Object.values(biens)) {
          const url = urlDuSite(b && b.site)
          if (!url) continue
          const h = new URL(url).hostname.toLowerCase()
          const nu = h.replace(/^www\./, '')
          hotes.add(nu)
          hotes.add(`www.${nu}`)
        }
      }
    }
    if (!data || data.length < PAGE) break
  }
  originesEnCache = { a: Date.now(), hotes }
  return hotes
}

async function origineAutorisee (origine) {
  let u
  try { u = new URL(String(origine || '')) } catch (e) { return false }
  if (u.protocol !== 'https:' || u.port || u.origin !== String(origine)) return false
  return (await hotesDesSites()).has(u.hostname.toLowerCase())
}

// ─── Peut-on payer, et dans quel mode ? ──────────────────────────────────────
// ⚠ LA REGLE DU MOTEUR (api/book-public.js), et la meme raison (review 3 du lot
// A1, constat 1) : il faut une cle ET de quoi recevoir la confirmation. Une cle
// restreinte sans le droit Webhook laisse un compte sans webhook ; un achat y
// aboutirait chez Stripe sans que rien ne le sache — ni bon, ni e-mail, ni
// alarme. Rien du compte Stripe ne sort d'ici : seulement « payable » et le
// mode, publie a dessein (une page en mode test doit le dire).
async function etatPaiement (userId) {
  const { data, error } = await supabase.from('stripe_accounts')
    .select('mode, webhook_endpoint_id, webhook_secret_cipher')
    .eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`etat paiement : ${error.message}`)
  return {
    actif: !!(data && (data.webhook_endpoint_id || data.webhook_secret_cipher)),
    mode: data ? data.mode : null
  }
}

// ─── Ce que la page publique a le droit de voir de l'offre ───────────────────
// LISTE FERMEE : ni `user_id`, ni `code_prefix`, ni les UUID des biens.
function offrePublique (offre, biens, page, paiement) {
  const contenu = {}
  for (const l of R.LANGUES) {
    const o = texteOffre(offre, l)
    contenu[l] = {
      marque: o.marque || '', titre: o.titre || offre.name, sous_titre: o.sous_titre || '',
      // Le lien de reservation de chaque logement, pour « Utiliser ma carte »
      // seulement, et seulement une fois la reservation par carte ouverte.
      biens: cartesDesBiens(offre, biens, l).map((c, i) =>
        page === 'utiliser' && RESERVATION_PAR_BON_OUVERTE && biens[i] && biens[i].lien ? { ...c, lien: biens[i].lien } : c)
    }
  }
  const pub = {
    nom: offre.name,
    devise: offre.currency,
    contenu
  }
  if (page === 'offrir') {
    pub.vente = {
      min: offre.min_cents / 100,
      max: offre.max_cents / 100,
      suggeres: (offre.suggested_cents || []).filter(c => c >= offre.min_cents && c <= offre.max_cents).map(c => c / 100),
      validite_mois: offre.validity_months,
      debut_min: R.aujourdhuiParis(),
      debut_max: R.ajouterJours(R.aujourdhuiParis(), offre.max_start_days),
      paiement: paiement || { actif: false, mode: null },
      // Les conditions de vente dans les trois langues, avec leur version et
      // leur empreinte (spec §18) ; null si l'offre n'a pas de vendeur complet.
      conditions: conditionsDesLangues(offre)
    }
  } else {
    pub.reservation = {
      ouverte: RESERVATION_PAR_BON_OUVERTE,
      ouvre_le: offre.redeem_opens_on || null
    }
  }
  return pub
}

module.exports = async function handler (req, res) {
  // ⚠ AVANT LE PREMIER REFUS (regle 4 de la performance) : la lecture d'un bon
  // porte un code qui vaut de l'argent et le nom de l'acheteur.
  res.setHeader('Cache-Control', 'private, no-store')
  const origine = req.headers && req.headers.origin
  if (req.method === 'OPTIONS') {
    // Le pre-vol d'un site vitrine : il ne dit pas l'action, la reponse au
    // POST, elle, ne portera l'autorisation que pour `verifier`.
    if (origine && await origineAutoriseeSure(origine)) poserCors(res, origine)
    return res.status(204).end()
  }

  if (req.method === 'GET') return lireOffre(req, res)
  if (req.method !== 'POST') return res.status(405).json({ error: 'methode_non_autorisee' })

  const body = corps(req)
  if (!body) return res.status(400).json({ error: 'corps_illisible' })
  if (body.action === 'acheter') return acheter(body, res)
  if (body.action === 'lire') return lireBon(body, res)
  if (body.action === 'verifier') {
    if (origine && origine !== R.base() && await origineAutoriseeSure(origine)) poserCors(res, origine)
    return verifierCarte(req, body, res)
  }
  return res.status(400).json({ error: 'action_inconnue' })
}

// Une panne de lecture ferme la porte aux autres sites, sans casser la page :
// la verification elle-meme reste servie aux pages d'HoteSmart.
async function origineAutoriseeSure (origine) {
  try { return await origineAutorisee(origine) } catch (e) {
    console.error('[bon-public] sites des offres', sansSecrets(e.message))
    return false
  }
}

function poserCors (res, origine) {
  res.setHeader('Access-Control-Allow-Origin', origine)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Max-Age', '600')
}

// ─── POST verifier : ce que vaut une carte (lot B1, D27) ─────────────────────
// Deux portes, un seul compteur d'essais faux (lib/bons-cadeaux/utilisation.js) :
//   - avec `lien` : la page de reservation — la carte doit valoir pour CE
//     logement, ce compte et ce mode ;
//   - sans : un site vitrine — la carte et ses logements.
// La reponse ne dit jamais rien d'un code faux ; d'un code reel, elle dit le
// solde, les dates, l'etat, et ou reserver.
// ⚠ CE N'EST QU'UN AFFICHAGE : le paiement (api/book-pay.js) re-verifie tout,
// et la part de la carte y est recalculee sous verrou.
async function verifierCarte (req, body, res) {
  const lang = R.langueValide(body.lang)
  let ici = {}
  let scope = 'site'
  if (body.lien !== undefined && body.lien !== null && body.lien !== '') {
    const { bien, erreur } = await resoudreLien(supabase, body.lien)
    if (erreur) return res.status(erreur === 'indisponible' ? 500 : 404).json({ error: erreur === 'indisponible' ? 'indisponible' : 'lien_inconnu' })
    scope = 'moteur'
    try {
      ici = { userId: bien.user_id, propertyId: bien.id, devise: bien.currency || 'EUR', livemode: (await U.modeDeLHote(supabase, bien.user_id)) === 'live' }
    } catch (e) {
      console.error('[bon-public] mode de l hote', sansSecrets(e.message))
      return res.status(500).json({ error: 'indisponible' })
    }
  }

  let r
  try {
    r = await U.verifier(supabase, { saisie: body.code, ipHash: U.empreinteIp(req), scope, ici })
  } catch (e) {
    console.error('[bon-public] verification de carte', sansSecrets(e.message))
    return res.status(500).json({ error: 'indisponible' })
  }
  if (r.erreur === 'trop_d_essais') return res.status(429).json({ error: 'trop_d_essais' })
  if (r.erreur === 'code_invalide') return res.status(404).json({ error: 'code_invalide' })

  const carte = r.carte
  try {
    const { data: offre, error } = await supabase.from('gift_card_offers')
      .select(CHAMPS_OFFRE).eq('id', carte.offer_id).eq('user_id', carte.user_id).maybeSingle()
    if (error) throw new Error(error.message)
    const biens = offre ? await biensDeLOffre(offre) : []
    const code = U.codeLisible(body.code)
    const logements = offre
      ? cartesDesBiens(offre, biens, lang).map((c, i) => ({
        nom: c.nom, etiquette: c.etiquette, site: c.site, site_url: c.site_url,
        // Le code voyage dans le FRAGMENT : il n'atteint aucun serveur, ni nos
        // journaux, ni l'en-tete Referer (meme regle que /bon#).
        reservation_url: RESERVATION_PAR_BON_OUVERTE && biens[i].lien
          ? `${R.base()}/book/${encodeURIComponent(biens[i].lien)}#code=${encodeURIComponent(code)}`
          : null
      }))
      : []
    return res.status(200).json({
      etat: r.ok ? 'actif' : r.erreur,
      solde_cents: carte.balance_cents,
      devise: carte.currency,
      valable_du: carte.starts_on,
      valable_au: carte.expires_on,
      code,
      titre: offre ? (texteOffre(offre, lang).titre || offre.name) : '',
      logements
    })
  } catch (e) {
    console.error('[bon-public] offre de la carte', sansSecrets(e.message))
    return res.status(500).json({ error: 'indisponible' })
  }
}

// ─── GET : l'offre ───────────────────────────────────────────────────────────
async function lireOffre (req, res) {
  const page = req.query.page === 'utiliser' ? 'utiliser' : 'offrir'
  const { offre, erreur } = await offreParJeton(req.query.offre)
  if (erreur) return res.status(erreur === 'indisponible' ? 500 : 404).json({ error: erreur })
  // ⚠ ARRETER DE VENDRE ne touche pas les bons vendus (§3.12) : la page
  // « Utiliser mon bon » reste servie, seule la page d'achat se ferme.
  if (page === 'offrir' && !offre.sale_active) return res.status(404).json({ error: 'introuvable' })
  try {
    const [biens, paiement] = await Promise.all([
      biensDeLOffre(offre),
      page === 'offrir'
        ? etatPaiement(offre.user_id).catch(e => {
          // Un echec ici n'empeche pas de LIRE l'offre : « paiement
          // indisponible » plutot qu'une page morte (meme choix que le moteur).
          console.error('[bon-public] etat paiement', e.message)
          return { actif: false, mode: null }
        })
        : null
    ])
    return res.status(200).json(offrePublique(offre, biens, page, paiement))
  } catch (e) {
    console.error('[bon-public] biens de l offre', e.message)
    return res.status(500).json({ error: 'indisponible' })
  }
}

// ─── POST acheter ────────────────────────────────────────────────────────────
async function acheter (body, res) {
  const { offre, erreur } = await offreParJeton(body.token)
  if (erreur) return res.status(erreur === 'indisponible' ? 500 : 404).json({ error: erreur })
  if (!offre.sale_active) return res.status(404).json({ error: 'introuvable' })

  const montant = R.montantDemande(body.montant, offre)
  if (!montant.ok) return res.status(400).json({ error: montant.raison })
  const debut = R.debutDemande(String(body.debut || ''), offre)
  if (!debut.ok) return res.status(400).json({ error: debut.raison })

  const a = body.acheteur || {}
  const nom = R.texte(a.nom, R.BORNES.nom)
  const email = String(a.email || '').trim()
  if (!nom) return res.status(400).json({ error: 'nom_manquant' })
  if (!R.emailValide(email)) return res.status(400).json({ error: 'email_invalide' })
  const beneficiaires = R.texte(body.beneficiaires, R.BORNES.beneficiaires)
  if (!beneficiaires) return res.status(400).json({ error: 'beneficiaire_manquant' })
  const deLaPart = R.texte(body.de_la_part, R.BORNES.de_la_part)
  const message = R.texte(body.message, R.BORNES.message)
  const lang = R.langueValide(body.lang)
  const utm = R.texte(body.utm_source, R.BORNES.source)
  // Provenance complete (lot du 27 decembre 2026), re-validee : elle part dans
  // les metadata (`prov_*`), et le webhook l'ecrit dans gift_cards.provenance.
  const provenance = P.nettoyer(body.provenance)
  // ⚠ LES CONDITIONS DE VENTE, CONTROLEES ICI (spec §18) : la case de la page
  // est un confort, pas une preuve. L'acheteur doit avoir accepte le texte
  // COURANT de sa langue — version ET empreinte. Un texte change depuis
  // l'ouverture de la page : 409, la page recharge et il relit.
  const accord = acceptationValide(offre, lang, body.conditions)
  if (!accord.ok) return res.status(accord.raison === 'conditions_changees' ? 409 : 400).json({ error: accord.raison })

  let cleHote
  try {
    cleHote = await cleDeLHote(supabase, offre.user_id)
  } catch (e) {
    console.error('[bon-public] lecture cle hote', sansSecrets(e.message))
    return res.status(500).json({ error: 'indisponible' })
  }
  if (!cleHote.ok) return res.status(409).json({ error: 'paiement_non_configure' })
  let paiement
  try {
    paiement = await etatPaiement(offre.user_id)
  } catch (e) {
    console.error('[bon-public] etat paiement', sansSecrets(e.message))
    return res.status(500).json({ error: 'indisponible' })
  }
  if (!paiement.actif) return res.status(409).json({ error: 'paiement_non_configure' })

  const Stripe = require('stripe')
  const stripe = new Stripe(cleHote.cle, { apiVersion: API_VERSION })
  const titre = texteOffre(offre, lang).titre || offre.name
  const t = libelles(lang)
  const retour = `${R.base()}/offrir/${encodeURIComponent(offre.token)}`

  const metadata = {
    source: 'hotesmart-bon',
    offer_id: offre.id,
    starts_on: debut.debut,
    buyer_name: nom,
    recipient_names: beneficiaires,
    from_name: deLaPart,
    message,
    lang,
    utm_source: utm,
    ...P.versMetadata(provenance)
  }
  // La PREUVE de l'acceptation, avec le paiement : la version et l'empreinte
  // du texte accepte (dans la langue `lang` ci-dessus).
  // ⚠ LE TEXTE N'EST PAS ARCHIVE (review du lot, constat 2) : il depend des
  // champs modifiables de l'offre. Les parametres de l'offre au moment de
  // l'achat partent donc avec la preuve, pour qu'on puisse le regenerer avec
  // la version ; seul le vendeur n'y est pas (dette notee, spec §18).
  if (accord.exigees) {
    metadata.conditions_version = accord.version
    metadata.conditions_empreinte = accord.empreinte
    metadata.conditions_offre = `${offre.min_cents}/${offre.max_cents}/${offre.validity_months}/${String(offre.currency || 'EUR').toUpperCase()}`
  }

  // ⚠ UN DOUBLE CLIC NE CREE PAS DEUX SESSIONS : meme demande dans la meme
  // minute = meme cle, et Stripe rend la Session deja creee. La cle hache TOUT
  // ce qui part chez Stripe : une saisie corrigee dans la minute (un mot du
  // message) est une autre demande — sinon Stripe refuserait la cle rejouee
  // avec d'autres parametres, et l'acheteur lirait « paiement indisponible »
  // (review A1, constat 7).
  const minute = Math.floor(Date.now() / 60000)
  const cleStripe = 'bon_' + crypto.createHash('sha256')
    .update(JSON.stringify([offre.id, email, montant.cents, metadata, minute]))
    .digest('hex').slice(0, 48)

  let session
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      // ⚠ CARTE SEULE (Apple Pay et Google Pay compris) : un moyen a
      // confirmation differee terminerait la Session SANS argent (§3.9).
      payment_method_types: ['card'],
      line_items: [{
        quantity: 1,
        price_data: {
          currency: String(offre.currency || 'EUR').toLowerCase(),
          unit_amount: montant.cents,
          product_data: {
            // MARQUE BLANCHE : ce que l'acheteur lit sur la page Stripe et
            // sur son releve. Le nom de l'offre, jamais le notre.
            name: `${t.bon_cadeau} « ${titre} »`,
            description: `${t.validite} ${t.du_au(dateLongue(debut.debut, lang), dateLongue(debut.fin, lang))}`
          }
        }
      }],
      success_url: `${retour}?paiement=ok`,
      // La provenance revient avec un paiement annulé (spec §19) : la page la
      // relit dans l'adresse, sans rien stocker chez l'acheteur.
      cancel_url: `${retour}?paiement=annule${retourProvenance(provenance, utm)}`,
      customer_email: email,
      locale: lang,
      metadata,
      // ⚠ LES METADATA DE LA SESSION NE SUIVENT PAS SUR LA CHARGE. Sans
      // celles-ci, un remboursement fait dans Stripe ne dirait pas qu'il
      // concerne un bon (spec §3.1).
      payment_intent_data: { metadata: { source: 'hotesmart-bon', offer_id: offre.id } }
    }, { idempotencyKey: cleStripe })
  } catch (e) {
    console.error('[bon-public] Checkout Session', sansSecrets(e.message))
    return res.status(502).json({ error: 'paiement_indisponible' })
  }

  return res.status(200).json({ url: session.url, mode: cleHote.mode })
}

// ─── POST lire : le bon imprimable ───────────────────────────────────────────
async function lireBon (body, res) {
  const jeton = String(body.jeton || '')
  // Un jeton mal forme est refuse SANS requete.
  if (!JETON_FORME.test(jeton)) return res.status(404).json({ error: 'introuvable' })
  try {
    const { data: bon, error } = await supabase.from('gift_cards')
      .select('id, user_id, offer_id, code_chiffre, initial_cents, currency, starts_on, expires_on, status, recipient_names, from_name, message, lang, livemode')
      .eq('print_token_hash', hacherJeton(jeton)).maybeSingle()
    if (error) throw new Error(error.message)
    if (!bon) return res.status(404).json({ error: 'introuvable' })
    if (bon.status === 'cancelled') {
      return res.status(200).json({ annule: true, lang: bon.lang, texte: libelles(bon.lang).annule })
    }
    const { data: offre, error: eO } = await supabase.from('gift_card_offers')
      .select(CHAMPS_OFFRE).eq('id', bon.offer_id).eq('user_id', bon.user_id).maybeSingle()
    if (eO) throw new Error(eO.message)
    if (!offre) return res.status(404).json({ error: 'introuvable' })
    const biens = await biensDeLOffre(offre)
    // Le code n'est dechiffre QUE pour son porteur, et ne sort que vers lui.
    const code = dechiffrer(bon.code_chiffre)
    const contenu = contenuDuBon({ bon, offre, biens, code })
    // Les QR : dessines ICI, en SVG, depuis des URL que nous batissons.
    // Charges a la demande : seule la lecture d'un bon les paie.
    // - le petit QR « Infos et conditions » (D9, D15) : « Utiliser mon bon » ;
    // - D22 (Thierry, 1er decembre 2026) : un QR PAR LOGEMENT, vers son site —
    //   seulement depuis `site_url`, l'adresse https SURE de urlDuSite (spec
    //   §15) ; un logement sans `site_url` n'a pas de QR.
    //   Le bon n'en montre que deux (sa mise en page) : on n'en dessine pas
    //   plus. Un QR de logement qui echoue ne rend pas le bon illisible : le
    //   logement s'affiche sans QR (review D22, constat 4).
    const qrcode = require('qrcode')
    const OPTIONS_QR = { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#1B2340', light: '#0000' } }
    const QR_DE_LOGEMENT_MAX = 2
    const [infos, ...parBien] = await Promise.all([
      qrcode.toString(contenu.url_utiliser, OPTIONS_QR),
      ...contenu.biens.map((b, i) => i < QR_DE_LOGEMENT_MAX && b.site_url
        ? qrcode.toString(b.site_url, OPTIONS_QR).catch(e => {
          // Le bon reste lisible, mais l'echec se voit (review 2 de D22, constat 1).
          console.error('[bon-public] QR du logement', i, sansSecrets(e.message))
          return ''
        })
        : '')
    ])
    contenu.qr_svg = infos
    contenu.biens.forEach((b, i) => { b.qr_svg = parBien[i] })
    return res.status(200).json({ bon: contenu })
  } catch (e) {
    console.error('[bon-public] lecture du bon', sansSecrets(e.message))
    return res.status(500).json({ error: 'indisponible' })
  }
}

module.exports.RESERVATION_PAR_BON_OUVERTE = RESERVATION_PAR_BON_OUVERTE
module.exports._interne = { offrePublique }

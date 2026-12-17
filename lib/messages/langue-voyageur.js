// ─── La langue du voyageur, pour les messages qui lui partent ──────────────────
//
// Chantier « Messages — traduire dans la langue de chacun », étape 2 (spec
// docs/specs/spec-messages-traduction.md §5 et §5.1). Décisions de Thierry :
// - les messages programmés partent dans la langue du voyageur, QUELLE QU'ELLE
//   SOIT (10 décembre 2026, Q1) ; inconnue : en français, comme avant ;
// - en mode Test, la proposition est écrite dans sa langue aussi (14 décembre).
//
// ⚠ CE N'EST PAS LA REGLE DE LA FACTURE (lib/factures-voyageur.js), qui se
// replie sur l'ANGLAIS hors fr/en/es. Ici, ce qui n'est pas lisible reste en
// FRANCAIS : le message de l'hote, tel qu'il l'a ecrit.
//
// ⚠ UN MESSAGE N'EST JAMAIS BLOQUE POUR UNE TRADUCTION. Toute panne — lecture
// de la langue, IA, garde — rend le texte francais, deja substitue et verifie.

const { elementsProteges } = require('./traduction')

// Le modele d'HoteSmart (lib/ia/modele.js). Il raisonne avant de repondre :
// texte lu par TYPE de bloc (`sortieValable`), plafond avec la marge du
// raisonnement, et effort BAS — la limite de 8 s ci-dessous ne laisse pas de
// place a une longue reflexion, et traduire un message n'en demande pas.
const { MODELE, maxTokens, effortBas, texteDe } = require('../ia/modele')
// ⚠ UNE LIMITE DE DUREE, SANS RELANCE (review 1, constat 3). Le client par
// defaut attend 10 minutes et relance deux fois : une IA lente tuait le cycle
// du cron pendant la traduction — le code d'acces ne partait pas, a chaque
// tick, tant que la lenteur durait. Au-dela, c'est le francais qui part.
// ⚠ `maxRetries: 0` EST UN CHOIX, PAS UN OUBLI (review 2, constat 3) : il coupe
// aussi la relance sur une surcharge passagere (529) ou une coupure reseau.
// La confirmation de reservation, a usage unique, partira alors en francais
// pour de bon — mais elle PART. Une relance doublerait le pire cas (16 s) sur
// un message d'arrivee qui passe en dernier dans le cycle du bien.
const OPTIONS_APPEL = { timeout: 8000, maxRetries: 0 }

// Les langues vues sur les reservations (spec §3), nommees pour le modele. Une
// autre langue passe par son code : le modele le comprend, le nom aide.
const NOMS = {
  en: 'anglais', es: 'espagnol', de: 'allemand', it: 'italien',
  pt: 'portugais', nl: 'néerlandais', ro: 'roumain', pl: 'polonais',
  ca: 'catalan', eu: 'basque', ja: 'japonais', zh: 'chinois'
}
const nomDeLangue = (code) => NOMS[code] ? `${NOMS[code]} (code ${code})` : `la langue de code ISO 639-1 « ${code} »`

/** Un code de langue (« fr », « fr-FR », « pt_BR ») ramene a deux lettres ; sinon null. */
function codeDeLangue (v) {
  const brute = String(v == null ? '' : v).trim().toLowerCase()
  return /^[a-z]{2}($|[-_])/.test(brute) ? brute.slice(0, 2) : null
}

/**
 * La langue du voyageur, lue sur la reservation : le payload brut d'abord
 * (`customer.language`, puis `customer.locale`), puis le snapshot, puis le
 * `lang` de Beds24 (sur le brut, ou sur la reservation vue en direct). Le
 * premier code lisible gagne. Rend null quand aucun ne l'est. Pure.
 */
function langueDuVoyageur ({ booking = null, raw = null } = {}) {
  const b = booking || {}
  const r = raw || {}
  const attributs = r.attributes || r
  const client = attributs.customer || r.customer || {}
  return codeDeLangue(client.language) || codeDeLangue(client.locale) ||
    codeDeLangue(b.language) || codeDeLangue(r.lang) || codeDeLangue(b.lang) || null
}

/** La langue dans laquelle ECRIRE : null pour le francais ou l'inconnu (rien ne change). */
const langueAEcrire = (code) => (code && code !== 'fr' ? code : null)

/**
 * La langue a ecrire pour un message qui va partir. Ne lit le payload brut que
 * si la reservation ne porte pas deja sa langue — une ligne, et seulement pour
 * un message sur le point d'etre prepare (spec §5.1). Une panne de lecture rend
 * null : le message part en francais, il n'est jamais bloque.
 */
async function langueDuMessage ({ userId, booking, db }) {
  const direct = langueDuVoyageur({ booking })
  if (direct) return langueAEcrire(direct)
  if (!userId || !booking || booking.id == null) return null
  try {
    const base = db || require('../cron-shared').supabase
    const { data, error } = await base
      .from('bookings_snapshot')
      .select('raw')
      .eq('user_id', userId)
      .eq('booking_id', String(booking.id))
      .limit(1)
    if (error) throw new Error(error.message)
    return langueAEcrire(langueDuVoyageur({ booking, raw: (data && data[0] && data[0].raw) || null }))
  } catch (e) {
    console.error(`[langue-voyageur] langue illisible pour ${booking.id} : ${e.message} — message en francais`)
    return null
  }
}

// Le meme multi-ensemble, ni plus ni moins.
function memes (a, b) {
  if (a.length !== b.length) return false
  const compte = new Map()
  for (const x of a) compte.set(x, (compte.get(x) || 0) + 1)
  for (const x of b) { const n = compte.get(x); if (!n) return false; compte.set(x, n - 1) }
  return true
}

/**
 * La reponse du modele est-elle un message a envoyer a la place de `source` ?
 * Non si elle est vide, coupee par la limite de jetons, ou si les elements
 * proteges ne sont pas EXACTEMENT ceux de la source : memes liens, memes
 * adresses e-mail, memes nombres — ni plus ni moins (review 1, constat 2 :
 * « su codigo es 123456 o 654321 » passait la garde de l'etape 1, qui admet
 * un chiffre en plus). Et chaque valeur de `fixes` (le code, le wifi,
 * l'adresse, le nom du logement : `remplacerBalises`) doit s'y retrouver mot
 * pour mot. Pure.
 */
// ⚠ LA TYPOGRAPHIE NE COMPTE QUE POUR CE QUI SE LIT (review 2, constat 2).
// Le nom du logement et l'adresse peuvent ressortir avec une apostrophe
// courbe, une espace insecable ou un tiret long sans rien changer pour le
// voyageur : sans cette tolerance, TOUS les messages d'un bien dont l'adresse
// porte une apostrophe partaient en francais. Un mot de passe wifi, un code ou
// un telephone, eux, se comparent au caractere pres : « l'été » et « l’été »
// ne sont pas le meme mot de passe.
const TYPOGRAPHIQUES = new Set(['logement', 'adresse'])
const lisse = (t) => String(t).normalize('NFC').replace(/[’‘ʼ`´]/g, "'").replace(/[–—‐‑]/g, '-').replace(/\s+/gu, ' ').trim()
const contient = (texte, f) => (TYPOGRAPHIQUES.has(f.cle) ? lisse(texte).includes(lisse(f.valeur)) : texte.includes(f.valeur))

function sortieValable (source, reponse, { fixes = [] } = {}) {
  // Par TYPE de bloc : le premier peut etre le raisonnement, vide.
  const texte = texteDe(reponse)
  if (typeof texte !== 'string' || !texte.trim()) return { ok: false, motif: 'vide' }
  // ⚠ SEULE UNE FIN NORMALE FAIT FOI (review du lot Haiku 5.5, constat 1).
  // Haiku 5.5 peut s'arreter en `refusal` APRES un debut de texte : « Hola Ana,
  // gracias por tu » passait toutes les gardes d'une source sans chiffre ni
  // lien, et partait au voyageur coupe en plein milieu. Toute autre fin que
  // `end_turn` / `stop_sequence` renvoie au francais.
  const fin = reponse && reponse.stop_reason
  if (fin === 'max_tokens') return { ok: false, motif: 'coupee' }
  if (fin && fin !== 'end_turn' && fin !== 'stop_sequence') return { ok: false, motif: 'refus' }
  const s = elementsProteges(source)
  const t = elementsProteges(texte)
  if (!memes(s.liens, t.liens) || !memes(s.adresses, t.adresses) || !memes(s.chiffres, t.chiffres)) {
    return { ok: false, motif: 'elements_proteges' }
  }
  if ((fixes || []).some(f => f && f.valeur && !contient(texte, f))) return { ok: false, motif: 'valeur_fixe' }
  return { ok: true, texte: texte.trim() }
}

/**
 * Traduit un message pret a partir (le message d'arrivee avec code, qui ne
 * passe pas par l'IA). Rend la traduction, ou le texte d'origine a la moindre
 * panne. `langue` null : aucun appel. Les gardes propres au message (variable
 * restante, marqueur du code) restent celles de l'appelant.
 */
async function traduireAvantEnvoi (texte, langue, { userId = null, propertyId = null, bookingId = null, fonction = 'message_auto_traduction', fixes = [] } = {}, deps = {}) {
  if (!langue || !texte || !String(texte).trim()) return texte
  try {
    const anthropic = deps.anthropic || require('../cron-shared').anthropic
    const avecContexteIA = deps.avecContexteIA || require('../ia/journal').avecContexteIA
    // ⚠ `fonction:` ECRIT EN ENTIER : tests/ia-journal-garde.test.js compte les
    // etiquettes par appel, et la forme raccourcie lui echappe.
    const reponse = await avecContexteIA({ fonction: fonction, userId, propertyId, bookingId }, () => anthropic.messages.create({
      model: MODELE,
      max_tokens: maxTokens(MODELE, 1500),
      ...effortBas(MODELE),
      messages: [{ role: 'user', content: consigneDeTraduction(texte, langue, fixes) }]
    }, OPTIONS_APPEL))
    const v = sortieValable(texte, reponse, { fixes })
    if (v.ok) return v.texte
    console.error(`[langue-voyageur] traduction ${langue} refusee (${v.motif}) pour ${bookingId} — message en francais`)
    return texte
  } catch (e) {
    console.error(`[langue-voyageur] traduction ${langue} indisponible pour ${bookingId} : ${e.message} — message en francais`)
    return texte
  }
}

// Ce qui ne bouge jamais, dans les deux consignes : chiffres, heures, codes,
// adresses, liens, le texte entre crochets (le marqueur du code) — et, nommees
// une a une, les valeurs posees par la substitution (le code, le wifi,
// l'adresse, le nom du logement). Les nommer aide le modele ; c'est la garde
// `sortieValable` qui decide.
const INTACTS = 'Garde STRICTEMENT à l\'identique les chiffres, les heures, les codes, les adresses e-mail, les liens, le nom du logement, l\'adresse postale, le nom et le mot de passe du wifi, et tout texte entre crochets.'
const AVEC_FIXES = (fixes) => (fixes && fixes.length
  ? ` Ces valeurs doivent apparaître telles quelles, caractère pour caractère : ${fixes.map(f => `« ${f.valeur} »`).join(', ')}.`
  : '')

const consigneDeTraduction = (texte, langue, fixes = []) =>
  `Traduis ce message d'un hôte de location courte durée à son voyageur en ${nomDeLangue(langue)}. ` +
  `Garde le sens exact, sans rien ajouter ni retirer. ${INTACTS}${AVEC_FIXES(fixes)} ` +
  `Réponds UNIQUEMENT avec le message traduit, sans commentaire.\n\nMessage : "${texte}"`

const consigneDAmelioration = (texte, langue, fixes = []) =>
  `Tu es un assistant de conciergerie LCD. Améliore légèrement ce message sans changer son contenu ni ajouter d'informations, ` +
  `et écris-le en ${nomDeLangue(langue)}. Rends-le naturel et chaleureux. ${INTACTS}${AVEC_FIXES(fixes)} ` +
  `Réponds UNIQUEMENT avec le message final, sans commentaire.\n\nMessage : "${texte}"`

module.exports = {
  MODELE, OPTIONS_APPEL, codeDeLangue, langueDuVoyageur, langueAEcrire, langueDuMessage,
  sortieValable, traduireAvantEnvoi, consigneDeTraduction, consigneDAmelioration, nomDeLangue
}

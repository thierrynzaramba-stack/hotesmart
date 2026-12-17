// lib/messages/traduction.js — LE WRITER UNIQUE de `messages_traductions`.
// Spec : docs/specs/spec-messages-traduction.md §4.
//
// Un message ecrit dans une autre langue que celle de l'hote s'affiche traduit
// dans sa langue d'affichage (fr, en, es), avec « Voir l'original » (decisions
// de Thierry du 10 decembre 2026). La traduction est faite ici, par le cron,
// et l'ecran la LIT : aucun ecran n'appelle l'IA.
//
// Calque sur lib/avis/traduction.js, avec deux differences voulues :
//
// ⚠ UN APPEL TRADUIT PLUSIEURS MESSAGES D'UN MEME FIL (jusqu'a 10, ou
// 2 000 caracteres) : un message fait 264 caracteres en moyenne (mesure de
// production du 10 decembre 2026), et un appel par message paierait dix fois
// la consigne. Le resultat reste PAR MESSAGE : une traduction refusee ne fait
// pas tomber celle de son voisin.
//
// ⚠ UN MESSAGE PORTE DES CHIFFRES QUI COMPTENT — un code, une heure, un
// telephone, une adresse e-mail, un lien. Chaque suite de chiffres, chaque
// adresse et chaque lien du texte source doit se retrouver A L'IDENTIQUE dans
// chaque traduction, sinon cette traduction est refusee (`chiffres_alteres`)
// et le message garde son original. Un hote qui lit « arrivee a 6 pm » la ou
// le voyageur a ecrit « 18h » ne lit pas une traduction, il lit une erreur.
//
// ⚠ RIEN N'EST ECRIT SANS ETRE VALIDE, comme pour les avis : JSON casse,
// message invente, langue inventee, traduction vide ou demesuree.
//
// ⚠ L'EMPREINTE DIT SI UNE TRADUCTION EST ENCORE VRAIE : le md5 du `body`.
// Meme regle que la fonction SQL `message_empreinte`
// (migrations/2026-12-10-messages-traductions.sql) ; un test compare.

const crypto = require('node:crypto')
const { avecContexteIA } = require('../ia/journal')

const LANGUES = ['fr', 'en', 'es']
// Le modele d'HoteSmart (lib/ia/modele.js). Il raisonne avant de repondre :
// texte lu par TYPE de bloc, plafond avec la marge du raisonnement, effort bas
// — traduire n'est pas analyser, et l'appel doit tenir dans ses 20 s de cron.
const { MODELE, maxTokens, effortBas, texteDe } = require('../ia/modele')
// Un appel : 10 messages au plus, 2 000 caracteres au plus — la sortie en
// porte environ trois fois plus (deux traductions et le JSON), et l'appel doit
// tenir dans ses 20 s de cron (review 1, constat 6). Un message seul plus long
// fait un lot a lui ; au-dela de 3 000 caracteres, il n'entre pas dans la file
// du cron (p_longueur_max).
const MESSAGES_PAR_APPEL = 10
const CARACTERES_PAR_APPEL = 2000
const MAX_TOKENS = 16000
const LANGUE_RE = /^[a-z]{2}$/
// Moins de trois lettres (« ok », « Sí », un emoji, « 18h ») : rien a traduire.
const LETTRES_MIN = 3

/** L'empreinte d'un message — meme regle que `message_empreinte`. */
function empreinte (body) {
  return crypto.createHash('md5').update(body == null ? '' : String(body), 'utf8').digest('hex')
}

/** Vrai quand le texte n'a rien qu'une traduction changerait. */
function rienATraduire (body) {
  const lettres = String(body == null ? '' : body).match(/\p{L}/gu)
  return !lettres || lettres.length < LETTRES_MIN
}

// ─── Les elements proteges ──────────────────────────────────────────────────
// Les liens d'abord (ils portent des chiffres et des @), puis les adresses,
// puis les suites de chiffres du texte qui reste.
const LIEN_RE = /\bhttps?:\/\/[^\s<>"'`]+/giu
const ADRESSE_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const CHIFFRES_RE = /\p{Nd}+/gu
// La ponctuation collee a la fin d'un lien ou d'une adresse n'en fait pas
// partie — guillemets francais et anglais, apostrophe, points de suspension
// compris (review 2, constat 2 : `« https://x.fr/livret »` traduit
// `«https://x.fr/livret»` etait refuse).
const sansPonctuationFinale = (s) => s.replace(/[.,;:!?)\]}»”’›…"']+$/u, '')

/**
 * Ce qu'une traduction doit recopier a l'identique : les liens, les adresses
 * e-mail, et les suites de chiffres (en multi-ensemble : « 2 au 6 » exige un
 * 2 ET un 6). Pure.
 */
function elementsProteges (texte) {
  let reste = String(texte == null ? '' : texte)
  const liens = (reste.match(LIEN_RE) || []).map(sansPonctuationFinale)
  reste = reste.replace(LIEN_RE, ' ')
  const adresses = (reste.match(ADRESSE_RE) || []).map(sansPonctuationFinale)
  reste = reste.replace(ADRESSE_RE, ' ')
  const chiffres = reste.match(CHIFFRES_RE) || []
  return { liens, adresses, chiffres }
}

// Vrai quand chaque element de `voulus` se trouve dans `presents`, compte
// compris (multi-ensemble), A L'EGALITE EXACTE.
function contenus (voulus, presents) {
  const dispo = new Map()
  for (const x of presents) dispo.set(x, (dispo.get(x) || 0) + 1)
  for (const x of voulus) {
    const n = dispo.get(x) || 0
    if (!n) return false
    dispo.set(x, n - 1)
  }
  return true
}

/**
 * Vrai quand `traduction` recopie tout ce que `source` protege. Pure.
 *
 * ⚠ PAR EXTRACTION DES DEUX COTES, JAMAIS PAR « CONTIENT » (review 1,
 * constat 3) : `https://bit.ly/abcd` CONTIENT `https://bit.ly/abc`, et
 * `jhote@exemple.fr` contient `hote@exemple.fr`.
 *
 * ⚠ LIENS ET ADRESSES : LES MEMES, NI PLUS NI MOINS (review 2, constat 4).
 * Une traduction qui AJOUTE un lien ou une adresse (« …and
 * https://evil.example/login ») est refusee : le modele n'a rien a inventer
 * la. Les CHIFFRES, eux, doivent tous se retrouver, mais une traduction peut
 * en ecrire un de plus (« dos adultos » → « 2 adults »). Limite connue :
 * l'ORDRE des chiffres n'est pas verifie (« du 2 au 6 » → « from 6 to 2 »).
 */
function protegesIntacts (source, traduction) {
  const s = elementsProteges(source)
  const t = elementsProteges(traduction)
  const memes = (a, b) => a.length === b.length && contenus(a, b)
  return memes(s.liens, t.liens) && memes(s.adresses, t.adresses) && contenus(s.chiffres, t.chiffres)
}

// ─── L'appel ────────────────────────────────────────────────────────────────

/**
 * Decoupe les messages d'UN fil (deja tries) en lots d'appel : 10 messages ou
 * 2 000 caracteres au plus. Un message qui depasse seul la borne fait un lot a
 * lui. Pure.
 */
function lotsDuFil (lignes) {
  const lots = []
  let lot = [], taille = 0
  for (const l of lignes) {
    const n = String(l.body || '').length
    if (lot.length && (lot.length >= MESSAGES_PAR_APPEL || taille + n > CARACTERES_PAR_APPEL)) {
      lots.push(lot); lot = []; taille = 0
    }
    lot.push(l); taille += n
  }
  if (lot.length) lots.push(lot)
  return lots
}

// Les cles envoyees au modele sont courtes (m1, m2…) : un UUID recopie par le
// modele peut l'etre de travers, et il coute des tokens pour rien.
const cleDe = (i) => `m${i + 1}`

// ⚠ × 1,3 : le tokenizer de Haiku 5.5 compte environ 30 % de tokens de plus
// pour le meme texte (guide de migration Anthropic) ; le 1,2 token par
// caractere venait de Haiku 4.5.
const maxTokensPour = (lot) => Math.min(MAX_TOKENS,
  400 + Math.ceil(lot.reduce((n, l) => n + String(l.body || '').length, 0) * 3 * 1.2 * 1.3))

function construirePrompt (lot) {
  const entree = {}
  lot.forEach((l, i) => { entree[cleDe(i)] = String(l.body) })
  return `Tu traduis des messages echanges entre un hote de location courte duree et son voyageur.

Pour CHAQUE message recu :
- detecte sa langue (code ISO 639-1 en minuscules : "fr", "en", "de", "it"...) ;
- traduis-le en francais ("fr"), anglais ("en") et espagnol ("es"), SAUF dans
  sa propre langue.

Regles :
- Traduction fidele, ton conserve, rien ajoute, rien retire, aucune note.
- Les noms propres et les prenoms restent tels quels.
- Les nombres, heures, dates, codes, numeros de telephone, adresses e-mail et
  liens sont recopies A L'IDENTIQUE, sans conversion (« 18h » reste « 18h »).
- Ne traduis que les messages recus. N'invente aucun message.

Reponds en JSON strict, sans texte autour, de la forme :
{"m1":{"source":"es","fr":"...","en":"..."},"m2":{"source":"fr","en":"...","es":"..."}}

Messages : ${JSON.stringify(entree)}`
}

/**
 * Valide la reponse du modele contre le lot demande. Rend
 * `{ ok: false, motif }` quand la reponse entiere est inutilisable (JSON
 * illisible, message invente), sinon `{ ok: true, resultats }` ou chaque
 * message a SON verdict : `{ ok: true, textes }` ou `{ ok: false, motif }`.
 */
function lireReponse (brut, lot) {
  let json
  try {
    json = JSON.parse(String(brut || '').replace(/```json|```/g, '').trim())
  } catch { return { ok: false, motif: 'json_illisible' } }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { ok: false, motif: 'json_illisible' }

  const cles = lot.map((_, i) => cleDe(i))
  for (const k of Object.keys(json)) if (!cles.includes(k)) return { ok: false, motif: 'message_invente' }

  const resultats = lot.map((l, i) => {
    const r = json[cleDe(i)]
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, motif: 'message_manquant' }
    const source = String(r.source || '').trim().toLowerCase()
    if (!LANGUE_RE.test(source)) return { ok: false, motif: 'langue_illisible' }
    for (const k of Object.keys(r)) {
      if (k !== 'source' && !LANGUES.includes(k)) return { ok: false, motif: 'langue_inventee' }
    }
    const original = String(l.body)
    const plafond = original.length * 4 + 400
    const textes = { source }
    for (const langue of LANGUES) {
      if (langue === source) continue
      const v = typeof r[langue] === 'string' ? r[langue].trim() : ''
      if (!v) return { ok: false, motif: 'traduction_vide' }
      if (v.length > plafond) return { ok: false, motif: 'traduction_trop_longue' }
      if (!protegesIntacts(original, v)) return { ok: false, motif: 'chiffres_alteres' }
      textes[langue] = v
    }
    return { ok: true, textes }
  })
  return { ok: true, resultats }
}

/**
 * Traduit UN lot (messages d'un meme fil) en UN appel. Ne leve pas : une
 * erreur d'API est un echec de tout le lot. Rend
 * `{ ok: true, resultats, appels: 1 }` ou `{ ok: false, motif, appels: 1 }`.
 *
 * @param deps { anthropic, timeoutMs } — `anthropic` injectable, par defaut le
 *             client PARTAGE (lib/cron-shared.js), seul porteur du journal des
 *             appels ; `timeoutMs` : la duree maximale de l'appel (cron).
 */
async function traduireLot (lot, deps = {}) {
  const client = deps.anthropic || require('../cron-shared').anthropic
  // ⚠ DUREE BORNEE ET AUCUNE RELANCE dans le cron (meme regle que les avis) :
  // un appel coupe par la plateforme serait paye et jamais compte.
  const options = Number.isFinite(deps.timeoutMs) ? [{ timeout: Math.max(1, Math.floor(deps.timeoutMs)), maxRetries: 0 }] : []
  const premier = lot[0] || {}
  try {
    const reponse = await avecContexteIA({ fonction: 'messages_traduction', userId: premier.user_id, propertyId: premier.property_id, bookingId: premier.booking_id },
      () => client.messages.create({
        model: MODELE,
        max_tokens: maxTokens(MODELE, maxTokensPour(lot)),
        ...effortBas(MODELE),
        messages: [{ role: 'user', content: construirePrompt(lot) }]
      }, ...options))
    if (reponse && reponse.stop_reason === 'max_tokens') return { ok: false, motif: 'reponse_tronquee', appels: 1 }
    return { ...lireReponse(texteDe(reponse), lot), appels: 1 }
  } catch (err) {
    return { ok: false, motif: 'appel_en_echec', detail: String(err && err.message || err).slice(0, 200), appels: 1 }
  }
}

// ─── Les ecritures ──────────────────────────────────────────────────────────
// ⚠ DEUX UPSERTS, JAMAIS UN SEUL MELANGE : une ecriture groupee de PostgREST
// porte les MEMES colonnes pour toutes les lignes. Une tentative melee a des
// reussites recevrait `empreinte = null, textes = null` — et effacerait la
// derniere traduction reussie, que la regle garde intacte en cas d'echec.

const echecsApres = (l) => (Number.isInteger(l.echecs) && l.echecs > 0 ? l.echecs : 0) + 1
const tentative = (l, quand) => ({ message_id: l.id, user_id: l.user_id, echec_le: quand,
  echec_empreinte: l.empreinte, echecs: echecsApres(l) })
const reussite = (l, textes, quand) => ({ message_id: l.id, user_id: l.user_id, empreinte: l.empreinte,
  textes, traduit_le: quand, echec_le: null, echec_empreinte: null, echecs: 0 })

async function upsert (sb, lignes) {
  if (!lignes.length) return null
  const { error } = await sb.from('messages_traductions').upsert(lignes, { onConflict: 'message_id' })
  return error || null
}

/**
 * ⚠ LES TENTATIVES SONT NOTEES AVANT L'APPEL : un passage coupe pendant
 * l'appel laisse chaque message du lot marque « essaye », donc ecarte une heure —
 * sinon il repasserait en tete au passage suivant, hors de tout plafond. Une
 * reussite efface la tentative ; un echec la reecrit a l'identique.
 */
async function noterTentatives (sb, lot, { maintenant = Date.now() } = {}) {
  const quand = new Date(maintenant).toISOString()
  return upsert(sb, lot.map(l => tentative(l, quand)))
}

/** Les messages sans rien a traduire : une reussite VIDE, sans appel. */
async function ecrireVides (sb, lignes, { maintenant = Date.now() } = {}) {
  const quand = new Date(maintenant).toISOString()
  return upsert(sb, lignes.map(l => reussite(l, {}, quand)))
}

/**
 * Ecrit le verdict d'un lot. Une reussite pose la traduction ET efface
 * l'echec ; un echec ne touche PAS la derniere traduction reussie. Rend
 * `{ traduits, echecs, erreur }`.
 */
async function ecrireResultats (sb, lot, sortie, { maintenant = Date.now() } = {}) {
  const quand = new Date(maintenant).toISOString()
  const ok = [], ko = []
  lot.forEach((l, i) => {
    const r = sortie && sortie.ok ? sortie.resultats[i] : null
    if (r && r.ok) ok.push(reussite(l, r.textes, quand))
    else ko.push(tentative(l, quand))
  })
  const e1 = await upsert(sb, ok)
  const e2 = await upsert(sb, ko)
  return { traduits: ok.length, echecs: ko.length, erreur: e1 || e2 || null }
}

// PostgREST : PGRST200 (relation absente du cache de schema, pour la lecture
// embarquee), PGRST202 (fonction), PGRST205 (table) ; Postgres : 42883
// (fonction), 42P01 (relation). Les CODES font foi.
const CODES_MIGRATION_ABSENTE = new Set(['PGRST200', 'PGRST202', 'PGRST205', '42P01', '42883'])
const TEXTE_MIGRATION_ABSENTE_RE = /\b(relation|function) "?[\w.]*(messages_traductions|messages_a_traduire|message_empreinte)\w*"?(\([^)]*\))? does not exist|could not find (the (function|table) '?[\w.]*|a relationship between '?messages'? and '?)(messages_traductions|messages_a_traduire)/i
// ⚠ LE NOM EST EXIGE POUR TOUS LES CODES (review 2, constat 5) : 42883 dit
// aussi « operator does not exist », 42P01 vaut pour n'importe quelle table.
// Une erreur sans rapport classee « absente » couperait les traductions dix
// minutes sur l'instance (api/messages.js retient l'absence).
const NOMS_DU_LOT_RE = /messages_traductions|messages_a_traduire|message_empreinte/
function migrationAbsente (error) {
  if (!error) return false
  const texte = String(error.message || '') + ' ' + String(error.details || '') + ' ' + String(error.hint || '')
  if (error.code) return CODES_MIGRATION_ABSENTE.has(String(error.code)) && NOMS_DU_LOT_RE.test(texte)
  return TEXTE_MIGRATION_ABSENTE_RE.test(texte)
}

// ─── La lecture par l'ecran ─────────────────────────────────────────────────

/**
 * La traduction a servir pour UN message dans la langue `langue`, ou `null`
 * quand il n'y a rien de plus a montrer que l'original : pas de traduction,
 * traduction perimee, message deja dans cette langue, langue inconnue.
 *
 * ⚠ LA TRADUCTION PERIMEE N'EST JAMAIS SERVIE : un message modifie depuis la
 * traduction montrerait une version qui ne dit plus la meme chose.
 *
 * @param message     la ligne de `messages` (au moins `body`)
 * @param traduction  la ligne embarquee `{ empreinte, textes }` (ou un tableau
 *                    d'une ligne, selon la forme rendue par PostgREST)
 */
function traductionPour (message, traduction, langue) {
  const t = Array.isArray(traduction) ? traduction[0] : traduction
  if (!t || !t.textes || !t.empreinte) return null
  if (!LANGUES.includes(langue)) return null
  if (t.empreinte !== empreinte(message && message.body)) return null
  const source = String(t.textes.source || '')
  if (!LANGUE_RE.test(source) || source === langue) return null
  const texte = typeof t.textes[langue] === 'string' ? t.textes[langue] : ''
  return texte.trim() ? { source, texte } : null
}

/**
 * Vrai quand la traduction de ce message est A JOUR, qu'elle ait ou non
 * quelque chose a montrer (deja dans la langue de lecture, ou « rien a
 * traduire »). La page cesse alors de la demander (review 1, constat 1) : sans
 * ce signal, un message francais lu en francais etait redemande a chaque
 * relecture pendant 15 minutes.
 */
function traductionReglee (message, traduction) {
  const t = Array.isArray(traduction) ? traduction[0] : traduction
  return !!(t && t.textes && t.empreinte && t.empreinte === empreinte(message && message.body))
}

/** La langue de lecture demandee par l'ecran ; inconnue = francais. */
const langueDeLecture = (v) => (LANGUES.includes(String(v || '').toLowerCase()) ? String(v).toLowerCase() : 'fr')

/**
 * L'ordre de la file, mesure sur la base (migration 2026-12-12, decision de
 * Thierry du 11 decembre 2026) : les messages des VOYAGEURS d'abord.
 *
 * Recoit, dans l'ordre ou la file les rend, `{ direction, created_at }` pour
 * chaque message — ou `null` pour un message introuvable a la relecture
 * (supprime entre les deux lectures), compte a part et hors mesure (review,
 * constat 3). Une direction inconnue compte avec l'hote, comme le tri SQL.
 *
 * Rend les comptes, `rupture` (position, base 0, du premier voyageur place
 * APRES un message de l'hote ; -1 : aucun) et `prouve`.
 *
 * ⚠ `prouve` EST CE QUI DEPARTAGE LES DEUX FONCTIONS (review, constat 2) : un
 * voyageur place AVANT un message de l'hote PLUS RECENT que lui. L'ancien tri,
 * par date seule, ne peut jamais rendre ce cas. Sans lui, une file ou tous les
 * voyageurs sont plus recents que l'hote a le meme ordre sous les deux
 * fonctions, et « pas de rupture » ne prouve rien.
 */
function ordreDeLaFile (entrees) {
  let entrants = 0, autres = 0, absents = 0, rupture = -1, prouve = false
  let plusAncienVoyageur = Infinity
  ;(entrees || []).forEach((e, i) => {
    if (!e) { absents++; return }
    const t = Date.parse(e.created_at)
    if (e.direction === 'inbound') {
      if (autres && rupture < 0) rupture = i
      entrants++
      if (Number.isFinite(t) && t < plusAncienVoyageur) plusAncienVoyageur = t
    } else {
      autres++
      if (Number.isFinite(t) && t > plusAncienVoyageur) prouve = true
    }
  })
  return { entrants, autres, absents, rupture, prouve }
}

module.exports = {
  LANGUES, MODELE, MESSAGES_PAR_APPEL, CARACTERES_PAR_APPEL, MAX_TOKENS, LETTRES_MIN,
  empreinte, rienATraduire, elementsProteges, protegesIntacts,
  lotsDuFil, construirePrompt, lireReponse, maxTokensPour, traduireLot,
  noterTentatives, ecrireVides, ecrireResultats,
  migrationAbsente, traductionPour, traductionReglee, langueDeLecture,
  ordreDeLaFile
}

// ═══════════════════════════════════════════════════════════════════════════
// lib/charges/lecture.js — LA LECTURE D'UNE FACTURE PAR L'IA
// Spec : docs/specs/spec-compte-de-charges.md §2, §6 (« La lecture »)
//
// Une demande à Haiku par document (image ou PDF), réponse JSON imposée,
// normalisée par `lib/charges/regles.js`. Trois issues, et elles ne se
// confondent jamais :
//   · { ok: true, lu, brut }   la lecture a eu lieu et a rendu quelque chose ;
//   · { echec: true, motif }   la lecture a eu lieu et n'a RIEN rendu
//                              d'exploitable — elle COMPTE pour `tentatives` ;
//   · { panne: true, motif }   le fournisseur d'IA n'a pas répondu (réseau,
//                              surcharge, crédit épuisé, clé) — elle NE COMPTE
//                              PAS : un quart d'heure de panne ne doit pas
//                              rendre toutes les factures « illisibles » (§7).
//
// ⚠ UN SEUL CLIENT ANTHROPIC DANS LE DÉPÔT, celui de `lib/cron-shared.js`, et
// l'appel est étiqueté par `avecContexteIA` (tests/ia-journal-garde.test.js).
// Le client est chargé à la demande : ce module se teste sans lui.
// ═══════════════════════════════════════════════════════════════════════════

const { avecContexteIA } = require('../ia/journal')
const { CATEGORIES, TYPES, normaliserLecture } = require('./regles')

// Le modele d'HoteSmart (lib/ia/modele.js), avec l'effort PAR DEFAUT : c'est
// lui qui a ete mesure au Labo IA sur les vraies factures (19 montants justes
// sur 20 photos manuscrites, 21 novembre 2026). Il raisonne avant de repondre :
// le plafond garde la marge du raisonnement — sinon la lecture s'arreterait
// apres la reflexion, avant le JSON. Le texte se lit deja par type de bloc.
const { MODELE, maxTokens } = require('../ia/modele')
const MAX_TOKENS = maxTokens(MODELE, 900)
// ⚠ UNE LECTURE A UN DÉLAI, ET AUCUNE NOUVELLE TENTATIVE DU SDK : par défaut
// il attend dix minutes et retente deux fois, bien au-delà du mur de 60 s de
// Vercel — la fonction serait tuée sans que la panne soit dite. Le délai
// dépassé est une PANNE (pas de statut), donc la charge reste `a_lire`.
const DELAI_IA_MS = 20000

const CONSIGNE = `Tu lis UNE facture reçue par un loueur de meublés de tourisme.
Réponds UNIQUEMENT par un objet JSON, sans texte autour, avec ces clés :
{
  "fournisseur_nom": texte ou null,
  "fournisseur_siret": texte ou null,
  "numero_facture": texte ou null,
  "date_facture": "AAAA-MM-JJ" ou null,
  "date_echeance": "AAAA-MM-JJ" ou null,
  "montant_ht": nombre en euros ou null,
  "montant_tva": nombre en euros ou null,
  "montant_ttc": nombre en euros ou null,
  "destinataire_nom": texte ou null,
  "destinataire_siret": texte ou null,
  "categorie": une clé de la liste ou null,
  "type_document": "facture", "regularisation", "avoir", "echeancier" ou "avis_impot",
  "periode_debut": "AAAA-MM-JJ" ou null,
  "periode_fin": "AAAA-MM-JJ" ou null,
  "solde_ttc": nombre en euros ou null,
  "confiance": { "<clé>": nombre entre 0 et 1, ... }
}
Règles :
- N'INVENTE RIEN. Une valeur absente ou illisible vaut null.
- Une TVA écrite à 0 (par exemple « TVA non applicable, art. 293 B du CGI ») vaut 0, pas null.
- Les montants sont ceux du TOTAL de la facture, pas d'une ligne.
- Le destinataire est le client facturé (le loueur), pas le fournisseur.
- type_document : « regularisation » pour une facture de régularisation d'énergie (consommation relevée moins les mensualités déjà payées) ; « avoir » pour un avoir ou une note de crédit ; « echeancier » pour un échéancier de mensualités ou de prélèvements ; « avis_impot » pour un avis d'impôt ou de taxe (taxe foncière, CFE) ; sinon « facture ».
- La période est celle que le document COUVRE : « période de consommation du … au … », « du … au … », « année 2026 ». Un avis de taxe foncière 2026 couvre du 2026-01-01 au 2026-12-31. Sans période écrite, null aux deux.
- Pour une facture, une régularisation ou un avoir d'ÉNERGIE (électricité, gaz, eau) — pas un échéancier : la période est celle des RELEVÉS de consommation. Elle est souvent écrite dans le DÉTAIL de la facture, pas en première page : cherche-la dans TOUTES les pages (« Consommation … du 14/03/24 au 13/03/25 », « relevé du … au … », « index du … au … »). Une année sur deux chiffres se complète : 14/03/24 donne 2024-03-14. Ne prends PAS la période de l'abonnement, souvent facturé d'avance au-delà des relevés. Si la facture porte plusieurs contrats (électricité et gaz), prends la période des relevés du contrat d'ÉLECTRICITÉ ; s'il n'y en a pas, celle du premier contrat détaillé.
- Pour une régularisation : montant_ht, montant_tva et montant_ttc sont le TOTAL facturé pour la période (abonnement, énergie et taxes compris), AVANT déduction des mensualités déjà payées ; solde_ttc est le montant restant à payer, NÉGATIF s'il est remboursé. Pour tout autre type, solde_ttc vaut null.
- Pour un échéancier : les montants sont le TOTAL de toutes les échéances.
- Pour un avoir, les montants se donnent en VALEUR ABSOLUE (sans signe moins), même s'ils sont imprimés en négatif.
- Pour un avis d'impôt, montant_ttc est le montant à payer ; montant_ht et montant_tva sont null (un impôt n'a pas de TVA).
- Catégories possibles : ${CATEGORIES.map(c => `${c.cle} (${c.libelle})`).join(', ')}.`

// ─── Les issues d'une erreur du SDK ─────────────────────────────────────────
function statutDe (e) {
  const n = Number(e && (e.status ?? e.statusCode ?? (e.response && e.response.status)))
  return Number.isFinite(n) ? n : null
}
const texteDe = e => String((e && (e.message || (e.error && e.error.message))) || '')

/**
 * ⚠ UNE PANNE N'EST PAS UN ÉCHEC DE LECTURE. Est une panne : pas de statut
 * (réseau), 401/403 (clé), 408/409/429, 5xx dont 529 (surcharge), et le
 * crédit épuisé — qui arrive en 400 avec un texte explicite (incident du
 * 8 septembre 2026). Le reste des 4xx dit que CE document ne passe pas.
 * Un délai dépassé (`DELAI_IA_MS`) arrive sans statut : c'est une panne.
 */
function estPanne (e) {
  const s = statutDe(e)
  if (s == null) return true
  // 404 : le MODÈLE ou la route n'existe pas — une configuration, jamais CE
  // document. Compté comme un échec, il rendrait tout « illisible » en trois
  // passages.
  if ([401, 402, 403, 404, 408, 409, 429].includes(s) || s >= 500) return true
  if (/credit balance|billing|insufficient/i.test(texteDe(e))) return true
  return false
}

/** Le premier objet JSON d'un texte, ou `null`. */
function extraireJson (texte) {
  const t = String(texte || '')
  const debut = t.indexOf('{')
  const fin = t.lastIndexOf('}')
  if (debut < 0 || fin <= debut) return null
  try { return JSON.parse(t.slice(debut, fin + 1)) } catch { return null }
}

// Au moins un champ utile : un objet tout `null` est une lecture qui n'a rien
// vu, donc un ÉCHEC — pas une facture vide à faire valider.
const CHAMPS_UTILES = ['fournisseur_nom', 'numero_facture', 'date_facture',
  'montant_ht_cents', 'montant_tva_cents', 'montant_ttc_cents']

/**
 * Lit un document. `octets` : Buffer ; `type` : son type RÉEL (déjà vérifié).
 * `deps.client` : un client Anthropic (les tests passent un double).
 */
async function lireDocument ({ octets, type, compte }, deps = {}) {
  const bloc = TYPES[type] && TYPES[type].bloc
  if (!bloc || !octets || !octets.length) return { echec: true, motif: 'type_non_lisible' }
  const client = deps.client || require('../cron-shared').anthropic
  const source = { type: 'base64', media_type: type, data: Buffer.from(octets).toString('base64') }
  let reponse
  try {
    // ⚠ PAS DE `bookingId` : le journal le lit comme un SÉJOUR, et une charge
    // n'en est pas un.
    reponse = await avecContexteIA({ fonction: 'charges-lecture', userId: compte },
      () => client.messages.create({
        model: MODELE,
        max_tokens: MAX_TOKENS,
        messages: [{
          role: 'user',
          content: [
            { type: bloc, source },
            { type: 'text', text: CONSIGNE }
          ]
        }]
      }, { timeout: DELAI_IA_MS, maxRetries: 0 }))
  } catch (e) {
    if (estPanne(e)) return { panne: true, motif: `ia_${statutDe(e) ?? 'reseau'}` }
    return { echec: true, motif: `ia_refus_${statutDe(e)}` }
  }
  const texte = ((reponse && reponse.content) || []).filter(b => b && b.type === 'text').map(b => b.text).join('')
  const brut = extraireJson(texte)
  if (!brut) return { echec: true, motif: 'reponse_illisible' }
  const lu = normaliserLecture(brut)
  if (!CHAMPS_UTILES.some(k => lu[k] !== null)) return { echec: true, motif: 'rien_lu' }
  return { ok: true, lu, modele: (reponse && reponse.model) || MODELE }
}

module.exports = { lireDocument, estPanne, extraireJson, MODELE, CONSIGNE, DELAI_IA_MS }

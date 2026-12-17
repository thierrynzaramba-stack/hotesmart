// lib/connaissance-suggestions.js — « Suggérer depuis mes conversations » :
// l'Analyse historique entrée dans la Base de connaissance (lot 3 du passage
// des pages en V5, docs/specs/spec-pages-v5-analyse.md).
//
// Ce module ne fait QUE des règles pures : quel texte part au modèle, et quelles
// suggestions on garde de ce qui en revient. Les lectures, la garde, le plafond
// et l'appel vivent dans api/connaissance-suggestions.js.
//
// ⚠ RIEN N'EST ÉCRIT ICI, NI PAR L'ENDPOINT. Une suggestion n'est qu'une
// suggestion : seul le geste « Ajouter » de l'hôte écrit, et il passe par le
// writer UNIQUE de la base (`api/ecran/connaissance.js`), avec ses bornes, son
// sujet unique et sa date de vérification.
//
// ⚠ LES RÈGLES DÉLICATES NE SONT PAS RECOPIÉES : l'anonymisation des noms, la
// détection de ce qui ressemble à un code et la lecture du JSON du modèle sont
// celles de `lib/guestflow/reponse-prete.js` (« information manquante »,
// étape 2), éprouvées par deux reviews. Une seconde copie divergerait.

const P = require('./guestflow/reponse-prete')
const { BALISES } = require('./balises')

const FONCTION_IA = 'kb_suggestions'
// Décision de Thierry du 14 décembre 2026 : 3 analyses par logement sur 24 h.
const PLAFOND = 3
const FENETRE_MS = 24 * 3600 * 1000
// Décision de Thierry : les 12 derniers mois.
const MOIS = 12
// Ce qu'un appel peut porter : au-delà, les plus anciens messages ne sont pas
// lus (on lit du plus récent au plus ancien). Le compte de ce qui a été lu est
// rendu à l'hôte : il sait sur quoi l'analyse repose.
const MAX_MESSAGES = 600
const MAX_CARACTERES = 60000
// Un message de voyageur très long (un roman, un e-mail recopié) est coupé :
// il ne doit pas manger la place des autres conversations.
const MAX_PAR_MESSAGE = 1200
const MAX_SUGGESTIONS = 8
const MAX_SUJETS = 5
// Une valeur d'une info du logement plus courte ne se cherche pas dans le
// texte : « oui », « 2 », « A » y seraient partout.
const MIN_VALEUR_FAIT = 4
// Un nom plus court ne se cherche pas non plus (« Li », « Al ») : trop de faux
// signalements sur des mots ordinaires.
const MIN_NOM = 3

const EXPEDITEUR = { guest: 'Voyageur', host: 'Hôte', ai: 'Hôte' }
// Ce qui remplace, dans les conversations, la valeur d'une info du logement qui
// n'a pas de balise : le modèle ne doit pas la recopier, et une suggestion qui
// la porte est signalée.
const MARQUE_INFO = '[info du logement]'

const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Les remplacements des infos du logement dans le texte qui part au modèle.
 * `faits` : [{ cle, valeur }] — les infos de la base (wifi, téléphone…) et
 * l'adresse de la fiche (`cle: 'adresse'`).
 *
 * ⚠ LA VALEUR NE PART PAS, SA BALISE LA REMPLACE (relecture 1 du lot, constat
 * 5) : les messages de l'agent sont écrits À PARTIR de ces infos, et l'hôte les
 * tape aussi à la main — un mot de passe wifi ou une adresse partait tel quel.
 * Une info qui a sa balise devient `{cle}`, que le modèle réemploie ; les
 * autres deviennent `[info du logement]`.
 * Limite, nommée : la valeur est cherchée TELLE QU'ENREGISTRÉE (un téléphone
 * écrit sans espaces dans un message n'est pas retrouvé). L'adresse est aussi
 * cherchée par sa première partie seule (le numéro et la rue). La casse compte,
 * sauf pour l'adresse : un nom de wifi « Bulle » ne doit pas masquer « la bulle ».
 */
function masquesDesFaits (faits = []) {
  const masques = []
  for (const f of faits || []) {
    const valeur = String(f && f.valeur || '').trim()
    if (valeur.length < MIN_VALEUR_FAIT) continue
    const cle = String(f.cle || '')
    const par = BALISES[cle] ? `{${cle}}` : MARQUE_INFO
    const adresse = cle === 'adresse'
    masques.push({ valeur, par, adresse })
    const rue = adresse ? valeur.split(',')[0].trim() : ''
    if (rue && rue !== valeur && rue.length >= MIN_VALEUR_FAIT) masques.push({ valeur: rue, par, adresse })
  }
  // La plus longue d'abord : une valeur contenue dans une autre ne la coupe pas.
  return masques.sort((a, b) => b.valeur.length - a.valeur.length).map(m => ({
    motif: new RegExp(`(?<![\\p{L}\\p{N}])${echapper(m.valeur)}(?![\\p{L}\\p{N}])`, m.adresse ? 'giu' : 'gu'),
    par: m.par
  }))
}

const masquer = (texte, masques) => masques.reduce((t, m) => t.replace(m.motif, m.par), texte)

/**
 * Les conversations qui partent au modèle, depuis les messages du cœur.
 * `messages` : du PLUS RÉCENT au plus ancien (l'ordre de lecture) —
 * { booking_id, sender, body, sent_at }. `nomsParResa` : booking_id →
 * [prénom, nom] du voyageur de ce séjour. `faits` : voir `masquesDesFaits`.
 *
 * ⚠ LE NOM DU VOYAGEUR NE PART PAS : chaque message est anonymisé avec les
 * noms de SON séjour (un « Bonjour Marie » devient « Bonjour [voyageur] »).
 * Une réponse prête est faite pour tous les voyageurs.
 *
 * ⚠ ET UNE CONVERSATION DONT ON NE CONNAÎT PAS LE VOYAGEUR NE PART PAS DU TOUT
 * (décision de Thierry du 14 décembre 2026, relecture 1, constat 6) : une
 * demande d'avant réservation (`booking_id` vide) ou un séjour sans nom dans le
 * cœur n'ont aucun nom à retirer — leurs messages partiraient tels quels.
 * Elles ne sont ni lues ni comptées.
 *
 * Rend { texte, lus: { messages, conversations } }. On garde les conversations
 * les plus récentes jusqu'à la borne ; dans chacune, l'ordre chronologique.
 */
function conversationsPourLeModele (messages, nomsParResa = new Map(), faits = []) {
  const masques = masquesDesFaits(faits)
  const parResa = new Map()
  let caracteres = 0
  let lus = 0
  for (const m of messages || []) {
    if (lus >= MAX_MESSAGES) break
    const corps = String(m && m.body || '').trim()
    if (!corps) continue
    const qui = EXPEDITEUR[m.sender]
    if (!qui) continue
    const cle = String(m.booking_id == null ? '' : m.booking_id).trim()
    if (!cle) continue
    const noms = nomsParResa.get(cle) || []
    if (!noms.length) continue
    let ligne = masquer(P.anonymiser(corps, noms), masques).replace(/\s+/g, ' ')
    if (ligne.length > MAX_PAR_MESSAGE) ligne = ligne.slice(0, MAX_PAR_MESSAGE) + ' […]'
    const rendu = `${qui} : ${ligne}`
    if (caracteres + rendu.length > MAX_CARACTERES) break
    caracteres += rendu.length
    lus++
    if (!parResa.has(cle)) parResa.set(cle, [])
    parResa.get(cle).push(rendu)
  }
  // Les messages sont arrivés du plus récent au plus ancien : on remet chaque
  // conversation dans l'ordre où elle s'est tenue.
  const blocs = [...parResa.values()].map((lignes, i) => `--- Conversation ${i + 1} ---\n${lignes.reverse().join('\n')}`)
  return { texte: blocs.join('\n\n'), lus: { messages: lus, conversations: parResa.size } }
}

/**
 * Le texte envoyé au modèle.
 * `existantes` : les réponses prêtes MONTRÉES (lisibles par l'IA, assez courtes
 * pour être montrées entières), numérotées : le modèle désigne une réponse à
 * modifier par son NUMÉRO, jamais par un identifiant de la base.
 * `balises` : [{ cle, libelle }] — ce que le modèle met à la place d'une donnée
 * propre à un séjour ou au logement.
 */
function promptSuggestions ({ conversations, existantes = [], bienNom, balises = [] }) {
  const ex = existantes.length
    ? existantes.map((r, i) => `[${i + 1}] Sujet : ${r.sujet}\n    Texte : ${String(r.texte || '')}`).join('\n')
    : '(aucune)'
  const bal = balises.map(b => `{${b.cle}} : ${b.libelle}`).join('\n')
  return `Tu aides l'hôte d'une location de vacances (logement : ${bienNom || 'le logement'}) à compléter sa base de « réponses prêtes » : des réponses GÉNÉRIQUES, valables pour tous les voyageurs, que l'assistant lit pour répondre seul.

VOICI SES CONVERSATIONS AVEC LES VOYAGEURS DES DOUZE DERNIERS MOIS (les noms des voyageurs sont remplacés par [voyageur], les infos du logement par leur balise ou par ${MARQUE_INFO}) :
${conversations}

RÉPONSES PRÊTES DÉJÀ ENREGISTRÉES POUR CE LOGEMENT :
${ex}

BALISES DISPONIBLES (l'assistant les remplace au moment d'écrire au voyageur) :
${bal}

CE QUE TU FAIS :
1. Les sujets que les voyageurs abordent le plus souvent : au plus ${MAX_SUJETS}, avec le nombre de conversations où chacun revient.
2. Au plus ${MAX_SUGGESTIONS} suggestions, en commençant par les sujets les plus fréquents :
   - un sujet qui n'a pas encore de réponse prête : action « creer », avec un « sujet » court (2 à 5 mots, comme « Animaux » ou « Parking ») et un « texte » ;
   - un sujet qui a déjà une réponse prête, mais que les conversations montrent incomplète ou dépassée : action « modifier », avec son numéro dans « ref » et, dans « texte », son texte COMPLET mis à jour — garde ce qui y reste vrai ;
   - « frequence » : le nombre de conversations où le sujet revient.
3. Ne propose rien pour un sujet dont la réponse ne vaut que pour un séjour (une date, une heure d'arrivée convenue, un cas particulier).

RÈGLES DU TEXTE :
- Le texte s'appuie UNIQUEMENT sur ce que l'hôte a répondu dans les conversations, ou sur la réponse prête que tu modifies. N'invente aucune information.
- Générique : aucun prénom, aucun nom, aucune date, aucun nombre de personnes, rien de propre à un voyageur ou à un séjour.
- Ne recopie JAMAIS un code d'accès, un digicode, un mot de passe, un nom de réseau wifi, une adresse, un numéro de téléphone ou un lien : mets la BALISE qui lui correspond, comme {code_acces} ou {wifi_mdp}. S'il n'y a pas de balise pour une telle donnée, ne la mets pas.
- Garde telles quelles les balises déjà présentes. Ne recopie jamais ${MARQUE_INFO} : c'est une information retirée.
- Écris en français, même si la conversation est dans une autre langue, comme une consigne que l'assistant transmettra au voyageur.

RÉPONDS UNIQUEMENT avec un objet JSON, sans texte autour :
{"sujets":[{"libelle":"…","nombre":4}],"suggestions":[{"action":"creer","sujet":"…","texte":"…","frequence":4},{"action":"modifier","ref":2,"texte":"…","frequence":2}]}`
}

const entierPositif = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null)
const compterVoyageur = (s) => (String(s || '').match(/\[voyageur\]/gi) || []).length

/**
 * Les sujets et les suggestions retenus, depuis la réponse du modèle.
 *
 * `existantes` : [{ id, sujet, texte }] — les réponses MONTRÉES, dans l'ordre
 * montré. `sujetsReserves` : les sujets que le modèle n'a PAS vus (réponses
 * « Hors IA » ou trop longues) : on ne crée rien sous leur sujet (le writer
 * refuserait, sujet unique), et une création ne peut pas devenir leur
 * modification sans montrer leur texte. `noms` : les noms des voyageurs du
 * logement sur la période. `faits` : [{ cle, valeur }], les infos du logement
 * (wifi, code, téléphone, adresse) — masquées avant l'envoi, et cherchées
 * dans ce que le modèle rend.
 *
 * ⚠ CE QUI VIENT DU MODÈLE EST VÉRIFIÉ, RIEN N'EST CRU — mêmes règles que
 * `propositionsDe` (reponse-prete), sauf une, et c'est la décision de Thierry
 * du 14 décembre 2026 : une suggestion qui porte un code, une info du logement
 * ou un nom n'est PAS écartée, elle est SIGNALÉE (`alertes`) — l'écran la
 * montre décochée, avec l'avertissement, et l'hôte décide.
 *  - « ref » désigne une réponse MONTRÉE par son numéro : l'identifiant, le
 *    sujet et le texte « avant » viennent de la base, jamais du modèle ;
 *  - une « création » dont le sujet existe déjà devient la MODIFICATION de
 *    cette réponse ; sous un sujet réservé, elle est écartée ;
 *  - une modification qui ne change rien est écartée ;
 *  - une seule suggestion par réponse visée, et par sujet créé ;
 *  - pour une modification, ce qui était DÉJÀ dans le texte d'avant ne
 *    déclenche pas d'alerte : l'hôte l'y avait mis lui-même.
 */
function suggestionsDe (brut, { existantes = [], sujetsReserves = [], noms = [], faits = [] } = {}) {
  const sujetsBruts = brut && Array.isArray(brut.sujets) ? brut.sujets : []
  const sujets = []
  for (const s of sujetsBruts) {
    if (sujets.length >= MAX_SUJETS) break
    const libelle = s && typeof s.libelle === 'string' ? s.libelle.trim().slice(0, 80) : ''
    if (!libelle) continue
    sujets.push({ libelle, nombre: entierPositif(s.nombre) })
  }

  const nomsSurs = [...new Set((noms || []).flatMap(n => String(n || '').split(/[^\p{L}]+/u)))].filter(m => m.length >= MIN_NOM)
  const valeursFaits = [...new Set((faits || []).map(f => String(f && f.valeur || '').trim()).filter(v => v.length >= MIN_VALEUR_FAIT))]
  // ⚠ UNE BALISE N'EST PAS UN CODE : « Le mot de passe est {wifi_mdp} » est
  // exactement la forme demandée au modèle, et le détecteur y lirait une valeur
  // après « est ». Les balises et la marque d'une info retirée sont ôtées
  // avant la détection (la marque a sa propre alerte, ci-dessous).
  const sansBalises = (s) => String(s || '').replace(/\{[\p{L}\p{N}_ ]{1,40}\}/gu, ' ').split(MARQUE_INFO).join(' ')
  const alertesDe = (texte, avant = '') => {
    const a = []
    const sensiblesAvant = P.elementsSensibles(sansBalises(avant))
    if ([...P.elementsSensibles(sansBalises(texte))].some(x => !sensiblesAvant.has(x))) a.push('code')
    if (valeursFaits.some(v => normal(texte).includes(normal(v)) && !normal(avant).includes(normal(v)))) a.push('info_logement')
    else if (texte.includes(MARQUE_INFO) && !avant.includes(MARQUE_INFO)) a.push('info_logement')
    if (compterVoyageur(P.anonymiser(texte, nomsSurs)) > compterVoyageur(P.anonymiser(avant, nomsSurs))) a.push('prenom')
    return a
  }

  const liste = brut && Array.isArray(brut.suggestions) ? brut.suggestions : []
  const parSujet = new Map(existantes.map(r => [normal(r.sujet), r]))
  const reserves = new Set((sujetsReserves || []).map(normal))
  const vues = new Set()
  const suggestions = []
  for (const p of liste) {
    if (suggestions.length >= MAX_SUGGESTIONS) break
    if (!p || typeof p !== 'object') continue
    const texte = typeof p.texte === 'string' ? p.texte.trim() : ''
    if (!texte || texte.length > P.MAX_TEXTE) continue
    const frequence = entierPositif(p.frequence)
    let cible = null
    if (p.action === 'modifier') {
      const n = Number(p.ref)
      if (!Number.isInteger(n) || n < 1 || n > existantes.length) continue
      cible = existantes[n - 1]
    } else if (p.action === 'creer') {
      const sujet = typeof p.sujet === 'string' ? p.sujet.trim() : ''
      if (!sujet || sujet.length > P.MAX_SUJET) continue
      cible = parSujet.get(normal(sujet)) || null
      if (!cible) {
        const cle = `creer:${normal(sujet)}`
        if (vues.has(cle) || reserves.has(normal(sujet))) continue
        vues.add(cle)
        const alertes = [...new Set([...alertesDe(sujet), ...alertesDe(texte)])]
        suggestions.push({ action: 'creer', sujet, texte, frequence, alertes })
        continue
      }
    } else continue
    const cle = `modifier:${cible.id}`
    if (vues.has(cle) || normal(texte) === normal(cible.texte)) continue
    vues.add(cle)
    suggestions.push({ action: 'modifier', id: cible.id, sujet: cible.sujet, avant: cible.texte, texte, frequence, alertes: alertesDe(texte, cible.texte) })
  }
  return { sujets, suggestions }
}

module.exports = {
  conversationsPourLeModele, promptSuggestions, suggestionsDe, masquesDesFaits, jsonDe: P.jsonDe,
  MARQUE_INFO, FONCTION_IA, PLAFOND, FENETRE_MS, MOIS, MAX_MESSAGES, MAX_CARACTERES, MAX_SUGGESTIONS, MAX_SUJETS,
  MAX_REPONSES_LUES: P.MAX_REPONSES_LUES, MAX_TEXTE_EXISTANT: P.MAX_TEXTE_EXISTANT
}

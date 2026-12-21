// api/aide.js — L'AIDE HÔTESMART, niveau 1 (lot 1).
// Spec : docs/specs/spec-aide-hotesmart.md. KB : docs/kb/aide-hotesmart.md.
//
// GET  ?conversation=<uuid>&chemin=<location.pathname>[&apres=<uuid quittée>]
//   -> { ecran_courant, conversation: { id, ecran } | null, messages: [...], ticket: {...} | null }
//      la conversation demandée, ou à défaut la dernière de moins de 7 jours de
//      CET utilisateur sur CE compte (c'est là qu'il lit la réponse du fondateur).
// POST { action: 'demander', conversation?, texte, chemin, appareil, langue }
//   -> { ok, conversation, message: { id, texte, etapes, ... }, ticket }
//      la question part au modèle avec les sections utiles du guide.
// POST { action: 'avis', conversation, message, utile }   « Ça vous a aidé ? »
// POST { action: 'transmettre', conversation?, texte?, chemin, appareil, langue, erreurs }
//   -> { ok, conversation, ticket }   « Écrire au fondateur ».
//
// ⚠ AU LOT 1, L'IA NE LIT AUCUNE DONNÉE DU COMPTE : elle répond depuis le guide
// (pages/guide.html). Elle connaît l'écran courant et les DROITS de
// l'utilisateur — des niveaux, jamais des données. La lecture avec accord est
// le lot 2.
//
// ⚠ CHACUN NE LIT QUE SES CONVERSATIONS : la lecture se fait par AUTEUR et par
// COMPTE. Un titulaire ne lit pas l'aide de son membre, ni l'inverse.
//
// ⚠ PLAFONDS DE COÛT (D12, D13) : 1 € par compte et par jour, 150 € par mois
// tous comptes. Une dépense illisible n'est pas une dépense nulle : on
// n'appelle pas le modèle (503).
//
// Refus parlants :
//  - 400 texte_requis / texte_trop_long / demande_invalide
//  - 404 conversation_introuvable (avis)
//  - 429 plafond_jour / plafond_mois ; 429 conversation_pleine ;
//    429 trop_de_demandes (10 tickets « à traiter » sur le compte)
//  - 502 ia_indisponible : le modèle n'a pas répondu, ou rien d'utilisable
//  - 503 lecture_impossible

const { createClient } = require('@supabase/supabase-js')
const { contexteDEcran } = require('../lib/require-permission')
const { DOMAINES, niveauEffectif, estTitulaireDuCompte } = require('../lib/permissions')
const { compterRequetes, requetesJusquIci } = require('../lib/compte-requetes')
const { anthropic } = require('../lib/cron-shared')
const { avecContexteIA, coutUsd, tarifDe } = require('../lib/ia/journal')
const { MODELE, maxTokens, effortBas, texteDe } = require('../lib/ia/modele')
const { ecranDuChemin } = require('../lib/aide/ecrans')
const G = require('../lib/aide/guide')
const R = require('../lib/aide/regles')
const W = require('../lib/aide/ecriture')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

const ACTIONS = ['demander', 'avis', 'transmettre']
const COLONNES_MESSAGE = 'id, role, texte, ecran, etapes, classement, utile, cree_le'

module.exports = async function handler (req, res) {
  // ⚠ AVANT LE PREMIER REFUS, le 405 compris (dette 90).
  res.setHeader('Cache-Control', 'private, no-store')
  const t0 = Date.now()
  const repondre = (statut, corps) => {
    const n = requetesJusquIci()
    res.setHeader('Server-Timing', `db;desc="${n == null ? '?' : n} requêtes";dur=${Date.now() - t0}`)
    return res.status(statut).json(corps)
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Méthode non autorisée' })
  }
  const corps = req.method === 'POST' ? (req.body || {}) : {}
  if (req.method === 'POST' && !ACTIONS.includes(corps.action)) {
    return res.status(400).json({ error: 'demande_invalide' })
  }

  await compterRequetes(async () => {
    // La garde des écrans : session, compte demandé (X-Compte) revalidé, et
    // la lecture admin qui refuse toute écriture (un POST y rend 403).
    const g = await contexteDEcran(req, res)
    if (!g.ok) return
    const qui = { auteur: g.userId, compte: g.accountUserId, contexte: g.contexte }
    try {
      if (req.method === 'GET') return await lire(req, qui, repondre)
      if (corps.action === 'demander') return await demander(corps, qui, repondre)
      if (corps.action === 'avis') return await avis(corps, qui, repondre)
      return await transmettre(corps, qui, repondre)
    } catch (e) {
      console.error('[aide] exception', e && e.message)
      return repondre(500, { error: 'Erreur interne' })
    }
  })
}

// ─── Lectures ───────────────────────────────────────────────────────────────

/** La conversation `id` si elle est à CET auteur sur CE compte ; sinon null. */
async function conversationDe (qui, id) {
  if (!R.estUuid(id)) return { ok: true, conversation: null }
  const { data, error } = await supabase.from('aide_conversations')
    .select('id, ecran, langue, maj_le')
    .eq('id', id).eq('auteur', qui.auteur).eq('compte', qui.compte).maybeSingle()
  if (error) return { ok: false }
  return { ok: true, conversation: data || null }
}

async function derniereConversation (qui, maintenant = new Date(), apres = null) {
  // La conversation quittée par « Nouvelle conversation » : seules les
  // conversations créées APRÈS elle comptent.
  let depuis = null
  if (apres) {
    const { data: quittee, error: eQ } = await supabase.from('aide_conversations')
      .select('id, cree_le').eq('id', apres).eq('auteur', qui.auteur).eq('compte', qui.compte).maybeSingle()
    if (eQ) return { ok: false }
    if (quittee) depuis = quittee.cree_le
  }
  let q = supabase.from('aide_conversations')
    .select('id, ecran, langue, maj_le')
    .eq('auteur', qui.auteur).eq('compte', qui.compte)
    .gte('maj_le', new Date(maintenant.getTime() - R.REPRISE_MS).toISOString())
  if (depuis) q = q.gt('cree_le', depuis)
  const { data, error } = await q.order('maj_le', { ascending: false }).limit(1)
  if (error) return { ok: false }
  return { ok: true, conversation: (data || [])[0] || null }
}

// Une conversation porte au plus MESSAGES_HOTE_MAX questions, autant de
// réponses, et quelques réponses du fondateur : la borne couvre le tout.
const MESSAGES_LUS_MAX = R.MESSAGES_HOTE_MAX * 2 + 40

// Les PLUS RÉCENTS, remis dans l'ordre (review 1) : un tri croissant borné
// garderait les plus anciens, et les dernières réponses du fondateur
// disparaîtraient d'une conversation longue.
async function messagesDe (id) {
  const { data, error } = await supabase.from('aide_messages').select(COLONNES_MESSAGE)
    .eq('conversation_id', id).order('cree_le', { ascending: false }).limit(MESSAGES_LUS_MAX)
  if (error) return { ok: false }
  return { ok: true, messages: (data || []).slice().reverse() }
}

async function dernierTicket (id) {
  const { data, error } = await supabase.from('aide_tickets').select('numero, type, urgence, etat, cree_le')
    .eq('conversation_id', id).order('cree_le', { ascending: false }).limit(1)
  if (error) return { ok: false }
  return { ok: true, ticket: (data || [])[0] || null }
}

const ticketPourEcran = (t) => (t ? { numero: t.numero, libelle: R.libelleTicket(t.numero, t.type), type: t.type, urgence: t.urgence, etat: t.etat } : null)

/** Les droits de l'utilisateur, en niveaux seulement — jamais une donnée. */
function droitsDe (contexte) {
  const titulaire = estTitulaireDuCompte(contexte)
  const niveaux = {}
  for (const d of DOMAINES) niveaux[d] = niveauEffectif(contexte, d)
  return { titulaire, niveaux }
}

/** Un message pour l'écran : les étapes portent leur lien, rien d'interne. */
function messagePourEcran (m, accessibles) {
  // Une réponse faite d'étapes seules garde leur texte numéroté en base (pour
  // la console et le brief) : l'écran, lui, montre la liste, pas deux fois.
  const etapesSeules = m.role === 'ia' && Array.isArray(m.etapes) && m.etapes.length && m.texte === R.texteDesEtapes(m.etapes)
  return {
    id: m.id,
    role: m.role,
    texte: etapesSeules ? '' : m.texte,
    etapes: m.role === 'ia' ? R.etapesPourEcran(m.etapes, accessibles) : [],
    utile: m.role === 'ia' ? (m.utile == null ? null : !!m.utile) : null,
    // Cette réponse a-t-elle elle-même transmis la demande ? Tiré du classement
    // (la règle qui ouvre le ticket), donc sans horloge et vrai après un
    // rechargement : la fenêtre ne propose pas d'ajouter à la demande la
    // question qui vient de l'ouvrir (choix de Thierry, 20 décembre 2026).
    a_transmis: m.role === 'ia' ? (m.a_transmis === undefined ? R.doitOuvrirTicket(m.classement) : !!m.a_transmis) : false,
    cree_le: m.cree_le
  }
}

async function lire (req, qui, repondre) {
  const q = req.query || {}
  // L'écran où se trouve l'hôte, reconnu par le serveur (en-tête de la fenêtre).
  const ecranCourant = ecranDuChemin(q.chemin)
  // `apres` : l'hôte a demandé une conversation neuve en quittant celle-ci. On
  // ne la reprend pas — mais une conversation créée DEPUIS (sa première
  // question, gardée au serveur même refusée) est bien la sienne (review 2).
  const c = q.conversation ? await conversationDe(qui, String(q.conversation))
    : await derniereConversation(qui, new Date(), R.estUuid(q.apres) ? String(q.apres) : null)
  if (!c.ok) return repondre(503, { error: 'lecture_impossible' })
  if (!c.conversation) return repondre(200, { ecran_courant: ecranCourant, conversation: null, messages: [], ticket: null })
  const [m, t] = await Promise.all([messagesDe(c.conversation.id), dernierTicket(c.conversation.id)])
  if (!m.ok || !t.ok) return repondre(503, { error: 'lecture_impossible' })
  const accessibles = R.ecransAccessibles(droitsDe(qui.contexte))
  return repondre(200, {
    ecran_courant: ecranCourant,
    conversation: { id: c.conversation.id, ecran: c.conversation.ecran },
    messages: m.messages.map(x => messagePourEcran(x, accessibles)),
    ticket: ticketPourEcran(t.ticket)
  })
}

// ─── Demander ───────────────────────────────────────────────────────────────

/** La conversation à poursuivre, ou une neuve (id absent, inconnu, ou d'un autre). */
async function conversationAPoursuivre (qui, corps, ecran) {
  const lue = await conversationDe(qui, corps.conversation)
  if (!lue.ok) return { ok: false }
  if (lue.conversation) return { ok: true, conversation: lue.conversation, neuve: false }
  const o = await W.ouvrirConversation(supabase, { compte: qui.compte, auteur: qui.auteur, ecran, appareil: corps.appareil, langue: corps.langue })
  if (!o.ok) return { ok: false }
  return { ok: true, conversation: o.conversation, neuve: true }
}

async function demander (corps, qui, repondre) {
  const v = R.validerTexte(corps.texte)
  if (!v.ok) return repondre(400, { error: v.erreur })
  const ecran = ecranDuChemin(corps.chemin)
  const langue = R.langueDe(corps.langue)
  const debut = new Date()

  const c = await conversationAPoursuivre(qui, corps, ecran)
  if (!c.ok) return repondre(503, { error: 'lecture_impossible' })
  const conversation = c.conversation.id

  const historique = c.neuve ? { ok: true, messages: [] } : await messagesDe(conversation)
  if (!historique.ok) return repondre(503, { error: 'lecture_impossible' })
  if (historique.messages.filter(m => m.role === 'hote').length >= R.MESSAGES_HOTE_MAX) {
    return repondre(429, { error: 'conversation_pleine', conversation })
  }

  // ── Le contexte du modèle ───────────────────────────────────────────────
  // Construit AVANT tout appel : la réservation du coût se calcule dessus.
  const droits = droitsDe(qui.contexte)
  const accessibles = R.ecransAccessibles(droits)
  const sections = G.sectionsDuGuide()
  const recents = historique.messages.filter(m => m.role === 'hote').slice(-2).map(m => m.texte).join(' ')
  const choisies = G.choisirSections({ sections, ecran, question: `${recents} ${v.texte}` })
  const prompt = R.promptAide({
    ecranCourant: ecran, accessibles, droits, sections: choisies, sommaire: G.sommaire(sections),
    historique: historique.messages, langue, question: v.texte
  })
  const plafondSortie = maxTokens(MODELE, 1500)
  const reserve = R.coutReserve({ prompt, maxTokens: plafondSortie, tarif: tarifDe(MODELE) })

  // ── La question, écrite AVEC sa réservation de coût ─────────────────────
  // ⚠ AVANT la lecture de la dépense (review 1, constat D2) : cent questions
  // lancées ensemble se voient alors les unes les autres dans la somme, et le
  // plafond ne se contourne plus en rafale. La question est aussi gardée quand
  // l'IA ne répond pas : « Écrire au fondateur » la reprend.
  const q = await W.ajouterMessages(supabase, {
    conversation, compte: qui.compte,
    lignes: [{ role: 'hote', texte: v.texte, ecran, cout_usd: reserve, cree_le: debut.toISOString() }]
  })
  if (!q.ok) return repondre(503, { error: 'lecture_impossible', conversation })
  const idQuestion = (q.messages[0] || {}).id
  // Retire la réservation (l'appel n'a pas lieu) ou la remplace par le coût réel.
  const solder = async (cout) => {
    if (idQuestion) await W.poserCout(supabase, { message: idQuestion, cout })
    await W.toucherConversation(supabase, conversation)
  }

  // ── Les plafonds, réservation comprise, AVANT l'appel ───────────────────
  const bornes = R.bornesDepenses(debut)
  const dep = await supabase.rpc('aide_depenses', { p_compte: qui.compte, p_jour: bornes.jour, p_mois: bornes.mois })
  // Une ligne absente n'est pas une dépense nulle : `plafondAtteint` dit « inconnu ».
  const depenses = dep.error ? null : (Array.isArray(dep.data) ? dep.data[0] : dep.data)
  const plafond = R.plafondAtteint(depenses)
  if (plafond === 'inconnu') {
    await solder(null)
    return repondre(503, { error: 'lecture_impossible', conversation })
  }
  if (plafond) {
    await solder(null)
    return repondre(429, { error: `plafond_${plafond}`, portee: plafond, conversation })
  }

  let reponse
  try {
    reponse = await avecContexteIA({ fonction: R.FONCTION_IA, userId: qui.compte },
      () => anthropic.messages.create({
        model: MODELE, max_tokens: plafondSortie, ...effortBas(MODELE),
        system: prompt.system, messages: prompt.messages
      }))
  } catch (e) {
    console.error('[aide] appel IA en echec', e && e.message)
    await solder(null)
    return repondre(502, { error: 'ia_indisponible', conversation })
  }
  // Le coût réel compte dans les plafonds, même si la réponse est
  // inutilisable. Sans `usage` lisible, la réservation reste : un coût
  // illisible n'est pas un coût nul.
  const cout = coutUsd(reponse && reponse.model, reponse && reponse.usage) ?? coutUsd(MODELE, reponse && reponse.usage) ?? reserve
  await solder(cout)
  const lue = R.lireReponseIA(texteDe(reponse))
  if (!lue) return repondre(502, { error: 'ia_indisponible', conversation })

  const texteIA = lue.reponse || R.texteDesEtapes(lue.etapes)
  const w = await W.ajouterMessages(supabase, {
    conversation, compte: qui.compte,
    lignes: [{
      role: 'ia', texte: texteIA.slice(0, 8000), ecran, niveau: 1, etapes: lue.etapes,
      // Le résumé suit le classement : il est rejoué au modèle (review 2).
      classement: { ...lue.classement, resume: lue.resume || '' }, cree_le: new Date(Math.max(Date.now(), debut.getTime() + 1)).toISOString()
    }]
  })
  if (!w.ok) return repondre(503, { error: 'lecture_impossible', conversation })
  const idIA = (w.messages[0] || {}).id || null

  let ticket = null
  let ticketRefuse = null
  if (R.doitOuvrirTicket(lue.classement)) {
    const t = await W.ouvrirTicket(supabase, {
      conversation, compte: qui.compte, auteur: qui.auteur, origine: 'ia',
      type: lue.classement.type,
      theme: lue.classement.theme, urgence: lue.classement.urgence,
      resume: R.couper(lue.resume || v.texte, R.RESUME_MAX), ecran, appareil: corps.appareil,
      erreurs: R.erreursPropres(corps.erreurs)
    })
    // Le ticket raté ne cache pas la réponse : l'hôte garde « Écrire au
    // fondateur ». Mais un refus pour trop de demandes SE DIT (review 2) :
    // l'IA vient d'écrire « je transmets », l'hôte ne doit pas le croire.
    if (t.ok) ticket = ticketPourEcran(t.ticket)
    else if (t.erreur === 'trop_de_demandes') ticketRefuse = 'trop_de_demandes'
  }

  return repondre(200, {
    ok: true,
    conversation,
    // Ici on SAIT si le ticket s'est ouvert (un refus « trop de demandes » ne
    // transmet rien) : on le dit tel quel.
    message: messagePourEcran({ id: idIA, role: 'ia', texte: texteIA, etapes: lue.etapes, utile: null, a_transmis: !!ticket, cree_le: new Date().toISOString() }, accessibles),
    ticket,
    ...(ticketRefuse ? { ticket_refuse: ticketRefuse } : {})
  })
}

// ─── Ça vous a aidé ? ───────────────────────────────────────────────────────

async function avis (corps, qui, repondre) {
  if (!R.estUuid(corps.message) || typeof corps.utile !== 'boolean') return repondre(400, { error: 'demande_invalide' })
  const c = await conversationDe(qui, corps.conversation)
  if (!c.ok) return repondre(503, { error: 'lecture_impossible' })
  if (!c.conversation) return repondre(404, { error: 'conversation_introuvable' })
  const w = await W.noterUtile(supabase, { conversation: c.conversation.id, message: corps.message, utile: corps.utile })
  if (!w.ok) return repondre(503, { error: 'lecture_impossible' })
  if (!w.trouve) return repondre(404, { error: 'conversation_introuvable' })
  return repondre(200, { ok: true })
}

// ─── Écrire au fondateur ────────────────────────────────────────────────────

async function transmettre (corps, qui, repondre) {
  const ecran = ecranDuChemin(corps.chemin)
  const texte = corps.texte == null || corps.texte === '' ? null : R.validerTexte(corps.texte)
  if (texte && !texte.ok) return repondre(400, { error: texte.erreur })

  // Rien à transmettre se dit AVANT de créer quoi que ce soit (review 1,
  // constat D4) : sans texte, il faut une conversation existante, et une
  // question dedans.
  const existante = await conversationDe(qui, corps.conversation)
  if (!existante.ok) return repondre(503, { error: 'lecture_impossible' })
  if (!texte && !existante.conversation) return repondre(400, { error: 'texte_requis' })
  const c = existante.conversation ? { ok: true, conversation: existante.conversation, neuve: false }
    : await conversationAPoursuivre(qui, { ...corps, conversation: null }, ecran)
  if (!c.ok) return repondre(503, { error: 'lecture_impossible' })
  const conversation = c.conversation.id
  const historique = c.neuve ? { ok: true, messages: [] } : await messagesDe(conversation)
  if (!historique.ok) return repondre(503, { error: 'lecture_impossible' })

  const questions = historique.messages.filter(m => m.role === 'hote')
  if (!texte && !questions.length) return repondre(400, { error: 'texte_requis', conversation })

  // Le classement de la dernière réponse de l'IA, s'il y en a une.
  const derniereIA = [...historique.messages].reverse().find(m => m.role === 'ia' && m.classement)
  const cl = (derniereIA && derniereIA.classement) || {}
  // Sans réponse de l'IA (l'hôte écrit directement), c'est une question : le
  // fondateur la reclasse en la lisant.
  const type = R.TYPES.includes(cl.type) ? cl.type : 'question'
  const resume = R.couper(texte ? texte.texte : questions[questions.length - 1].texte, R.RESUME_MAX)
  const t = await W.ouvrirTicket(supabase, {
    conversation, compte: qui.compte, auteur: qui.auteur, origine: 'hote',
    type, theme: R.THEMES.includes(cl.theme) ? cl.theme : 'autre',
    urgence: R.URGENCES.includes(cl.urgence) ? cl.urgence : 'normale',
    resume, ecran, appareil: corps.appareil, erreurs: R.erreursPropres(corps.erreurs)
  })
  if (!t.ok && t.erreur === 'trop_de_demandes') return repondre(429, { error: 'trop_de_demandes', conversation })
  if (!t.ok) return repondre(503, { error: 'lecture_impossible', conversation })
  // Le message APRÈS le ticket (review 2) : refusé, le ticket n'aurait laissé
  // qu'un message que personne ne lirait, et un doublon au nouvel essai.
  if (texte) {
    const w = await W.ajouterMessages(supabase, { conversation, compte: qui.compte, lignes: [{ role: 'hote', texte: texte.texte, ecran, cree_le: new Date().toISOString() }] })
    if (!w.ok) return repondre(503, { error: 'lecture_impossible', conversation })
  }
  await W.toucherConversation(supabase, conversation)
  return repondre(200, { ok: true, conversation, ticket: ticketPourEcran(t.ticket) })
}

module.exports._interne = { droitsDe, messagePourEcran }

// lib/aide/ecriture.js — LE WRITER UNIQUE DES TABLES DE L'AIDE.
// Tables : aide_conversations, aide_messages, aide_tickets
// (migrations/2026-12-20-aide.sql). Spec : docs/specs/spec-aide-hotesmart.md.
//
// Personne d'autre n'écrit ces tables : api/aide.js (l'hôte) et
// api/admin-rur5dlryc0.js (le fondateur) passent par ici.
//
// ⚠ AUCUNE DONNÉE DU COMPTE N'EST ÉCRITE ICI : seulement ce que l'utilisateur
// a tapé, ce que l'IA a répondu, et le classement. Les erreurs de la page sont
// nettoyées avant (`erreursPropres` de lib/aide/regles.js).
//
// Chaque fonction rend { ok: true, ... } ou { ok: false, erreur } — jamais une
// exception pour une panne de base : l'endpoint décide de ce qu'il dit.

const R = require('./regles')

const panne = (error, etape) => {
  console.error(`[aide] ${etape} :`, error && error.message)
  return { ok: false, erreur: 'base' }
}

/** Une conversation neuve. */
async function ouvrirConversation (sb, { compte, auteur, ecran = null, appareil = null, langue = null }) {
  const { data, error } = await sb.from('aide_conversations')
    .insert({ compte, auteur, ecran, appareil: R.appareilDe(appareil), langue: R.langueDe(langue) })
    .select('id, ecran, cree_le').single()
  if (error || !data) return panne(error, 'ouverture de conversation')
  return { ok: true, conversation: data }
}

/** La conversation a bougé : la fenêtre la reprendra en premier. */
async function toucherConversation (sb, id, maintenant = new Date()) {
  const { error } = await sb.from('aide_conversations').update({ maj_le: maintenant.toISOString() }).eq('id', id)
  if (error) return panne(error, 'mise à jour de conversation')
  return { ok: true }
}

/**
 * Des messages d'une conversation, en UNE requête et dans l'ordre donné :
 * chaque ligne porte son `cree_le`, pour que la question passe avant sa
 * réponse même écrites au même instant.
 * lignes : [{ role, texte, ecran?, niveau?, etapes?, classement?, cout_usd?, cree_le }]
 */
async function ajouterMessages (sb, { conversation, compte, lignes }) {
  const charge = lignes.map(l => ({
    conversation_id: conversation,
    compte,
    role: l.role,
    texte: l.texte,
    ecran: l.ecran || null,
    niveau: l.niveau || null,
    etapes: l.etapes || null,
    classement: l.classement || null,
    cout_usd: l.cout_usd == null ? null : l.cout_usd,
    cree_le: l.cree_le
  }))
  const { data, error } = await sb.from('aide_messages').insert(charge).select('id, role, cree_le')
  if (error) return panne(error, 'écriture des messages')
  return { ok: true, messages: data || [] }
}

/** « Ça vous a aidé ? » sur une réponse de l'IA de CETTE conversation. */
async function noterUtile (sb, { conversation, message, utile }) {
  const { data, error } = await sb.from('aide_messages').update({ utile: !!utile })
    .eq('id', message).eq('conversation_id', conversation).eq('role', 'ia')
    .select('id')
  if (error) return panne(error, 'avis sur une réponse')
  return { ok: true, trouve: Array.isArray(data) && data.length > 0 }
}

// ⚠ LES COLONNES SONT ÉCRITES EN TOUTES LETTRES dans chaque `.select` : une
// liste en variable échappe à tests/garde-colonne-selectionnee.test.js, qui
// vérifie qu'une garde ne lit jamais une colonne non sélectionnée.

/**
 * Le ticket de la conversation : mis à jour s'il y en a un ouvert, créé sinon
 * (un seul ouvert par conversation, l'index unique de la migration le tient).
 * Un ticket déjà ouvert garde son type le plus grave : une demande qui devient
 * une panne ne redevient pas une question.
 */
async function ouvrirTicket (sb, t, maintenant = new Date()) {
  const lire = async () => {
    const { data: ouvert, error } = await sb.from('aide_tickets').select('id, numero, type, theme, urgence, etat, origine, cree_le')
      .eq('conversation_id', t.conversation).neq('etat', 'regle').maybeSingle()
    return { data: ouvert, error }
  }
  const maj = async (existant) => {
    const urgence = existant.urgence === 'urgente' || t.urgence === 'urgente' ? 'urgente' : 'normale'
    const type = existant.type === 'depannage' ? 'depannage' : t.type
    const { data, error } = await sb.from('aide_tickets').update({
      type, theme: t.theme, urgence, resume: t.resume, etat: 'a_traiter',
      erreurs: t.erreurs && t.erreurs.length ? t.erreurs : null, maj_le: maintenant.toISOString()
    }).eq('id', existant.id).select('id, numero, type, theme, urgence, etat, origine, cree_le').single()
    if (error || !data) return panne(error, 'mise à jour du ticket')
    return { ok: true, ticket: data, nouveau: false }
  }
  const lu = await lire()
  if (lu.error) return panne(lu.error, 'lecture du ticket')
  if (lu.data) return maj(lu.data)
  const { data, error } = await sb.from('aide_tickets').insert({
    conversation_id: t.conversation, compte: t.compte, auteur: t.auteur,
    type: t.type, theme: t.theme, urgence: t.urgence, origine: t.origine,
    resume: t.resume, ecran: t.ecran || null, appareil: R.appareilDe(t.appareil),
    erreurs: t.erreurs && t.erreurs.length ? t.erreurs : null
  }).select('id, numero, type, theme, urgence, etat, origine, cree_le').single()
  if (!error && data) return { ok: true, ticket: data, nouveau: true }
  // Deux demandes au même instant : l'autre a créé le ticket, on le met à jour.
  if (error && error.code === '23505') {
    const relu = await lire()
    if (!relu.error && relu.data) return maj(relu.data)
  }
  return panne(error, 'création du ticket')
}

/** La réponse du fondateur : un message dans la conversation, et le ticket « répondu ». */
async function repondreTicket (sb, { ticket, texte }, maintenant = new Date()) {
  const ins = await ajouterMessages(sb, {
    conversation: ticket.conversation_id, compte: ticket.compte,
    lignes: [{ role: 'fondateur', texte, cree_le: maintenant.toISOString() }]
  })
  if (!ins.ok) return ins
  const { error } = await sb.from('aide_tickets').update({ etat: 'repondu', maj_le: maintenant.toISOString() })
    .eq('id', ticket.id).neq('etat', 'regle')
  if (error) return panne(error, 'ticket répondu')
  const touche = await toucherConversation(sb, ticket.conversation_id, maintenant)
  if (!touche.ok) return touche
  return { ok: true }
}

/** Le ticket est réglé : il sort de la file. */
async function reglerTicket (sb, { id }, maintenant = new Date()) {
  const { data, error } = await sb.from('aide_tickets')
    .update({ etat: 'regle', regle_le: maintenant.toISOString(), maj_le: maintenant.toISOString() })
    .eq('id', id).neq('etat', 'regle').select('id')
  if (error) return panne(error, 'ticket réglé')
  return { ok: true, trouve: Array.isArray(data) && data.length > 0 }
}

module.exports = { ouvrirConversation, toucherConversation, ajouterMessages, noterUtile, ouvrirTicket, repondreTicket, reglerTicket }

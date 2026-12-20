// lib/admin-aide.js — LA CONSOLE « DEMANDES D'AIDE » DE L'ESPACE FONDATEUR.
// Spec : docs/specs/spec-aide-hotesmart.md §4. Endpoint : api/admin-rur5dlryc0.js
// (la même porte que la page Comptes : fondateur seul, tout refus en 404).
//
// Lecture : la file des tickets, les compteurs, la dépense du mois, et la fiche
// d'un ticket (sa conversation entière). Écriture : répondre à l'hôte, marquer
// réglé — TOUJOURS par le writer unique lib/aide/ecriture.js, et seulement sur
// les tables de l'aide. Rien d'autre n'est écrit : la page Comptes reste en
// lecture seule sur les données des hôtes (D2 du super admin).

const R = require('./aide/regles')
const W = require('./aide/ecriture')
const { sendPlatformEmail } = require('./platform-notify')

const COLONNES = 'id, numero, conversation_id, compte, auteur, type, theme, urgence, origine, resume, ecran, appareil, etat, cree_le, maj_le, regle_le'
// La file ouverte : au-delà, la console le DIT (jamais une liste tronquée qui
// se lirait comme complète).
const FILE_MAX = 500
const REGLES_JOURS = 30
const REGLES_MAX = 100
const SEMAINE_MS = 7 * 24 * 3600 * 1000
// `aide_depenses` veut un compte pour la somme du jour ; la console ne lit que
// le mois, tous comptes.
const COMPTE_NEUTRE = '00000000-0000-0000-0000-000000000000'

const RANG_ETAT = { a_traiter: 0, repondu: 1, regle: 2 }

/** L'ordre de la file : à traiter, puis urgent, puis le plus récent. */
function trier (tickets) {
  return [...tickets].sort((a, b) =>
    (RANG_ETAT[a.etat] ?? 9) - (RANG_ETAT[b.etat] ?? 9) ||
    (a.urgence === 'urgente' ? 0 : 1) - (b.urgence === 'urgente' ? 0 : 1) ||
    String(b.cree_le).localeCompare(String(a.cree_le)))
}

const pourConsole = (t) => ({ ...t, libelle: R.libelleTicket(t.numero, t.type) })

/** Les compteurs de l'en-tête, sur la file lue. */
function compteurs (ouverts) {
  return {
    a_traiter: ouverts.filter(t => t.etat === 'a_traiter').length,
    depannage: ouverts.filter(t => t.type === 'depannage').length,
    evolution: ouverts.filter(t => t.type === 'evolution').length,
    urgents: ouverts.filter(t => t.urgence === 'urgente' && t.etat === 'a_traiter').length
  }
}

async function lireFile (sb, maintenant = new Date()) {
  const depuisRegles = new Date(maintenant.getTime() - REGLES_JOURS * 24 * 3600 * 1000).toISOString()
  const depuisSemaine = new Date(maintenant.getTime() - SEMAINE_MS).toISOString()
  const bornes = R.bornesDepenses(maintenant)
  const [ouv, reg, utiles, reponses, dep] = await Promise.all([
    sb.from('aide_tickets').select(COLONNES).in('etat', ['a_traiter', 'repondu'])
      .order('cree_le', { ascending: false }).limit(FILE_MAX + 1),
    sb.from('aide_tickets').select(COLONNES).eq('etat', 'regle').gte('regle_le', depuisRegles)
      .order('regle_le', { ascending: false }).limit(REGLES_MAX),
    sb.from('aide_messages').select('id', { count: 'exact', head: true })
      .eq('role', 'ia').eq('utile', true).gte('cree_le', depuisSemaine),
    sb.from('aide_messages').select('id', { count: 'exact', head: true })
      .eq('role', 'ia').gte('cree_le', depuisSemaine),
    sb.rpc('aide_depenses', { p_compte: COMPTE_NEUTRE, p_jour: bornes.jour, p_mois: bornes.mois })
  ])
  if (ouv.error || reg.error) return { ok: false }
  const indisponibles = []
  const ouverts = ouv.data || []
  if (ouverts.length > FILE_MAX) indisponibles.push('file_tronquee')
  const file = ouverts.slice(0, FILE_MAX)
  const compte = (r) => (r.error || typeof r.count !== 'number' ? null : r.count)
  if (compte(utiles) === null || compte(reponses) === null) indisponibles.push('semaine')
  const ligneDep = dep.error ? null : (Array.isArray(dep.data) ? dep.data[0] : dep.data)
  const moisUsd = ligneDep && Number.isFinite(Number(ligneDep.mois_usd)) ? Number(ligneDep.mois_usd) : null
  if (moisUsd === null) indisponibles.push('depense')
  return {
    ok: true,
    lu_le: maintenant.toISOString(),
    tickets: trier([...file, ...(reg.data || [])]).map(pourConsole),
    compteurs: {
      ...compteurs(file),
      utiles_7j: compte(utiles),
      reponses_7j: compte(reponses)
    },
    depense_mois_eur: moisUsd === null ? null : Math.round(R.usdEnEur(moisUsd) * 100) / 100,
    plafond_mois_eur: R.PLAFOND_MOIS_EUR,
    indisponibles
  }
}

async function emailDe (sb, userId) {
  try {
    const { data, error } = await sb.auth.admin.getUserById(userId)
    if (error || !data || !data.user) return null
    return data.user.email || null
  } catch { return null }
}

async function lireConversation (sb, id, colonnes) {
  if (colonnes === 'langue') {
    const { data: conv, error } = await sb.from('aide_conversations').select('langue').eq('id', id).maybeSingle()
    return { data: conv, error }
  }
  const { data: conv, error } = await sb.from('aide_conversations').select('id, ecran, appareil, langue, cree_le').eq('id', id).maybeSingle()
  return { data: conv, error }
}

async function lireTicket (sb, id) {
  const { data, error } = await sb.from('aide_tickets')
    .select('id, numero, conversation_id, compte, auteur, type, theme, urgence, origine, resume, ecran, appareil, etat, cree_le, maj_le, regle_le, erreurs')
    .eq('id', id).maybeSingle()
  if (error) return { ok: false }
  return { ok: true, ticket: data || null }
}

/** La fiche : le ticket, sa conversation entière, et l'e-mail de qui a écrit. */
async function lireFiche (sb, id) {
  const t = await lireTicket(sb, id)
  if (!t.ok) return { ok: false }
  if (!t.ticket) return { ok: true, fiche: null }
  const [conv, msgs, email] = await Promise.all([
    lireConversation(sb, t.ticket.conversation_id, 'fiche'),
    sb.from('aide_messages').select('id, role, texte, ecran, etapes, classement, utile, cout_usd, cree_le')
      .eq('conversation_id', t.ticket.conversation_id).order('cree_le', { ascending: true }).limit(200),
    emailDe(sb, t.ticket.auteur)
  ])
  if (conv.error || msgs.error) return { ok: false }
  return {
    ok: true,
    fiche: {
      ticket: pourConsole(t.ticket),
      conversation: conv.data || null,
      messages: msgs.data || [],
      auteur_email: email,
      membre: String(t.ticket.auteur) !== String(t.ticket.compte)
    }
  }
}

/**
 * Répondre à l'hôte : le message entre dans sa conversation (il le lit dans
 * la fenêtre d'aide), le ticket passe « répondu », et un e-mail le prévient
 * (D11 : « vous serez prévenu »). L'e-mail raté ne défait pas la réponse : la
 * console dit seulement qu'il n'est pas parti.
 */
async function repondre (sb, { id, texte }, { envoyer = sendPlatformEmail } = {}) {
  const v = R.validerTexte(texte)
  if (!v.ok) return { ok: false, statut: 400, erreur: v.erreur }
  const t = await lireTicket(sb, id)
  if (!t.ok) return { ok: false, statut: 503, erreur: 'lecture_impossible' }
  if (!t.ticket) return { ok: false, statut: 404, erreur: 'introuvable' }
  if (t.ticket.etat === 'regle') return { ok: false, statut: 409, erreur: 'deja_regle' }
  const w = await W.repondreTicket(sb, { ticket: t.ticket, texte: v.texte })
  if (!w.ok) return { ok: false, statut: 503, erreur: 'ecriture_impossible' }

  const [email, conv] = await Promise.all([
    emailDe(sb, t.ticket.auteur),
    lireConversation(sb, t.ticket.conversation_id, 'langue')
  ])
  if (!email) return { ok: true, email: 'sans_adresse' }
  const m = R.emailReponse({ langue: conv && conv.data ? conv.data.langue : 'fr', libelle: R.libelleTicket(t.ticket.numero, t.ticket.type), texte: v.texte })
  const e = await envoyer(email, m.sujet, m.html)
  return { ok: true, email: e && e.ok ? 'envoye' : 'echec' }
}

async function regler (sb, { id }) {
  const w = await W.reglerTicket(sb, { id })
  if (!w.ok) return { ok: false, statut: 503, erreur: 'ecriture_impossible' }
  if (!w.trouve) return { ok: false, statut: 404, erreur: 'introuvable' }
  return { ok: true }
}

module.exports = { lireFile, lireFiche, repondre, regler, trier, compteurs, FILE_MAX }

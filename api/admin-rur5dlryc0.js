// api/admin-rur5dlryc0.js — LE SUPER ADMIN (V1), page pages/admin-rur5dlryc0.html
// Spec : docs/specs/spec-super-admin.md. Doc : docs/kb/super-admin.md.
//
// ⚠ RESERVE AU FONDATEUR, ET C'EST UNE GARDE SERVEUR (regle absolue du depot :
// un masquage ne protege rien). Meme porte que le labo IA et la carte « Cout du
// cron » du diagnostic : session verifiee, puis e-mail = FOUNDER_EMAIL.
//
// ⚠ TOUT REFUS EST UN 404 « Introuvable » — pas de jeton, jeton invalide, autre
// compte, compte bascule, FOUNDER_EMAIL absent, methode inconnue. Decision D3
// de Thierry (« ne la rend pas simple a trouver ») : un 401 ou un 403 dirait a
// qui sonde l'adresse qu'elle existe. Le nom du fichier porte un suffixe
// aleatoire pour la meme raison ; il n'est cite par AUCUNE page de l'appli.
//
// ⚠ RIEN N'EST ECRIT SUR LES DONNEES DES HOTES. La page est en lecture seule
// (D2). `voir` ne fait que CONFIRMER qu'un compte existe ; la lecture du compte
// d'un hote passe ensuite par les endpoints ordinaires, en lecture admin
// (lib/require-permission.js, `profilLectureAdmin`), qui refusent toute
// ecriture.
// ⚠ LA SEULE ECRITURE EST CELLE DE LA CONSOLE D'AIDE (aide HoteSmart, lot 1) :
// repondre a un ticket et le marquer regle, sur les tables de l'aide seulement,
// par leur writer unique (lib/aide/ecriture.js, via lib/admin-aide.js).
//
// GET                              -> { jour, annee, lu_le, comptes: [...], indisponibles }
// GET  ?vue=aide                   -> { lu_le, tickets, compteurs, depense_mois_eur, ... }
// GET  ?ticket=<uuid>              -> { fiche: { ticket, conversation, messages, auteur_email } }
// POST { action: 'voir', compte }  -> { ok, compte, nom, email } | { ok, propre: true }
// POST { action: 'aide_repondre', ticket, texte } -> { ok, email: 'envoye'|'echec'|'sans_adresse' }
// POST { action: 'aide_regler', ticket }          -> { ok }

const { createClient } = require('@supabase/supabase-js')
const { posterEnTetesPrives, requirePermission, UUID_RE } = require('../lib/require-permission')
const A = require('../lib/admin-comptes')
const AIDE = require('../lib/admin-aide')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

// Le jour de PARIS : `revenus_annee` partage recu / a venir sur lui, comme la
// vue Annee de l'hote (api/ecran/revenus-annee.js).
const jourDeParis = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())

const introuvable = (res) => res.status(404).json({ error: 'Introuvable' })

// Une reponse qui n'envoie RIEN : la garde partagee y ecrit son 401, et
// l'endpoint le remplace par son 404 (D3).
function reponseMuette () {
  const m = { headersSent: false, setHeader () {}, status () { return m }, json () { m.headersSent = true; return m } }
  return m
}

/**
 * La porte. Rend `{ id, email }` du fondateur, ou null — et alors RIEN n'a ete
 * lu en base. `FOUNDER_EMAIL` est relu a chaque appel (une garde figee au
 * demarrage a froid se trompe toute la vie de l'instance).
 *
 * ⚠ LA SESSION EST VERIFIEE PAR LA GARDE PARTAGEE (`requirePermission`,
 * domaine `titulaire`), pas a la main : un point unique, eprouve avec le reste
 * du module, et que le recensement des endpoints reconnait
 * (tests/cache-prive-endpoints.test.js). Sa reponse est MUETTE : son 401 devient
 * notre 404. Sans `bien` ni `compteDelegue`, cette garde ne lit rien en base.
 */
async function gardeFondateur (req) {
  const attendu = String(process.env.FOUNDER_EMAIL || '').trim().toLowerCase()
  if (!attendu) {
    console.error('[admin] FOUNDER_EMAIL absent de la configuration')
    return null
  }
  const garde = await requirePermission(req, reponseMuette(), { domaine: 'titulaire' })
  if (!garde || !garde.ok) return null
  if (String(garde.email || '').trim().toLowerCase() !== attendu) return null
  // ⚠ UN COMPTE BASCULE N'OUVRE RIEN : la page lit TOUS les comptes sous
  // l'identite du fondateur, un en-tete qui demanderait un autre compte n'a
  // rien a faire ici.
  const xc = (req.headers || {})['x-compte']
  if (xc && String(xc).trim().toLowerCase() !== String(garde.userId).toLowerCase()) return null
  return { id: garde.userId, email: garde.email }
}

module.exports = async function handler (req, res) {
  const t0 = Date.now()
  // ⚠ AVANT LE PREMIER REFUS, le 404 de methode compris (dette 90).
  posterEnTetesPrives(res)
  try {
    if (req.method !== 'GET' && req.method !== 'POST') return introuvable(res)
    const fondateur = await gardeFondateur(req)
    if (!fondateur) return introuvable(res)
    if (req.method === 'POST') {
      const action = String(((req.body || {}).action) || '')
      if (action === 'voir') return await voir(req, res, fondateur)
      if (action === 'aide_repondre' || action === 'aide_regler') return await actionAide(req, res, action)
      return res.status(400).json({ error: 'Action inconnue' })
    }
    const q = req.query || {}
    if (q.ticket) return await ficheAide(res, String(q.ticket))
    if (q.vue === 'aide') return await fileAide(res)
    return await liste(res, t0)
  } catch (e) {
    console.error('[admin] exception:', e && e.message)
    if (!res.headersSent) return res.status(500).json({ error: 'Erreur serveur' })
  }
}

// ─── La liste ────────────────────────────────────────────────────────────────

async function liste (res, t0) {
  const jour = jourDeParis()
  const annee = Number(jour.slice(0, 4))
  const indisponibles = []

  // ⚠ LES QUATRE LECTURES PARTENT ENSEMBLE, chacune par curseur.
  const [tit, uti, bie, can] = await Promise.all([
    A.lireParCurseur(supabase, 'profiles',
      'id, account_user_id, first_name, last_name, email, phone, created_at',
      q => q.eq('is_owner', true)),
    A.lireUtilisateurs(supabase),
    A.lireParCurseur(supabase, 'properties', 'id, user_id, archive_le'),
    // Le cœur, jamais le partenaire (regle d'architecture) : les canaux ACTIFS
    // et encore presents. Le filtre par bien vivant se fait a l'assemblage.
    A.lireParCurseur(supabase, 'canaux_du_bien', 'id, user_id, property_id, ota',
      q => q.eq('actif', true).is('disparu_le', null))
  ])

  // ⚠ SANS LES COMPTES OU SANS LES BIENS, IL N'Y A PAS DE LISTE : une liste
  // amputee se lirait comme complete. Auth et canaux sont des colonnes : leur
  // echec se DIT, la liste reste.
  if (tit.erreur || tit.tronque) {
    console.error('[admin] profils titulaires illisibles :', tit.erreur || 'tronque')
    return res.status(503).json({ error: 'Liste des comptes indisponible' })
  }
  if (bie.erreur || bie.tronque) {
    console.error('[admin] biens illisibles :', bie.erreur || 'tronque')
    return res.status(503).json({ error: 'Liste des biens indisponible' })
  }
  if (uti.erreur || uti.tronque) {
    console.error('[admin] utilisateurs Auth illisibles :', uti.erreur || 'tronque')
    indisponibles.push('connexions')
  }
  if (can.erreur || can.tronque) {
    console.error('[admin] canaux illisibles :', can.erreur || 'tronque')
    indisponibles.push('canaux')
  }

  // Le CA : un appel par compte (voir lib/admin-comptes.js, `lireCa`).
  const ids = [...new Set(tit.lignes.map(t => String(t.account_user_id)).filter(Boolean))]
  const ca = await A.lireCa(supabase, ids, annee, jour)
  if ([...ca.values()].some(v => v === null)) indisponibles.push('ca')

  const comptes = A.assembler({
    titulaires: tit.lignes,
    utilisateurs: uti.parId || null,
    biens: bie.lignes,
    canaux: can.lignes || null,
    ca
  })

  // ⚠ UN PLANCHER, annonce comme tel : les pages Auth et les pages de curseur
  // au-dela de la premiere ne sont pas comptees une a une.
  const requetes = 4 + ids.length
  res.setHeader('Server-Timing', `total;dur=${Date.now() - t0};desc="${requetes} req (ordre de grandeur)"`)
  return res.status(200).json({
    jour, annee, lu_le: new Date().toISOString(), comptes, indisponibles
  })
}

// ─── La console « Demandes d'aide » ─────────────────────────────────────────

async function fileAide (res) {
  const r = await AIDE.lireFile(supabase)
  if (!r.ok) return res.status(503).json({ error: 'Demandes d’aide indisponibles' })
  const { ok, ...corps } = r
  return res.status(200).json(corps)
}

async function ficheAide (res, id) {
  if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Ticket invalide' })
  const r = await AIDE.lireFiche(supabase, id)
  if (!r.ok) return res.status(503).json({ error: 'Ticket illisible' })
  if (!r.fiche) return res.status(404).json({ error: 'Ticket introuvable' })
  return res.status(200).json({ fiche: r.fiche })
}

async function actionAide (req, res, action) {
  const corps = req.body || {}
  const id = String(corps.ticket || '')
  if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Ticket invalide' })
  const r = action === 'aide_repondre'
    ? await AIDE.repondre(supabase, { id, texte: corps.texte })
    : await AIDE.regler(supabase, { id })
  if (!r.ok) return res.status(r.statut || 503).json({ error: r.erreur || 'Action impossible' })
  return res.status(200).json(r)
}

// ─── « Voir » : le compte existe-t-il ? ─────────────────────────────────────
//
// La page ne pose la lecture admin qu'apres ce OUI. Le serveur n'en garde
// aucune trace : la lecture du compte est ensuite gardee requete par requete
// par lib/require-permission.js.
async function voir (req, res, fondateur) {
  const compte = String((req.body || {}).compte || '').trim().toLowerCase()
  if (!UUID_RE.test(compte)) return res.status(400).json({ error: 'Compte invalide' })
  if (compte === String(fondateur.id).toLowerCase()) return res.status(200).json({ ok: true, propre: true })

  // `limit(2)` et pas `maybeSingle()` : deux profils titulaires sur un compte
  // feraient echouer la lecture en « panne » ; on le dit plutot.
  const { data, error } = await supabase
    .from('profiles')
    .select('account_user_id, first_name, last_name, email')
    .eq('account_user_id', compte)
    .eq('is_owner', true)
    .limit(2)
  if (error) {
    console.error('[admin] voir : profil illisible', error.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const lignes = data || []
  if (!lignes.length) return res.status(404).json({ error: 'Compte introuvable' })
  if (lignes.length > 1) return res.status(409).json({ error: 'Compte ambigu : deux profils titulaires' })
  const t = lignes[0]
  console.log(`[admin] lecture admin demandee sur le compte ${compte.slice(0, 8)}`)
  return res.status(200).json({
    ok: true,
    compte: String(t.account_user_id),
    nom: [t.first_name, t.last_name].map(x => String(x || '').trim()).filter(Boolean).join(' ') || null,
    email: t.email || null
  })
}

// ═══════════════════════════════════════════════════════════════════════════
// /api/connaissance-suggestions — « Suggérer depuis mes conversations »
// Spec : docs/specs/spec-pages-v5-analyse.md (lot 3 du passage des pages en
// V5 : l'Analyse historique entre dans la Base de connaissance).
//
// POST { bien: <référence du logement> }
//   -> { ok: true, lus: { messages, conversations, mois }, sujets, suggestions }
//
// ⚠ RIEN N'EST ÉCRIT. Les suggestions vont à l'écran ; l'hôte coche, corrige,
// et « Ajouter » passe par le writer UNIQUE de la base
// (`api/ecran/connaissance.js`, action `enregistrer`).
//
// ⚠ CE QUE LA PAGE REMPLACÉE FAISAIT, ET NE FAIT PLUS : elle lisait la liste
// des biens chez Beds24 en direct (vide pour un hôte Channex), l'ancienne
// table `conversations` (50 échanges de l'ancien agent), et écrivait
// `knowledge` depuis le navigateur. Ici : les messages du CŒUR, tous canaux,
// lus par le serveur ; le logement résolu dans les biens du compte.
//
// Refus parlants, jamais silencieux :
//  - 403 : pas titulaire du compte (AVANT toute lecture) ; logement hors du
//          compte ou archivé ;
//  - 400 : logement non désigné ;
//  - 409 base_trop_grande : plus de réponses prêtes qu'on ne sait en montrer
//          entières — on ne propose rien sur une base lue en partie ;
//  - 429 plafond : 3 analyses de ce logement sur 24 h (décision de Thierry) ;
//  - 502 ia_indisponible : le modèle n'a pas répondu, ou rien de lisible.
// Aucun message sur 12 mois : 200 avec zéro lu, et AUCUN appel au modèle (le
// plafond n'est pas entamé).
// ═══════════════════════════════════════════════════════════════════════════

const { createClient } = require('@supabase/supabase-js')
const { contexteDEcran } = require('../lib/require-permission')
const { estTitulaireDuCompte } = require('../lib/permissions')
const { colonneAbsente } = require('../lib/colonne-absente')
const { anthropic } = require('../lib/cron-shared')
const { avecContexteIA } = require('../lib/ia/journal')
const { modeleConfigure, requeteClassification } = require('../lib/cron-classify')
const { BALISES, etiquetteDe } = require('../lib/balises')
const S = require('../lib/connaissance-suggestions')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

// Les pages de lecture : bien sous les 1000 lignes que PostgREST rend SANS
// erreur. Les messages se lisent par tranches jusqu'à la borne du module.
const PAGE = 200
// Les identifiants de séjour passent dans l'URL (`.in`) : par paquets, pour
// rester sous la longueur d'URL admise (le mur décrit dans api/calendar.js).
const PAQUET_RESAS = 50
// La réponse du modèle porte jusqu'à huit textes complets : le défaut de
// `requeteClassification` (1000 jetons pour Haiku) les couperait.
const JETONS_REPONSE = 3000
// ⚠ L'APPEL AU MODÈLE S'ARRÊTE AVANT LA FONCTION (60 s, vercel.json), ET SANS
// NOUVELLE TENTATIVE (relecture 1, constat 1). Le client attend sinon jusqu'à
// 10 minutes et retente deux fois : coupée par Vercel avant d'avoir écrit son
// journal, la fonction aurait consommé un appel que le plafond ne compte pas.
// Ici l'échec revient à temps, et l'enveloppe le journalise (lib/ia/journal.js).
const OPTIONS_IA = { timeout: 45000, maxRetries: 0 }

// Le texte de la réponse du modèle (rend null si rien d'exploitable).
const jsonDe = S.jsonDe

module.exports = async (req, res) => {
  const t0 = Date.now()
  const compteur = { n: 0 }
  const timing = () => {
    try { res.setHeader('Server-Timing', `db;desc="${compteur.n} requêtes";dur=${Date.now() - t0}`) } catch (_) { /* un en-tête ne casse pas une réponse */ }
  }
  // ⚠ L'EN-TÊTE PRIVÉ EST POSÉ PAR LA GARDE, AVANT TOUT REFUS — le 405 compris
  // (dette 90).
  const garde = await contexteDEcran(req, res)
  if (!garde.ok) return
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Méthode non autorisée' })
  }
  const { accountUserId, contexte } = garde
  // ⚠ TITULAIRE SEUL, ET AVANT TOUTE LECTURE : toute la Base l'est (dette 68),
  // et les conversations montrent les échanges de l'hôte avec ses voyageurs.
  if (!estTitulaireDuCompte(contexte)) {
    return res.status(403).json({ error: 'Réservé au titulaire du compte' })
  }

  try {
    const ref = String((req.body || {}).bien || '').trim()
    if (!ref) return res.status(400).json({ error: 'Logement non désigné' })

    // ─── Le logement, dans les biens DU COMPTE, archivés exclus ───────────
    const { data: biens, error: eB } = await supabase.from('properties')
      .select('id, name, address, provider_property_id')
      .eq('user_id', accountUserId).eq('provider_property_id', ref).is('archive_le', null)
      .limit(1)
    compteur.n++
    if (eB) throw new Error(eB.message)
    const bien = (biens || [])[0]
    if (!bien) return res.status(403).json({ error: 'Logement hors de votre compte' })

    // ─── Le plafond : 3 analyses de ce logement sur 24 h ──────────────────
    // Lecture impossible : on n'appelle pas — on ne sait pas si le plafond est
    // atteint, et un appel de trop se paie.
    // ⚠ LIMITE CONNUE, DETTE 201 (décision de Thierry du 14 décembre
    // 2026) : la ligne du journal s'écrit APRÈS la réponse du modèle, donc des
    // analyses lancées en même temps (deux onglets) passent toutes la garde.
    // Le coût d'un dépassement est de quelques centimes ; un plafond strict
    // demande une réservation atomique en base (migration).
    const { data: recents, error: eJ } = await supabase.from('ia_appels').select('id')
      .eq('fonction', S.FONCTION_IA).eq('user_id', accountUserId).eq('property_id', ref)
      .gte('created_at', new Date(Date.now() - S.FENETRE_MS).toISOString())
      .limit(S.PLAFOND)
    compteur.n++
    if (eJ) { timing(); return res.status(503).json({ error: 'Lecture impossible' }) }
    if ((recents || []).length >= S.PLAFOND) {
      timing()
      return res.status(429).json({ error: 'plafond', message: `Ce logement a déjà été analysé ${S.PLAFOND} fois en 24 h : réessayez demain.` })
    }

    // ─── Les lectures, en parallèle ───────────────────────────────────────
    const depuis = new Date()
    depuis.setMonth(depuis.getMonth() - S.MOIS)
    const [messages, base] = await Promise.all([
      messagesDuBien(accountUserId, ref, depuis.toISOString(), compteur),
      baseDuBien(accountUserId, ref, compteur)
    ])
    if (base.trop) {
      timing()
      return res.status(409).json({ error: 'base_trop_grande', message: 'Ce logement a trop de réponses prêtes pour être analysé en une fois.' })
    }

    const vide = () => {
      timing()
      return res.status(200).json({ ok: true, lus: { messages: 0, conversations: 0, mois: S.MOIS }, sujets: [], suggestions: [] })
    }
    if (!messages.length) return vide()

    // Les noms des voyageurs de CES séjours : pour anonymiser ce qui part au
    // modèle, et pour signaler un nom dans ce qui en revient. Jamais envoyés.
    // Les infos du logement et l'adresse : remplacées par leur balise avant
    // l'envoi (relecture 1, constat 5), cherchées dans ce qui revient.
    const nomsParResa = await nomsDesSejours(accountUserId, ref, messages, compteur)
    const faits = [...base.faits, { cle: 'adresse', valeur: bien.address }]
    const { texte, lus } = S.conversationsPourLeModele(messages, nomsParResa, faits)
    // Tout ce qui a été lu venait de séjours sans voyageur connu : rien ne
    // part, et le plafond n'est pas entamé.
    if (!lus.messages) return vide()

    const balises = Object.keys(BALISES).map(cle => ({ cle, libelle: etiquetteDe(cle) }))
    const prompt = S.promptSuggestions({ conversations: texte, existantes: base.montrees, bienNom: bien.name, balises })
    // La longueur de la REPONSE passe a la requete : la marge du raisonnement
    // s'y ajoute (review du lot Haiku 5.5, constat 2).
    const requete = requeteClassification(prompt, modeleConfigure(), JETONS_REPONSE)

    let brut
    try {
      const reponse = await avecContexteIA({ fonction: S.FONCTION_IA, userId: accountUserId, propertyId: ref, bookingId: null },
        () => anthropic.messages.create(requete, OPTIONS_IA))
      brut = jsonDe(reponse)
    } catch (err) {
      console.error('[connaissance-suggestions] appel IA en echec', err && err.message)
      timing()
      return res.status(502).json({ error: 'ia_indisponible', message: 'L’assistant n’a pas pu répondre, réessayez.' })
    }
    if (!brut) {
      timing()
      return res.status(502).json({ error: 'ia_indisponible', message: 'L’assistant n’a rien proposé de lisible, réessayez.' })
    }

    const tousLesNoms = [...nomsParResa.values()].flat()
    const { sujets, suggestions } = S.suggestionsDe(brut, {
      existantes: base.montrees, sujetsReserves: base.reserves, noms: tousLesNoms, faits
    })
    timing()
    return res.status(200).json({ ok: true, lus: { ...lus, mois: S.MOIS }, sujets, suggestions })
  } catch (err) {
    console.error('[connaissance-suggestions] exception', err && err.message)
    timing()
    return res.status(500).json({ error: 'Erreur interne' })
  }
}

/**
 * Les messages du logement sur la période, du plus récent au plus ancien,
 * par tranches, jusqu'à la borne du module. Les messages programmés (`auto`)
 * et du système ne sont pas lus : ce sont les modèles de l'hôte, pas ses
 * conversations. Les demandes d'avant réservation (`booking_id` vide) non
 * plus : leur voyageur n'a pas de nom connu (décision de Thierry du
 * 14 décembre 2026).
 *
 * ⚠ LA DATE EST CELLE DE L'ÉCHANGE (`sent_at`), PAS CELLE DE L'INSERTION
 * (relecture 1, constat 2) : l'import d'historique écrit le vrai `sent_at` du
 * canal, et `created_at` y vaut le jour de l'import — la fenêtre de 12 mois
 * laissait entrer des années d'historique, et les « plus récents » étaient les
 * derniers importés. `sent_at` est toujours rempli (lib/record-message.js), et
 * indexé avec le compte (`messages_user_sent_idx`).
 */
async function messagesDuBien (compte, ref, depuis, compteur) {
  const acc = []
  for (let debut = 0; acc.length < S.MAX_MESSAGES; debut += PAGE) {
    const { data, error } = await supabase.from('messages')
      .select('booking_id, sender, body, sent_at')
      .eq('user_id', compte).eq('property_id', ref).eq('kind', 'message')
      .in('sender', ['guest', 'host', 'ai'])
      .not('booking_id', 'is', null)
      .gte('sent_at', depuis)
      .order('sent_at', { ascending: false }).order('id', { ascending: true })
      .range(debut, debut + PAGE - 1)
    compteur.n++
    if (error) throw new Error(error.message)
    acc.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return acc.slice(0, S.MAX_MESSAGES)
}

/**
 * La base du logement : les réponses prêtes MONTRÉES au modèle (lisibles par
 * l'IA, assez courtes pour être montrées entières), les sujets RÉSERVÉS (les
 * autres), et les valeurs des infos du logement (pour le contrôle seulement).
 * Par curseur sur `id`. Plus de réponses que la borne : `{ trop: true }`.
 */
async function baseDuBien (compte, ref, compteur) {
  const lire = async (colonnes) => {
    const acc = []
    let apres = null
    for (;;) {
      let q = supabase.from('knowledge').select(colonnes)
        .eq('user_id', compte).eq('property_id', ref)
        .order('id').limit(PAGE)
      if (apres != null) q = q.gt('id', apres)
      const { data, error } = await q
      compteur.n++
      if (error) return { error }
      acc.push(...(data || []))
      if (acc.filter(l => l.type === 'faq').length > S.MAX_REPONSES_LUES) return { trop: true }
      if (!data || data.length < PAGE) return { lignes: acc }
      apres = data[data.length - 1].id
    }
  }
  // ⚠ LA COLONNE `lisible_par_ia` PEUT MANQUER (migration de la Base V5 non
  // passée) : toutes les réponses sont alors lisibles, comme avant la Base V5.
  let r = await lire('id, type, key, value, lisible_par_ia')
  if (r.error && colonneAbsente(r.error)) r = await lire('id, type, key, value')
  if (r.error) throw new Error(r.error.message)
  if (r.trop) return { trop: true }
  const montrees = []
  const reserves = []
  const faits = []
  for (const l of r.lignes) {
    if (l.type === 'fixed') { faits.push({ cle: l.key, valeur: l.value }); continue }
    if (l.type !== 'faq') continue
    const texte = String(l.value || '')
    if (l.lisible_par_ia === false || texte.length > S.MAX_TEXTE_EXISTANT) reserves.push(l.key)
    else montrees.push({ id: l.id, sujet: l.key, texte })
  }
  return { montrees, reserves, faits }
}

/**
 * Le prénom et le nom du voyageur de chaque séjour lu. Par paquets
 * d'identifiants. ⚠ UNE LECTURE EN ÉCHEC ARRÊTE L'ANALYSE (500) : sans les
 * noms, l'anonymisation ne peut pas se faire, et un nom de voyageur ne part
 * pas au modèle par défaut de lecture.
 * Un séjour absent du cœur (`bookings_snapshot`), ou sans nom, n'a pas de nom
 * à retirer : ses messages ne partent pas (`conversationsPourLeModele`).
 */
async function nomsDesSejours (compte, ref, messages, compteur) {
  const ids = [...new Set(messages.map(m => m.booking_id).filter(x => x != null && x !== '').map(String))]
  const noms = new Map()
  for (let i = 0; i < ids.length; i += PAQUET_RESAS) {
    const paquet = ids.slice(i, i + PAQUET_RESAS)
    const { data, error } = await supabase.from('bookings_snapshot')
      .select('booking_id, prenom:snapshot->>firstName, nom:snapshot->>lastName')
      .eq('user_id', compte).eq('property_id', ref).in('booking_id', paquet)
      .limit(PAQUET_RESAS * 2)
    compteur.n++
    if (error) throw new Error(error.message)
    for (const s of data || []) {
      noms.set(String(s.booking_id), [s.prenom, s.nom].map(x => String(x || '').trim()).filter(Boolean))
    }
  }
  return noms
}

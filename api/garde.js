// api/garde.js — QUI EST DE GARDE, JOUR PAR JOUR (lot 3.4).
// DOC : docs/kb/menage.md (modif = MEME COMMIT)
//
// L'ecran « Planning de garde » (apps/menages/garde.html) : pour chaque jour et
// chaque bien, qui porte, qui remplace, et le menage pose dessus s'il y en a un.
//
// ⚠ LA GARDE EST CALCULEE ICI, JAMAIS STOCKEE (§12.2). Cet endpoint appelle
// `planningDeGarde` — la meme brique pure que le moteur d'assignation. Recopier
// sa regle cote ecran, c'etait garantir que les deux divergent : l'hote aurait
// lu un planning qui ne dit pas ce que le cron fait.
//
// ⚠ POURQUOI UN ENDPOINT SEPARE de `/api/menages`. Celui-la porte deja les
// biens, les reservations, les menages, l'annuaire et les liaisons ; y greffer le
// calcul de garde en aurait fait le point de contention de toute l'app, alors
// qu'un seul ecran en a besoin.
//
// DROITS — deux niveaux, et ils ne recouvrent pas la meme chose :
//   `menages: read`      -> voir la couverture (qui est couvert, ou il manque
//                           quelqu'un). C'est la garde d'entree.
//   `prestataires: read` -> voir les PRENOMS. Sans ce droit, l'ecran dit
//                           « quelqu'un » / « personne » : un proprietaire
//                           delegue voit que son bien est couvert, sans
//                           l'identite du personnel de menage.
//   `avis: read`         -> le RETOUR DE PROPRETE DU SEJOUR, sur les menages
//                           deja passes dont l'avis est rattache. Il vient des
//                           avis voyageurs, qui ont leur propre domaine.
//
// ⚠ AUCUN COMPTEUR GLOBAL DE PERSONNE ICI (decision du product owner,
// 4 septembre 2026). Les pouces d'une prestataire — son ratio de proprete —
// avaient ete poses a cote de son prenom : c'est la fiche QUALITE d'une
// personne, pas l'ecran des menages. Ils vivent sur /avis et dans sa PWA. Ce
// qu'on montre ici est attache a UN MENAGE : ce que le voyageur a dit de CE
// sejour-la, une fois qu'il est passe.

const { createClient } = require('@supabase/supabase-js')
const { requirePermission, verifierSession } = require('../lib/require-permission')
const { refsDuPerimetre, filtrePerimetreSql, peutLire } = require('../lib/permissions')
const { planningDeGarde } = require('../lib/cleaning/garde')
const { chargerLiaisons, chargerDisponibilites, chargerRefus,
        dansLaFenetreDeProposition, proposeesDe } = require('../lib/cleaning/assign')
const { cacheALaPorteuse, aBesoinDuMoteur, quelquUnAuDessusAValider,
        tourQuePoseraitLeMoteur } = require('../lib/cleaning/cache-a-la-porteuse')
const { extraitVerifie } = require('../lib/extrait-verifie')
const { colonneAbsente } = require('../lib/colonne-absente')
const menageHote = require('../lib/cleaning/menage-hote')
const { archivesEpuisees } = require('../lib/biens-vivants')
const { isActiveStatus } = require('../lib/bookings-snapshot-status')
const traductionAvis = require('../lib/avis/traduction')
const { etoilesProprete } = require('../lib/avis/etoiles-proprete')
const controle = require('../lib/cleaning/controle')
const periodiques = require('../lib/cleaning/periodiques')
let repliTraductionDit = false

// ⚠ UNE VALIDATION NE VAUT QUE POUR QUI L'A POSEE. Un menage change de main —
// l'hote reassigne, une collegue accepte, le moteur pose une remplacante apres
// un refus — et le `vu_le` de la precedente restait colle au menage : l'hote
// lisait « A jour » sur quelqu'un qui n'avait jamais rien lu (constat de la
// revue de 20fb83d). `vu_par` ABSENT fait retomber sur `vu_le` seul, soit
// l'ancien comportement, jamais une panne.
function valideParLaPorteuse (m) {
  if (!m || !m.vu_le) return null
  if (!('vu_par' in m)) return m.vu_le || null
  if (!m.provider_id) return null
  return String(m.vu_par || '') === String(m.provider_id) ? m.vu_le : null
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

// ⚠ FENETRE BORNEE A 92 JOURS PAR REQUETE — le meme plafond que
// `planningDeGarde`, qui fait tourner la recurrence RRULE par (personne, jour).
// Ce n'est PAS un plafond d'ecran : depuis la recette du 13 octobre 2026, la
// page Menages V5 propose jusqu'a 12 mois et lit alors par TRANCHES de 92
// jours. Le plafond borne le COUT UNITAIRE d'une requete (et d'une URL
// bricolee) : une fenetre d'un an se paie en quatre requetes visibles, jamais
// en une requete silencieusement enorme.
const MAX_JOURS = 92
const LOT_MENAGES = 500
const LOT_BIENS = 200
// Identifiants de menages par lecture d'avis : un UUID pese ~37 octets en query
// string, les passerelles coupent vers 8 Ko.
const LOT_IDS_AVIS = 100

const JOUR_RE = /^\d{4}-\d{2}-\d{2}$/

// ⚠ « PRIVE DES QU'IL N'EST PAS CERTAINEMENT PUBLIC » — meme regle, meme raison
// et meme code que `api/menages-public.js`. Un `content_private.includes(...)`
// ratait un cas reel : un extrait qui commence dans le public et finit dans le
// prive n'etait retrouve dans aucun des deux, et sortait comme public.
function extraitEstPrive (a) {
  const extrait = a && a.ai_clean_excerpt
  if (!extrait) return false
  if (!a.content_private) return false
  if (extraitVerifie(a.content_private, extrait)) return true
  if (a.content_public && extraitVerifie(a.content_public, extrait)) return false
  return true
}

// ⚠ « PASSE » SE JUGE EN HEURE DE PARIS. En UTC, entre minuit et 2 h du matin
// l'ete, le depart du jour compte encore pour demain : on afficherait un retour
// sur un sejour qui, pour l'hote, n'est pas termine.
function todayEnParis () {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date())
}

// Les jours de la fenetre, bornes comprises. ⚠ A MIDI UTC : ajouter 24 h a un
// minuit local traverse un changement d'heure et rend deux fois le meme jour.
function joursEntre (du, au) {
  const d = Date.parse(`${du}T12:00:00Z`)
  const f = Date.parse(`${au}T12:00:00Z`)
  if (Number.isNaN(d) || Number.isNaN(f) || f < d) return null
  const jours = []
  for (let t = d; t <= f; t += 86400000) {
    jours.push(new Date(t).toISOString().slice(0, 10))
    if (jours.length > MAX_JOURS) return null
  }
  return jours
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Méthode non autorisée' })

  const appelant = await verifierSession(req, res)
  if (!appelant) return

  const garde = await requirePermission(req, res, {
    domaine: 'menages', niveau: 'read', userId: appelant, compteDelegue: true })
  if (!garde.ok) return
  const userId = garde.accountUserId

  const du = String(req.query.du || '')
  const au = String(req.query.au || '')
  if (!JOUR_RE.test(du) || !JOUR_RE.test(au)) {
    return res.status(400).json({ error: 'Fenêtre invalide' })
  }
  const jours = joursEntre(du, au)
  // ⚠ On REFUSE plutot que de tronquer : un ecran qui affiche six jours sur sept
  // sans le dire laisse croire que le septieme n'a pas de menage.
  if (!jours) return res.status(400).json({ error: `Fenêtre invalide (max ${MAX_JOURS} jours)` })

  // Les prenoms sont un droit A PART : voir la couverture n'est pas voir qui
  // compose l'equipe.
  const avecNoms = peutLire(garde.contexte, 'prestataires', null)
  const avecAvis = peutLire(garde.contexte, 'avis', null)

  try {
    // ===== LES BIENS DU PERIMETRE =====
    const filtreRef = filtrePerimetreSql(refsDuPerimetre(garde.contexte), 'provider_property_id')
    if (filtreRef === '') return res.status(200).json({ jours, biens: [], garde: [], menages: [], avec_noms: avecNoms, avec_avis: avecNoms && avecAvis, tronque: false, trous: [] })

    let qProps = supabase.from('properties')
      .select('provider_property_id, name, photo_url, provider, archive_le')
      .eq('user_id', userId).not('provider_property_id', 'is', null)
    if (filtreRef) qProps = qProps.or(filtreRef)
    const { data: propRows, error: errProps } = await qProps
      .order('name', { ascending: true }).limit(LOT_BIENS)
    if (errProps) {
      console.error('[garde] lecture biens echec', errProps.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    // ⚠ UN BIEN ARCHIVE RESTE AU PLANNING JUSQU'A SON DERNIER DEPART, et pas
    // au-dela — constat 5 de la revue du 7 novembre 2026 : cet ecran (la bulle
    // « A traiter » et le calendrier de garde de `pages/menages.html`) ne
    // filtrait AUCUN archivage, donc un bien range y restait sans limite de
    // temps, et en « sans personnel » s'il gardait des liaisons. La regle est
    // celle de `api/menages.js` et de l'app prestataire : `archivesEpuisees`,
    // en un seul exemplaire (decision de Thierry du 3 novembre 2026).
    // ⚠ LES DEPARTS VIENNENT DES RESERVATIONS, PAS DE LA FENETRE AFFICHEE : un
    // depart dans trois semaines garde le bien, meme sur une vue d'une semaine.
    // Et pas des menages : apres l'archivage, la synchro ne les touche plus.
    // ⚠ UNE LECTURE RATEE OU TRONQUEE NE RETIRE RIEN : un bien de trop au
    // planning vaut mieux qu'un menage a faire qui disparait.
    let epuises = new Set()
    const archivesLus = (propRows || []).filter(p => p.archive_le)
    if (archivesLus.length) {
      const aujourdhui = new Date().toISOString().slice(0, 10)
      // ⚠ UN MENAGE DE L'HOTE A VENIR GARDE SON BIEN, COMME UN DEPART (review 1
      // du lot menage-sans-reservation, constat 7) — la meme regle que la page
      // de la prestataire (`api/menages-public.js`). Sans lui, un bien archive
      // sans plus aucune reservation quittait le planning de l'hote, qui ne
      // pouvait plus ni modifier ni supprimer un controle que la prestataire
      // voyait toujours. Une panne ou un lot plein : on ne retire rien.
      // ⚠ LES DEUX LECTURES EN PARALLELE (review 2, constat 5) : elles sont
      // independantes, et la regle d'ecran le demande.
      const refsArchives = archivesLus.map(p => String(p.provider_property_id))
      const [{ data: resas, error: eResas }, { data: menagesHote, error: eHote }] = await Promise.all([
        supabase.from('bookings_snapshot')
          .select('property_id, snapshot')
          .eq('user_id', userId)
          .in('property_id', refsArchives)
          .gte('snapshot->>departure', aujourdhui)
          .limit(LOT_MENAGES),
        supabase.from('menages')
          .select('property_id, booking_id, departure_date')
          .eq('user_id', userId)
          .in('property_id', refsArchives)
          .like('booking_id', `${menageHote.PREFIXE}%`)
          .neq('status', 'cancelled')
          .gte('departure_date', aujourdhui)
          .limit(LOT_MENAGES)
      ])
      if (eHote) console.error('[garde] lecture des menages de l hote des biens archives echec', eHote.message)
      if (eResas) console.error('[garde] lecture des departs des biens archives echec', eResas.message)
      else if (!eHote && (resas || []).length < LOT_MENAGES && (menagesHote || []).length < LOT_MENAGES) {
        const providerDe = new Map(archivesLus.map(p => [String(p.provider_property_id), p.provider || null]))
        const departs = {}
        for (const r of (resas || [])) {
          const cle = String(r.property_id)
          if (!r.snapshot || !r.snapshot.departure) continue
          if (!isActiveStatus(r.snapshot, providerDe.get(cle))) continue
          ;(departs[cle] = departs[cle] || []).push(String(r.snapshot.departure))
        }
        for (const m of (menagesHote || [])) {
          const cle = String(m.property_id)
          ;(departs[cle] = departs[cle] || []).push(String(m.departure_date).slice(0, 10))
        }
        epuises = archivesEpuisees({
          biens: archivesLus.map(p => ({ cle: String(p.provider_property_id), archive_le: p.archive_le })),
          departs,
          aujourdhui
        })
      }
    }
    const biens = (propRows || []).filter(p => !epuises.has(String(p.provider_property_id))).map(p => ({
      id: String(p.provider_property_id), name: p.name || `Bien ${p.provider_property_id}`,
      // La photo de couverture (lot photos) : l'ecran V5 l'affiche en tete de
      // bloc, repli initiales cote client. `null` est une absence, pas une panne.
      photo: p.photo_url || null
    }))
    // ⚠ UNE TRONCATURE SE DIT. Elle efface precisement ce que cet ecran existe
    // pour montrer : un menage hors du lot rend son jour « sans menage », donc
    // gris au lieu de rouge — l'alerte devient un silence.
    const tronqueBiens = (propRows || []).length >= LOT_BIENS
    if (!biens.length) return res.status(200).json({ jours, biens: [], garde: [], menages: [], avec_noms: avecNoms, avec_avis: avecNoms && avecAvis, tronque: false, trous: [] })

    // ===== LE CONTEXTE DE GARDE =====
    // ⚠ UNE PANNE COUPE. Rendre une garde calculee sur des liaisons ou des
    // disponibilites partielles afficherait « personne » sur des jours couverts —
    // ou l'inverse, quelqu'un qui est en conge. Un ecran faux est pire qu'un
    // ecran en panne : celui-la, on le rouvre.
    let liaisonsParBien, dispos
    try {
      liaisonsParBien = await chargerLiaisons(supabase,
        biens.map(b => ({ userId, propertyId: b.id })))
      dispos = await chargerDisponibilites(supabase, [userId], { du, au })
    } catch (e) {
      console.error('[garde]', e.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }

    const planning = planningDeGarde({
      du, au,
      biens: biens.map(b => ({
        userId, propertyId: b.id,
        liaisons: liaisonsParBien.get(`${userId}|${b.id}`) || [],
        regles: dispos.regles, exceptions: dispos.exceptions, conges: dispos.conges
      }))
    })

    // ===== LES MENAGES POSES DESSUS =====
    //
    // ⚠ `vu_le` EST DEMANDE A PART, ET SON ABSENCE NE COUPE RIEN (constat de la
    // revue de 20fb83d). C'est la MEME faute qu'au commit ac28b1f, ou
    // `pwa_vue_le` avait ete groupe avec `visibility_days` : tant que la
    // migration n'est pas collee, le select ENTIER echoue en 42703, et cet
    // endpoint rend 503 — bulle, calendrier de garde et fiche prestataire morts
    // pour l'hote, entre le push et le geste manuel de Thierry. Une colonne
    // neuve ne doit jamais pouvoir emporter les colonnes qui marchaient.
    // ⚠ ET LE REPLI SE TAIT PROPREMENT : sans `vuLe`, `nonVuPar` rend `null`
    // pour la porteuse (c'est exactement a cela que sert son `undefined`), donc
    // l'alerte « Non valide » disparait au lieu d'accuser tout le monde.
    // `assigned_by` : la regle « cache a la porteuse » (spec menages-rang-et-vu §2).
    const COLONNES_MENAGE = 'id, property_id, booking_id, departure_date, status, provider_id, offered_to, proposee_a, offer_expires_at, assignment_reason, offered_at, accepted_at, assigned_by, assignment_mode'
    const lireMenages = (colonnes) => supabase.from('menages')
      .select(colonnes)
      .eq('user_id', userId)
      .in('property_id', biens.map(b => b.id))
      .gte('departure_date', du).lte('departure_date', au)
      // ⚠ Un menage ANNULE n'a plus d'objet : l'afficher ferait chercher a l'hote
      // une reservation qui n'existe plus.
      .neq('status', 'cancelled')
      .order('departure_date', { ascending: true })
      .limit(LOT_MENAGES)
    // ⚠ LES DEUX COLONNES ENSEMBLE, et c'est voulu : sans `vu_par`, une
    // validation ne peut pas etre rattachee a quelqu'un, et le repli doit
    // alors se taire ENTIEREMENT plutot que de servir une date dont on ne sait
    // pas de qui elle est.
    // ⚠ `type` (menage de l'hote, migration 2026-12-03) se degrade A PART et
    // EN PREMIER : la colonne la plus recente ne doit pas emporter « Vu ».
    // Sans elle, un menage de l'hote ne peut pas exister (sa creation l'ecrit).
    let { data: menagesRows, error: errMen } = await lireMenages(`${COLONNES_MENAGE}, type, vu_le, vu_par`)
    if (errMen && colonneAbsente(errMen)) {
      console.warn('[garde] menages.type absente : migration 2026-12-03-menages-sans-reservation non appliquee')
      ;({ data: menagesRows, error: errMen } = await lireMenages(`${COLONNES_MENAGE}, vu_le, vu_par`))
    }
    if (errMen && colonneAbsente(errMen)) {
      console.warn('[garde] menages.vu_le / vu_par absente : migrations 2026-10-14-menage-vu-le et -vu-par non appliquees')
      ;({ data: menagesRows, error: errMen } = await lireMenages(COLONNES_MENAGE))
    }
    if (errMen) {
      console.error('[garde] lecture menages echec', errMen.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }

    // ===== LES NOTES DE L'HOTE (fiche menage, etape 3) =====
    // ⚠ SANS ELLES, LA FICHE EFFACERAIT. Elle ouvre un champ de note ; s'il
    // s'affiche vide alors qu'une consigne existe, le premier enregistrement
    // la remplace par du vide — et la prestataire perd « le code a change ».
    // Best-effort : sans note, l'ecran reste juste (champ vide, visible).
    // ⚠ `updated_at` SORT AVEC LA NOTE : une consigne changee apres la
    // derniere ouverture de sa page est exactement ce que l'alerte « Pas vu »
    // doit attraper (« le code de la boite a change » ecrit hier soir).
    const notes = {}
    const notesLe = {}
    let notesLues = true
    if ((menagesRows || []).length) {
      const { data: notesRows, error: eN } = await supabase.from('menage_comments')
        .select('booking_id, departure_date, comment, updated_at')
        .eq('user_id', userId)
        .in('booking_id', [...new Set(menagesRows.map(m => String(m.booking_id)))])
        .limit(LOT_MENAGES)
      // ⚠ UNE NOTE ILLISIBLE SE DIT. « Best-effort » n'allait pas ici : la
      // fiche ouvre un champ pre-rempli, donc un champ vide sur une consigne
      // existante se fait ECRASER au premier enregistrement. L'ecran coupe le
      // champ et le dit (revue de 6822e47).
      if (eN) { console.error('[garde] lecture notes echec', eN.message); notesLues = false }
      if ((notesRows || []).length >= LOT_MENAGES) notesLues = false
      for (const n of (notesRows || [])) {
        const cle = `${String(n.booking_id)}|${String(n.departure_date).slice(0, 10)}`
        notes[cle] = n.comment || ''
        // Une note vide a bien ete ECRITE a cette date (l'hote l'a effacee) :
        // c'est un changement, et il compte comme les autres.
        notesLe[cle] = n.updated_at || null
      }
    }

    // ===== LES MENAGES FAITS (verite serveur `menage_done`, lot Menages V5 D1) =====
    // ⚠ Best-effort : sans cette lecture, le planning reste JUSTE — un menage
    // fait redevient « a faire » a l'ecran, defaut visible et sans danger.
    // C'est la difference avec les liaisons, dont l'absence rendrait la garde
    // fausse. Le writer de la table est `lib/cleaning/menage-fait.js`, par
    // lequel passent la PWA et l'ecran de l'hote (un writer par domaine, deux
    // portes gardees chacune de son cote).
    const faits = new Set()
    const detailFait = {}
    let tronqueFaits = false
    if ((menagesRows || []).length) {
      const { data: doneRows, error: errDone } = await supabase.from('menage_done')
        .select('property_id, booking_id, departure_date, done_at, done_by_token')
        .eq('user_id', userId)
        .in('booking_id', [...new Set(menagesRows.map(m => String(m.booking_id)))])
        .limit(LOT_MENAGES)
      if (errDone) console.error('[garde] lecture menage_done echec', errDone.message)
      // ⚠ UNE TRONCATURE SE DIT — celle-ci aussi (revue de 4235a21) : au-delà
      // du lot, des menages FAITS redeviendraient « a faire » sans bandeau.
      tronqueFaits = (doneRows || []).length >= LOT_MENAGES
      for (const d of (doneRows || [])) {
        const cle = `${String(d.property_id)}|${String(d.booking_id)}|${String(d.departure_date).slice(0, 10)}`
        faits.add(cle)
        // ⚠ `done_by_token` NE SORT PAS : c'est le secret d'acces de la
        // prestataire. On n'en garde que la REPONSE a « est-ce elle qui a
        // marque ? », que la fiche affiche en toutes lettres.
        detailFait[cle] = { quand: d.done_at || null, parElle: !!d.done_by_token }
      }
    }

    // ===== L'ANNUAIRE, ET LES POUCES =====
    const prenoms = {}
    let prestataires = []
    // « Vue il y a … » : l'instant de sa derniere synchro serveur reussie, par
    // PERSONNE. Writer unique : le GET planning de api/menages-public.js.
    const vues = {}
    let vuesLues = false
    if (avecNoms) {
      const { data: pr, error: errPr } = await supabase.from('profiles')
        .select('id, first_name, active, pwa_token')
        .eq('account_user_id', userId).eq('access_mode', 'lien')
      // ⚠ Une panne ici ne coupe PAS l'ecran : sans prenoms, il reste juste et
      // lisible (« quelqu'un »). C'est la difference avec les liaisons, dont
      // l'absence rendrait la garde FAUSSE.
      if (errPr) console.error('[garde] lecture annuaire echec', errPr.message)
      for (const p of (pr || [])) prenoms[p.id] = { prenom: p.first_name, actif: p.active !== false }
      // ⚠ L'ANNUAIRE EST DEJA LU : on l'EXPOSE, pour que l'ecran puisse offrir
      // « changer la prestataire » sans une requete de plus. Les DESACTIVEES
      // en sont exclues — on ne propose pas d'assigner quelqu'un qui n'est
      // plus dans l'equipe. Rien ne sort sans `prestataires: read`.
      // ⚠ AUCUNE COORDONNEE NE SORT D'ICI, et le test le garde. Cet ecran
      // repond a « qui est de garde », pas a « comment la joindre » : le
      // numero de l'alerte « Pas vu » vient de `/api/menages?equipe=1`, dont
      // l'objet EST les personnes. Un meme droit ne justifie pas de servir une
      // donnee par deux portes.
      prestataires = (pr || []).filter(p => p.active !== false)
        .map(p => ({ id: p.id, prenom: p.first_name }))
        .sort((a, b) => String(a.prenom || '').localeCompare(String(b.prenom || '')))

      // ⚠ LE JETON NE SORT PAS. Il sert ICI a joindre son horodatage, et c'est
      // tout : ce qui part est `{ profilId: instant }`. Son lien est son mot de
      // passe, et cet endpoint sert un ecran d'hote.
      //
      // ⚠ `vuesLues` DIT SI ON SAIT. Une panne de lecture laisse la carte vide,
      // et une carte vide voudrait dire « aucune ne l'a jamais ouverte » —
      // c'est-a-dire une alerte « Pas vu » sur toute l'equipe. Sans ce
      // drapeau, un timeout PostgREST fabriquait une pleine page de rouge.
      const jetons = (pr || []).map(x => x.pwa_token).filter(Boolean)
      if (!jetons.length) {
        vuesLues = true   // rien a lire n'est pas une panne
      } else {
        const { data: pt, error: errVues } = await supabase.from('public_tokens')
          .select('token, pwa_vue_le').eq('user_id', userId).in('token', jetons)
        if (errVues) console.error('[garde] lecture des vues echec', errVues.message)
        else {
          vuesLues = true
          const parJeton = new Map((pt || []).map(x => [String(x.token), x.pwa_vue_le || null]))
          // ⚠ UN JETON SUPPRIME N'EST PAS « JAMAIS OUVERTE ». Une personne
          // retiree de l'equipe n'a plus de ligne `public_tokens` : elle reste
          // donc ABSENTE de la carte, et l'ecran ne dit rien d'elle — plutot
          // que d'annoncer une page jamais ouverte sur un lien qui n'existe
          // plus. Seul un jeton PRESENT a `pwa_vue_le = null` veut dire
          // « jamais ouverte ».
          for (const x of (pr || [])) {
            if (x.pwa_token && parJeton.has(String(x.pwa_token))) {
              vues[x.id] = parJeton.get(String(x.pwa_token))
            }
          }
        }
      }
    }

    // ===== LES ABSENCES DES PRESTATAIRES : PLUS CALCULEES =====
    // Servies un temps (recette du 13 octobre), puis RETIREES de l'ecran le
    // meme jour (« une absence = une case vide, moins de bruit »). Plus aucun
    // consommateur ne les lisait, et le bloc re-evaluait `attitreeCeJour` +
    // `estDisponible` — donc re-parsait la RRULE — par bien, par liaison et
    // par jour, quatre fois en vue 12 mois (la page lit par tranches). Le
    // jour ou un ecran en aura besoin : les EXPOSER depuis `planningDeGarde`,
    // qui connait deja la disponibilite jour par jour, au lieu d'une
    // seconde passe (revue de 742fa7f).
    // ===== LE RETOUR DE PROPRETE, SUR LE MENAGE QUI A PREPARE LE SEJOUR =====
    //
    // ⚠ ATTACHE A UN MENAGE, PAS A UNE PERSONNE : ce que le voyageur suivant a
    // dit en arrivant dans le logement que CE menage a prepare.
    //
    // ⚠ PAR `menage_id`, PLUS PAR LA RESERVATION (decision de Thierry du
    // 6 decembre 2026, docs/specs/spec-attribution-avis-menage.md). Lu par la
    // reservation, le pouce se posait sur le menage du DEPART du voyageur, donc
    // jugeait le menage d'avant son arrivee — souvent celui d'une autre personne.
    // Le lien est pose une fois par jour par `rattacher_avis_au_menage()`.
    //
    // ⚠ SEULEMENT SUR UN MENAGE PASSE : un menage a venir n'a encore prepare
    // personne.
    //
    // ⚠ CLOISONNEMENT : les identifiants viennent des menages de CE compte (lus
    // plus haut avec `user_id`), et les avis sont relus avec `user_id` aussi
    // (REVIEW.md regle 1).
    const avisParMenage = {}
    const passes = (menagesRows || []).filter(m => m.departure_date < todayEnParis())
    // La langue de lecture de l'hote, pour l'extrait traduit (spec avis-v5
    // spec-traduction-avis.md §3.4, Q4 = A). Une valeur inconnue vaut le francais.
    const langue = traductionAvis.LANGUES.includes(String(req.query.langue || '')) ? String(req.query.langue) : 'fr'
    if (avecAvis && avecNoms && passes.length) {
      // ⚠ PAR TRANCHES DE 100 : les identifiants repartent en query string, et
      // un UUID pese ~37 octets — 500 menages passes feraient 18 Ko d'URL, au-dela
      // de ce que les passerelles laissent passer (lib/attribution-prestataire.js,
      // `MAX_IDS`). Les tranches partent en parallele.
      const ids = [...new Set(passes.map(m => String(m.id)))]
      const tranches = []
      for (let i = 0; i < ids.length; i += LOT_IDS_AVIS) tranches.push(ids.slice(i, i + LOT_IDS_AVIS))
      const lireTranche = (traduite, tranche) => supabase.from('ota_reviews')
        // ⚠ NI `guest_name`, NI `raw`. `content_private`, `content_public` et
        // `content` servent UNIQUEMENT ici, cote serveur — l'etiquette « retour
        // prive », et l'empreinte qui dit si la traduction est encore vraie. Ils
        // ne partent jamais au front. C'est la meme regle que la PWA prestataire.
        // ⚠ LA TRADUCTION EST EMBARQUEE DANS LA MEME LECTURE (aucune requete de
        // plus) ; avant la migration du 11 novembre 2026, on relit sans.
        // `ota`, `score_clean` et `is_hidden` : les ETOILES DE PROPRETE d'Airbnb
        // (spec-avis-proprete-etoiles.md), servies seules, jamais la note brute.
        .select('menage_id, ai_clean_verdict, ai_clean_excerpt, content_private, content_public, verdict_source, ota, score_clean, is_hidden'
          + (traduite ? ', content, traduction:avis_traductions(empreinte, textes)' : ''))
        .eq('user_id', userId)
        // ⚠ `statut = 'confirme'` : c'est la VALIDATION HUMAINE. Une detection en
        // attente n'est pas un fait, et l'afficher sur un planning en ferait un.
        .eq('statut', 'confirme')
        .in('menage_id', tranche)
        .limit(LOT_MENAGES)
      const lireAvis = async (traduite) => {
        const rs = await Promise.all(tranches.map(t => lireTranche(traduite, t)))
        const ko = rs.find(r => r.error)
        return ko ? { data: null, error: ko.error } : { data: rs.flatMap(r => r.data || []), error: null }
      }
      let { data: avis, error: errAvis } = await lireAvis(true)
      if (errAvis && (String(errAvis.code) === 'PGRST200' || traductionAvis.migrationAbsente(errAvis))) {
        // Le repli se dit, une fois par instance (revue du lot, constat 6).
        if (!repliTraductionDit) { repliTraductionDit = true; console.warn('[garde] traductions illisibles, retours servis sans elles :', errAvis.code || errAvis.message) }
        ;({ data: avis, error: errAvis } = await lireAvis(false))
      }
      if (errAvis) {
        // ⚠ Ne COUPE PAS l'ecran : sans retour, le planning reste juste. C'est la
        // difference avec les liaisons, dont l'absence rendrait la garde FAUSSE.
        console.error('[garde] lecture des avis echec', errAvis.message)
      }
      for (const a of (avis || [])) {
        // ⚠ « rien_signale » et un verdict absent ne s'affichent PAS : un menage
        // sans retour n'affiche rien du tout — pas de « pas encore d'avis », qui
        // remplirait l'ecran de vide et ferait douter d'un travail correct.
        // ⚠ SAUF UN AVIS NEUTRE QUI PORTE DES ETOILES DE PROPRETE : elles
        // s'affichent dans tous les cas (decision de Thierry du 20 decembre
        // 2026). 4 etoiles, c'est « un defaut releve » — l'hote doit le voir sur
        // la fiche, sans pouce : ce n'est ni un compliment ni un reproche.
        const etoiles = etoilesProprete(a)
        const parlant = a.ai_clean_verdict === 'positif' || a.ai_clean_verdict === 'remarque'
        // ⚠ Un avis PAS ENCORE CLASSE (verdict null) n'est pas un neutre : il
        // attend le cron, et peut devenir une remarque.
        if (!parlant && (etoiles === null || a.ai_clean_verdict !== 'rien_signale')) continue
        const cle = String(a.menage_id)
        if (!parlant) {
          // Un neutre n'ecrase RIEN : il apporte seulement ses etoiles a un
          // retour deja la, ou devient le retour s'il est seul.
          const deja = avisParMenage[cle]
          if (deja) { if (deja.etoiles == null) deja.etoiles = etoiles; continue }
          avisParMenage[cle] = { verdict: 'rien_signale', extrait: null, extrait_traduit: null,
                                 extrait_langue: null, prive: false,
                                 humain: a.verdict_source === 'humain', etoiles }
          continue
        }
        // ⚠ DEUX AVIS PEUVENT PORTER SUR LE MEME SEJOUR : un avis OTA et une
        // detection dans les messages entrants, tous deux confirmes. Ecraser sans
        // arbitrage laissait l'ordre de PostgREST decider — une « remarque »
        // pouvait etre remplacee par un « propreté saluée » d'un appel a l'autre.
        // La regle : une requalification HUMAINE prime (c'est une decision), et a
        // defaut la REMARQUE prime sur le compliment — on ne masque pas un
        // reproche par un eloge.
        const dejaLa = avisParMenage[cle]
        // Un neutre deja pose ne fait jamais obstacle : un vrai retour le remplace
        // (ses etoiles, elles, sont gardees plus bas).
        if (dejaLa && dejaLa.verdict !== 'rien_signale') {
          const prime = (a.verdict_source === 'humain' && !dejaLa.humain) ||
                        (a.ai_clean_verdict === 'remarque' && dejaLa.verdict !== 'remarque' &&
                         !dejaLa.humain)
          if (!prime) {
            if (dejaLa.etoiles == null && etoiles !== null) dejaLa.etoiles = etoiles
            continue
          }
        }
        // L'extrait dans la langue de l'hote, s'il est ecrit dans une autre :
        // la traduction toute faite, verifiee a l'empreinte (jamais perimee).
        const tr = a.ai_clean_excerpt
          ? traductionAvis.traductionPour(a, Array.isArray(a.traduction) ? a.traduction[0] : a.traduction, langue)
          : null
        avisParMenage[cle] = {
          verdict: a.ai_clean_verdict,
          extrait: a.ai_clean_excerpt || null,
          extrait_traduit: (tr && tr.extrait && tr.extrait.texte) || null,
          extrait_langue: (tr && tr.extrait && tr.extrait.source) || null,
          // ⚠ « RETOUR PRIVE » DES QU'IL N'EST PAS CERTAINEMENT PUBLIC. Un extrait
          // a cheval entre le public et le prive sortait sinon comme public, et
          // l'hote lisait sur son planning une phrase que le voyageur n'avait pas
          // rendue publique. Meme regle et meme fonction que la PWA.
          prive: extraitEstPrive(a),
          // Une requalification humaine se voit : l'hote doit savoir qu'il lit sa
          // propre correction, pas le verdict de la machine.
          humain: a.verdict_source === 'humain',
          // Les etoiles de CET avis, sinon celles d'un avis du meme sejour deja lu
          // (un avis OTA et une detection dans les messages peuvent coexister :
          // seule la premiere porte une note).
          etoiles: etoiles !== null ? etoiles : ((dejaLa && dejaLa.etoiles) ?? null)
        }
      }
    }

    // ===== LE CONTROLE DE FIN DE MENAGE (lot 2 du chantier fiches menage) =====
    // La MARQUE du planning seulement (spec §4.4) : demande, rendu, combien de
    // « Pas fait ». Le detail (reponses, photos) se lit a l'ouverture de la
    // fiche, jamais ici. Seulement les menages du jour et passes : un menage a
    // venir n'a pas encore ete tire.
    // ⚠ UNE PANNE NE COUPE PAS LE PLANNING : les marques manquent, c'est tout
    // — et elles manquent en silence plutot que d'afficher « pas de controle ».
    let controles = new Map()
    {
      const tires = (menagesRows || []).filter(m => String(m.departure_date).slice(0, 10) <= todayEnParis())
      if (tires.length) {
        const e = await controle.etatsControles(supabase, { userId, menageIds: tires.map(m => m.id) })
          .catch(() => ({ panne: true }))
        if (e.ok) controles = e.etats
        else console.error('[garde] etats des controles illisibles')
      }
    }

    // ===== LES BLOCS PERIODIQUES (lot 3b du chantier fiches menage) =====
    // La MARQUE seulement (spec §5.3) : combien de blocs y sont prevus, faits,
    // pas faits. Les titres se lisent a l'ouverture de la fiche. Meme regle de
    // panne que le controle : la marque manque, le planning reste.
    let periodiquesDe = new Map()
    {
      const ids = (menagesRows || []).map(m => m.id)
      if (ids.length) {
        const e = await periodiques.suiviDesMenages(supabase, { userId, menageIds: ids, avecTitres: false })
          .catch(() => ({ panne: true }))
        if (e.ok) {
          for (const [k, liste] of e.suivi) {
            periodiquesDe.set(k, {
              prevus: liste.filter(x => x.statut === 'prevu').length,
              faits: liste.filter(x => x.statut === 'fait').length,
              pasFaits: liste.filter(x => x.statut === 'pas_fait').length
            })
          }
        } else console.error('[garde] blocs periodiques illisibles')
      }
    }

    // ===== LA REPONSE =====
    // ⚠ L'ECRAN NE RECOIT QUE CE QU'IL AFFICHE. Les identifiants de prestataires
    // sortent (l'ecran doit rapprocher garde et menages), mais aucune coordonnee,
    // aucun nom de voyageur, aucun extrait d'avis.
    // ⚠ `aRegler` : cette personne est de garde, mais le moteur ne la sollicitera
    // JAMAIS — elle doit confirmer et aucun jour ne lui est confié sur ce bien
    // (restriction du §12.9c). Sans ce drapeau, l'écran affichait « Marie est de
    // garde » juste au-dessus de « ménage — personne » : deux affirmations
    // contradictoires, et aucun indice que le problème est un réglage de jours.
    const aRegler = c => !!(c && c.requiresAck === true &&
                            !(Array.isArray(c.weekdays) && c.weekdays.length))

    const nommer = (id, candidate) => {
      if (!id) return null
      const base = { a_regler: aRegler(candidate) }
      // ⚠ SANS `prestataires: read`, PAS MEME L'IDENTIFIANT. L'ecran ne s'en sert
      // pas, et rendu jour par jour et bien par bien, un UUID stable suffit a
      // reconstituer le calendrier de presence et d'absence du personnel de
      // l'hote — c'est-a-dire exactement ce que `api/disponibilites.js` refuse a
      // `menages: read`. Un identifiant est une identite quand il est constant.
      if (!avecNoms) return { ...base, prenom: null }
      const p = prenoms[id]
      return { ...base, id, prenom: p ? p.prenom : null, actif: p ? p.actif : null }
    }

    const gardeParBien = planning.biens.map(b => {
      // ⚠ « CE BIEN N'EST PAS GERE » N'EST PAS « PERSONNE CE JOUR-LA ».
      // `deciderParGarde` sépare les deux depuis le lot 3.3, et le moteur
      // n'alerte QUE sur le second : un hôte qui fait son ménage lui-même, ou qui
      // n'a confié qu'un logement sur trois, verrait sinon un écran entièrement
      // rouge — le bruit permanent que la décision du 3 septembre écarte. Sans
      // cette information, l'écran contredisait le moteur.
      const gere = (liaisonsParBien.get(`${userId}|${b.propertyId}`) || []).length > 0
      return {
        propertyId: b.propertyId,
        gere,
        jours: b.jours.map(j => ({
          date: j.date,
          responsable: nommer(j.responsable && j.responsable.providerId,
                              j.responsable),
          remplacante: nommer(j.remplacante && j.remplacante.providerId,
                              j.remplacante),
          trou: j.trou
        }))
      }
    })

    // Qui est de garde, indexe par (bien, jour) : sert a distinguer un menage
    // qui attend sa proposition d'un menage que personne ne peut prendre.
    const responsableDuJour = {}
    for (const b of planning.biens) {
      for (const j of b.jours) {
        if (j.responsable) responsableDuJour[`${b.propertyId}|${j.date}`] = true
      }
    }

    // La regle « cache a la porteuse », menage par menage. Liaisons et
    // disponibilites sont deja la ; le moteur n'est consulte qu'avant la
    // fenetre de proposition, et seulement sur un bien ou quelqu'un classe
    // au-dessus de la porteuse doit valider — avec la memoire des refus, lue
    // UNE fois pour ces menages-la (review 1 du lot, constat 1).
    // ⚠ Refus illisibles : ces menages restent visibles (la regle sans `choix`).
    const liaisonsDuMenage = (m) => liaisonsParBien.get(`${userId}|${String(m.property_id)}`) || []
    const aJugerParLeMoteur = (menagesRows || []).filter(m => m.provider_id &&
      aBesoinDuMoteur(m) && quelquUnAuDessusAValider(m.provider_id, liaisonsDuMenage(m)))
    let refusDuMoteur = null
    if (aJugerParLeMoteur.length) {
      try { refusDuMoteur = await chargerRefus(supabase, aJugerParLeMoteur.map(m => m.id)) }
      catch (e) { console.error('[garde] memoire des refus illisible', e.message) }
    }
    const porteuseEnReserve = (m) => {
      if (!m.provider_id) return false
      const liaisons = liaisonsDuMenage(m)
      const choix = (refusDuMoteur && aJugerParLeMoteur.includes(m))
        ? tourQuePoseraitLeMoteur({ userId, propertyId: String(m.property_id), liaisons,
                                    regles: dispos.regles, exceptions: dispos.exceptions, conges: dispos.conges },
                                  m.departure_date, { exclus: refusDuMoteur.get(String(m.id)) || null })
        : null
      return cacheALaPorteuse(m, { liaisons, choix })
    }
    const menages = (menagesRows || []).map(m => ({
      propertyId: String(m.property_id),
      bookingId: String(m.booking_id),
      // Normalise comme la cle `fait` ci-dessous : si la colonne devenait un
      // timestamp, l'ecran filtrerait `date` contre ses jours ISO et perdrait
      // TOUT en silence (revue de 4235a21).
      date: String(m.departure_date).slice(0, 10),
      status: m.status,
      // ⚠ UN MENAGE DE L'HOTE, SANS RESERVATION (spec menage-sans-reservation) :
      // l'ecran remplace les gestes d'assignation par Modifier / Supprimer, et
      // le voyageur par l'etiquette. `null` = menage de reservation.
      hote: menageHote.estMenageDeLHote(m),
      type: m.type || null,
      // La consigne de l'hote pour CE menage (vide = aucune).
      note: notes[`${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`] || '',
      // Quand la consigne a change pour la derniere fois (null = aucune note).
      noteLe: notesLe[`${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`] || null,
      // La verite serveur de « fait » — jamais le localStorage de l'ancien ecran.
      fait: faits.has(`${String(m.property_id)}|${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`),
      // Les TROIS etapes reellement enregistrees (Q1 de l'inventaire) :
      // propose, pris, fait. `started` / `completed` existent au schema mais
      // AUCUN code ne les ecrit — la fiche n'invente pas d'etape.
      etapes: {
        propose: m.offered_at || null,
        pris: m.accepted_at || null,
        fait: (detailFait[`${String(m.property_id)}|${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`] || {}).quand || null,
        parElle: (detailFait[`${String(m.property_id)}|${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`] || {}).parElle || false
      },
      porteur: nommer(m.provider_id),
      // ⚠ « ELLE L'A VU » SE LIT SUR LE MENAGE, plus par deduction. L'instant
      // ou la porteuse a dit « vu » depuis sa page (14 octobre 2026) : c'est ce
      // que l'alerte « Non valide » et la fiche posent comme question, et
      // `public_tokens.pwa_vue_le` n'y repondait que par procuration — « a-t-
      // elle ouvert sa page un jour ? », pour tous ses menages a la fois.
      // ⚠ NULL = NON VALIDE, ET C'EST UNE REPONSE. Ne pas le servir ferait
      // taire l'alerte, pas l'inverse — et c'est bien pour cela que le champ
      // est ABSENT (et non `null`) quand les colonnes n'ont pas pu etre lues :
      // les deux cas ne disent pas la meme chose.
      // ⚠ ET LA VALIDATION D'UNE AUTRE PERSONNE NE COMPTE PAS (constat de la
      // revue de 20fb83d) : apres une reassignation, celle qui porte le menage
      // maintenant n'a rien lu, et c'est exactement ce que l'hote doit voir.
      ...('vu_le' in m ? { vuLe: valideParLaPorteuse(m) } : {}),
      // ⚠ CACHE A SA PORTEUSE (decisions de Thierry du 17 decembre 2026,
      // docs/specs/spec-menages-rang-et-vu.md) : celles classees au-dessus d'elle
      // peuvent encore le prendre, donc il n'est pas dans son app. L'ecran ne
      // l'accuse alors pas de « Pas vu », et l'infobulle dit pourquoi. La regle
      // vient du module partage, jamais recopiee ici.
      cacheALaPorteuse: porteuseEnReserve(m),
      // ⚠ LE TOUR ENTIER (spec proposition-par-rang) : `proposeesA` nomme
      // toutes les personnes sollicitees en meme temps ; `proposeA` reste la
      // premiere, pour les ecrans qui n'affichent qu'un nom.
      proposeA: nommer(proposeesDe(m)[0] || null),
      proposeesA: proposeesDe(m).map(id => nommer(id)),
      expireLe: proposeesDe(m).length ? m.offer_expires_at : null,
      // ⚠ LA RAISON PORTE DES PRENOMS, et elle contournait donc la garde
      // `prestataires: read` : `assignment_reason` vaut « Refuse par Marie… »,
      // « reste chez Regina », « Propose a Marie par l'hote ». Rendue sans
      // condition, elle affichait a un proprietaire delegue exactement ce que
      // `nommer()` venait de lui masquer.
      // Sans le droit, le STATUT suffit : `orphaned` dit « refusé », et c'est
      // l'information qui commande une action.
      raison: avecNoms ? (m.assignment_reason || null) : null,
      // ⚠ ABSENT quand il n'y a rien à dire : un ménage sans retour n'affiche
      // rien, et surtout pas « pas encore d'avis ».
      retour: avisParMenage[String(m.id)] || null,
      // ⚠ ABSENT quand aucun contrôle n'a été demandé sur ce ménage (spec
      // fiches ménage §4.4) : `{ etat: 'attendu' | 'fait', pasFait }`.
      ...(controles.has(String(m.id)) ? { controle: controles.get(String(m.id)) } : {}),
      // ⚠ ABSENT quand aucun bloc periodique n'y est rattache (lot 3b).
      ...(periodiquesDe.has(String(m.id)) ? { periodiques: periodiquesDe.get(String(m.id)) } : {}),
      // ⚠ « PERSONNE » ET « PAS ENCORE PROPOSE » NE SONT PAS LA MEME CHOSE.
      // Au-dela de la fenetre de proposition (§12.9b), un menage dont la
      // responsable doit confirmer reste `unassigned` SANS offre : le moteur dit
      // explicitement qu'il n'y a rien a signaler, la proposition partira quand
      // le depart approchera. L'ecran, lui, le peignait en rouge « ⚠ personne »
      // juste sous la pastille violette de sa responsable — deux affirmations
      // contradictoires, et un clic sur « semaine suivante » suffisait a rougir
      // tout l'ecran d'un compte dont personne n'est d'office.
      // ⚠ ET SEULEMENT DANS LE FUTUR. `dansLaFenetreDeProposition` est bornee des
      // DEUX cotes : un depart vieux de deux jours en sort aussi, et le menage
      // se decrivait alors « proposition a venir — le depart est encore loin »,
      // pour un depart PASSE que personne n'a fait. Depuis que la grille montre
      // les sept jours ecoulés, le cas n'est plus rare : il est garanti. Un
      // menage passe sans personne est exactement ce que l'hote doit voir.
      differe: !m.provider_id && !proposeesDe(m).length &&
               m.departure_date >= todayEnParis() &&
               !dansLaFenetreDeProposition(m.departure_date) &&
               !!(responsableDuJour[`${String(m.property_id)}|${m.departure_date}`])
    }))

    return res.status(200).json({
      jours, biens, garde: gardeParBien, menages, prestataires,
      // Les types d'un menage de l'hote, DANS L'ORDRE DE L'ECRAN — servis par le
      // module qui les connait (lib/cleaning/menage-hote), jamais recopies dans
      // la page : deux listes divergent.
      types_hote: menageHote.TYPES,
      // `{ profilId: instant | null }` — null = ce lien n'a jamais ete ouvert.
      // Une personne ABSENTE de la carte est une personne dont on ne sait
      // rien ; `vues_lues: false` dit que la lecture a echoue, et l'ecran se
      // tait alors au lieu d'alerter sur toute l'equipe.
      vues, vues_lues: vuesLues,
      avec_noms: avecNoms,
      // ⚠ `avec_avis` DIT CE QUI SORT, pas ce que le droit autorise. Le retour de
      // propreté est une parole de voyageur rapportée à côté d'un nom : sans
      // `prestataires: read`, l'écran n'a personne à qui la rattacher, et la
      // montrer serait exposer un reproche sans dire à qui il se rapporte.
      avec_avis: avecNoms && avecAvis,
      // L'ecran le DIT a l'hote : mieux vaut « liste incomplete » qu'un jour
      // paisible qui cache un menage sans personne.
      tronque: tronqueBiens || (menagesRows || []).length >= LOT_MENAGES || tronqueFaits,
      notes_lues: notesLues,
      // Les trous BRUTS, tels que la brique les rend — y compris les jours sans
      // ménage. L'écran ne met en rouge que ceux qui portent un ménage (§12.6),
      // mais il doit pouvoir montrer les autres en gris : c'est ce qui permet de
      // voir venir.
      trous: planning.trous
    })
  } catch (err) {
    console.error('[garde] erreur', err.message)
    return res.status(500).json({ error: 'Erreur serveur' })
  }
}

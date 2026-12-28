// ⚠️ DOC : comportement documenté dans docs/kb/menage.md — si tu modifies/ajoutes/supprimes une fonctionnalité ici, mets à jour ce(s) kb (MÊME COMMIT).
const { createClient } = require('@supabase/supabase-js')
const { marquerFait, defaireFait } = require('../lib/cleaning/menage-fait')
// Statut canonique unifie (audit E5) : evite les menages fantomes sur les blocages.
const { readStatus, STATUS } = require('../lib/bookings-snapshot')
const { archivesEpuisees } = require('../lib/biens-vivants')
const { ratioProprete, borneDepuis } = require('../lib/stats-avis')
const { avisDuPrestataire, filtresAttribution, MAX_IDS } = require('../lib/attribution-prestataire')
const { alertMenageRefuse, alertReglesModifiees, alertPlageModifiee } = require('../lib/alert-notify')
const { extraitVerifie } = require('../lib/extrait-verifie')
const { colonneAbsente } = require('../lib/colonne-absente')
const menageHote = require('../lib/cleaning/menage-hote')
const traductionAvis = require('../lib/avis/traduction')
const { etoilesProprete } = require('../lib/avis/etoiles-proprete')
// Le moteur de garde (lot 3.3) : c'est LUI qui dit qui remplace, jamais un
// « rang 2 » lu en dur — un rang 2 en conge ou non attitre ce jour-la n'est pas
// la remplacante de ce jour.
const { chargerLiaisons, chargerDisponibilites, chargerRefus,
        deciderParGarde, echeanceOffre, proposeesDe } = require('../lib/cleaning/assign')
const { notifierProposition } = require('../lib/cleaning/notifier-prestataire')
const { cachesEnBase, tourAuDessus, annoncerALaPorteuse, departImminent } = require('../lib/cleaning/cache-a-la-porteuse')
const { minuitParis } = require('../lib/cleaning/menage-perdants')
const abosPresta = require('../lib/push/abonnements-prestataires')
// Le module des clés, pas celui de l'envoi : celui-ci chargerait `web-push`
// à chaque démarrage à froid, pour lire deux variables (review lot 3, constat 7).
const { clesVapid } = require('../lib/push/cles')
// ⚠ `cleJour` normalise une date de calendrier a midi UTC. A minuit, le moindre
// decalage de fuseau la fait basculer d'un jour — piege deja corrige deux fois
// dans ce depot. C'est la MEME fonction que celle du moteur : deux
// normalisations differentes pour la meme date finiraient par diverger.
// ⚠ `lireRrule` est l'INVERSE de `construireRrule` : elle rend les jours, la
// cadence et l'ancre d'une regle SANS que la chaine RRULE ne descende vers le
// client (regle du §2 de la spec). C'est la meme projection que l'ecran hote
// — et elle doit l'etre : les deux calendriers peignent le meme mois.
const { cleJour, lireRrule } = require('../lib/cleaning/availability')
// ⚠ LA MEME VALIDATION QUE L'HOTE, pas une copie. `api/disponibilites.js`
// importe exactement ce module : deux validations pour la meme regle
// divergeraient au premier ajustement, et la copie finit toujours par etre la
// plus permissive des deux.
const { validerRegle, remplacerRegles,
        MAX_REGLES_ACTIVES } = require('../lib/cleaning/regles')
// ⚠ LE PENDANT DE LA DECISION DU 15 SEPTEMBRE : elle regle ses jours, l'hote
// l'apprend, et les menages PROPOSES des jours retires reviennent au moteur.
const { apresChangementDeRegles, unBienDElle } = require('../lib/cleaning/apres-changement-regles')
const { adressePublique } = require('../lib/adresse-publique')
const fiche = require('../lib/cleaning/fiche')
const controle = require('../lib/cleaning/controle')
const periodiques = require('../lib/cleaning/periodiques')
// ⚠ LE MEME PLAFOND QUE `api/disponibilites.js`, et pour la meme raison : l'ecran
// regle jusqu'a un an devant. Une plage au-dela n'est pas un conge, c'est une
// saisie qui a derape — et surtout une ligne que l'ecran ne montrera jamais,
// donc impossible a retirer.
const HORIZON_CONGE_JOURS = 400

// ⚠ UN SEUL MOTIF D'UUID POUR TOUT LE FICHIER. Il etait ecrit en clair dans le
// retrait d'un conge ; le recopier pour les regles aurait fait deux motifs a
// tenir a jour, dont un qu'on oublie.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ⚠ LE PLAFOND ET LA LECTURE SONT LA MEME BORNE, et c'est tout l'interet.
// La premiere version plafonnait a 100 en ne lisant que 50 : entre 51 et 100
// regles actives, l'ecran n'en voyait que la moitie, le « remplacement »
// redevenait une ADDITION, et les regles au-dela restaient actives — invisibles
// a l'ecran, appliquees par le moteur, sans aucune issue par l'interface. Le
// plafond decrivait exactement le danger qu'il n'ecartait pas.
// Une lecture tronquee de regles, c'est un calendrier qui montre autre chose que
// ce que le moteur applique.
// ⚠ LA BORNE VIENT DU MODULE depuis le 16 octobre 2026 : elle etait declaree
// ici ET dans `api/disponibilites.js`, avec deux valeurs differentes (50 et
// 200) passees a la MEME fonction Postgres.

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

// ─── CE QU'ELLE VOIT DES MENAGES DES AUTRES ───────────────────────────────
// Spec : docs/specs/spec-visibilite-menages-autrui.md. Deux portees CUMULEES :
//   - `par_bien`    : les biens dont elle recoit les propositions = ses liaisons
//                     ACTIVES, intersectees avec le perimetre de son lien ;
//   - `profils_vus` : les prestataires designees, sur le perimetre de son lien.
// Seulement ce qui est PRIS (accepte, commence, fait) par une AUTRE personne
// active. Un menage qu'on lui propose, ou qu'elle porte, est deja dans les
// siens : il n'est jamais repete ici.
//
// ⚠ LISTE BLANCHE, CONSTRUITE CHAMP PAR CHAMP : le bien, la date, l'heure de
// depart du bien, le nom de la prestataire. RIEN d'autre — ni voyageur, ni code
// d'acces, ni reservation, ni identifiant, ni commentaire, ni photo, ni statut.
// Aucun identifiant ne sort : aucune action de l'ecran ne peut donc viser l'un
// de ces menages.
const STATUTS_PRIS = ['accepted', 'started', 'completed']
const PLAFOND_AUTRUI = 500
async function menagesDAutrui ({ userId, profilId, properties, dateFrom, dateTo, siens }) {
  const { data: vis, error } = await supabase.from('menage_visibilite')
    .select('par_bien, profils_vus')
    .eq('user_id', userId).eq('profile_id', profilId).maybeSingle()
  if (error) {
    console.error('[menages-public] lecture visibilite echec:', error.message)
    return { erreur: true }
  }
  if (!vis) return { lignes: [] }
  const perimetre = properties.map(p => String(p.id))
  const profils = [...new Set((vis.profils_vus || []).map(String))].filter(id => id !== String(profilId))
  if (!perimetre.length || (vis.par_bien !== true && !profils.length)) return { lignes: [] }

  let biensParBien = []
  if (vis.par_bien === true) {
    const { data: liens, error: eL } = await supabase.from('property_cleaning_providers')
      .select('property_id')
      .eq('user_id', userId).eq('provider_id', profilId).eq('active', true)
    if (eL) { console.error('[menages-public] lecture liaisons echec:', eL.message); return { erreur: true } }
    biensParBien = [...new Set((liens || []).map(l => String(l.property_id)))]
      .filter(id => perimetre.includes(id))
  }

  const lecture = () => supabase.from('menages')
    .select('property_id, booking_id, departure_date, provider_id')
    .eq('user_id', userId)
    .in('status', STATUTS_PRIS)
    .not('provider_id', 'is', null)
    .neq('provider_id', profilId)
    .gte('departure_date', dateFrom)
    .lte('departure_date', dateTo)
  // Les deux portees se lisent EN PARALLELE (constat de review : en serie, elles
  // retardaient tout le planning). Triees, et une troncature se DIT : au-dela du
  // plafond, les lignes rendues seraient sinon arbitraires, sans un mot.
  const requetes = [biensParBien.length ? lecture().in('property_id', biensParBien) : null,
                    profils.length ? lecture().in('provider_id', profils).in('property_id', perimetre) : null]
    .filter(Boolean)
    .map(q => q.order('departure_date', { ascending: true }).limit(PLAFOND_AUTRUI))
  const lus = []
  for (const { data, error: eM } of await Promise.all(requetes)) {
    if (eM) { console.error('[menages-public] lecture menages d autrui echec:', eM.message); return { erreur: true } }
    if ((data || []).length >= PLAFOND_AUTRUI) {
      console.warn(`[menages-public] menages d autrui au plafond de ${PLAFOND_AUTRUI} : liste tronquee`)
    }
    lus.push(...(data || []))
  }

  const vus = new Set()
  const uniques = lus.filter(m => {
    const cle = `${String(m.property_id)}|${String(m.booking_id)}|${m.departure_date}`
    if (vus.has(cle) || siens.has(cle) || String(m.provider_id) === String(profilId)) return false
    vus.add(cle); return true
  })
  if (!uniques.length) return { lignes: [] }

  // Le nom de la prestataire — une personne ACTIVE de CE compte, sinon rien.
  const ids = [...new Set(uniques.map(m => String(m.provider_id)))]
  const { data: pfs, error: eP } = await supabase.from('profiles')
    .select('id, first_name, last_name, active')
    .in('id', ids).eq('account_user_id', userId)
  if (eP) { console.error('[menages-public] lecture prestataires echec:', eP.message); return { erreur: true } }
  const nomDe = new Map((pfs || []).filter(p => p.active !== false)
    .map(p => [String(p.id), [p.first_name, p.last_name].filter(Boolean).join(' ').trim()]))
  const bienDe = new Map(properties.map(p => [String(p.id), p]))

  const lignes = uniques
    .filter(m => nomDe.has(String(m.provider_id)) && bienDe.has(String(m.property_id)))
    .map(m => {
      const b = bienDe.get(String(m.property_id))
      const heure = typeof b.checkout_time === 'string' && b.checkout_time.trim() ? b.checkout_time.trim() : null
      return { bien: b.name || '', date: m.departure_date, heure, prestataire: nomDe.get(String(m.provider_id)) }
    })
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.bien < b.bien ? -1 : a.bien > b.bien ? 1 : 0)
  return { lignes }
}


// ─── QUI PORTE CE LIEN — GARDE UNIQUE DE TOUT L'ENDPOINT ────────────────────
//
// ⚠ LA GARDE PAR PROFIL PRIME, ELLE NE COEXISTE PLUS AVEC CELLE PAR BIEN.
// Jusqu'ici, un jeton sans profil gardait l'ANCIEN comportement — filtrage par
// `public_tokens.property_ids` — sous le nom de « pont de convergence ». Le pont
// etait une porte : audit du 14 septembre 2026, le lien de Tiphaine (profil
// INACTIF, sans `pwa_token`, « identite historique SANS ACCES ») rendait 200
// avec 11 reservations d'Ofuro Futari, noms et prenoms des voyageurs compris.
// La ligne `public_tokens` d'avant la convergence lui survivait, et elle suffit
// a ouvrir le planning : le filtre par personne ne s'appliquait justement pas,
// faute de personne.
//
// La regle est desormais sans exception : PAS DE PROFIL ACTIF, PAS D'ACCES.
// Un jeton ne vaut plus par lui-meme — il ne fait que DESIGNER quelqu'un, et
// c'est cette personne qui porte le droit. Une ligne `public_tokens` orpheline
// n'ouvre donc plus rien, quelle que soit sa presence en base.
//
// ⚠ `access_mode = 'lien'` EST EXIGE, comme dans lib/cleaning/notifier-prestataire.js.
// Un profil de type `compte` n'a pas de `pwa_token` aujourd'hui, mais la garde
// ne doit pas dependre de cet etat de fait : un jeton pose par erreur sur un
// profil titulaire ouvrirait sinon la PWA a un compte entier.
//
// ⚠ UNE PANNE COUPE EN 503, ELLE NE SE FAIT PAS PASSER POUR UN LIEN INVALIDE.
// Le front supprime une action de sa file d'attente sur tout 4xx : rendre 401
// sur un timeout PostgREST detruirait un « menage fait » en attente de renvoi.
//
// Rend { statut } a rendre tel quel, ou { profil } utilisable.
async function profilActifDuJeton (userId, token) {
  const { data: profil, error } = await supabase.from('profiles')
    .select('id, first_name, active')
    .eq('account_user_id', userId).eq('pwa_token', token)
    .eq('access_mode', 'lien').maybeSingle()
  if (error) {
    console.error('[menages-public] lecture du profil echec:', error.message)
    return { statut: 503 }
  }
  if (!profil || profil.active === false) return { statut: 401 }
  return { profil }
}

// ⚠ UNE VALIDATION NE VAUT QUE POUR QUI L'A POSEE (constat de la revue de
// 20fb83d). Un menage change de main — l'hote reassigne, une collegue accepte,
// le moteur pose une remplacante apres un refus — et le `vu_le` de la
// precedente restait colle au menage : la nouvelle porteuse n'avait ni bouton
// ni relance, et l'hote lisait « A jour » sur quelqu'un qui n'avait rien lu.
//
// ⚠ C'EST LA DONNEE QUI PORTE SON PROPRIETAIRE, pas six chemins d'ecriture qui
// pensent a la remettre a zero : un septieme chemin arrivera, et aucun test ne
// peut attraper celui qui n'existe pas encore.
//
// Rend la date quand elle vaut, `null` sinon. `vu_par` ABSENT de la ligne (le
// complement de migration n'est pas colle) fait retomber sur `vu_le` seul :
// l'ancien comportement, pas une panne.
function validePar (ligne, providerId) {
  if (!ligne || !ligne.vu_le) return null
  if (!('vu_par' in ligne)) return ligne.vu_le || null
  if (!providerId) return null
  return String(ligne.vu_par || '') === String(providerId) ? ligne.vu_le : null
}

// Le meme refus, ecrit une seule fois : un lien sans personne derriere lui est
// invalide, et il le dit comme n'importe quel jeton inconnu — on n'apprend pas
// a un porteur de lien que la ligne existe encore en base.
function refuserPorteur (res, statut) {
  return statut === 503
    ? res.status(503).json({ error: 'Service temporairement indisponible' })
    : res.status(401).json({ error: 'Token invalide' })
}

// ─── LES NOTIFICATIONS DE LA PRESTATAIRE (PWA lot 3, étape 1) ───────────────
// Spec : docs/specs/spec-pwa-lot3-prestataires.md §3 et §7.3 · KB : docs/kb/pwa.md §13
//
// Le porteur du lien, résolu une fois : la ligne `public_tokens` (le compte)
// PUIS la garde unique `profilActifDuJeton` (la personne). Rend
// { statut } à refuser tel quel, ou { userId, profil }.
async function porteurDuJeton (token) {
  const { data: pt, error } = await supabase
    .from('public_tokens').select('user_id').eq('token', token).maybeSingle()
  if (error) {
    console.error('[menages-public] lecture du token echec:', error.message)
    return { statut: 503 }
  }
  if (!pt) return { statut: 401 }
  const porteur = await profilActifDuJeton(pt.user_id, token)
  if (porteur.statut) return { statut: porteur.statut }
  return { userId: pt.user_id, profil: porteur.profil }
}

// L'état que la page lit pour se reconnaître : la clé publique (pas un secret),
// et les EMPREINTES de ses appareils — jamais une adresse d'envoi ni une clé.
// `appareils: null` = on n'a pas pu lire : la page le dit, elle ne conclut pas
// « pas abonnée ».
function etatPush (liste) {
  const cles = clesVapid()
  const lu = !!(liste && liste.ok)
  return {
    pret: !!cles,
    cle_publique: cles ? cles.publique : null,
    appareils: lu ? liste.appareils.map(a => a.empreinte) : null,
    ...(lu ? {} : { erreur: 'lecture_impossible' })
  }
}

const STATUT_PUSH = {
  abonnement_absent: 400, adresse_refusee: 400, cle_p256dh_invalide: 400,
  cle_auth_invalide: 400, cible_absente: 400, personne_absente: 400,
  plafond_atteint: 409, lecture_impossible: 503, ecriture_impossible: 503
}
const MESSAGE_PUSH = {
  plafond_atteint: 'Trop d’appareils abonnés : retirez-en un d’abord.',
  lecture_impossible: 'Service temporairement indisponible',
  ecriture_impossible: 'Service temporairement indisponible'
}

// L'aperçu de l'hôte, reconnu par TROIS signaux : la requête, le corps, et
// l'adresse de la page qui appelle (`Referer`). Les deux premiers sont
// déclaratifs : en aperçu, l'enveloppe de `fetch` de la page refuse tout POST
// avant même d'ajouter `apercu=1`, donc le jour où elle serait contournée, la
// requête partirait SANS marque (constat 4 de la review du lot 3, étape 1).
// Le troisième ne dépend pas de la page : sans politique de référent, un appel
// de même origine porte l'adresse complète du cadre, `apercu=1` compris.
function enApercu (req) {
  if (String((req.query || {}).apercu || '') === '1') return true
  if (String((req.body || {}).apercu || '') === '1') return true
  const ref = (req.headers || {}).referer || (req.headers || {}).referrer
  if (!ref) return false
  try { return new URL(String(ref)).searchParams.get('apercu') === '1' } catch { return false }
}

// `push_abonner` (abonnement + libellé de l'appareil) et `push_retirer`
// (l'adresse de CET appareil). Rend l'état à jour, comme le GET.
async function gestePush (req, res, token, action) {
  // ⚠ L'APERÇU DE L'HÔTE NE S'ABONNE PAS. Depuis sa fiche, l'hôte ouvre la page
  // de sa prestataire en lecture seule : son navigateur recevrait sinon les
  // notifications de quelqu'un d'autre. La page n'affiche pas le bouton en
  // aperçu ; ce refus est la garde serveur qui double ce masquage.
  if (enApercu(req)) {
    return res.status(403).json({ error: 'Aperçu : rien ne s’abonne ici.', motif: 'apercu' })
  }
  if (action === 'push_abonner' && !clesVapid()) {
    return res.status(503).json({ error: 'Notifications non configurées', motif: 'non_configure' })
  }
  const p = await porteurDuJeton(token)
  if (p.statut) return refuserPorteur(res, p.statut)
  const b = req.body || {}
  const r = action === 'push_abonner'
    ? await abosPresta.enregistrer({ profilId: p.profil.id, compteId: p.userId,
        abonnement: b.abonnement, appareil: b.appareil, db: supabase })
    : await abosPresta.retirer({ profilId: p.profil.id, endpoint: b.endpoint, db: supabase })
  if (!r.ok) {
    return res.status(STATUT_PUSH[r.motif] || 400)
      .json({ error: MESSAGE_PUSH[r.motif] || 'Abonnement refusé', motif: r.motif })
  }
  // ⚠ LE LIEN EST RELU APRÈS L'ÉCRITURE (constat 5 de la review). La purge est
  // un déclencheur sur `profiles` : si l'hôte régénère le lien ou désactive la
  // personne ENTRE la garde ci-dessus et l'écriture, la purge passe avant la
  // ligne, et la ligne lui survit — l'ancien téléphone, peut-être perdu,
  // continuerait de recevoir. Relue après : soit le changement est déjà là et
  // on retire la ligne, soit il viendra après, et c'est la purge qui l'emporte.
  if (action === 'push_abonner') {
    const encore = await porteurDuJeton(token)
    if (encore.statut || String(encore.profil.id) !== String(p.profil.id)) {
      await abosPresta.retirer({ profilId: p.profil.id, endpoint: b.abonnement && b.abonnement.endpoint, db: supabase })
        .catch(() => {})
      return refuserPorteur(res, encore.statut || 401)
    }
  }
  const liste = await abosPresta.lister({ profilId: p.profil.id, db: supabase })
  return res.status(200).json({ ok: true, ...(r.empreinte ? { empreinte: r.empreinte } : {}), push: etatPush(liste) })
}

module.exports = async function handler(req, res) {
  // ⚠ PRIVÉ ET JAMAIS GARDÉ, POUR TOUTE RÉPONSE, ET AVANT LE PREMIER REFUS
  // (CLAUDE.md, case PERFORMANCE point 4). Chaque réponse de cet endpoint
  // dépend d'un jeton — un planning, des noms de voyageurs, et depuis le lot 3
  // l'état de ses notifications. Sans en-tête, Vercel posait le défaut
  // `public, max-age=0, must-revalidate` : rien n'était gardé, mais rien ne
  // l'interdisait à un cache intermédiaire. Posé ici, avant le 401 du jeton
  // manquant, il vaut pour tous les chemins, ceux d'avant compris.
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.status(200).end()

  const { token } = req.query
  if (!token) return res.status(401).json({ error: 'Token manquant' })

  // ─── Vue « Avis » de la prestataire ───────────────────────────────────────
  if (req.method === 'GET' && req.query.action === 'avis') {
    return await avisDeLaPrestataire(req, res, token)
  }

  // ─── « Mes disponibilites » : ce qu'elle a declare ────────────────────────
  if (req.method === 'GET' && req.query.action === 'disponibilites') {
    return await mesDisponibilites(req, res, token)
  }

  // ─── La fiche ménage d'un logement (spec fiches ménage §3.3) ─────────────
  if (req.method === 'GET' && req.query.action === 'fiche') {
    return await ficheDuLogement(req, res, token)
  }

  if (req.method === 'POST') {
    const { action, event_ids, booking_id, property_id, departure_date } = req.body || {}

    // --- Les notifications de la prestataire (PWA lot 3) ---
    if (action === 'push_abonner' || action === 'push_retirer') {
      return await gestePush(req, res, token, action)
    }

    // --- markRead ---
    // ⚠ GARDE DE PORTEUR, COMME LES AUTRES ECRITURES. Ce chemin n'en avait
    // aucune : il se contentait de `.eq('token', token)`, donc un lien orphelin
    // — ou desactive — pouvait encore faire taire son fil d'actualites. Le
    // cloisonnement tenait (on ne touche que les lignes de ce jeton), mais la
    // regle « pas de profil actif, pas d'ecriture » ne souffre pas d'exception :
    // c'est en laissant un seul chemin de cote qu'on rouvre une porte.
    if (action === 'markRead' && event_ids?.length) {
      const { data: pt, error: errTok } = await supabase
        .from('public_tokens').select('user_id').eq('token', token).maybeSingle()
      if (errTok) {
        console.error('[menages-public] lecture du token echec:', errTok.message)
        return res.status(503).json({ error: 'Service temporairement indisponible' })
      }
      if (!pt) return res.status(401).json({ error: 'Token invalide' })
      const porteur = await profilActifDuJeton(pt.user_id, token)
      if (porteur.statut) return refuserPorteur(res, porteur.statut)

      await supabase.from('menage_events').update({ read: true })
        .in('id', event_ids).eq('token', token)
      return res.json({ success: true })
    }

    // --- accepterMenage / refuserMenage : la boucle d'acquittement (spec §11.3) ---
    //
    // ⚠ NE CONCERNE QUE LE SUPPLEANT. Le referent (rang 1) est assigne d'office
    // et son menage nait `accepted` : il n'a rien a confirmer, et Regina ne verra
    // jamais ce bouton. Un suppleant, lui, recoit une offre — l'engager sans son
    // accord reviendrait a disposer du temps de quelqu'un.
    if (action === 'accepterMenage' || action === 'refuserMenage') {
      if (!booking_id || !property_id || !departure_date) {
        return res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' })
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
        return res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' })
      }
      return await repondreALOffre(req, res, token, {
        accepte: action === 'accepterMenage',
        propertyId: property_id, bookingId: booking_id, departureDate: departure_date
      })
    }

    // --- VALIDER UN MENAGE QU'ELLE PORTE (« Vu », 14 octobre 2026) ---
    //
    // ⚠ CE QUE CE GESTE COMBLE. Une prestataire a qui le menage est ATTRIBUE
    // D'OFFICE n'a rien a confirmer : son menage nait `accepted`, et personne
    // ne sait donc si elle l'a lu. L'hote n'avait qu'un indice de remplacement
    // — « a-t-elle ouvert sa page ? » — qui ne dit rien de CE menage-la.
    //
    // ⚠ CE N'EST NI UNE ACCEPTATION NI UN REFUS : il n'y a rien a refuser
    // d'office, et ce bouton ne transfere aucune responsabilite. Il dit
    // seulement « je l'ai vu », et c'est ce que l'hote attend.
    if (action === 'validerMenage') {
      if (!booking_id || !property_id || !departure_date) {
        return res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' })
      }
      // ⚠ LE FORMAT SE VERIFIE ICI AUSSI. Une date non normalisee retrouve la
      // ligne en Postgres tout en passant a cote d'une comparaison de chaines :
      // c'est le defaut deja ferme sur `prendreMenage`.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
        return res.status(400).json({ error: 'Date invalide' })
      }
      return await validerMonMenage(req, res, token, {
        propertyId: property_id, bookingId: booking_id, departureDate: departure_date
      })
    }

    // --- PRENDRE UN MENAGE QUE PERSONNE NE PORTE (refonte PWA v2, lot 2) ---
    //
    // Le pendant en ecriture de la liste `a_prendre` servie au GET. Les gardes y
    // sont REFAITES, une par une : celles de la lecture disent ce qu'on affiche,
    // elles ne protegent rien d'un appel forge.
    if (action === 'prendreMenage') {
      if (!booking_id || !property_id || !departure_date) {
        return res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' })
      }
      // ⚠ LE FORMAT SE VERIFIE ICI, comme pour `accepterMenage` et `markDone`.
      // Sans lui, la garde « pas un menage passe » — une comparaison de CHAINES —
      // se contourne avec une date non normalisee : « 2026-9-7 » est
      // lexicographiquement SUPERIEUR a « 2026-09-17 » (parce que '9' > '0'),
      // alors que Postgres le lit comme le 7 septembre pour retrouver la ligne.
      // Un menage passe devenait prenable par un appel forge ou un client bugue.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
        return res.status(400).json({ error: 'Date invalide' })
      }
      return await prendreUnMenage(req, res, token, {
        propertyId: property_id, bookingId: booking_id, departureDate: departure_date
      })
    }

    // --- SE RETIRER D'UN MENAGE QU'ELLE PORTE (refonte PWA v2, lot 5) ---
    //
    // Le pendant de `prendreMenage`. Avant le delai regle par l'hote, elle se
    // retire seule et le menage repasse « a prendre » ; au-dela, elle passe par
    // lui. Memes gardes refaites cote serveur.
    if (action === 'retirerMonMenage') {
      if (!booking_id || !property_id || !departure_date) {
        return res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' })
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
        return res.status(400).json({ error: 'Date invalide' })
      }
      return await retirerMonMenage(req, res, token, {
        propertyId: property_id, bookingId: booking_id, departureDate: departure_date
      })
    }

    // --- « Mes disponibilites » (lot 3.5) : elle DECLARE, l'hote corrige ---
    //
    // ⚠ ELLE NE DECLARE QUE DES INDISPONIBILITES. Ses JOURS ATTITRES
    // (`property_cleaning_providers.weekdays`) sont une decision de l'HOTE :
    // pouvoir s'en retirer elle-meme lui permettrait de quitter un bien sans
    // qu'il l'apprenne, alors qu'il compte sur elle pour le preparer. Decision du
    // product owner, 4 septembre 2026.
    if (action === 'declarerConge' || action === 'retirerConge') {
      return await mesConges(req, res, token, { retirer: action === 'retirerConge' })
    }

    // ⚠ ELLE REGLE SES JOURS HABITUELS DEPUIS SA PWA (decision du 15 septembre
    // 2026, revenant sur celle du meme jour). La version precedente les gardait
    // a l'hote seul — « c'est l'organisation du travail, pas une declaration
    // d'absence ». Thierry a tranche l'inverse : l'ecran « Mes jours » porte les
    // cases, donc le serveur doit exposer l'action.
    //
    // ⚠ CE QUE CE CHANGEMENT OUVRE, ET QUI N'EST PAS FERME ICI : elle peut
    // desormais se retirer d'un jour sur lequel l'hote compte, et RIEN NE L'EN
    // PREVIENT. La garde d'avant n'etait pas technique, elle etait la. Noté au
    // KB comme dette ouverte.
    //
    // ⚠ UNE SEULE ACTION, ET C'EST UNE CORRECTION DE REVIEW. La premiere version
    // exposait `poserRegle` et `retirerRegle` separement, et l'ecran enchainait
    // « retirer tout, puis reposer ». Le reseau d'un telephone coupe entre les
    // deux : le retrait passait, la pose non, et TOUTES ses regles
    // disparaissaient — donc « aucune regle active », donc DISPONIBLE TOUS LES
    // JOURS, pendant que l'ecran annoncait une panne serveur. Un seul appel
    // retire au client la possibilite d'etre interrompu au milieu.
    if (action === 'reglerMesJours') {
      return await reglerMesJours(req, res, token)
    }

    if (action === 'annoncerPlage') {
      return await annoncerMaPlage(req, res, token)
    }

    if (action === 'declarerIndisponibilite' || action === 'retirerIndisponibilite') {
      return await mesIndisponibilites(req, res, token, {
        retirer: action === 'retirerIndisponibilite'
      })
    }

    // ─── Le contrôle de fin de ménage (lot 2 du chantier fiches ménage) ────
    // Ouvrir (le tirage, fait ici s'il manque), envoyer une photo, valider —
    // valider MARQUE le ménage fait, par le même writer que `markDone`.
    if (action === 'controleOuvrir' || action === 'controlePhoto' || action === 'controleValider') {
      return await gesteControle(req, res, token, action)
    }

    // --- markDone : nouveau, avec table menage_done + garde-fous ---
    if (action === 'markDone') {
      if (!booking_id || !property_id || !departure_date) {
        return res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' })
      }

      // Validation format departure_date (YYYY-MM-DD)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(departure_date)) {
        return res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' })
      }

      // Garde-fou metier : on n'autorise pas un markDone sur un menage futur.
      // Regle : le voyageur doit etre parti (departure_date <= today, en heure
      // Europe/Paris). Cela evite qu'une femme de menage pre-coche par erreur,
      // ou qu'un test foire la valeur de last_menage_at pour le bien entier.
      const todayStr = todayInParis()
      if (departure_date > todayStr) {
        return res.status(400).json({
          error: 'Impossible de marquer un menage futur. Le voyageur n\'est pas encore parti.',
          today: todayStr,
          departure_date
        })
      }

      try {
        const { data: tokenData, error: errTok } = await supabase
          .from('public_tokens').select('user_id').eq('token', token).maybeSingle()
        // ⚠ UNE PANNE N'EST PAS UN TOKEN INVALIDE — et ici la difference DETRUIT
        // du travail. Le front supprime l'action de sa file d'attente sur tout
        // 4xx (le serveur a tranche, inutile de rejouer) : un timeout PostgREST
        // pendant la resynchro effacait donc silencieusement un « menage fait »,
        // et le visuel revenait en arriere. Un 503 laisse l'action en file.
        if (errTok) {
          console.error('[menages-public] lecture du token echec:', errTok.message)
          return res.status(503).json({ error: 'Service temporairement indisponible' })
        }
        if (!tokenData) return res.status(401).json({ error: 'Token invalide' })

        const userId = tokenData.user_id

        // ⚠ Garde de propriete : voir `menageDeCePorteur`.
        const droit = await menageDeCePorteur(userId, token, {
          propertyId: property_id, bookingId: booking_id, departureDate: departure_date })
        if (droit.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
        // Lien sans profil actif : invalide, comme partout ailleurs.
        if (droit.refus) return refuserPorteur(res, droit.refus)
        if (droit.autorise === 'perimetre') {
          const p = await bienDansLePerimetre(userId, token, property_id)
          if (p.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
          if (!p.autorise) return res.status(403).json({ error: 'Ce ménage ne vous est pas attribué' })
        } else if (!droit.autorise) {
          return res.status(403).json({ error: droit.motif === 'offre'
            ? 'Acceptez d\'abord ce ménage'
            : 'Ce ménage ne vous est pas attribué' })
        }

        // ⚠ UN CONTRÔLE DEMANDÉ SE REND AVANT LE « FAIT » (décision D4 de
        // Thierry, spec fiches ménage §4.3). Le tirage se fait ici s'il manque :
        // un `markDone` direct — ancienne version de l'app, appel à la main —
        // ne contourne pas le contrôle. 409 : l'app ouvre l'étape « Contrôle ».
        // Une panne coupe en 503 (l'action reste dans la file hors ligne) :
        // ne pas savoir n'est pas « rien de demandé ».
        const { data: mCtl, error: eCtl } = await supabase.from('menages')
          .select('id, property_id, departure_date').eq('user_id', userId)
          .eq('property_id', String(property_id)).eq('booking_id', String(booking_id))
          .eq('departure_date', departure_date).maybeSingle()
        if (eCtl) return res.status(503).json({ error: 'Service temporairement indisponible' })
        // ⚠ UN MÉNAGE DÉJÀ FAIT NE SE TIRE PLUS (review 2, M14) : un « Fait »
        // rejoué par la file après que l'hôte a marqué le ménage fait tirait
        // alors pour la première fois — 409, et « attendu » à jamais sur le
        // planning de l'hôte.
        const df = mCtl ? await dejaFaitEnBase(userId, property_id, booking_id, departure_date) : { fait: false }
        if (df.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
        if (mCtl && !df.fait) {
          const ctl = await controle.controleDuMenage(supabase, { userId, menage: mCtl, aujourdhui: todayStr })
          if (!ctl.ok) return res.status(503).json({ error: 'Service temporairement indisponible' })
          if (ctl.blocs.length) {
            return res.status(409).json({ error: 'Contrôle de fin de ménage à faire', controle: true, code: 'controle' })
          }
          // Des blocs tirés dont l'hôte a retiré toutes les lignes depuis : ils
          // se valident VIDES, et le ménage passe. Une ligne ajoutée entre-temps
          // fait refuser la validation : l'étape « Contrôle » s'ouvre.
          if (ctl.attente.length) {
            const v = await controle.validerControle(supabase, { userId, menage: mCtl, reponses: [], providerId: null })
            if (v.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
            if (v.refus) return res.status(409).json({ error: 'Contrôle de fin de ménage à faire', controle: true, code: 'controle' })
          }
        }

        // ⚠ LES BLOCS PÉRIODIQUES RÉPONDUS (lot 3b, D11), AVANT le « Fait » :
        // une panne coupe en 503 et la file hors ligne rejoue — ses réponses
        // ne se perdent pas. Sans `periodiques` dans le corps (ancienne
        // version de l'app), rien n'est écrit : le placement dira « pas fait ».
        if (mCtl && Array.isArray((req.body || {}).periodiques)) {
          const porteuse = await profilActifDuJeton(userId, token)
          if (porteuse.statut) return refuserPorteur(res, porteuse.statut)
          const pr = await periodiques.rendreAuFait(supabase, { userId, menage: mCtl,
            reponses: req.body.periodiques, providerId: porteuse.profil.id })
          if (!pr.ok) return res.status(503).json({ error: 'Service temporairement indisponible' })
        }

        // ⚠ LE WRITER PARTAGE (lib/cleaning/menage-fait) : la PWA et l'ecran
        // de l'hote ecrivent par la MEME porte, chacun derriere SES gardes.
        // `done_by_token` porte le jeton : c'est la trace qui dit que c'est
        // la prestataire elle-meme qui a marque.
        // `majStatut: true` — elle sort du logement : il est propre MAINTENANT.
        const fait = await marquerFait(supabase, {
          userId, propertyId: property_id, bookingId: booking_id,
          departureDate: departure_date, parToken: token, majStatut: true
        })
        if (!fait.ok) {
          console.error('[Menage] Erreur insert menage_done:', fait.message)
          return res.status(500).json({ error: 'Erreur enregistrement menage' })
        }
        // ⚠ LE JOURNAL NE DIT « ready » QUE SI C'EST VRAI : `markReady` peut
        // échouer en silence (il ne bloque pas), et un log qui l'affirme quand
        // même fait chercher la panne ailleurs (revue de 7f79406).
        console.log(`[Menage] ${property_id} booking ${booking_id} dep ${departure_date}` +
                    (fait.statutMaj ? ' -> ready' : ' (statut NON mis a jour)'))
        return res.json({ success: true, message: 'Menage marque, logement pret' })
      } catch (err) {
        console.error('[Menage] markDone erreur:', err.message)
        return res.status(500).json({ error: err.message })
      }
    }

    // --- markUndone : nouveau, vraie suppression cote serveur ---
    if (action === 'markUndone') {
      if (!booking_id || !property_id || !departure_date) {
        return res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' })
      }

      try {
        const { data: tokenData, error: errTok } = await supabase
          .from('public_tokens').select('user_id').eq('token', token).maybeSingle()
        // ⚠ UNE PANNE N'EST PAS UN TOKEN INVALIDE — et ici la difference DETRUIT
        // du travail. Le front supprime l'action de sa file d'attente sur tout
        // 4xx (le serveur a tranche, inutile de rejouer) : un timeout PostgREST
        // pendant la resynchro effacait donc silencieusement un « menage fait »,
        // et le visuel revenait en arriere. Un 503 laisse l'action en file.
        if (errTok) {
          console.error('[menages-public] lecture du token echec:', errTok.message)
          return res.status(503).json({ error: 'Service temporairement indisponible' })
        }
        if (!tokenData) return res.status(401).json({ error: 'Token invalide' })

        const userId = tokenData.user_id

        // ⚠ Garde de propriete : voir `menageDeCePorteur`.
        const droit = await menageDeCePorteur(userId, token, {
          propertyId: property_id, bookingId: booking_id, departureDate: departure_date })
        if (droit.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
        // Lien sans profil actif : invalide, comme partout ailleurs.
        if (droit.refus) return refuserPorteur(res, droit.refus)
        if (droit.autorise === 'perimetre') {
          const p = await bienDansLePerimetre(userId, token, property_id)
          if (p.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
          if (!p.autorise) return res.status(403).json({ error: 'Ce ménage ne vous est pas attribué' })
        } else if (!droit.autorise) {
          return res.status(403).json({ error: droit.motif === 'offre'
            ? 'Acceptez d\'abord ce ménage'
            : 'Ce ménage ne vous est pas attribué' })
        }

        // Suppression de la ligne menage_done
        // ⚠ LE WRITER PARTAGE, comme markDone : il recale `last_menage_at`
        // sur le ménage fait le plus récent qui RESTE, et ne touche à rien
        // s'il n'en reste aucun (cette date peut venir d'ailleurs).
        const defait = await defaireFait(supabase, {
          userId, propertyId: property_id, bookingId: booking_id, departureDate: departure_date
        })
        if (!defait.ok) {
          console.error('[Menage] Erreur delete menage_done:', defait.message)
          return res.status(500).json({ error: 'Erreur suppression menage' })
        }
        console.log(`[Menage] markUndone ${property_id} booking ${booking_id} dep ${departure_date}`)
        return res.json({ success: true, message: 'Menage decoche' })
      } catch (err) {
        console.error('[Menage] markUndone erreur:', err.message)
        return res.status(500).json({ error: err.message })
      }
    }

    return res.status(400).json({ error: 'Action inconnue' })
  }

  // --- GET planning public ---
  try {
    const { data: tokenData, error: tokenError } = await supabase
      .from('public_tokens').select('user_id, label, property_ids, visibility_days')
      .eq('token', token).maybeSingle()

    // Meme regle que les deux chemins d'ecriture ci-dessus : la panne coupe en
    // 503, elle ne se fait pas passer pour un lien invalide.
    if (tokenError) {
      console.error('[menages-public] lecture du token echec:', tokenError.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if (!tokenData) return res.status(401).json({ error: 'Token invalide' })

    const userId         = tokenData.user_id
    const visibilityDays = tokenData.visibility_days || 30

    // ⚠ LA GARDE DE PORTEUR PASSE AVANT LES LECTURES LOURDES — constat de review.
    // Elle etait posee apres `properties` ET `bookings_snapshot` (la fenetre
    // entiere) : un jeton orphelin ou revoque — le cas meme qui motive tout ce
    // lot — payait donc le chemin de lecture complet avant son 401, sur un
    // endpoint sans session qu'un porteur de lien peut marteler. Rien ne change
    // dans la semantique, seulement dans ce qu'un refus coute.
    const porteur = await profilActifDuJeton(userId, token)
    if (porteur.statut) return refuserPorteur(res, porteur.statut)
    const profilPresta = porteur.profil

    // ⚠ L'ÉTAT DES NOTIFICATIONS SE LIT EN PARALLÈLE DU RESTE (spec §8.1) :
    // lancé ici, attendu au moment de répondre. Aucun appel de plus pour la
    // page, une lecture de plus côté serveur, et sa panne ne coupe rien —
    // la page dira « on ne sait pas », pas « pas abonnée ».
    const pushLu = abosPresta.lister({ profilId: profilPresta.id, db: supabase })
      .catch(() => ({ ok: false, motif: 'lecture_impossible' }))
    // Les logements dont elle peut lire la FICHE (spec fiches-menage §3.3) :
    // la même règle que `ficheDuLogement`, lue en parallèle. Une panne rend
    // `null` — l'app garde alors ce qu'elle avait, sans rien effacer.
    const confiesLu = fiche.biensConfies(supabase, { userId, profilId: profilPresta.id,
      perimetre: tokenData.property_ids || [], depuis: jourMoins(todayInParis(), JOURS_PASSES_FICHE) })
      .catch(() => ({ panne: true }))

    // Biens du prestataire : lecture de la table `properties` (dual-provider,
    // ZERO appel Beds24). Cle universelle = provider_property_id, deja utilisee par
    // les tokens (property_ids), menage_done, property_status et bookings_snapshot.
    // `provider` est indispensable pour lire le statut des lignes bookings_snapshot
    // ecrites AVANT l'unification : elles portent le statut BRUT du provider et
    // aucun champ `provider`. Sans ce defaut, un blocage proprietaire Beds24
    // ('black') retomberait sur le fallback 'confirmed' -> menage fantome.
    // ⚠ L'APP DE LA PRESTATAIRE SUIT LA MEME REGLE QUE L'ECRAN DE L'HOTE, et
    // par le MEME module : un bien archive reste tant qu'il a un depart a venir
    // (decision de Thierry du 3 novembre 2026). Un `sansArchives` ici retirait
    // de son planning un menage prevu demain sur un sejour deja vendu.
    //
    // ⚠ `archive_le` EST DONC SELECTIONNEE : la regle est pure, elle juge
    // l'objet qu'on lui donne, et sans cette colonne elle voit `undefined`
    // partout — donc aucun bien archive, donc aucun retrait. Le defaut serait
    // silencieux et le test vert si le banc injectait la colonne a la main.
    const { data: propRows, error: errProps } = await supabase
      .from('properties')
      .select('provider_property_id, name, provider, checkout_time, photo_url, archive_le')
      .eq('user_id', userId)
      .not('provider_property_id', 'is', null)
    // ⚠ L'ERREUR ETAIT AVALEE, trois instructions avant la garde `errSnaps`.
    // Constat de review du 7 septembre. Une panne rendait `propRows` null, donc
    // `properties` vide, donc `propIds` vide, donc le bloc de lecture des
    // reservations entierement SAUTE — et la prestataire voyait un planning
    // vide, indiscernable de « rien a faire aujourd'hui ». C'est le symptome
    // exact de l'incident du jour, atteint par une autre porte restee ouverte.
    if (errProps) {
      console.error('[menages-public] lecture properties echec:', errProps.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }

    const allowedIds = (tokenData.property_ids || []).map(String)
    const properties = (propRows || [])
      .filter(p => !allowedIds.length || allowedIds.includes(String(p.provider_property_id)))
      .map(p => ({ id: String(p.provider_property_id), name: p.name, provider: p.provider,
                   checkout_time: p.checkout_time, photo: p.photo_url || null,
                   archive_le: p.archive_le || null }))
    const propNameById = {}
    const propProviderById = {}
    properties.forEach(p => { propNameById[p.id] = p.name; propProviderById[p.id] = p.provider })

    const today   = new Date(); today.setHours(0,0,0,0)
    const maxDate = new Date(today); maxDate.setDate(maxDate.getDate() + visibilityDays)
    // On remonte aussi les 14 derniers jours pour que la femme de menage
    // puisse marquer des menages en retard (ex: depart hier, menage fait
    // le lendemain). Au-dela de 14 jours on considere que le menage est
    // perdu et ne fait plus partie du planning actif.
    const minDate  = new Date(today); minDate.setDate(minDate.getDate() - 14)
    const dateFrom = minDate.toISOString().split('T')[0]
    const dateTo   = maxDate.toISOString().split('T')[0]

    // Reservations : lecture bookings_snapshot (alimentee par la couche sync, tous
    // providers). Mappe vers la MEME forme que l'ancien retour Beds24 -> contrat
    // front inchange. Annulations exclues (pas de menage sur une reservation annulee).
    const propIds = properties.map(p => p.id)
    let allBookings = []
    if (propIds.length) {
      // ⚠ LE FILTRE DE DATES EST DANS LA REQUETE, PAS APRES. INCIDENT DU
      // 7 SEPTEMBRE 2026.
      // Cette lecture ne filtrait que par hote et par bien, et la fenetre etait
      // appliquee en JavaScript ensuite. PostgREST plafonne un rendu a 1000
      // lignes : au-dela, il en rend 1000 SANS ERREUR et sans le dire.
      // Mesure du jour : 1418 lignes correspondantes, 1000 rendues.
      //
      // Le backfill de l'historique du 5 septembre a fait passer la table de 214
      // a 1437 lignes. Depuis, les reservations les PLUS RECENTES tombaient hors
      // du rendu : leur menage arrivait bien, la reservation non, et l'ecran —
      // qui joint les deux — n'affichait rien. Une mission assignee et acceptee
      // etait invisible pour la prestataire.
      //
      // Aggravant : sans `order by`, les 1000 lignes rendues sont ARBITRAIRES.
      // Deux appels peuvent ne pas rendre le meme ensemble.
      //
      // Filtrer sur les dates ICI ramene le rendu a quelques dizaines de lignes :
      // la troncature ne peut plus se produire. C'est ce que font deja
      // api/menages.js et lib/moteur-coeur.js.
      const { data: snaps, error: errSnaps } = await supabase
        .from('bookings_snapshot')
        .select('booking_id, property_id, snapshot')
        .eq('user_id', userId)
        .in('property_id', propIds)
        .gte('snapshot->>departure', dateFrom)
        .lte('snapshot->>departure', dateTo)
      // ⚠ L'erreur etait AVALEE. Une panne rendait `snaps` indefini, donc zero
      // reservation, donc un planning vide — indiscernable de « rien a faire
      // aujourd'hui » pour la prestataire. Meme regle que partout ailleurs sur
      // ce chemin : on coupe plutot que de rendre une liste faussement vide.
      if (errSnaps) {
        console.error('[menages-public] lecture bookings_snapshot echec:', errSnaps.message)
        return res.status(503).json({ error: 'Service temporairement indisponible' })
      }
      allBookings = (snaps || [])
        .map(s => {
          const snap = s.snapshot || {}
          return {
            id:        String(s.booking_id),
            propId:    String(s.property_id),
            propName:  propNameById[String(s.property_id)] || '',
            arrival:   snap.arrival || null,
            departure: snap.departure || null,
            firstName: snap.firstName || '',
            lastName:  snap.lastName || '',
            numAdult:  snap.numAdult ?? null,
            numChild:  snap.numChild ?? null,
            status:    readStatus(snap, propProviderById[String(s.property_id)])
          }
        })
        // Seul un statut canonique 'confirmed' donne lieu a un menage : un blocage
        // proprietaire Beds24 ('black') ou une demande non confirmee ('request')
        // creait un menage fantome au planning (audit E5).
        .filter(b => b.status === STATUS.CONFIRMED)
        // Redondant avec le filtre SQL ci-dessus, et garde exprès : il coute
        // rien et il protege si la requete venait a changer.
        .filter(b => b.departure && b.departure >= dateFrom && b.departure <= dateTo)
    }

    // ─── FILTRAGE PAR PRESTATAIRE (spec §11.5) ─────────────────────────────
    // ⚠ LE FILTRE PASSE DU BIEN A LA PERSONNE. Tant que la PWA filtrait par
    // `public_tokens.property_ids`, deux prestataires sur un meme bien voyaient
    // chacune TOUS les menages de l'autre — le cas qui motive tout ce chantier.
    //
    // ⚠ LE PONT DE CONVERGENCE EST FERME (14 septembre 2026). Il laissait un
    // jeton sans profil retomber sur l'ANCIEN filtrage — par bien — pour ne voir
    // « que ce qui n'est assigne a personne ». Deux choses l'ont condamne :
    //   - les RESERVATIONS, elles, n'etaient filtrees par rien d'autre : le lien
    //     orphelin de Tiphaine rendait 11 sejours d'Ofuro Futari avec les noms
    //     des voyageurs, alors que ce profil est inactif et sans acces ;
    //   - un repli « par bien » est precisement ce que le lot 2.2 a remplace.
    //     Le garder en secours, c'etait garder la faille qu'on venait de fermer.
    // Desormais : pas de profil actif, pas d'acces. La garde elle-meme est posee
    // PLUS HAUT, avant les lectures lourdes — voir `profilActifDuJeton`.
    // ⚠ `vu_le` NE DOIT PAS POUVOIR EMPORTER LE PLANNING (constat de la revue
    // de 20fb83d). Une migration se colle A LA MAIN apres le push : entre les
    // deux, un `select` qui nomme la colonne echoue EN ENTIER (42703), et ce
    // GET rend 503 — la page de CHAQUE prestataire affiche « service
    // indisponible », pour un bouton de confort. On relit donc sans elle, et
    // le bouton « Vu » disparait le temps que la colonne arrive.
    // `id`, `assigned_by`, `assignment_mode` : la regle « cache a la porteuse »
    // (spec menages-rang-et-vu §2) ne cache jamais un menage que l'hote lui a
    // confie a la main, et lit la memoire des refus par `id`. Aucun des trois
    // ne sort dans la reponse (la projection plus bas est explicite).
    const COLONNES_MENAGE = 'id, booking_id, property_id, departure_date, status, provider_id, offered_to, proposee_a, offer_expires_at, assigned_by, assignment_mode'
    const COLONNES_VALIDATION = 'vu_le, vu_par'
    const requeteMenages = (colonnes) => supabase.from('menages')
      .select(colonnes)
      .eq('user_id', userId)
      .neq('status', 'cancelled')
      .gte('departure_date', dateFrom)
      .lte('departure_date', dateTo)
    // ⚠ DEUX FAMILLES DE MENAGES POUR UNE PRESTATAIRE IDENTIFIEE :
    //   - ceux qu'elle PORTE (`provider_id`), y compris ceux qu'on est en train
    //     de proposer a quelqu'un d'autre — ils restent les siens tant que
    //     personne n'a accepte ;
    //   - ceux qu'on lui PROPOSE (elle est dans `proposee_a`), qu'elle ne porte pas encore.
    // Les confondre, c'etait soit lui retirer un menage dont elle reste
    // responsable, soit lui en attribuer un qu'elle n'a pas accepte.
    // ⚠ « ON LE LUI PROPOSE » = elle est DANS le tour (`proposee_a` contient
    // son identifiant, spec proposition-par-rang) — ses collegues du meme rang
    // aussi, et chacune ne voit que SA proposition.
    const lireMesMenages = (colonnes) => requeteMenages(colonnes)
      .or(`provider_id.eq.${profilPresta.id},proposee_a.cs.{${profilPresta.id}}`)
    // ⚠ `type` (menage de l'hote, migration 2026-12-03) SE DEGRADE A PART, et
    // AVANT `vu_le` : la plus recente des deux colonnes est la plus susceptible
    // de manquer, et elle ne doit pas emporter le bouton « Vu » avec elle. Sans
    // `type`, un menage de l'hote ne peut pas exister (sa creation l'ecrit) :
    // la page reste juste.
    let { data: mn, error: errMen } = await lireMesMenages(`${COLONNES_MENAGE}, type, ${COLONNES_VALIDATION}`)
    if (errMen && colonneAbsente(errMen)) {
      console.warn('[menages-public] menages.type absente : migration 2026-12-03-menages-sans-reservation non appliquee')
      ;({ data: mn, error: errMen } = await lireMesMenages(`${COLONNES_MENAGE}, ${COLONNES_VALIDATION}`))
    }
    if (errMen && colonneAbsente(errMen)) {
      console.warn('[menages-public] menages.vu_le absente : migration 2026-10-14-menage-vu-le non appliquee')
      ;({ data: mn, error: errMen } = await lireMesMenages(COLONNES_MENAGE))
    }
    // ⚠ Une liste vide par panne serait indiscernable d'« aucun menage », et la
    // prestataire conclurait qu'elle n'a rien a faire aujourd'hui.
    if (errMen) {
      console.error('[menages-public] lecture des menages echec:', errMen.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    // ⚠ CE QU'ELLE PORTE MAIS QUE CELLES CLASSEES AU-DESSUS D'ELLE PEUVENT
    // ENCORE PRENDRE SORT DE SA LISTE (decisions de Thierry du 17 decembre 2026,
    // docs/specs/spec-menages-rang-et-vu.md) : « elle le voit quand il n'est pas
    // pris par les personnes du rang au-dessus d'elle ». Vecu le jour meme :
    // Sophia voyait le menage du 18 avec « propose a quelqu'un » ET « il reste
    // le votre », et personne ne comprenait si elle l'avait. Retire ICI, avant
    // la jointure : il quitte donc aussi son calendrier, sa liste des 30 jours
    // et ses pastilles. Ce qu'on lui PROPOSE n'est pas touche.
    // ⚠ UNE PANNE NE CACHE RIEN (`cachesEnBase` rend un ensemble vide) : elle
    // retrouve l'affichage d'avant ce lot, jamais un menage perdu.
    if (Array.isArray(mn) && mn.length) {
      const siensPortes = mn.filter(m => String(m.provider_id || '') === String(profilPresta.id))
        .map(m => ({ ...m, user_id: userId, _ligne: m }))
      if (siensPortes.length) {
        const caches = await cachesEnBase(supabase, siensPortes)
        if (caches.size) {
          const retires = new Set([...caches].map(m => m._ligne))
          mn = mn.filter(m => !retires.has(m))
        }
      }
    }
    // ⚠ TOUJOURS UN TABLEAU depuis la fermeture du pont de convergence : il n'y a
    // plus de porteur non identifie, donc plus de `null` a distinguer d'« aucun
    // menage ». Le front garde sa garde `Array.isArray` — elle ne coute rien et
    // protege d'une reponse d'une version anterieure encore en cache.
    const menagesAssignes = mn || []
    const siens = new Set((mn || []).map(m =>
      `${String(m.property_id)}|${String(m.booking_id)}|${m.departure_date}`))
    // ⚠ LES SEJOURS RETENUS DES BIENS DU JETON, AVANT le filtre par personne.
    // Ils ne sortent JAMAIS dans la reponse : ils servent seulement a savoir si
    // un bien ARCHIVE a encore un depart a venir (constat 2 de la revue du
    // 7 novembre 2026, voir `archivesEpuisees` plus bas).
    const sejoursDesBiens = allBookings
    // ⚠ LE FILTRE S'APPLIQUE DANS LES DEUX CAS. Un seul chemin non filtre
    // suffisait a rouvrir la fuite ; il n'y en a plus.
    allBookings = allBookings.filter(b =>
      siens.has(`${b.propId}|${String(b.id)}|${b.departure}`))

    // ─── LES MENAGES DE L'HOTE (spec menage-sans-reservation §3.8) ──────────
    // ⚠ AUCUNE RESERVATION NE LES PORTE : sans ce bloc, la jointure ci-dessus
    // les effacait, et la prestataire ne voyait pas un menage que l'hote venait
    // de lui confier. On les sert SOUS LA FORME D'UNE RESERVATION, parce que
    // l'ecran fabrique chaque menage a partir d'une reservation
    // (`enrichirMenage`) — mais SANS AUCUNE DONNEE DE SEJOUR : ni voyageur, ni
    // arrivee, ni occupation. `origine` et `type` disent a l'ecran ce qu'il
    // affiche a la place.
    // ⚠ CEUX QU'ELLE PORTE, SUR SES BIENS SEULEMENT. La lecture des menages ne
    // filtre pas par bien (la jointure le faisait pour les autres) : un menage
    // confie avant que l'hote ne retire ce logement de son lien ne doit pas
    // sortir par ici.
    const biensDuLien = new Set(propIds.map(String))
    for (const m of menagesAssignes) {
      if (!menageHote.estMenageDeLHote(m)) continue
      if (m.provider_id !== profilPresta.id) continue
      if (!biensDuLien.has(String(m.property_id))) continue
      allBookings.push({
        id: String(m.booking_id), propId: String(m.property_id),
        propName: propNameById[String(m.property_id)] || '',
        arrival: null, departure: m.departure_date,
        firstName: '', lastName: '', numAdult: null, numChild: null,
        status: STATUS.CONFIRMED,
        origine: 'hote', type: m.type || null,
        // Le libelle, en francais comme toute sa page : il y remplace le nom du
        // voyageur. Sans `type` lisible, un libelle neutre plutot qu'un vide.
        libelle: (menageHote.libelleDuType(m.type) || {}).titre || 'Ménage de votre hôte'
      })
    }

    const bookingIds = allBookings.map(b => String(b.id))
    let comments = []
    if (bookingIds.length) {
      const { data: cd } = await supabase.from('menage_comments')
        .select('booking_id, departure_date, comment, property_id')
        .eq('user_id', userId).in('booking_id', bookingIds)
      comments = cd || []
    }

    // ⚠ LE FIL D'ACTUALITES EST FILTRE LUI AUSSI.
    // `menage_events` est diffuse PAR BIEN (lib/cleaning/sync-menages.js) : tout
    // token dont `property_ids` couvre le bien recoit une ligne, sans aucune
    // notion de prestataire — la table n'a pas de `provider_id`. Lu par
    // `.eq('token', …)` seul, ce fil affichait donc a une nouvelle prestataire
    // le nom du voyageur, l'arrivee et le depart de CHAQUE reservation du bien,
    // y compris les menages de quelqu'un d'autre. Le filtrage des reservations
    // ne servait a rien tant que cette porte restait ouverte.
    //
    // On garde les evenements qui portent sur un menage a elle, plus ceux qui ne
    // designent aucune reservation (les notes de l'hote, `event_type = 'note'`,
    // qui s'adressent au porteur du lien).
    const { data: eventsBruts } = await supabase.from('menage_events').select('*')
      .eq('token', token).eq('read', false)
      .gte('created_at', new Date(Date.now() - visibilityDays * 86400000).toISOString())
      .order('created_at', { ascending: false }).limit(50)
    const bookingsSiens = new Set(allBookings.map(b => `${b.propId}|${String(b.id)}`))
    const eventsData = (eventsBruts || []).filter(e =>
      e.event_type === 'note' ||
      bookingsSiens.has(`${String(e.property_id)}|${String(e.booking_id)}`))

    // ─── MENAGES A PRENDRE (refonte PWA v2, lot 2) ─────────────────────────
    //
    // Ceux que PERSONNE ne porte, sur SES biens. C'est la resolution humaine qui
    // manque a des menages ou l'automatisme est bloque :
    //   `orphaned`   — quelqu'un a REFUSE, ou toutes les candidates ont ete
    //                  sollicitees sans suite. Le cron ne les reassigne jamais
    //                  (« une boucle dont personne ne sortirait »).
    //   `unassigned` — aucune candidate disponible ce jour-la. Le cron reessaie
    //                  toutes les cinq minutes, sans succes, par conception.
    // Dans les deux cas l'hote a deja ete alerte, et rien ne se debloque seul.
    //
    // ⚠ ON ROUVRE ICI, DELIBEREMENT, UNE FORME DE LECTURE FERMEE LE 14 SEPTEMBRE.
    // Le « pont de convergence » laissait un jeton SANS PROFIL voir « ce qui
    // n'est assigne a personne » — et le lien orphelin de Tiphaine rendait
    // 11 sejours avec les NOMS DES VOYAGEURS. Ce qui rend cette lecture-ci sure
    // n'est pas qu'elle soit plus petite, c'est qu'elle porte les trois gardes
    // qui manquaient a l'autre :
    //   1. PROFIL ACTIF EXIGE — `profilActifDuJeton`, verifie bien plus haut ;
    //   2. SES BIENS UNIQUEMENT — `propIds`, deja resolu depuis le token ;
    //   3. AUCUNE DONNEE VOYAGEUR — ni nom, ni occupation, ni arrivee. Un menage
    //      qui n'est pas le sien lui dit OU et QUAND, jamais QUI. C'est
    //      exactement la difference avec ce qui a fuite.
    //
    // ⚠ `assigned_by = 'manual'` NE SUFFIT PAS A RECONNAITRE LA DECISION DE
    // L'HOTE. Trois ecrivains posent ce verrou, avec DEUX sens :
    //   api/menages.js         -> `unassigned` + manual : l'hote DESASSIGNE ;
    //   ce fichier (refus)     -> `orphaned`   + manual : quelqu'un a REFUSE et
    //                             plus personne ne porte le menage ;
    //   sync-menages-entite.js -> `orphaned`   + manual : resurrection SANS
    //                             porteuse (refus, « Personne », porteuse
    //                             desactivee) ; avec une porteuse active, elle
    //                             revient `accepted` chez elle (29 novembre 2026).
    // Un refus n'est PAS une decision de l'hote. C'est donc le STATUT qui
    // tranche : `unassigned` + manual = on n'y touche pas ; `orphaned` = personne
    // ne porte, on propose.
    //
    // ⚠ IMPRECISION CONNUE ET ASSUMEE : une resurrection force `orphaned` meme
    // sur un verrou d'hote, qui redevient donc proposable. Il faut qu'une
    // reservation disparaisse puis revienne sur un menage desassigne a la main.
    // Se tromper dans ce sens-la rend un menage a quelqu'un ; se tromper dans
    // l'autre laisse un logement sale. Le vrai correctif est un marqueur distinct
    // en base — `assigned_by` melange « decision de l'hote » et « refus ».
    //
    // ⚠ `provider_id` ET `proposee_a` DOIVENT ETRE NULS. Un menage propose a
    // quelqu'un d'autre n'est pas libre : l'afficher « a prendre » lancerait une
    // course avec une collegue qui s'apprete peut-etre a repondre.
    //
    // ⚠ PAS DE MENAGE PASSE (decision du 17 septembre) : un depart d'hier ne se
    // reprend pas. Borne en heure de PARIS — entre minuit et 2 h l'ete, l'UTC est
    // encore la veille et proposerait un jour deja ecoule.
    let aPrendre = []
    if (propIds.length) {
      const debutPrise = todayInParis()
      const { data: libres, error: errLibres } = await supabase.from('menages')
        .select('booking_id, property_id, departure_date, status')
        .eq('user_id', userId)
        .in('property_id', propIds)
        .in('status', ['orphaned', 'unassigned'])
        .is('provider_id', null)
        .is('proposee_a', null)
        // ⚠ ON N'ECARTE QUE LE COUPLE `unassigned` + `manual` : la desassignation
        // par l'hote. `orphaned` passe quel que soit `assigned_by` — un REFUS pose
        // lui aussi ce verrou, et c'est precisement le cas qu'on veut proposer.
        // S'y fier seul vidait la fonctionnalite de son cas principal.
        // (`assigned_by <> 'manual'` en SQL vaut NULL, donc faux, quand la colonne
        // est nulle : il faut nommer le NULL explicitement.)
        .or('status.eq.orphaned,assigned_by.is.null,assigned_by.neq.manual')
        // ⚠ JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.8) :
        // l'hote a choisi la personne. Celle qui s'en retire le lui rend, pas a
        // ses collegues. Filtre EN BASE, avant la borne : sinon des menages de
        // l'hote occuperaient le lot et pousseraient de vrais menages libres
        // hors de la liste.
        .not('booking_id', 'like', `${menageHote.PREFIXE}%`)
        .gte('departure_date', debutPrise > dateFrom ? debutPrise : dateFrom)
        .lte('departure_date', dateTo)
        .order('departure_date', { ascending: true })
        .limit(200)
      // Meme regle que les autres lectures de ce chemin : on coupe plutot que de
      // rendre une liste faussement vide. « Rien a prendre » et « la lecture a
      // echoue » ne doivent pas se ressembler — c'est ce que ce fichier repete
      // partout ailleurs, et une reponse partielle serait un piege pose pour le
      // lot d'apres.
      if (errLibres) {
        console.error('[menages-public] lecture des menages a prendre echec:', errLibres.message)
        return res.status(503).json({ error: 'Service temporairement indisponible' })
      }
      aPrendre = (libres || [])
        .map(m => ({
          booking_id: String(m.booking_id),
          property_id: String(m.property_id),
          // Le NOM du bien, parce qu'un identifiant ne se lit pas. Rien d'autre
          // du sejour : ni voyageur, ni occupation.
          property_name: propNameById[String(m.property_id)] || '',
          departure_date: m.departure_date,
          status: m.status
        }))
    }

    // NOUVEAU : on renvoie aussi la liste des menages deja faits cote serveur.
    // Le front fera l'union avec son localStorage (offline) avant affichage.
    // On filtre uniquement sur les biens autorises ET la fenetre temporelle
    // pour eviter de balancer tout l'historique.
    // ⚠ LANCE ICI, PAS PLUS BAS. Le chemin du planning est celui que f90874f
    // vient d'accelerer : un aller-retour de plus, EN SERIE, pour une valeur qui
    // ne sert qu'a griser un bouton, le rallongeait pour tout le monde. La
    // promesse part avant la lecture des menages faits et se recupere apres.
    const promesseDelai = delaiDeRetrait(userId)

    // ─── LES MENAGES PRIS PAR D'AUTRES (spec visibilite, 2 octobre 2026) ───
    // Rien sans autorisation explicite de l'hote sur sa fiche ; le reglage est
    // relu a CHAQUE lecture, ici, cote serveur. Une panne coupe (503) : une vue
    // vide ferait croire qu'aucune collegue ne travaille, une vue pleine
    // montrerait ce qu'on n'a pas autorise.
    // ⚠ LANCEE EN PROMESSE, comme le delai : attendue juste avant la reponse.
    const promesseAutrui = menagesDAutrui({ userId, profilId: profilPresta.id, properties,
                                            dateFrom, dateTo, siens })

    const propIdsForDone = (allowedIds.length ? allowedIds : properties.map(p => String(p.id)))
    let doneList = []
    if (propIdsForDone.length) {
      const { data: dd } = await supabase.from('menage_done')
        .select('booking_id, property_id, departure_date, done_at')
        .eq('user_id', userId)
        .in('property_id', propIdsForDone)
        .gte('departure_date', dateFrom)
        .lte('departure_date', dateTo)
      // ⚠ RESTREINT AUX MENAGES QUI SONT LES SIENS. Cette liste etait calculee
      // sur les biens du TOKEN : elle laissait passer les `booking_id` et les
      // dates des menages termines par l'autre prestataire — a travers le filtre
      // que ce lot vient d'installer.
      doneList = (dd || []).filter(d =>
        siens.has(`${String(d.property_id)}|${String(d.booking_id)}|${d.departure_date}`))
    }

    // ⚠ UNE PANNE ICI NE COUPE PAS LE PLANNING, contrairement aux reservations :
    // ne pas connaitre le delai grise un bouton de retrait, ce qui est prudent.
    // Faire tomber tout l'ecran pour cela cacherait ses menages du jour.
    const lu = await promesseDelai
    const autrui = await promesseAutrui
    if (autrui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
    const delaiRetrait = lu.erreur ? null : lu.heures

    // ─── « VUE IL Y A … » : LA SEULE TRACE D'OUVERTURE DE SA PAGE ───────────
    // ⚠ WRITER UNIQUE, ET IL EST ICI. L'hote assigne un menage pour
    // apres-demain sans aucun moyen de savoir si elle l'a vu. Cet horodatage
    // est ce qui le lui dira — l'en-tete de sa fiche (« Vue il y a … ») et le
    // type `pas_vu` de la bulle « A traiter » ne lisent que lui.
    //
    // ⚠ ECRIT PAR LE SERVEUR, AU SUCCES, ET NULLE PART AILLEURS. Ni le
    // navigateur, ni un localStorage : une PWA hors ligne peint un cache qui
    // ne contient pas le menage neuf — elle ne l'a donc pas vu, et l'alerte
    // doit tenir. Le service worker ne met JAMAIS `/api/` en cache
    // (`apps/menages/sw.js`), donc arriver ici veut dire qu'elle a bien recu
    // les donnees fraiches du serveur.
    //
    // ⚠ CE CHEMIN NE DOIT ETRE APPELE QUE PAR ELLE. L'ecran de l'hote qui
    // montre « ce qu'elle voit » peint les donnees que l'HOTE possede deja :
    // appeler cet endpoint avec son jeton horodaterait une ouverture qu'elle
    // n'a pas faite, et exposerait son jeton au passage.
    //
    // ⚠ UNE PANNE D'ECRITURE NE COUPE PAS SA PAGE. Ne pas savoir quand elle a
    // regarde est un confort pour l'hote ; ses menages du jour, non.
    // ⚠ ET LE `try` COMPTE AUTANT QUE LE TEST D'ERREUR : une ecriture qui
    // LEVE (client indisponible, reseau coupe) ferait tomber tout le GET dans
    // son `catch` general, donc un 500 — l'ecran de la prestataire noir pour
    // un horodatage de confort.
    //
    // ⚠ ET L'APERCU DE L'HOTE N'HORODATE RIEN (`apercu=1`). Depuis sa fiche,
    // l'hote ouvre la page de sa prestataire dans un cadre pour voir ce qu'elle
    // voit : si cette lecture posait la date, elle ferait croire qu'ELLE a
    // regarde, et l'alerte « Menage non recu » se tairait a tort — juste parce
    // que l'hote s'est inquiete. On ECRIT MOINS quand on n'est pas sur : le
    // seul abus possible est qu'une prestataire ajoute `apercu=1` a son propre
    // lien pour ne pas etre horodatee, ce qui ne lui vaudrait que des rappels.
    if (String(req.query.apercu || '') !== '1') {
      try {
        const { error: errVue } = await supabase.from('public_tokens')
          .update({ pwa_vue_le: new Date().toISOString() }).eq('token', token)
        if (errVue) console.error('[menages-public] horodatage de la vue echec:', errVue.message)
      } catch (eVue) {
        console.error('[menages-public] horodatage de la vue impossible:', eVue.message)
      }
    }

    // ⚠ LES BIENS ARCHIVES SANS DEPART A VENIR SORTENT DU PLANNING, et ici
    // seulement : il faut les reservations pour savoir s'il reste un depart.
    // ⚠ LE DERNIER DEPART EST CELUI DU BIEN, PAS CELUI DE SES MENAGES A ELLE —
    // constat 2 de la revue du 7 novembre 2026. Ma premiere version lisait
    // `allBookings`, deja reduit aux menages de CETTE prestataire : une
    // prestataire sans menage sur le bien le voyait « epuise », et le menage
    // « a prendre » a J+4 que personne ne porte — exactement celui qu'il faut
    // prendre — disparaissait. La decision de Thierry dit « jusqu'au DERNIER
    // DEPART » du bien. On lit donc les sejours retenus du bien, et les departs
    // des menages a prendre.
    const departsParBien = {}
    const noterDepart = (cle, dep) => {
      if (!cle || !dep) return
      ;(departsParBien[cle] = departsParBien[cle] || []).push(String(dep))
    }
    for (const b of sejoursDesBiens) if (b) noterDepart(b.propId, b.departure)
    // ⚠ UN MENAGE DE L'HOTE A VENIR GARDE SON BIEN, comme un depart : sans lui,
    // un logement archive sans plus aucune reservation emportait le controle
    // qualite que l'hote avait confie — un menage a faire qui disparait.
    for (const b of allBookings) if (b && b.origine === 'hote') noterDepart(b.propId, b.departure)
    for (const m of (aPrendre || [])) if (m) noterDepart(String(m.propId || m.property_id), m.departure_date)
    const biensEpuises = archivesEpuisees({
      biens: properties.map(p => ({ cle: p.id, archive_le: p.archive_le })),
      departs: departsParBien,
      aujourdhui: new Date().toISOString().slice(0, 10)
    })
    if (biensEpuises.size) {
      // ⚠ LES DEUX LISTES PARTENT ENSEMBLE : un menage « a prendre » dont le
      // bien a disparu du planning s'afficherait sans nom de logement.
      allBookings = allBookings.filter(b => !biensEpuises.has(b.propId))
      aPrendre = (aPrendre || []).filter(m => !biensEpuises.has(String(m.propId || m.property_id)))
    }

    // ─── LE CONTRÔLE DE FIN DE MÉNAGE QUI L'ATTEND (lot 2, spec §4.2-4.3) ───
    // Pour SES ménages du jour ou en retard, pas encore faits : le tirage (fait
    // ici à la première lecture du jour, une fois) et, quand un bloc est
    // demandé, ses lignes — pour que l'étape « Contrôle » s'ouvre aussi SANS
    // RÉSEAU dans le logement. ⚠ L'app ne le montre qu'au « Fait » (la
    // prestataire ne doit pas savoir d'avance qu'elle sera contrôlée).
    // `null` = on ne sait pas (panne) : l'app redemandera au « Fait ».
    let controles = {}
    try {
      // ⚠ L'APERÇU DE L'HÔTE NE TIRE RIEN (review 1, M2) : tirer est une
      // écriture, et l'app en aperçu n'ouvre jamais le contrôle.
      if (enApercu(req)) throw Object.assign(new Error('apercu'), { apercu: true })
      const aujourd = todayInParis()
      const faitsCles = new Set(doneList.map(d => `${String(d.property_id)}|${String(d.booking_id)}|${String(d.departure_date).slice(0, 10)}`))
      const aControler = menagesAssignes.filter(m => String(m.provider_id || '') === String(profilPresta.id) &&
        m.status !== 'cancelled' && String(m.departure_date).slice(0, 10) <= aujourd &&
        !faitsCles.has(`${String(m.property_id)}|${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`))
        // ⚠ LE PLUS RÉCENT D'ABORD (review 1, constat C1) : la liste arrive sans
        // ordre, et une prestataire qui touche rarement « Fait » en cumule plus
        // de dix — le ménage du jour sortait de la coupe, donc de l'app hors ligne.
        .sort((a, b) => String(b.departure_date).localeCompare(String(a.departure_date)))
        .slice(0, 10)
      if (aControler.length) {
        const t = await controle.tirerControles(supabase, { userId, menages: aControler, aujourdhui: aujourd })
        if (!t.ok) controles = null
        else {
          for (const m of aControler) {
            const attente = controle.blocsEnAttente(t.tirages.get(String(m.id)))
            if (!attente.length) continue
            const l = await controle.lignesDuControle(supabase, { userId, propertyId: m.property_id, menageId: m.id, rubriques: attente })
            if (!l.ok) { controles = null; break }
            if (l.blocs.length) controles[`${String(m.property_id)}|${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`] = { attente, blocs: l.blocs }
          }
        }
      }
    } catch (eCtl) {
      if (!(eCtl && eCtl.apercu)) console.error('[menages-public] controles illisibles :', eCtl && eCtl.message)
      controles = null
    }

    // ─── LES BLOCS PÉRIODIQUES PRÉVUS (lot 3b, spec fiches ménage §5.2) ───
    // « À faire aussi : Vitres » se voit À L'AVANCE, sur chaque ménage où un
    // bloc est prévu — servi ici, donc gardé hors ligne avec le planning.
    // ⚠ UNE PANNE N'EFFACE RIEN : sans lecture, aucun ménage ne porte la
    // liste, et l'étape du « Fait » ne la propose pas — le bloc reste prévu,
    // le placement le dira « pas fait », et il revient (D11).
    // Un ménage « Périodique » pendant un séjour dit « Voyageurs présents » :
    // lu sur les séjours des biens du lien, jamais servi tel quel.
    try {
      const s = await periodiques.suiviDesMenages(supabase, { userId, menageIds: menagesAssignes.map(m => m.id), statuts: ['prevu'] })
      if (s.ok) {
        const parCle = new Map()
        for (const m of menagesAssignes) {
          const l = s.suivi.get(String(m.id))
          if (l && l.length) parCle.set(`${String(m.property_id)}|${String(m.booking_id)}|${String(m.departure_date).slice(0, 10)}`,
            l.map(x => ({ rubrique: x.rubrique, titre: x.titre })))
        }
        for (const b of allBookings) {
          const l = parCle.get(`${String(b.propId)}|${String(b.id)}|${String(b.departure).slice(0, 10)}`)
          if (l) b.periodiques = l
        }
      } else console.error('[menages-public] blocs periodiques illisibles')
    } catch (eP) { console.error('[menages-public] blocs periodiques :', eP && eP.message) }
    for (const b of allBookings) {
      if (b.origine !== 'hote' || b.type !== menageHote.TYPE_PERIODIQUE) continue
      const j = String(b.departure).slice(0, 10)
      if (sejoursDesBiens.some(x => x && x.origine !== 'hote' && String(x.propId) === String(b.propId) &&
        String(x.arrival || '').slice(0, 10) < j && j < String(x.departure || '').slice(0, 10))) b.voyageurs_presents = true
    }

    const push = etatPush(await pushLu)
    const confies = await confiesLu
    return res.json({
      controles,
      push,
      bookings: allBookings, label: tokenData.label,
      // Les menages que personne ne porte, sur ses biens. Voir le bloc plus haut
      // pour les trois gardes qui rendent cette lecture sure.
      a_prendre: aPrendre,
      // ⚠ LE DELAI EST SERVI A L'ECRAN, sinon il propose un bouton qui echouera.
      // Meme regle que partout ici : on ne montre pas une action dont on sait
      // qu'elle sera refusee. La garde reste SERVEUR — ceci n'est qu'un
      // affichage, et `retirerMonMenage` la refait entierement.
      // `null` = on n'a pas pu la lire : l'ecran grise alors, plutot que de
      // deviner un defaut qui n'est peut-etre pas celui de l'hote.
      retrait_delai_heures: delaiRetrait,
      property_ids: allowedIds, visibility_days: visibilityDays,
      // ⚠ LES BIENS DE SON PERIMETRE, AVEC LEUR VIGNETTE (16 octobre 2026).
      // Servis UNE fois, pas recopies dans chaque reservation : la meme photo
      // revient sur la ligne du menage, dans le fil d'actualites et dans la
      // feuille du jour. Liste blanche de trois champs — id, nom, photo — et
      // rien d'autre : c'est la meme discipline que `a_prendre` et `autrui`.
      // La photo est une URL publique du bien, deja servie a l'hote par
      // `api/garde.js` ; la prestataire voit ce logement en y entrant.
      // `properties` est DEJA filtre par `allowedIds` plus haut, donc aucun
      // bien hors de son perimetre ne peut sortir par ici.
      biens: properties.map(p => ({ id: p.id, nom: p.name, photo: p.photo })),
      // Les fiches qu'elle peut lire : id et nom seulement. `null` = on ne sait
      // pas (panne), ce qui n'est pas « aucune ».
      fiches: confies.panne ? null
        // ⚠ LA PRÉSENCE DE LA CLÉ, pas sa valeur (M2) : un logement au nom vide
        // reste confié, sinon la PWA oublierait sa fiche à chaque chargement.
        : confies.refs.filter(r => Object.prototype.hasOwnProperty.call(propNameById, r))
          .map(r => ({ id: r, nom: propNameById[r] || '' })),
      comments, events: eventsData || [],
      done: doneList,
      // Le statut de chaque menage assigne : `offered` = a confirmer (suppleant),
      // `accepted` = engage. `null` quand ce token n'a pas encore de profil —
      // l'ecran ne doit alors afficher aucun etat d'assignation plutot qu'un
      // etat faux.
      // Chaque menage dit CE QU'IL EST pour celle qui regarde :
      //   role 'porteur'  -> il est a elle (une proposition peut etre en cours) ;
      //   role 'propose'  -> on le lui propose, elle ne le porte pas encore.
      // Le prenom de la personne sollicitee n'est PAS renvoye a la porteuse :
      // savoir qu'une proposition est en cours lui suffit, et le nom de sa
      // collegue ne la regarde pas plus que l'organisation de l'hote.
      menages: menagesAssignes.map(m => ({
        booking_id: m.booking_id, property_id: m.property_id,
        departure_date: m.departure_date, status: m.status,
        role: m.provider_id === profilPresta.id ? 'porteur' : 'propose',
        // ⚠ AUCUN NOM NI IDENTIFIANT DES AUTRES PERSONNES DU TOUR : elle sait
        // seulement qu'une proposition est en cours (porteuse) ou qu'on la lui
        // fait (proposee) — jamais a qui d'autre.
        propose: proposeesDe(m).length > 0,
        expire_le: proposeesDe(m).length ? m.offer_expires_at : null,
        // ⚠ `vu_le` EST SERVI MEME QUAND IL EST NUL : c'est ce nul qui fait
        // apparaitre le bouton « Vu ». Il est en revanche ABSENT quand la
        // colonne n'a pas pu etre lue (migration pas encore collee), et son
        // ecran traite `undefined` comme « ne rien demander » — un bouton qui
        // echouerait ne doit pas etre propose.
        // ⚠ ET UNE VALIDATION D'UNE AUTRE PERSONNE NE COMPTE PAS (constat de
        // la revue de 20fb83d) : le menage a change de main, celle qui le
        // porte maintenant n'a rien lu.
        ...('vu_le' in m ? { vu_le: validePar(m, m.provider_id) } : {})
      })),
      prenom: profilPresta.first_name,
      // ⚠ UNE LISTE A PART, JAMAIS MELEE A `bookings` NI A `menages` : c'est ce
      // qui empeche STRUCTURELLEMENT qu'un menage d'autrui compte comme « a
      // moi ». Toujours un tableau, vide sans autorisation.
      autrui: autrui.lignes
    })

  } catch (err) {
    console.error('[MenagesPublic]', err)
    return res.status(500).json({ error: 'Erreur serveur' })
  }
}

// Helper : date du jour en zone Europe/Paris au format YYYY-MM-DD.
// Important : on raisonne en string pure pour eviter les pieges timezone
// (cf. catalogue bugs critiques resolus, regle "dates pures").


// ⚠ L'ETIQUETTE « RETOUR PRIVE » ECHOUE DU BON COTE : dans le doute, elle est
// POSEE.
//
// Un `content_private.includes(extrait)` ratait un cas reel : la classification
// analyse la CONCATENATION de content_public, content_private et content, et
// `extraitVerifie` tolere les ecarts d'espaces. Un extrait qui commence dans le
// public et finit dans le prive — le saut de ligne de jointure etant absorbe par
// la souplesse — n'est une sous-chaine exacte NI de l'un NI de l'autre. Il
// sortait alors avec `prive: false`, et la prestataire lisait un reproche venu
// d'un message que le voyageur n'avait pas rendu public, sans le savoir, donc
// libre de le citer ailleurs.
//
// La regle : prive DES QU'il n'est pas certainement public.
function extraitEstPrive (a) {
  const extrait = a?.ai_clean_excerpt
  if (!extrait) return false
  if (!a.content_private) return false          // pas de retour prive du tout
  // Retrouve dans le prive, meme avec des ecarts d'espaces -> prive.
  if (extraitVerifie(a.content_private, extrait)) return true
  // Retrouve INTEGRALEMENT dans le public -> public, sans ambiguite.
  if (a.content_public && extraitVerifie(a.content_public, extrait)) return false
  // Ni l'un ni l'autre : extrait a cheval, ou texte modifie depuis l'analyse.
  // On etiquette, c'est le defaut sur.
  return true
}

// ⚠ L'EXTRAIT TRADUIT EN FRANCAIS (decision de Thierry du 11 novembre 2026,
// spec avis-v5 spec-traduction-avis.md §3.5) : l'application de la
// prestataire n'existe qu'en francais, elle lit donc la version francaise d'un
// extrait ecrit dans une autre langue, l'original a un clic.
//
// ⚠ L'EXTRAIT SEUL, comme avant : la traduction du texte public et celle du
// retour prive ne sortent JAMAIS d'ici — seul `textes.extrait` est lu.
//
// ⚠ UNE LECTURE A PART, AJOUTEE (le lot 2 PWA tient la lecture des avis de ce
// fichier ; on n'en reecrit aucune ligne). Elle ne coupe rien : en echec, ou
// avant la migration, la liste sort telle quelle, sans traduction. `content`
// n'y sert qu'a l'empreinte, cote serveur : une traduction PERIMEE n'est jamais
// servie (lib/avis/traduction.js, `traductionPour`).
let repliTraductionDit = false
async function ajouterExtraitsTraduits (userId, avis, lignes) {
  const avecExtrait = new Map((lignes || []).filter(l => l && l.ai_clean_excerpt).map(l => [String(l.id), l]))
  if (!avecExtrait.size || !Array.isArray(avis)) return
  const { data, error } = await supabase.from('ota_reviews')
    .select('id, content, traduction:avis_traductions(empreinte, textes)')
    .eq('user_id', userId).in('id', [...avecExtrait.keys()])
  if (error) {
    if (String(error.code) !== 'PGRST200' && !traductionAvis.migrationAbsente(error)) {
      console.error('[menages-public] extraits traduits echec:', error.message)
    } else if (!repliTraductionDit) {
      // Le repli se dit, une fois par instance (revue du lot, constat 6).
      repliTraductionDit = true
      console.warn('[menages-public] traductions illisibles, extraits servis sans elles :', error.code || error.message)
    }
    return
  }
  const parId = new Map((data || []).map(d => [String(d.id), d]))
  for (const a of avis) {
    const l = avecExtrait.get(String(a.id))
    const d = parId.get(String(a.id))
    if (!l || !d) continue
    const ligne = { content_public: l.content_public, content: d.content, content_private: l.content_private, ai_clean_excerpt: l.ai_clean_excerpt }
    const tr = traductionAvis.traductionPour(ligne, Array.isArray(d.traduction) ? d.traduction[0] : d.traduction, 'fr')
    if (tr && tr.extrait) {
      a.extraitTraduit = tr.extrait.texte
      a.extraitLangue = tr.extrait.source
    }
  }
}

// ─── Vue « Avis » de la prestataire (spec-prestataires-menage §6) ───────────
//
// ⚠ CE QUE LA PRESTATAIRE VOIT, ET SEULEMENT CELA :
//   - l'EXTRAIT de proprete, jamais l'avis complet ;
//   - jamais le nom du voyageur, ni rien qui permette de l'identifier ;
//   - une mention « retour prive du voyageur » quand l'extrait en vient : elle
//     doit savoir qu'elle lit un message que le voyageur n'avait pas rendu
//     public, pour ne pas le citer ailleurs ;
//   - rien du tout si `self_view_reviews` est faux : l'hote garde la main sur
//     ce qu'il transmet.
//
// La liste et le ratio passent par la MEME fonction que /avis : deux chiffres
// calcules differemment finiraient par se contredire, et c'est celui-ci qui
// perdrait sa credibilite.
// Les quatre cles de lib/stats-avis.js, repetees ici parce que le defaut n'est
// pas le meme : « toujours » cote PWA, '30j' cote /avis.
const PERIODES_PWA = ['15j', '30j', '6mois', 'toujours']

// ⚠ CE MENAGE EST-IL LE SIEN ?
//
// `markDone` et `markUndone` ne verifiaient NI `public_tokens.property_ids`, NI
// l'assignation : ils resolvaient le token en `user_id` puis ecrivaient sur le
// `property_id` / `booking_id` fournis par le CLIENT. N'importe quel porteur de
// lien pouvait donc marquer fait — ou defaire — le menage de quelqu'un d'autre,
// sur n'importe quel bien du compte. C'est REVIEW.md regle 11 : une donnee
// client qui designe une ressource ne se valide pas, elle ne s'utilise pas.
//
// La regle est la meme que pour la LECTURE : le menage doit lui appartenir, ou
// n'appartenir a personne. Une panne coupe.
//
// ⚠ `profilActifDuJeton` D'ABORD, ET IL REFUSE : depuis la fermeture du pont de
// convergence, un jeton sans profil actif n'ecrit plus rien du tout. La version
// precedente le laissait marquer « fait » tout menage assigne a personne.
async function menageDeCePorteur (userId, token, { propertyId, bookingId, departureDate }) {
  const porteur = await profilActifDuJeton(userId, token)
  if (porteur.statut === 503) return { erreur: true }
  if (porteur.statut) return { refus: porteur.statut }
  const profil = porteur.profil

  const { data: menage, error: errMen } = await supabase.from('menages')
    .select('provider_id, status, offered_to, proposee_a')
    .eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
    .maybeSingle()
  if (errMen) return { erreur: true }

  // ⚠ UN MENAGE DE L'HOTE N'APPARTIENT QU'A SA PORTEUSE (review 1 du lot
  // menage-sans-reservation, constats 2 et 8). Les deux replis ci-dessous —
  // « aucune ligne : perimetre du lien » et « personne ne le porte : tout le
  // monde » — ont ete ecrits pour des menages de RESERVATION. Ici, l'hote a
  // choisi la personne : une collegue qui marquerait fait un CONTROLE QUALITE
  // retire par sa porteuse liberait le code d'arrivee du voyageur sans que la
  // personne choisie l'ait fait. Et sans ligne, ce menage a ete deplace ou
  // supprime : un « fait » rejoue sur l'ancien jour creerait une ligne
  // orpheline. Supprime (`cancelled`) : rien a marquer non plus.
  if (menageHote.estMenageDeLHote(bookingId)) {
    if (!menage || menage.status === 'cancelled') return { autorise: false }
    return { autorise: menage.provider_id === profil.id }
  }

  // ⚠ Aucun menage en base : on LAISSE PASSER, en repli sur le perimetre du
  // token. La table vient d'etre creee et le writer ne couvre que J-30/J+180 ;
  // refuser ici casserait le marquage d'un menage plus ancien, que la
  // prestataire rattrape justement depuis sa PWA (fenetre de 14 jours en
  // arriere). Le cloisonnement par bien reste applique dans ce cas.
  if (!menage) return { autorise: 'perimetre' }

  // ⚠ CELLE QUI PORTE LE MENAGE PEUT TOUJOURS LE MARQUER FAIT, meme si une
  // proposition est en cours : il reste le sien tant que personne n'a accepte.
  if (menage.provider_id === profil.id) return { autorise: true }

  // ⚠ ON NE FAIT PAS UN MENAGE QU'ON N'A PAS ACCEPTE.
  // La garde testait `status === 'offered'`, en supposant que proposition
  // impliquait ce statut. Le modele parallele casse cette equivalence : une
  // proposition posee sur un menage `unassigned` laisse le statut intact. Un
  // menage sous proposition redevenait donc « a personne » — n'importe quelle
  // prestataire identifiee du compte pouvait le marquer fait, ou le DEFAIRE,
  // avec le seul triplet (bien, reservation, date) qu'elle lit dans sa PWA.
  // C'est desormais le tour (`proposee_a`) qui tranche, comme partout ailleurs.
  if (proposeesDe(menage).length) {
    return proposeesDe(menage).includes(String(profil.id))
      ? { autorise: false, motif: 'offre' }   // a elle, mais pas encore acceptee
      : { autorise: false }
  }

  if (!menage.provider_id) return { autorise: true }
  return { autorise: false }
}

// Les biens que ce token peut toucher. Repli quand aucun menage n'existe encore.
async function bienDansLePerimetre (userId, token, propertyId) {
  const { data: pt, error } = await supabase.from('public_tokens')
    .select('property_ids').eq('token', token).maybeSingle()
  if (error) return { erreur: true }
  const ids = (pt?.property_ids || []).map(String)
  return { autorise: !ids.length || ids.includes(String(propertyId)) }
}

// Repond a une offre de menage. Acceptation ou refus, meme chemin.
//
// ⚠ ACCEPTATION ATOMIQUE (spec §3 bis, conservee telle quelle) : la condition
// `status='offered' and provider_id=<elle>` est posee DANS l'update, pas testee
// avant. Zero ligne modifiee = l'offre n'est plus valide — expiree, retiree, ou
// reassignee a la main pendant qu'elle avait l'ecran ouvert. Deux acceptations
// concurrentes, ou une acceptation qui croise une reassignation de l'hote, ne
// peuvent pas produire de double affectation.
async function repondreALOffre (req, res, token, { accepte, propertyId, bookingId, departureDate }) {
  const { data: pt, error: errTok } = await supabase.from('public_tokens')
    .select('user_id').eq('token', token).maybeSingle()
  if (errTok) {
    console.error('[menages-public] lecture du token echec:', errTok.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!pt) return res.status(401).json({ error: 'Token invalide' })
  const userId = pt.user_id

  // ⚠ Repondre a une offre suppose d'ETRE quelqu'un. Un lien sans profil ne
  // porte aucune assignation : il n'a rien a accepter, et le laisser faire
  // ecrirait une acceptation au nom de personne.
  // ⚠ 401 ET NON PLUS 403 : le lien lui-meme est invalide, pas seulement
  // insuffisant pour ce geste. Le distinguer laissait entendre qu'un jeton sans
  // personne reste un jeton valable — c'est exactement ce que le pont de
  // convergence supposait.
  const porteur = await profilActifDuJeton(userId, token)
  if (porteur.statut) return refuserPorteur(res, porteur.statut)
  const profil = porteur.profil

  const { data: menage, error: errMen } = await supabase.from('menages')
    .select('id, provider_id, status, offered_to, proposee_a')
    .eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
    .maybeSingle()
  if (errMen) {
    console.error('[menages-public] lecture du menage echec:', errMen.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!menage) return res.status(404).json({ error: 'Ménage introuvable' })
  // ⚠ UN MENAGE ANNULE NE SE REPOND PLUS, NI OUI NI NON (constat (b) de la
  // recette du lot 3 PWA, 30 novembre 2026 ; spec-menages-passes-et-annules §4).
  // L'annulation pose `cancelled` SANS effacer la proposition — la resurrection
  // (Q47) en a besoin pour dire « de nouveau prevu ». Une page restee ouverte
  // pouvait donc refuser un menage annule : le refus final reecrivait son statut
  // (`offered`, `accepted`, `orphaned`) et la releve recevait une notification
  // pour un sejour qui n'existe plus. On s'arrete ici, AVANT tout calcul de
  // releve, toute ecriture et toute notification ; la condition posee sur
  // chaque ecriture plus bas tient la course entre cette lecture et l'update.
  // Le tour en cours, tel qu'il etait a la lecture : c'est sur cette liste
  // EXACTE que portent les ecritures conditionnelles ci-dessous.
  const tourLu = proposeesDe(menage)
  const moi = String(profil.id)
  // ⚠ LE MOT « ANNULE » N'EST DIT QU'A UNE PERSONNE DU TOUR (review du lot,
  // constat 4) : ce chemin ne borne pas le perimetre du lien, et n'importe
  // quelle prestataire du compte aurait appris, par lui, qu'un menage d'un
  // autre bien etait annule. Les autres lisent le refus generique, comme avant.
  if (menage.status === 'cancelled') {
    return res.status(409).json({ error: tourLu.includes(moi) ? 'Ce ménage a été annulé.'
                                                               : 'Cette offre n\'est plus disponible' })
  }

  if (accepte) {
    // ⚠ C'EST ICI, ET SEULEMENT ICI, QUE LA RESPONSABILITE SE TRANSFERE.
    // Jusqu'a cet instant le menage etait porte par la referente ; il bascule
    // maintenant chez celle qui accepte, et la proposition s'efface.
    //
    // La condition reste ATOMIQUE, et elle porte desormais sur `proposee_a` (a
    // qui on l'a propose) et sur l'echeance. La tester avant d'ecrire laisserait
    // une fenetre ou l'hote reassigne, ou l'offre expire, entre les deux.
    const { data: maj, error: errMaj } = await supabase.from('menages')
      // ⚠ LA PREMIERE QUI ACCEPTE L'A (spec proposition-par-rang). La condition
      // porte sur « je suis encore dans le tour » : si une collegue a accepte
      // juste avant, le tour a ete vide et cette ecriture ne touche rien.
      .update({ provider_id: profil.id, status: 'accepted',
                proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
                // ⚠ PAS de `assigned_by: 'auto'` : ecraser un verrou pose par
                // l'hote le ferait disparaitre, et une resurrection ulterieure
                // recalculerait l'assignation contre sa decision.
                assignment_reason: `Accepte par ${profil.first_name}.`,
                accepted_at: new Date().toISOString(),
                // ⚠ ACCEPTER VAUT VALIDER, et le dire ici evite de lui
                // demander deux fois la meme chose : elle vient de taper
                // « J'accepte » sur ce menage precis. Lui afficher ensuite un
                // bouton « Vu », et lui envoyer deux relances parce qu'elle ne
                // l'a pas tape, serait absurde — et lui apprendrait a ignorer
                // les relances.
                vu_le: new Date().toISOString(), vu_par: profil.id,
                updated_at: new Date().toISOString() })
      .eq('id', menage.id).contains('proposee_a', [moi])
      .gt('offer_expires_at', new Date().toISOString())
      // ⚠ Une PWA restee ouverte sur un menage dont la reservation a disparu
      // pouvait le repasser en `accepted` avec un porteur — un menage vivant
      // pour une reservation qui ne l'est plus.
      .neq('status', 'cancelled')
      .select('id')
    if (errMaj) {
      console.error('[menages-public] acceptation echec:', errMaj.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    // ⚠ Zero ligne : ce n'est PAS une erreur technique, c'est une course perdue.
    // On le DIT plutot que de rendre un succes : elle doit savoir que ce menage
    // ne lui revient plus, sinon elle s'organisera autour.
    if (!maj || !maj.length) {
      // ⚠ LE MOT JUSTE (decision 2 de Thierry) : si une collegue l'a pris entre
      // la lecture et l'ecriture, on le DIT, au lieu d'un « plus disponible »
      // qui laisse croire a une panne.
      const { data: apres } = await supabase.from('menages')
        .select('provider_id').eq('id', menage.id).maybeSingle()
      // Seulement si elle ETAIT dans le tour et que le menage a change de main :
      // une offre qui ne lui etait pas adressee n'a pas ete « prise par une
      // collegue », elle n'etait simplement pas pour elle.
      // ⚠ Et seulement si la nouvelle porteuse ETAIT du tour : une personne
      // assignee directement par l'hote n'est pas « une collegue qui l'a pris »
      // (constat de review).
      if (tourLu.includes(moi) && apres && apres.provider_id && String(apres.provider_id) !== moi &&
          tourLu.includes(String(apres.provider_id)) &&
          String(apres.provider_id) !== String(menage.provider_id || '')) {
        return res.status(409).json({ error: 'Déjà pris par une collègue.' })
      }
      return res.status(409).json({ error: 'Cette offre n\'est plus disponible' })
    }
    await supabase.from('menage_assignment_log').insert({
      user_id: userId, menage_id: menage.id, event: 'accepted',
      // Le transfert est trace des deux cotes : qui le portait, qui le porte.
      from_provider_id: menage.provider_id, to_provider_id: profil.id,
      actor: 'provider',
      reason: menage.provider_id ? 'Transfert a l\'acceptation.' : null
    })
    return res.json({ success: true, status: 'accepted' })
  }

  // REFUS. ⚠ IL N'EFFACE QUE LA PROPOSITION, JAMAIS LE PORTEUR.
  //
  // Si une referente porte ce menage, il RESTE chez elle comme si de rien
  // n'etait — elle l'a toujours eu. Rien n'est decouvert, donc rien n'appelle
  // une alerte, et le selecteur de reassignation de l'hote redevient libre.
  // La version precedente mettait le menage en `orphaned` et le retirait a tout
  // le monde : un logement se retrouvait sans personne alors qu'une referente
  // le couvrait.
  //
  // Le cas grave est l'autre : PERSONNE ne porte ce menage — un bien sans
  // referente. La, il devient `orphaned`, se verrouille (le writer ne doit pas
  // le rendre a qui vient de le refuser) et l'hote est alerte.
  //
  // ⚠ LA REMPLACANTE PREND LE RELAIS (lot 3.3, §12.4). Elle est calculee AVANT
  // d'ecrire, et posee dans le MEME update : la calculer apres aurait laisse le
  // menage sans proposition — et, quand personne ne le porte, `orphaned` avec
  // une alerte — entre les deux ecritures. C'est la candidate SUIVANTE du jour,
  // en sautant celles que le journal connait deja comme ayant refuse ou laisse
  // expirer : sans cette memoire, on reproposerait a qui vient de dire non.
  const porte = !!menage.provider_id
  if (!tourLu.includes(moi)) {
    return res.status(409).json({ error: 'Cette offre n\'est plus disponible' })
  }

  // ⚠ UN REFUS NE CLOT PAS LE TOUR (spec proposition-par-rang) : s'il reste des
  // collegues du meme rang qui n'ont pas repondu, on la retire, elle seule, et
  // le tour continue. Pas d'escalade, pas d'alerte (decision 3 de Thierry).
  const resteDuTour = tourLu.filter(id => id !== moi)
  if (resteDuTour.length) {
    const { data: majTour, error: errTour } = await supabase.from('menages')
      .update({ proposee_a: resteDuTour, offered_to: null, updated_at: new Date().toISOString() })
      .eq('id', menage.id)
      .contains('proposee_a', tourLu).containedBy('proposee_a', tourLu)
      .neq('status', 'cancelled')
      .select('id')
    if (errTour) {
      console.error('[menages-public] refus echec:', errTour.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if (!majTour || !majTour.length) {
      return res.status(409).json({ error: 'Cette offre n\'est plus disponible' })
    }
    await supabase.from('menage_assignment_log').insert({
      user_id: userId, menage_id: menage.id, event: 'declined',
      from_provider_id: profil.id, actor: 'provider',
      reason: 'Refus depuis la PWA ; le tour continue avec ses collegues du meme rang.'
    })
    return res.json({ success: true, porte, escalade: false })
  }

  // Elle etait la DERNIERE du tour : on passe au rang suivant, en entier.
  const suivante = await remplacanteApresRefus({
    userId, propertyId, departureDate, menageId: menage.id,
    refusee: profil.id, porteurId: menage.provider_id
  })

  const { data: maj, error: errMaj } = await supabase.from('menages')
    .update({
      ...(suivante
        ? { // La proposition n'est ecrite QUE s'il y a quelqu'un a solliciter :
            // une releve peut n'etre qu'une porteuse posee.
            ...(suivante.proposees.length
              ? { proposee_a: suivante.proposees, offered_to: null,
                  offered_at: new Date().toISOString(),
                  offer_expires_at: suivante.echeance }
              : { proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null }),
            // ⚠ Trois etats possibles, et un seul est faux :
            //   - quelqu'un porte deja : son statut ne bouge pas, la proposition
            //     vit A COTE ;
            //   - personne ne porte MAIS la garde du jour designe une candidate
            //     d'office : on la pose porteuse, et le menage est `accepted` ;
            //   - personne ne porte et personne d'office : `offered`.
            ...(porte ? {} : (suivante.porteuse
                  ? { provider_id: suivante.porteuse, status: 'accepted',
                      accepted_at: new Date().toISOString() }
                  : { status: 'offered' })),
            assignment_reason: suivante.proposees.length
              ? `Refuse par ${profil.first_name} : propose au rang suivant.`
              : `Refuse par ${profil.first_name} : repris par la personne de garde ce jour-la.` }
        : { proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
            ...(porte
              ? { assignment_reason: `Propose a ${profil.first_name}, qui a refuse : reste chez son porteur.` }
              : { status: 'orphaned', assigned_by: 'manual',
                  assignment_reason: `Refuse par ${profil.first_name}, et personne ne porte ce menage.` }) }),
      updated_at: new Date().toISOString()
    })
    .eq('id', menage.id)
    .contains('proposee_a', tourLu).containedBy('proposee_a', tourLu)
    // ⚠ LA MEME CONDITION QUE L'ACCEPTATION ET LE REFUS « LE TOUR CONTINUE »
    // (constat (b), 30 novembre 2026). C'etait la seule ecriture de cette
    // fonction sans elle : un menage annule entre la lecture et l'update
    // reprenait vie avec un statut et une releve.
    .neq('status', 'cancelled')
    .select('id')
  if (errMaj) {
    console.error('[menages-public] refus echec:', errMaj.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!maj || !maj.length) {
    return res.status(409).json({ error: 'Cette offre n\'est plus disponible' })
  }
  await supabase.from('menage_assignment_log').insert({
    user_id: userId, menage_id: menage.id, event: 'declined',
    from_provider_id: profil.id, actor: 'provider',
    reason: 'Refus depuis la PWA.'
  })
  if (suivante && suivante.porteuse) {
    await supabase.from('menage_assignment_log').insert({
      user_id: userId, menage_id: menage.id, event: 'assigned',
      from_provider_id: profil.id, to_provider_id: suivante.porteuse,
      actor: 'cron', reason: 'Refus : le menage revient a la personne de garde ce jour-la.'
    })
  }
  if (suivante && suivante.proposees.length) {
    // ⚠ L'ESCALADE EST TRACEE COMME UNE PROPOSITION DE L'AUTOMATE (`actor:'cron'`) :
    // ce n'est pas la personne qui refuse qui a choisi sa remplacante. Une ligne
    // PAR PERSONNE du rang suivant (memoire des refus, personne par personne).
    await supabase.from('menage_assignment_log').insert(suivante.proposees.map(qui => ({
      user_id: userId, menage_id: menage.id, event: 'offered',
      from_provider_id: menage.provider_id || null, to_provider_id: qui,
      actor: 'cron', reason: `Escalade automatique apres refus : rang ${suivante.rang}.`
    })))
    // ⚠ BEST-EFFORT, ET APRES L'ECRITURE. Une proposition muette expirerait sans
    // que la personne ait su qu'on lui demandait quelque chose. Un message par
    // personne du rang.
    const nomBien = await nomDuBien(userId, propertyId)
    for (const qui of suivante.proposees) {
      try {
        await notifierProposition({
          userId, providerId: qui,
          propertyName: nomBien,
          propertyId: String(propertyId),
          departureDate, expireLe: suivante.echeance,
          lien: `${adressePublique()}/apps/menages/public`
        })
      } catch (e) { console.error('[menages-public] notification escalade echec:', e.message) }
    }
  }
  // ⚠ LE TOUR DU DESSUS EST FINI SANS PRENEUSE : LA PORTEUSE EN RESERVE LE
  // DECOUVRE MAINTENANT (decisions de Thierry du 17 decembre 2026, R2 ;
  // docs/specs/spec-menages-rang-et-vu.md §3). Le menage lui etait cache tant
  // que celles classees au-dessus d'elle pouvaient le prendre ; la derniere
  // vient de refuser, et aucun autre rang au-dessus ne suit. Sans cet avis, il
  // apparaissait dans son app sans un mot. APRES l'ecriture et best-effort.
  if (porte) {
    try {
      const liaisons = (await chargerLiaisons(supabase, [{ userId, propertyId }]))
        .get(`${userId}|${String(propertyId)}`) || []
      const tourSuivant = suivante ? suivante.proposees : []
      // A moins de 48 h du depart, il ne lui etait pas cache : elle l'avait sous
      // les yeux, avec la mention « propose a quelqu'un ».
      if (!departImminent(departureDate) &&
          tourAuDessus(tourLu, menage.provider_id, liaisons) &&
          !tourAuDessus(tourSuivant, menage.provider_id, liaisons)) {
        await annoncerALaPorteuse(supabase, {
          userId, propertyId, bookingId, departureDate, providerId: menage.provider_id,
          propertyName: await nomDuBien(userId, propertyId),
          lien: `${adressePublique()}/apps/menages/public`
        })
      }
    } catch (e) { console.error('[menages-public] avis a la porteuse en reserve echec:', e.message) }
  }
  // ⚠ ALERTE SEULEMENT SI PLUS PERSONNE NE PORTE CE MENAGE.
  // Alerter sur un refus dont la referente garde la charge serait du bruit :
  // rien n'est decouvert, elle l'a toujours eu, et l'hote finirait par ne plus
  // lire ces messages. Il est informe autrement — la mention « propose a X »
  // disparait de son planning, et le selecteur redevient libre.
  //
  // Quand PERSONNE ne le porte, en revanche, c'est un logement qui ne sera pas
  // prepare : la, l'alerte est justifiee. `alertMenageRefuse` pose une tache
  // in-app, toujours visible et sans configuration prealable, plus un SMS/email
  // best-effort — `reportIncident` n'aurait prevenu que le fondateur.
  //
  // ⚠ UNE ESCALADE REUSSIE N'ALERTE PAS NON PLUS : quelqu'un vient d'etre
  // sollicite, rien n'est decouvert. Si elle ne repond pas, l'expiration
  // reprendra la main — et alertera alors, puisque la file sera epuisee.
  if (!porte && !(suivante && (suivante.proposees.length || suivante.porteuse))) {
    try {
      await alertMenageRefuse({
        userId, propertyId: String(propertyId), bookingId,
        departureDate, prenom: profil.first_name
      })
    } catch (e) { console.error('[menages-public] alerte refus echec:', e.message) }
  }
  // ⚠ ON NE REND QUE CE QUI S'EST REELLEMENT PASSE — la PWA construit son
  // message dessus, et le commit c6d0553 a montre ce que coute une promesse
  // inexacte :
  //   `porte`    : quelqu'un a la charge du menage a la sortie de ce refus — soit
  //                depuis toujours, soit parce qu'on vient d'y poser la personne
  //                de garde du jour ;
  //   `escalade` : quelqu'un vient d'etre SOLLICITE. Poser une porteuse n'est pas
  //                une sollicitation : elle n'a rien a repondre.
  // ⚠ La porteuse posee ici n'est pas notifiee, comme toute assignation decidee
  // par l'automate : le menage est dans sa PWA, et personne n'attend de reponse.
  return res.json({
    success: true,
    porte: porte || !!(suivante && suivante.porteuse),
    escalade: !!(suivante && suivante.proposees.length)
  })
}

// Qui prend le relais apres un refus, ce jour-la.
//
// ⚠ RIEN N'EST ECRIT ICI : cette fonction CALCULE, l'appelant ecrit — dans le
// meme update que le refus, pour qu'il n'existe aucun instant ou le menage soit
// a la fois refuse et sans proposition.
//
// ⚠ UNE PANNE N'EMPECHE PAS LE REFUS. On rend `null`, et on retombe sur le
// comportement du modele parallele : le menage reste chez sa porteuse (ou
// devient `orphaned` si personne ne le porte, avec alerte a l'hote). Faire
// echouer un refus parce que le calcul de la remplacante est en panne
// obligerait la prestataire a reessayer, ou pire, la laisserait engagee.
//
// ⚠ HORS FENETRE DE PROPOSITION, `deciderParGarde` rend `offeredTo: null` : un
// depart lointain n'est pas escalade tout de suite, il le sera par le cron quand
// la date approchera — le journal du refus etant deja ecrit, la personne qui
// vient de refuser ne sera pas resollicitee.
async function remplacanteApresRefus ({ userId, propertyId, departureDate, menageId, refusee, porteurId }) {
  try {
    const liaisonsParBien = await chargerLiaisons(supabase, [{ userId, propertyId }])
    const dispos = await chargerDisponibilites(supabase, [userId], { du: departureDate, au: departureDate })
    const refus = await chargerRefus(supabase, [menageId])
    // ⚠ La ligne `declined` de CE refus n'est pas encore ecrite : sans cet ajout,
    // la remplacante calculee serait la personne qui vient de refuser.
    const exclus = new Set(refus.get(String(menageId)) || [])
    exclus.add(String(refusee))

    // ⚠ UNE PERSONNE D'OFFICE QUI VIENT DE REFUSER EST ABSENTE POUR CE MENAGE
    // (review du lot mode-et-rang, constat D1). Depuis le 29 novembre 2026, la
    // porteuse BORNE la file de proposition : la laisser dans les liaisons
    // calculait la borne contre elle, puis l'ecartait plus bas — et le renfort
    // classe apres elle n'etait jamais sollicite (`orphaned` + verrou, alerte).
    // Vecu en test : Marie, proposee, passee « d'office r1 » en un clic, refuse ;
    // la troisieme « avec validation r2 » doit prendre le relais.
    const toutes = liaisonsParBien.get(`${userId}|${String(propertyId)}`) || []
    const bien = {
      userId, propertyId: String(propertyId),
      liaisons: toutes.filter(l => !(l.requires_ack === false &&
        exclus.has(String(l.provider_id != null ? l.provider_id : l.providerId)))),
      regles: dispos.regles, exceptions: dispos.exceptions, conges: dispos.conges
    }
    // ⚠ UN SEUL INSTANT pour la decision et l'echeance (review du lot
    // menages-passes-et-annules, constat 2) : lire l'horloge deux fois laissait
    // minuit passer entre les deux — un tour decide « du jour », une echeance
    // « jour fini » (null), et un refus en 503 sur `menages_offre_datee`.
    const maintenant = Date.now()
    const choix = deciderParGarde(bien, departureDate, { exclus, maintenant })

    // ⚠ LA PORTEUSE D'OFFICE EST RENDUE MEME SANS PERSONNE A SOLLICITER.
    // Sortir des qu'il n'y a plus de proposition jetait ce repli — et depuis la
    // restriction sur les jours attitres, `offeredTo` est nul dans TOUS les cas
    // reels tant que le lot 3.5 n'existe pas. Un menage que personne ne porte
    // alors qu'une candidate d'office est la — l'hote vient de la lier, ou son
    // conge s'est termine — partait donc en `orphaned` + verrou `manual` : plus
    // aucun chemin ne le reprend (ni le writer, ni la pose differee, ni le
    // rattrapage), et il reste sans personne pour toujours.
    // ⚠ ET JAMAIS CELLE QUI VIENT DE REFUSER. `deciderParGarde` choisit la
    // porteuse par « la premiere qui n'a rien a confirmer », SANS consulter
    // `exclus` — c'est voulu la-bas (une personne d'office ne se retire pas du
    // planning parce qu'elle a decline une proposition), mais ici ce serait
    // absurde : depuis que la fiche permet de basculer une liaison sur
    // « d'office » en un clic, une offre en cours chez quelqu'un qui devient
    // d'office et refuse lui aurait ete RECOLLEE dans la seconde, avec un
    // journal ou `from` et `to` sont la meme personne et une PWA qui lui annonce
    // que « quelqu'un a repris » son menage.
    let porteuse = porteurId ? null : (choix.providerId || null)
    if (porteuse && exclus.has(String(porteuse))) porteuse = null

    // ⚠ `menages_offre_pas_a_soi` : la responsable du jour peut etre celle qui
    // porte deja le menage. Lui proposer ce qu'elle a deja ferait echouer
    // l'update — donc le refus lui-meme. Idem si c'est la porteuse qu'on
    // s'apprete a poser.
    // ⚠ LE RANG SUIVANT EN ENTIER (spec proposition-par-rang), jamais la
    // personne qui porte deja. Son echeance partage le temps restant entre les
    // rangs qui restent (derniere minute).
    const dejaLa = porteurId || porteuse
    const candidatesDuTour = (choix.proposees || []).filter(id => !dejaLa || String(id) !== String(dejaLa))
    // ⚠ UNE ECHEANCE NULLE VEUT DIRE « PAS DE PROPOSITION » (jour de depart
    // fini, `echeanceOffre`), comme dans `colonnesAssignation` : on ne rend
    // jamais un tour sans echeance, que la base refuserait.
    const echeance = candidatesDuTour.length ? echeanceOffre(departureDate, maintenant, choix.rangsRestants) : null
    const proposees = echeance ? candidatesDuTour : []

    if (!proposees.length && !porteuse) return null
    return {
      proposees,
      rang: choix.rang,
      echeance: proposees.length ? echeance : null,
      porteuse
    }
  } catch (e) {
    console.error('[menages-public] calcul de la remplacante echec:', e.message)
    return null
  }
}

// Le nom du bien, pour que le SMS dise de quoi il parle. Jamais bloquant.
async function nomDuBien (userId, propertyId) {
  const { data, error } = await supabase.from('properties')
    .select('name').eq('user_id', userId)
    .eq('provider_property_id', String(propertyId)).maybeSingle()
  // ⚠ L'erreur est LUE : `provider_property_id` n'a pas de contrainte d'unicite,
  // et `maybeSingle` rend une erreur sur deux lignes. Ignoree, le SMS partait
  // sans nom de bien, en silence.
  if (error) { console.error('[menages-public] nom du bien illisible:', error.message); return null }
  return data && data.name ? data.name : null
}

// ─── LA FICHE MÉNAGE D'UN LOGEMENT, LUE PAR LA PRESTATAIRE ──────────────────
// Spec : docs/specs/spec-fiches-menage.md §3.3. Writer et lecture :
// lib/cleaning/fiche.js. Ici, les gardes du LIEN, dans l'ordre de toutes les
// autres lectures de cet endpoint :
//   1. le jeton désigne un compte (panne = 503, inconnu = 401) ;
//   2. une PERSONNE active derrière lui (`profilActifDuJeton`) — un lien
//      orphelin n'ouvre rien ;
//   3. le logement dans SON périmètre (`property_ids` ; vide = tous les biens
//      du compte, la règle de `bienDansLePerimetre`) ;
//   4. le logement EXISTANT dans le compte.
// Elle la lit à tout moment, pas seulement le jour d'un ménage : une
// remplaçante doit pouvoir se préparer avant (spec §3.3).
// ⚠ La réponse ne porte ni qui a écrit, ni le compte : le texte, les photos
// signées pour une heure, et la date de mise à jour.
// La fenêtre du « ménage qu'elle porte » : celle du planning (14 jours passés).
const JOURS_PASSES_FICHE = 14
function jourMoins (iso, n) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

// ─── LE CONTRÔLE DE FIN DE MÉNAGE (lot 2 du chantier fiches ménage) ──────────
// Spec docs/specs/spec-fiches-menage.md §4, décisions D14 à D17 de Thierry.
// ⚠ LES GARDES DU « FAIT », À L'IDENTIQUE : jeton, profil actif, ménage à elle
// (ou périmètre du lien quand le ménage n'existe pas encore), jamais un ménage
// futur. Le contrôle est rattaché au MÉNAGE (`menages.id`), relu dans le compte.
const STATUT_REFUS_CONTROLE = {
  ligne: 400, type: 400, taille: 413, introuvable: 404, forme: 400,
  non_demande: 409, deja_valide: 409, reponses_incompletes: 409, photo_manquante: 409
}
const MESSAGE_REFUS_CONTROLE = {
  ligne: 'Ligne de contrôle invalide',
  type: 'Seul le JPEG est accepté',
  taille: 'Image trop lourde (2 Mo max)',
  introuvable: 'Cette ligne de contrôle n’existe plus',
  forme: 'Cette ligne ne demande pas de photo',
  non_demande: 'Aucun contrôle n’est demandé sur ce ménage',
  deja_valide: 'Le contrôle de ce ménage est déjà rendu',
  reponses_incompletes: 'Répondez à chaque ligne : Fait ou Pas fait',
  photo_manquante: 'Il manque une photo de contrôle'
}
function refuserControle (res, r) {
  if (r.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  return res.status(STATUT_REFUS_CONTROLE[r.refus] || 400).json({
    error: MESSAGE_REFUS_CONTROLE[r.refus] || 'Demande refusée', code: r.refus,
    ...(r.manquantes ? { manquantes: r.manquantes } : {}),
    ...(r.photosManquantes ? { photos_manquantes: r.photosManquantes } : {})
  })
}

async function porteuseDuMenage (res, token, corps) {
  const { booking_id, property_id, departure_date } = corps || {}
  if (!booking_id || !property_id || !departure_date) {
    res.status(400).json({ error: 'Champs requis manquants (booking_id, property_id, departure_date)' }); return null
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
    res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' }); return null
  }
  const aujourd = todayInParis()
  if (departure_date > aujourd) {
    res.status(400).json({ error: 'Impossible de contrôler un ménage futur.' }); return null
  }
  const { data: tokenData, error: errTok } = await supabase
    .from('public_tokens').select('user_id, property_ids').eq('token', token).maybeSingle()
  if (errTok) { res.status(503).json({ error: 'Service temporairement indisponible' }); return null }
  if (!tokenData) { res.status(401).json({ error: 'Token invalide' }); return null }
  const userId = tokenData.user_id
  const droit = await menageDeCePorteur(userId, token, {
    propertyId: property_id, bookingId: booking_id, departureDate: departure_date })
  if (droit.erreur) { res.status(503).json({ error: 'Service temporairement indisponible' }); return null }
  if (droit.refus) { refuserPorteur(res, droit.refus); return null }
  if (droit.autorise === 'perimetre') {
    const p = await bienDansLePerimetre(userId, token, property_id)
    if (p.erreur) { res.status(503).json({ error: 'Service temporairement indisponible' }); return null }
    if (!p.autorise) { res.status(403).json({ error: 'Ce ménage ne vous est pas attribué' }); return null }
  } else if (!droit.autorise) {
    res.status(403).json({ error: droit.motif === 'offre' ? 'Acceptez d\'abord ce ménage' : 'Ce ménage ne vous est pas attribué' })
    return null
  }
  const porteur = await profilActifDuJeton(userId, token)
  if (porteur.statut) { refuserPorteur(res, porteur.statut); return null }
  const { data: menage, error: errMen } = await supabase.from('menages')
    .select('id, property_id, booking_id, departure_date, provider_id').eq('user_id', userId)
    .eq('property_id', String(property_id)).eq('booking_id', String(booking_id))
    .eq('departure_date', departure_date).maybeSingle()
  if (errMen) { res.status(503).json({ error: 'Service temporairement indisponible' }); return null }
  // ⚠ UN MÉNAGE QUI N'EST PAS LE SIEN NE S'OUVRE QUE SUR UN LOGEMENT CONFIÉ
  // (review 1 du lot 2, constat S1). `menageDeCePorteur` laisse passer un
  // ménage que personne ne porte, et un ménage absent de la table au seul
  // périmètre du lien — qui veut dire « tous les biens » quand il est vide.
  // Le contrôle, lui, rend le texte des étapes (Accès compris) et leurs photos :
  // même règle que la fiche du logement (`ficheDuLogement`, constat S1 du
  // lot 1), `biensConfies`.
  if (!menage || String(menage.provider_id || '') !== String(porteur.profil.id)) {
    const confies = await fiche.biensConfies(supabase, { userId, profilId: porteur.profil.id,
      perimetre: tokenData.property_ids || [], depuis: jourMoins(aujourd, JOURS_PASSES_FICHE) })
    if (confies.panne) { res.status(503).json({ error: 'Service temporairement indisponible' }); return null }
    if (!confies.refs.includes(String(property_id))) {
      res.status(403).json({ error: 'Ce logement ne vous est pas confié' }); return null
    }
  }
  return { userId, profil: porteur.profil, menage: menage || null, aujourd }
}

async function dejaFaitEnBase (userId, propertyId, bookingId, departureDate) {
  const { data, error } = await supabase.from('menage_done').select('id')
    .eq('user_id', userId).eq('property_id', String(propertyId)).eq('booking_id', String(bookingId))
    .eq('departure_date', departureDate).maybeSingle()
  if (error) return { panne: true }
  return { fait: !!data }
}

async function gesteControle (req, res, token, action) {
  const corps = req.body || {}
  const p = await porteuseDuMenage(res, token, corps)
  if (!p) return
  const { userId, profil, menage, aujourd } = p

  // Un ménage déjà fait ne se tire plus (review 2, M14) ; un contrôle tiré
  // avant reste, lui, à rendre.
  const df = menage ? await dejaFaitEnBase(userId, corps.property_id, corps.booking_id, corps.departure_date) : { fait: false }
  if (df.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })

  if (action === 'controleOuvrir') {
    // Sans ligne `menages`, aucun contrôle ne peut être rattaché : rien n'est demandé.
    if (!menage || df.fait) return res.json({ success: true, controle: { attente: [], blocs: [] } })
    const r = await controle.controleDuMenage(supabase, { userId, menage, aujourdhui: aujourd })
    if (!r.ok) return refuserControle(res, r)
    return res.json({ success: true, controle: { attente: r.attente, blocs: r.blocs } })
  }

  if (action === 'controlePhoto') {
    if (!menage) return refuserControle(res, { refus: 'non_demande' })
    const brut = typeof corps.data === 'string' ? corps.data : ''
    const octets = brut ? Buffer.from(brut.replace(/^data:image\/jpeg;base64,/, ''), 'base64') : null
    if (!octets || !octets.length) return refuserControle(res, { refus: 'type' })
    const r = await controle.photoReponse(supabase, { userId, menage, ligneId: corps.ligne_id, octets, providerId: profil.id })
    if (!r.ok) return refuserControle(res, r)
    return res.json({ success: true, photo: r.photo })
  }

  // controleValider : le contrôle rendu, PUIS le ménage marqué fait — par le
  // MÊME writer que `markDone`. ⚠ Idempotent de bout en bout : la file hors
  // ligne rejoue ; un contrôle déjà rendu répond `deja`, et `marquerFait` ne
  // duplique rien.
  // ⚠ LE TIRAGE D'ABORD, s'il manque : sans lui, `validerControle` ne voit
  // aucun bloc demandé et répond « rien » — un `controleValider` envoyé à la
  // main sur un ménage pas encore tiré contournerait le contrôle que
  // `markDone` impose.
  let v = { ok: true, rien: true, pasFait: 0 }
  if (menage) {
    if (!df.fait) {
      const t = await controle.tirerControles(supabase, { userId, menages: [menage], aujourdhui: aujourd })
      if (!t.ok) return refuserControle(res, t)
    }
    v = await controle.validerControle(supabase, { userId, menage, reponses: corps.reponses, providerId: profil.id })
    if (!v.ok) return refuserControle(res, v)
    // Les blocs périodiques répondus à la même étape (lot 3b), AVANT le « Fait ».
    if (Array.isArray(corps.periodiques)) {
      const pr = await periodiques.rendreAuFait(supabase, { userId, menage, reponses: corps.periodiques, providerId: profil.id })
      if (!pr.ok) return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
  }
  // D9 : l'hôte choisit d'être prévenu. ⚠ UNE FOIS, ET PAS UNE DE MOINS
  // (review 1, constat C4) : seulement quand CE geste a rendu le contrôle —
  // `validerControle` le sait par les lignes que SA mise à jour a changées, donc
  // deux validations simultanées n'en préviennent qu'une. Et AVANT `marquerFait` :
  // si le « Fait » échoue ensuite, la file rejoue, lit « déjà rendu », et l'hôte
  // aurait sinon perdu la nouvelle. Ne lève jamais ; attendue avant la réponse
  // (une fonction serverless peut être coupée après).
  if (!v.rien && !v.deja) {
    await require('../lib/notifications/evenements-menages').notifierControleFait({
      compte: userId, propertyId: String(corps.property_id), jour: corps.departure_date,
      prestataire: profil.first_name || null, pasFait: v.pasFait || 0, db: supabase
    })
  }
  const fait = await marquerFait(supabase, {
    userId, propertyId: corps.property_id, bookingId: corps.booking_id,
    departureDate: corps.departure_date, parToken: token, majStatut: true
  })
  if (!fait.ok) {
    console.error('[Controle] Erreur insert menage_done:', fait.message)
    return res.status(500).json({ error: 'Erreur enregistrement menage' })
  }
  console.log(`[Controle] ${corps.property_id} booking ${corps.booking_id} dep ${corps.departure_date} rendu` +
              (v.pasFait ? ` (${v.pasFait} pas fait)` : '') + (fait.statutMaj ? ' -> ready' : ''))
  return res.json({ success: true, pas_fait: v.pasFait || 0 })
}

async function ficheDuLogement (req, res, token) {
  const { data: pt, error } = await supabase.from('public_tokens')
    .select('user_id, property_ids').eq('token', token).maybeSingle()
  if (error) {
    console.error('[menages-public] lecture du token echec:', error.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!pt) return res.status(401).json({ error: 'Token invalide' })
  const porteur = await profilActifDuJeton(pt.user_id, token)
  if (porteur.statut) return refuserPorteur(res, porteur.statut)

  const bien = String(req.query.bien || '').trim()
  if (!bien || bien.length > 64) return res.status(400).json({ error: 'Logement requis' })
  // ⚠ CONFIÉ, PAS SEULEMENT DANS LE PÉRIMÈTRE DU LIEN (constat S1 de la
  // review) : voir `biensConfies`. Un lien en portée « tous les biens » ne lit
  // pas pour autant la fiche Accès de tous les logements du compte.
  // Les deux lectures en parallèle (M4) ; l'ORDRE DES REFUS, lui, ne change
  // pas : « non confié » est jugé avant « introuvable », et rien de la fiche
  // n'est lu avant les deux.
  const [confies, b] = await Promise.all([
    fiche.biensConfies(supabase, { userId: pt.user_id, profilId: porteur.profil.id,
      perimetre: pt.property_ids || [], depuis: jourMoins(todayInParis(), JOURS_PASSES_FICHE) }),
    fiche.bienDuCompte(supabase, { userId: pt.user_id, propertyId: bien })
  ])
  if (confies.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (!confies.refs.includes(bien)) {
    return res.status(403).json({ error: 'Ce logement ne vous est pas confié' })
  }
  if (b.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (b.refus) return res.status(404).json({ error: 'Logement introuvable' })

  // L'étiquette de périodicité de chaque bloc (lot 3b), en parallèle. Sa panne
  // ne coupe pas la fiche : les blocs restent lisibles, sans étiquette.
  const [r, p] = await Promise.all([
    fiche.lireFiche(supabase, { userId: pt.user_id, propertyId: bien }),
    periodiques.etiquettesDuBien(supabase, { userId: pt.user_id, propertyId: bien }).catch(() => ({ panne: true }))
  ])
  if (r.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  return res.status(200).json({ ok: true, bien, nom: b.nom, rubriques: r.rubriques, blocs: r.blocs,
    periodiques: p.ok ? p.periodiques : {} })
}

async function avisDeLaPrestataire (req, res, token) {
  // ⚠ L'ERREUR EST LUE. Un `select` en panne (timeout, 5xx transitoire) rend
  // `data` null, indiscernable d'un token inconnu : la PWA repondait alors
  // « Token invalide » a une prestataire dont le lien est parfaitement valide.
  // Un repli sur un second select avait ete tente ici pour survivre a une
  // migration non passee ; il avalait AUSSI les pannes reseau, et le ratio se
  // recalculait alors « depuis le debut » au lieu des 15 jours regles par
  // l'hote — un elargissement silencieux, la faute symetrique de celle que la
  // validation de periode ferme. Une panne coupe, elle ne devine pas.
  const { data: pt, error: errToken } = await supabase.from('public_tokens')
    .select('user_id, ratio_periode').eq('token', token).maybeSingle()
  if (errToken) {
    console.error('[menages-public] lecture du token echec:', errToken.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!pt) return res.status(401).json({ error: 'Token invalide' })
  const userId = pt.user_id

  // Le profil derriere ce token.
  // ⚠ 401, ET NON PLUS UN 200 « actif: false ». Rendre 200 disait au porteur
  // « ton lien marche, mais tu n'es personne » — et surtout, c'etait la meme
  // tolerance que le pont de convergence : elle laissait vivre une ligne
  // `public_tokens` orpheline. Un lien sans personne est un lien invalide.
  // ⚠ L'erreur de lecture N'ETAIT PAS LUE ICI : une panne PostgREST rendait
  // `profil` null et se lisait « droit retire » dans la PWA, qui masquait
  // l'onglet. `profilActifDuJeton` coupe en 503, et l'onglet reste visible en
  // etat de panne — c'est le contrat que `initAvis` attend deja.
  const porteur = await profilActifDuJeton(userId, token)
  if (porteur.statut) return refuserPorteur(res, porteur.statut)
  const profil = porteur.profil

  // ⚠ `self_view_reviews` coupe la vue entiere. Le defaut est `true`
  // (lib/permissions.js) : l'absence de ligne de droits ne doit pas priver la
  // prestataire de ce qui la concerne.
  const { data: droits, error: errDroits } = await supabase.from('profile_permissions')
    .select('self_view_reviews').eq('profile_id', profil.id).maybeSingle()
  // ⚠ SUR UN DRAPEAU DE CONFIDENTIALITE, LA PANNE COUPE — elle n'ouvre pas.
  // L'erreur n'etait pas lue : un timeout PostgREST rendait `droits` null, et la
  // vue s'affichait ENTIEREMENT, y compris pour un hote ayant explicitement mis
  // self_view_reviews a false. Et `null` ne veut pas dire « pas de ligne » :
  // api/membres.js supprime le profil si l'insertion des droits echoue, donc une
  // ligne existe toujours.
  if (errDroits) {
    console.error('[menages-public] lecture des droits echec:', errDroits.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (droits && droits.self_view_reviews === false) {
    return res.status(200).json({ prenom: profil.first_name, autorise: false, ratio: null, avis: [] })
  }

  // ⚠ DEUX PERIODES, DEUX FONCTIONS. Ne pas les confondre.
  //
  // `periode` — celle que l'HOTE a reglee (public_tokens.ratio_periode) — porte
  // le ratio permanent de l'en-tete : c'est l'OBJECTIF fixe, et il n'appartient
  // pas au porteur du lien de le deplacer. Aucun parametre client ne l'atteint.
  //
  // `periodeVue` — celle que la PRESTATAIRE choisit dans l'onglet — porte le
  // dossier : son compteur et sa liste. C'est de la CONSULTATION libre, sur des
  // avis qui sont deja les siens ; l'hote garde l'interrupteur qui coupe tout
  // (`self_view_reviews`), et c'est lui la garde de confidentialite, pas cette
  // fenetre. Sans ce cloisonnement, un sélecteur dans l'onglet deplacerait
  // l'objectif affiche en haut.
  //
  // ⚠ `periodeNormalisee` retombe sur '30j' — un defaut adapte a /avis, ou la
  // periode vient d'un selecteur, mais PAS ici : une valeur inconnue (contrainte
  // tombee, correctif SQL, ou query string bricolee) retrecirait un compteur
  // sans que personne ne l'ait demande. On valide explicitement, des deux cotes.
  const brut = String(pt.ratio_periode || 'toujours')
  const periode = PERIODES_PWA.includes(brut) ? brut : 'toujours'
  // ⚠ ASYMETRIE VOULUE, a ne pas « corriger » : parametre ABSENT -> on suit
  // l'objectif de l'hote (defaut sur), parametre PRESENT mais invalide -> on
  // rend « toujours ». Une valeur bricolee n'ouvre rien de plus — la
  // consultation est libre par decision produit — et le selecteur du front a
  // exactement le meme repli, si bien que les deux ne se contredisent pas.
  const brutVue = String(req.query.periode || periode)
  const periodeVue = PERIODES_PWA.includes(brutVue) ? brutVue : 'toujours'

  // ⚠ RESOLUE UNE FOIS POUR TOUTE LA REQUETE. Deux comptages et une liste la
  // resolvaient chacun de leur cote, avec les memes arguments : trois allers-
  // retours base identiques sur un endpoint ouvert sans session, qu'un porteur
  // de lien peut marteler. Une seule resolution, partagee.
  // ⚠ DEUX RESOLUTIONS, DEUX USAGES — ET C'EST LE FOND DU CORRECTIF DU 14 SEPT.
  //   `filtresAttribution` -> des FILTRES, pour COMPTER. Exact, sans borne :
  //       aucun identifiant ne transite, donc rien ne plafonne le chiffre.
  //   `avisDuPrestataire`   -> des IDENTIFIANTS, pour LISTER. Borne a MAX_IDS
  //       par la longueur d'URL, et c'est legitime : une liste s'affiche par
  //       pages.
  // Les confondre est ce qui rendait le ratio de Regina faux : il heritait de la
  // borne de la liste, annoncait 150 sur 577, se declarait « tronque », et son
  // en-tete restait masquee. Une liste plafonnee n'est pas un compteur plafonne.
  const filtres = await filtresAttribution(supabase, { userId, prestataireId: profil.id })
  if (filtres.erreur) {
    console.error('[menages-public] attribution echec')
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const ratio = await ratioProprete(supabase, { userId, periode, prestataireId: profil.id,
                                                voies: filtres.voies })

  // ⚠ CONTRAT A HONORER PAR L'INTERFACE PWA, QUI RESTE A ECRIRE.
  // `ratio` peut porter `erreur: true` : c'est une PANNE, pas un resultat. Le
  // front DEVRA le lire AVANT d'afficher quoi que ce soit — sans quoi il
  // montrera « 0 avis, 0 remarque » a une prestataire qui en a 98, et elle en
  // tirera une conclusion fausse.
  // On ne transforme pas cette panne en 503 ici : la vue par defaut n'affiche
  // qu'un ratio a cote du prenom, et couper toute la page pour un compteur
  // indisponible serait disproportionne. C'est a l'affichage de dire « compteurs
  // indisponibles » — comme le fait deja pages/avis.html.

  // La liste n'est chargee qu'a la demande : la vue par defaut n'affiche que le
  // ratio a cote du prenom.
  let avis = []
  let listeTronquee = false
  // Le compteur du dossier. Recalcule seulement s'il porte une autre periode que
  // l'objectif : deux comptages identiques coutent deux fois pour rien.
  let ratioVue = null
  if (req.query.detail === '1') {
    ratioVue = periodeVue === periode
      ? ratio
      : await ratioProprete(supabase, { userId, periode: periodeVue, prestataireId: profil.id,
                                        voies: filtres.voies })
    // ⚠ UNE PANNE N'EST PAS « AUCUN AVIS » : elle coupe en 503 (garde posee plus
    // haut, a la resolution unique). Sauter silencieusement laissait partir un
    // 200 avec une liste vide, indiscernable de « elle n'a aucun avis » — alors
    // que la base en contient 98 pour Regina.
    // La LISTE, elle, a besoin des identifiants — et donc de la borne.
    const att = await avisDuPrestataire(supabase, { userId, prestataireId: profil.id,
                                                   contexte: filtres.contexte })
    if (att.erreur) {
      console.error('[menages-public] attribution (liste) echec')
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if (att.ids.length) {
      // ⚠ `att.tronque` SEUL. La seconde branche — `att.ids.length > MAX_IDS` —
      // ne pouvait jamais etre vraie : `avisDuPrestataire` rend deja
      // `toutes.slice(0, MAX_IDS)`. Une condition morte donne l'illusion d'une
      // double garde et survit aux relectures ; celle-ci masquait que le
      // drapeau n'a qu'une source.
      listeTronquee = att.tronque === true
      // ⚠ La liste suit la periode CHOISIE, pas l'objectif : un compteur qui
      // annonce 30 jours au-dessus d'une liste qui en montre 15 est un ecran qui
      // se contredit.
      const borne = borneDepuis(periodeVue)
      let q = supabase.from('ota_reviews')
        // ⚠ NI `guest_name`, NI `content`, NI `content_public`, NI `raw`.
        // Seul l'extrait sort, avec de quoi le dater et savoir s'il est prive.
        // `content_public` sert UNIQUEMENT a decider de l'etiquette, cote
        // serveur ; il ne part jamais au front.
        // `ota`, `score_clean` et `is_hidden` servent les ETOILES DE PROPRETE
        // (spec-avis-proprete-etoiles.md) : seul le nombre d'etoiles sort.
        .select('id, ai_clean_verdict, ai_clean_excerpt, content_private, content_public, received_at, stay_start, stay_end, property_id_ref, ota, score_clean, is_hidden')
        .eq('user_id', userId).eq('statut', 'confirme')
        // Meme borne que l'attribution : au-dela, l'URL PostgREST casse.
        .in('id', att.ids.slice(0, MAX_IDS))
        .order('received_at', { ascending: false, nullsFirst: false })
        .limit(200)
      if (borne) q = q.gte('received_at', borne)
      const { data, error: errListe } = await q
      // Une liste vide parce que la requete a rate est indiscernable de « aucun
      // avis » — et le ratio affiche a cote annoncerait, lui, un nombre non nul.
      if (errListe) {
        console.error('[menages-public] liste des avis echec:', errListe.message)
        return res.status(503).json({ error: 'Service temporairement indisponible' })
      }
      avis = (data || []).map(a => ({
        id: a.id,
        verdict: a.ai_clean_verdict,
        // Les etoiles de proprete d'Airbnb (1 a 5), ou null. Affichees dans tous
        // les cas, y compris sur un avis neutre (decision de Thierry du
        // 20 decembre 2026) : 4 etoiles, c'est un defaut releve.
        etoiles: etoilesProprete(a),
        // L'extrait, et rien d'autre du texte.
        extrait: a.ai_clean_excerpt || null,
        // ⚠ On ne renvoie PAS content_private : on dit seulement si l'extrait en
        // provient, pour l'etiqueter. Le comparer ici evite de laisser le front
        // le deduire, donc de lui transmettre le texte prive.
        prive: extraitEstPrive(a),
        // ⚠ TROIS DATES DISTINCTES, JAMAIS FONDUES EN UNE.
        // `stay_end || received_at` presentait une date de reception comme une
        // date de sejour des que l'ancrage manquait — c'est ce qui permet a la
        // prestataire d'identifier LE menage concerne, elle ne doit pas etre
        // devinee. L'affichage etiquette ce qu'il montre ; l'import de
        // l'historique fera basculer les avis vers leur vraie date de sejour.
        sejourDebut: a.stay_start || null,
        sejourFin: a.stay_end || null,
        recuLe: a.received_at || null,
        bien: a.property_id_ref,
        // Rempli juste apres. `property_id_ref` est un identifiant provider :
        // « 287031 » ne dit rien a une femme de menage.
        bienNom: null
      }))
      // L'extrait en francais quand il est ecrit dans une autre langue (spec
      // avis-v5 spec-traduction-avis.md §3.5).
      await ajouterExtraitsTraduits(userId, avis, data)

      // Le nom lisible du bien. Il ne peut PAS etre resolu par le front : sa
      // liste de biens est construite a partir des reservations de la fenetre
      // visible (14 jours en arriere, 30 en avant), alors qu'un avis peut
      // porter sur un sejour bien plus ancien — le bien serait alors sans nom.
      // Une panne ici ne coupe pas la liste : les avis s'affichent quand meme,
      // sans le nom du bien. L'identifiant provider n'est PAS montre en repli —
      // « 287031 » n'apprend rien a une femme de menage.
      const refs = [...new Set(avis.map(a => a.bien).filter(Boolean))]
      if (refs.length) {
        const { data: biens, error: errBiens } = await supabase.from('properties')
          .select('provider_property_id, name')
          .eq('user_id', userId).in('provider_property_id', refs)
        if (errBiens) console.error('[menages-public] noms des biens echec:', errBiens.message)
        const nomParRef = new Map((biens || []).map(b => [String(b.provider_property_id), b.name]))
        avis.forEach(a => { a.bienNom = nomParRef.get(String(a.bien)) || null })
      }
    }
  }

  return res.status(200).json({
    prenom: profil.first_name, autorise: true,
    ratio, avis, periode,
    // ⚠ Le dossier porte SON compteur et SA periode, distincts de ceux de
    // l'en-tete. Les fondre en un seul champ ferait afficher l'un a la place de
    // l'autre au premier refactor.
    ...(ratioVue ? { ratioVue, periodeVue } : {}),
    // ⚠ La liste est coupee a MAX_IDS avant meme d'interroger `ota_reviews`.
    // Sans ce drapeau, une liste partielle se lit comme la liste complete —
    // exactement la faute contre laquelle `ratio.tronque` a ete ajoute.
    ...(listeTronquee ? { listeTronquee: true } : {})
  })
}

function todayInParis() {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric', month: '2-digit', day: '2-digit'
  })
  return fmt.format(new Date()) // en-CA donne YYYY-MM-DD
}

// Note isolation provider : cet endpoint ne lit/écrit AUCUN provider en direct.
// L'envoi du message d'arrivée + code voyageur est géré par la couche cron/sync
// (lib/cron-arrival-code processArrivalCodes), déclenchée quand le ménage passe
// le logement en statut 'ready'. Les anciens helpers d'envoi direct Beds24/Seam
// (saveAndSend, generateSeamCode) ont été retirés (bloc 2b) : ils étaient morts.

// ─── PRENDRE UN MENAGE QUE PERSONNE NE PORTE (refonte PWA v2, lot 2) ────────
//
// Elle se saisit d'un menage sans responsable. Ce n'est PAS une demande : le
// menage lui est attribue, et l'hote en est informe par la trace d'assignation.
//
// ⚠ LES GARDES DE LA LECTURE NE PROTEGENT RIEN ICI. `a_prendre` dit ce qu'on
// AFFICHE ; un appel forge ne passe pas par elle. Les cinq conditions sont donc
// refaites, et la derniere est atomique.
async function prendreUnMenage (req, res, token, { propertyId, bookingId, departureDate }) {
  const { data: pt, error: errTok } = await supabase.from('public_tokens')
    .select('user_id, property_ids, visibility_days').eq('token', token).maybeSingle()
  // Une panne n'est pas un jeton invalide — meme regle que partout ici.
  if (errTok) {
    console.error('[menages-public] lecture du token echec:', errTok.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!pt) return res.status(401).json({ error: 'Token invalide' })

  // GARDE 1 — ETRE QUELQU'UN. Un lien sans profil actif ne porte aucune
  // assignation : le laisser prendre un menage l'attribuerait a personne.
  const porteur = await profilActifDuJeton(pt.user_id, token)
  if (porteur.statut) return refuserPorteur(res, porteur.statut)
  const profil = porteur.profil

  // GARDE 2 — SES BIENS UNIQUEMENT (decision du 17 septembre). Un `property_ids`
  // vide signifie « tous les biens du compte », comme partout ailleurs sur cet
  // endpoint : ce n'est pas une absence de perimetre, c'est un perimetre total.
  const permis = (pt.property_ids || []).map(String)
  if (permis.length && !permis.includes(String(propertyId))) {
    return res.status(403).json({ error: 'Ce bien ne fait pas partie des vôtres.' })
  }

  // GARDE 3 — DANS LA FENETRE, ET PAS DANS LE PASSE (decision du 17 septembre).
  //
  // ⚠ LES DEUX BORNES, PAS SEULEMENT LA BASSE. La lecture `a_prendre` borne en
  // haut a `visibility_days` ; l'ecriture ne bornait rien de ce cote. « Lisible
  // donc prenable » etait vrai, mais pas l'inverse : un appel forge pouvait
  // prendre un menage au-dela de la fenetre que l'hote lui a ouverte. Ce n'est
  // pas une fuite — aucune donnee n'en sort — mais une garde d'ecriture plus
  // large que sa lecture finit toujours par etre celle qui compte.
  //
  // ⚠ En heure de PARIS : entre minuit et 2 h l'ete, l'UTC est encore la veille
  // et laisserait prendre un jour deja ecoule.
  const jour = String(departureDate)
  if (jour < todayInParis()) {
    return res.status(400).json({ error: 'Ce ménage est déjà passé.' })
  }
  const jours = Number(pt.visibility_days) || 30
  const finFenetre = new Date(Date.now() + jours * 86400000).toISOString().slice(0, 10)
  if (jour > finFenetre) {
    return res.status(400).json({ error: 'Ce ménage est trop loin pour être pris.' })
  }

  const { data: menage, error: errMen } = await supabase.from('menages')
    .select('id, provider_id, status, offered_to, proposee_a, assigned_by')
    .eq('user_id', pt.user_id).eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
    .maybeSingle()
  if (errMen) {
    console.error('[menages-public] lecture du menage echec:', errMen.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!menage) return res.status(404).json({ error: 'Ménage introuvable' })

  // GARDE 4 — IL DOIT VRAIMENT N'ETRE A PERSONNE. On le DIT dans les mots du
  // metier plutot que de rendre un refus muet : elle voit ce menage a l'ecran,
  // et doit comprendre pourquoi il lui echappe.
  // ⚠ SEULE LA DESASSIGNATION PAR L'HOTE FERME LA PORTE, et elle se reconnait
  // au couple `unassigned` + `manual`. Tester `assigned_by` seul renvoyait
  // « votre hote gere ce menage lui-meme » a quelqu'un qui regardait un menage
  // REFUSE, auquel l'hote n'avait jamais touche — une phrase fausse, sur le cas
  // meme que cette fonctionnalite existe pour resoudre.
  if (menage.assigned_by === 'manual' && menage.status === 'unassigned') {
    return res.status(403).json({ error: 'Votre hôte gère ce ménage lui-même.' })
  }
  // ⚠ UN MENAGE DE L'HOTE NE SE PREND PAS (spec menage-sans-reservation §3.8 ;
  // review 1, constat 2). La liste « a prendre » l'ecarte deja ; cette garde
  // est ce qui tient devant une requete faite a la main : l'hote a choisi la
  // personne, celle qui s'en retire le lui rend.
  if (menageHote.estMenageDeLHote(bookingId)) {
    return res.status(403).json({ error: 'Votre hôte gère ce ménage lui-même.' })
  }
  if (menage.provider_id) return res.status(409).json({ error: 'Quelqu\'un s\'occupe déjà de ce ménage.' })
  if (proposeesDe(menage).length) return res.status(409).json({ error: 'Ce ménage est proposé à quelqu\'un d\'autre.' })
  if (menage.status !== 'orphaned' && menage.status !== 'unassigned') {
    return res.status(409).json({ error: 'Ce ménage n\'est plus disponible.' })
  }

  // GARDE 5 — LA COURSE. Deux prestataires peuvent toucher la meme bulle a la
  // meme seconde ; les tests ci-dessus ont deja une fenetre derriere eux. La
  // condition est donc REFAITE DANS L'ECRITURE, ou elle est atomique : les
  // `.is(...)` garantissent qu'on n'ecrit que si personne n'a pris la place.
  const { data: maj, error: errMaj } = await supabase.from('menages')
    .update({ provider_id: profil.id, status: 'accepted',
              proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
              // ⚠ `manual` = DECISION HUMAINE, et c'en est une.
              // Ne rien ecrire laissait `assigned_by` a 'auto' sur les orphelins
              // par epuisement — or `poserPropositionsDues` selectionne
              // exactement `assigned_by = 'auto'`, et ne protege le porteur que
              // s'il est la personne de garde du jour. Ce qu'elle vient de
              // prendre n'a par construction personne de garde : le cron le
              // proposait donc a quelqu'un d'autre, dont l'acceptation le lui
              // retirait sans un mot. Le verrou dit « quelqu'un a decide », pas
              // « l'hote a decide » — le sens que lui donne deja la resurrection
              // (« Decision humaine, conservee »).
              assigned_by: 'manual',
              assignment_reason: `Pris par ${profil.first_name}.`,
              // ⚠ LE PRENDRE VAUT LE VALIDER : elle l'a cherche, choisi et
              // pris. Meme raison qu'a l'acceptation d'une proposition.
              vu_le: new Date().toISOString(), vu_par: profil.id,
              accepted_at: new Date().toISOString(),
              updated_at: new Date().toISOString() })
    .eq('id', menage.id)
    .is('provider_id', null)
    .is('proposee_a', null)
    .is('offered_to', null)
    .in('status', ['orphaned', 'unassigned'])
    .select('id')
  if (errMaj) {
    console.error('[menages-public] prise de menage echec:', errMaj.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  // Zero ligne : course perdue, pas panne. On le DIT — sinon elle s'organise
  // autour d'un menage qui ne lui revient pas.
  if (!maj || !maj.length) {
    return res.status(409).json({ error: 'Quelqu\'un vient de prendre ce ménage.' })
  }

  // ⚠ LA TRACE EST CE QUI INFORME L'HOTE. Sans elle, un menage changerait de
  // main sans que personne ne puisse dire quand ni par qui — et la decision du
  // 17 septembre dit « assignation ferme, journalisee, hote notifie ».
  const { error: errLog } = await supabase.from('menage_assignment_log').insert({
    user_id: pt.user_id, menage_id: menage.id, event: 'accepted',
    from_provider_id: null, to_provider_id: profil.id,
    actor: 'provider',
    reason: `Menage sans responsable pris depuis la PWA (statut ${menage.status}).`
  })
  // ⚠ L'ECHEC DE LA TRACE NE PEUT PAS ETRE MUET. C'est le seul canal par lequel
  // l'hote apprend que ce menage a change de main — la decision du 17 septembre
  // dit « assignation ferme, JOURNALISEE, hote notifie ». Le menage, lui, EST
  // pris : l'ecriture atomique a abouti, et rendre une erreur ferait croire le
  // contraire a celle qui vient de le prendre. On rend donc le succes, mais on
  // crie dans les logs — sinon un transfert sans trace passe inapercu des deux
  // cotes.
  if (errLog) {
    console.error('[menages-public] trace de prise NON ECRITE:', menage.id, errLog.message)
  }
  return res.json({ success: true, status: 'accepted' })
}

// ─── « VU » : ELLE VALIDE UN MENAGE QU'ELLE PORTE (14 octobre 2026) ─────────
//
// ⚠ POURQUOI CE GESTE EXISTE. Un menage ATTRIBUE D'OFFICE nait `accepted` :
// elle n'a rien a confirmer, et l'hote n'a donc aucun moyen de savoir si elle
// l'a lu. C'est ce trou que ce bouton ferme, menage par menage — la ou
// `public_tokens.pwa_vue_le` ne disait que « elle a ouvert sa page un jour ».
//
// ⚠ IL NE DECIDE DE RIEN D'AUTRE. Pas d'acceptation (rien a accepter), pas de
// transfert, pas de refus : le seul effet est de poser une date. C'est
// pourquoi il n'y a ici ni ecriture conditionnelle atomique ni journal
// d'assignation — rien ne change de main.
//
// ⚠ ET IL EST IDEMPOTENT, PAR `vu_le is null`. Deux taps (reseau lent, file
// hors ligne rejouee) ne doivent pas deplacer la date : l'hote lirait « vu a
// 9 h 02 » sur un menage vu a 7 h 40, et la relance de 9 h aurait l'air
// d'avoir ete declenchee pour rien.
async function validerMonMenage (req, res, token, { propertyId, bookingId, departureDate }) {
  const { data: pt, error: errTok } = await supabase.from('public_tokens')
    .select('user_id').eq('token', token).maybeSingle()
  if (errTok) {
    console.error('[menages-public] lecture du token echec:', errTok.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!pt) return res.status(401).json({ error: 'Token invalide' })

  // GARDE 1 — ETRE QUELQU'UN. Un lien sans profil actif ne porte aucun menage :
  // il n'a rien a valider, et le laisser ecrire poserait une validation au nom
  // de personne.
  const porteur = await profilActifDuJeton(pt.user_id, token)
  if (porteur.statut) return refuserPorteur(res, porteur.statut)
  const profil = porteur.profil

  // GARDE 2 — C'EST SON MENAGE. L'ecriture porte sur `provider_id = elle` :
  // valider le menage d'une collegue eteindrait l'alerte de l'hote et les deux
  // relances sur quelqu'un qui n'a jamais rien lu. C'est la garde qui compte
  // ici, et elle est DANS l'update, pas testee avant.
  //
  // ⚠ ET SEULEMENT CE QU'ELLE PORTE, PAS CE QU'ON LUI PROPOSE : une
  // proposition se valide en l'acceptant, ce qui pose `vu_le` au meme instant.
  // Laisser valider une offre lui ferait croire qu'elle a repondu — et le
  // menage expirerait chez quelqu'un d'autre.
  const quand = new Date().toISOString()
  const { data: maj, error: errMaj } = await supabase.from('menages')
    // ⚠ `vu_par` AVEC `vu_le`, TOUJOURS : une date sans son auteur survivrait
    // au prochain changement de porteuse et eteindrait l'alerte chez la
    // suivante (constat de la revue de 20fb83d).
    .update({ vu_le: quand, vu_par: profil.id, updated_at: quand })
    .eq('user_id', pt.user_id).eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
    .eq('provider_id', profil.id)
    // ⚠ IDEMPOTENT POUR ELLE, PAS POUR LA PRECEDENTE. `vu_le is null` seul
    // refusait d'ecrire sur un menage valide par la porteuse d'AVANT puis
    // reassigne : elle tapait « Vu » et le serveur lui repondait « deja fait »
    // sans que rien ne soit a son nom. La condition porte donc sur l'AUTEUR.
    .or(`vu_le.is.null,vu_par.neq.${profil.id}`)
    .select('id, vu_le, vu_par')
  if (errMaj) {
    console.error('[menages-public] validation echec:', errMaj.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  // ZERO LIGNE : soit elle l'avait deja valide (le cas courant — deux taps),
  // soit ce menage n'est pas le sien. Les deux se repondent `success`, avec la
  // date quand on peut la lire : son ecran doit finir coche dans le premier
  // cas, et il n'a rien a apprendre du second.
  if (!maj || !maj.length) {
    const { data: deja, error: errRelu } = await supabase.from('menages')
      .select('vu_le, vu_par').eq('user_id', pt.user_id).eq('property_id', String(propertyId))
      .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
      .eq('provider_id', profil.id).maybeSingle()
    // ⚠ UNE PANNE DE LECTURE N'EST PAS UN MENAGE INTROUVABLE (constat de la
    // revue de 20fb83d, et regle de ce fichier). Rendre 404 ici annoncerait
    // « ce menage n'est pas le votre » a quelqu'un qui vient de le valider,
    // pour un hoquet de la base.
    if (errRelu) {
      console.error('[menages-public] relecture de la validation echec:', errRelu.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    const sienne = validePar(deja, profil.id)
    if (sienne) return res.json({ success: true, vu_le: sienne })
    return res.status(404).json({ error: 'Ménage introuvable' })
  }
  return res.json({ success: true, vu_le: maj[0].vu_le })
}

// ─── LE DELAI DE RETRAIT, REGLE PAR L'HOTE (lot 5) ──────────────────────────
//
// ⚠ UN COMPTE SANS LIGNE APPLIQUE LE DEFAUT. L'absence de reglage n'est pas une
// panne : c'est le cas de tous les comptes le jour ou ce lot sort. Une erreur de
// LECTURE, en revanche, en est une — et on ne peut pas la confondre avec « pas
// de reglage », sinon une panne base ouvrirait le retrait a un hote qui l'avait
// ferme, ou le fermerait a un hote qui l'avait ouvert.
// ⚠ MINUIT A PARIS, PAS MINUIT UTC. Premier jet : `new Date(jour + 'T00:00:00Z')`.
// Tout ce fichier raisonne en Europe/Paris (`todayInParis`), et pour un compte a
// l'ouest l'instant UTC est POSTERIEUR au debut local de la journee : le « 24 h
// avant » de l'hote s'appliquait en realite avec ~28 h de marge. On calcule donc
// le decalage de Paris a cet instant, et on le retire.
// ⚠ `minuitParis` VIT DESORMAIS DANS lib/cleaning/menage-perdants.js (lot
// menages-passes-et-annules, 2 decembre 2026) : le moteur s'en sert pour borner
// une proposition a la fin du jour de depart. Une seule definition, importee
// en tete de ce fichier.

const RETRAIT_DELAI_DEFAUT = 24

async function delaiDeRetrait (userId) {
  const { data, error } = await supabase.from('menage_reglages')
    .select('retrait_delai_heures').eq('user_id', userId).maybeSingle()
  if (error) {
    console.error('[menages-public] lecture du delai de retrait echec:', error.message)
    return { erreur: true }
  }
  // ⚠ `Number(null)` VAUT 0, ET 0 EST FINI. Premier jet :
  // `Number.isFinite(Number(h)) ? Number(h) : DEFAUT` — le defaut n'etait donc
  // JAMAIS atteint, et tout compte sans ligne (c'est-a-dire TOUS, le jour ou ce
  // lot sort) tombait a 0 h : retrait libre jusqu'a la derniere minute, soit
  // l'inverse exact de la regle promise. On teste donc l'ABSENCE de valeur,
  // pas la finitude de sa conversion.
  const h = data ? data.retrait_delai_heures : null
  if (h === null || h === undefined) return { heures: RETRAIT_DELAI_DEFAUT }
  const n = Number(h)
  return { heures: Number.isFinite(n) ? n : RETRAIT_DELAI_DEFAUT }
}

// ─── SE RETIRER D'UN MENAGE (refonte PWA v2, lot 5) ─────────────────────────
//
// Avant le delai, elle se retire seule : le menage repasse « a prendre », la
// trace est ecrite, l'hote est informe. Au-dela, elle passe par lui — il a le
// voyageur qui arrive, et il lui reste trop peu de temps pour qu'un depart
// silencieux soit acceptable.
async function retirerMonMenage (req, res, token, { propertyId, bookingId, departureDate }) {
  const { data: pt, error: errTok } = await supabase.from('public_tokens')
    .select('user_id, property_ids').eq('token', token).maybeSingle()
  if (errTok) {
    console.error('[menages-public] lecture du token echec:', errTok.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!pt) return res.status(401).json({ error: 'Token invalide' })

  // GARDE 1 — ETRE QUELQU'UN.
  const porteur = await profilActifDuJeton(pt.user_id, token)
  if (porteur.statut) return refuserPorteur(res, porteur.statut)
  const profil = porteur.profil

  // GARDE 2 — SES BIENS. Un `property_ids` vide = perimetre total, comme partout.
  const permis = (pt.property_ids || []).map(String)
  if (permis.length && !permis.includes(String(propertyId))) {
    return res.status(403).json({ error: 'Ce bien ne fait pas partie des vôtres.' })
  }

  const { data: menage, error: errMen } = await supabase.from('menages')
    .select('id, provider_id, status, offered_to, proposee_a')
    .eq('user_id', pt.user_id).eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
    .maybeSingle()
  if (errMen) {
    console.error('[menages-public] lecture du menage echec:', errMen.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!menage) return res.status(404).json({ error: 'Ménage introuvable' })

  // GARDE 3 — C'EST LE SIEN, ET SEULEMENT LE SIEN. Se retirer du menage d'une
  // collegue le laisserait sans personne a son insu, et sans qu'elle l'apprenne.
  if (String(menage.provider_id || '') !== String(profil.id)) {
    return res.status(403).json({ error: 'Ce ménage n\'est pas le vôtre.' })
  }

  // GARDE 3 bis — IL DOIT ENCORE ETRE UN MENAGE A FAIRE.
  // ⚠ `provider_id` SURVIT A L'ANNULATION : une resa annulee laisse la ligne en
  // `status = 'cancelled'` AVEC son porteur, et c'est precisement ce sur quoi
  // s'appuie la resurrection (`lib/cleaning/sync-menages-entite.js`). Sans ce
  // test, un retrait sur cette ligne la repassait `orphaned` — donc proposee a
  // toute l'equipe pour un sejour qui n'existe plus, ET definitivement sortie du
  // chemin de resurrection, qui ne cherche que `cancelled`. Le cas s'atteint
  // sans rien forger : la feuille est ouverte quand la sync annule la resa.
  // `started` / `completed` sont exclus pour la raison symetrique : on ne se
  // retire pas d'un menage qu'on a commence.
  if (menage.status !== 'accepted' && menage.status !== 'offered') {
    return res.status(409).json({ error: 'Ce ménage n\'est plus à faire.' })
  }

  // GARDE 3 ter — IL NE DOIT PAS DEJA ETRE MARQUE FAIT. L'ecran le verifie
  // (`!m.done`), mais une feuille restee ouverte, une file hors ligne rejouee ou
  // un reessai apres coup arrivent ici sans lui. Un retrait sur un menage fait
  // laissait la ligne `menage_done` en place pendant que `provider_id` passait a
  // `null` : le menage reparaissait « a prendre » alors qu'il etait termine, et
  // disparaissait de SA liste des faits, qui est filtree par `provider_id`.
  const { data: dejaFait, error: errFait } = await supabase.from('menage_done')
    .select('id').eq('user_id', pt.user_id).eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId)).eq('departure_date', departureDate)
    .limit(1)
  if (errFait) {
    console.error('[menages-public] lecture menage_done echec:', errFait.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (dejaFait && dejaFait.length) {
    return res.status(409).json({ error: 'Ce ménage est déjà marqué fait.' })
  }

  // GARDE 4 — LE DELAI DE L'HOTE. Comparaison en heures reelles, pas en jours :
  // « 24 h avant » ne veut pas dire « la veille a minuit ».
  const reglage = await delaiDeRetrait(pt.user_id)
  if (reglage.erreur) {
    // ⚠ ON NE DEVINE PAS. Un defaut applique sur une panne ouvrirait le retrait
    // a un hote qui l'avait ferme — ou l'inverse. Les deux sont des decisions
    // qu'on prendrait a sa place.
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  // ⚠ LE PASSE NE SE RETIRE PAS, et ce test doit vivre HORS du `if (heures > 0)` :
  // chez un hote qui a choisi « jusqu'au dernier moment », rien d'autre ne borne
  // la date, et un menage du mois dernier pouvait basculer `orphaned`.
  if (departureDate < todayInParis()) {
    return res.status(409).json({ error: 'Ce ménage est passé : prévenez votre hôte directement.' })
  }
  if (reglage.heures > 0) {
    // Le ménage commence au plus tôt le jour du départ. Sans heure precise en
    // base, on prend le DEBUT de la journee : c'est la borne la plus prudente
    // pour l'hote, et la seule qu'on puisse defendre.
    const debut = minuitParis(departureDate)
    const restantH = (debut - Date.now()) / 3600000
    if (restantH < reglage.heures) {
      return res.status(409).json({
        error: `Il reste moins de ${reglage.heures} h avant ce ménage : prévenez votre hôte directement.`,
        code: 'delai_depasse'
      })
    }
  }

  // ⚠ L'ECRITURE EST CONDITIONNEE SUR LE PORTEUR, et c'est la garde contre la
  // course : entre la lecture ci-dessus et ici, l'hote a pu reassigner.
  // `orphaned` — pas `unassigned` — pour que le menage reparaisse dans
  // `a_prendre` (qui laisse passer `orphaned` quel que soit le verrou) ET que le
  // cron ne le redistribue pas dans le dos de l'hote : ce statut appelle une
  // decision humaine, et c'en est une.
  const { data: maj, error: errMaj } = await supabase.from('menages')
    .update({ provider_id: null, status: 'orphaned',
              proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
              accepted_at: null,
              assigned_by: 'manual',
              assignment_reason: `Retire par ${profil.first_name} depuis son application.`,
              updated_at: new Date().toISOString() })
    // ⚠ LE STATUT EST REFAIT ICI AUSSI, et pas seulement en garde 3 bis : entre
    // la lecture et l'ecriture, la sync peut annuler la resa sans toucher a
    // `provider_id`. Sans cette condition, la fenetre — etroite mais reelle —
    // rouvrait exactement le defaut que la garde ferme.
    .eq('id', menage.id).eq('provider_id', profil.id)
    .in('status', ['accepted', 'offered'])
    .select('id')
  if (errMaj) {
    console.error('[menages-public] retrait echec:', errMaj.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!maj || !maj.length) {
    return res.status(409).json({ error: 'Ce ménage ne vous est plus attribué.' })
  }

  // La trace informe l'hote — meme regle qu'a la prise : elle ne peut pas etre
  // muette, mais son echec ne defait pas un retrait qui a eu lieu.
  const { error: errLog } = await supabase.from('menage_assignment_log').insert({
    // ⚠ `orphaned`, PAS `released` : la contrainte CHECK de `menage_assignment_log`
    // ne connait pas ce dernier (migrations/2026-09-03-menages-entite.sql). Comme
    // l'echec de la trace est volontairement non bloquant, un `released` aurait
    // ete refuse EN SILENCE — le menage changeait de main sans que l'hote en soit
    // informe, c'est-a-dire en cassant la seule chose que cette ligne garantit.
    // `orphaned` est dans la liste, et dit exactement ce qui arrive au menage.
    user_id: pt.user_id, menage_id: menage.id, event: 'orphaned',
    from_provider_id: profil.id, to_provider_id: null,
    actor: 'provider',
    reason: 'Retire depuis la PWA, dans le delai autorise.'
  })
  if (errLog) {
    console.error('[menages-public] trace de retrait NON ECRITE:', menage.id, errLog.message)
  }
  // PWA lot 2c-2 (docs/kb/pwa.md §11.3) : le logement n'a plus personne —
  // l'hote et les membres qui ont le domaine `menages` sur ce bien l'apprennent
  // comme un « Menage refuse » (decision de Thierry du 9 novembre 2026). Une
  // fois : le retrait n'arrive qu'une fois (l'ecriture conditionnee ci-dessus).
  // Ne leve jamais, et ATTENDUE avant la reponse (une fonction serverless peut
  // etre coupee apres).
  await require('../lib/notifications/evenements-menages').notifierMenageRefuse({
    compte: pt.user_id, propertyId: String(propertyId), jour: departureDate,
    prestataire: profil.first_name || null, db: supabase
  })
  return res.json({ success: true, status: 'orphaned' })
}

// ─── « MES DISPONIBILITÉS » (lot 3.5) ───────────────────────────────────────
//
// ⚠ DOUBLE GARDE, JAMAIS L'UNE SANS L'AUTRE :
//   1. le TOKEN identifie la personne (`profiles.pwa_token`) — sans profil, il
//      n'y a personne dont ce serait le calendrier, et un lien de consultation
//      ne doit pas pouvoir mettre quelqu'un en conge ;
//   2. le DROIT `self_availability` dit si elle gere ses disponibilites
//      elle-meme. A 'none', elle passe par son hote : c'est le cas d'une
//      prestataire qui ne veut pas de cet ecran, et c'est un reglage, pas un
//      oubli.
// Le token seul autoriserait n'importe quel porteur de lien du compte ; le droit
// seul ne designerait personne.
//
// ⚠ SUR CE DROIT, LE DEFAUT EST 'none' — l'inverse de `self_view_reviews`.
// Consulter ses propres avis ne change rien pour personne ; se retirer du
// planning engage le logement de quelqu'un d'autre. Une ligne de droits absente
// ne doit donc PAS ouvrir l'ecriture.
async function celleQuiDeclare (token, { ecriture }) {
  const { data: pt, error: errTok } = await supabase.from('public_tokens')
    .select('user_id').eq('token', token).maybeSingle()
  // ⚠ Une panne n'est pas un token invalide (meme motif que `markDone`).
  if (errTok) { console.error('[menages-public] lecture du token echec:', errTok.message); return { erreur: 503 } }
  if (!pt) return { erreur: 401 }

  // ⚠ 401, ET NON PLUS 403 : sans personne derriere, le lien est invalide, pas
  // seulement sans droit. Meme regle que partout depuis la fermeture du pont de
  // convergence — voir `profilActifDuJeton`.
  const porteur = await profilActifDuJeton(pt.user_id, token)
  if (porteur.statut) return { erreur: porteur.statut }
  const profil = porteur.profil

  const { data: droits, error: errDroits } = await supabase.from('profile_permissions')
    .select('self_availability').eq('profile_id', profil.id).maybeSingle()
  // ⚠ UNE PANNE COUPE. Sur un droit d'ECRITURE, deviner serait pire qu'echouer.
  if (errDroits) { console.error('[menages-public] lecture des droits echec:', errDroits.message); return { erreur: 503 } }

  const niveau = (droits && droits.self_availability) || 'none'
  if (ecriture && niveau !== 'write') return { erreur: 403 }
  if (!ecriture && niveau === 'none') return { erreur: 403 }
  return { userId: pt.user_id, profil, niveau }
}

// Ce qu'elle a declare, et ce que l'hote a pose pour elle.
//
// ⚠ ELLE VOIT LES DEUX SOURCES, ET LAQUELLE EST LAQUELLE (`source`). Masquer ce
// que l'hote a pose lui ferait croire a un bug le jour ou il corrige une de ses
// declarations — et c'est precisement le geste que le modele prevoit.
async function mesDisponibilites (req, res, token) {
  const qui = await celleQuiDeclare(token, { ecriture: false })
  if (qui.erreur === 401) return res.status(401).json({ error: 'Token invalide' })
  // ⚠ LE MEME CONTRAT QUE LE CHEMIN NOMINAL, `conges` COMPRIS. Depuis que la
  // reponse porte des conges, une branche qui les omet fait lever le front des
  // qu'il itere `data.conges` : la prestataire sans droit verrait un ecran casse
  // au lieu du message « gérées par votre hôte ». Une reponse partielle est
  // un piege pose pour le lot d'apres.
  if (qui.erreur === 403) {
    return res.status(200).json({ autorise: false, exceptions: [], conges: [], regles: [] })
  }
  if (qui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })

  // ⚠ FENETRE BORNEE. Sans borne, la PWA d'une prestataire de longue date
  // telechargerait des annees de conges passes sur un telephone en 3G, pour un
  // ecran qui montre les semaines a venir.
  // ⚠ EN HEURE DE PARIS, pas en UTC. Entre minuit et 2 h du matin l'ete, l'UTC est
  // encore la veille : la liste lui montrait un jour deja passe chez elle, et la
  // garde d'ecriture plus bas le laissait declarer.
  const aujourdhui = todayInParis()
  const { data: exceptions, error } = await supabase.from('provider_availability_exceptions')
    .select('id, date, available, reason, source')
    .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
    .gte('date', aujourdhui)
    .order('date', { ascending: true }).limit(200)
  if (error) {
    console.error('[menages-public] lecture disponibilites echec:', error.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }

  // Les regles recurrentes.
  // ⚠ LE LIBELLE NE SUFFIT PAS, et l'avoir cru a rendu l'ecran inutilisable.
  // Tant que la PWA n'affichait qu'une liste de phrases, « le week-end, une
  // semaine sur deux » disait tout. Depuis « Mes jours de travail » (15 sept.
  // 2026), elle PEINT un calendrier : sans `jours`, `cadence` et `ancre`, aucune
  // journee n'est reconnue comme travaillee, le mois sort entierement rouge et
  // plus aucune absence d'un jour n'est declarable — l'ecran precedent, lui,
  // envoyait toujours. Le defaut ne se voyait pas sur un profil SANS regle,
  // c'est-a-dire sur le seul qu'on regardait.
  const { data: regles, error: errR } = await supabase.from('provider_availability_rules')
    .select('id, label, rrule, source').eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
    .eq('active', true).order('created_at', { ascending: true }).limit(MAX_REGLES_ACTIVES)
  if (errR) {
    console.error('[menages-public] lecture regles echec:', errR.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }

  // ⚠ LES CONGES SONT BORNES SUR LEUR FIN, pas sur leur debut : un conge commence
  // le mois dernier et qui court encore doit apparaitre, sinon elle croit l'avoir
  // perdu et le repose par-dessus.
  const { data: conges, error: errC } = await supabase.from('conges_plages')
    .select('id, debut, fin, motif, source')
    .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
    .gte('fin', aujourdhui)
    .order('debut', { ascending: true }).limit(200)
  if (errC) {
    console.error('[menages-public] lecture conges echec:', errC.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }

  return res.status(200).json({
    autorise: true,
    modifiable: qui.niveau === 'write',
    prenom: qui.profil.first_name,
    exceptions: exceptions || [],
    conges: conges || [],
    // ⚠ ELLE REGLE SES JOURS ELLE-MEME depuis le 15 septembre 2026 (decision
    // inversee le jour meme). L'action est `reglerMesJours`, ci-dessus.
    //
    // ⚠ LECTURE SEULE N'EST PAS « SANS FORME ». On rend de quoi DESSINER la
    // regle, jamais de quoi la reecrire : la chaine RRULE ne sort pas, et aucune
    // action ne la prend en entree. Une regle illisible sort avec `jours: null`
    // — l'ecran le dit au lieu de peindre un mois entier en vert.
    regles: (regles || []).map(r => {
      const forme = lireRrule(r.rrule)
      return {
        id: r.id,
        label: r.label,
        // ⚠ QUI A POSE CETTE REGLE (17 octobre 2026, precision n° 4 de
        // Thierry). Ses ABSENCES disaient deja leur source — « Absence posee
        // par votre hote » — mais pas ses JOURS HABITUELS : son hote pouvait
        // changer les jours ou elle est candidate sans qu'aucun ecran ne le
        // lui dise. Elle ouvrait sa page, voyait d'autres cases cochees, et
        // n'avait aucun moyen de savoir si elle s'etait trompee elle-meme.
        // ⚠ `|| 'hote'` : le seul writer d'avant le 15 septembre 2026 etait
        // l'hote, et une valeur absente ne doit pas se lire « elle » — c'est
        // la meme convention que `api/disponibilites.js`.
        source: r.source || 'hote',
        jours: forme ? forme.jours : null,
        cadence: forme ? forme.cadence : null,
        ancre: forme ? forme.ancre : null
      }
    })
  })
}

// Elle regle ses JOURS HABITUELS — la recurrence (15 septembre 2026).
//
// ⚠ UN SEUL ALLER-RETOUR POUR TOUT LE REGLAGE, et c'est une correction de
// review. L'ecran enchainait « retirer tout, puis reposer » en autant d'appels
// qu'il y avait de regles : le reseau d'un telephone coupe au milieu, le retrait
// passait, la pose non, et TOUTES ses regles disparaissaient. « Aucune regle
// active » veut dire DISPONIBLE TOUS LES JOURS (etage 4 de la precedence) —
// exactement l'inverse de ce qu'elle venait de demander — pendant que l'ecran
// annoncait une panne serveur. Un seul appel retire au client la possibilite
// d'etre interrompu au milieu.
//
// ⚠ LE MEME GESTE QUE L'HOTE, LE MEME MODELE. L'ecran retire toutes les regles
// actives puis repose ce qui est coche : c'est ce qui permet a une ligne vide de
// vouloir dire « aucun jour », et non « je n'ai rien touche ». Le serveur, lui,
// ne connait que deux actions elementaires — poser, retirer — exactement comme
// `api/disponibilites.js`. Une action « remplacer » cote serveur aurait fige
// dans l'API une strategie d'ecran.
//
// ⚠ AUCUNE CHAINE RRULE N'ENTRE. Elle envoie des JOURS, une cadence et une
// ancre ; `validerRegle` construit la chaine. Accepter une RRULE du client
// laisserait ecrire une recurrence qu'aucun des deux ecrans ne sait relire,
// donc invisible et sans issue par l'interface.
async function reglerMesJours (req, res, token) {
  const qui = await celleQuiDeclare(token, { ecriture: true })
  if (qui.erreur) {
    if (qui.erreur === 503) return res.status(503).json({ error: 'Service temporairement indisponible' })
    if (qui.erreur === 403) return res.status(403).json({ error: 'Non autorisé' })
    return res.status(401).json({ error: 'Token invalide' })
  }

  // Les lots : une ligne en semaine simple, deux en quinzaine (A et B).
  const lotsBruts = Array.isArray((req.body || {}).lots) ? req.body.lots : null
  if (!lotsBruts) return res.status(400).json({ error: 'Rien à enregistrer' })
  if (lotsBruts.length > 2) return res.status(400).json({ error: 'Trop de lignes' })
  const cadence = Number((req.body || {}).toutes_les_n_semaines) || 1

  // ⚠ LA MECANIQUE VIT DANS `lib/cleaning/regles.js`, AVEC LA VALIDATION
  // (16 octobre 2026). Elle y est partie le jour ou la fiche de l'hote a eu
  // besoin du MEME geste : valider tous les lots avant d'ecrire quoi que ce
  // soit, REMPLACER EN UNE TRANSACTION — la fonction Postgres desactive par id
  // puis insere, et c'est tout ou rien : il n'y a plus ni union des deux
  // reglages, ni zero regle active — et rendre la FORME posee pour que
  // l'appelant puisse annoncer ce qui a change.
  // Les deux endpoints ne different plus que par leurs gardes et par la
  // `source` : ici `prestataire`, c'est ELLE qui pose.
  const r = await remplacerRegles(supabase, {
    userId: qui.userId, providerId: qui.profil.id, lots: lotsBruts, cadence,
    source: 'prestataire', maxActives: MAX_REGLES_ACTIVES })

  // ⚠ LA PHRASE « vos nouveaux jours sont enregistres, mais les anciens n'ont
  // pas pu etre retires » A DISPARU AVEC SON CAS (16 octobre 2026). Elle
  // existait parce que le remplacement se faisait en deux ecritures et pouvait
  // s'arreter au milieu. La fonction Postgres est une transaction : soit tout
  // est pose, soit rien n'a bouge — et un ecran qui n'a qu'un seul refus a
  // dire est un ecran qu'on comprend.
  if (r.erreur === 'rpc_absente') {
    console.error('[menages-public] migration 2026-10-16-regles-atomiques NON APPLIQUEE', r.detail)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  // ⚠ LE PLAFOND SE DIT, il ne se tait pas. Et il se dit AVEC LE GESTE QU'ELLE
  // PEUT FAIRE : elle ne peut pas nettoyer ses propres regles depuis cette
  // page — c'est son hôte qui le peut.
  if (r.erreur === 'plafond') {
    console.error('[menages-public] plafond de regles actives atteint', r.detail || '')
    return res.status(409).json({
      // ⚠ LE CODE PART AVEC LA PHRASE (16 octobre 2026) : sa page n'a pas
      // encore de moteur i18n, elle affiche donc le francais du serveur ; la
      // fiche de l'hote, elle, traduit `code` par ses propres cles.
      code: 'trop_de_regles',
      error: 'Vos jours n\'ont pas pu être enregistrés. Prévenez votre hôte.' })
  }
  if (r.erreur) {
    if (r.status === 400) return res.status(400).json({ error: r.erreur })
    console.error('[menages-public] reglage des jours echec:', r.erreur, r.detail || '')
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const avant = r.avant

  // ⚠ APRES L'ECRITURE, ET SANS POUVOIR LA DEFAIRE. La notification et la
  // reprise des propositions sont best-effort : la verite est deja en base, et
  // un echec d'alerte ne doit pas faire echouer le geste de la prestataire.
  // C'est aussi pourquoi on n'attend PAS ce travail pour repondre… sauf qu'ici
  // on l'attend : une fonction serverless qui rend sa reponse peut etre gelee
  // avant d'avoir fini son travail de fond. Mieux vaut quelques centaines de
  // millisecondes de plus qu'une alerte qui ne part qu'une fois sur deux.
  const formeAvant = (avant || []).map(r => lireRrule(r.rrule)).filter(Boolean)
  await apresChangementDeRegles({
    userId: qui.userId, providerId: qui.profil.id, prenom: qui.profil.first_name,
    avant: formeAvant, apres: r.formes
  })

  return res.status(200).json({ success: true, posees: r.poses, retirees: (avant || []).length })
}

// Elle pose ou retire un CONGE — une PLAGE (15 septembre 2026).
//
// ⚠ MEME GARDE QUE LES ABSENCES D'UN JOUR, pour la meme raison : elle ne retire
// que ce qu'elle a declare (`source = 'prestataire'`). Un conge pose par l'HOTE
// n'est pas le sien a defaire — le lui laisser effacer la remettrait candidate
// sur des jours dont il l'avait retiree, sans qu'il l'apprenne.
async function mesConges (req, res, token, { retirer }) {
  const qui = await celleQuiDeclare(token, { ecriture: true })
  if (qui.erreur === 401) return res.status(401).json({ error: 'Token invalide' })
  if (qui.erreur === 403) {
    return res.status(403).json({ error: 'Vos absences sont gérées par votre hôte' })
  }
  if (qui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })

  if (retirer) {
    const { id } = req.body || {}
    // ⚠ LA FORME SE VALIDE ICI, SINON LA PANNE MENT. Un identifiant qui n'est pas
    // un UUID fait lever PostgREST en 22P02 : la branche `error` rend alors
    // « Service temporairement indisponible » — on annonce une panne serveur pour
    // une saisie malformee, et la prestataire reessaie indefiniment. L'homologue
    // cote hote validait deja ; ce chemin ne le faisait pas.
    if (!id || !UUID_RE.test(String(id))) {
      return res.status(400).json({ error: 'Congé inconnu' })
    }
    const { data, error } = await supabase.from('conges_plages')
      .delete()
      .eq('id', String(id))
      .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
      .eq('source', 'prestataire')
      .select('id')
    if (error) {
      console.error('[menages-public] retrait conge echec:', error.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if (!data || !data.length) {
      // ⚠ « RIEN A SUPPRIMER » N'EST PAS « CE N'EST PAS A VOUS » — meme nuance
      // que sur les absences d'un jour, et pour la meme raison : sur un telephone
      // en 3G, un double tap ne doit pas accuser l'hôte.
      const { data: reste, error: errLire } = await supabase.from('conges_plages')
        .select('id').eq('id', String(id))
        .eq('user_id', qui.userId).eq('provider_id', qui.profil.id).maybeSingle()
      if (errLire) {
        console.error('[menages-public] lecture conge echec:', errLire.message)
        return res.status(503).json({ error: 'Service temporairement indisponible' })
      }
      if (!reste) return res.status(200).json({ success: true, retire: true })
      return res.status(409).json({ error: 'Ce congé a été posé par votre hôte' })
    }
    return res.status(200).json({ success: true, retire: true })
  }

  const { debut, fin, motif } = req.body || {}
  const d = cleJour(debut), f = cleJour(fin)
  if (!d || !f) return res.status(400).json({ error: 'Dates invalides' })
  if (d > f) return res.status(400).json({ error: 'La date de fin précède la date de début' })
  // ⚠ PAS DE CONGE ENTIEREMENT PASSE. Un conge qui se termine hier ne change
  // rien a ce qui a eu lieu, et reecrirait l'historique sur lequel s'appuie
  // l'attribution des remarques de proprete. Un conge EN COURS, lui, passe.
  if (f < todayInParis()) return res.status(400).json({ error: 'Ces dates sont déjà passées' })
  const jours = Math.round((Date.parse(f + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 86400000) + 1
  // ⚠ LE MEME PLAFOND QUE L'HOTE, IMPORTE ET NON RECOPIE. Deux writers de la
  // meme table avec deux limites differentes, c'est l'ecart qui finit par se
  // creuser : le 400 etait code en dur ici pendant que l'autre chemin lisait
  // `HORIZON_JOURS`.
  if (jours > HORIZON_CONGE_JOURS) return res.status(400).json({ error: 'Ce congé est trop long' })
  // ⚠ ET LA DISTANCE, PAS SEULEMENT LA DUREE — garde que le chemin hote a recue
  // en review et que celui-ci n'avait pas. Un conge de cinq jours en 2099 est
  // accepte, stocke, et hors de portee de l'ecran : une ligne qu'on ne peut ni
  // voir ni retirer.
  const limite = new Date(Date.now() + HORIZON_CONGE_JOURS * 86400000).toISOString().slice(0, 10)
  if (d > limite) return res.status(400).json({ error: 'Ce congé est trop loin dans le futur' })

  // ⚠ IDEMPOTENT, COMME LE CHEMIN D'UN JOUR — et pour la meme raison, qui est
  // physique : cette PWA tourne sur un telephone en 3G, ou un tap qui ne rend
  // pas la main se rejoue. `mesIndisponibilites` s'appuie sur la contrainte
  // `(provider_id, date)` ; `conges_plages` n'en a pas, et n'en veut pas — deux
  // conges qui se chevauchent sont legitimes (prolonger en reposant par-dessus).
  // On regarde donc s'il existe DEJA une plage identique DECLAREE PAR ELLE : deux
  // taps produiraient deux lignes jumelles, elle en verrait deux dans sa liste,
  // et croirait sa premiere suppression sans effet.
  // ⚠ JAMAIS `maybeSingle()` SUR UNE TABLE SANS CONTRAINTE D'UNICITE.
  // C'etait le defaut de la premiere version de cette garde, et il etait PIRE que
  // ce qu'elle corrigeait. Le controle est un TOCTOU : deux taps concurrents —
  // exactement le scenario 3G qu'on invoque ici — passent tous deux « pas de
  // jumelle » et inserent deux lignes. Des lors, `maybeSingle()` levait en
  // PGRST116 (« multiple rows returned ») a CHAQUE declaration ulterieure de la
  // meme plage, donc 503 « Service temporairement indisponible » — DEFINITIVEMENT.
  // Et le front ne purge sa file que sur 4xx : elle aurait reessaye sans fin,
  // sans jamais pouvoir reposer ce conge.
  // On prend donc la PREMIERE, s'il y en a. Le doublon eventuel reste inerte —
  // deux plages identiques verrouillent les memes jours — et se retire comme les
  // autres depuis sa liste.
  const { data: jumelles, error: errJ } = await supabase.from('conges_plages')
    .select('id, debut, fin, motif, source')
    .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
    .eq('debut', d).eq('fin', f).eq('source', 'prestataire')
    .order('created_at', { ascending: true }).limit(1)
  if (errJ) {
    console.error('[menages-public] lecture conge jumelle echec:', errJ.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const jumelle = (jumelles || [])[0]
  if (jumelle) return res.status(200).json({ success: true, conge: jumelle, deja: true })

  const { data, error } = await supabase.from('conges_plages')
    .insert({ user_id: qui.userId, provider_id: qui.profil.id, debut: d, fin: f,
              motif: motif ? String(motif).slice(0, 200) : null, source: 'prestataire' })
    .select('id, debut, fin, motif, source')
    .maybeSingle()
  if (error) {
    console.error('[menages-public] insert conge echec:', error.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  return res.status(200).json({ success: true, conge: data })
}

// Elle pose ou retire une EXCEPTION sur un jour precis : absente un jour
// habituellement travaille, ou DISPONIBLE un jour habituellement chome.
//
// ⚠ LES DEUX SENS, DEPUIS LE 1er OCTOBRE 2026 — LA RAISON ECRITE AU LOT 2b EST
// TOMBEE. Ce chemin ne posait que des absences, « pour qu'elle ne se rende pas
// candidate un jour que l'hote ne lui a pas confie ». Mais depuis le
// 15 septembre elle regle elle-meme ses jours HABITUELS (`reglerMesJours`) :
// elle pouvait donc se rendre disponible tous les mercredis, pas UN mercredi.
// La garde n'empechait rien, elle obligeait seulement a toucher la recurrence
// pour un seul jour. Et ce que l'hote lui CONFIE vit ailleurs : ses jours
// attitres (`weekdays`, sur la liaison) filtrent toujours, ce chemin n'y
// touche pas. Une exception prime sur la recurrence dans les deux sens, cote
// prestataire comme cote hote.
//
// ⚠ ET LE SERVEUR ECRIT CE QU'ON LUI DEMANDE, OU REFUSE. L'ancien code
// repondait 200 a `available: true` en ecrivant `false` : un succes sur
// l'inverse de la demande. Un booleen, ou rien (= absence : la PWA deja
// installee n'envoie que la date) ; toute autre valeur -> 400.
async function mesIndisponibilites (req, res, token, { retirer }) {
  const qui = await celleQuiDeclare(token, { ecriture: true })
  if (qui.erreur === 401) return res.status(401).json({ error: 'Token invalide' })
  if (qui.erreur === 403) {
    return res.status(403).json({ error: 'Vos absences sont gérées par votre hôte' })
  }
  if (qui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })

  const { date } = req.body || {}
  const jour = jourValide(date)
  if (!jour) return res.status(400).json({ error: 'Date invalide' })
  const brut = (req.body || {}).available
  if (!retirer && brut !== undefined && typeof brut !== 'boolean') {
    return res.status(400).json({ error: 'Disponibilité invalide' })
  }
  const available = brut === true
  // Un jour d'un GLISSER : detail dans la tache, pas de SMS — la plage entiere
  // sera annoncee une fois (`annoncerPlage`).
  const envoyer = (req.body || {}).plage !== true

  // ⚠ PAS DE DECLARATION DANS LE PASSE. Se retirer d'un jour deja passe ne veut
  // rien dire — le menage a eu lieu ou non — et cela reecrirait l'historique sur
  // lequel s'appuie l'attribution des remarques de proprete.
  if (jour < todayInParis()) {
    return res.status(400).json({ error: 'Cette date est déjà passée' })
  }

  if (retirer) {
    // ⚠ ELLE NE RETIRE QUE CE QU'ELLE A DECLARE (`source = 'prestataire'`). Une
    // absence posee par l'HOTE — « tu ne travailles pas ce jour-la » — n'est pas
    // la sienne a defaire : la lui laisser effacer la remettrait candidate sur un
    // jour dont il l'avait retiree, sans qu'il l'apprenne.
    const { data, error } = await supabase.from('provider_availability_exceptions')
      .delete()
      .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
      .eq('date', jour).eq('source', 'prestataire')
      .select('id, available')
    if (error) {
      console.error('[menages-public] retrait indisponibilite echec:', error.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if (!data || !data.length) {
      // ⚠ « RIEN A SUPPRIMER » N'EST PAS « CE N'EST PAS A VOUS ». Zero ligne
      // touchee couvre deux cas tres differents, et le 409 les confondait : sur
      // cette PWA en 3G, un double tap sur « Annuler » annoncait a la
      // prestataire que son hôte avait pose une absence qu'elle venait
      // elle-meme de retirer. On regarde ce qui occupe reellement ce jour.
      const { data: reste, error: errLire } = await supabase
        .from('provider_availability_exceptions')
        .select('id, source')
        .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
        .eq('date', jour).maybeSingle()
      if (errLire) {
        console.error('[menages-public] lecture exception echec:', errLire.message)
        return res.status(503).json({ error: 'Service temporairement indisponible' })
      }
      // Plus rien sur ce jour : c'est le resultat qu'elle demandait. Succes
      // idempotent, comme le chemin de declaration.
      if (!reste) return res.status(200).json({ success: true, date: jour, retiree: true })
      return res.status(409).json({ error: 'Cette absence a été posée par votre hôte' })
    }
    await annoncerException(qui, jour, data[0].available === true
      ? 'a retiré sa disponibilité exceptionnelle du' : 'a retiré son absence du', { envoyer })
    return res.status(200).json({ success: true, date: jour, retiree: true })
  }

  // ⚠ JAMAIS D'UPSERT NU ICI. La cible de conflit est `(provider_id, date)` : un
  // upsert met a jour la ligne existante QUELLE QU'ELLE SOIT et bascule sa
  // `source` a 'prestataire'. Une absence posee par l'HOTE devenait donc la
  // sienne — et comme elle ne peut retirer que ce qui porte sa source, elle
  // pouvait ensuite l'EFFACER en deux gestes, sans qu'il l'apprenne. C'est
  // exactement la garde que ce chemin existe pour tenir.
  //
  // La sequence est atomique et n'ecrase rien :
  //   1. mettre a jour SA ligne si elle existe (`source = 'prestataire'`) ;
  //   2. sinon inserer — et si la contrainte d'unicite refuse, c'est qu'une ligne
  //      de l'HOTE occupe ce jour. On le DIT plutot que de la remplacer.
  const ligne = { user_id: qui.userId, provider_id: qui.profil.id, date: jour,
                  available, source: 'prestataire' }

  // ⚠ CE QUI ETAIT LA AVANT, pour ne pas annoncer un non-changement : une double
  // tape reposant le meme sens ne doit pas renvoyer un message a l'hote. Une
  // lecture en panne ne bloque pas l'ecriture — au pire, on annonce une fois de
  // trop, jamais une fois de moins.
  const { data: avant } = await supabase.from('provider_availability_exceptions')
    .select('id, available, source')
    .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
    .eq('date', jour).maybeSingle()
  const inchange = !!(avant && avant.source === 'prestataire' && avant.available === available)
  const annonce = available ? "s'est déclarée disponible le" : "s'est déclarée absente le"

  const { data: maj, error: errMaj } = await supabase.from('provider_availability_exceptions')
    .update({ available })
    .eq('user_id', qui.userId).eq('provider_id', qui.profil.id)
    .eq('date', jour).eq('source', 'prestataire')
    .select('id, date, available, source')
  if (errMaj) {
    console.error('[menages-public] declaration indisponibilite echec:', errMaj.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  // ⚠ Un double tap sur un telephone est le cas NORMAL, pas une erreur : la
  // ligne etait deja la, on rend un succes.
  if (maj && maj.length) {
    if (!inchange) await annoncerException(qui, jour, annonce, { envoyer })
    return res.status(200).json({ success: true, exception: maj[0] })
  }

  const { data, error } = await supabase.from('provider_availability_exceptions')
    .insert(ligne).select('id, date, available, source').maybeSingle()
  if (error) {
    // 23505 = violation d'unicite : une ligne existe sur ce jour, et elle n'est
    // pas la sienne (l'update ci-dessus n'a rien touche).
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'Votre hôte a déjà noté quelque chose sur cette date. Prévenez-le directement.' })
    }
    console.error('[menages-public] declaration indisponibilite echec:', error.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  await annoncerException(qui, jour, annonce, { envoyer })
  return res.status(200).json({ success: true, exception: data })
}

// ⚠ LA FIN D'UN GLISSER : UN SEUL SMS QUI RESUME LA PLAGE (decision de Thierry,
// 2 octobre 2026). Les jours ont ete ecrits un par un dans la tache de l'hote,
// marques « (glisser) », sans envoi.
// ⚠ LE CORPS DE LA REQUETE EST IGNORE (constat de securite de la review) : le
// resume est construit par le serveur depuis ce qu'il a lui-meme ecrit, et la
// fenetre se consomme (`alertPlageModifiee`). Un appel forge ne peut ni dicter
// le contenu du SMS, ni en envoyer deux pour un meme glisser.
// ⚠ MEME DOUBLE GARDE que l'ecriture (jeton + `self_availability: 'write'`).
async function annoncerMaPlage (req, res, token) {
  const qui = await celleQuiDeclare(token, { ecriture: true })
  if (qui.erreur === 401) return res.status(401).json({ error: 'Token invalide' })
  if (qui.erreur === 403) return res.status(403).json({ error: 'Vos absences sont gérées par votre hôte' })
  if (qui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
  let envoye = false
  try {
    const bien = await unBienDElle(qui.userId, qui.profil.id)
    envoye = await alertPlageModifiee({ userId: qui.userId, providerId: qui.profil.id,
                                        propertyId: bien, prenom: qui.profil.first_name })
  } catch (e) {
    console.error('[menages-public] annonce plage echec:', e.message)
  }
  return res.status(200).json({ success: true, envoye: !!envoye })
}

// ⚠ L'HOTE APPREND CHAQUE EXCEPTION QU'ELLE POSE OU RETIRE (decision de Thierry,
// 2 octobre 2026) : un message a CHAQUE changement, dans les DEUX sens. Meme
// canal que ses jours habituels (`alertReglesModifiees`) : la tache du jour
// cumule et RESTE, l'envoi configure peut se rater.
// ⚠ BEST-EFFORT : l'exception est deja enregistree ; une panne d'alerte ne doit
// pas faire croire a la prestataire que son geste a echoue.
// ⚠ ATTENDUE AVANT LA REPONSE, et c'est un cout assume : une fonction
// serverless peut etre coupee apres la reponse, et l'annonce perdue en
// silence. Le glisser enchaine les jours : chacun attend son envoi.
async function annoncerException (qui, jour, verbe, { envoyer = true } = {}) {
  try {
    // Le bien sert au ROUTAGE de l'envoi (configuration d'alerte par bien),
    // pas au sens. Meme fonction que pour ses jours habituels, pas une copie.
    const bien = await unBienDElle(qui.userId, qui.profil.id)
    const quand = new Date(jour + 'T12:00:00Z').toLocaleDateString('fr-FR',
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    const prenom = qui.profil.first_name || 'La prestataire'
    await alertReglesModifiees({
      userId: qui.userId, providerId: qui.profil.id, propertyId: bien, prenom,
      // « (glisser) » : la marque que `alertPlageModifiee` relit pour resumer
      // la plage. Le serveur ne se fie qu'a ce qu'il a lui-meme ecrit.
      texte: `${prenom} ${verbe} ${quand}, depuis son application${envoyer ? '' : ' (glisser)'}.`,
      rassurer: false, envoyer
    })
  } catch (e) {
    console.error('[menages-public] annonce exception echec:', e.message)
  }
}

// Une date de calendrier, et rien d'autre. ⚠ Pas de `new Date()` sur une chaine
// libre : « 2026-13-45 » y devient une date valide dans certains moteurs, et le
// jour ecrit ne serait pas celui qu'elle a touche.
function jourValide (date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''))
  if (!m) return null
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12))
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString().slice(0, 10) === `${m[1]}-${m[2]}-${m[3]}` ? `${m[1]}-${m[2]}-${m[3]}` : null
}

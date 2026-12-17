// lib/require-permission.js
// DOC : docs/kb/profils-et-droits.md (modif = MEME COMMIT)
//
// Verification des droits en TETE d'endpoint serverless. Point d'entree UNIQUE :
// aucune verification ad hoc dispersee dans les endpoints.
//
// POURQUOI. Les endpoints ecrivent en service key, qui CONTOURNE la RLS. Les
// politiques posees a l'etape 2 ne protegent que les acces directs a Supabase
// depuis le navigateur. Un endpoint qui agit au nom d'un utilisateur doit donc
// verifier lui-meme — c'est sa seule defense.
//
// LE COMPTE CIBLE EST DETERMINE PAR LA RESSOURCE, pas par l'appelant : quand un
// bien est designe, on lit son proprietaire dans `properties` et on verifie que
// l'appelant a le droit demande SUR CE COMPTE. Un identifiant de bien fourni par
// le client est ainsi toujours revalide serveur — c'est ce qui empeche de
// designer le bien d'un autre compte.

const { createClient } = require('@supabase/supabase-js')
const { peutLire, peutEcrire, DOMAINES } = require('./permissions')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Un identifiant provider ne contient ni virgule ni parenthese : tout le reste
// est refuse AVANT d'atteindre la requete.
const REF_SURE_RE = /^[A-Za-z0-9_-]{1,64}$/

// Resout le bien designe par le client, quelle que soit la forme de son
// identifiant (UUID properties.id ou provider_property_id TEXT).
//
// ⚠ DEUX PIEGES, tous deux rencontres :
//
//  1. `id` est de type uuid. Interroger `id.eq.209413` fait echouer TOUTE la
//     requete avec « invalid input syntax for type uuid » — pas un resultat
//     vide, une ERREUR. La branche `id` n'est donc interrogee que si la valeur
//     EST un UUID. Sans cela, tout endpoint recevant un propId Beds24 repondait
//     404 « Bien introuvable » (regression reelle : les SMS ne partaient plus).
//  2. La valeur client est interpolee dans un filtre `.or(...)`. Une virgule ou
//     une parenthese y injecterait des filtres PostgREST supplementaires : le
//     format est donc valide en amont.
//
//  3. UNE PANNE N'EST PAS UNE ABSENCE. L'erreur Supabase etait avalee : un
//     timeout PostgREST rendait `null`, donc « bien introuvable », donc 404 —
//     et cote profils, « aucun droit », donc 403. Un incident de trente secondes
//     faisait croire a tous les hotes qu'ils avaient perdu leurs biens. Les
//     lectures renvoient desormais le marqueur { erreur: true }, que la garde
//     traduit en 503.
async function resoudreBien(ref) {
  if (ref == null || ref === '') return null
  const valeur = String(ref)

  // ⚠ `migration_target_property_id` FAIT PARTIE DES IDENTIFIANTS D'UN BIEN.
  // Pendant une migration, le bien porte ses canaux sur sa propriete CIBLE : tout
  // ce qui remonte du provider — webhook, evenement, activation de canal — le
  // designe par CET identifiant. Sans lui ici, la garde ne trouvait aucun bien et
  // refusait l'acces a son proprietaire legitime, pendant toute la bascule.
  //
  // Ce n'est pas un elargissement de droits : la colonne porte un index UNIQUE
  // (migrations/2026-09-09-migration-cible.sql), donc un identifiant designe au
  // plus un bien, et l'ambiguite reste refusee explicitement plus bas.
  if (UUID_RE.test(valeur)) {
    const { data, error } = await supabase
      .from('properties')
      .select('id, user_id, name, provider, provider_property_id, migration_target_property_id')
      .or(`id.eq.${valeur},provider_property_id.eq.${valeur},migration_target_property_id.eq.${valeur}`)
      .maybeSingle()
    if (error) { console.error('[require-permission] lecture bien', error.message); return { erreur: true } }
    return data || null
  }

  if (!REF_SURE_RE.test(valeur)) {
    console.warn('[require-permission] identifiant de bien au format refuse')
    return null
  }
  // ⚠ AMBIGUITE, PAS PANNE. `provider_property_id` n'est PAS unique entre comptes
  // (deux hotes Beds24 peuvent porter le meme propId ; le depot a deja un test
  // dedie a ce cas). `.maybeSingle()` echouait alors en PGRST116, que le marqueur
  // d'erreur transformait en 503 permanent — le kill switch et la simulation
  // devenaient inutilisables pour ces biens. On lit toutes les lignes et on refuse
  // EXPLICITEMENT l'ambiguite, comme le fait deja resoudreBooking.
  const { data, error } = await supabase
    .from('properties')
    .select('id, user_id, name, provider, provider_property_id, migration_target_property_id')
    .or(`provider_property_id.eq.${valeur},migration_target_property_id.eq.${valeur}`)
  if (error) { console.error('[require-permission] lecture bien', error.message); return { erreur: true } }
  if (!data || !data.length) return null
  if (data.length > 1) {
    console.error(`[require-permission] provider_property_id ${valeur} present sur ${data.length} comptes : refus`)
    return { ambigu: true }
  }
  return data[0]
}

// Resout la RESERVATION designee par le client -> compte proprietaire et bien.
// Meme principe que resoudreBien : c'est la ressource qui designe le compte, pas
// l'appelant. Sans cela, un bookingId suffirait a agir sur la reservation d'un
// autre compte (cas reel : api/channel-message.js envoyait un message au
// voyageur de n'importe quelle reservation).
async function resoudreBooking(bookingId) {
  if (bookingId == null || bookingId === '') return null
  // ⚠ La cle d'unicite est (user_id, booking_id), PAS booking_id seul : deux
  // comptes peuvent porter le meme identifiant de reservation. maybeSingle()
  // echouerait alors, transformant une ambiguite en 404 silencieux. On lit donc
  // toutes les lignes et on REFUSE explicitement en cas d'ambiguite — echouer
  // fermé, mais en le disant.
  const { data, error } = await supabase
    .from('bookings_snapshot')
    .select('user_id, booking_id, property_id, snapshot')
    .eq('booking_id', String(bookingId))
  if (error) { console.error('[require-permission] lecture reservation', error.message); return { erreur: true } }
  if (!data || !data.length) return null
  if (data.length > 1) {
    console.error(`[require-permission] booking_id ${bookingId} present sur ${data.length} comptes : refus`)
    return { ambigu: true }
  }
  return data[0]
}

// Charge le profil de l'appelant SUR LE COMPTE CIBLE (null s'il n'en a pas).
async function chargerProfil(userId, accountUserId) {
  const { data: profil, error: errProfil } = await supabase
    .from('profiles')
    .select('*')
    .eq('account_user_id', accountUserId)
    .eq('member_user_id', userId)
    .maybeSingle()
  // ⚠ Une panne ne doit pas se lire comme « ce membre n'a aucun droit ».
  if (errProfil) { console.error('[require-permission] lecture profil', errProfil.message); return { erreur: true } }
  if (!profil) return { profil: null, permissions: null }
  const { data: permissions, error: errPerms } = await supabase
    .from('profile_permissions')
    .select('*')
    .eq('profile_id', profil.id)
    .maybeSingle()
  if (errPerms) { console.error('[require-permission] lecture droits', errPerms.message); return { erreur: true } }
  return { profil, permissions }
}

// ─── Le compte cible demande par le client (en-tete X-Compte) ────────────────
//
// ⚠ CET EN-TETE VIENT DU CLIENT. Il ne DESIGNE rien par lui-meme : il DEMANDE.
// Le compte n'est retenu que si l'appelant en est titulaire, ou membre ACTIF
// dont l'invitation est acceptee. Sans cette revalidation, poser un en-tete
// suffirait a travailler sur le compte de n'importe qui.
//
// Renvoie l'identifiant du compte a utiliser, ou { refus: true } — jamais une
// valeur par defaut permissive.
// `lectureAdmin` : n'ouvre la lecture admin du fondateur que sur demande des DEUX
// gardes de ce module (`requirePermission`, `contexteDEcran`). Defaut `false` :
// un autre appelant (api/grok.js, qui n'en tire qu'une ATTRIBUTION de cout)
// garde le comportement d'avant — sinon un appel IA du fondateur en lecture
// admin aurait ete impute au compte de l'hote (constat 3 de la review).
// `email` : l'e-mail de session deja lu, qui evite un appel Auth.
async function compteDemande (req, appelant, { lectureAdmin = false, email = null } = {}) {
  const brut = req.headers?.['x-compte']
  if (!brut) return { compte: appelant }
  const vise = String(brut).trim()
  if (!UUID_RE.test(vise)) {
    console.warn('[require-permission] X-Compte au format refuse')
    return { refus: true }
  }
  // Son propre compte : rien a verifier.
  if (vise === String(appelant)) return { compte: vise }

  const { data, error } = await supabase
    .from('profiles')
    .select('active, accepted_at')
    .eq('account_user_id', vise)
    .eq('member_user_id', appelant)
    .maybeSingle()
  if (error) {
    console.error('[require-permission] verification X-Compte', error.message)
    return { erreur: true }
  }
  // ⚠ Profil desactive ou invitation non acceptee : AUCUN acces. C'est ce qui
  // rend la desactivation immediate, y compris pour un onglet deja ouvert qui
  // aurait garde le compte en memoire.
  // ⚠ LA SEULE EXCEPTION : LE FONDATEUR EN LECTURE ADMIN (super admin V1,
  // docs/specs/spec-super-admin.md §3), et SEULEMENT SANS PROFIL : il n'est
  // membre d'aucun compte d'hote, et il peut les REGARDER tous. Ce n'est PAS un
  // droit d'ecriture : le compte est retenu ici, et `profilLectureAdmin` ne
  // donne que la LECTURE, sur les seules methodes qui ne modifient rien.
  // ⚠ UN PROFIL REEL desactive ou en attente reste un REFUS, meme pour lui :
  // c'est ce profil qui ferait foi plus bas, et il n'ouvre rien (constat 4 de
  // la review — la premiere version le laissait passer ici).
  if (!data && lectureAdmin) {
    const f = await estFondateur(appelant, email)
    if (f.erreur) return { erreur: true }
    if (f.fondateur) return { compte: vise, lectureAdmin: true, email: f.email }
  }
  if (!data || data.active !== true || !data.accepted_at) {
    console.log('[require-permission] refus X-Compte : pas membre actif de ce compte')
    return { refus: true }
  }
  return { compte: vise }
}

// ─── La LECTURE ADMIN : le fondateur regarde le compte d'un hote ─────────────
//
// Spec : docs/specs/spec-super-admin.md §3. Doc : docs/kb/super-admin.md.
//
// ⚠ LE FONDATEUR Y EST UN MEMBRE EN LECTURE SUR TOUT, ET RIEN DE PLUS. C'est le
// modele deja audite des membres en lecture (preset « proprietaire », chantier
// profils et droits) : `peutEcrire` rend faux sur un niveau `read`, et le
// domaine `titulaire` refuse quiconque n'est pas le titulaire.
//
// ⚠ ET EN PLUS, LA METHODE : SEULS GET ET HEAD PASSENT (`METHODES_LECTURE`).
// Constat 1 de la review : des endpoints ECRIVENT derriere une garde `read`
// (POST `relever_canaux` de api/channel-property.js : appels au partenaire,
// upsert de `canaux_du_bien` ; PUT des preferences de l'ecran Evenements). Un
// membre en lecture les atteint aussi — c'est un choix de ces endpoints, pas de
// ce mode —, mais le fondateur regarde le compte d'un AUTRE, sans que l'hote
// l'ait invite : rien ne doit y bouger. La regle est posee ICI, une fois, et pas
// dans chaque endpoint.
const METHODES_LECTURE = new Set(['GET', 'HEAD'])
//
// ⚠ TROIS CONDITIONS, TOUTES NECESSAIRES (`demandeLectureAdmin` puis
// `estFondateur`) :
//   1. l'en-tete `X-Compte` vise CE compte, et pas celui de l'appelant ;
//   2. l'appelant n'a pas de profil reel dessus (l'appelant le verifie) ;
//   3. son e-mail Auth est `FOUNDER_EMAIL`.
// Sans l'en-tete, le fondateur n'obtient RIEN de plus qu'avant : un bien d'un
// autre compte designe sans `X-Compte` reste refuse. Et l'en-tete ne vaut que
// pour le compte qu'il nomme — un bien de B lu pendant qu'on regarde A reste
// refuse, parce que c'est LE BIEN qui designe le compte (B), et que l'en-tete
// dit A.
const PERMISSIONS_LECTURE_ADMIN = Object.freeze({
  property_scope: 'all', property_ids: [], property_refs: [],
  reservations: 'read', menages: 'read', prestataires: 'read', messages: 'read',
  avis: 'read', reglages: 'read', facturation: 'read', equipe: 'read',
  self_availability: 'none', self_view_reviews: false
})

/**
 * L'appelant est-il le fondateur ? `FOUNDER_EMAIL` est relu A CHAQUE APPEL (meme
 * raison que api/diagnostic.js : une valeur figee au demarrage a froid se
 * trompe toute la vie de l'instance). `emailConnu` : l'e-mail deja lu par la
 * garde, qui evite un appel Auth.
 *
 * ⚠ UNE PANNE N'EST PAS UN « NON » QU'ON IGNORE, NI UN « OUI » : elle rend
 * `{ erreur: true }`, que les gardes traduisent en 503.
 */
async function estFondateur (userId, emailConnu = null) {
  const attendu = String(process.env.FOUNDER_EMAIL || '').trim().toLowerCase()
  if (!attendu || !userId) return { fondateur: false }
  let email = emailConnu
  if (!email) {
    try {
      const { data, error } = await supabase.auth.admin.getUserById(String(userId))
      if (error) {
        console.error('[require-permission] lecture de l\'appelant (Auth)', error.message)
        return { erreur: true }
      }
      email = data?.user?.email || null
    } catch (e) {
      console.error('[require-permission] lecture de l\'appelant (Auth)', e && e.message)
      return { erreur: true }
    }
  }
  return { fondateur: String(email || '').trim().toLowerCase() === attendu, email }
}

// Condition 1 : l'en-tete nomme CE compte, qui n'est pas celui de l'appelant.
function demandeLectureAdmin (req, userId, accountUserId) {
  const brut = req?.headers?.['x-compte']
  if (!brut || accountUserId == null) return false
  const vise = String(brut).trim().toLowerCase()
  if (!UUID_RE.test(vise)) return false
  return vise === String(accountUserId).toLowerCase() && vise !== String(userId).toLowerCase()
}

/**
 * Le profil SYNTHETIQUE du fondateur en lecture admin sur `accountUserId`, ou
 * `{ aucun: true }`, ou `{ erreur: true }`. A n'appeler que quand l'appelant
 * n'a PAS de profil reel sur ce compte.
 *
 * ⚠ IL PASSE LES MEMES PORTES QU'UN PROFIL REEL dans lib/permissions.js
 * (`active`, `accepted_at`, `member_user_id`, `account_user_id`) : il n'y a pas
 * de chemin particulier dans le calcul des droits, seulement une ligne qui
 * n'existe pas en base.
 */
async function profilLectureAdmin (req, userId, accountUserId, emailConnu = null) {
  if (!demandeLectureAdmin(req, userId, accountUserId)) return { aucun: true }
  const f = await estFondateur(userId, emailConnu)
  if (f.erreur) return { erreur: true }
  if (!f.fondateur) return { aucun: true }
  // ⚠ LA METHODE, APRES L'IDENTITE : seul le fondateur apprend « lecture
  // seule » ; tout autre appelant garde son refus ordinaire.
  // ⚠ UNE METHODE ABSENTE N'EST PAS UN GET : echouer ferme (constat 6 de la
  // review 2). Node la fournit toujours sur Vercel ; un appelant qui
  // construirait sa requete a la main n'herite pas d'une lecture par defaut.
  const methode = String(req?.method || '').toUpperCase()
  if (!METHODES_LECTURE.has(methode)) {
    console.log(`[require-permission] lecture admin : ${methode} refuse sur le compte ${String(accountUserId).slice(0, 8)}`)
    return { ecriture: true }
  }
  console.log(`[require-permission] lecture admin du compte ${String(accountUserId).slice(0, 8)}`)
  return {
    profil: {
      id: null, account_user_id: accountUserId, member_user_id: userId,
      first_name: 'Admin', last_name: null, email: emailConnu || null,
      access_mode: 'compte', is_owner: false, active: true,
      accepted_at: new Date().toISOString(), lecture_admin: true
    },
    permissions: { ...PERMISSIONS_LECTURE_ADMIN }
  }
}

/**
 * Verifie la session SEULE et renvoie l'identifiant de l'appelant (null si la
 * garde a deja repondu 401).
 *
 * A utiliser quand un endpoint doit lire quelque chose AVANT de savoir quels
 * droits demander (api/beds24.js resout la reservation pour en deduire le bien).
 * Sans elle, ces lectures se faisaient en service key AVANT toute
 * authentification : une requete sans jeton valide declenchait une requete SQL et
 * pouvait meme obtenir une reponse (409 « reservation ambigue »), donc un oracle
 * d'existence. Le `userId` obtenu se repasse a requirePermission, qui evite alors
 * un second aller-retour Auth.
 */
// ─── L'en-tete de cache d'une reponse qui porte une donnee de compte ─────────
//
// ⚠ POSE ICI, ET PAS DANS LES 49 ENDPOINTS, PARCE QU'UN POINT UNIQUE NE PEUT
// PAS ETRE OUBLIE. Mesure du 22 octobre 2026 contre la production : sur les
// 49 endpoints qui appellent `requirePermission` ou `verifierSession`, UN SEUL
// posait un en-tete de cache (`api/logement.js`). Les 48 autres retombaient
// sur le defaut de Vercel — `public, max-age=0, must-revalidate`.
//
// ⚠ CE N'EST PAS UNE FUITE AUJOURD'HUI, ET C'EST POUR CA QU'IL FAUT LE FERMER
// MAINTENANT. `max-age=0, must-revalidate` ne garde rien, donc rien ne fuit.
// Mais la DIRECTIVE dit `public` : elle autorise un cache partage a stocker la
// reponse, et il ne manque qu'un `s-maxage` — ajoute un jour pour accelerer un
// ecran — pour qu'un CDN serve a un hote les chiffres d'un autre. L'interdit de
// la spec performance (« aucune donnee d'hote dans un cache partage,
// Cache-Control private uniquement ») se ferme donc AVANT qu'on ajoute le
// moindre cache, pas apres.
//
// `vary` : la reponse depend du jeton ET du compte choisi par le selecteur. Sans
// lui, un cache qui garderait quand meme la reponse (extension, proxy
// d'entreprise) la servirait au compte suivant.
function posterEnTetesPrives (res) {
  // Un endpoint peut avoir deja repondu (double appel de garde) : on ne pose
  // pas d'en-tete sur une reponse envoyee, ce serait une exception.
  if (!res || typeof res.setHeader !== 'function' || res.headersSent) return
  try {
    res.setHeader('cache-control', 'private, no-store')
    res.setHeader('vary', 'authorization, x-compte')
  } catch { /* un en-tete ne casse pas une reponse */ }
}

async function verifierSession(req, res) {
  const s = await lireSession(req, res)
  return s ? s.id : null
}

// La meme verification, qui rend AUSSI l'e-mail : `contexteDEcran` en a besoin
// pour la lecture admin sans refaire un appel Auth (constat 5 de la review :
// sans lui, chaque X-Compte refuse coutait un `getUserById`, et une panne de
// l'API Auth admin transformait le 403 d'un membre revoque en 503).
//
// ⚠ ET ELLE LA MEMORISE SUR LA REQUETE (constat 5 de la review 2). Un endpoint
// qui appelle `verifierSession` puis `requirePermission({ userId })` — menages,
// disponibilites, channel-property — ne transmet que l'identifiant : sans cette
// memoire, l'e-mail redevenait inconnu, et chaque X-Compte sans profil coutait
// un `getUserById`. Une WeakMap, pas une propriete : rien ne s'ajoute a l'objet
// de la requete, et rien ne survit a elle.
const SESSIONS_LUES = new WeakMap()
async function lireSession(req, res) {
  posterEnTetesPrives(res)
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) { res.status(401).json({ error: 'Non autorisé' }); return null }
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data?.user) { res.status(401).json({ error: 'Session invalide' }); return null }
  const session = { id: data.user.id, email: data.user.email || null }
  if (req && typeof req === 'object') SESSIONS_LUES.set(req, session)
  return session
}

/**
 * A appeler en TETE d'endpoint. Repond lui-meme 401/403 et renvoie ok:false ;
 * l'appelant n'a qu'a s'arreter.
 *
 * @param {string}  domaine     un de DOMAINES, ou 'titulaire' (titulaire seul)
 * @param {string}  niveau      'read' | 'write'
 * @param {*}       bien        identifiant fourni par le client (UUID ou TEXT), optionnel
 * @param {boolean} bienRequis  si true, un bien introuvable donne 404
 *
 * @returns {{ok:false}} | {{ok:true, userId, accountUserId, bien, contexte}}
 */
async function requirePermission(req, res, { domaine, niveau = 'read', bien = null, bienRequis = false, bienResolu: bienDejaResolu = null, booking = null, bookingRequis = false, bookingResolu: bookingDejaResolu = null, userId: userIdVerifie = null,
  compteDelegue = false } = {}) {
  // ─── 1. Session ───
  // `userIdVerifie` : session deja validee par verifierSession (ou par un appel
  // precedent dans la meme requete). Il n'est JAMAIS fourni par le client — c'est
  // un parametre interne d'endpoint. Le passer evite de refaire un appel Auth par
  // verification, ce qui rendait une liste de biens couteuse au point d'etre un
  // deni de service.
  posterEnTetesPrives(res)
  let userId = userIdVerifie
  // `email` n'est renseigne que lorsque la session est verifiee ICI. Un appelant
  // qui a deja valide la session ailleurs (et passe `userId`) ne le recoit pas :
  // api/stripe.js en a besoin et ne passe donc pas `userId`.
  let email = null
  // La session deja lue par `verifierSession` sur CETTE requete, pour CET
  // identifiant : son e-mail evite un appel Auth (voir `lireSession`).
  if (userId && req && typeof req === 'object') {
    const lue = SESSIONS_LUES.get(req)
    if (lue && String(lue.id) === String(userId)) email = lue.email
  }
  if (!userId) {
    const token = req.headers.authorization?.replace('Bearer ', '')
    if (!token) { res.status(401).json({ error: 'Non autorisé' }); return { ok: false } }
    const { data: userData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !userData?.user) { res.status(401).json({ error: 'Session invalide' }); return { ok: false } }
    userId = userData.user.id
    email = userData.user.email || null
  }

  // ─── 2a. La reservation designee par le client, revalidee serveur ───
  // Elle DESIGNE le bien : un bookingId ne peut donc pas servir a agir sur la
  // reservation d'un autre compte.
  // `bookingDejaResolu` : ligne bookings_snapshot deja lue par l'endpoint (voir
  // api/beds24.js, qui doit la connaitre pour choisir sa garde). Parametre
  // interne, jamais fourni par le client — sans lui, le meme SELECT partait deux
  // fois par envoi de message.
  // ⚠ Meme confrontation que pour le bien (voir plus bas) : la ligne fournie doit
  // porter le booking_id demande. Sans elle, un appelant qui passerait `booking: X`
  // avec la ligne de Y ferait deriver accountUserId, le bien ET le perimetre de Y.
  let bookingResolu = null
  if (booking != null && booking !== '') {
    const cacheBookingOk = bookingDejaResolu && !bookingDejaResolu.erreur &&
      !bookingDejaResolu.ambigu &&
      String(bookingDejaResolu.booking_id) === String(booking)
    bookingResolu = cacheBookingOk ? bookingDejaResolu : await resoudreBooking(booking)
    if (bookingResolu && bookingResolu.erreur) {
      res.status(503).json({ error: 'Service temporairement indisponible' })
      return { ok: false }
    }
    if (!bookingResolu) {
      res.status(404).json({ error: 'Réservation introuvable' })
      return { ok: false }
    }
    if (bookingResolu.ambigu) {
      res.status(409).json({ error: 'Réservation ambiguë' })
      return { ok: false }
    }
    // ⚠ La RESERVATION FAIT FOI : le `bien` eventuellement fourni par le client
    // est IGNORE. Sans cela, un membre au perimetre limite au bien A pouvait
    // ecrire au voyageur d'une reservation du bien B en passant `bien = A` — la
    // garde validait A, et l'action portait sur B.
    bien = bookingResolu.property_id
    if (bien == null || bien === '') {
      // Une reservation sans bien ne permet aucune verification de perimetre :
      // un membre restreint passerait. On refuse.
      console.error(`[require-permission] reservation ${booking} sans property_id : refus`)
      res.status(409).json({ error: 'Réservation sans bien rattaché' })
      return { ok: false }
    }
  } else if (bookingRequis) {
    res.status(400).json({ error: 'Identifiant de réservation requis' })
    return { ok: false }
  }

  // ─── 2b. Le bien designe par le client, revalide serveur ───
  // `bienDejaResolu` : ligne properties deja lue par l'endpoint. Parametre
  // INTERNE — jamais renseigne depuis le client — qui evite de relire la meme
  // ligne quand l'appelant a du la resoudre pour choisir sa garde.
  //
  // ⚠ La ligne fournie doit CORRESPONDRE a `bien`. Sans cette confrontation, le
  // cache court-circuiterait la resolution : `accountUserId` et le perimetre
  // derivent ensuite du seul `bienResolu`, donc un appelant qui passerait la
  // reference A et la ligne du bien B ferait verifier les droits sur B. Le
  // parametre est interne, mais une garde ne doit pas dependre de la discipline
  // de ses appelants.
  // ⚠ Comparaison insensible a la casse : Postgres rend les UUID en minuscules,
  // UUID_RE accepte les majuscules. Une reference client en majuscules faisait
  // rejeter un cache pourtant valide — donc un second SELECT, et un point de
  // panne de plus, sans que le resultat change.
  const memeRef = (a, b) => String(a).toLowerCase() === String(b).toLowerCase()
  const cacheUtilisable = (ligne, ref) => ligne && !ligne.erreur && !ligne.ambigu &&
    (memeRef(ligne.id, ref) || memeRef(ligne.provider_property_id, ref))
  let bienResolu = null
  if (bien != null && bien !== '') {
    bienResolu = cacheUtilisable(bienDejaResolu, bien) ? bienDejaResolu : await resoudreBien(bien)
    if (bienResolu && bienResolu.erreur) {
      res.status(503).json({ error: 'Service temporairement indisponible' })
      return { ok: false }
    }
    if (bienResolu && bienResolu.ambigu) {
      res.status(409).json({ error: 'Référence de bien ambiguë' })
      return { ok: false }
    }
    if (!bienResolu && !bookingResolu) {
      // Bien inconnu : 404 plutot que 403, pour ne pas distinguer « n'existe pas »
      // de « ne vous appartient pas » — mais AUCUNE donnee n'est renvoyee.
      res.status(404).json({ error: 'Bien introuvable' })
      return { ok: false }
    }
    // Bien issu d'une RESERVATION mais absent de `properties` (bien supprime,
    // snapshot non materialise) : on ne bloque pas un envoi qui fonctionnait, la
    // reference TEXTE de la reservation suffit a verifier le perimetre.
  } else if (bienRequis) {
    res.status(400).json({ error: 'Identifiant de bien requis' })
    return { ok: false }
  }

  // ─── 3. Le compte cible vient de la RESSOURCE, jamais de l'appelant ───
  // La reservation prime : si le bien resolu n'est pas celui de la reservation,
  // c'est une tentative de faire passer une ressource pour une autre.
  if (bookingResolu && bienResolu && String(bookingResolu.user_id) !== String(bienResolu.user_id)) {
    console.log('[require-permission] refus : booking et bien de comptes differents')
    res.status(403).json({ error: 'Droits insuffisants' })
    return { ok: false }
  }
  // ⚠ `compteDelegue` : L'EN-TETE X-Compte N'EST HONORE QUE SUR DEMANDE EXPLICITE
  // DE L'ENDPOINT. Defaut `false`, donc comportement inchange partout.
  //
  // Le faire globalement etait une FAILLE : tous les endpoints sans `bien`
  // auraient bascule d'un coup sur le compte du titulaire, y compris ceux que
  // personne n'a audites pour la delegation. Cas reel le plus grave —
  // api/serrures.js `saveConfig` fait `upsert({ user_id: accountUserId,
  // seam_api_key })` : un membre `reglages:write` aurait ECRASE LA CLE SEAM DU
  // TITULAIRE. Idem agent-config, extract-kb, alert-test, et la creation de bien
  // de channel-property.
  //
  // Un endpoint ne devient delegable qu'apres avoir ete relu pour ca — et, s'il
  // renvoie une collection, apres avoir applique le filtre de perimetre.
  //
  // ⚠ L'ORDRE COMPTE. Une ressource designee (reservation, bien) prime toujours
  // sur l'en-tete : c'est la regle « le compte cible vient de la ressource ».
  let accountUserId = bookingResolu ? bookingResolu.user_id
                    : bienResolu    ? bienResolu.user_id
                    : userId
  // L'e-mail du fondateur quand `compteDemande` l'a deja lu (lecture admin) :
  // il evite un second appel Auth a l'etape 5.
  let emailLu = email
  if (!bookingResolu && !bienResolu && compteDelegue) {
    const demande = await compteDemande(req, userId, { lectureAdmin: true, email })
    if (demande.erreur) {
      res.status(503).json({ error: 'Service temporairement indisponible' })
      return { ok: false }
    }
    if (demande.refus) {
      res.status(403).json({ error: 'Droits insuffisants sur ce compte' })
      return { ok: false }
    }
    accountUserId = demande.compte
    if (!emailLu && demande.email) emailLu = demande.email
  }

  // ─── 4. Titulaire seul (api_keys, app_logs) ───
  //
  // ⚠ PORTEE REELLE : ce mode verifie que l'appelant est titulaire du compte
  // PROPRIETAIRE DE LA RESSOURCE. Sans ressource designee, le compte cible est
  // celui de l'appelant lui-meme — il en est donc titulaire par definition, et
  // la garde ne filtre RIEN. Elle n'a de sens qu'avec un `bien`, ou sur un
  // endpoint dont les donnees appartiennent deja au compte de l'appelant.
  // Ne pas l'utiliser pour proteger une ressource GLOBALE : la protection doit
  // alors consister a ne pas renvoyer les donnees d'autrui.
  if (domaine === 'titulaire') {
    if (userId !== accountUserId) {
      res.status(403).json({ error: 'Réservé au titulaire du compte' })
      return { ok: false }
    }
    return { ok: true, userId, email, accountUserId, bien: bienResolu, booking: bookingResolu, contexte: null }
  }

  if (!DOMAINES.includes(domaine)) {
    console.error('[require-permission] domaine inconnu :', domaine)
    res.status(500).json({ error: 'Configuration de droits invalide' })
    return { ok: false }
  }

  // ─── 5. Droits ───
  const charge = await chargerProfil(userId, accountUserId)
  if (charge.erreur) {
    res.status(503).json({ error: 'Service temporairement indisponible' })
    return { ok: false }
  }
  let { profil, permissions } = charge
  // La lecture admin (voir `profilLectureAdmin`) : seulement sans profil reel,
  // seulement sur le compte d'un autre.
  if (!profil && String(userId) !== String(accountUserId)) {
    const admin = await profilLectureAdmin(req, userId, accountUserId, emailLu)
    if (admin.erreur) {
      res.status(503).json({ error: 'Service temporairement indisponible' })
      return { ok: false }
    }
    if (admin.ecriture) {
      res.status(403).json({ error: 'Lecture seule' })
      return { ok: false }
    }
    if (admin.profil) { profil = admin.profil; permissions = admin.permissions }
  }
  const contexte = { userId, accountUserId, profil, permissions }
  // La reference du perimetre vient de la reservation quand il y en a une, sinon
  // du bien resolu. `ref` reste renseigne meme si le bien n'est pas materialise.
  const cible = bookingResolu
    ? { id: bienResolu ? bienResolu.id : null, ref: bookingResolu.property_id }
    : bienResolu
      ? { id: bienResolu.id, ref: bienResolu.provider_property_id }
      : null

  const autorise = niveau === 'write'
    ? peutEcrire(contexte, domaine, cible)
    : peutLire(contexte, domaine, cible)

  if (!autorise) {
    console.log(`[require-permission] refus ${domaine}/${niveau} user=${String(userId).slice(0, 8)} compte=${String(accountUserId).slice(0, 8)}${bienResolu ? ' bien=' + bienResolu.name : ''}`)
    res.status(403).json({ error: 'Droits insuffisants' })
    return { ok: false }
  }

  // `lectureAdmin` : l'endpoint SAIT qu'il sert le fondateur en lecture admin.
  return { ok: true, userId, email, accountUserId, bien: bienResolu, booking: bookingResolu, contexte,
    lectureAdmin: !!(profil && profil.lecture_admin) }
}

/**
 * Garde pour une action visant un CANAL (channel_id fourni par le client).
 *
 * Le canal ne dit pas a qui il appartient : il faut le demander au gestionnaire
 * de canaux, en tirer le bien, puis verifier les droits sur ce bien. Sans cela,
 * un `channel_id` suffit a agir sur le canal d'un autre compte — y compris a le
 * SUPPRIMER (cas reel : api/channel-bcom-write.js action=delete, et les actions
 * activate/deactivate/delete de api/channel-mapping.js).
 *
 * `channelCall` est fourni par l'appelant : chaque endpoint a le sien, avec sa
 * cle et son URL de base.
 *
 * ⚠ L'appel au gestionnaire de canaux precede necessairement la verification —
 * un appelant peut donc apprendre qu'un channel_id existe. Fuite d'existence
 * residuelle, acceptee : les identifiants ne sont pas devinables et la reponse
 * du provider n'est jamais renvoyee avant le controle.
 */
async function requirePermissionPourCanal(req, res, { channelId, channelCall, domaine = 'reglages', niveau = 'write', userId = null, biensAttendus = null } = {}) {
  // ⚠ ICI AUSSI, ET C'EST UN CONSTAT DE REVIEW. Cette garde refuse QUATRE fois
  // — 400 `channel_id requis`, 502 lecture canal, 404 canal introuvable,
  // 403 canal rattache a un autre bien — AVANT de deleguer a
  // `requirePermission`, donc avant que l'en-tete ne soit pose. « Un point
  // unique ne peut pas etre oublie » n'est vrai que si toutes les sorties
  // passent par lui.
  posterEnTetesPrives(res)
  if (!channelId) {
    res.status(400).json({ error: 'channel_id requis' })
    return { ok: false }
  }

  let biensDuCanal = []
  let canal = null
  try {
    const ch = await channelCall('GET', `/channels/${encodeURIComponent(channelId)}`)
    canal = ch
    const attrs = ch?.json?.data?.attributes || {}
    biensDuCanal = Array.isArray(attrs.properties) ? attrs.properties.map(String) : []
  } catch (e) {
    console.error('[require-permission] lecture canal echec', e.message)
    res.status(502).json({ error: 'Lecture du canal impossible' })
    return { ok: false }
  }

  if (!biensDuCanal.length) {
    res.status(404).json({ error: 'Canal introuvable ou sans bien rattaché' })
    return { ok: false }
  }

  // ⚠ UN CANAL PORTE PLUSIEURS BIENS, ET `properties[0]` N'EST PAS « LE » BIEN.
  // Troisieme occurrence de la meme hypothese fausse, trouvee le 11 septembre
  // 2026 : un canal Airbnb partage entre trois logements rendait toujours le
  // PREMIER. L'ecran de connexion d'un logement neuf recevait donc un 403
  // « Ce canal ne releve pas du bien indique » — et le front l'affichait
  // « Impossible de recuperer vos annonces ».
  //
  // Quand l'appelant DIT sur quel bien il agit (`biensAttendus`), c'est sur
  // CELUI-LA qu'on verifie les droits, et il doit figurer parmi les biens du
  // canal. C'est a la fois plus juste et plus strict que `properties[0]` :
  // avant, les droits pouvaient etre valides sur un bien que l'appelant
  // n'avait pas nomme.
  let bienDuCanal = biensDuCanal[0]
  if (Array.isArray(biensAttendus) && biensAttendus.length) {
    const attendus = biensAttendus.filter(Boolean).map(String)
    const commun = attendus.find(id => biensDuCanal.includes(id))
    if (!commun) {
      console.log('[require-permission] refus : canal rattache a un autre bien')
      res.status(403).json({ error: 'Ce canal ne releve pas du bien indique' })
      return { ok: false }
    }
    bienDuCanal = commun
  }

  const garde = await requirePermission(req, res, { domaine, niveau, bien: bienDuCanal, bienRequis: true, userId })
  if (!garde.ok) return { ok: false }
  // `canal` est rendu pour que l'appelant n'ait pas a refaire le meme GET.
  return { ...garde, bienDuCanal, biensDuCanal, canal }
}

// UUID_RE / REF_SURE_RE sont exportes pour que les endpoints qui resolvent une
// LISTE de biens (api/calendar.js) trient les identifiants avec EXACTEMENT les
// memes regles qu'ici. Une seconde definition ailleurs finirait par diverger, et
// c'est ce tri qui empeche un non-UUID d'atteindre une colonne uuid.
/**
 * LE CONTEXTE D'UN ENDPOINT D'ECRAN — un ecran traverse PLUSIEURS domaines.
 *
 * ⚠ POURQUOI UNE FONCTION DE PLUS, ET PAS `requirePermission`.
 * `requirePermission` verifie UN domaine et refuse en 403 s'il manque. Un
 * endpoint d'ecran ne peut pas s'en servir : `/api/ecran/aujourdhui` affiche
 * des reservations, des menages, des taches et des avis. Exiger
 * `reservations` refuserait tout l'ecran a un membre qui n'a que `menages`,
 * alors que la page actuelle lui montre ses menages ; exiger le plus petit
 * domaine ouvrirait les autres.
 *
 * Elle rend donc le CONTEXTE, et l'endpoint decide bloc par bloc avec
 * `peutLire(contexte, domaine)` — exactement ce que la page faisait cote
 * navigateur avec le `peutLire` de `shared/compte-courant.js`.
 *
 * ⚠ ET ELLE EST ICI, PAS DANS L'ENDPOINT. Reassembler
 * `verifierSession` + `compteDemande` + `chargerProfil` dans chaque ecran
 * serait recopier la garde autant de fois qu'il y a d'ecrans — et le chantier
 * profils et droits a ferme DIX fuites nees exactement de ca. Un point unique,
 * eprouve avec le reste du module.
 *
 * ⚠ UN MEMBRE SANS PROFIL N'A AUCUN ACCES. Sur son propre compte, `profil` et
 * `permissions` sont nuls et c'est NORMAL (il est titulaire, tous droits). Sur
 * le compte d'un autre, un profil absent veut dire « pas invite » : 403. Sans
 * ce refus, `refsDuPerimetre` rendrait `[]` et un appelant qui lit mal ce
 * tableau vide verrait TOUT le compte.
 *
 * Rend { ok: false } apres avoir repondu lui-meme, ou
 * { ok: true, userId, accountUserId, contexte }.
 */
async function contexteDEcran (req, res) {
  posterEnTetesPrives(res)
  const session = await lireSession(req, res)
  if (!session) return { ok: false }
  const userId = session.id

  const demande = await compteDemande(req, userId, { lectureAdmin: true, email: session.email })
  if (demande.erreur) {
    res.status(503).json({ error: 'Service temporairement indisponible' })
    return { ok: false }
  }
  if (demande.refus) {
    res.status(403).json({ error: 'Droits insuffisants sur ce compte' })
    return { ok: false }
  }
  const accountUserId = demande.compte

  // Son propre compte : titulaire, aucun profil a lire. Deux requetes de moins.
  if (String(userId) === String(accountUserId)) {
    return {
      ok: true, userId, accountUserId,
      contexte: { userId, accountUserId, profil: null, permissions: null }
    }
  }

  const lu = await chargerProfil(userId, accountUserId)
  if (lu.erreur) {
    res.status(503).json({ error: 'Service temporairement indisponible' })
    return { ok: false }
  }
  if (!lu.profil || !lu.permissions) {
    // La lecture admin, seulement sans profil REEL : un profil present mais
    // sans droits lisibles reste un refus, comme avant.
    // `demande.email` : deja lu par `compteDemande`, un appel Auth de moins.
    const admin = lu.profil ? { aucun: true } : await profilLectureAdmin(req, userId, accountUserId, demande.email || session.email)
    if (admin.erreur) {
      res.status(503).json({ error: 'Service temporairement indisponible' })
      return { ok: false }
    }
    if (admin.ecriture) {
      res.status(403).json({ error: 'Lecture seule' })
      return { ok: false }
    }
    if (admin.profil) {
      return {
        ok: true, userId, accountUserId, lectureAdmin: true,
        contexte: { userId, accountUserId, profil: admin.profil, permissions: admin.permissions }
      }
    }
    res.status(403).json({ error: 'Droits insuffisants sur ce compte' })
    return { ok: false }
  }
  return {
    ok: true, userId, accountUserId,
    contexte: { userId, accountUserId, profil: lu.profil, permissions: lu.permissions }
  }
}

module.exports = {
  contexteDEcran, estFondateur, profilLectureAdmin, PERMISSIONS_LECTURE_ADMIN,
  posterEnTetesPrives, requirePermission, requirePermissionPourCanal, verifierSession, compteDemande, resoudreBien, resoudreBooking, chargerProfil, UUID_RE, REF_SURE_RE }

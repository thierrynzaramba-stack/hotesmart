// lib/attribution-prestataire.js
// Quels avis sont attribuables a une prestataire ?
//
// DEUX ERES, SEPAREES PAR LA BASCULE DU 3 SEPTEMBRE 2026
// (docs/specs/spec-attribution-avis-menage.md, decision de Thierry du
// 6 decembre 2026) :
//
//   - DEPUIS LA BASCULE, UNE SEULE VOIE : `menage_id`, le menage de `menages`
//     qui a PREPARE le sejour (dernier menage de depart avant l'arrivee). La
//     personne est celle qui porte ce menage (`provider_id`), lue a chaque
//     affichage. C'est la voie 0, et elle seule.
//   - AVANT LA BASCULE, les deux voies d'origine, inchangees :
//       1. `menage_event_id` — le lien aux evenements du menage ;
//       2. `prestataire_periodes` — une attribution DECLAREE par l'hote.
//
// ⚠ POURQUOI LES VOIES 1 ET 2 NE SERVENT PLUS APRES LA BASCULE. Mesure du
// 6 decembre 2026 : la voie 1 ne rattachait plus rien des que deux prestataires
// etaient prevenues (24 avis prepares par Lena Lou, 0 rattache), et visait le
// menage d'APRES le sejour ; la voie 2 comptait alors a Tiphaine, par une
// periode ouverte « sans fin », les compliments de Lena Lou. Deux eres
// disjointes : aucun avis ne releve des deux, donc aucun n'est compte deux fois.
//
// ⚠ UN AVIS NON ATTRIBUABLE RESTE NON ATTRIBUE. Aucun forcage : ni « le
// prestataire du bien par defaut », ni « le plus probable ». Un reproche qui
// tombe sur la mauvaise personne coute plus cher qu'un reproche qui ne tombe
// sur personne.

// ─── LA BASCULE ─────────────────────────────────────────────────────────────
// Le jour ou `menages` est nee et ou chaque menage a recu sa personne.
// L'ere d'un avis se lit sur l'ARRIVEE du voyageur (`stay_start`, un `date`) ;
// a defaut sur la FIN du sejour (`stay_end`, la date que `dateDeRattachement`
// et les periodes utilisent deja) ; a defaut sur la RECEPTION (`received_at`,
// un `timestamptz` : la borne vaut minuit UTC). Les deux expressions sont le
// complement exact l'une de l'autre, branche par branche : un avis sans aucune
// date n'est d'AUCUNE ere, donc d'aucune voie — c'est la regle « un avis sans
// date n'est jamais attribue ».
const BASCULE = '2026-09-03'
const ERE_MENAGES = `stay_start.gte.${BASCULE},` +
  `and(stay_start.is.null,stay_end.gte.${BASCULE}),` +
  `and(stay_start.is.null,stay_end.is.null,received_at.gte.${BASCULE})`
const ERE_AVANT = `stay_start.lt.${BASCULE},` +
  `and(stay_start.is.null,stay_end.lt.${BASCULE}),` +
  `and(stay_start.is.null,stay_end.is.null,received_at.lt.${BASCULE})`
const dansLEreDesMenages = q => q.or(ERE_MENAGES)
const avantLaBascule = q => q.or(ERE_AVANT)

// La voie 0 en filtre : l'avis pointe un menage de CE compte, non annule, que
// porte CETTE personne.
// ⚠ `menages.user_id` dans l'embed, en plus d'`ota_reviews.user_id` : defense
// en profondeur, comme la voie 1. ⚠ `status <> cancelled` : la fonction SQL
// defait chaque jour un lien vers un menage annule ; entre l'annulation et son
// passage, ce filtre empeche de compter l'avis a la personne d'un menage qui
// n'existe plus. Les colonnes filtrees doivent figurer dans le `select`.
// ⚠ `!inner` EST LA REGLE : sans lui, PostgREST rend TOUS les avis du compte
// et ne filtre que l'objet embarque — chaque prestataire compterait ceux des
// autres. Une seule chaine, reutilisee par le comptage et par la liste.
const EMBED_PREPARE = 'menages!inner(provider_id, user_id, status)'
const SELECT_PREPARE = `id, ${EMBED_PREPARE}`
const surSonMenage = (q, prestataireId, userId) => dansLEreDesMenages(
  q.eq('menages.provider_id', prestataireId).eq('menages.user_id', userId)
   .neq('menages.status', 'cancelled'))

// ⚠ LA MIGRATION PEUT MANQUER (constat 3 de la premiere revue) : entre un
// deploiement et le collage de `2026-12-06-avis-menage-prepare.sql`, la
// relation `ota_reviews -> menages` n'existe pas. La voie 0 est alors SAUTEE,
// avec un avertissement, et les voies d'avant la bascule continuent — une
// colonne neuve ne doit jamais emporter ce qui marchait.
//
// ⚠ ON LE SAIT PAR UNE SONDE EN GET, PAS PAR L'ERREUR D'UN COMPTAGE (constat 1
// de la seconde revue). Les comptages sont des HEAD : en erreur, le client
// supabase-js lit un corps vide et rend `{ message: '' }`, SANS code. Rien ne
// distinguait donc « relation absente » d'une vraie panne, et le repli ne se
// declenchait jamais. La sonde lit zero ligne, une fois par client et par
// instance ; une absence est re-sondee toutes les 5 minutes, pour reprendre
// d'elle-meme apres le collage.
//
// ⚠ ET SEULE L'ABSENCE DE LA RELATION ELLE-MEME SAUTE LA VOIE (constat 2) :
// PGRST200 nommant `menages`. Toute autre erreur — une colonne renommee, une
// faute dans l'embed, un timeout — reste une PANNE : la sauter rendrait, pour
// toujours, une liste privee de la seule voie de l'ere des menages, presentee
// comme un fait.
const RESONDER_MS = 5 * 60 * 1000
const sondes = new WeakMap()
const relationAbsente = e => !!e && String(e.code) === 'PGRST200' && /menages/.test(String(e.message || '') + String(e.details || ''))
async function voie0Disponible (sb, maintenant = Date.now()) {
  const connu = sondes.get(sb)
  if (connu && connu.ok) return true
  if (connu && !connu.ok && maintenant - connu.le < RESONDER_MS) return false
  const { error } = await sb.from('ota_reviews').select('id, menages!inner(id)').limit(0)
  if (!error) { sondes.set(sb, { ok: true, le: maintenant }); return true }
  if (relationAbsente(error)) {
    if (!connu) console.warn('[attribution] relation ota_reviews -> menages absente (migration 2026-12-06-avis-menage-prepare ?) : voie 0 sautee')
    sondes.set(sb, { ok: false, le: maintenant })
    return false
  }
  console.error('[attribution] sonde de la voie 0 :', error.message)
  return null
}

// ⚠ BORNE DICTEE PAR LA LONGUEUR D'URL, pas par un ordre de grandeur choisi.
//
// Ces identifiants repartent en `.in('id', ids)`, que PostgREST recoit en QUERY
// STRING : un UUID pese ~37 octets, et les passerelles devant Supabase coupent
// vers 8 Ko. La barre reelle est donc autour de 200 identifiants — une premiere
// version fixait 2000, soit ~74 Ko : le mode de defaillance serait arrive DIX
// FOIS AVANT la borne, en erreur HTTP, sans que `tronque` ne se leve jamais.
//
// Regina en a 98 aujourd'hui. Le jour ou un compte approche cette borne, la
// bonne reponse est une vue ou un rpc SQL — pas une borne plus haute.
const MAX_IDS = 150

// Meme contrainte de longueur d'URL que `MAX_IDS`, appliquee aux references de
// biens d'un lot de comptage. Une reference provider est plus courte qu'un UUID,
// mais elle en est souvent un : on reste sous la meme barre.
const LOT_REFS = 100

// Date qui situe l'avis dans le temps, pour l'appliquer a une periode.
//
// ⚠ `stay_end` d'abord : un menage precede le sejour, l'avis peut tomber des
// semaines apres. `received_at` est un REPLI ASSUME — 136 des 168 avis reels
// n'ont pas de sejour resolu. Un avis recu avant la fin d'une periode concerne
// presque surement un sejour anterieur ; c'est une approximation, pas une
// verite. Quand l'import de l'historique des reservations resoudra les
// booking_uid, `stay_end` reprendra la main SANS reprise manuelle : l'attribution
// se recalcule a chaque affichage, elle n'est jamais figee en base.
function dateDeRattachement (avis) {
  const d = avis?.stay_end || avis?.received_at
  return d ? String(d).slice(0, 10) : null
}

function dansLaPeriode (dateAvis, periode) {
  if (!dateAvis) return false
  if (periode.debut && dateAvis < String(periode.debut).slice(0, 10)) return false
  if (periode.fin && dateAvis > String(periode.fin).slice(0, 10)) return false
  return true
}

/**
 * Identifiants des avis attribuables a une prestataire.
 *
 * @returns { ids: string[], parMenage: number, parPeriode: number, tronque: boolean }
 *          ou { erreur: true }
 */
async function avisDuPrestataire (sb, { userId, prestataireId, contexte = null } = {}) {
  const vide = { ids: [], parMenage: 0, parPeriode: 0, tronque: false }
  if (!userId || !prestataireId) return vide

  const retenus = new Map()   // id -> { voie: 'menage' | 'periode', date }
  let tronqueParMenage = false

  // ─── Voie 1 : les menages precis ──────────────────────────────────────────
  // `menage_events` n'a pas encore de provider_id (chantier prestataires) : la
  // prestataire y est identifiee par son TOKEN. Un profil sans token — une
  // identite d'attribution historique — n'a donc aucun menage par cette voie,
  // et c'est correct : elle ne travaille plus.
  // ⚠ CONTEXTE REUTILISE, PAS RE-LU. `filtresAttribution` vient de resoudre le
  // profil et les periodes ; les relire ici doublait deux allers-retours base
  // par requete sur un endpoint ouvert sans session, qu'un porteur de lien peut
  // marteler en bouclant sur les quatre periodes. C'est l'invariant que garde le
  // test « l'attribution n'est resolue QU'UNE FOIS par requete ».
  let profil = contexte && contexte.profil
  if (!contexte) {
    const r = await sb.from('profiles')
      .select('id, pwa_token, account_user_id')
      .eq('id', prestataireId).eq('account_user_id', userId).maybeSingle()
    if (r.error) { console.error('[attribution] profil:', r.error.message); return { erreur: true } }
    profil = r.data
  }
  // ⚠ Le profil doit appartenir AU COMPTE : sans ce filtre, l'identifiant d'une
  // prestataire d'un autre hote rendrait ses menages (REVIEW.md regles 1 et 11).
  if (!profil) return vide

  // ─── Voie 0 : le menage qui a PREPARE le sejour (ere des menages) ──────────
  // ⚠ SANS JETON REQUIS : la personne est celle du menage, pas celle d'un lien.
  // Une prestataire qui n'aurait jamais ouvert sa page a quand meme fait ses
  // menages. Meme borne et meme tri que la voie 1 : les plus recus d'abord.
  // ⚠ La disponibilite vient du contexte quand `filtresAttribution` l'a deja
  // sondee : une seule sonde par requete.
  const voie0 = contexte && 'voie0' in contexte ? contexte.voie0 : await voie0Disponible(sb)
  if (voie0 === null) return { erreur: true }
  if (voie0) {
    const { data: avis, error: errPrep } = await surSonMenage(sb.from('ota_reviews')
      .select(`id, stay_end, received_at, ${EMBED_PREPARE}`)
      .eq('user_id', userId).eq('statut', 'confirme'), prestataireId, userId)
      // ⚠ `nullsFirst: false` : en Postgres, un DESC met les NULL en TETE. Sans
      // lui, la borne gardait les avis non dates et evincait les plus recents.
      .order('received_at', { ascending: false, nullsFirst: false }).limit(MAX_IDS + 1)
    if (errPrep) { console.error('[attribution] avis par menage prepare:', errPrep.message); return { erreur: true } }
    const liste = avis || []
    if (liste.length > MAX_IDS) tronqueParMenage = true
    for (const a of liste.slice(0, MAX_IDS)) {
      retenus.set(a.id, { voie: 'menage', recu: a.received_at })
    }
  }

  // ─── Voie 1 : les evenements du menage (ere d'avant) ──────────────────────
  if (profil.pwa_token) {
    // ⚠ PLAFONNEE SUR LES AVIS, PLUS SUR LES EVENEMENTS — constat de review.
    // La version precedente lisait d'abord les 150 `menage_events` les plus
    // RECENTS, puis les avis qui s'y rattachent. Deux defauts, et le second
    // annulait le correctif du commit precedent :
    //   - la troncature des evenements ne levait AUCUN `tronque`, alors que la
    //     voie 2 le fait. Le compteur devenu exact annoncait « 577 avis pris en
    //     compte » au-dessus d'une liste amputee presentee comme complete ;
    //   - trier les EVENEMENTS du plus recent choisit ceux dont les avis ne sont
    //     pas encore arrives. La voie privilegiait donc les lignes les MOINS
    //     susceptibles de porter un avis : sur 62 evenements porteurs
    //     aujourd'hui, la liste pouvait rendre zero sous un total non nul.
    // La cle etrangere posee le 14 septembre rend cette double lecture inutile :
    // on interroge `ota_reviews` directement, borne par les AVIS et triee par
    // leur date. `menage_events` n'est plus lue du tout sur ce chemin.
    // ⚠ `menage_events.user_id` : meme defense en profondeur qu'avant — un jeton
    // n'a aucune unicite garantie entre comptes.
    const { data: avis, error: errAvis } = await avantLaBascule(sb.from('ota_reviews')
      .select('id, stay_end, received_at, menage_events!inner(token, user_id)')
      .eq('user_id', userId).eq('statut', 'confirme')
      .eq('menage_events.token', profil.pwa_token)
      .eq('menage_events.user_id', userId))
      .order('received_at', { ascending: false, nullsFirst: false }).limit(MAX_IDS + 1)
    if (errAvis) { console.error('[attribution] avis par menage:', errAvis.message); return { erreur: true } }
    const liste = avis || []
    if (liste.length > MAX_IDS) tronqueParMenage = true
    for (const a of liste.slice(0, MAX_IDS)) {
      retenus.set(a.id, { voie: 'menage', recu: a.received_at })
    }
  }

  // ─── Voie 2 : les periodes declarees (ere d'avant) ────────────────────────
  let periodes = contexte && contexte.periodes
  if (!contexte) {
    const r = await sb.from('prestataire_periodes')
      .select('property_id_ref, debut, fin')
      .eq('user_id', userId).eq('provider_id', prestataireId)
    if (r.error) { console.error('[attribution] periodes:', r.error.message); return { erreur: true } }
    periodes = r.data
  }

  let tronque = tronqueParMenage
  for (const p of (periodes || [])) {
    // ⚠ BORNEE A L'ERE D'AVANT, COTE BASE. Une periode ouverte « sans fin »
    // comptait sinon tous les avis du bien a une seule personne — dont ceux des
    // menages de ses collegues. Et la borne `MAX_IDS` porte maintenant sur les
    // avis de cette ere, plus sur les plus recents du bien.
    const { data: avis, error } = await avantLaBascule(sb.from('ota_reviews')
      .select('id, stay_end, received_at')
      .eq('user_id', userId).eq('statut', 'confirme')
      .eq('property_id_ref', p.property_id_ref))
      .order('received_at', { ascending: false, nullsFirst: false }).limit(MAX_IDS + 1)
    if (error) { console.error('[attribution] avis par periode:', error.message); return { erreur: true } }
    const liste = avis || []
    if (liste.length > MAX_IDS) tronque = true
    for (const a of liste.slice(0, MAX_IDS)) {
      // Un avis deja retenu par la voie 1 n'est pas compte deux fois : la Map
      // dedoublonne, et le menage precis prime sur la periode declaree.
      if (retenus.has(a.id)) continue
      // ⚠ DEUX DATES, DEUX ROLES, ET IL NE FAUT PAS LES CONFONDRE.
      // `dateDeRattachement` (stay_end sinon received_at) dit si l'avis tombe
      // DANS la periode. `received_at` dit quand il est ARRIVE, et c'est lui qui
      // ordonne : c'est la seule colonne sur laquelle les deux voies peuvent
      // trier cote base, et c'est aussi la date que la PWA affiche (`recuLe`).
      if (dansLaPeriode(dateDeRattachement(a), p)) {
        retenus.set(a.id, { voie: 'periode', recu: a.received_at })
      }
    }
  }

  // ⚠ BORNE GLOBALE, pas par periode. La voie 2 accumulait jusqu'a MAX_IDS par
  // periode : cinq biens suffisaient a depasser la barre d'URL que cette borne
  // existe precisement pour respecter. On tronque ici, et on le DIT.
  // ⚠ ET TRIEE PAR DATE, PLUS PAR ORDRE D'INSERTION — constat de review.
  // La `Map` est remplie voie 1 puis voie 2 : `slice(0, MAX_IDS)` sur ses cles
  // prenait donc TOUTE la voie 1 avant de regarder la voie 2. Si la premiere
  // fournissait 150 identifiants, aucun avis attribue par periode n'entrait dans
  // la liste, meme plus recent. Les `order` poses dans chaque voie n'ordonnent
  // qu'A L'INTERIEUR d'une voie, jamais entre elles : la promesse « les plus
  // recents » n'etait pas tenue des qu'il y en avait deux.
  // ⚠ ET LA MEME CLE QUE LES REQUETES, sinon la promesse ne tient toujours pas.
  // Constat de review : le tri global se faisait sur `dateDeRattachement`
  // pendant que les deux voies trient et TRONQUENT sur `received_at`. Au-dela de
  // la borne, les 150 gardes par une voie n'etaient donc pas les 150 premiers du
  // tri final — la meme famille de defaut que ce tri venait corriger. On ordonne
  // sur `received_at` de bout en bout : c'est la seule colonne triable cote base
  // pour les deux voies, et c'est la date que la PWA affiche.
  // ⚠ Une date nulle part en DERNIER, pas en premier : un avis qu'on ne sait pas
  // dater ne doit pas evincer un avis date.
  const toutes = [...retenus.entries()]
    .sort((a, b) => String(b[1].recu || '').localeCompare(String(a[1].recu || '')))
  const ids = toutes.slice(0, MAX_IDS).map(([id]) => id)
  if (toutes.length > MAX_IDS) tronque = true
  let parMenage = 0, parPeriode = 0
  for (const v of retenus.values()) { if (v.voie === 'menage') parMenage++; else parPeriode++ }
  return { ids, parMenage, parPeriode, tronque }
}


// ─── COMPTER SANS RAPATRIER — le ratio n'a pas besoin des identifiants ──────
//
// ⚠ LA BORNE `MAX_IDS` NE DOIT PLUS DECIDER DE LA VERITE D'UN COMPTEUR.
// `avisDuPrestataire` rend des IDS, et ces ids repartent en `.in('id', …)` dans
// une query string : d'ou la borne, qui est juste. Mais elle plafonnait AUSSI le
// ratio, qui n'a jamais eu besoin d'eux. Mesure du 14 septembre 2026 : Regina a
// 577 avis reellement attribuables, sa PWA en affichait 150 marques « tronques »,
// donc son en-tete restait masquee — 74 % de son travail invisible pour elle. Et
// le chiffre de 150 n'etait meme pas un sous-total : la borne s'appliquait DEUX
// fois (150 par periode, puis 150 au global), sur des lignes qu'aucun `order` ne
// fixait. Un compteur partiel, ca se dit ; un compteur arbitraire, non.
//
// La reponse n'est pas une borne plus haute — le commentaire de `MAX_IDS` le dit
// depuis toujours — c'est de compter COTE BASE, par des filtres. Ce qui suit ne
// rend pas des chiffres mais les FILTRES qui les produisent : `ratioProprete` les
// applique, une fois par verdict, en `head: true`. Aucun identifiant ne transite.
//
// ⚠ DEUX VOIES, ET IL NE FAUT COMPTER PERSONNE DEUX FOIS.
//   +  la voie 1 entiere (le menage precis) ;
//   +  chaque intervalle declare ;
//   -  leur intersection, sinon un avis qui releve des deux est compte deux fois.
// Les signes sont portes par les filtres eux-memes : l'appelant somme, il n'a
// aucune regle d'attribution a connaitre.

// Les intervalles d'un meme bien sont FUSIONNES avant tout comptage.
//
// ⚠ SANS CETTE FUSION, deux periodes qui se chevauchent sur le meme bien
// comptent deux fois les memes avis. `avisDuPrestataire` ne pouvait pas avoir ce
// defaut — sa `Map` dedoublonnait par id — mais un comptage par filtres, si.
// C'est le prix de ne plus rapatrier les lignes, et il se paie ici.
function fusionnerIntervalles (periodes) {
  const parBien = new Map()
  for (const p of (periodes || [])) {
    const ref = String(p.property_id_ref)
    if (!parBien.has(ref)) parBien.set(ref, [])
    parBien.get(ref).push({ debut: p.debut ? String(p.debut).slice(0, 10) : null,
                            fin: p.fin ? String(p.fin).slice(0, 10) : null })
  }
  for (const [ref, liste] of parBien) {
    // `null` en debut vaut -infini, `null` en fin vaut +infini.
    liste.sort((a, b) => (a.debut || '').localeCompare(b.debut || ''))
    const out = []
    for (const iv of liste) {
      const dernier = out[out.length - 1]
      // Se touchent-ils ? `dernier.fin === null` = ouvert a droite, il avale tout.
      const seTouchent = dernier &&
        (dernier.fin === null || iv.debut === null || iv.debut <= dernier.fin)
      if (!seTouchent) { out.push({ ...iv }); continue }
      if (dernier.fin !== null) {
        dernier.fin = (iv.fin === null) ? null
          : (iv.fin > dernier.fin ? iv.fin : dernier.fin)
      }
      if (iv.debut === null) dernier.debut = null
    }
    parBien.set(ref, out)
  }
  return parBien
}

// Le lendemain d'une date de calendrier, en UTC.
// ⚠ Pas de `new Date(x).setDate(+1)` en heure locale : a l'ouest de Greenwich,
// il rendrait le meme jour. C'est le piege deja corrige deux fois dans ce depot.
function lendemain (jour) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(jour))
  if (!m) return String(jour)
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1))
  return d.toISOString().slice(0, 10)
}

// La date de rattachement, ecrite en filtre PostgREST.
//
// ⚠ C'EST `coalesce(stay_end, received_at)`, et ca ne s'ecrit pas en `.gte()`.
// PostgREST ne connait pas `coalesce` : on l'exprime en deux branches — le
// sejour quand il est resolu, la reception sinon. Verifie en production : deux
// `.or()` chaines sont bien ET-es, ce qui permet de borner des deux cotes.
function bornerParDate (q, { debut, fin }) {
  // ⚠ LES DEUX COLONNES N'ONT PAS LE MEME TYPE, ET LA BORNE HAUTE EN DEPEND.
  // `stay_end` est un `date` : `lte fin` est exact.
  // `received_at` est un `timestamptz` : compare a une date nue, Postgres la
  // caste en `fin 00:00:00`. Un avis recu le dernier jour a 18 h etait donc
  // EXCLU du compteur — alors que `dansLaPeriode`, qui alimente la LISTE,
  // tronque a `slice(0,10)` et l'INCLUT. Le compteur et la liste se
  // contredisaient exactement sur le jour de bord, et comme 136 avis sur 168
  // n'ont pas de `stay_end`, c'est la branche dominante.
  // On borne donc la reception par `lt lendemain`, ce qui couvre la journee
  // entiere — les bornes de `prestataire_periodes` sont inclusives (migration
  // du 3 septembre).
  // ⚠ En UTC des deux cotes : `received_at` sort en ISO UTC de Supabase, et
  // c'est sur cette chaine que `dansLaPeriode` tronque. Les deux lectures
  // parlent du meme jour.
  if (fin) {
    q = q.or(`and(stay_end.not.is.null,stay_end.lte.${fin}),` +
             `and(stay_end.is.null,received_at.lt.${lendemain(fin)})`)
  }
  // La borne basse, elle, est symetrique : `>= debut` vaut `>= debut 00:00:00`,
  // qui inclut bien toute la journee du premier jour.
  if (debut) {
    q = q.or(`and(stay_end.not.is.null,stay_end.gte.${debut}),` +
             `and(stay_end.is.null,received_at.gte.${debut})`)
  }
  // ⚠ UN AVIS SANS AUCUNE DATE N'EST DANS AUCUNE PERIODE, meme non bornee.
  // `dansLaPeriode` rend `false` quand la date de rattachement est nulle ; sans
  // cette ligne, un intervalle ouvert des deux cotes l'aurait compte. Aucun cas
  // en base aujourd'hui (verifie) — c'est la divergence qu'on ferme, pas le
  // symptome.
  if (!fin && !debut) q = q.or('stay_end.not.is.null,received_at.not.is.null')
  return q
}

/**
 * Les filtres qui comptent les avis d'une prestataire, cote base.
 *
 * @returns { voies: [{ signe, select, appliquer }] } ou { erreur: true }
 *          `voies` peut etre vide : personne n'a d'avis, et c'est zero — pas
 *          une panne, pas « tous ».
 */
async function filtresAttribution (sb, { userId, prestataireId } = {}) {
  if (!userId || !prestataireId) return { voies: [], contexte: null }

  const { data: profil, error: errProfil } = await sb.from('profiles')
    .select('id, pwa_token, account_user_id')
    .eq('id', prestataireId).eq('account_user_id', userId).maybeSingle()
  if (errProfil) { console.error('[attribution] profil:', errProfil.message); return { erreur: true } }
  if (!profil) return { voies: [], contexte: { profil: null, periodes: [] } }

  const { data: periodes, error: errPer } = await sb.from('prestataire_periodes')
    .select('property_id_ref, debut, fin')
    .eq('user_id', userId).eq('provider_id', prestataireId)
  if (errPer) { console.error('[attribution] periodes:', errPer.message); return { erreur: true } }

  const voies = []
  const jeton = profil.pwa_token
  const voie0 = await voie0Disponible(sb)
  if (voie0 === null) return { erreur: true }

  // ─── Voie 0 : le menage qui a PREPARE le sejour (ere des menages) ──────────
  // ⚠ ELLE A BESOIN DE LA RELATION `ota_reviews.menage_id -> menages.id`
  // (migrations/2026-12-06-avis-menage-prepare.sql). Sa presence est SONDEE
  // (`voie0Disponible`) : absente, la voie est sautee ; une autre panne de la
  // sonde coupe le comptage en erreur, elle ne rend pas zero.
  // ⚠ TOUJOURS PRESENTE, jeton ou pas : la personne est celle du menage.
  // ⚠ DISJOINTE DES VOIES 1 ET 2, qui sont bornees a l'ere d'avant : aucune
  // intersection a retirer, aucun avis compte deux fois.
  // ⚠ Absente seulement si la sonde dit la relation absente (migration pas
  // encore collee) : voir `voie0Disponible`.
  if (voie0) {
    voies.push({ signe: +1, select: SELECT_PREPARE,
                 appliquer: q => surSonMenage(q, prestataireId, userId) })
  }

  // ⚠ LA VOIE 1 A BESOIN DE LA RELATION `ota_reviews.menage_event_id ->
  // menage_events.id`, posee le 14 septembre 2026
  // (migrations/2026-09-14-ota-reviews-menage-event-fk.sql). Sans elle, PostgREST
  // n'expose pas l'embed et il fallait rapatrier les identifiants — c'est toute
  // l'origine de la borne.
  // ⚠ `user_id` DANS L'EMBED, PAS SEULEMENT LE JETON. L'ancienne voie 1 lisait
  // `menage_events` avec `.eq('user_id', userId)`, et son commentaire disait
  // pourquoi le garder : « un token n'a aucune unicite garantie entre comptes,
  // et cette requete ne doit pas dependre de la suivante pour etre correcte ».
  // Passer a l'embed avait perdu cette garde — seul `ota_reviews.user_id`
  // contraignait encore. C'est de la defense en profondeur, et elle se remet.
  // La colonne doit figurer dans le `select` pour etre filtrable.
  // ⚠ BORNEE A L'ERE D'AVANT : apres la bascule, seule la voie 0 dit qui a
  // prepare le sejour.
  const surLeMenage = q => avantLaBascule(q.eq('menage_events.token', jeton)
                                           .eq('menage_events.user_id', userId))
  const SELECT_MENAGE = 'id, menage_events!inner(token, user_id)'
  if (jeton) {
    voies.push({ signe: +1, select: SELECT_MENAGE, appliquer: surLeMenage })
  }

  // ⚠ LES INTERVALLES IDENTIQUES SE REGROUPENT, ET CA DIVISE LE NOMBRE D'APPELS.
  // Chaque voie coute QUATRE requetes (un comptage par verdict), et l'endpoint
  // en appelle jusqu'a deux series. Une voie par bien donnait, pour un hote a
  // cinq biens, 11 voies = 88 requetes PostgREST par chargement de PWA — sur un
  // endpoint ouvert sans session, « qu'un porteur de lien peut marteler ».
  // Or le cas courant est que TOUS les biens d'une prestataire partagent les
  // memes bornes (souvent aucune) : un seul `.in('property_id_ref', refs)` les
  // couvre alors, avec exactement la meme semantique. Regina passe de 5 voies a
  // 3, l'hote a cinq biens de 11 a 3.
  // ⚠ Ce n'est PAS un raccourci de calcul : le regroupement ne touche que la
  // forme de la requete. Des bornes differentes restent des voies differentes.
  const parBornes = new Map()
  for (const [ref, intervalles] of fusionnerIntervalles(periodes)) {
    for (const iv of intervalles) {
      const cle = `${iv.debut || ''}|${iv.fin || ''}`
      if (!parBornes.has(cle)) parBornes.set(cle, { iv, refs: [] })
      parBornes.get(cle).refs.push(ref)
    }
  }
  for (const { iv, refs } of parBornes.values()) {
    // ⚠ LA LISTE DE REFS RETOURNE EN QUERY STRING, comme les ids : on la
    // tronconne. C'est la meme contrainte de 8 Ko qui a donne `MAX_IDS`, et
    // l'oublier ici aurait recree le defaut qu'on vient de fermer, un cran plus
    // loin. Un hote a plus de 100 biens produit plusieurs voies : c'est correct,
    // les lots sont disjoints.
    for (let i = 0; i < refs.length; i += LOT_REFS) {
      const lot = refs.slice(i, i + LOT_REFS)
      // ⚠ BORNEE A L'ERE D'AVANT, comme la liste : une periode ouverte « sans
      // fin » ne compte plus le travail des autres apres la bascule.
      const surLaPeriode = q => avantLaBascule(bornerParDate(q.in('property_id_ref', lot), iv))
      voies.push({ signe: +1, select: 'id', appliquer: surLaPeriode })
      // L'intersection, retiree. Un avis dont le menage est precisement le sien
      // ET qui tombe dans une periode declaree ne compte qu'une fois.
      if (jeton) {
        voies.push({ signe: -1, select: SELECT_MENAGE,
                     appliquer: q => surLeMenage(surLaPeriode(q)) })
      }
    }
  }
  // ⚠ LE CONTEXTE SORT AVEC LES FILTRES. `avisDuPrestataire` a besoin des memes
  // deux lectures pour composer la LISTE : les lui faire refaire doublerait le
  // cout d'une requete qui en fait deja huit.
  return { voies, contexte: { profil, periodes, voie0 } }
}

module.exports = { avisDuPrestataire, filtresAttribution, fusionnerIntervalles, BASCULE, ERE_MENAGES, ERE_AVANT,
                   relationAbsente, voie0Disponible,
                   dateDeRattachement, dansLaPeriode, MAX_IDS }

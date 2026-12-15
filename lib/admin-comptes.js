// lib/admin-comptes.js — LA LISTE DES COMPTES DU SUPER ADMIN (V1)
// Spec : docs/specs/spec-super-admin.md. Doc : docs/kb/super-admin.md.
//
// Les lectures et l'assemblage de la page admin, separes de l'endpoint pour
// etre eprouves sans reseau. AUCUNE ECRITURE ici : la page est en lecture seule
// (decision D2 de Thierry, 14 decembre 2026).
//
// ⚠ C'EST UN TRAITEMENT MULTI-COMPTES (REVIEW.md regle 1) : il lit TOUS les
// comptes d'un coup, en service key. Chaque dictionnaire est donc indexe par
// `user_id` (ou `user_id|bien`), jamais par l'identifiant seul, et un canal ne
// compte pour un compte que si LUI ET SON BIEN portent ce compte.

const PAGE = 1000
// 50 pages de 1 000 lignes : au-dela, la liste n'est plus sure d'etre complete,
// et on le DIT (`tronque`) au lieu de rendre une liste amputee en silence.
const PAGES_MAX = 50
// Les appels `revenus_annee` partent par paquets : en parallele, mais bornes.
const PAQUET_CA = 8

const n = (v) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

/**
 * Lit une table ENTIERE par curseur sur `cle` (regle 6 du chargement rapide :
 * PostgREST rend 1 000 lignes sans erreur). `filtrer(q)` pose les filtres.
 * Rend `{ lignes }`, `{ erreur }` ou `{ tronque: true }`.
 */
async function lireParCurseur (supabase, table, colonnes, filtrer = (q) => q, cle = 'id') {
  const lignes = []
  let curseur = null
  for (let p = 0; p < PAGES_MAX; p++) {
    let q = filtrer(supabase.from(table).select(colonnes))
    q = q.order(cle, { ascending: true }).limit(PAGE)
    if (curseur != null) q = q.gt(cle, curseur)
    const { data, error } = await q
    if (error) return { erreur: error.message || String(error) }
    const rangs = data || []
    lignes.push(...rangs)
    if (rangs.length < PAGE) return { lignes }
    curseur = rangs[rangs.length - 1][cle]
  }
  return { tronque: true }
}

/**
 * Les utilisateurs Auth : e-mail de connexion, creation, derniere connexion.
 * Par pages de 1 000 jusqu'a une page courte. Rend `{ parId }` (Map indexee
 * par l'identifiant), `{ erreur }` ou `{ tronque: true }`.
 */
async function lireUtilisateurs (supabase) {
  const parId = new Map()
  for (let page = 1; page <= PAGES_MAX; page++) {
    let rep
    try {
      rep = await supabase.auth.admin.listUsers({ page, perPage: PAGE })
    } catch (e) {
      return { erreur: (e && e.message) || 'listUsers' }
    }
    const { data, error } = rep || {}
    if (error) return { erreur: error.message || String(error) }
    const users = (data && data.users) || []
    for (const u of users) {
      if (!u || !u.id) continue
      parId.set(String(u.id), {
        email: u.email || null,
        telephone: u.phone || null,
        cree_le: u.created_at || null,
        derniere_connexion: u.last_sign_in_at || null
      })
    }
    if (users.length < PAGE) return { parId }
  }
  return { tronque: true }
}

/**
 * Le CA de l'annee civile `annee`, par compte : le MEME chiffre que la vue
 * Annee du bloc Revenus de l'hote (`revenus_annee`, total = recu + a venir par
 * date de versement, biens archives compris — decision 1 du 31 octobre 2026).
 *
 * Rend une Map `user_id -> { total_cents, bruts, sans_montant } | null`.
 * `null` = INDISPONIBLE (echec ou reponse tronquee) — jamais 0 : un agregat qui
 * a echoue et qu'on remplace par zero affirme une absence (regle gravee du
 * depot, docs/kb/restitution-yield.md).
 */
async function lireCa (supabase, comptes, annee, jour) {
  const parCompte = new Map()
  for (let i = 0; i < comptes.length; i += PAQUET_CA) {
    const paquet = comptes.slice(i, i + PAQUET_CA)
    const reponses = await Promise.all(paquet.map(c =>
      Promise.resolve(supabase.rpc('revenus_annee', {
        p_user_id: c, p_annee: annee, p_aujourdhui: jour, p_refs: null
      })).catch(e => ({ data: null, error: { message: (e && e.message) || 'rpc' } }))
    ))
    paquet.forEach((c, k) => {
      const { data, error } = reponses[k] || {}
      // ⚠ 1 000 LIGNES = PEUT-ETRE TRONQUE : un compte de plus de 41 logements
      // depasse 24 mois x 41. On ne somme pas une liste dont on ne sait pas
      // si elle est entiere.
      if (error || !Array.isArray(data) || data.length >= PAGE) {
        if (error) console.error('[admin-comptes] revenus_annee', String(c).slice(0, 8), error.message)
        else if (Array.isArray(data)) console.error('[admin-comptes] revenus_annee tronque', String(c).slice(0, 8))
        parCompte.set(String(c), null)
        return
      }
      const somme = { total_cents: 0, bruts: 0, sans_montant: 0 }
      for (const l of data) {
        if (n(l.annee) !== annee) continue
        somme.total_cents += n(l.total_cents)
        somme.bruts += n(l.bruts)
        somme.sans_montant += n(l.sans_montant)
      }
      parCompte.set(String(c), somme)
    })
  }
  return parCompte
}

/**
 * L'assemblage, SANS reseau. Une ligne par profil TITULAIRE (un compte).
 *
 * @param titulaires  profils `is_owner` : account_user_id, first_name, last_name, email, phone, created_at
 * @param utilisateurs Map id -> { email, telephone, cree_le, derniere_connexion } (ou null : Auth indisponible)
 * @param biens       properties : id, user_id, archive_le
 * @param canaux      canaux_du_bien deja filtres actifs et presents : user_id, property_id, ota (ou null)
 * @param ca          Map user_id -> somme | null (ou null : rien lu)
 */
function assembler ({ titulaires = [], utilisateurs = null, biens = [], canaux = null, ca = null }) {
  // Les biens, par compte : vivants et archives. La cle du bien porte le compte.
  const parCompte = new Map()
  const vivant = new Set()   // `user_id|bien`
  for (const b of biens) {
    if (!b || b.user_id == null || b.id == null) continue
    const u = String(b.user_id)
    if (!parCompte.has(u)) parCompte.set(u, { actifs: 0, archives: 0 })
    const c = parCompte.get(u)
    if (b.archive_le) c.archives++
    else { c.actifs++; vivant.add(`${u}|${String(b.id)}`) }
  }

  // Les canaux actifs, par compte, sur les biens VIVANTS de CE compte.
  const otaParCompte = new Map()
  for (const l of canaux || []) {
    if (!l || l.user_id == null || l.property_id == null || !l.ota) continue
    const u = String(l.user_id)
    if (!vivant.has(`${u}|${String(l.property_id)}`)) continue
    if (!otaParCompte.has(u)) otaParCompte.set(u, new Set())
    otaParCompte.get(u).add(String(l.ota).toLowerCase())
  }

  const nomDe = (t) => [t.first_name, t.last_name].map(x => String(x || '').trim()).filter(Boolean).join(' ') || null

  const lignes = titulaires
    .filter(t => t && t.account_user_id != null)
    .map(t => {
      const id = String(t.account_user_id)
      const u = utilisateurs ? (utilisateurs.get(id) || null) : null
      const b = parCompte.get(id) || { actifs: 0, archives: 0 }
      const sommeCa = ca ? (ca.has(id) ? ca.get(id) : undefined) : undefined
      return {
        id,
        email: (u && u.email) || t.email || null,
        fondateur: nomDe(t),
        contact: t.phone || (u && u.telephone) || null,
        cree_le: (u && u.cree_le) || t.created_at || null,
        // `null` = jamais connecte OU Auth illisible : `connexion_connue` les
        // distingue, pour que l'ecran ne dise pas « jamais » sur une panne.
        derniere_connexion: u ? (u.derniere_connexion || null) : null,
        connexion_connue: !!utilisateurs,
        biens: b.actifs,
        biens_archives: b.archives,
        canaux: canaux === null ? null : [...(otaParCompte.get(id) || [])].sort(),
        // ⚠ AUCUN ZERO DEDUIT. Un compte sans bien aujourd'hui peut porter le
        // CA d'un logement SUPPRIME (`revenus_annee` groupe sans jointure) :
        // chaque compte a donc son appel, et seul l'agregat dit zero. Un appel
        // echoue ou absent est `null`.
        ca_cents: sommeCa == null ? null : sommeCa.total_cents,
        ca_partiel: !!(sommeCa && (sommeCa.bruts > 0 || sommeCa.sans_montant > 0))
      }
    })

  // Les comptes les plus recents en tete (choix A10) ; une date inconnue en bas.
  lignes.sort((a, b) => {
    const ta = a.cree_le ? Date.parse(a.cree_le) : -Infinity
    const tb = b.cree_le ? Date.parse(b.cree_le) : -Infinity
    return tb - ta
  })
  return lignes
}

module.exports = { lireParCurseur, lireUtilisateurs, lireCa, assembler, PAGE, PAGES_MAX, PAQUET_CA }

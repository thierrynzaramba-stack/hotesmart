// lib/serrures/du-logement.js — les serrures d'UN logement, leur état et leurs
// codes d'accès (Réglages V5, étape 3 ; spec-reglages-v5.md §15.2 et §15.5 ;
// docs/kb/codes-acces.md §Codes manuels sur la fiche du logement).
//
// ⚠ LE CLIENT NE DÉSIGNE JAMAIS UN APPAREIL SEAM. Il désigne un LOGEMENT (la
// garde le vérifie sur ce compte) et une serrure du CŒUR (`locks.id`) ; c'est
// ici que la serrure est cherchée PARMI CELLES DU LOGEMENT, et que l'appareil
// en est déduit. L'ancienne page `/apps/serrures` envoyait un `device_id` libre,
// borné par la seule clé Seam : un membre limité à un logement atteignait les
// serrures des autres.
//
// ⚠ LE LIEN SERRURE ↔ LOGEMENT EST CELUI DU CŒUR : `property_locks` (clé TEXT
// du partenaire) → `locks`. Mêmes clés que la fiche (`clesTextDuBien` : un bien
// en migration porte sa clé utile dans `migration_target_property_id`, et une
// clé abandonnée ne se rouvre jamais).
//
// ⚠ TEMPS RÉEL, JAMAIS DE RÉSUMÉ NI DE CACHE : un code d'accès se relit chez
// Seam à chaque ouverture (case performance, point 3).

const seam = require('../providers/seam')
const { clesTextDuBien } = require('../logement/lecture')

// Une serrure du logement : celle du cœur, avec l'appareil qui la porte.
// Bornée par le logement : quelques lignes au plus (case performance, point 6).
//
// ⚠ `perimetre` : la liste des logements d'un MEMBRE limité (refsDuPerimetre),
// ou `null` pour le titulaire et un membre « tous les logements ». Décision de
// Thierry du 9 décembre 2026 (Q12) : une serrure rattachée AUSSI à un logement
// hors de ce périmètre (porte d'immeuble partagée) n'est pas la sienne — il y
// verrait les codes des voyageurs de l'autre logement. Et c'est ce qui ferme la
// VOIE DU RATTACHEMENT du constat 1 de la relecture 1 : un membre qui
// rattacherait à son logement la serrure d'un autre logement ne l'obtient pas,
// puisqu'elle reste rattachée à l'autre. (La voie de l'APPAREIL — réécrire
// `locks.seam_device_id` d'une de ses serrures — ne se ferme pas ici : relecture
// 2, constat 1, spec §15.8.) On échoue FERMÉ : une serrure dont un rattachement
// n'est pas lisible, ou dont les rattachements dépassent la borne, est écartée.
//
// ⚠ `perimetre` EST OBLIGATOIRE (relecture 2, constat 5) : `null` se passe
// EXPLICITEMENT, pour le titulaire. Un appelant qui l'oublierait obtiendrait
// sinon la vue la plus large sans l'avoir demandée.
const BORNE_RATTACHEMENTS = 500

async function serruresDuLogement (sb, compte, bien, { perimetre } = {}) {
  if (perimetre === undefined) throw new Error('serruresDuLogement : `perimetre` requis (null pour le titulaire)')
  const { cles, erreur } = await clesTextDuBien(sb, compte, bien)
  if (erreur) throw new Error('Clés du logement illisibles')
  if (!cles.length) return []
  const { data, error } = await sb.from('property_locks')
    .select('id, role, locks(id, label, brand, seam_device_id, user_id)')
    .eq('user_id', compte)
    .in('property_id', cles)
    .limit(50)
  if (error) throw new Error('Serrures du logement illisibles : ' + error.message)
  const vues = new Map()
  for (const l of data || []) {
    const k = l.locks
    if (!k || !k.id || vues.has(String(k.id))) continue
    // ⚠ LA SERRURE ELLE-MÊME DOIT ÊTRE DU COMPTE, pas seulement la ligne de lien
    // (constat 1 de la relecture 1) : `property_locks` ne vérifie pas que
    // `lock_id` désigne une serrure de ce compte. Une serrure sans propriétaire
    // ne passe pas non plus — elle n'appartient à personne qu'on puisse nommer.
    if (String(k.user_id || '') !== String(compte)) continue
    vues.set(String(k.id), {
      id: String(k.id),
      nom: k.label || null,
      marque: k.brand || null,
      role: l.role || null,
      appareil: k.seam_device_id || null
    })
  }
  if (perimetre === null || !vues.size) return [...vues.values()]
  if (!Array.isArray(perimetre) || !perimetre.length) return []
  // Les clés du logement LUI-MÊME comptent dans le périmètre (relecture 2,
  // constat 3) : la garde l'y a vérifié par son UUID et sa référence, mais le
  // périmètre stocké ne porte pas la clé cible d'une migration — une serrure
  // rattachée sous cette clé était jugée « ailleurs ».
  const permis = new Set([...perimetre.map(String), ...cles.map(String)])
  // ⚠ AUCUN FILTRE PAR `user_id` ICI (relecture 2, constat 2) : la serrure est
  // déjà prouvée du compte. Un rattachement ancien dont `user_id` est vide ou
  // différent est un rattachement quand même — l'ignorer ouvrait la porte.
  const { data: tous, error: eTous } = await sb.from('property_locks')
    .select('lock_id, property_id')
    .in('lock_id', [...vues.keys()])
    .limit(BORNE_RATTACHEMENTS)
  if (eTous) throw new Error('Rattachements des serrures illisibles : ' + eTous.message)
  // Une borne atteinte coupe du côté dangereux (les lignes manquantes ne
  // compteraient pas) : on refuse plutôt (règle 6 du dépôt, constat 4).
  if ((tous || []).length >= BORNE_RATTACHEMENTS) throw new Error('Rattachements des serrures : borne atteinte')
  const hors = new Set((tous || []).filter(l => !permis.has(String(l.property_id))).map(l => String(l.lock_id)))
  return [...vues.values()].filter(s => !hors.has(s.id))
}

// L'état d'un appareil, tel que l'écran le dit. `hors_ligne` : la serrure ne
// sait pas recevoir de code à distance — ses codes sont calculés, et ne se
// modifient ni ne se suppriment (Igloohome, notre configuration réelle).
function etatDe (statut) {
  if (!statut) return null
  const caps = (statut.raw && statut.raw.capabilities_supported) || []
  return {
    verrouillee: statut.is_locked == null ? null : statut.is_locked === true,
    batterie: statut.battery_level == null ? null : Number(statut.battery_level),
    hors_ligne: !caps.includes('online_access_codes')
  }
}

function codeDe (c) {
  return {
    id: c.access_code_id,
    nom: c.name || null,
    code: c.code || null,
    debut: c.starts_at || null,
    fin: c.ends_at || null,
    hors_ligne: c.is_offline_access_code === true,
    statut: c.status || null
  }
}

/**
 * Les serrures du logement, chacune avec son état et ses codes, lus chez Seam
 * EN PARALLÈLE. Une serrure illisible chez Seam ne prive pas les autres : elle
 * porte `erreur: true`, et l'écran le dit.
 * @returns {Promise<{ serrures: Array, appelsSeam: number }>}
 */
async function lireLeLogement ({ sb, compte, bien, apiKey, fournisseur = seam, perimetre }) {
  const serrures = await serruresDuLogement(sb, compte, bien, { perimetre })
  let appelsSeam = 0
  const lues = await Promise.all(serrures.map(async (s) => {
    const base = { id: s.id, nom: s.nom, marque: s.marque, role: s.role }
    if (!s.appareil) return { ...base, etat: null, codes: [], erreur: 'sans_appareil' }
    appelsSeam += 2
    try {
      const [statut, codes] = await Promise.all([
        fournisseur.getStatus({ seamDeviceId: s.appareil, apiKey }),
        fournisseur.listCodes({ seamDeviceId: s.appareil, apiKey })
      ])
      return { ...base, etat: etatDe(statut), codes: (codes || []).map(codeDe), erreur: null }
    } catch (e) {
      console.error('[serrures] lecture Seam', e.message)
      return { ...base, etat: null, codes: null, erreur: 'seam' }
    }
  }))
  return { serrures: lues, appelsSeam }
}

// La serrure demandée, PARMI CELLES DU LOGEMENT, et son appareil.
async function serrureDuLogement ({ sb, compte, bien, serrure, perimetre }) {
  const toutes = await serruresDuLogement(sb, compte, bien, { perimetre })
  const s = toutes.find(x => x.id === String(serrure || ''))
  if (!s) return { refus: 404, error: 'Cette serrure n\'est pas celle de ce logement' }
  if (!s.appareil) return { refus: 409, error: 'Cette serrure n\'est reliée à aucun appareil' }
  return { serrure: s }
}

const MAX_NOM = 60
const MAX_JOURS = 366

// Les champs d'un code demandé, refusés en clair plutôt que transmis à Seam.
function champsDuCode ({ voyageur, debut, fin }, maintenant = Date.now()) {
  const nom = String(voyageur == null ? '' : voyageur).trim().slice(0, MAX_NOM) || 'Voyageur'
  const d = new Date(debut)
  const f = new Date(fin)
  if (!debut || !fin || isNaN(d.getTime()) || isNaN(f.getTime())) return { refus: 'dates_invalides' }
  if (f.getTime() <= d.getTime()) return { refus: 'fin_avant_debut' }
  if (f.getTime() <= maintenant) return { refus: 'fin_passee' }
  if ((f.getTime() - d.getTime()) > MAX_JOURS * 86400000) return { refus: 'trop_long' }
  return { nom, debut: d.toISOString(), fin: f.toISOString() }
}

const attendre = (ms) => new Promise(r => setTimeout(r, ms))

/**
 * Génère un code sur la serrure du logement. Le code d'une serrure hors ligne
 * (Igloohome) se calcule chez Seam en quelques secondes à quelques dizaines :
 * on l'attend au plus deux fois (2 s puis 3 s), et sinon on rend le code SANS
 * son numéro — la liste le montrera quand Seam l'aura calculé. Attendre 40 s
 * comme le cron dépasserait la durée d'une requête.
 */
async function genererCode ({ sb, compte, bien, serrure, voyageur, debut, fin, apiKey, fournisseur = seam, pause = attendre, perimetre }) {
  const champs = champsDuCode({ voyageur, debut, fin })
  if (champs.refus) return { refus: 400, error: champs.refus }
  const trouvee = await serrureDuLogement({ sb, compte, bien, serrure, perimetre })
  if (trouvee.refus) return trouvee
  const cree = await fournisseur.generateCode({
    seamDeviceId: trouvee.serrure.appareil, guestName: champs.nom,
    startsAt: champs.debut, endsAt: champs.fin, apiKey, pollForPin: false
  })
  let numero = cree.code || null
  for (const ms of [2000, 3000]) {
    if (numero) break
    await pause(ms)
    try {
      const c = await fournisseur.getCode({ seamCodeId: cree.seam_code_id, apiKey })
      numero = (c && c.code) || null
    } catch (e) { console.error('[serrures] relecture du code', e.message) }
  }
  return { code: { id: cree.seam_code_id, nom: champs.nom, code: numero, debut: champs.debut, fin: champs.fin } }
}

/**
 * Supprime un code — seulement s'il est bien sur l'appareil de la serrure du
 * logement, et s'il n'est pas hors ligne (un code calculé ne se supprime pas :
 * il expire à sa date de fin).
 */
async function supprimerCode ({ sb, compte, bien, serrure, code, apiKey, fournisseur = seam, perimetre }) {
  if (!code) return { refus: 400, error: 'code requis' }
  const trouvee = await serrureDuLogement({ sb, compte, bien, serrure, perimetre })
  if (trouvee.refus) return trouvee
  // ⚠ « JE NE SAIS PAS » N'EST PAS « NON » (constat 5) : seul un 404 de Seam
  // dit que le code n'existe pas. Une panne se dit comme une panne (503).
  let lu = null
  try {
    lu = await fournisseur.getCode({ seamCodeId: String(code), apiKey })
  } catch (e) {
    if (e && e.status === 404) lu = null
    else { console.error('[serrures] lecture du code avant suppression', e && e.message); return { refus: 503, error: 'seam' } }
  }
  if (!lu || String(lu.device_id) !== String(trouvee.serrure.appareil)) {
    return { refus: 404, error: 'Ce code n\'est pas sur cette serrure' }
  }
  if (lu.is_offline_access_code === true) return { refus: 409, error: 'hors_ligne' }
  await fournisseur.deleteCode({ seamCodeId: String(code), apiKey })
  return { supprime: true }
}

module.exports = { serruresDuLogement, lireLeLogement, genererCode, supprimerCode, champsDuCode, etatDe, codeDe }

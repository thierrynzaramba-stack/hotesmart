// lib/cleaning/menage-fait.js — LE writer de « ce ménage est fait ».
//
// ⚠ UN SEUL WRITER PAR DOMAINE (règle du dépôt). Deux portes mènent ici, et
// elles n'ont rien d'autre en commun que l'écriture :
//   - la PWA de la prestataire (`api/menages-public.js`, jeton + ses gardes
//     de porteuse, de fenêtre et de périmètre) ;
//   - l'écran de l'hôte (`api/menages.js`, session + `menages: write`).
// Les GARDES restent chez l'appelant — elles ne se ressemblent pas. Ce qui se
// partage, c'est le geste : la ligne `menage_done` et la remise à jour de
// `property_status`. Recopier ce geste aurait fait diverger les deux chemins
// à la première correction (écart D1 de docs/specs/inventaire-menages.md :
// l'écran de l'hôte ne marquait QUE dans son navigateur).
//
// ⚠ IDEMPOTENT. La file hors ligne de la PWA rejoue, l'hôte double-clique :
// marquer deux fois ne doit rien casser et ne rien dupliquer (la contrainte
// unique porte sur user_id + property_id + booking_id + departure_date).

const { markReady } = require('../cron-property-status')
const { estMenageDeLHote, PREFIXE } = require('./menage-hote')

// `parToken` : le jeton de la prestataire quand c'est elle qui marque, `null`
// quand c'est l'hôte depuis son écran. ⚠ CETTE COLONNE EST UNE TRACE : elle
// seule distingue « marqué par la personne qui l'a fait » d'un geste de
// l'hôte (ou d'un rattrapage d'historique). Ne jamais y mettre autre chose.
//
// `majStatut` : faut-il dire que LE LOGEMENT EST PRÊT MAINTENANT ?
// ⚠ `markReady` ne note pas « un ménage a eu lieu » : il écrit
// `status: 'ready'` ET `current_booking_id: null`, c'est-à-dire « le bien est
// libre et propre, à l'instant ». Vrai quand la prestataire sort du logement ;
// FAUX quand on régularise un ménage d'il y a trois semaines — l'accueil
// annoncerait « prêt » pendant un séjour en cours, et `defaireFait` ne sait
// pas défaire ça (revue de 7f79406). L'appelant tranche ; le défaut est NON.
//
// Rend `{ ok, insere }` : `insere` dit si la ligne est VRAIMENT née de ce
// geste. Sans lui, l'écran proposait « Annuler » sur un upsert sans effet —
// et l'annulation supprimait la ligne que la prestataire avait posée.
async function marquerFait (sb, { userId, propertyId, bookingId, departureDate,
                                  parToken = null, majStatut = false }) {
  const { data, error } = await sb.from('menage_done').upsert({
    user_id: userId,
    property_id: String(propertyId),
    booking_id: String(bookingId),
    departure_date: departureDate,
    done_by_token: parToken
  }, { onConflict: 'user_id,property_id,booking_id,departure_date', ignoreDuplicates: true })
    .select('id')
  if (error) return { ok: false, message: error.message }
  const insere = Array.isArray(data) && data.length > 0

  // ⚠ UN MENAGE DE L'HOTE N'ECRIT JAMAIS `property_status` (spec
  // menage-sans-reservation §3.9), quel que soit l'appelant. `markReady` pose
  // `last_menage_at`, que la garde du code d'arrivee compare au depart
  // precedent : un « supplementaire » fait le jour d'un depart, avant le menage
  // de depart, ferait partir le code sans que le logement soit fait. Et un
  // « supplementaire » fait pendant un long sejour annoncerait « pret » sur un
  // logement occupe. La garde est ICI, pas chez les deux appelants : un
  // troisieme appelant n'aurait pas a y penser.
  if (majStatut && !estMenageDeLHote(bookingId)) {
    // ⚠ `property_status` NE BLOQUE PAS. La ligne `menage_done` est la vérité ;
    // celle-ci n'en est qu'un reflet pour l'écran d'accueil. Une panne ici ne
    // doit pas faire croire à la prestataire que son geste n'a pas pris —
    // mais elle doit SE VOIR : l'appelant reçoit `statutMaj`.
    try {
      await markReady(userId, String(propertyId))
      return { ok: true, insere, statutMaj: true }
    } catch (e) {
      console.error('[menage-fait] markReady echec', e.message)
      return { ok: true, insere, statutMaj: false }
    }
  }
  return { ok: true, insere, statutMaj: false }
}

async function defaireFait (sb, { userId, propertyId, bookingId, departureDate }) {
  const { error } = await sb.from('menage_done').delete()
    .eq('user_id', userId)
    .eq('property_id', String(propertyId))
    .eq('booking_id', String(bookingId))
    .eq('departure_date', departureDate)
  if (error) return { ok: false, message: error.message }

  // ⚠ UN MENAGE DE L'HOTE N'A JAMAIS ECRIT `property_status` (voir
  // `marquerFait`) : le defaire n'a rien a y recaler.
  if (estMenageDeLHote(bookingId)) return { ok: true }

  // On recale `last_menage_at` sur le ménage fait le plus récent qui RESTE.
  // ⚠ S'il n'en reste aucun, on NE TOUCHE À RIEN : cette date peut venir
  // d'ailleurs (cron, état ancien), et l'effacer aveuglément perdrait une
  // information qu'on ne sait pas reconstruire.
  // ⚠ PARMI LES MENAGES DE RESERVATION SEULEMENT : un menage de l'hote fait
  // apres le dernier depart remettrait dans `last_menage_at` exactement la
  // date que `marquerFait` refuse d'y ecrire.
  const { data: dernier } = await sb.from('menage_done')
    .select('done_at')
    .eq('user_id', userId).eq('property_id', String(propertyId))
    .not('booking_id', 'like', `${PREFIXE}%`)
    .order('done_at', { ascending: false }).limit(1).maybeSingle()
  if (dernier) {
    await sb.from('property_status')
      .update({ last_menage_at: dernier.done_at, updated_at: new Date().toISOString() })
      .eq('user_id', userId).eq('property_id', String(propertyId))
  }
  return { ok: true }
}

module.exports = { marquerFait, defaireFait }

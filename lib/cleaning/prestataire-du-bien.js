// lib/cleaning/prestataire-du-bien.js — la personne a qui l'on CONFIE un menage
// sans reservation, verifiee pour ce logement.
//
// Deux appelants, une seule regle : l'hote qui ajoute ou reconfie un menage
// (`api/menages.js`, « Ajouter un menage ») et le placement des blocs
// periodiques « a part » (`lib/cleaning/periodiques.js`), qui cree un menage
// « Periodique » pour la personne du reglage. La regle vivait dans l'endpoint ;
// recopiee dans le module, elle aurait diverge a la premiere correction.
//
// ⚠ SON LIEN DOIT COUVRIR LE BIEN : la page de la prestataire ne lit que les
// biens de son lien. Un menage confie a quelqu'un dont le lien ne couvre pas
// le logement serait invisible pour elle — personne ne le ferait.
//
// Rend `{ prof }`, `{ refus: '<texte pour l'hote>' }` ou `{ erreur: true }`.

async function prestataireDuBien (db, userId, providerId, propertyId) {
  const { data: prof, error: eProf } = await db.from('profiles')
    .select('id, first_name, active, pwa_token').eq('id', String(providerId))
    .eq('account_user_id', userId).eq('access_mode', 'lien').maybeSingle()
  if (eProf) {
    console.error('[menages] menage de l hote : verification profil echec', eProf.message)
    return { erreur: true }
  }
  if (!prof) return { refus: 'Prestataire inconnu' }
  if (prof.active === false) return { refus: 'Ce prestataire est désactivé' }
  const sansAcces = `${prof.first_name || 'Cette personne'} n'a pas accès à ce logement sur sa page.`
  if (!prof.pwa_token) return { refus: sansAcces }
  const { data: pt, error: ePt } = await db.from('public_tokens')
    .select('property_ids').eq('user_id', userId).eq('token', prof.pwa_token).maybeSingle()
  if (ePt) {
    console.error('[menages] menage de l hote : lecture du lien echec', ePt.message)
    return { erreur: true }
  }
  if (!pt) return { refus: sansAcces }
  const ids = Array.isArray(pt.property_ids) ? pt.property_ids.map(String) : []
  if (ids.length && !ids.includes(String(propertyId))) return { refus: sansAcces }
  return { prof }
}

module.exports = { prestataireDuBien }

// shared/reglages-assistant.js — l'assistant de connexion des plateformes,
// CHARGÉ À LA DEMANDE par Réglages › Connexions (spec-reglages-v5.md §11, Q6).
//
// Il n'est utile que si l'adresse porte `?bien=` (venue de la fiche d'un
// logement) ou `?airbnb_return=1` (retour de secours de la connexion Airbnb).
// L'importer en tête de page le ferait télécharger à chaque ouverture des
// Réglages, avec ses trois fenêtres et leurs dépendances.
export async function chargerAssistant () {
  const [connexions, airbnb] = await Promise.all([
    import('/components/connexions.js'),
    import('/components/airbnb-connect.js')
  ])
  return { openConnexions: connexions.openConnexions, bootstrapAirbnbReturn: airbnb.bootstrapAirbnbReturn }
}

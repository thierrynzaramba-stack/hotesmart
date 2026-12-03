// lib/cleaning/menage-perdants.js — QUI PERD un ménage, et est-il À VENIR ?
// PWA lot 3, étape 4 (spec docs/specs/spec-pwa-lot3-prestataires.md §5, §7.7,
// §7.8 ; KB docs/kb/pwa.md §13). Utilisé par le moteur (annulation,
// lib/cleaning/sync-menages-entite.js) et par les gestes de l'hôte
// (api/menages.js), qui préviennent celles qui perdent un ménage.
//
// ⚠ UN MODULE À PART, SANS DÉPENDANCE : les tests qui remplacent
// `notifier-prestataire` par un double n'emportent pas ces règles avec lui.

// Le jour de calendrier À PARIS d'un instant, en `AAAA-MM-JJ`.
function jourDeParis (instant) {
  return new Date(instant).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
}

// Celles qui ont un rôle sur ce ménage : sa porteuse, et celles à qui il est
// proposé (le tour `proposee_a`, et l'ancien champ `offered_to`).
function participants (m) {
  const ids = []
  if (m && m.provider_id) ids.push(String(m.provider_id))
  if (m && Array.isArray(m.proposee_a)) for (const x of m.proposee_a) if (x) ids.push(String(x))
  if (m && m.offered_to) ids.push(String(m.offered_to))
  return [...new Set(ids)]
}

// Qui PERD le ménage entre deux états : les participantes d'avant qui ne le
// sont plus après. Celle qui le reçoit ou le garde n'en fait jamais partie.
// Pour une annulation, `apres` est vide : toutes le perdent.
function perdants (avant, apres) {
  const restent = new Set(participants(apres))
  return participants(avant).filter(id => !restent.has(id))
}

// Un ménage À VENIR : départ aujourd'hui ou plus tard, à Paris. Un ménage passé,
// annulé ou retiré par une correction de l'historique, ne réveille personne.
function aVenir (departureDate, maintenant = Date.now()) {
  const d = String(departureDate || '')
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= jourDeParis(maintenant)
}

// L'instant (ms) où commence le jour `AAAA-MM-JJ` À PARIS : minuit, heure
// d'été comme d'hiver. NaN pour une date illisible.
// ⚠ DÉPLACÉ ICI depuis api/menages-public.js (lot menages-passes-et-annules,
// 2 décembre 2026) : le moteur en a besoin pour borner une proposition à la fin
// du jour de départ (`echeanceOffre`), et une seconde copie aurait fini par
// diverger de la première.
function minuitParis (jour) {
  const commeUTC = Date.parse(`${jour}T00:00:00Z`)
  if (!Number.isFinite(commeUTC)) return NaN
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
  const p = {}
  for (const part of fmt.formatToParts(new Date(commeUTC))) p[part.type] = part.value
  const heureParis = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}Z`)
  return commeUTC - (heureParis - commeUTC)
}

module.exports = { jourDeParis, participants, perdants, aVenir, minuitParis }

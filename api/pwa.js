// api/pwa.js — HôteSmart installable (PWA lot 1). KB : docs/kb/pwa.md
//
//   GET /manifest.webmanifest  → /api/pwa?f=manifest   (rewrite vercel.json)
//   GET /sw.js                 → /api/pwa?f=sw         (rewrite vercel.json)
//   GET /.well-known/assetlinks.json → /api/pwa?f=assetlinks (PWA lot 5 :
//       le lien entre l'application Android du Play Store et le site)
//
// Le service worker est le modèle shared/pwa/service-worker.js, avec le SHA
// du déploiement injecté (lib/pwa.js) : chaque déploiement en produit un
// nouveau, et c'est ce qui purge le cache de l'ancien sur les téléphones.
//
// ⚠ PUBLIC PAR NATURE, ET C'EST POUR ÇA QU'IL N'A PAS DE GARDE. Ce qu'il sert
// est identique pour tout le monde et ne dit rien d'aucun compte : le nom de
// l'application, ses couleurs (lues dans shared/theme.css), ses icônes, et —
// pour l'application Android — son paquet et les empreintes PUBLIQUES des
// certificats de Google qui la signent. Il est recensé comme tel dans
// tests/cache-prive-endpoints.test.js.
//
// ⚠ POURQUOI UNE FONCTION ET PAS UN FICHIER STATIQUE : les couleurs viennent
// de theme.css, seul fichier du dépôt qui porte des hexas. Un manifeste
// statique en serait une COPIE, et deux copies divergent. Même raison pour
// assetlinks : le paquet vit déjà en deux copies (lib/pwa.js et
// shared/app-android.js, que tests/pwa-assetlinks.test.js compare) et les
// empreintes n'existent que dans lib/pwa.js ; un fichier statique sous
// .well-known serait une copie de plus à tenir à jour.
const { manifeste, serviceWorker, versionDuDeploiement, assetLinks } = require('../lib/pwa')

// Navigateur : revalide toujours. CDN Vercel : une heure — sa clé de cache
// inclut l'URL unique du DÉPLOIEMENT (doc Vercel « Cache keys »), donc un
// nouveau déploiement ne relit jamais la réponse de l'ancien ; l'heure ne
// borne que le nombre d'appels de la fonction.
// ⚠ LA VALEUR EST ÉCRITE EN CLAIR, DANS UN SEUL setHeader, ET C'EST VOULU :
// tests/cache-prive-endpoints.test.js cherche la valeur littérale de chaque
// `Cache-Control` public. Passée par une constante, elle lui échappait —
// mesuré le 4 novembre 2026. Ce endpoint y est déclaré, pas caché.
function poserCachePublic (res) {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate, s-maxage=3600')
}

module.exports = async function handler (req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    res.setHeader('Cache-Control', 'no-store')
    return res.status(405).json({ error: 'methode non autorisee' })
  }
  const f = String((req.query && req.query.f) || '')
  try {
    if (f === 'manifest') {
      const corps = JSON.stringify(manifeste())
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
      poserCachePublic(res)
      return res.status(200).send(corps)
    }
    if (f === 'assetlinks') {
      // Chrome n'accepte ce fichier qu'en `application/json`, servi en 200,
      // sans redirection (spécification Digital Asset Links).
      const corps = JSON.stringify(assetLinks())
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      poserCachePublic(res)
      return res.status(200).send(corps)
    }
    if (f === 'sw') {
      const version = versionDuDeploiement()
      if (version === 'local' && process.env.VERCEL) {
        // Sur Vercel sans SHA ni identifiant de déploiement, le service worker
        // ne changerait plus d'un déploiement à l'autre : on le dit.
        console.warn('pwa: VERCEL_GIT_COMMIT_SHA et VERCEL_DEPLOYMENT_ID absents — le service worker ne suivra pas les déploiements')
      }
      const corps = serviceWorker(version)
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      poserCachePublic(res)
      return res.status(200).send(corps)
    }
    res.setHeader('Cache-Control', 'no-store')
    return res.status(404).json({ error: 'introuvable' })
  } catch (e) {
    // Un theme.css illisible ou une couleur non résolue : on le dit dans les
    // journaux et on ne met surtout pas une réponse fautive en cache.
    console.error('pwa:', e.message)
    res.setHeader('Cache-Control', 'no-store')
    return res.status(500).json({ error: 'pwa indisponible' })
  }
}

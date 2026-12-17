# Reviews du lot « SEO lot 1 » — trace

- **Arbre** : `/home/claude/hotesmart`
- **Branche** : `seo-lot1`, partie de `main` à `d40974f7922cb0119a29bbdba82df3d2c3dfb13f`
- **Une review**, sans constat de sécurité ni bloquant (CLAUDE.md, « une review par
  commit ») : le constat mineur utile est corrigé sans nouvelle review.

## Review 1 — le lot entier

- **Plage** : `d40974f7922cb0119a29bbdba82df3d2c3dfb13f..ece600cf1928162dfcbfba648bb78a0ecabe2da1`
  (6 fichiers). Le rapport nomme cet arbre, cette branche et ce `HEAD`, et déclare
  n'avoir rien modifié.
- **Contrôle des fichiers cités** : `git diff --name-only` de la plage rend
  `index.html`, `pages/guide.html`, `public/og-hotesmart.png`, `robots.txt`,
  `sitemap.xml`, `vercel.json`. Fichiers cités par le rapport : `index.html`,
  `vercel.json`, `pages/guide.html`, `robots.txt`, `sitemap.xml`,
  `public/og-hotesmart.png` — **tous dans la plage**. Mentionné sans constat :
  `tests/accueil-rapide.test.js` (dépendance, non modifié). Mentionné comme
  cible : `public/logo.svg` et `apple-touch-icon.png` (non modifiés).
- **Constats de sécurité : 0. Bloquants : 0.**

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | `"logo"` du JSON-LD Organization pointe vers `public/logo.svg`, fichier de 0 octet (blob `e69de29`) | mineur | **corrigé** : `https://www.hotesmart.com/apple-touch-icon.png` (PNG 180×180), commit `e6810ca17a6ac6b46defdbbf5ac2a1f910418c7a` |
| 2 | règles `X-Robots-Tag` de `vercel.json` correctes ; `public/og-hotesmart.png` en noindex (sans effet sur l'Open Graph) ; casse `/Guide` sans gravité (canonical) | mineur | **accepté**, sans changement |
| 3 | la redirection `hotesmart.com` → `www` n'est pas dans `vercel.json` | mineur | **vérifié hors code** le 17 déc. 2026 : `https://hotesmart.com/guide` aboutit sur `https://www.hotesmart.com/guide` |
| 4 | guide sans JSON-LD ; « : » du titre sans espace insécable | mineur | **accepté** (périmètre demandé ; cosmétique) |

## Rapport tel quel

```
J'ai relu l'arbre /home/claude/hotesmart, branche seo-lot1, HEAD ece600cf1928162dfcbfba648bb78a0ecabe2da1, sur la plage d40974f7922cb0119a29bbdba82df3d2c3dfb13f..ece600cf1928162dfcbfba648bb78a0ecabe2da1. Je n'ai rien modifié.

`git diff --name-only` :
- index.html
- pages/guide.html
- public/og-hotesmart.png
- robots.txt
- sitemap.xml
- vercel.json

Je n'ai trouvé aucun constat de sécurité ni de constat bloquant.

**Constats**

1. **Mineur, presque bloquant pour le JSON-LD — index.html:806.** `"logo": "https://www.hotesmart.com/public/logo.svg"` pointe vers un fichier vide : le blob est `e69de29`, celui d'un fichier de 0 octet. Google ignorera ce logo ou signalera une erreur. Il faut viser un vrai PNG carré de 112 px minimum. Google n'accepte pas bien le SVG pour le logo d'une Organization.

2. **Mineur — vercel.json:242-248.** Les règles d'en-têtes sont correctes :
   - `/` n'est pas touché, parce que `.+` exige au moins un caractère.
   - `/guide` est exclu par `guide$`.
   - Vercel compare les en-têtes au chemin d'origine, avant les rewrites. Donc `/login`, `/calendrier`, `/book/:token`, `/offrir/…`, `/bon` et `/utiliser/…` reçoivent bien `noindex` et restent visitables, car robots.txt ne bloque que `/api/`.
   - `/pages/guide` et `/index.html` reçoivent `noindex`. C'est voulu, puisque la canonical renvoie vers `/` et `/guide`.
   - La deuxième règle (`missing` sur l'hôte www) met en `noindex` le staging, les previews et `hotesmart.vercel.app`. Ce dernier est de toute façon redirigé (lignes 254-255).

   Deux remarques seulement :
   - `public/og-hotesmart.png` reçoit `noindex`. Ça n'a aucun effet sur l'Open Graph, mais l'image ne sera pas indexée dans Google Images. C'est acceptable.
   - Une URL avec une autre casse (`/Guide`) n'est indexable que si Vercel compare sans tenir compte de la casse. Sans gravité, puisque la canonical tranche.

3. **Mineur — redirection hotesmart.com → www.** vercel.json ne la porte pas. Seule `hotesmart.vercel.app` y figure. Il faut vérifier dans Vercel (Domains) que l'apex est réglé en « Redirect to www.hotesmart.com » avec un code 301 ou 308.

4. **Mineur — pages/guide.html.** Le guide n'a pas de JSON-LD, ce qui correspond au périmètre demandé.
   - Ponctuation : le « : » du titre est sans espace insécable. C'est cosmétique.
   - Les attributs ne contiennent ni guillemets ni apostrophes non échappés.

**Ce qui est conforme**

- **index.html** :
  - Le premier `<script>` (ligne 39) est toujours la sonde de redirection. Les deux blocs JSON-LD sont ajoutés à la fin du `<head>` (806-807), et aucun code de la page n'est modifié.
  - Le JSON-LD est valide : Organization avec `@id`, SoftwareApplication avec un `offers` de type Offer (prix en chaîne, devise EUR) et un `publisher` qui renvoie vers l'Organization.
  - Le titre fait moins de 60 caractères et la description moins de 155.
  - La canonical, l'Open Graph et la Twitter Card sont cohérents. L'image fait bien 1200×630.
- **robots.txt** : il ne bloque que `/api/` et pointe vers le sitemap.
- **sitemap.xml** : il est valide et ne contient que `/` et `/guide`.
- **Régression** : je n'en vois aucune, la logique métier n'est pas touchée.
```

## Correctif

- `e6810ca17a6ac6b46defdbbf5ac2a1f910418c7a` — logo du JSON-LD Organization sur
  `apple-touch-icon.png` (constat 1). Une ligne de `index.html`, sans nouvelle
  review (mineur, CLAUDE.md « une review par commit »).

## Tests

Suite complète sur `ece600cf1928162dfcbfba648bb78a0ecabe2da1` : 11335 tests,
3 rouges dus au clone superficiel (`git show 4dada3e^:…` et
`git diff 7a9ae46d…` sans historique), verts après `git fetch --depth=3000` :
**0 rouge**.

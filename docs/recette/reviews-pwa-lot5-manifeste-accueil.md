# Review du lot « l'accueil public annonce le manifeste » (PWA lot 5)

Motif du lot : PWABuilder, qui fabrique l'application Android du Play Store
(décision Q11), arrive sans session et ne trouvait aucun manifeste — seul
`shared/nav.js` le pose, sur les écrans connectés.

## Review 1 — 15 décembre 2026

- Arbre : `/home/claude/hs-manif` ; branche `pwa-lot-5-manifeste-accueil` ;
  plage : `f54262c3..814b7cee163fd22a1beb8135f0889ab1590d62c1`
  (2 fichiers : `index.html`, `tests/pwa-manifeste-accueil.test.js`).
- Contrôle de l'arbre : la review dit avoir lu cet arbre et ce SHA ; les deux
  fichiers cités comme lieu d'un constat sont dans la plage. `pages/login.html`,
  `lib/pwa.js`, `shared/pwa/service-worker.js` et `tests/pwa-nav.test.js` sont
  cités « hors du diff », comme contexte.
- **Aucun constat de sécurité, aucun constat bloquant** : ses constats se
  corrigent sans nouvelle review (règle « une review par commit »).

Copiée telle quelle :

> Arbre lu : `/home/claude/hs-manif`. Branche `pwa-lot-5-manifeste-accueil`. SHA de tête constaté : `814b7cee163fd22a1beb8135f0889ab1590d62c1`. Plage relue : `f54262c3..814b7cee`. Le diff ne contient que deux fichiers, `index.html` et `tests/pwa-manifeste-accueil.test.js`.
>
> **Verdict : aucun constat de sécurité, aucun constat bloquant.** Il y a deux constats mineurs, dont un optionnel.
>
> ## Ce que j'ai mesuré
> - **Tests** : `node --test tests/pwa-manifeste-accueil.test.js tests/pwa-nav.test.js tests/pwa-manifeste.test.js tests/accueil-rapide.test.js` donne 166 sur 166, 0 rouge.
> - **Contre-épreuve sur la base**, faite hors de l'arbre (dans `/tmp`, depuis `git archive f54262c3`, puis supprimée) : les tests 1 et 2 rougissent, le test 3 reste vert. C'est conforme au message du commit.
> - **Mutation** : j'ai retiré `crossorigin="use-credentials"` de `index.html` dans la copie temporaire. Le test 2 rougit, donc il n'est pas aveugle sur cet attribut.
>
> ## Constats
>
> **1. `index.html:14` — mineur, décision produit. La page d'accueil publique devient installable.**
> - Avant le lot, `/` n'avait pas de manifeste et ne pouvait pas être installée. Maintenant :
>   - **Tout visiteur dans Chrome** voit « Installer l'application » dans le menu. Avant, c'était « Ajouter à l'écran d'accueil », un simple raccourci vers `/`. Depuis Chrome 108 sur mobile, ce choix n'exige plus de service worker ([Chrome, critères d'installation](https://developer.chrome.com/blog/update-install-criteria)). Un prospect qui installe obtient « HôteSmart », qui s'ouvre sur `/dashboard`, puis sur la connexion.
>   - **Un hôte déconnecté** qui a déjà ouvert un écran V5 a encore le service worker `/sw.js` (portée `/`, gestionnaire de requêtes à `shared/pwa/service-worker.js:203`). Ce service worker contrôle `/`, donc l'accueil remplit tous les critères de l'invite automatique : bandeau d'installation sur Android, événement `beforeinstallprompt`. Cette invite peut donc apparaître sur la page commerciale.
> - **Correction** : accepter, ce qui est probablement voulu. Sinon, ajouter dans `index.html` `addEventListener('beforeinstallprompt', e => e.preventDefault())`. L'invite automatique disparaît, le menu reste, et PWABuilder n'est pas touché.
>
> **2. `tests/pwa-manifeste-accueil.test.js:52-58` (et la ligne 12 de l'en-tête) — mineur, optionnel. Le test 3 fait doublon.**
> - Il refait plus faiblement `tests/pwa-manifeste.test.js:132-139` : il accepte aussi une entrée dans `redirects`, compare par expression régulière au lieu d'une égalité, et ne vérifie pas qu'un fichier statique masque la route.
> - Il est vert sur `main` : il ne prouve rien de ce lot.
> - **Correction** : le retirer, ou le remplacer par un renvoi en commentaire vers `pwa-manifeste.test.js`.
>
> ## Points vérifiés, sans constat
> - **Script de redirection** : la balise est placée avant la sonde synchrone. `tests/accueil-rapide.test.js` cherche le premier `<script` avant `<style>` et passe. Le nouveau commentaire ne contient ni `<script` ni `<style>`. Le navigateur ne charge pas le manifeste à la lecture de la page, mais à la demande, après le chargement. Un visiteur connecté part donc avant toute requête, et au pire elle pèse 572 octets.
> - **`<meta charset>`** reste en ligne 4, avant l'insertion.
> - **`crossorigin="use-credentials"`** : sur le même domaine, cela n'impose aucune contrainte. Sur staging protégé par Vercel, l'attribut fait envoyer le cookie de protection, et c'est ce qui évite un refus (401). En production, il ne gêne pas.
> - **Cache et en-têtes** du manifeste (`api/pwa.js:29`, `public, max-age=0, must-revalidate, s-maxage=3600`, type `application/manifest+json`) : rien ne dépend d'un compte, aucun défaut.
> - **Tests 1 et 2** : jsdom place les balises dans le `<head>` comme un navigateur. Le test 2 lit la balise en exécutant `nav.js`, et `nav.js` est lui-même figé par `tests/pwa-nav.test.js:51,63`. La couverture est correcte.
>
> ## Hors du diff, à signaler seulement
> - **`pages/login.html`** n'a toujours pas de manifeste. Si on donne `/login` ou `/dashboard` à PWABuilder, il arrive sans session sur la connexion et ne trouve rien. Il faut lui donner l'adresse racine, `https://www.hotesmart.com/`.
> - **Service worker absent sur `/`.** PWABuilder ouvre la page dans un navigateur neuf : il ne verra aucun service worker. Je n'ai pas pu établir si c'est bloquant pour le paquet Android ; il faut le lire sur son premier rapport. Si c'est marqué en rouge, la réponse sort du lot, car `tests/pwa-nav.test.js:103-121` limite les pages qui enregistrent un service worker à `apps/menages/public.html` et `shared/nav.js`.
> - **Une fois l'application publiée**, Chrome Android continuera de proposer l'installation de la version web à côté de l'application du Play Store. C'est déjà le cas sur les écrans connectés, et ce lot l'étend à l'accueil. Ajouter `related_applications` et `prefer_related_applications` dans `lib/pwa.js` renverrait vers le Play Store. C'est à étudier et à trancher par Thierry.
>
> Je n'ai modifié, commité ni poussé aucun fichier.

## Suite donnée

- **Constat 2** : test 3 retiré, remplacé par un renvoi vers
  `tests/pwa-manifeste.test.js`, qui tient déjà la route.
- **Constat 1** : décision produit de Thierry, 15 décembre 2026 : « oui on
  laisse » — l'invite d'installation reste sur la page d'accueil. Aucun
  changement de code.
- **Hors du diff** : `related_applications` posé à Thierry pour plus tard ;
  PWABuilder sera lancé sur l'adresse racine.

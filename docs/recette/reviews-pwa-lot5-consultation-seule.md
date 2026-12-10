# Reviews du lot « consultation seule dans l'application Android » (PWA lot 5)

Spec : `docs/specs/spec-pwa-lot5-play-store.md` (branche
`pwa-lot-5-play-store-spec`), décision Q3 et §4 point 2.

## Review 1 — 10 décembre 2026

- Arbre : `/home/claude/hs-consult` ; branche `pwa-lot-5-consultation-seule` ;
  plage : `a4afec8b9ac4c95b4ccc2fa423e520508264bf77..e14c643a08acb0d941c35a1e6a62350d053cae00`
  (5 fichiers).
- Contrôle de l'arbre : la review dit avoir lu cet arbre et ce SHA ; chaque
  fichier cité comme lieu d'un défaut est dans la plage
  (`pages/abonnement.html`, `components/onboarding-banner.js`,
  `tests/app-android.test.js`). `pages/onboarding.html` est cité « hors du
  diff », comme contexte.
- **Aucun constat de sécurité** : ses constats se corrigent sans nouvelle
  review (règle « une review par commit »).

Copiée telle quelle :

> **Arbre lu :** `/home/claude/hs-consult`. **Branche :** `pwa-lot-5-consultation-seule`. **SHA de tête constaté :** `e14c643a08acb0d941c35a1e6a62350d053cae00`. **Plage relue :** `a4afec8b9ac4c95b4ccc2fa423e520508264bf77..e14c643a08acb0d941c35a1e6a62350d053cae00` (un seul commit). Je n'ai modifié aucun fichier.
>
> **Tests :** `tests/app-android.test.js` passe à 13/13. Les 13 fichiers de tests qui lisent les fichiers modifiés passent à 239/239. Les 26 fichiers qui parcourent `shared/`, `components/` et `pages/` passent à 688/688.
>
> Je n'ai trouvé aucun constat de sécurité.
>
> ## Constats
>
> **1. pages/abonnement.html:208 — bloquant**
> - **Défaut :** le lien « Se déconnecter » de la page appelle `sessionStorage.clear()`, ce qui efface aussi `hs_app_android`.
> - **Scénario, reproduit dans jsdom :**
>   1. Dans l'application, l'hôte ouvre ≡ → Abonnement. La phrase s'affiche, comme prévu.
>   2. Il touche « Se déconnecter ». La note passe de `'1'` à `null`.
>   3. Il se reconnecte. L'accueil a pour référent la page de connexion, donc `nav.js` ne note rien, et `estAppAndroid()` renvoie `false` jusqu'à la fermeture de l'application.
>   4. ≡ → Abonnement affiche alors les quatre offres avec leurs prix, « Démarrer mon essai gratuit » (qui appelle `create_checkout`) et « Gérer le paiement » (le portail Stripe). Le bandeau « Voir les offres » revient aussi sur les pages à barre latérale.
> - **Correction :** garder la note pendant l'effacement. Par exemple, `const app = estAppAndroid(); sessionStorage.clear(); if (app) try { sessionStorage.setItem(CLE, '1') } catch {}`. Mieux : une fonction exportée par `shared/app-android.js` qui fait ce geste, réutilisée par l'autre déconnexion qui efface tout (voir plus bas). Ajouter un test : cliquer sur `#logout-link` en mode application, puis vérifier que la note vaut toujours `'1'`.
>
> **2. pages/abonnement.html:121 — mineur**
> - **Défaut :** le sous-titre promotionnel (« Activez les modules… Essai gratuit de 15 jours sur tous les modules. ») est écrit en dur dans le HTML. Le module ne le masque qu'après trois attentes : le chargement de ses modules (dont supabase-js sur le CDN), `await exigerCompteProprePage` et `await getUser()`, qui passe par le réseau.
> - **Scénario :** dans l'application, ce texte reste visible pendant tout le chargement. Si le CDN ne répond pas, il reste affiché pour de bon. Le test ne le voit pas, parce qu'il vérifie la page une fois le module terminé.
> - **Correction :** mettre `hidden` sur ce `<p>` dans le HTML, et le révéler dans `render()`. La contre-épreuve « navigateur » (`hidden === false`) continue alors de tenir.
>
> **3. pages/abonnement.html:224-237 — mineur**
> - **Défaut :** l'application n'est reconnue (et notée) qu'après `exigerCompteProprePage` et `getUser()`.
> - **Scénario :** `/abonnement` est le premier document de l'application (lien ouvert dans l'application depuis un e-mail ou un SMS) et la session a expiré. La page renvoie vers la connexion avant d'avoir noté quoi que ce soit, et le fait est perdu pour toute la session : après connexion, `/abonnement` montre les offres.
> - **Correction :** appeler `estAppAndroid()` tout en haut du module, avant le premier `await`. Les imports sont remontés en tête par JavaScript, donc la fonction est déjà disponible. Ce même appel peut masquer le sous-titre du constat 2.
>
> **4. pages/abonnement.html:212-222 — mineur, plausible**
> - **Défaut :** les bannières de retour de Stripe s'affichent avant la vérification. `?canceled=true` affiche « Vous avez annulé le processus de paiement. Vous pouvez réessayer à tout moment. », et `?success=true` renvoie à « vos abonnements ci-dessous ».
> - **Scénario :** si l'adresse de retour de Stripe s'ouvre dans l'application (par un lien d'application Android), l'invitation à payer s'affiche au-dessus de la phrase.
> - **Correction :** vider `banners` dans `afficherConsultationSeule()`, ou faire la vérification avant ce bloc. Ajouter le cas `?canceled=true` au test.
>
> **5. components/onboarding-banner.js:65 — mineur, plausible**
> - **Défaut :** sur les pages à barre latérale, `estAppAndroid()`, et donc la mémorisation, n'est appelé que dans une seule branche : parcours d'accueil terminé, compte hors beta, et aucun retour anticipé avant. Le retour anticipé couvre le bandeau fermé, les pages `/abonnement` et `/onboarding`, et le cas où la personne n'est pas titulaire du compte.
> - **Scénario :** l'application démarre à froid sur `/settings` ou `/apps/yield` (lien d'application), avec un parcours d'accueil non terminé ou un compte beta. Rien n'est noté. La navigation suivante perd le référent, et l'application est traitée comme le navigateur pour le reste de la session.
> - **Le même trou existe** pour un démarrage à froid par un clic sur une notification (`clients.openWindow` ne donne a priori pas le référent `android-app://`). C'est à vérifier en recette sur un appareil réel ; je n'ai pas pu le mesurer.
> - **Correction :** appeler `estAppAndroid()` en toute première ligne de `renderOnboardingBanner()`, avant les retours anticipés. Toutes les pages à barre latérale noteraient alors le fait.
>
> **6. tests/app-android.test.js:191 — mineur (test)**
> - **Défaut :** l'assertion `journal.fetch` vide (« aucun appel Stripe ») ne distingue rien. Aucun clic n'est simulé, donc elle est vraie aussi dans le navigateur et contre le code d'avant. Le test rougit quand même contre le code d'avant, mais grâce à ses autres assertions.
> - **Correction :** cliquer sur tous les `button` de la page, y compris `#qty-confirm`, et vérifier que `create_checkout` n'apparaît que dans la contre-épreuve navigateur. Ou bien retirer cette assertion.
>
> ## Hors du diff : contexte, pas des constats
> - `pages/onboarding.html:1795` fait le même `sessionStorage.clear()` au « Se déconnecter » de la page d'accueil du compte. Le défaut est le même que le constat 1, et il faut le corriger avec lui.
> - `pages/onboarding.html:1407` et `:1428` affichent dans l'application « après avoir souscrit à un abonnement payant » et « activez votre essai gratuit GuestFlow AI », sans lien. C'est une décision produit pour Thierry : ces phrases comptent-elles comme un appel à acheter ?
>
> ## Points vérifiés et justes
> - **Paquet exact :** la règle reconnaît `com.hotesmart.app` et refuse `com.hotesmart.apple`. La copie dans `nav.js` est exécutée par le test, référent par référent.
> - **`sessionStorage` est le bon choix :** une TWA partage le stockage de Chrome, donc `localStorage` ferait passer les onglets du navigateur en « consultation seule ». Il ne faut pas le « corriger » dans ce sens.
> - **Ordre de chargement :** sur l'accueil, `nav.js` est un script classique ligne 427, sans aucun script avant lui, donc il s'exécute avant le module qui redirige. `/dashboard` est une réécriture côté serveur, et le référent passe.
> - **Navigateur :** aucune régression. `estAppAndroid()` y renvoie `false`, et les contre-épreuves le tiennent.

### Suite donnée

- Constats 1 à 6 : corrigés dans le commit suivant, sans nouvelle review.
- Constat 1, `pages/onboarding.html:1795` : même défaut, mais hors de l'accord
  de Thierry pour ce lot (qui couvre `/abonnement` et les Réglages) : posé à
  Thierry.
- Les phrases de `pages/onboarding.html` sur l'abonnement : question produit,
  posée à Thierry.
- Démarrage à froid par une notification : à vérifier en recette sur le
  téléphone, une fois l'application construite.

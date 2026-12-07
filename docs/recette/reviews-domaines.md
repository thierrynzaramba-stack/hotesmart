# Reviews du lot « domaines » (www.hotesmart.com)

Spec : `docs/specs/spec-domaines-hotesmart-com.md`.

## Review 1 — 7 décembre 2026

- Arbre : `/home/claude/hs-dom` ; branche `domaines-hotesmart-com` ; plage :
  diff non commité sur `4277706a09f6bb64238a43f4ef069eb7500b26b5`.
- Fichiers de la plage : `api/book-pay.js`, `api/booking-links.js`,
  `api/channel-airbnb-connect.js`, `api/membres.js`, `api/menages-public.js`,
  `api/menages.js`, `api/stripe.js`, `docs/specs/spec-domaines-hotesmart-com.md`,
  `lib/bons-cadeaux/regles.js`, `lib/cleaning/relance-validation.js`,
  `lib/cleaning/sync-menages-entite.js`, `lib/factures-voyageur.js`,
  `lib/ia/openrouter.js`, `lib/notifications/textes.js`, `lib/push/cles.js`,
  `lib/stripe-hote.js`, `tests/push-socle.test.js`, `vercel.json`,
  `lib/adresse-publique.js`, `tests/adresse-publique.test.js`.
- Contrôle de l'arbre : chaque fichier cité comme lieu d'un défaut est dans la
  plage ; `api/channel-webhook.js`, `api/channel-events.js`,
  `docs/specs/rotation-deroule.md` et `shared/i18n/i18n.modele.js` sont cités
  comme preuves, hors plage.

Copiée telle quelle :

> **1. Bloquant (décision de Thierry) : la rotation du secret de webhook n'a plus de chemin par le navigateur.** Fichiers : `vercel.json:236-241` et la spec ligne 175.
> - La règle renvoie `/pages/diagnostic` vers `www.hotesmart.com`.
> - Sur www, les étapes 4 et 8 de cette page appellent `/api/channel-webhook` et `/api/channel-events` en adresse relative, donc avec l'hôte `www.hotesmart.com`.
> - Le serveur refuse alors en 409, parce que `www.hotesmart.com` n'est pas dans `DOMAINES_APP` (`api/channel-webhook.js:444-455`, `api/channel-events.js:365-376`).
> - Or `docs/specs/rotation-deroule.md`, étapes 4 et 5, exige de faire ce geste « depuis un domaine de production ».
> - La spec affirme que « l'enregistrement du webhook dans `pages/diagnostic.html` » reste sur l'ancienne adresse : c'est faux après le renvoi.
> - Le refus est sûr (rien ne s'ouvre), mais une procédure de sécurité perd son chemin.
> - Exclure la seule page ne suffit pas : sa connexion Supabase vit sur l'origine, et `/login` est renvoyé lui aussi.
> - Deux voies possibles : accepter `www.hotesmart.com` comme hôte **appelant** tout en gardant la **cible** sur `DOMAINES_APP[0]`, ou décrire un appel direct à `hotesmart.vercel.app/api`. Toucher à `DOMAINES_APP` est une décision de sécurité.
>
> **2. Mineur (argent, à trancher) : les nouveaux webhooks Stripe des hôtes iront sur www.** Fichier : `lib/stripe-hote.js:44-48` (`urlWebhook`).
> - Une fois `APP_URL` réglé sur www (étape 3 de la spec), chaque connexion ou reconnexion d'un compte Stripe enregistre son webhook sur `https://www.hotesmart.com/api/book-webhook/<jeton>`. L'URL du repli manuel suit aussi.
> - Ça fonctionne aujourd'hui : www sert `/api`, et la règle ne vise que l'ancien hôte.
> - Mais : c'est contraire à D1 et §3.3 (« les webhooks restent sur hotesmart.vercel.app »), donc on aura un état mélangé ; le chemin de l'argent dépend désormais du DNS IONOS ; si `APP_URL` valait un jour `https://hotesmart.com` (sans www), Vercel renverrait en 308 vers www, y compris pour `/api`. Stripe ne suit pas les redirections : aucune confirmation de paiement n'arriverait, et les tentatives resteraient `pending`. Rien ne protège contre ce cas.
> - Suggestion : une base dédiée aux URL de webhook, ou un refus de l'adresse sans www.
>
> **3. Mineur : quelques formes de `/api` sont quand même renvoyées.** Fichier : `vercel.json:237`.
> - J'ai compilé la règle avec `@vercel/routing-utils` 6.6.1 : `^(?:/((?!api/).*))$`.
> - Renvoyés en 307 : `/api` sans slash, `/API/cron` (la doc Vercel dit que `source` est sensible à la casse), `//api/cron`.
> - Aucun webhook n'utilise ces formes, donc sans effet aujourd'hui. Mais « jamais /api » (spec et commentaire du test) en dit trop. `(?!api(?:/|$))` fermerait le cas de `/api` seul.
>
> **4. Mineur (à savoir) : les anciens service workers seront figés pour toujours.** Fichier : `vercel.json`.
> - `/sw.js`, `/manifest.webmanifest` et `/apps/menages/sw.js` sont renvoyés. Un navigateur refuse un script de service worker redirigé : ceux déjà installés sur `hotesmart.vercel.app` ne seront plus jamais mis à jour, et on ne pourra plus les désactiver par un déploiement.
> - La navigation reste juste : `naviguer()` rend la redirection telle quelle au navigateur, qui la suit.
> - Les abonnements push de l'ancienne origine continuent d'afficher. Au toucher, la page s'ouvre sur www, hors connexion. C'est cohérent avec D3 ; il faut seulement le savoir.
>
> **5. Mineur : commentaire périmé dans les invitations.** Fichier : `api/membres.js:810-813`.
> - Le commentaire dit encore qu'on se rabat sur l'en-tête `host`, ce qui n'est plus le cas.
> - Staging : rien ne change, `APP_URL` donne la même adresse qu'avant.
> - En local sans variables : le lien d'invitation pointe maintenant vers la production.
> - Ne plus prendre l'en-tête `host` du client est un gain de sécurité.
>
> **6. Mineur : le test peut passer à tort.** Fichier : `tests/adresse-publique.test.js`.
> - Ligne 62 : la recherche exige `env.` sur la même ligne. `process.env['APP_URL']` ou `const { APP_URL } = process.env` lui échappent.
> - Seule l'**ancienne** adresse est traquée : une copie de `'https://www.hotesmart.com'` ajoutée dans `api/` ou `lib/` passerait.
> - Le motif rejoué (l. 84-91) est une copie à la main de l'expression, pas la règle compilée, et `/api` seul n'est pas dans la liste. Le `deepEqual` sur la règle compense.
> - `path.join` fait des antislashs sous Windows : sur le PC, le test serait rouge à tort (un faux rouge, pas un faux vert).
> - Contre-épreuve faite (tête + nouveau module + test, dans `/tmp`) : les tests 3 et 4 rougissent, 1 et 2 passent. Ce que dit la spec est confirmé.
>
> **7. Mineur, passager :** un onglet déjà ouvert sur l'ancienne origine au moment du déploiement ne pourra plus charger `/shared/i18n/<langue>.json` (`shared/i18n/i18n.modele.js:50`, `:116`). La requête part vers www sans autorisation CORS. Un rechargement règle tout.
>
> **Hors diff :** la spec (§6, étape 1) prévoyait « l'adresse de retour Airbnb » ; elle n'est pas dans le diff, ce qui reste cohérent avec le §4.2. À la recette, vérifier que Channex accepte un `redirect_uri` en www.
>
> **Sécurité.** Aucun constat bloquant de sécurité. Pas de secret exposé, pas de fuite entre comptes, pas de garde contournée, et `DOMAINES_APP` est intact. Le constat 1 refuse au lieu d'ouvrir, mais il bloque la rotation du secret.
>
> **Vérifié et juste.** Les 15 fichiers serveur se comportent comme avant, sauf le repli final et l'ordre `APP_URL` puis `PUBLIC_BASE_URL`, voulus par la spec ; les constantes lues au chargement (`api/stripe.js`, `api/channel-airbnb-connect.js`) l'étaient déjà ; le nouveau module ne dépend de rien : pas de cycle, chaque `require` est placé avant son usage ; le slash final est retiré partout (gain pour `api/stripe.js` et la connexion Airbnb). La règle de renvoi, compilée par `@vercel/routing-utils`, passe après les 308 de `cleanUrls` et `trailingSlash` (même hôte) et avant les autres renvois ; `/api/cron` et `/api/book-webhook/x` sont servis sans renvoi ; la chaîne de requête suit ; le `#` de `/facture#jeton` est gardé par le navigateur ; la condition sur l'hôte est ancrée : staging, previews et crons ne sont pas touchés. Aucune autre construction d'URL absolue dans `api/` ou `lib/`, hors `DOMAINES_APP`. Tests : les 5 fichiers demandés 151/151 ; les 73 fichiers qui chargent les modules modifiés 1994/1994 ; la suite complète 10348/10348.

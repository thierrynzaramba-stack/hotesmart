# Reviews du lot « relecture automatique de l'app des prestataires »

Spec : `docs/specs/spec-menages-relecture-auto.md`.

## Review 1 — 9 décembre 2026

- Arbre : `/home/claude/hs-recharge` ; branche `menages-pwa-recharge-auto` ;
  plage : `795db43db61f501fb2f0df3144ad4eefbac8a67e..fc907520879a48ba51a022532863533d8f5f636b`
  (5 fichiers).
- Contrôle de l'arbre : chaque fichier cité comme lieu d'un défaut est dans la
  plage ; `tests/pwa-menage-hote-dom.test.js` et `tests/pwa-xss-fiche.test.js`
  sont cités comme preuves. Les « modifications non commitées d'une autre
  session » qu'elle signale sont les miennes (désarmement de la minuterie dans
  ces deux bancs, fait pendant qu'elle tournait).
- **Aucun constat de sécurité** : ses constats se corrigent sans nouvelle
  review (règle « une review par commit »).

Copiée telle quelle :

> **1. Bloquant : la suite de tests ne se termine plus.** `apps/menages/public.html:1905` : le `setInterval` est armé au démarrage dans tout banc jsdom qui monte la page, et le lot n'a désarmé que deux bancs. Preuve (fichiers hors plage) : sur l'archive du SHA, `tests/pwa-menage-hote-dom.test.js` et `tests/pwa-xss-fiche.test.js` passent tous leurs sous-tests, puis le processus ne s'arrête jamais (coupé à 60 s, code 124). `npm test` reste donc bloqué sans afficher de rouge. Spec : le §7 ne cite que deux bancs. Correction : commiter le désarmement dans ces deux bancs (l'arbre non commité le fait), et compter les quatre bancs au §7.
>
> **2. Bloquant : la relecture s'éteint dès que la feuille « Prendre ce ménage » a été ouverte.** `public.html:1863`, le test `!!priseEnCours`. `priseEnCours` est posé par `ouvrirPriseDeMenage` (2613). `closeModal` (3211) ne le remet pas à zéro, y compris après « Je prends ce ménage » (2959). La relecture reste bloquée jusqu'à l'ouverture d'une autre feuille. Reproduit : feuille fermée, `priseEnCours` toujours vrai, aucun appel au tic. Correction : retirer `!!priseEnCours`, déjà couvert par la feuille ouverte, ou le remettre à zéro dans `closeModal`.
>
> **3. Bloquant : la garde n'est lue qu'au départ de la relecture.** `public.html:1867-1893`. `relectureRemiseAPlusTard()` est lue avant `await loadData` (environ 0,6 à 0,9 s), puis `relireSilencieusement` (environ 0,3 s) part quand même. Ce créneau tombe précisément au retour dans l'app, quand elle touche l'écran. Deux effets reproduits : (a) La feuille se ferme toute seule. Pour une prestataire sans droit `self_availability`, une fiche ouverte pendant le vol est refermée par `relireSilencieusement → calendrierSansDroit → closeModal` (preuve : 5339, 5309). Avec le droit, la fiche reste ouverte. (b) L'écran garde une absence refusée. Une bascule de jour lancée pendant le vol puis refusée par le serveur reste affichée sous « Refusé par le serveur. ». La relecture a remplacé `mesJours` en réappliquant la valeur en vol, donc `rattraperCeJour` ne restitue rien. L'écran ment jusqu'à la relecture suivante. Correction : re-tester la garde après `loadData` et à l'arrivée de la lecture des jours, et jeter la réponse si un geste a commencé ; en relecture de fond, ne pas fermer la feuille quand `mesJours.sansDroit` est déjà vrai.
>
> **4. Mineur (rare, mais l'écran reste bloqué) : le calendrier reste sur « Chargement… ».** `public.html:1893`. Si un `online`, ou un retour dans l'app pendant la première minute, lance `relireSilencieusement` alors que la lecture des jours du démarrage est encore en vol, celle-ci est jetée (le jeton est pris à 5328, la réponse écartée à 3921 et 3981). `relireSilencieusement` ne pose jamais `dispoCharge` et ne réaffiche pas `#dispo-contenu`. Conséquence : le calendrier et la liste des 30 jours restent cachés, et les relectures suivantes n'y changent rien. Reproduit. Correction : `dispoCharge ? relireSilencieusement() : chargerDisponibilites()`.
>
> **5. Mineur : un test de garde est devenu aveugle.** `tests/pwa-mes-jours-dom.test.js:1737-1753`, « la liste se repeint au retour au premier plan ». Dans ce banc, le `visibilitychange` lance maintenant la relecture, qui repeint l'agenda elle-même. Contre-épreuve : j'ai retiré le gestionnaire d'origine (`public.html:1751-1753`). Le test reste vert sur le lot, alors qu'il rougissait sur la base. Correction : dans ce test, empêcher la relecture de partir (par exemple `navigator.onLine` faux au moment de l'événement) ou vérifier qu'aucune requête n'a été faite.
>
> **6. Mineur : l'heure du bandeau peut tromper, et la spec dit faux.** `public.html:1818-1820` et `1846-1853`. Pas de date : le bandeau affiche une heure sans date. Le test (`pwa-presta-relecture-auto.test.js:217-220`) fige le cas « hier ». Pas de ménages en cache : l'heure gardée dans `menages-relu-le-v1` ne sert qu'au démarrage à froid sans réseau. À ce moment, aucun ménage n'est affiché, car `loadLocalState` (1774-1778) ne garde que fait, en attente et lu. La spec §2 dit pourtant que cette heure donne « l'âge des données en cache ». Correction : n'afficher l'heure que pour des données réellement à l'écran, et ajouter la date si ce n'est pas aujourd'hui. Le texte du bandeau est une décision de Thierry (R2), c'est donc à lui de trancher.
>
> **7. Mineur : une relecture de trop dans la première minute.** `public.html:1479`. `derniereTentative` vaut 0 au démarrage. Un retour dans l'app dans la minute qui suit l'ouverture relit quand même, contrairement à la spec §2 (« au plus une fois par minute »). Correction : poser `derniereTentative = Date.now()` dans `init`.
>
> **8. Mineur : pas de relecture au retour du réseau quand des actions attendent.** `public.html:1754` et `1911`. L'écouteur `online` de la file d'envoi passe en premier et lève `isFlushingQueue`. La relecture est alors écartée (1863) et le bandeau « Pas à jour » reste jusqu'à 5 minutes. La spec §2 dit le contraire. Correction : relancer `relireEnFond` à la fin de `flushPendingQueue`.
>
> **9. Mineur : le filtre de biens.** Case perdue : `public.html:1879` copie le filtre avant l'attente, donc une case cochée ou décochée pendant la relecture est perdue. Garder la référence suffit : le gestionnaire modifie l'ensemble en place, et `loadData` en crée un nouveau. Incohérence : `rechargerApresPrise` (2972-2982) et `rechargerAssignations` (3431-3439) recochent toujours tous les biens. Mieux vaut mettre la conservation dans `loadData` en mode silencieux.
>
> **Hors lot :** `commentsMap` (2065) n'est jamais vidé. Une note retirée par l'hôte reste affichée malgré la relecture. Le constat du §8 de la spec (503 au démarrage) est exact.
>
> **Sécurité.** Aucun constat. Le jeton n'apparaît nulle part de neuf : même URL que les lectures existantes, aucun nouveau journal, et la nouvelle clé locale ne contient qu'une heure. En aperçu, le stockage local est déjà en mémoire (1381-1393), la relecture n'est pas armée (1868, 1904), les écritures sont refusées et les lectures portent `apercu=1`, le bandeau est masqué en CSS (923). Ni écriture, ni horodatage.
>
> **Vérifié et juste.** Bandeau : l'ordre hors ligne, puis en attente, puis « Pas à jour » est respecté ; il disparaît à la première relecture réussie ; l'heure est locale. Démarrage : un refus arrête le démarrage proprement (sur la base, la `TypeError` sur `filter-list` est confirmée) ; un 503 au démarrage affiche le même écran qu'avant, et aucun chemin normal n'est coupé ; un échec réseau continue (le service worker n'intercepte pas `/api/`). État local : `readSet`, l'union des ménages faits avec la file en attente, et `pushServeur` sont justes après une relecture. Concurrence : deux relectures en parallèle sont bien empêchées (`relectureEnVol`). Banc des notifications : le filtre exact des deux URL est acceptable. Tests : les 3 fichiers de tests de la plage, dans l'arbre, 182/182 ; les 21 fichiers qui chargent `public.html` (arbre modifié, mode séquentiel et parallèle) 635/635 ; contre-épreuve sur la base `795db43` : 9/9 rouges (dont 2 par une `ReferenceError` du banc, pas par une assertion) ; mutation du gestionnaire de repeint (constat 5) : vert sur le lot, rouge sur la base ; reproductions des constats 2, 3a, 3b et 4 sur l'archive du SHA : 5/5 confirmées ; les 2 bancs du constat 1 sur l'archive du SHA : bloqués, coupés au délai. Spec : les mesures de production du §4.8 n'ont pas pu être vérifiées ici.

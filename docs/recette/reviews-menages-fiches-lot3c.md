# Reviews — fiches ménage, lot 3c (fiche du logement en fenêtre)

Branche `menages-fiches-lot3c`, partie de `menages-fiches-lot3b`
(`1159ba499de6b5c0d45ce91afe247f31c9ca82d5`). Spec :
`docs/specs/spec-fiches-menage.md` §5 ter.

## Review 1 — plage `1159ba499de6b5c0d45ce91afe247f31c9ca82d5..9a74107075ef8fd8a2fc9d16365aa17df84404f4`

Rapport recopié tel quel.

> **Arbre lu :** /home/claude/hotesmart-fiches-lot3c
> **Branche :** menages-fiches-lot3c
> **Plage :** 1159ba499de6b5c0d45ce91afe247f31c9ca82d5..9a74107075ef8fd8a2fc9d16365aa17df84404f4 (un seul commit, 9a741070)
> **HEAD constaté :** 9a74107075ef8fd8a2fc9d16365aa17df84404f4
> **Fichiers du diff :** apps/menages/public.html, apps/menages/sw.js, docs/specs/spec-fiches-menage.md, pages/guide.html, tests/fiches-menage-pwa-dom.test.js, tests/fiches-menage.test.js. Je ne cite aucun autre fichier.
>
> Je n'ai rien écrit dans l'arbre. `git status --short` ne montre que `?? node_modules`, déjà là avant ma lecture. Mes essais (contre-épreuves jsdom, rendu dans Chrome sans écran) ont tourné dans /tmp/revue3c, et ce dossier est supprimé.
>
> **Tests :** la commande du brief passe à 253 sur 253, 0 rouge. Les 24 autres fichiers de tests qui chargent la page passent aussi, à 601 sur 601.
>
> **Rendu dans Chrome (copie de la page dans /tmp, CSS réel) :**
> - Téléphone 390 px : la fenêtre est à 8 px des bords.
> - Ordinateur 1440 px : elle est centrée, 760 px de large.
> - Le contenu défile dans la fenêtre. La molette sur le voile ou sur l'en-tête ne fait pas défiler `.content`, la zone qui défile sous la fenêtre.
> - Ordre d'empilement correct : photo agrandie (400) > fenêtre (300) > fiche d'un ménage (100).
> - La règle `[hidden]` n'est pas en jeu : le lot n'utilise que `style.display`.
>
> ---
>
> **1. NON-SÉCURITÉ — Le test des 50 minutes ne protège plus « une relecture garde les blocs ouverts » (spec 5 ter.1, point 2)**
> - Où : tests/fiches-menage-pwa-dom.test.js:343-358 ; apps/menages/public.html:4651.
> - Avant le lot, le dernier `aria-expanded === 'true'` prouvait que `ouverts` était appliqué, puisque `premierOuvert` était coupé en relecture. Maintenant tout est replié par défaut, et le test attend `'false'` après la relecture : c'est exactement ce que donnerait une relecture qui oublie les blocs ouverts.
> - Contre-épreuve : j'ai remplacé `ouverts: new Set(ouverts || [])` par `new Set()` dans une copie. Les 29 tests du fichier restent verts.
> - Piste : avec `FICHE_BLOCS`, ouvrir deux blocs, avancer de 51 minutes, replier l'un. Vérifier `lectures() === 2` et que l'autre est toujours à `aria-expanded="true"` après la relecture.
>
> **2. NON-SÉCURITÉ — Le focus ne revient pas à l'ouvreur dans les cas courants**
> - Où : public.html:4639-4642 et 4799-4808.
> - `ouvreurFiche` est le bouton « Fiche » de la carte. Or la carte est entièrement repeinte (`innerHTML`) :
>   - à chaque relecture du planning (toutes les 5 minutes, au retour dans l'app après 1 minute, à l'événement `online`), par `appliquerFichesDuServeur` puis `renderFilters` ;
>   - et aussitôt en cas de refus 403/404 de la fiche, par `oublierFiches([bien])` puis `peindreCarteFiches`.
> - `o.isConnected` est alors faux, donc rien n'est refocalisé. Mesuré dans jsdom : après un repeint pendant que la fenêtre est ouverte, puis `fermerFiche()`, le focus reste sur `#fiche-retour`, qui est masqué. Dans un vrai navigateur, il part sur `body`.
> - Même défaut quand la fiche s'ouvre depuis la fiche d'un ménage : l'ouvreur est un bouton de `#modal`, qui vient d'être fermé (`closeModal`), donc masqué.
> - Le test « le focus revient à l'ouvreur » ne couvre qu'un ouvreur stable (`#ouvreur`).
> - Piste : retenir `bien` et, s'il le faut, se rabattre sur `#filter-list [data-fiche-bien="<bien>"]`, puis sur `#carte-biens`. Pour la porte « ménage », reprendre l'élément qui avait ouvert la fiche du ménage.
>
> **3. mineur — Fermer avant la réponse annule la garde hors ligne (changement de comportement)**
> - Où : public.html:4804, puis le `return` de 4660, avant `garderFiche` (4678-4681).
> - Avant le lot, `montrerCalendrier` n'incrémentait pas `lecture` : une réponse tardive était quand même gardée sur le téléphone.
> - Scénario : réseau faible devant le logement. Elle ouvre la fiche, ferme avant la réponse, entre sans réseau, et lit « Ouvrez cette fiche une fois avec du réseau ». Mesuré dans jsdom : rien n'est gardé.
> - Le refus 403/404 qui arrive après la fermeture n'est pas appliqué non plus. La prochaine lecture du planning le rattrape.
> - Piste : à la fermeture, poser un drapeau « fermée » qui saute seulement le dessin, et garder l'enregistrement (si `estConfie`) et le traitement du refus.
>
> **4. mineur — Clavier : pas de piège de focus, et le focus sort de la fenêtre à chaque dépliage**
> - Où : public.html:1318 (`aria-modal="true"` sans piège), 4742-4763 et 4816-4830, 4794.
> - Déplier ou replier un bloc refait le `innerHTML` de `#fiche-contenu` et détruit l'en-tête qui avait le focus. Mesuré dans jsdom : le focus part sur `BODY`.
> - Fermer la photo agrandie laisse aussi le focus sur un bouton masqué.
> - La touche Tab suivante mène dans le calendrier sous le voile. Entrée sur une case ouvre alors `#modal` (z-index 100) sous la fenêtre, invisible, et `relectureRemiseAPlusTard()` bloque la relecture tant que ce modal reste ouvert.
> - Piste :
>   - après le repeint, refocaliser `[data-fiche-bloc="<r>"]` ;
>   - à la fermeture du zoom, refocaliser le bouton de la photo ;
>   - pendant l'ouverture, mettre `inert` sur `.topbar`, `#dispo-vue` et `#avis-vue`, ou boucler Tab entre le premier et le dernier élément de la fenêtre.
>
> **5. mineur — Une sélection de texte qui finit sur le voile ferme la fenêtre**
> - Où : public.html:4813.
> - Si le bouton de la souris est enfoncé dans `.fiche-boite` et relâché sur le voile, le `click` part sur leur ancêtre commun, `#fiche-vue`. Le test `e.target.id === 'fiche-vue'` est vrai, et la fenêtre se ferme (ordinateur seulement).
> - Piste : retenir la cible de `pointerdown` et ne fermer que si `pointerdown` et `click` sont tous deux sur le voile.
>
> **6. mineur — La relecture des 50 minutes perd la position dans la fenêtre, contrairement au commentaire**
> - Où : commentaire en 4635-4636 ; cause en 4657.
> - En relecture, `peindreFiche(null, 'chargement')` remplace tout le contenu par « Chargement… ». `scrollTop` de `.fiche-defile` est ramené à 0, et le dessin final reste en haut. Elle touche un titre au milieu d'un long bloc : la fenêtre clignote et remonte en haut.
> - Piste : en relecture, garder le contenu affiché jusqu'à la réponse, ou noter puis remettre `scrollTop` après le dessin.
>
> **7. mineur — Trois autres chemins masquent la fenêtre sans passer par `fermerFiche`**
> - Où : `montrerAvis` (4410-4415), `montrerCalendrier` (4428-4432) et `ouvrirEtapeControle` (3958-3960).
> - Ils écrivent directement `#fiche-vue.style.display = 'none'` : pas de `lecture++`, pas de retour du focus, et `ouvrirEtapeControle` laisse `vueFiche = true`.
> - Le doigt ne peut plus les atteindre (le voile couvre tout). Le clavier le peut, faute de piège (constat 4) : Tab jusqu'à la porte des avis, puis Entrée.
> - Piste : appeler `fermerFiche()` dans ces trois fonctions plutôt que d'écrire le `display`.
>
> **8. mineur — La carte est peinte avant que la liste des logements soit à jour**
> - Où : public.html:2260, avant 2291-2300 ; 2081-2083.
> - `appliquerFichesDuServeur`, en 2260, repeint désormais toute la carte, avec l'ancien `properties`, l'ancien `biensParId` et l'ancien `activeProps`. `renderFilters` corrige ensuite, sauf si `relireEnFond` s'arrête en 2081 (un geste a commencé pendant la lecture).
> - Dans ce cas, la carte montre l'ancienne liste et les anciennes vignettes jusqu'au prochain passage. La case d'un logement retiré se coche à l'écran sans effet : le gestionnaire ne trouve pas le logement dans `properties` et ne change rien, même pas l'état écrit.
> - La carte est aussi peinte deux fois à chaque lecture.
> - Piste : ne repeindre la carte qu'après la mise à jour de `properties` et `activeProps` (déplacer l'appel, ou laisser `renderFilters` seul peindre).
>
> **9. mineur — Tests : une assertion qui se vérifie elle-même, et une garde non couverte**
> - `assert.equal(fenetre.getAttribute('role'), 'dialog')` (ligne 463) lit le balisage écrit par le test lui-même (ligne 77), pas celui de la page. Il passerait quelle que soit la page. Seule l'expression régulière de tests/fiches-menage.test.js protège le vrai balisage.
> - La garde `filtreBranche` (public.html:2440-2444, « UN SEUL REPEINT ») n'est pas couverte. Contre-épreuve : en retirant `if (filtreBranche) return`, les 29 tests restent verts. Le gestionnaire relit `c.checked`, donc des doublons ne changent pas le résultat. Mais chaque relecture ajouterait un écouteur, donc un repeint de « Mes jours » de plus par case touchée.
> - Piste : appeler `renderFilters()` deux fois, puis compter les appels à un `peindreMesJours` espion avec `mesJours` vrai.
>
> **10. mineur — Le guide dit « Fermer », l'écran montre ✕**
> - Où : pages/guide.html:381 (« Elle ferme la fenêtre par « Fermer » »).
> - Le bouton n'affiche que ✕ ; « Fermer la fiche » n'est que son `aria-label`. Le guide sert de source à l'aide HôteSmart : une consigne « touchez Fermer » ne correspond à rien de visible.
> - Piste : « la croix ✕ en haut à droite », ou un libellé visible sur le bouton.
>
> **11. mineur — Les titres de la fiche n'ont pas de structure utile**
> - Où : public.html:4751-4752.
> - « Introduction » et « Étapes » sont des `<h3>`, mais le titre du bloc est un `<b>` dans un bouton. Au lecteur d'écran, la liste des titres donne « Introduction, Étapes, Introduction… » sans dire de quel bloc il s'agit.
> - Piste : envelopper le bouton du bloc dans un `<h3>` et passer les sous-titres en `<h4>`.
>
> **12. Pré-existant (mineur) — Un lien révoqué n'efface pas les boutons « Fiche » de la carte**
> - Où : public.html:4513-4518 (`oublierFiches(null)`), appelé en 2250 (relecture) et 4687.
> - `oublierFiches(null)` vide la garde mais ne repeint pas la carte : après un 401, les boutons « Fiche » restent, et chaque toucher redonne le refus. L'ancienne carte « Fiches des logements » avait le même défaut.
> - Piste : appeler `peindreCarteFiches([])` dans cette branche.
>
> ---
>
> **Sécurité, vérifié sans constat :**
> - Échappement : tout texte de l'hôte et tout nom de logement ajoutés par le lot passent par `echapper` (nom, `aria-label`, `id`/`data-filtre-bien`, initiales et adresse de la photo dans `vignetteBien`). Le titre de la fenêtre passe par `textContent`.
> - `data-fiche-bloc` n'est pas échappé (ligne inchangée), mais il ne peut valoir qu'une des quatre clés fixes ou un `bloc-<uuid>` validé par le serveur.
> - Jeton : il n'apparaît dans aucun nœud, attribut ou stockage nouveau.
> - Cloisonnement : aucun endpoint touché, et le bouton « Fiche » ne s'affiche que pour la liste des fiches confiées.
>
> Constats de sécurité : 0

### Suite donnée

Aucun constat de sécurité : les douze constats se corrigent SANS nouvelle
review (règle « une review par commit »), et le lot peut partir.

1. Le test des 50 minutes ouvre deux blocs, en replie un après la
   relecture, et vérifie que l'autre reste ouvert.
2. `fermerFiche` se rabat sur le bouton « Fiche » du même logement (la
   carte a pu être repeinte, la fiche d'un ménage refermée), puis sur la
   carte.
3. Fermer pose `fermee` : on ne dessine plus, mais la réponse se garde
   encore et un refus s'applique encore.
4. Tab boucle dans la fenêtre (et dans la photo agrandie) ; la tête d'un
   bloc reprend le focus après le dépliage ou la relecture ; fermer la photo
   rend le focus à son bouton.
5. Le voile ne ferme que si l'appui ET le relâcher y ont lieu.
6. En relecture, la fiche reste affichée jusqu'à la réponse, et la position
   dans la fenêtre est remise.
7. `montrerAvis`, `montrerCalendrier` et `ouvrirEtapeControle` passent par
   `fermerFiche({ rendreFocus: false })` ; un contrôle statique refuse toute
   écriture directe du `display` de la fenêtre.
8. `appliquerFichesDuServeur` est appelé APRÈS la mise à jour de
   `properties`, `biensParId` et `activeProps`.
9. L'assertion du dialogue lit la page ; un test compte les repeints de
   « Mes jours » après trois `renderFilters` (rouge sans la garde, contre-
   épreuve faite).
10. Le guide dit « la croix ✕ en haut à droite — ou en touchant autour ».
11. La tête d'un bloc est dans un `<h3>`, les sous-titres sont des `<h4>`.
12. `oublierFiches(null)` repeint la carte sans boutons « Fiche ».

Les tests neufs rougissent tous contre `9a74107075ef8fd8a2fc9d16365aa17df84404f4`,
chacun pour sa raison (copie `git archive` hors de l'arbre) ; celui de
l'écouteur unique rougit quand on retire la garde.

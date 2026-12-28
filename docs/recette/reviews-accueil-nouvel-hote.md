# Review du lot « accueil nouvel hôte » — trace

- **Arbre** : `/home/claude/hotesmart-accueil`
- **Branche** : `accueil-nouvel-hote`, partie de `main` à `1eab6ca38f3d0ac1435995a88063a661f6e7501e`
- **Une review**, par un agent distinct, sur le commit du lot.

⚠ **CE N'EST PAS LE TEXTE DU RAPPORT.** Le rapport rendu par l'agent n'a pas
été conservé : il a été perdu à une reprise de la session du fil logements,
avant d'avoir été archivé. Cette trace reprend ce qui en a été relevé à sa
lecture — arbre, plage, verdict, mesures, constats — sans pouvoir le citer mot
pour mot. Archive du fil : `/home/claude/revues/revue-accueil-nouvel-hote-cc68c589.md`
(même contenu).

## Review 1 — le lot entier

- **Plage** : `1eab6ca38f3d0ac1435995a88063a661f6e7501e..cc68c589f0a71d3c21c49b2df19093be43afca83`
  (27 fichiers), `HEAD` lu : `cc68c589f0a71d3c21c49b2df19093be43afca83`. Le brief
  donnait un SHA complet de base erroné ; l'agent a résolu lui-même le vrai SHA
  de `1eab6ca3`, et c'est celui-ci qu'il a relu.
- **Fichiers nommés par les constats** : `components/onboarding-banner.js`,
  `pages/logement-nouveau.html`, `shared/logement-fiche.js`,
  `components/auth-guard.js`, `tests/accueil-rapide.test.js` — **tous dans la
  plage** (mesuré le 28 décembre 2026 contre `git diff --name-only` de la
  plage). Fichiers déclarés hors plage pour contexte : non conservés avec le
  rapport.
- **Constats de sécurité : 0.** Tests ciblés : 387 verts. Suite complète sur
  `cc68c589` : 11 850 / 11 850.

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | plus aucun nouvel hôte n'atteint `onboarding_state.completed` : le bandeau d'abonnement des anciennes pages ne s'affiche plus pour eux | défaut | **décision de Thierry du 28 décembre 2026 : « ne plus le montrer »** ; code inchangé ; **dette 219** |
| 2 | la note d'accueil est attendue avant le premier affichage | mineur | **corrigé** : arrière-plan. Test « la page n'attend pas la note » |
| 3 | la note s'écrit quel que soit l'état du parcours | mineur | **corrigé** : `.eq('current_step', 0)`. Test |
| 4 | un hôte d'avant le lot, à l'étape 0 avec des logements, peut voir l'accueil une fois | mineur, préexistant | **corrigé** : accueil noté, retour à l'accueil du site, sauf création lancée. Tests (avec logement, lecture en échec) |
| 5 | l'invitation à relier s'affiche sur des canaux non lus | mineur | **corrigé** : `Array.isArray(fiche.canaux)`. Test |
| 6 | la garde sur la page d'accueil n'est tenue que par un test de source | mineur (tests) | **corrigé** : test d'exécution, sous les deux chemins |
| 7 | commentaires périmés et colonne `data` lue pour rien dans le bandeau | mineur | **corrigé** |

- **Correctifs** : `fe45fc633aa9eb2f551b63ab35dd41e08f2a474f`, sans nouvelle
  review (aucun constat de sécurité ; CLAUDE.md, « une review par commit »).
- **Contre-épreuve** (`git archive cc68c589`, nouveaux tests copiés) : rouges
  contre le commit relu — la note filtrée, l'hôte qui a déjà un logement, la
  page utilisable pendant la note, l'invitation sur canaux non lus. Le test de
  la garde (constat 6) reste vert contre `cc68c589`, le comportement y étant
  déjà juste : il rougit si l'exception de la garde est retirée (mesuré).
- **Suite après correctifs** : 11 854 / 11 854 à l'heure réelle ; 11 853 /
  11 854 à J+60, seul rouge §22.11 (dette 124).

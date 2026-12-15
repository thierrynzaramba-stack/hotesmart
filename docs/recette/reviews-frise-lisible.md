# Review du lot « frise lisible » — trace

- **Arbre** : `/home/claude/hotesmart-frise`
- **Branche** : `yf-frise-lisible`
- **Plage relue** : `eebf6e886613cd3321b91365b389110b0df7ecfa..af3e44cb2808ee66f5fcaa82aea3b720524d45a2`
  (un commit). SHA collés depuis `git rev-parse`.
- **Le rapport nomme lui-même l'arbre et le SHA lus** : `/home/claude/hotesmart-frise`,
  `HEAD` = `af3e44cb2808ee66f5fcaa82aea3b720524d45a2`, conformes au brief.
- **Une review**, aucun constat de sécurité : les correctifs partent sans
  nouvelle review (CLAUDE.md, « une review par commit »). Le lot ne touche pas
  l'envoi au voyageur.

## Fichiers cités par le rapport

| fichier cité | dans `git diff --name-only` de la plage |
|---|---|
| `shared/yield-evenements-rendu.js` | oui |
| `apps/yield/evenements.html` | oui |
| `shared/yield-evenements.css` | oui |
| `shared/i18n/fr.json` (en, es) | oui |
| `tests/yf-frise-lisible.test.js` | oui |
| `docs/specs/spec-yf-ecran-evenements.md` | oui |

## Ce que la review a re-mesuré, sans constat

- 65/65 sur les trois fichiers de tests du lot, 9 527/9 527 sur la suite,
  9/9 à horloge décalée (J+60, J+200) ;
- contre-épreuve hors de l'arbre : les neuf tests neufs rougissent contre
  `eebf6e88` ;
- couloirs sur le banc : 3 à 1 000, 1 066 et 1 200 px ; 5 à 320 et 375 px
  (décembre-janvier ; 4 en mai) ; 4 à 1 066 px avec une pastille de 20 px —
  les chiffres de la spec §18.1 point 4 et §18.3 sont justes ;
- regroupement : pont scolaire à part, deux 11 novembre séparés, membre coupé
  exclu, ancre sur le férié ; couloirs sans chevauchement ni débordement ;
  largeur 0 → 1 000 px ; `null` jamais écrit 0 ni tiret ; une carte par date ;
  cache inchangé, aucun appel ajouté, aucun hexa, i18n complète.

## Suite donnée

| constat | gravité | suite |
|---|---|---|
| 1 — un premier mois partiel dont le nom tient fait taire le mois plein suivant (« nov. 2026 \| janv. 2027 » pour une fenêtre au 5 novembre) ; le dernier mois partiel saute le test de chevauchement | défaut | **corrigé** : un mois partiel ne s'écrit que s'il ne chevauche pas le précédent et laisse `ECART_MOIS_PX` au suivant. Test 6 (fenêtres au 5 novembre et au 8 mars, 1 066 et 760 px) |
| 2 — `aria-expanded="true"` sur la barre quand le week-end est ouvert depuis sa carte, alors que l'activer ouvre le férié ; la règle de la feuille visait `aria-pressed`, jamais posé | défaut (accessibilité) + préexistant | **corrigé, sans décision produit** : `aria-expanded` ne dit que le férié (ce que le bouton ouvre) ; un autre membre ouvert se voit par `yfe-barre--membre-ouvert`, même trait ; la feuille vise `aria-expanded`. Tests 4, 7, 9 |
| 3 — la sonde garde le dernier nom mesuré, hors de la frise : jusqu'à 80 caractères, défilement horizontal au téléphone | mineur | **corrigé** : la sonde se vide après chaque mesure ; `.yfe-frise { position: relative }`. Test 8 |
| 4 — `document.fonts.ready` lu une fois ; largeur relue au seul `resize` (barre de défilement) ; ~30 mises en page forcées par repeint | mineur | **corrigé** : `loadingdone` vide le cache de mesures et repeint ; `ResizeObserver` sur la frise (à défaut `resize`) ; cache texte → largeur |
| 5 — « Noël, autre zone » visible absent du nom accessible (tiret contre virgule) | mineur (WCAG 2.5.3) | **corrigé** : « {nom} — autre zone » (fr), « — another zone » (en), « — otra zona » (es), même forme que le nom complet. Test 11 |
| 6 — « à 320 px tout devient pastille » faux (l'été écrit « Été ») ; deux assertions tenaient au banc | mineur | **corrigé** : spec §18.3 réécrite ; tests à la règle générale, cas « Été » à 320 px ajouté (test 1) |
| 7 — la sonde et la remise du focus n'étaient éprouvées par aucun test | mineur (couverture) | **corrigé** : test 10 (sonde trois fois plus large : « Noël » passe au chiffre) ; test 8 (focus resté sur la barre après repeint) |
| 8 — pastille 16 × 18 px sous la cible tactile de 24 px | mineur (toucher) | **à regarder en recette** sur un vrai téléphone (spec §18.3) ; zone de toucher élargie possible sans changer le dessin |
| 9 — rédaction de la spec : « à moins de » / `<=` ; année « sur le dernier » ; « chiffre toujours écrit » ; mesure APRÈS non faite | mineur | **corrigé** dans §18.1, §18.2, §18.4 (poids des fichiers statiques mesuré : +4,7 Ko compressés) ; « Noël 3 » proposé **à regarder en recette** ; mesure APRÈS de l'appel à faire sur staging |

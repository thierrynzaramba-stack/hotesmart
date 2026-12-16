# Kit UI HôteSmart — socle V5

Base de départ pour le lot 1 de la refonte (voir `docs/specs/spec-refonte-ui-v5.md`).

```
shared/
  theme.css        ← LA charte : couleurs, police, rayons. Seul fichier avec des hexas.
  ui.css           ← composants (boutons, cartes, onglets, tuiles, barre mobile). Que des var(--…).
  icons.svg        ← sprite d'icônes, nommées par sens (i-arrival, i-key…).
  logo.svg         ← le « ô ».
  nav.js           ← construit la navigation (5 entrées) + le sélecteur de langue.
  i18n/
    langues.json   ← liste des langues → sélecteur construit automatiquement
    fr.json        ← référence
    en.json, es.json
    i18n.modele.js ← t(), pluriels, dates/montants via Intl — MODELE : servi à
                     /shared/i18n/i18n.js par api/i18n.js, version posée au déploiement
pages/
  aujourdhui.html  ← page « Aujourd'hui », exemple complet qui utilise tout le socle
scripts/
  i18n-check.js    ← clés manquantes, EN TROP, ou EN DOUBLE (à lancer avant commit)
  i18n-new.js      ← crée une langue : node scripts/i18n-new.js it "Italiano"
```

## Trois règles vérifiables

1. **Aucun hexa hors `theme.css`** : `grep -rE '#[0-9A-Fa-f]{6}' pages/ shared/ui.css shared/nav.js` → vide.
2. **Aucun texte en dur** : tout passe par `data-i18n` ou `I18n.t()`.
3. **Aucun SVG dessiné dans une page** : `<use href="/shared/icons.svg#…">` uniquement.

## ⚠ UNE CLÉ DÉCLARÉE DEUX FOIS NE SE VOIT PAS À LA LECTURE

`JSON.parse` ne lève pas devant `{"a":1,"a":2}` : il garde la **dernière** et
rend `{a:2}`. Un contrôle qui parse est donc aveugle au doublon — et
`i18n-check.js` parsait. Mesuré le 21 octobre 2026 : un `nav.today` redit en fin
de `es.json` faisait rendre « ✓ es : 592 clés », **code de sortie 0**, avec le
compte INCHANGÉ, puisque le doublon avait déjà été écrasé avant d'être compté.

Les deux moitiés d'un doublon vivent en général dans deux sections différentes,
posées par deux lots. La traduction qui gagne est celle du bas, et ce n'est pas
forcément celle que son auteur relit à l'écran.

Le contrôle lit donc maintenant le **texte**, pas l'objet : `lireLesCles` suit
les chaînes, les échappements et les étages, et une clé n'est une clé que si un
`:` la suit **directement dans un objet** — ce qui écarte les valeurs qui
contiennent elles-mêmes des guillemets ou des deux-points. Il confronte ensuite
son compte à celui de `JSON.parse` : si les deux ne tombent pas d'accord, il
**refuse** au lieu de rendre « aucun doublon ». Un lecteur qui n'a rien vu doit
échouer, pas donner un vert.

Et le français est contrôlé lui aussi : l'ancien script faisait
`if (code === 'fr') continue` avant toute lecture, donc la langue de référence
était la seule qu'il ne regardait jamais.

`tests/i18n-doublons.test.js` tient tout ça, et
`tests/nav-i18n-cles.test.js` garde les **15 clés de `shared/nav.js`** — liste
DÉRIVÉE du fichier, jamais recopiée — dans les trois langues, plus les 6 clés
`nav.tool_*` de la section « Outils », qui sont la seule clé interpolée du
module et viennent de ses quatre appelants, eux aussi découverts et non listés.

⚠ **CE N'ÉTAIT PAS UN TERRITOIRE VIERGE, ET LA PREMIÈRE RÉDACTION DE CETTE
SECTION L'A DIT FAUX.** `tests/aujourdhui.test.js` boucle déjà sur
`shared/nav.js` et couvrait **14 des 15 clés — contre le français seul**. La
seule qu'il ne voit pas est `nav.language`, posée par
`setAttribute('data-i18n-attr', 'aria-label:nav.language')` : son motif est
ancré sur la forme attribut `data-i18n-attr="…"`. Ce que le lot ajoute
vraiment : cette 15e clé, **en et es** pour les 15, le refus d'une traduction
vide, et les clés interpolées comptées.

⚠ **ET LE PIÈGE QUE LA REVUE A TROUVÉ : LA CLÉ MIXTE.**
`data-i18n="nav.help_${variante}"` n'est ni statique (elle porte un `$`) ni
entièrement interpolée. Elle échappait aux deux filets, et aux deux comptes :
mesuré, une telle clé insérée dans `nav.js` laissait `nav-i18n-cles` à 6/6 et
`aujourdhui` à 28/28. Ce n'est pas une forme théorique — `pages/menages.html`
en livre déjà cinq. Le filet qui ne peut pas avoir de trou est la **somme** :
tout `data-i18n="` du fichier doit tomber dans l'un des deux comptes, et rien
d'autre. C'est la règle à reprendre pour le balayage de la dette 81.

## Les pages OUTILS (intégration V5)

Les écrans de l'ancien socle passés sur le socle V5 sans changer ce qu'ils
font (spec : `docs/specs/spec-integration-v5-lot-*.md`) partagent ce qui
suit. ⚠ Écrit le 15 novembre 2026 pour serrures, SMS, connexions et
abonnement, devenues depuis des redirections (Réglages V5) : à la reprise du
15 décembre 2026, ces pages outils sont les écrans YieldFlow.

- **`shared/page-outil.js`** : la coquille (`monterCoquille` — onglets, menu ≡
  avec les droits des écrans V5, initiales ; plus de section « Outils », que
  le menu ≡ a perdue), et le **texte riche** des explications (`data-riche="clé"`) : une traduction
  peut porter `**gras**`, `` `code` `` et `[libellé](nom)` — l'URL vient de la
  page (`data-lien-<nom>`), jamais du dictionnaire, et tout est échappé avant.
- **le bloc `out-`** de `shared/ui.css` (« PAGES OUTILS », avant la page
  Charges) : en-tête, explications (`out-note`), champs (`out-saisie`),
  sélecteur de logement (`out-choix`), rangées d'onglets (`out-onglets`,
  `out-yf`), et le pont `.out-pont` qui relie les noms de variables de
  l'ancien socle (`--bg`, `--text`, `--text2`, `--border2`) aux jetons. Trié
  le 15 décembre 2026 : ne restent que les règles qu'un écran emploie.
- **le banc** `tests/outils/banc-page.js` : il exécute une page entière (vrai
  moteur i18n, vrai `nav.js`), et `tests/outils/mesurer-pages-outils.js` en
  tire la mesure AVANT / APRÈS de la règle de performance.

Les **écrans YieldFlow** (lot 2, `docs/specs/spec-integration-v5-lot-2.md`)
ajoutent :

- **le sous-menu YieldFlow** de l'ancienne barre latérale, déplacé en rangée
  d'onglets : `monterOngletsYieldFlow(conteneur, actif, t)` de
  `shared/yieldflow-onglets.js`, une seule liste ;
- **les palettes du marché** dans `shared/theme.css` (`--yf-pacing-*`,
  `--yf-mensuel-*`, `--yf-annee-*`, `--yf-barre*`) et **les cinq niveaux**
  `.out-pont .n-*`, copie au caractère de `public/style.css` ;
- dans `shared/page-outil.js` : `tHtml` (une traduction posée en HTML, la
  donnée échappée, `**gras**` du dictionnaire seulement), `jourIso`,
  `moisIso`, `listeLocale` ;
- le calendrier commun `shared/temperature-calendrier.js` parle la langue de
  l'hôte après `parlerLangue(I18n)`, le français d'avant sans.

## Tester en local

```
vercel dev
open http://localhost:3000/pages/aujourdhui.html
```

⚠ **Plus `npx serve .` seul** (5 novembre 2026) : `/shared/i18n/i18n.js` n'est
plus un fichier, c'est `api/i18n.js` qui le sert, et un serveur statique rend
404 — la page s'affiche sans aucun texte. `vercel dev` exécute la fonction. Un
banc local qui sert le dépôt en statique doit répondre à cette adresse avec
`require('./lib/i18n-version').moteurI18n()`.

## ⚠ LA VERSION DES DICTIONNAIRES SE CALCULE AU DÉPLOIEMENT

Les dictionnaires sont cachés un an, et leur URL porte une empreinte
(`fr.json?v=<empreinte>`) qui les invalide. Cette empreinte était écrite à la
main dans `i18n.js` : chaque lot qui touchait une traduction la changeait, et
deux lots parallèles entraient **toujours** en conflit sur cette ligne, pour une
valeur qu'aucun des deux n'avait juste. Depuis le 5 novembre 2026 (décision de
Thierry du 28 octobre), `api/i18n.js` sert le moteur avec l'empreinte des
dictionnaires déployés (`lib/i18n-version.js`, même algorithme qu'avant :
sha256 de tous les `.json` du dossier triés — aujourd'hui en, es, fr,
langues —, douze caractères ; une langue ajoutée y entre d'elle-même). **On ne touche plus à aucune
version** : on modifie un dictionnaire, et c'est tout.
`tests/i18n-version.test.js` appelle la fonction et mesure ce que le navigateur
reçoit.

**Case performance** (CLAUDE.md, huit points ; complétée sur constat de
review du 5 novembre 2026).

1. Endpoint d'écran : sans objet — ce n'est pas un écran, c'est le moteur du
   socle, une seule fonction sans aucune lecture de base.
2. Donnée non urgente : sans objet — aucune donnée affichée. L'empreinte est
   calculée **une fois par instance** (`corps` en mémoire dans `api/i18n.js`),
   jamais par requête.
3. Cache navigateur à clé compte : sans objet — aucune donnée de compte.
4. `private, no-store` : le 200 est public par nature (recensé dans
   `tests/cache-prive-endpoints.test.js`) ; le 405 et le 500 sont en
   `no-store`, posé avant le refus.
5. Statiques : les dictionnaires restent versionnés (`?v=<empreinte>`) et
   cachés un an. Le moteur, qui PORTE la version, est revalidé à chaque fois
   (`max-age=0`), comme l'ancien fichier statique.
6. Lecture tronquée : sans objet (aucune lecture Supabase).
7. Budget : **aucun appel ajouté, aucune requête Supabase.** La page charge
   toujours `/shared/i18n/i18n.js`, puis les dictionnaires en parallèle. Le
   CDN garde le moteur une heure (`s-maxage=3600`, clé de cache par
   déploiement) : seule la première demande d'un déploiement, par région,
   attend la fonction. `stale-while-revalidate` : effet non prouvé à côté de
   `must-revalidate` (la norme HTTP l'interdit) ; au pire sans effet.
8. Mesure AVANT / APRÈS, le 5 novembre 2026 vers 23 h 50, par `curl`
   (`Accept-Encoding: br, gzip`) :

   | | AVANT : production, fichier statique (main `66495863`) | APRÈS : staging, la fonction (`52f463fc`, modèle de `7c70c3a7`) |
   |---|---|---|
   | Appels | 1 | 1 |
   | Requêtes Supabase | 0 | 0 |
   | Octets (non compressés / br) | 5 991 / 2 755 | 6 405 / 2 940 |
   | `Cache-Control` reçu | `public, max-age=0, must-revalidate` | identique (Vercel retire `s-maxage` et `stale-while-revalidate`) |
   | `x-vercel-cache` | HIT | MISS à la 1re demande, puis HIT |
   | Revalidation (`If-None-Match`) | 304, 0 octet | 304, 0 octet |

   L'écart, +414 octets non compressés (+185 en br), ce sont les commentaires
   du modèle. Le commit `8f95b42e` en ajoute 123 (6 528 octets servis, calculé
   sur le modèle). La `VERSION` servie par staging, `1b368c6c2f9b`, est bien
   l'empreinte recalculée des dictionnaires de staging. Pour des dictionnaires
   inchangés, l'empreinte ne change pas (`849d31fadade` sur main) : le
   déploiement de ce changement ne fait retélécharger aucun dictionnaire.

Changer de langue : `I18n.set('en')` dans la console, ou ajouter le sélecteur
`HSNav.renderLangSelector(container)` dans le menu ≡.

## Ce qui reste à brancher

- Les données : les listes `data-list="events|pending|done|properties"` sont des
  modèles statiques à générer depuis le cœur (`bookings_snapshot`, `menage_events`,
  `message_sent_log`, `ota_reviews`).
- La préférence de langue sur le profil (`I18n.set` → appel serveur).
- Les photos des logements (`<img src>` vide pour l'instant).
- La formule de la barre d'autonomie, ou la retirer (spec §4).

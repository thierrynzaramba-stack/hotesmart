# Reviews — menages-mode-et-rang (le mode et le rang, deux réglages ; le rang compte pour toutes)

## Review 1 (29 novembre 2026), rapport tel que rendu

Plage relue : `c4c915426b4421543bd805d2f96231c48ff1c6a3..bcf835ddf3e7158a3f9b34d1fffe34149f02b56f`
(spec 9a625dff puis code bcf835dd), branche `menages-mode-et-rang`, arbre `/home/claude/hotesmart`.
Relue par un sous-agent distinct, en lecture seule ; sondes et mutations dans des copies hors de l'arbre.

**Fichiers cités, contrôlés contre `git diff --name-only c4c91542..bcf835dd` :** dans le diff
`lib/cleaning/assign.js`, `api/menages.js`, `pages/menages.html`, `shared/i18n/fr.json`,
`tests/menages-mode-rang-dom.test.js`, `tests/menages-liaisons.test.js`, `pages/guide.html` ;
hors plage, lus à la demande du brief (appelants du moteur, module i18n, notification de la
fiche) et déclarés comme tels : `api/menages-public.js`, `lib/cleaning/sync-menages-entite.js`,
`lib/cleaning/garde.js`, `shared/i18n/i18n.modele.js`, `lib/notifications/evenements-menages.js`.

---

**Arbre lu : /home/claude/hotesmart, branche `menages-mode-et-rang`, SHA bcf835ddf3e7158a3f9b34d1fffe34149f02b56f.** La plage relue est `c4c91542..bcf835dd`. J'ai éprouvé le code dans une copie `git archive`, `/tmp/revue-mode-rang`, avec une seconde copie de la base dans `/tmp/revue-mode-rang-base`. L'arbre principal n'a pas été touché : HEAD est inchangé et `status` est vide.

**Fichiers cités.** Dans le diff : `lib/cleaning/assign.js`, `api/menages.js`, `pages/menages.html`, `shared/i18n/fr.json`, `tests/menages-mode-rang-dom.test.js`, `tests/menages-liaisons.test.js`, `pages/guide.html`. Hors diff, lus parce que tu me l'as demandé : `api/menages-public.js`, `lib/cleaning/sync-menages-entite.js`, `lib/cleaning/garde.js`, `shared/i18n/i18n.modele.js`, `lib/notifications/evenements-menages.js`.

## 1. Sécurité : aucun constat sur le lot
- **`confies` (`api/menages.js:568`)** sort des mêmes `siennes` que `biens`. Ces liaisons sont lues avec `.eq('user_id', garde.accountUserId)`, sont bornées par `.in('property_id', refs)` quand le délégué est limité, et restent sous `prestataires: read`. Rien ne sort d'un autre compte ni hors du périmètre.
- **XSS.** `escapeHtml` échappe `& < > " '` dans la valeur de `data-i18n-vars` comme dans le texte. `I18n.apply` (`shared/i18n/i18n.modele.js:86-88`) fait `JSON.parse` puis `textContent`. Mesure faite avec le prénom `<img src=x onerror=…>'"&}` : 0 `img` créé, et les vars se relisent intactes.
- **Piste hors plage, pré-existante, non mesurée.** `api/menages.js:371` : sur le GET principal, les liaisons du compte (refs de biens, personnes, rang) ne sont pas bornées au périmètre du délégué. À vérifier dans un lot séparé.

## 2. Correction

**D1 — DÉFAUT.** `api/menages-public.js:1531` et `:1551` (`remplacanteApresRefus`).
- **Le défaut :** la borne est calculée contre une porteuse que l'appelant écarte ensuite parce qu'elle est dans `exclus`.
- **Le scénario :** Marie a une proposition en cours, personne ne porte. L'hôte la passe « d'office r1 » en un clic, puis elle refuse. La Troisième, « avec validation r2 », a ses jours réglés.
- **Mesuré avec le harnais de `menages-public-offre` :**
  - Après le lot : `status: orphaned` + `assigned_by: manual` + 1 alerte. La Troisième n'est jamais sollicitée, et le verrou bloque toute reprise.
  - Avec la borne retirée (comportement d'avant) : `proposee_a: [p-troisieme]`, `escalade: true`.
- **Pourquoi c'est un défaut :** selon la règle, Marie a refusé, donc elle est absente pour ce ménage, et le renfort devrait être sollicité.
- **Correction proposée :** appeler `deciderParGarde` sur `bien.liaisons` privé des liaisons d'office dont la personne est dans `exclus`. La porteuse et la borne viennent alors de la première personne d'office non exclue. Ajouter un test.

**D2 — DÉFAUT, établi à la lecture.** Une proposition rendue caduque par la nouvelle règle n'est jamais retirée.
- **Ce qui manque, chemin par chemin :**
  - l'élargissement ne fait qu'ajouter (`sync-menages-entite.js:1089`) ;
  - la pose n'agit que si `proposee_a` est vide (`:933`) ;
  - `apres-changement-regles` ne reprend que les jours perdus quand personne ne porte ;
  - le rattrapage ne traite que les ménages `unassigned` ;
  - l'acceptation ne vérifie que l'appartenance au tour (`menages-public.js:1285`).
- **Trois cas :**
  - (a) au déploiement : la spec §4 en mesure 0, à re-mesurer avant le merge ;
  - (b) après un clic sur les nouveaux menus, par exemple Ana « avec validation » passée de r1 à r2 sous Régina d'office r1 : la proposition vit encore jusqu'à 48 h, et si Ana accepte, le ménage quitte Régina. C'est l'incident du 29 novembre ;
  - (c) un tour posé pendant une absence de la porteuse survit à son retour.
- **Décision produit pour Thierry :** retirer ou laisser expirer.
- **Proposition technique :** `deciderParGarde` expose les personnes sollicitables. `elargirToursEnCours`, qui recalcule déjà toutes les 5 minutes avec la preuve du journal, retire du tour celles qui ne le sont plus quand une porteuse existe.

**D3 — DÉFAUT d'affichage, faible.** `lib/cleaning/garde.js:144` départage un rang égal par `providerId`, sans regarder le mode.
- **Mesuré** avec Régina d'office r1 et Ana « avec validation » r1 :
  - le planning dit « responsable : Ana, remplaçante : Régina » ;
  - le moteur fait porter Régina et ne propose rien à Ana.

  Le planning contredit donc « à rang égal, d'office gagne ».
- **Correction proposée :** départager par `requiresAck` (d'office d'abord) juste après le rang. Essayé dans la copie : 0 rouge sur les 7 fichiers moteur et garde. L'effet est nul sur le moteur, puisque l'ordre interne à chaque mode ne change pas.

**Réponses aux autres points :**
- **Moteur, file et délais :**
  - Le « Proposer » manuel vers une personne en renfort reste possible : `reassigner` ne lit pas le rang. Son refus laisse le ménage chez la porteuse.
  - `rangsRestants` et `echeanceOffre` sont justes sur la file bornée.
  - Je n'ai trouvé aucun second moteur. Seul le plafond `rangDuTour` de l'élargissement relit les rangs, et il reste cohérent avec la règle.
- **Fiche, vérifié par des sondes DOM dans la copie :**
  - changer de mode garde le rang ;
  - un rang 5 s'affiche et ne se réécrit pas ;
  - le dernier bien est refusé : aucun envoi, le menu revient ;
  - avec `peut` faux, les deux menus sont `disabled` et un changement n'envoie rien ;
  - le menu du rang n'est rendu que pour un bien confié.
- **Références retirées :** zéro occurrence de `data-cfg-choix`, `choixDuBien`, `choix_*`, `confier`, `confirme` ou `doffice` dans tout le dépôt, PWA comprise. `i18n-check` passe : 1781 clés dans chaque langue.

## 3. Mineurs
- **`pages/menages.html:1703` — deux avertissements contradictoires (mesuré).** On lit `av_a_regler` (« elle ne sera jamais sollicitée ») ou `av_aucun_jour`, puis `av_renfort_1` (« sollicitée les jours où Régina est absente »). C'est exactement la configuration de production de Lola sur La bulle et Cœur de vie 23. Correction : ne rendre le renfort que si `avertissementBien(l)` est vide.
- **`pages/menages.html:1760` — le filtre `x.actif !== false` diverge du moteur.** `chargerLiaisons` ne lit pas `profiles.active`, et désactiver une personne ne coupe pas ses liaisons. Une personne d'office désactivée continue donc de porter et de bloquer le renfort, alors que l'avertissement se tait. Deux options : retirer le filtre pour s'aligner sur le moteur, ou corriger le moteur dans un lot séparé.
- **Avertissement absent ou périmé.**
  - Le lien direct `/menages?presta=` (`pages/menages.html:2992`, utilisé par les notifications push dans `lib/notifications/evenements-menages.js:232`) ouvre la fiche avec `etat.equipe` vide, donc sans avertissement.
  - Le rechargement lancé par `fermerConfig` (`:1393`) ne redessine pas une fiche rouverte entre-temps.
  - Correction : dans `ouvrirConfig`, charger l'équipe si besoin puis appeler `renderConfig` si la même fiche est encore ouverte.
- **L'avertissement ignore les jours de la personne d'office.** Exemple : Régina du lundi au vendredi, Ana « avec validation » le week-end. Ana est sollicitée chaque week-end, mais le texte laisse croire le contraire. Même chose pour une personne d'office sans aucun jour.
- **Rien pour une personne d'office classée après une autre d'office.** C'est l'exemple du guide et l'état actuel d'Ana. À proposer à Thierry : la Q1 ne couvrait que le mode « avec validation ».
- **Commentaires d'en-tête à jour d'avant le lot.**
  - `lib/cleaning/assign.js:8` et `:24-34` décrivent encore la règle renversée (« PAS seulement celles placées avant la porteuse… »), sans mention du renversement : c'est une invitation à « corriger » le code dans l'autre sens.
  - `garde.js:163-165` dit encore « le rang ne sert plus qu'à départager ».
- **`fr.json:805` et `pages/menages.html:2117`.** « Sur les biens où elle reçoit des propositions » compte aussi les biens où elle n'est plus qu'en renfort.
- **Guide.** Il dit qu'un rang changé fait rejoindre le tour, mais pas qu'un rang baissé ne retire pas la proposition en cours (lié à D2).
- **Tests.**
  - Dans `menages-mode-rang-dom`, « un bien d'office n'a pas d'avertissement de renfort » passe pour une autre raison : personne d'autre n'est d'office sur Cœur de vie 23. La mutation « avertissement aussi pour une personne d'office » survit.
  - Aucun test sur les menus désactivés, sur le refus du dernier bien (seul `menages-v5` cherche la chaîne), ni sur l'exclusion de la personne elle-même. Ces mutations survivent toutes, même si le comportement réel est juste d'après les sondes.
  - Dans `menages-liaisons`, « LE GESTE RÉEL » porte encore le titre « Proposé en 1er » et vérifie en cherchant une chaîne dans le source.

## Mesures
- **Les 8 fichiers de tests du lot :** 297 verts sur 297, à l'heure réelle, à J+30 et à J+200.
- **Suite complète dans la copie :** 9528 tests, 3 rouges. Ce sont les mêmes 3 rouges sur la copie de la base : `v2-marche-aucune-ecriture-calendrier` (pas de `.git` dans une archive) et `reponse-partenaire-execution`. Ils ne viennent pas du lot.
- **Mutations attrapées :** `<=` au lieu de `<` (2 rouges), borne retirée (5), borne même sans porteuse (19), `rangsRestants` non borné (1, un seul test le tient), `actif` ignoré, rang perdu au changement de mode, `<` au lieu de `<=` dans l'avertissement.
- **Mutations qui survivent :** les deux `disabled`, le refus du dernier bien, l'avertissement affiché pour une personne d'office, l'exclusion de la personne elle-même.
- **Fixtures inversées** (Bagnères, `LIAISONS_TROIS`, Régina en rang 3) : elles testent toujours ce qu'elles annoncent. Retirer le filtre des jours fait bien rougir « une liaison SANS jours attitrés n'est JAMAIS sollicitée ».

---

### Suite donnée à la review 1

Aucun constat de sécurité : pas de seconde review (règle « une review par commit »).

| constat | suite |
|---|---|
| D1 | corrigé (`api/menages-public.js`, `remplacanteApresRefus`) : les liaisons d'office des personnes exclues sont retirées avant `deciderParGarde`, la borne vient de la première personne d'office non exclue. Test « une personne D'OFFICE qui refuse est absente pour ce ménage… » (rouge contre bcf835dd). |
| D2 | **question posée à Thierry (Q3 de la spec) : tranchée « la laisser expirer »** (29 novembre). Aucun code ; le guide et le KB le disent. |
| D3 | corrigé (`lib/cleaning/garde.js`) : à rang égal, d'office d'abord, puis l'identifiant. Test « à RANG ÉGAL, la personne d'office est la responsable du jour… » (rouge contre bcf835dd). |
| Piste `api/menages.js:371` | hors plage, pré-existante : notée au KB pour un lot séparé, non mesurée ici. |
| Deux avertissements contraires | corrigé : le renfort ne s'affiche que si aucun avertissement de jours ne l'est. Test. |
| Filtre `actif` | aligné sur le moteur : une personne d'office désactivée compte (elle porte toujours). Test. Le moteur lui-même : lot séparé, noté au KB. |
| Lien direct `?presta=` / volet périmé | corrigé : `ouvrirConfig` charge l'équipe si besoin et repeint la même fiche ; `chargerEquipe` rend le chargement en cours au second appel. Test. |
| Jours de la personne d'office | corrigé : `confies` porte `jours` ; l'avertissement n'est dit que si la personne d'office couvre tous les jours de celle-ci. Test. |
| Rien pour une d'office classée après une d'office | **proposé à Thierry (Q4 de la spec) : tranché « non »**. |
| Commentaires d'en-tête (`assign.js`, `garde.js`) | corrigés : le renversement est dit, l'ancien texte gardé comme histoire. |
| « reçoit des propositions » (visibilité) | laissé : le renfort reste sollicité les jours d'absence de la porteuse ; noté au KB. |
| Guide (rang baissé) | corrigé après Q3 : une proposition déjà partie reste valable jusqu'à son échéance. |
| Tests | « un bien D'OFFICE n'a pas d'avertissement… » réécrit avec une autre personne d'office sur le bien ; ajoutés : menus désactivés en lecture, refus du dernier bien, exclusion d'elle-même ; titre « LE GESTE RÉEL » corrigé. |

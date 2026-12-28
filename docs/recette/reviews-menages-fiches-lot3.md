# Reviews — fiches ménage, lot 3a (les blocs ajoutés par l'hôte)

Branche `menages-fiches-lot3`, worktree `/home/claude/hotesmart-fiches-lot3`.

## Review 1 — plage `3716c104346fee391cb0983291e0cd23ee4262be..c5d336b25a1e05cfe24a8fca504adf3aced74825`

Rapport recopié tel quel.

> Arbre lu : /home/claude/hotesmart-fiches-lot3, plage : 3716c104346fee391cb0983291e0cd23ee4262be..c5d336b25a1e05cfe24a8fca504adf3aced74825
>
> ⚠ L'arbre de travail a des modifications NON COMMITÉES, hors plage, que je n'ai pas relues : `pages/menages.html` (la ligne 929) et `tests/fiches-menage-dom.test.js` (+13 lignes). J'ai donc lancé les tests sur une copie du SHA relu, extraite par `git archive` dans /tmp/rev-lot3-BrWi : fiches-menage-blocs 23/23, fiches-menage-dom 42/42, fiches-menage-pwa-dom 22/22, fiches-menage-controle-pwa-dom 17/17, fiches-menage-controle 50/50, fiches-menage 60/60, aide-reperes 11/11, aide-reperes-menages 9/9. `scripts/i18n-check.js` : 4141 clés dans les trois langues, toutes les clés `menages.fiches.bloc.*` existent.
>
> Vérifié, sans défaut :
> - **Filtres** : toutes les nouvelles requêtes filtrent par `user_id` ET `property_id` (lireBlocs, blocActif, ajouter, renommer, déplacer, supprimer, oublierBloc, tirage, titresDesBlocs).
> - **Garde de l'endpoint** : `menages: write`, compte délégué, périmètre, bienDuCompte, et le test du 403 pour un membre en lecture existe.
> - **XSS** : les titres sont échappés par `esc` côté hôte et par `echapper` dans l'app prestataire, et les tests DOM le prouvent.
> - **Migration** :
>   - lignes de moins de 60 caractères, comptées en caractères ;
>   - rejouable ;
>   - RLS activée et `revoke` posé ;
>   - noms des contraintes remplacées corrects : les lots 1 et 2 posent des CHECK de colonne, que Postgres nomme `<table>_rubrique_check` ;
>   - FK `controle_lignes.etape_id` en `on delete cascade` et `controle_reponses.ligne_id` en `set null`, conformes au commentaire.
> - **Écran hôte** : pas de `window.confirm`, aucun texte en dur. Repères et guide sont à jour.
>
> Constats :
>
> 1. **CORRECTION — un bloc supprimé reste servi à la prestataire et bloque son « Fait ».** Fichiers : `lib/cleaning/controle.js:523` (lignesDuControle), `:603` (photoReponse) et `:654` (validerControle).
>    - **Défaut** : aucune des trois ne vérifie que le bloc est encore actif. Pour un tirage EN ATTENTE sur un bloc supprimé dont les lignes de contrôle ont survécu, le bloc est servi sous son titre et exigé à la validation. Ces lignes survivent dans deux cas : `oublierBloc` a échoué, ce que `api/menages.js:1028` accepte et se contente de journaliser ; ou un `ajouterPoint` a croisé la suppression (blocActif passe, puis l'insertion a lieu après le delete).
>    - **Prouvé par un script sur la base en mémoire** : le bloc « Balcon » supprimé est servi avec son point, et `validerControle` sans réponse rend `photo_manquante`. La prestataire doit photographier un bloc que l'hôte a supprimé ; sinon son « Fait » est refusé en 409.
>    - **Correction** : dans lignesDuControle et validerControle, ne garder que les blocs fixes et les blocs ajoutés ACTIFS (une seule lecture, seulement quand un bloc ajouté est en jeu). Un tirage en attente sur un bloc supprimé tombe alors dans `vides` et se valide vide. Dans photoReponse, refuser `non_demande` pour une ligne dont le bloc n'est plus actif.
>
> 2. **CORRECTION — les writers qui visent une étape ou un point par son id écrivent encore dans un bloc supprimé.** Fichiers : `lib/cleaning/fiche.js:277` (modifierEtape), `:297` (photoEtape), `:322` (retirerPhotoEtape), `:356` (deplacerEtape) ; `lib/cleaning/controle.js:270` (modifierPoint), `:290` (photoPoint), `:340` (deplacerPoint).
>    - **Défaut** : aucun ne relit `blocActif`. Seul `formeEtape` (`controle.js:182`) le fait.
>    - **Scénario prouvé** : une étape et un point restés d'un bloc supprimé (effacement en échec, ou course pendant la suppression). `photoEtape` rend ok et dépose un fichier, `modifierEtape` rend ok, `photoPoint` rend ok et dépose un fichier ; `formeEtape` rend `introuvable`. Les fichiers déposés dans les buckets privés sont rattachés à des lignes que personne ne lit ni n'efface.
>    - **Pourquoi ce n'est pas de la sécurité** : les filtres compte et logement tiennent, rien ne passe d'un compte à l'autre, et rien n'est servi par lireFiche ni lireControle.
>    - **Correction** : dans `lireEtape` et `lirePoint` (et dans `modifierEtape` / `modifierPoint`, qui écrivent sans lecture préalable), relire `blocActif` sur la rubrique de la ligne et refuser `introuvable`. Pour un bloc fixe, cela ne coûte rien. Laisser `supprimerEtape` et `supprimerPoint` sans cette vérification : ils nettoient. Ajouter ces cas au test « CE QUI RESTE D'UN BLOC SUPPRIMÉ ».
>
> 3. **CORRECTION — côté hôte, l'historique du contrôle d'un ménage n'a pas de titre pour un bloc ajouté.** Fichier : `pages/menages.html:929`, état du SHA relu.
>    - **Défaut** : la ligne affiche `esc(titreBloc(b.rubrique))`. Or `titreBloc` cherche dans `fiches.blocs`, qui est l'état du volet Fiches, chargé seulement pour le logement ouvert dans ce volet. Le `titre` que `lireReponses` sert (`controle.js:778`) n'est pas utilisé.
>    - **Scénario** : on ouvre la fiche d'un ménage passé depuis le planning, volet Fiches fermé. Le bloc « Vitres » rendu apparaît avec un titre vide, et c'est toujours le cas pour un bloc supprimé. Cela contredit `pages/guide.html` : « restent lisibles … sous le titre du bloc ».
>    - **Correction** : `esc(b.titre || titreBloc(b.rubrique))`. Cette correction et son test existent déjà dans l'arbre de travail, non commités : ils doivent entrer dans le lot.
>
> 4. **CORRECTION (règle 3) — des lectures de `controle_tirages` dépassent maintenant 1000 lignes sans pagination.** Fichier : `lib/cleaning/controle.js:748` (etatsControles), même famille en `:395` (lireTirages).
>    - **Défaut** : la lecture se fait par paquets de 150 ménages, sans pagination. Avant le lot, un ménage portait au plus 4 tirages, soit 600 lignes par paquet au maximum. Il en porte maintenant jusqu'à 12 (4 + 8), soit jusqu'à 1800 lignes. PostgREST coupe à 1000 sans erreur.
>    - **Scénario** : le planning de l'hôte envoie tous les ménages passés de la fenêtre. Avec 150 ménages et 7 blocs demandés chacun (4 fixes + 3 ajoutés en « À chaque ménage »), la lecture fait 1050 lignes. Les marques « Contrôle attendu » ou « fait » de certains ménages disparaissent en silence. `lireTirages` n'est appelé aujourd'hui qu'avec 10 ménages au plus (120 lignes) : le risque y est seulement latent.
>    - **Correction** : paginer par `lirePages` avec `order('menage_id').order('rubrique')`, ou ramener les paquets à 83 ménages au plus (1000 / 12). Mettre à jour le commentaire « 150 ménages × 4 blocs ».
>
> 5. **MINEUR — un bloc supprimé dans un autre onglet donne un message trompeur.** Fichiers : `lib/cleaning/fiche.js:119` (blocActif) et `pages/menages.html:1302-1303`.
>    - **Défaut** : pour un `bloc-<uuid>` bien formé mais supprimé, blocActif rend `refus: 'rubrique'`, donc un 400 « Rubrique inconnue ». L'écran le traduit par « Enregistrement impossible : réessayez. », alors que réessayer échouera toujours. Renommer, déplacer et supprimer, eux, rendent `bloc_introuvable`, que l'écran traduit par « L'étape a changé entre-temps » : le message parle d'étape pour un bloc.
>    - **Scénario** : l'onglet A supprime « Vitres » ; l'onglet B enregistre l'introduction de « Vitres ».
>    - **Correction** : blocActif rend `bloc_introuvable` pour un bloc bien formé mais absent. Ajouter ce code à `STATUT_REFUS_CONTROLE` et à `MESSAGE_REFUS_CONTROLE` dans `api/menages.js` (404), et créer une clé i18n « Ce bloc a été supprimé : rouvrez la fiche ».
>
> 6. **MINEUR — au-delà de 500 blocs supprimés sur un logement, le « Fait » de la prestataire tombe en panne pour de bon.** Fichiers : `lib/cleaning/controle.js:498` (titresDesBlocs) et `lib/cleaning/fiche.js:107`.
>    - **Défaut** : titresDesBlocs lit TOUS les blocs, supprimés compris, avec un plafond de 500 au-delà duquel la lecture rend une panne. Les blocs supprimés s'accumulent sans limite : le trigger ne compte que les actifs.
>    - **Scénario** : passé 500 suppressions sur un logement, `lignesDuControle` tombe en panne, donc `controleDuMenage` aussi, et le « Fait » de la prestataire répond 503 de façon permanente.
>    - **Correction** : filtrer par `.in('id', <uuid des blocs demandés>)`. La lecture est alors bornée à 12 lignes, le plafond devient inutile et le rang reste le même.
>
> 7. **MINEUR — le déploiement dépend de la migration, et il faut l'annoncer dans la remise.**
>    - **Défaut** : `lireFiche` (`fiche.js:152`), `lireControle` et `tirerControles` lisent `menage_fiche_blocs` et changent son absence en panne.
>    - **Scénario** : le code est déployé avant la migration, sur staging ou en production. La fiche de l'hôte répond 503, et tous les « Fait » des prestataires répondent 503 (`controleDuMenage` → tirage en panne), même sur les comptes sans aucun bloc ajouté.
>    - **Correction** : écrire dans les « dépendances » de la remise que la migration et son contrôle (6 « ok ») sont appliqués sur chaque environnement AVANT le merge.
>
> 8. **MINEUR (performance) — le tirage enchaîne plus de requêtes en série.** Fichier : `lib/cleaning/controle.js:453-460`.
>    - **Défaut** : `dernierControle` est attendu en série pour chaque (bien, bloc, jour) en fréquence « jour / 2 jours / semaine ». Le nombre de blocs par ménage passe de 4 à 12 au plus.
>    - **Conséquence** : jusqu'à 120 allers-retours en série sur les 10 ménages de la première lecture du planning de la prestataire dans la journée. La mesure du §5.6 de la spec (5 → 6 requêtes) a été prise sans bloc ajouté.
>    - **Correction** : lire en une seule requête le dernier jour rendu par (bien, bloc), ou au moins lancer ces lectures en parallèle par ménage.
>
> 9. **MINEUR (décision produit) — le titre d'un bloc n'est pas copié dans l'historique.**
>    - **Défaut** : dans l'historique, le titre suit les renommages, alors que le libellé des lignes est COPIÉ (principe du lot 2).
>    - **Scénario** : un bloc « Vitres » renommé « Four » réétiquette les contrôles déjà rendus.
>    - **Correction** : à trancher par Thierry : copier le titre dans le tirage, ou accepter ce comportement.
>
> Constats de sécurité : 0

### Contrôle du brief

Arbre et plage annoncés en tête ; chaque fichier cité (`lib/cleaning/controle.js`,
`lib/cleaning/fiche.js`, `api/menages.js`, `pages/menages.html`,
`pages/guide.html`) est dans `git diff --name-only` de la plage.

### Suite donnée

Aucun constat de sécurité : correctifs sans nouvelle review (règle « une review
par commit »).

1. **C1 — corrigé.** `lignesDuControle` ne sert que les blocs fixes et les blocs
   ajoutés actifs ; un tirage en attente sur un bloc supprimé tombe dans
   `vides`. `validerControle` ne juge que les lignes des blocs actifs et pose
   `valide_le` sur toute l'attente (sinon « attendu » à jamais chez l'hôte) ;
   les photos orphelines du bloc supprimé partent. `photoReponse` répond
   `non_demande` pour une ligne d'un bloc supprimé. Test « REVIEW 1 · C1 ».
2. **C2 — corrigé.** `lireEtape` et `lirePoint` relisent `blocActif` (aucune
   requête pour un bloc fixe) ; `modifierEtape` lit l'étape avant d'écrire.
   `supprimerEtape` et `supprimerPoint` restent sans cette vérification : ils
   nettoient. Test « REVIEW 1 · C2 ». Le double de `modifierEtape` du test du
   lot 1 (`tests/fiches-menage.test.js`) sert désormais l'étape relue.
3. **C3 — corrigé** (`b.titre || titreBloc(b.rubrique)`), test « LA FICHE DU
   MÉNAGE titre le contrôle rendu ».
4. **C4 — corrigé.** `etatsControles` et la relecture des tirages passent par
   `lirePages`, triées `menage_id, rubrique`. Test « REVIEW 1 · C4 » (150
   ménages × 12 blocs).
5. **C5 — corrigé.** `blocActif` rend `bloc_introuvable` pour un bloc bien
   formé mais absent ; 404 « Ce bloc a été supprimé : rouvrez la fiche » dans
   les deux tables de refus de `api/menages.js` ; clé
   `menages.fiches.bloc.refus.supprime` à l'écran. Tests « REVIEW 1 · C5 »
   (serveur et écran).
6. **C6 — corrigé.** `fiche.infosDesBlocs` lit les blocs en jeu par leurs
   identifiants (titre, rang, actif ou supprimé) ; plus de lecture de tout
   l'historique. Test « REVIEW 1 · C6 » (600 blocs supprimés).
7. **C7 — dit dans la remise** : la migration et son contrôle (6 « ok ») sur
   chaque environnement AVANT le merge.
8. **C8 — corrigé.** Les blocs d'un ménage se tirent en parallèle ; le hasard
   reste consulté dans l'ordre des blocs. Spec §5.6 complétée.
9. **C9 — à trancher par Thierry** : le titre d'un bloc suit ses renommages
   dans l'historique (comportement livré), ou il est copié au tirage comme le
   libellé des lignes.

Contre-épreuve : les 8 tests de ces correctifs rougissent contre
`c5d336b25a1e05cfe24a8fca504adf3aced74825`.

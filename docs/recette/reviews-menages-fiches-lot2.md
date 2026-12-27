# Reviews du lot 2 des fiches ménage — le contrôle de fin de ménage

Branche `menages-fiches-lot2`, worktree `/home/claude/hotesmart-fiches-lot2`.
Chaque rapport est recopié tel quel, puis suivi de ce qui en a été fait.

## Review 1 — plage `4ab218b51c04c7a7092dde4f30c8ac00dacddb9a..e3a9ec1d201b8bb36b13fec88060c2386cc6349c` (27 décembre 2026)

Arbre relu : `/home/claude/hotesmart-fiches-lot2`, branche `menages-fiches-lot2`, HEAD `e3a9ec1d201b8bb36b13fec88060c2386cc6349c`. Plage relue : `4ab218b51c04c7a7092dde4f30c8ac00dacddb9a..e3a9ec1d201b8bb36b13fec88060c2386cc6349c` (31 fichiers). Je n'ai rien modifié dans l'arbre. J'ai lancé les deux tests neufs du lot : 49 sur 49 verts. Un script de reproduction a été écrit hors de l'arbre, dans `/tmp/repro-ctl/c1.js`.

### SÉCURITÉ

**S1 — La lecture du contrôle contourne la règle « logement confié » du lot 1**
- **Où :** `api/menages-public.js`, `porteuseDuMenage` (l. 2015-2052), qui s'appuie sur la branche existante de `menageDeCePorteur` (l. 1513 : `if (!menage.provider_id) return { autorise: true }`).
- **Ce qui se passe :** sur un ménage que personne ne porte (pas de prestataire, pas de proposition, par exemple le geste « Personne »), toute prestataire active du compte passe la garde. Rien ne vérifie `public_tokens.property_ids`, ni `biensConfies`.
- **Exemple :**
  - Une prestataire dont le lien est limité au logement A envoie `controleOuvrir` avec `property_id` = B et le `booking_id` d'un ménage sans porteuse de B, daté d'aujourd'hui ou d'avant. Les numéros de réservation Beds24 se suivent, donc se devinent.
  - Elle reçoit 200 avec les lignes contrôlées de B : le texte des étapes, y compris celles du bloc Accès, et les adresses signées pour une heure des photos d'étapes et des photos modèles.
  - C'est exactement ce que `ficheDuLogement` (l. 2128, « CONFIÉ, PAS SEULEMENT DANS LE PÉRIMÈTRE DU LIEN », constat S1 du lot 1) a fermé.
  - `controlePhoto` et `controleValider` lui permettent ensuite de rendre ce contrôle et de marquer le ménage fait. Cette partie existait déjà via `markDone`.
- **Correction :** dans `porteuseDuMenage`, quand `provider_id !== profil.id`, exiger que le logement figure dans `biensConfies`, comme `ficheDuLogement`. Au minimum pour `controleOuvrir`, et idéalement pour les trois gestes. Fermer aussi le trou existant de `menageDeCePorteur` : appliquer le périmètre sur la branche « à personne ».

Rien d'autre en sécurité :
- Toutes les requêtes du module filtrent par `user_id`, et par `property_id` quand il le faut.
- Les identifiants envoyés par le client (`ligne_id`, `point_id`, `etape_id`, la clé du ménage, le logement) sont relus en base.
- Un ménage futur est refusé.
- Un membre en lecture est refusé à l'écriture (`gardeFiche 'write'`).
- `markDone` et `controleValider` refont le tirage avant de juger.
- Tout le HTML est échappé (`esc` / `echapper`).
- Bucket privé, noms aléatoires, adresses signées.
- La migration est correcte : RLS active, `revoke` pour anon et authenticated, `search_path` fixé, `revoke execute` sur la fonction, contrainte `libelle is not null`.

### CORRECTION

**C1 — Hors ligne, le contrôle n'est pas connu et un « Fait » est jeté au retour du réseau (code d'arrivée retenu)**
- **Où :** `apps/menages/public.html` l. 3763 et 3783 (`controlesServeur` gardé en mémoire seulement), l. 3769 (`controlesARefaire`, en mémoire aussi), l. 2109 (un 4xx retire l'action de la file) ; `api/menages-public.js` l. 1253-1256 (`.slice(0, 10)` sur une liste de ménages lue sans `order`).
- **Scénario :**
  1. La prestataire ouvre l'app chez elle avec du réseau.
  2. Le téléphone ferme l'app en arrière-plan. Elle la rouvre dans un logement sans réseau : `loadData` échoue et `controlesServeur` reste `null`.
  3. « Marquer fait » part en file et le ménage s'affiche fait.
  4. Au retour du réseau, après son départ : 409, l'action est retirée, le ménage redevient « à faire ». Le bandeau vit en mémoire et disparaît au rechargement.
- **Conséquence pour le voyageur suivant :** le cron des codes d'arrivée retient son code tant que le ménage n'est pas fait (état `a_faire`). Et la prestataire n'est plus sur place pour prendre les photos.
- **Même effet** quand le ménage du jour n'est pas dans les 10 retenus. Une prestataire qui touche rarement « Fait » cumule vite plus de 10 ménages non faits sur 14 jours.
- La spec §4.3 promet que l'étape s'ouvre sans réseau. Elle ne présente l'échec qu'en cas d'exception (« l'app ne le savait pas encore ») ; ici c'est le cas courant.
- **Correction :**
  - Garder `controles` et `controlesARefaire` sur le téléphone (localStorage, comme `LS_FICHES`, effacés sur un 401).
  - Trier `aControler` par date décroissante avant de couper à 10, pour garder le ménage du jour.
  - Ne pas faire disparaître en silence un `markDone` refusé en 409 : le garder sur le téléphone comme « à refaire ».
  - Signaler à Thierry la conséquence sur le code d'arrivée.

**C2 — Valider un second bloc efface les photos d'un bloc déjà rendu (reproduit)**
- **Où :** `lib/cleaning/controle.js` l. 644-650.
- **Pourquoi :** une ligne-photo a toujours `reponse: null`, et `actives` ne contient que les lignes des blocs en attente. Donc `orphelines` emporte, ligne en base et fichier, toutes les photos des blocs validés plus tôt sur ce ménage.
- **Reproduction** (`/tmp/repro-ctl/c1.js`, sur `base-memoire`) :
  1. Déroulé validé avec sa photo.
  2. L'hôte passe Mise en place sur « À chaque ménage » et ajoute un point.
  3. Un nouveau passage refait un tirage, puis la validation de Mise en place.
  4. Résultat : 0 photo en base, 0 fichier, et l'hôte lit Déroulé « rendu » avec 0 ligne.
- **Chemin réel :** `markUndone`, puis `markDone` (409), puis `controleValider`, ou un renvoi de la file. Ce chemin est ouvert par C3.
- **Correction :** ne traiter comme orphelines que les lignes des blocs en attente (`attente.includes(x.rubrique)`), ou celles dont `ligne_id` est nul.

**C3 — Le « non » n'est pas enregistré pour un bloc « Jamais » ou sans ligne**
- **Où :** `lib/cleaning/controle.js` l. 421 (`continue` sans enregistrement).
- **Ce qui se passe :** si l'hôte change ce réglage dans la journée, le bloc est tiré au passage suivant sur le même ménage, même déjà fait. Cela contredit §4.2 : « une seule fois… ne se rejoue pas… un tirage déjà fait ne bouge pas ».
- **Effets :**
  - C'est le déclencheur de C2.
  - Un ménage déjà fait (marqué par l'hôte, « défaire / refaire » de la prestataire, renvoi de la file, `controleOuvrir`) reçoit une nouvelle demande. Le planning affiche « Contrôle attendu » sur un ménage fait, que personne ne peut plus rendre puisque le GET de la prestataire exclut les ménages faits.
- **Correction :** au premier tirage d'un ménage, enregistrer `demande: false` avec la fréquence en vigueur (`jamais`, ou un motif « sans ligne ») pour les quatre blocs. Sinon, ne pas tirer un ménage déjà présent dans `menage_done`.

**C4 — Double notification possible, ou notification perdue**
- **Où :** `lib/cleaning/controle.js` l. 651 ; `api/menages-public.js` l. 2104.
- **Doublon :** la dernière mise à jour ne vérifie pas le nombre de lignes modifiées. Deux validations simultanées rendent chacune « rendu », et l'hôte reçoit deux notifications.
- **Perte :** si `marquerFait` échoue après la validation (500), la file rejoue, reçoit `deja`, et aucune notification ne part jamais.
- **Correction :** `.select('rubrique')` sur la mise à jour, et ne notifier que si des lignes ont réellement changé. Prévenir après `marquerFait` en se fondant sur cet état.

Ce qui est correct :
- Tirage : une seule insertion avec `ignoreDuplicates`, puis relecture.
- « 1 sur 2 » : le « non » est enregistré.
- Fréquences en jours : calculées sur les dates, sur le dernier contrôle rendu, lecture limitée à 1 ligne.
- Validation : rejouer est sans effet (`deja`), la photo est obligatoire, une ligne supprimée ne bloque pas, une ligne ajoutée fait refuser, un bloc vidé se valide vide.
- Les trois issues ok / refus / panne sont tenues côté serveur.
- Lectures : paginées ou limitées.

### MINEURS
- **M1** — Le GET du matin (`api/menages-public.js` l. 1249-1270) envoie dans le JSON le tirage du jour ; une clé absente veut dire « pas de contrôle ». Et toucher « Fait » puis « ‹ Retour » le montre aussi. La promesse §4.2 « ne le connaît pas avant d'avoir touché Fait » ne tient donc qu'au « jamais avant le jour ». À soumettre à Thierry.
- **M2** — En aperçu de l'hôte (`apercu=1`), le GET fait quand même le tirage. `public.html` (l. 3802 et suivantes) dit pourtant que l'aperçu ne doit rien tirer. Sauter le bloc contrôle quand `enApercu(req)`.
- **M3** — Le budget §4.6.7 n'est pas tenu : en ligne, chaque « Fait » appelle `controleOuvrir` avant `markDone`, même sans aucun contrôle réglé (`public.html` l. 3802). On peut se fier au GET plus le repli sur le 409.
- **M4** — Des fichiers restent dans le bucket sans jamais être effacés, hors purge D8 :
  - deux envois simultanés de photo sur la même ligne (l'un des nouveaux fichiers est perdu) ;
  - une ligne passée de photo à case (l'écriture de la case remet `chemin` à `null`) ;
  - les suppressions en cascade (ménage supprimé, compte supprimé).
- **M5** — `purgerPhotos` traite au plus 500 photos par jour, et le marqueur est posé même quand le lot est plein : un retard ne se rattrape jamais. Boucler, ou ne pas poser le marqueur quand `effacees === max`.
- **M6** — `lireReponses` ne rend pas la photo modèle. La spec §4.4 dit « chaque photo à côté de son modèle », et le commentaire l. 694-698 l'annonce aussi.
- **M7** — `lib/notifications/catalogue.js` l. 11-12 dit « NOTIFICATION SEULE par défaut », ce que la spec §4.4 a retiré. Commentaire périmé.
- **M8** — Si l'hôte marque fait après le tirage du matin, la marque reste « attendu » sur le planning pour toujours.
- **M9** — Une panne côté planning (`api/garde.js` l. 570-585) retire les marques sans rien signaler : l'hôte lit « pas de contrôle ». Ajouter un indicateur de panne dans la réponse.
- **M10** — Côté téléphone :
  - les photos modèles et les photos d'étapes du contrôle ne sont pas gardées pour le hors-ligne (adresses valables une heure) ;
  - le cache `menages-controles-photos-v1` n'est pas vidé sur un 401, contrairement à `oublierFiches` (l. 2197).
- **M11** — Petites faiblesses de lecture et de base :
  - le comptage des « Pas fait » dans `etatsControles` n'est pas paginé (troncature possible en théorie) ;
  - le GET appelle `lignesDuControle` un ménage après l'autre, jusqu'à 10 ;
  - la migration n'impose aucune cohérence entre `forme`, `reponse` et `chemin` dans `controle_reponses`.

### Fichiers lus
- **Dans la plage :** api/menages-public.js, api/menages.js, api/garde.js, api/cron.js, lib/cleaning/controle.js, lib/notifications/catalogue.js, lib/notifications/evenements-menages.js, lib/notifications/textes.js, migrations/2026-12-27-menage-controles.sql, migrations/2026-12-27-controle-menage-controles.sql, apps/menages/public.html, apps/menages/sw.js, pages/menages.html, pages/guide.html, shared/aide/reperes/menages.json, shared/ui.css (diff), docs/specs/spec-fiches-menage.md (§4), tests/fiches-menage-controle.test.js (en-tête), tests/outils/base-memoire.js (en-tête).
- **Hors plage, lus pour le contexte seulement, aucun constat n'y porte :** lib/cleaning/fiche.js (`biensConfies`, `normaliserEtape`), lib/cron-arrival-code.js (retenue du code d'arrivée tant que le ménage n'est pas fait), CLAUDE.md.

### Suite donnée à la review 1

Constats vérifiés dans le code avant d'être corrigés ; les cinq constats de sécurité et
de correction sont confirmés. Chaque correctif a son test, rouge contre `e3a9ec1d` et
vert après (contre-épreuve par `git archive`, hors de l'arbre).

- **S1 — corrigé.** `porteuseDuMenage` exige `biensConfies` pour tout ménage qui n'est
  pas le sien (ménage à personne, ou absent de la table), sur les trois gestes ; une panne
  de cette lecture est un 503. Tests : « S1 · PRESTATAIRE … ».
  **Non corrigé dans ce lot, et signalé** : la branche « à personne » de
  `menageDeCePorteur` laisse toujours `markDone` / `markUndone` à toute prestataire du
  compte sur un ménage que personne ne porte. C'est un comportement antérieur au lot,
  partagé par d'autres écrans : à trancher avec Thierry, dette à inscrire.
- **C1 — corrigé.** Le planning trie le plus récent d'abord avant la coupe à dix ; l'app
  garde les contrôles annoncés et les « Fait » à refaire sur le téléphone
  (`menages-controles-v1`), les relit au démarrage, les efface sur un 401 (photos en
  attente comprises). La conséquence sur le code d'arrivée est écrite dans la spec (§4.3)
  et dite à Thierry à la remise.
- **C2 — corrigé.** Les photos orphelines ne sont cherchées que dans les blocs validés par
  l'appel.
- **C3 — corrigé.** Le tirage enregistre les quatre blocs d'un coup ; un ménage tiré ne se
  retire plus.
- **C4 — corrigé.** La mise à jour de `valide_le` relit ce qu'elle a changé ; rien changé =
  « déjà rendu ». L'hôte est prévenu juste après la validation faite par l'appel, avant
  `marquerFait`.
- **M2 — corrigé** (le planning en aperçu ne tire rien). **M3 — corrigé** (aucun appel de
  plus au « Fait » sans contrôle annoncé). **M5 — corrigé** (un lot de purge plein ne pose
  pas le marqueur). **M7 — corrigé** (commentaire du catalogue). **M10 — corrigé pour le
  401** (contrôles et photos en attente effacés). **M11 — corrigé pour le comptage** (les
  « Pas fait » se lisent en pages ; le double en mémoire coupe désormais à 1000 lignes
  comme PostgREST, sans quoi le test passait contre le code qui tronque).
- **Reportés, dettes à inscrire (numéros à donner par le chef de file)** :
  - M1 — le planning porte le tirage du jour dans sa réponse (nécessaire pour le hors
    ligne) : la promesse « elle ne le sait pas avant le Fait » ne tient que pour qui ne lit
    pas la réponse du serveur. Question produit pour Thierry.
  - M4 — fichiers restés dans `menage-controles` (deux envois simultanés sur une ligne, une
    ligne passée de photo à case, suppressions en cascade) ; à rattacher à la dette 171.
  - M6 — la fiche du ménage ne montre pas la photo modèle à côté de la photo prise.
  - M8 — un ménage marqué fait par l'hôte après le tirage garde la marque « attendu ».
  - M9 — une panne des contrôles sur le planning retire les marques sans le dire.
  - M10 (reste) — photos modèles et photos d'étapes du contrôle non gardées hors ligne.
  - M11 (reste) — `lignesDuControle` appelée ménage par ménage (dix au plus) ; aucune
    contrainte de cohérence `forme` / `reponse` / `chemin` en base.

## Review 2 (dernière) — plage `e3a9ec1d201b8bb36b13fec88060c2386cc6349c..e16c3852558ee5feed7ba4f627111b8b630db470`, diff des correctifs (27 décembre 2026)

Arbre relu : `/home/claude/hotesmart-fiches-lot2`, branche `menages-fiches-lot2`, HEAD `e16c3852558ee5feed7ba4f627111b8b630db470`. Plage relue : `e3a9ec1d201b8bb36b13fec88060c2386cc6349c..e16c3852558ee5feed7ba4f627111b8b630db470` (11 fichiers, un commit). Je n'ai rien modifié dans l'arbre.

J'ai lancé les trois fichiers de tests touchés : 123 sur 123 verts. `tests/outils/base-memoire.js` n'est utilisé que par `tests/fiches-menage-controle.test.js`, donc la nouvelle coupe à 1000 lignes ne change aucun autre fichier.

Deux choses ont été faites hors de l'arbre :
- une reproduction, dans `/tmp/repro-ctl2/ordre.js` ;
- une contre-épreuve, dans `/tmp/ctr-old-lot2` (code de `e3a9ec1d` extrait par `git archive`, avec les tests de `e16c3852`).

### 1. Les correctifs ferment-ils S1, C1, C2, C3, C4 ?

**S1 — fermé** pour les trois gestes.
- `porteuseDuMenage` (`api/menages-public.js` l. 2058-2072) appelle `biensConfies` avant toute lecture ou écriture du contrôle, sur les deux cas que laisse passer `menageDeCePorteur` : un ménage sans ligne, et un ménage que personne ne porte.
- Une panne donne 503. Le refus vient avant le tirage, comme le vérifie le test.
- La réponse 409 de `markDone` ne contient ni texte ni photo.
- Reste ouvert, et déjà déclaré : `markDone` et `markUndone` sur un ménage que personne ne porte.

**C1 — partiellement ouvert.**
- Côté serveur, c'est fermé : le tri par date décroissante est bien fait avant la coupe à dix.
- Côté app, un contrôle annoncé survit bien à une réouverture sans réseau.
- Mais la liste des « Fait » à refaire est effacée à chaque réouverture avec réseau : voir **C5**.

**C2 — fermé.** Les photos orphelines ne sont cherchées que dans les blocs en attente (`lib/cleaning/controle.js` l. 655-656). La colonne `rubrique` existe bien en base (non nulle). Depuis C3, le cas « second bloc validé après un premier » n'arrive presque plus : le correctif est surtout une protection.

**C3 — fermé pour un nouveau tirage.**
- Les quatre blocs sont enregistrés d'un coup, et un ménage déjà tiré n'est plus tiré à nouveau (`if (tirages.has(id)) continue`, l. 425).
- `frequence` est une colonne texte libre, donc la valeur `'jamais'` est acceptée.
- Reste un cas : un **premier** tirage sur un ménage déjà fait. Voir M14 : défaut antérieur au lot, de la même famille que M8.

**C4 — fermé.**
- **Doublon :** `update … .is('valide_le', null).select('rubrique')`. Postgres relit la condition sous le verrou de ligne : la seconde validation trouve 0 ligne et répond `deja`. Si deux validations se croisent dans un ordre différent, Postgres en interrompt une (blocage mutuel) : 503, puis rejeu, puis `deja`.
- **Perte :** la notification part avant `marquerFait`. En ligne, un 500 renvoie l'action dans la file (`mettreEnFileControle`). Au rejeu : `deja`, pas de deuxième notification, puis `marquerFait`.
- Le prix accepté : pendant le court délai avant le rejeu, l'hôte est prévenu alors que le ménage n'est pas encore marqué fait.

**Variables utilisées avant leur déclaration dans `public.html` : aucune.** `init()` n'est appelée qu'en l. 6986, après toutes les déclarations du module. `LS_CONTROLES` (l. 3788), `porteurFiches` (l. 4356) et `controlesARefaire` (l. 3771) ne sont lus qu'à l'exécution.

### 2. Défauts nouveaux

#### SÉCURITÉ
Aucun constat nouveau.

#### CORRECTION

**C5 — Une réouverture avec réseau efface les « Fait » à refaire (C1 reste ouvert dans le cas le plus courant).**
- **Où :** `apps/menages/public.html` :
  - l. 3818-3822 : `appliquerControlesDuServeur` appelle `garderControles()` ;
  - l. 4126-4131 : la relecture de ce qui est gardé ne se fait que dans `brancherControle` ;
  - ordre de démarrage : `await loadData` en l. 1797 (qui appelle `appliquerControlesDuServeur` en l. 2212), puis `brancherControle()` seulement en l. 1868.
- **Scénario :**
  1. Un « Fait » envoyé hors ligne est refusé (409). Il est noté dans `menages-controles-v1.aRefaire`.
  2. Le téléphone ferme l'app. Elle la rouvre avec du réseau.
  3. `loadData` réussit. `garderControles()` écrit `{ controles: <planning frais>, aRefaire: [] }` : à ce moment, la liste en mémoire n'a pas encore été relue.
  4. `brancherControle` relit ensuite cette liste vide. Le bandeau disparaît, et le ménage redevient « à faire » sans explication.
- C'est exactement l'effet que C1 devait fermer. Le code d'arrivée du voyageur suivant reste retenu.
- **Reproduit** (`/tmp/repro-ctl2/ordre.js`, ordre réel du démarrage) :
  - `aRefaire` après un démarrage en ligne : `[]` ;
  - sur le téléphone : `{"porteur":"0123456789ab","controles":{},"aRefaire":[]}`.
- **Variante :** si l'écriture en `localStorage` échoue (stockage plein), `brancherControle` remet par-dessus le planning frais un planning plus ancien.
- **Correction :**
  - Relire `menages-controles-v1` dans `loadLocalState()` (l. 1901), qui s'exécute avant `await loadData`, et retirer cette relecture de `brancherControle`.
  - Ajouter un test qui suit l'ordre réel : appliquer le planning, **puis** brancher (voir M13).
  - Corriger ensuite la phrase de la spec « ce bandeau survit au rechargement » (`docs/specs/spec-fiches-menage.md` l. 393) et la « Suite donnée » de `docs/recette/reviews-menages-fiches-lot2.md`, qui annonce C1 corrigé.

#### MINEURS

**M12 — Ce qui reste sur le téléphone quand le lien change.**
- **Où :** `apps/menages/public.html` l. 3789-3795 (`lireControlesGardes`).
- **Ce qui se passe :** une sauvegarde laissée par un autre lien est ignorée, mais pas effacée. Elle reste en `localStorage` jusqu'à la première lecture réussie du nouveau lien. Elle contient le texte des étapes, bloc Accès compris.
- La fiche du logement, elle, efface dans ce cas (`oublierFiches(null)` quand l'empreinte du lien diffère).
- **Correction :** `localStorage.removeItem(LS_CONTROLES)` quand l'empreinte du lien diffère.

**M14 — Premier tirage sur un ménage déjà fait (défaut antérieur, reste de C3, même famille que M8).**
- **Où :** `api/menages-public.js` l. 598-606 : `markDone` appelle `controleDuMenage`, qui tire, sans regarder `menage_done`.
- **Scénario :**
  1. Elle touche « Fait » hors ligne à 9 h. L'action part en file.
  2. L'hôte marque le ménage fait à 10 h. Aucun tirage n'a encore eu lieu.
  3. Le réseau revient à 18 h. Le rejeu de `markDone` fait le tirage, qui demande un contrôle (bloc « À chaque ménage »).
  4. Résultat : un 409, et la marque « attendu » à jamais sur le planning de l'hôte.
- **Correction :** ne pas tirer un ménage déjà présent dans `menage_done` (la seconde option proposée en C3). Cela fermerait aussi M8.

**M15 — Le test C2 contient une ligne sans effet.**
- **Où :** `tests/fiches-menage-controle.test.js` l. 793-794.
- La ligne remet à `null` une valeur qui l'est déjà, et le commentaire « le tirage le permet bloc par bloc » n'est plus vrai depuis C3.
- **Correction :** retirer la ligne et dire que l'état est simulé.

**M16 — À dire à Thierry avant la recette.**
- Depuis C3, les quatre « non » s'enregistrent dès la première lecture du planning, en général le matin.
- Un contrôle activé par l'hôte dans la journée ne vaut donc pas pour le ménage du jour si l'app de la prestataire a déjà été ouverte.
- C'est conforme à la spec §4.2, mais cela se lira facilement comme une panne en recette.

### 3. Les tests prouvent-ils ce qu'ils annoncent ?

Contre-épreuve sur le code de `e3a9ec1d` : 25 rouges sur 123.

- **Tests qui échouent bien contre l'ancien code, sur ce qu'ils vérifient :** S1 (×2), C4 (×2), C2, C3 (×2), M5, M11. M11 n'est probant que grâce à la nouvelle coupe à 1000 lignes du double de base.
- **Les tests de l'app (fichier `fiches-menage-controle-pwa-dom`) :** contre l'ancien code, les 15 échouaient, mais à cause d'une erreur au montage : le banc de test appelle `oublierControles`, qui n'existait pas. Leur rouge ne prouvait donc rien. Une fois ce montage neutralisé, les 10 anciens passent et les 5 nouveaux (C1 ×3, M3, M10) restent rouges : ils échouent donc bien sur ce qu'ils vérifient.
- **M13 — un test ne prouve pas ce qu'il annonce.** Le test « C1 · … le bandeau survit au rechargement » (`tests/fiches-menage-controle-pwa-dom.test.js` l. 317) passe, alors que l'affirmation est fausse dans la vraie page (C5). Le banc de test fait `brancherControle()` (l. 110) **avant** `appliquerControlesDuServeur` (l. 115), soit l'ordre inverse de `init()`. **Correction :** monter dans l'ordre de la page, ou vérifier dans le source que la relecture précède `await loadData`.
- **M17 — tests qui ne vérifient que le texte du code.** « C1 et M2 · LE PLANNING… » (`tests/fiches-menage-controle.test.js` l. 897), ainsi que la vérification du branchement du 401 dans `tests/fiches-menage.test.js`, cherchent une chaîne dans le source sans rien exécuter. Aucun test ne lance la lecture du planning de la prestataire. **Correction :** l'exécuter avec onze ménages, dont celui du jour en dernier, et avec `apercu=1`, puis vérifier les clés de `controles` et qu'aucune ligne de `controle_tirages` n'a été écrite.

### Fichiers lus
- **Dans la plage :** `api/menages-public.js`, `apps/menages/public.html`, `lib/cleaning/controle.js`, `lib/notifications/catalogue.js`, `tests/fiches-menage-controle.test.js`, `tests/fiches-menage-controle-pwa-dom.test.js`, `tests/fiches-menage.test.js`, `tests/outils/base-memoire.js`, `docs/recette/reviews-menages-fiches-lot2.md`, `docs/specs/spec-fiches-menage.md` (diff), `docs/kb/menage.md` (diff).
- **Hors plage, lus pour le contexte seulement, aucun constat n'y porte :**
  - `lib/cleaning/fiche.js` (`biensConfies`) ;
  - `migrations/2026-12-27-menage-controles.sql` (colonnes `rubrique` et `frequence`) ;
  - `apps/menages/sw.js` (les appels `/api` ne sont pas mis en cache).

### Suite donnée à la review 2

Aucun constat de sécurité : selon la règle du dépôt, les correctifs passent **sans
nouvelle review**. Contre-épreuve sur `e16c3852` : les tests de M12, C5 (dans le
source de la page) et M14 rougissent ; le test de comportement C5 passe des deux côtés
parce que le banc de `e16c3852` branchait avant d'appliquer le planning — c'est le test
sur l'ordre de `init()` qui tient le constat.

- **C5 — corrigé.** La relecture de `menages-controles-v1` est faite par
  `loadLocalState()`, avant `await loadData`, et retirée de `brancherControle`. Le banc du
  test suit désormais l'ordre de la page (relecture, planning, branchement), et un test
  vérifie cet ordre dans `init()`. C1 est donc fermé.
- **M12 — corrigé.** Une sauvegarde d'un autre lien est effacée, pas seulement ignorée.
- **M13 — corrigé** avec C5 (ordre du banc).
- **M14 — corrigé.** `markDone`, `controleOuvrir` et `controleValider` ne tirent plus un
  ménage déjà présent dans `menage_done` ; un contrôle tiré avant reste à rendre. Ferme
  aussi le chemin principal de M8 (le reste de M8 — l'hôte marque fait APRÈS le tirage du
  matin et personne ne rend le contrôle — demeure, voir la liste des reports).
- **M15 — corrigé** (ligne sans effet retirée, état simulé dit comme tel).
- **M16 — écrit dans la spec (§4.2) et dit à Thierry avant la recette.**
- **M17 — reporté** (dette à inscrire) : le tri avant la coupe à dix et l'absence de tirage
  en aperçu sont vérifiés dans le source, pas en exécutant la lecture du planning de la
  prestataire.

### Dettes inscrites (numéros donnés par le chef de file, 27 décembre 2026)

`docs/kb/dettes-v1.md` : 211 (M1), 212 (M6), 213 (M8, reste), 214 (M9), 215 (M10, reste),
216 (M11, reste), 217 (M17), 218 (partie antérieure de S1 : `markDone` / `markUndone` sur
un ménage sans porteur). M4 est rattaché à la dette 171.

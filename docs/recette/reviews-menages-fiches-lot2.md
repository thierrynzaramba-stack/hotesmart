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

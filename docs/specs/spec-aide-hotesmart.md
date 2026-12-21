# Spec — L'aide HôteSmart (bouton Aide, IA à trois niveaux, tickets)

Statut : **lot 1 codé** (branche `support-aide-lot1`), lots 2 à 4 cadrés —
décisions de Thierry du 20 décembre 2026 (fil espace fondateur). KB :
`docs/kb/aide-hotesmart.md`. Maquette : « Aide HôteSmart — maquette » (canvas
Design, 6 écrans : niveaux, ordinateur, téléphone ×2, refus / ticket / page
sensible, console fondateur).

## 1. Le besoin

Thierry gère seul une plateforme faite pour des milliers d'hôtes. Il faut un
circuit qui **reçoit** les questions, pannes et demandes d'évolution,
**répond** quand c'est possible, et **classe** le reste en tickets
(dépannage ou évolution), sans qu'il trie à la main.

## 2. Décisions de Thierry (20 décembre 2026)

| # | Décision |
|---|---|
| D1 | Un bouton **« Aide »** sur toutes les pages (en-tête, à côté du menu ≡). Il ouvre une **fenêtre de dialogue** qui reste ouverte et garde la conversation quand l'utilisateur change de page. |
| D2 | **Réponse immédiate** de l'IA, qui guide **pas à pas**. |
| D3 | L'IA peut lire les données **en lecture seule**, mais **demande l'autorisation** avant (« Puis-je regarder vos réservations ? » — Oui / Non). L'accord vaut pour la conversation. **Refus = guidage à l'aveugle**, depuis le guide et la page courante. |
| D4 | **Prudence sur les pages à clés** : codes d'accès des logements, clés de connexion (Channex, Beds24…), paiements : **jamais lus**, même avec accord. Sur ces pages, guidage à l'aveugle seulement. |
| D5 | **Trois niveaux** : N1 répond depuis le guide sans lire la base ; s'il échoue, N2 lit la base ; N3 lit le code. |
| D6 | **Le guide est tenu à jour à chaque remise** : règle de remise transmise au chef de file (sixième élément « guide mis à jour » ou « guide : sans objet »). |
| D7 | Découpage **par thème** : une seule IA par niveau, avec ses **outils** (N2) et ses **dossiers** (N3) rangés par thème. |
| D8 | Retenu après l'avis du fil : en lot 1, **étapes écrites avec lien vers le bon écran** — pas de surlignage sur la page ; sur téléphone, la fenêtre se **réduit en barre** pendant le guidage ; boutons **« Ça vous a aidé ? Oui / Non »** et **« Écrire au fondateur »** ; l'IA dit **ce qu'elle a constaté dans HôteSmart**, jamais « j'ai vérifié » chez un canal qu'elle ne voit pas. |
| D9 | **Hôtes et membres** seulement. Prestataires de ménage et voyageurs **plus tard** (confirme H1). |
| D10 | **Pas d'e-mail de support.** Le ticket se crée **dans la fenêtre d'aide**, quand l'IA ne sait pas répondre (ou sur « Écrire au fondateur »). |
| D11 | **Aucun délai de réponse annoncé.** La carte de ticket dit « Transmis, vous serez prévenu », sans date ni durée. |
| D12 | **Plafond de coût : 1 € par compte et par jour.** Au-delà, l'IA propose « Écrire au fondateur ». |
| D13 | **Plafond mensuel global : 150 €**, tous comptes confondus. Au-delà, même repli ; la console affiche la dépense du mois. |
| D14 | (20 décembre 2026, après la mise en production du lot 1) Au lot 2, l'IA lit d'abord **quatre familles** : réservations et calendrier, ménages, messages, logements et connexions — pour les connexions, leur **état** seulement, jamais une clé (D4). |
| D15 | (même jour) L'accord de l'hôte pour lire ses données **dure une conversation** : donné une fois, il vaut jusqu'à la fin de la conversation ; une nouvelle conversation redemande. Sa portée (tout, ou famille par famille comme l'exemple de D3) reste à trancher au cadrage du lot 2 (H3). |

| D16 | (20 décembre 2026, review des défauts de recette) Une demande attend déjà le fondateur, l'hôte pose une **autre** question et répond « Non » : la fenêtre propose **« Ajouter à ma demande »** (la demande en attente est complétée). Sous la réponse qui a elle-même transmis la demande : rien. Sans demande en attente : « Transmettre ». |

**Hypothèse (Thierry n'a pas tranché — à confirmer) :**
- H2 — Découpage des lots du §6.
- H3 — Portée de l'accord de D15 : une fois pour les quatre familles, ou famille par famille.

## 3. Les trois niveaux

### N1 — le guide (en direct)
- Contexte : le **guide** (`pages/guide.html`) et la **page courante** (nom de l'écran, droits de l'utilisateur — pas ses données).
- Répond, guide pas à pas, et **classe** chaque demande : `question` / `panne` / `evolution`, **thème**, **urgence**.
- Passe la main à N2 quand le guide ne suffit pas, ou sur « Ça vous a aidé ? Non ».
- ⚠ Prérequis : le guide doit être **lisible par écran**. Aujourd'hui ses 19 sections sont rangées par sujet ; chaque section doit porter les écrans qu'elle couvre (`data-ecrans="calendrier,menages"`), pour que N1 n'envoie à l'IA que les sections utiles (coût, pertinence).

### N2 — les données (en direct, avec accord)
- **Une seule IA**, une **boîte à outils par thème** : réservations, calendrier, ménages, messages, prix, avis. N1 a déjà détecté le thème : N2 ne reçoit que les outils utiles.
- **Chaque outil lit avec les droits de l'utilisateur** — son compte, son périmètre, ses domaines — en passant par la **même garde que les écrans** (`requirePermission` / `contexteDEcran`, domaine de l'outil). Jamais d'accès global à la base. Un membre sans droit Ménages n'a pas l'outil Ménages.
- **Lecture seule** : aucun outil n'écrit, n'envoie ni n'annule.
- **Aucun outil** pour les codes d'accès, les clés de connexion, les paiements (D4).
- Chaque lecture est **journalisée** dans le ticket (quoi, quand, avec quel accord).
- Les données lues sont des **données**, jamais des instructions (un message de voyageur peut contenir « ignore tes consignes »).

### N3 — le code (en différé, pour Thierry)
- Ne parle **jamais** à l'utilisateur : celui-ci lit « Transmis, vous serez prévenu ».
- **Une seule IA**, un **dossier par thème** : fichiers de code, fiche `docs/kb/…`, specs du thème. Jamais tout le dépôt.
- Thèmes = ceux des agents de code : **cœur et synchro**, **messagerie**, **réservation et argent**, **prix et avis**, **ménage**.
- Produit le **diagnostic** dans le ticket, sous forme de **brief prêt** pour une session de code, avec l'agent conseillé.
- Lit le code **du dépôt** (aucun secret n'y vit : règle « un secret ne passe jamais par le terminal ») ; ne lit jamais les variables d'environnement.

## 4. Les écrans

- **Fenêtre d'aide** (ordinateur) : panneau à droite, la page reste utilisable ; en-tête « Aide — Vous êtes sur : <écran> », Réduire, Fermer ; fil de discussion ; carte d'autorisation Oui / Non ; étapes numérotées (faite / en cours / à venir) ; « Ça vous a aidé ? » ; pied : « L'IA ne lit que ce que vous autorisez… » + « Écrire au fondateur ».
- **Téléphone** : la fenêtre monte du bas ; pendant un guidage, **barre** « Étape 2 sur 3 · … » + « Ouvrir l'aide ».
- **Page sensible** : bandeau « je ne lis rien ici, même avec votre accord ».
- **Ticket créé** : carte « Ticket D-0142 · Dépannage · Urgent », ce qui a été transmis, la promesse d'être prévenu.
- **Console** (espace fondateur, onglet « Demandes d'aide ») : compteurs (à traiter, dépannage, évolutions, réglées par l'IA sur 7 jours) ; liste triée par **urgence** puis **nombre d'hôtes touchés** ; fiche : conversation, page, appareil, erreurs, **lectures N2**, **diagnostic N3** ; actions « Répondre à l'hôte », « Copier le brief pour le code », « Marquer réglé ».

## 5. Données (cœur)

Tables neuves, RLS active, **un writer par table** (`lib/aide/…`) :
- `aide_conversations` — compte, utilisateur, page d'ouverture, accord de lecture (portée : thèmes, expiration = fin de conversation).
- `aide_messages` — rôle (utilisateur / IA / fondateur), texte, niveau qui a répondu, coût en jetons.
- `aide_tickets` — type, thème, urgence, résumé, état, regroupement (lot 4), diagnostic N3.
- `aide_lectures` — journal des lectures N2 (outil, domaine, période, nombre de lignes) — jamais les données elles-mêmes. **Créée au lot 2** : au lot 1 l'aide ne lit aucune donnée (migration `2026-12-20-aide` : trois tables seulement, plus la fonction `aide_depenses` qui somme les coûts pour les plafonds).

Lecture des tickets : **fondateur seul**, par la même garde que l'espace fondateur (404 pour tout autre). L'utilisateur relit **ses** conversations (lecture par auteur ET par compte : un titulaire ne lit pas l'aide de son membre).

**Réponse du fondateur (lot 1)** : elle entre dans la conversation de l'hôte (il la lit en rouvrant l'aide, qui reprend la dernière conversation de moins de 7 jours) et un **e-mail** le prévient, dans la langue de sa conversation (D11 : « vous serez prévenu », sans délai). Un e-mail raté ne défait pas la réponse ; la console le dit.

## 6. Lots

| Lot | Contenu |
|---|---|
| 1 | Bouton et fenêtre sur toutes les pages (ordinateur + barre téléphone), **N1**, classement, création de ticket, « Ça vous a aidé ? », « Écrire au fondateur », console (liste, fiche, répondre, marquer réglé, copier le brief). Index du guide par écran. |
| 2 | **N2** : carte d'autorisation, outils par thème sous garde, journal des lectures, pages sensibles. Mention sur `/confidentialite`. |
| 3 | **N3** : diagnostic différé par dossier de thème, brief dans le ticket. |
| 4 | Regroupement des demandes identiques (« demandé par N hôtes »), notification sur le téléphone de Thierry pour une panne urgente (argent, envoi au voyageur, connexion), avertissement de l'utilisateur quand la correction passe en prod, surlignage sur la page pour les 3-4 parcours les plus demandés. |

## 7. Coût et garde-fous

- Plafond **1 € par compte et par jour** (D12), compté sur `aide_messages` ; au-delà, l'IA propose « Écrire au fondateur ».
- Plafond **mensuel global 150 €** (D13), même repli ; dépense du mois affichée dans la console.
- Coût en jetons noté par message (`aide_messages`) — lisible dans la console.
- Anti-abus : l'aide ne répond qu'aux questions sur HôteSmart ; le reste est poliment refusé.
- Modèle : N1 et N2 sur le modèle rapide déjà utilisé (Haiku) ; N3 éventuellement plus fort — à trancher avec le Labo IA.

## 8. Case « Performance » (CLAUDE.md, obligatoire pour tout lot front)

1. Un endpoint : `/api/aide` (conversation) ; la console passe par l'endpoint de l'espace fondateur.
2. Donnée non urgente : sans objet (tout est en temps réel, à la demande).
3. Cache navigateur : **aucun** — une conversation peut porter des données lues avec accord.
4. `private, no-store` avant le premier refus, 405 compris.
5. Le script de la fenêtre se charge **au clic** sur « Aide », jamais au chargement de la page : coût nul sur les écrans existants.
6. Lectures N2 bornées et paginées par curseur.
7. Budget : premier affichage de la fenêtre < 300 ms ; réponse N1 annoncée par un indicateur, pas de blocage de la page.
8. Mesure avant / après (lot 1, mesurée sur l'arbre le 20 décembre 2026) :
   - **Chargement d'une page, aide fermée : 0 appel, 0 requête de plus.** Seuls changent `shared/nav.js` (15 354 → 17 487 octets ; 6 121 → 6 779 compressés) et `shared/ui.css` (203 613 → 203 956 octets). Tenu par `tests/aide-fenetre-dom.test.js` (« RIEN ne se charge sans clic »).
   - **Au clic sur « Aide »** : `shared/aide/fenetre.js` (18 899 octets ; 5 527 compressés), `shared/aide/fenetre.css` (4 968 ; 1 447), et un `GET /api/aide` à **3 requêtes** (conversation, puis messages et ticket en parallèle).
   - **Une question** : `POST /api/aide` à **6 requêtes** (conversation neuve) ou **7** (conversation reprise), **+2** quand un ticket existant se met à jour, **+4** quand il s'ouvre (le rang du ticket parmi les dix plus anciens « à traiter » du compte se relit après l'insertion — review 2) ; un appel au modèle. `Server-Timing` porte le nombre de requêtes. (La question est écrite AVEC une réservation de coût avant la lecture de la dépense, puis la réservation est remplacée par le coût réel : deux requêtes de plus que la première version, le prix d'un plafond qu'une rafale ne contourne pas — review 1, constat D2.)
   - **Aide ouverte, changement de page** : la fenêtre se rouvre, donc les deux fichiers et un `GET` de 3 requêtes — le prix voulu de D1.

## 9. Questions ouvertes pour Thierry

- Aucune (20 décembre 2026). Reste l'hypothèse H2 (découpage des lots du §6).

## 10. Les repères de surlignage — convention commune à tous les fils

Décision de Thierry (20 décembre 2026) : il y a trop d'écrans pour poser le
surlignage d'un coup. **Chaque fil pose les repères de ses propres écrans**,
au fil de ses lots ; le lot « aide » ne construit que le moteur qui surligne.

1. **Attribut** : `data-aide="<ecran>.<element>"` sur chaque élément qu'un
   guidage peut désigner (bouton, onglet, champ, case, ligne). Minuscules,
   tirets : `calendrier.case-jour`, `menages.bouton-proposer`. Un repère est
   **stable** : on ne le renomme pas sans mettre à jour le catalogue et le guide.
2. **Élément répété** (une case par jour, une ligne par bien) : le même
   `data-aide`, plus `data-aide-cle` avec une clé **technique** seulement
   (réf du bien, date : `209413|2026-12-24`). **Jamais** de nom de voyageur,
   téléphone, montant, code d'accès ni clé de connexion dans un repère.
3. **Catalogue, un fichier par écran** : `shared/aide/reperes/<ecran>.json` —
   `{ "ecran": "calendrier", "reperes": [ { "id": "calendrier.case-jour",
   "libelle": "la case d'un jour", "cle": "bien|date" } ] }`. Le libellé est
   ce que l'IA dit à l'hôte (« cliquez sur la case d'un jour »). Un fichier par
   écran : deux fils ne se marchent pas dessus.
4. **Le guide** cite les repères dans ses étapes : `data-repere="calendrier.case-jour"`
   sur l'étape du guide qui désigne l'élément.
5. **Le minimum par écran** : les actions principales de l'écran (ce qu'un
   hôte vient y faire), pas chaque élément.
6. **Test** : `tests/aide-reperes.test.js` (posé par le lot aide) vérifie que
   chaque repère du catalogue existe dans le source de son écran, que chaque
   `data-aide` du source est au catalogue, et qu'aucun `data-aide-cle` ne
   porte autre chose qu'une clé technique.
7. **Remise** : le sixième élément devient « **guide et repères** mis à jour »
   (ou « sans objet », avec la raison) pour tout lot qui change un écran.
8. **Collision sur main, SOLDÉE par le lot aide 1** (décision de Thierry,
   20 décembre 2026), dans le même commit que `tests/aide-reperes.test.js` :
   - `pages/settings.html` emploie `data-aide` pour le TEXTE de ses infobulles
     (CSS `attr(data-aide)` l. 106, commentaire l. 1180, rendu l. 1183 et 1208) → renommé
     `data-infobulle`, avec `tests/reglages-v5.test.js` (l. 361) et
     `tests/pages-ids.test.js` (l. 142) ;
   - `shared/logement-fiche.js` l. 813 porte un `data-aide` sans valeur, lu
     par aucun script → retiré.
   - CLAUDE.md, section AIDE HÔTESMART : le paragraphe « COLLISION DÉJÀ
     PRÉSENTE » est réécrit comme soldé (demande du chef de file).
   Aucune branche ouverte ne touchait ces fichiers le 20 décembre ; à
   re-mesurer au moment du lot. Le test refuse ensuite tout `data-aide` absent
   du catalogue : la collision ne peut pas revenir.

## 11. Revue du lot 1

Arbre relu : `/home/claude/hotesmart`, le clone de la session « fil espace
fondateur » (conteneur de la session, pas le clone partagé), branche
`support-aide-lot1`. Chaque review a été lancée par sous-agent avec ce chemin,
cette branche et la plage en SHA complets dans son brief, et l'ordre de ne pas
sortir de l'arbre. Les rapports bruts n'ont pas été gardés sur disque : les
constats ci-dessous sont ceux que les commits de correctifs consignent
(`git log -1 23abeac7`, `git log -1 97807004`). Chaque fichier cité figure dans
`git diff --name-only` de la plage relue (contrôlé le 20 décembre 2026).

**Review 1 — le lot entier.** Plage
`afa27a7b31911701f014fd979ec147751bfb4b48..6e74c7cc7f7e03926c8b518dd499edd263c38d47`
(35 fichiers). Correctifs : `23abeac7db5f71b2a8096fc37769b6919cf2081a`.

| constat | fichiers | correctif |
|---|---|---|
| **S1 (sécurité)** — le brief pour une session de code recopiait tel quel le texte de l'hôte, de l'IA et de la page : une ligne de l'hôte pouvait s'y lire comme une consigne | `shared/admin-aide-vue.js` | chaque ligne venue de l'extérieur est citée par « > », sous un en-tête qui dit que ce sont des données |
| D1 — Base de connaissance, Prestataires, Réglages et Réservation directe étaient proposés à un membre, alors que ces pages le refusent | `lib/aide/ecrans.js`, `lib/aide/regles.js` | écrans « titulaire », un test page par page |
| D2 — le plafond de dépense se contournait par une rafale de requêtes parallèles | `api/aide.js` | la question est écrite avec une réservation de coût AVANT la lecture de la dépense, puis remplacée par le coût réel |
| D3 — la mise à jour d'un ticket effaçait ses erreurs, pouvait rouvrir un ticket réglé et faisait descendre une évolution en question | `lib/aide/ecriture.js` | erreurs gardées, `.neq('etat','regle')`, `typeLePlusGrave` |
| D4 — une question refusée juste après « Nouvelle conversation » disparaissait ; « Écrire au fondateur » vide créait une conversation | `shared/aide/fenetre.js`, `api/aide.js` | question gardée à l'écran ; rien à transmettre = rien de créé |
| D5 — aucune limite au nombre de tickets d'un compte | `lib/aide/ecriture.js` | 10 demandes « à traiter » au plus par compte |
| D6 — les réponses passées de l'IA repartaient au modèle en prose | `lib/aide/regles.js` | rejouées en JSON |
| mineurs — coût illisible compté 0, messages les plus anciens au lieu des plus récents, étapes doublées, écoute de langue multiple, un seul 403 pour deux causes | `api/aide.js`, `shared/aide/fenetre.js` | coût illisible = réservation, `desc` puis inversé, écoute unique, deux 403 distincts |
| trous de tests — même auteur sur un autre compte, filtres `gte`/`neq` non affirmés, course 23505, paramètres de l'appel au modèle | `tests/aide-api.test.js` | tests ajoutés |

**Review 2 — re-review des correctifs, la seule permise (S1).** Plage
`6e74c7cc7f7e03926c8b518dd499edd263c38d47..23abeac7db5f71b2a8096fc37769b6919cf2081a`
(15 fichiers). Correctifs : `97807004d1698807bc6aae366fd99a129ef889fa`, sans
troisième review (CLAUDE.md, « UNE REVIEW PAR COMMIT »).

| constat | fichiers | correctif |
|---|---|---|
| **S1 résiduel (sécurité)** — le brief ne coupait que sur `\n` : un CR ou un séparateur Unicode (VT, FF, NEL, U+2028, U+2029) faisait passer une ligne de l'hôte hors citation ; les lignes de cadre pouvaient s'étendre sur plusieurs lignes | `shared/admin-aide-vue.js`, `lib/aide/regles.js` | coupe sur tous les sauts de ligne, lignes de cadre sur une ligne, textes normalisés à l'entrée (`lignesNormales`) |
| D5 — la limite comptait AVANT l'insertion : une rafale la dépassait | `lib/aide/ecriture.js` | rang relu après l'insertion, le ticket en trop est retiré |
| D5 — « Écrire au fondateur » écrivait le message avant le ticket ; un ticket refusé n'était pas dit à l'hôte | `api/aide.js`, `shared/aide/fenetre.js` | ticket d'abord ; refus dit dans la fenêtre |
| D4 — après « Nouvelle conversation », la relecture reprenait la conversation quittée quand le serveur n'avait rien créé | `shared/aide/fenetre.js`, `api/aide.js` | la conversation quittée est retenue (`apres`) |
| D6 — le préfixe des réponses du fondateur, dans le tour de l'hôte, pouvait être imité ; le résumé de l'IA n'était pas rejoué | `lib/aide/regles.js` | réponses du fondateur dans le prompt système ; résumé rejoué |
| D2 — la réservation de coût n'était pas un vrai maximum | `lib/aide/regles.js` | un token par octet UTF-8 |

**Après les reviews (remise du 20 décembre 2026, refusée par le chef de file
et reprise).**
- Merge de main `311c933be14be5a96bff8b8d4c2c73624f34a8ca` dans la branche
  (`2307085f802c66a0c6c934f9311da5413faa0e71`) : conflit sur
  `shared/i18n/{fr,en,es}.json`, les deux blocs de clés gardés (3698 clés).
- `lib/aide/reperes.js` : le contrôle rougissait sur le catalogue Ménages de
  staging `2eb6d22f`, pour deux défauts du contrôle. (1) Une fonction fléchée
  dans un attribut (`${ms.map(x => x.id)}`) coupait la balise : le repère
  posé après était déclaré « posé sur aucun élément ». (2) La clé du
  catalogue était prise dans une liste fermée de mots : `onglet`, `champ`,
  `periode`, `jour` étaient refusés, alors que la règle n'interdit que les
  données personnelles. Corrigé sans nouvelle review : ce n'est pas un
  constat de sécurité, et le contrôle reste au moins aussi strict sur les
  données personnelles (même liste interdite, voyageur refusé).

**Recette du 20 décembre 2026 sur staging (`f4060e5e`), avec Thierry.**
- **Bloquant** : le bouton « Aide » n'ouvrait rien. `shared/aide/fenetre.js`
  importait `apiCall` de `shared/api-client.js`, qui n'exporte que `api` : le
  navigateur refusait le module entier (« does not provide an export named
  'apiCall' »). Le banc DOM retirait les `import` avant d'évaluer la fenêtre,
  donc il ne pouvait pas le voir. Correctif sur la branche du lot : groupe
  `api.aide` (`lire`, `envoyer`) dans `shared/api-client.js`, fenêtre branchée
  dessus, et `tests/aide-imports.test.js`, qui vérifie que chaque nom importé
  par les modules de l'aide est bien exporté, et que les méthodes de
  `api.aide` appelées par la fenêtre existent.
- Mineur : le bouton affichait « aide.bouton » au chargement, traduit avant
  `I18n.init()`. `shared/nav.js` ne le traduit plus que si les dictionnaires
  sont chargés ; sinon l'init le traduit.
- Le serveur, appelé directement avec la session de Thierry : réponse en
  3,3 s, trois étapes, `private, no-store`. **Coût mesuré d'une question :
  0,001344 $ (environ 0,0013 €)**, au tarif de `lib/ia/journal.js` —
  11 819 tokens lus, 325 écrits, 1,7 s de modèle (`ia_appels`, fonction
  `aide_n1`, staging).

**Lot `aide-reperes-cle-interdits` (constat 7 de la revue du fil logements,
20 décembre 2026) — sa review.** `data-aide-cle="${p.label}"` (le nom d'une
prestataire) passait le contrôle, car `label` manquait à `INTERDITS_CLE`.
Arbre relu : `/home/claude/hotesmart` (clone de la session « fil espace
fondateur »), branche `aide-reperes-cle-interdits`, partie de main
`d6cb4148edc342bc682883c1e3def058b50fc191`. Review par sous-agent, arbre,
branche et plage nommés dans le brief, plage
`d6cb4148edc342bc682883c1e3def058b50fc191..d82d503486e52e5ea420b20132060ac3060db977`
(un commit ; fichiers du diff : `lib/aide/reperes.js`,
`tests/aide-reperes.test.js`). La review a rendu l'arbre et le SHA lus
(`d82d5034`, arbre propre). Ses constats portent sur ces deux fichiers ;
les autres fichiers qu'elle cite le sont comme MESURES (pages et applis où
elle a cherché des champs d'affichage, catalogues de staging) ou, pour
`shared/aide/reperes/README.md`, comme suite à donner au constat 4 — pas
comme défauts de leur code. Aucun
constat de sécurité ni de défaut ; quatre mineurs, corrigés sans seconde
review par `ccbeece5a2f8848c665699792204e12d854e7399` :

| constat | fichiers | correctif |
|---|---|---|
| mineur 1 — des champs d'affichage du même genre restaient permis : montants en centimes (`total_cents`), textes (`message`, `description`, `note`, `commentaire`, `body`), ville (`city`, `ville`) | `lib/aide/reperes.js` | ajoutés à `INTERDITS_CLE`, avec un cas de test chacun |
| mineur 2 — faux positifs possibles : `text` refusait `context` | `lib/aide/reperes.js` | `\btext` : « context » est permis, un cas de test le tient |
| mineur 3 — le test annonçait « les formes posées sur main et staging » sans les lister toutes | `tests/aide-reperes.test.js` | les 18 formes réelles (main `d6cb4148` et staging) y sont toutes |
| mineur 4 — `INTERDITS_MORCEAU` redondant ; message de refus et README muets sur libellé, titre, adresse | `lib/aide/reperes.js` | constante retirée, message aligné ; `shared/aide/reperes/README.md` aligné |

Le reste noté par la review, antérieur au lot et hors de son périmètre (un
alias local, des guillemets imbriqués, un attribut sans guillemets) est la
dette 209 (KB `docs/kb/aide-hotesmart.md` §4).

**Lot `aide-mineurs-recette` (les trois défauts mineurs de la recette du lot 1,
choix de Thierry du 20 décembre 2026 : avant le lot 2) — sa review.** Arbre
relu : `/home/claude/hotesmart`, branche `aide-mineurs-recette`, partie de main
`f2b8492f5a7d78d30611a3e2ba404ceea18a8e78`. Review par sous-agent, arbre,
branche et plage nommés dans le brief, plage
`f2b8492f5a7d78d30611a3e2ba404ceea18a8e78..fa6ccbd5f0dad3bfd0829ee54b8f4f8e337f72e3`
(un commit, 8 fichiers ; la review a rendu ce SHA et cette liste). Aucun
constat de sécurité ni de défaut bloquant ; les trois tests neufs rougissent
contre `f2b8492f` pour la bonne raison (mesuré par la review). Constats :

| constat | fichiers | suite |
|---|---|---|
| 1 mineur, proche d'un défaut — une demande attend, l'hôte pose une AUTRE question et répond « Non » : plus rien ne lui proposait de transmettre (avant, « Transmettre » complétait la demande : résumé, type et urgence, erreurs de la page) | `shared/aide/fenetre.js` | décision produit posée à Thierry : D16, « Ajouter à ma demande ». Le serveur dit pour chaque réponse si elle a elle-même transmis (`a_transmis`, tiré du classement, sans horloge, vrai après rechargement ; en direct, faux si le ticket a été refusé) |
| 2 mineur — D14 cite « connexions » sans rappeler D4 ; D15 lu comme une portée alors que Thierry a tranché une durée | `docs/specs/spec-aide-hotesmart.md` | D14 : l'état des connexions, jamais une clé ; D15 : la durée ; portée en hypothèse H3 |
| 3 mineur — le test du titre redéclarait `$` et appelait `onglet` sans passer par le clic | `tests/admin-aide.test.js` | le test prend le `$` de la page et clique les onglets |
| 4 mineur — heure sans fuseau dans la KB | `docs/kb/aide-hotesmart.md` | « heure de Paris » |
| 5 observation — comparaison d'adresses sensible à la casse | `shared/admin-aide-vue.js` | comparée sans la casse, un cas de test |

Corrigés sans seconde review (aucun constat de sécurité).


**Lot `aide-resume-cumule` (deux remarques de la recette du 21 décembre 2026,
lot lancé sur go de Thierry) — sa review.** Arbre relu : `/home/claude/hotesmart`,
branche `aide-resume-cumule`, partie de `aide-mineurs-recette`
`d2817c078806ddfc5dd19310a34f7b665d55b667` (qui doit passer avant). Review par
sous-agent, arbre, branche et plage nommés dans le brief, plage
`d2817c078806ddfc5dd19310a34f7b665d55b667..6c253c63a552838d7d40c9a70f8a502104e03165`
(un commit, 5 fichiers ; la review a rendu ce SHA et cette liste). Ses
constats portent sur ces fichiers ; elle cite aussi `api/aide.js`, HORS du
diff relu, comme endroit antérieur du même défaut (constat 1) — corrigé dans
le même correctif. Aucun
constat de sécurité. Correctifs : `05ec85ddbd2fe041eaf782f25a7f1fa426ee7ae2`,
sans seconde review.

| constat | fichiers | suite |
|---|---|---|
| 1 défaut — `resumeCumule` coupait par `slice` (unités UTF-16) : coupé sur un emoji, le résumé gardait une moitié de caractère que la base refuse (mesuré par la review sur PostgreSQL 16), « Ajouter à ma demande » échouait à chaque essai. Même coupe dans `api/aide.js` et `texteCourt`, antérieurs | `lib/aide/regles.js` | `R.couper` coupe par caractère (la base compte en caractères) ; employé partout où l'aide coupe un texte, `api/aide.js` compris ; test rouge contre `6c253c63` |
| 2 mineur — `resumeCumule` peut rendre une chaîne vide, qu'aucun appelant n'atteint (textes validés) | `lib/aide/regles.js` | laissé, aucun chemin |
| 4 mineur — doublons de même sujet sous deux formes non détectés | `lib/aide/regles.js` | laissé, sans conséquence |
| 5 observation produit — une demande « répondu » retransmise garde en tête la question déjà répondue | `lib/aide/regles.js` | remontée à Thierry (KB) |
| 8 mineur — consigne 9 non reliée à `sait_repondre` ; « quand tu ne sais pas » trop large | `lib/aide/regles.js` | précisée : « quand le guide ne dit pas comment faire dans HôteSmart (sait_repondre = false, règle 1) » ; date du commentaire corrigée |

Constats 3, 6, 7, 9 : rien à signaler (limite de 600 jamais dépassée en base ;
tous les chemins lisent l'ancien résumé ; brief et échappement inchangés,
l'e-mail ne porte pas le résumé ; tests rouges contre `d2817c07`).

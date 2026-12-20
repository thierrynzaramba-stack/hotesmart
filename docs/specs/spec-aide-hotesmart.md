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

**Hypothèse (Thierry n'a pas tranché — à confirmer) :**
- H2 — Découpage des lots du §6.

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

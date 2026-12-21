# Aide HôteSmart — KB

Spec : `docs/specs/spec-aide-hotesmart.md` (décisions D1 à D13 de Thierry,
20 décembre 2026). Maquette : artefact « Aide HôteSmart — maquette ».

## 1. Ce qui est livré au lot 1

| pièce | fichier | rôle |
|---|---|---|
| bouton « Aide » | `shared/nav.js` (bloc AIDE) | posé à gauche du menu ≡ sur toutes les pages qui chargent nav.js ; charge la fenêtre au clic |
| fenêtre | `shared/aide/fenetre.js`, `shared/aide/fenetre.css` | panneau à droite (ordinateur), feuille du bas (téléphone), barre de guidage |
| endpoint | `api/aide.js` | `GET` la conversation, `POST demander / avis / transmettre` |
| règles pures | `lib/aide/regles.js` | plafonds, prompt, lecture de la réponse, ticket, e-mail |
| écrans | `lib/aide/ecrans.js` | chemin → écran, droit requis, lien |
| guide | `lib/aide/guide.js` | lit `pages/guide.html`, choisit les sections |
| writer unique | `lib/aide/ecriture.js` | `aide_conversations`, `aide_messages`, `aide_tickets` |
| console | `lib/admin-aide.js`, `shared/admin-aide-vue.js`, onglet de la page fondateur | file, fiche, répondre, régler, brief |
| repères | `lib/aide/reperes.js`, `tests/aide-reperes.test.js`, `shared/aide/reperes/` | cohérence `data-aide` ↔ catalogue ↔ guide |
| base | `migrations/2026-12-20-aide.sql` (+ contrôle) | trois tables fermées au navigateur, fonction `aide_depenses` |

## 2. Règles gravées

- **Le niveau 1 ne lit AUCUNE donnée du compte.** Le modèle reçoit : la
  question, l'historique de la conversation (12 derniers messages), l'écran
  courant, les droits de l'utilisateur (des niveaux), les sections utiles du
  guide et le titre des autres. `tests/aide-api.test.js` refuse toute lecture
  d'une table hors des trois tables de l'aide.
- **Un lien d'étape ne vient jamais du modèle** : il donne un identifiant
  d'écran, le serveur le transforme en adresse (`lib/aide/ecrans.js`), et
  seulement vers un écran que l'utilisateur peut ouvrir.
- **Chacun lit SES conversations** : lecture par auteur ET par compte.
- **Plafonds avant l'appel** (D12, D13) : 1 € par compte et par jour, 150 € par
  mois tous comptes, en jours et mois de Paris. Le coût (USD, tarif du journal
  `ia_appels`) est converti au taux figé de `regles.js` (1 € = 1,0711 $, BCE
  du 17 décembre 2026). **Une dépense illisible n'est pas une dépense nulle** :
  503, pas d'appel. Le coût d'une réponse inutilisable compte quand même.
- **La question n'est jamais perdue** : gardée même quand l'IA ne répond pas
  (plafond, panne), pour « Écrire au fondateur ».
- **Ticket** (D10) : ouvert par l'IA quand elle ne sait pas répondre ou pour une
  évolution ; par l'hôte via « Non » puis « Transmettre », ou « Écrire au
  fondateur ». Un seul ticket ouvert par conversation (index unique) ; une
  relance le remet « à traiter », un dépannage ne redevient pas une question.
- **Aucun contenu dans le navigateur** : `sessionStorage['hs.aide']` ne garde
  que l'identifiant de la conversation et l'état de la fenêtre.
- **Chargée au clic** : une page où l'aide reste fermée ne paie ni script ni
  requête. Seule exception voulue (D1) : l'aide ouverte ou en guidage sur la
  page d'avant se rouvre.
- **Réponse du fondateur** : message dans la conversation + e-mail (Brevo
  plateforme) dans la langue de la conversation. E-mail raté = réponse gardée,
  la console le dit.
- **Le journal `ia_appels`** porte chaque appel sous la fonction `aide_n1`,
  compte = le compte de l'utilisateur.
- **Réservation de coût** (review 1, D2) : la question est écrite avec le coût
  le plus haut que l'appel peut atteindre (un token par OCTET du prompt, la
  sortie à son plafond) AVANT la lecture de la dépense, puis remplacée par le
  coût réel. Une rafale de questions se voit donc dans la somme. Le coût vit
  sur la question, jamais aussi sur la réponse (pas de double compte).
- **Dix demandes « à traiter » au plus par compte** (D5) : le rang d'un ticket
  neuf se relit APRÈS l'insertion (les dix plus anciens restent, le reste se
  retire) — compter avant d'insérer laissait passer une rafale.
- **Le brief pour le code cite tout ce qui vient de l'extérieur** (S1) : chaque
  ligne de l'hôte, de l'IA, du résumé et des erreurs commence par « > »,
  coupée sur TOUS les sauts de ligne Unicode (CR, VT, FF, NEL, U+2028,
  U+2029) ; les lignes de cadre tiennent sur une ligne ; les textes sont aussi
  normalisés à l'entrée. Seules les réponses du fondateur restent nues.
- **Les réponses du fondateur vivent dans le prompt système**, jamais dans un
  tour de l'utilisateur, que l'hôte pourrait imiter ; les réponses passées de
  l'IA repartent en JSON, résumé compris.
- **« Nouvelle conversation »** retient l'identifiant de la conversation
  quittée (`apres`) : la relecture ne la reprend pas, mais rend celle que la
  première question a créée, même refusée.

## 3. Les repères (pour tous les fils)

Règle : CLAUDE.md « AIDE HÔTESMART ». Format : `shared/aide/reperes/README.md`.
L'espace `data-aide-*` est réservé aux repères : les crochets de la fenêtre
elle-même s'appellent `data-aid-*` (sans e). La collision du 20 décembre 2026
(`data-aide` portant le texte des infobulles de Réglages) est soldée :
`data-infobulle`.

## 4. Ce qui reste (lots suivants)

- Lot 2 : lecture des données avec accord (carte Oui / Non), outils par
  thème, `aide_lectures`, pages sensibles, mention sur `/confidentialite`.
- Lot 3 : diagnostic du code en différé, brief dans le ticket.
- Lot 4 : regroupement des demandes, notification d'une panne urgente sur le
  téléphone du fondateur, avertissement quand la correction passe en prod,
  surlignage sur la page.
- ⚠ **Les sections 1 à 6 du guide semblent décrire l'ancien calendrier**
  (« rendez-vous dans Mes biens, puis cliquez sur Calendrier » ; l'entrée
  « Mes biens » n'existe plus depuis le lot Logements). Non vérifié écran par
  écran par ce lot : à reprendre par le fil calendrier. L'aide répondant
  depuis le guide, une section périmée lui fait donner de fausses étapes.
- **Dette 209 — une liste de mots refusés ne ferme pas les clés de repère
  détournées** (review du lot `aide-reperes-cle-interdits`, 20 décembre
  2026). `lib/aide/reperes.js` refuse une `data-aide-cle` qui LIT un nom, un
  texte, un montant… mais trois formes passent en silence : un alias local
  (`const k = p.label` puis `data-aide-cle="${k}"`, la forme même de
  `${cle}`, `${o}`, `${v}` aujourd'hui), des guillemets doubles imbriqués
  (`"${p["label"]}"`, lu `${p[`), et un attribut sans guillemets
  (`data-aide-cle=${p.label}`, que `valeurs()` ne lit pas). Aucune
  occurrence fautive aujourd'hui. Seule une LISTE BLANCHE par écran ferme ces
  cas, comme `tests/aide-reperes-menages.test.js` le fait pour Ménages ; à
  généraliser avant que le surlignage (lot 4) ne LISE ces clés.
- ~~Relevés à la recette du 20 décembre 2026 (mineurs)~~ **corrigés par la
  branche `aide-mineurs-recette`** (choix de Thierry du 20 décembre : avant le
  lot 2) : après « Non », plus de « Transmettre » quand la demande attend déjà
  le fondateur — rien sous la réponse qui l'a transmise, « Ajouter à ma
  demande » sous une autre (D16) ; une demande « répondu » se retransmet,
  elle repasse « à traiter » ; l'adresse de qui a écrit n'est plus répétée quand c'est le
  titulaire ; le titre de la console suit l'onglet.
- Recette du 21 décembre 2026 (staging `894ee41b`), deux remarques, soldées
  par la branche `aide-resume-cumule` sur go de Thierry : le résumé d'une
  demande en attente CUMULE les questions ajoutées (« A · puis : B »,
  `R.resumeCumule`, 600 caractères au plus, la même question ne s'ajoute
  pas) au lieu de garder la dernière seule ; et la consigne 9 de l'IA lui
  interdit de renvoyer l'hôte vers « l'aide HôteSmart », puisque c'est elle.
  Review du lot : aucun constat de sécurité ; un défaut corrigé — les textes
  de l'aide se coupent désormais PAR CARACTÈRE (`R.couper`), jamais au
  milieu d'un emoji, qui laissait une moitié de caractère refusée par la
  base (résumé, réponse de l'IA, résumé du ticket dans `api/aide.js`).
  Observation laissée à Thierry : une demande « répondu » qui se retransmet
  garde en tête la question déjà répondue.
- ~~L'e-mail de réponse à vérifier en production~~ **vérifié le 20 décembre
  2026 à 23:15, heure de Paris** : Q-0001, e-mail reçu dans la boîte de réception de
  Thierry, expéditeur alertes@hotesmart.fr.

## 5. La migration est en production avant le code (20 décembre 2026)

**Ce qui s'est passé.** Le 20 décembre 2026 vers **16:20**, la migration
`migrations/2026-12-20-aide.sql` a été exécutée dans l'éditeur SQL de
**PRODUCTION** (`cjmrizpdyhrcurmgyrhs`) au lieu de staging : erreur d'onglet
au collage, pendant la préparation de la recette du lot 1. Le SQL passé est
celui du fichier **sans ses lignes de commentaire** (158 lignes, comparé ligne à
ligne au fichier par `diff`, identique). Rien d'autre : ni le contrôle (lancé
ensuite sur staging, où il a rendu 0 table), ni le code du lot, qui n'était
pas mergé.

**Mesuré à 16:25, en lecture seule** :
- production : `aide_conversations`, `aide_messages`, `aide_tickets`, leurs
  index (dont `aide_tickets_ouvert_idx`) et la fonction `aide_depenses` sont
  là ; le contrôle `migrations/2026-12-20-controle-aide.sql` rend **7 lignes
  sur 7 `ok = true`** (RLS active, aucune policy, aucun droit pour `anon` ni
  `authenticated`, fonction au `service_role` seul) ;
- staging (`ortyofzzdsthlhqmzsnq`) : **0** table `aide_*`.

Déclaré au chef de file sans rien défaire. **Décision de Thierry (20 décembre
2026) : les tables `aide_*` sont GARDÉES en production jusqu'au go prod de
l'aide.** Effet sur la production : aucun — tables fermées au navigateur, et
aucun code de `main` ne les lit.

Staging a reçu la migration ensuite, vers **16:27** (même SQL, éditeur vérifié
sur `ortyofzzdsthlhqmzsnq` par l'adresse et l'en-tête « hotesmart-staging »
avant le collage) : contrôle **7 lignes sur 7 `ok = true`**. L'alerte
« Potential issue detected » de l'éditeur (tables créées sans RLS) est un faux
positif : le script active la RLS plus bas, et la ligne 2 du contrôle le
vérifie.

⚠ **CE QU'IL FAUT TENIR JUSQU'AU GO PROD** (consigne du chef de file) : la
migration est en `create table if not exists`, donc **un changement de son
schéma d'ici le go prod (review, recette) ne passerait PAS en production** —
le `create` modifié serait sauté, sans erreur. Tout changement de schéma
s'écrit en **`alter` dans une migration distincte**, et le contrôle du go prod
vérifie les colonnes, index, RLS et droits RÉELS contre ceux attendus, pas
seulement l'existence des tables.

**La leçon de geste.** Avant de coller du SQL qui écrit, lire le code du projet
dans l'adresse (`/project/<code>/sql`) ET le nom du projet dans l'en-tête de
l'éditeur. Les deux éditeurs de Supabase se ressemblent au pixel près, et la
production s'y appelle « thierrynzaramba-stack's Project ».

## 6. Recette du lot 1 (20 décembre 2026, staging `f30125ec`)

Avec Thierry, dans son Chrome, compte hôte de staging, page Calendrier :
- le bouton « Aide » ouvre la fenêtre, qui reprend la conversation du jour ;
  plus de clé brute au chargement (correctif `335852ad`, après une première
  passe où la fenêtre ne s'ouvrait pas) ;
- question connue (« Comment je bloque une nuit… ») : trois étapes justes,
  « Bloquer les dates » existe dans le guide et dans le calendrier ;
- question inconnue (export Excel des réservations) : l'IA le dit et transmet
  d'elle-même, demande **E-0001**, idée d'évolution ;
- « Non » puis « Transmettre » : la même demande est mise à jour, pas de
  doublon ;
- espace fondateur, « Demandes d'aide (1) » : file, compteurs, fiche avec la
  conversation entière et le coût de chaque question (0,0013 $) ;
- réponse envoyée depuis la fiche : demande « Répondu », la console dit
  « E-mail NON parti » (staging n'envoie pas d'e-mail), et l'hôte lit la
  « Réponse du fondateur » dans sa fenêtre, avec « Le fondateur vous a
  répondu ».
Coût mesuré d'une question : 0,001344 $ (11 819 tokens lus, 325 écrits).

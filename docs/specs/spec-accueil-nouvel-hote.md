# Spec — L'accueil d'un nouvel hôte : la création de son premier logement

Branche `accueil-nouvel-hote`, partie de `main` `1eab6ca3`. Fil logements.

## 1. Les décisions de Thierry (21 décembre 2026)

1. **« On fait simple : création de logement. »** Juste après la validation de
   l'e-mail, l'hôte arrive sur la création de son premier logement. Plus de
   parcours en plusieurs étapes (téléphone, alertes, appli, messages, IA,
   ménage, serrure : écartés après réflexion sur les limites d'un parcours
   d'accueil — chaque étape fait partir des hôtes, et les autorisations se
   demandent au bon moment, pas le premier jour).
2. **Une fois le logement créé : sa fiche, ouverte sur « Relier »** (Airbnb /
   Booking.com) — la suite logique, puisqu'un logement non relié laisse
   HôteSmart vide.
3. **« Quitter arrête définitivement »** : « Plus tard » mène à l'accueil, et
   l'accueil d'un nouvel hôte ne revient plus.
4. **L'ancienne page d'accueil (`pages/onboarding.html`) : « on enlève ».**
5. **Les réponses de l'inscription (nombre de biens, attentes) ne changent pas
   le parcours** : avec une seule étape, il n'y a rien à adapter (hypothèse
   dite à Thierry le 21 décembre, sans objection).
6. **L'accueil s'arrête au choix de l'hôte, pas à son affichage** (décision du
   29 décembre 2026, en recette sur staging). Mesuré ce soir-là : le lien de
   confirmation ouvert sur le téléphone a affiché l'accueil et l'a noté ; vingt
   secondes plus tard, une connexion sur un autre navigateur arrivait sur
   « Bonjour », sans accueil. L'accueil revient donc **une fois par
   navigateur** (une fenêtre privée, l'appli installée et chaque appareil
   comptent à part), tant que l'hôte n'a ni appuyé sur « Plus tard » ni créé de
   logement. Quitter l'accueil par « Retour », « Annuler », le logo ou la barre
   de navigation n'est pas un choix.

## 2. Ce qui se passait avant

La garde d'authentification (`components/auth-guard.js`) envoyait **une fois**
tout hôte dont l'onboarding n'avait jamais commencé (`onboarding_state` absent,
ou `current_step` à 0 et non `completed`) vers `pages/onboarding.html` : un
assistant d'avant la V5, en huit étapes, dont quatre vides (« Cette étape sera
implémentée au prochain commit »), avec un parcours Beds24. Les membres invités
ailleurs n'y étaient pas envoyés. Un bandeau, sur les anciennes pages à barre
latérale, proposait ensuite « Finalisez la configuration de votre compte ».

## 3. Ce qui change

- **La garde** envoie désormais vers `/logements/nouveau?bienvenue=1`
  (`ACCUEIL_NOUVEL_HOTE`), dans les mêmes conditions qu'avant : une fois, jamais
  un membre invité ailleurs, jamais dans le doute (`etatConnu`). Elle ne repart
  pas depuis la page d'accueil elle-même.
- **`pages/logement-nouveau.html`, `?bienvenue=1`**, titulaire seulement :
  - un mot de bienvenue au-dessus du formulaire, et « Plus tard » vers l'accueil ;
  - **au choix de l'hôte** — « Plus tard », ou la création du logement —,
    `onboarding_state.current_step` passe à 1 : la garde ne renvoie plus
    jamais, sur aucun appareil (décision 6). L'affichage seul ne note rien :
    la garde ne renvoie qu'une fois par navigateur, donc l'accueil revient une
    fois par navigateur tant que l'hôte n'a pas choisi. Toute création d'un
    logement par le titulaire note aussi, même hors `?bienvenue=1`. Un clic
    qui ouvre un nouvel onglet note sans détourner l'ouverture ; « Plus tard »
    ne fait rien pendant une création. La note ne s'écrit
    que sur un parcours jamais commencé (`current_step` à 0) et ne retient
    jamais l'hôte : un échec est journalisé, et au-delà de 1,5 s on part sans
    elle. `completed` n'est pas touché (voir §8, le bandeau d'abonnement) ;
  - un compte qui a **déjà un logement** n'est pas un nouvel hôte (un compte
    d'avant le lot peut être resté à l'étape 0) : l'accueil est noté et l'hôte
    repart vers l'accueil du site, sauf s'il a déjà lancé une création. Une
    lecture des logements en échec ne le déplace pas ;
  - une fois le logement créé : « Logement créé. Reliez-le maintenant à Airbnb
    ou Booking.com… », puis la fiche `/logements/<id>?relier=1`. La règle vit
    dans `shared/logement-nouveau.js` (`suiteApresCreation`).
  - Sans `?bienvenue=1`, la page ne change pas (retour à la liste).
- **La fiche, `?relier=1`** : tant qu'aucun canal n'est relié — et seulement
  quand les canaux ont pu être lus —, le bloc « Où il
  est en vente » porte « Étape suivante : reliez ce logement à Airbnb ou
  Booking.com… », le lien « Connecter mes plateformes » passe en bouton
  principal, et l'écran s'y place une seule fois (pas à chaque relecture de la
  fiche).
- **`pages/onboarding.html` est supprimée.** Son adresse redirige vers
  `/logements/nouveau?bienvenue=1` (`vercel.json`) ; ce chemin ne pose pas la
  marque locale de la garde, donc l'accueil peut s'y montrer une fois de plus
  sur le même navigateur. Ses deux liens restants (calendrier vide,
  ancienne page des biens) mènent à `/logements/nouveau`.
- **Le bandeau des anciennes pages** ne propose plus « Finalisez la
  configuration » : il menait à la page supprimée. La proposition d'abonnement
  (onboarding fini) ne change pas dans le code — mais plus aucun nouveau compte
  ne la verra (§8).

## 4. Inventaire de l'ancien assistant — rien du fond ne se perd

| étape de l'ancien assistant | où elle vit aujourd'hui |
|---|---|
| Bienvenue | le mot de bienvenue de la création |
| « Comment gérez-vous vos réservations ? » (direct / channel manager) | sans objet : la création provisionne le logement chez le partenaire ; un compte Beds24 se relie dans Réglages › Connexions |
| Connecter Beds24 | Réglages › Connexions |
| Vos biens (création) | `pages/logement-nouveau.html`, même module de saisie |
| Serrures connectées | fiche du logement › Réglages ; clé dans Réglages › Connexions |
| Agent IA | Messages › Réponses de l'IA |
| SMS d'alerte | Réglages › Notifications |
| Base de connaissances (étape vide) | Messages › Base de connaissance |
| Contact (téléphone) | écarté (décision 1) ; un numéro d'alerte se saisit dans Réglages › Notifications. L'ancien assistant l'écrivait dans `integration_requests`, la fiche de suivi du fondateur : aucun écran ne recueille plus le téléphone d'un nouvel hôte (review 2, constat 1) |
| `integration_requests` « Airbnb + Booking (direct) » (provisionnement à la main de la bêta) | sans objet : la création provisionne elle-même |

`onboarding_state` reste en base (la garde et le bandeau le lisent) ; aucune
migration.

## 5. Case performance

1. Un écran = un endpoint : sans objet, aucun appel d'écran ajouté.
2. Donnée non urgente : sans objet.
3. Cache : sans objet.
4. `private, no-store` : sans objet (aucun endpoint).
5. Fichiers statiques, `main` `1eab6ca3` → la branche après relecture (octets ; gzip -9) :

   | | avant | après | gzip avant → après |
   |---|---|---|---|
   | `pages/logement-nouveau.html` | 22 197 | 27 661 | 8 004 → 9 895 |
   | `pages/logement.html` | 59 380 | 60 778 | 19 346 → 19 873 |
   | `shared/logement-fiche.js` | 80 332 | 81 354 | 26 118 → 26 495 |
   | `shared/logement-nouveau.js` | 7 543 | 8 232 | 3 281 → 3 614 |
   | `components/auth-guard.js` | 17 580 | 18 257 | 7 175 → 7 436 |
   | `components/onboarding-banner.js` | 8 604 | 8 698 | 3 894 → 4 004 |
   | `fr.json` / `en.json` / `es.json` | +598 / +547 / +564 | | +184 / +169 / +180 |
   | `pages/onboarding.html` | 87 343 | supprimée | |

6. Lecture tronquée : sans objet.
7. Budget : une lecture Supabase de plus (`properties` limité à une ligne),
   **après** le premier affichage, à chaque affichage de l'accueil (rechargement
   et retour arrière compris) ; une écriture (la note) au choix de l'hôte, ou à
   l'affichage pour un compte qui a déjà un logement, et à chaque création d'un
   logement par le titulaire (sans effet hors étape 0) ; la fiche, rien.
8. Mesure avant / après : à la recette, sur staging.

## 6. Mobile

Les deux écrans sont les mêmes à l'ordinateur et au téléphone : le mot de
bienvenue est une carte au-dessus du formulaire, et la fiche se place sur le
bouton « Connecter mes plateformes ».

## 7. Guide et repères

- `pages/guide.html`, section 17 (« Ajouter un logement ») : l'arrivée juste
  après l'inscription, « Plus tard », et la fiche ouverte sur « Connecter mes
  plateformes » ; section 18 : le bouton porte son repère.
- Repères : `logement-nouveau.creer`, `logement-nouveau.plus-tard`
  (`shared/aide/reperes/logement-nouveau.json`) et `logement.relier`
  (`shared/aide/reperes/logement.json`). Les autres repères de la fiche
  viendront avec son prochain lot.

## 8. Hors champ, et dit

- **Le bandeau « Activez votre abonnement … Voir les offres »**
  (`components/onboarding-banner.js`) ne s'affiche que si
  `onboarding_state.completed` est vrai. Aucun nouveau compte ne termine plus
  l'ancien parcours : **plus aucun nouvel hôte ne verra ce bandeau.**
  **Décision de Thierry (28 décembre 2026) : « ne plus le montrer »**, reposée
  après la grille Gratuit / Starter / Pro — le bandeau vend l'ancien abonnement
  par module (`subscriptions`, module `guestflow`), que
  `docs/specs/spec-offres-grilles.md` (branche `offres-grilles-spec`) retire ;
  les offres de la nouvelle grille seront présentées par ce chantier
  (Réglages › Abonnement, offre supérieure proposée à la limite), et son lot 6
  retire les lectures du bandeau. Le code de ce lot ne change pas le bandeau.
  **Dette 219.**
- `api/agent-config.js` garde ouvert le chemin « blob legacy » (`POST` de la
  configuration entière) **parce que l'ancien assistant l'utilisait**. Il n'a
  plus d'appelant connu dans le dépôt : le fermer est un lot de la messagerie.
  **Dette 220.**

## 9. Preuves

- `tests/accueil-nouvel-hote.test.js` (13 tests ; 10 au commit relu) : la création montée avec
  `?bienvenue=1` (mot de bienvenue, note `current_step: 1` sur le bon
  utilisateur, message et départ vers la fiche), sans `?bienvenue=1` (rien ne
  change), pour un membre (rien), note en échec (l'hôte n'est pas bloqué), en
  anglais et en espagnol ; `suiteApresCreation` ; l'invitation de la fiche (avec,
  sans, logement déjà relié, sans droit, canaux non lus) ; la garde ; le
  bandeau. Après la relecture : la note filtrée sur `current_step` 0, l'hôte
  qui a déjà un logement, la lecture des logements en échec, la page utilisable
  pendant une note qui ne répond pas.
- `tests/accueil-rapide.test.js` : la garde **exécutée** sur la page d'accueil
  (`/logements/nouveau` et `/pages/logement-nouveau.html`) ne renvoie pas, et
  renvoie ailleurs.
- Tests adaptés à la suppression : `accueil-rapide` (cible de la garde),
  `app-android` (les quatre tests de l'ancien assistant remplacés par ceux de
  l'accueil ; le bandeau d'onboarding n'existe plus), `notifications-reprise-listes`,
  `pages-non-delegables`, `logement-page-dom` (le banc reçoit les deux nouvelles
  déclarations), `aide-reperes` (la fiche porte un repère AVEC valeur).
  `tests/onboarding-heures.test.js` est supprimé avec la page : les heures de la
  création sont tenues par `tests/logement-nouveau-dom.test.js`.

## 10. Relectures

Trace complète : `docs/recette/reviews-accueil-nouvel-hote.md`.

**Relecture sur `cc68c589` : non tracée, non comptée** (décision du chef de
file du 28 décembre 2026) — son rapport a été perdu à une reprise de session.
Ses constats ont été corrigés dans `fe45fc63` (constat 1 : dette 219) ; ce qui
en avait été relevé est gardé dans la trace, pour mémoire.

**Review 2, la première comptée** : agent distinct, arbre
`/home/claude/hotesmart-accueil`, branche `accueil-nouvel-hote`, plage
`1eab6ca38f3d0ac1435995a88063a661f6e7501e..245e48204c07750ae29c42f7bd871c70b8a20c0b`,
HEAD lu `245e48204c07750ae29c42f7bd871c70b8a20c0b` (déclarés par l'agent).
Rapport recopié mot pour mot dans la trace. **0 constat de sécurité, 0 défaut,
6 mineurs, 1 remarque** : corrigés sans nouvelle review.

| constat | suite |
|---|---|
| 1. Inventaire §4 : « téléphone → Réglages › Compte » est faux | corrigé : écarté (décision 1), numéro d'alerte dans Réglages › Notifications |
| 2. L'ancienne adresse `/pages/onboarding` arrive sans `?bienvenue=1` : accueil non noté, deux rebonds, pas de fiche sur « Relier » | corrigé : redirection vers `/logements/nouveau?bienvenue=1` |
| 3. Défilement et focus dans le `try` du rendu : s'ils lèvent, la fiche tombe en panne ; chemin tenu par un test de source seul | corrigé : chacun dans son `try` ; fiche montée avec `?relier=1` dans `logement-page-dom` |
| 4. `accueillir()` lit `enVol`, déclaré plus bas | corrigé : déclaré avant l'appel |
| 5. Deux redirections comptées sans leur destination | corrigé : le banc enregistre la destination (option `suivreNavigations`), tests sur `/pages/aujourdhui`, `/logements/b-1?relier=1`, `/logements` |
| 6. Préexistant : sur panne de la liste des comptes, un membre peut être envoyé sur l'accueil | non corrigé ici (module partagé `shared/compte-courant.js`, hors du lot) : **dette 221** |
| Remarque : état vide de l'ancienne page `pages/biens.html` | sans suite : page plus liée nulle part |

**Contre-épreuve** (`git archive bd369f1f`, tests et banc nouveaux copiés) :
rouges contre le code d'avant les correctifs — l'ordre de `enVol`, la
redirection de l'ancienne adresse, la fiche qui ne tombe plus en panne sur un
défilement qui lève. Les tests de destination et du défilement unique restent
verts contre lui : le comportement y était déjà juste, ils renforcent la
couverture (constats 3 et 5).

**Review 3, la deuxième et dernière comptée** — sur le correctif né de la
recette du 29 décembre 2026 (décision 6), plage
`fb7631c240dcbf81a9b2709bcdccf3fb3fc02f7f..e4db2e132e3cea775e3697ece35ef25c936440fe`,
HEAD lu `e4db2e132e3cea775e3697ece35ef25c936440fe` (déclarés par l'agent).
Rapport recopié mot pour mot dans la trace. **0 constat de sécurité, 1 défaut
(un test), 5 mineurs** : tous corrigés sans nouvelle review — tests qui
mesurent ce qu'ils annoncent (premier affichage sans attendre la lecture,
départ qui attend la note), clic modifié et clic du milieu, « Plus tard »
ignoré pendant une création, note à toute création par le titulaire,
exactitude de la spec et des commentaires. Détail, contre-épreuve et
mutations : la trace.


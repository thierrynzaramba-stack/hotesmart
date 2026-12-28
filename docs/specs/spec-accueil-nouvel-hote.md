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
  - dès l'affichage, `onboarding_state.current_step` passe à 1 : la garde ne
    renvoie plus jamais, sur aucun appareil. La note ne s'écrit que sur un
    parcours jamais commencé (`current_step` à 0) et part en arrière-plan : la
    page ne l'attend pas. `completed` n'est pas touché (voir §8, le bandeau
    d'abonnement). Un échec d'écriture ne bloque pas l'hôte ;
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
  `/logements/nouveau` (`vercel.json`). Ses deux liens restants (calendrier vide,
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
| Contact (téléphone) | Réglages › Compte |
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
   | `pages/logement-nouveau.html` | 22 197 | 25 690 | 8 004 → 9 245 |
   | `pages/logement.html` | 59 380 | 60 434 | 19 346 → 19 744 |
   | `shared/logement-fiche.js` | 80 332 | 81 354 | 26 118 → 26 495 |
   | `shared/logement-nouveau.js` | 7 543 | 8 232 | 3 281 → 3 614 |
   | `components/auth-guard.js` | 17 580 | 18 257 | 7 175 → 7 436 |
   | `components/onboarding-banner.js` | 8 604 | 8 698 | 3 894 → 4 004 |
   | `fr.json` / `en.json` / `es.json` | +598 / +547 / +564 | | +184 / +169 / +180 |
   | `pages/onboarding.html` | 87 343 | supprimée | |

6. Lecture tronquée : sans objet.
7. Budget : une écriture et une lecture Supabase de plus (la note de
   l'accueil, `properties` limité à une ligne), en parallèle, **une fois dans
   la vie d'un compte**, et **après** le premier affichage ; la fiche, rien.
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

## 10. Relecture

Relecture par un agent distinct, arbre `/home/claude/hotesmart-accueil`,
branche `accueil-nouvel-hote`, plage
`1eab6ca38f3d0ac1435995a88063a661f6e7501e..cc68c589f0a71d3c21c49b2df19093be43afca83`.
Trace : `docs/recette/reviews-accueil-nouvel-hote.md` — ⚠ **ce n'est pas le
texte du rapport**, perdu à une reprise de session avant d'être archivé ; la
trace reprend ce qui en a été relevé à sa lecture. Les fichiers nommés par les
constats sont tous dans la plage (mesuré).
**Aucun constat de sécurité.** Suite mesurée par la relecture sur `cc68c589` :
11 850 / 11 850.

| constat | nature | suite |
|---|---|---|
| 1. Plus aucun nouvel hôte n'atteint `completed` : le bandeau d'abonnement ne s'affiche plus pour eux | défaut | Thierry : « ne plus le montrer » ; dette 219 (§8) |
| 2. La note est attendue avant le premier affichage | mineur | corrigé : arrière-plan |
| 3. La note s'écrit quel que soit l'état | mineur | corrigé : `.eq('current_step', 0)` |
| 4. Un hôte d'avant le lot, à l'étape 0 avec des logements, peut voir l'accueil une fois | mineur, préexistant | corrigé : accueil noté, retour à l'accueil du site |
| 5. L'invitation à relier s'affiche sur des canaux non lus | mineur | corrigé : `Array.isArray(fiche.canaux)` |
| 6. La garde sur la page d'accueil n'est tenue que par un test de source | mineur (tests) | corrigé : test d'exécution |
| 7. Commentaires périmés et colonne `data` inutile dans le bandeau | mineur | corrigé |

**Contre-épreuve** (`git archive cc68c589`, nouveaux tests copiés) : rouges
contre le commit relu — la note filtrée, l'hôte qui a déjà un logement, la page
utilisable pendant la note, l'invitation sur canaux non lus. Le test de la garde
(constat 6) reste vert contre `cc68c589`, puisque le comportement y était déjà
juste : c'est un test de non-régression, et il rougit si l'exception de la
garde est retirée (mesuré). Le test « lecture des logements en échec » est de
même nature.


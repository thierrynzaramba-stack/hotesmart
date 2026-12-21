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
    renvoie plus jamais, sur aucun appareil. `completed` n'est pas touché :
    l'ancien bandeau lit ce drapeau pour proposer l'abonnement, et l'accueil ne
    doit pas l'y faire entrer. Un échec d'écriture ne bloque pas l'hôte ;
  - une fois le logement créé : « Logement créé. Reliez-le maintenant à Airbnb
    ou Booking.com… », puis la fiche `/logements/<id>?relier=1`. La règle vit
    dans `shared/logement-nouveau.js` (`suiteApresCreation`).
  - Sans `?bienvenue=1`, la page ne change pas (retour à la liste).
- **La fiche, `?relier=1`** : tant qu'aucun canal n'est relié, le bloc « Où il
  est en vente » porte « Étape suivante : reliez ce logement à Airbnb ou
  Booking.com… », le lien « Connecter mes plateformes » passe en bouton
  principal, et l'écran s'y place une seule fois (pas à chaque relecture de la
  fiche).
- **`pages/onboarding.html` est supprimée.** Son adresse redirige vers
  `/logements/nouveau` (`vercel.json`). Ses deux liens restants (calendrier vide,
  ancienne page des biens) mènent à `/logements/nouveau`.
- **Le bandeau des anciennes pages** ne propose plus « Finalisez la
  configuration » : il menait à la page supprimée. La proposition d'abonnement
  (onboarding fini) ne change pas.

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
5. Fichiers statiques, `main` `1eab6ca3` → la branche (octets ; gzip -9) :

   | | avant | après | gzip avant → après |
   |---|---|---|---|
   | `pages/logement-nouveau.html` | 22 197 | 24 591 | 8 004 → 8 821 |
   | `pages/logement.html` | 59 380 | 60 434 | 19 346 → 19 744 |
   | `shared/logement-fiche.js` | 80 332 | 81 092 | 26 118 → 26 402 |
   | `shared/logement-nouveau.js` | 7 543 | 8 232 | 3 281 → 3 614 |
   | `components/auth-guard.js` | 17 580 | 18 257 | 7 175 → 7 436 |
   | `components/onboarding-banner.js` | 8 604 | 8 574 | 3 894 → 3 950 |
   | `fr.json` / `en.json` / `es.json` | +598 / +547 / +564 | | +184 / +169 / +180 |
   | `pages/onboarding.html` | 87 343 | supprimée | |

6. Lecture tronquée : sans objet.
7. Budget : une seule écriture Supabase de plus, une fois dans la vie d'un
   compte (la note de l'accueil) ; la fiche, rien.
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

- `api/agent-config.js` garde ouvert le chemin « blob legacy » (`POST` de la
  configuration entière) **parce que l'ancien assistant l'utilisait**. Il n'a
  plus d'appelant connu dans le dépôt : le fermer est un lot de la messagerie.
  **Dette à numéroter par le chef de file.**

## 9. Preuves

- `tests/accueil-nouvel-hote.test.js` (10 tests) : la création montée avec
  `?bienvenue=1` (mot de bienvenue, note `current_step: 1` sur le bon
  utilisateur, message et départ vers la fiche), sans `?bienvenue=1` (rien ne
  change), pour un membre (rien), note en échec (l'hôte n'est pas bloqué), en
  anglais et en espagnol ; `suiteApresCreation` ; l'invitation de la fiche (avec,
  sans, logement déjà relié, sans droit) ; la garde ; le bandeau.
- Tests adaptés à la suppression : `accueil-rapide` (cible de la garde),
  `app-android` (les quatre tests de l'ancien assistant remplacés par ceux de
  l'accueil ; le bandeau d'onboarding n'existe plus), `notifications-reprise-listes`,
  `pages-non-delegables`, `logement-page-dom` (le banc reçoit les deux nouvelles
  déclarations), `aide-reperes` (la fiche porte un repère AVEC valeur).
  `tests/onboarding-heures.test.js` est supprimé avec la page : les heures de la
  création sont tenues par `tests/logement-nouveau-dom.test.js`.

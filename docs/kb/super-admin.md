# KB — Super admin (V1, 14 décembre 2026)

Spec et décisions : docs/specs/spec-super-admin.md. Droits :
docs/kb/profils-et-droits.md §14.

## Où

- Page : `pages/admin-rur5dlryc0.html` (rendu : `shared/admin-comptes-vue.js`), ouverte par son adresse
  `/pages/admin-rur5dlryc0`. **Aucun lien, aucun menu, `noindex`**
  (décision D3 : « ne la rend pas simple à trouver »). Un test refuse que
  `shared/compte-courant.js`, `shared/nav.js`, `shared/api-client.js`,
  `pages/aujourdhui.html` ou `vercel.json` citent l'adresse.
- Endpoint : `api/admin-rur5dlryc0.js`. Lectures et assemblage :
  `lib/admin-comptes.js`.
- Accès : le compte dont l'e-mail Auth est `FOUNDER_EMAIL` (variable Vercel,
  déjà posée pour le labo IA et le diagnostic). **Tout autre appelant reçoit
  404 « Introuvable »**, jamais 401 ni 403, et rien n'est lu en base avant.
  Sur staging, `FOUNDER_EMAIL` doit valoir l'e-mail du compte de test.

## Deux rendus, un module (lot 2)

Le rendu de la liste vit dans `shared/admin-comptes-vue.js` : la ligne du
tableau (≥ 1 200 px) et la carte (en dessous) sortent des mêmes fonctions.
Seuil mesuré : à 1 101 px le tableau débordait, il tient dès 1 150 px. Tout
ce qui vient d'un hôte passe par `echapper` (tests/super-admin-vue.test.js,
rendu dans un vrai DOM).

## Ce que la liste montre, et d'où ça vient

| Colonne | Source |
|---|---|
| ID | `profiles.account_user_id` du profil titulaire (`is_owner`) |
| E-mail | Auth (e-mail de connexion), sinon le profil |
| Fondateur | prénom + nom du profil titulaire |
| Contact | téléphone du profil titulaire, sinon celui d'Auth |
| Créé le | Auth `created_at`, sinon le profil |
| Dernière connexion | Auth `last_sign_in_at` — « Jamais » est un fait, « — » une lecture Auth en échec |
| Biens | `properties` non archivés (+ archivés dits à côté) |
| Canaux actifs | `canaux_du_bien` actifs et présents, sur les biens **vivants** du **même** compte |
| CA de l'année | `revenus_annee` : le même chiffre que la vue Année des Revenus de l'hôte |

- Un compte = un profil titulaire. Un membre invité a aussi le sien (trigger
  `handle_new_user`) : il apparaît, avec 0 bien.
- **Un CA illisible est `null` (« indisponible »), jamais 0.** Une réponse de
  1 000 lignes est traitée comme peut-être tronquée, donc illisible.
- Sans les comptes ou sans les biens, **pas de liste** (503) ; sans Auth ou sans
  les canaux, la liste reste et la colonne se dit inconnue.

## « Voir »

`POST action=voir` confirme que le compte existe ; la page pose alors
`hs.lecture_admin` (sessionStorage) et ouvre `/pages/aujourdhui`. L'appli de
l'hôte s'affiche avec ses droits en LECTURE, sous un bandeau « Lecture seule ·
Quitter ». Le serveur garde chaque requête (profils-et-droits §14). Revenir sur
la page admin termine la lecture admin et vide les écrans en cache.

Le serveur refuse en lecture admin toute méthode autre que GET/HEAD
(« Lecture seule »), et le cache d'écran n'écrit rien de l'hôte
(`shared/cache-ecran.js`).

Limites V1 : les écrans qui lisent Supabase directement (RLS) restent vides ;
les lectures faites en POST sont refusées ; les pages non délégables affichent
leur refus, comme pour un membre.

## Coût

Un appel à l'ouverture. Requêtes : 3 lectures par curseur + les pages Auth + un
`revenus_annee` par compte (paquets de 8). **À remesurer au-delà d'une
trentaine de comptes** : une fonction SQL unique deviendra la bonne réponse.

# Review — spec « Offres et grilles tarifaires » (26 décembre 2026)

Fil « abonnements ». Review par un agent distinct, en lecture seule.

- **Arbre lu :** `/home/claude/hs-offres`
- **Branche :** `offres-grilles-spec`
- **Plage :** `33d6878eb82b6bbf46711e6596ba34c434f939c4..cbb55aee8cec077c256d4e3418ef43856c7429b7`
- **Fichiers du diff :** `docs/specs/spec-offres-grilles.md`, et lui seul. Tous les fichiers cités par la review hors de ce diff le sont comme **preuves** de l'existant, pas comme objets relus.

Les lignes ci-dessus sont celles du **brief** du fil. Ce que la review a
**déclaré elle-même** avoir lu, recopié mot pour mot de l'en-tête de son
rapport (rapport brut conservé dans la session du fil, non perdu) :

> REVIEW — spec « Offres et grilles tarifaires »
>
> Arbre lu : /home/claude/hs-offres
> Branche : offres-grilles-spec
> SHA lu (HEAD) : cbb55aee8cec077c256d4e3418ef43856c7429b7
> Plage : 33d6878eb82b6bbf46711e6596ba34c434f939c4..cbb55aee8cec077c256d4e3418ef43856c7429b7 — un commit, un fichier : docs/specs/spec-offres-grilles.md (374 lignes). La base est bien la tête d'origin/main.
> Lecture seule : rien modifié, rien commité, rien poussé. Rien lu hors de l'arbre.

**Fichiers cités par cette review.** Le seul fichier relu est
`docs/specs/spec-offres-grilles.md`, qui est le diff entier de la plage
(`git diff --name-only` : ce fichier seul). Tous les autres fichiers qu'elle
cite (`api/`, `lib/`, `components/`, `pages/`, `migrations/`, `scripts/`,
`index.html`, `docs/specs/spec-reglages-v5.md`, `docs/specs/spec-super-admin.md`,
`docs/specs/spec-garde-environnement.md`, `docs/kb/dettes-v1.md`) sont cités
comme **preuves de l'existant** que la spec décrit — c'était sa demande A,
« vérifier chaque affirmation dans le code de cet arbre » — et non comme du
code relu.

⚠ **Un écart, déclaré.** En fin de rapport, la review écrit avoir lu
`areas/hotesmart-positionnement.md`, un fichier de la mémoire du Projet, donc
**hors de l'arbre**, alors que son en-tête dit « rien lu hors de l'arbre ».
Elle dit s'en être servie pour recouper, et qu'un seul constat s'appuie dessus
(C6, le plan de lancement à 50 comptes). Aucun autre constat n'en dépend ; C6
est devenu une question posée à Thierry (ab), pas un fait de la spec.

Les constats ci-dessous sont le **relevé du fil**, un par un, avec la suite
donnée. Ce n'est pas le rapport mot pour mot.

**Verdict de la review :** la spec couvre les cinq demandes et l'inventaire est
largement exact, mais elle ne devait pas partir telle quelle — trous de
sécurité et d'argent, deux incohérences de découpage, décisions produit
tranchées sans être posées.

**Limites dites par la review :** tout est lu dans le dépôt, rien en base ni
chez Stripe ; elle n'avait pas le message d'origine du fil « offre et prix »
pour vérifier a à g au mot près (le fil l'a relu : conformes).

## Sécurité

| # | Constat | Suite donnée |
|---|---|---|
| S1 | Le lot 0 ne fermait que `accounts` et `subscriptions`, alors que le titulaire écrit aussi directement `properties` (`active_at`, archivage : quantité du Pro, limite de logements) et `profiles` (un membre sans passer par `api/membres.js`). | **Corrigé** : §3.3 et lot 0 élargis ; règle « un geste gardé passe par un endpoint, ou la table est fermée ». |
| S2 | « Consommer atomique » et « compter ce qui a réussi » se contredisent pour un geste long : un compte à 2 sur 3 ouvre plusieurs ventes en parallèle. | **Corrigé** : §4.4, on réserve à l'entrée, on libère à l'échec. |
| S3 | Dette 188 non « soldée par construction » : deux clics simultanés lisent tous deux « aucun abonnement ». | **Corrigé** : §3.1, verrou par compte avant l'appel Stripe, clé d'idempotence, client unique. |
| S4 | Entre le retrait des cartes de modules et le lot Stripe, le paiement par module restait appelable à la main. | **Corrigé** : le refus serveur est dans le lot même qui retire les cartes (lot 4). |
| S5 | Le contrôle ne disait pas d'où vient « compte » ; `api/grok.js` laisse contourner le quota de l'IA ; la lecture du fondateur n'était pas traitée. | **Corrigé** : §4.3. |
| S6 | §3.3 sous-estimait : le titulaire peut aussi écrire les identifiants Stripe de `accounts` ; le portail lit le client dans `subscriptions` ; second commentaire faux dans `components/onboarding-banner.js`. | **Corrigé** : §3.3 et §3.1. |

## Défauts

| # | Constat | Suite donnée |
|---|---|---|
| D1 | « Un compte = un client Stripe » : faux aujourd'hui, deux sources et aucune unicité. | **Corrigé** : §3.1. |
| D2 | Le modèle B s'applique déjà à tout nouvel inscrit (aucune ligne `accounts` à l'inscription, aucun code n'écrit `is_beta = true`) ; « tous en bêta » n'était pas mesuré. | **Corrigé** : §3.0, question h reformulée, question t ajoutée, mesure au lot 0. Vérifié par le fil dans le dépôt. |
| D3 | La reprise de l'état Stripe depuis `accounts` : `sub_status` n'est jamais mis à jour. | **Corrigé** : M7, la reprise se lit chez Stripe. |
| D4 | Webhook : répond 200 même en échec ; champs à vérifier contre la version d'API. | **Corrigé** : §3.1. Le second point reste **non vérifié**, à confirmer en Stripe TEST. |
| D5 | Les prix Stripe « figés avec la grille » alors que la grille est publiée avant eux. | **Corrigé** : §4.6, table en ajout seul, vérification à l'ajout. |
| D6 | La question b ne bloquait que le lot Stripe alors que la grille fige des montants. | **Corrigé** : b bloque la publication de la grille n° 1. |
| D7 | Le refus avant le paiement : un hôte refusé se voyait proposer une offre impossible à acheter. | **Corrigé** : ordre inversé, paiement (lot 4) avant refus (lot 5). |
| D8 | Lot en observation : les compteurs « une seule fois » auraient pu être entamés ; rien sur ce qui a été fait avant. | **Corrigé** : compteurs d'observation à part ; question x. |
| D9 | La bascule est un geste d'écriture sur une page en lecture seule par décision ; un compte Gratuit n'a pas de renouvellement. | **Posé** : questions y et z. |
| D10 | La ligne à l'inscription passe par `handle_new_user` (authentification) ; ce que le compteur compte (membres invités). | **Corrigé** : avertissement sous §7.1, précision en §4.2. La création d'un membre dans `api/membres.js` reste à lire au lot 1. |
| D11 | « Aucune case à cocher » : faux à la lettre (huit cases « attentes ») ; l'inscription se fait depuis le navigateur. | **Corrigé** : §3.2. |

## Décisions tranchées sans être posées

| # | Constat | Suite donnée |
|---|---|---|
| C1 | Le mois du quota de l'IA. | **Posé** : question w. |
| C2 | Ce qui consomme une « réponse de l'IA ». | **Posé** : question v. |
| C3 | Ce qu'est un « logement » compté. | **Posé** : question v. |
| C4 | Bornes de logements par offre (Pro à 1 ou 2 logements, Pro qui redescend). | **Posé** : question u. |
| C5 | Compteur du fondateur sans table de résumé : exemption non lettrée. | **Posé** : question aa. |
| C6 | Plan de lancement à 50 comptes : déduction du fil. | **Posé** : question ab. |
| C7 | a à g : présents, non tranchés. Le point c ne bloque aucun lot. | **Dit** dans le tableau. |

## Oubliés par l'inventaire

| # | Constat | Suite donnée |
|---|---|---|
| O1 | `index.html` annonce le modèle B (19 € par bien, essai de 15 jours). | **Ajouté** à §3.1, échéance en §7 et §8. |
| O2 | `pages/onboarding.html`. | **Ajouté**. |
| O3 | `scripts/create-stripe-product.js`. | **Ajouté**. |
| O4, O5, O8 | Commentaire de `components/auth-guard.js`, dictionnaires, `lib/aide/ecrans.js`, `.claude/agents/resa-argent.md`. | **Ajoutés** en une ligne. `vercel.json` (`/abonnement`) : déjà couvert par la ligne `pages/abonnement.html`. |
| O6 | Tests à réécrire. | **Ajoutés**. |
| O7 | Comparables : la dépense des relevés payants pour un compte non Pro. | **Ajouté** à §3.1 et au catalogue §4.3. |

## Mineurs

| # | Constat | Suite donnée |
|---|---|---|
| M1 | `components/sidebar.js` ne lit que `subscriptions`. | **Corrigé**. |
| M2 | Les gardes de bêta laissent passer en cas de lecture en panne. | **Dit** en §3.1. |
| M3 | Mesure AVANT : appels de la page contre octets de l'endpoint. | **Corrigé** : §5.2 point 8. |
| M4 | Noms de tables proches de `grille_hote`. | **Corrigé** : préfixe `tarif_`. |
| M5 | Deux migrations séparées laissaient un inscrit sans ligne. | **Corrigé** : fusionnées en M3. |
| M6 | Dette 5 : l'archivage décompte déjà. | **Corrigé**. |
| M7 | La question l ne bloque que le lot qui refuse. | **Corrigé**. |

## Vérifié sans constat (liste de la review)

Table `subscriptions` et ses lecteurs ; modèles A et B ; les trois appelants de
`syncAccountBilling` ; garde `facturation` non délégable ; `api/stripe-hote.js`
hors abonnement ; `api/ecran/abonnement.js` ; signature GuestFlow sur le chemin
Beds24 ; guide §36 ; §3.2 sur le fond ; §3.3 (règles d'écriture en `for all`,
`stripe_accounts` fermée, aucune écriture navigateur de ces deux tables) ;
dettes 5, 188, 193, 195 ; décision Q7 ; gardes de l'espace fondateur et
précédent du CA ; les huit points de performance répondus ; aucune branche
« staging » ; guide et repères « sans objet ».

## Relecture des correctifs (dernière review)

Agent distinct, lecture seule. Brief du fil : arbre `/home/claude/hs-offres`,
branche `offres-grilles-spec`, plage
`cbb55aee8cec077c256d4e3418ef43856c7429b7..de74f0129ecc4f2075c1b06725ffea0b0c3b3eff`.

Ce que la relecture a **déclaré elle-même** avoir lu, recopié mot pour mot de
l'en-tête de son rapport (rapport brut conservé dans la session du fil, non
perdu) :

> RELECTURE DES CORRECTIFS — spec « Offres et grilles » (lecture seule, rien modifié)
>
> Arbre : /home/claude/hs-offres — branche : offres-grilles-spec (HEAD = de74f0129ecc4f2075c1b06725ffea0b0c3b3eff, arbre propre)
> Plage lue : cbb55aee8cec077c256d4e3418ef43856c7429b7..de74f0129ecc4f2075c1b06725ffea0b0c3b3eff (1 commit, de74f012)
> Fichiers du diff : les deux attendus, et eux seuls (docs/specs/spec-offres-grilles.md, docs/specs/revues/review-offres-grilles-spec-2026-12-26.md).
> Limite : tout est lu dans le dépôt ; rien en base ni chez Stripe.

**Fichiers cités par cette relecture.** Ses constats portent tous sur des
lignes de `docs/specs/spec-offres-grilles.md` et, pour une remarque, sur cette
trace : les deux fichiers de son diff. Les autres fichiers cités (`api/stripe.js`,
`lib/billing.js`, `api/grok.js`, `api/marche-comparables.js`,
`lib/require-permission.js`, `migrations/`, `index.html`,
`scripts/create-stripe-product.js`, `pages/login.html`, `pages/onboarding.html`,
`docs/specs/spec-super-admin.md`) le sont comme **preuves** des affirmations
nouvelles de la spec (sa demande 2), non comme du code relu. Aucun fichier
hors de l'arbre n'est cité.

Les constats ci-dessous sont le relevé du fil, pas mot pour mot.

- **S1 à S6 : fermés**, S1 avec une réserve (défaut 1 ci-dessous). **Aucun constat de sécurité nouveau.**
- **Affirmations sur le code : aucune fausse** (inscription sans ligne `accounts`, `is_beta` jamais écrit à vrai, `api/grok.js`, règles d'écriture de `properties` et `profiles`, `index.html`, script des prix, `pages/login.html`).

| # | Constat | Suite donnée (sans nouvelle review) |
|---|---|---|
| Défaut 1 | Le lot 0 ne faisait qu'« inventorier » `properties` et `profiles` ; aucun lot ne portait leur fermeture, et les lots 4 et 5 n'en dépendaient pas. | **Corrigé** : §3.3, le lot 0 ferme nommément ; lots 4 et 5 bloqués par le lot 0. |
| Défaut 2 | §9 renvoyait encore au « lot 3 » pour le guide §36. | **Corrigé** : lot 4, et lot 5 pour ses écrans. |
| Défaut 3 | Qui reçoit une ligne de compte (membres invités) : tranché en §4.2, différent en M3, posé nulle part. | **Posé** : question ac ; §4.2 marqué proposition ; M3 aligné. |
| Mineur 1 | `api/grok.js` ne passe pas par la garde qui rend le compte. | **Dit** en §4.3. |
| Mineur 2 | Un membre qui a le droit `reglages` en écriture écrit aussi `properties`. | **Corrigé** : §3.3. |
| Mineur 3 | Le mois de Paris affirmé en §4.4 alors que w le pose. | **Corrigé** : marqué proposition. |
| Mineur 4 | Le lot 0 entier bloqué par t. | **Corrigé** : t ne bloque que la neutralisation. |
| Mineur 5 | La question k ne bloque aucun lot. | **Dit**. |
| Mineur 6 | Relevés payants d'un compte qui quitte le Pro. | **Ajouté** à la question r. |

Ces correctifs ne sont pas relus : la règle du dépôt arrête là (une review,
puis une seule relecture des correctifs de sécurité).

## Ce que les deux reviews n'ont pas lu

Le dernier commit de la spec (`de74f0129ecc4f2075c1b06725ffea0b0c3b3eff..ba0add47e50dd15dd6658007b7065c67de1fae54`,
les correctifs de la relecture) et les compléments de cette trace ne sont
relus par personne, par application de la règle ci-dessus.

# Recette — dette 129 (demandes Airbnb dans Messages)

Spec : `docs/specs/spec-demandes-airbnb.md`. Reviews : `docs/recette/reviews-dette-129.md`.

## Lot 1, étape 0 — contrôle de diagnostic `?check=demandes` (lecture seule)

### Staging — 22 novembre 2026, CONFORME

Arbre vérifié : `staging` à `dce47378d8ea917f2c014da70a0ff9c7bb7de56d` (merge de
`dette-129-sans-resa` à `ed568f7084a045e2ce697a5cde37f68f8cd2016b`). Interrogé
depuis le navigateur de Thierry, session fondateur, par `GET` seulement ; jeton
jamais affiché ; onglet refermé.

| cas | attendu | mesuré |
|---|---|---|
| 2 biens reliés au Channex de staging (`8dc0f9f8…`, `b2b81646…`) | 200, lectures complètes | 200 en 0,8 à 1,8 s ; 0 fil, 0 demande, 0 ligne ; trois lectures complètes ; détail ni tronqué ni interrompu ; `fils_d_autres_biens_ecartes` 0 ; `fils_sans_bien_ecartes` 0 |
| 6 biens de recette à identifiant fictif (`STG-…`) | refus nommé, jamais un 500 | 502 « Fils illisibles chez le gestionnaire de canaux », motif `bad_request` |
| bien inconnu | 404 | 404 « Bien introuvable » |
| `property_id` absent | 400 | 400 « Identifiant de bien requis » |
| `property_id` répété | pas d'exception | 200 |
| en-tête de cache, sur toutes les réponses | `private, no-store` | `private, no-store` partout, refus compris |
| texte de message dans une réponse | aucun | aucun champ `body`, aucun texte |
| sans jeton (mesuré par le chef de file) | 401 | 401, `private, no-store` |

**Non testé en réel : le refus d'un non-fondateur (403).** Il faudrait se
connecter avec un autre compte dans le navigateur de Thierry. Ce cas est couvert
par `tests/demandes-mesure.test.js` (membre autorisé sur le bien → 403 sans un
seul appel ; `FOUNDER_EMAIL` absent → 403 avec sa cause) et confirmé à la
lecture par la review 2 (point 1).

Staging n'a aucune demande Airbnb : la mesure utile se lit en production.

### Production — 23 novembre 2026, 11:08, CONFORME

Étape 0 en production depuis le 23 novembre à 00:39 (`main` 97827682). Lecture
faite bien par bien, sur les quatre biens Channex, dans la session du
fondateur. Toutes les réponses sont en 200 et `private, no-store`, et les
trois lectures du cœur sont complètes. Les chiffres ont été rendus au chef de
file, qui les a retenus le 23 novembre à 22:25. Le tableau et ce qu'il
tranche sont dans `docs/specs/spec-demandes-airbnb.md` §3, « Mesure de
l'étape 0 en production ».

En résumé :
- 0 fil écarté partout ;
- 85 copies webhook sur 85 ont leur jumelle à la milliseconde ;
- 26 demandes, toutes Airbnb, toutes avec un titre ;
- Ofuro Futari et La bulle ne sont mesurés qu'en partie (10 s, 60 fils) : le
  script de l'étape 3 lira tout ;
- Colomiers, archivé, n'a plus aucun fil chez le partenaire.

## Lot 1, étapes 1 et 2 — migration et writers

### Staging — 23 novembre 2026

- Migration `2026-11-23-demandes-fils.sql` collée par Thierry : contrôle à
  8 lignes sur 8 `true`. Le chef de file a mergé dans `staging` (0c7575a4).
- Recette des deux entrées (webhook et import) sur un vrai message : elle n'est
  pas faisable sur staging, qui n'a ni cron ni demande Airbnb. Le chef de file
  a accepté qu'elle se fasse en production, par
  `docs/recette/preuve-dette-129-lot1.sql`.

### Production — en cours

- 23 novembre 2026, 22h : Thierry a collé la migration dans l'éditeur SQL de
  production, qui a rendu « Success. No rows returned ». Contrôle relevé :
  8 lignes sur 8 `ok = true`.
- Lot 1 mergé dans `main` (`528b458b`) par le chef de file, déploiement de
  production réussi à 22:55:20, heure de Paris (21:55:20 UTC). Cycle observé
  après le déploiement : `cron_logs` agent-ai à 22:10:33 UTC, 0 erreur.

#### Vérification préalable — 2 décembre 2026, 13:25 (heure de Paris)

Requête `preuve-dette-129-lot1.sql`, date de départ `2026-11-23 21:55:20+00`,
collée par Thierry en production. Elle tient lieu de passage 2 sur l'historique ;
elle ne remplace pas le passage 1, qui ne se fait qu'en direct.

- VERDICT : **154 lus, 4 biens_base, 2 fautives.**
- Tous les messages des voyageurs : `copies = 1`, aucun non réconcilié, fil
  présent et fil au cœur. Aucune ligne « webhook seul » restante.
- Entrée par l'import prouvée : des lignes « import seul » (réponses de l'hôte
  tapées dans l'application Airbnb).
- Trois lignes à écart, toutes expliquées, aucune ne vient du lot 1 :
  - **Les 2 fautives** (`copies = 2`), La bulle, réservation Booking.com,
    28/11 : un seul message chez le canal (un seul `provider_msg_id`), deux
    lignes au cœur. Le modèle part par le cron à 13:00:31 UTC ; l'import ramène
    l'écho à 13:00:36 (sender `host`, `sent_at` du canal à la microseconde) ;
    `cron-messages` écrit sa trace `auto` à 13:00:43, après l'écho, et la
    déduplication du cas 2 de `record-message` (même sender, même texte) ne le
    voit pas. Le voyageur a reçu le message une fois. Course antérieure au lot 1
    — le webhook n'écrit que les messages des voyageurs. **Dette 163.**
  - **Une ligne `fil = AUCUN`**, 01/12 14:00:29 UTC : le code d'accès refusé par
    le canal (incident `code_acces_non_envoye` à la même seconde, refus 429),
    écrit quand même dans `messages` par `cron-arrival-code`. **Dette 164.**
- Hors lot : incident `api_credit` le 01/12 à 14:00:30 UTC, SMS Brevo coupé faute
  de crédits — l'alerte du code non envoyé n'est pas partie par SMS. Transmis à
  Thierry.

**Décision du chef de file, 2 décembre 2026, 15:10** : ces trois lignes sont
expliquées. **Les critères du passage 2 ne s'appliquent qu'aux lignes
postérieures au passage 1.**

#### Preuve close — 2 décembre 2026, 23:01 (décision du chef de file)

**Le message réel.** Bien `1655ab32` (Booking), message du voyageur
`sent_at` 21:18:25 UTC, ligne créée à 21:18:48 — 23 secondes après, donc par le
webhook. À 21:35, la ligne était déjà réconciliée par l'import (fil
`cf540a34`, `provider_msg_id` posé, `copies = 1`). Réponse de l'hôte depuis le
canal à 21:28:27, entrée par l'import seul, `copies = 1`.

**Passage 1 — impraticable tel qu'écrit, remplacé.** L'état « webhook seul » ne
dure que jusqu'au passage suivant de l'import (`*/10`) : ici, environ une
minute, pas dix. Une requête collée à la main ne le saisit pas de façon fiable.
⚠ **La consigne « dans les 10 minutes » de l'en-tête de la requête est fausse
pour cette raison** : la fenêtre se termine au prochain import, pas dix minutes
après le message.

**Preuve de remplacement, acceptée par le chef de file : le webhook pose le
fil.** Elle est logique, pas statistique. Quatre messages de DEMANDES — sans
réservation —, tous créés par le webhook (`created_at` 2 à 3 secondes après
`sent_at`) :

| `sent_at` (UTC) | fil |
|---|---|
| 24/11 05:44:30 | `38171d62` |
| 24/11 16:01:40 | `688291db` |
| 24/11 16:16:57 | `688291db` |
| 02/12 14:31:29 | `90d93464` |

Tous sont aujourd'hui réconciliés (`provider_msg_id` posé), `copies = 1`. Or
`lignesDuMemeFil` (`lib/record-message.js`) ne retrouve une copie entrante que
par la réservation OU par le fil. Sans réservation, seul le fil a pu rattacher
la ligne du webhook à celle de l'import : **la ligne du webhook portait donc le
fil.** Sans lui, l'import aurait inséré une seconde ligne, et `copies` vaudrait 2.

**Passage 2 — la requête collée à 21:35 UTC, 17 minutes après le message :
conforme.** VERDICT : 177 lus, 4 biens, 2 fautives — les deux lignes du 28/11,
antérieures et expliquées (dette 163). Aucune ligne « webhook seul ». Les lignes
postérieures au message (21:18:25 et 21:28:27) : fil présent, fil au cœur,
`copies = 1`, non réconciliée `false`. Seule ligne « fil = AUCUN » : le 01/12,
antérieure et expliquée (dette 164).

**Pas de surveillance en direct** : jugée inutile par le chef de file.

**Conséquences (chef de file)** : le créneau cœur & sync se libère ;
`fix-envoi-trop-de-requetes` n'attend plus que le go de Thierry, puis
`logement-heures` dans l'ordre de leurs go ; le lot B de l'information
manquante (dette 169) peut démarrer.

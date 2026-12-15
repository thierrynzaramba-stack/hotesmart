# Reviews — menage-sans-reservation (contrôle, supplémentaire, contrôle qualité)

Lot qui touche l'ENVOI AU VOYAGEUR (le code d'accès) : une review, puis une review de plus
limitée au diff des correctifs, et c'est la dernière (exception du 27 octobre 2026).

## Review 1 (3 décembre 2026), rapport tel que rendu

Plage relue : `50d5ff9aea2f9ca55f184d7dd1035c2726e4fa46..5c460fb436ec6249ff420efbb744be19eeea5d4e`,
branche `menage-sans-reservation`, arbre `/home/claude/hotesmart-sansresa`. Relue par un
sous-agent distinct, en lecture seule.

**Fichiers cités, contrôlés contre `git diff --name-only 50d5ff9a..5c460fb4` :** tous dans le
diff (`apps/menages/public.html`, `api/menages-public.js`, `lib/cron-arrival-code.js`,
`api/menages.js`, `tests/menages-sans-reservation.test.js`, `pages/menages.html`,
`api/garde.js`, `lib/cleaning/menage-hote.js`, `tests/cleaning-sync-menages-entite.test.js`) ;
hors plage, déclaré « lu pour le contexte » : `lib/cleaning/relance-validation.js`.

---

Arbre lu : /home/claude/hotesmart-sansresa ; plage : 50d5ff9aea2f9ca55f184d7dd1035c2726e4fa46..5c460fb436ec6249ff420efbb744be19eeea5d4e (HEAD du worktree = 5c460fb436ec6249ff420efbb744be19eeea5d4e, branche menage-sans-reservation)

Je n'ai trouvé aucun constat de SÉCURITÉ : pas de fuite entre comptes, ni de donnée voyageur vers la PWA, ni d'injection. Le constat 2 est un cas limite de classement, je le précise plus bas.

### Constats

**1. DÉFAUT — apps/menages/public.html:2301 (`isMenageObsolete`, branche `laterArrived`). La PWA empêche de marquer fait un contrôle qualité dont la garde du code a besoin.** Le lot a corrigé `laterDone` (`!other.hote`) mais pas `laterArrived` : le contrôle qualité devient « obsolète » dès qu'un séjour de sa liste est arrivé, et « Marquer fait » est désactivé. Scénario : départ le 10, contrôle qualité le 11 confié à Régina, arrivée le 12 ; elle fait le contrôle le 12 au matin, la fiche dit « Obsolète », `etatMenage` rend `controle_a_faire` et le code reste retenu. Correction : ne pas appliquer `laterArrived` à un ménage de l'hôte ; test DOM.

**2. DÉFAUT (garde serveur manquante) — api/menages-public.js:2117 (`prendreUnMenage`) et :1382 (`menageDeCePorteur`).** La règle « retiré, il n'est pas à prendre pour ses collègues » n'était tenue qu'à la lecture. Un `POST prendreMenage` forgé le prend ; et `menageDeCePorteur` rend `autorise: true` quand personne ne le porte : n'importe quelle prestataire active du compte peut marquer fait le contrôle qualité orphelin, ce qui libère le code d'arrivée. L'identifiant est connu de celle qui s'est retirée, de l'ancienne porteuse, et de toute l'équipe du bien si l'hôte modifie la consigne pendant que le ménage est orphelin. Classé DÉFAUT (même compte, appel forgé, aucune donnée ne sort), à requalifier en SÉCURITÉ si le « fait » qui libère le code compte comme un contournement de garde. Correction : 403 dans `prendreUnMenage` ; seule la porteuse dans `menageDeCePorteur` ; tests POST.

**3. DÉFAUT (préexistant, dans une fonction réécrite par le lot) — lib/cron-arrival-code.js:279.** `const { data: pastSnapshots } = …` ignore `error` : une panne se lit `premier_sejour`, et le code part sans contrôle du ménage de départ ni, depuis ce lot, du contrôle qualité. Correction : lire `error`, rendre `inconnu`.

**4. DÉFAUT — api/menages.js:1307 (`modifierMenageHote`).** Au changement de jour, `relance_vu_j1_le` et `relance_vu_j0_le` ne sont pas remis à nul ; `relance-validation` ne relance que ce qui ne l'a jamais été. Déplacé du 12 au 15 le 11 : aucune relance ni alerte le 14. Même défaut au changement de personne. Correction : les remettre à nul.

**5. MINEUR — api/menages.js:1189 et le test.** Un INSERT sur colonne absente rend `PGRST204`, pas 42703 (lib/record-message.js:96) : 500 au lieu du 503 annoncé, et le test passe sur une erreur que PostgREST ne renvoie pas.

**6. MINEUR — pages/menages.html:880.** En modification, pas d'option vide : sans porteuse (ou porteuse absente de la liste), le navigateur présélectionne la première personne, et « Enregistrer » réattribue en silence, SMS compris.

**7. MINEUR — api/garde.js:193 contre api/menages-public.js:1153.** Un bien archivé reste chez la prestataire tant qu'un ménage de l'hôte est à venir, mais quitte le planning de l'hôte, qui ne peut plus le modifier ni le supprimer.

**8. MINEUR — api/menages-public.js:1362.** Un « fait » rejoué sur l'ancien jour d'un ménage déplacé crée une ligne `menage_done` orpheline (repli « périmètre du lien »). Correction : refuser pour un `hote-` sans ligne.

**9. MINEUR (tests) — lib/cleaning/menage-hote.js:33 et le double du moteur.** `estMenageDeLHote` se replie sur `m.id` ; le double ignore les colonnes du `select` : retirer `booking_id` éteindrait la garde sans faire rougir un test. Trois gardes n'étaient vérifiées que par recherche dans le source.

**10. MINEUR — double création.** Le bouton redevient actif sur toute erreur, y compris après une insertion réussie suivie d'une expiration : second ménage, second SMS. Correction : clé d'idempotence.

**11. MINEUR — la consigne échappe au droit de la note.** Écrite sous `prestataires: write` seul, alors que `ecrireNote` exige `menages: write`.

**12. MINEUR — api/menages.js:1308 et :1370.** `update` par `id` seul, sans `user_id` (sans risque aujourd'hui, la lecture est bornée ; REVIEW.md règle 1).

**13. Question pour Thierry.** Un contrôle qualité prévu avant le tout premier voyageur d'un bien ne retient rien (`premier_sejour`, pas de fenêtre). Conforme à la spec, cas plausible pour un bien qui démarre.

### Vérifié et trouvé juste (résumé du rapport)

Gardes des trois gestes (session, `prestataires: write` avec compte délégué, périmètre, préfixe,
prestataire du compte active dont le lien couvre le bien, bien non archivé, pas de jour passé) ;
refus serveur des gestes d'assignation ; `property_status` jamais écrit par un ménage de l'hôte ;
`etatMenage` (fenêtre, identité, pannes, colonne absente, liste blanche, appelants) ; les
gardes du moteur ; la PWA (seulement ses ménages de l'hôte, sur les biens de son lien, sans donnée
de séjour) ; l'échappement ; la migration et son contrôle ; l'ordre des notifications ;
`no-store` avant le 405. Tests du lot lancés un par un, tous verts ; i18n à 1821 clés.

---

## Suite donnée à la review 1

Aucun constat de sécurité au sens de la règle. Le lot touchant l'envoi au voyageur, une review
de plus, limitée au diff des correctifs, suit — et c'est la dernière.

| # | suite |
|---|---|
| 1 | `isMenageObsolete` rend faux pour un ménage de l'hôte. Test DOM : contrôle qualité d'hier, voyageur arrivé aujourd'hui, la fiche ne dit pas « Obsolète » ; témoin (ménage de départ) toujours obsolète. |
| 2 | `prendreUnMenage` : 403 pour un ménage de l'hôte. `menageDeCePorteur` : pour un ménage de l'hôte, seule sa porteuse, jamais sur un ménage supprimé. Tests POST (fait, défait, prendre) avec témoins. |
| 3 | L'erreur de lecture des séjours précédents rend `inconnu`. Test. |
| 4 | Changement de jour OU de personne : les deux relances « Vu » remises à nul. Tests ; l'étiquette seule n'y touche pas. |
| 5 | `PGRST204` et « schema cache » reconnus à la création ; le test injecte désormais ce code. |
| 6 | Option « Choisir la personne » présélectionnée quand personne de la liste ne porte le ménage ; « Enregistrer » n'envoie alors pas de personne. Test DOM. |
| 7 | `api/garde.js` compte les ménages de l'hôte à venir (non annulés) d'un bien archivé, comme la PWA ; panne ou lot plein : on ne retire rien. Test avec témoins (supprimé, passé). Double de la garde : `like` honoré. |
| 8 | Couvert par 2 : sans ligne, refusé (403) — aucune ligne orpheline. Test. |
| 9 | `estMenageDeLHote` ne lit plus `id`. Le double du moteur projette les lectures de `menages` sur les colonnes demandées ; mutation vérifiée (retirer `booking_id` de deux `select` fait rougir deux tests). `rattraperBascule` et `menagesAReprendre` testés en exécution, avec témoins ; `rattraperMenagesSansPersonne` (non exporté) reste vérifié dans le source. |
| 10 | Clé d'idempotence : UUID tiré à l'ouverture du formulaire, identité `hote-<clé>` ; un doublon (`23505`) répond `deja: true` sans note, sans journal, sans SMS. Une clé qui n'est pas un UUID est ignorée. Tests serveur et DOM. |
| 11 | La consigne exige `menages: write` (403 avant toute écriture) ; l'écran ne montre pas le champ sans ce droit. Tests serveur et DOM. |
| 12 | `update` de modifier et supprimer bornés par `user_id`. Tests. |
| 13 | Posée à Thierry ; la spec reste telle quelle en attendant sa réponse. |

---

## Review 2 — la dernière, limitée au diff des correctifs (3 décembre 2026), rapport tel que rendu

Plage relue : `5c460fb436ec6249ff420efbb744be19eeea5d4e..ad428bd03bd2f73681888c4ea1f372804dd75822`
(un commit : les correctifs de la review 1), même branche, même arbre. Sous-agent distinct, en
lecture seule. **Fichiers cités, contrôlés contre `git diff --name-only 5c460fb4..ad428bd0` :**
tous dans le diff (`api/menages.js`, `pages/menages.html`, `api/garde.js`,
`lib/cron-arrival-code.js`, `tests/menages-public-ecriture.test.js`) ; hors plage, déclarés « lus
pour le contexte » : `apps/menages/public.html` et `lib/permissions.js` (constats 1 et 3).

Arbre lu : /home/claude/hotesmart-sansresa ; plage : 5c460fb436ec6249ff420efbb744be19eeea5d4e..ad428bd03bd2f73681888c4ea1f372804dd75822 (HEAD du worktree = ad428bd03bd2f73681888c4ea1f372804dd75822, branche menage-sans-reservation, arbre propre après la review)

Aucun constat de SÉCURITÉ exploitable. Le constat 1 est un défaut neuf, apporté par le correctif 10.

**1. DÉFAUT — api/menages.js:1169, 1192, 1230 ; pages/menages.html:933. La clé d'idempotence choisie par le client ne garantit plus qu'un `booking_id` est unique dans le compte.** La clé ne retombe sur `menages_identite` que si le bien ET le jour sont inchangés. Après une réponse perdue, si l'hôte change de bien et réessaie, deux ménages portent le même `hote-<clé>`, le même jour. Or `menage_comments` (unique sur user_id, booking_id, departure_date), les notes de `api/garde.js`, et dans la PWA `doneSet`, `commentsMap` et `pendingQueue` ne portent pas le bien : consigne écrasée, deux ménages « faits » d'un seul geste côté PWA alors que la garde du code, qui filtre par bien, retient le code. Le déplacement de la consigne déplacerait les deux lignes. Avant le correctif, `nouvelIdentifiant()` rendait ce cas impossible. Par requête forgée, un membre limité à P2 qui réutiliserait l'UUID d'un ménage de P1 réécrirait la consigne de P1 — non classé sécurité, l'UUID n'étant pas lisible hors de son périmètre. Correction : relire `menages` par (user_id, booking_id), tous biens et jours ; même (bien, jour) : `deja` avec cette ligne ; ailleurs : 409 sans rien insérer.

**2. MINEUR — api/menages.js:1204-1206.** La réponse `deja` reprend la requête, pas la ligne enregistrée, avec `consigne: null` : une consigne perdue au premier essai n'est pas signalée, et si la personne a changé entre les essais, le message nomme la mauvaise. Correction : rendre la ligne réelle ; rejouer l'upsert de la consigne (idempotent).

**3. MINEUR — api/menages.js:1160.** `peutEcrire(contexte, 'menages', String(property_id))` : une chaîne se lit « aucun bien », le périmètre n'est pas contrôlé par cet appel (mesuré : membre limité à '111', '999' rend vrai ; `{ ref: '999' }` rend faux). Pas de trou aujourd'hui (`ouvrirGesteHote` a déjà vérifié le périmètre). Correction : `{ ref: propertyId }`.

**4. MINEUR (tests) — api/garde.js:192.** « Panne ou lot plein : on ne retire rien » n'est pas testé pour la nouvelle lecture (mutation : retirer la condition laisse 95/95).

**5. MINEUR (performance) — api/garde.js:170 et 182.** Deux lectures indépendantes faites l'une après l'autre : un `Promise.all`.

**6. MINEUR (à vérifier au go prod) — lib/cron-arrival-code.js:293.** Le correctif est juste, mais l'erreur n'était ni lue ni journalisée : si la requête échoue déjà en production, le merge fera passer un bien de « code envoyé » à « code retenu ». Ce qui tranche : guetter `[arrival-code] lecture des sejours precedents echec` au premier cycle du cron.

**7. MINEUR (test) — tests/menages-public-ecriture.test.js:258.** Le titre annonce un témoin que le corps ne contient pas (les témoins existent plus haut, lignes 113 et 148).

**Vérifié et trouvé juste (résumé)** : chaque ligne 1 à 12 du tableau « Suite donnée » correspond à
un correctif réel ; contre-épreuve sur 5c460fb (tous les tests neufs rougissent, sauf les deux qui
exécutent des gardes déjà présentes) ; mutation du constat 9 ; fichiers de test du diff lancés un
par un, verts ; `menageDeCePorteur` / `prendreUnMenage` ne changent rien pour un ménage de
réservation ; tous les appelants de `estMenageDeLHote` passent `booking_id` ou une chaîne ;
relances « Vu » ; aucun cas où le code partirait avant le ménage de départ et le contrôle
qualité ; PWA « obsolète », `PGRST204`, option vide, `user_id`.

---

## Suite donnée à la review 2

Dernière review du lot (exception « envoi au voyageur ») : ce qu'elle a trouvé se corrige sans
nouvelle review.

| # | suite |
|---|---|
| 1 | Avant d'écrire, la clé se relit par (`user_id`, `booking_id`), tous biens et jours : même bien et même jour → `deja` ; ailleurs → 409, rien d'inséré. Un `23505` (deux clics simultanés) relit la ligne retenue. Tests : clé vue ailleurs (bien, jour) → 409 ; course → `deja`. |
| 2 | `deja` rend la ligne en base (personne, prénom relu, type), rejoue l'upsert de la consigne, et dit `notification: null` ; l'écran affiche « Ce ménage était déjà ajouté, confié à … Vérifiez qu'elle a bien été prévenue. » (clé `menages.hote_deja`, fr/en/es). Test. |
| 3 | `peutEcrire(contexte, 'menages', { ref })`. Non testable seul aujourd'hui : le périmètre d'un membre est le même pour tous les domaines, et `ouvrirGesteHote` le vérifie avant. |
| 4 | Deux cas testés (panne ; lot de 500) ; mutation vérifiée : retirer la condition fait rougir. |
| 5 | Les deux lectures en `Promise.all`. |
| 6 | Reporté dans la remise au chef de file : guetter ce journal au premier cycle de cron après le merge. |
| 7 | Titre corrigé ; les témoins sont nommés en commentaire. |

# Reviews du lot « Haiku 5.5 » (branche `haiku-5-5`)

Lot qui TOUCHE l'envoi au voyageur (amélioration et traduction des messages
programmés, traduction du message d'arrivée avec code) : il a droit à une
review de plus, limitée au diff des correctifs, et c'est la dernière
(CLAUDE.md, « UNE REVIEW PAR COMMIT »). Deux reviews ont eu lieu. Les rapports
sont recopiés ici mot pour mot.

Base du lot : `main` `6893136a19f7b5731082c3c6524242f3b1cda67f`.

## Review 1 — reçue le 17 décembre 2026

- Lancée sur : `/home/claude/hotesmart-haiku`, branche `haiku-5-5`, plage
  `6893136a19f7b5731082c3c6524242f3b1cda67f..783670e8649bf3ebdadbdaeee97fd73be3256b93`.
- Contrôle d'arbre : l'arbre, la branche et le SHA déclarés en tête du rapport
  sont ceux du brief.
- Contrôle des fichiers cités : `lib/messages/langue-voyageur.js`,
  `lib/cron-messages.js`, `lib/cron-classify.js`, `lib/charges/lecture.js`,
  `docs/kb/modele-ia.md`, `lib/ia/journal.js`, `tests/messages-langue-voyageur.test.js`
  sont tous dans `git diff --name-only` de la plage. Les appelants « hors
  diff » du constat 2 (`api/connaissance-suggestions.js`,
  `api/guestflow-rediger.js`) sont cités par la review comme CONTEXTE ; le
  correctif les fait entrer dans le lot.
- Classe : **0 constat de sécurité**.

### Correctifs (commit `dd471c05ea2cc930f2cae63818698e2ba443811b`)

| constat | classe | correctif | garde |
|---|---|---|---|
| 1. `sortieValable` acceptait un texte arrêté par `refusal` | défaut, envoi au voyageur | toute fin autre que `end_turn` / `stop_sequence` renvoie au français (motif `refus`) | `tests/messages-langue-voyageur.test.js`, « sortieValable refuse un texte arrêté par un refus » — rougit contre `783670e8` |
| 2. `Math.max` sur le plafond : 1 000 tokens de réflexion pour les suggestions sous Haiku 5.5 | défaut latent | `requeteClassification(prompt, modele, sortie)` ; les appelants passent 3 000 et 8 000 | `tests/guestflow-messages-en-attente.test.js`, « la longueur de réponse demandée reçoit la marge » — rougit contre `783670e8` ; doubles des 3 endpoints honorant `sortie` |
| 3. Configuration du Labo ≠ production (délais 20 s, plafonds) | risque | points de recette, `docs/kb/modele-ia.md` §6 | recette |
| 4. La KB disait « rien ne change pour les voyageurs » | risque de procédure | §5 réécrite : le lot touche l'envoi au voyageur ; remise annoncée comme telle | — |

### Rapport de la review 1, mot pour mot

> ## Review du lot Haiku 5.5 (lecture seule)
>
> **Ce que j'ai lu :** le worktree `/home/claude/hotesmart-haiku`, branche `haiku-5-5`, tête `783670e8649bf3ebdadbdaeee97fd73be3256b93`. La plage est `6893136a19f7b5731082c3c6524242f3b1cda67f..783670e8649bf3ebdadbdaeee97fd73be3256b93` (33 fichiers). Je ne suis pas sorti de cet arbre et je n'ai rien modifié (`git status` vide). Les fichiers hors diff ont seulement servi au contexte et ne sont pas cités par leur chemin.
>
> **Mesures :**
> - Suite complète lancée sur cet arbre : **11 493 tests, 11 493 verts, 0 rouge**.
> - `node -c` passe sur les 13 fichiers source modifiés.
>
> **Constat de sécurité : AUCUN.**
> - Les gardes n'ont pas bougé : session et `compteDemande` dans `api/grok.js`, `requirePermission` dans `api/extract-kb.js`.
> - Aucun secret n'apparaît.
> - Le journal n'écrit toujours aucun contenu.
> - Aucun filtrage par compte n'est touché.
>
> ### Constats
>
> **1. `lib/messages/langue-voyageur.js:127` — défaut (probabilité faible), sur un envoi au voyageur.**
> - **Le problème :** `sortieValable` ne refuse que `stop_reason: 'max_tokens'`. Or Haiku 5.5 peut s'arrêter en `refusal` après un texte partiel. Ce morceau passe toutes les gardes si la source n'a ni chiffre, ni lien, ni valeur fixe.
> - **Reproduit sur l'arbre :** source « Bonjour Ana, merci pour votre réservation, nous avons hâte de vous accueillir ! », réponse `{stop_reason:'refusal', content:[thinking, text 'Hola Ana, gracias por tu']}`. Résultat : `{ ok: true, texte: 'Hola Ana, gracias por tu' }`. Ce texte coupé part au voyageur par `lib/cron-messages.js:1245` (message programmé) et par `langue-voyageur.js:156` (`traduireAvantEnvoi`).
> - **Les autres chemins sont protégés :** les JSON coupés ne se lisent pas (traductions du fil et des avis, rédaction de l'évaluation, classifications, GuestFlow). `api/grok.js` peut rendre un texte partiel, mais seulement à l'écran de l'hôte.
> - **Correctif :** juste après le test « vide », refuser tout `stop_reason` présent autre que `end_turn` ou `stop_sequence`. Le motif vaut `coupee` pour `max_tokens`, `refus` sinon. Ajouter un test `rep('Hola Ana, gracias por tu', 'refusal')` dans `tests/messages-langue-voyageur.test.js`. Les doubles de test sans `stop_reason` restent valides.
>
> **2. `lib/cron-classify.js:84-85` — défaut latent, déclenché par la bascule décrite dans `docs/kb/modele-ia.md` §5.**
> - **Le problème :** `requeteClassification` fixe `max_tokens` à 4000 pour tout modèle qui raisonne. Deux appelants (hors diff) relèvent ce plafond par `Math.max(req.max_tokens, N)` :
>   - les suggestions de base de connaissance, N = 3000 ;
>   - les réponses prêtes, N = 8000.
> - **Ce que ça donne par modèle**, mesuré sur l'arbre pour les suggestions :
>
>   | Modèle | `max_tokens` | Effort |
>   |---|---|---|
>   | Haiku 5.5 | 4000 | par défaut |
>   | Sonnet 5.5 | 4000 | `low` |
>   | Haiku 4.5 | 3000 | aucun (pas de réflexion) |
>
> - **Scénario :** Thierry supprime `GUESTFLOW_MODEL`. Haiku 5.5, à l'effort par défaut, n'a plus que 1000 tokens de réflexion pour analyser 12 mois de conversations et rendre un JSON prévu pour 3000 tokens. Ce JSON est aussi environ 30 % plus long avec le nouveau tokenizer. La réponse est coupée, `jsonDe` rend `null`, et l'écran affiche une erreur 502 « rien proposé de lisible ».
> - **Aujourd'hui en prod (Sonnet) :** rien ne change.
> - **Correctif dans le lot :** `requeteClassification(prompt, modele, sortie = 1000)` avec `max_tokens: maxTokens(modele, sortie)`. Les deux appelants passent `3000` et `8000` au lieu du `Math.max`. Pour GuestFlow, le résultat reste 4000.
>
> **3. `lib/charges/lecture.js:30` et `:35`, `lib/cron-classify.js:84` — risque : la configuration mesurée au Labo n'est pas celle de la prod.**
> - **Le problème :** l'effort par défaut est justifié par le Labo IA. Mais le Labo passait par OpenRouter, avec 6000 tokens pour les conversations et 4000 pour les factures, sans délai de 20 s (fonction à 120 s) et sans paramètre de raisonnement. La prod donne 4000 à GuestFlow, et 3900 plus un délai de 20 s aux factures.
> - **Scénario :** une facture d'énergie de plusieurs pages (la consigne demande de chercher dans toutes les pages) dépasse 20 s avec réflexion et vision. Elle tombe en `panne`, qui ne compte jamais comme échec. La charge reste donc `a_lire` et est relue à chaque passage du cron, sans jamais devenir `illisible`.
> - **À vérifier avant le merge**, dans `ia_appels`, sur les lignes Labo Haiku 5.5 :
>   - `duree_ms` maximale sur les factures : au-delà d'environ 15 s, il y a un problème ;
>   - `output_tokens` maximal sur les conversations : au-delà de 4000, la réponse aurait été coupée en prod.
> - **Si c'est le cas :** relever `DELAI_IA_MS` ou la marge pour ces deux appels.
>
> **4. `docs/kb/modele-ia.md:80` — risque de procédure (le doc dit faux).**
> - **Le problème :** le doc affirme « Tant qu'elle est posée, rien ne change pour les voyageurs ». C'est faux. Dès le merge, et quel que soit `GUESTFLOW_MODEL`, passent sur Haiku 5.5 à l'effort `low` :
>   - les messages programmés, amélioration et traduction (`lib/cron-messages.js:1227`) ;
>   - la traduction du message d'arrivée avec code (`lib/messages/langue-voyageur.js:151`).
> - **Le repli GuestFlow change aussi :** quand Sonnet est refusé (400 ou 404), le repli va désormais sur Haiku 5.5.
> - **Pourquoi ça compte :**
>   - Aucun de ces envois n'a été mesuré au Labo, et l'effort `low` est, selon l'argument même du lot, « un autre modèle ».
>   - Les gardes (chiffres, liens, code mot pour mot) empêchent un code ou un numéro faux. Elles ne protègent ni le sens ni le ton.
> - **Correctif :** corriger §5, et annoncer le lot au chef de file comme touchant l'envoi au voyageur. Cela implique la règle 5 (Thierry présent au merge) et l'exception d'une review de plus.
>
> ### Délai de 8 s (priorité 2)
> Je n'ai pas de cas concret démontrable par le code. Le chemin de repli reste sûr : en cas de délai dépassé, c'est le texte français substitué qui part, jamais un texte coupé. Ce qui peut changer, c'est la proportion de messages qui partent en français : plus de tokens pour le même texte, plus une réflexion même à l'effort `low`. À mesurer après déploiement dans `ia_appels` : `duree_ms` au 95e centile et part des `erreur` de type « timed out » pour `message_auto` et `message_auto_traduction`.
>
> ### Coût du journal (priorité 3) : rien à signaler
> - `lib/ia/journal.js` est exact.
> - Le seuil est strict (`> 100000`) et compte entrée plus cache lu plus cache écrit. Au-delà, toute la requête passe à la grille longue.
> - La lecture du cache de Sonnet 5.5 est bien à 0,10.
> - L'arrondi à 1e-6 correspond à la colonne `numeric(12,6)` : l'erreur reste sous 0,5 µ$ par appel.
> - Le test borne 100 000 / 100 001 rougit contre l'ancien code.
>
> ### Tests (priorité 4)
> - **Format des doubles :** aucun n'est resté en `{ text }` sans `type`. J'ai cherché dans tous les faux clients de `tests/`, y compris les helpers (`json()` de guestflow).
> - **Tests neufs « LE TEST QUI COMPTE » :** tous rougiraient contre l'ancien code (lecture par position, modèle, `output_config`, coût `null`).
> - **Test « retour arrière » sur Haiku 4.5 :** il passe aussi contre l'ancien code, mais c'est voulu, c'est une non-régression.
> - **Affaiblissement :** aucun qui compte. Le test GuestFlow par défaut passe d'une égalité stricte (1000) à `>= 4000`, ce qui est acceptable.
> - **Manquent :** un test `refusal` (constat 1) et un test des appelants à `Math.max` sous Haiku 5.5 (constat 2).
>
> ### Vérifié, rien à signaler
> - Aucune lecture `content[0]` restante dans `api/` et `lib/`.
> - Aucun `temperature`, `top_p`, `top_k` ni préremplissage assistant côté serveur.
> - Pas de collision de noms : le `texteDe` local de `lib/charges/lecture.js` n'est pas importé, et `cron-messages.js` utilise les alias `MODELE_IA`, `maxTokensIA`, `effortBasIA`.
> - Paramètres via `GUESTFLOW_MODEL` inchangés : Sonnet 5.5 reste à 4000 / effort `low`, Haiku 4.5 à 1000 sans effort.

## Review 2 (diff des correctifs, la dernière) — reçue le 17 décembre 2026

- Lancée sur : `/home/claude/hotesmart-haiku`, branche `haiku-5-5`, plage
  `783670e8649bf3ebdadbdaeee97fd73be3256b93..dd471c05ea2cc930f2cae63818698e2ba443811b`.
- Contrôle d'arbre et de fichiers : les dix fichiers cités sont exactement
  ceux de `git diff --name-only` de la plage.
- Classe : **0 constat de sécurité, aucun défaut**, un constat mineur de
  documentation, corrigé sans nouvelle review (§6 de `docs/kb/modele-ia.md` :
  délai de 45 s des suggestions de base de connaissance).

### Rapport de la review 2, mot pour mot

> **Review du diff des correctifs, lot Haiku 5.5 : aucun défaut bloquant et aucun constat de sécurité. Je n'ai trouvé qu'un point mineur de documentation.**
>
> Lu : arbre `/home/claude/hotesmart-haiku`, branche `haiku-5-5`, HEAD = `dd471c05ea2cc930f2cae63818698e2ba443811b`. Plage : `783670e8649bf3ebdadbdaeee97fd73be3256b93..dd471c05ea2cc930f2cae63818698e2ba443811b`. L'arbre était propre au début et à la fin. Je n'ai rien modifié.
>
> Fichiers de la plage (`git diff --name-only`) : `api/connaissance-suggestions.js`, `api/guestflow-rediger.js`, `docs/kb/modele-ia.md`, `lib/cron-classify.js`, `lib/messages/langue-voyageur.js`, `tests/connaissance-suggestions.test.js`, `tests/guestflow-messages-en-attente.test.js`, `tests/guestflow-rediger-api.test.js`, `tests/messages-langue-voyageur.test.js`, `tests/reponse-prete-api.test.js`. Je ne cite aucun autre fichier.
>
> ## Mesures
> - **Les 5 fichiers de test modifiés :** 126 tests, tous verts.
> - **Suite complète (`npm test`) :** 11495 tests, 11495 verts, 0 rouge.
> - **Les nouveaux tests contre l'ancien code :** j'ai sorti le code d'avant les correctifs par `git archive 783670e` dans un dossier temporaire et j'y ai posé les nouveaux tests. Les deux nouveaux tests « LE TEST QUI COMPTE » rougissent, tous les autres restent verts. Ces deux tests attrapent donc bien les défauts corrigés.
>
> ## Vérifications
>
> **(a) Défauts introduits par les correctifs : aucun.**
> - **Appelants de `requeteClassification`.** Il y en a cinq dans tout l'arbre, et aucun n'est oublié :
>   - `api/connaissance-suggestions.js:149` passe 3000 ;
>   - `api/guestflow-rediger.js:279` passe 8000 ;
>   - `api/guestflow-rediger.js:164` (rédaction d'une réponse) garde la valeur par défaut, 1000 ;
>   - `lib/cron-classify.js:109` et `:120` (appel normal et repli) gardent aussi 1000.
>
>   Aucun `Math.max` ne reste.
> - **Paramètres, modèle par modèle :**
>
>   | Modèle | Longueur 1000 (défaut) | Suggestions (3000) | Réponses prêtes (8000) | Effort |
>   |---|---|---|---|---|
>   | Haiku 5.5 | 4000, inchangé | 6000 (avant : 4000) | 11000 (avant : 8000) | aucun, inchangé |
>   | Sonnet 5.5 | 4000, inchangé | 6000 (avant : 4000) | 11000 (avant : 8000) | `low`, inchangé |
>   | Haiku 4.5 (via `GUESTFLOW_MODEL`) | 1000, inchangé | 3000, inchangé | 8000, inchangé | aucun |
>
>   Pour Haiku 4.5, rien ne bouge par rapport à avant.
> - **Limite du SDK.** Le SDK installé (version 0.86.1) n'a de plafond « sans streaming » que pour Opus 4 et 4.1. Ses autres contrôles ne se déclenchent qu'au-delà d'environ 21 333 tokens. Le plafond de 11000 passe donc.
> - **`sortieValable`** (`lib/messages/langue-voyageur.js:132-134`) :
>   - Les deux appels qui l'utilisent n'envoient ni `stop_sequences` ni outils. Une réponse normale de l'API porte donc `end_turn`, et c'est accepté.
>   - `max_tokens` est toujours refusé (motif `coupee`). `refusal`, `pause_turn` et `model_context_window_exceeded` sont refusés (motif `refus`), comme toute valeur inconnue : le français part.
>   - Une réponse sans `stop_reason` n'arrive pas avec l'API réelle en mode non streaming. Ce cas ne sert qu'aux doubles de test.
>   - J'ai vérifié que la couche qui journalise les appels (`envelopper` / `avecContexteIA`) rend la réponse telle quelle, sans perdre `stop_reason`.
>   - Le motif `refus` n'est utilisé que dans les messages d'erreur du journal. Aucun code ne fait de choix selon sa valeur.
>
> **(b) Tests modifiés : aucun affaibli.**
> - Les doubles des trois fichiers de test des endpoints rendent maintenant `max_tokens: sortie`.
> - Si un appelant oubliait de passer sa longueur, le double rendrait 1000. Les tests existants le verraient : `>= 3000` dans le test des suggestions (ligne 174) et `>= 4000` dans celui des réponses prêtes (ligne 205).
> - Ces doubles n'ajoutent pas la marge de raisonnement, mais elle est testée sur le vrai module, pour les trois modèles et les trois longueurs.
> - L'effort par modèle reste couvert par les tests existants. La branche du code qui le pose ne dépend pas de la longueur passée.
>
> **(c) Sécurité : rien.** Ces correctifs ne touchent ni aux droits, ni aux données d'un autre compte, ni aux secrets. Le correctif 1 durcit une garde de l'envoi au voyageur.
>
> ## Constat
>
> 1. **`docs/kb/modele-ia.md:101` (section 6), classe : mineur (documentation).**
>    - **Scénario :** le correctif 2 fait passer le plafond des suggestions de base de connaissance de 4000 à 6000 tokens. Or cet appel est coupé à 45 s (`OPTIONS_IA`, sans nouvelle tentative). Sur un bien qui a douze mois de conversations, Haiku 5.5 réfléchit d'abord, puis écrit jusqu'à 3000 tokens de réponse. L'échec possible change donc de nature : avant, la réponse était coupée par la limite de tokens ; maintenant, l'appel peut dépasser le délai, et l'hôte reçoit le même 502.
>    - **Ce n'est pas une régression :** avant le correctif, ce même cas échouait de toute façon. Mais la section 6 liste les délais à mesurer en recette (factures 20 s, messages programmés 8 s) et ne mentionne pas celui-ci.
>    - **Correctif :** ajouter une ligne en section 6 : « suggestions de base de connaissance : 45 s, jusqu'à 6000 tokens — regarder `duree_ms` de cet appel dans `ia_appels` ». Ce point se corrige sans nouvelle review.
>
> **Aucun constat de sécurité.**

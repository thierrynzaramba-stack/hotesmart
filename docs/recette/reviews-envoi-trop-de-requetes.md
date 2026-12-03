# Reviews — envoi au voyageur : un refus « trop de requêtes » (429) repart 5 minutes plus tard

Branche `fix-envoi-trop-de-requetes`, worktree `/home/claude/hotesmart-reessai`.
Lot qui touche l'ENVOI AU VOYAGEUR : trois reviews au plus, la troisième limitée
au diff des correctifs (CLAUDE.md, exception du 27 octobre 2026).

## Review 1 — 1er décembre 2026

Plage relue : `ea29e744d92a6f4fee74e43e95e427ade541d174..37a066f685513fde2b65b7cbdf14bb038dc1871a`
(arbre et SHA confirmés par le relecteur ; tous les fichiers cités sont dans le diff).

**Verdict : rien de bloquant, rien de sécurité.** Aucun chemin réaliste où un
429 cache un message réellement parti : selon la documentation des limites
Channex, le 429 vient du limiteur (`Retry-After`, code
`http_too_many_requests`), donc avant tout traitement ; un POST n'est jamais
rejoué sur place ; un envoi incertain ou permanent est exclu ; aucun code
d'accès n'entre dans un incident ou un journal nouveau. Tests : 160/160 sur les
fichiers ciblés, suite complète 9679 (9678 verts, 1 sauté calendaire, 0 rouge).

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| 1 | IMPORTANT | `lib/envoi-ota.js` `reessaierApresLimite` | Si les écritures d'incident échouent APRÈS le premier refus, le compte reste à 1 et le rejeu continue sans prévenir personne (`reportIncident` ignore l'erreur de son insert). Un 429 durable (quota journalier) laisserait le code jamais envoyé, sans tâche ni alerte, jusqu'à 24 h. | Corrigé : borne de DURÉE en plus du compte — au-delà d'une heure depuis le premier refus, `plafond`. |
| 2 | MINEUR | `lib/limite-debit.js` `estLimiteDeDebit` | Le code texte seul (`http_too_many_requests`) suffisait, quel que soit le statut, y compris un 2xx (envoi peut-être réussi) ; écart avec `classerEnvoiOta`. | Corrigé : statut 429 exigé ; `call_error`, `missing_params`, `network_error` exclus. |
| 3 | MINEUR | `lib/cron-classify.js` chemin immédiat | Le premier 429 n'était ni compté ni consigné : budget réel 7, et la mesure `Retry-After` manquait pour ce chemin, contrairement au KB. | Corrigé : le brouillon reçoit son identifiant, et le refus est consigné sous sa clé. |
| 4 | MINEUR | `lib/guestflow/brouillons-dus.js` | `maintenant + 5 min` : au passage suivant, un départ une seconde plus tôt laissait le brouillon non dû, d'où des essais à 10 min. | Corrigé : 5 minutes moins une marge d'une minute (même règle au chemin immédiat). |
| 5 | MINEUR | `lib/cron-classify.js` chemin immédiat | Insert validé mais réponse perdue : brouillon armé ET « NON DÉLIVRÉE » — deux réponses possibles. | Corrigé : sur erreur, on relit le brouillon par son identifiant avant de poser la « NON DÉLIVRÉE ». |
| 6 | MINEUR | `lib/envoi-ota.js` `lireLignes` | Lecture plafonnée à 7 lignes, budget à 6 : couplage implicite. | Corrigé : la limite suit le plus grand des deux budgets. |
| 7 | MINEUR | `cron-classify` + `encoreLegitime` | Réglage `reponse_ia` hors contrat avec `mode: 'auto'` : le brouillon né d'un 429 est rendu à l'hôte « Envoi différé annulé », motif trompeur ; rien n'est perdu (l'hôte est notifié). | Laissé : cas de configuration invalide, déjà rendu à l'hôte ; noté ici. |
| 8 | MINEUR (tests) | bancs `brouillons-dus` et `boucle` | Le chargement par défaut du compteur jamais traversé ; pas de test « 429 puis succès au passage suivant » ; pas de test d'`encoreLegitime` avec un réglage immédiat ; continuité d'état non vérifiée pour le code. | Corrigé pour les trois premiers ; la continuité du code reste prouvée par ses gardes (constat « points vérifiés » de la review). |

Points vérifiés sans constat : sortie anticipée du code (repart bien au passage
suivant : ni journal, ni empreinte, `access_codes` reste `pending`) ; déplacement
de l'insert `conversations` (aucun lecteur ne s'en servait comme garde) ;
concurrence (préexistante, non aggravée) ; clés du compteur sans chevauchement ;
brouillon remis en attente (claim, `suspendu_le`, sourdine, orphelines, « Ne pas
envoyer ») ; lot fermé côté `cron-classify` ; `message_ota_echec` absent du
bandeau de l'hôte.

## Review 2 — 1er décembre 2026 (la dernière : diff des correctifs seulement)

Plage relue : `37a066f685513fde2b65b7cbdf14bb038dc1871a..566e16a6129754ab00edf7ba2baac18d306271e6`
(arbre et SHA confirmés ; 10 fichiers, tous dans le diff). Tests ciblés 163/163 ;
contre-épreuves faites par le relecteur sur une copie jetable.

**Verdict : rien de bloquant, rien de sécurité.** Six constats MINEURS, corrigés
sans nouvelle review (règle « une review par commit », exception de l'envoi au
voyageur épuisée).

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| 1 | MINEUR | `lib/cron-classify.js` | Insert du brouillon entré mais réponse perdue, PUIS relecture en panne : brouillon armé ET « NON DÉLIVRÉE » (deux pannes de suite). | Corrigé : la « NON DÉLIVRÉE » de ce cas porte le MÊME identifiant ; un conflit de clé veut dire « le brouillon existe », et on s'arrête sans alerte. |
| 2 | MINEUR (tests) | `tests/guestflow-boucle.test.js` | Le test du constat 5 ne prouvait pas la relecture ; la branche « insert vraiment refusé » n'était pas couverte. | Corrigé : tests « insert refusé, relecture vide → NON DÉLIVRÉE et compteur vide » et « deux pannes → une seule tâche, pas d'alerte ». |
| 3 | MINEUR | `lib/limite-debit.js` | Le 429 à corps HTML (`reponse_non_json`, statut 429) est rejoué à raison, mais aucun test ne le protège et le commentaire invitait à l'exclure. | Corrigé : commentaire reformulé (codes d'un appel sans statut lu), test de bout en bout par `sendGuestMessage` avec un corps HTML. |
| 4 | MINEUR | `lib/envoi-ota.js` | La borne d'une heure comptait depuis le plus ancien refus de 24 h : deux épisodes d'une même réponse (heures calmes) arrêtaient dès le 2ᵉ essai. | Corrigé : la durée se mesure depuis le début du DERNIER groupe de refus rapprochés (écart ≤ 15 min). |
| 5 | MINEUR (tests) | `tests/envoi-trop-de-requetes.test.js` | Tests de durée à une seule ligne ; le faux `order()` ignore le sens du tri. | Corrigé : tests à plusieurs lignes, ordre indifférent (le code trie lui-même). |
| 6 | MINEUR | `lib/envoi-ota.js` | L'arrêt à une heure disait `plafond` ; commentaire au mauvais numéro de constat. | Corrigé : motif `duree`, numéro corrigé. |

**Ce que les correctifs font de plus que le constat, et pourquoi** (constat 4) : le
COMPTE porte lui aussi sur l'épisode en cours — sinon le second épisode s'arrêtait au
plafond de 6 sur la somme des deux. Et si la ligne la plus récente a plus de 15 minutes,
le refus de ce passage n'a pas été écrit : motif `refus_non_consigne`, on rend la main
(avant, un compte bloqué laissait le rejeu tourner jusqu'à la borne d'une heure).

**Contre-épreuve** (`git archive 566e16a6` hors de l'arbre, tests neufs copiés dedans) :
5 rouges — durée, compte bloqué, épisode antérieur, ordre indifférent, double panne.
Deux tests neufs passent contre l'ancien code, et c'est attendu : ils GARDENT un
comportement déjà juste (429 à corps HTML ; insert vraiment refusé). Le second est
prouvé par mutation : erreur d'insert ignorée → rouge.
Suite complète : 9695 / 9695. Fichiers touchés à J+60 et J+200 : 0 rouge.

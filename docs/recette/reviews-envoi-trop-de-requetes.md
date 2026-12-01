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

# Reviews — fiches ménage, lot 3b (les blocs périodiques)

Branche `menages-fiches-lot3b`, worktree `/home/claude/hotesmart-fiches-lot3b`.

## Review 1 — plage `d7405a56f625f0ffd935c59205e23699d96a48ba..d1426b83b46eafcfe90a89f7be82a7e9bb3e4145`

Rapport recopié tel quel.

> **Arbre lu : /home/claude/hotesmart-fiches-lot3b, branche menages-fiches-lot3b, plage d7405a56f625f0ffd935c59205e23699d96a48ba..d1426b83b46eafcfe90a89f7be82a7e9bb3e4145** (HEAD = d1426b83b46eafcfe90a89f7be82a7e9bb3e4145, arbre propre). Je n'ai rien modifié. Tous les fichiers cités ci-dessous figurent dans `git diff --name-only` de cette plage. J'ai confirmé C2, C3, C4 et C7 en lançant le module sur la base en mémoire (`tests/outils/base-memoire.js`), avec un script temporaire placé hors de l'arbre puis supprimé.
>
> ---
>
> **C1 — SÉCURITÉ (portée faible) : supprimer un bloc retire un « À part » sans le droit `prestataires: write`**
> - **Où :** `api/menages.js:1029-1046`, qui appelle `oublierBloc` (`lib/cleaning/periodiques.js:381`).
> - **Le défaut :** l'action `fiche_bloc_supprimer` ne demande que `menages: write` (`gardeFiche`). Or `oublierBloc` désactive le réglage puis passe par `liberer` et `annulerSiVide` : le ménage « Périodique » confié est annulé et la prestataire reçoit un SMS de retrait.
> - **Scénario :** un membre `menages: write` sans `prestataires: write`, sur un bloc ajouté réglé « À part » par le titulaire. S'il décoche, `ecrireReglage` répond 403 `droit`. S'il supprime un ménage, `supprimer_hote` exige `prestataires: write`. Mais s'il supprime le bloc, le ménage confié est annulé et la prestataire prévenue.
> - **Conséquence :** la règle écrite en `periodiques.js:334-338` (« le poser, le changer ou **le retirer** demande le droit ») est contournée. Le contournement reste dans le même compte, sans fuite de données.
> - **Correctif :** dans `fiche_bloc_supprimer`, refuser en 403 si le bloc porte un réglage « À part » actif et que `!peutEcrire(contexte, 'prestataires', { ref })`.
>
> **C2 — NON-SÉCURITÉ (important) : un bloc supprimé reste périodique à vie, invisible, impossible à arrêter**
> - **Où :** `api/menages.js:1041-1045`, `periodiques.js:597` (`planifierBien`), `pages/menages.html:1791`.
> - **Le défaut :** l'échec de `oublierBloc` est seulement journalisé. `planifierBien` ne regarde jamais `menage_fiche_blocs.supprime_le` (le tirage du contrôle, lui, le fait).
> - **Scénario :** une panne pendant `oublierBloc`. Le réglage reste actif sur un bloc supprimé.
> - **Ce qui se passe ensuite :**
>   - Le cron continue de créer des ménages « À part » et de notifier. Mesuré : ménage créé au 2027-01-01, assignation envoyée.
>   - La liste de l'hôte masque les blocs supprimés, et le volet du bloc a disparu.
>   - `ecrireReglage({ actif: false })` répond `bloc_introuvable` (mesuré), via `fiche.blocActif`.
> - **Conséquence :** des ménages fantômes et des SMS sans fin, que seule une intervention en base arrête.
> - **Correctif :** `planifierBien` écarte (ou désactive) les réglages dont le bloc ajouté est supprimé, et `ecrireReglage` accepte `actif: false` sur un bloc supprimé.
>
> **C3 — NON-SÉCURITÉ (important) : si `liberer` échoue, le réessai ne fait rien, et le placement ne rattrape jamais**
> - **Où :** `periodiques.js:366-372` (le réglage est écrit, puis `liberer`), `:345` (`memeReglage` court-circuite), `:568` (`planifier` ne lit que `actif = true`), `:704-707` (« À part » gardé sans regarder la personne).
> - **Scénario mesuré :** ménage « À part » confié à Anna. L'hôte change la personne pour Léna, `liberer` tombe en panne, l'hôte reçoit un 503. Au réessai : `change: false`, rien n'est fait. Au cron du lendemain : le ménage reste à Anna. Même chose en décochant : le ménage d'Anna et sa ligne « prévu » restent à jamais.
> - **Variantes de la même racine, sans aucune panne :**
>   - L'hôte marque un ménage fait sans réponse, puis décoche le réglage. `liberer` garde la ligne « pour le placement », mais le placement ignore les réglages inactifs. La marque « prévu » reste donc pour toujours (planning de l'hôte, « + Vitres » chez la prestataire).
>   - Un cron qui a lu les réglages juste avant que l'hôte décoche crée un ménage « À part » qu'aucune passe ne retirera.
> - **Correctif :** `planifier` libère aussi les lignes « prévu » des réglages inactifs. Et `ecrireReglage` relance `liberer` quand des lignes « prévu » incohérentes subsistent (ou libère avant d'écrire le réglage).
>
> **C4 — NON-SÉCURITÉ : un ménage « Périodique » avancé par l'hôte est défait au passage suivant**
> - **Où :** `periodiques.js:706` (`garder = j >= plancher`).
> - **Ce que dit la spec :** §5.7 écrit « l'hôte peut le déplacer […], le placement ne le défait pas ».
> - **Scénario mesuré :** ménage créé pour le 2027-01-04 (l'échéance), l'hôte l'avance au 2027-01-02. Au passage suivant : le ménage du 02 est annulé, un nouveau est créé pour le 04, et la prestataire reçoit un retrait puis une assignation.
> - **Conséquence :** le choix de l'hôte est annulé en silence, et la prestataire reçoit deux SMS.
> - **Correctif :** pour un ménage « Périodique » existant, le garder quel que soit son jour, sauf changement de mode.
>
> **C5 — NON-SÉCURITÉ : double SMS de retrait quand deux passes se croisent**
> - **Où :** `periodiques.js:709-718`, `415-423` et `434-446`.
> - **Le défaut :** la suppression de la ligne et l'annulation du ménage ne vérifient pas qu'une ligne a bien changé. `annulerSiVide` notifie donc à chaque fois.
> - **Scénario :** le cron de 8 h et un enregistrement de l'hôte (ou deux crons qui se chevauchent, le marqueur n'étant posé qu'à la fin) libèrent le même ménage. Les deux passes envoient le retrait.
> - **Correctif :** ajouter `.select('id')` sur le delete et sur l'update d'annulation, et ne notifier que si une ligne a changé.
>
> **C6 — NON-SÉCURITÉ : les SMS de retrait des tâches périodiques n'ont pas de nom de logement**
> - **Où :** `periodiques.js:444`, `propertyName` n'est pas passé.
> - **Mesuré :** « Le ménage du 2 janvier ne vous est plus confié. »
> - **Conséquence :** ambigu pour une prestataire qui a plusieurs logements, comme Anna (La bulle et Cœur de vie 23). Les autres chemins passent le nom.
>
> **C7 — NON-SÉCURITÉ : réponses périodiques perdues sur un « Fait » hors ligne refusé en 409**
> - **Où :** `api/menages-public.js:608-623` (le 409 du contrôle passe avant `rendreAuFait`, ligne 634), `apps/menages/public.html:3852` et `:3908`.
> - **Scénario :** l'app ne connaît pas le contrôle du jour (planning de la veille, hors ligne). Seule l'étape « Blocs périodiques » s'ouvre, puis `markDone` part en file. Au retour du réseau : 409 `controle`, l'action est retirée de la file avec ses réponses.
> - **Ce qui se passe ensuite :** l'étape à refaire repart toutes cases décochées. Revalidée ainsi, elle écrit « pas fait » avec auteur, réponse qui ne peut plus être remplacée.
> - **Correctif :** appeler `rendreAuFait` avant le refus du contrôle. Les réponses sont indépendantes et l'écriture est idempotente.
>
> **C8 — NON-SÉCURITÉ (faible) : le marqueur du cron**
> - **Où :** `periodiques.js:834-848`.
> - **Premier défaut :** une panne sur un seul logement empêche de poser le marqueur. Le placement complet de tous les comptes repart alors toutes les 5 minutes jusqu'à minuit.
> - **Second défaut :** aucune heure limite le soir. Si le passage ne réussit que tard (panne générale dans la journée), créations et retraits sont notifiés vers 23 h 55, contre la règle « aucune notification la nuit au passage quotidien ».
> - **Correctif :** ne rejouer que les logements en panne, et borner la fenêtre des notifications.
>
> ---
>
> **Points vérifiés, sans défaut trouvé :**
> - Le cloisonnement par `user_id` et par logement sur toutes les requêtes neuves, `prestataireDuBien` compris.
> - `rendreAuFait` : idempotent face à la file, au double clic et aux mises à jour conditionnelles ; un « pas fait » sans auteur se remplace bien par une réponse.
> - La garde serveur de « À part » dans `ecrireReglage` et `ecrirePeriodique` (403).
> - L'index unique partiel ; l'annulation d'un doublon se fait avant toute notification.
> - `pourLeTirage` et `aTirer`, y compris la panne rendue comme panne et non comme vide.
> - Les pages de lecture, les clés i18n écrites en toutes lettres, les textes de l'hôte échappés.
> - La migration : rejouable, toutes les lignes sous 60 caractères.
>
> Constats de sécurité : 1

### Suite donnée

Un constat de sécurité (C1) : il est corrigé, puis une seconde review relit
les correctifs seulement (règle « une review par commit »). Les sept autres
sont corrigés sans nouvelle review.

## Review 2 — correctifs seuls, plage `d1426b83b46eafcfe90a89f7be82a7e9bb3e4145..cb0508b9984e0fbcc53a2917054a5d298ef70d71`

Rapport recopié tel quel.

> **Arbre lu : /home/claude/hotesmart-fiches-lot3b, branche menages-fiches-lot3b. Plage relue : d1426b83b46eafcfe90a89f7be82a7e9bb3e4145..cb0508b9984e0fbcc53a2917054a5d298ef70d71.** HEAD = cb0508b9984e0fbcc53a2917054a5d298ef70d71, arbre propre avant et après la relecture. Je n'ai rien modifié dans l'arbre. Chaque fichier cité ci-dessous figure dans `git diff --name-only` de cette plage.
>
> `tests/fiches-menage-periodiques.test.js` passe : 50 tests, 0 rouge. J'ai mesuré R1, R2 et R3 avec la base en mémoire de cette suite, par des scripts placés hors de l'arbre puis supprimés. Pour R2, j'ai fait une contre-épreuve sur le code d'avant les correctifs, extrait par `git archive d1426b83` hors de l'arbre.
>
> ---
>
> ## 1. Chaque correctif ferme-t-il son constat ?
>
> - **C1 — fermé.**
>   - La garde lit le réglage avec la même chaîne que `supprimerBloc`. Les deux n'acceptent que la forme exacte `bloc-<uuid minuscule>` : aucun contournement par la casse ou par le type.
>   - Une panne rend 503. Une table absente ne laisse rien à protéger.
>   - Le refus 403 vient avant le marquage du bloc.
>   - Aucun autre chemin n'éteint un « À part » sans le droit :
>     - `ecrireReglage({actif:false})` sur un bloc supprimé refuse toujours `droit` (`aPart(avant)`) ;
>     - l'extinction automatique de C2 ne se déclenche que sur un bloc dont la suppression a passé la garde.
>   - Seule fenêtre restante : le titulaire pose « À part » entre la lecture de la garde et la suppression. Le membre ne peut pas la provoquer seul ; ce n'est pas un contournement.
> - **C2 — fermé.** `planifierBien` éteint et libère le réglage d'un bloc ajouté supprimé (`lib/cleaning/periodiques.js:710-751`). Décocher un bloc supprimé est accepté.
> - **C3 — partiellement fermé.**
>   - Fermé : panne pendant la lecture ou la suppression des lignes, ménage fait sans réponse puis décoché, cron qui a lu le réglage juste avant qu'on le décoche.
>   - Pas fermé : une panne entre la suppression de la ligne et l'annulation du ménage (R1).
>   - Le nouvel ordre ouvre une course (R2), et le balayage en ouvre une autre (R3).
> - **C4 — fermé** pour le déplacement par l'hôte. Contrepartie : un ménage « À part » n'est plus jamais comparé au réglage, la personne comprise, ce qui rend R2 définitif.
> - **C5 — fermé.** Il ne reste qu'un retrait et une seule ligne au journal, mesuré avec deux libérations simultanées. La seule faiblesse est une panne entre la suppression et l'annulation, rattachée à R1.
> - **C6 — fermé.** Le nom vient du placement, ou d'une lecture filtrée par compte. Le nom absent est sans conséquence.
> - **C7 — fermé.**
>   - `rendreAuFait` passe après toutes les gardes (jeton, droit, date future, ménage de la porteuse ou logement confié) et avant le 409. La réponse revalidée « toutes cases décochées » ne remplace plus les vraies réponses.
>   - Si le ménage n'est finalement jamais marqué fait (la prestataire abandonne après le 409), le bloc reste noté fait ou pas fait par elle, et sa date avance au jour du ménage. Ce sont ses propres réponses, sur son ménage, dans son compte : la conséquence est limitée, ce n'est pas un défaut.
> - **C8 — fermé.**
>   - Mesuré : un logement qui n'a que des lignes orphelines tombe, il est noté au marqueur, il est rejoué seul et en sort.
>   - Mesuré : rien à 21 h 30.
>   - Le marqueur porte des clés `compte|logement` lues par ce seul module.
>
> ## 2. Défauts créés, ou laissés, par les correctifs
>
> **R1 — NON-SÉCURITÉ (C3 incomplètement fermé) : une panne entre la suppression de la ligne « prévu » et l'annulation laisse un ménage « Périodique » vide, confié, que plus rien ne retire.**
> - **Où :** `lib/cleaning/periodiques.js:447-456` (`liberer` : la suppression, puis `annulerSiVide`) et `:462-472` (lecture `reste`, puis update du ménage). Même schéma en `:811-820`.
> - **Scénario mesuré :** ménage « À part » confié à Anna. L'hôte passe la personne à Léna, et l'update du ménage tombe en panne.
>   - L'hôte reçoit un 503 et le réglage est inchangé.
>   - Au réessai, `liberer` ne relit que les lignes `statut = 'prevu'`. Celle d'Anna est déjà supprimée, donc rien n'est annulé (`annules: []`), puis le réglage est écrit.
>   - Le placement crée le ménage de Léna.
>   - **Résultat : deux ménages acceptés le même jour, Anna et Léna. Anna n'a jamais reçu de retrait.**
>   - En décochant : le réglage est inactif, mais le ménage d'Anna reste accepté.
> - **Ce qui ne rattrape rien :**
>   - le balayage de C3, qui ne lit que des lignes « prévu » ;
>   - le `continue` de C5 : une passe qui supprime 0 ligne ne tente plus l'annulation, même si la passe qui a supprimé est morte avant d'annuler.
> - **Conséquence :** une prestataire se déplace pour une tâche retirée. La phrase de la spec (`docs/specs/spec-fiches-menage.md`, « une panne laisse tout comme avant, et le réessai refait tout ») est fausse dans ce cas.
> - **Piste :** annuler avant de supprimer la dernière ligne, ou marquer la ligne « retirée » jusqu'à ce que l'annulation soit faite, ou balayer aussi les ménages « Périodique » à venir qui n'ont plus aucune ligne.
>
> **R2 — NON-SÉCURITÉ (créé par l'ordre « libérer puis écrire », rendu définitif par C4) : un placement qui passe pendant la libération recrée le ménage pour l'ANCIENNE personne, et aucune passe ne le corrige.**
> - **Où :** `lib/cleaning/periodiques.js:374-383` (la libération, avec ses SMS de retrait attendus, avant l'update du réglage) et `:803-809` (`garder = true`, sans comparer la personne).
> - **Scénario mesuré :** l'hôte change la personne, Anna vers Léna. Pendant le SMS de retrait d'Anna, un placement (le cron, ou l'« Enregistrer » d'un autre bloc du même logement) lit l'ancien réglage. La ligne vient d'être supprimée, donc il crée un nouveau ménage pour Anna. Puis le réglage passe à Léna, et le placement suivant garde le ménage d'Anna (C4).
>   - Après les correctifs : réglage = Léna, ménage actif = Anna. Envois : « assignation Anna », puis « retrait Anna », le même jour.
>   - **Contre-épreuve sur d1426b83, même enchaînement : ménage actif = Léna.** Le défaut est donc créé par le nouvel ordre.
> - **Seconde face du même ordre :** une panne de l'update APRÈS une libération réussie. Anna est prévenue du retrait, mais le réglage reste « Anna ». Le placement suivant (le cron du lendemain si l'hôte ne réessaie pas) lui réassigne la tâche : retrait, puis assignation.
> - **Décocher :** se rattrape par le balayage, mais la prestataire reçoit trois SMS (retrait, assignation, retrait).
> - **Conséquence :** la mauvaise personne garde le ménage, Léna n'est jamais prévenue, et Anna reçoit des messages contradictoires. Probabilité faible : la fenêtre dure la libération, envoi des SMS compris.
> - **Piste :** marquer la ligne « prévu » avec l'heure du réglage en vigueur (`maj_le`) quand elle est posée. `planifierBien` libérerait une ligne posée sous un réglage antérieur, ce qui laisse C4 intact puisque déplacer un ménage ne change pas `maj_le`. L'autre voie : revenir à « écrire puis libérer » et traiter la panne autrement.
>
> **R3 — NON-SÉCURITÉ (créé par le balayage de C3) : le ménage tout juste confié d'un réglage ACTIF peut être annulé comme « orphelin ».**
> - **Où :** `lib/cleaning/periodiques.js:616-662`. Les réglages actifs (`r`) puis les lignes « prévu » (`rP`) sont deux lectures successives. `liberer` est appelé sans relire l'état du réglage.
> - **Scénario mesuré :** entre les deux lectures d'une passe (le cron, ou le placement d'un « Enregistrer »), une autre passe coche un bloc, puis crée et confie son ménage. La première passe voit une ligne dont le réglage est absent de son instantané : elle la libère, annule le ménage et envoie le retrait.
>   - Bilan mesuré : `annules: 1`, réglage toujours actif, envois « assignation Anna » puis « retrait Anna ».
>   - Le cron pose ensuite son marqueur (`enPanne` vide) : rien n'est replacé avant le lendemain 8 h, sauf nouvel « Enregistrer ».
> - **Conséquence :** un SMS d'assignation suivi d'un retrait, et une tâche décalée d'au moins un jour. La fenêtre est courte (deux lectures consécutives) : probabilité faible.
> - **Piste :** lire les lignes « prévu » AVANT les réglages (une ligne déjà là dont le réglage est inactif à la lecture suivante est vraiment orpheline), ou relire `actif` juste avant chaque libération.
>
> **Points vérifiés, sans défaut :**
> - Cloisonnement du balayage sans compte : chaque libération prend le `user_id` et le `property_id` de la ligne. Toutes les requêtes en aval (suivi, ménages, faits, `avancer`, annulation, nom du logement, profil notifié) filtrent par ce compte, et un réglage n'a qu'un logement.
> - La garde C1 traite une panne comme une panne.
> - Le marqueur C8 (`seulement`) couvre les logements sans réglage actif qui n'ont que des orphelins.
> - C4 face à un changement de personne fait sur le ménage lui-même : c'est voulu.
> - C7 : aucune écriture avant les gardes du jeton.
>
> Constats de sécurité : 0

### Suite donnée

Deux reviews, la seconde sans constat de sécurité : le lot peut partir
(règle « une review par commit »). R1, R2 et R3 sont corrigés SANS nouvelle
review :

- **R2** : chaque ligne « prévu » porte l'heure du réglage sous lequel elle a
  été posée (`blocs_periodiques_suivi.reglage_le`). Le placement libère une
  ligne posée sous un réglage antérieur — un ménage déplacé par l'hôte, lui,
  ne change pas cette heure (C4 tient). L'ordre redevient « écrire puis
  libérer » : une panne de la libération est rattrapée par le placement
  suivant, qui voit la ligne d'un réglage antérieur.
- **R1** : pour un ménage « Périodique », l'annulation se fait AVANT la
  suppression de sa dernière ligne ; et le placement annule tout ménage
  « Périodique » à venir resté sans aucune ligne « prévu » (créé depuis plus
  de 5 minutes, pour ne pas croiser une création en cours).
- **R3** : le balayage lit les lignes « prévu » AVANT les réglages, et relit
  l'état du réglage juste avant chaque libération.

Six tests neufs (`tests/fiches-menage-periodiques.test.js`, « R1 » à « R3 »),
tous rouges contre `cb0508b9984e0fbcc53a2917054a5d298ef70d71` (copie
`git archive` hors de l'arbre), chacun pour sa propre raison. Le test C3 suit
le nouvel ordre : une libération en panne laisse le réglage neuf écrit, et le
placement suivant retire le ménage de l'ancienne personne avant de créer
celui de la nouvelle.

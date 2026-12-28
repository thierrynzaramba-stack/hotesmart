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

# Pages V5 — lot 3 : l'Analyse historique entre dans la Base de connaissance

Chantier « passage des pages en V5 » (lot 1 : `docs/specs/spec-pages-v5.md`,
lot 2a : `docs/specs/spec-pages-v5-prestataires.md`). Page remplacée :
`apps/agent-ai/analyze.html`. Page d'accueil : la Base de connaissance V5
(`pages/connaissance.html`, `shared/connaissance-vue.js`,
`api/ecran/connaissance.js` ; spec `docs/specs/spec-base-connaissance-v5.md`).

## 1. Décisions de Thierry (14 décembre 2026)

| Question | Décision |
|---|---|
| Que devient la page ? | **Déplacée dans la Base de connaissance**, en lisant le cœur |
| Où lancer l'analyse ? | **Un bouton par logement**, « Suggérer depuis mes conversations », au-dessus des réponses prêtes du logement affiché ; les suggestions s'ouvrent dessous |
| Quelles conversations ? | **Les 12 derniers mois** (messages des voyageurs et réponses de l'hôte), bornés pour tenir le coût d'un appel |
| Une réponse ajoutée sert-elle à l'IA ? | **Oui, tout de suite** (`lisible_par_ia = true`), comme l'ancienne page |
| Un sujet déjà présent ? | **Aussi des modifications** : l'IA propose de nouveaux sujets ET des améliorations de réponses existantes, que l'hôte accepte ou non |
| Une suggestion qui garde un code, une info du logement ou un prénom ? | **Décochée et signalée** : l'IA a pour consigne de les remplacer par les balises ; si une suggestion en garde un, elle arrive décochée avec un avertissement, et l'hôte la corrige ou la coche quand même |
| Plafond | **3 analyses par logement par 24 h** |
| Le plafond se dépasse par des analyses lancées en même temps (relecture 1) | **Noté en dette** : quelques centimes par analyse en trop ; un plafond strict demande une migration |
| Les demandes d'avant réservation, dont le voyageur n'a pas de nom connu (relecture 1) | **Écartées** : l'analyse ne lit que les conversations d'une réservation dont les noms sont retirés |

## 2. Pourquoi l'ancienne page ne pouvait pas rester

- Elle lisait la **liste des biens chez Beds24 en direct** (`/api/beds24`) :
  pour un hôte Channex, la liste restait vide et la page ne marchait pas.
- Elle lisait l'**ancienne table `conversations`** (les 50 derniers échanges de
  l'ancien agent IA), pas les vrais messages du cœur (`messages`, tous canaux).
- Elle appelait l'IA et **écrivait `knowledge` depuis le navigateur** (insertion
  RLS directe, sans les bornes ni la date de vérification de la Base V5).
- Elle insérait le texte de l'IA **sans échappement** dans la page.

## 3. Ce qui est construit

### 3.1 Le serveur : `api/connaissance-suggestions.js` (POST, aucune écriture)

Une fonction neuve (82 sur 100), séparée de l'endpoint d'écran : un appel IA
dure plusieurs secondes et ne doit pas peser sur la lecture de l'écran.

1. **Garde** : `contexteDEcran` (en-tête privé posé avant tout refus, 405
   compris), **titulaire seul** comme toute la Base (403 avant toute lecture).
   Le logement est désigné par sa référence et résolu **dans les biens du
   compte, archivés exclus** — un logement d'un autre compte rend 403.
2. **Plafond** : 3 appels de la fonction `kb_suggestions` pour ce logement dans
   `ia_appels` sur 24 h glissantes → 429 avec une phrase. Lecture du journal
   impossible → on n'appelle pas (on ne sait pas si le plafond est atteint).
   **Limite, en dette 201** (décision de Thierry) : la ligne du journal s'écrit
   après la réponse du modèle, donc des analyses lancées en même temps passent
   toutes la garde.
3. **Lectures, en parallèle et bornées** :
   - `messages` du compte et du logement, `kind = 'message'`, expéditeur
     `guest`, `host` ou `ai` (pas `auto` : ce sont les messages programmés,
     déjà dans les modèles ; pas `system`), sur 12 mois **comptés sur la date
     de l'échange (`sent_at`)** — un historique importé a pour `created_at` le
     jour de l'import —, **les plus récents d'abord, paginés par curseur**,
     arrêtés à 600 messages ou 60 000 caractères ;
   - **seulement les conversations d'une réservation dont le voyageur est
     connu** : une demande d'avant réservation (`booking_id` vide) ou un séjour
     sans nom dans `bookings_snapshot` n'a aucun nom à retirer, elle n'est ni
     envoyée ni comptée (décision de Thierry) ;
   - les réponses prêtes (`knowledge`, `type = 'faq'`) du logement, avec leur
     `id`, pour les modifications ;
   - les infos du logement (`type = 'fixed'`), l'adresse de la fiche et les
     noms des voyageurs des séjours lus (`bookings_snapshot`). **Avant
     l'envoi**, les noms deviennent `[voyageur]`, et chaque valeur d'une info
     du logement (4 caractères ou plus, telle qu'enregistrée) devient **sa
     balise** (`{wifi_mdp}`, `{adresse}`…) ou `[info du logement]` si elle n'en
     a pas. L'adresse est aussi cherchée par sa première partie (numéro et
     rue). Ensuite, ils servent au contrôle du point 5.
4. **L'appel IA** passe par le client partagé (`lib/cron-shared`) sous
   `avecContexteIA({ fonction: 'kb_suggestions', … })` : il s'écrit dans
   `ia_appels`, et une panne de facturation y est signalée. La consigne donne
   la liste des balises (`{prenom}`, `{wifi_mdp}`, `{code_acces}`…) et demande
   de les employer à la place de toute donnée propre à un séjour. La réponse
   est un JSON : sujets fréquents, suggestions `nouvelle` ou `modification`
   (avec l'`id` de la réponse visée), fréquence. **L'appel s'arrête à 45 s,
   sans nouvelle tentative** : la fonction est coupée à 60 s, et un appel coupé
   avant son journal ne serait pas compté par le plafond.
5. **Le contrôle, côté serveur, après l'IA** : une suggestion dont le message
   contient une valeur d'une info du logement (4 caractères ou plus), une suite
   de 4 chiffres ou plus, ou un prénom de voyageur du logement, porte
   `alertes: ['info_logement' | 'code' | 'prenom']` — une balise n'est pas
   prise pour un code, et une suggestion qui recopie `[info du logement]` est
   signalée. Une modification dont l'`id` n'est pas une réponse prête du
   logement est **écartée**.
6. **Réponse** : `{ lus: { messages, conversations }, sujets, suggestions }`,
   `Server-Timing` avec le nombre de requêtes. **Rien n'est écrit.**

### 3.2 L'écran : la Base de connaissance

- Au-dessus des réponses prêtes du logement affiché : **« Suggérer depuis mes
  conversations »**. Pendant l'appel, le bouton dit qu'il travaille. L'hôte
  peut continuer à travailler : si l'analyse répond pendant qu'il saisit une
  réponse ou une info, **sa saisie n'est pas effacée** ; le résultat apparaît
  quand il revient à la liste.
- Le résultat s'ouvre dessous :
  - une ligne : « N messages lus dans M conversations, sur 12 mois » ;
  - **les sujets les plus fréquents** (étiquette × nombre), comme l'ancienne
    page ;
  - **les suggestions**, une case chacune, **cochée par défaut** — sauf une
    suggestion signalée, qui arrive **décochée** avec son avertissement en
    clair ; une modification montre la réponse actuelle et la proposition ;
    chaque suggestion se **corrige** avant l'ajout (sujet et message) ;
  - **« Ajouter les suggestions cochées »**.
- L'ajout passe par **le writer existant de la Base** (`POST
  /api/ecran/connaissance`, `action: 'enregistrer'`, `type: 'faq'`), une
  suggestion à la fois : bornes de taille, sujet en double (409) et date de
  vérification restent les siens. Une **création** part `lisible_par_ia:
  true` ; une **modification** part avec l'`id` et **sans** ce réglage, que
  le writer garde. **Une modification périmée est refusée** — la réponse a été
  réécrite, renommée, passée « Hors IA » ou supprimée depuis l'analyse :
  « Non ajoutée : la réponse a changé depuis l'analyse, relancez-la ». Chaque suggestion dit son sort (ajoutée, refusée et
  pourquoi) ; la liste des réponses prêtes se relit à la fin.
- Refus nommés : plafond (429), base trop grande (409), aucun message sur
  12 mois, IA indisponible ou réponse illisible (502), lecture impossible
  (503, 500). Ils sont déclarés « gérés » au client : pas de barre rouge
  générique en double.

### 3.3 L'ancienne page

`/apps/agent-ai/analyze` **redirige** vers `/connaissance`
(`vercel.json`). Le fichier reste sous le nom (l'en-tête dit qu'il est
remplacé), comme les autres pages fermées.

## 4. Inventaire (la forme ne supprime jamais le fond)

| Ancienne page | Devient |
|---|---|
| Choix du bien (Beds24 seul) | le logement **affiché par la Base** (tous canaux) |
| « Analyser les conversations » | « Suggérer depuis mes conversations » |
| Barre de progression | état du bouton pendant l'appel |
| Trois chiffres (conversations analysées, sujets, suggestions) | une ligne « N messages lus dans M conversations, sur 12 mois » ; le nombre de sujets et de suggestions se voit dans leurs listes |
| Sujets les plus fréquents (× nombre) | **conservés** |
| Suggestions FAQ cochables, fréquence | **conservées**, plus la correction avant ajout, les modifications et le signalement |
| « Importer les sélectionnées », message de résultat | « Ajouter les suggestions cochées », sort de chacune |
| Lien « ← Base de connaissance » | sans objet : on y est |
| Bandeau « l'analyse se base sur les conversations de l'Agent AI » | **retiré, avec raison** : elle lit désormais tous les messages du cœur |

## 5. Hors du lot

- `api/extract-kb.js` (appelé par l'onboarding) lit encore Beds24 en direct :
  même défaut, autre parcours, à traiter avec l'onboarding.
- La table `conversations` n'est plus lue par cet écran ; elle reste pour ses
  autres lecteurs.

## 6. Case performance (8 points)

1. **Un endpoint d'écran** : le GET de la Base est inchangé ; l'analyse est un
   geste (POST) sur son propre endpoint.
2. **Donnée non urgente** : les suggestions ne sont pas un affichage
   permanent : elles sont calculées **à la demande de l'hôte**, plafonnées, et
   jamais stockées.
3. **Cache** : aucun, ni pour la réponse ni pour les suggestions.
4. **`private, no-store`** avant le premier refus, par `contexteDEcran`.
5. **Statiques** : comme la Base.
6. **Lectures bornées** : `messages` par curseur, arrêtées à 600 messages ou
   60 000 caractères ; `knowledge` par curseur ; prénoms bornés.
7. **Budget** : le chargement de la Base ne change pas (un appel) ; un test le
   garde. `Server-Timing` sur l'analyse.
8. **Mesure** : la page remplacée en production (AVANT) et l'analyse sur
   staging (APRÈS : durée, requêtes, octets).

## 7. Mobile

La Base a sa version téléphone : le bouton et le résultat s'empilent sous le
choix du logement, cibles à 44 px, champs de correction sur toute la largeur.

## 8. Traductions

Tous les textes neufs en `kb.suggest.*` (25 clés, dont `kb.suggest.changed`
ajoutée après la relecture), fr / en / es ; `node scripts/i18n-check.js` vert.

## 9. Tests

- `tests/connaissance-suggestions.test.js` (17) : l'endpoint avec des doubles
  de Supabase, de la garde et du modèle — titulaire seul et refus avant toute
  lecture, rien d'écrit, ce qui part au modèle (ni nom, ni info du logement en
  clair, ni réponse « Hors IA », ni autre logement, ni message programmé, ni
  historique importé hors des 12 mois, ni demande sans réservation, ni séjour
  sans nom), le délai de l'appel, le plafond, les refus ; le module pur
  (masquage des infos, exclusions, alertes) ; le câblage (redirection, page,
  client et ses refus gérés).
- `tests/connaissance-suggestions-dom.test.js` (15) : la vue montée dans un
  vrai DOM et cliquée — le geste, l'ajout par le writer, la modification sans
  `lisible_par_ia`, une saisie que la réponse de l'analyse n'efface pas (réponse
  et refus), une modification périmée refusée (réécrite, renommée, Hors IA,
  supprimée), l'échappement.
- **Contre-épreuve** (`git archive` de `0b7a7dd9`, hors de l'arbre, avec les
  tests après correctifs) : **10 rouges**, chacun sur un constat — modification
  qui envoie encore `lisible_par_ia`, saisie effacée, modification périmée
  partie, appel sans délai, demandes et séjours sans nom envoyés (deux tests),
  prompt avec les valeurs en clair et l'historique importé, module sans
  masquage, alerte `[info du logement]` absente, refus non déclarés au client.
- **Suite complète, après correctifs** (`d61b0824`) : **10 966 / 10 966** à la
  date réelle ; à J+60, 10 965 — le seul rouge est §22.11, connu (dette 124).

## 10. Relecture 1 (14 décembre 2026, rapport reproduit tel quel)

Archivé aussi dans `/home/claude/revues/pages-v5-lot3-relecture-1.md`.

(rapport de l'agent de review, reproduit tel quel — 14 décembre 2026)

**Arbre lu :** `/home/claude/hotesmart-pages-v5-l3`, branche `pages-v5-analyse`, HEAD `0b7a7dd980f0a31353afece937532362477a30fc`. Plage `1f58824e…..0b7a7dd9`, 3 commits. Fichiers examinés (tous dans la plage) :
- `api/connaissance-suggestions.js`, `lib/connaissance-suggestions.js`
- `shared/connaissance-vue.js`, `pages/connaissance.html`, `shared/api-client.js`, `shared/ui.css`, `shared/i18n/{fr,en,es}.json`
- `vercel.json`, `apps/agent-ai/analyze.html`
- `tests/connaissance-suggestions.test.js`, `tests/connaissance-suggestions-dom.test.js`, `tests/pages-non-delegables.test.js`
- `docs/specs/spec-pages-v5-analyse.md`, `docs/specs/spec-base-connaissance-v5.md`

J'ai aussi lu, dans le même arbre et sans en faire le lieu d'un constat : `lib/guestflow/reponse-prete.js`, `lib/ia/journal.js`, `api/ecran/connaissance.js`, `lib/require-permission.js`, `lib/record-message.js`, `lib/channels/channex.js`, `shared/error-handler.js` et la migration `ia_appels`.

**AUCUN CONSTAT DE SÉCURITÉ.** Les points vérifiés, tous bons :
- Le titulaire seul passe, et le refus vient avant toute lecture. Un membre est refusé en 403.
- Le logement est cherché dans les biens du compte, archivés exclus.
- Toutes les lectures sont filtrées par compte et par logement : messages, knowledge, bookings_snapshot, ia_appels.
- `esc` échappe aussi les guillemets. Le texte du modèle est donc échappé partout : value, textarea, sujets, alertes, « Actuellement ».
- L'`id` d'une modification vient de la base, par le numéro montré au modèle. Le writer refait la garde (compte + logement + type faq).

---

**1. Défaut : le plafond de 3 analyses se contourne par des appels simultanés.** `api/connaissance-suggestions.js:90-104` et `:134`.
- La garde LIT `ia_appels`, mais la ligne n'y est écrite qu'**après** la réponse du modèle (l'enveloppe de `lib/ia/journal.js`). Tout appel lancé pendant les 10 à 30 s d'un autre passe la garde.
- Mesuré par une sonde dans /tmp : 2 analyses déjà au journal, 5 POST simultanés → **5 × 200, 5 appels au modèle, 7 lignes en 24 h**.
- Scénario : deux onglets, ou l'ordinateur et le téléphone, ou un script.
- Second trou, plus rare : la fonction est coupée à 60 s. Le client Anthropic attend jusqu'à 10 min et retente 2 fois. Coupée avant d'écrire son journal, la fonction a peut-être consommé l'appel sans qu'il soit compté.
- Correction :
  - réserver la place **avant** l'appel, de façon atomique : une fonction SQL qui compte et insère dans une table de réservation, ou un verrou ;
  - passer `anthropic.messages.create(requete, { timeout: 45000, maxRetries: 0 })` pour que l'échec soit journalisé avant la coupure.

**2. Défaut : les « 12 derniers mois » et les « plus récents d'abord » se lisent sur `created_at`, la date d'insertion, au lieu de `sent_at`.** `api/connaissance-suggestions.js:174-175`.
- L'import d'historique (`api/channel-import-messages.js`, `lib/cron-channel-messages-backfill.js`) écrit le vrai `sent_at` du fournisseur. Mais `created_at` vaut la date de l'import.
- Conséquence 1 : la fenêtre de 12 mois laisse entrer des messages vieux de plusieurs années.
- Conséquence 2 : les « 600 plus récents » sont les derniers **importés**, pas les derniers échangés. La décision de Thierry (12 mois) n'est pas tenue pour un logement importé dans l'année.
- Le test fige le défaut : il exige `q.gte.created_at` (`tests/connaissance-suggestions.test.js:189`), et son double trie toujours par `created_at` en ignorant `order()`.
- Correction : `.gte('sent_at', depuis).order('sent_at', { ascending: false })`. L'index `messages_user_sent_idx (user_id, sent_at DESC)` existe déjà. Ajouter au jeu d'essai un message où `sent_at` et `created_at` diffèrent.

**3. Défaut : une réponse d'analyse arrivée en retard efface ce que l'hôte tape.** `shared/connaissance-vue.js:389-419`.
- `lancerSuggestions` appelle `peindre()` (lignes 401 et 418) quel que soit le mode de la vue.
- Scénario : l'hôte clique « Suggérer », puis « Ajouter » une réponse et tape pendant l'analyse.
- Mesuré : avant la réponse, sujet = « Parking » et `enEdition = true` ; après, sujet = « », message = « », `enEdition = false`.
- Même effet sur « Le remplir » (mode `fait`). Pendant un Enregistrer en vol, l'éditeur est repeint dégelé, donc un second clic devient possible.
- Correction : ne peindre que si `etat.mode === 'liste' && !enCours`. Sinon, garder l'état : le bloc apparaîtra à la prochaine peinture. Ajouter un test DOM de ce cas.

**4. Défaut : une modification périmée écrase la saisie de l'hôte et remet une réponse « Hors IA » lisible par l'IA.** `shared/connaissance-vue.js:421-461`, en particulier `:441-444`.
- Après l'analyse, le bloc de suggestions survit aux relectures.
- Scénario : l'hôte ouvre « Animaux », réécrit le texte, le passe Hors IA et enregistre. La suggestion reste **cochée**, avec l'ancien texte en « Actuellement ». Il clique « Ajouter les suggestions cochées ».
- Mesuré : envoi de `{id:'r1', value:'Les chiens sont acceptés.', lisible_par_ia:true}`. La base passe de « Petits chiens seulement… », Hors IA, à `{ brut: 'Les chiens sont acceptés.', horsIa: false }`.
- La réponse visée n'est plus celle qui a été montrée au modèle.
- Correction :
  - à l'ajout, ou à chaque relecture, comparer avec la réponse dans `etat.donnees.reponses` ;
  - si elle a disparu, si son texte diffère de `avant`, ou si elle est passée Hors IA : refuser la suggestion avec un motif (« modifiée depuis l'analyse ») ;
  - pour une modification, ne pas envoyer `lisible_par_ia`.

**5. Défaut (confidentialité, pas une faille de sécurité) : les infos du logement et l'adresse partent au modèle par les conversations.** `lib/connaissance-suggestions.js:59-85` et `api/connaissance-suggestions.js:125`/`:148`.
- `conversationsPourLeModele` ne retire que les noms.
- Or les messages `ai` sont écrits par l'agent **à partir de ces mêmes infos du logement**, et l'hôte les écrit aussi à la main.
- Mesuré : « mot de passe Bulle2026!, au 12 rue des Thermes » part tel quel.
- Le serveur a pourtant `base.faits` et `bien.address` en main **avant** l'appel, et ne s'en sert qu'après, pour les alertes.
- Le test « le modèle ne reçoit ni… une info du logement » (`tests/connaissance-suggestions.test.js:177`) ne passe que parce qu'aucun message du jeu d'essai ne contient la valeur.
- La spec Base §8 affirme « ne lui montre ni les infos du logement ».
- Ce n'est pas une faille : ces infos vont déjà au même fournisseur IA par GuestFlow.
- Correction : remplacer chaque valeur d'info (4 caractères ou plus) par sa balise `{cle}`, et l'adresse par `{adresse}`, avant l'envoi. Le modèle réemploiera la balise. Ajouter la valeur dans un message du jeu d'essai.

**6. Mineur : les fils sans réservation (`booking_id` nul, les demandes) sont fusionnés en une seule « conversation » et ne sont jamais anonymisés.** `lib/connaissance-suggestions.js:71`.
- Mesuré : « Julien Moreau » et « Claire Petit » partent, dans un même bloc.
- La limite écrite dans la spec ne nomme que « un séjour absent de `bookings_snapshot` ».
- Correction : regrouper par `provider_thread_id` quand il n'y a pas de réservation, et écarter ces fils ou nommer exactement la limite.

**7. Mineur : `refusGeres: [429]` seulement.** `shared/api-client.js:308`.
- La vue affiche elle-même les refus 409 (base trop grande), 502 (IA indisponible), 503 et 500.
- En production, `shared/error-handler.js` ne fait taire que 401/403/404 ou un statut déclaré géré. L'hôte lit donc aussi la barre rouge générique : le double message que ce mécanisme existe pour fermer.
- Correction : `refusGeres: [409, 429, 500, 502, 503]`.

**Tests.**
- `tests/connaissance-*.test.js` et `pages-non-delegables` : 185/185.
- 76 fichiers liés (journal IA, cache privé, masquage, vercel.json, i18n…) : 2204/2204.
- i18n-check vert.
- Suite complète : coupée à 580 s après 10 003 tests, 0 rouge. Elle n'a donc pas été mesurée en entier.
- Le tiroir de Messages n'est pas touché : sans `suggerer`, le bloc n'est pas peint, et les ajouts aux écouteurs ne font rien quand `etat.sug` est nul.
- Les tests ne couvrent pas les constats 1 à 5. Celui de la ligne 189 fige le constat 2, et celui de la ligne 177 passe à vide pour le constat 5.

Lecture seule respectée. Les sondes sont dans `/tmp/review-l3/`, hors de l'arbre. `git status` ne montre que `?? node_modules`, présent avant la review.

## 11. Correctifs de la relecture 1

**Aucun constat de sécurité : pas de seconde relecture** (règle « une review
par commit »). Deux points sont revenus à Thierry, le 14 décembre 2026.

| Constat | Correctif |
|---|---|
| 1. Plafond dépassable | **Décision de Thierry : noté en dette — dette 201.** Dès ce lot : l'appel s'arrête à 45 s, sans nouvelle tentative (`{ timeout: 45000, maxRetries: 0 }`), donc il revient et se journalise avant la coupure de la fonction à 60 s. |
| 2. Fenêtre sur `created_at` | Filtre et tri sur `sent_at` (toujours rempli par `lib/record-message.js`, indexé par `messages_user_sent_idx`). Le test exige `sent_at` et refuse `created_at` ; le jeu d'essai porte un message importé hier, échangé il y a deux ans. |
| 3. Saisie effacée | La réponse de l'analyse ne repeint que la liste au repos (`etat.mode === 'liste'` et rien en cours) ; sinon l'état est gardé et paraît au retour à la liste. |
| 4. Modification périmée | À l'ajout, la réponse visée est comparée à celle relue par la vue (présente, même sujet, même texte, pas « Hors IA ») ; sinon refus avec motif. Une modification n'envoie plus `lisible_par_ia`. |
| 5. Infos du logement envoyées | Chaque valeur d'info (≥ 4 caractères) et l'adresse (entière et sa première partie) sont remplacées par leur balise, ou `[info du logement]`, avant l'envoi ; la consigne interdit de recopier la marque, et une suggestion qui la porte est signalée. Limite nommée : la valeur est cherchée telle qu'enregistrée. |
| 6. Fils sans réservation | **Décision de Thierry : écartés.** Les demandes (`booking_id` vide) ne sont plus lues ; un séjour sans nom connu n'est pas envoyé non plus — c'est ce que la décision promet (« dont les noms sont retirés »). Si tout est écarté : 200 à zéro, aucun appel. |
| 7. `refusGeres` | `[409, 429, 500, 502, 503]`. |

**Trouvé en corrigeant le constat 5** : le détecteur de codes partagé
(`lib/guestflow/reponse-prete.js`) lit la balise de « Le mot de passe est
{wifi_mdp} » comme une valeur. Le masquage pousse le modèle vers les balises :
chaque suggestion bien écrite serait arrivée décochée. Les balises et la marque
sont ôtées avant la détection, dans ce module seulement (le détecteur partagé
n'est pas touché).

## 12. Recette (14 décembre 2026, avec Thierry)

Staging à `a314ca99` (merge de `6084789b`). Gestes autorisés par Thierry :
« Suggérer » sur deux logements au plus, puis ajouter une suggestion et la
supprimer.

**Mesure AVANT — l'ancienne page en production** (`/apps/agent-ai/analyze`,
compte de Thierry, chargement seul) : **11 appels**, le dernier fini à
**3 176 ms**. La liste des logements ne propose que « Choisir un bien… » : elle
vient de Beds24 en direct, et les logements de Thierry sont chez Channex —
**l'analyse n'y est pas lançable**, ce que le §2 annonçait. Octets : non
mesurables (réponses de Supabase sans `Timing-Allow-Origin`, `transferSize` à 0).

**Mesure APRÈS — staging** :

| Geste | Résultat | Durée | Requêtes (`Server-Timing`) | Octets |
|---|---|---|---|---|
| « Suggérer », logement sans message (« Recette — Création V5 ») | « aucun message », **aucun appel à l'IA** | 672 ms | 4 | 389 |
| « Suggérer », « Recette — Loft Pilotable » | 7 messages lus dans 3 conversations ; 3 sujets ; 3 suggestions | 3 629 ms | 5 | 1 142 |
| « Ajouter » (« Parking » seule cochée) | « Ajoutée », « 1 réponse ajoutée » ; la carte paraît, vérifiée le jour même, sans « Hors IA » | 467 ms + relecture 358 ms | — | — |
| Suppression de « Parking » (fenêtre de la page, « Supprimer ») | la Base revient à son état d'avant (la carte « porte » seule) | — | — | — |

Ce que la recette a montré :
- les suggestions emploient les balises (`{code_acces}`, `{arrivee}`,
  `{checkin}`…) et **aucune n'est signalée à tort** : le correctif du
  détecteur (§11) tient sur une vraie réponse du modèle ;
- une modification (« porte ») montre la réponse actuelle et la proposition ;
- **une analyse au lieu de deux** : la première qui a lu des messages a rendu
  des suggestions.

**Écart relevé, décision de Thierry : laisser tel quel, en dette.** Le bloc des
suggestions montre les balises avec leurs accolades (« utilisez le code
d'accès {code_acces} », « Actuellement : {wifi_mdp}{prenom}… »), là où le reste
de la Base les montre en étiquettes (direction du 3 novembre 2026 : jamais
d'accolades sous les yeux de l'hôte). Numéro de dette à donner par le chef de
file.

Déjà connu, hors de ce lot : la description de `Server-Timing` arrive encodée
(`requ%C3%AAtes`), comme sur les autres endpoints.

Le téléphone n'a pas été vu à cette recette.


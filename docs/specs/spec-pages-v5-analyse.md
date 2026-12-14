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
3. **Lectures, en parallèle et bornées** :
   - `messages` du compte et du logement, `kind = 'message'`, expéditeur
     `guest`, `host` ou `ai` (pas `auto` : ce sont les messages programmés,
     déjà dans les modèles ; pas `system`), sur 12 mois, **les plus récents
     d'abord, paginés par curseur**, arrêtés à 600 messages ou 60 000
     caractères ;
   - les réponses prêtes (`knowledge`, `type = 'faq'`) du logement, avec leur
     `id`, pour les modifications ;
   - les infos du logement (`type = 'fixed'`) et les prénoms des voyageurs du
     logement sur la même période (`bookings_snapshot`), **pour le contrôle du
     point 5 seulement** : ils ne sont jamais envoyés à l'IA.
4. **L'appel IA** passe par le client partagé (`lib/cron-shared`) sous
   `avecContexteIA({ fonction: 'kb_suggestions', … })` : il s'écrit dans
   `ia_appels`, et une panne de facturation y est signalée. La consigne donne
   la liste des balises (`{prenom}`, `{wifi_mdp}`, `{code_acces}`…) et demande
   de les employer à la place de toute donnée propre à un séjour. La réponse
   est un JSON : sujets fréquents, suggestions `nouvelle` ou `modification`
   (avec l'`id` de la réponse visée), fréquence.
5. **Le contrôle, côté serveur, après l'IA** : une suggestion dont le message
   contient une valeur d'une info du logement (4 caractères ou plus), une suite
   de 4 chiffres ou plus, ou un prénom de voyageur du logement, porte
   `alertes: ['info_logement' | 'code' | 'prenom']`. Une modification dont
   l'`id` n'est pas une réponse prête du logement est **écartée**.
6. **Réponse** : `{ lus: { messages, conversations }, sujets, suggestions }`,
   `Server-Timing` avec le nombre de requêtes. **Rien n'est écrit.**

### 3.2 L'écran : la Base de connaissance

- Au-dessus des réponses prêtes du logement affiché : **« Suggérer depuis mes
  conversations »**. Pendant l'appel, le bouton dit qu'il travaille.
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
  /api/ecran/connaissance`, `action: 'enregistrer'`, `type: 'faq'`,
  `lisible_par_ia: true`, et l'`id` pour une modification), une suggestion à
  la fois : bornes de taille, sujet en double (409) et date de vérification
  restent les siens. Chaque suggestion dit son sort (ajoutée, refusée et
  pourquoi) ; la liste des réponses prêtes se relit à la fin.
- Refus nommés : plafond (429), aucun message sur 12 mois, IA indisponible ou
  réponse illisible.

### 3.3 L'ancienne page

`/apps/agent-ai/analyze` **redirige** vers `/pages/connaissance`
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

Tous les textes neufs en `kb.suggest.*`, fr / en / es ; `node
scripts/i18n-check.js` vert.

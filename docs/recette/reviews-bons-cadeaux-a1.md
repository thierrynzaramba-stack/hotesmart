# Reviews du code — bons cadeaux, lot A1

Branche `bons-cadeaux-a1`, arbre `/home/claude/hotesmart` (le seul arbre de ce
fil : aucun worktree, aucun autre clone). Deux reviews par sous-agent, en
lecture seule. La relecture de la **spec** (spec §14) n'est pas une review du
code et ne compte pas ici.

| | review 1 — le lot | review 2 — le diff des correctifs |
|---|---|---|
| plage | `f66a123d93a13bd608e3b359eab7756a7cf88d74..21c38867f215789a29833e70ab6545ee83d0bc4a` | `21c38867f215789a29833e70ab6545ee83d0bc4a..64ae22019b1962220776f350faa77588423c4b01` |
| rapport tel que rendu | **perdu** (voir §1.2) | §2.3, intégral |
| constats | 11 | 9, aucun de sécurité |
| correctifs | `2c13f68fad522f421ab08fa742a6f1c37690e3b6` | `276b8801730d92bcf2c44dcb945f00f6c4545f2b` |

**Review 3 — le lot ENTIER** (exception accordée par Thierry le 30 novembre
2026, la dernière) : plage
`f66a123d93a13bd608e3b359eab7756a7cf88d74..cd9239dbed715c8c8fec725b03e36da4a7ce8f70`,
rapport tel que rendu au §3.3, commité AVANT toute correction. Ses constats se
corrigent sans nouvelle review.

⚠ **`64ae2201` n'existe sur aucune branche poussée.** C'est le commit que la
review 2 a lu ; son MESSAGE a été corrigé avant tout push (il annonçait un
correctif « offre lue filtrée par compte » qui n'existait pas — constat 4 de la
review 2), ce qui a donné `2c13f68f`. Le contenu est le même, mesuré à l'arbre :

```
64ae22019b1962220776f350faa77588423c4b01^{tree} = 537cbd148ab49b5992fb004776da9bfe69fcfa99
2c13f68fad522f421ab08fa742a6f1c37690e3b6^{tree} = 537cbd148ab49b5992fb004776da9bfe69fcfa99
```

## 1. Review 1 — le lot

### 1.1 Le brief, tel qu'envoyé

> Tu fais la review de CODE d'un lot du dépôt HôteSmart. Réponds en français.
>
> ARBRE : /home/claude/hotesmart — n'en sors pas. Ne fais AUCUN git checkout/switch/stash/commit/push, n'écris AUCUN fichier dans l'arbre (si tu veux expérimenter, copie dans /tmp).
> BRANCHE : bons-cadeaux-a1
> PLAGE EXACTE : f66a123d93a13bd608e3b359eab7756a7cf88d74..21c38867f215789a29833e70ab6545ee83d0bc4a
> Liste des fichiers : `git -C /home/claude/hotesmart diff --name-only f66a123d93a13bd608e3b359eab7756a7cf88d74 21c38867f215789a29833e70ab6545ee83d0bc4a`. Tout fichier que tu cites doit être dans cette liste (tu peux lire d'autres fichiers du dépôt pour vérifier un comportement, mais tes constats portent sur le diff).
>
> Contexte : lot A1 des bons cadeaux. Spec : docs/specs/spec-bons-cadeaux.md (lis §3, §4.2, §5, §6.1). Règles du dépôt : CLAUDE.md et REVIEW.md. Un visiteur achète un bon sur /offrir/<jeton> (api/bon-public.js), paie sur Stripe Checkout avec la clé restreinte de l'hôte, le webhook existant api/book-webhook.js aiguille l'événement vers lib/bons-cadeaux/webhook.js qui crée le bon via la fonction SQL bon_creer (migrations/2026-11-30-bons-cadeaux.sql), envoie l'e-mail à l'acheteur (repli plateforme) et à l'hôte. Pages publiques : pages/offrir.html, pages/bon.html (jeton dans le fragment), pages/utiliser.html.
>
> Priorités, dans l'ordre :
> 1. ARGENT : bon créé sans paiement, valeur fausse, double bon pour un paiement, remboursement mal appliqué (cumul, rejeux, ordre des événements), argent pris sans bon et sans alarme, webhook du MOTEUR de réservation cassé ou modifié dans son comportement pour ses propres événements (c'est le plus grave : vérifie le chemin des tentatives existantes avant/après).
> 2. ISOLATION ENTRE COMPTES et FUITES : un bon/une offre d'un autre compte lu ou utilisé, code en clair qui fuit (logs, réponses, URL), jeton imprimable, fonctions SQL exposées à anon/authenticated, RLS, champs renvoyés par l'endpoint public.
> 3. SQL : correction de bon_creer et bon_appliquer_remboursement (concurrence, on conflict sur index partiel, calcul de date de fin, cas limites du remboursement), trigger d'immuabilité, trigger de cohérence, transfert_tables_uuid (la nouvelle définition remplace-t-elle fidèlement l'ancienne ?).
> 4. E-MAILS : double envoi possible, envoi perdu sans alarme, XSS dans le HTML (champs saisis par l'acheteur), repli.
> 5. PAGES : XSS (innerHTML), fuite du jeton/code vers un serveur, comportement si l'API échoue.
> 6. Tests : un test qui ne teste pas ce qu'il dit (double qui n'applique pas un filtre, assertion vide), cas dangereux non couvert.
>
> Ignore le style. Ne propose pas de fonctionnalités nouvelles (le PDF, l'écran de l'hôte et le moteur sont des lots suivants).
>
> FORMAT : première ligne « ARBRE LU : <chemin> — SHA : <git -C /home/claude/hotesmart rev-parse HEAD> ». Puis au plus 15 constats numérotés, les plus graves d'abord : gravité (sécurité / bloquant / important / mineur), fichier:ligne, le fait vérifié, le scénario concret qui casse, la correction en une ou deux phrases. Ne liste pas ce qui est juste.

### 1.2 ⚠ Le rapport tel que rendu est PERDU, et je ne le reconstitue pas

Le rapport est arrivé comme message du sous-agent, dans le contexte de la
session. La session a été compactée avant que je le commite. Il n'est plus
nulle part : ni sur disque (transcript local, `/tmp`), ni dans l'historique de
la conversation, qui garde les appels d'outils mais pas les retours des
sous-agents — vérifié le 30 novembre 2026. **Je ne recopie donc pas un texte
qui se donnerait pour lui.**

**Conséquence, et c'est la question que la remise pose : je ne peux dire NI
qu'il y avait un constat de sécurité, NI qu'il n'y en avait pas.** J'ai écrit à
Thierry, le 30 novembre, qu'un constat portait sur le cloisonnement entre
comptes : c'était faux, et je l'ai retiré le même jour — le filtre de compte de
l'offre existait déjà à `21c38867`, avec son test (« une offre d un AUTRE
compte ne cree rien, et l argent pris SONNE »). C'est la review 2 qui l'a relevé (son constat 4).

### 1.3 Ce qui se vérifie : les marques posées dans le code

Chaque correctif porte la marque « review A1, constat N » dans le code ou dans
le nom de son test, au commit `2c13f68f`. C'est une trace de ce que j'ai
CORRIGÉ, pas du texte de la review ; la colonne « constat » est ma lecture de
la marque, pas la formulation ni la gravité du relecteur.

| n° | ce que la marque dit du défaut | où (à `2c13f68f`) | test | sort |
|---|---|---|---|---|
| 1 | relecture du PaymentIntent en échec silencieuse ; remboursement d'un bon pas encore créé perdu | `lib/bons-cadeaux/webhook.js:173`, `:393` | « review 1 » (×2) | corrigé |
| 2 | exception AVANT la création du bon sans alarme (acheteur payé sans bon) | `lib/bons-cadeaux/webhook.js:84` | « review 2 » | corrigé |
| 3 | envoi resté « en cours » rejoué en silence, e-mail perdu | `lib/bons-cadeaux/webhook.js:244` | « review 3 » (×3) | corrigé — mal : la review 2 (constat 1) a montré que la règle des 5 minutes ne lisait pas sa colonne ; recorrigé à `276b8801` |
| 4 | bon déjà annulé annoncé à l'acheteur et à l'hôte | `lib/bons-cadeaux/webhook.js:213` | « review 4 » | corrigé |
| 5 | **tout** remboursement sans tentative du moteur aiguillé vers le module des bons (remboursements du moteur détournés) | `api/book-webhook.js:177`, `tests/bons-cadeaux-aiguillage.test.js:124` | aiguillage « sans tentative et sans marque » | corrigé (la review 2 confirme : aucune régression du moteur) |
| 6 | annonce à l'hôte : manque silencieux | `lib/bons-cadeaux/webhook.js:338` | « review 6 » | corrigé — incomplet : l'annonce restée « en cours » se taisait encore (review 2, constat 8), recorrigé à `276b8801` |
| 7 | clé d'idempotence de l'achat : même clé, paramètres différents → « paiement indisponible » | `api/bon-public.js:190` | — | corrigé — incomplet : l'e-mail était haché en minuscules (review 2, constat 6), recorrigé à `276b8801` |
| 8 | remboursement dans une autre devise (tarification adaptative de Stripe) retiré du solde | `lib/bons-cadeaux/webhook.js:414` | « review 8 » | corrigé — l'alerte disait « gelé » à tort (review 2, constat 3), recorrigé à `276b8801` |
| 9 | **aucune marque** | — | — | **non identifiable** |
| 10 | **aucune marque** | — | — | **non identifiable** |
| 11 | les tests du webhook prouvent le relais, pas le calcul SQL | `tests/bons-cadeaux-sql.test.js:5` | PGlite, 13 tests | corrigé |

Les changements de `21c38867..2c13f68f` sans marque — donc peut-être 9 et 10,
sans que je puisse l'affirmer : `pages/utiliser.html` (un fragment mal formé
faisait lever `decodeURIComponent`), `lib/founder-notify.js` (libellés des
alertes neuves, `bon_relecture_impossible` sans SMS), `docs/kb/alertes.md`.

Fichiers cités ci-dessus, contre `git diff --name-only f66a123d..21c38867`
(35 fichiers) : `lib/bons-cadeaux/webhook.js`, `api/book-webhook.js`,
`api/bon-public.js`, `tests/bons-cadeaux-aiguillage.test.js`,
`pages/utiliser.html`, `lib/founder-notify.js`, `docs/kb/alertes.md` — dans la
plage. `tests/bons-cadeaux-sql.test.js` — **hors plage** : il n'existait pas à
`21c38867`, c'est le correctif du constat 11 qui l'a créé.

### 1.4 Ce que je propose, et ce n'est pas à moi de trancher

Une **troisième review, sur le lot ENTIER à sa tête** (`f66a123d..<tête>`),
dont le rapport est commité tel que rendu. Elle serait la dernière (exception
« envoi » : trois au plus), et ce qu'elle trouve se corrige sans nouvelle
review. C'est la seule façon de répondre à « y avait-il un constat de
sécurité ? » par une trace plutôt que par ma mémoire.

## 2. Review 2 — le diff des correctifs

### 2.1 Le brief, tel qu'envoyé

> Review de code, LECTURE SEULE. Ne modifie aucun fichier, ne fais aucun commit, aucun checkout, aucun push.
>
> ARBRE : /home/claude/hotesmart (n'en sors pas, ne lis aucun autre clone ni worktree).
> BRANCHE : bons-cadeaux-a1.
> PLAGE À RELIRE : 21c38867f215789a29833e70ab6545ee83d0bc4a..64ae22019b1962220776f350faa77588423c4b01 (git diff de cette plage UNIQUEMENT). C'est le diff des correctifs d'une première review ; ce n'est PAS une review du lot entier.
>
> Contexte : module « bons cadeaux » d'HôteSmart (Vercel serverless CommonJS, Supabase, Stripe avec la clé restreinte de chaque hôte, Brevo). Un acheteur paie un bon par Stripe Checkout ; le webhook existant `api/book-webhook.js` aiguille les événements du bon vers `lib/bons-cadeaux/webhook.js` (chargé paresseusement) ; le bon est créé par la fonction SQL `bon_creer` (migrations/2026-11-30-bons-cadeaux.sql), les remboursements Stripe passent par `bon_appliquer_remboursement`. La KB est docs/kb/bons-cadeaux.md.
>
> Les correctifs visés :
> 1. un `charge.refunded` est aiguillé vers le module des bons seulement si la Charge porte `metadata.source = 'hotesmart-bon'` (Stripe copie les metadata du PaymentIntent sur la Charge) ; tout autre remboursement doit suivre EXACTEMENT son chemin d'avant dans le moteur de réservation ;
> 2. remboursement d'un bon pas encore créé : 500 (Stripe rejoue) tant que la charge a moins de 24 h, puis alarme ;
> 3. exception avant la création du bon : alarme `bon_paiement_sans_bon` puis 500 ;
> 4. relecture du PaymentIntent en échec : alarme `bon_relecture_impossible` ;
> 5. envoi d'e-mail resté `en_cours` plus de 5 min : passe `incertain`, alarme, jamais de renvoi ;
> 6. bon déjà annulé : aucune annonce ;
> 7. devise de la charge différente de celle du bon : rien appliqué, alarme ;
> 8. lecture de l'offre filtrée par `user_id` (cloisonnement entre comptes) ;
> 9. nouveau test SQL sur PGlite.
>
> Ce que je te demande, par ordre de priorité :
> - FUITE ENTRE COMPTES, contournement de garde, argent (double crédit, remboursement appliqué au mauvais bon, remboursement du moteur de réservation perdu ou détourné), envoi en double à l'acheteur.
> - Régression introduite par un correctif dans le chemin existant du moteur de réservation (`api/book-webhook.js`).
> - Un test qui passerait aussi contre le code d'avant le correctif (donc qui ne prouve rien).
> Ignore le style et le durcissement optionnel, sauf s'il cache un défaut réel.
>
> Format de la réponse :
> - Première ligne : l'arbre et le SHA que tu as lus (`git -C /home/claude/hotesmart rev-parse HEAD`).
> - Puis la sortie de `git -C /home/claude/hotesmart diff --name-only 21c38867f215789a29833e70ab6545ee83d0bc4a 64ae22019b1962220776f350faa77588423c4b01`.
> - Puis les constats, du plus grave au moins grave, chacun avec : fichier:ligne, le défaut, un scénario concret qui le déclenche, et sa catégorie (sécurité / argent / envoi / régression / test / mineur). Ne cite que des fichiers de la liste ci-dessus. Si tu n'as aucun constat de sécurité ou d'argent, dis-le explicitement.
> Réponds en français, de façon concise.

### 2.2 Fichiers cités, contre `git diff --name-only 21c38867..64ae2201`

| fichier cité | dans la plage |
|---|---|
| `lib/bons-cadeaux/webhook.js` | oui |
| `tests/bons-cadeaux-webhook.test.js` | oui |
| `lib/founder-notify.js` | oui |
| `docs/kb/alertes.md` (« la KB alertes.md ») | oui |
| `api/bon-public.js` | oui |
| `api/book-webhook.js` | oui |
| `tests/bons-cadeaux-aiguillage.test.js` | oui |

Aucun fichier hors plage. Les numéros de ligne du constat 4 visent l'état de
`21c38867`, base de la plage, et le relecteur le dit.

### 2.3 Le rapport, tel que rendu

> Arbre lu : /home/claude/hotesmart, branche bons-cadeaux-a1, HEAD = 64ae22019b1962220776f350faa77588423c4b01. Je n'ai lu que la plage 21c38867..64ae2201.
>
> Fichiers de la plage (`git diff --name-only`) :
> ```
> api/bon-public.js
> api/book-webhook.js
> docs/kb/alertes.md
> docs/kb/bons-cadeaux.md
> docs/kb/moteur-reservation.md
> docs/specs/spec-bons-cadeaux.md
> lib/bons-cadeaux/webhook.js
> lib/founder-notify.js
> package-lock.json
> package.json
> pages/utiliser.html
> tests/bons-cadeaux-aiguillage.test.js
> tests/bons-cadeaux-sql.test.js
> tests/bons-cadeaux-webhook.test.js
> ```
>
> **Verdict : je n'ai trouvé aucun problème de sécurité** (pas de fuite entre comptes, pas de garde contournée). Côté argent : pas de double crédit, pas de remboursement appliqué au mauvais bon, aucun remboursement du moteur perdu ou détourné, aucun envoi en double à l'acheteur. Un seul constat touche l'argent, et il est mineur (n° 3).
>
> **Pas de régression dans le moteur de réservation.** J'ai comparé `api/book-webhook.js` avec son état d'avant le lot (f66a123d). Un `charge.refunded` sans la marque du bon suit exactement le même code qu'avant. Le moteur ne pose aucune `payment_intent_data`, donc ses Charges ne peuvent pas porter la marque du bon. La documentation Stripe confirme le principe du correctif : les metadata du PaymentIntent sont copiées sur la Charge, une seule fois, au moment où elle est créée.
>
> Les 43 tests des trois fichiers de bons passent sur cet arbre, qui est resté propre.
>
> ## Constats, du plus grave au moins grave
>
> **1. lib/bons-cadeaux/webhook.js:248-249 (avec :194) — envoi + test.** La règle des 5 minutes ne marche pas en production.
> - **Le défaut :** `lireBon` (ligne 194) ne lit pas la colonne `buyer_email_at`. Donc `bon.buyer_email_at` vaut toujours `undefined`, l'écart calculé fait environ 56 ans, et la branche « moins de 5 minutes » ne s'exécute jamais.
> - **Scénario :** Stripe livre deux fois `completed` en même temps, ou relance pendant que la première fonction envoie encore. La seconde trouve `en_cours`, passe tout de suite le bon en `incertain` et envoie un SMS « NE PAS RENVOYER » (`bon_email_incertain` n'est pas dans SANS_SMS), alors que la première est encore en train d'envoyer. Ensuite, `marquerAcheteur` (lignes 226-227, écriture sans condition) remet le statut à `envoye`. Le fondateur a été réveillé pour rien. Il n'y a pas de double envoi.
> - **Test qui ne prouve rien :** tests/bons-cadeaux-webhook.test.js:268 (« depuis une minute est laissé à son auteur ») passe seulement parce que le faux client rend la ligne entière, quelles que soient les colonnes demandées (ligne 58). Je l'ai vérifié avec un faux client qui ne rend que les colonnes demandées : statut `incertain`, 1 alarme.
> - **Défaut de conception, une fois la colonne lue :** la ligne 249 répond 200 (`{deja:'en_cours'}`), donc Stripe ne relance plus. Si la première fonction meurt ensuite (maxDuration 60 s), le bon reste `en_cours` pour toujours, sans alarme. C'est exactement le silence que le constat 3 voulait fermer.
> - **Correction :** ajouter `buyer_email_at` au select, et lever une erreur (500) dans la branche « moins de 5 minutes ».
>
> **2. lib/bons-cadeaux/webhook.js:209-210, 219, 277 — envoi (trou qui reste, pas introduit par ce diff).** Entre la création du bon et la réservation de l'e-mail, une exception (dans `lireBon`, `biensDeLOffre`, ou l'écriture qui réserve l'envoi) répond 500 sans alarme, et `buyer_email_status` reste vide. Si la panne dure plus que les relances de Stripe (environ 3 jours), on arrive à : acheteur qui a payé, bon créé, aucun e-mail, aucune alarme. L'alarme du constat 2 ne couvre que ce qui se passe *avant* la création.
>
> **3. lib/bons-cadeaux/webhook.js:416-419 — argent, mineur.** Quand la devise de la Charge diffère de celle du bon, on sonne `bon_rembourse_apres_usage`. Mais le libellé de cette alerte (lib/founder-notify.js:114) et la KB alertes.md disent « reste gelé », alors qu'ici rien n'est appliqué : le bon reste `active`, avec tout son solde, alors que Stripe a remboursé. Le fondateur qui lit « gelé » peut ne rien faire, et le bon reste utilisable. Il faut un type d'alerte dédié, ou geler le bon. Ce cas devrait être rare avec l'API basil, où la Session et la Charge sont dans la devise de l'intégration.
>
> **4. Correctif 8 (« Offre lue filtrée par compte ») — mineur, historique.** Aucune ligne du diff ne le porte. Les filtres `user_id` existaient déjà à 21c38867 : lib/bons-cadeaux/webhook.js:109, api/bon-public.js:249 et :63. Le message du commit annonce donc un changement absent. À revérifier contre le constat d'origine : soit c'était un faux positif, soit le vrai point n'est pas corrigé.
>
> **5. api/book-webhook.js:138-139 — mineur, commentaire faux.** Il dit encore « un remboursement va au bon SEULEMENT si aucune tentative du moteur ne porte son PaymentIntent ». Le code fait désormais l'inverse. Même chose dans lib/bons-cadeaux/webhook.js:10-11 et tests/bons-cadeaux-aiguillage.test.js:8.
>
> **6. api/bon-public.js:191-193 — mineur, envoi.** La clé d'idempotence hache `email.toLowerCase()`, mais Stripe reçoit `customer_email: email` tel que saisi. Si l'acheteur corrige seulement une majuscule de son e-mail dans la même minute, Stripe reçoit la même clé avec un paramètre différent, la refuse, et l'acheteur voit « paiement_indisponible ». C'est le même défaut que le constat 7, pas entièrement fermé.
>
> **7. lib/bons-cadeaux/webhook.js:327-331 — mineur, envoi.** Une exception levée *avant* l'appel d'envoi (rendu de `emailAcheteur`, `base()`) est classée `incertain` avec « ne pas renvoyer sans vérifier ». Or on sait qu'aucun e-mail n'est parti, et aucun repli n'est tenté : l'acheteur ne reçoit rien et l'alarme induit en erreur. Il faudrait `echec`, ou le repli.
>
> **8. lib/bons-cadeaux/webhook.js:340 — mineur, envoi.** Une annonce à l'hôte restée `host_email_status = 'en_cours'` (fonction tuée) repart en `{deja:true}` sans rien dire. C'est le silence que le constat 3 a fermé pour l'acheteur, et il reste pour l'hôte, alors que le constat 6 annonce « tout manque sonne ».
>
> **9. lib/bons-cadeaux/webhook.js:402-407 — mineur, bruit.** Prenons un paiement de bon qui ne donnera jamais de bon (offre introuvable, montant illisible). L'hôte le rembourse, ce qui est justement le geste que l'alarme lui demande. Résultat : 24 h de réponses 500 sur ce `charge.refunded`, puis une seconde alarme `bon_paiement_sans_bon`.
>
> ## Tests : lesquels échouent contre l'ancien code
> Ces tests échoueraient bien contre le code d'avant 21c38867, donc ils prouvent le correctif :
> - aiguillage « sans tentative et sans marque » ;
> - aiguillage « MARQUE bon … sans chercher de tentative » ;
> - review 1 (pas encore créé, et relecture) ;
> - review 2 ;
> - review 3 « exception après réservation » ;
> - review 4, review 6, review 8.
>
> Un seul ne prouve rien : « depuis une minute » (constat 1). Le test SQL sur PGlite vérifie une migration que ce diff ne modifie pas : c'est de la couverture en plus, pas la preuve d'un correctif.
>
> Sources : [Stripe — Metadata, PaymentIntent vers Charge](https://docs.stripe.com/metadata), [Stripe — présentation des devises (presentment details), basil](https://docs.stripe.com/changelog/basil/2025-03-31/add_presentment_details), [Stripe — l'objet Charge](https://docs.stripe.com/api/charges/object).

### 2.4 Sort des 9 constats — commit `276b8801730d92bcf2c44dcb945f00f6c4545f2b`

Aucun constat de sécurité : corrigés **sans nouvelle review** (exception
« envoi », c'était la dernière).

| n° | catégorie | sort | test qui le prouve |
|---|---|---|---|
| 1 | envoi + test | corrigé : `buyer_email_at` lu ; moins de 5 min → erreur (500), Stripe rejoue ; le double Supabase ne rend plus que les colonnes demandées | « review 3 : … depuis une minute … et Stripe REJOUERA » |
| 2 | envoi | corrigé : exception entre création et envoi → `bon_email_non_envoye` (clé `<bon>:rejeu`), puis 500 | « review 2.2 » |
| 3 | argent, mineur | corrigé : alerte dédiée `bon_remboursement_non_applique` (avec SMS), « le bon reste ACTIF » | « review 8 » (adapté) |
| 4 | mineur, historique | pas de code : le message du commit était faux, corrigé avant push (`64ae2201` → `2c13f68f`, même arbre) ; voir §1.2 | — |
| 5 | mineur, commentaire | corrigé aux trois endroits | — |
| 6 | mineur, envoi | corrigé : la clé hache l'e-mail tel qu'envoyé à Stripe | « review 2.6 » (`tests/bons-cadeaux-public.test.js`) |
| 7 | mineur, envoi | corrigé : un rendu impossible est un `echec` qui sonne, plus `incertain` | « review 2.7 » |
| 8 | mineur, envoi | corrigé : `host_email_at` (colonne ajoutée à la migration, pas encore appliquée) ; même règle des 5 minutes | « review 2.8 » (×2) |
| 9 | mineur, bruit | corrigé : offre de la Charge absente de ce compte → ni attente ni seconde alarme | « review 2.9 » |

**Contre-épreuve** (`git archive` de `2c13f68f` hors de l'arbre, tests neufs
copiés dedans) : les 9 tests neufs ou changés rougissent tous contre le code
d'avant. Mutations : retirer `buyer_email_at` du select, ou faire sonner une
livraison concurrente, rougit 2 tests chacune. Suite complète à `276b8801` :
9598 tests, 0 rouge ; J+60 et J+400 verts sur les fichiers des bons.

## 3. Review 3 — le lot entier, à sa tête

### 3.1 Le brief, tel qu'envoyé

> Tu fais la review de CODE d'un lot ENTIER du dépôt HôteSmart. Réponds en français.
>
> ARBRE : /home/claude/hotesmart — n'en sors pas, ne lis aucun autre clone ni worktree. Ne fais AUCUN git checkout/switch/stash/commit/push/reset, n'écris AUCUN fichier dans l'arbre (pour expérimenter, copie dans /tmp).
> BRANCHE : bons-cadeaux-a1
> PLAGE EXACTE : f66a123d93a13bd608e3b359eab7756a7cf88d74..cd9239dbed715c8c8fec725b03e36da4a7ce8f70 (tout le code du lot A1 ; f66a123d est la dernière spec, cd9239db la tête).
> Liste des fichiers : `git -C /home/claude/hotesmart diff --name-only f66a123d93a13bd608e3b359eab7756a7cf88d74 cd9239dbed715c8c8fec725b03e36da4a7ce8f70`. Tout fichier que tu cites dans un constat doit être dans cette liste (tu peux lire d'autres fichiers du dépôt pour vérifier un comportement, mais tes constats portent sur le diff). Relis le CODE lui-même : ne t'appuie pas sur docs/recette/reviews-bons-cadeaux-a1.md (les reviews précédentes).
>
> Contexte : lot A1 des bons cadeaux. Spec : docs/specs/spec-bons-cadeaux.md (§3, §4, §5, §6.1). KB : docs/kb/bons-cadeaux.md. Règles du dépôt : CLAUDE.md et REVIEW.md. Un visiteur achète un bon sur /offrir/<jeton> (api/bon-public.js), paie sur Stripe Checkout avec la clé restreinte de l'hôte ; le webhook existant api/book-webhook.js (webhook de paiement du moteur de réservation, DÉJÀ EN SERVICE) aiguille l'événement vers lib/bons-cadeaux/webhook.js (chargé paresseusement), qui crée le bon via la fonction SQL bon_creer (migrations/2026-11-30-bons-cadeaux.sql), envoie l'e-mail à l'acheteur (canal de l'hôte, repli plateforme) et l'annonce à l'hôte ; les remboursements Stripe passent par bon_appliquer_remboursement. Pages publiques en marque blanche : pages/offrir.html, pages/bon.html (jeton dans le fragment), pages/utiliser.html. Le code du bon n'est pas encore accepté par le moteur (lot B1, plus tard).
>
> Priorités, dans l'ordre :
> 1. ARGENT : bon créé sans paiement, valeur fausse, double bon pour un paiement, remboursement mal appliqué (cumul, rejeux, ordre des événements, devise), argent pris sans bon et sans alarme ; et SURTOUT le webhook du MOTEUR de réservation cassé ou modifié pour ses propres événements (compare api/book-webhook.js avec son état à f66a123d : tout événement qui n'est pas un bon doit suivre exactement son chemin d'avant).
> 2. SÉCURITÉ / ISOLATION ENTRE COMPTES : un bon ou une offre d'un autre compte lu ou utilisé, code en clair qui fuit (logs, réponses, URL, e-mails à la mauvaise personne), jeton imprimable, fonctions SQL exposées à anon/authenticated, RLS, champs renvoyés par l'endpoint public, en-têtes de cache.
> 3. SQL : bon_creer et bon_appliquer_remboursement (concurrence, on conflict sur index partiel, date de fin, cas limites), triggers d'immuabilité et de cohérence, transfert_tables_uuid (la nouvelle définition remplace-t-elle fidèlement celle de migrations/2026-09-10-transfert-vers-bien-neuf.sql ?), idempotence de la migration, fidélité du fichier de contrôle.
> 4. E-MAILS : double envoi possible, envoi perdu sans alarme, XSS dans le HTML, repli, statuts « en_cours » / « incertain ».
> 5. PAGES : XSS (innerHTML), fuite du jeton ou du code vers un serveur tiers, comportement quand l'API échoue.
> 6. Tests : un test qui ne prouve pas ce qu'il dit (double qui n'applique pas un filtre ou rend des colonnes non demandées, assertion vide, test qui passerait contre le code fautif), cas dangereux non couvert.
> Ignore le style. Ne propose pas de fonctionnalités nouvelles (PDF, écran de l'hôte, moteur : lots suivants).
>
> FORMAT DU RAPPORT :
> - Première ligne : « ARBRE LU : <chemin> — BRANCHE : <branche> — SHA : <sortie de git -C /home/claude/hotesmart rev-parse HEAD> ».
> - Puis la sortie de `git -C /home/claude/hotesmart diff --name-only f66a123d93a13bd608e3b359eab7756a7cf88d74 cd9239dbed715c8c8fec725b03e36da4a7ce8f70`.
> - Puis une ligne qui dit explicitement s'il y a un constat de SÉCURITÉ ou non.
> - Puis au plus 15 constats numérotés, les plus graves d'abord, chacun avec : gravité (sécurité / argent / envoi / bloquant / important / mineur), fichier:ligne, le fait vérifié, le scénario concret qui casse, la correction en une ou deux phrases. Ne liste pas ce qui est juste.
>
> ⚠ OBLIGATOIRE, AVANT DE ME RENDRE LA MAIN : écris ton rapport complet, mot pour mot identique à celui que tu me rends, dans le fichier /home/claude/reviews-hors-arbre/review3-bons-cadeaux-a1.md (crée le dossier ; il est HORS de l'arbre du dépôt). C'est la seule écriture autorisée. Puis rends-moi ce même rapport.

### 3.2 Fichiers cités, contre `git diff --name-only f66a123d..cd9239db` (37 fichiers)

| fichier cité | dans la plage |
|---|---|
| `api/bon-public.js` | oui |
| `lib/bons-cadeaux/webhook.js` | oui |
| `migrations/2026-11-30-bons-cadeaux.sql` | oui |
| `migrations/2026-11-30-controle-bons-cadeaux.sql` | oui |
| `pages/offrir.html` | oui |
| `api/book-webhook.js` | oui |
| `tests/bons-cadeaux-sql.test.js` | oui |
| `api/book-public.js` | **hors plage** — cité comme référence (la règle du moteur), pas comme lieu d'un défaut |
| `lib/stripe-hote.js` | **hors plage** — cité comme référence (`creerWebhook`, `api_version`) |
| `migrations/2026-09-10-transfert-vers-bien-neuf.sql` | **hors plage** — cité comme référence (contrôles de collision de `transferer_bien`) |

Aucun constat ne porte sur un fichier hors plage.

### 3.3 Le rapport, tel que rendu

Écrit par le relecteur lui-même dans
`/home/claude/reviews-hors-arbre/review3-bons-cadeaux-a1.md` (hors de l'arbre)
avant de rendre la main, puis recopié ici sans retouche.

> ARBRE LU : /home/claude/hotesmart — BRANCHE : bons-cadeaux-a1 — SHA : cd9239dbed715c8c8fec725b03e36da4a7ce8f70
>
> api/bon-public.js
> api/book-webhook.js
> docs/kb/alertes.md
> docs/kb/bons-cadeaux.md
> docs/kb/moteur-reservation.md
> docs/recette/recette-bons-cadeaux-a1.md
> docs/recette/reviews-bons-cadeaux-a1.md
> docs/specs/spec-bons-cadeaux.md
> lib/bons-cadeaux/code.js
> lib/bons-cadeaux/contenu.js
> lib/bons-cadeaux/regles.js
> lib/bons-cadeaux/webhook.js
> lib/founder-notify.js
> migrations/2026-11-30-bons-cadeaux.sql
> migrations/2026-11-30-controle-bons-cadeaux.sql
> package-lock.json
> package.json
> pages/bon.html
> pages/offrir.html
> pages/utiliser.html
> public/polices/LICENCE-inter-OFL.txt
> public/polices/LICENCE-outfit-OFL.txt
> public/polices/inter-latin-400-normal.woff2
> public/polices/inter-latin-500-normal.woff2
> public/polices/inter-latin-600-normal.woff2
> public/polices/outfit-latin-600-normal.woff2
> public/polices/outfit-latin-700-normal.woff2
> tests/bons-cadeaux-aiguillage.test.js
> tests/bons-cadeaux-pages.test.js
> tests/bons-cadeaux-public.test.js
> tests/bons-cadeaux-regles.test.js
> tests/bons-cadeaux-sql.test.js
> tests/bons-cadeaux-webhook.test.js
> tests/cache-prive-endpoints.test.js
> tests/i18n-version.test.js
> tests/pages-non-delegables.test.js
> vercel.json
>
> SÉCURITÉ : AUCUN constat de sécurité au sens isolation entre comptes / fuite (offre, bon, code, jetons, RLS, fonctions SQL, en-têtes : rien de cassé trouvé). Le constat 2 (un bon créé par un paiement de TEST) est classé « argent ».
> MOTEUR (api/book-webhook.js comparé à f66a123d) : un seul écart pour un événement qui n'est pas un bon — l. 212, une Session SANS tentative qui porte un `payment_link` ne sonne plus « paiement orphelin ». C'est voulu (spec §3.8) et sans effet sur le moteur : book-pay ne crée jamais de payment link et marque ses Sessions `hotesmart-engine`. Tout le reste suit exactement le chemin d'avant. L'aiguillage se fait uniquement sur `metadata.source = 'hotesmart-bon'` ; Stripe copie bien les metadata du PaymentIntent sur la Charge (vérifié dans la doc Stripe « Metadata », exceptions de copie).
> Suites du lot : 77/77 vertes (6 fichiers bons-cadeaux-*). Arbre non modifié.
>
> 1. ARGENT — api/bon-public.js:158-165 (acheter).
>    Fait : la vente ne vérifie que `cleDeLHote(...).ok`, c'est-à-dire qu'une clé existe. Elle ne vérifie pas qu'un webhook existe (`stripe_accounts.webhook_endpoint_id` ou `webhook_secret_cipher`). Le moteur fait ce contrôle, et dit pourquoi : api/book-public.js:179-184, « sans webhook, un paiement aboutirait sans que rien ne le sache ». Un compte avec une clé et sans webhook est un état prévu : `creerWebhook` rend `droit_webhook_manquant` pour une clé restreinte sans ce droit, et l'écran affiche « manquant ».
>    Scénario : l'hôte connecte une clé restreinte sans le droit Webhook, puis l'offre est mise en vente. L'acheteur paie 150 € et lit « Merci, le bon arrive par e-mail ». Aucun événement n'arrive jamais : aucun bon, aucun e-mail, aucune alarme. Aucun cron ne rattrape les bons.
>    Correction : refuser l'achat (409 `paiement_non_configure`) tant que `webhook_endpoint_id || webhook_secret_cipher` est vide, avec la même règle que book-public. Un test doit couvrir ce refus.
>
> 2. ARGENT — lib/bons-cadeaux/webhook.js:75-118, migrations/2026-11-30-bons-cadeaux.sql:189-262, api/bon-public.js:231 et pages/offrir.html:273.
>    Fait : le bon est créé sans lire `evenement.livemode` ni `hote.mode` (pourtant lu par `secretWebhookParJeton`). `gift_cards` n'a aucune colonne de mode. La page d'achat ignore le `mode` que rend l'API, alors que le moteur publie le mode pour qu'« une page en mode test le dise ».
>    Scénario : en production, un compte a une clé de TEST (état prévu par le moteur) et une offre en vente. Un visiteur paie avec 4242 4242 4242 4242 et reçoit un bon ACTIF de 500 € avec son code. Ce bon ne se distingue pas d'un bon payé. Il reste actif quand l'hôte passe à une clé live, et le lot B1 l'acceptera : un séjour payé par un bon qui n'a jamais été encaissé.
>    Correction : enregistrer `livemode` sur le bon (depuis l'événement), afficher « mode test » sur /offrir. Au plus tard en B1, refuser un bon de test sur un compte live, ou refuser la vente en mode test hors staging.
>
> 3. IMPORTANT (argent, probabilité faible) — lib/bons-cadeaux/webhook.js:29-47 et :64, api/book-webhook.js:160, lib/bons-cadeaux/webhook.js:447-473.
>    Fait : `dependances()` n'est pas paresseuse. `lazy(k, f)` appelle `f()` tout de suite, donc chaque événement de bon fait les `require` de email-guestflow, platform-notify, notif-hote-resa, etc. avant tout `try`. Or `traiterBon` n'alarme que si le chargement du module échoue (l. 150-158) ; `m.traiter(...)` (l. 160) n'est sous aucune alarme. De même, toute exception de `remboursement()` (lecture du bon, lecture de l'offre, RPC) rend 500 sans alarme.
>    Scénario : une dépendance qui lève au chargement, ou une base qui échoue plus de trois jours sur `charge.refunded`. Le webhook rend 500, puis Stripe abandonne au bout de trois jours. L'acheteur a payé sans bon, ou le bon reste actif après un remboursement, et rien n'a sonné. Le commentaire l. 85 (« TOUT CE QUI PRÉCÈDE LA CRÉATION DU BON EST SOUS ALARME ») est faux pour `dependances()`.
>    Correction : dans `traiterBon`, entourer `m.traiter(...)` d'un try/catch qui sonne (clé = id de l'objet) puis relance, sauf pour `e.enCours`. Ou rendre les dépendances réellement paresseuses.
>
> 4. IMPORTANT (test) — tests/bons-cadeaux-sql.test.js:21-26 et :149-156.
>    Fait, vérifié par exécution dans /tmp : le test « anon et authenticated n'ont ni les tables ni les fonctions » passe aussi contre une migration à laquelle on a retiré TOUS les `revoke all on <table> from anon, authenticated`, et dont les `revoke execute` sont réduits à `from public`. La raison : le SOCLE crée `anon` et `authenticated` sans les privilèges par défaut de Supabase. Avec `alter default privileges in schema public grant all on tables/functions to anon, authenticated`, la même migration fautive rend a=b=c=d=true ; la vraie migration rend bien false partout.
>    Scénario : quelqu'un retire un revoke. Le test reste vert, et en production le navigateur lit `gift_cards` (code chiffré, acheteur) ou appelle `bon_creer` en RPC.
>    Correction : ajouter ces deux `alter default privileges` au SOCLE, avant d'appliquer la migration.
>
> 5. MINEUR (argent) — lib/bons-cadeaux/webhook.js:157.
>    Fait : la devise du bon est `session.currency`, sans comparaison avec `offre.currency`. Le chemin du remboursement, lui, compare les devises et sonne (l. 479). Le webhook est créé sans `api_version` explicite (lib/stripe-hote.js:106). Je n'ai pas vérifié si un endpoint d'une version antérieure à 2025-03-31 recevrait une Session en devise de présentation avec la tarification adaptative.
>    Scénario : une Session arrive en USD sur une offre en EUR. Le bon est créé en centimes de dollars, sans alarme, et le moteur les déduira d'un prix en euros.
>    Correction : si `session.currency` (en majuscules) diffère de `offre.currency`, ne pas créer le bon et sonner `bon_paiement_sans_bon`, comme pour un montant illisible.
>
> 6. MINEUR (page, argent) — pages/offrir.html:284-294.
>    Fait : au retour `?paiement=ok`, la page refait le GET de l'offre avant d'afficher le remerciement. Un 404 (vente arrêtée pendant que l'acheteur était sur Stripe) affiche « Ce bon cadeau n'est plus proposé. », et une panne affiche « indisponible ». Le webhook, lui, crée bien le bon : il ne lit pas `sale_active`, et c'est juste.
>    Scénario : l'hôte coupe la vente, l'acheteur paie dans la minute et lit que l'offre n'existe plus. Il croit le paiement perdu : contestation ou second achat.
>    Correction : quand `paiement=ok`, afficher le remerciement sans dépendre du GET.
>
> 7. MINEUR (alarme fausse) — lib/bons-cadeaux/webhook.js:122-133.
>    Fait : l'offre est cherchée filtrée par le compte du jeton. Si deux comptes HôteSmart branchent le même compte Stripe, chaque vente est livrée aux deux webhooks. Le second compte sonne alors « BON CADEAU PAYÉ SANS BON — rembourser ou créer le bon à la main », par SMS, alors que le bon existe chez le premier. Le moteur traite ce cas en silence (tentative d'un autre compte, book-webhook l. 229-232).
>    Correction : quand l'offre est introuvable sur ce compte, relire par l'id seul. Si elle existe sur un autre compte, journaliser sans alarme.
>
> 8. MINEUR (SQL) — migrations/2026-11-30-bons-cadeaux.sql:128 et :684-685.
>    Fait : `gift_card_offer_properties` a une clé primaire `(offer_id, property_id)`. Elle entre dans la liste de `transferer_bien` sans le contrôle de collision que cette fonction fait pour ses autres tables à contrainte unique (2026-09-10, l. 428-460).
>    Scénario : la fiche neuve est déjà rattachée à la même offre (pour garder les bons valables pendant la bascule). Le transfert entier échoue alors sur un 23505 brut au lieu d'un refus nommé. Rien n'est corrompu : tout est annulé.
>    Correction : ajouter la collision `(offer_id, cible)` aux contrôles de `transferer_bien`, ou documenter la règle « retirer la cible de l'offre avant le transfert ».
>
> 9. MINEUR (contrôle) — migrations/2026-11-30-controle-bons-cadeaux.sql:87-101 et :35-51.
>    Fait : la ligne 7 « index uniques » ne vérifie que la présence des noms (`pg_indexes`), pas `indisunique`. La ligne 8 ne vérifie que l'ajout de `gift_card_offer_properties`, pas que les cinq entrées d'avant ont survécu au `create or replace`. La ligne 3 lit `information_schema.role_table_grants`, qui ne montre que les droits dont le donneur ou le bénéficiaire est un rôle actif de l'exécutant.
>    Correction : tester `indisunique`, comparer la liste complète de `transfert_tables_uuid()` à la valeur attendue, et utiliser `has_table_privilege('anon', ...)`.
>
> 10. MINEUR (envoi) — lib/bons-cadeaux/webhook.js:349-364.
>    Fait : `sendPlatformEmail` transforme une exception de `fetch` (coupure possible APRÈS acceptation par Brevo) en `{ ok:false, error }`. Le code la classe donc « echec » et sonne « Bon PAYÉ, AUCUN e-mail parti », alors que l'issue est incertaine.
>    Scénario : le fondateur renvoie le bon à la main, et l'acheteur reçoit deux e-mails avec le code.
>    Correction : dans l'alarme du double échec, dire « non confirmé » plutôt que « aucun e-mail parti » quand le repli a levé.

**Constat de sécurité : aucun** (ligne « SÉCURITÉ » du rapport).


### 3.4 Sort des 10 constats — corrigés sans nouvelle review

Aucun constat de sécurité. Correctifs dans le commit qui suit ce rapport
(son SHA est donné dans la remise au chef de file).

| n° | gravité | sort | test qui le prouve |
|---|---|---|---|
| 1 | argent | corrigé : achat refusé (409 `paiement_non_configure`) sans `webhook_endpoint_id` ni `webhook_secret_cipher`, règle du moteur ; le GET publie `vente.paiement.actif`, la page ne propose pas de payer | « review 3.1 » (public, pages) |
| 2 | argent | corrigé : `gift_cards.livemode` (depuis `evenement.livemode`) ; « Mode test » sur `/offrir`, `[TEST]` dans les deux e-mails, bandeau sur le bon imprimable ; règle pour B1 écrite au KB §3.10 bis (un bon non `livemode` n'est jamais accepté sur un compte live) | « review 3.2 » (webhook, public, pages, sql) |
| 3 | important | corrigé : `api/book-webhook.js` sonne `bon_evenement_en_echec` pour toute erreur du module non déjà signalée (`sonne` / `attendu` / `enCours` exclus) ; dépendances chargées au premier usage | « review 3.3 » (aiguillage ×2, webhook) |
| 4 | test | corrigé : le socle PGlite porte les privilèges par défaut de Supabase ; retirer les `revoke` de la migration rougit désormais 4 tests (mutation faite) | « anon et authenticated… », contrôle |
| 5 | argent, mineur | corrigé : devise de la Session ≠ devise de l'offre → aucun bon, `bon_paiement_sans_bon` | « review 3.5 » |
| 6 | page, mineur | corrigé : au retour `?paiement=ok`, le merci s'affiche sans dépendre du GET | « review 3.6 » |
| 7 | alarme fausse, mineur | corrigé : offre d'un autre compte → silence (lecture de l'existence seule) ; introuvable partout → sonne | « review 3.7 », « une offre INTROUVABLE… » |
| 8 | SQL, mineur | **pas de code** : **dette 158** (`docs/kb/dettes-v1.md`, numéro donné par le chef de file) ; KB §6 : retirer la fiche neuve de l'offre avant `transferer_bien` | — |
| 9 | contrôle, mineur | corrigé : `has_table_privilege`, `indisunique`, liste de transfert comparée en entier ; 9e ligne pour les colonnes ajoutées après la première version | « le controle… rend 9 lignes ok », « une base qui a recu la PREMIERE version… » |
| 10 | envoi, mineur | corrigé : `sendPlatformEmail` rend `incertain: true` sur une coupure (champ ajouté, aucun autre appelant ne le lit) ; l'envoi passe `incertain`, alarme « non confirmé » | « review 3.10 » |

**Contre-épreuve** (`git archive` de `82ff994a` hors de l'arbre, tests copiés
dedans) : 17 tests rougissent contre le code d'avant — tous les tests neufs de
correctif. Un test neuf reste vert, et c'est attendu : « une erreur DEJA
signalée… ne sonne pas deux fois » garde contre la sur-alarme, que l'ancien code
ne pouvait pas commettre. Constat 4 : prouvé par mutation (retrait des
`revoke`). Suite complète : 9614 tests, 0 rouge ; J+60 et J+400 verts sur les
fichiers des bons.


---

## 4. Lot A1-bis — le lien vers le site de chaque logement (review 1 du lot)

Lot distinct d'A1 (spec §15), branche `bons-cadeaux-lien-site` partie de
`main` (`978f962efff318f6705d2364aabc0b0cee78ff90`). Review lancée par un
sous-agent le 30 novembre 2026 vers 23 h 35.

### 4.1 Le brief, tel qu'envoyé

```
Tu fais la review de code d'un petit lot du dépôt HôteSmart. LECTURE SEULE : tu ne modifies aucun fichier du dépôt, tu ne commites rien, tu ne pousses rien, tu ne fais aucun checkout.

ARBRE À LIRE, ET AUCUN AUTRE : /home/claude/hotesmart-lien-site (worktree git). Ne sors pas de cet arbre ; n'ouvre pas /home/claude/hotesmart (c'est le clone principal, sur une autre branche).
BRANCHE : bons-cadeaux-lien-site
PLAGE EXACTE : 978f962efff318f6705d2364aabc0b0cee78ff90..a72e54a58fe15611305ac3bfed7208c93714cd0d
Commence par : cd /home/claude/hotesmart-lien-site && git rev-parse HEAD && git diff --name-only 978f962efff318f6705d2364aabc0b0cee78ff90..a72e54a58fe15611305ac3bfed7208c93714cd0d
Le HEAD doit être a72e54a58fe15611305ac3bfed7208c93714cd0d ; sinon arrête-toi et dis-le.

CE QUE FAIT LE LOT (spec : docs/specs/spec-bons-cadeaux.md §15, KB : docs/kb/bons-cadeaux.md §5) : sur les pages publiques des bons cadeaux, l'adresse du site de chaque logement (texte `site` saisi par l'hôte dans gift_card_offers.content, ex. « ofurofutari.fr ») s'affiche sous chaque logement ; elle devient un lien seulement si lib/bons-cadeaux/contenu.js lienDuSite() en tire une URL https sûre, rendue en `site_url` par le serveur. pages/offrir.html (page d'achat) et pages/bon.html (bon imprimable) affichent le lien. Ces pages sont publiques, sans authentification, en marque blanche.

CE QUE JE VEUX QUE TU CHERCHES, par ordre d'importance :
1. Sécurité du lien : un `site` malveillant peut-il produire un href dangereux (javascript:, data:, schéma déguisé, caractères Unicode, IDN, contournement de new URL, hôte interne ou IP) ou une injection HTML ? Les pages peuvent-elles fabriquer un href depuis autre chose que site_url ? target=_blank sans noopener ?
2. Régressions : quelque chose que le diff casse sur ces pages ou dans api/bon-public.js / l'e-mail (qui consomment cartesDesBiens / contenuDuBon), y compris la mise en page d'impression du bon.
3. Les tests : prouvent-ils vraiment ce qu'ils annoncent ? Un test qui passerait aussi contre le code d'avant, ou pour une mauvaise raison ?
4. Le reste (mineur, style) en quelques lignes seulement.

Tu peux lancer les tests ciblés : node --test tests/bons-cadeaux-pages.test.js tests/bons-cadeaux-regles.test.js (node_modules est un lien symbolique déjà présent).

FORMAT DU RAPPORT, en français :
- Première ligne : « Arbre lu : <chemin> — HEAD : <sha complet> — plage : <base>..<sha> ».
- Puis chaque constat : numéro, gravité (sécurité / important / mineur), fichier:ligne, ce qui ne va pas, un scénario concret, la correction proposée. Chaque fichier cité doit appartenir à la liste git diff --name-only ci-dessus ; si un constat concerne un fichier hors de cette liste, dis-le explicitement.
- Si tu ne trouves rien d'un type, dis-le.

AVANT DE RÉPONDRE, écris ton rapport complet, tel quel, dans le fichier /home/claude/reviews-hors-arbre/review-bons-cadeaux-a1bis.md (hors du dépôt ; crée le dossier si besoin). Ta réponse finale reprend le même texte.
```

### 4.2 Fichiers cités, contre `git diff --name-only 978f962e..a72e54a5` (7 fichiers)

Le rapport dit avoir lu `/home/claude/hotesmart-lien-site` à
`a72e54a58fe15611305ac3bfed7208c93714cd0d`. Fichiers de ses constats :
`lib/bons-cadeaux/contenu.js`, `tests/bons-cadeaux-regles.test.js`,
`pages/offrir.html` — tous dans le diff. Deux fichiers hors diff sont nommés,
et le rapport le dit lui-même : `api/bon-public.js` (« lu seulement », aucun
constat) et `lib/notifications/textes.js` (constat 7, homonymie).

### 4.3 Le rapport, tel que rendu

Arbre lu : /home/claude/hotesmart-lien-site — HEAD : a72e54a58fe15611305ac3bfed7208c93714cd0d — plage : 978f962efff318f6705d2364aabc0b0cee78ff90..a72e54a58fe15611305ac3bfed7208c93714cd0d

Fichiers du diff (git diff --name-only) : docs/kb/bons-cadeaux.md, docs/specs/spec-bons-cadeaux.md, lib/bons-cadeaux/contenu.js, pages/bon.html, pages/offrir.html, tests/bons-cadeaux-pages.test.js, tests/bons-cadeaux-regles.test.js. Tous les constats ci-dessous portent sur ces fichiers.

Mesures faites :
- Tests ciblés : 27/27 verts. Les six fichiers bons-cadeaux-* : 97/97. Suite complète dans l'arbre : 9643 tests, 9643 verts, 0 rouge. Arbre resté propre (git status vide).
- Contre-épreuve hors de l'arbre (git archive des deux SHA dans /tmp/review-a1bis) : les 4 tests neufs passés contre le code d'avant donnent 4 rouges, 23 verts. Aucun ne passe contre l'ancien code.
- Mutations hors de l'arbre : 7 mutations des pages testées (href bâti depuis `site`, `site_url` pris sans contrôle https, `rel` retiré, `target` retiré), 7 rouges sur 7. 8 mutations de `lienDuSite` testées : 2 restent vertes (constat 2).
- Sonde de `lienDuSite` sur environ 50 entrées hostiles (schémas, IDN, Unicode, IP, ports, identifiants, échappements).

---

## Sécurité

**Rien de grave.** Je n'ai trouvé aucun `href` exécutable et aucune injection HTML :
- `lienDuSite` rend toujours soit `''`, soit `u.href` d'un `new URL` dont le protocole vaut `https:` et dont l'hôte respecte `HOTE_PUBLIC`. `javascript:`, `data:`, `vbscript:`, `mailto:`, `http:`, `//…`, `https:/x`, `https:x`, identifiant, port non standard, IPv4 (y compris en hexa, `0x7f.1`), IPv6, `localhost` et anti-slash ne donnent aucun lien.
- Les deux pages n'écrivent le `href` que par propriété DOM, à partir de `site_url`, et seulement s'il commence par `https://`. Le texte passe par `textContent`.
- `target=_blank` est toujours accompagné de `rel=noopener`.
- L'e-mail n'utilise ni `site` ni `site_url`.
- Rien côté serveur ne récupère `site_url` (pas de SSRF possible). Un hôte « interne » comme `metadata.google.internal` reçoit bien un lien, mais c'est le navigateur du visiteur qui l'ouvre : ce n'est pas un risque.

### 1. Sécurité (faible) : lib/bons-cadeaux/contenu.js:160-167. Le texte affiché et la destination du lien peuvent différer à cause de l'Unicode

**Ce qui ne va pas.** Le parseur d'URL applique la conversion IDNA (UTS-46) à l'hôte. Certains caractères y deviennent un point, ou une autre lettre. La page, elle, affiche le texte brut. Un texte peut donc ressembler au vrai site et mener ailleurs. Mesuré :
- `coeurdevie65.com∕la-bulle.fr` (U+2215, une barre de division qui ressemble à « / ») s'affiche comme un chemin de coeurdevie65.com. Il donne pourtant `https://coeurdevie65.xn--comla-bulle-wh8f.fr/`, un domaine que n'importe qui peut acheter.
- `ofurofutari.fr。evil.com` (U+3002) et `ofurofutari.fr．evil.com` (U+FF0E) donnent `https://ofurofutari.fr.evil.com/`.
- `ⓔⓥⓘⓛ.com` donne `https://evil.com/`.
- `ofurofutari.fr` suivi d'une espace de largeur nulle (U+200B) donne `https://ofurofutari.fr/`. C'est sans danger, mais le texte et le lien ne sont plus identiques.

**Portée.** Seul l'auteur du texte de l'offre peut le faire : Thierry aujourd'hui par SQL, demain l'écran des offres du lot C, et peut-être un membre délégué. Un tel auteur pourrait déjà écrire `evil.com` en clair. Ce que le piège ajoute, c'est un lien dont le texte imite le site légitime. Or le commentaire du code dit que la règle protège justement ce futur écran.

**Scénario.** Au lot C, un membre délégué (ou un compte compromis) saisit `coeurdevie65.com∕la-bulle.fr`. L'acheteur lit « coeurdevie65.com/la-bulle.fr » sur la page d'achat, clique, et arrive sur un domaine tiers.

**Correction.** Refuser tout caractère hors de l'ASCII imprimable avant de parser :

    if (/[^\x21-\x7e]/.test(s)) return ''   // (après trim)

Le texte reste affiché, il n'y a simplement pas de lien. Le coût : un domaine accentué (`café.fr`) n'a plus de lien, sauf s'il est saisi sous sa forme `xn--caf-dma.fr`. Ajouter les quatre cas ci-dessus au test de `lienDuSite`.

Je n'ai trouvé aucune autre faille de sécurité.

## Important

**Aucune régression trouvée.** Vérifié :
- **pages/bon.html.** `.bien` est un `flex` en colonne : le `<a>` y devient un bloc, comme le `<div>` d'avant. Hauteur et taille de police inchangées. Le soulignement est retiré à l'impression, et la page avait déjà `<meta name="referrer" content="no-referrer">`.
- **pages/offrir.html.** `.site` est en `inline-block`, sans effet sur la grille.
- **api/bon-public.js** (hors diff, lu seulement). `site_url` s'ajoute aux cartes des trois langues, pour `page=offrir` comme pour `page=utiliser`. `utiliser.html` ne l'affiche pas. Le test « la page publique ne voit ni compte, ni préfixe, ni lien de réservation » reste vert : il teste la clé `lien`, pas `site_url`.
- **E-mail et contenuDuBon.** L'e-mail est inchangé. `contenuDuBon` reçoit `site_url` par `cartesDesBiens`.

## Tests

### 2. Mineur : tests/bons-cadeaux-regles.test.js:165. Le cas du port ne teste pas la garde du port

**Ce qui ne va pas.** `'ofurofutari.fr:8080'` est refusé par `SCHEMA` : `ofurofutari.fr:` a la forme d'un schéma. La garde `u.port` (contenu.js:165) n'est jamais atteinte. Mesuré : retirer `|| u.port` laisse les 27 tests verts.

De même, retirer toute la garde `SCHEMA` (contenu.js:161) laisse tout vert. Chaque entrée à schéma de la liste est refusée plus loin : port invalide pour `javascript:alert(1)`, `data:` et `vbscript:` ; identifiant pour `mailto:` ; hôte sans point pour `http://…`. Le résultat reste sûr, c'est une défense en profondeur, mais le test ne prouve pas la garde qu'il semble viser.

**Scénario.** Une retouche future supprime `u.port`. Plus aucun test ne rougit, et `https://ofurofutari.fr:8080` redevient un lien.

**Correction.** Ajouter `'https://ofurofutari.fr:8080'` aux refus, et `'https://ofurofutari.fr:443/x'` (rend `https://ofurofutari.fr/x`) aux acceptations. Pour `SCHEMA`, ajouter un cas que seule cette garde refuse : `'evil.fr:443'` rend `''` aujourd'hui, mais `https://evil.fr/` sans la garde.

Le reste des tests prouve ce qu'il annonce :
- Les deux tests de pages couvrent le href bâti depuis `site`, un `site_url` non https, `rel` et `target`. Chacune de ces mutations les fait rougir.
- Le test des cartes vérifie que `contenuDuBon` transmet le lien.
- Aucun test neuf ne dépend de l'horloge.

## Mineur

### 3. Mineur : pages/offrir.html:171. `rel="noopener"` sans `noreferrer`, et aucune politique de referrer sur la page

`bon.html` a `no-referrer`, `offrir.html` n'a rien. Avec la politique par défaut, le site de l'hôte reçoit seulement l'origine `hotesmart.vercel.app`. Un navigateur ancien enverrait toute l'URL `/offrir/<jeton>?lang=…&utm_source=…`. Ce jeton n'est pas secret (c'est l'adresse publique de la boutique), donc rien de grave. Correction : `rel = 'noopener noreferrer'`, pour s'aligner sur `bon.html` et sur la marque blanche.

### 4. Mineur : lib/bons-cadeaux/contenu.js:159. `String(site)` accepte une valeur qui n'est pas du texte

Un JSON `"site": ["ofurofutari.fr"]` produit le lien `https://ofurofutari.fr/`, et la page affiche le tableau converti en texte. C'est sans danger. Correction : `if (typeof site !== 'string') return ''`.

### 5. Mineur, déjà là avant le lot : lib/bons-cadeaux/contenu.js:144. `texteOffre` remplace la fiche entière d'un bien d'une langue à l'autre

La fusion des langues se fait bien par bien, pas champ par champ. Si la fiche ES d'un bien n'a pas de `site`, le site et son lien disparaissent en espagnol. Aucun effet aujourd'hui : le SQL de Thierry porte `site` dans les trois langues. C'est à garder en tête pour l'écran du lot C, car un site ne dépend pas de la langue.

### 6. Mineur : pages/offrir.html:46. Un texte long sans espace peut déborder

`.bien .site` n'a pas `overflow-wrap: anywhere`. Un texte long et sans espace, jusqu'à 200 caractères pour un lien et sans limite pour un texte seul, peut dépasser la carte sur téléphone. `bon.html` avait déjà ce cas avant le lot.

### 7. Remarque

Un autre `lienDuSite(site, chemin)`, avec un autre rôle, existe déjà dans `lib/notifications/textes.js` (hors diff). Ce doublon de nom peut prêter à confusion dans une recherche.

### 4.4 Sort des 7 constats

| n° | gravité | sort | test qui le prouve |
|---|---|---|---|
| 1 | sécurité (faible) | corrigé : `urlDuSite` refuse tout caractère hors de l'ASCII imprimable (`[^\x21-\x7e]`) — le texte reste affiché, sans lien ; un domaine accentué n'a de lien que saisi en `xn--…` | « LE TEST QUI COMPTE : un lien de site… » (5 cas Unicode + `café.fr`) ; mutation : retirer la garde rougit le test |
| 2 | mineur (tests) | corrigé : `https://ofurofutari.fr:8080` (seule la garde `u.port` le refuse), `evil.fr:443` (seule `SCHEMA` le refuse), `https://ofurofutari.fr:443/x` accepté | même test ; mutations : retirer `u.port` ou `SCHEMA` rougit |
| 3 | mineur | corrigé : `rel="noopener noreferrer"` sur les deux pages | tests de pages ; mutation sur chaque page rougit |
| 4 | mineur | corrigé : `urlDuSite` refuse une valeur qui n'est pas du texte ; la carte rend `site: ''` | même test (`['ofurofutari.fr']`) |
| 5 | mineur, antérieur au lot | **pas de code** : `texteOffre` remplace la fiche entière d'un bien d'une langue à l'autre ; KB §6, dette 5, à traiter avec l'écran des offres (lot C) | — |
| 6 | mineur | corrigé : `overflow-wrap: anywhere` sur `.bien .site` des deux pages | — (rendu) |
| 7 | remarque | corrigé : la fonction s'appelle `urlDuSite` (plus d'homonymie avec `lib/notifications/textes.js`) | — |

**Constat 1 classé sécurité par la review** : il appelle une seconde et
dernière review, limitée au diff des correctifs (règle « une review par
commit »). Elle est tracée au §4.5.

### 4.5 Review 2 — limitée au diff des correctifs, et dernière

Seconde review au titre du constat 1 (sécurité), limitée à
`a72e54a5..b76f9363`. Règle « une review par commit » : c'est la dernière ;
ce qu'elle trouve se corrige sans nouvelle review.

#### Le brief, tel qu'envoyé

```
Tu fais la SECONDE et DERNIÈRE review d'un petit lot du dépôt HôteSmart, LIMITÉE AU DIFF DES CORRECTIFS. LECTURE SEULE : tu ne modifies aucun fichier du dépôt, tu ne commites rien, tu ne pousses rien, tu ne fais aucun checkout.

ARBRE À LIRE, ET AUCUN AUTRE : /home/claude/hotesmart-lien-site (worktree git). Ne sors pas de cet arbre ; n'ouvre pas /home/claude/hotesmart (clone principal, autre branche).
BRANCHE : bons-cadeaux-lien-site
PLAGE EXACTE À RELIRE : a72e54a58fe15611305ac3bfed7208c93714cd0d..b76f936302c93b72e0cd3f006b06111d11e0b633
Commence par : cd /home/claude/hotesmart-lien-site && git rev-parse HEAD && git diff --name-only a72e54a58fe15611305ac3bfed7208c93714cd0d..b76f936302c93b72e0cd3f006b06111d11e0b633
Le HEAD doit être b76f936302c93b72e0cd3f006b06111d11e0b633 ; sinon arrête-toi et dis-le.

CONTEXTE : le lot (commit a72e54a5) affiche sur les pages publiques des bons cadeaux (pages/offrir.html, pages/bon.html) l'adresse du site de chaque logement, en lien seulement si lib/bons-cadeaux/contenu.js en tire une URL https sûre côté serveur (`site_url`). Une première review a rendu 7 constats ; son rapport et le sort de chaque constat sont dans docs/recette/reviews-bons-cadeaux-a1.md §4. Le commit b76f9363 corrige les constats 1, 2, 3, 4, 6 et 7. Le constat 1 (sécurité, faible) : l'Unicode du nom d'hôte, converti par l'IDNA de `new URL`, faisait diverger le texte affiché et la destination du lien ; correctif = refus de tout caractère hors de l'ASCII imprimable dans `urlDuSite`.

CE QUE TU CHERCHES, dans CE DIFF SEULEMENT :
1. Les correctifs ferment-ils vraiment ce qu'ils annoncent (en particulier le constat 1 : reste-t-il une entrée ASCII imprimable dont le texte affiché et la destination du lien divergent, ou qui produit un href non https) ?
2. Un correctif a-t-il cassé autre chose (régression créée par le correctif lui-même) ?
3. Les tests ajoutés prouvent-ils ce qu'ils disent (un test qui passerait sans le correctif) ?
Ne rouvre pas le reste du lot : il a déjà été relu.

Tu peux lancer : node --test tests/bons-cadeaux-pages.test.js tests/bons-cadeaux-regles.test.js (node_modules est un lien symbolique présent).

FORMAT, en français :
- Première ligne : « Arbre lu : <chemin> — HEAD : <sha complet> — plage : <base>..<sha> ».
- Chaque constat : numéro, gravité (sécurité / important / mineur), fichier:ligne, ce qui ne va pas, scénario concret, correction proposée. Chaque fichier cité doit appartenir au git diff --name-only ci-dessus ; sinon dis-le explicitement.
- Si tu ne trouves rien, dis-le.

AVANT DE RÉPONDRE, écris ton rapport complet, tel quel, dans /home/claude/reviews-hors-arbre/review2-bons-cadeaux-a1bis.md (hors du dépôt). Ta réponse finale reprend le même texte.
```

#### Fichiers cités, contre `git diff --name-only a72e54a5..b76f9363` (8 fichiers)

Le rapport dit avoir lu `/home/claude/hotesmart-lien-site` à
`b76f936302c93b72e0cd3f006b06111d11e0b633`. Ses constats citent
`lib/bons-cadeaux/contenu.js`, `tests/bons-cadeaux-regles.test.js`,
`docs/recette/reviews-bons-cadeaux-a1.md`, `docs/kb/bons-cadeaux.md` et
`docs/specs/spec-bons-cadeaux.md` — tous dans le diff. Hors diff, nommés par
le rapport lui-même : `api/bon-public.js` et `lib/notifications/textes.js`
(lus par grep, aucun constat).

#### Le rapport, tel que rendu

Arbre lu : /home/claude/hotesmart-lien-site — HEAD : b76f936302c93b72e0cd3f006b06111d11e0b633 — plage : a72e54a58fe15611305ac3bfed7208c93714cd0d..b76f936302c93b72e0cd3f006b06111d11e0b633

Fichiers du diff (git diff --name-only) : docs/kb/bons-cadeaux.md, docs/recette/reviews-bons-cadeaux-a1.md, docs/specs/spec-bons-cadeaux.md, lib/bons-cadeaux/contenu.js, pages/bon.html, pages/offrir.html, tests/bons-cadeaux-pages.test.js, tests/bons-cadeaux-regles.test.js. Les deux constats ci-dessous portent sur ces fichiers.

Mesures faites :
- Tests ciblés dans l'arbre : 27/27. Les six fichiers bons-cadeaux-* (copie `git archive` de b76f9363 dans /tmp/review2-a1bis) : 97/97. Arbre du dépôt resté propre (`git status --short` vide).
- Mutations, toutes hors de l'arbre (copie /tmp) :
  - retrait de la garde ASCII (`/[^\x21-\x7e]/`) : 1 rouge, sur « coeurdevie65.com∕la-bulle.fr ». Les six cas Unicode du test, passés un par un contre la version sans garde, donnent chacun un lien : aucun n'est un cas mort ;
  - retour à `String(site)` : 1 rouge, sur `['ofurofutari.fr']` ;
  - retrait de `|| u.port` : 1 rouge ; retrait de la garde `SCHEMA` : 1 rouge ;
  - `rel = 'noopener'` sur offrir.html seule, puis sur bon.html seule : 1 rouge chaque fois. La boucle du test n'est pas vide : chaque test exige exactement un `a.site` ;
  - retour de la carte à `site: x.site || ''` : **27 verts** (constat 2).
- Renommage `lienDuSite` → `urlDuSite` : aucun consommateur de l'ancien nom dans l'arbre. `grep -rIl lienDuSite` (hors node_modules et .git) ne trouve que `lib/notifications/textes.js`, qui a sa propre fonction, et les docs. `api/bon-public.js` (hors diff, lu par grep seulement) n'importe que `cartesDesBiens` et les autres fonctions, pas cette fonction.
- Sonde de `urlDuSite` sur environ 35 entrées en ASCII imprimable : schémas, port, `:443`, `:0443`, `:` vide, `?`, `#`, `..`, `%2e%2e`, accolades, IPv4 hexa, `xn--`, point final, pour-cent.

---

## Sécurité

### 1. Sécurité (faible) : lib/bons-cadeaux/contenu.js:168-174. Le correctif du constat 1 se contourne en ASCII imprimable : un pour-cent dans le nom d'hôte

**Ce qui ne va pas.** Pour une URL `https`, le parseur décode les `%XX` du nom d'hôte **avant** la conversion IDNA. La garde `[^\x21-\x7e]` (ligne 168) teste le texte brut, et `%E3%80%82` est de l'ASCII imprimable. L'Unicode refusé en clair passe donc encodé, et l'IDNA le convertit comme avant. `HOTE_PUBLIC` (ligne 174) teste le nom d'hôte une fois décodé, donc il ne voit rien. Mesuré sur `urlDuSite` à HEAD :

| texte saisi (affiché tel quel) | `site_url` rendu |
|---|---|
| `ofurofutari.fr%2Eevil.com` | `https://ofurofutari.fr.evil.com/` |
| `ofurofutari.fr%E3%80%82evil.com` | `https://ofurofutari.fr.evil.com/` |
| `coeurdevie65.com%E2%88%95la-bulle.fr` | `https://coeurdevie65.xn--comla-bulle-wh8f.fr/` |
| `%E2%93%94%E2%93%A5%E2%93%98%E2%93%9B.com` | `https://evil.com/` |
| `ofurofutari%2efr`, `%6Ffurofutari.fr` | `https://ofurofutari.fr/` (sans danger, mais texte ≠ destination) |

On retrouve les quatre destinations mesurées au constat 1, par une autre porte. Le commentaire du correctif pose la règle « le texte AFFICHÉ et la destination doivent être les mêmes caractères ». Cette règle n'est pas tenue. La KB (ligne 240) et la spec (ligne 861) disent « en ASCII seulement » comme si cela suffisait.

**Ce qui ne pose pas problème.** C'est le seul écart trouvé. Toutes les autres normalisations en ASCII gardent l'hôte que le texte montre :
- majuscules → minuscules ;
- `:443`, `:0443` et `:` vide s'effacent ;
- `..` et `%2e%2e` sont résolus **dans le chemin** ;
- `{` et `}` sont encodés dans le chemin ;
- les IPv4 numériques sont refusées par `HOTE_PUBLIC`.

Avec `evil.com#.ofurofutari.fr`, le texte montre le vrai hôte en premier, caractère pour caractère. Aucun `href` non https : la fonction ne rend que `''` ou `u.href` avec `protocol === 'https:'`, et les pages le contrôlent encore.

**Portée.** La même que celle du constat 1 : seul l'auteur du texte de l'offre peut le faire (SQL aujourd'hui, écran du lot C demain). Le leurre est moins fluide que l'Unicode, puisque les `%` restent visibles. Mais `coeurdevie65.com%2Ela-bulle.fr` se lit comme « coeurdevie65.com suivi d'un bout encodé » et mène à un sous-domaine de `la-bulle.fr`.

**Scénario.** Au lot C, un membre délégué saisit `coeurdevie65.com%2Ela-bulle.fr`. L'acheteur voit une adresse qui commence par coeurdevie65.com, clique, et arrive sur `coeurdevie65.com.la-bulle.fr`, un domaine tiers.

**Correction proposée.** Elle est éprouvée sur une copie hors de l'arbre : 27/27 verts, et les cinq entrées du tableau ci-dessus sont refusées. Juste avant la ligne 174 :

```js
const hote = brut.slice(8).split(/[/?#]/)[0].toLowerCase().replace(/:443$/, '')
if (hote !== u.hostname) return ''
```

Ce contrôle fait respecter la règle elle-même (le nom d'hôte saisi est celui de la destination) au lieu d'énumérer des caractères. Il refuse aussi `:0443` et `:` vide, ce qui ne coûte rien. `xn--caf-dma.fr`, `HTTPS://Ofurofutari.fr`, `https://ofurofutari.fr:443/x`, les `%` dans le chemin, `?` et `#` gardent leur lien.

Variante minimale : refuser `%` dans la seule partie hôte (`if (hote.includes('%')) return ''`).

Dans les deux cas :
- ajouter au test (tests/bons-cadeaux-regles.test.js:171-174) au moins `ofurofutari.fr%2Eevil.com`, `coeurdevie65.com%E2%88%95la-bulle.fr` et `%E2%93%94%E2%93%A5%E2%93%98%E2%93%9B.com` ;
- remplacer « en ASCII seulement » par « en ASCII seulement, sans `%` dans le nom de domaine » dans la KB (ligne 240) et dans la spec (ligne 861).

Je n'ai trouvé aucune autre faille de sécurité dans les correctifs.

## Important

**Aucune régression trouvée** dans ce que les correctifs ont changé :
- **Renommage.** Aucun appelant de l'ancien nom exporté (voir les mesures).
- **`if (typeof site !== 'string')`.** Le cas `null` est couvert, comme `undefined` et `42`. Toutes les entrées que la garde `\s` d'avant refusait sont refusées par `[^\x21-\x7e]`, qui en couvre l'ensemble. `trim()` passe avant la garde : une espace Unicode **aux bords** (U+3000, U+FEFF) garde le lien, mais l'hôte reste celui du texte, donc sans effet.
- **`site: typeof x.site === 'string' ? x.site : ''`.** Les pages n'affichent le site que si `x.site` / `b.site` n'est pas vide (offrir.html:250, bon.html:151). Une valeur autre que du texte n'est plus affichée. C'est voulu.
- **`rel="noopener noreferrer"`** sur les deux pages : pas d'effet de bord.
- **`overflow-wrap: anywhere`**, avec `max-width: 100%` sur offrir.html. Pas d'effet hors du cas du débordement visé. **Non mesuré au rendu** : aucun test ne le couvre, et le rapport §4.4 le dit.

## Tests

### 2. Mineur : lib/bons-cadeaux/contenu.js:188 et docs/recette/reviews-bons-cadeaux-a1.md:570. La moitié « carte » du constat 4 n'a pas de test

**Ce qui ne va pas.** Le tableau §4.4 (ligne 570) dit que le constat 4 est corrigé, que « la carte rend `site: ''` », et donne comme preuve « même test (`['ofurofutari.fr']`) ». Or ce test n'appelle que `urlDuSite`. Mesuré : remettre `site: x.site || ''` à la ligne 188 laisse **27 tests verts**. Seule la moitié `urlDuSite` du correctif est prouvée.

**Scénario.** Une retouche de `cartesDesBiens` remet `x.site || ''`. Aucun test ne rougit, et une valeur autre que du texte (`["ofurofutari.fr"]`, `{}`) s'affiche convertie en texte (« [object Object] »). C'est sans danger, mais le registre affirme une preuve qui n'existe pas.

**Correction proposée.** Dans le test « les cartes des biens portent le texte du site ET son lien… », ajouter un bien `p3: { site: ['ofurofutari.fr'] }`, attendu `['', '']`. Ou bien corriger la colonne « test qui le prouve » de la ligne 570.

Les autres tests ajoutés prouvent ce qu'ils annoncent : chaque garde visée rougit quand on la retire (voir les mesures), et aucun ne dépend de l'horloge.

Remarque, sans constat : contre le code d'avant (a72e54a5), le test des règles rougit pour une raison qui n'est pas la sienne (`K.urlDuSite is not a function`, à cause du renommage). La preuve valable est donc la mutation, et non la contre-épreuve sur l'ancien SHA. Le §4.4 s'appuie bien sur les mutations.

## Mineur

Rien d'autre. Le §4.4 renvoie à un « §4.5 » qui n'existe pas encore : il recevra cette review.

#### Sort des 2 constats — corrigés sans nouvelle review

| n° | gravité | sort | test qui le prouve |
|---|---|---|---|
| 1 | sécurité (faible) | corrigé par la correction proposée : `urlDuSite` compare le nom d'hôte **saisi** (casse et `:443` effacés) à `u.hostname`, et refuse s'ils diffèrent ; un `%` dans le chemin, `?` et `#` gardent leur lien. KB §5 et spec §15 : « nom de domaine saisi identique à celui de la destination » | « LE TEST QUI COMPTE : un lien de site… » (7 cas `%XX` + un chemin `%20` accepté) ; mutation : retirer la comparaison rougit le test |
| 2 | mineur (tests) | corrigé : le test des cartes porte un bien `site: ['ofurofutari.fr']`, attendu `['', '']` | « les cartes des biens… » ; mutation : `x.site \|\| ''` rougit |

**Ce que la mutation a aussi montré** : retirer désormais la garde ASCII
laisse les tests verts — la comparaison du nom d'hôte refuse aussi tous les cas
Unicode du constat 1 de la review 1. La garde ASCII reste, en défense en
profondeur (elle refuse aussi l'Unicode du chemin, sans enjeu de sécurité) ;
c'est la comparaison qui porte la règle.


---

## 5. Commit D22 — un QR par logement (review 1 de ce commit)

Décision de Thierry du 1er décembre 2026, en recette d'A1-bis (spec D22,
§15 bis). Commit `b9e2aed231067a801e78975e396f4dedb3f6dc69` sur la branche
`bons-cadeaux-lien-site`. **Il touche l'envoi au voyageur** (l'e-mail à
l'acheteur) : droit à une review de plus, limitée aux correctifs, et c'est la
dernière.

### 5.1 Le brief, tel qu'envoyé

```
Tu fais la review de code d'un commit du dépôt HôteSmart. LECTURE SEULE : tu ne modifies aucun fichier du dépôt, tu ne commites rien, tu ne pousses rien, tu ne fais aucun checkout.

ARBRE À LIRE, ET AUCUN AUTRE : /home/claude/hotesmart-lien-site (worktree git). Ne sors pas de cet arbre ; n'ouvre pas /home/claude/hotesmart (clone principal, autre branche).
BRANCHE : bons-cadeaux-lien-site
PLAGE EXACTE : 64ebe5ce24ebc8ad11e94fc2c9157241ef140b77..b9e2aed231067a801e78975e396f4dedb3f6dc69
Commence par : cd /home/claude/hotesmart-lien-site && git rev-parse HEAD && git diff --name-only 64ebe5ce24ebc8ad11e94fc2c9157241ef140b77..b9e2aed231067a801e78975e396f4dedb3f6dc69
Le HEAD doit être b9e2aed231067a801e78975e396f4dedb3f6dc69 ; sinon arrête-toi et dis-le.

CE QUE FAIT LE COMMIT (spec : docs/specs/spec-bons-cadeaux.md D22 et §15 bis ; KB : docs/kb/bons-cadeaux.md) : sur le bon cadeau imprimable (pages/bon.html, page publique sans authentification, A4 paysage), le QR unique vers la page « Utiliser mon bon » devient : un QR PAR LOGEMENT, qui mène au site du logement (`site_url`, URL https sûre bâtie côté serveur par urlDuSite, déjà relue), et un petit QR « Infos et conditions » vers « Utiliser mon bon ». Les SVG sont dessinés par le serveur (api/bon-public.js, lecture du bon, bibliothèque qrcode). Les libellés et la première étape « Comment réserver » de l'e-mail à l'acheteur changent (lib/bons-cadeaux/contenu.js), en FR/ES/EN. Ce lot touche l'ENVOI AU VOYAGEUR (l'e-mail).

CE QUE JE VEUX QUE TU CHERCHES, par ordre d'importance :
1. Sécurité : un QR ou un SVG peut-il mener ailleurs que vers site_url https, ou injecter du HTML/du script dans la page (innerHTML d'un SVG) ? La page peut-elle afficher un QR pour un logement sans site_url https ? Le serveur peut-il dessiner un QR depuis autre chose que site_url ?
2. Régressions : l'e-mail (texte, échappement, les trois langues), la lecture du bon (bon annulé, logement sans site, erreur de qrcode), la mise en page imprimée (une seule page A4 ; le bon a une hauteur fixe de 794 px et overflow hidden), le libellé `scanner` retiré : reste-t-il un consommateur ?
3. Les tests : prouvent-ils ce qu'ils annoncent ? Un test neuf qui passerait contre le code d'avant (64ebe5ce), ou pour une mauvaise raison ?
4. Le reste (mineur) en quelques lignes.

Tu peux lancer : node --test tests/bons-cadeaux-pages.test.js tests/bons-cadeaux-regles.test.js tests/bons-cadeaux-public.test.js (node_modules est un lien symbolique présent). Google Chrome sans écran est disponible (/usr/bin/google-chrome, et playwright en Python) si tu veux mesurer la mise en page ; travaille alors hors de l'arbre (copie par git archive dans /tmp).

FORMAT, en français :
- Première ligne : « Arbre lu : <chemin> — HEAD : <sha complet> — plage : <base>..<sha> ».
- Chaque constat : numéro, gravité (sécurité / important / mineur), fichier:ligne, ce qui ne va pas, scénario concret, correction proposée. Chaque fichier cité doit appartenir au git diff --name-only ci-dessus ; sinon dis-le explicitement.
- Si tu ne trouves rien d'un type, dis-le.

AVANT DE RÉPONDRE, écris ton rapport complet, tel quel, dans /home/claude/reviews-hors-arbre/review-bons-cadeaux-d22.md (hors du dépôt). Ta réponse finale reprend le même texte.
```

### 5.2 Fichiers cités, contre `git diff --name-only 64ebe5ce..b9e2aed2` (8 fichiers)

Le rapport dit avoir lu `/home/claude/hotesmart-lien-site` à
`b9e2aed231067a801e78975e396f4dedb3f6dc69`. Ses constats citent
`pages/bon.html`, `lib/bons-cadeaux/contenu.js`, `api/bon-public.js`,
`docs/specs/spec-bons-cadeaux.md` et `tests/bons-cadeaux-pages.test.js` — tous
dans le diff. Hors diff, nommés par le rapport lui-même : `pages/utiliser.html`
(constat 1, la phrase d'attente) et `docs/recette/recette-bons-cadeaux-a1.md`
(§5 du rapport).

### 5.3 Le rapport, tel que rendu

Arbre lu : /home/claude/hotesmart-lien-site — HEAD : b9e2aed231067a801e78975e396f4dedb3f6dc69 — plage : 64ebe5ce24ebc8ad11e94fc2c9157241ef140b77..b9e2aed231067a801e78975e396f4dedb3f6dc69

Fichiers du diff (git diff --name-only) : api/bon-public.js, docs/kb/bons-cadeaux.md, docs/specs/spec-bons-cadeaux.md, lib/bons-cadeaux/contenu.js, pages/bon.html, tests/bons-cadeaux-pages.test.js, tests/bons-cadeaux-public.test.js, tests/bons-cadeaux-regles.test.js. Lecture seule : rien n'a été modifié dans l'arbre. Mesures et mutations faites sur des copies `git archive` dans /tmp/review-d22.

## 1. Sécurité

Aucun constat.
- Le serveur ne dessine un QR que depuis `contenu.url_utiliser` et `b.site_url` (api/bon-public.js:304-307). `site_url` sort uniquement de `urlDuSite` (contenu.js:201), et rien ne le réécrit entre `cartesDesBiens` et le dessin.
- La page n'affiche un QR de logement que si `x.site` est présent, si `site_url` commence par `https://` et si `qr_svg` a la forme d'un SVG (bon.html:156 et 166). Un logement sans `site_url` https n'a donc jamais de QR, même si un SVG arrive.
- Le SVG de `qrcode` ne contient aucune donnée d'entrée : seulement des `<path>` avec des coordonnées numériques (node_modules/qrcode/lib/renderer/svg-tag.js). L'`aria-label` est posé par `setAttribute`.
- Mutations faites hors de l'arbre : sans la garde https (M1), sans la garde de forme SVG (M2), ou avec un QR dessiné depuis le texte `site` (M3), un test passe au rouge chaque fois.

## 2. Constats

**1. Important (argent du voyageur ; une décision produit est attendue) — pages/bon.html:170, lib/bons-cadeaux/contenu.js:37/71/101 (`scanner_bien`) et :51/85/115 (`email_etapes[0]`) ; garde concernée : api/bon-public.js:38 ; règle : docs/specs/spec-bons-cadeaux.md §4.4 (l. 308-313).**
Le QR de chaque logement s'intitule « Réserver ce logement ». Il mène au site, puis au moteur. Or le moteur n'accepte pas encore le code : B1 n'est pas livré, `RESERVATION_PAR_BON_OUVERTE = false` et `redeem_opens_on` vaut 2026-12-18. Le §4.4 dit pourtant qu'on ne montre « **jamais** un lien de réservation tant que le moteur n'accepte pas le code : le bénéficiaire paierait le plein prix ». Avant ce commit, le seul QR menait à « Utiliser mon bon ». Cette page affiche « La réservation en ligne avec votre bon ouvre le … » (pages/utiliser.html:72 et 127-128 ; fichier **hors du diff**). Avec D22, le chemin principal du bon contourne ce filet, et l'étape 1 de l'e-mail aussi.
Scénario : un bon acheté le 3 décembre, valable dès l'achat (D18), est offert aussitôt. Le 10 décembre, le bénéficiaire scanne « Réserver ce logement » et arrive sur coeurdevie65.com/la-bulle, puis dans le moteur. Il n'y a pas de case « carte cadeau » avant B1, donc il paie le plein prix et son code ne sert pas. De plus, un bon imprimé garde son libellé pour toujours.
Le §15 bis ne parle pas de cette période entre la mise en production de D22 et celle de B1.
Correction : c'est à Thierry de trancher (règle 7). Options :
- (a) un libellé neutre sur le QR du logement (« Découvrir ce logement » / « Ver este alojamiento » / « Discover this place »), juste avant comme après B1 ;
- (b) tant que la réservation par bon est fermée, porter sur le bon la phrase d'attente de « Utiliser mon bon », depuis contenu.js. `lire` devrait alors renvoyer `ouverte` et `ouvre_le` ;
- (c) garder D22 hors production jusqu'à B1 ;
- (d) accepter ce risque par écrit dans la spec.
Pour l'e-mail, l'étape 1 devrait renvoyer d'abord au lien « Utiliser mon bon » tant que B1 n'est pas en production.

**2. Mineur — pages/bon.html:166 (et :178, ligne d'avant ce lot).**
`/^<svg[\s>]/` vérifie la forme du texte, mais ne le nettoie pas : `<svg onload=…>` passerait par `innerHTML`. Ce n'est pas exploitable, puisque le SVG vient de notre serveur. C'est la même confiance que la ligne 178, qui n'a aucun contrôle. Le message du test « aucun HTML injecté à la place du SVG » ne couvre que les chaînes qui ne commencent pas par `<svg`.
Correction possible : afficher les deux QR par `<img src="data:image/svg+xml,…">`, où aucun script ne s'exécute. On peut aussi en rester là, en connaissance de cause.

**3. Mineur (test) — tests/bons-cadeaux-pages.test.js:233-257.**
Le test compte les QR, mais ne vérifie pas que chacun est dans la carte de SON logement. Deux mutations faites hors de l'arbre passent toute la suite :
- M4 : le QR du 2e logement est placé dans la 1re carte ;
- M5 : l'`aria-label` du 1er logement est mis sur tous les QR.
Correction : pour chaque `.bien` qui a un `a.site`, vérifier que l'`aria-label` de son `.qr-bien [role=img]` est égal au `href` de son `a.site`. Le cas 1 a déjà deux sites différents.

**4. Mineur — api/bon-public.js:304-309.**
Le serveur dessine un QR pour TOUS les logements, alors que la page n'en montre que deux (bon.html:147, `slice(0, 2)`). Une offre de 3 logements ou plus paie donc des QR invisibles. De plus, avec `Promise.all`, l'échec d'un seul QR de logement rendrait le bon illisible (500) au lieu de l'afficher sans ce QR. Ce cas ne peut pas arriver aujourd'hui : `site_url` fait au plus ~210 caractères, et `qrcode` en accepte 2 331 au niveau M.
Correction : rien d'obligatoire ; au plus un `slice(0, 2)` côté serveur.

**5. Mineur (impression et scan) — pages/bon.html:59-60 et 66-68.**
- QR « Infos et conditions » : version 6, 41 modules. Le jeton de l'offre est en hexadécimal minuscule, donc encodé en mode octet. À 68 px, il mesure 18 mm, soit 0,44 mm par module.
- QR des logements : versions 2 et 3, à 84 px = 22 mm, soit 0,77 à 0,89 mm par module.
- Avec `margin: 0`, la phrase sous chaque QR est à 6 px. C'est moins que la zone blanche de 4 modules (6,6 px pour le QR d'infos, 11,6 à 13,4 px pour ceux des logements).

Le scan sera probablement bon, mais il faut le vérifier en recette : un bon imprimé chez soi, scanné au téléphone, les trois QR. En cas de doute, il y a de la place : `.bas` mesure 154 px contre 170 avant. On peut passer l'écart à 8 px et 14 px, ou le QR d'infos à 72-76 px.

**6. Mineur (texte de l'e-mail) — lib/bons-cadeaux/contenu.js:51-52 (et ES/EN).**
L'étape 1 (« Scannez … le QR code du logement choisi ») est suivie de l'étape 2 (« Choisissez votre logement et vos dates »), qui la répète en partie. Le lien de l'e-mail s'appelle toujours « Réserver avec ce bon » (`email_reserver_lien`, inchangé), alors que la page vers laquelle il mène s'appelle désormais « Infos et conditions » sur le bon. Un logement sans `site_url` n'a pas de QR ; le « ou ouvrez le lien ci-dessous » couvre ce cas. Ces textes sont à faire valider par Thierry dans les trois langues (§12.1), à trancher avec le constat 1.

## 3. Régressions : rien trouvé

- `scanner` : plus aucun consommateur dans tout l'arbre (grep). Les seules mentions sont les nouveaux tests, qui vérifient son absence.
- E-mail : les étapes passent toujours par `esc()`. Les nouvelles clés existent en FR, ES et EN. Les trois langues ont les mêmes clés ; seuls `hote_*` sont en français seul, et c'est voulu.
- Lecture du bon : un bon annulé répond avant tout dessin de QR (inchangé). Un logement sans site ou avec un site douteux reçoit `''` (testé).
- Mise en page mesurée dans Chrome sans écran, à l'écran et en mode impression, PDF compris :
  - FR, ES et EN, textes courts : 1 page, `scrollHeight` = `clientHeight` = 794. `.bas` mesure 154 px (151 en EN), contre 170 px avant.
  - Textes de l'acheteur à leur longueur maximale, bon réel : 794 = 794.
  - Seul le bon de TEST (bandeau) avec ces textes maximaux dépasse. Il dépassait déjà avant ce commit, et davantage : conditions coupées de 3 px maintenant, de 20 px avant. Ce n'est pas une régression.
- Les tailles de SVG annoncées dans la spec (1 139 et 1 572 octets) sont exactes.

## 4. Tests

- `node --test` sur les trois fichiers : 42 verts, 0 rouge.
- Contre-épreuve (code de 64ebe5ce, tests de la tête, copie `git archive` dans /tmp) : les **3 tests neufs rougissent**, et les 39 autres restent verts. Aucun test neuf ne passe donc contre le code d'avant.
- Mutations M1, M2 et M3 : chacune est attrapée. M4 et M5 ne le sont pas (constat 3).

## 5. Hors diff (signalé, non constaté dans le diff)

- docs/recette/recette-bons-cadeaux-a1.md:132 (fichier **hors du diff**) dit encore « scanner le QR » au singulier. La recette de D22 doit scanner les trois QR.

### 5.4 Sort des 6 constats

| n° | gravité | sort | preuve |
|---|---|---|---|
| 1 | important (argent du voyageur) | **tranché par Thierry** (1er décembre, 14 h 23) : « Découvrir ce logement » / « Descubrir este alojamiento » / « Discover this place », vrai avant comme après B1. Il demande B1 **le plus vite possible** ; la date d'ouverture de l'offre suivra sa mise en production. Spec §15 bis | test « D22 : les libellés… » (trois langues) |
| 2 | mineur | corrigé : les deux QR s'affichent en `<img src="data:image/svg+xml,…">`, plus aucun `innerHTML` ; un SVG porteur de script n'est qu'une image | test des QR par logement (cas « `<svg onload>` ») ; mutation « retour à innerHTML » : 2 rouges |
| 3 | mineur (tests) | corrigé : chaque carte a SON QR, l'`aria-label` de SON site et l'image de SON SVG ; deux SVG différents dans le cas 1 | mutations M4 (QR dans la 1re carte) et M5 (même `aria-label`) : rouges |
| 4 | mineur | corrigé : le serveur ne dessine que les deux QR que le bon montre, et un QR qui échoue laisse le logement sans QR (`.catch`), le bon reste lisible | test serveur (3e logement sans QR) ; mutation « sans limite » : rouge |
| 5 | mineur (impression) | corrigé : QR d'informations à 72 px, écart QR / phrase à 12 px (logements) et 10 px (informations). Mesuré : une page A4, rien ne déborde. **Scan des trois QR sur un bon imprimé : à la recette** | rendu en navigateur sans écran |
| 6 | mineur (texte) | **tranché par Thierry** (« aligner ») : étape 2 « Choisissez vos dates. », lien « Infos et conditions », en FR/ES/EN | test « D22 : les libellés… » |

### 5.5 Review 2 de D22 — limitée aux correctifs, et dernière

Review de plus au titre de l'envoi au voyageur (exception du 27 octobre
2026), limitée à `b9e2aed2..1d5b5fd6`. C'est la dernière : ce qu'elle trouve
se corrige sans nouvelle review.

#### Le brief, tel qu'envoyé

```
Tu fais la DERNIÈRE review d'un commit du dépôt HôteSmart, LIMITÉE AU DIFF DES CORRECTIFS (le commit touche l'envoi au voyageur, qui a droit à cette review de plus, et c'est la dernière). LECTURE SEULE : tu ne modifies aucun fichier du dépôt, tu ne commites rien, tu ne pousses rien, tu ne fais aucun checkout.

ARBRE À LIRE, ET AUCUN AUTRE : /home/claude/hotesmart-lien-site (worktree git). Ne sors pas de cet arbre ; n'ouvre pas /home/claude/hotesmart (clone principal, autre branche).
BRANCHE : bons-cadeaux-lien-site
PLAGE EXACTE À RELIRE : b9e2aed231067a801e78975e396f4dedb3f6dc69..1d5b5fd6ee6bab19d1b75c351de61571dc355f78
Commence par : cd /home/claude/hotesmart-lien-site && git rev-parse HEAD && git diff --name-only b9e2aed231067a801e78975e396f4dedb3f6dc69..1d5b5fd6ee6bab19d1b75c351de61571dc355f78
Le HEAD doit être 1d5b5fd6ee6bab19d1b75c351de61571dc355f78 ; sinon arrête-toi et dis-le.

CONTEXTE : le commit b9e2aed2 met sur le bon cadeau imprimable (pages/bon.html) un QR par logement vers son site (`site_url`, https sûr, bâti côté serveur) et un petit QR « Infos et conditions » ; il change des libellés et l'e-mail à l'acheteur (lib/bons-cadeaux/contenu.js), et la lecture du bon dessine les SVG (api/bon-public.js). Une review a rendu 6 constats ; son rapport et le sort de chacun sont dans docs/recette/reviews-bons-cadeaux-a1.md §5. Le commit 1d5b5fd6 les corrige : libellé « Découvrir ce logement » et e-mail aligné (décisions du product owner), QR affichés en <img src="data:image/svg+xml,…"> au lieu d'innerHTML, test qui lie chaque QR à sa carte, deux QR de logement au plus côté serveur avec .catch, tailles et écarts des QR.

CE QUE TU CHERCHES, dans CE DIFF SEULEMENT :
1. Les correctifs ferment-ils ce qu'ils annoncent ? En particulier : reste-t-il un chemin où un SVG ou du HTML entre dans le DOM ; l'image data: s'affiche-t-elle et s'imprime-t-elle (tu peux mesurer avec Google Chrome sans écran, /usr/bin/google-chrome et playwright en Python, sur une copie git archive dans /tmp) ; le .catch peut-il masquer une erreur qui devrait sonner ?
2. Un correctif a-t-il cassé autre chose (e-mail dans les trois langues, échappement, accessibilité du QR, mise en page sur une page A4) ?
3. Les tests ajoutés ou modifiés prouvent-ils ce qu'ils disent ?
Ne rouvre pas le reste du lot.

Tu peux lancer : node --test tests/bons-cadeaux-pages.test.js tests/bons-cadeaux-regles.test.js tests/bons-cadeaux-public.test.js (node_modules est un lien symbolique présent).

FORMAT, en français :
- Première ligne : « Arbre lu : <chemin> — HEAD : <sha complet> — plage : <base>..<sha> ».
- Chaque constat : numéro, gravité (sécurité / important / mineur), fichier:ligne, ce qui ne va pas, scénario concret, correction proposée. Chaque fichier cité doit appartenir au git diff --name-only ci-dessus ; sinon dis-le explicitement.
- Si tu ne trouves rien, dis-le.

AVANT DE RÉPONDRE, écris ton rapport complet, tel quel, dans /home/claude/reviews-hors-arbre/review2-bons-cadeaux-d22.md (hors du dépôt). Ta réponse finale reprend le même texte.
```

#### Fichiers cités, contre `git diff --name-only b9e2aed2..1d5b5fd6` (8 fichiers)

Le rapport dit avoir lu `/home/claude/hotesmart-lien-site` à
`1d5b5fd6ee6bab19d1b75c351de61571dc355f78`. Ses constats citent
`api/bon-public.js`, `docs/recette/reviews-bons-cadeaux-a1.md`,
`tests/bons-cadeaux-pages.test.js`, `lib/bons-cadeaux/contenu.js` et
`docs/specs/spec-bons-cadeaux.md` — tous dans le diff. Hors diff, nommé par le
rapport lui-même : `vercel.json` (lu pour la CSP, aucun constat).

#### Le rapport, tel que rendu

Arbre lu : /home/claude/hotesmart-lien-site — HEAD : 1d5b5fd6ee6bab19d1b75c351de61571dc355f78 — plage : b9e2aed231067a801e78975e396f4dedb3f6dc69..1d5b5fd6ee6bab19d1b75c351de61571dc355f78

Fichiers du diff (git diff --name-only) : api/bon-public.js, docs/recette/reviews-bons-cadeaux-a1.md, docs/specs/spec-bons-cadeaux.md, lib/bons-cadeaux/contenu.js, pages/bon.html, tests/bons-cadeaux-pages.test.js, tests/bons-cadeaux-public.test.js, tests/bons-cadeaux-regles.test.js.
Lecture seule : rien n'a été modifié dans l'arbre (`git status --short` vide). Mesures et mutations faites sur des copies `git archive` dans /tmp/rv2-d22. Le rendu vient du vrai handler `api/bon-public.js` (action `lire`, base double), affiché dans Google Chrome sans écran.

## Sécurité : aucun constat

- Plus aucun SVG ni HTML n'entre dans le DOM. Les deux QR passent par `imageQr` (pages/bon.html:130-135) : un `<img>` créé par `createElement`, avec un `src` en `data:` encodé par `encodeURIComponent`. Il ne reste aucun `innerHTML` dans la page.
- Mesuré dans Chrome : `#bon svg:not(.deco)` = 0. Dans jsdom, le cas `<svg onload><script>` ne produit qu'une image. Un SVG affiché dans un `<img>` n'exécute aucun script.
- Aucune CSP ne bloque `data:` sur `/bon` (vercel.json, hors du diff : aucun en-tête sur cette route).

## Ce qui est vérifié et tient

**Affichage et impression.** Le bon a été rendu en FR, ES et EN, ainsi qu'en bon de TEST, avec des sites de 187 caractères et avec un seul logement. Dans tous les cas :
- les 3 images sont chargées (`naturalWidth` 150, `complete`) ;
- la hauteur du bon reste 794 = 794 et rien ne déborde ;
- le PDF fait **1 page A4** (`pdfinfo`).

**Les QR se lisent et mènent au bon endroit.** Décodés par OpenCV, à l'écran puis sur le PDF rasterisé à 300 dpi, chacun dans sa carte :
- carte Ofuro → `https://ofurofutari.fr/` ;
- carte La bulle → `https://coeurdevie65.com/la-bulle` ;
- petit QR → `url_utiliser`.

**Accessibilité.** Dans l'arbre d'accessibilité de Chrome, chaque QR est un seul `img` nommé par son URL. Le `<img alt="">` interne n'apparaît pas en double.

**E-mail dans les trois langues.** Les étapes 1, 2 et 3 sont correctes. Le lien « Infos et conditions » / « Información y condiciones » / « Information and terms » mène à `url_utiliser`. L'échappement tient (`Léa <b>` devient `Léa &lt;b&gt;`). Plus aucun consommateur de l'ancien libellé.

**Limite côté serveur.** Les deux premiers logements, et eux seuls, reçoivent un QR. C'est le même ordre que le `slice(0, 2)` de la page.

**Ce que le `.catch` ne masque pas.** Une panne générale de `qrcode` (bibliothèque cassée, mauvaises options) fait toujours échouer le petit QR, qui n'a pas de `.catch`. La lecture rend alors 500, et l'erreur est journalisée.

**Tests.**
- Les trois fichiers : 42 verts, 0 rouge.
- Contre-épreuve (tests de la tête, code de b9e2aed2) : 4 rouges. Chaque test modifié rougit contre le code d'avant.
- Mutations attrapées :
  - petit QR repassé en `innerHTML` : 2 rouges ;
  - QR de logement en `innerHTML` : 1 rouge ;
  - QR placé dans la 1re carte : rouge ;
  - même `aria-label` sur tous les QR : rouge ;
  - même image sur tous les QR : rouge ;
  - `role` retiré : rouge ;
  - limite portée à 3 : rouge ;
  - ancien libellé du lien en ES : rouge.

## Constats

**1. Mineur — api/bon-public.js:311 (`.catch(() => '')`) ; preuve annoncée : docs/recette/reviews-bons-cadeaux-a1.md:858.**
Le `.catch` garde le bon lisible, comme annoncé, mais il avale l'échec **sans aucune trace**. Aucun test ne le prouve non plus.

Mesuré en simulant `qrcode.toString` en échec pour le site d'Ofuro :
- avec le `.catch` : réponse 200, Ofuro sans QR, journal **vide** ;
- sans le `.catch` : 500, et `[bon-public] lecture du bon Data too long` est journalisé.

Mutation « retirer le `.catch` » : **42/42 verts**. Or le §5.4 cite comme preuve « test serveur (3e logement sans QR) », qui ne prouve que la limite.

Scénario, presque impossible aujourd'hui (`site_url` fait au plus ~210 caractères ; `qrcode` en accepte 2 331 au niveau M) : un QR échoue au moment où l'acheteur imprime. Le bon papier sort sans le QR de ce logement, et personne ne le sait.

Correction :
- `.catch(e => { console.error('[bon-public] QR du logement', i, sansSecrets(e.message)); return '' })` ;
- un test avec un `qrcode` double qui rejette pour un seul site. Il attend : 200, `''` pour ce logement, le QR de l'autre logement présent, une ligne de journal.

**2. Mineur (test) — tests/bons-cadeaux-pages.test.js:234 et :267.**
Le test prouve que l'image est le SVG de CE logement. Il ne prouve pas que l'URL `data:` est bien formée : le SVG de test ne contient ni `#` ni `%`.

Mutation : `'data:image/svg+xml;utf8,' + svg`, sans encodage :
- la suite reste à **42/42 verts** ;
- dans Chrome, **les trois QR sont des images cassées** (`naturalWidth` 0). Le vrai SVG du serveur contient `stroke="#1B2340"`, et ce `#` ouvre le fragment de l'URL.

Le code de la tête est juste (mesuré) : seule la preuve manque.

Correction :
- un SVG de test qui porte `stroke="#1B2340"`, comme le vrai ;
- à la ligne 267, vérifier `src === 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(c.qr_svg)`, ou au moins `!src.includes('#')`.

**3. Mineur (traçabilité d'une décision) — docs/recette/reviews-bons-cadeaux-a1.md:855 ; texte en cause : lib/bons-cadeaux/contenu.js:51, :85, :115.**
Le constat 1 de la review 1 portait aussi sur l'e-mail : « l'étape 1 devrait renvoyer d'abord au lien « Utiliser mon bon » tant que B1 n'est pas en production ». Le sort du §5.4 ne parle que du libellé du QR.

Or l'étape 1 envoie toujours d'abord au QR du logement, donc au site. Avant B1, l'étape 3 (« Entrez votre code au moment de payer ») n'est pas possible.

La spec (docs/specs/spec-bons-cadeaux.md:946) range ce texte sous la décision « aligner ». Si Thierry l'a validé en connaissant ce risque d'avant B1, il n'y a rien à coder : il suffit d'écrire ce sort en une ligne au §5.4. Sinon, la décision lui revient.

## Rien d'autre

Pas de régression trouvée dans le diff des correctifs :
- e-mail dans les trois langues, échappement ;
- accessibilité des QR ;
- mise en page A4, à l'écran et à l'impression.

#### Sort des 3 constats — corrigés sans nouvelle review

| n° | gravité | sort | preuve |
|---|---|---|---|
| 1 | mineur | corrigé : l'échec d'un QR de logement se journalise (`[bon-public] QR du logement <i> <message>`, `sansSecrets`) ; le bon reste lisible | test « un QR de logement en échec… » (double de `qrcode` qui rejette un seul site) ; mutations « sans .catch » et « catch muet » : rouges |
| 2 | mineur (test) | corrigé : le SVG de test porte `stroke="#1B2340"` comme le vrai, et l'`src` est comparée à l'URL `data:` **encodée** | mutation « data: non encodée » : rouge |
| 3 | mineur (décision) | **tranché par Thierry** (1er décembre, 16 h 37), option 2 « laisser tel quel » : avant B1, l'e-mail dit de réserver sur le site du logement et d'entrer le code au paiement, ce qui n'est pas encore possible ; Thierry choisit de ne pas ajouter la phrase d'attente et de compter sur B1 **le plus vite possible**. Risque accepté, écrit en spec §15 bis | — |


---

## 6. Commit D23 — « carte cadeau » partout où on le lit (review 1 de ce commit)

Décision de Thierry du 1er décembre 2026 (spec D23, §15 ter). Commit
`920620bcaf11a4e8ee1a54dbc061077c823334bc`. Il touche l'envoi au voyageur
(l'e-mail à l'acheteur). **Aucun constat de sécurité** : les correctifs
suivent sans nouvelle review.

### 6.1 Le brief, tel qu'envoyé

```
Tu fais la review de code d'un commit du dépôt HôteSmart. LECTURE SEULE : tu ne modifies aucun fichier du dépôt, tu ne commites rien, tu ne pousses rien, tu ne fais aucun checkout.

ARBRE À LIRE, ET AUCUN AUTRE : /home/claude/hotesmart-lien-site (worktree git). Ne sors pas de cet arbre ; n'ouvre pas /home/claude/hotesmart (clone principal, autre branche).
BRANCHE : bons-cadeaux-lien-site
PLAGE EXACTE : acf718c637b9a80ff4017ac22e41f5ff09abf0ae..920620bcaf11a4e8ee1a54dbc061077c823334bc
Commence par : cd /home/claude/hotesmart-lien-site && git rev-parse HEAD && git diff --name-only acf718c637b9a80ff4017ac22e41f5ff09abf0ae..920620bcaf11a4e8ee1a54dbc061077c823334bc
Le HEAD doit être 920620bcaf11a4e8ee1a54dbc061077c823334bc ; sinon arrête-toi et dis-le.

CE QUE FAIT LE COMMIT (spec : docs/specs/spec-bons-cadeaux.md D23 et §15 ter) : décision du product owner, tout texte FRANÇAIS montré à l'acheteur, au bénéficiaire ou à l'hôte dit « carte cadeau » au lieu de « bon cadeau », au féminin (« Cette carte a été annulée »). Fichiers : lib/bons-cadeaux/contenu.js (libellés, e-mail à l'acheteur et à l'hôte, nom du produit Stripe via bon_cadeau), pages/offrir.html, pages/bon.html, pages/utiliser.html (dictionnaires FR, titres), lib/founder-notify.js (libellés des alertes du module), tests. Ne changent volontairement pas : les URL /bon et /utiliser, les noms du code et de la base, les docs techniques, les détails techniques des alertes. Le commit touche l'ENVOI AU VOYAGEUR (l'e-mail à l'acheteur).

CE QUE JE VEUX QUE TU CHERCHES, par ordre d'importance :
1. Un texte visible par un humain (acheteur, bénéficiaire, hôte), en français, qui dit encore « bon » au sens de l'objet, dans les fichiers du diff ou dans un fichier HORS diff que ces écrans ou e-mails affichent (signale-le alors explicitement comme hors diff). Pense au nom du produit Stripe, aux messages d'erreur rendus par l'API et affichés, au texte de l'e-mail, aux alertes.
2. Les accords au féminin : une phrase devenue fausse (« le carte », « il », « envoyé » pour la carte…) ; un sens changé.
3. Une régression : une clé de dictionnaire renommée par erreur, un test qui passe pour une mauvaise raison, une URL ou un identifiant changé alors qu'il ne devait pas l'être, un échappement cassé (apostrophes, guillemets dans les chaînes JS).
4. Le test qui balaie les textes (tests/bons-cadeaux-regles.test.js, dernier test) : couvre-t-il vraiment ce qu'il annonce ? Peut-il passer à vide ?

Tu peux lancer : node --test tests/bons-cadeaux-pages.test.js tests/bons-cadeaux-regles.test.js tests/bons-cadeaux-public.test.js tests/bons-cadeaux-webhook.test.js (node_modules est un lien symbolique présent).

FORMAT, en français :
- Première ligne : « Arbre lu : <chemin> — HEAD : <sha complet> — plage : <base>..<sha> ».
- Chaque constat : numéro, gravité (sécurité / important / mineur), fichier:ligne, ce qui ne va pas, scénario concret, correction proposée. Chaque fichier cité doit appartenir au git diff --name-only ci-dessus ; sinon dis-le explicitement.
- Si tu ne trouves rien d'un type, dis-le.

AVANT DE RÉPONDRE, écris ton rapport complet, tel quel, dans /home/claude/reviews-hors-arbre/review-cartes-cadeaux-d23.md (hors du dépôt). Ta réponse finale reprend le même texte.
```

### 6.2 Fichiers cités, contre `git diff --name-only acf718c6..920620bc` (10 fichiers)

Le rapport dit avoir lu `/home/claude/hotesmart-lien-site` à
`920620bcaf11a4e8ee1a54dbc061077c823334bc`. Ses constats citent
`lib/founder-notify.js`, `lib/bons-cadeaux/contenu.js`, `pages/offrir.html`,
`docs/specs/spec-bons-cadeaux.md` et `tests/bons-cadeaux-regles.test.js` —
tous dans le diff. Hors diff, nommés et signalés comme tels par le rapport :
`lib/bons-cadeaux/webhook.js` et `api/book-webhook.js` (constat 3),
`api/bon-public.js` (constat 4 b) et `api/ecran/aujourdhui.js` (lu).

### 6.3 Le rapport, tel que rendu

Arbre lu : /home/claude/hotesmart-lien-site — HEAD : 920620bcaf11a4e8ee1a54dbc061077c823334bc — plage : acf718c637b9a80ff4017ac22e41f5ff09abf0ae..920620bcaf11a4e8ee1a54dbc061077c823334bc

Fichiers du diff (git diff --name-only) : docs/kb/bons-cadeaux.md, docs/specs/spec-bons-cadeaux.md, lib/bons-cadeaux/contenu.js, lib/founder-notify.js, pages/bon.html, pages/offrir.html, pages/utiliser.html, tests/bons-cadeaux-pages.test.js, tests/bons-cadeaux-regles.test.js, tests/bons-cadeaux-webhook.test.js.

Mesures faites :
- 4 fichiers de tests demandés : 77 tests, 77 verts.
- `node -c` sur lib/founder-notify.js et lib/bons-cadeaux/contenu.js : OK. `git diff --check` : rien.
- Contre-épreuve du nouveau test de balayage : `git archive` de acf718c6 dans /tmp (hors de l'arbre, supprimé ensuite) + le nouveau fichier de test → le test ROUGIT, avec 36 textes fautifs (11 libellés de contenu.js, 3 titres d'onglet, 8 textes d'offrir, 1 de bon, 3 d'utiliser, 10 alertes). Il rougit donc pour la bonne raison.

AUCUN CONSTAT DE SÉCURITÉ.

## Constats

### 1. mineur — lib/founder-notify.js:115 — sens changé : « paiement de carte »
`bon_module_indisponible` dit maintenant « CARTES CADEAUX EN PANNE — paiement de carte non traité, Stripe rejouera ». En français, « paiement de carte » se lit « paiement par carte bancaire ».
Scénario : le SMS de nuit arrive. Thierry lit « paiement de carte non traité » et pense à une panne générale des paiements par carte (Stripe, moteur de réservation). En réalité, c'est l'achat d'une carte cadeau qui attend que Stripe le rejoue.
Correction : « CARTES CADEAUX EN PANNE — paiement d'une carte cadeau non traité, Stripe rejouera ».

### 2. mineur — lib/bons-cadeaux/contenu.js:76 et :106, pages/offrir.html:159 — l'espagnol et l'anglais disent encore « bono » ou « voucher » ; la spec affirme le contraire
Ce n'est pas du français, donc c'est hors du périmètre de D23. Mais le §15 ter de docs/specs/spec-bons-cadeaux.md (dans le diff) affirme : « l'espagnol et l'anglais disaient déjà « tarjeta regalo » et « gift card » ». C'est inexact pour trois textes :
- ES `test` : « BONO DE PRUEBA — pagado en modo de prueba… »
- EN `test` : « TEST VOUCHER — paid in test mode… »
- EN `mode_test` d'offrir.html : « …a voucher bought here has no value. »

Scénario : un acheteur anglophone sur une offre en mode test lit « Gift card » en en-tête, puis « TEST VOUCHER » sur la carte et « voucher » sur la page d'achat. Ces textes ne se voient qu'en mode test, donc l'impact est faible.
Correction, au choix de Thierry (décision produit) :
- aligner les trois textes : ES « TARJETA DE PRUEBA — pagada en modo de prueba, no tiene ningún valor. », EN « TEST GIFT CARD — paid in test mode, it has no value. » et « …a gift card bought here has no value. » ;
- ou corriger la phrase du §15 ter.

### 3. mineur, HORS DIFF (exclusion voulue par D23) — lib/bons-cadeaux/webhook.js:109-110, 126-127, 156-157, 165-166, 175, 239-240, 321, 328, 363, 411, 428, 529, 541 ; api/book-webhook.js:155, 174 — les détails des alertes disent encore « bon »
Exemples : « Bon payé (…) mais offre introuvable… AUCUN bon créé : rembourser ou créer le bon à la main. »
D23 exclut ces « détails techniques des alertes ». Ce constat ne demande donc pas de correction. Il signale seulement l'effet : le même SMS ou e-mail fondateur porte un objet « CARTE CADEAU PAYÉE SANS CARTE — … aucune carte créée » et un corps « AUCUN bon créé ».
Destinataire vérifié : ces alertes partent au fondateur (FOUNDER_PHONE / FOUNDER_EMAIL de lib/founder-notify.js). Aucun type `bon_*` n'est affiché à l'hôte dans l'appli : `TYPES_ALARME` d'api/ecran/aujourdhui.js:429 n'en contient aucun.
Le commentaire du test (« les alertes envoyées à l'hôte ») est donc inexact : il s'agit d'alertes fondateur.

### 4. mineur — tests/bons-cadeaux-regles.test.js:233-261 — le balayage couvre moins que son titre (« aucun texte français visible »)
Aujourd'hui, aucun de ces textes ne dit « bon » : je l'ai vérifié à la main. Il n'y a donc pas de défaut présent, mais la garde ne protège pas ces textes contre un ajout futur. Textes hors balayage :
- a) les textes en dur de l'e-mail à l'hôte, `emailHote` (lib/bons-cadeaux/contenu.js:301-307) : « Offre », « Montant », « Acheteur », « Pour », « Valable », « Code », « se terminant par », « Aucun argent n'a été encaissé. » ;
- b) le nom du produit Stripe, bâti dans api/bon-public.js:251-252 (HORS DIFF). Le test vérifie `libelles('fr').bon_cadeau`, mais rien ne vérifie que la Session Stripe l'utilise : tests/bons-cadeaux-public.test.js:134 ne contrôle que l'absence de « HoteSmart » ;
- c) le HTML statique des trois pages (nœuds de texte, attributs `aria-label`, `alt`), en dehors du `<title>`.

Correction :
- ajouter au balayage `K.emailHote({ bon, offre })`, sujet et html débarrassé des balises ;
- dans tests/bons-cadeaux-public.test.js, vérifier que `product_data.name` vaut `Carte cadeau « <titre> »`.

### 5. mineur — tests/bons-cadeaux-regles.test.js:247-248 et 258 — le garde-fou anti-vide est global, donc une page peut sortir du balayage sans rougir
Le test lit aujourd'hui 111 textes : 28 de contenu.js, 34 d'offrir, 6 de bon, 30 d'utiliser, 10 alertes, 3 titres. Le seuil `textes.length > 60` est un total.

Le bloc `fr` est découpé par `/\bfr: \{[\s\S]*?\n\s*\}/`, qui s'arrête à la première ligne commençant par `}`. Scénario : demain, un objet imbriqué entre dans le dictionnaire FR d'offrir.html, avec son `}` seul sur sa ligne. La capture d'offrir tombe alors à quelques textes, le total reste au-dessus de 60, et le test passe vert sans lire le reste du dictionnaire. Je n'ai pas fait la mesure ; c'est la lecture de l'expression.

Sans effet : dans bon.html et utiliser.html, le bloc `fr` tient sur une ligne, donc la capture va jusqu'au `};` et lit aussi `es` et `en`. L'étiquette « fr » des fautifs est alors inexacte, sans conséquence.

Correction :
- un minimum PAR source (par exemple offrir ≥ 30, utiliser ≥ 8, bon ≥ 2, contenu ≥ 25) ;
- ou mieux : lire les dictionnaires évalués plutôt que le source. `var T` et `var ERREURS` sont des globales de script classique : le chargeur jsdom de tests/bons-cadeaux-pages.test.js les expose sur `window`, et `Object.values(window.T.fr)` donne la liste exacte.

### 6. mineur, point à vérifier hors code — lib/bons-cadeaux/contenu.js:145-149 et :243 — les textes de l'offre en base ne sont couverts ni par le commit ni par le test
`texteOffre` et `conditions: o.conditions || t.conditions(du, au)` affichent le texte de l'hôte (`gift_card_offers.content` : sous_titre, signature, conditions, descriptions des biens) sur la carte, dans l'e-mail et sur la page d'achat. Si l'offre de production « Rien que nous deux » porte un `content.fr.conditions` ou une description qui dit « bon », la carte imprimée dira encore « Bon valable du… ». D'après la KB §5, le texte documenté n'en contient pas et `conditions` est facultatif. Je n'ai pas accès à la base pour le confirmer.
Vérification proposée, en lecture seule :
```sql
select id, name
  from gift_card_offers
 where content::text ~* '\mbons?\M';
```
Aucune ligne rendue : rien à faire.

### 7. style — tests/bons-cadeaux-regles.test.js:236 — nom de constante en double, et mot interdit trop large
- `const BON = /\bbons?\b/i` masque la constante `BON` du fichier, qui est la fixture déclarée ligne 119. C'est légal, mais trompeur à la lecture. Renommer en `MOT_BON`.
- L'expression interdit aussi l'adjectif. Un texte légitime futur (« Bon séjour ! » dans l'e-mail) rougira. C'est acceptable si c'est voulu ; dans ce cas, l'écrire en commentaire.

## Par type demandé

1. Texte français visible qui dit encore « bon » au sens de l'objet : aucun dans les fichiers du diff. Hors diff, j'ai vérifié :
   - api/bon-public.js : nom du produit Stripe = `${t.bon_cadeau} « ${titre} »`, soit « Carte cadeau « … » ». Description : « Valable du … au … ». Les erreurs de l'API sont des CODES traduits par les pages, et un code inconnu retombe sur `e_defaut` ;
   - aucune page de l'appli hôte, aucun fichier `shared/i18n/*.json` et aucune page du guide ne parle de bons cadeaux ;
   - seuls restent les détails d'alertes (constat 3, exclusion voulue) et, peut-être, le contenu de l'offre en base (constat 6, à vérifier).
2. Accords au féminin : toutes les phrases modifiées sont justes (annulée, prête, Imprimez-la, la reçoit, vendue, payée, elle n'a, envoyée, proposée, achetée, si elle n'a pas servi, toujours active, la désactiver). Un sens a glissé : constat 1.
3. Régression : aucune.
   - Aucune clé de dictionnaire renommée : le diff ne touche que des valeurs.
   - URL inchangées : `/bon#` (lib/bons-cadeaux/webhook.js:359), `/utiliser/` (contenu.js:206-207), vercel.json:83-84.
   - Apostrophes : `\'` dans founder-notify.js, apostrophe typographique ’ dans les pages.
   - L'échappement de l'e-mail (`esc`) est inchangé, et le test « l'e-mail échappe… » est vert.
   - Le changement des conditions de la page d'achat (« un QR code pour réserver en ligne » → « un QR code par logement », en FR, ES et EN) dépasse le simple renommage. Il est annoncé au §15 ter (D22) : ce n'est pas une régression.
   - Deux tests passent sur une donnée qu'ils injectent eux-mêmes (tests/bons-cadeaux-pages.test.js:145 et :172 : `entete` et `test` de la fixture). Ils vérifient que la page AFFICHE ce que l'API rend, pas le libellé. C'est leur rôle. Le vrai libellé est vérifié par tests/bons-cadeaux-webhook.test.js:168 (/CARTE DE TEST/ dans l'e-mail réel) et par le balayage.
4. Le test de balayage : il rougit contre le code d'avant (36 fautifs). Il ne peut pas passer à vide de façon grossière : un `<title>` ou un bloc `fr` introuvable lève une `TypeError` ; il faut au moins 10 alertes et plus de 60 textes. Limites : constats 4 (couverture plus étroite que le titre) et 5 (garde-fou global, une page peut sortir du balayage sans rougir). Le test ne dépend d'aucune date : pas besoin de contre-épreuve à horloge décalée.

Envoi au voyageur (e-mail à l'acheteur), relu ligne à ligne : objet, titre, remerciement, bouton, étape 1, conditions, bandeau de test et préfixe [TEST]. Tous conformes.

### 6.4 Sort des 7 constats — corrigés sans nouvelle review

| n° | gravité | sort | preuve |
|---|---|---|---|
| 1 | mineur | corrigé : « paiement d'une carte cadeau non traité » | balayage |
| 2 | mineur | corrigé : « TARJETA DE PRUEBA », « TEST GIFT CARD », « a gift card bought here » ; phrase du §15 ter rectifiée | — |
| 3 | mineur (hors diff) | **corrigé**, au-delà de l'exclusion écrite : j'avais annoncé à Thierry « les alertes qui vous sont envoyées », et le titre et le corps arrivent dans le même SMS. Les détails des alertes de `webhook.js` et `book-webhook.js` disent « carte », au féminin ; les journaux techniques restent. Le test de la devise attend « la carte reste ACTIVE » | balayage des appels à `alerter(` ; mutation « détail repassé en bon » : rouge |
| 4 | mineur (test) | corrigé : le balayage lit les deux e-mails tels qu'envoyés et les détails d'alerte ; le nom du produit Stripe est vérifié (`^Carte cadeau « … »$`) | `tests/bons-cadeaux-public.test.js` |
| 5 | mineur (test) | corrigé : un minimum de textes lus **par source** (contenu 25, e-mails 4, offrir 30, bon 2, utiliser 8, titres d'alerte 10, détails 15) | — |
| 6 | à vérifier | vérifié : le texte de l'offre « Rien que nous deux » ne dit pas « bon » (SQL de création et des deux mises à jour, prod et staging) | lecture des SQL |
| 7 | style | corrigé : `MOT_BON`, et l'interdiction de l'adjectif est écrite en commentaire | — |

## 7. Commit D24 — le petit QR en bas de la carte, au centre (review unique de ce commit)

Décision de Thierry du 2 décembre 2026 (spec D24, §15 quater). Branche
`bons-cadeaux-qr-infos-bas`, partie de `main` `57c96d62`. Commit relu :
`926b1453a1e68b3a9fa14321abc81c51a20a8e83`. Un fichier d'affichage, sans envoi
ni argent : **une seule review** (consigne du chef de file). **Aucun constat de
sécurité** : les correctifs suivent sans nouvelle review.

Contrôle de l'arbre : la review dit avoir lu `/home/claude/hotesmart-qr-infos`
à `926b1453…` ; les quatre fichiers qu'elle cite sont les quatre fichiers du
diff.

### 7.1 Le brief

```
Tu fais une REVIEW de code, en lecture seule. Ne modifie, ne commite et ne pousse rien.

ARBRE ET PLAGE — NE SORS PAS DE CET ARBRE :
- Worktree (chemin absolu) : /home/claude/hotesmart-qr-infos
- Branche : bons-cadeaux-qr-infos-bas
- Plage exacte : 57c96d62876913b29c5b010f15cbb3bfd918d86e..926b1453a1e68b3a9fa14321abc81c51a20a8e83
  (lance : git -C /home/claude/hotesmart-qr-infos diff 57c96d62876913b29c5b010f15cbb3bfd918d86e 926b1453a1e68b3a9fa14321abc81c51a20a8e83)
- Fichiers du diff : pages/bon.html, tests/bons-cadeaux-pages.test.js, docs/specs/spec-bons-cadeaux.md, docs/kb/bons-cadeaux.md. Tout constat doit porter sur l'un de ces fichiers. N'ouvre aucun autre worktree (/home/claude/hotesmart et /home/claude/hotesmart-lien-site sont d'autres lots).

[Suivaient le contexte du lot (carte A4 fixe, déplacement du QR, `ajuster`, bandeau de test), cinq points à chercher — correction de `ajuster`, sécurité, cas oubliés, tests, docs — et le format du rapport : arbre et SHA lus en première ligne, constats numérotés avec fichier:ligne, gravité, scénario et correction.]
```

### 7.2 Le rapport, tel que rendu

Arbre lu : /home/claude/hotesmart-qr-infos (branche bons-cadeaux-qr-infos-bas, HEAD = 926b1453a1e68b3a9fa14321abc81c51a20a8e83, arbre propre) ; plage : 57c96d62876913b29c5b010f15cbb3bfd918d86e..926b1453a1e68b3a9fa14321abc81c51a20a8e83

J'ai tout mesuré dans Chrome sans écran, avec les polices du dépôt, sur une copie hors du dépôt (/tmp/revue-bon-d24). Le dépôt n'a pas été modifié. `node --test tests/bons-cadeaux-pages.test.js` : 18 verts sur 18.

**Constats**

1. **pages/bon.html:211-231 (fin de `ajuster`) et docs/kb/bons-cadeaux.md:234 — correction, cas rare.**
   - **Défaut** : le petit QR peut encore sortir de la page. Quand le second `tenir()` rend `false`, `ajuster` le sait et ne fait rien de plus.
   - **Marge réelle** : une carte ordinaire n'a que 9,75 px de libre. Avec le sous-titre de la KB §5 (« Une nuit à deux, dans la bulle de votre choix. »), les trois champs à leurs bornes passent à 12 px avec 0,86 px de libre.
   - **Scénario** : les mêmes bornes tapées EN MAJUSCULES. On arrive à 12 px avec la classe `serre`, et le bloc QR dépasse de 1,14 px le bord de la carte. Au PDF, la légende « Infos et conditions » finit à 595,24 pt pour une page de 594,96 pt : elle est coupée. Le bas de l'image QR est à environ 5 mm du bord du papier.
   - **Textes de l'hôte** (lot C) : un sous-titre sur 2 lignes donne 27 px de dépassement, un titre sur 2 lignes 18 px. `ajuster` ne réduit que les lignes de l'acheteur.
   - **Correction** : ajouter un palier final qui resserre les espacements verticaux, par exemple une classe sur `.bon` avec gap 20 → 10, `.lignes` gap 14 → 8 et margin-top 0. On récupère environ 40 px, plus que les 29 mesurés.
   - **Docs** : corriger « ne sorte jamais » (KB:234) et le commentaire l.210-211 (« un paragraphe tient à 12 px »). Noter dans la spec que le lot C devra borner les textes de l'hôte.

2. **tests/bons-cadeaux-pages.test.js:296-312 — correction (tests qui peuvent passer pour une mauvaise raison).**
   - **Défaut** : le faux `getBoundingClientRect` lit ce que le code a demandé (`style.getPropertyValue('--taille-lignes')`, `classList.contains('serre')`), pas ce que le navigateur applique. Il ignore `hidden`, et jsdom n'a pas de `document.fonts`.
   - **Mutations essayées sur une copie** :

   | Mutation | Résultat |
   |---|---|
   | `.ligne .v` n'utilise plus la variable | survit (0 rouge) |
   | règle `.lignes.serre .ligne .v` supprimée | survit |
   | `ajuster()` appelé avant `$('vue').hidden = false` | survit |
   | ligne `document.fonts.ready.then(ajuster)` supprimée | survit |
   | `classList.remove('serre')` supprimé | survit |
   | tolérance 0.5 → 5 | survit |
   | CSS : `margin-top: auto` retiré, bandeau de test remis dans le flux, marge du bas remise à 40 px | survivent |
   | marge du bas ignorée dans `deborde` | tuée (2 rouges) |
   | pas de reprise à 18 px après `serre` | tuée (1 rouge) |

   - **Scénario** : on renomme la variable dans le CSS. La suite reste verte, la carte ne réduit plus rien, et le QR sort de la page.
   - **Correction** :
     - (a) Lire `serre` par `getComputedStyle(v).whiteSpace`. jsdom le résout, je l'ai vérifié.
     - (b) jsdom ne résout pas `var()` : il rend la chaîne `"var(--taille-lignes, 18px)"`. Ajouter donc une assertion qui vérifie que cette déclaration existe.
     - (c) Rendre des rectangles vides si `this.closest('[hidden]')`.
     - (d) Poser un faux `document.fonts.ready` et une mise en page qui change quand les polices « arrivent ». Cela prouve la seconde passe et la remise à zéro de `serre`.
     - Le test doit aussi garder l'ordre `ajuster()` puis lecture de `ready` (voir les points sans constat).

3. **pages/bon.html:215-218 — mineur (robustesse).**
   - **Défaut** : `deborde()` rend VRAI quand la carte est masquée. Tous les rectangles valent 0, et 0 > 0 − 28 + 0,5.
   - **Scénario** : si `ajuster` était un jour appelé vue masquée (code réordonné, nouveau rendu), chaque carte descendrait à 12 px avec les retours à la ligne fondus. Aujourd'hui l'appel est au bon endroit, et rien ne le garde (voir constat 2).
   - **Correction** : `if (!bon.getBoundingClientRect().height) return;` en tête de `ajuster`.

4. **docs/specs/spec-bons-cadeaux.md:1073-1076 et 1044-1045 — mineur (docs).**
   - « Sans objet … les octets » est faux : `bon.html` passe de 13 164 à 15 250 octets (+2 086, mesuré sur les deux SHA).
   - « au plus 14 passages » vaut pour UN appel. Il y en a deux, donc 28 mesures au plus, chacune force une mise en page.
   - « si le petit QR sort de la carte » : le code réduit dès que le bloc entre dans la marge du bas de 28 px (l.217), avant qu'il sorte de la carte.
   - **Correction** : écrire les trois nombres mesurés, « 14 par appel, 28 au plus », et « s'il entre dans la marge du bas ».

5. **pages/bon.html:48 — mineur, défaut qui existait avant le lot, sur une ligne que le diff a touchée.**
   - **Défaut** : `.ligne .v` n'a pas de `overflow-wrap`.
   - **Scénario** : un message fait d'un mot sans espace de 90 caractères déborde jusqu'à x = 1014 px, alors que la colonne finit à 727 px. La fin du mot est cachée sous le bloc bleu (`.droite`). `ajuster` ne regarde que la hauteur.
   - **Correction** : `overflow-wrap: anywhere` sur `.ligne .v`.

**Points sans constat**

- **Boucle** : elle se termine toujours (7 mesures au plus par passe, 2 passes). Pas de problème d'unités ni d'arrondi : le padding est lu par `getComputedStyle`, avec une tolérance de 0,5 px.
- **Polices** : l'ordre du code est juste. La mise en page forcée par `ajuster()` lance le chargement d'Inter 500/600 et d'Outfit, donc `document.fonts.ready` lu juste après est une promesse neuve, encore en attente.
  - Mesuré avec la réponse de l'API retardée de 300 ms et les polices de 1,5 s : la première passe se fait pendant le chargement, la seconde polices chargées, et la taille finale est juste.
  - Sans `document.fonts`, la garde tient : une seule passe.
- **Impression** : dans Chrome, le PDF est identique à l'écran et tient sur une page dans les 5 cas imprimés. Même résultat avec un facteur d'échelle de 0,9, 1,25 et 1,5. Firefox et Safari n'ont pas été mesurés.
- **Exceptions** : rien dans `ajuster` ne peut lever sur cette page. Le `.then(ajuster)` est hors du `try` : une erreur n'y donnerait qu'un rejet non géré, sans casser l'affichage.
- **Sécurité** : rien. `setProperty` reçoit un entier tiré des constantes, plus « px ». Les classes sont constantes. Aucun `innerHTML` ajouté.
- **Cas** : aucun défaut.
  - Un seul logement : 18 px, QR centré dessous.
  - Aucun logement : 169 px de libre.
  - QR d'infos absent : la légende reste seule, centrée, comme avant le lot.
  - Carte annulée : `ajuster` n'est jamais appelé.
  - ES/EN aux bornes : 13 px ; en ES avec sous-titre, 12 px.
  - Sous-titre vide : masqué, il n'entre pas dans le calcul.
  - Bandeau de test : il finit à 32 px, l'en-tête commence à 40 px, sur une ligne en FR/ES/EN.
- **Tests existants** : ils restent valides. La nouvelle signature de `charger` est compatible, et le double est posé dans chaque fenêtre jsdom, sans fuite d'un test à l'autre. Les 5 tests D24 rougissent bien contre 57c96d62 (contre-épreuve hors de l'arbre : 13 verts, 5 rouges).
- **Docs vérifiées vraies** :
  - QR de 72 px contre 84 px pour les logements.
  - Marge du bas 40 → 28 px : avec 40 px, une carte ordinaire débordait de 2,25 px.
  - Réduction de 18 à 12 px.
  - Bandeau 8 px au-dessus de l'en-tête.
  - Cinq tests D24.
  - Lignes courtes fondues à 14 px : mesuré avec 11 et 22 lignes, sous-titre compris.
  - Bornes à 12 px : vrai avec le sous-titre, 13 px sans.

### 7.3 Sort des 5 constats — corrigés sans nouvelle review

| n° | gravité | sort | preuve |
|---|---|---|---|
| 1 | correction | corrigé : troisième palier `compacte` (gap de la carte 20 → 10, des lignes 14 → 8, sans marge haute) ; commentaire et KB rectifiés (« mesuré jusqu'aux bornes de saisie de l'acheteur ») ; spec : le lot C devra borner les textes de l'hôte | Chrome sans écran : bornes en majuscules et en lettres larges, une page au PDF, QR entier ; test « dernier palier » |
| 2 | correction (tests) | corrigé : le double lit le `white-space` et le `gap` CALCULÉS, rend des boîtes vides sous `[hidden]`, simule `document.fonts.ready` ; assertion que le texte prend sa taille de `var(--taille-lignes…)` ; test des réglages mesurés (marge 28 px, `margin-top: auto`, bandeau hors du flux) | les 11 mutations de la review et 5 autres, toutes tuées (16/16) ; contre-épreuve : 9 tests D24 rouges contre `main` |
| 3 | mineur | corrigé : `ajuster` ne mesure pas une carte masquée | test « une carte masquée ne se mesure pas » ; mutation tuée |
| 4 | mineur (docs) | corrigé : octets mesurés (13 164 → 16 068 après correctifs), lectures de mise en page « 22 par appel, 44 au plus », « dès qu'il entre dans la marge du bas » | — |
| 5 | mineur (avant le lot) | corrigé : `overflow-wrap: anywhere` sur le texte des lignes | Chrome : un mot de 90 lettres reste dans sa colonne ; test des réglages |

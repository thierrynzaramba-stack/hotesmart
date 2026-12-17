# KB — Codes d'accès (serrures connectées via Seam)

<!-- SOURCES (mapping inverse). ⚠️ DOC en tête de ces fichiers pointe ici. Modif = MÊME COMMIT. -->
> Sources : `migrations/2026-12-10-serrures-ecriture-titulaire.sql` (écriture des serrures : titulaire seul),
> `api/serrures.js` (clé Seam du compte ; codes d'UN logement), `lib/serrures/du-logement.js`
> (serrures du logement, état, codes manuels), `shared/serrures-vue.js` (fenêtre « Codes d'accès » de la
> fiche du logement), `pages/settings.html` (Réglages › Connexions : la clé Seam),
> `lib/cron-arrival-code.js` (création code + heure d'envoi + mode + ménage + kill switch),
> `lib/cron-access.js` (refresh/annulation), `lib/message-builder.js` (message + variables),
> `apps/agent-ai/messages.html` (template + heure d'envoi + association serrure↔bien),
> `lib/providers/seam.js`

## Ce que ça fait
Génère un **code unique par voyageur** via **Seam** et l'envoie dans le message d'arrivée, au bon
moment et seulement si le logement est prêt.

## Quand le code est créé et envoyé
- **Création (PHASE 1)** : le code est créé **dès la planification** (avant l'envoi). Sa **validité**
  démarre à l'heure de **check-in** (`{checkin}` du bien / réservation, défaut 15:00) et se termine au
  départ. **Un seul code par voyageur** est créé (garanti sans doublon). Pour les serrures
  **igloohome (hors-ligne)**, le **PIN peut être calculé quelques instants après** la création
  (asynchrone côté serrure) ; il est **récupéré automatiquement avant l'envoi** (PHASE 2), l'hôte
  n'a rien à faire.
- **Envoi (PHASE 2)** : le message part le **jour d'arrivée**, à partir de l'**heure configurée par
  bien** dans le template = champ **« heure d'envoi au plus tôt » (`earliest_send_time`, défaut
  15:00, Europe/Paris)**. Réglable dans **Agent IA → Messages**.
- **Si le PIN tarde (serrure igloohome)** : le PIN peut mettre quelques minutes à se poser. S'il
  **reste indisponible** à l'approche de l'arrivée, l'hôte est **prévenu par email** (adresse de son
  **compte**, même sans alerte configurée) **et par une tâche in-app**, pour **transmettre le code à
  la main** si besoin. Le message d'arrivée est **retenu** jusqu'à l'arrivée du PIN. **Une seule
  alerte par réservation** (pas de spam à chaque cycle).
- **S'il manque une information au message** (l'adresse d'une fiche de logement vide, le téléphone,
  le wifi… que le modèle cite, ou une balise inconnue du modèle) : le message **part quand même**
  en mode Auto — sans lui la porte reste fermée —, avec un marqueur entre crochets à la place, et
  l'alerte **« Code d'accès — information manquante »** part (SMS + e-mail) : quoi
  renseigner et où, ou « la base n'a pas pu être lue » si c'est une panne. Une seule fois par
  réservation. Si le canal a refusé l'envoi, elle renvoie à la tâche de transmission manuelle. En
  mode Test, pas d'alerte : la tâche à valider montre le texte. **Le code lui-même n'est jamais
  concerné** : sans PIN, le message reste retenu (point précédent). ⚠ Comme celle des messages
  programmés, cette alerte part au **fondateur** (canal plateforme), pas à l'hôte du compte : un hôte
  qui n'est pas le fondateur ne la reçoit pas. Décision de Thierry du 9 novembre 2026 (dette 137,
  option a).
- **Si le canal refuse l'envoi** (réservation sans messagerie, refus du provider) : une **tâche
  de transmission manuelle** chez l'hôte, avec le code et le texte — **une seule par réservation,
  même quand la plateforme d'alerte est lente** : l'alerte part en dernier, après le journal qui
  empêche de retraiter le code (dette 141, 10 novembre 2026 ; avant, une alerte lente laissait le
  cron coupé sans ce journal, et le code était retraité au passage suivant — seconde tâche,
  seconde tentative au canal). Le **fondateur** est prévenu **dès le premier refus** (SMS +
  e-mail) : alerte **« CODE D'ACCÈS — ENVOI NON CONFIRMÉ »** — à transmettre soi-même, code et
  texte dans les tâches (décision de Thierry du 10 novembre 2026 ; avant, `send_failure`
  n'alertait qu'au deuxième refus dans l'heure). L'anti-spam porte sur **la réservation et le modèle**,
  pas sur le logement : deux codes refusés le même jour sur le même logement (jour de
  dos-à-dos), ou deux modèles de code d'une même réservation, donnent **deux** alertes. Si la
  connexion a été coupée **pendant** l'envoi — messagerie du canal ou e-mail —, le texte dit
  **« PEUT-ÊTRE REÇU »** : vérifier le fil avant de renvoyer. La tâche de l'hôte reste la même
  proposition « Envoyer », sans avertissement (décision de Thierry du 18 novembre 2026 : un
  code reçu deux fois ne gêne personne, un code manquant laisse la porte fermée) ; seul son
  marqueur change (`[AUTO: arrival_code — envoi incertain]`, `lib/marqueurs-code-acces.js`),
  pour que l'agent IA ne dise au voyageur ni que le code est parti, ni qu'il ne l'est pas
  (« ENVOI INCERTAIN » dans l'état des envois, et un voyageur qui dit ne pas l'avoir reçu est
  cru : c'est une intervention). Dette 144. Pour un même modèle de code, une seule alerte : s'il
  manque aussi une information, c'est l'alerte « information manquante » qui part — elle dit
  déjà « NON ENVOYÉ par le canal » (ou « PEUT-ÊTRE REÇU »), et le motif du canal en fin de
  texte. Deux modèles de code actifs sur un logement donnent chacun leur alerte. Un canal
  e-mail pas encore branché (`differe`, qui n'existe plus en production) n'alerte pas pour le
  refus lui-même — mais l'alerte « information manquante » part s'il en manque une.
- **Si le canal répond « trop de requêtes » (429)** : le code **repart au passage suivant**, 5 minutes
  plus tard, et **rien n'est écrit** entre-temps — ni tâche, ni journal anti-doublon, ni ligne de fil,
  ni alerte ; le code reste en attente d'envoi. Un 429 est un refus certain et passager : le canal n'a
  rien pris, la limite se lève, donc renvoyer ne fait pas de doublon. Seul le **statut 429** compte :
  un code texte « trop de requêtes » sur un autre statut, ou un envoi incertain, ne se rejoue jamais.
  Au bout de **6 refus** (environ 30 minutes), **une heure après le premier refus** quel que soit le
  compte, ou si le refus n'a pas pu être compté (la ligne la plus récente n'est pas celle qu'on vient
  de poser), on retombe sur le point précédent : tâche de transmission manuelle et alerte. Un 429 dont
  le corps est une page HTML reste une limite, rejouée. Les autres refus (réservation sans messagerie, refus du canal)
  restent immédiatement à l'hôte : les rejouer ne ferait que retarder la tâche. Le compte vit dans
  `automation_incidents` (type `message_ota_echec`, clé `OTAKEY:<réservation>:code:<modèle>;`,
  `lib/envoi-ota.js` `reessaierApresLimite`), et chaque refus y note le **`Retry-After`** que le
  canal a demandé, pour trouver la cause des 429. **Vécu le 1er décembre 2026** sur La bulle : un 429
  à 15:00, traité comme définitif, a rangé le code en tâche manuelle ; la voyageuse l'a réclamé à
  18:04 et l'hôte l'a envoyé à la main. Mesure du mois de novembre : 52 incidents 429, tous dans la
  première minute d'une heure pleine. Décision de Thierry du 1er décembre 2026 : « renvoyer 5 min
  plus tard ». Le fil OTA (`conversations`) s'écrit désormais **après** l'envoi, pour qu'un refus
  rejoué n'en laisse aucune ligne ; il reste écrit sur un refus définitif, comme avant.
- **Conditionné au ménage — seulement si un suivi ménage existe pour le bien.** « Suivi ménage
  existe » = **un prestataire est affecté au bien** OU **au moins un ménage a déjà été validé**.
  Dans ce cas, pour un **2ᵉ voyageur et suivants**, le code n'est envoyé qu'après **validation du
  ménage du séjour précédent** (un prestataire affecté sans ménage encore validé **bloque** bien
  l'envoi). Le **premier voyageur** est toujours exempté. **Si aucun suivi ménage n'existe** (ni
  prestataire, ni validation passée — ex. bien géré en direct sans app ménage), le code **part sans
  attendre** — plus de blocage silencieux.

## Mode Auto vs Mode Test (validation)
- **Auto** : le message part automatiquement à l'heure prévue.
- **Test / validation** : le **code EST quand même créé sur la serrure** dès la planification, mais
  le **message au voyageur n'est envoyé qu'après validation de l'hôte** (tâche dans la to-do).
- **Seul le kill switch / la pause auto bloque la création physique** du code (ni création sur la
  serrure, ni envoi). Voir `alertes.md`. Le code déjà en place reste valable.

## Sécurité
- Un **code par voyageur** ; il **expire au départ**. Le voyageur suivant ne peut pas entrer avec
  l'ancien.

## Connecter sa serrure (parcours hôte)
1. Créer un **compte Seam** (getseam.com) — gratuit jusqu'à un certain volume d'appels.
2. **Relier la serrure à Seam** via l'app du fabricant (voir §Igloohome pour ce cas).
3. Dans **HôteSmart → Réglages → Connexions → Seam** : coller la **clé API Seam** (`seam_xxxx`),
   **Enregistrer**, puis activer les serrures connectées. (L'ancienne page `/apps/serrures` est un
   renvoi vers la liste des logements depuis l'étape 3 des Réglages V5, décembre 2026.)
4. **Associer la serrure au bien** : dans **Agent IA → Messages**, le template d'arrivée du bien
   référence la serrure (`lock_id`). C'est cette association — au cœur, `property_locks` →
   `locks` — qui déclenche la création du code, et qui fait apparaître la serrure sur la fiche
   du logement (« Serrure : N »).

## Codes manuels sur la fiche du logement (Réglages V5, étape 3 — décembre 2026)
Décisions de Thierry : les codes d'accès se font **sur la fiche du logement** (Q1), l'ancienne
adresse mène à **la liste des logements** (Q8), ils sont ouverts aux **membres qui peuvent
modifier les réservations de ce logement** (Q11), une **serrure partagée avec un logement hors
du périmètre** d'un membre lui est fermée (Q12), et le bouton suit le **seul droit Réservations
en écriture** (Q13). Spec : `spec-reglages-v5.md` §15.
- **Où** : fiche du logement → bloc Réglages → bouton **« Codes d'accès »**, présent quand le
  profil a `reservations` en écriture sur ce logement et que la fiche annonce une serrure à gérer
  (`codes_acces: true`, calculé par le serveur avec la règle de périmètre ci-dessous) — même si
  la ligne « Serrure » lui est cachée (elle relève de `reglages`). Il ouvre une fenêtre, chargée
  au clic.
- **Ce qu'elle montre, serrure par serrure** : nom et marque, verrouillée ou ouverte, batterie,
  connectée ou hors ligne (et ce que ça implique), la liste des codes (nom, numéro, du … au …).
- **Ce qu'elle fait** : **Générer un code** (nom du voyageur, début, fin — défaut maintenant →
  dans 7 jours, heure locale) et le **copier** ; **Supprimer** un code d'une serrure connectée,
  après confirmation. Un code **hors ligne** (Igloohome) n'a pas de « Supprimer » : il expire à sa
  date de fin, et le serveur refuse sa suppression (409).
- **Numéro en cours de calcul** : une serrure hors ligne fait calculer le numéro par Seam, en
  quelques secondes à quelques dizaines. Le serveur l'attend au plus 5 s (2 s puis 3 s) ; sinon la
  fenêtre dit qu'il se calcule, et « Actualiser » le montre. Le cron, lui, n'attend pas (phase 2).
- **Toujours relu** : chaque ouverture relit Seam (un appel serveur, deux appels Seam par
  serrure, en parallèle). Rien n'est mis en cache — un code d'accès ne s'affiche jamais depuis
  une copie.
- **Garde** : le client ne désigne qu'un **logement** et une **serrure du cœur** ; le serveur
  vérifie que la serrure est rattachée à ce logement, sur ce compte, en déduit l'appareil, et
  vérifie chez Seam qu'un code appartient à cet appareil avant de le supprimer. Les anciennes
  actions à identifiant d'appareil libre (`locks`, `codes`, `generateCode`, `deleteCode`) sont
  retirées.
- **Membre limité à certains logements** (Q12) : une serrure rattachée aussi à un logement hors
  de son périmètre (porte d'immeuble partagée, ou rattachement ajouté à la main) lui est fermée :
  absente de la fenêtre, et 404 sur ses codes. La serrure doit aussi appartenir au compte du
  logement (`locks.user_id`). Le titulaire voit toutes les serrures de ses logements.
  ⚠ **Seul le titulaire écrit une serrure** (Q14, 10 décembre 2026 — migration
  `2026-12-10-serrures-ecriture-titulaire`) : la politique `locks_write` est `auth.uid() =
  user_id`. Avant elle, un membre `reglages` en écriture, même limité à un logement, pouvait
  changer l'appareil d'une serrure du compte et viser la porte d'un autre logement — le serveur
  ne retient que l'appareil inscrit sur la serrure, et le cron des codes d'arrivée aussi.
- **Serrure non rattachée** (ex. Colomiers, archivé) : elle n'apparaît sur aucune fiche, donc
  plus de code manuel — décision Q9, on la rattachera le jour où elle resservira.
- **Pannes dites, jamais tues** : clé absente (avec le chemin vers Réglages › Connexions), droits,
  serrure qui ne répond pas, serrure sans appareil, refus de dates (fin avant début, fin passée,
  plus d'un an).

## Ce qui est configurable (dans Agent IA → Messages)
- **Le message** d'arrivée : texte libre (`template_text`) avec variables :
  `{prenom} {nom} {arrivee} {depart} {logement} {adresse} {checkin} {checkout} {code_acces}
  {wifi_nom} {wifi_mdp} {telephone_hote}`.
- **L'heure d'envoi** (`earliest_send_time`, par bien).
- **L'association serrure↔bien**.
- Le **conditionnement au ménage** : automatique (cf. plus haut), ⚠️ À VÉRIFIER s'il est réglable.

## Marques supportées
Igloohome, Nuki, Yale, August, Schlage, Salto (+ Tedee et d'autres via Seam).
> Votre serrure est compatible Seam mais absente de la liste ? L'intégration est **généralement
> possible sur demande** — contactez-nous (sans promesse ferme).

## Igloohome (mode hors-ligne, notre configuration réelle)
Nos deux biens tournent en **Igloohome via Seam**. ⚠️ À VÉRIFIER = les détails « terrain » ci-dessous
(à confirmer par Thierry).
- **100 % hors-ligne** : les codes sont **calculés par un algorithme**, la serrure **n'a jamais
  besoin d'internet**. Idéal en logement sans WiFi fiable.
- **Codes immuables** : une fois créés, ils **ne peuvent être ni modifiés ni supprimés** ; ils
  **expirent automatiquement** à leur date de fin. Pas d'unlock à distance ni de logs d'accès (sauf
  ajout d'un **Igloohome Bridge** ~80-100 €, qui débloque codes révocables, unlock à distance, logs).
- **Parcours de connexion spécifique** : appairer la serrure dans l'**app Igloohome**, puis **lier le
  compte Igloohome à Seam** ; la serrure remonte ensuite dans HôteSmart via la clé Seam.
- **Côté voyageur** : il saisit le code sur le clavier de la serrure selon le modèle (⚠️ À VÉRIFIER :
  format/validation exacts selon le modèle Igloohome).

## Recherche du séjour précédent

Le code n'est envoyé qu'après validation du ménage du **séjour précédent** — sauf
pour le premier voyageur, ou si aucun suivi ménage n'existe sur le bien.

Ce séjour précédent est cherché dans `bookings_snapshot`, trié par **date de
départ** décroissante et borné à la date d'arrivée du voyageur courant. Le tri se
faisait auparavant sur `updated_at`, ce qui ne fonctionnait que par effet de bord :
le cron réécrivait toutes les lignes à chaque cycle, leurs `updated_at` étaient
quasi identiques et l'ordre de fait arbitraire — le bon départ était attrapé par
chance. Dès que les lignes inchangées cessent d'être réécrites, les réservations
terminées sortent du lot : plus de départ précédent trouvé, donc **code envoyé sans
attendre le ménage**.

⚠️ Ne jamais réintroduire de tri par `updated_at` ici : ce champ ne porte aucune
sémantique métier pour cette recherche.

## Le contrôle qualité de l'hôte (3 décembre 2026)

Spec : docs/specs/spec-menage-sans-reservation.md §3.9. Décision de Thierry du
1er décembre 2026 : si un ménage de l'hôte de type **contrôle qualité**, non
annulé, est prévu sur le bien entre le départ précédent et l'arrivée (**bornes
comprises**), le code n'est envoyé qu'une fois **les deux** faits — le ménage
de départ (règle ci-dessus, inchangée) ET le contrôle qualité.

- `etatMenage` rend `'controle_a_faire'` ; `isMenageValidated` le traite comme
  bloquant (liste blanche : tout état neuf bloque). Le ménage de départ manquant
  est nommé en premier (`'a_faire'`, sans lire les contrôles).
- Le « fait » du contrôle se lit **par identité** dans `menage_done`, jamais par
  `last_menage_at` : un ménage de l'hôte n'écrit pas cette date
  (`lib/cleaning/menage-fait`), et elle ne dit pas QUEL ménage a été fait.
- Retient aussi sur un bien `sans_suivi` ; rien pour un premier séjour (pas de
  fenêtre). Panne de lecture, ou lot de 50 contrôles plein : `'inconnu'`, le
  code attend. Colonne `menages.type` absente (migration pas collée) : rien ne
  change — sans elle, aucun ménage de l'hôte n'a pu naître.
- « Contrôle » et « Supplémentaire » ne retiennent rien.
- Coût : deux lectures de plus au plus (les contrôles de la fenêtre, puis leurs
  faits), seulement quand le départ est réglé. `LECTURES_ETAT_MENAGE` de
  l'accueil passe à 6.

## Interaction avec le kill switch / la pause auto
Si l'IA est **coupée** (kill switch) ou le bien **en pause automatique** (coupe-circuit), **aucun
code n'est créé ni envoyé** ; le **code déjà en place reste valable**. Voir `alertes.md`.

## Module optionnel
Un hôte peut ne **jamais** connecter de serrure — HôteSmart fonctionne sans.

## Fix août 2026 — claim et contrainte NOT NULL
Le claim access_codes (INSERT pending avant appel Seam) porte starts_at/ends_at dès l'INSERT (colonnes NOT NULL). Fenêtre calculée avant le claim : starts_at = maintenant, ends_at = departure + heure checkout + 1h. L'heure de checkout est celle de la **fiche du logement** (`properties.checkout_time`, lue par `heureDeLaFiche`), et plus celle de la base de connaissance — la même que celle du message qui porte le code (spec heures-logement, 22 novembre 2026) ; fiche vide : 11:00. Un échec de claim déclenche un incident fondateur (claim_failure).

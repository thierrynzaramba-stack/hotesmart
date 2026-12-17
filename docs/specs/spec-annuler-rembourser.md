# Spec — Annuler et rembourser une vente du moteur de réservation

Statut : **spec, à valider par Thierry avant code** (4 décembre 2026).
Branche : `annuler-rembourser`, partie de `main` à `cd6fed719b79bbb8d8034491a386d9089017e9a3`.
KB à mettre à jour avec le code : `docs/kb/moteur-reservation.md` (nouvelle §15),
`docs/kb/reservation-directe.md` (règle 2).

## 1. Le problème

Une réservation vendue par le moteur de réservation (`meta.source =
hotesmart-engine`) a été **payée en ligne**. Le calendrier ne propose aucun
moyen de l'annuler : la fiche dit « Vendue par votre moteur de réservation et
payée en ligne : toute modification passe par un remboursement ou un
complément », et le bouton est masqué (`droitsResa`, `shared/calendrier-resa.js`).

Le blocage est volontaire : annuler depuis le planning libérerait les dates sans
rendre l'argent, encaissé chez Stripe. Mais le raccordement annulation +
remboursement n'a jamais été construit. Thierry, le 4 décembre 2026 : « pourquoi
je ne peux pas annuler une réservation en direct depuis le calendrier ? »

⚠ **Constat préexistant (fil bons cadeaux)** : `DELETE /api/reservation-directe`
n'a **aucune garde « vente du moteur »** — le `PUT` en a une
(`reservation_moteur`), le `DELETE` non. Seul l'écran cache le bouton. Une
requête faite à la main annule aujourd'hui une vente payée sans rien rembourser.
Ce lot ferme ce chemin (règle « un masquage par droit ne suffit jamais »).

## 2. Décisions de Thierry (4 décembre 2026)

1. **Montant proposé = la politique d'annulation, modifiable.** Dans le délai : tout
   ce qui a été payé par carte bancaire ; hors délai : rien.
2. **La politique est un MINIMUM.** L'hôte peut rendre plus (geste commercial),
   jamais moins.
3. **E-mail automatique au voyageur** : annulation et montant remboursé, depuis
   l'adresse de l'hôte (même canal que la confirmation).
4. **Carte cadeau : l'hôte ne choisit que la banque.** La carte suit la politique
   toute seule, et l'écran le dit.
5. **Droits : toute personne qui peut modifier les réservations**
   (`reservations: write`), pas le titulaire seul.
6. **Priorité : avant la suite du lot 4d.**

## 3. Ce que les cartes cadeaux imposent (fil bons cadeaux, B1 en production)

1. **Aucun second écrivain de la carte.** Le recrédit existe déjà : le
   consommateur 5 (`consommateurCarteCadeau`, `lib/booking-changes-dispatch.js`)
   recrédite la carte quand Channex renvoie la réservation `cancelled`, Offline,
   annulée dans le délai de la politique figée sur la tentative — `bon_recrediter`,
   motif `annulation_politique`, une fois par tentative. **Ce lot annule par le
   CRS ; la carte remonte d'elle-même.**
2. **Stripe ne rembourse que la part bancaire** : `amount_cents − gift_card_cents`
   (`parts(t).banque`, `lib/moteur-creation.js`). Une vente payée entièrement par
   carte cadeau n'a pas de `payment_intent_id` : rien à rembourser chez Stripe.
3. **Une seule règle de délai** : `annulationDansLeDelai(politique, arrivee,
   annuleeLe)` (`lib/bons-cadeaux/regles.js`, date de Paris). Elle décide aussi du
   montant proposé à la banque — sinon carte et banque suivraient deux règles.
4. **E-mail** : réutiliser les libellés existants (`lib/email-voyageur.js`,
   `lignesMontant`, `par_carte_cadeau`, `par_carte_bancaire`, `remb_carte_*`) ;
   n'écrire que ce qui manque.

## 4. La règle du montant

```
banque    = amount_cents − gift_card_cents          (0 si tout par carte cadeau)
dansDelai = annulationDansLeDelai(politique figée, arrivée, aujourd'hui Paris)
minimum   = dansDelai ? banque : 0
maximum   = banque
proposé   = minimum
```

- Le montant saisi est en **centimes entiers**, et le **serveur** recalcule
  minimum et maximum : un montant hors de `[minimum, maximum]` est refusé (400),
  quel que soit ce que la page a affiché.
- La carte cadeau n'entre pas dans ce calcul : elle remonte en entier si
  `dansDelai`, sinon pas du tout (consommateur 5).
- **Jusqu'au lendemain de l'arrivée** (décision de Thierry, 4 décembre 2026 :
  « je peux annuler les réservations passées J+1 » — le voyageur qui ne s'est pas
  présenté). Au-delà (aujourd'hui > arrivée + 1 jour, date de Paris), refus 409.
  Après l'arrivée, la politique est forcément hors délai : minimum 0, la carte ne
  remonte pas.

## 5. L'ordre qui protège l'argent

Écrivain unique : **`lib/moteur-annulation.js`** (nouveau). L'endpoint ne fait que
garder et appeler.

1. **Lire la tentative** : `booking_attempts` par `user_id` (compte) +
   `provider_booking_id`, statut `booked` (ou `refunded` par un remboursement
   déjà fait chez Stripe : on annule sans rembourser, et on le dit).
2. **Calculer** minimum, maximum (§4) ; refuser un montant hors bornes.
3. **Réserver le geste** : `update booking_attempts set cancelled_at, cancelled_by,
   refund_cents, refund_status = 'annulation_en_cours' where id = … and cancelled_at is null`.
   Zéro ligne = un autre clic est passé : on relit et on rend son état, jamais un
   second remboursement.
4. **Annuler chez le canal (CRS)**, même appel que l'annulation manuelle. Échec →
   le geste est **rendu** (`cancelled_at` remis à `null`), rien n'est remboursé,
   l'hôte lit « L'annulation n'a pas pu être transmise. Rien n'a été remboursé. »
5. **Rembourser chez Stripe** `refund_cents` (si > 0 ; statut
   `remboursement_en_cours` pendant l'appel). **Stripe est relu avant chaque
   essai** : ce qui a été rendu depuis le geste (par nous ou à la main) est
   déduit, seul le reste part — jamais deux fois. Clé d'idempotence
   `bkan_<tentative>_<essai>`, distincte de `bkrf_` (échec de création).
   - Succès → `refund_status = 'fait'`.
   - Échec → `refund_status = 'echec'`, `refund_error`, **alarme qui réveille**
     (`alerterReveil`, pas `alerter` : l'anti-spam d'une heure ferait taire le
     second cas) qui demande de rembourser à la main chez Stripe, et la fiche
     restée ouverte propose « Réessayer le remboursement ».
   - Le canal sans réponse claire (coupure, 5xx) n'est pas un refus : le geste
     reste, l'alarme sonne, le rejeu relit la réservation. Seul un 4xx du canal
     rend le geste.
6. **E-mail au voyageur** — ne bloque jamais (§8).

**Pourquoi le canal avant Stripe.** Rembourser d'abord puis rater l'annulation
laisse un voyageur remboursé ET une réservation vivante : nuits bloquées, argent
perdu. Annuler d'abord puis rater le remboursement laisse une dette envers le
voyageur, visible, alarmée, et rejouable avec la même clé. Le second état se
répare, pas le premier.

**Rejeu.** Un second `DELETE` sur une tentative en `refund_status = 'echec'`
saute le CRS (déjà annulée) et rejoue le remboursement **avec le montant
enregistré** — le montant envoyé par la page est alors ignoré. Un geste « en
cours » depuis moins de 3 minutes répond 409 `en_cours` ; au-delà (fonction morte
en route), le rejeu refait le canal si la réservation est encore active, puis
rembourse. `fait` ou `aucun` : 409 `deja_annulee`.

**Le webhook Stripe ne change pas.** Un remboursement complet de la part bancaire
fait passer la tentative `booked → refunded` (transition déjà permise) ; un
remboursement partiel est ignoré, comme aujourd'hui. Aucun des deux ne touche à
la carte cadeau.

## 6. Données — migration `2026-12-04-annulation-moteur`

Sur `booking_attempts` :

| colonne | type | rôle |
|---|---|---|
| `cancelled_at` | timestamptz | moment du geste ; `null` = pas annulée par ce chemin |
| `cancelled_by` | uuid | **identité** de qui a cliqué (titulaire ou membre), pas le compte |
| `refund_cents` | integer | montant décidé, part bancaire, figé au geste |
| `refund_base_cents` | integer | ce que Stripe avait déjà rendu au moment du geste |
| `refund_status` | text | `annulation_en_cours`, `remboursement_en_cours`, `fait`, `echec`, `aucun` (montant 0) |
| `refund_updated_at` | timestamptz | dernier changement d'état : délai de 3 min et transitions conditionnelles |
| `refund_error` | text | raison de l'échec, sans secret |

Contrainte `booking_attempts_annulation` : `refund_cents >= 0`, statut connu, et un
statut toujours daté. Writer unique : `lib/moteur-annulation.js`. Contrôle :
`migrations/2026-12-04-controle-annulation-moteur.sql` (3 lignes ok à
l'application). Éprouvée sur un vrai Postgres (PGlite) :
`tests/annulation-moteur-sql.test.js`. À appliquer sur staging puis prod
**avant** le code.

## 7. Serveur — `api/reservation-directe.js`

- **`GET ?propertyId=…&bookingId=…` (nouveau) : l'aperçu.** Rend `{ politique,
  dansDelai, total, carte, banque, dejaRendu, minimum, maximum, devise,
  carteRemonte, etat, rembourse }` pour une vente du moteur ; 404 sinon. Il relit
  Stripe (ce qui a déjà été rendu) tant que le geste n'a pas commencé ; un
  geste commencé rend son état et son montant. Lu **au clic**, jamais au chargement de la
  page. `Cache-Control: private, no-store` posé avant le premier refus.
- **`DELETE`** :
  - vente du moteur **sans** `remboursementCents` → **409 `reservation_moteur`** :
    c'est la garde qui manque aujourd'hui (§1) ;
  - vente du moteur **avec** `remboursementCents` → `lib/moteur-annulation.js` ;
  - saisie manuelle → chemin actuel, inchangé ; `remboursementCents` y est refusé
    (400).
- Garde : `reservations: write`, `compteDelegue`, `bien` + `bienRequis`
  (inchangée, décision 5).

## 8. E-mail au voyageur — troisième sorte « annulation »

`lib/email-voyageur.js` : `envoyerAnnulation`, même enveloppe, même canal de
l'hôte, même repli plateforme, même règle « issue incertaine = pas de second
envoi ». Contenu :

- sujet et titre « Votre réservation à <bien> est annulée » (fr, es, en) ;
- arrivée, départ, puis `lignesMontant` (réutilisé : total, part carte cadeau,
  part carte bancaire) ;
- une ligne **« Remboursé sur votre carte bancaire : X »** quand X > 0 ;
- phrase de la carte cadeau **au futur** (« sera recréditée du montant utilisé »)
  quand elle remonte : au moment de l'e-mail, le consommateur 5 n'est pas encore
  passé. Hors délai : rien n'est dit de la carte, au-delà de la ligne payée ;
- rien de remboursé : « Conformément aux conditions d'annulation, cette
  réservation n'est pas remboursée. » ;
- remboursement en échec : l'e-mail part quand même, sans annoncer de
  remboursement ; il annonce l'annulation seule. Le montant lui sera dit à la
  réussite du rejeu (second e-mail, sorte « annulation » rejouée avec le statut
  `fait`).

Marque blanche : aucune mention d'HôteSmart, comme la confirmation.

## 9. Écran — la fiche du calendrier

`shared/calendrier-resa.js` (`droitsResa`) gagne `annulableEnLigne` : vente du
moteur, bien Channex, droit d'écriture, au plus tard le lendemain de l'arrivée. La note actuelle
devient, pour ce cas, un bouton **« Annuler et rembourser »**.

Au clic (panneau dans la fiche, pas une `confirm()` du navigateur) :

```
Annuler et rembourser
Politique : Annulation gratuite jusqu'à 7 jours avant l'arrivée — dans le délai.
Payé : 120,00 € (carte cadeau 50,00 €, carte bancaire 70,00 €)
Carte cadeau : 50,00 € recrédités automatiquement.
Rembourser sur la carte bancaire : [ 70,00 ] €   (de 70,00 à 70,00 €)
[ Annuler la réservation et rembourser 70,00 € ]   Retour
```

- Le champ est borné au minimum et au maximum ; le bouton dit le montant.
- Hors délai : « Carte cadeau : non recréditée (hors délai). » et un minimum à 0.
- Échec du remboursement : « Réservation annulée. Le remboursement de 70,00 € n'a
  pas pu partir. » + « Réessayer le remboursement ».
- Les autres réservations du moteur (plus de J+1 après l'arrivée, sans droit) gardent une
  note qui dit pourquoi.
- Les ventes du moteur restent **non modifiables** (dates, prix) : hors lot (§12).

**Téléphone** : la fiche est la même page (`pages/calendrier.html`) ; le panneau
suit en une colonne, cibles de 44 px. Rien de recopié : la règle vit dans
`shared/calendrier-resa.js`.

Textes : `shared/i18n/{fr,en,es}.json`, `node scripts/i18n-check.js`.

## 10. Case PERFORMANCE

1. **Un écran = un endpoint** : sans objet, aucun nouvel écran. La fiche n'ajoute
   aucun appel à son ouverture ; l'aperçu est un appel **au geste**.
2. **Donnée non urgente** : aucune. Montants et politique sont des données de
   paiement, **temps réel**, relues au clic.
3. **Cache navigateur** : **interdit** ici (paiement) — l'aperçu n'est jamais
   mis en cache, la réponse porte `no-store`.
4. **`private, no-store`** sur le GET et le DELETE, posé avant le premier refus,
   405 compris.
5. **Statiques versionnés** : sans objet dans ce lot — `pages/calendrier.html`
   charge `shared/ui.css` et ses modules sans empreinte aujourd'hui (état
   antérieur, inchangé ici).
6. **Lecture tronquée à 1000 lignes** : sans objet, lectures par identifiant
   unique.
7. **Budget** : chargement du calendrier inchangé ; un test compte les appels de
   la page à l'ouverture d'une fiche de vente du moteur (aucun appel de plus).
8. **Mesure avant / après** : à l'ouverture d'une fiche, **2 appels avant, 2
   après** (`/api/calendar?booking=`, `/api/messages`), prouvé par
   `tests/annulation-moteur-fiche.test.js`. Octets ajoutés au chargement :
   `pages/calendrier.html` +7 406, `shared/calendrier-resa.js` +1 752,
   `shared/ui.css` +629, `shared/i18n/fr.json` +1 868. Le geste coûte 2 appels
   (aperçu, annulation) ; leurs requêtes se mesurent en recette sur staging.
   L'inventaire de `tests/budget-ecran.test.js` passe de 3 à 5 appels pour
   `/api/reservation-directe`, tous deux au clic.

## 11. Inventaire de la fiche

| élément | sort |
|---|---|
| Fiche d'une vente du moteur : détail, conversation, facture | conservés |
| Note « Vendue par votre moteur… » | **remplacée** par le bouton (cas annulable) ; conservée sinon, avec sa raison |
| Annulation d'une saisie manuelle (`confirm()` + DELETE) | conservée, inchangée |
| Modification d'une vente du moteur | toujours refusée (§12) |

## 12. Hors lot, au registre des dettes (172, 173, 174)

- **Modifier** dates ou prix d'une vente du moteur (complément ou remboursement
  partiel) : reste refusé (`reservation_moteur` sur le PUT).
- **Carte cadeau hors délai quand l'hôte annule de son fait** : la carte ne
  remonte pas (règle du consommateur 5) ; seule la banque peut être rendue.
  Décision 4 assumée.
- **Fonction interrompue entre le CRS et Stripe** (`refund_status` « en cours »
  qui reste) : rare ; pas de reprise par le cron dans ce lot (`api/cron.js` se
  régénère en entier), et aucune alarme ne sonne : rejeu depuis la fiche seulement (dette 173).

## 13. Tests

- Montant : minimum, maximum, hors bornes refusé, centimes, tout par carte
  cadeau (banque 0, aucun appel Stripe), délai à la frontière (la règle B1).
- Ordre : CRS en échec → rien remboursé, geste rendu ; Stripe en échec → statut
  `echec`, alarme réveil, rejeu au même montant ; double clic → un seul
  remboursement ; clé `bkan_` distincte de `bkrf_`.
- Garde : DELETE d'une vente du moteur sans montant → 409 ; membre sans écriture
  → 403 ; bien hors périmètre → refus ; J+1 accepté, J+2 → 409.
- Carte : **aucune** écriture de `gift_card_movements` ni appel `bon_*` depuis ce
  chemin (test de non-régression du « second écrivain »).
- E-mail : les trois cas (remboursé, rien, échec), trois langues, part carte au
  futur.
- Écran (banc jsdom) : bouton seulement si annulable, bornes du champ, montant
  dans le bouton, message d'échec et rejeu, aucun appel à l'ouverture de la fiche.
- Contre-épreuve : chaque test neuf rougit contre `main`.

## 14. Recette (Thierry présent : argent et envoi au voyageur)

Vente réelle préparée par le fil bons cadeaux : **La bulle, 19 → 20 janvier 2027**,
Channex `f4fa5413-cb63-4088-902e-82a16d240895`, payée 50 € par carte cadeau et
70 € par Stripe. Attendu après le bouton :

1. réservation annulée chez Channex, nuit du 19 janvier rouverte ;
2. 70 € remboursés chez Stripe, et rien de plus ;
3. carte cadeau remontée seule à 50 € au passage suivant du cron ;
4. e-mail reçu (adresse de Thierry), montants justes ;
5. `booking_attempts` : `cancelled_at`, `cancelled_by`, `refund_cents = 7000`,
   `refund_status = 'fait'`.

⚠ C'est une annonce réelle : le clic se fait **sur go de Thierry**, au moment de la
recette.

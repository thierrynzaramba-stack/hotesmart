# Spec — Provenance des ventes directes

**Décision de Thierry du 27 décembre 2026, option B.** Demande de la session
marketing (campagne Google Ads de Noël : 177 clics, 99,55 €, 3 réservations
directes à 518 € dont on ignorait l'origine). La question « Comment nous
avez-vous connus ? » est **reportée** (décision du même jour).

## 1. Ce que le lot fait

1. `/book/<jeton>` et `/offrir/<jeton>` lisent, facultatifs : `utm_source`,
   `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `ref` (domaine du
   site d'origine), `ref_page` (chemin de la page), et le **nom d'hôte** du
   référent. Lecture côté page (`shared/provenance-page.js`, recopié en fin des
   deux pages, copie tenue identique par un test) ; **décision côté serveur**
   (`lib/provenance.js`, liste blanche, 100 caractères, valeur hors règle
   ignorée sans erreur).
2. Stockage au cœur : `booking_attempts.provenance` (écrit par `api/book-pay.js`),
   `gift_cards.provenance` (écrit par le webhook, depuis les metadata `prov_*`
   de la Session Stripe). La réservation créée se rattache à sa tentative par
   `provider_booking_id`. `api/channel-webhook.js` n'est pas touché.
3. Affichage : ligne « Provenance » dans la fiche réservation du calendrier
   (vente du moteur seulement), dans l'e-mail « Nouvelle réservation » et dans
   l'e-mail « Carte cadeau vendue » (la notification existait déjà :
   `prevenirHote`, lib/bons-cadeaux/webhook.js).
4. Bilan : bloc « Ventes par source » dans l'app Réservation directe, pour
   chaque hôte (titulaire), sur une période choisie (30 j, 90 j, 12 mois,
   depuis le 1er janvier).

## 2. Contraintes tenues

- Liens sans paramètres : inchangés (tout est facultatif).
- **Code d'une carte** : aucune clé lue ne le porte ; `ref_page` et `referrer`
  refusent `?`, `#`, `=` et `&` ; le référent est réduit à son nom d'hôte.
- Aucun cookie, aucun stockage local, aucun traceur.
- Aucune donnée personnelle : noms de campagne et de domaines.
- Marque blanche du moteur : le bloc de page ne nomme pas le produit (les
  domaines HôteSmart sont écartés par le serveur).

## 3. Inventaire (règle « la forme ne supprime jamais le fond »)

- `gift_cards.source` et le paramètre `utm_source` de `/offrir` : **conservés**
  (cartes d'avant le lot, compatibilité). L'e-mail lit d'abord la provenance
  complète, sinon `source`.
- E-mail « Carte cadeau vendue » : la ligne affichait la valeur brute ou
  « non renseignée » ; elle affiche maintenant un libellé lisible ou
  « Direct / inconnu » (tests d'origine mis à jour). Une valeur hors liste
  blanche n'est plus affichée du tout (elle était échappée).
- Retour d'un paiement annulé (`/offrir`) : portait `utm_source` ; porte
  désormais toute la provenance (le référent revient comme `ref`).

## 4. Case PERFORMANCE

1. **Endpoint d'écran** : sans objet pour la fiche (le détail
   `GET /api/calendar?booking=` lit la provenance EN PARALLÈLE, +1 requête
   comptée dans `Server-Timing`). Bilan : branche `vue=sources` de
   `/api/booking-links`, **une** requête.
2. **Donnée non urgente** : le bilan est une statistique. ⚠ **Écart assumé, à
   valider** : il n'est pas pré-calculé par le cron. Il est lu **sur un geste
   seulement** (« Afficher »), jamais au chargement, par un agrégat SQL indexé
   (`ventes_par_source`, index partiel `booking_attempts_compte_date_idx`) sur
   des colonnes **écrites une fois à la vente** — même architecture que le bloc
   Revenus (« le payload n'est lu qu'une fois, l'écran lit un agrégat SQL »,
   décision du 27 octobre 2026). Volume : les ventes directes d'un compte (des
   dizaines par an). Si le volume l'exige, une table de résumé quotidienne
   remplacera la fonction sans changer l'écran.
3. **Cache navigateur** : aucun (montants encaissés ; page déjà sans cache).
4. `private, no-store` : posé avant le premier refus (existant dans
   `api/booking-links.js`).
5. **Statiques** : aucun fichier ajouté au chargement des pages de vente (bloc
   en ligne, ~1,6 Ko) ; CSS dans `shared/ui.css` existant.
6. **Troncature à 1000 lignes** : l'agrégat rend une ligne par source.
7. **Budget** : chargement de l'app inchangé (un appel,
   `tests/budget-ecran.test.js`) ; le bilan part sur un geste.
8. **Mesure avant / après** : chargement de l'app : 1 appel avant, 1 appel après ;
   fiche réservation : +1 requête en parallèle ; pages de vente : 0 requête
   ajoutée, +1,6 Ko de HTML. Octets mesurés en recette.

## 5. Dettes

- Les libellés de canal sont en français dans les trois langues
  (« Direct / inconnu », « Site … ») : à traduire si un hôte non francophone
  arrive.
- Bilan réservé au titulaire : l'agrégat n'est pas borné aux biens d'un membre
  délégué.
- Question « Comment nous avez-vous connus ? » : reportée.
- Envoi des ventes au Google Analytics de l'hôte (Measurement Protocol, sans
  cookie) : lot à part, non décidé.

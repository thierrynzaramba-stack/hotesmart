# Spec — Bons cadeaux dans l'app Réservation directe

Brief de Thierry du 29 novembre 2026 (« Brief Claude Code — Bons cadeaux dans
HôteSmart »). Références : maquette validée du bon et de l'e-mail
(https://claude.ai/artifact/UKyqF2guuehYajkHanpyXD), offre et conditions
(https://claude.ai/artifact/HM6BTPGJ5TWyc6rRvfhNvs).

**Statut : AUCUN CODE.** Spec et découpage à valider. Les questions du §4
attendent Thierry ; rien ne démarre avant ses réponses et son go, lot par lot.

Lecture du dépôt faite sur `main` = `eebf6e886613cd3321b91365b389110b0df7ecfa`.

---

## 1. La demande, en une phrase

Un visiteur d'un site vitrine achète en ligne un bon d'un montant libre
(50 € minimum), le paie chez l'hôte par Stripe et reçoit aussitôt le bon en PDF
(lot A, avant le 8 décembre) ; le bénéficiaire le dépense ensuite en tapant son
code dans le moteur de réservation, qui déduit la valeur du séjour (lot B,
janvier).

Premier bon vendu : « Rien que nous deux », valable sur Ofuro Futari et La
bulle, pas sur Cœur de vie 23. Le module sert ensuite à tout hôte.

---

## 2. Ce qui existe déjà, et que le module réutilise

| Besoin | Ce qui existe | Où |
|---|---|---|
| Encaisser chez l'hôte | Clé Stripe RESTREINTE de l'hôte, chiffrée, **une par compte HôteSmart** (`stripe_accounts.user_id`) | `lib/stripe-hote.js` (`cleDeLHote`, l. 164) |
| Savoir qu'un paiement a abouti | Webhook **par hôte** `/api/book-webhook/<jeton>`, signature vérifiée sur le corps brut, rejeux et transitions gardés | `api/book-webhook.js` |
| Événements reçus | `checkout.session.completed`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded` | `lib/stripe-hote.js` l. 28-33 |
| Rembourser | `stripe.refunds.create` avec clé d'idempotence ; le droit `Charges and Refunds : écriture` est déjà exigé de l'hôte | `lib/moteur-creation.js` `rembourser`, `apps/reservation-directe/paiements.html` l. 122 |
| E-mail sous l'enseigne de l'hôte | `envoyerHtml` : clé Brevo du compte, expéditeur vérifié, issue incertaine jamais rejouée — **mais pas de pièce jointe** | `lib/email-guestflow.js` l. 236 |
| Page publique en marque blanche | `/book/<token>` : page autonome, trilingue, aucun CSS externe, jeton de 43 caractères dans `booking_links` | `pages/book.html`, `api/book-public.js`, `lib/moteur-coeur.js` |
| Page ouverte par un jeton secret | Facture voyageur : jeton dans le **fragment** (`/facture#<jeton>`), stocké **haché**, lu par POST | `api/facture-publique.js`, `docs/kb/facture-voyageur.md` |
| Chiffrement d'un secret | AES-256-GCM, clé `BOOKING_SECRET_ENCRYPTION_KEY` | `lib/chiffrement.js` |
| Tenue à durée limitée | `write_locks` + TTL, tenue du moteur à 35 min | `lib/reservation-directe.js`, `lib/moteur-paiement.js` |
| Création CRS après paiement, refus certain → remboursement, issue incertaine → alarme | `creerDepuisTentative`, `alerterReveil` | `lib/moteur-creation.js` |
| Biens qui changent d'UUID (bascule vers un bien neuf) | Liste des tables clées sur l'UUID | `migrations/2026-09-10-transfert-vers-bien-neuf.sql` l. 109-110 |

Ce qui n'existe pas : **aucune bibliothèque PDF** dans `package.json` (déjà noté
par la spec facture, §3 l. 118), aucune limitation de débit sur les endpoints
publics (dette 1 du KB moteur), aucune pièce jointe dans les envois Brevo.

Compteur de fonctions Vercel : **78** fichiers sous `api/`, plafond 100.

---

## 3. Ce que je challenge dans le brief

Chaque point porte une recommandation. Ceux qui touchent au produit sont
repris en question au §4.

### 3.1 Ne rien stocker avant le paiement

Le brief crée le bon « à la confirmation du paiement ». Je propose d'aller
jusqu'au bout : **aucune ligne en base avant le paiement**. Les champs saisis
par l'acheteur (nom, prénoms du bénéficiaire, « de la part de », message,
langue, provenance) voyagent dans les `metadata` de la Checkout Session
(500 caractères par valeur, message borné à 300). Le webhook crée le bon depuis
la Session.

Ce que ça apporte :
- **le montant du bon est celui que Stripe a encaissé** (`amount_total` de la
  Session signée), jamais un chiffre envoyé par le navigateur ;
- **aucune donnée personnelle d'un acheteur qui n'a pas payé** chez nous, donc
  aucune purge à construire (le moteur, lui, doit anonymiser `booking_attempts`
  à 30 jours) ;
- aucun cron, conformément au brief.

### 3.2 Le code ne se stocke pas en clair

Un code de bon est un titre au porteur : qui le lit le dépense. Proposition :
- `code_hash` = HMAC-SHA256 du code normalisé, clé dérivée de
  `BOOKING_SECRET_ENCRYPTION_KEY` (aucune nouvelle variable). Un simple SHA-256
  ne suffit pas : 50 bits se cassent hors ligne en quelques jours de GPU ;
  avec une clé secrète, une fuite de la table ne donne rien ;
- `code_chiffre` = le code chiffré par `lib/chiffrement.js`, pour **refaire le
  PDF** (bon perdu, renvoi) ;
- `code_fin` = les 4 derniers caractères, pour l'affichage dans la liste de
  l'hôte. La recherche par code complet passe par le HMAC.

Format : préfixe de l'offre + 10 caractères tirés par `crypto.randomInt` dans
`23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (32 signes, ni 0/O ni 1/I) = 50 bits,
affiché `RQND-7KQ2M-X9HTA`. La saisie ignore casse, espaces et tirets.

⚠ La maquette affiche « Bon n° RQND-0001 » : c'est un numéro séquentiel. Le bon
n'aura qu'un identifiant, le code aléatoire ; la ligne « Bon n° » disparaît ou
répète le code.

### 3.3 Le lien du bon imprimable passe par le fragment

Le brief met le jeton « dans l'URL ». Je propose le motif de la facture :
`/bon#<jeton>`, jeton de 32 octets **stocké haché**, lu par POST. Un fragment
n'entre ni dans les journaux Vercel ni dans l'en-tête Referer. Le jeton du bon
imprimable est distinct du code : le lien montre le code, mais ne permet rien
d'autre.

### 3.4 Biens éligibles : une table, pas une liste

Le brief met « biens éligibles » dans `gift_cards`. Une colonne tableau
d'UUID échapperait à `transfert-vers-bien-neuf` : le jour où un bien bascule
vers un bien neuf, le bon cesserait d'être valable sur lui, sans erreur.
Proposition : tables de liaison avec vraie clé étrangère
(`gift_card_offer_properties`, `gift_card_properties`), **ajoutées à la liste
de `transfert-vers-bien-neuf` dans la migration du lot**.

Et l'éligibilité est **figée sur chaque bon au moment de l'achat** (copie de
l'offre) : l'acheteur a payé pour Ofuro et La bulle ; si l'hôte change son
offre ensuite, les bons déjà vendus ne perdent rien. Question P3.

### 3.5 L'atomicité vient d'une fonction SQL, pas de `write_locks`

Le brief propose un marqueur d'intention comme pour le verrou
anti-surréservation. Pour un solde, une transaction SQL fait mieux :
`select … for update` sur la ligne du bon, contrôle du solde disponible,
écriture du mouvement et du nouveau solde, dans une seule fonction. Deux
onglets qui débitent en même temps : le second attend le premier, puis lit le
solde à jour.

Le marqueur à durée limitée reste, mais **dans la table des mouvements** : une
« tenue » (lot B) réserve un montant pendant que le voyageur paie le
complément. Le solde disponible = solde − tenues non expirées. Une tenue
expire d'elle-même par sa date : aucun cron.

### 3.6 Le ré-crédit automatique seulement quand rien n'a été vendu

Le brief ré-crédite le bon « si la réservation est annulée et remboursée selon
la politique du bien ». Je propose de distinguer :
- **création CRS refusée avec certitude** (rien n'existe chez le provider) →
  ré-crédit **automatique** du bon, remboursement de la part carte : c'est
  exactement l'échec certain du moteur ;
- **réservation annulée plus tard** → ré-crédit **par un geste de l'hôte**
  (« Re-créditer », proposé sur la fiche de la réservation annulée), jamais
  automatique. La bulle est non annulable : un ré-crédit automatique à
  l'annulation rendrait de l'argent que la politique ne rend pas. Question P6.

### 3.7 L'issue incertaine : le bon reste débité

« Ni débit définitif ni rejeu » : si le POST CRS a une issue incertaine, la
somme du bon **reste indisponible** (comme l'argent carte reste encaissé),
l'alarme « argent en suspens » part avec les faits, et seul un geste humain
tranche (confirmer, ou re-créditer). Libérer la somme par expiration rendrait
le bon dépensable deux fois si la réservation existe.

### 3.8 Le paiement de secours d'avant le lot A va sonner l'alarme

Le brief propose, en attendant le lot A, un lien de paiement Stripe de
secours. Ce lien crée des Checkout Sessions **sur le compte de l'hôte**, donc
le webhook du moteur les reçoit, ne trouve aucune tentative, et lève
**« paiement ORPHELIN »** à chaque vente (`api/book-webhook.js` l. 160-168,
seuil 1, e-mail et SMS fondateur). Sans danger, mais à savoir. Le lot A1 range
ces Sessions à part (`payment_link` renseigné → simple trace, sans alarme).

### 3.9 Un défaut du moteur trouvé en lisant (préexistant, hors lot)

Le webhook du moteur traite `checkout.session.completed` comme un paiement
réussi **sans lire `payment_status`**, et `api/book-pay.js` ne fixe pas
`payment_method_types`. Si l'hôte active dans Stripe un moyen de paiement à
confirmation différée (prélèvement SEPA par exemple), la Session se termine en
`payment_status: 'unpaid'` : le moteur créerait la réservation **sans que
l'argent soit arrivé**. Pour les bons : carte seule (Apple Pay et Google Pay
inclus) et `payment_status === 'paid'` exigé. Pour le moteur : à ouvrir comme
dette, à trancher par Thierry.

### 3.10 Une seule bibliothèque PDF pour le dépôt

L'étape 3 de la facture voyageur aura besoin d'un PDF elle aussi. Le choix du
§6.2 doit servir les deux : deux bibliothèques PDF dans un même dépôt, c'est
deux façons de casser.

---

## 4. Questions pour Thierry

### 4.1 Les quatre questions ouvertes du brief

1. **Ofuro Futari et La bulle sur le même compte Stripe ?** Le code y répond :
   la clé Stripe est **par compte HôteSmart** (`stripe_accounts.user_id`). Deux
   biens du même compte encaissent forcément sur le même Stripe. À vérifier
   seulement : les deux biens sont bien sur ton compte (V1).
2. **Bibliothèque PDF** : `pdfkit` (licence MIT, maintenue, mise à jour en
   novembre 2026, JavaScript pur, sans binaire). Elle sait embarquer les
   polices de la maquette (Outfit et Inter, licence OFL, fichiers dans le
   dépôt), couper un texte long (le message) et dessiner des rectangles
   arrondis. Écartés : Chromium sans interface (≈ 60 Mo, démarrage lent, mémoire),
   `pdf-lib` (plus maintenue depuis 2021, pas de retour à la ligne), tout
   service externe payant. Détail §6.2.
3. **Revenus et YieldFlow** : d'accord avec la proposition, et elle tombe
   d'elle-même. La réservation part chez Channex avec le **prix total du
   séjour** (part bon + part carte) : `bookings_snapshot`, le bloc Revenus et
   YieldFlow lisent ce total, sans une ligne de code. La vente du bon, elle,
   n'est pas un revenu de séjour et n'apparaît nulle part dans les revenus.
4. **Taxe de séjour** : la question ne se pose pas aujourd'hui. Le total du
   moteur est **hors taxe de séjour** (`docs/specs/spec-taxe-sejour.md` :
   « Offline / direct → hors taxe ») ; il vaut nuits + supplément voyageurs
   (`lib/moteur-reservation.js` l. 423-427). Le bon se déduit du total que le
   moteur fait payer ; le jour où le moteur ajoutera la taxe, le bon la
   couvrira sans changement.

### 4.2 Décisions produit à prendre (ma recommandation en premier)

- **P1. La date de fin s'applique à quoi ?** (a) Le code doit être valide **le
  jour de la réservation**, le séjour peut être après — *recommandé*, plus
  simple et plus généreux ; (b) le séjour lui-même doit finir avant la date
  de fin. Les conditions du coffret parlent de (b) pour un report.
- **P2. « Deux personnes au maximum »** (maquette et conditions) : le moteur
  refuse le code si le voyageur réserve pour plus de 2 — *recommandé* :
  plafond porté par l'offre (`max_guests = 2`), message clair.
- **P3. Éligibilité figée à l'achat** (*recommandé*, §3.4) ou qui suit
  l'offre.
- **P4. « Annuler » (rétractation)** : bouton disponible **14 jours après
  l'achat et si le bon n'a pas servi**, remboursement intégral automatique —
  *recommandé*. Après 14 jours, pas de bouton : un geste commercial se fait
  dans Stripe, et le webhook l'enregistre (§6.4).
- **P5. Un seul code par réservation** dans le moteur — *recommandé*. Deux
  bons pour un séjour : par l'hôte, à la main.
- **P6. Ré-crédit à l'annulation d'une réservation** : par geste de l'hôte,
  jamais automatique — *recommandé* (§3.6).
- **P7. Montant maximum** : les cartes cadeaux sont une cible classique des
  cartes volées (on achète un bon, on le dépense avant l'opposition).
  *Recommandé* : plafond de 500 € par bon, réglable par offre ; montants en
  euros entiers.
- **P8. Langue du bon et de l'e-mail** : celle de la page où l'acheteur a
  payé — *recommandé*. Il faut alors tes textes en espagnol et en anglais
  (je les prépare, tu valides).
- **P9. Texte « Pour réserver » imprimé sur le bon** : au lot A, « écrivez à …
  ou appelez le … » (ton e-mail et ton téléphone, à me donner). Les bons
  imprimés avant le lot B garderont ce texte, qui restera vrai.
- **P10. Écran de l'hôte** : dans l'app Réservation directe actuelle (même
  présentation que les liens de réservation, ordinateur d'abord) —
  *recommandé* pour tenir le délai ; la version mobile te sera proposée en
  fin de chantier (règle « le mobile suit l'ordinateur »).
- **P11. Coffrets à prix fixe** (299 € et 219 €, doc des conditions) : hors
  de ce chantier. Le modèle les permet (une offre a un type) ; à confirmer.

### 4.3 À vérifier par toi (une réponse suffit)

- **V1.** La bulle et Ofuro Futari sont bien sur **ton** compte HôteSmart.
- **V2.** Le moteur vend-il aujourd'hui en production, sur ces deux biens
  (lien de réservation actif, `BOOKING_ENGINE_PAYMENT` ouvert, Stripe en mode
  **live** sur l'écran Paiements) ? Sinon, le lot B ne sert à rien tant que ce
  n'est pas le cas, et l'achat réel de la recette du lot A exige le mode live.
- **V3.** Ton compte a un expéditeur Brevo vérifié (sinon l'e-mail du bon part
  sous l'enseigne HôteSmart, avec un incident — même règle que la confirmation
  de réservation, décidée le 17 septembre).
- **V4.** Ofuro Futari est-il un bien Channex ? Le moteur ne vend pas un bien
  sans écriture CRS (`sans_ecriture_crs`, KB moteur §7 bis), et son calendrier
  s'arrête au 2 janvier d'après le doc des conditions.

---

## 5. Les données

Une seule migration par lot, rejouable (`if not exists`, `drop policy if
exists`). Montants **en centimes entiers**.

### 5.1 `gift_card_offers` — l'offre que l'hôte vend (lot A)

`id`, `user_id`, `token` (43 caractères, index unique : l'URL publique
`/offrir/<token>`), `kind` (`montant` seul codé), `name` (« Rien que nous
deux »), `code_prefix` (`RQND`, 2 à 6 lettres), `min_cents` (5000),
`max_cents` (P7), `suggested_cents int[]`, `validity_months` (12),
`max_guests` (P2), `currency`, `content jsonb` (textes du bon et de l'e-mail
par langue : marque, titre, sous-titre, carte de chaque bien, ligne « pour
réserver », conditions), `active`, `created_at`, `updated_at`.

Biens : `gift_card_offer_properties (offer_id, property_id uuid FK, user_id)`.

### 5.2 `gift_cards` — un bon vendu (lot A)

`id`, `user_id`, `offer_id`, `code_hash` (unique), `code_chiffre`,
`code_fin`, `initial_cents`, `balance_cents`, `currency`, `purchased_at`,
`expires_on` (date, achat + 12 mois, Europe/Paris, **incluse**), `status`
(`active` | `spent` | `cancelled` ; « expiré » se **lit** de `expires_on`,
aucun cron), `buyer_name`, `buyer_email`, `recipient_names`, `from_name`,
`message`, `lang`, `source` (utm du site vitrine), `checkout_session_id`
(unique : c'est l'idempotence du webhook), `payment_intent_id`,
`print_token_hash`, `buyer_email_status`, `host_email_status`, `created_at`.

Biens figés : `gift_card_properties (gift_card_id, property_id uuid FK, user_id)`.

### 5.3 `gift_card_movements` — le journal (lot A)

`id`, `gift_card_id`, `user_id`, `kind` (`achat` | `utilisation` |
`recredit` | `annulation` | `tenue` au lot B), `amount_cents` (signé),
`balance_after_cents`, `hold_expires_at` (tenues seulement),
`booking_attempt_id` (lot B), `note`, `actor` (UUID du profil, ou `moteur`,
ou `webhook`), `created_at`.

**Immuable pour de vrai** : un trigger `before update or delete` lève une
exception. La RLS ne suffit pas : la service key la contourne. Une erreur se
corrige par un mouvement inverse, jamais par une réécriture.

`balance_cents` sur le bon est une copie du dernier `balance_after_cents`,
écrite **dans la même transaction** que le mouvement. Un test et un script de
vérification comparent les deux (le brief : « le solde se vérifie par ce
journal »).

### 5.4 Les fonctions SQL (le seul chemin d'écriture d'un solde)

`bon_creer`, `bon_debiter`, `bon_recrediter`, `bon_annuler` (lot A),
`bon_tenir`, `bon_convertir_tenue` (lot B). Chacune :
- prend `p_user` et refuse un bon d'un autre compte (elle tourne en
  `security definer`, donc contourne la RLS — même précaution que
  `rekeying_compter`) ;
- verrouille la ligne (`for update`), contrôle statut, date de fin et solde
  disponible, écrit le mouvement et le solde ensemble ;
- est **retirée à `anon` et `authenticated`** (`revoke execute … from public,
  anon, authenticated`) : Supabase expose sinon toute fonction en RPC à
  n'importe quel visiteur.

### 5.5 RLS

Activée sur les cinq tables, politiques `user_id = auth.uid()` en lecture
(REVIEW.md règle 5), **aucune politique pour `anon`** (comme `booking_links` :
sinon on énumère les jetons d'offre), aucune politique `update`/`delete` sur
les mouvements. Les endpoints écrivent en service key, gardés.

---

## 6. Lot A — vendre automatiquement

### 6.1 A1 — la vente, le bon, l'e-mail avec lien (le cœur du lot)

**Parcours.**
1. `/offrir/<token>?utm_source=…` : page publique autonome, en marque
   blanche, trilingue, polices **hébergées chez nous** (la page du moteur
   n'appelle aucun CSS externe ; un lien Google Fonts transmettrait l'adresse
   IP du visiteur à Google). Elle montre l'offre, les biens, les montants
   suggérés et un champ libre, le formulaire (nom, e-mail, prénom(s) du
   bénéficiaire, « de la part de », message), les conditions.
2. `POST /api/bon-public` `{ action: 'acheter' }` : l'offre est résolue par
   son jeton (inactive ou inconnue → 404 identique), le montant est contrôlé
   (entier, min, max), la Checkout Session est créée **avec la clé de l'hôte
   propriétaire de l'offre**, carte seule, `metadata.source =
   'hotesmart-bon'`, libellé = nom de l'offre (marque blanche), URLs de retour
   **bâties côté serveur** (REVIEW.md règle 11). Le navigateur est redirigé.
3. Retour `?paiement=ok` : « Merci, votre bon arrive par e-mail ». La page de
   retour ne montre jamais le bon.
4. **Webhook** (`api/book-webhook.js`, étendu — pas de second webhook, aucun
   réglage Stripe à changer) : une Session `metadata.source = 'hotesmart-bon'`
   part vers `lib/bons-cadeaux/webhook.js` **avant** la recherche de
   tentative. Contrôles : `payment_status === 'paid'`, l'offre appartient au
   compte du jeton d'URL. Puis `bon_creer` (code, solde, date de fin, biens
   figés, mouvement `achat`), idempotent par `checkout_session_id`.
5. **E-mail à l'acheteur**, par la clé Brevo de l'hôte (`envoyerHtml`, étendu
   d'une pièce jointe facultative) : récapitulatif de la maquette, lien vers
   le bon imprimable, et le PDF dès A2. Issue enregistrée sur le bon ;
   rejeu de Stripe : on renvoie seulement si aucun envoi n'a été tenté, jamais
   après une issue incertaine (alarme à la place).
6. **E-mail à l'hôte** : « Bon vendu — 150 € — pour … — code se terminant par
   …» au profil propriétaire (même destinataire que `notif-hote-resa.js`).
7. Remboursement fait dans Stripe (`charge.refunded` intégral) sur un bon :
   bon `cancelled`, mouvement `annulation`. Sur un bon **déjà utilisé** :
   alarme, rien d'autre.
8. Session `payment_link` (lien de secours, §3.8) : trace, pas d'alarme.

**Page imprimable** `/bon#<jeton>` : la maquette A4 paysage, bouton
« Imprimer / Enregistrer en PDF », `noindex`, `private, no-store`, lue par
`POST /api/bon-public { action: 'lire' }`.

**Création de l'offre « Rien que nous deux »** : pas d'écran de réglage au
lot A (comme les liens de réservation à leurs débuts). Je te donne un SQL à
coller, avec les UUID de tes biens et les textes validés. L'écran de réglage
de l'offre vient après (§8).

### 6.2 A2 — le PDF joint

- `pdfkit`, A4 paysage (842 × 595 pt), dessiné d'après la maquette
  (1123 × 794 px = A4 à 96 ppp, facteur 0,75).
- Outfit (600, 700) et Inter (400, 500, 600) en TTF dans
  `lib/bons-cadeaux/polices/`, déclarés en `includeFiles` dans `vercel.json`
  pour la fonction du webhook ; les mêmes en woff2 pour les deux pages.
- **Un seul module de contenu** (`lib/bons-cadeaux/contenu.js`) donne les
  textes à la page imprimable ET au PDF : seule la mise en page est double. Un
  test compare les textes des deux rendus.
- Généré à la volée (quelques centaines de ms), jamais stocké : il se refait
  depuis le bon (`code_chiffre`). Pas de bucket.
- Cartes de biens : 1 ou 2 sur le bon (ton cas). Au-delà : dette notée.

### 6.3 A3 — l'écran de l'hôte

`apps/reservation-directe/bons.html` (P10), garde **titulaire seul**, comme
`api/booking-links.js` et `api/stripe-hote.js`.
- **Liste** : code (fin), montant, solde, date de fin, statut (expiré lu de la
  date), acheteur, bénéficiaire. Recherche par code complet. Pagination par
  curseur.
- **Utiliser** : montant ≤ solde disponible, note obligatoire (« séjour du …
  au … »). L'hôte crée ensuite la réservation manuelle comme aujourd'hui.
- **Re-créditer** : corrige une utilisation saisie par erreur, plafonné à ce
  qui a été utilisé, note obligatoire. Indispensable avec un journal immuable.
- **Annuler** (P4) : remboursement Stripe intégral (clé d'idempotence
  `gcrf_<id>`), puis mouvement `annulation`. Si l'écriture rate après le
  remboursement, le webhook `charge.refunded` rattrape.
- **Télécharger le PDF** et **Renvoyer le bon** par e-mail (« bon perdu »,
  doc des conditions).

### 6.4 Ce qui fait foi

| Fait | Source unique |
|---|---|
| Valeur du bon | `amount_total` de la Session Stripe signée |
| Solde | le journal, copié sur le bon dans la même transaction |
| Compte du bon | l'offre lue en base, comparée au compte du jeton de webhook |
| Expiration | `expires_on`, lue à chaque usage |

---

## 7. Lot B — accepter le code dans le moteur

### 7.1 B1 — le code à l'étape de paiement

1. Champ « Code cadeau » dans `pages/book.html`, à l'étape de paiement.
   `POST /api/book-public { action: 'verifier-code' }` montre la déduction
   avant de payer ; **le serveur recalcule tout** au paiement.
2. `api/book-pay.js` : sous le verrou du moteur, le code est résolu par son
   HMAC, puis contrôlé : compte du bon = compte du bien du lien (sinon
   « code invalide », même message qu'un code inconnu), bien éligible, bon
   actif et non expiré (P1), voyageurs ≤ `max_guests` (P2), solde disponible
   > 0. **Essais limités** : 5 codes faux par lien et par adresse IP (hachée)
   sur 15 minutes, compteur en table, purgé à l'insertion.
3. Déduction = min(solde disponible, total). Elle est figée sur la tentative
   (`gift_card_id`, `gift_card_cents`) ; `amount_cents` reste le total du
   séjour, et la part carte = total − bon.
4. **Part carte > 0** : `bon_tenir` (tenue = durée de la tenue des nuits +
   25 min, car la Session expire avant la tenue mais le webhook peut arriver
   après), puis Checkout Session de la part carte. Au `completed` :
   `bon_convertir_tenue`, puis création CRS. Une tenue expirée et dépensée
   entre-temps → échec certain → remboursement de la carte.
5. **Part carte = 0** : `bon_debiter` sous le verrou, tentative `paid` sans
   Stripe, création CRS immédiate. La page de retour est celle d'un paiement
   réussi.
6. **Refus certain du CRS** : ré-crédit automatique du bon + remboursement
   de la part carte s'il y en a une. **Issue incertaine** : le bon reste
   débité, alarme (§3.7).
7. La réservation part chez Channex avec le total du séjour ; le `meta` porte
   la part bon.

### 7.2 B2 — la fiche et l'annulation

- Fiche de réservation (`GET /api/calendar?booking=`) : « Payé par bon :
  80 € (code …TA) · par carte : 70 € », lu de la tentative.
- Réservation annulée payée en partie par bon : bouton « Re-créditer le bon »
  sur la fiche (P6), avec le montant proposé et modifiable.
- Écran des bons : chaque utilisation par le moteur renvoie à sa réservation.

---

## 8. Hors de ce chantier (à planifier ensuite)

- Écran de réglage de l'offre (montants suggérés, biens, textes) — le brief
  le veut « réglable par l'hôte » : au lot A, c'est un SQL que je te prépare.
- Coffrets à prix fixe (P11).
- Plus de deux biens par bon (mise en page).
- Limitation de débit sur `/api/bon-public` (même dette que le moteur) ;
  Stripe Checkout et Radar portent la protection d'ici là.
- Défaut `payment_status` du moteur (§3.9).
- Version mobile de l'écran des bons (proposée en fin de chantier).

---

## 9. Règles du dépôt, une par une

- **Isolation** : chaque fonction SQL prend `p_user` ; le compte vient de
  l'offre ou du bien lus en base, jamais de l'appelant ; le webhook compare le
  compte du jeton d'URL et celui de l'offre (comme pour les tentatives).
- **Argent** : aucun POST non idempotent rejoué ; remboursements avec clé
  d'idempotence ; issue incertaine = alarme, jamais correction automatique.
- **Clés Stripe** : déchiffrées dans la fonction seulement, messages passés
  par `sansSecrets` ; webhook existant étendu, liste d'événements inchangée.
- **Aucun cron**, rien de global : expiration et tenues lues par leur date.
- **Envoi** : un e-mail par achat, déclenché par un paiement réel — pas
  d'envoi de masse possible (REVIEW.md règle 2).
- **Envoi à un client** : l'e-mail à l'acheteur n'est pas un envoi au
  voyageur au sens strict, mais il en a les risques (un client qui a payé et
  ne reçoit rien). Je propose de lui appliquer l'exception du 27 octobre :
  **trois reviews** au plus sur A1 et A2.
- **Documentation** : `docs/kb/bons-cadeaux.md` créé avec le premier commit
  de code, mis à jour dans chaque commit ; KB moteur §11 au lot B.
- **Tests** : chaque test neuf rougit contre le code d'avant (règle 19) ; le
  double débit simultané est éprouvé **sur staging** par deux appels RPC
  parallèles, jamais avec la clé de prod (règle 21).

---

## 10. Case performance

**Pages publiques** (`/offrir/<token>`, `/bon#<jeton>`) : autonomes comme
`pages/book.html`, un appel de lecture, un appel au paiement.

**Écran des bons (A3)** :
1. Un endpoint d'écran : `/api/ecran/bons-cadeaux`, garde unique, lectures en
   parallèle (bons + noms des biens).
2. Donnée non urgente : **aucune**. Solde, statut, encours = état d'argent,
   catégorie **temps réel**, jamais de résumé.
3. Cache navigateur : **aucun** (état de paiement, interdit par la règle).
4. `private, no-store` posé avant le premier refus, 405 compris.
5. Fichiers statiques : page en ligne, rien à versionner hors des polices
   (`?v=<empreinte>`, cache long).
6. Lecture paginée par curseur (`created_at`, `id`), 50 par page.
7. Budget : 1 appel, 3 requêtes au plus, test qui compte les appels,
   `Server-Timing` avec le nombre de requêtes.
8. Mesure avant / après : avant = écran inexistant ; après = mesurée en
   recette (appels, requêtes, octets).

---

## 11. Découpage, ordre et estimation

| Lot | Contenu | Fonctions Vercel | Estimation (fil) |
|---|---|---|---|
| **A1** | migration, page d'achat, achat, webhook, bon, e-mails, page imprimable | +1 (`bon-public`) | 2 jours + reviews |
| **A2** | PDF joint | 0 | 1 jour |
| **A3** | écran de l'hôte, Utiliser, Re-créditer, Annuler, PDF, renvoi | +2 (`bons-cadeaux`, `ecran/bons-cadeaux`) | 1,5 jour |
| **B1** | code dans le moteur, tenue, part carte, part nulle, ré-crédit sur échec | 0 | 3 jours |
| **B2** | fiche, ré-crédit sur annulation | 0 | 1 jour |

78 + 3 = **81 fonctions** sur 100.

**Le lot A tient-il avant le 8 décembre ?** Oui pour **A1 + A2** — donc vendre
et livrer le PDF sans rien faire — si tes réponses au §4 arrivent le
30 novembre : A1 en recette staging le 3, en production le 4 ; A2 en
production le 6 ou le 7. Le risque, c'est la recette argent, qui exige ta
présence juste après chaque merge (règle 5 du chef de file).

**A3 vient juste après** (vers le 10-12 décembre) et c'est acceptable :
aucune utilisation n'est attendue avant Noël, et d'ici là une rétractation
se traite par un remboursement dans Stripe, que le webhook enregistre
(§6.1, point 7).

**Lot B** : B1 puis B2, début janvier, avant les premières utilisations.

Dépendances : A1 part de `main` ; A2 et A3 partent de `main` après A1 en
production ; B1 après A3 ; B2 après B1. Fichiers partagés avec d'autres
chantiers : `api/book-webhook.js` (A1), `pages/book.html` et
`api/book-pay.js` (B1), `api/calendar.js` (B2), `vercel.json` (A2, A3).

---

## 12. Ce que tu fais toi-même, étape par étape

1. Répondre au §4 (questions P, vérifications V), et me donner ton e-mail et
   ton téléphone pour la ligne « Pour réserver » (P9).
2. Valider les textes du bon et de l'e-mail en français, espagnol et anglais,
   et les montants suggérés (par exemple 50, 100, 150, 200 €).
3. **Staging** : connecter une clé Stripe **de test** restreinte depuis l'écran
   Paiements de staging (les comptes Stripe y sont effacés à chaque import,
   `docs/STAGING.md` §4). Le webhook de staging se crée tout seul.
4. **Staging** : coller la migration A1 dans l'éditeur SQL Supabase de
   staging, puis le SQL de l'offre de test. Je donne les deux fichiers.
5. **Recette staging** : acheter un bon avec la carte de test
   `4242 4242 4242 4242`, vérifier la page imprimable, puis (A3) Utiliser,
   Re-créditer, Annuler. ⚠ Staging n'envoie **aucun** e-mail (pas de clé
   Brevo) : l'e-mail se vérifie en production, et le PDF par le bouton
   « Télécharger » (A3) ou par un aperçu que je te fournis en A2.
6. **Go prod** au chef de file, puis coller la migration en production.
7. **Achat réel** : un bon de 50 € avec ta carte, réception de l'e-mail et du
   PDF, puis Annuler pour tester le remboursement (ou le garder).
8. Donner l'URL `/offrir/<token>` à l'agent des sites vitrines.
9. Pour le lot B : ouvrir le calendrier d'Ofuro Futari au-delà du 2 janvier,
   et passer `BOOKING_ENGINE_PAYMENT=true` sur staging pour la recette.

Aucun réglage Stripe ni Brevo nouveau en production : les droits de la clé
restreinte et les événements du webhook suffisent déjà.

---

## 13. Côté sites vitrines (pour l'agent des sites, pas pour ce fil)

Une page « Offrir » et une entrée de menu sur coeurdevie65.com et
ofurofutari.fr, bouton vers `/offrir/<token>?utm_source=<site>&utm_campaign=c1-offrez-une-nuit`.
La provenance est gardée sur chaque bon (`source`). En attendant A1 : le lien
de paiement Stripe de secours fonctionne, mais lève l'alarme « paiement
orphelin » à chaque vente (§3.8).

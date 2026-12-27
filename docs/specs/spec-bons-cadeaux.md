# Spec — Bons cadeaux dans l'app Réservation directe

Brief de Thierry du 29 novembre 2026 (« Brief Claude Code — Bons cadeaux dans
HôteSmart »). Références : maquette du bon et de l'e-mail
(https://claude.ai/artifact/UKyqF2guuehYajkHanpyXD), offre et conditions
(https://claude.ai/artifact/HM6BTPGJ5TWyc6rRvfhNvs).

**Statut : AUCUN CODE.** Spec relue par un sous-agent (15 constats, tous
intégrés, §14). **Questions produit tranchées par Thierry le 29 novembre 2026**
(§4). Rien ne démarre avant son go, lot par lot.

Lecture du dépôt faite sur `main` = `eebf6e886613cd3321b91365b389110b0df7ecfa`.

---

## 1. La demande, en une phrase

Un visiteur d'un site vitrine achète en ligne un bon d'un montant libre
(50 à 500 €), choisit sa date de début, le paie chez l'hôte par Stripe et
reçoit aussitôt le bon en PDF, avec un QR code ; le bénéficiaire scanne le QR,
choisit sa bulle et son séjour, et **paie en ligne avec le code du bon**, que
le moteur de réservation déduit du prix. **Réservation uniquement en ligne.**

Premier bon vendu : « Rien que nous deux », valable sur Ofuro Futari et La
bulle, pas sur Cœur de vie 23. Le module sert ensuite à tout hôte, qui pourra
créer ses offres et choisir leurs biens dans HôteSmart (lot C, §8).

---

## 2. Ce qui existe déjà, et que le module réutilise

| Besoin | Ce qui existe | Où |
|---|---|---|
| Encaisser chez l'hôte | Clé Stripe RESTREINTE de l'hôte, chiffrée, **une par compte HôteSmart** (`stripe_accounts.user_id`) | `lib/stripe-hote.js` (`cleDeLHote`, l. 164) |
| Savoir qu'un paiement a abouti | Webhook **par hôte** `/api/book-webhook/<jeton>`, signature vérifiée sur le corps brut, rejeux et transitions gardés | `api/book-webhook.js` |
| Événements reçus | `checkout.session.completed`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded` | `lib/stripe-hote.js` l. 28-33 |
| Rembourser | `stripe.refunds.create` avec clé d'idempotence ; le droit `Charges and Refunds : écriture` est déjà exigé de l'hôte | `lib/moteur-creation.js` `rembourser`, `apps/reservation-directe/paiements.html` l. 122 |
| E-mail sous l'enseigne de l'hôte | `envoyerHtml` : clé Brevo du compte, expéditeur vérifié — **sans repli ni pièce jointe** | `lib/email-guestflow.js` l. 236 |
| Repli plateforme d'un e-mail qui prouve un paiement | `envoyer()` de la confirmation (décision du 17 septembre) — `sendPlatformEmail` n'accepte pas de pièce jointe | `lib/email-voyageur.js` l. 252-284, `lib/platform-notify.js` l. 37 |
| Page publique en marque blanche | `/book/<token>` : page autonome, trilingue, aucun CSS externe, jeton de 43 caractères dans `booking_links` | `pages/book.html`, `api/book-public.js`, `lib/moteur-coeur.js` |
| Page ouverte par un jeton secret | Facture voyageur : jeton dans le **fragment** (`/facture#<jeton>`), stocké **haché**, lu par POST | `api/facture-publique.js`, `docs/kb/facture-voyageur.md` |
| Chiffrement d'un secret | AES-256-GCM, clé `BOOKING_SECRET_ENCRYPTION_KEY` | `lib/chiffrement.js` |
| Tenue à durée limitée | `write_locks` + TTL ; tenue des nuits du moteur = **45 min** (`TENUE_MINUTES`), Session expirée 10 min avant | `lib/moteur-paiement.js` l. 147 et 172-178 |
| Création CRS après paiement, refus certain → remboursement, issue incertaine → alarme | `creerDepuisTentative`, `echecCertain`, `alerterReveil`, `rattraperBloquees` | `lib/moteur-creation.js` |
| Politique d'annulation du bien | 4 politiques (`non_remboursable`, `j14`, `j7`, `flexible_j2`), figée sur la tentative ; remboursement de la carte = geste manuel de l'hôte dans Stripe (V1) | `api/book-pay.js` l. 249, `lib/email-voyageur.js` l. 40, spec moteur §6.5 |
| Tables « service seul » | `booking_links`, `booking_attempts` : politique `TO authenticated USING (false)` | `migrations/0000-schema-initial.sql` l. 4599 et 4625 |
| Biens qui changent d'UUID (bascule vers un bien neuf) | Liste des tables clées sur l'UUID | `migrations/2026-09-10-transfert-vers-bien-neuf.sql` l. 109-110 |

Ce qui n'existe pas : **aucune bibliothèque pour écrire un PDF** (`unpdf`, dans
`package.json`, ne fait que les lire) ni pour dessiner un QR code, aucune
limitation de débit sur les endpoints publics (dette 1 du KB moteur), aucune
pièce jointe dans les envois Brevo.

Compteur de fonctions Vercel : **78** fichiers sous `api/`, plafond 100.

---

## 3. Ce que je challenge dans le brief

### 3.1 Ne rien stocker avant le paiement

Le brief crée le bon « à la confirmation du paiement ». Je propose d'aller
jusqu'au bout : **aucune ligne en base avant le paiement**. Les champs saisis
par l'acheteur (nom, prénoms du bénéficiaire, « de la part de », message, date
de début, langue, provenance) voyagent dans les `metadata` de la Checkout
Session (500 caractères par valeur, message borné à 300). Le webhook crée le
bon depuis la Session.

Ce que ça apporte :
- **le montant du bon est celui que Stripe a encaissé** (`amount_total` de la
  Session signée), jamais un chiffre envoyé par le navigateur ;
- **aucune donnée personnelle d'un acheteur qui n'a pas payé** chez nous, donc
  aucune purge à construire ;
- aucun cron, conformément au brief.

⚠ Les `metadata` d'une Session ne sont recopiées **ni sur le PaymentIntent ni
sur la Charge**. Les remboursements (`charge.refunded`) ne les voient donc pas :
la Session pose aussi `payment_intent_data.metadata` (source, offre), et le bon
garde son `payment_intent_id` (§6.1, point 7).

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
n'entre ni dans les journaux Vercel ni dans l'en-tête Referer.

Même règle pour le **QR code** (§6.2) : il mène à `/utiliser/<jeton de
l'offre>#<code>`. Le code est déjà imprimé sur le bon ; le mettre dans le
fragment le pré-remplit sans le faire passer par un serveur.

### 3.4 Les biens éligibles : une table de liaison, sur l'offre

**Décision de Thierry (D3) : les biens d'un bon suivent l'offre.** Il n'y a
donc pas de copie par bon : le moteur lit les biens de l'offre au moment de
l'usage.

Une colonne tableau d'UUID échapperait à `transfert-vers-bien-neuf` : le jour
où un bien bascule vers un bien neuf, l'offre cesserait d'être valable sur lui,
sans erreur. D'où une **table de liaison avec vraie clé étrangère**,
`gift_card_offer_properties`, **ajoutée à la liste de
`transfert-vers-bien-neuf` dans la migration du lot**.

Chaque ligne porte aussi le **lien de réservation** à utiliser pour ce bien
(`booking_link_id`) : c'est vers lui que la page « Utiliser mon bon » envoie le
bénéficiaire. Le coefficient de prix et la provenance du lien s'appliquent donc
aussi aux séjours payés par bon.

⚠ Corollaire de D3 : retirer un bien de l'offre le retire **aussi des bons
déjà vendus**. Au lot A, l'offre se règle par SQL ; au lot C, l'écran prévient
« N bons en cours ne seront plus valables sur ce bien » avant d'enregistrer.

### 3.5 L'atomicité vient d'une fonction SQL ; la tenue vit hors du journal

Le brief propose un marqueur d'intention comme pour le verrou
anti-surréservation. Pour un solde, une transaction SQL fait mieux :
`select … for update` sur la ligne du bon, contrôle du solde disponible,
écriture du mouvement et du nouveau solde, dans une seule fonction. Deux
onglets qui débitent en même temps : le second attend le premier, puis lit le
solde à jour.

Le marqueur à durée limitée reste (lot B), mais **dans sa propre table,
`gift_card_holds`, pas dans le journal** : une tenue doit pouvoir passer
`levee` ou `convertie`, et le journal est immuable (§5.3). Une tenue ne change
pas le solde ; elle réduit le **disponible** :

> disponible = solde − somme des tenues `active` dont `expires_at` est future

Une tenue expire d'elle-même par sa date : aucun cron. Elle est **levée** sur
`checkout.session.expired`, sur échec certain et quand le voyageur change de
code ; **convertie** au paiement, dans la même transaction que le mouvement
`utilisation` qui débite le solde.

### 3.6 Le ré-crédit suit la politique d'annulation, et il est toujours rattaché

**Décision de Thierry (D6) : à l'annulation d'une réservation payée par bon,
on re-crédite le bon si l'annulation tombe dans le délai de remboursement de la
politique du bien.** Donc :
- **création CRS refusée avec certitude** (rien n'existe chez le provider) →
  ré-crédit **automatique** du bon, remboursement de la part carte ;
- **réservation annulée plus tard** → ré-crédit **automatique** de la part bon
  si la date d'annulation respecte la politique **figée sur la tentative**
  (`j14`, `j7`, `flexible_j2` : jusqu'à N jours avant l'arrivée ;
  `non_remboursable` : jamais). Hors délai : rien. La part carte reste le geste
  manuel de l'hôte dans Stripe, comme aujourd'hui (spec moteur §6.5) ;
- l'hôte garde un « Re-créditer » manuel pour les cas hors règle (geste
  commercial, erreur).

**Chaque ré-crédit désigne l'utilisation qu'il corrige** (`corrige_movement_id`),
plafonné à ce qui reste non re-crédité de cette utilisation. Un plafond global
par bon ne suffit pas : bon de 150 € utilisé pour 80 € puis 50 €, ré-crédit de
80 € par la fiche puis de 50 € par l'écran — le plafond global (130 €) laisse
passer, et 50 € sont offerts. Le ré-crédit automatique est unique par tentative
(comme `bkrf_<id>` pour le remboursement du moteur).

### 3.7 L'issue incertaine : le bon reste débité

« Ni débit définitif ni rejeu » : si le POST CRS a une issue incertaine, la
somme du bon **reste indisponible** (comme l'argent carte reste encaissé),
l'alarme « argent en suspens » part avec les faits, et seul un geste humain
tranche (confirmer, ou re-créditer). Libérer la somme par expiration rendrait
le bon dépensable deux fois si la réservation existe.

### 3.8 Pas de paiement de secours (D13)

Un lien de paiement Stripe de secours créerait des Sessions sur le compte de
l'hôte ; le webhook du moteur les prendrait pour des « paiements ORPHELINS »
(`api/book-webhook.js` l. 160-168), et l'anti-spam de cette alarme, qui porte
sur (type, bien vide) pendant une heure tous comptes confondus
(`lib/founder-notify.js` l. 306-319), **éteindrait pendant une heure l'alarme
d'un vrai orphelin du moteur**. Ces bons n'auraient de plus aucun code
utilisable. Décision : aucun lien de secours. A1 range quand même à part toute
Session portant un `payment_link` (trace, pas d'alarme).

### 3.9 Un défaut du moteur trouvé en lisant (préexistant, hors lot)

Le webhook du moteur traite `checkout.session.completed` comme un paiement
réussi **sans lire `payment_status`**, et `api/book-pay.js` ne fixe pas
`payment_method_types`. Si l'hôte active dans Stripe un moyen de paiement à
confirmation différée (prélèvement SEPA par exemple), la Session se termine en
`payment_status: 'unpaid'` : le moteur créerait la réservation **sans que
l'argent soit arrivé**. Pour les bons : carte seule (Apple Pay et Google Pay
inclus) et `payment_status === 'paid'` exigé. Pour le moteur : **dette 187**
(inscrite au registre le 8 décembre 2026), **soldée le même jour** sur décision
de Thierry : la Session du moteur ne propose plus que la carte, comme les bons
(`api/book-pay.js`, KB moteur §14).

### 3.10 Une seule bibliothèque pour écrire des PDF

L'étape 3 de la facture voyageur aura besoin d'écrire un PDF elle aussi. Le
choix du §6.2 doit servir les deux : deux bibliothèques d'écriture dans un
même dépôt, c'est deux façons de casser.

### 3.11 Le module des bons ne doit pas pouvoir casser le webhook du moteur

`api/book-webhook.js` est le seul chemin d'argent du moteur : toute exception
y rend 500, et une exception **avant** l'écriture `paid` laisse une tentative
payée en `pending`, ses nuits relâchées, sans alarme. Un `require` de
`pdfkit` ou une police absente en tête de module ferait tomber **tous** les
événements du moteur. Donc :
- les événements du moteur suivent leur chemin actuel **sans toucher au code
  des bons** : routage par `metadata.source` pour les Sessions, et pour
  `charge.refunded`, tentative cherchée d'abord, bon seulement si aucune
  tentative ne correspond ;
- le module des bons est chargé **paresseusement**, dans sa seule branche,
  sous son propre `try/catch` ;
- un test prouve qu'un événement du moteur passe avec le module des bons
  cassé.

### 3.12 L'interrupteur de vente n'est pas la validité des bons

Arrêter de **vendre** une offre (`sale_active = false`) ne doit jamais rendre
inutilisables les bons **déjà vendus** : ils restent valables jusqu'à leur date
de fin, sur les biens de l'offre. Deux colonnes distinctes, deux sens
distincts — la même confusion que `paused_at` / `booking_links.active` (KB
moteur §3.6).

---

## 4. Décisions de Thierry (29 novembre 2026)

### 4.1 Les quatre questions ouvertes du brief

1. **Même compte Stripe pour Ofuro Futari et La bulle ?** Oui par
   construction : la clé Stripe est **par compte HôteSmart**
   (`stripe_accounts.user_id`), et Thierry confirme que les deux biens sont
   sur son compte (V1).
2. **Bibliothèque PDF** : `pdfkit` (licence MIT, maintenue, mise à jour en
   novembre 2026, JavaScript pur, sans binaire), plus `qrcode` (MIT) pour la
   matrice du QR. `pdfkit` embarque les polices de la maquette (Outfit et
   Inter, licence OFL, fichiers dans le dépôt), coupe un texte long et dessine
   des rectangles arrondis. Écartés : Chromium sans interface (≈ 60 Mo,
   démarrage lent, mémoire), `pdf-lib` (plus maintenue depuis 2021, pas de
   retour à la ligne), tout service externe payant.
3. **Revenus et YieldFlow** : la réservation part chez Channex avec le **prix
   total du séjour** (part bon + part carte), donc le chiffre d'affaires et
   YieldFlow le comptent en entier. **D14 : la part bon est comptée dans le CA
   mais pas dans les « paiements à venir »** du bloc Revenus (aujourd'hui
   `lib/revenus/versement.js` l. 80 la daterait au mois du séjour). Corrigé au
   lot B2.
4. **Taxe de séjour** : la question ne se pose pas aujourd'hui. Le total du
   moteur est **hors taxe de séjour** (`docs/specs/spec-taxe-sejour.md` :
   « Offline / direct → hors taxe ») ; il vaut nuits + supplément voyageurs
   (`lib/moteur-reservation.js` l. 423-427). Le bon se déduit du total que le
   moteur fait payer ; le jour où le moteur ajoutera la taxe, le bon la
   couvrira sans changement.

### 4.2 Décisions produit

| # | Décision |
|---|---|
| D1 | La validité se juge **le jour de la réservation** ; le séjour peut avoir lieu après la date de fin. |
| D2 | **Aucun plafond de voyageurs** pour ce bon. ⚠ La mention « pour deux personnes au maximum » est **retirée** du bon, de l'e-mail et des conditions affichées. |
| D3 | Les biens d'un bon **suivent l'offre** (§3.4). |
| D4 | « Annuler » (rétractation) : **14 jours après l'achat, bon jamais servi**, remboursement intégral. Après : geste commercial dans Stripe, enregistré par le webhook. |
| D5 | **Un seul code** par réservation. |
| D6 | Ré-crédit à l'annulation **selon la politique du bien** : dans le délai de remboursement, on re-crédite (§3.6). |
| D7 | Montant : **50 à 500 €**, en euros entiers, réglable par offre. |
| D8 | Bon et e-mail dans **la langue de la page d'achat** (FR, ES, EN) ; je prépare l'espagnol et l'anglais, Thierry valide. |
| D9 | **Pas de coordonnées sur le bon : un QR code** mène à la page « Utiliser mon bon », où l'on choisit sa bulle et son séjour, puis on paie en ligne avec le code. |
| D10 | La page de l'hôte pour les bons est au **nouveau style (V5)**, ordinateur et téléphone. |
| D11 | Coffrets à prix fixe : **plus tard**. |
| D12 | Un ré-crédit sur un bon expiré repousse la date de fin à **aujourd'hui + 3 mois** si elle est plus proche. |
| D13 | **Aucun lien de paiement de secours** (§3.8). |
| D14 | Part bon : dans le CA, **pas** dans les paiements à venir. |
| D15 | Le QR mène à une page HôteSmart **« Utiliser mon bon »**, en marque blanche, qui montre les bulles de l'offre ; chacune ouvre sa page de réservation avec le code déjà rempli. |
| D16 | **L'acheteur choisit la date de début** du bon. |
| D17 | Date de fin = **début + 12 mois**. |
| D18 | Date de début au plus tôt : **le jour de l'achat**. |
| D19 | **Réservation uniquement en ligne** : aucun contact téléphonique ou e-mail pour réserver avec un bon. |
| D20 | Ordre : **tout livrer au mieux** — la vente et le PDF avant le 8 décembre, le code dans le moteur avant Noël (§11). |
| D21 | **Lot futur (C)** : créer ses offres et ses bons et choisir leurs biens dans HôteSmart ; l'architecture du lot A le prépare (§8). |
| D22 | *(1er décembre 2026, en recette du lot A1-bis ; amende D9 et D15)* **Un QR code PAR LOGEMENT sur le bon, vers le site du logement** — la réservation se fait sur le site, et le code se saisit dans une case « carte cadeau » avant le paiement (lot B1). La page « Utiliser mon bon » reste telle quelle, comme page d'**informations et de conditions**, atteinte par un **QR plus petit** que les deux autres. Détail : §15 bis. |
| D23 | *(1er décembre 2026, 16 h 46)* **« Carte cadeau », plus « bon cadeau »**, dans tout texte montré à l'acheteur, au bénéficiaire ou à l'hôte (pages, e-mails, alertes, sites vitrines), au féminin (« Cette carte a été annulée »). **Ne changent pas** : les adresses (`/bon`, `/utiliser`, qui sont dans les e-mails déjà envoyés), les noms du code et de la base, les journaux techniques, et les documents techniques, où « bon » reste le nom interne de l'objet. Détail : §15 ter. |
| D24 | *(2 décembre 2026)* Le petit QR « Infos et conditions » **en bas de la carte, au centre**, sous les conditions ; la carte réduit le texte d'un long message pour qu'il tienne. Détail : §15 quater. |
| D25 | *(2 décembre 2026, réponse revue par Thierry)* **B2 aussi avant Noël** : le ré-crédit automatique d'une carte après annulation dans le délai de la politique part **avec** B1, dès la mise en production. Détail : §16.8. |
| D26 | *(2 décembre 2026, réponse revue par Thierry)* La case « Carte cadeau » **s'affiche sur tous les logements** ; un code sur un logement hors offre est refusé. Détail : §16.8. |
| D27 | *(2 décembre 2026)* **Une API pour les sites vitrines** : coeurdevie65.com et ofurofutari.fr vérifient eux-mêmes un code et affichent solde, dates et un bouton « Réserver » par logement, code pré-rempli. La déduction reste sur la page de réservation d'HôteSmart. Un seul compteur d'essais faux : 5 par quart d'heure et par adresse IP. Détail : §16.9. |

### 4.3 Vérifications

- **V1.** La bulle et Ofuro Futari sont sur le compte de Thierry — **oui**.
- **V2.** Le moteur vend déjà en réel (Stripe live) sur les deux biens —
  **oui**. Ofuro Futari est donc vendable par le moteur.
- **V3.** Brevo est configuré avec un expéditeur vérifié — **oui**.
- **V4.** Le calendrier d'Ofuro Futari s'arrête au 2 janvier 2027 :
  **Thierry l'ouvrira plus tard**. D'ici là, un bon n'est utilisable sur Ofuro
  que pour les dates ouvertes.

### 4.4 Conséquence de D16, D18, D19 et D20 : le lot B passe avant Noël

Un bon peut débuter le jour de l'achat (D18), et l'on ne réserve qu'en ligne
(D19) : le code doit donc marcher dans le moteur **avant les premières
utilisations**, attendues dès Noël. Le lot B1 passe donc juste après A1 et A2,
avant l'écran de l'hôte (A3).

**Filet si B1 glisse** : la page « Utiliser mon bon » sait afficher « La
réservation avec votre bon ouvre le … » (date portée par l'offre) au lieu des
liens de réservation. Elle est livrée dans cet état au lot A1 ; B1 la bascule.
Elle ne montre **jamais** un lien de réservation tant que le moteur n'accepte
pas le code : le bénéficiaire paierait le plein prix.

---

## 5. Les données

Une migration par lot, rejouable (`if not exists`, `drop policy if exists`).
Montants **en centimes entiers**. Toutes les tables sont **service seul**
(§5.7).

### 5.1 `gift_card_offers` — l'offre que l'hôte vend (lot A)

`id`, `user_id`, `token` (43 caractères, index unique : `/offrir/<token>` et
`/utiliser/<token>`), `kind` (`montant` seul codé ; `coffret` au lot C ou
après, D11), `name` (« Rien que nous deux »), `code_prefix` (`RQND`, 2 à 6
lettres), `min_cents` (5000), `max_cents` (50000), `suggested_cents int[]`,
`validity_months` (12), `max_start_days` (délai maximum entre l'achat et la
date de début choisie), `currency`, `content jsonb` (textes du bon, de l'e-mail
et des pages, **par langue**), `sale_active` (on vend), `redeem_opens_on`
(date affichée par le filet du §4.4), `created_at`, `updated_at`.

Biens : `gift_card_offer_properties (offer_id, property_id uuid FK,
booking_link_id uuid FK, user_id)` — dans la liste de
`transfert-vers-bien-neuf` (§3.4).

### 5.2 `gift_cards` — un bon (lot A)

`id`, `user_id`, `offer_id`, `origin` (`stripe` ; `hote` au lot C : bon émis
par l'hôte sans paiement), `code_hash` (unique), `code_chiffre`, `code_fin`,
`initial_cents`, `balance_cents`, `refunded_cents` (cumul des remboursements
Stripe appliqués), `currency`, `purchased_at`, `starts_on` (date choisie par
l'acheteur, D16), `expires_on` (début + 12 mois, Europe/Paris, **incluse**,
D17), `status` (`active` | `spent` | `cancelled` ; « pas encore valable » et
« expiré » se **lisent** des dates, aucun cron), `buyer_name`, `buyer_email`,
`recipient_names`, `from_name`, `message`, `lang`, `source` (utm du site
vitrine), `checkout_session_id` (unique, nul pour `origin = hote`),
`payment_intent_id` (unique), `livemode` (mode du paiement, review 3 du code A1), `print_token_hash`, `buyer_email_status`
(`null` | `en_cours` | `envoye` | `repli` | `incertain` | `echec`),
`host_email_status`, `host_email_at`, `created_at`.

### 5.3 `gift_card_movements` — le journal (lot A)

`id`, `gift_card_id`, `user_id`, `kind` (`achat` | `emission` (lot C) |
`utilisation` | `recredit` | `annulation` | `remboursement`), `amount_cents`
(signé), `balance_after_cents`, `corrige_movement_id` (ré-crédit →
l'utilisation qu'il corrige), `booking_attempt_id` (lot B), `hold_id` (lot B),
`reason` (`echec_crs` | `annulation_politique` | `manuel` …), `note`, `actor`
(UUID du profil, ou `moteur`, ou `webhook`), `created_at`.

Unicités : une `utilisation` par `hold_id` ; un `recredit` automatique par
`booking_attempt_id`.

**Immuable pour de vrai** : un trigger `before update or delete` lève une
exception. La RLS ne suffit pas : la service key la contourne. Une erreur se
corrige par un mouvement inverse, jamais par une réécriture.

`balance_cents` sur le bon est une copie du dernier `balance_after_cents`,
écrite **dans la même transaction** que le mouvement. Un test et un script de
vérification comparent les deux (le brief : « le solde se vérifie par ce
journal »).

### 5.4 `gift_card_holds` — les tenues (lot B)

`id`, `gift_card_id`, `user_id`, `booking_attempt_id`, `amount_cents`,
`expires_at`, `status` (`active` | `convertie` | `levee`), `created_at`,
`updated_at`. Seule table du module dont les lignes changent d'état ; elle ne
porte aucun solde (§3.5).

### 5.5 `gift_card_code_checks` — les essais de code (lot B)

`link_id`, `ip_hash`, `created_at` : compteur des essais faux (§7.1), purgé à
l'insertion pour ce lien.

### 5.6 Les fonctions SQL (le seul chemin d'écriture d'un solde)

Lot A : `bon_creer`, `bon_debiter`, `bon_recrediter`, `bon_annuler`,
`bon_appliquer_remboursement`. Lot B : `bon_tenir`, `bon_lever_tenue`,
`bon_convertir_tenue`, `bon_debiter_tentative`. Lot C : `bon_emettre`. Chacune :
- prend `p_user` et refuse un bon d'un autre compte (elle tourne en
  `security definer`, donc contourne la RLS — même précaution que
  `rekeying_compter`) ;
- verrouille la ligne (`for update`) et écrit le mouvement et le solde
  ensemble ;
- est **retirée à `anon` et `authenticated`** (`revoke execute … from public,
  anon, authenticated`) : Supabase expose sinon toute fonction en RPC à
  n'importe quel visiteur.

**Qui contrôle quoi**, et ce n'est pas la même chose partout :

| Fonction | Statut `active`, `starts_on` ≤ aujourd'hui ≤ `expires_on` | Solde disponible |
|---|---|---|
| `bon_debiter`, `bon_tenir`, `bon_debiter_tentative` | oui (D1 : jugé le jour de la réservation) | oui |
| `bon_convertir_tenue` | **non** : la tenue a été posée sur un bon valable, le paiement a eu lieu pendant la tenue | la tenue seule |
| `bon_recrediter` | **non** : un bon `spent` repasse `active`, un bon expiré est prolongé (D12) | ce qui reste à re-créditer de l'utilisation visée |
| `bon_annuler` | `active`, aucune utilisation, **aucune tenue active**, achat il y a 14 jours au plus (D4) | — |

`bon_debiter_tentative` (part carte = 0) écrit **dans la même transaction**
le mouvement `utilisation` et le passage de la tentative en `paid` : deux
transactions laisseraient, sur un arrêt entre les deux, un bon débité et une
tentative `pending` dont les nuits se relâchent, sans alarme
(`rattraperBloquees` ne lit que `paid`).

### 5.7 RLS : service seul

**Toutes les tables du module sont « service seul »** : RLS activée,
politique `TO authenticated USING (false) WITH CHECK (false)`, `revoke all …
from anon, authenticated` — exactement comme `booking_links` et
`booking_attempts` (`migrations/0000-schema-initial.sql` l. 4599 et 4625), et
comme `taxes_sejour`.

C'est une **exception écrite à REVIEW.md règle 5** (politiques
`user_id = auth.uid()` sur les quatre opérations), pour deux raisons : une
politique `update` laisserait le navigateur réécrire `balance_cents`, et une
politique `select` livrerait `code_chiffre`, `code_hash`, `print_token_hash`
et les données de l'acheteur à tout jeton de session de l'hôte — alors que
`lib/stripe-hote.js` (l. 139-141) refuse de rendre un secret même chiffré. Les
écrans passent par leurs endpoints, gardés.

### 5.8 Ce que l'architecture prépare pour le lot C (D21)

- L'offre est une **ligne de table**, avec ses biens en table de liaison et
  ses textes par langue : l'écran du lot C l'écrit sans rien changer au reste.
- `kind` sur l'offre (`montant`, plus tard `coffret`) et `origin` sur le bon
  (`stripe`, plus tard `hote`) : un bon émis par l'hôte sans paiement passe
  par `bon_emettre` et le mouvement `emission`, sans toucher au webhook.
- **Un seul module de logique** (`lib/bons-cadeaux/`) : validité, disponible,
  contenu, code. Les pages, l'écran de l'hôte et le moteur l'appellent ; aucune
  règle n'est recopiée dans une page.
- Le jeton de l'offre sert les deux URL publiques (`/offrir`, `/utiliser`) :
  une offre créée au lot C a ses pages sans configuration de plus.

---

## 6. Lot A — vendre automatiquement

### 6.1 A1 — la vente, le bon, l'e-mail, la page « Utiliser mon bon »

**Parcours de l'acheteur.**
1. `/offrir/<token>?utm_source=…` : page publique autonome, en marque
   blanche, trilingue, polices **hébergées chez nous** (la page du moteur
   n'appelle aucun CSS externe ; un lien Google Fonts transmettrait l'adresse
   IP du visiteur à Google). Elle montre l'offre, les biens, les montants
   suggérés et un champ libre (50 à 500 €), la **date de début** (aujourd'hui
   par défaut, D16-D18), le formulaire (nom, e-mail, prénom(s) du
   bénéficiaire, « de la part de », message), les conditions.
2. `POST /api/bon-public` `{ action: 'acheter' }` : l'offre est résolue par
   son jeton (`sale_active` faux ou jeton inconnu → 404 identique), le montant
   et la date de début sont contrôlés, la Checkout Session est créée **avec la
   clé de l'hôte propriétaire de l'offre**, carte seule, `metadata` **et**
   `payment_intent_data.metadata` avec `source = 'hotesmart-bon'` et l'offre,
   libellé = nom de l'offre (marque blanche), URLs de retour **bâties côté
   serveur** (REVIEW.md règle 11). Le navigateur est redirigé.
3. Retour `?paiement=ok` : « Merci, votre bon arrive par e-mail ». La page de
   retour ne montre jamais le bon.
4. **Webhook** (`api/book-webhook.js`, étendu selon §3.11 — pas de second
   webhook, aucun réglage Stripe à changer) : une Session
   `metadata.source = 'hotesmart-bon'` part vers `lib/bons-cadeaux/webhook.js`.
   Contrôles : `payment_status === 'paid'`, l'offre appartient au compte du
   jeton d'URL. Puis `bon_creer` (code, solde, dates, mouvement `achat`),
   idempotent par `checkout_session_id`. Juste après, le PaymentIntent est
   **relu** : un remboursement déjà fait (arrivé avant que `completed`
   n'aboutisse, par un rejeu) est appliqué aussitôt.
5. **E-mail à l'acheteur**, calqué sur `envoyer()` de la confirmation de
   réservation :
   - l'envoi est **réservé** par une écriture conditionnelle
     (`buyer_email_status` passe de `null` à `en_cours`) : deux livraisons
     simultanées du webhook n'envoient pas deux e-mails ;
   - clé Brevo de l'hôte (`envoyerHtml`, étendu d'une pièce jointe
     facultative en A2) ; **tout échec non incertain** → **repli
     plateforme** (`sendPlatformEmail`, étendu lui aussi en A2) avec
     l'incident `bon_email_repli` ;
   - ⚠ *Changé au codage d'A1* : la version précédente faisait rendre 500 au
     webhook sur un échec transitoire, pour que Stripe rejoue. Le repli
     immédiat le rend inutile, suit l'arbitrage déjà pris pour la
     confirmation de réservation, et ne fait jamais échouer le webhook du
     moteur pour un e-mail. Aucun cron ;
   - issue **incertaine** → pas de repli, alarme ; les deux canaux muets →
     alarme qui réveille. Le contenu : récapitulatif de la maquette (corrigée,
     §6.2), lien vers le bon imprimable, PDF dès A2.
6. **E-mail à l'hôte** : « Bon vendu — 150 € — pour … — code se terminant par
   …» au profil propriétaire (même destinataire que `notif-hote-resa.js`).
7. **Remboursement fait dans Stripe** (`charge.refunded`), reconnu par la
   marque `hotesmart-bon` **de la Charge** (Stripe y copie les metadata du
   PaymentIntent) — **avant** le filtre qui ignore les remboursements
   partiels du moteur ; tout autre remboursement suit son chemin d'avant. Le
   bon se retrouve par `gift_cards.payment_intent_id` ; pas encore créé → 500,
   Stripe rejoue (*changé à la review du code A1*). `bon_appliquer_remboursement` applique l'**écart**
   entre `amount_refunded` (cumul Stripe) et `refunded_cents` (déjà appliqué),
   donc chaque rejeu est sans effet :
   - bon non entamé, remboursement intégral → `cancelled` ;
   - remboursement partiel → mouvement `remboursement`, le solde baisse
     d'autant ;
   - remboursement supérieur au solde restant (bon déjà en partie utilisé)
     → le reste est **gelé** (solde à 0, `cancelled`) et une alarme part.
8. Session portant un `payment_link` : trace, pas d'alarme « orphelin »
   (§3.8).

**Page imprimable** `/bon#<jeton>` : la maquette corrigée (§6.2), **QR code
compris dès A1** (SVG dessiné par le serveur, `qrcode`), A4 paysage,
bouton « Imprimer / Enregistrer en PDF », `noindex`, `private, no-store`, lue
par `POST /api/bon-public { action: 'lire' }`.

**Page « Utiliser mon bon »** `/utiliser/<jeton de l'offre>#<code>` (D15) :
autonome, marque blanche, trilingue. Elle montre les bulles de l'offre (lues
au moment de l'affichage, D3). Au lot A1, elle est livrée **en état
d'attente** (§4.4) : « La réservation avec votre bon ouvre le … ». B1 la
bascule : chaque bulle ouvre `/book/<token du lien>#code=<code>`, code
pré-rempli. Elle ne lit **pas** le bon : le solde ne s'affiche qu'au moteur,
après vérification du code (§7.1) — une page qui dirait le solde à qui détient
l'URL serait une seconde porte d'essai des codes.

**Création de l'offre « Rien que nous deux »** : pas d'écran au lot A ; je
donne un SQL à coller, avec les UUID des biens, leurs liens de réservation et
les textes validés. L'écran vient au lot C (§8).

### 6.2 A2 — le PDF joint, avec le QR code

- `pdfkit`, A4 paysage (842 × 595 pt), dessiné d'après la maquette
  (1123 × 794 px = A4 à 96 ppp, facteur 0,75). QR code par `qrcode`
  (matrice dessinée en carrés, vectorielle, nette à l'impression).
- **Maquette à corriger**, d'après les décisions :
  - « Pour réserver : écrivez à … ou appelez le … » → **QR code** et la phrase
    « Scannez pour réserver en ligne avec votre code » (D9, D19) ;
  - « pour deux personnes au maximum » retiré (D2) ;
  - « Valable jusqu'au … » → « Valable du … au … » (D16, D17) ;
  - « Bon n° RQND-0001 » retiré ou remplacé par le code (§3.2) ;
  - la même chose dans l'e-mail (« Comment réserver » : 1. scannez le QR ou
    ouvrez le lien, 2. choisissez votre bulle et vos dates, 3. entrez votre
    code au paiement).
- Outfit (600, 700) et Inter (400, 500, 600) en TTF dans
  `lib/bons-cadeaux/polices/`, déclarés en `includeFiles` dans `vercel.json`
  pour la fonction du webhook ; les mêmes en woff2 pour les pages. `pdfkit`,
  `qrcode` et les polices ne sont chargés **que** dans la branche des bons
  (§3.11).
- **Un seul module de contenu** (`lib/bons-cadeaux/contenu.js`) donne les
  textes à la page imprimable ET au PDF : seule la mise en page est double. Un
  test compare les textes des deux rendus.
- Généré à la volée, jamais stocké : il se refait depuis le bon
  (`code_chiffre`). Pas de bucket.
- Cartes de biens : 1 ou 2 sur le bon. Au-delà : dette notée. Comme les biens
  suivent l'offre (D3), le PDF montre les biens **du jour de sa génération**.

### 6.3 A3 — la page des bons de l'hôte, au nouveau style (D10)

`pages/bons-cadeaux.html`, socle V5 (`shared/theme.css`, `ui.css`,
`icons.svg`, i18n fr/en/es, aucun texte en dur), **ordinateur et téléphone**,
endpoint d'écran `/api/ecran/bons-cadeaux`, garde **titulaire seul** (comme
`api/booking-links.js` et `api/stripe-hote.js`). Entrée dans le menu « Outils »
à côté de « Réservation directe ».
- **Liste** : code (fin), montant, solde, début et fin, statut (pas encore
  valable, actif, épuisé, expiré, annulé — lus des dates), acheteur,
  bénéficiaire. Recherche par code complet. Pagination par curseur.
- **Re-créditer** : corrige une utilisation désignée, plafonnée à ce qui en
  reste non re-crédité, note obligatoire (§3.6).
- **Utiliser** à la main : gardé pour les cas hors moteur (erreur, geste),
  note obligatoire. La réservation, elle, se fait en ligne (D19).
- **Annuler** (D4), dans cet ordre :
  1. `bon_annuler` : verrou, contrôles, statut `cancelled` — **plus aucun
     débit possible** à partir d'ici ;
  2. remboursement Stripe intégral, clé d'idempotence `gcrf_<id>` ;
  3. refus certain → mouvement inverse, le bon redevient `active` ; issue
     incertaine → alarme, le bon reste annulé, et « Réessayer le
     remboursement » rejoue la **même** clé.
  L'ordre inverse laisserait passer un débit pendant l'appel à Stripe :
  acheteur remboursé **et** séjour payé par le bon.
- **Télécharger le PDF** et **Renvoyer le bon** par e-mail (« bon perdu »).

---

## 7. Lot B — accepter le code dans le moteur

### 7.1 B1 — le code à l'étape de paiement (avant Noël, §4.4)

1. Champ « Code cadeau » dans `pages/book.html`, à l'étape de paiement,
   **pré-rempli** depuis le fragment `#code=` (page « Utiliser mon bon »). La
   vérification passe par `POST /api/book-pay { action: 'verifier-code' }` —
   pas par `api/book-public.js`, qui refuse tout ce qui n'est pas GET par
   contrat (l. 70-75), et pas en GET : le code partirait dans l'URL. Elle porte
   **les mêmes gardes** que le paiement (point 2), limite d'essais comprise.
   Elle montre la déduction ; **le serveur recalcule tout** au paiement.
2. `api/book-pay.js` : sous le verrou du moteur, le code est résolu par son
   HMAC, puis contrôlé : compte du bon = compte du bien du lien (sinon
   « code invalide », même message qu'un code inconnu), bien dans l'offre
   **aujourd'hui** (D3), bon actif, `starts_on` ≤ aujourd'hui ≤ `expires_on`
   (D1 ; avant le début : « valable à partir du … »), disponible > 0.
   **Essais limités** : 5 codes faux par lien et par adresse IP (hachée) sur
   15 minutes (`gift_card_code_checks`). Aucun plafond de voyageurs (D2).
3. Déduction = min(disponible, total). Elle est figée sur la tentative
   (`gift_card_id`, `gift_card_cents`) ; `amount_cents` reste le total du
   séjour, et la part carte = total − bon.
4. **Les chemins de réutilisation de `api/book-pay.js` tiennent compte du
   code.** Aujourd'hui une Session encore ouverte est rendue telle quelle
   (l. 149-157) et la clé Stripe porte le total (l. 355) : un voyageur qui
   ajoute ou change un code paierait l'ancienne part carte, ou Stripe
   refuserait la clé pendant 24 h. Donc :
   - la clé Stripe et le test de réutilisation portent `gift_card_id` et la
     part carte ;
   - un changement de code **fait expirer l'ancienne Session**
     (`checkout.sessions.expire`) et lève l'ancienne tenue ;
   - chaque pose ou renouvellement de la tenue des nuits **repose la tenue du
     bon** avec la même échéance.
5. **Part carte > 0** : `bon_tenir`, échéance = celle de la tenue des nuits
   (calculée depuis `TENUE_MS`, jamais un chiffre recopié), puis Checkout
   Session de la part carte. Au `completed`, la conversion
   (`bon_convertir_tenue`) se fait **dans `creerDepuisTentative`, sous le
   claim `resa-crs:`**, avant le POST CRS. Si elle échoue, c'est un échec
   certain (point 7).
6. **Part carte = 0** : `bon_debiter_tentative` sous le verrou (débit et
   `paid` dans une transaction, §5.6), puis création CRS immédiate. La page de
   retour est celle d'un paiement réussi.
7. **`echecCertain` change, et la spec le nomme** (`lib/moteur-creation.js`) :
   - ré-crédit du bon (`reason = echec_crs`), idempotent par tentative ;
   - **pas d'appel à `rembourser` quand la part carte vaut 0** — aujourd'hui
     il rendrait `sans_payment_intent` (l. 126), laisserait la tentative en
     `paid` et lèverait à tort « REMBOURSEMENT ECHOUE » (l. 463-464), puis
     `rattraperBloquees` ré-alerterait ;
   - statut final `refunded` dans les deux cas ;
   - **montants carte et bon séparés** dans l'e-mail au voyageur
     (`lib/email-voyageur.js` dit aujourd'hui « intégralement remboursé » avec
     le total) et dans l'alarme (`faits()`, l. 168).
8. **Issue incertaine** du CRS : le bon reste débité, alarme (§3.7).
9. `checkout.session.expired` d'une tentative avec bon : la tenue du bon est
   levée en même temps que les nuits.
10. La réservation part chez Channex avec le total du séjour ; le `meta` porte
    la part bon.
11. La page « Utiliser mon bon » passe de l'état d'attente aux liens de
    réservation (§6.1).

### 7.2 B2 — l'annulation, la fiche, les revenus

- **Ré-crédit selon la politique (D6)** : une réservation du moteur payée en
  partie par bon passe `cancelled` dans le cœur (`bookings_snapshot`, par le
  feed) → un consommateur du dispatcher (`lib/booking-changes-dispatch.js`)
  compare la date d'annulation à la politique **figée sur la tentative** et,
  dans le délai, appelle `bon_recrediter` (`reason = annulation_politique`),
  unique par tentative. Hors délai : rien, et la fiche le dit. ⚠ Ce point
  touche le **dispatcher du cœur** : il se code seul, jamais en parallèle d'un
  chantier cœur et sync.
- Fiche de réservation (`GET /api/calendar?booking=`) : « Payé par bon :
  80 € (code …TA) · par carte : 70 € », et l'état du ré-crédit. C'est une
  **lecture nouvelle** de `booking_attempts` dans `api/calendar.js`
  (aujourd'hui l. 266-290 ne la font pas).
- Bloc Revenus (D14) : la part bon reste dans le CA et sort des « paiements à
  venir » (`lib/revenus/versement.js`).
- Page des bons : chaque utilisation par le moteur renvoie à sa réservation.

---

## 8. Lot C — créer ses offres et ses bons dans HôteSmart (D21)

Planifié après B2. L'architecture du lot A le prépare (§5.8).

- **Écran « Offres »** dans la page des bons (V5) : créer, modifier, arrêter
  la vente d'une offre — nom, préfixe, montants (min, max, suggérés), validité,
  délai maximum de début, textes par langue (aperçu du bon), **biens et lien de
  réservation de chacun**, date d'ouverture de la réservation par bon.
- Retirer un bien d'une offre affiche d'abord « N bons en cours ne seront plus
  valables sur ce bien » (D3) ; arrêter la vente ne touche aucun bon vendu
  (§3.12).
- **Émettre un bon à la main** (`origin = hote`, sans paiement) : cadeau,
  geste commercial, partenaire. Code, PDF et e-mail comme un bon acheté ;
  mouvement `emission`. Garde titulaire seul.
- Coffrets à prix fixe (D11) : `kind = coffret`, dates exclues, prestation
  partenaire — à cadrer avec Thierry au moment du lot.

### Hors chantier (dettes notées)

- Plus de deux biens par bon (mise en page).
- Limitation de débit sur `/api/bon-public` (même dette que le moteur) ;
  Stripe Checkout et Radar portent la protection d'ici là.
- Défaut `payment_status` du moteur (§3.9).
- KB moteur §11.2 : il dit une tenue de 35 min, le code en a 45 depuis une
  review (`lib/moteur-paiement.js` l. 133-147). À corriger avec le lot B, qui
  modifie ce KB.

---

## 9. Règles du dépôt, une par une

- **Isolation** : chaque fonction SQL prend `p_user` ; le compte vient de
  l'offre ou du bien lus en base, jamais de l'appelant ; le webhook compare le
  compte du jeton d'URL et celui de l'offre (comme pour les tentatives).
- **Argent** : aucun POST non idempotent rejoué ; remboursements avec clé
  d'idempotence ; issue incertaine = alarme, jamais correction automatique ;
  on bloque le bon **avant** de rendre l'argent.
- **Clés Stripe** : déchiffrées dans la fonction seulement, messages passés
  par `sansSecrets` ; webhook existant étendu, liste d'événements inchangée.
- **Aucun cron**, rien de global : début, fin et tenues lus par leur date ;
  les relances d'e-mail passent par les rejeux de Stripe ; le ré-crédit à
  l'annulation passe par le dispatcher existant, déclenché par l'événement.
- **Cœur de données** : l'annulation est lue dans le cœur (`bookings_snapshot`),
  jamais chez le provider.
- **Envoi** : un e-mail par achat, déclenché par un paiement réel — pas
  d'envoi de masse possible (REVIEW.md règle 2).
- **Envoi à un client** : l'e-mail à l'acheteur n'est pas un envoi au
  voyageur au sens strict, mais il en a les risques (un client qui a payé et
  ne reçoit rien). Je propose de lui appliquer l'exception du 27 octobre :
  **trois reviews** au plus sur A1 et A2.
- **RLS** : service seul, exception écrite à la règle 5 (§5.7).
- **Le mobile suit l'ordinateur** : la page des bons est faite pour les deux
  dès A3 (D10).
- **Documentation** : `docs/kb/bons-cadeaux.md` créé avec le premier commit
  de code, mis à jour dans chaque commit ; KB moteur §11 au lot B.
- **Tests** : chaque test neuf rougit contre le code d'avant (règle 19) ; le
  double débit simultané est éprouvé **sur staging** par deux appels RPC
  parallèles, jamais avec la clé de prod (règle 21) ; un test prouve qu'un
  événement du moteur passe avec le module des bons cassé (§3.11).

---

## 10. Case performance

Les huit points, pour chaque surface qui touche le front.

| Point | Pages publiques `/offrir`, `/utiliser`, `/bon` (A1) | Page des bons V5 (A3) | Code dans `book.html` (B1) | Fiche de réservation (B2) |
|---|---|---|---|---|
| 1. Un endpoint | `api/bon-public.js` : une lecture au chargement, un POST à l'achat | `/api/ecran/bons-cadeaux`, garde unique, lectures en parallèle (bons + noms des biens) | aucun appel au chargement ; un POST à la vérification, dans `book-pay` | aucun appel de plus : la part bon entre dans la réponse existante de `?booking=` |
| 2. Non urgent | aucune donnée non urgente | aucune : solde, statut, encours = état d'argent, **temps réel** | aucune | aucune |
| 3. Cache navigateur | aucun | **aucun** (état de paiement, interdit) | aucun | inchangé |
| 4. `private, no-store` | sur la lecture du bon, avant le premier refus | avant le premier refus, 405 compris | réponse de vérification | inchangé |
| 5. Statiques | pages autonomes ; polices `?v=<empreinte>`, cache long | socle V5 déjà versionné | rien de neuf | rien de neuf |
| 6. Pas de troncature | lectures unitaires | pagination par curseur (`created_at`, `id`), 50 par page | lecture unitaire | lecture unitaire par tentative |
| 7. Budget | 1 appel, 2 requêtes ; test qui compte | 1 appel, 3 requêtes ; test qui compte, `Server-Timing` | 0 appel au chargement (test) | +1 requête sur `?booking=` (test) |
| 8. Avant / après | avant : pages inexistantes (0 appel) ; après : appels, requêtes, octets mesurés sur staging et écrits dans le KB | idem | avant : mesure de `/book/<token>` sur staging **avant** le lot ; après : la même | avant : mesure de `?booking=` sur staging avant le lot ; après : la même |

---

## 11. Découpage, ordre et estimation

| Ordre | Lot | Contenu | Fonctions Vercel | Estimation (fil) |
|---|---|---|---|---|
| 1 | **A1** | migration, page d'achat (montant, date de début), achat, webhook (création, remboursements), e-mails avec repli, page imprimable, page « Utiliser mon bon » en attente | +1 (`bon-public`) | 3 jours + reviews |
| 2 | **A2** | PDF joint avec QR code, maquette corrigée | 0 | 1 jour |
| 3 | **B1** | code dans le moteur, tenues, réutilisation de Session, part carte, part nulle, `echecCertain`, bascule de « Utiliser mon bon » | 0 | 4 jours |
| 4 | **A3** | page des bons V5 (ordinateur et téléphone) : liste, Re-créditer, Utiliser, Annuler, PDF, renvoi | +2 (`bons-cadeaux`, `ecran/bons-cadeaux`) | 2,5 jours |
| 5 | **B2** | ré-crédit selon la politique (dispatcher), fiche, revenus | 0 | 1,5 jour |
| 6 | **C** | écran des offres, émission à la main | 0 (dans `bons-cadeaux`) | à estimer au lot |

78 + 3 = **81 fonctions** sur 100.

**Calendrier visé** (si le go arrive le 30 novembre) : A1 en production le 5
décembre, A2 le 7 — **la vente automatique avec PDF avant le 8, de
justesse** ; B1 vers le 18 décembre, donc **avant Noël** ; A3 et B2 en janvier.
Le risque, c'est la recette argent, qui exige la présence de Thierry juste
après chaque merge (règle 5 du chef de file), et les trois reviews d'A1. Si B1
glisse, le filet du §4.4 tient la page « Utiliser mon bon ».

**Une rétractation avant A3** (D4) se fait par un remboursement dans Stripe,
que le webhook enregistre (§6.1, point 7) : le bon passe annulé tout seul.

Dépendances : chaque lot part de `main` après le précédent en production.
Fichiers partagés avec d'autres chantiers : `api/book-webhook.js` et
`lib/platform-notify.js` (A1), `pages/book.html`, `api/book-pay.js`,
`lib/moteur-creation.js` et `lib/email-voyageur.js` (B1), `shared/nav.js` et
`shared/i18n/` (A3), `lib/booking-changes-dispatch.js`, `api/calendar.js` et
`lib/revenus/` (B2), `vercel.json` (A1, A2, A3).

---

## 12. Ce que Thierry fait lui-même, étape par étape

1. Valider les textes du bon, de l'e-mail et des pages en français, espagnol
   et anglais (je les prépare), les montants suggérés (par exemple 50, 100,
   150, 200 €) et la date d'ouverture affichée par le filet du §4.4.
2. **Staging** : connecter une clé Stripe **de test** restreinte depuis l'écran
   Paiements de staging (les comptes Stripe y sont effacés à chaque import,
   `docs/STAGING.md` §4). Le webhook de staging se crée tout seul.
3. **Staging** : coller la migration A1 dans l'éditeur SQL Supabase de
   staging, puis le SQL de l'offre de test. Je donne les deux fichiers.
4. **Recette staging** : acheter un bon avec la carte de test
   `4242 4242 4242 4242`, vérifier la page imprimable et la page « Utiliser
   mon bon », rembourser dans Stripe (test) pour voir le bon passer « annulé ».
   ⚠ Staging n'envoie **aucun** e-mail (pas de clé Brevo) : l'e-mail se
   vérifie en production, et le PDF par un aperçu que je fournis en A2.
5. **Go prod** au chef de file, puis coller la migration en production.
6. **Achat réel** : un bon de 50 € avec ta carte, réception de l'e-mail et du
   PDF, scan du QR, puis remboursement dans Stripe (ou le garder).
7. Donner l'URL `/offrir/<token>` à l'agent des sites vitrines.
8. **Lot B1** : passer `BOOKING_ENGINE_PAYMENT=true` sur staging pour la
   recette ; en recette, payer un séjour avec un bon, puis un séjour plus cher
   (bon + carte).
9. Ouvrir le calendrier d'Ofuro Futari au-delà du 2 janvier 2027 (V4).

Aucun réglage Stripe ni Brevo nouveau en production : les droits de la clé
restreinte et les événements du webhook suffisent déjà.

---

## 13. Côté sites vitrines (pour l'agent des sites, pas pour ce fil)

Une page « Offrir » et une entrée de menu sur coeurdevie65.com et
ofurofutari.fr, bouton vers `/offrir/<token>?utm_source=<site>&utm_campaign=c1-offrez-une-nuit`.
La provenance est gardée sur chaque bon (`source`). Aucun lien de paiement de
secours (D13). ~~Le QR code du bon mène à une page HôteSmart, pas aux sites
vitrines (D15).~~ **Depuis D22 (1er décembre 2026)** : un QR par logement mène
à son site vitrine ; le petit QR « Infos et conditions » mène à la page
HôteSmart « Utiliser mon bon ».

---

## 14. Relecture par un sous-agent (29 novembre 2026)

Arbre `/home/claude/hotesmart`, branche `bons-cadeaux-spec`, plage
`eebf6e88..f7d813cb` (ce seul fichier). 15 constats, chacun vérifié dans le
code avant intégration :

| # | Gravité | Constat | Intégré |
|---|---|---|---|
| 1 | bloquant | `charge.refunded` ne porte pas les `metadata` de la Session : un remboursement fait dans Stripe n'atteignait jamais le bon | §3.1, §6.1 pt 4 et 7 |
| 2 | bloquant | Annuler remboursait avant de bloquer le bon : double dépense | §6.3 |
| 3 | bloquant (B) | `echecCertain` et `rembourser` ignoraient la part bon | §7.1 pt 7 |
| 4 | important | débit du bon et statut de la tentative en deux transactions | §5.6, §7.1 pt 5-6 |
| 5 | important | une tenue ne peut pas vivre dans un journal immuable | §3.5, §5.4 |
| 6 | important | ré-crédit non rattaché à une utilisation | §3.6, §5.3 |
| 7 | important | contrôle de date et statut au mauvais endroit (conversion, ré-crédit) | §5.6, D12 |
| 8 | important | chemins de réutilisation de `book-pay` aveugles au code | §7.1 pt 4 |
| 9 | important | e-mail sans repli, sans relance, double envoi possible | §6.1 pt 5 |
| 10 | important | RLS « par compte » contraire aux précédents, fuite des secrets du bon | §5.7 |
| 11 | important | le code des bons pouvait faire tomber le webhook du moteur | §3.11 |
| 12 | important | lien de secours : alarme masquée une heure, bons inutilisables | §3.8, D13 |
| 13 | mineur | `book-public` refuse le POST par contrat | §7.1 pt 1 |
| 14 | mineur | case performance absente pour B1, B2 et la page d'achat | §10 |
| 15 | mineur | tenue de 45 min (pas 35), `unpdf` déjà présent, écart du « reçu » au bloc Revenus | §2, §3.10, §4.1, D14, §8 |

Les décisions de Thierry du 29 novembre (§4) sont postérieures à la relecture.
Ce qu'elles ajoutent — date de début, QR code et page « Utiliser mon bon »,
ré-crédit selon la politique par le dispatcher, page V5, lot C — **n'a pas été
relu** : la review du premier lot de code le couvrira.

---

## 15. Lot A1-bis — le lien vers le site de chaque logement (30 novembre 2026)

**Demande de Thierry (30 novembre, 23 h 11)** : « ajoute le lien des sites pour
que la personne puisse voir l'autre proposition ». Quelqu'un qui arrive depuis
ofurofutari.fr doit pouvoir aller voir La bulle, et l'inverse.

**Ce qui est déjà fait, sans code** (go de Thierry, 23 h 14) :
- le texte de l'offre « Rien que nous deux » en production, FR/ES/EN :
  « En centre-ville… » / « … ou à la montagne », « Cocon avec jacuzzi dans un
  village des Pyrénées. », et le champ `site` de chaque logement —
  `ofurofutari.fr` et `coeurdevie65.com/la-bulle`. Commande SQL collée par
  Thierry à 23 h 17, relue sur `GET /api/bon-public?page=offrir` dans les trois
  langues ;
- l'adresse courte `coeurdevie65.com/la-bulle` : redirection 302 vers
  `/room/appartement-jacuzzi` (dépôt sites-vitrines, `4b1f431d`).

**Ce que le lot code** :
1. `lib/bons-cadeaux/contenu.js` — `urlDuSite(site)` bâtit **côté serveur**
   l'URL du lien, et `cartesDesBiens` la rend en `site_url` à côté de `site`.
   ⚠ **Un lien n'existe que pour une adresse web `https` sûre** : nom de domaine
   à point, en ASCII seulement (review 1, constat 1 : l'Unicode du nom d'hôte
   change la destination), nom de domaine saisi identique à celui de la
   destination (review 2, constat 1 : un `%XX` dans le nom d'hôte se décode),
   sans identifiant, sans port, sans espace ni guillemet ;
   `ofurofutari.fr` devient `https://ofurofutari.fr/`. Tout autre schéma
   (`javascript:`, `data:`, `http:`, `//…`) ne produit **aucun** lien — l'adresse
   reste affichée en texte. Le texte vient de l'hôte (aujourd'hui par SQL,
   demain par l'écran des offres du lot C) : c'est ce futur écran que la règle
   protège.
2. `pages/offrir.html` — l'adresse s'affiche sous chaque logement (elle n'y
   était pas), en lien quand `site_url` existe, nouvel onglet,
   `rel="noopener"`.
3. `pages/bon.html` — l'adresse, déjà affichée en texte, devient un lien à
   l'écran ; l'impression n'y change rien.
4. La page ne fabrique jamais un `href` depuis `site` : seulement depuis
   `site_url`, rendu par le serveur.

**Hors lot, et pourquoi** : l'e-mail à l'acheteur ne montre pas l'adresse
(c'était déjà le cas) — y toucher fait entrer le lot dans l'envoi, pour un gain
faible : l'e-mail mène au bon, qui la porte. La page « Utiliser mon bon » ne
montre que les liens de réservation (B1).

**Catégorie de la donnée** : texte de l'offre, ni urgent ni non urgent — il est
lu avec l'offre, dans la même requête, sans calcul.

### 15.1 Case performance

| Point | Réponse |
|---|---|
| 1. Un endpoint | inchangé : `api/bon-public.js`, une lecture au chargement de chaque page |
| 2. Non urgent | sans objet : aucun chiffre, du texte de l'offre |
| 3. Cache navigateur | sans objet : aucun cache ajouté |
| 4. `private, no-store` | inchangé |
| 5. Statiques | sans objet : aucun fichier neuf |
| 6. Pas de troncature | inchangé : lectures unitaires |
| 7. Budget | inchangé : 1 appel par page ; les tests de pages comptent les appels |
| 8. Avant / après | ci-dessous |

**Mesure avant** (production, 30 novembre 2026, 23 h 20, offre réelle) :

| Surface | Appels | Requêtes Supabase | Octets |
|---|---|---|---|
| `/offrir/<token>` (HTML) | 1 | 0 | 20 829 |
| `GET /api/bon-public?page=offrir` | 1 | 3 (offre, biens, paiement) | 1 608 |
| `/bon` (HTML) | 1 | 0 | 10 719 |
| `POST /api/bon-public` `lire` | 1 | 3 (bon, offre, biens) | non mesuré : demande un bon réel |

**Mesure après** : sur staging, à la recette — mêmes appels et mêmes requêtes
attendus ; la réponse grossit de `site_url` (une adresse par logement et par
langue).

## 15 bis. D22 — un QR par logement, vers son site (1er décembre 2026)

**Décision de Thierry, en recette du lot A1-bis sur staging** : « au lieu d'un
QR code pour réserver, un QR code par bien ; la réservation se fait sur le
site ; avant le paiement on ajoute une case carte cadeau ». Précisée par ses
réponses du même jour :
- chaque QR mène au **site du logement** (`ofurofutari.fr`,
  `coeurdevie65.com/la-bulle`) — pas à la réservation HôteSmart ;
- la page « Utiliser mon bon » **reste telle quelle**, comme page
  d'informations et de conditions, atteinte par un **QR plus petit** que les
  deux autres ;
- c'est corrigé **avant** la mise en production d'A1-bis (« on corrige
  maintenant avant d'avancer »). La case carte cadeau au paiement reste le
  lot B1 (§7.1), qui la prévoyait déjà.

**Ce que le lot code** (sur la branche d'A1-bis, règle 8 du chef de file) :
1. `api/bon-public.js` (lecture du bon) dessine un SVG **par logement**, depuis
   `site_url` seulement — l'adresse `https` sûre de `urlDuSite` (§15). Un
   logement sans `site_url` n'a pas de QR. Le QR « Infos et conditions »
   reste celui de `url_utiliser`.
2. `pages/bon.html` : la carte de chaque logement porte son QR (84 px) et
   **« Découvrir ce logement »** ; le QR d'informations passe de 128 à 72 px,
   avec « Infos et conditions ». La page n'affiche un QR de logement que si
   `site_url` est https **et** que le SVG en est un, et l'affiche en **image**
   (`data:image/svg+xml`), jamais par `innerHTML` : aucun script ne s'exécute
   dans une image. Le serveur ne dessine que les deux QR que le bon montre ;
   un QR qui échoue laisse le logement sans QR, le bon reste lisible. Le bon
   tient sur une page A4 (mesuré en navigateur sans écran, à l'écran et à
   l'impression).
3. `lib/bons-cadeaux/contenu.js` : libellés `scanner_bien` et `scanner_infos`
   (FR/ES/EN) à la place de `scanner`. E-mail à l'acheteur, « Comment
   réserver » (décision de Thierry, 1er décembre, 14 h 23 : « aligner ») :
   1. « Scannez sur le bon le QR code du logement choisi, ou ouvrez le lien
   ci-dessous. » 2. « Choisissez vos dates. » 3. inchangée ; le lien s'appelle
   « Infos et conditions », comme le petit QR, et mène toujours à « Utiliser
   mon bon ».
   ⚠ **Le lot touche donc l'envoi au voyageur** : droit à une review de plus,
   limitée aux correctifs (CLAUDE.md, « une review par commit »).

⚠ **« Découvrir », pas « Réserver »** (review du commit D22, constat 1 ;
décision de Thierry, 1er décembre, 14 h 23). Tant que B1 n'est pas en
production, le site d'un logement n'a pas de case carte cadeau : un QR
intitulé « Réserver ce logement » enverrait le bénéficiaire payer le plein
prix, et le libellé resterait imprimé sur le bon pour toujours. « Découvrir
ce logement » est vrai avant comme après B1 ; la date d'ouverture de la
réservation par bon reste dite par la page « Infos et conditions ». Thierry
veut B1 **le plus vite possible** : la date `redeem_opens_on` de l'offre
(18 décembre) suivra sa mise en production.

⚠ **Risque accepté par Thierry** (1er décembre, 16 h 37 ; review 2 de D22,
constat 3) : jusqu'à B1, l'e-mail à l'acheteur dit de scanner le QR du
logement et d'entrer le code au paiement, alors que la case carte cadeau
n'existe pas encore. Option proposée et **non retenue** : la phrase d'attente
de la page « Infos et conditions » dans l'e-mail tant que la réservation par
bon est fermée. Choix : « laisser tel quel », B1 le plus vite possible.

**À reprendre au lot A2 (PDF)** : la même mise en page — un QR par logement et
le petit QR d'informations.
⚠ **Déplacé depuis par D24** (§15 quater) : le petit QR est désormais en bas
de la carte, au centre, sous les conditions.

### 15 bis.1 Case performance

Inchangée pour les appels et les requêtes (§15.1). La réponse de
`POST /api/bon-public` `lire` grossit d'un SVG par logement : **1 139 et
1 572 octets** pour `https://ofurofutari.fr/` et
`https://coeurdevie65.com/la-bulle` (mesuré avec `qrcode`, options du
serveur). Les SVG sont dessinés en parallèle.

## 15 ter. D23 — « carte cadeau » partout où on le lit (1er décembre 2026)

**Demande de Thierry** : « change le terme bon cadeau par carte cadeau partout
où tu le croises » ; périmètre validé le même jour (16 h 46).

**Ce qui change, en français** — et, pour trois textes de mode test qui
disaient encore « bono » et « voucher » (review D23, constat 2), en espagnol
et en anglais : « TARJETA DE PRUEBA », « TEST GIFT CARD », « a gift card
bought here » :
- `lib/bons-cadeaux/contenu.js` : en-tête, conditions, carte annulée, e-mail
  à l'acheteur (objet, titre, remerciement, bouton, étape 1), e-mail à l'hôte,
  bandeau de test, et le nom du produit sur la page de paiement Stripe (il
  reprend `bon_cadeau`) ;
- `pages/offrir.html`, `pages/bon.html`, `pages/utiliser.html` : titres
  d'onglet et textes français — « Utiliser ma carte » ; les conditions de la
  page d'achat ne parlent plus de QR code (Thierry, 1er décembre, 22 h 46 :
  « enlève juste la partie QR code »), en FR, ES et EN ;
- `lib/founder-notify.js` : les dix alertes du module ; et leurs **détails**
  (`lib/bons-cadeaux/webhook.js`, `api/book-webhook.js`) — le titre d'une
  alerte et son corps arrivent dans le même SMS ou e-mail (review D23,
  constat 3) ;
- sites vitrines (autre dépôt) : « Carte cadeau » dans le menu, « Offrir une
  carte cadeau » en pied de page.

**Ce qui ne change pas, et pourquoi** : les adresses `/bon#…` et
`/utiliser/…` sont dans les e-mails déjà envoyés — les renommer casserait des
cartes vendues sans rien changer à ce qu'on lit. Les noms du code (`bon`,
`lib/bons-cadeaux/`), de la base (`gift_cards`), les journaux techniques
(`console.error`) et les erreurs internes restent ; « bon » y est le nom
interne de l'objet. Le texte de l'offre « Rien que nous deux » en base ne dit
pas « bon » (vérifié sur les SQL de création et de mise à jour, prod et
staging).

**Garde** : `tests/bons-cadeaux-regles.test.js` balaie les libellés français,
les deux e-mails tels qu'envoyés, les dictionnaires français et les titres des
trois pages, les titres et les détails des alertes, avec un minimum de textes
lus **par source** ; un seul « bon » visible est un rouge. Le nom du produit
Stripe est vérifié à part (`tests/bons-cadeaux-public.test.js`).

## 15 quater. D24 — le petit QR en bas de la carte, au centre (2 décembre 2026)

**Demande de Thierry**, à la vérification d'A1-bis en production : « petite
modification esthétique de la carte : le QR code Infos et conditions en bas de
la page, au centre ». Mesuré avant de coder : posé sous les conditions, le
petit QR ne tient pas sur la page A4 avec un long message (300 caractères,
plus les noms) — coupé à l'impression, il ne se scannerait plus. Deux options
lui ont été présentées : entre les deux logements (tient toujours), ou tout en
bas en réduisant le texte du message quand il est long. **Choix de Thierry
(2 décembre) : tout en bas, sous les conditions.**

**Ce que le lot code** (le code : `pages/bon.html` seul ; branche
`bons-cadeaux-qr-infos-bas`, partie de `main`) :
1. Le bloc « Infos et conditions » quitte la rangée des logements : il est le
   dernier élément de la carte, centré, sous les conditions (`margin-top:
   auto` le pose en bas). Les deux cartes de logement prennent toute la
   largeur. Le QR garde sa taille (72 px), toujours plus petit que ceux des
   logements (84 px).
2. La marge du bas de la carte passe de 40 à 28 px : sans elle, une carte
   ordinaire débordait déjà de 2 px.
3. **La carte se règle à son texte** (`ajuster`) : dès que le petit QR entre
   dans la marge du bas, le texte des lignes « Pour / De la part de /
   Message » descend d'un pixel à la fois, de 18 jusqu'à 12 px au plus bas.
   Si ça ne suffit pas, deux paliers, chacun en repartant de 18 px :
   (a) `serre` — les retours à la ligne du texte fondus en un paragraphe
   (un message en nombreuses lignes courtes, un poème) ; (b) `compacte` — les
   espacements verticaux de la carte resserrés (environ 40 px ; review D24,
   constat 1 : les bornes tapées en majuscules dépassaient de 1 px au PDF
   sans lui). La mesure est refaite quand les polices sont chargées, et
   repart de zéro ; une carte masquée ne se mesure pas.
4. Le bandeau « CARTE DE TEST » passe dans la marge du haut, hors du flux : il
   prenait 66 px et faisait sortir le petit QR des cartes de test — celles de
   la recette.
5. Un mot très long dans les lignes revient à la ligne (`overflow-wrap:
   anywhere`) au lieu de passer sous le bloc de la valeur (review D24,
   constat 5 ; défaut d'avant le lot).

**Mesuré en navigateur sans écran** (Chrome, polices du dépôt), à l'écran et à
l'impression, douze cas : la carte de la recette ; un message moyen ; les trois
champs à leurs bornes (150, 100 et 300 caractères), en minuscules, en
majuscules et en lettres larges (« MAXIMILIEN WOLFGANG ») ; la carte de la
recette, les bornes et les bornes en majuscules en carte de test ; un message
de 11 lignes, de 22 lignes, et de 27 lignes en lettres larges ; un mot de
90 lettres. Chaque fois : le petit QR dans la carte et centré, une seule page
au PDF, le texte dans sa colonne. Un message ordinaire garde ses 18 px ; les
bornes passent à 12 px ; les lignes courtes sont fondues, à 14 px ; les
lettres larges passent par les deux paliers (14 et 12 px). Le bandeau de test
finit 8 px au-dessus de l'en-tête.

⚠ **Ce que `ajuster` ne règle pas : les textes de l'HÔTE.** Le titre et le
sous-titre de l'offre ne sont pas réduits ; mesuré par la review, un
sous-titre sur deux lignes dépasse de 27 px, un titre sur deux lignes de
18 px. Aujourd'hui une seule offre existe et tient. **Le lot C (l'hôte crée
ses offres) devra borner ces textes**, ou les faire entrer dans la réduction.

**Garde** : `tests/bons-cadeaux-pages.test.js`, neuf tests D24 — la place du
bloc dans la carte, les réglages mesurés en navigateur (marge, `margin-top`,
bandeau hors du flux, retour à la ligne des mots longs), et la règle de
réduction sur une mise en page simulée qui lit ce que la page APPLIQUE (le
`white-space` et le `gap` calculés, aucune boîte sous `[hidden]`, polices qui
arrivent après) : 18 px gardés, réduction au premier palier qui tient,
paragraphe, resserrement, jamais sous 12 px, seconde passe aux polices qui
repart de zéro, carte masquée non mesurée. Les neuf rougissent contre `main`
(`57c96d62`) ; seize mutations de la page sont toutes tuées.

**À reprendre au lot A2 (PDF)** : la même mise en page, et la même règle de
réduction du texte.

### 15 quater.1 Case performance

- **Appels et requêtes** : sans objet — aucun appel de plus, la réponse de
  `lire` est inchangée.
- **Octets** : `pages/bon.html` passe de 13 164 à 16 068 octets (+2 904),
  mesurés sur `main` et sur la branche.
- **Navigateur** : la réduction lit la mise en page au plus 22 fois par appel
  (7 tailles par palier, 3 paliers, plus la vérification que la carte est
  affichée), et `ajuster` est appelé deux fois — à l'affichage et quand les
  polices sont chargées : 44 lectures au plus. Une carte ordinaire n'en fait
  que 3 par appel.

## 16. Lot B1 relu contre le code (2 décembre 2026)

**Go de Thierry** (2 décembre, « lot B ») : B1 passe **avant A2**. Le §7.1 a été
relu contre `main` `57c96d62` ; ce chapitre dit ce qui tient, ce que D22 change,
ce que le lot A n'a pas créé, l'ordre des commits et ce qui attend Thierry.
Codé le 2 décembre, sur son go (« go ») après D25 à D27 : ce qui est livré, et
ce qui reste à faire de son côté, est au §16.10.

### 16.1 Ce qui tient

Les onze points du §7.1 tiennent contre le code, et leurs renvois aussi :
réutilisation d'une Session ouverte (`api/book-pay.js` l. 148-162), clé Stripe
qui porte le total (l. 355), `rembourser` sans PaymentIntent (l. 126 de
`lib/moteur-creation.js`), `faits()` (l. 151-171), `echecCertain`
(l. 424-466), libération des nuits sur `checkout.session.expired`
(`api/book-webhook.js` l. 305-320). Aucune branche ouverte ne touche le moteur
ni les cartes (vérifié le 2 décembre sur les branches poussées depuis 4 jours).

### 16.2 Ce que D22 change

- Le bénéficiaire arrive par le **site du logement** : son bouton « Réserver »
  ouvre `/book/<lien>` **sans fragment**. Le code se **tape** dans la case ; le
  pré-remplissage par `#code=` ne sert qu'aux liens de la page « Utiliser ma
  carte », qui s'ouvrent avec B1 (`RESERVATION_PAR_BON_OUVERTE`,
  `api/bon-public.js` l. 38).
- La case s'appelle **« Carte cadeau »** (D23), en FR, ES et EN.

### 16.3 Ce que le lot A n'a pas créé, et que B1 crée

Une migration, **appliquée avant le code** (staging puis prod), rejouable,
avec son script de contrôle :
- les tables `gift_card_holds` (§5.4) et `gift_card_code_checks` (§5.5),
  « service seul » (§5.7) ;
- sur `booking_attempts` : `gift_card_id`, `gift_card_cents` (la part carte
  cadeau, figée sur la tentative) ;
- sur `gift_card_movements` : `booking_attempt_id`, `hold_id`, et les deux
  unicités du §5.3 (une `utilisation` par tenue, un `recredit` automatique par
  tentative) ;
- les fonctions `bon_tenir`, `bon_lever_tenue`, `bon_convertir_tenue`,
  `bon_debiter_tentative` **et `bon_recrediter`** — le §5.6 la range au lot A,
  mais la migration d'A1 ne l'a pas créée, et B1 en a besoin pour un échec de
  création. Chacune : `p_user`, `for update`, mouvement et solde dans la même
  transaction, `revoke execute` à `anon` et `authenticated`.

Disponible d'une carte = solde − tenues actives. **Le mode compte** : une carte
payée en mode test ne vaut rien sur un moteur en mode réel, et l'inverse (même
refus qu'un code inconnu).

### 16.4 L'ordre des commits

Prévu en huit, livré en cinq (les points 5 à 7 du plan sont partis ensemble) :

1. **migration** (`migrations/2026-12-02-bons-cadeaux-b1.sql`, avec son
   contrôle), testée sous PGlite : les fonctions, leurs refus, deux tenues
   **successives** sur la même carte (PGlite n'a qu'une connexion : le calcul
   du disponible est prouvé, le `for update` n'est exercé par aucun test) ;
2. **vérifier un code** : `lib/bons-cadeaux/utilisation.js` (résoudre, D1, D3,
   le mode, la part carte — un seul module pour la vérification et le
   paiement) et `action: 'verifier'` sur `api/bon-public.js` — **pas** sur
   `api/book-pay.js` comme prévu : depuis D27 la même vérification sert aussi
   les sites vitrines, et `bon-public` est l'endpoint public des cartes ;
3. **payer** : `api/book-pay.js` (tenue sous le verrou des nuits, part
   bancaire seule à Stripe, séjour payé entièrement par carte sans Stripe),
   `lib/moteur-creation.js` (conversion de la tenue avant le CRS,
   `echecCertain` qui rend la carte) et `api/book-webhook.js` (tenue levée à
   l'expiration de la Session) ;
4. **la page, les e-mails, l'ouverture** : la case sur tous les logements
   (D26), la déduction (« Carte cadeau − 80 € · À payer 70 € »), les refus
   traduits, le code du fragment `#code=` ; les e-mails disent les deux parts ;
   `RESERVATION_PAR_BON_OUVERTE = true` ;
5. **le ré-crédit automatique à l'annulation** (D25, §16.5).

### 16.5 B2 avant Noël aussi (D25)

Le ré-crédit **automatique** à l'annulation (D6) part avec B1 (commit 5) : le
consommateur 5 du dispatcher (`consommateurCarteCadeau`,
`lib/booking-changes-dispatch.js`) appelle `bon_recrediter`
(`reason = annulation_politique`), une fois par tentative, quand :

- l'évènement est un `cancelled` et le cœur dit **vraiment** annulée (un
  blocage, une demande ou une modification ne rendent rien) ;
- la tentative du moteur est retrouvée **sur le compte** par
  `provider_booking_id` (aucun appel provider), et elle porte une part carte ;
- le jour où le cœur a appris l'annulation (`created_at` de l'évènement, **à
  Paris**) tombe **au plus tard** N jours avant l'arrivée, ce jour compris :
  `j14` = 14, `j7` = 7, `flexible_j2` = 2 ; `non_remboursable` ou une politique
  inconnue : jamais. Règle unique : `annulationDansLeDelai`
  (`lib/bons-cadeaux/regles.js`).

Hors délai, la carte reste débitée. La part carte bancaire reste le geste
manuel de l'hôte dans Stripe (§3.6). Un échec sonne au fondateur (seuil 1) —
l'évènement n'est jamais rejoué, une carte non rendue ne se rattrape pas
seule — et une carte annulée entre-temps sonne aussi.

**Lecture de D12 retenue** : un ré-crédit (échec du CRS ou annulation) porte
la date de fin à **la plus tardive** de la date actuelle et d'aujourd'hui
+ 3 mois (Paris) — jamais plus tôt qu'avant.

Il touche le dispatcher du cœur : à dire au chef de file à la remise. La fiche
de réservation (« payé par carte cadeau : 80 € ») et le bloc Revenus (D14)
suivent sur une branche à part, avant Noël.

### 16.6 Case performance (le lot touche `pages/book.html`)

1. Un écran = un endpoint : inchangé — la page garde sa lecture
   (`GET /api/book-public`) ; la vérification d'un code est un `POST` **à la
   demande**. Une seule exception : la page ouverte avec `#code=` (lien de
   « Utiliser ma carte » ou d'un site vitrine) vérifie ce code au chargement,
   puis le retire de l'adresse.
2. Donnée non urgente : sans objet.
3. Cache navigateur : sans objet — et le disponible d'une carte n'est **jamais**
   mis en cache (c'est de l'argent).
4. `private, no-store` sur toute réponse de `api/bon-public.js`, `verifier`
   compris, posé en tête du handler, avant le premier refus (405 compris).
5. Fichiers statiques : aucun ajouté.
6. Lectures de plus de 1000 lignes : aucune (lectures par clé).
7. Budget : **aucun appel de plus au premier affichage** sans `#code=` ; un
   test compte les appels de la page au chargement (`tests/book-page-carte.test.js`).
8. Mesure avant / après (commit 4) : `pages/book.html` **44 245 → 54 001
   octets** (+ 9 756 : la case, ses états, les refus en trois langues) ;
   `fetch` dans la page **4 → 5**, le cinquième à la demande (ou au chargement
   avec `#code=` seulement) ; requêtes Supabase par vérification : un compte
   des essais, une lecture de la carte, une de ses logements — par clé.

### 16.7 Reviews et recette

Le lot touche **l'argent et l'envoi au voyageur** : trois reviews au plus, la
troisième limitée aux correctifs. Recette sur staging, en mode test, avec
Thierry : une carte qui couvre tout le séjour (aucun paiement Stripe), une
carte partielle (le complément payé), un code faux six fois (blocage), un
paiement abandonné (la carte est rendue). En production, Thierry est présent
juste après le merge (règle 5 du chef de file).

### 16.8 Décisions de Thierry (2 décembre 2026)

Deux questions posées, puis reposées à sa demande ; ce sont les **secondes
réponses** qui valent.

- **D25 — B2 aussi avant Noël.** Le ré-crédit **automatique** d'une carte
  quand une réservation payée avec elle est annulée dans le délai de sa
  politique (D6, §7.2 premier point) part **avec B1**, dès la mise en
  production : aucune période où il se ferait à la main. La fiche de
  réservation et le bloc Revenus (§7.2, points 2 à 4) suivent juste après,
  avant Noël. Coût annoncé à Thierry : B1 sort environ deux jours plus tard.
  ⚠ Le ré-crédit touche le **dispatcher du cœur**
  (`lib/booking-changes-dispatch.js`) : il se code seul, jamais en parallèle
  d'un chantier cœur et sync — à dire au chef de file à la remise.
- **D26 — la case « Carte cadeau » s'affiche sur tous les logements.** Un code
  saisi sur un logement qui n'est dans aucune offre de la carte est refusé,
  avec le même message qu'un code inconnu (§7.1 point 2).
- **D27 — une API pour les sites vitrines** (« fait un api sur otsmart qui
  gère ça »). Détail au §16.9.

### 16.9 L'API des sites vitrines (D27)

`POST /api/bon-public`, corps `{ action: 'verifier', code, lang }` — et
`lien` quand c'est la page de réservation qui demande. Réponses :

- **200** `{ etat, solde_cents, devise, valable_du, valable_au, code, titre,
  logements: [{ nom, etiquette, site, site_url, reservation_url }] }` —
  `etat` : `actif`, `pas_encore`, `expire`, `epuise`, `annule`.
  `reservation_url` = `https://<hôte>/book/<lien>#code=<code>` : le code dans
  le **fragment**, jamais en paramètre (il ne part à aucun serveur) ; `null`
  pour un logement sans lien de réservation actif.
- **404** `code_invalide` — code inconnu, carte d'un autre mode, et, quand
  la page de réservation demande, carte d'un autre hôte, logement hors de
  ses offres (D26) ou d'une autre devise : un seul message, compté comme un
  essai faux ;
  `lien_inconnu` pour un lien de réservation inexistant ;
  **429** `trop_d_essais`.

Règles :
- **un seul compteur d'essais faux** pour les sites et la page de réservation :
  5 par quart d'heure et par adresse IP, l'adresse **hachée**
  (`gift_card_code_checks`, purgé au-delà d'un jour) ; l'adresse vient de
  `x-vercel-forwarded-for`, que Vercel écrit lui-même ;
- **CORS** pour `verifier` seulement, et seulement vers les origines déclarées
  par les offres (`site` de chaque logement : https, avec et sans `www`,
  relues toutes les 5 minutes) ;
- le solde affiché est le **solde**, pas le disponible : une tenue d'un autre
  paiement en cours ne se voit qu'au paiement, qui refuse alors avec
  `carte_modifiee` et la part réelle ;
- la vérification **ne déduit rien** : la déduction ne se fait qu'à l'étape du
  paiement de la page de réservation.

Le widget « Vous avez une carte cadeau ? » des deux sites vit dans le dépôt
`sites-vitrines`, après B1.

### 16.10 bis Ce que la review 1 a changé (2 décembre 2026)

Traces des trois reviews (brief, arbre, plage en SHA complets, fichiers cités
contre la plage, rapport tel que rendu) : `docs/recette/reviews-bons-cadeaux-b1.md`.

Review 1 sur `57c96d62876913b29c5b010f15cbb3bfd918d86e..99147e6f9ddc47a0af13aec1eda70deb9bcc0b87` : **aucun constat de sécurité**, quatre
défauts réels (argent et envoi au voyageur), cinq de moindre portée. Tous
corrigés, chacun avec un test qui rougit contre le code d'avant (20 mutations,
20 tuées).

| # | Constat | Correction |
|---|---|---|
| 1 | Une ancienne Session restait rattachée à une tentative dont la part carte était réécrite : l'hôte perdait la part carte, ou le voyageur payait deux fois, sans alarme | une Session non rendue est **détachée** par l'écriture de la tentative (sous verrou) ; une Session **illisible** (panne, 429) ne fait rien bouger — le voyageur réessaie ; une Session **déjà payée** ne fait rien recréer ; le webhook refuse de passer en `paid` une Session dont la part carte ou le montant ne correspond plus à la tentative (`paiement_incoherent`, seuil 1) |
| 2 | Un reste à payer de 1 à 49 centimes : Stripe refuse la Session à chaque essai | **la carte paie tout, ou laisse au moins 0,50** à la carte bancaire (`partPayable`, la même règle dans la page) |
| 3 | « Carte recréditée » dit au voyageur quand elle ne l'était pas ; « REMBOURSÉ par carte bancaire » sur un séjour payé entièrement par carte | l'e-mail et la page ne disent « recréditée » que si le **journal de la carte** porte le re-crédit ; sinon « pas encore rendu, nous nous en occupons » ; l'alarme ne parle de carte bancaire que si elle a payé |
| 4 | Dispatcher : une tentative illisible perdait la carte sans alarme | l'alarme `carte_cadeau_non_recreditee` sonne (seuil 1) **avant** de remonter l'erreur |
| 5 | Une carte seulement tenue par un paiement en cours était dite « entièrement utilisée » | `bon_tenir` lève `bon_tenu` ; la page dit « utilisée par un autre paiement en cours ; disponible d'ici une heure s'il a été abandonné » |
| 6 | Code mis, retiré, remis : Stripe rejouait une Session déjà expirée | une Session abandonnée **renouvelle la tenue** : la clé Stripe change |
| 7 | L'expiration de l'ancienne Session échoue : une Session payée à l'instant devenait orpheline | relue : tant qu'elle n'est pas `expired`, elle est **ré-attachée** (et « déjà payé » si elle l'est) |
| 8 | Même carte, autre part que celle montrée : la Session ouverte était rendue | la Session n'est rendue que pour la même carte **et** la même part |
| 9 | La devise de la carte n'était pas comparée à celle du logement | refus `code_invalide` |

Les deux alarmes neuves ont leur libellé (`lib/founder-notify.js`).

**Review 2** (diff des corrections, `99147e6f9ddc47a0af13aec1eda70deb9bcc0b87..ffc8298a4ea033cd7558eb6fbd114040ce7f20cb`) : **aucun constat de
sécurité** ; les neuf constats de la review 1 sont fermés ; six constats neufs,
nés des corrections pour la plupart, corrigés (10 mutations, 10 tuées) :

| # | Constat | Correction |
|---|---|---|
| 1 | Deux onglets : une Session pouvait finir rattachée à une tentative déjà réservée par la carte, et son paiement être ignoré en silence | rattachement **conditionnel** (en attente, sans autre Session, même part, même total), sinon la Session neuve est expirée ; la ré-attache après un échec d'expiration exige une tentative en attente ; le webhook **sonne** sur un `completed` d'une autre Session pour une tentative déjà réservée ou remboursée |
| 2 | La page disait « carte non rendue » pour une carte jamais débitée (échec avant la conversion) | « non rendue » seulement pour une **utilisation sans re-crédit** au journal |
| 3 | L'alarme d'incohérence pouvait être tue par l'anti-spam | une alarme **par Session** (`cle`) |
| 4 | Une panne de lecture sur une annulation Airbnb ou Booking aurait sonné « carte non rendue » | le consommateur ne regarde que les réservations **directes** |
| 5 | « Paiement illisible » s'affichait « une autre réservation est en cours » | message propre, en trois langues |
| 6 | KB moteur contradictoire | corrigée |

**Review 3** (la dernière, `ffc8298a4ea033cd7558eb6fbd114040ce7f20cb..cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e`) : **aucun constat de
sécurité** ; constats 2 à 6 de la review 2 fermés. Deux constats, corrigés sans
nouvelle review (règle « une review de plus pour l'envoi au voyageur, et c'est
la dernière ») — 3 mutations, 3 tuées :

| # | Constat | Correction |
|---|---|---|
| 1 | L'alarme « second paiement » ne pouvait pas sonner (le webhook retrouve la tentative PAR cette Session) ; le test passait grâce à un double qui ignorait le filtre ; restait une fenêtre où un onglet sans carte rattachait sa Session avant que l'autre pose la part carte | l'alarme compare le **PaymentIntent seul** ; la part carte ne se pose que sur une tentative **sans Session** (sinon 409, carte rendue) ; le double du webhook **applique** son filtre |
| 2 | Deux soumissions identiques : l'une expirait la Session que l'autre allait rendre | pas d'expiration quand la tentative est en cours de réécriture (en attente, sans Session) |

Constat préexistant hors du lot, noté au KB moteur §14 : le webhook ne lit pas
`payment_status` (sans effet tant que seuls des moyens de paiement immédiats
sont proposés). Inscrit au registre le 8 décembre 2026 : **dette 187**.

### 16.10 Ce qui est livré, et ce qui attend Thierry

Branche `bons-cadeaux-b1`, partie de `main` `57c96d62`, cinq commits
(§16.4). Reste, dans l'ordre :

1. **la migration, appliquée avant le code** : staging, puis prod, chacune
   prouvée par `migrations/2026-12-02-controle-bons-cadeaux-b1.sql` (sept
   lignes, toutes `true` une fois appliquée) ;
2. le merge par le chef de file, la **recette** du §16.7 sur staging avec
   Thierry, puis son go prod ;
3. la date `redeem_opens_on` des offres **n'a plus à bouger** : elle ne sert
   qu'au bandeau « ouvre le … » de « Utiliser ma carte », que la page masque
   dès que la réservation par carte est ouverte.

## 17. Lot B2 — la part carte dans le bloc Revenus (7 décembre 2026)

### 17.1 La décision

D14 disait « la part bon : dans le CA, **pas** dans les paiements à venir ». Le
7 décembre 2026, Thierry a demandé de vérifier où ranger cette part d'après les
règles, avant de trancher :

- en comptabilité, l'encaissement d'une carte cadeau n'est pas du chiffre
  d'affaires : il reste un **produit constaté d'avance** jusqu'à l'utilisation
  ou la péremption de la carte ;
- à l'impôt (micro-BIC comme réel), les recettes à retenir correspondent aux
  **créances acquises** (article 38, 2 bis, du CGI), donc pour une location à la
  prestation, c'est-à-dire au séjour ;
- TVA : sans objet, l'activité de Thierry n'y est pas assujettie.

**Décision de Thierry (7 décembre 2026)** : le séjour reste rangé dans son mois
pour son total ; la part carte bancaire est « à venir » jusqu'au versement ; la
part carte cadeau est « reçue » tout de suite, l'argent étant déjà encaissé. Le
bloc Revenus reste un outil de suivi, pas la comptabilité : la règle est à
faire valider par son comptable.

### 17.2 Ce que le lot change

| fichier | changement |
|---|---|
| `migrations/2026-12-07-revenus-carte-cadeau.sql` | `revenus_du_mois` et `revenus_annee` lisent la part carte (`booking_attempts.gift_card_cents`, par `provider_booking_id`, même compte, la plus grande si deux tentatives) ; un index partiel ; droits rejoués (service seul) |
| `migrations/2026-12-07-controle-revenus-carte-cadeau.sql` | contrôle en 4 lignes, chacune fausse si l'objet manque ; les lignes 1 à 3 lisent la DÉFINITION (prédicat de l'index, garde du NULL, `security invoker`, `search_path`), donc elles sont fausses sur les versions du 27 octobre encore en place ; la ligne 4 exige aussi l'exécution par `service_role` |
| `lib/revenus/mois.js` | l'oracle fait le même partage, avec `carte_cadeau_cents` posé par l'appelant (illisible → 0) |
| `scripts/verifier-parite-revenus.js` | lit les parts carte dans `booking_attempts` et les passe à l'oracle |
| tests | `tests/revenus-carte-cadeau-sql.test.js` (PGlite, 13), `tests/revenus-mois.test.js` (+6) |

Ce qui ne change pas : `total_cents`, le cœur (`bookings_snapshot` et son
writer), `revenus_hors_mois`, `revenus_reserve_a_date`, le CODE des écrans.

⚠ Ce que les écrans AFFICHENT, lui, change d'un détail (relevé en review) : la
courbe de la vue Année reste en trait plein jusqu'au dernier mois qui porte du
« reçu » (`pages/aujourdhui.html`). Avec B2, le mois en cours peut passer en
trait plein grâce à la seule part carte, quelques jours (une vente directe est
versée à la réservation + 3 jours). C'est cohérent avec la décision ; à regarder
en recette.

⚠ Piège trouvé par le test : `least(5000, NULL)` vaut 5000 en Postgres. La part
est donc écrite `least(greatest(carte, 0), greatest(net, 0))` : un séjour sans
montant n'a aucune part « reçue ».

### 17.3 Case performance

1. Un endpoint : sans objet, aucun appel ajouté ; `/api/ecran/aujourdhui` et
   `/api/ecran/revenus-annee` appellent les mêmes fonctions.
2. Donnée non urgente : le bloc Revenus reste calculé à la lecture — dette déjà
   écrite dans `lib/revenus/mois.js` (lot (c) de la performance) ; le lot
   n'ajoute qu'une sous-requête.
3. Cache navigateur : inchangé.
4. `private, no-store` : inchangé.
5. Statiques : sans objet.
6. Pas de troncature : sous-requête SQL, aucune page PostgREST ; le script de
   parité borne sa lecture et échoue à 1000 lignes.
7. Budget : 0 appel de plus ; la sous-requête lit `booking_attempts` du compte,
   index partiel `booking_attempts_carte_resa_idx`.
8. Avant / après : appels et requêtes identiques ; temps SQL des deux fonctions
   mesuré sur staging à la recette (`explain analyze`), écrit au §17.5.

### 17.4 Dettes (numéros donnés par le chef de file le 7 décembre 2026, inscrites au registre `docs/kb/dettes-v1.md`)

- **178 — une carte jamais utilisée** devient un revenu à son expiration
  (montant définitivement acquis) : le bloc Revenus ne le montre pas.
- **179 — la fiche de réservation** n'affiche pas encore « payé par carte
  cadeau » : deuxième partie de B2, après le lot 4d du fil Calendrier, pour ne
  pas toucher ses fichiers en même temps.
- **180 — page des bons : chaque utilisation renvoie à sa réservation** (§7.2) :
  avec le lot A3 (page des bons), qui n'existe pas encore.
- **181 — cartes `origin = 'hote'`** : question produit pour le lot C, à poser à
  Thierry avant de le coder (relevé en review). La part carte est comptée
  « reçue » quelle que soit `gift_cards.origin`. Aujourd'hui seul `'stripe'` est
  écrit (`lib/bons-cadeaux/webhook.js`), donc c'est juste. Quand le lot C
  émettra des cartes offertes par l'hôte (cadeau, geste commercial, sans
  paiement), leur part s'afficherait « reçue » alors que rien n'a été encaissé.
- **182 — le script de parité ne compare que `revenus_du_mois`** : la copie du
  partage dans `revenus_annee` n'est tenue que par les tests PGlite (cas
  limites repris un par un sur la vue Année).

### 17.4 bis Review

Une review indépendante, arbre `/home/claude/hotesmart-b2`, plage
`fd22b5537678cfd4ded91c0605c7092b4bc52dc7..b5d35931a06bd7018b2e2d53fefc975da7f7f611` :
aucun défaut bloquant, aucun constat de sécurité ni de fuite entre comptes,
partage juste dans tous les cas essayés. Six constats mineurs, corrigés sans
nouvelle review (règle « une review par commit ») :

1. le test du contrôle ne comparait qu'à une base vide → nouveau test sur les
   versions du 27 octobre en place (lignes 1 à 3 fausses, 4 vraie) ;
2. le test « tentative sans référence » ne pouvait pas rougir (`NULL = 'H'`) →
   retiré, le rôle du filtre (prédicat de l'index) est écrit à sa place ;
3. la vue Année n'avait que le cas nominal → montant inconnu, autre compte,
   deux tentatives et carte bornée ajoutés ;
4. l'oracle « séjour sans montant » vérifie aussi `sejours` et
   `refuses.montant` ;
5. le contrôle vérifie la définition, plus seulement les noms ;
6. cartes `origin = 'hote'` : question produit pour le lot C (§17.4, dette 181).

Mutants tués après correctifs : contrôle réduit à l'existence, garde du NULL
retirée de `revenus_annee`, filtre de compte retiré de `revenus_annee`,
`sum` au lieu de `max`.

### 17.5 Recette

Sur staging : une vente du moteur payée en partie par carte, versement à venir
→ le bloc Revenus d'Aujourd'hui et la vue Année montrent la part carte en
« reçu » et le reste en « à venir », total inchangé ; `explain analyze` des deux
fonctions avant et après la migration.

**Migration appliquée sur staging le 7 décembre 2026 (17:15 Paris), avec
Thierry.** Fichier byte-identique au dépôt (7 133 caractères, blob `492545fc`).
Contrôle AVANT : lignes 1 à 3 fausses, ligne 4 vraie — l'état que prévoyait le
test PGlite des versions du 27 octobre. Contrôle APRÈS : **4/4 vrai**.

Mesure (`explain (analyze, buffers)`, staging, compte de 87 séjours confirmés,
`booking_attempts` sans carte) :

| fonction | avant | après | lignes rendues |
|---|---|---|---|
| `revenus_du_mois` (2025-04) | 2,1 à 3,7 ms, 578 blocs | 3,3 à 3,8 ms, 905 blocs | 1 et 1 |
| `revenus_annee` (2025) | 2,5 à 3,3 ms, 730 blocs | 3,6 à 4,9 ms, 1 046 blocs | 16 et 16 |

Environ 1 ms et ~320 blocs de plus par appel (la sous-requête sur
`booking_attempts`), contre ~70 ms de réseau par appel : rien de visible à
l'écran. ⚠ La base de staging est petite ; la mesure de production se fait à
l'application en production.

**Recette sur staging, 7 décembre 2026 (22 h 05 – 22 h 20), Thierry présent :
conforme.** Choix de Thierry : un séjour de TEST écrit en base, plutôt qu'une
vente réelle — staging n'est relié à aucun canal, donc une réservation par le
moteur y est refusée et ne crée aucun séjour (§16, recette B1).

- Séjour `RECETTE-B2-CARTE` sur « Recette — Studio Centre », 17 → 18 décembre,
  120 € net, versement le 10 décembre (à venir) ; tentative `booked` qui porte
  50 € de la carte de test `…PMZK` (dont le solde est resté à 200 € : une
  tentative seule ne touche pas la carte).
- ⚠ Le bloc restait d'abord sur « calcul en cours » : la sonde
  `revenus_calcul_incomplet` refuse tout le bloc tant qu'une ligne du compte
  n'est pas dérivée, et quatre séjours de test d'autres recettes
  (`STG-RES-QC-AVANT`, `STG-RES-QC-APRES`, `STG-RECETTE-BALISES-1`,
  `STG-RECETTE-GARDE-1`) ne l'étaient pas, en plus du mien. Marqués dérivés le
  temps de la recette, puis remis à `NULL`.

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | Bloc Revenus, décembre 2026 | 120 €, reçu 50 €, à venir 70 € ; Studio Centre 1 séjour 50 / 70 / 120 | conforme (Thierry) |
| 2 | Vue Année 2026 | Studio Centre 120 €, total 10 800 € ; courbe en trait plein jusqu'à décembre (50 € reçus) au lieu d'un pointillé après octobre | conforme ; le trait plein convient à Thierry |

**Retour arrière fait** : séjour et tentative de test supprimés, les quatre
lignes des autres recettes remises non dérivées (`non_derives = 4`, l'état
d'avant), carte `…PMZK` à 200 €. La migration, elle, reste appliquée sur
staging.

**Migration appliquée en PRODUCTION le 7 décembre 2026 (22 h 35 Paris), sur le
go de Thierry, lui présent.** Fichier byte-identique au dépôt (7 133
caractères). Aucune autre migration ne redéfinit les deux fonctions depuis le
27 octobre (vérifié sur `origin/main` et `origin/staging`).

- Contrôle AVANT : lignes 1 à 3 fausses, ligne 4 vraie. APRÈS : **4/4 vrai**.
- **Aucun chiffre n'a bougé, et c'est attendu** : une seule tentative porte une
  part carte (la recette B1, réservation annulée), aucun séjour confirmé payé
  par carte. Empreinte des sorties de `revenus_annee` (2026 et 2027) et de
  `revenus_du_mois` (2026-12 et 2027-01) sur le compte principal, 99 lignes :
  `0e257ddd…` avant et après, totaux identiques (reçu 119 071,89 €, à venir
  6 251,37 €).
- Temps (`explain analyze`, compte de 1 450 séjours confirmés) :
  `revenus_du_mois` 2,25 ms → 3,3 à 4,3 ms (634 → 943 blocs) ;
  `revenus_annee` 4,0 à 5,0 ms → 5,2 à 5,6 ms (1 550 → 1 857 blocs), un pic
  isolé à 16 ms au premier passage. Environ 1 à 2 ms de plus, contre ~70 ms de
  réseau par appel.

La vérification à l'écran avec Thierry suit le merge du chef de file ; elle ne
montrera la part carte qu'à la première vente payée par carte.

### 17.6 La fiche de réservation (dette 179)

**Décision de Thierry du 9 décembre 2026** : sous « Total payé », « Payé par
carte cadeau X (code …ABCD) » et « Payé par carte bancaire Y » ; après une
annulation, une ligne « Carte cadeau » à quatre états — recréditée de X le J,
recrédit en cours, non recréditée (hors délai), non recréditée — à vérifier —
plus « détail indisponible » sur une panne. La fin du code au titulaire seul.
Feu vert du chef de file sur les fichiers le même jour (le fil Calendrier ne
les tient plus ; seul `messages-resa-directe` touche `pages/calendrier.html`,
sur le bouton de la conversation, une autre zone).

Règle et lecture : KB §3.17. Fichiers : `lib/bons-cadeaux/fiche.js` (neuf),
`api/calendar.js`, `shared/calendrier-resa.js`, `pages/calendrier.html`,
`shared/i18n/{fr,en,es}.json`, `tests/fiche-carte-cadeau.test.js`.

**Case performance** (la fiche est une surface front) :

1. Un endpoint : la carte entre dans la réponse existante de `?booking=` ;
   aucun appel ajouté depuis le navigateur (test, ordinateur et téléphone).
2. Donnée non urgente : aucune — état de paiement, **temps réel**.
3. Cache navigateur : aucun (état de paiement, interdit).
4. `private, no-store` : inchangé (même réponse).
5. Statiques : aucun fichier neuf servi ; `shared/i18n/*.json` passe par
   l'empreinte de `/api/i18n`.
6. Pas de troncature : lectures unitaires (`limit 2` sur la tentative,
   `limit 1` sur le recrédit, `limit 20` sur les annulations d'UNE réservation).
7. Budget : la tentative part **en parallèle** de la réservation (test) ;
   +1 requête sur toute fiche, +2 sur une vente par carte au titulaire (+1 au
   membre), +1 si elle est annulée — les trois lectures d'une vente par carte
   partent ensemble. `Server-Timing` porte le compte (test).
   Écart au budget du §10 (+1) : assumé. Une seule requête embarquée
   (`booking_attempts` → `gift_cards`, `gift_card_movements`) est ambiguë pour
   PostgREST (`gift_card_holds` et `gift_card_movements` relient aussi les
   deux tables) et ne se vérifie pas hors base réelle ; le surcoût ne touche
   que les ventes payées par carte.
8. Avant / après, mesuré sur staging (compte de recette, 9 décembre 2026,
   20 h 55, trois passages chacun) :

| fiche | requêtes (Server-Timing) | octets | temps |
|---|---|---|---|
| Airbnb, AVANT | 3 | 596 | 630 à 900 ms |
| directe sans carte, AVANT | 3 | 574 | 378 à 1 158 ms |
| Airbnb, APRÈS | 4 | 615 | 535 à 750 ms |
| directe sans carte, APRÈS | 4 | 593 | 409 à 735 ms |
| vente payée par carte (titulaire), APRÈS | 6 | 682 | 680 à 1 350 ms |
| la même, annulée, APRÈS | 7 | 668 à 670 | — |

APRÈS mesuré sur staging le 9 décembre 2026 (22 h 05), même compte, mêmes
réservations, après le merge du lot dans `staging` (`95fdcc51`) : +1 requête et
+19 octets (`"carteCadeau":null`) sur une fiche sans carte, comme prévu ; une
vente par carte, +3 requêtes au titulaire (+4 annulée). Les temps varient
d'un passage à l'autre plus que l'écart mesuré (réseau, démarrage à froid).

**Review** (une, indépendante ; trace : `docs/recette/reviews-dette-179.md`) :
arbre `/home/claude/hotesmart-fiche-carte`, plage
`d98125fe8da4d80645f124fed4908126211ca8d9..3141f86a1c2455ad7156f1d77b3bfba8690f3c3d`.
Aucun constat de sécurité, aucun bloquant ; huit mineurs, corrigés sans
nouvelle review (règle « une review par commit ») :

1. le test du parallélisme passait contre un `await` de trop → les deux
   lectures retardées, chacune doit commencer avant la fin de l'autre ;
2. une panne disait « indisponible » sur les réservations saisies à la main →
   règle de la vente du moteur (`raw.meta.source`), « directe » seulement sans
   `raw` ;
3. une fin de code illisible disparaissait sans le dire → « (code
   indisponible) » au titulaire ;
4. plusieurs annulations : écart prudent gardé et écrit (KB §3.17) ; borne du
   journal portée à 100 lignes ;
5. la mesure APRÈS se fait sur staging à la recette (ligne ci-dessus) ;
6. un commentaire de `api/calendar.js` disait qu'une fiche Airbnb ne payait
   aucune requête de plus → corrigé (+1) ;
7. « Paid by card » → « Paid by bank card » ; un recrédit sans instant lisible
   a sa phrase, sans « le » suivi de rien ;
8. tests ajoutés : fin de code piégée rendue en texte, membre limité à un bien
   (et refus avant toute lecture sur un autre bien), parité dispatcher / fiche.

Mutants tués après correctifs : jour UTC au lieu de Paris (parité), `await` de
la tentative (parallélisme), règle « directe » seule sur panne, fin de code
manquante tue.

**Les réservations annulées ne s'ouvrent pas dans le calendrier**
(`mapResa`, `shared/calendrier-resa.js`, masque `cancelled` et `demapped`) :
relevé en préparant la recette. La ligne « Carte cadeau : recréditée / en
cours / hors délai / à vérifier » n'est donc visible aujourd'hui que sur une
réservation RÉTABLIE après un recrédit ; seules les deux lignes de paiement le
sont sur une vente confirmée. **Décision de Thierry du 9 décembre 2026 (21 h 55)
: garder pour plus tard** — le serveur rend déjà l'état ; il deviendra visible
quand la fiche d'une réservation annulée pourra s'ouvrir (calendrier, ou page
des bons — dette 180). **Dette 194** du registre (numéro donné par le chef de
file : défaut du calendrier, pas de la page des bons).

**Recette sur staging, 9 décembre 2026 (21 h 58 – 22 h 08) : conforme.** Choix
de Thierry : une réservation de test écrite en base, comme au §17.5 (staging
n'est relié à aucun canal, et n'a aucun cron).

- Réservation `RECETTE-179-CARTE` sur « Recette — Studio Centre », 17 → 19
  décembre, `Offline` marquée « moteur » ; tentative `booked` de 109 € dont
  50 € de la carte de test `…PMZK` (solde resté à 200 € : une tentative seule ne
  touche pas la carte).

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | Fiche, ordinateur (lue dans la page) | « Payé par carte cadeau : 50,00 € (code …PMZK) », « Payé par carte bancaire : 59,00 € » sous « Total payé » | conforme ; « Total payé » dit « non calculable » parce que la réservation de test n'a pas de payload provider (artefact du test, pas du lot) |
| 2 | Fiche, téléphone | mêmes lignes | non éprouvé sur staging (la fenêtre du navigateur n'a pas pu être rétrécie) ; tenu par les tests du banc, à vérifier en production |
| 3 | Annulée, journal non traité (API) | `en_cours`, 7 requêtes | conforme |
| 4 | Annulée, traitée, dans le délai, sans recrédit (API) | `a_verifier` | conforme (arrivée 17 déc., j7, annulée le 9) |
| 5 | Annulée le 12 décembre, traitée (API) | `hors_delai` | conforme |

Le recrédit écrit (`recreditee`) n'est pas éprouvé sur staging :
`gift_card_movements` est immuable, une ligne de test y resterait. Il l'est en
production sur la vente réelle annulée de mars (carte recréditée le 9 décembre
2026), par l'API puisque la fiche ne s'ouvre pas.

**Retour arrière fait** : événement, tentative et réservation de test
supprimés (1, 1, 1) ; carte `…PMZK` à 200 €.

**En production le 9 décembre 2026** : main `b3ea2411a892d4fe3c353d900629db11b3018049`,
déployé à 22:24:48Z, sur le go de Thierry. Cron de 22:25:24Z sans erreur.

**Recette en production, 9 décembre 2026 (vers 23 h 30) : aucun écart.**
Compte de Thierry, lecture seule (aucune écriture en base). Thierry présent.

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | Vente annulée de mars (La bulle, `08ec76e7…`), `?booking=` | `recreditee`, 50,00 € | conforme : carte 5000, banque 5900, recrédit 5000 le 2026-12-09 à 13:25:37Z, fin du code présente, 7 requêtes ; égal au journal de la carte (un recrédit de 5000 à cette heure) |
| 2 | Vente annulée de janvier (La bulle, `f4fa5413…`, recette B1), `?booking=` | `recreditee`, 50,00 € | conforme : carte 5000, banque 7000, recrédit 5000 le 2026-12-06 à 22:10Z |
| 3 | Fiche d'une vente confirmée payée par carte, ordinateur et téléphone | les deux lignes de paiement | **non vérifiable** : la production ne porte aucune vente confirmée payée par carte (deux tentatives avec carte, toutes deux annulées et recréditées) ; la « vente du 9 décembre » est la vente de mars, annulée par Thierry à 14 h 23 |

**Décision de Thierry (9 décembre 2026, vers 23 h 45) : valider ainsi.**
L'écran a été vérifié sur staging à l'ordinateur (pièce 1 ci-dessus). Le
téléphone n'est tenu que par les tests du banc
(`tests/fiche-carte-cadeau.test.js`, ordinateur et téléphone) : **à regarder
sur la prochaine vraie vente payée par carte.** Les deux fiches annulées ne
s'ouvrent pas à l'écran (dette 194) : leur état a été lu dans la réponse du
serveur.

---

## 18. Les conditions de vente des cartes cadeaux (10 décembre 2026)

**Décision de Thierry du 10 décembre 2026** : pas de CGV complètes pour
l'instant — « on met des conditions basiques et on améliorera ». Le texte de
base est validé par lui le même jour (« oui je valide ») ; il reprend son
souhait du 1er décembre : une case de validation sur la page d'achat, avec
une fenêtre pour lire les conditions.

**Le texte** (français, neuf articles) : vendeur ; la carte ; envoi ; validité
et utilisation ; rétractation ; annulation d'un séjour ; transmission et
perte ; données personnelles ; réclamations. Il est écrit UNE fois, dans
`lib/bons-cadeaux/conditions-vente.js`, en français, anglais et espagnol, et
`tests/bons-cadeaux-conditions-vente.test.js` garde le français mot pour mot.
**Deux points à faire confirmer par l'avocat** : la rétractation (la règle
déjà affichée sur la page est reprise : 14 jours tant que la carte n'a pas
servi) et le médiateur de la consommation, absent du texte.

**Ce que le lot code** :

- `lib/bons-cadeaux/conditions-vente.js` (neuf). Les montants (« de 50 € à
  500 € ») et la durée (« 12 mois ») viennent de L'OFFRE (`min_cents`,
  `max_cents`, `validity_months`) : le texte ne peut pas mentir le jour où
  l'offre change. Le vendeur vient du contenu de l'offre,
  `gift_card_offers.content.vendeur` (nom, forme, SIREN, enseigne, adresse,
  e-mail) : chaque hôte aura le sien (lot C). **Sans vendeur complet, pas de
  conditions, et rien n'est exigé** : une offre d'avant ce lot vend comme
  avant. Une **empreinte** (16 caractères de sha256) hache le texte exact de
  chaque langue ; une **version** (`2026-12-10`) date le texte.
- `api/bon-public.js` : la page d'achat reçoit les conditions dans les trois
  langues (`vente.conditions`) ; l'achat est **refusé sans acceptation**
  (400 `conditions_non_acceptees`) et **refusé si le texte a changé depuis
  l'ouverture de la page** (409 `conditions_changees`, version ou empreinte
  différente) — aucune Session Stripe n'est créée. Accepté : la version et
  l'empreinte partent dans les metadata de la Session
  (`conditions_version`, `conditions_empreinte`, `conditions_offre` =
  minimum/maximum/mois/devise de l'offre à l'achat, avec `lang`). C'est la
  preuve de QUEL texte a été accepté, retrouvable dans Stripe pour chaque
  achat. ⚠ Le texte lui-même n'est pas archivé : il se régénère depuis la
  version et `conditions_offre`, sauf si le vendeur a changé depuis (**dette 195**,
  review constat 2). Aucune migration.
- `pages/offrir.html` : une case « J'ai lu et j'accepte les conditions de
  vente », **non cochée d'avance**, un lien « Lire les conditions de vente »
  qui ouvre une fenêtre (texte du serveur, en `textContent` ; Échap, clic
  dehors et « Fermer » la referment ; le focus revient au lien). Sans la case,
  la page n'envoie rien ; sur un 409, elle relit l'offre, décoche la case et
  le dit. Le court résumé déjà affiché sous le formulaire reste.

**Mise en place** : le code d'abord, sans effet (aucune offre n'a de
vendeur) ; puis le vendeur écrit dans l'offre, sur staging pour la recette,
en production après le go — SQL dans `docs/recette/recette-bons-cadeaux-conditions.md`.
Dans les deux ordres, rien ne casse : une offre sans vendeur vend comme
avant, et un vendeur posé sous l'ancien code est ignoré.

**Article 6 corrigé après la review** (constat 1, décision de Thierry du
10 décembre 2026, « dire la vraie règle ») : la première version disait « La
date de fin de la carte ne change pas » ; or le recrédit prolonge une carte
à qui il reste moins de 3 mois jusqu'à 3 mois après le recrédit (D12,
`bon_recrediter`). Le texte dit désormais : « S'il reste moins de 3 mois de
validité, la carte est prolongée jusqu'à 3 mois après le recrédit. » Un test
relit la règle dans la migration B1 : si elle change, il rougit.

**À signaler à Thierry, sans rouvrir le fond** : l'offre couvre aussi Ofuro
Futari, détenu avec son épouse, dont le statut est soumis à son avocat ; le
vendeur écrit est son entreprise individuelle.

**Reste hors lot** : la page « Infos et conditions » (`/utiliser`, le petit
QR de la carte) ne montre pas encore le texte complet ; le lien vers les
conditions dans l'e-mail de la carte non plus.

### 18.1 Case performance (le lot touche `pages/offrir.html`)

1. Un écran = un endpoint : inchangé, la page fait un seul appel
   (`GET /api/bon-public?page=offrir`), qui porte désormais les conditions.
2. Donnée non urgente : aucune (texte de l'offre, lu avec elle).
3. Cache navigateur : aucun (page publique, paiement).
4. `private, no-store` : inchangé, posé avant le premier refus.
5. Statiques : aucun fichier neuf servi au navigateur.
6. Pas de lecture multiple : l'offre est déjà lue en une ligne.
7. Budget : aucun appel ni aucune requête de plus ; le texte se calcule en
   mémoire.
8. Avant / après, sur staging (offre « Rien que nous deux », 10 décembre
   2026, trois passages) :

| mesure | AVANT | APRÈS (11 décembre 2026, vendeur posé) |
|---|---|---|
| appels API de la page | 1 | 1 |
| `GET /api/bon-public?page=offrir` | 1 749 octets, 230 à 355 ms | 7 921 octets (les conditions dans les trois langues), 189 à 469 ms |
| page `offrir.html` | 21 703 octets | 28 368 octets |

### 18.1 bis Recette sur staging (11 décembre 2026, 0 h 00 – 0 h 20) : conforme

Staging à `464b91d6` (lot à `4821987b`). Le SQL du vendeur a été collé par
Thierry (une ligne, « Rien que nous deux | Thierry Nzaramba »).

| # | pièce | constaté |
|---|---|---|
| 1 | Case non cochée, lien sous le formulaire | conforme (Thierry) |
| 2 | Fenêtre : titre, version, neuf articles, 50 € à 500 €, 12 mois, prolongation à 3 mois à l'article 6 | conforme (Thierry : « parfait ») |
| 3 | Payer sans cocher : message, aucune page de paiement | conforme (Thierry) |
| 4 | Cocher, payer : page de paiement Stripe en mode test | conforme (Thierry) |
| 5 | Paiement de test avec la carte factice de Stripe : la carte est créée par le webhook | conforme : carte active de 50 €, origine Stripe, fin au 11 décembre 2027 |
| 6 | La preuve chez Stripe (compte « Coeurdevie65 », mode test, événement `checkout.session.completed`) | conforme : `conditions_version` 2026-12-10, `conditions_offre` 5000/50000/12/EUR, `lang` fr, et `conditions_empreinte` égale à l'empreinte du texte français recalculée hors ligne |

Le changement de langue (la case se décoche) n'a pas été éprouvé à la main :
il est tenu par les tests de la page. Le vendeur reste posé sur l'offre de
staging.

### 18.2 Review (une, indépendante ; trace : `docs/recette/reviews-bons-cadeaux-conditions.md`)

Aucun constat de sécurité. Le constat 1 (article 6 faux) a été tranché par
Thierry ; les autres sont corrigés sans nouvelle review, sauf le 2 (texte non
archivé), réduit par `conditions_offre` et laissé en dette, et le 8 (passage
de version), traité par l'ordre de mise en place (recette §1).

## 19. La provenance des ventes (14 décembre 2026)

> **Étendu le 27 décembre 2026** : la provenance complète (utm_*, ref, ref_page,
> référent) est écrite dans `gift_cards.provenance` et l'e-mail affiche un
> libellé lisible. Voir `docs/specs/spec-provenance-ventes.md`.

**Décision de Thierry du 14 décembre 2026** : pour compter les ventes de
cartes selon leur provenance, « provenance seule » — HôteSmart garde la source
de chaque vente, sans cookie, sans bandeau, sans outil tiers, et la montre dans
l'e-mail « Carte cadeau vendue ». Google Analytics sur la page d'achat est
écarté pour l'instant (il demanderait un identifiant par hôte, un bandeau et des
mentions sur une page en marque blanche).

**Ce qui existait** : la page envoyait `utm_source` (paramètre de l'adresse)
et le webhook l'écrivait dans `gift_cards.source` (100 caractères au plus).
Mais les boutons « Offrir une carte cadeau » des sites vitrines n'en portaient
pas : leurs ventes arrivaient sans source, et l'e-mail ne la montrait pas.

**Ce que le lot code** :

- `pages/offrir.html` : la provenance est le **lien marqué**
  (`?utm_source=…`, mis en minuscules), sinon le **site qui a envoyé
  l'acheteur** (nom d'hôte du référent, sans `www.`). HôteSmart lui-même
  (`hotesmart.com`, `hotesmart.fr`, `hotesmart*.vercel.app`, la page elle-même)
  et Stripe ne sont jamais une provenance, et au retour de Stripe
  (`?paiement=…`) le référent n'est pas lu. Coupée à 100 caractères.
  **Rien n'est stocké chez l'acheteur** — ni cookie, ni stockage local.
- `api/bon-public.js` : l'adresse de retour d'un **paiement annulé** porte la
  provenance (`&utm_source=…`, encodée) : la page la relit dans l'adresse.
- `lib/bons-cadeaux/webhook.js` : la relecture de la carte avant les e-mails
  lit aussi `source`.
- `lib/bons-cadeaux/contenu.js` : l'e-mail à l'hôte porte une ligne
  « Provenance » (la valeur, échappée, ou « non renseignée »).
- Sites vitrines (dépôt `sites-vitrines`, livré à part) : le lien « Offrir » de
  coeurdevie65.com porte `utm_source=coeurdevie65.com`, celui d'ofurofutari.fr
  `utm_source=ofurofutari.fr` — le même nom que le référent, pour qu'un site ne
  compte pas sous deux noms.

Aucune migration ; l'API ne change que par l'adresse de retour d'un paiement
annulé. Le compte par source se lit dans
`gift_cards.source` ; un écran viendra avec la page des cartes de l'hôte
(lot A3).

### 19.1 Case performance (le lot touche `pages/offrir.html`)

1. Un écran = un endpoint : inchangé (un appel, `GET /api/bon-public?page=offrir`).
2. Donnée non urgente : aucune.
3. Cache navigateur : aucun ; rien n'est stocké chez l'acheteur.
4. `private, no-store` : inchangé.
5. Statiques : aucun fichier neuf.
6. Lectures : aucune de plus (une colonne de plus sur une ligne déjà relue
   par le webhook).
7. Budget : aucun appel ni aucune requête de plus.
8. Avant / après (fichier servi, mesuré sur l'arbre) :

| mesure | AVANT (`main` a94f7ba5) | APRÈS |
|---|---|---|
| appels API de la page | 1 | 1 |
| requêtes Supabase de la page | inchangées | inchangées |
| page `offrir.html` | 28 368 octets | 29 576 octets |

### 19.2 Review (une, indépendante, 15 décembre 2026)

**Ce qui a été relu** (le brief nommait les deux arbres, et interdisait d'en
sortir ; la review a rendu les SHA qu'elle a lus, identiques aux têtes) :

| dépôt | arbre (chemin absolu) | branche | plage relue |
|---|---|---|---|
| HôteSmart | `/home/claude/hotesmart-provenance` | `bons-cadeaux-provenance` | `a94f7ba5e7b968b1f7e0ef4793b84cd6b4eb9962..c27ef14d15d5775ad4b6d0e8f4ef115404686c51` |
| sites-vitrines | `/home/claude/sites-vitrines-provenance` | `offrir-utm` | `2b584d94a997d5d9d35d7047d90f53564bc05c1a..ee874e754826c1d239f3a5de3a90369469305fc5` |

**Contrôle des fichiers cités** — chacun dans le diff de sa plage, ou déclaré
comme contexte (lu pour juger, hors du diff relu) :

| fichier cité | dépôt | statut |
|---|---|---|
| `pages/offrir.html` | HôteSmart | dans le diff |
| `lib/bons-cadeaux/contenu.js` | HôteSmart | dans le diff |
| `lib/bons-cadeaux/webhook.js` | HôteSmart | dans le diff |
| `api/bon-public.js` | HôteSmart | contexte (borne et nettoyage de `utm_source`) ; entré dans le lot ensuite, par le correctif du constat 1 |
| `lib/bons-cadeaux/conditions-vente.js` | HôteSmart | contexte (article « Données personnelles ») |
| `lib/adresse-publique.js` | HôteSmart | contexte (adresses de retour Stripe) |
| `migrations/2026-11-30-bons-cadeaux.sql` | HôteSmart | contexte (colonne `gift_cards.source`) |
| `tools/site.config.js`, `tools-ofuro/config.js`, HTML régénérés | sites-vitrines | dans le diff |
| `shared/suivi.js` | sites-vitrines | contexte (classement du clic, lu à la demande du brief) |

Diff HôteSmart relu (7 fichiers) : `docs/kb/bons-cadeaux.md`,
`docs/specs/spec-bons-cadeaux.md`, `lib/bons-cadeaux/contenu.js`,
`lib/bons-cadeaux/webhook.js`, `pages/offrir.html`,
`tests/bons-cadeaux-provenance.test.js`, `tests/bons-cadeaux-webhook.test.js`.
Diff sites-vitrines relu (19 fichiers) : les deux configurations, 15 pages et
2 plans de site régénérés.

**Résultat** : aucun constat de sécurité, aucun bloquant. Quatre mineurs,
corrigés sans nouvelle review — HôteSmart
`eaad0b3cbe98a8d0a38d10062b851a1d700810a7`, sites-vitrines
`76c44c0cad31d0d10b1e59b03eed7d93be12bf77` :
1. Le `sessionStorage` est un traceur au sens de la CNIL : retiré. La
   provenance d'un paiement annulé revient par l'adresse de retour
   (`api/bon-public.js`, qui entre dans le lot).
2. Ordre « dernier lien marqué gagne » : tenu (plus de valeur gardée).
3. Domaine de paiement personnalisé au retour de Stripe : le référent n'est
   plus lu quand l'adresse porte `paiement`.
4. Un même site sous deux noms : les sites vitrines marquent du nom de
   domaine, et le marquage passe en minuscules.
Vérifié par la review : redirection `hotesmart.vercel.app` → `www.hotesmart.com`
en 308 qui garde le paramètre ; e-mail échappé ; seul le nom d'hôte du
référent est lu ; contre-épreuve hors de l'arbre sur `a94f7ba5` (8 essais
neufs rouges sur 11, les 3 autres prouvés par mutants).

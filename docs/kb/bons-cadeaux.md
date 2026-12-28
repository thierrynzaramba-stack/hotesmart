# Bons cadeaux — connaissances

> Spec : `docs/specs/spec-bons-cadeaux.md` (décisions de Thierry du 29 novembre
> 2026, §4 ; lot B1 : §16). Modifier `lib/bons-cadeaux/`, `api/bon-public.js`,
> `pages/offrir.html`, `pages/bon.html`, `pages/utiliser.html`, ou la part
> carte cadeau de `api/book-pay.js`, `lib/moteur-creation.js`,
> `pages/book.html` et du consommateur 5 de `lib/booking-changes-dispatch.js`
> = mettre ce fichier à jour DANS LE MÊME COMMIT.

## 1. Ce que c'est

Un visiteur achète un bon d'un montant libre sur `/offrir/<jeton de l'offre>`,
le paie **chez l'hôte** (Stripe Checkout, clé restreinte de l'hôte), et reçoit
un e-mail avec le lien de son bon imprimable. ⚠ **Le public lit « carte
cadeau »** (décision D23, 1er décembre 2026) : « bon » reste le nom interne,
dans le code, la base et ces documents. Le bon porte **un QR code par
logement**, vers le site du logement, où se fait la réservation ; le
bénéficiaire paiera avec son code, dans une case « carte cadeau », quand le
moteur l'acceptera (lot B1). Un QR plus petit, « Infos et conditions », mène
à `/utiliser/<jeton de l'offre>#<code>` (décision D22, 1er décembre 2026 ;
spec §15 bis) ; il est en bas de la carte, au centre, et la carte réduit le
texte d'un long message pour qu'il y tienne (D24, 2 décembre 2026 ; spec
§15 quater).

**Lot A1 livré** : migration, achat, création du bon au webhook, e-mails à
l'acheteur et à l'hôte, page imprimable avec QR, page « Utiliser mon bon ».
**Lot B1 (branche `bons-cadeaux-b1`, 2 décembre 2026)** : la carte se paie
dans le moteur, se vérifie depuis les sites vitrines (D27), et se re-crédite
seule à l'annulation dans le délai (D25) — §3.12 à §3.15. Restent : A2 (PDF
joint), A3 (page des bons de l'hôte), la fin de B2 (fiche « payé par carte
cadeau », revenus), C (offres et émission dans HôteSmart).

## 2. Les pièces

| Fichier | Rôle |
|---|---|
| `migrations/2026-11-30-bons-cadeaux.sql` | tables, RLS service seul, journal immuable, `bon_creer`, `bon_appliquer_remboursement` |
| `migrations/2026-11-30-controle-bons-cadeaux.sql` | contrôle en lecture seule, 9 lignes `ok` (la 9e : les colonnes ajoutées après la première version) |
| `lib/bons-cadeaux/code.js` | code (génération, HMAC), jeton imprimable |
| `lib/bons-cadeaux/regles.js` | montant, dates (Paris), état d'un bon, nettoyage des champs, **délai d'annulation** (`annulationDansLeDelai`, B1) |
| `lib/bons-cadeaux/utilisation.js` | **B1** : vérifier un code (essais comptés, D1, D3, mode), part carte d'un séjour — un module pour la vérification et le paiement |
| `migrations/2026-12-02-bons-cadeaux-b1.sql` | **B1** : tenues, essais, part carte sur la tentative, `bon_tenir`, `bon_lever_tenue`, `bon_convertir_tenue`, `bon_debiter_tentative`, `bon_recrediter` |
| `migrations/2026-12-02-controle-bons-cadeaux-b1.sql` | contrôle en lecture seule, 7 lignes `true` |
| `lib/bons-cadeaux/contenu.js` | **les textes du bon**, une seule fois : page imprimable, e-mail, PDF (A2) |
| `lib/bons-cadeaux/webhook.js` | les événements Stripe d'un bon (chargé paresseusement) |
| `tests/bons-cadeaux-sql.test.js` | la migration appliquée à un **vrai Postgres** (PGlite, dépendance de test) : fonctions appelées, contrôle rejoué |
| `api/bon-public.js` | l'offre (GET), l'achat, la lecture du bon imprimable, **la vérification d'un code** (`action: 'verifier'`, B1, D27) |
| `api/book-pay.js`, `lib/moteur-creation.js`, `pages/book.html` | **B1** : la case, la tenue, la part bancaire seule à Stripe, la conversion, la carte rendue sur échec |
| `lib/booking-changes-dispatch.js` (consommateur 5) | **B1** : la carte rendue à l'annulation dans le délai (D25) |
| `api/book-webhook.js` | l'aiguillage (KB moteur §11.5 bis) |
| `pages/offrir.html`, `pages/bon.html`, `pages/utiliser.html` | les trois pages publiques, autonomes, trilingues |
| `public/polices/` | Inter et Outfit (licence OFL), hébergées chez nous |

## 3. Les règles gravées

### 3.1 Rien n'est stocké avant le paiement

Les champs de l'acheteur voyagent dans les `metadata` de la Checkout Session
(message borné à 300 caractères, limite Stripe 500). Le bon naît au webhook,
avec **`amount_total` de la Session signée** comme valeur : aucun chiffre du
navigateur. Aucune donnée d'un acheteur qui n'a pas payé n'est chez nous, donc
aucune purge.

⚠ Les `metadata` de la Session ne suivent **ni sur le PaymentIntent ni sur la
Charge** : l'achat pose aussi `payment_intent_data.metadata`, et le bon garde
son `payment_intent_id`, par lequel un remboursement le retrouve.

### 3.2 Le code ne se stocke jamais en clair

`code_hash` (HMAC-SHA256, clé dérivée par HKDF de
`BOOKING_SECRET_ENCRYPTION_KEY`), `code_chiffre` (AES-256-GCM,
`lib/chiffrement.js`), `code_fin` (4 derniers signes). Un SHA-256 nu ne suffit
pas : 50 bits se cassent hors ligne. Format `RQND-7KQ2M-X9HTA`, alphabet de 32
signes sans 0/O ni 1/I, tiré par `crypto.randomInt`. Collision de code
(une chance sur 10^15) : le webhook retire un autre code.

### 3.3 Le lien du bon imprimable : fragment, empreinte, un seul vivant

`/bon#<jeton>` : le jeton (32 octets) voyage dans le **fragment**, est **posté**
à l'API, et seule son **empreinte** (`print_token_hash`) est en base. Il est
tiré **au moment de l'envoi de l'e-mail**, dans la même écriture qui réserve
l'envoi. ⚠ Limite assumée au lot A1 : un seul jeton vit à la fois — le renvoi
du bon (A3) en tirera un nouveau et l'ancien lien cessera de marcher.

### 3.4 Service seul, exception écrite à REVIEW.md règle 5

RLS activée, politique `TO authenticated USING (false)`, `revoke all` pour
`anon` et `authenticated`, sur les quatre tables — comme `booking_links` et
`booking_attempts`. Une politique « par compte » laisserait le navigateur lire
le code chiffré et réécrire le solde. Les deux fonctions SQL sont
`security definer`, prennent `p_user`, refusent un autre compte, et sont
retirées à `anon` et `authenticated`.

### 3.5 Le journal est immuable pour de vrai

`gift_card_movements` : un trigger refuse `update`, `delete` et `truncate`,
service key comprise. `gift_cards.balance_cents` est la copie du dernier
`balance_after_cents`, écrite dans la même transaction. Une erreur se corrige
par un mouvement inverse.

### 3.6 Les biens suivent l'offre (D3)

`gift_card_offer_properties` (vraie clé étrangère, dans
`transfert_tables_uuid`) porte les biens **et** le lien de réservation de
chacun. Un trigger refuse une ligne dont l'offre, le bien ou le lien n'est pas
du même compte, ou un lien d'un autre bien. Retirer un bien de l'offre le
retire des bons déjà vendus.

### 3.7 Vendre n'est pas la validité des bons

`sale_active = false` ferme `/offrir` ; `/utiliser` et le bon imprimable
restent servis : les bons vendus valent jusqu'à leur date de fin.

### 3.8 Les dates : début choisi, fin incluse, jour lu à Paris

L'acheteur choisit la date de début (au plus tôt aujourd'hui **à Paris**, au
plus tard + `max_start_days`). Fin = début + `validity_months` (la fonction
SQL la calcule ; le 31 janvier + 1 mois = le 28 février), **incluse**. « Pas
encore valable », « expiré » et « épuisé » se **lisent** des dates et du solde :
aucun cron.

### 3.9 Les e-mails : réservés avant d'être faits, repli, jamais deux fois

- L'envoi à l'acheteur est **réservé** par une écriture conditionnelle
  (`buyer_email_status` passe de `null` à `en_cours`) : deux livraisons
  simultanées du webhook n'envoient pas deux e-mails.
- Canal de l'hôte (`envoyerHtml`) ; tout échec **non incertain** → **repli
  plateforme** (`sendPlatformEmail`) avec l'incident `bon_email_repli` : même
  arbitrage que la confirmation de réservation (17 septembre). La spec
  prévoyait un rejeu Stripe sur échec transitoire ; le repli immédiat le rend
  inutile et ne fait jamais rendre 500 au webhook pour un e-mail.
- Issue **incertaine** → aucun repli, statut `incertain`, alarme.
- Les deux canaux muets → statut `echec`, alarme qui réveille.
- L'annonce à l'hôte (`host_email_status`) : une fois, sans rejeu, même
  destinataire que l'annonce d'une réservation directe.
- **Un envoi `en_cours` depuis moins de 5 minutes** est tenu par une autre
  livraison : le webhook rend **500** et Stripe rejoue (rendre 200 arrêtait les
  rejeux, et un envoi dont la fonction meurt ensuite restait « en cours » pour
  toujours). Il ne sonne pas : ce n'est pas une panne.
- **Un envoi resté `en_cours`** plus de 5 minutes (fonction tuée entre la
  réservation et le résultat, `buyer_email_at`) passe `incertain` au rejeu
  suivant et sonne, **sans renvoi**. Toute erreur après le début de l'envoi
  fait de même.
- **Un rendu impossible** (avant tout appel d'envoi) est un `echec` qui sonne
  `bon_email_non_envoye` : on sait que rien n'est parti.
- **Une exception entre la création du bon et l'envoi** (base en panne à la
  lecture des biens) sonne `bon_email_non_envoye` (clé `<bon>:rejeu`) puis
  rend 500 : Stripe rejoue.
- **Un bon déjà annulé** à sa création (remboursé avant, vu par la relecture)
  n'annonce rien, ni à l'acheteur ni à l'hôte.
- L'annonce à l'hôte ne se replie pas après une issue incertaine ; tout manque
  sonne (`bon_vente_non_annoncee`, sans SMS), sauf un refus de l'hôte
  (notifications e-mail coupées). Même règle des 5 minutes que l'acheteur,
  par `host_email_at` : récente → 500 ; périmée → `echec`, alarme, sans
  renvoi.

### 3.10 Les remboursements faits dans Stripe

Un `charge.refunded` est reconnu comme celui d'un bon par la **marque de la
Charge** (Stripe y copie les metadata du PaymentIntent, que l'achat pose) ;
tout autre remboursement reste au moteur. Puis `bon_appliquer_remboursement
(cumul)` : seul l'écart entre `amount_refunded` (cumul Stripe) et
`refunded_cents` s'applique, donc un rejeu ne fait rien. Partiel → le solde
baisse ; plus rien à dépenser → `cancelled` ; **rendu plus que le reste** →
reste gelé et alarme `bon_rembourse_apres_usage`. Une devise différente de
celle du bon → rien n'est appliqué, le bon **reste actif**, alarme dédiée
`bon_remboursement_non_applique` (à désactiver à la main).

Un remboursement d'un bon **pas encore créé** (le `completed` a échoué et sera
rejoué) rend **500** : Stripe le rejoue quand le bon existe. Au-delà d'un jour,
on cesse et on sonne (`bon_paiement_sans_bon`). Si l'offre de la Charge n'est
**pas sur ce compte**, aucun bon ne naîtra jamais : le paiement a déjà sonné
« rembourser », ce remboursement est le geste demandé — ni attente ni seconde
alarme. Second filet : la création
relit le PaymentIntent ; un échec de relecture sonne (`bon_relecture_impossible`,
sans SMS).

Toute exception **avant** la création du bon (clé de chiffrement absente, base
en panne) sonne `bon_paiement_sans_bon` avant de rendre 500.

**Et rien de ce que le module n'a pas déjà signalé ne se tait** (review 3,
constat 3) : `api/book-webhook.js` entoure le module d'un `try` qui sonne
`bon_evenement_en_echec` (clé `bon:<id de l'objet>`) avant de rendre 500. Ne
sonnent pas : une erreur déjà signalée (`e.sonne`), un rejeu voulu
(`e.attendu`, le remboursement d'un bon pas encore créé), un envoi tenu par une
autre livraison (`e.enCours`). Les dépendances du module se chargent au
premier usage, plus d'un coup avant tout `try`.

### 3.10 bis Le paiement : un webhook, une devise, un mode

- **Pas de webhook, pas de vente** (review 3, constat 1) : la règle du moteur
  (`api/book-public.js`). L'achat rend 409 `paiement_non_configure` tant que
  `stripe_accounts` n'a ni `webhook_endpoint_id` ni `webhook_secret_cipher` —
  une clé restreinte sans le droit Webhook laisse un compte dans cet état, et
  un paiement y aboutirait sans que rien ne le sache. La page d'achat le sait
  par `vente.paiement.actif` (GET) et ne propose pas de payer.
- **La devise du paiement est celle de l'offre** (constat 5) : sinon aucun bon,
  `bon_paiement_sans_bon`.
- **Le mode est gardé** (constat 2) : `gift_cards.livemode`, vrai seulement si
  l'événement signé le dit (`evenement.livemode === true`) ; nul pour un bon
  émis par l'hôte (lot C). Un bon payé en mode test le dit partout : bandeau
  « Mode test » sur `/offrir` (le GET publie `vente.paiement.mode`, comme le
  moteur), sujet `[TEST]` et bandeau dans les deux e-mails, bandeau sur le bon
  imprimable. ⚠ **RÈGLE POUR LE LOT B1** : un bon dont `livemode` n'est pas
  `true` n'est jamais accepté sur un compte en mode live.
- **Deux comptes HôteSmart sur un même compte Stripe** (constat 7) : la vente
  arrive aux deux webhooks ; celui dont l'offre n'est pas la sienne se tait
  (il ne lit que l'existence de l'offre, rien de son contenu). Une offre
  introuvable partout sonne toujours.
- **Un repli coupé n'est pas un refus** (constat 10) : `sendPlatformEmail` rend
  `incertain: true` sur une coupure pendant l'appel ; l'envoi passe
  `incertain` et sonne « non confirmé », jamais « aucun e-mail parti ».

### 3.11 Carte seule, `paid` exigé

`payment_method_types: ['card']` (Apple Pay et Google Pay compris) et
`payment_status === 'paid'` au webhook : un moyen à confirmation différée
terminerait la Session sans argent (spec §3.9, défaut préexistant du moteur).

### 3.12 La réservation par carte est ouverte (B1)

`RESERVATION_PAR_BON_OUVERTE = true` (`api/bon-public.js`) depuis B1 :
« Utiliser ma carte » rend le lien de réservation de chaque logement (lien
**actif** seulement), le code dans le **fragment** `#code=` — il ne part à
aucun serveur. ⚠ À remettre à `false` si le moteur cesse d'accepter le code :
un lien vers le moteur ferait alors payer le plein prix. La page « Utiliser »
ne lit toujours pas le bon et n'affiche aucun solde ; c'est la vérification
(§3.13), comptée, qui le fait. `redeem_opens_on` ne sert plus qu'au bandeau
d'attente, masqué une fois ouvert.

### 3.13 Vérifier un code : une porte, un compteur (B1, D27)

`POST /api/bon-public` `{ action: 'verifier', code, lang, lien? }` sert la
page de réservation (avec `lien`) et les sites vitrines (sans). Contrat : spec
§16.9. Règles :
- **5 essais faux par quart d'heure et par adresse IP**, un seul compteur pour
  toutes les portes (`gift_card_code_checks`, adresse **hachée** par HKDF,
  info `hotesmart:bons-cadeaux:ip:v1` ; purge au-delà d'un jour). L'adresse
  vient de `x-vercel-forwarded-for`, écrit par Vercel ;
- un code inconnu, d'un autre mode, d'un autre hôte, d'une autre devise que
  le logement, ou sur un logement hors de ses offres (D26) : **le même**
  `code_invalide`, compté ;
- **CORS** pour `verifier` seulement, vers les origines tirées des `site` des
  offres (https, avec et sans `www`, cache 5 minutes) ;
- la vérification affiche le **solde** et ne déduit rien.

### 3.14 Payer avec une carte (B1)

- **La tenue** (`gift_card_holds`) se pose sous le verrou des nuits, avec la
  même échéance que leur tenue ; « disponible » = solde − tenues **des autres**
  tentatives, une tenue expirée depuis plus d'une heure ne comptant plus. Le
  navigateur envoie la part qu'il a montrée (`carte_attendue_cents`) : si
  `bon_tenir` en trouve une autre, refus `carte_modifiee` avec la part réelle,
  et rien n'est tenu.
- **Part bancaire = total − part carte**, et c'est elle seule qui part à
  Stripe ; la clé d'idempotence porte la carte. ⚠ **Jamais un reste sous
  0,50** (minimum de Stripe) : la carte paie tout, ou laisse au moins 0,50
  à la carte bancaire (`partPayable`, la même règle dans la page).
- **Une carte tenue par un autre paiement en cours** n'est pas « utilisée » :
  `bon_tenu` → `carte_en_cours`.
- **La Session déjà créée** (review 1, constats 1, 6, 7, 8) : rendue telle
  quelle seulement pour la **même carte et la même part** ; illisible (panne,
  429) → on ne touche à rien, le voyageur réessaie ; déjà payée → « déjà
  payé », rien de recréé ; sinon **détachée** (par l'écriture de la tentative,
  sous verrou) et la tenue renouvelée, ce qui change la clé Stripe. Une
  expiration qui échoue fait relire la Session et la **ré-attacher** tant
  qu'elle n'est pas `expired`.
- **Le webhook vérifie ce qui a été encaissé** : part carte de la Session
  (`metadata.gift_card_cents`) et `amount_total` contre la tentative. Un écart
  ne passe pas en `paid` et sonne (`paiement_incoherent`, une alarme par
  Session). Un paiement sur une tentative déjà réservée par un autre moyen
  (PaymentIntent différent) sonne aussi.
- **Deux onglets** (reviews 2 et 3) : une Session n'est rattachée que si la
  tentative l'attend encore (en attente, sans autre Session, même part, même
  total), et la part carte ne se pose que sur une tentative sans Session.
- **Séjour payé entièrement par carte** : `bon_debiter_tentative` (débit et
  `paid` dans une transaction), puis la création, sans Stripe.
- **Sinon** : `bon_convertir_tenue` dans `creerDepuisTentative`, **avant** le
  POST au CRS. Échec certain du CRS : `bon_recrediter('echec_crs')` rend la
  carte, et la part bancaire seule est remboursée.
- **Session expirée** : `bon_lever_tenue`.
- La tentative porte `gift_card_id` et `gift_card_cents` (contrainte : les
  deux nuls, ou une part > 0 et ≤ total). Les e-mails au voyageur disent le
  total, la part carte cadeau et — si elle a payé — la part carte bancaire.
  ⚠ Un remboursement ne dit la carte « recréditée » que si elle l'a été : la
  page lit le **journal de la carte** (`carte_rendue`, `api/book-public.js`),
  l'e-mail reçoit `carte_rendue: false` d'`echecCertain` ; sinon « pas encore
  rendu, nous nous en occupons ».

### 3.15 La carte rendue à l'annulation (B1, D25)

Consommateur 5 du dispatcher : sur une **vraie** annulation d'une réservation
du moteur payée avec une carte, si le jour où le cœur l'apprend (Paris) tombe
au plus tard N jours avant l'arrivée (`j14`, `j7`, `flexible_j2` ;
`non_remboursable` jamais), `bon_recrediter('annulation_politique')`, une fois
par tentative. Un ré-crédit porte la fin de validité à la plus tardive de
l'actuelle et d'aujourd'hui + 3 mois (D12). Un échec sonne au fondateur
(seuil 1), une tentative **illisible** aussi. Détail : spec §16.5.

### 3.16 La part carte dans le bloc Revenus (B2, D14)

Un séjour payé 50 € par carte cadeau et 70 € par carte bancaire reste à 120 €
dans son mois (le chiffre d'affaires est celui du **séjour**, la prestation —
pas de la vente de la carte). Les 70 € sont « à venir » jusqu'au versement ;
les **50 € sont « reçus » tout de suite**, puisque l'argent a été encaissé à la
vente de la carte (décision de Thierry du 7 décembre 2026, après lecture des
règles : produit constaté d'avance jusqu'à l'utilisation, recette rattachée à
la prestation — spec §17.1).

- **Où** : `revenus_du_mois` et `revenus_annee` (migration
  `2026-12-07-revenus-carte-cadeau`) lisent `booking_attempts.gift_card_cents`
  par `provider_booking_id` = `bookings_snapshot.booking_id`, même compte. Le
  cœur n'est pas touché ; `total_cents` ne bouge pas.
- **La part est bornée** : `least(greatest(carte, 0), greatest(net, 0))`.
  ⚠ `least`/`greatest` **ignorent les NULL** en Postgres : écrite
  `least(carte, net)`, la part d'un séjour sans montant passait « reçue » (test).
- **L'oracle** `lib/revenus/mois.js` fait le même partage avec
  `carte_cadeau_cents` posé par l'appelant ; `scripts/verifier-parite-revenus.js`
  le lit dans `booking_attempts` et compare au SQL.
- Une carte **jamais utilisée** devient un revenu à son expiration : le bloc ne
  le montre pas (dette, spec §17.4).

### 3.17 La carte sur la fiche de réservation (B2, dette 179)

Sous « Total payé par le voyageur », la fiche d'une vente du moteur payée par
carte dit « Payé par carte cadeau 50,00 € (code …AB12) » et « Payé par carte
bancaire 59,00 € », **au centime** (c'est de l'argent, pas un prix arrondi), et
après une annulation une ligne « Carte cadeau » : `recréditée de X le J`,
`recrédit en cours`, `non recréditée (annulation hors délai)`,
`non recréditée — à vérifier`, ou `détail indisponible` (décision de Thierry du
9 décembre 2026).

- **Où** : `lib/bons-cadeaux/fiche.js`, appelé par `GET /api/calendar?booking=`
  — la carte arrive dans la réponse existante (`carteCadeau`), aucun appel de
  plus. Rendu : `presentationCarteCadeau` (`shared/calendrier-resa.js`), même
  fiche à l'ordinateur et au téléphone.
- **Lecture seule, aucune règle recopiée.** Le recrédit a un écrivain, le
  consommateur 5 (§3.15). La fiche relit son mouvement `recredit` (par
  `booking_attempt_id`) ; s'il n'y en a pas, elle rejoue SA décision avec SA
  règle (`annulationDansLeDelai`, politique figée, jour de l'événement
  `cancelled` à Paris) : non traité = en cours ; traité hors délai = hors
  délai ; traité dans le délai sans recrédit (échec, carte annulée) ou aucune
  trace de l'annulation = à vérifier.
- **Un recrédit se dit même si la réservation a été rétablie** : l'argent est
  revenu sur la carte.
- **La fin du code au titulaire seul**, comme l'e-mail du voyageur : la carte
  n'est même pas lue pour un membre. `code_fin` est `NOT NULL` : son absence au
  titulaire est une panne, et elle se dit « (code indisponible) ».
- **Une panne n'est jamais une absence** : tentative illisible = « détail
  indisponible » sur une vente du moteur (`raw.meta.source`, ou toute directe
  si `raw` manque), rien sur une Airbnb, une Booking ou une saisie à la main
  (jamais payées par carte) ; journal illisible = état indisponible, montants
  gardés.
- **Plusieurs annulations** (annulée, rétablie, annulée) : une seule dans le
  délai suffit à dire « à vérifier ». Écart prudent et voulu : le dispatcher
  ignore une annulation rétablie avant son passage, ce que la fiche ne peut pas
  savoir ; mieux vaut faire regarder l'hôte que lui faire abandonner une carte
  due.
- **La parité est tenue par un test** (`tests/dispatch-carte-cadeau.test.js`) :
  le consommateur 5 et `etatDuRecredit` sur les mêmes données, cinq politiques,
  été et hiver, aux heures où le jour bascule.
- ⚠ **Le calendrier n'ouvre pas une réservation annulée** (`mapResa` la
  masque) : la ligne d'état n'y est visible que sur une réservation rétablie
  après un recrédit. Décision de Thierry du 9 décembre 2026 : garder pour plus
  tard, visible quand la fiche d'une annulée pourra s'ouvrir (dette 194).
- **Coût** : la tentative se lit en parallèle de la réservation, filtrée
  `gift_card_cents > 0` (index partiel `booking_attempts_carte_resa_idx`) :
  +1 requête sur toute fiche ; +2 pour une vente par carte au titulaire (fin
  du code, recrédit), +1 si annulée (journal). Mesures : spec §17.6.

### 3.18 Les conditions de vente (10 décembre 2026)

Texte de base validé par Thierry (« on met des conditions basiques et on
améliorera »), neuf articles, en français, anglais et espagnol :
`lib/bons-cadeaux/conditions-vente.js` (spec §18).

- **Montants et durée tirés de l'offre**, jamais recopiés ; **vendeur** dans
  `gift_card_offers.content.vendeur`. Sans vendeur complet : pas de
  conditions, rien d'exigé (l'offre vend comme avant).
- **Le serveur exige l'acceptation** du texte COURANT de la langue de
  l'acheteur : 400 `conditions_non_acceptees`, 409 `conditions_changees` ;
  aucune Session sans elle. La case de la page n'est qu'un confort.
- **La preuve** : `conditions_version`, `conditions_empreinte` et
  `conditions_offre` (min/max/mois/devise) dans les metadata de la Session
  Stripe, avec `lang`. Le texte n'est pas archivé : il se régénère, sauf si le
  vendeur a changé (dette 195).
- **Article 6 = la règle du recrédit en base** (D12, prolongation à 3 mois) ;
  un test relit la migration B1.
- **À confirmer par l'avocat** : la rétractation et le médiateur de la
  consommation.

### 3.19 La provenance d'une vente (14 décembre 2026)

« Provenance seule » (décision de Thierry) : `gift_cards.source`, posée par la
page d'achat, montrée dans l'e-mail « Carte cadeau vendue » (spec §19).

- **Ordre** : lien marqué (`utm_source`, en minuscules), sinon site référent
  sans `www.`.
- **Rien n'est stocké chez l'acheteur** (review du 15 décembre, constat 1 : un
  stockage local est un traceur pour la CNIL, comme un cookie). Un paiement
  annulé revient avec la provenance DANS L'ADRESSE (`cancel_url`, encodée).
- **Jamais une provenance** : HôteSmart (`hotesmart.com`, `.fr`,
  `hotesmart*.vercel.app`), la page elle-même, Stripe ; et au retour de Stripe
  (`?paiement=…`), le référent n'est pas lu (domaine de paiement personnalisé).
- **Les sites vitrines marquent leur lien du nom de leur domaine**
  (`coeurdevie65.com`, `ofurofutari.fr`) : le référent peut manquer, le
  marquage non, et les deux donnent le même nom.
- La valeur vient d'une adresse que n'importe qui tape : bornée à 100
  caractères, et **échappée** dans l'e-mail.

## 4. Les pages

- **Autonomes**, comme `pages/book.html` : aucun CSS ni JS externe, règle
  `[hidden]` en ligne, polices servies depuis `/public/polices` (cache long ;
  un fichier remplacé change de nom ou de `?v=`).
- **Marque blanche** : aucune mention HôteSmart ; le titre de l'onglet est
  celui de l'offre.
- **Trilingues** (FR, ES, EN) ; les textes de l'offre viennent de
  `gift_card_offers.content[langue]`, avec repli sur le français champ par
  champ.
- Le bon imprimable : A4 paysage, `@page` sans marge, bouton « Imprimer /
  Enregistrer en PDF », QR en SVG dessinés par le serveur (`qrcode`, MIT) :
  un par logement depuis `site_url` (D22), et le petit QR « Infos et
  conditions » vers « Utiliser mon bon ». Pas de `site_url` https, pas de QR.
  Le petit QR est le dernier élément de la carte, centré (D24) ; `ajuster`
  réduit le texte « Pour / De la part de / Message » de 18 à 12 px au plus,
  puis fond ses retours à la ligne, puis resserre les espacements, pour que
  le QR tienne dans la page — mesuré jusqu'aux bornes de saisie de
  l'acheteur. Les textes de l'hôte (titre, sous-titre) ne sont pas réduits :
  le lot C devra les borner (spec §15 quater).

## 5. Le contenu d'une offre (`gift_card_offers.content`)

```json
{ "fr": { "marque": "Cœur de vie", "titre": "Rien que nous deux",
          "sous_titre": "Une nuit à deux, dans la bulle de votre choix.",
          "signature": "À très vite,\nThierry, Tiphaine et les enfants",
          "conditions": "(facultatif : remplace le texte par défaut)",
          "biens": { "<uuid du bien>": { "etiquette": "La bulle en ville",
            "nom": "Ofuro Futari · Toulouse", "description": "…", "site": "ofurofutari.fr" } } },
  "es": { … }, "en": { … } }
```

**Le site d'un logement (lot A1-bis, spec §15, 30 novembre 2026).** `site`
est un texte (« ofurofutari.fr », « coeurdevie65.com/la-bulle »), montré sous
chaque logement sur la page d'achat et sur le bon. Il devient un **lien**
seulement si `urlDuSite` (`contenu.js`) en tire une adresse `https` sûre —
domaine à point, en ASCII seulement, nom de domaine saisi **identique** à
celui de la destination (aucun `%` qui se décode), sans identifiant ni port,
sans espace ni guillemet — rendue
par le serveur en `site_url`. Les pages ne bâtissent jamais un `href` depuis
`site`, et refusent un `site_url` qui ne commence pas par `https://`. Tout
autre schéma (`javascript:`, `data:`, `http:`, `//…`) reste du texte. Le
lien s'ouvre dans un nouvel onglet : l'achat en cours reste ouvert. L'e-mail à
l'acheteur ne montre pas le site (il mène au bon, qui le porte).

Sans texte, une carte de bien prend le nom du bien. Les conditions par défaut
(`contenu.js`) disent la réservation uniquement en ligne, la rétractation de
14 jours et l'absence de remboursement ensuite — **sans** plafond de
voyageurs (D2).

## 6. Dettes

1. **Aucune limitation de débit** sur la lecture de l'offre et l'achat
   (`/api/bon-public`, même dette que le moteur) ; Stripe Checkout et Radar
   protègent l'achat, la lecture du bon exige un jeton de 256 bits. La
   **vérification d'un code**, elle, est limitée depuis B1 (§3.13).
2. **Un seul jeton imprimable vivant** (§3.3).
3. **Pas d'écran de réglage de l'offre** : au lot A, l'offre se crée par SQL
   (`docs/recette/recette-bons-cadeaux-a1.md`) ; l'écran vient au lot C.
4. **La bascule d'un bien vers une fiche neuve** (`transferer_bien`, migration
   du 10 septembre 2026) ne contrôle pas la collision sur
   `gift_card_offer_properties` (clé `(offer_id, property_id)`) — review 3,
   constat 8. Si la fiche neuve est déjà rattachée à la même offre, le
   transfert entier échoue sur un 23505 brut, **sans rien corrompre** (tout est
   annulé). D'ici une correction : **retirer la fiche neuve de l'offre avant le
   transfert**. **Dette 158** du registre (`docs/kb/dettes-v1.md`).
5. **Le texte d'un bien se remplace en entier d'une langue à l'autre**
   (`texteOffre`, `contenu.js`) : une fiche espagnole sans `site` fait
   disparaître le site et son lien en espagnol, au lieu de reprendre celui du
   français. Sans effet aujourd'hui (l'offre « Rien que nous deux » porte
   `site` dans les trois langues). À traiter avec l'écran des offres (lot C) —
   review du lot A1-bis, constat 5.

> **Provenance des ventes (27 décembre 2026)** : voir `docs/kb/provenance-ventes.md`. Le webhook écrit `gift_cards.provenance` (metadata `prov_*`, re-nettoyées) après la création, une fois ; l'e-mail « Carte cadeau vendue » affiche le libellé lisible (`libelleProvenance`, contenu.js), sinon `source`.

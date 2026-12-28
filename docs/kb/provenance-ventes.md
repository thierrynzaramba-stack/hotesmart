# KB — Provenance des ventes directes

Spec : `docs/specs/spec-provenance-ventes.md` (décision de Thierry du
27 décembre 2026, option B).

## Les paramètres acceptés (pour les sites vitrines et les pubs)

Sur `/book/<jeton>` et `/offrir/<jeton>` : `utm_source`, `utm_medium`,
`utm_campaign`, `utm_content`, `utm_term`, `ref` (domaine, ex.
`ofurofutari.fr`), `ref_page` (chemin, ex. `/nuit-en-amoureux-toulouse`). Plus,
sans paramètre, le nom d'hôte du référent. Caractères : lettres, chiffres,
`. _ ~ + - : /` et espace ; 100 au plus ; `ref_page` commence par `/`.

## Où c'est stocké

- `booking_attempts.provenance` (jsonb) — écrit par `api/book-pay.js`
  (`nettoyer`), jamais la valeur brute. Une reprise de tentative sans
  provenance ne gomme pas celle du premier essai.
- `gift_cards.provenance` (jsonb) — écrit par `lib/bons-cadeaux/webhook.js`
  depuis les metadata `prov_*` de la Session, après la création, une fois
  (`provenance is null`), avant les e-mails. `gift_cards.source` reste.
- Règle unique : `lib/provenance.js` (`nettoyer`, `libelle`, `canal`,
  `lirePourReservation`, `lireBilan`).

## Comment c'est lu

- Fiche réservation : `GET /api/calendar?booking=` → `provenance` =
  `{ etat:'connue', libelle }`, `{ etat:'indisponible' }` (panne), ou `null`
  (pas une vente du moteur : aucune ligne).
- E-mail « Nouvelle réservation » : `lib/notif-hote-resa.js`, ligne seulement
  si une tentative existe ; une panne n'empêche pas l'envoi.
- E-mail « Carte cadeau vendue » : `libelleProvenance` (lib/bons-cadeaux/contenu.js).
- Bilan : `GET /api/booking-links?vue=sources&debut=&fin=` (titulaire seul,
  400 jours au plus) → fonction SQL `ventes_par_source` (service_role seul).
  Réservations : statut `booked` et `cancelled_at` nul, montant = part carte bancaire
  (`amount_cents - gift_card_cents`). Cartes : `livemode` vrai, non annulées.

## Pièges

- Les pages de vente n'ont aucun script externe : le lecteur est RECOPIÉ en
  fin de page, entre `/* provenance-page:debut */` et `/* provenance-page:fin */`.
  Modifier `shared/provenance-page.js` = recopier dans les deux pages
  (`tests/provenance-ventes.test.js` refuse une divergence).
- Le bloc est placé APRÈS le script principal : plusieurs tests extraient le
  PREMIER `<script>` de la page.
- Le moteur est en marque blanche : le bloc ne nomme pas le produit ; les
  domaines HôteSmart sont écartés par le serveur (`NEUTRES`).
- La migration doit être appliquée AVANT le déploiement : le webhook relit
  `gift_cards.provenance`.
- Carte d'avant le lot : `source` est relue par la même liste blanche ; une
  valeur hors règle (majuscules remises en minuscules, espace, caractère
  refusé) retombe sur « Direct / inconnu ».

## Libellés : la convention UTM des campagnes (marketing, 28 décembre 2026)

| utm_source / utm_medium | Libellé |
|---|---|
| google / cpc | Google Ads (<campagne>) |
| meta / paid_social | Meta Ads (<campagne>) |
| instagram / social | Instagram |
| facebook / social | Facebook |
| email / email | E-mail |
| qr / print | QR code (logement) |

Toute autre valeur s'affiche telle quelle. Seules les pubs portent la campagne
dans le libellé ; le bilan garde la campagne de chaque ligne à part.

# Recette — bons cadeaux, lot A1

Spec : `docs/specs/spec-bons-cadeaux.md`. KB : `docs/kb/bons-cadeaux.md`.
Ordre : **staging d'abord** (Stripe en mode test), puis production après le go.
Le SQL se colle dans l'éditeur SQL de Supabase ; lignes courtes, exprès.

## 0. Prérequis staging — ⚠ DANS CET ORDRE

1. **La migration AVANT le code** (exigence du chef de file, 30 novembre
   2026) : `api/book-webhook.js` est le webhook de paiement déjà en service, il
   ne doit jamais tourner sur une base qui n'a pas les tables du bon. Coller
   `migrations/2026-11-30-bons-cadeaux.sql`, puis son contrôle
   `migrations/2026-11-30-controle-bons-cadeaux.sql` (lecture seule) :
   **9 lignes `ok = true`**, relayées au chef de file.
2. Le chef de file merge la branche dans `staging`.
3. Une clé Stripe **de test** restreinte connectée depuis l'écran Paiements de
   staging (les comptes Stripe y sont effacés à chaque import) : le webhook de
   staging se crée tout seul.

## 1. Lire les biens et leurs liens de réservation

```sql
select p.id, p.name, p.user_id,
  l.id as lien, l.label, l.active
from properties p
left join booking_links l
  on l.property_id = p.id
where p.name ilike '%bulle%'
   or p.name ilike '%ofuro%'
order by p.name;
```

Noter : `user_id` (le compte), l'`id` de La bulle et d'Ofuro Futari, et pour
chacun l'`id` d'un lien **actif** (`lien`).

## 2. Créer l'offre « Rien que nous deux »

Remplacer `<COMPTE>` par le `user_id` lu à l'étape 1. La vente est **fermée**
à la création (`sale_active = false`) : elle s'ouvre à l'étape 5.

```sql
insert into gift_card_offers (
  user_id, token, name, code_prefix,
  min_cents, max_cents,
  suggested_cents, validity_months,
  max_start_days, redeem_opens_on)
values (
  '<COMPTE>',
  substr(replace(
    gen_random_uuid()::text
    || gen_random_uuid()::text,
    '-', ''), 1, 43),
  'Rien que nous deux', 'RQND',
  5000, 50000,
  '{5000,10000,15000,20000}',
  12, 365, '2026-12-18')
returning id, token;
```

Noter l'`id` (`<OFFRE>`) et le `token` (`<JETON>`).

## 3. Rattacher les deux biens

```sql
insert into
  gift_card_offer_properties
  (offer_id, property_id,
   booking_link_id, user_id)
values
  ('<OFFRE>', '<OFURO>',
   '<LIEN_OFURO>', '<COMPTE>'),
  ('<OFFRE>', '<BULLE>',
   '<LIEN_BULLE>', '<COMPTE>');
```

Une erreur `bon_offre_compte_incoherent` ou `bon_offre_lien_autre_bien` veut
dire qu'un UUID est faux : rien n'est écrit.

## 4. Les textes

Le SQL des textes (FR, ES, EN) est donné par la session, une fois les textes
validés par Thierry.

## 5. Ouvrir la vente

```sql
update gift_card_offers
   set sale_active = true,
       updated_at = now()
 where id = '<OFFRE>';
```

La page d'achat est alors `https://<domaine>/offrir/<JETON>`.

## 6. Les pièces de la recette (staging)

1. Ouvrir `/offrir/<JETON>` : titre, biens, montants 50 / 100 / 150 / 200 €,
   date de début = aujourd'hui, fin affichée un an plus tard, et le bandeau
   **« Mode test »** (clé de test sur staging).
2. Choisir 120 € en montant libre, remplir, payer avec la carte de test
   `4242 4242 4242 4242` (date future, CVC quelconque).
3. Retour : « Merci ! … le bon arrive par e-mail ».
4. Contrôle en base :
   ```sql
   select code_fin, initial_cents,
     balance_cents, starts_on,
     expires_on, status, livemode,
     buyer_email_status
   from gift_cards
   order by created_at desc
   limit 1;
   ```
   Attendu : `12000`, `12000`, fin = début + 1 an, `active`, `livemode`
   = `false` (paiement de test). Staging n'a pas
   de clé Brevo : `buyer_email_status` vaut `echec` ou `repli`, et c'est
   normal **sur staging** (l'e-mail se vérifie en production).
5. Rembourser 20 € dans Stripe (test) : `balance_cents` passe à `10000`.
   Rembourser le reste : `status` = `cancelled`.
6. Ouvrir `/utiliser/<JETON>#RQND-…` : le code s'affiche, les deux bulles,
   « La réservation avec votre bon ouvre le 18 décembre 2026 », **aucun
   bouton de réservation**.
7. Passer `sale_active` à `false` : `/offrir/<JETON>` répond « n'est plus
   proposé », `/utiliser/<JETON>` reste servie. Remettre `true`.

## 7. Production (après le go)

1. Coller la migration et son contrôle en production — **avant** le merge
   dans `main`, comme sur staging ; 9 lignes `ok = true` relayées au chef de
   file, qui merge ensuite.
2. Étapes 1 à 5 sur les biens de production.
3. Acheter un bon de 50 € avec une vraie carte : e-mail reçu de l'adresse de
   l'hôte, lien « Voir et imprimer le bon » → bon A4 avec QR ; scanner le QR.
4. Rembourser ce bon dans Stripe (ou le garder) : le bon passe « annulé ».

## 8. Résultat — staging, 30 novembre 2026 (Thierry présent)

Déroulée dans le Chrome de Thierry, sur `hotesmart-staging` (base
`ortyofzzdsthlhqmzsnq`), déploiement de `staging` = `01337f6f` puis son
redéploiement (variable corrigée, voir plus bas). **Tout est conforme.**

| pièce | attendu | mesuré |
|---|---|---|
| offre de test | deux biens de recette jouant Ofuro Futari et La bulle (staging n'a pas les vrais) ; textes FR/ES/EN de brouillon | `819429c3…`, 2 biens |
| `/offrir` sans compte Stripe | vente fermée | « Le paiement en ligne n'est pas disponible », bouton grisé, achat 409 `paiement_non_configure` |
| `/offrir` avec clé SANS droit Webhook | vente fermée (review 3, constat 1) | « Mode test » affiché, bouton grisé, achat 409 |
| `/offrir` avec webhook | vente ouverte, « Mode test » | `paiement = { actif: true, mode: 'test' }` |
| achat 120 € (carte de test) | retour « Merci », un bon | « Merci ! … », 1 bon : 12000 / 12000 EUR, 30/11/2026 → 30/11/2027, `active`, `livemode = false`, journal `achat 12000`, champs saisis gardés, `source = recette` |
| e-mails | `echec` sur staging (pas de Brevo) | acheteur `echec` (« brevo_non_configure ; repli : ALERT_BREVO_API_KEY absente »), hôte `echec` ; alarmes `bon_email_non_envoye` ×1 et `bon_vente_non_annoncee` ×1 |
| bon imprimable | bandeau test, QR vers « Utiliser mon bon » | conforme ; un message tapé en HTML reste du texte |
| remboursement 20 € | solde 100 € | 10000, `refunded_cents` 2000, `active`, journal `remboursement -2000` |
| remboursement du reste | bon annulé | 0, 12000, `cancelled`, journal `annulation -10000` ; `/bon` affiche « Ce bon a été annulé. » |
| `sale_active = false` | `/offrir` fermé, `/utiliser` servi | 404 et 200 ; vente rouverte ensuite |
| « Utiliser mon bon » | code, deux bulles, aucun lien | conforme (« ouvre le 18 décembre 2026 ») |

**Trouvé en chemin, hors du lot :**
- `BOOKING_SECRET_ENCRYPTION_KEY` de staging faisait **24 octets au lieu de
  32** : aucune clé Stripe ne pouvait se connecter sur staging (journal Vercel
  `[stripe-hote] connexion`). Remplacée par Thierry (valeur générée et posée
  par lui), puis redéploiement du même commit. Rien n'avait pu être chiffré
  avec l'ancienne valeur : rien n'est perdu.
- Journal Vercel : `[email-guestflow] colonnes d'expediteur absentes, repli
  sur le defaut — migration 2026-09-17 a appliquer` — une migration de
  septembre absente de staging. Sans effet sur la recette (pas de Brevo).

**Reste pour la production** : les textes de l'offre validés par Thierry, sur
ses vrais biens et leurs liens actifs ; puis migration et contrôle (9/9)
AVANT le merge dans `main`, et l'achat réel de 50 € du §7.

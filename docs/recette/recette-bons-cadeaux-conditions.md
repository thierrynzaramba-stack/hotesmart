# Recette — conditions de vente des cartes cadeaux

Spec : `docs/specs/spec-bons-cadeaux.md` §18. KB : `docs/kb/bons-cadeaux.md` §3.18.
Texte validé par Thierry le 10 décembre 2026.

Le code ne change rien tant que l'offre n'a pas de vendeur. Les conditions
apparaissent quand le SQL ci-dessous pose le vendeur dans l'offre.

## 1. Poser le vendeur dans l'offre

À coller dans l'éditeur SQL Supabase (staging pour la recette, production
après le go). Lignes courtes : collage manuel.

```sql
update gift_card_offers
set content = content
 || jsonb_build_object(
 'vendeur', jsonb_build_object(
  'nom', 'Thierry Nzaramba',
  'forme',
  'entrepreneur_individuel',
  'siren', '530957786',
  'enseigne',
  'Cœur de vie logements',
  'adresse',
  '23 rue de l’Horloge, '
  || '65200 Bagnères-de-Bigorre',
  'email',
  'coeurdevie65@gmail.com')),
updated_at = now()
where name = 'Rien que nous deux'
returning name,
 content->'vendeur'->>'nom' as nom;
```

Attendu : une ligne, « Rien que nous deux », « Thierry Nzaramba ».

**Retour arrière** (les conditions disparaissent, la vente continue comme
avant) :

```sql
update gift_card_offers
set content = content - 'vendeur',
updated_at = now()
where name = 'Rien que nous deux'
returning name;
```

## 2. Les pièces de la recette (staging)

1. Ouvrir `/offrir/<JETON>` : sous le formulaire, la case « J'ai lu et
   j'accepte les conditions de vente », **non cochée**, et le lien « Lire les
   conditions de vente ».
2. Cliquer le lien : la fenêtre montre « Conditions de vente des cartes
   cadeaux », « Version du 10 décembre 2026 », les neuf articles, avec
   « de 50 € à 500 € » et « 12 mois ». Échap la ferme.
3. Changer de langue (ES, EN) : la case, le lien et la fenêtre suivent.
4. Remplir le formulaire **sans** cocher, payer : message « Cochez la case
   pour accepter les conditions de vente. », aucune page de paiement.
5. Cocher, payer : la page de paiement Stripe (test) s'ouvre.
6. Dans Stripe (test), la Session porte `conditions_version = 2026-12-10` et
   `conditions_empreinte`.
7. Mesure APRÈS (spec §18.1) : appels, octets de `GET /api/bon-public`,
   octets de la page.

# Spec — Super admin V1 (14 décembre 2026)

Fil « espace fondateur ». Maquette validée par Thierry : canvas « Espace
fondateur — maquette », artboards « Version simple — liste des comptes » et
« « Voir » — compte en lecture seule ».

## 1. Décisions de Thierry (14 décembre 2026)

| # | Décision |
|---|---|
| D1 | Une page **à part**, hors de l'appli hôte, réservée à l'admin (le fondateur). |
| D2 | **Lecture seule** : rien ne se modifie depuis la page. |
| D3 | « Ne la rend pas simple à trouver » : adresse non devinable, aucun lien, aucun menu. |
| D4 | V1 = **la liste** : ID, e-mail, fondateur, contact, date de création, dernière connexion, nombre de biens, canaux actifs, CA, et un lien pour **voir le compte en lecture seule**. |
| D5 | Le coût du cron par compte est hors du lot (choix A). Les coûts IA / SMS de la maquette longue ne sont pas dans la V1 (« V plus simple »). |
| D6 | « Code ça en autonomie » : les choix ci-dessous (§2) sont pris par le fil et **listés pour relecture**. |

## 2. Choix pris en autonomie (à confirmer en recette)

| # | Choix | Pourquoi |
|---|---|---|
| A1 | Adresse : `/pages/admin-rur5dlryc0`, endpoint `/api/admin-rur5dlryc0`. | D3 : un suffixe aléatoire de 10 caractères. |
| A2 | Tout refus de l'endpoint (pas de jeton, jeton invalide, autre compte, compte basculé, `FOUNDER_EMAIL` absent) répond **404 `Introuvable`**, jamais 401 ni 403. | D3 : un 401/403 révélerait que l'adresse existe. |
| A3 | La page porte `<meta name="robots" content="noindex, nofollow">`. | D3. |
| A4 | « Fondateur » = prénom + nom du **profil titulaire** du compte (`profiles.is_owner`). | La maquette ; Thierry n'a pas contredit. |
| A5 | « Contact » = téléphone du profil titulaire, sinon celui de l'utilisateur Auth. | Idem. |
| A6 | « Canaux actifs » = OTA distinctes de `canaux_du_bien` (`actif = true`, `disparu_le` nul) sur les biens **non archivés**. La vente directe n'y figure pas (le cœur ne la répertorie pas comme canal). | Le cœur d'abord : aucune lecture provider. |
| A7 | « CA » = **année civile en cours**, tous canaux, total reçu + à venir par date de versement — **le même chiffre** que la vue Année du bloc Revenus de l'hôte (`revenus_annee`). Archivés compris (décision 1 du 31 octobre). | Un seul calcul de CA dans le produit. |
| A8 | « Biens » = biens non archivés ; les archivés sont dits à côté. | Archivage : décisions du 31 octobre. |
| A9 | « Comptes » = un profil titulaire = un compte. Un membre invité a aussi le sien (trigger `handle_new_user`) : il apparaît, avec 0 bien. | C'est la réalité du schéma. |
| A10 | Tri : comptes les plus récents en tête. | Repérer les inscriptions. |
| A11 | Page en **français seul**, comme le diagnostic et le labo IA (outils internes). | Précédent du dépôt. |

## 3. « Voir le compte » — lecture admin

- La page demande au serveur (`POST action=voir`) si le compte existe ; s'il
  répond oui, elle pose `hs.lecture_admin` en **sessionStorage** (l'onglet
  seul, mort avec lui) et ouvre `/aujourdhui`.
- `shared/compte-courant.js` voit cette entrée : le compte courant devient
  celui de l'hôte, les droits sont **lecture sur tous les domaines**, et un
  bandeau « Lecture seule — compte de … · Quitter » est posé en tête de page.
- Le serveur traite le fondateur comme **un membre en lecture sur tout**,
  sur le compte désigné par `X-Compte` et sur lui seul
  (`lib/require-permission.js`, `profilLectureAdmin`). Trois conditions,
  toutes nécessaires : l'en-tête `X-Compte` vise CE compte ; l'appelant n'a
  pas de profil réel dessus ; son e-mail Auth est `FOUNDER_EMAIL`.
- **Une écriture est refusée par le serveur** : `peutEcrire` rend faux sur un
  niveau `read`, et le domaine `titulaire` refuse tout appelant qui n'est pas
  le titulaire. C'est le modèle déjà audité des membres en lecture (preset
  « propriétaire », chantier profils et droits).
- Quitter : le bandeau efface l'entrée et ramène à la page admin. La page
  admin l'efface aussi à son ouverture.

### Limites connues de la V1

- Les écrans qui lisent Supabase **directement** depuis le navigateur (RLS)
  ne voient rien du compte de l'hôte : la RLS ne connaît pas la lecture
  admin. Ils s'affichent vides, ils ne montrent rien d'autre.
- Les pages non délégables (Réglages, Charges, Connaissance…) affichent leur
  refus « concerne votre propre compte », comme pour un membre.
- Un endpoint non délégable sans ressource désignée travaille sur le compte
  du fondateur, comme pour un membre : c'est le contresens déjà fermé par
  `exigerCompteProprePage` sur les pages qui le portent.

## 4. Catégorie des données (règle « donnée non urgente »)

| Donnée | Catégorie | Source |
|---|---|---|
| Comptes, e-mail, nom, téléphone, dates | temps réel (état de compte) | `profiles`, Auth |
| Dernière connexion | temps réel | Auth `last_sign_in_at` |
| Biens, canaux | temps réel | `properties`, `canaux_du_bien` (cœur) |
| CA de l'année | **non urgent** | `revenus_annee` : agrégat sur les colonnes **dérivées à l'écriture** de `bookings_snapshot` — même statut que la vue Année (migration `2026-10-27-revenus-annee.sql` : « pas de table de résumé, et c'est mesuré »). |

## 5. Case « Performance » (obligatoire)

1. **Un écran = un endpoint** : `/api/admin-rur5dlryc0` (GET). Garde unique :
   session + `FOUNDER_EMAIL`. Lectures en parallèle côté serveur.
2. **Non urgent pré-calculé** : le CA lit les colonnes dérivées (§4). L'écran
   affiche l'heure de lecture. ⚠ À remesurer au-delà de ~30 comptes : un
   appel `revenus_annee` par compte (par paquets de 8) deviendra une fonction
   SQL unique.
3. **Affichage instantané** : sans objet — un seul lecteur, données de tous
   les comptes, aucun cache navigateur (rien ne doit survivre sur un poste).
4. **`private, no-store`** posé AVANT le premier refus, 405 compris.
5. **Statiques versionnés** : sans objet, la page n'a pas de fichier propre
   en dehors d'elle-même.
6. **Pas de troncature silencieuse** : `profiles`, `properties`,
   `canaux_du_bien` lus par curseur ; Auth par pages de 1 000 jusqu'à une
   page courte, bornées et dites.
7. **Budget** : 1 appel à l'ouverture. `Server-Timing` porte le nombre de
   requêtes.
8. **Mesure avant/après** : page neuve, avant = 0. Après (staging, à
   mesurer en recette) : 1 appel HTTP ; requêtes = 3 + pages Auth + 1 par
   compte ayant au moins un bien.

## 6. Inventaire

Page neuve : rien n'est retiré. La maquette longue (tuiles, coûts IA/SMS,
détail des logements) n'est pas livrée en V1 (D5).

## 7. Sécurité — ce que les tests gardent

- Endpoint : 404 pour tout appelant qui n'est pas le fondateur, **avant toute
  lecture** ; 404 sur compte basculé ; aucune écriture.
- Lecture admin : le fondateur sans `X-Compte` n'obtient rien de plus
  qu'avant ; avec `X-Compte` = compte A, lecture sur A seul (un bien de B
  reste refusé) ; toute écriture refusée en 403 ; un non-fondateur avec le
  même en-tête reste refusé ; panne Auth = 503, jamais un accès.

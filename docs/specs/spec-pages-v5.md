# Passage des dernières pages en V5 — spec

Fil logements, ouverte le 13 décembre 2026. Branche `pages-v5-petites`
(worktree `/home/claude/hotesmart-pages-v5`), partie de main `44d6a75a`.

## 1. Décisions de Thierry (13 décembre 2026)

- **Priorité** au passage des pages en V5 et au menu V5 (« priorité au passage
  des pages a la v5 et nouveau menu »).
- **Les petites pages d'abord** (Réservation directe, Prestataires, Analyse
  GuestFlow), YieldFlow ensuite.
- **Le menu est le menu V5 actuel** (`shared/nav.js` : cinq onglets et le menu
  ≡), posé sur ces pages. Pas de refonte du menu lui-même.
- **La prédiction des prix n'est pas de ce chantier** : « ne fait pas la partie
  prédiction des prix, elle est traitée dans calendrier ». `apps/yield/prix.html`
  est donc hors périmètre.
- **Prestataires : portée telle quelle** (mêmes fonctions, habillage et menu V5).
  Hypothèse prise faute de réponse (question posée le 13 décembre, proposition
  recommandée) ; à confirmer par Thierry avant le lot qui la touche.
- **Analyse historique (GuestFlow) : EN ATTENTE.** Trois voies posées (la ranger
  dans la Base de connaissance en lisant le cœur ; la porter telle quelle,
  limitée à Beds24 ; la retirer). Pas de réponse : le lot qui la touche ne
  démarre pas sans elle.

## 2. Inventaire des pages à l'ancien menu (main `44d6a75a`)

Onze pages chargent encore `components/sidebar.js` (les anciennes pages
« Biens » sont des renvois déclaratifs de `vercel.json`) :

| groupe | pages | lot |
|---|---|---|
| Réservation directe | `apps/reservation-directe/index.html` | **1** |
| Ménages | `apps/menages/prestataires.html` (2 616 lignes) | 2 |
| GuestFlow | `apps/agent-ai/analyze.html` | 3 (en attente de Thierry) |
| YieldFlow | `apps/yield/index.html`, `marche.html`, `marche-temperature.html`, `marche-global.html`, `comparables.html` ; `evenements.html` (déjà V5, charge encore l'ancien menu) | plus tard |
| hors chantier | `apps/yield/prix.html` (décision de Thierry, §1) | — |

## 3. Lot 1 — Réservation directe

### 3.1 Ce qui change

La page garde son adresse (`/apps/reservation-directe`, celle du menu ≡) et
son unique source (`GET /api/booking-links`). Elle passe à la coquille V5 :
barre du haut et barre du bas de `shared/nav.js`, `shared/theme.css` et
`shared/ui.css`, textes en `shared/i18n/` (fr, en, es), aucun hexa, aucun
emoji. Le rendu et les gestes vivent dans `shared/reservation-directe-vue.js`,
testé dans un DOM ; la page ne fait que l'amorcer.

### 3.2 Inventaire (la forme ne supprime jamais le fond)

| fonction ou information | sort |
|---|---|
| Titre « Réservation directe », sous-titre « Vos liens de réservation, bien par bien » | conservés (sans l'emoji 🔗) |
| Page non délégable (`exigerCompteProprePage`, la vente reste sur le compte propre) | conservée |
| Par logement : nom, prix de base et devise par nuit (ou « aucun prix de base »), capacité | conservés |
| Pastille d'état : « ne peut pas vendre » / « N liens actifs » / « aucun lien actif » | conservée |
| Encadré du motif de blocage, CINQ motifs (`sans_lien_provider`, `multi_unites_non_supporte`, `sans_ecriture_crs`, `bien_inconnu`, `bien_archive`) avec leur phrase | conservés — le garde-fou « tout motif a sa phrase » est retargé sur les clés i18n |
| Conditions d'annulation : sélecteur (4 politiques) et aide (affichée avant le paiement, figée sur chaque réservation) | conservés |
| Liens : état actif / suspendu (logement archivé) / révoqué ; site (modifiable) ; coefficient en % (modifiable, 1 à 1000) ; adresse à coller | conservés |
| Gestes d'un lien : Copier, Aperçu, Révoquer (avec confirmation) ; sur un logement archivé, ni Copier ni Aperçu, Révoquer reste | conservés — garde-fou retargé sur le module |
| Créer un lien (site, coefficient, défaut 100 %), absent si le logement ne peut pas vendre, avec la phrase qui dit pourquoi (deux phrases : archivé / autre motif) | conservés |
| Aide du coefficient (110 % plus cher, 90 % moins cher, ne touche jamais vos tarifs) | conservée |
| Messages : « Adresse copiée », copie impossible, « Lien révoqué », « Lien créé », « Conditions enregistrées », « Modifié » ; avertissement après création sur un logement qui ne vend pas | conservés |
| Les cinq refus du serveur traduits (`coefficient_invalide`, `titulaire_uniquement`, `politique_invalide`, `lien_inconnu`, `bien_requis`) ; repli « Enregistrement impossible » | conservés |
| Après un échec : la liste est relue (l'écran ne reste jamais sur une valeur refusée) | conservé |
| Une modification de champ ne repeint pas la page (le focus et la saisie d'un autre logement restent) | conservé |
| Compte sans logement : phrase dédiée ; panne de lecture : phrase dédiée | conservés |
| Ancien menu latéral | **remplacé** par le menu V5 (aucun onglet du haut actif : la page vit dans le menu ≡) |

Aucune fonction retirée.

**Trois retouches de texte, nommées pour qu'aucune ne passe pour un oubli :**
« bien par bien » devient « logement par logement » (le vocabulaire V5) ; la
phrase du motif `bien_archive` envoie réactiver « depuis Logements » et non plus
« depuis Mes biens », l'écran qui porte ce geste aujourd'hui (`/biens` redirige
vers `/logements`) ; un motif inconnu de l'écran affiche « Ce logement ne peut
pas vendre pour l'instant » au lieu du code technique — les cinq connus gardent
chacun leur phrase, dans les trois langues, et le garde-fou le vérifie pour
chaque motif que ses cas font sortir de `raisonNonVendable` (un motif neuf n'y
entre que si l'on ajoute son cas).

### 3.3 Case performance

1. **Un endpoint d'écran** : `GET /api/booking-links` (liste du compte), un
   seul appel au chargement (test de budget). Les gestes ne partent que sur un
   clic ou un changement.
2. **Donnée non urgente** : sans objet — des liens et des conditions de vente,
   pas d'agrégat.
3. **Cache navigateur** : aucun. Des liens de VENTE : un lien révoqué ne doit
   jamais réapparaître depuis une copie.
4. **`private, no-store` avant le premier refus** : ajouté en tête de
   `api/booking-links.js`, AVANT le 405 de méthode (dette 90). Aujourd'hui le
   405 part sans en-tête.
5. **Statiques** : sans objet au-delà de la règle commune (feuilles V5
   partagées).
6. **Lectures bornées** : la liste lit `properties` du compte et
   `booking_links` de ces logements, sans borne. Bornées, et une borne atteinte
   **refuse** (500 `indisponible`) plutôt que de tronquer en silence.
7. **Budget et `Server-Timing`** : `total;dur=…;desc="N requêtes"` sur la
   liste ; test du nombre d'appels au chargement.
8. **Mesure AVANT** (production, 13 décembre 2026, Resource Timing, compte de
   Thierry, 4 logements, 14 lignes de liens) : **9 appels** au chargement
   (2 `/api` — `membres` 441 octets, `booking-links` 1 603 octets — et
   7 lectures Supabase, celles de l'ancien menu), document 17 364 octets,
   chargement 1 435 ms, **dernier appel à 5 440 ms**, aucun `Server-Timing`.
   **APRÈS** : en recette.

### 3.4 Mobile

Une seule page pour les deux écrans. Au téléphone, le tableau des liens devient
une pile de cartes (état, site, coefficient, adresse, gestes), sans défilement
horizontal ; les gestes gardent 44 px de cible.

### 3.5 Sécurité

Aucune garde ne change : la page reste non délégable, le serveur reste la garde
réelle (`reglages` en lecture pour la liste, écriture et titulaire pour les
gestes). Le seul changement serveur est d'ordre (en-tête privé avant le 405),
de borne et de mesure.

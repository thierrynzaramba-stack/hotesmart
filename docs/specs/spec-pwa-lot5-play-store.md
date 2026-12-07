# Spec — PWA lot 5 : HôteSmart sur le Play Store (Android)

**Statut : en cours de décisions. Aucun code avant la fin de cette spec et le go
de Thierry.** Fil PWA, ouvert le 2 décembre 2026.

## 1. Ce que c'est

Une application Android qui **ouvre le site en plein écran**, sans barre
d'adresse : une *Trusted Web Activity* (TWA), produite par l'outil officiel de
Google (Bubblewrap, ou PWABuilder qui l'utilise). Ce n'est pas une seconde
application à maintenir : l'application ne contient pas HôteSmart, elle affiche
le site en direct.

- **Une mise à jour du site est visible tout de suite dans l'application**, sans
  passer par le Play Store.
- **Une mise à jour de l'application n'est nécessaire que pour** : changer le
  nom, l'icône ou l'adresse du site ; et l'exigence annuelle de Google sur la
  version d'Android visée (une application nouvelle ou mise à jour doit viser
  une version sortie depuis moins d'un an ; une application qui n'est plus mise
  à jour cesse d'être proposée aux nouveaux utilisateurs des Android récents).
- **La propriété du site se prouve** par un fichier servi par le site,
  `/.well-known/assetlinks.json`, qui porte l'empreinte de la clé de signature
  de l'application. Si la vérification échoue, le site s'ouvre avec la barre du
  navigateur (onglet personnalisé), pas en plein écran.

## 2. Décisions de Thierry

| # | Décision | Date |
|---|---|---|
| Q1 | **Compte développeur Google Play personnel** (compte Google `thierrynzaramba@gmail.com`). Le passage en compte organisation reste possible plus tard, par conversion du compte (numéro D-U-N-S exigé) ou par transfert de l'application. Conséquences acceptées : un test fermé avec **au moins 12 testeurs inscrits sans interruption pendant 14 jours** avant de pouvoir demander la publication ; le nom légal affiché sur le Play Store ; avec le statut de commerçant (DSA, à déclarer avant le 1er février 2027), adresse et téléphone affichés. | 2 déc. 2026 |
| Q2 | **L'application ouvre `hotesmart.com`**, pas `hotesmart.vercel.app` : l'adresse est inscrite dans l'application, et en changer plus tard obligerait chaque utilisateur à se reconnecter et à réactiver ses notifications (session et abonnements push sont liés à l'origine). `hotesmart.fr` garde les e-mails. Raison du `.com` : domaine générique, sans signal de pays pour Google, adapté à un service en plusieurs langues. | 2 déc. 2026 |
| Q3 | **Application « consultation seule »** : l'application Android ne vend rien. L'abonnement se prend sur le site, avec Stripe, sans commission Google. Dans l'application, la page Abonnement dit seulement que l'abonnement se gère sur le site, sans lien (§4, point 2). Écarté : le paiement Google (10 % sur les abonnements, plus 5 % de frais de paiement). | 2 déc. 2026 |
| Q4 | **Nom affiché sur le Play Store : « HôteSmart »**, le même nom que l'application installée (manifeste). Il peut changer plus tard. | 2 déc. 2026 |
| Q5 | **Identifiant de l'application (nom de paquet) : `com.hotesmart.app`.** Définitif : il ne change plus après la première publication. Laisse la place à une seconde application plus tard (par exemple `com.hotesmart.menages` pour les prestataires). | 2 déc. 2026 |
| Q6 | **Périmètre : l'application de l'hôte seule.** Les prestataires gardent leur lien web (`/apps/menages/public`, installable avec son propre manifeste « Ménages »). Une seconde application pour elles pourra venir plus tard. | 2 déc. 2026 |
| Q7 | **Adresse publique (statut de commerçant) : une adresse de domiciliation**, service payant à souscrire par Thierry avant la déclaration (au plus tard le 1er février 2027). Ni l'adresse personnelle, ni celle de Bagnères. À vérifier dans la Play Console au moment de la déclaration : si l'adresse affichée peut différer de l'adresse légale vérifiée avec la pièce d'identité (non confirmé sur une page officielle de Google). | 2 déc. 2026 |
| Q7 bis | **Téléphone public : un numéro dédié à HôteSmart** (seconde ligne ou numéro virtuel, souvent fourni avec la domiciliation), pas le portable de Thierry. | 2 déc. 2026 |
| Q2 bis | **Domaine principal d'HôteSmart : `hotesmart.com`** (réponse de Thierry au chef de file, relayée par ce fil). Cohérent avec Q2. Ce que devient `hotesmart.fr` (redirection vers `.com` ou non) et le fil qui porte le branchement des domaines restent à trancher. | 7 déc. 2026 |
| Q8 | **Politique de confidentialité : page publique `/confidentialite`** (branche `pwa-lot-5-confidentialite`, PR 38), avec un lien dans l'application (écran de connexion, page Compte). Décisions et trous restants : `docs/kb/confidentialite.md` sur cette branche. | 2-7 déc. 2026 |
| Q9 | **Reportée** : les 12 testeurs se réunissent quand l'application est construite (étape 4 du §7), pas avant. | 7 déc. 2026 |
| — | Compte créé le 2 décembre 2026. Déclarations faites à la création : une application prévue ; revenus par **abonnements** ; aucune catégorie sensible ; site déclaré `https://hotesmart.vercel.app` (non public). Vérification d'identité et du téléphone : prévue le 3 décembre. | 2 déc. 2026 |

## 3. Questions ouvertes (posées à Thierry une par une)

- **Q9 — Les 12 testeurs** (reportée, voir le tableau) : une liste d'au moins
  12 adresses Gmail, de préférence 15 pour absorber les abandons. Règle
  revérifiée le 7 décembre 2026 : 12 testeurs inscrits sans interruption
  pendant les 14 jours qui précèdent la demande (aide Google Play 14151465).
- **Q10 — La fiche du Play Store** : description courte et longue, captures
  d'écran, icône 512 × 512, image de présentation 1024 × 500, classification du
  contenu, public cible, section « Sécurité des données ».
- **Q11 — Où l'application est construite, et où vit la clé d'envoi.** La clé
  qui signe les envois au Play Store est un **secret** : jamais dans le dépôt,
  jamais affichée (règle « un secret ne passe jamais par le terminal »). La clé
  de signature finale est gardée par Google (Play App Signing).

## 4. Ce que le lot changera dans le dépôt (prévu, à confirmer)

1. **`/.well-known/assetlinks.json`**, servi par Vercel en `application/json`,
   avec l'empreinte SHA-256 de la clé de signature Google Play (et celle de la
   clé d'envoi, pour tester l'application avant le Play Store).
2. **Consultation seule (Q3)** — pourquoi : Google impose son système de
   paiement à toute application qui vend un abonnement ou un service numérique,
   logiciels et services cloud compris, y compris par un parcours qui mène à un
   autre moyen de paiement ; une application qui ne vend rien peut dire, sans
   lien direct, que l'abonnement se prend sur le site. L'application Android est
   reconnue au premier chargement
   (`document.referrer` commence par `android-app://com.hotesmart.app`), et ce fait
   est mémorisé pour la session. Dans l'application seulement :
   - `/abonnement` n'affiche ni les offres ni le bouton de paiement Stripe
     (`create_checkout`), mais une phrase sans lien : l'abonnement se gère sur
     le site ;
   - l'onglet « Abonnement ↗ » de `/settings` suit la même règle.
   Ce masquage répond à une règle du Play Store, pas à un droit : il n'appelle
   pas de garde serveur au sens de la règle « un masquage par droit ne suffit
   jamais », et le site, lui, continue de vendre normalement.
3. **Les notifications** : l'application reprend les notifications du site
   (délégation des notifications de Chrome à l'application). Sous Android 13 et
   plus, l'autorisation est demandée par l'application.
4. **Le manifeste** : `id`, `start_url` et `scope` inchangés ; l'icône
   « maskable » existante sert d'icône d'application.

## 5. Prérequis

- **`hotesmart.com` branché sur la production** — chantier à part, demandé au
  chef de file le 2 décembre 2026 : domaine Vercel et DNS (IONOS), adresses
  autorisées de Supabase Auth, reconnaissance production/staging par le nom
  d'hôte (`shared/config.js`), liens absolus des e-mails et SMS, retours Stripe,
  et le passage des utilisateurs actuels de `hotesmart.vercel.app`.
- Compte développeur vérifié (identité, téléphone).
- Les 12 testeurs.

## 6. Case PERFORMANCE (huit points)

Le lot ne crée aucun écran. Seul le point 2 du §4 touche le front.

1. Un écran = un endpoint : **sans objet**, aucun écran neuf.
2. Donnée non urgente en résumé : **sans objet**.
3. Cache navigateur : **sans objet** ; le drapeau « application Android » vit
   en `sessionStorage`, il ne porte aucune donnée de compte.
4. `private, no-store` : **sans objet**, aucun endpoint neuf.
5. Fichiers statiques : `assetlinks.json` en cache **court**, car il change si
   la clé change.
6. Lecture tronquée à 1000 lignes : **sans objet**.
7. Budget : **aucun appel ajouté** ; la détection est locale.
8. Mesure avant / après : appels, requêtes et octets de `/abonnement` et
   `/settings`, mesurés au moment du code.

## 7. Le chemin jusqu'à la publication

1. Vérification d'identité et du téléphone (Thierry).
2. `hotesmart.com` en production (chantier à part).
3. Le code du §4, sa review, sa recette sur staging.
4. Construction de l'application, test interne sur le Samsung de Thierry.
5. **Test fermé : au moins 12 testeurs pendant 14 jours de suite.**
6. Demande d'accès à la production, puis examen de Google.

## Sources

- Trusted Web Activity : developer.chrome.com/docs/android/trusted-web-activity
- Exigences de test des comptes personnels : support.google.com/googleplay/android-developer/answer/14151465
- Version d'Android visée : support.google.com/googleplay/android-developer/answer/11926878
- Règles de paiement : support.google.com/googleplay/android-developer/answer/10281818
- Types de compte : support.google.com/googleplay/android-developer/answer/10840893
- Changer de type de compte : support.google.com/googleplay/android-developer/answer/16260648

# Spec — Connexion et inscription en V5, message après inscription

Lot `inscription-v5`, fil PWA. Page : `pages/login.html` (onglets Connexion et
Inscription).

## 1. Décisions de Thierry (20 décembre 2026)

- **Les cases de l'inscription ne changent pas** : mêmes champs, mêmes huit
  attentes, même « Autre ».
- **Après la création du compte, un message dit que l'e-mail est envoyé et
  qu'il faut le valider.** Aujourd'hui, l'inscription renvoie vers l'accueil
  sans session : l'hôte retombe sur la connexion, sans un mot.
- **La page passe en V5** (connexion et inscription).

## 2. Inventaire — ce que la page porte aujourd'hui

Tout est **conservé**, sauf mention.

| Élément | Sort |
|---|---|
| Onglets Connexion / Inscription, reconnus par `data-tab` (jamais par leur texte) | conservé ; deviennent des `button` avec `role="tab"` |
| `?mode=signup` ouvre l'Inscription, APRÈS les écouteurs (dette 175) | conservé, même ordre |
| Session lue APRÈS les onglets ; session ouverte → destination | conservé |
| `destination()` : `next` interne seulement (anti-redirection ouverte) ; toute navigation passe par `APRES_CONNEXION` | conservé, inchangé |
| Connexion : e-mail, mot de passe, erreur, lien « Mot de passe oublié ? » | conservé ; la touche Entrée envoie désormais le formulaire |
| Inscription : prénom, nom, e-mail, mot de passe, société (optionnel), nombre de biens (min. 1), huit attentes + « Autre » et sa précision | conservé, mêmes `id`, mêmes valeurs, mêmes métadonnées envoyées |
| Contrôles : prénom et nom requis ; nombre de biens ≥ 1 | conservés |
| Lien « Politique de confidentialité », hors des deux formulaires (Play Store) | conservé |
| Erreur de connexion unique « Email ou mot de passe incorrect » | conservé ; **ajout** : une adresse pas encore validée reçoit son propre message |
| Erreur d'inscription = message anglais de Supabase | **traduit** pour les cas connus (mot de passe trop court, adresse invalide, trop de tentatives), repli sur un message générique |
| Boutons « Se connecter » et « Créer mon compte » | conservés ; **ajout** : figés pendant l'envoi (un double clic envoyait deux e-mails) |
| Inscription réussie → redirection | **conservé si une session est ouverte** ; sans session (e-mail à valider) → **message de confirmation** (§3) |

## 3. Le message de confirmation

Affiché à la place des onglets et des formulaires :

- titre : « Vérifiez votre boîte mail » ;
- texte : « Un e-mail de confirmation a été envoyé à {email}. Cliquez sur le
  lien qu'il contient pour activer votre compte, puis connectez-vous. » ;
- aide : « Pas reçu ? Regardez dans vos courriers indésirables. » ;
- bouton « Retour à la connexion » : rouvre l'onglet Connexion, l'e-mail déjà
  saisi.

⚠ Supabase ne dit pas si l'adresse avait déjà un compte (protection contre
l'énumération) : le message est le même dans ce cas. C'est voulu.

## 4. Case performance

1. Un écran = un endpoint : **sans objet** — page avant connexion, aucune
   donnée de compte ; seuls appels : Supabase Auth.
2. Donnée non urgente en résumé : **sans objet**.
3. Cache navigateur à clé utilisateur : **sans objet** (aucune donnée de
   compte).
4. `private, no-store` : **sans objet** (aucun endpoint de compte).
5. Fichiers statiques versionnés : les dictionnaires le sont (`?v=` par
   empreinte, cache d'un an). `theme.css`, `ui.css` et `icons.svg` ne le sont
   pas : ils se revalident à chaque ouverture, **comme sur toutes les pages
   V5**. État existant, ni créé ni aggravé par ce lot.
6. Lecture tronquée à 1000 lignes : **sans objet**.
7. Budget : la page ne lit aucune donnée, son seul coût est le premier
   chargement des fichiers V5 (mesure au point 8). Les libellés apparaissent
   quand le dictionnaire est arrivé, comme sur les autres pages V5.
8. Mesure avant / après (navigateur sans cache, réseau du site seul,
   Supabase et la police Google à part ; 20 décembre 2026) :

   | | appels au site | octets compressés (gzip) |
   |---|---|---|
   | avant (`main` `d6cb4148`) | 3 | ≈ 12 Ko (page + `public/style.css`) |
   | après | 10 | ≈ 141 Ko pour un navigateur en français |

   L'écart vient de `ui.css` (51 Ko) et du dictionnaire `fr.json` (72 Ko) ;
   un navigateur dans une autre langue charge aussi son dictionnaire
   (+ 69 Ko pour l'anglais). **Ce sont les fichiers de l'accueil**, qui suit
   la connexion : le parcours connexion → accueil ne charge pas plus, il
   charge plus tôt, et la page d'après les trouve en cache.

## 5. Mobile

Une seule page, une colonne : la carte prend toute la largeur au téléphone,
cibles de 44 px (`--control`). Rien à reporter.

## 6. Guide et repères : sans objet

La page est **avant connexion** : elle n'est pas dans `lib/aide/ecrans.js`,
n'a pas de fenêtre d'aide, et `pages/guide.html` n'a pas de section
inscription. Aucun `data-aide` à poser.

# Spec — Ménages : un ménage passé n'est plus proposé ; un refus ne réveille pas un ménage annulé

Lot `menages-passes-et-annules`, parti de `main` `c36d2c3da83a76b1ef8470291df4026714f01f41`
(lot 3 PWA compris). Fil ménages, 2 décembre 2026. Constats remontés par la
recette du lot 3 PWA, transmis par le chef de file le 30 novembre 2026.

## 1. Décision de Thierry (30 novembre 2026)

> « Un ménage dont le jour de départ est passé, faut-il encore le proposer aux
> prestataires ? Ou faut-il arrêter et te laisser l'attribuer toi-même avec
> « Assigner » ? » — « moi-même ».

Un ménage dont le jour de départ est passé n'est plus proposé à personne.
L'hôte l'attribue lui-même avec « Assigner ». Le ménage du jour même reste
proposé. Deux conséquences présentées à Thierry et acceptées (« ok », 30
novembre 2026, 15:54) : sur un ménage passé, la fiche n'offre que « Assigner » ;
une proposition s'arrête au plus tard à minuit, le jour du départ.

## 2. Constat (a) — un ménage d'hier reproposé, échéance après le départ

Mesuré sur la base :
- `dansLaFenetreDeProposition` (lib/cleaning/assign.js) accepte un écart ≥ −1,
  choix écrit (« un ménage d'hier peut encore être à faire ») ;
- `deciderParGarde` en déduit `proposable`, et TOUS les chemins qui posent une
  proposition passent par lui : création, réassignation, résurrection
  (sync-menages-entite.js), pose différée (`poserNouveauxTours`), élargissement
  (`elargirToursEnCours`), suite d'une expiration (`quiResteASolliciter`),
  relève d'un refus (`remplacanteApresRefus`, api/menages-public.js) et
  rattrapage (`rattraperMenagesSansPersonne`, api/menages.js) ;
- `echeanceOffre` : la veille 18 h passée, l'échéance vaut maintenant + 1 h.
  Pour un départ d'hier, elle tombe donc toujours après le départ ;
- seul chemin qui ne passe pas par `deciderParGarde` : « Proposer » de l'hôte
  (`reassigner`, api/menages.js), qui appelle `echeanceOffre` directement.

Vécu en recette (staging, 29 novembre au soir) : un ménage du 28 reproposé.

## 3. Règle

3.1 **« Passé » = date de départ antérieure au jour de Paris.** Comparaison
au jour de Paris (`jourDeParis`, lib/cleaning/menage-perdants.js, lot 3 PWA),
jamais au jour UTC : entre minuit et 1 h (2 h l'été), le jour UTC est encore la
veille.

3.2 **La garde vit dans `deciderParGarde`, une seule fois.** Un ménage passé
n'a aucune proposée, quel que soit le chemin. `dansLaFenetreDeProposition`
garde sa borne J−1 : elle sert aussi aux alertes de trou de garde, que ce lot
ne touche pas.

3.3 **La porteuse d'office reste posée** sur un ménage passé : ce n'est pas une
proposition, elle n'a rien à valider.

3.4 **Sans porteuse, un ménage passé reste `unassigned`**, motif « Départ
passé : à attribuer par l'hôte. », drapeau `passe: true`, sans verrou et sans
alerte nouvelle. Il n'est PAS rendu « différé » (motif faux : « le départ est
encore loin »), ni « bridé » (alerte de jours non réglés). L'hôte le voit déjà :
« À traiter » montre un départ passé non fait en « Non terminé »
(shared/menages-a-traiter.js, fenêtre J−30), d'où il peut « Assigner ».
Une proposition qui expire, ou un refus, sur un ménage que personne ne porte
garde son comportement : `orphaned` et alerte à l'hôte, puisqu'il ne reste
personne à solliciter.

3.5 **Une proposition ne court jamais au-delà de la fin du jour de départ**
(minuit à Paris, le lendemain du départ à 00:00). `echeanceOffre` est bornée
là ; quand cette borne est déjà passée, elle rend `null` (« pas de
proposition ») au lieu d'une échéance dans le passé. Tous ses appelants la
traitent ainsi : `colonnesAssignation` écrit l'état sans offre, la pose différée
passe son tour, « Proposer » répond 409 — et, depuis la review (constat 2), la
relève d'un refus (`remplacanteApresRefus`, qui ne lit plus l'horloge qu'une
fois) et le rattrapage (`rattraperMenagesSansPersonne`), qui n'en tenaient pas
compte. `minuitParis` est déplacé de api/menages-public.js vers
lib/cleaning/menage-perdants.js, plutôt que recopié.

**Décision de Thierry du 2 décembre 2026 (review, constat 1)** : dans la
dernière heure du jour de départ, la borne de minuit l'emporte sur l'heure
minimale — une proposition faite à 23 h 50 ne dure que dix minutes. Thierry a
préféré « proposer quand même » plutôt que de n'offrir que « Assigner » dès
23 h. Le guide le dit.

3.6 **Côté hôte, « Proposer » est refusé sur un ménage passé** : 409, « Le
départ est passé : attribuez ce ménage avec « Assigner ». ». « Assigner » et
« Personne » restent possibles ; une personne d'office reste assignée
directement (ce n'est pas une proposition). La fiche n'offre plus le bouton
« Proposer » sur un ménage passé — garde serveur d'abord, masquage ensuite. La
fiche juge « passé » au jour de PARIS, relu à chaque rendu, comme le serveur
(review, constat 3).

## 4. Constat (b) — un refus peut réveiller un ménage annulé

Mesuré sur la base, `repondreALOffre` (api/menages-public.js) :
- l'acceptation et le refus « le tour continue » portent
  `.neq('status','cancelled')` (lot 3 PWA) ;
- le **refus final** (dernière du tour) ne le porte pas, et la lecture du
  ménage ne regarde pas son statut. Or l'annulation (sync-menages-entite.js)
  pose `cancelled` sans effacer la proposition. Un refus depuis une page restée
  ouverte réécrivait donc le statut (`offered` / `accepted` / `orphaned`), et la
  relève calculée pouvait être notifiée pour un séjour qui n'existe plus.

Correctif :
- (b1) à la lecture, un ménage `cancelled` est refusé — 409 — avant tout calcul
  de relève, toute écriture et toute notification. Vaut pour l'acceptation comme
  pour le refus. Le message « Ce ménage a été annulé. » n'est dit qu'à une
  personne du tour ; les autres lisent « Cette offre n'est plus disponible »,
  comme avant (review, constat 4 : ce chemin ne borne pas le périmètre du lien) ;
- (b2) `.neq('status','cancelled')` sur l'écriture du refus final (la course
  entre lecture et écriture).

**Non retenu : effacer la proposition à l'annulation.** La résurrection (Q47)
s'appuie sur `participants(m)`, tour compris, pour dire « de nouveau prévu »
plutôt que « nouveau ménage » à celle qui avait reçu « annulé ». L'expiration et
l'élargissement ignorent déjà les ménages annulés.

## 5. Tests (chacun rougit contre le code d'avant : contre-épreuve `git archive`)

- `deciderParGarde` : ménage d'hier → aucune proposée, motif passé, pas
  `differee` ; porteuse d'office gardée ; ménage du jour → proposé ; frontière
  à 00:30 Paris (jour UTC encore la veille), en hiver et en été ;
  `remplacanteApresRefus` sur un ménage passé → personne.
- `echeanceOffre` : jamais après minuit Paris du jour de départ ; `null` quand
  il est passé ; inchangée ailleurs.
- Writer : une proposition ne naît plus pour un départ d'hier (le test Q52
  « constat 4b », qui affirmait le contraire, est retourné, et il le dit).
- api/menages.js : « Proposer » sur un passé → 409, rien d'écrit, rien
  notifié ; « Assigner » sur un passé → 200 ; d'office sur un passé → assignée.
- api/menages-public.js : refus et acceptation d'un ménage annulé → 409, aucune
  écriture, aucun calcul de relève, aucune notification ; refus final porte
  `neq status cancelled`.
- Fiche (DOM) : pas de bouton « Proposer » sur un ménage passé, « Assigner »
  présent ; inchangé pour un ménage à venir.
- Suite complète à J+0, J+60, J+200 (`tests/outils/horloge-decalee.js`).

## 6. Performance (lot qui touche le front)

1. Écran : aucun appel nouveau (la fiche décide à partir de la date qu'elle a
déjà). 2. Sans objet (donnée temps réel, aucun chiffre non urgent). 3. Sans
objet (aucun cache ajouté). 4. Le 409 de « Proposer » vient après la garde de
`/api/menages`, qui pose déjà `private, no-store` ; aucun endpoint neuf.
5. Aucun statique versionné touché hors pages/menages.html et les fichiers
i18n, chargés comme avant. 6. Aucune lecture nouvelle. 7. Budget inchangé.
8. Mesure avant/après, au diff : 0 appel HTTP, 0 requête Supabase ajoutés ;
octets : quelques centaines d'octets de HTML et une clé i18n par langue.

## 7. Inventaire (fiche V5, pages/menages.html)

« Proposer » retiré **seulement** pour un ménage passé, remplacé par une ligne
d'aide (« Départ passé : attribuez ce ménage avec « Assigner ». ») ;
« Assigner », « Personne » et « Retirer la proposition » conservés. Même page
sur téléphone et ordinateur : pas de report mobile séparé. La PWA prestataire
n'est pas touchée : elle ne propose rien.

## 8. Fichiers

lib/cleaning/assign.js, lib/cleaning/menage-perdants.js,
lib/cleaning/sync-menages-entite.js (commentaires), api/menages-public.js,
api/menages.js, pages/menages.html, shared/i18n (fr/en/es), pages/guide.html,
docs/kb/menage.md, cette spec, tests.

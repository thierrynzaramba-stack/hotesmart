# Review du sous-lot 4d, étape 1 — trace

- **Arbre** : `/home/claude/hotesmart-4d`
- **Branche** : `yf-evenements-gerer`
- **Plage relue** : `dfa0a4cab5b1c8851cbc755eda2db023c1b2a8f6..05e44360a5ec245505ae6b30d79e4cd22c775d20`
  (un commit, 13 fichiers). SHA collés depuis `git rev-parse`.
- **Le rapport nomme lui-même l'arbre et le SHA lus** : `/home/claude/hotesmart-4d`,
  `HEAD` = `05e44360a5ec245505ae6b30d79e4cd22c775d20`, 13 fichiers, conformes au
  brief. Rien modifié dans l'arbre ; trois sondes jsdom écrites dans `/tmp`
  puis supprimées.
- **Une review**, **aucun constat de sécurité** (« aucun geste ne peut partir
  sur un autre logement que celui affiché, et rien dans la page ne passe à côté
  de la garde » ; POST, PATCH, DELETE sous `requirePermission` `reglages:
  write` sur le logement ; clé du PATCH = `cleSegment` lue par le moteur). Les
  correctifs partent sans nouvelle review (CLAUDE.md, « une review par
  commit »). Le lot ne touche pas l'envoi au voyageur.

## Fichiers cités par le rapport

| fichier cité | dans `git diff --name-only` de la plage |
|---|---|
| `apps/yield/evenements.html` | oui |
| `shared/yield-evenements-rendu.js` | oui |
| `lib/yield/ecran-evenements.js` | oui |
| `docs/specs/spec-yf-ecran-evenements.md` | oui |
| `tests/yf-evenements-gerer.test.js` | oui |
| `tests/yf-evenements-lien.test.js` | oui (constat 11 : protection perdue) |
| `tests/prix-hote.test.js` | oui (rien de perdu) |
| `shared/i18n/*.json`, `shared/yield-evenements.css` | oui (mesurés, sans constat) |
| `api/yield-evenements.js`, `lib/yield/dates-commerciales.js`, `lib/yield/contexte-du-bien.js`, `lib/yield/calendrier-pilotage.js` | **hors plage** — lus pour vérifier la garde et la clé ; seul le constat 10 vise le serveur, et il est traité ci-dessous comme un ajout du lot |

## Suite donnée

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | couper ou reprendre une date commerciale qui a un samedi rattaché change son identifiant (`cle\|debut`) : la carte se fermait, sans message, focus sur la page ; le test le masquait en gardant `debut` | à corriger | **corrigé** : après la relecture, l'événement ouvert est retrouvé par sa clé (dates qui se recouvrent), message et focus y sont rattachés. Test avec la forme réelle du serveur (`reponseEcran({ reglages })`) et une occurrence qui commence un samedi |
| 2 | le brouillon passait d'un logement à l'autre après une lecture ratée | à corriger | **corrigé** : vidé dès le choix d'un autre logement et sur le 404 de `charger`. Test : La bulle → lecture ratée → troisième logement |
| 3 | un POST revenu pendant un changement de logement annonçait « ajouté, hors des mois affichés » sur le nouveau ; même phrase fausse si la relecture échoue | à corriger | **corrigé** : `memeLogement` (logement affiché ET voulu) revérifié avant et après la relecture ; relecture ratée → « ajouté, mais la liste n'a pas pu être relue ». Tests |
| 4 | tout 404 lu comme « déjà supprimé » | mineur | **corrigé** : seulement `evenement_introuvable`. Test |
| 5 | deux confirmations possibles ensemble (pied et niveau) | mineur | **corrigé** : chacune efface l'autre, crans d'avant compris. Test |
| 6 | après un échec de « Ne pas appliquer », focus sur un bouton absent | mineur | **corrigé** : la cible suit le succès ou l'échec |
| 7 | accessibilité : groupe de confirmation sans nom ni lien à l'avertissement ; annonce `hidden` → visible en même temps que son texte ; champs sans `required` ni `aria-invalid` ; `role="alert"` réinséré à chaque repeint | mineur | **corrigé**, sauf le dernier point : `aria-labelledby` / `aria-describedby` sur la confirmation, annonce jamais `hidden`, `required` et `aria-invalid` + `aria-describedby` sur le champ fautif. Le panneau ne se repeint que sur un autre geste, pas pendant la frappe : le message relu à ce moment est le dernier refus, laissé tel quel |
| 8 | deux saisies du même nom à moins de 7 jours forment une seule occurrence à un seul `id` (antérieur au lot) : « supprimé » démenti par la liste ; l'ajout pouvait dire « hors des mois affichés » | mineur | **corrigé côté page** : l'ajout retrouve l'événement par son nom et ses dates à défaut de son `id` ; la suppression dit ce qui reste (« une autre saisie du même nom, toute proche, reste dans la liste »). Test |
| 9 | après « existe déjà » ou sans réponse, l'écran n'était pas relu | mineur | **corrigé** : relu, le brouillon garde tout. Test |
| 10 | la spec disait « le serveur refuse les autres » : faux, `PATCH { segment: 'ferie:noel', actif: false }` passait (aucune fuite entre comptes) ; commentaire de la page incomplet | mineur | **corrigé dans le code et la doc** : `api/yield-evenements.js` refuse `actif` hors des dates commerciales (400 `actif_reserve_aux_dates_commerciales`), test dans `tests/yf-reglages-position.test.js` ; la spec §19.2 dit ce que le serveur garde ; commentaire des endpoints complété |
| 11 | tests manquants, dont une protection perdue (le geste après un changement de logement vise le nouveau) | mineur | **ajoutés** : logement choisi puis ajout, brouillon après lecture ratée, POST pendant un changement, DELETE en 404, forme réelle du serveur pour la coupure |

**Après correctifs** : `tests/yf-evenements-gerer.test.js` à 21 tests ;
contre-épreuve sur `05e44360` : 8 rouges sur les tests ajoutés ou changés, plus
le test serveur ; « l'ajout part sur le logement choisi » prouvé par mutation
(le logement pris dans la liste plutôt qu'à l'écran : rouge).

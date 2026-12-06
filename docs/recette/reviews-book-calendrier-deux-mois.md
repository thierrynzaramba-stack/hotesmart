# Review — calendrier à deux mois de la page de réservation

Spec : `docs/specs/spec-moteur-reservation.md` §9. KB : `docs/kb/moteur-reservation.md` §15.

## Review 1 (6 décembre 2026) — aucun constat de sécurité

- **Arbre lu** : `/home/claude/hotesmart-book2m`, branche `book-calendrier-deux-mois`.
- **Plage** : `cd6fed719b79bbb8d8034491a386d9089017e9a3..d5101404897d1a8648ff780580b3c5ce1fecf43b`
  (un commit, quatre fichiers : `pages/book.html`, `tests/book-page-deux-mois.test.js`,
  `docs/kb/moteur-reservation.md`, `docs/specs/spec-moteur-reservation.md`).
- **Contrôle d'arbre** : la review a confirmé `HEAD` = `d5101404…` ; tous les fichiers
  cités sont dans la plage, sauf `api/book-public.js` et `lib/moteur-reservation.js`,
  lus pour le contexte et déclarés « hors plage » par la review elle-même.
- **Verdict** : rien de bloquant, aucune fuite, rien sur l'argent.

| # | constat | gravité | suite donnée |
|---|---|---|---|
| 1 | au bout, la main tombe sur le corps de la page ; rien n'annonce les mois affichés | mineur | corrigé : repli sur l'autre flèche ; `#mois-annonce` en `aria-live="polite"` ; deux tests |
| 2 | quand le mois de `depart_max` se referme, l'affichage glisse après un clic (fenêtre chargée le 1er du mois) | mineur | corrigé : l'ancre est le MOIS, plus un rang ; le scénario de la review est le test 10 |
| 3 | le test des langues n'appelait pas `appliquerLangue` | mineur (test) | corrigé : il l'appelle, et un test garde les mois au changement de langue |
| 4 | aucun test ne garde qu'une flèche ne relance pas de devis | mineur (test) | corrigé : test qui compte les appels au serveur |
| 5 | test 10 sur un geste impossible ; « calendrier vide » et « pendant le choix du départ » inexacts dans la doc | style | corrigé : test remplacé par le scénario atteignable, spec et KB réécrites |

Correctifs sans nouvelle review (règle « une review par commit » : aucun constat de
sécurité). Mutants tués après correctifs : ancre ignorée, ancre lointaine non bornée,
barre à deux mois, flèches toujours actives, repli du focus, annonce, aria-label,
devis relancé par une flèche, langue qui remet à zéro.

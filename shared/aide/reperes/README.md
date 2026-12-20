# Repères de l'aide HôteSmart — un catalogue par écran

Règle : CLAUDE.md, section « AIDE HÔTESMART » (décision de Thierry du
20 décembre 2026). Spec : `docs/specs/spec-aide-hotesmart.md` §10.
Contrôle : `tests/aide-reperes.test.js` (règles dans `lib/aide/reperes.js`).

Chaque fil pose les repères de SES écrans, au fil de ses lots.

## Le fichier

`shared/aide/reperes/<ecran>.json`, où `<ecran>` est un identifiant de
`lib/aide/ecrans.js` (`calendrier`, `messages`, `menages`, `logements`…) :

```json
{
  "ecran": "calendrier",
  "reperes": [
    { "id": "calendrier.case-jour", "libelle": "la case d'un jour", "cle": "bien|date" },
    { "id": "calendrier.bouton-ajouter", "libelle": "le bouton « Ajouter »" }
  ]
}
```

- `id` : `<ecran>.<element>`, minuscules et tirets. Stable : jamais renommé
  sans mettre à jour le guide.
- `libelle` : ce que l'IA dira à l'hôte (« touchez la case d'un jour »).
- `cle` (élément répété seulement) : les morceaux de la clé, séparés par `|`,
  chacun un mot en minuscules qui nomme un identifiant technique (`bien`,
  `date`, `mois`, `onglet`, `champ`…). Jamais un nom, un voyageur, un montant
  ni un code.

## Sur l'élément

```html
<button data-aide="calendrier.bouton-ajouter">…</button>
<div data-aide="calendrier.case-jour" data-aide-cle="${ref}|${jour}">…</div>
```

- `data-aide` s'écrit en toutes lettres (jamais calculé).
- `data-aide-cle` ne porte qu'une clé TECHNIQUE : réf du bien, date. Jamais
  un nom de voyageur, un téléphone, un montant, un code d'accès ni une clé de
  connexion — ni un texte affiché (libellé, titre, message), ni une adresse :
  `${p.label}` est refusé, `${p.id}` passe.
- L'espace `data-aide-*` est réservé aux repères : aucun autre attribut ne
  commence ainsi.

## Dans le guide

`pages/guide.html` : chaque section porte `data-ecrans="<ecran>,<ecran>"` (ou
`general`), et chaque étape qui désigne un élément porte
`data-repere="<id du repère>"`.

// tests/outils/i18n-banc.js — le VRAI moteur de traduction, installé dans une
// fenêtre jsdom et déjà chargé d'une langue, sans réseau et sans attendre.
//
// ⚠ POURQUOI LE VRAI MOTEUR ET PAS UN DOUBLE. Une page traduite (prestataires,
// lot 2b) compose ses phrases par `I18n.t` : pluriels ICU, variables, repli
// sur le français. Un double qui réécrirait ces règles pourrait rester vert
// pendant que la page, elle, affiche faux. On évalue donc
// shared/i18n/i18n.modele.js tel quel, et on lui pose son état — langue,
// dictionnaire, repli, liste des langues — par une ouverture ajoutée juste
// avant son `return`. Si le moteur change de forme et que l'ancre disparaît,
// l'outil lève : il ne retombe jamais sur un double en silence.
//
// `installerI18n(w, 'fr')` : la page rendue en français, au caractère.
// `installerI18nCrochets(w)` : chaque clé s'affiche `[clé]` — un texte visible
// qui n'est ni une clé ni une donnée est un texte EN DUR. La langue reste
// l'anglais pour `Intl` (dates, noms des jours), que le test sait reconnaître.
// ⚠ LA CLÉ GARDE SES VARIABLES : `[prs.vis_voit_aussi] {quoi}` (relecture 1 du
// lot 2b, constat 2). Un double qui les jetait était plus permissif que le
// vrai moteur : un « , et » écrit en dur dans un `join` passait par `{quoi}`
// et disparaissait du rendu examiné.
const fs = require('fs')
const path = require('path')

const RACINE = path.join(__dirname, '..', '..')
const lire = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8')
const ANCRE = '  return { init, t, set, apply,'

function evaluerMoteur (w) {
  const src = lire('shared/i18n/i18n.modele.js')
  if (!src.includes(ANCRE)) throw new Error('i18n-banc : le moteur a changé de forme, l\'ancre est introuvable')
  w.eval(src.replace(ANCRE,
    '  window.__i18nPoser = (code, d, repli, l) => { current = code; dict = d; fallbackDict = repli; langues = l };\n' + ANCRE))
}

function poser (w, code, dico, repli) {
  w.__i18nPoser(code, dico, repli, JSON.parse(lire('shared/i18n/langues.json')))
  delete w.__i18nPoser
  return w.I18n
}

function installerI18n (w, langue = 'fr') {
  evaluerMoteur(w)
  return poser(w, langue,
    JSON.parse(lire(`shared/i18n/${langue}.json`)),
    JSON.parse(lire('shared/i18n/fr.json')))
}

function installerI18nCrochets (w, langue = 'en') {
  evaluerMoteur(w)
  const fr = JSON.parse(lire('shared/i18n/fr.json'))
  const crochets = Object.fromEntries(Object.entries(fr).map(([k, v]) => {
    const vars = [...new Set([...v.matchAll(/\{(\w+)(?=[},])/g)].map(m => m[1]))]
    return [k, [`[${k}]`, ...vars.map(x => `{${x}}`)].join(' ')]
  }))
  return poser(w, langue, crochets, crochets)
}

module.exports = { installerI18n, installerI18nCrochets }

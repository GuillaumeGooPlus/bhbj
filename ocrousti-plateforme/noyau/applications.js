'use strict';

/*
 * Lecture des applications du dossier apps/ (une seule fois au démarrage).
 * Chaque boutique crée ensuite sa propre instance de chaque application (voir noyau/boutique.js).
 */

const fs = require('fs');
const path = require('path');

function chargerDefinitions(dossierApps) {
  if (!fs.existsSync(dossierApps)) return [];
  const definitions = [];
  for (const nomDossier of fs.readdirSync(dossierApps).sort()) {
    // Les dossiers commençant par « _ » ou « . » sont ignorés (ex. : le modèle).
    if (/^[_.]/.test(nomDossier)) continue;
    const dossier = path.join(dossierApps, nomDossier);
    if (!fs.existsSync(path.join(dossier, 'app.js'))) continue;

    const definition = require(path.join(dossier, 'app.js'));
    const id = definition.id;
    if (!/^[a-z0-9-]+$/.test(id || '') || id === 'plateforme' || id === 'admin' || id === 'appairage' || id !== nomDossier) {
      throw new Error(`Application ${nomDossier} : l'id doit être en minuscules et identique au nom du dossier.`);
    }
    definitions.push({ definition, dossier, dossierPublic: path.join(dossier, 'public') });
  }

  // Ordre d'affichage sur le portail : propriété « ordre » (plus petit = en premier), puis id.
  definitions.sort((a, b) => (a.definition.ordre ?? 100) - (b.definition.ordre ?? 100) || a.definition.id.localeCompare(b.definition.id));

  // Une page ne peut appartenir qu'à une seule application.
  const pages = new Map([['/', 'plateforme'], ['/reglages', 'plateforme'], ['/admin', 'plateforme'], ['/appairage', 'plateforme']]);
  for (const { definition } of definitions) {
    for (const chemin of Object.keys(definition.pages || {})) {
      if (pages.has(chemin)) throw new Error(`La page ${chemin} est déclarée par ${definition.id} et par ${pages.get(chemin)}.`);
      pages.set(chemin, definition.id);
    }
    console.log(`Application chargée : ${definition.nom} (${definition.id})`);
  }
  return definitions;
}

module.exports = { chargerDefinitions };

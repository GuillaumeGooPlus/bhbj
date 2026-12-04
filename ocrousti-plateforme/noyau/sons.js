'use strict';

/*
 * Sons des alertes, réglables par le gérant de chaque boutique.
 *
 * Chaque application déclare ses alertes dans app.js :
 *   alertes: [{ id: 'nouvelle', nom: 'Nouvelle demande', ecran: 'Cuisine', son: 'double-bip' }]
 * Les tablettes jouent une alerte avec App.jouerSon('<app>.<alerte>').
 * Les sons eux-mêmes (fréquences, durées) sont décrits dans public/commun.js.
 */

const { ErreurClient } = require('./http');

// Identifiants des sons intégrés (même liste que SONS dans public/commun.js).
const SONS = [
  'double-bip', 'alarme', 'sirene', 'descendant', 'validation', 'carillon',
  'cloche', 'gong', 'klaxon', 'arpege', 'notification', 'tic-tac', 'poulet',
];

const VOLUME_PAR_DEFAUT = 80;
const REPETITIONS_MAX = 5;

// Liste des alertes déclarées par les applications : [{ cle, app, appNom, nom, ecran, defaut }]
function listerAlertes(definitions) {
  const alertes = [];
  for (const { definition: d } of definitions) {
    for (const a of d.alertes || []) {
      if (!/^[a-z0-9-]+$/.test(a.id || '')) throw new Error(`Alerte invalide dans l'application ${d.id}.`);
      if (!SONS.includes(a.son)) throw new Error(`Son inconnu « ${a.son} » pour l'alerte ${d.id}.${a.id}.`);
      alertes.push({
        cle: `${d.id}.${a.id}`,
        app: d.id,
        appNom: d.nom,
        nom: a.nom || a.id,
        ecran: a.ecran || '',
        defaut: { son: a.son, volume: VOLUME_PAR_DEFAUT, repetitions: a.repetitions || 1, actif: true },
      });
    }
  }
  return alertes;
}

// Réglage complet d'une alerte : celui du gérant s'il existe, sinon le réglage par défaut.
function reglageDe(alerte, reglages) {
  return { ...alerte.defaut, ...((reglages || {})[alerte.cle] || {}) };
}

function validerReglage(corps) {
  const son = String(corps.son || '');
  if (!SONS.includes(son)) throw new ErreurClient('Son inconnu.');
  const volume = Number(corps.volume);
  if (!Number.isInteger(volume) || volume < 0 || volume > 100) throw new ErreurClient('Volume invalide (0 à 100).');
  const repetitions = Number(corps.repetitions);
  if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > REPETITIONS_MAX) {
    throw new ErreurClient(`Nombre de répétitions invalide (1 à ${REPETITIONS_MAX}).`);
  }
  if (typeof corps.actif !== 'boolean') throw new ErreurClient('Valeur invalide.');
  return { son, volume, repetitions, actif: corps.actif };
}

module.exports = { SONS, listerAlertes, reglageDe, validerReglage };

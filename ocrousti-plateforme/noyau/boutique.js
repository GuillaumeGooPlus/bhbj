'use strict';

/*
 * Une boutique = une configuration (nom, ville, code PIN, applications actives),
 * ses données (un dossier) et sa propre instance de chaque application.
 *
 * Mode local : une seule boutique, données dans data/.
 * Mode en ligne : une boutique par restaurant, données dans data/boutiques/<id>/.
 */

const fs = require('fs');
const path = require('path');

const { ErreurClient, envoyerJson, lireCorps, servirFichier, pageIntrouvable } = require('./http');
const { creerStockage } = require('./stockage');
const { creerCanal } = require('./temps-reel');
const { creerSecurite } = require('./securite');
const { listerAlertes, reglageDe, validerReglage } = require('./sons');

// Ancienne organisation (version 1) : etat.json et historique.jsonl à la racine des données.
function migrerVersion1(dossier) {
  const ancien = path.join(dossier, 'etat.json');
  if (!fs.existsSync(ancien) || fs.existsSync(path.join(dossier, 'cuisine'))) return;
  const dossierCuisine = path.join(dossier, 'cuisine');
  fs.mkdirSync(dossierCuisine, { recursive: true });
  const etat = JSON.parse(fs.readFileSync(ancien, 'utf8'));
  if (etat.pin) {
    fs.writeFileSync(path.join(dossier, 'plateforme.json'), JSON.stringify({ pin: etat.pin }, null, 2));
    delete etat.pin;
  }
  fs.writeFileSync(path.join(dossierCuisine, 'etat.json'), JSON.stringify(etat, null, 2));
  fs.unlinkSync(ancien);
  const histo = path.join(dossier, 'historique.jsonl');
  if (fs.existsSync(histo)) fs.renameSync(histo, path.join(dossierCuisine, 'historique.jsonl'));
  console.log(`Données de la version 1 migrées vers ${dossierCuisine}.`);
}

function compilerChemin(modele) {
  const noms = [];
  const motif = modele.replace(/:(\w+)/g, (_, nom) => {
    noms.push(nom);
    return '([\\w-]+)';
  });
  return { regex: new RegExp(`^${motif}$`), noms };
}

function texteCourt(valeur, max, libelle) {
  const propre = String(valeur || '').replace(/\s+/g, ' ').trim();
  if (propre.length > max) throw new ErreurClient(`${libelle} : ${max} caractères maximum.`);
  return propre;
}

/**
 * @param {object} p
 * @param {string} p.id          identifiant de la boutique (« locale » en mode local)
 * @param {string} p.dossier     dossier des données de la boutique
 * @param {Array}  p.definitions applications lues par chargerDefinitions()
 * @param {string} p.dossierPublic fichiers communs (public/)
 * @param {string} p.version     version de la plateforme
 * @param {object} [p.restaurant] nom et ville à la création
 */
function creerBoutique({ id, dossier, definitions, dossierPublic, version, restaurant }) {
  migrerVersion1(dossier);

  const stockagePlateforme = creerStockage(dossier);
  const config = Object.assign(
    { restaurant: restaurant || { nom: "O'Crousti Poulet", ville: '' }, applications: {}, pin: null, sons: {} },
    stockagePlateforme.lireJson('plateforme.json', {})
  );
  const sauvegarderConfig = () => stockagePlateforme.ecrireJson('plateforme.json', config);

  const securite = creerSecurite({
    lirePin: () => config.pin,
    enregistrerPin: (pin) => {
      config.pin = pin;
      sauvegarderConfig();
    },
  });

  /* ---------- Applications de la boutique ---------- */

  const applications = new Map(); // id → { definition, routes, canal, etat, dossierPublic }
  const estActive = (appId) => config.applications[appId] !== false;

  for (const { definition, dossier: dossierApp, dossierPublic: publicApp } of definitions) {
    const appId = definition.id;
    const entree = { definition, routes: [], canal: null, etat: () => ({}), taches: null, rappels: null, dossierPublic: publicApp };
    entree.canal = creerCanal(() => ({ ...entree.etat(), heureServeur: Date.now() }));

    const ctx = {
      id: appId,
      stockage: creerStockage(path.join(dossier, appId)),
      dossierApp,
      ErreurClient,
      // Envoie l'état complet de l'application à toutes les tablettes connectées.
      publierEtat: () => entree.canal.envoyer('etat', { ...entree.etat(), heureServeur: Date.now() }),
      // Envoie un événement ponctuel (ex. : « annulation »).
      signaler: (evenement, donnees) => entree.canal.envoyer(evenement, donnees),
      // Lecture seule des données d'une autre application de la même boutique.
      lireDonneesDe: (autreId) => {
        if (!/^[a-z0-9-]+$/.test(autreId)) throw new Error(`Application inconnue : ${autreId}`);
        const s = creerStockage(path.join(dossier, autreId));
        return { lireJson: s.lireJson, lireLignes: s.lireLignes };
      },
      // Indique si une autre application est installée et active.
      applicationActive: (autreId) => applications.has(autreId) && estActive(autreId),
    };

    const instance = definition.demarrer(ctx);
    entree.etat = instance.etat || (() => ({}));
    // Facultatif : tâches du bandeau « À faire » et rappels du bas des écrans caisse et cuisine.
    entree.taches = instance.taches || null;
    entree.rappels = instance.rappels || null;
    // Facultatif : efface l'activité (demandes, historiques…) en gardant les réglages.
    entree.viderActivite = instance.viderActivite || null;
    entree.routes = (instance.routes || []).map((r) => ({ ...r, ...compilerChemin(r.chemin) }));
    applications.set(appId, entree);

    if (config.applications[appId] === undefined) config.applications[appId] = definition.actifParDefaut !== false;
  }
  sauvegarderConfig();

  /* ---------- Sons des alertes (réglés par le gérant) ---------- */

  const alertes = listerAlertes(definitions);

  // Réglage de chaque alerte des applications actives : { 'cuisine.nouvelle': { son, volume, repetitions, actif } }
  function reglagesSons() {
    const r = {};
    for (const a of alertes) if (estActive(a.app)) r[a.cle] = reglageDe(a, config.sons);
    return r;
  }

  /* ---------- Bandeaux des écrans caisse et cuisine ---------- */

  // Une application en erreur ne doit jamais bloquer les autres : chaque appel est protégé.
  function bandeau() {
    const taches = [];
    const rappels = [];
    for (const [appId, app] of applications) {
      if (!estActive(appId)) continue;
      try {
        for (const t of app.taches ? app.taches() : []) taches.push({ ...t, app: appId, son: t.son ? `${appId}.${t.son}` : null });
        for (const r of app.rappels ? app.rappels() : []) rappels.push({ ...r, app: appId });
      } catch (e) {
        console.error(`Bandeau de ${appId} :`, e.message);
      }
    }
    // Alertes d'abord, puis informations (commandes en cours).
    taches.sort((a, b) => (a.niveau === b.niveau ? 0 : a.niveau === 'alerte' ? -1 : 1));
    return { taches, rappels, actives: [...applications.keys()].filter(estActive), version };
  }

  /* ---------- État public de la plateforme ---------- */

  function etatPlateforme() {
    return {
      restaurant: config.restaurant,
      version,
      pinParDefaut: securite.pinParDefaut(),
      applications: [...applications.values()].map(({ definition: d }) => ({
        id: d.id,
        nom: d.nom,
        description: d.description || '',
        entrees: d.entrees || [],
        reglages: d.reglages || null,
        active: estActive(d.id),
      })),
      alertes: alertes
        .filter((a) => estActive(a.app))
        .map((a) => ({ ...a, reglage: reglageDe(a, config.sons), modifie: Boolean(config.sons[a.cle]) })),
    };
  }

  const canalPlateforme = creerCanal(etatPlateforme);
  const publierPlateforme = () => canalPlateforme.envoyer('etat', etatPlateforme());

  async function routerPlateforme(req, res, chemin) {
    const methode = req.method;

    if (methode === 'GET' && chemin === '/api/plateforme') return envoyerJson(res, 200, etatPlateforme());
    if (methode === 'GET' && chemin === '/api/plateforme/events') return canalPlateforme.abonner(req, res);
    // Lu par toutes les tablettes (cuisine, caisse, vitrine…) pour jouer les alertes.
    if (methode === 'GET' && chemin === '/api/plateforme/sons') return envoyerJson(res, 200, reglagesSons());
    // Lu toutes les 15 secondes par la caisse et la cuisine : tâches « À faire », planning du jour, raccourcis.
    if (methode === 'GET' && chemin === '/api/plateforme/bandeau') return envoyerJson(res, 200, bandeau());

    if (methode === 'POST' && chemin === '/api/connexion') {
      const corps = await lireCorps(req);
      return envoyerJson(res, 200, securite.connexion(corps.pin));
    }

    if (methode !== 'POST' || !chemin.startsWith('/api/plateforme/')) return false;
    // Tous les changements de la plateforme exigent le code PIN.
    securite.exigerSession(req);
    const corps = await lireCorps(req);

    if (chemin === '/api/plateforme/pin') {
      const r = securite.changerPin(corps.pin);
      publierPlateforme();
      return envoyerJson(res, 200, r);
    }

    if (chemin === '/api/plateforme/restaurant') {
      const nom = texteCourt(corps.nom, 50, 'Nom du restaurant');
      if (!nom) throw new ErreurClient('Le nom du restaurant est vide.');
      config.restaurant = { nom, ville: texteCourt(corps.ville, 50, 'Ville') };
      sauvegarderConfig();
      publierPlateforme();
      return envoyerJson(res, 200, config.restaurant);
    }

    if (chemin === '/api/plateforme/sons') {
      const alerte = alertes.find((a) => a.cle === corps.cle);
      if (!alerte) throw new ErreurClient('Alerte inconnue.', 404);
      if (corps.defaut === true) delete config.sons[alerte.cle];
      else config.sons[alerte.cle] = validerReglage(corps);
      sauvegarderConfig();
      publierPlateforme();
      return envoyerJson(res, 200, reglageDe(alerte, config.sons));
    }

    const m = chemin.match(/^\/api\/plateforme\/applications\/([a-z0-9-]+)$/);
    if (m) {
      const app = applications.get(m[1]);
      if (!app) throw new ErreurClient('Application inconnue.', 404);
      if (typeof corps.active !== 'boolean') throw new ErreurClient('Valeur invalide.');
      config.applications[m[1]] = corps.active;
      sauvegarderConfig();
      if (!corps.active) app.canal.fermer();
      publierPlateforme();
      return envoyerJson(res, 200, { id: m[1], active: corps.active });
    }

    return false;
  }

  /* ---------- Routes des applications : /api/<id>/... ---------- */

  async function routerApplication(req, res, url) {
    const m = url.pathname.match(/^\/api\/([a-z0-9-]+)(\/.*)?$/);
    if (!m || !applications.has(m[1])) return false;
    const appId = m[1];
    const sousChemin = m[2] || '/';
    const app = applications.get(appId);
    if (!estActive(appId)) throw new ErreurClient('Cette application est désactivée.', 404);

    if (req.method === 'GET' && sousChemin === '/events') return app.canal.abonner(req, res);
    if (req.method === 'GET' && sousChemin === '/etat') return envoyerJson(res, 200, { ...app.etat(), heureServeur: Date.now() });

    for (const route of app.routes) {
      if (route.methode !== req.method) continue;
      const r = sousChemin.match(route.regex);
      if (!r) continue;
      if (route.protege) securite.exigerSession(req);
      const params = Object.fromEntries(route.noms.map((nom, i) => [nom, r[i + 1]]));
      const corps = req.method === 'GET' ? {} : await lireCorps(req);
      const resultat = await route.gestion({ req, res, url, params, corps });
      // La route a déjà répondu elle-même (ex. : fichier CSV).
      if (res.headersSent || res.writableEnded) return true;
      return envoyerJson(res, route.statut || 200, resultat === undefined ? { ok: true } : resultat);
    }
    throw new ErreurClient('Route inconnue.', 404);
  }

  async function routerApi(req, res, url) {
    if ((await routerPlateforme(req, res, url.pathname)) !== false) return true;
    if ((await routerApplication(req, res, url)) !== false) return true;
    return false;
  }

  /* ---------- Pages ---------- */

  // Renvoie false si le chemin n'est pas une page de la boutique (fichier commun).
  function servirPage(res, chemin) {
    if (chemin === '/') return servirFichier(res, dossierPublic, 'index.html');
    if (chemin === '/reglages') return servirFichier(res, dossierPublic, 'reglages.html');

    for (const [appId, app] of applications) {
      const fichier = (app.definition.pages || {})[chemin];
      if (fichier) {
        if (!estActive(appId)) return pageIntrouvable(res);
        return servirFichier(res, app.dossierPublic, fichier);
      }
      // Fichiers d'une application : /apps/<id>/fichier.js
      const prefixe = `/apps/${appId}/`;
      if (chemin.startsWith(prefixe)) return servirFichier(res, app.dossierPublic, chemin.slice(prefixe.length));
    }
    return false;
  }

  /* ---------- Pour l'administration ---------- */

  function fermerConnexions() {
    canalPlateforme.fermer();
    for (const app of applications.values()) app.canal.fermer();
  }

  /*
   * Mise en service d'une boutique : efface les données d'essai (demandes, bacs, mouvements de stock,
   * changements d'huile, planning, consigne, statistiques). Les RÉGLAGES sont gardés : plats et unités,
   * produits et délais, articles et seuils, friteuses, corvées, options, sons, code PIN, tablettes.
   */
  function viderActivite() {
    const videes = [];
    for (const [appId, app] of applications) {
      if (!app.viderActivite) continue;
      app.viderActivite();
      videes.push(appId);
    }
    publierPlateforme();
    return videes;
  }

  function reinitialiserPin() {
    config.pin = null;
    securite.fermerSessions();
    sauvegarderConfig();
    publierPlateforme();
  }

  function modifierRestaurant(nom, ville) {
    config.restaurant = { nom: texteCourt(nom, 50, 'Nom') || config.restaurant.nom, ville: texteCourt(ville, 50, 'Ville') };
    sauvegarderConfig();
    publierPlateforme();
  }

  // Vue d'ensemble pour le tableau de bord : jamais d'erreur, au pire des champs vides.
  function resume() {
    const lire = (appId) => {
      const app = applications.get(appId);
      if (!app || !estActive(appId)) return null;
      try {
        return app.etat();
      } catch {
        return null;
      }
    };
    let connexions = canalPlateforme.nbAbonnes();
    for (const app of applications.values()) connexions += app.canal.nbAbonnes();

    const cuisine = lire('cuisine');
    const vitrine = lire('vitrine');
    const consignes = lire('consignes');
    const huile = lire('huile');
    const stocks = lire('stocks');
    const nomsDe = (liste, ids) => (ids || []).map((x) => (liste || []).find((p) => p.id === x)?.nom || x);
    const maintenant = Date.now();

    return {
      restaurant: config.restaurant,
      pinParDefaut: securite.pinParDefaut(),
      applicationsActives: [...applications.keys()].filter(estActive),
      connexions,
      enAttente: cuisine ? (cuisine.demandes || []).length : null,
      urgentes: cuisine ? (cuisine.demandes || []).filter((d) => d.urgent).length : null,
      ruptures: [...nomsDe(cuisine?.plats, cuisine?.epuises), ...nomsDe(vitrine?.produits, vitrine?.epuises)],
      bacsDepasses: vitrine ? (vitrine.bacs || []).filter((b) => maintenant - b.misA > b.delaiMin * 60000).length : null,
      huileAChanger: huile
        ? (huile.friteuses || []).filter((f) => f.dernierChangement && maintenant - f.dernierChangement > f.seuilJours * 86400000).map((f) => f.nom)
        : [],
      consigne: consignes ? consignes.message || '' : '',
      aCommander: stocks
        ? (stocks.articles || []).filter((a) => a.seuil > 0 && a.quantite <= a.seuil && !a.commande).map((a) => a.nom)
        : [],
    };
  }

  return {
    id,
    dossier,
    restaurant: () => config.restaurant,
    routerApi,
    servirPage,
    fermerConnexions,
    reinitialiserPin,
    viderActivite,
    modifierRestaurant,
    resume,
  };
}

module.exports = { creerBoutique };

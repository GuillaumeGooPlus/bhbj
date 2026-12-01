'use strict';

/*
 * Plateforme O'Crousti : serveur local qui héberge plusieurs applications de restaurant.
 * Aucune dépendance : Node.js (version 18 ou plus) suffit.
 *
 * Le noyau fournit :
 *   - le portail d'accueil (/) et les Réglages généraux (/reglages) ;
 *   - la configuration du restaurant (nom, ville) et le code PIN commun ;
 *   - le chargement automatique des applications du dossier apps/ ;
 *   - à chaque application : son stockage (data/<id>/), son canal temps réel et ses routes /api/<id>/.
 *
 * Pour créer une application : copier apps/_modele/ (voir apps/_modele/README.md).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const { ErreurClient, envoyerJson, lireCorps, servirFichier, pageIntrouvable } = require('./noyau/http');
const { creerStockage } = require('./noyau/stockage');
const { creerCanal } = require('./noyau/temps-reel');
const { creerSecurite } = require('./noyau/securite');

const PORT = Number(process.env.PORT) || 3000;
const RACINE = __dirname;
const PUBLIC_DIR = path.join(RACINE, 'public');
const APPS_DIR = path.join(RACINE, 'apps');
// Dossier des données : data/ par défaut, ou OCROUSTI_DATA (utilisé par le mode démonstration).
const DATA_DIR = process.env.OCROUSTI_DATA ? path.resolve(process.env.OCROUSTI_DATA) : path.join(RACINE, 'data');
const VERSION = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8')).version;

/* ---------- Migration depuis la version 1 (application unique) ---------- */

// Ancienne organisation : data/etat.json et data/historique.jsonl, code PIN dans etat.json.
function migrerVersion1() {
  const ancien = path.join(DATA_DIR, 'etat.json');
  if (!fs.existsSync(ancien) || fs.existsSync(path.join(DATA_DIR, 'cuisine'))) return;
  const dossier = path.join(DATA_DIR, 'cuisine');
  fs.mkdirSync(dossier, { recursive: true });
  const etat = JSON.parse(fs.readFileSync(ancien, 'utf8'));
  if (etat.pin) {
    const plateforme = { pin: etat.pin };
    fs.writeFileSync(path.join(DATA_DIR, 'plateforme.json'), JSON.stringify(plateforme, null, 2));
    delete etat.pin;
  }
  fs.writeFileSync(path.join(dossier, 'etat.json'), JSON.stringify(etat, null, 2));
  fs.unlinkSync(ancien);
  const histo = path.join(DATA_DIR, 'historique.jsonl');
  if (fs.existsSync(histo)) fs.renameSync(histo, path.join(dossier, 'historique.jsonl'));
  console.log('Données de la version 1 migrées vers data/cuisine/.');
}

migrerVersion1();

/* ---------- Configuration du restaurant ---------- */

const stockagePlateforme = creerStockage(DATA_DIR);
const config = Object.assign(
  { restaurant: { nom: "O'Crousti Poulet", ville: '' }, applications: {}, pin: null },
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

/* ---------- Chargement des applications ---------- */

const applications = new Map(); // id → { definition, routes, canal, etat, dossierPublic }
const estActive = (id) => config.applications[id] !== false;

function compilerChemin(modele) {
  const noms = [];
  const motif = modele.replace(/:(\w+)/g, (_, nom) => {
    noms.push(nom);
    return '([\\w-]+)';
  });
  return { regex: new RegExp(`^${motif}$`), noms };
}

function chargerApplications() {
  if (!fs.existsSync(APPS_DIR)) return;
  const definitions = [];
  for (const nomDossier of fs.readdirSync(APPS_DIR).sort()) {
    // Les dossiers commençant par « _ » ou « . » sont ignorés (ex. : le modèle).
    if (/^[_.]/.test(nomDossier)) continue;
    const dossier = path.join(APPS_DIR, nomDossier);
    if (!fs.existsSync(path.join(dossier, 'app.js'))) continue;

    const definition = require(path.join(dossier, 'app.js'));
    const id = definition.id;
    if (!/^[a-z0-9-]+$/.test(id || '') || id === 'plateforme' || id !== nomDossier) {
      throw new Error(`Application ${nomDossier} : l'id doit être en minuscules et identique au nom du dossier.`);
    }
    definitions.push({ definition, dossier });
  }

  // Ordre d'affichage sur le portail : propriété « ordre » (plus petit = en premier), puis id.
  definitions.sort((a, b) => (a.definition.ordre ?? 100) - (b.definition.ordre ?? 100) || a.definition.id.localeCompare(b.definition.id));

  for (const { definition, dossier } of definitions) {
    const id = definition.id;

    const entree = { definition, routes: [], canal: null, etat: () => ({}), dossierPublic: path.join(dossier, 'public') };
    entree.canal = creerCanal(() => ({ ...entree.etat(), heureServeur: Date.now() }));

    const ctx = {
      id,
      stockage: creerStockage(path.join(DATA_DIR, id)),
      dossierApp: dossier,
      ErreurClient,
      // Envoie l'état complet de l'application à toutes les tablettes connectées.
      publierEtat: () => entree.canal.envoyer('etat', { ...entree.etat(), heureServeur: Date.now() }),
      // Envoie un événement ponctuel (ex. : « annulation »).
      signaler: (evenement, donnees) => entree.canal.envoyer(evenement, donnees),
      // Lecture seule des données d'une autre application (ex. : la prévision lit l'historique de la vitrine).
      lireDonneesDe: (autreId) => {
        if (!/^[a-z0-9-]+$/.test(autreId)) throw new Error(`Application inconnue : ${autreId}`);
        const s = creerStockage(path.join(DATA_DIR, autreId));
        return { lireJson: s.lireJson, lireLignes: s.lireLignes };
      },
      // Indique si une autre application est installée et active.
      applicationActive: (autreId) => applications.has(autreId) && estActive(autreId),
    };

    const instance = definition.demarrer(ctx);
    entree.etat = instance.etat || (() => ({}));
    entree.routes = (instance.routes || []).map((r) => ({ ...r, ...compilerChemin(r.chemin) }));
    applications.set(id, entree);

    if (config.applications[id] === undefined) config.applications[id] = definition.actifParDefaut !== false;
    console.log(`Application chargée : ${definition.nom} (${id})`);
  }

  // Une page ne peut appartenir qu'à une seule application.
  const pages = new Map([['/', 'plateforme'], ['/reglages', 'plateforme']]);
  for (const [id, { definition }] of applications) {
    for (const chemin of Object.keys(definition.pages || {})) {
      if (pages.has(chemin)) throw new Error(`La page ${chemin} est déclarée par ${id} et par ${pages.get(chemin)}.`);
      pages.set(chemin, id);
    }
  }
}

chargerApplications();
sauvegarderConfig();

/* ---------- Plateforme : état public et canal ---------- */

function etatPlateforme() {
  return {
    restaurant: config.restaurant,
    version: VERSION,
    pinParDefaut: securite.pinParDefaut(),
    applications: [...applications.values()].map(({ definition: d }) => ({
      id: d.id,
      nom: d.nom,
      description: d.description || '',
      entrees: d.entrees || [],
      reglages: d.reglages || null,
      active: estActive(d.id),
    })),
  };
}

const canalPlateforme = creerCanal(etatPlateforme);
const publierPlateforme = () => canalPlateforme.envoyer('etat', etatPlateforme());

function texteCourt(valeur, max, libelle) {
  const propre = String(valeur || '').replace(/\s+/g, ' ').trim();
  if (propre.length > max) throw new ErreurClient(`${libelle} : ${max} caractères maximum.`);
  return propre;
}

async function routerPlateforme(req, res, chemin) {
  const methode = req.method;

  if (methode === 'GET' && chemin === '/api/plateforme') return envoyerJson(res, 200, etatPlateforme());
  if (methode === 'GET' && chemin === '/api/plateforme/events') return canalPlateforme.abonner(req, res);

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
  const id = m[1];
  const sousChemin = m[2] || '/';
  const app = applications.get(id);
  if (!estActive(id)) throw new ErreurClient('Cette application est désactivée.', 404);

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

/* ---------- Pages et fichiers ---------- */

function servirPage(res, chemin) {
  if (chemin === '/') return servirFichier(res, PUBLIC_DIR, 'index.html');
  if (chemin === '/reglages') return servirFichier(res, PUBLIC_DIR, 'reglages.html');

  for (const [id, app] of applications) {
    const fichier = (app.definition.pages || {})[chemin];
    if (fichier) {
      if (!estActive(id)) return pageIntrouvable(res);
      return servirFichier(res, app.dossierPublic, fichier);
    }
    // Fichiers d'une application : /apps/<id>/fichier.js
    const prefixe = `/apps/${id}/`;
    if (chemin.startsWith(prefixe)) return servirFichier(res, app.dossierPublic, chemin.slice(prefixe.length));
  }
  return servirFichier(res, PUBLIC_DIR, chemin.replace(/^\/+/, ''));
}

async function router(req, res) {
  const url = new URL(req.url, 'http://local');
  const chemin = url.pathname;

  if (chemin.startsWith('/api/')) {
    if ((await routerPlateforme(req, res, chemin)) !== false) return;
    if ((await routerApplication(req, res, url)) !== false) return;
    return envoyerJson(res, 404, { erreur: 'Route inconnue.' });
  }
  if (req.method === 'GET') return servirPage(res, chemin);
  envoyerJson(res, 405, { erreur: 'Méthode non autorisée.' });
}

const serveur = http.createServer((req, res) => {
  router(req, res).catch((err) => {
    if (res.headersSent) return res.end();
    if (err instanceof ErreurClient) return envoyerJson(res, err.statut, { erreur: err.message });
    console.error(err);
    envoyerJson(res, 500, { erreur: 'Erreur interne du serveur.' });
  });
});

serveur.listen(PORT, () => {
  const port = PORT === 80 ? '' : `:${PORT}`;
  console.log(`Plateforme O'Crousti ${VERSION} démarrée sur le port ${PORT}`);
  console.log(`  Accueil  : http://<adresse-du-pc>${port}/`);
  console.log(`  Réglages : http://<adresse-du-pc>${port}/reglages`);
});

'use strict';

/*
 * Plateforme O'Crousti : serveur qui héberge plusieurs applications de restaurant.
 * Aucune dépendance : Node.js (version 18 ou plus) suffit.
 *
 * Deux modes :
 *   - local (par défaut) : un PC dans le restaurant, une seule boutique, données dans data/ ;
 *   - en ligne (node server.js --en-ligne) : un serveur sur Internet pour toutes les boutiques,
 *     tablettes appairées par code, administration sur /admin (voir noyau/en-ligne.js).
 *
 * Le noyau fournit à chaque boutique : le portail d'accueil (/), les Réglages (/reglages),
 * le code PIN et les applications du dossier apps/ (données, temps réel, routes /api/<id>/).
 *
 * Pour créer une application : copier apps/_modele/ (voir apps/_modele/README.md).
 */

const EN_LIGNE = process.argv.includes('--en-ligne') || process.env.OCROUSTI_MODE === 'en-ligne';
// En ligne, le serveur peut être réglé sur un autre fuseau : les « journées » suivent l'heure française.
if (EN_LIGNE || process.env.OCROUSTI_FUSEAU) process.env.TZ = process.env.OCROUSTI_FUSEAU || 'Europe/Paris';

const http = require('http');
const fs = require('fs');
const path = require('path');

const { ErreurClient, envoyerJson, servirFichier, definirVersionFichiers } = require('./noyau/http');
const { chargerDefinitions } = require('./noyau/applications');
const { creerBoutique } = require('./noyau/boutique');

const PORT = Number(process.env.PORT) || 3000;
const RACINE = __dirname;
const PUBLIC_DIR = path.join(RACINE, 'public');
// Dossier des données : data/ par défaut, ou OCROUSTI_DATA (utilisé par le mode démonstration).
const DATA_DIR = process.env.OCROUSTI_DATA ? path.resolve(process.env.OCROUSTI_DATA) : path.join(RACINE, 'data');
const VERSION = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8')).version;
// Version et date de démarrage : chaque redémarrage force les tablettes à recharger les scripts.
definirVersionFichiers(`${VERSION}-${Date.now().toString(36)}`);

const definitions = chargerDefinitions(path.join(RACINE, 'apps'));

let enLigne = null;
let boutiqueLocale = null;

if (EN_LIGNE) {
  const { creerEnLigne } = require('./noyau/en-ligne');
  enLigne = creerEnLigne({
    dossierDonnees: DATA_DIR,
    dossierSauvegardes: process.env.OCROUSTI_SAUVEGARDES ? path.resolve(process.env.OCROUSTI_SAUVEGARDES) : path.join(RACINE, 'sauvegardes'),
    definitions,
    dossierPublic: PUBLIC_DIR,
    version: VERSION,
  });
} else {
  boutiqueLocale = creerBoutique({ id: 'locale', dossier: DATA_DIR, definitions, dossierPublic: PUBLIC_DIR, version: VERSION });
}

async function router(req, res) {
  const url = new URL(req.url, 'http://local');
  const chemin = url.pathname;

  let boutique = boutiqueLocale;
  if (enLigne) {
    boutique = await enLigne.traiter(req, res, url);
    if (!boutique) return; // réponse déjà envoyée (appairage, administration, refus…)
  } else if (chemin === '/api/appareil') {
    return envoyerJson(res, 200, { mode: 'local' });
  } else if (chemin === '/appairage' || chemin === '/admin') {
    res.writeHead(302, { Location: '/' });
    return res.end();
  }

  if (chemin.startsWith('/api/')) {
    if (await boutique.routerApi(req, res, url)) return;
    return envoyerJson(res, 404, { erreur: 'Route inconnue.' });
  }
  if (req.method === 'GET') {
    if (boutique.servirPage(res, chemin) !== false) return;
    return servirFichier(res, PUBLIC_DIR, chemin.replace(/^\/+/, ''));
  }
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
  console.log(`Plateforme O'Crousti ${VERSION} démarrée sur le port ${PORT} (mode ${EN_LIGNE ? 'en ligne' : 'local'})`);
  if (EN_LIGNE) {
    console.log('  Administration : https://<votre-domaine>/admin');
  } else {
    const port = PORT === 80 ? '' : `:${PORT}`;
    console.log(`  Accueil  : http://<adresse-du-pc>${port}/`);
    console.log(`  Réglages : http://<adresse-du-pc>${port}/reglages`);
  }
});

'use strict';

/* Outils HTTP communs au noyau et aux applications. */

const fs = require('fs');
const path = require('path');

// Erreur « prévue » : son message est affiché tel quel sur la tablette.
class ErreurClient extends Error {
  constructor(message, statut = 400) {
    super(message);
    this.statut = statut;
  }
}

function envoyerJson(res, statut, donnees) {
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(donnees));
}

function lireCorps(req, tailleMax = 20000) {
  return new Promise((resolve, reject) => {
    let taille = 0;
    const morceaux = [];
    req.on('data', (m) => {
      taille += m.length;
      if (taille > tailleMax) {
        reject(new ErreurClient('Requête trop volumineuse.', 413));
        req.destroy();
        return;
      }
      morceaux.push(m);
    });
    req.on('end', () => {
      if (morceaux.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(morceaux).toString('utf8')));
      } catch {
        reject(new ErreurClient('JSON invalide.'));
      }
    });
    req.on('error', reject);
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/*
 * Version des fichiers : ajoutée aux scripts et feuilles de style des pages (« commun.js?v=2.2.5 »).
 * Après une mise à jour, chaque tablette télécharge forcément les nouveaux fichiers,
 * même si son navigateur ou un intermédiaire avait gardé les anciens en cache.
 */
let versionFichiers = '';
function definirVersionFichiers(v) {
  versionFichiers = encodeURIComponent(String(v || ''));
}

function versionnerPage(html) {
  if (!versionFichiers) return html;
  return html.replace(/(<(?:script[^>]*\ssrc|link[^>]*\shref)=")(\/[^"?]+\.(?:js|css))"/g, `$1$2?v=${versionFichiers}"`);
}

// Sert un fichier situé dans « racine », sans jamais en sortir (protection contre « ../ »).
function servirFichier(res, racine, relatif) {
  const fichier = path.normalize(path.join(racine, relatif));
  if (!fichier.startsWith(racine + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(fichier, (err, contenu) => {
    if (err) return pageIntrouvable(res);
    const extension = path.extname(fichier);
    res.writeHead(200, {
      'Content-Type': TYPES[extension] || 'application/octet-stream',
      // Pages jamais gardées en cache : elles portent la version des scripts.
      'Cache-Control': extension === '.html' ? 'no-store' : 'no-cache',
    });
    res.end(extension === '.html' ? versionnerPage(contenu.toString('utf8')) : contenu);
  });
}

function pageIntrouvable(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Page introuvable');
}

module.exports = { ErreurClient, envoyerJson, lireCorps, servirFichier, pageIntrouvable, definirVersionFichiers };

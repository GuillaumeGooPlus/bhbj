'use strict';

/*
 * Mode en ligne : un seul serveur pour toutes les boutiques.
 *
 *  - Chaque boutique a ses données dans data/boutiques/<id>/ et un code d'appairage.
 *  - Une tablette s'appaire une fois (/appairage) avec ce code : elle reçoit un cookie
 *    qui la rattache à sa boutique. Toutes les pages et l'API exigent ce cookie.
 *  - L'administration (/admin) crée les boutiques, affiche leur état et retire les appareils.
 *    Son mot de passe est choisi à la première visite, avec un code d'initialisation
 *    affiché dans la console du serveur (Manager Infomaniak).
 *  - Une sauvegarde de toutes les données est faite chaque nuit, et téléchargeable depuis /admin.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { ErreurClient, envoyerJson, lireCorps, servirFichier } = require('./http');
const { creerStockage } = require('./stockage');
const { creerBoutique } = require('./boutique');
const { creerArchive } = require('./archive');

const COOKIE_APPAREIL = 'ocrousti_appareil';
const DUREE_COOKIE_S = 400 * 24 * 3600; // maximum accepté par les navigateurs (400 jours)
const DUREE_SESSION_ADMIN_MS = 12 * 3600 * 1000;
const ALPHABET_CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sans 0/O, 1/I/L
const MDP_ADMIN_MIN = 10;
const SAUVEGARDES_CONSERVEES = 30;

// Fichiers accessibles sans appareil appairé (page d'appairage, administration, ressources communes).
const FICHIERS_PUBLICS = new Set([
  '/style.css', '/commun.js', '/logo.png', '/logo-192.png', '/manifest.webmanifest',
  '/appairage.js', '/admin.js', '/favicon.ico',
]);

const sha256 = (texte) => crypto.createHash('sha256').update(texte).digest('hex');
const aleatoire = (octets) => crypto.randomBytes(octets).toString('hex');

function genererCode() {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET_CODE[crypto.randomInt(ALPHABET_CODE.length)];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

const normaliserCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function slug(texte) {
  return String(texte).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'boutique';
}

function texte(valeur, max, libelle, obligatoire = false) {
  const propre = String(valeur || '').replace(/\s+/g, ' ').trim();
  if (obligatoire && !propre) throw new ErreurClient(`${libelle} : champ obligatoire.`);
  if (propre.length > max) throw new ErreurClient(`${libelle} : ${max} caractères maximum.`);
  return propre;
}

function lireCookies(req) {
  const cookies = {};
  for (const morceau of String(req.headers.cookie || '').split(';')) {
    const i = morceau.indexOf('=');
    if (i > 0) cookies[morceau.slice(0, i).trim()] = decodeURIComponent(morceau.slice(i + 1).trim());
  }
  return cookies;
}

// Adresse du client : l'hébergeur place la vraie adresse dans X-Forwarded-For.
const adresseClient = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
const estHttps = (req) => req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);

// Limite les essais (codes d'appairage, mot de passe administrateur) par adresse.
function creerLimiteur(max, fenetreMs) {
  const essais = new Map();
  return {
    verifier(cle) {
      const maintenant = Date.now();
      const e = essais.get(cle);
      if (e && maintenant - e.debut < fenetreMs && e.n >= max) {
        const s = Math.ceil((e.debut + fenetreMs - maintenant) / 1000);
        throw new ErreurClient(`Trop d'essais. Réessayez dans ${s} secondes.`, 429);
      }
    },
    echec(cle) {
      const maintenant = Date.now();
      const e = essais.get(cle);
      if (!e || maintenant - e.debut >= fenetreMs) essais.set(cle, { n: 1, debut: maintenant });
      else e.n++;
      if (essais.size > 10000) essais.clear(); // garde-fou mémoire
    },
    reussite(cle) {
      essais.delete(cle);
    },
  };
}

function creerEnLigne({ dossierDonnees, dossierSauvegardes, definitions, dossierPublic, version }) {
  const stockage = creerStockage(dossierDonnees);
  const registre = Object.assign({ boutiques: [] }, stockage.lireJson('boutiques.json', {}));
  const appareils = Object.assign({ appareils: [] }, stockage.lireJson('appareils.json', {}));
  let admin = stockage.lireJson('admin.json', null);

  const sauverRegistre = () => stockage.ecrireJson('boutiques.json', registre);
  const sauverAppareils = () => stockage.ecrireJson('appareils.json', appareils);

  /* ---------- Boutiques ---------- */

  const boutiques = new Map(); // id → instance (noyau/boutique.js)

  function ouvrirBoutique(fiche) {
    const instance = creerBoutique({
      id: fiche.id,
      dossier: path.join(dossierDonnees, 'boutiques', fiche.id),
      definitions,
      dossierPublic,
      version,
      restaurant: { nom: "O'Crousti Poulet", ville: fiche.ville || fiche.nom },
    });
    boutiques.set(fiche.id, instance);
    return instance;
  }
  for (const fiche of registre.boutiques) ouvrirBoutique(fiche);
  console.log(`Mode en ligne : ${registre.boutiques.length} boutique(s).`);

  /* ---------- Appareils ---------- */

  // Recherche par empreinte du jeton : le jeton lui-même n'est jamais stocké.
  const parEmpreinte = new Map(appareils.appareils.map((a) => [a.empreinte, a]));
  let vuModifie = false;

  function appareilDe(req) {
    const jeton = lireCookies(req)[COOKIE_APPAREIL];
    if (!jeton || !/^[a-f0-9]{64}$/.test(jeton)) return null;
    const appareil = parEmpreinte.get(sha256(jeton));
    if (!appareil || !boutiques.has(appareil.boutiqueId)) return null;
    const maintenant = Date.now();
    if (maintenant - (appareil.vuA || 0) > 60000) {
      appareil.vuA = maintenant;
      vuModifie = true;
    }
    return appareil;
  }

  // « Vu pour la dernière fois » : enregistré toutes les 5 minutes, pas à chaque requête.
  setInterval(() => {
    if (!vuModifie) return;
    vuModifie = false;
    sauverAppareils();
  }, 5 * 60000).unref();

  function cookieAppareil(req, jeton, dureeS = DUREE_COOKIE_S) {
    const secure = estHttps(req) ? '; Secure' : '';
    return `${COOKIE_APPAREIL}=${jeton}; Path=/; Max-Age=${dureeS}; HttpOnly; SameSite=Lax${secure}`;
  }

  const limiteAppairage = creerLimiteur(10, 15 * 60000);

  async function appairer(req, res) {
    const ip = adresseClient(req);
    limiteAppairage.verifier(ip);
    const corps = await lireCorps(req);
    const code = normaliserCode(corps.code);
    const fiche = code.length === 8 && registre.boutiques.find((b) => normaliserCode(b.code) === code);
    if (!fiche) {
      limiteAppairage.echec(ip);
      throw new ErreurClient("Code inconnu. Vérifiez-le auprès de l'administrateur.", 401);
    }
    limiteAppairage.reussite(ip);

    // Un appareil déjà appairé qui change de boutique : l'ancien rattachement est supprimé.
    const ancien = appareilDe(req);
    if (ancien) retirerAppareil(ancien.id, false);

    const jeton = aleatoire(32);
    const appareil = {
      id: aleatoire(8),
      boutiqueId: fiche.id,
      nom: texte(corps.nom, 40, "Nom de l'appareil") || 'Appareil',
      empreinte: sha256(jeton),
      creeA: Date.now(),
      vuA: Date.now(),
      navigateur: String(req.headers['user-agent'] || '').slice(0, 160),
    };
    appareils.appareils.push(appareil);
    parEmpreinte.set(appareil.empreinte, appareil);
    sauverAppareils();
    res.setHeader('Set-Cookie', cookieAppareil(req, jeton));
    console.log(`Appareil « ${appareil.nom} » appairé à la boutique ${fiche.id}.`);
    return envoyerJson(res, 200, { boutique: boutiques.get(fiche.id).restaurant(), appareil: appareil.nom });
  }

  function retirerAppareil(appareilId, fermer = true) {
    const i = appareils.appareils.findIndex((a) => a.id === appareilId);
    if (i < 0) throw new ErreurClient('Appareil introuvable.', 404);
    const [appareil] = appareils.appareils.splice(i, 1);
    parEmpreinte.delete(appareil.empreinte);
    sauverAppareils();
    // Les tablettes de la boutique se reconnectent ; l'appareil retiré, lui, est refusé.
    if (fermer) boutiques.get(appareil.boutiqueId)?.fermerConnexions();
  }

  /* ---------- Administration ---------- */

  const hacher = (mdp, sel) => crypto.scryptSync(String(mdp), sel, 64).toString('hex');
  let codeInitialisation = null;
  function annoncerInitialisation() {
    if (admin) return;
    codeInitialisation = genererCode();
    console.log('================================================================');
    console.log(" Administration pas encore configurée. Ouvrez /admin et saisissez");
    console.log(` ce code d'initialisation : ${codeInitialisation}`);
    console.log(' (un nouveau code est affiché à chaque redémarrage)');
    console.log('================================================================');
  }
  annoncerInitialisation();

  const sessionsAdmin = new Map(); // jeton → expiration
  const limiteAdmin = creerLimiteur(5, 10 * 60000);

  function exigerAdmin(req) {
    const jeton = req.headers['x-admin'];
    const expiration = jeton && sessionsAdmin.get(jeton);
    if (!expiration || expiration < Date.now()) throw new ErreurClient('Connexion administrateur requise.', 401);
  }

  function ouvrirSessionAdmin() {
    const maintenant = Date.now();
    for (const [j, exp] of sessionsAdmin) if (exp < maintenant) sessionsAdmin.delete(j);
    const jeton = aleatoire(24);
    sessionsAdmin.set(jeton, maintenant + DUREE_SESSION_ADMIN_MS);
    return jeton;
  }

  function verifierMotDePasse(mdp) {
    if (!admin) return false;
    const attendu = Buffer.from(admin.hash, 'hex');
    const recu = Buffer.from(hacher(mdp, admin.sel), 'hex');
    return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
  }

  function enregistrerMotDePasse(mdp) {
    if (typeof mdp !== 'string' || mdp.length < MDP_ADMIN_MIN || mdp.length > 200) {
      throw new ErreurClient(`Le mot de passe doit contenir au moins ${MDP_ADMIN_MIN} caractères.`);
    }
    const sel = aleatoire(16);
    admin = { sel, hash: hacher(mdp, sel), modifieA: Date.now() };
    stockage.ecrireJson('admin.json', admin);
  }

  function ficheComplete(fiche) {
    const instance = boutiques.get(fiche.id);
    return {
      id: fiche.id,
      nom: fiche.nom,
      ville: fiche.ville,
      code: fiche.code,
      creeeA: fiche.creeeA,
      ...instance.resume(),
      appareils: appareils.appareils
        .filter((a) => a.boutiqueId === fiche.id)
        .map(({ id, nom, creeA, vuA, navigateur }) => ({ id, nom, creeA, vuA, navigateur })),
    };
  }

  function nomSauvegarde(date = new Date()) {
    const j = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return `ocrousti-donnees-${j}.tar.gz`;
  }

  async function routerAdmin(req, res, chemin) {
    const ip = adresseClient(req);

    if (req.method === 'GET' && chemin === '/api/admin/statut') {
      return envoyerJson(res, 200, { configure: Boolean(admin), version });
    }

    if (req.method === 'POST' && chemin === '/api/admin/initialiser') {
      limiteAdmin.verifier(ip);
      if (admin) throw new ErreurClient("L'administration est déjà configurée.", 409);
      const corps = await lireCorps(req);
      if (!codeInitialisation || normaliserCode(corps.code) !== normaliserCode(codeInitialisation)) {
        limiteAdmin.echec(ip);
        throw new ErreurClient("Code d'initialisation incorrect. Il est affiché dans la console du serveur.", 401);
      }
      enregistrerMotDePasse(corps.motDePasse);
      codeInitialisation = null;
      limiteAdmin.reussite(ip);
      console.log('Administration configurée.');
      return envoyerJson(res, 200, { jeton: ouvrirSessionAdmin() });
    }

    if (req.method === 'POST' && chemin === '/api/admin/connexion') {
      limiteAdmin.verifier(ip);
      const corps = await lireCorps(req);
      if (!verifierMotDePasse(corps.motDePasse)) {
        limiteAdmin.echec(ip);
        throw new ErreurClient('Mot de passe incorrect.', 401);
      }
      limiteAdmin.reussite(ip);
      return envoyerJson(res, 200, { jeton: ouvrirSessionAdmin() });
    }

    // Tout le reste exige une session administrateur.
    exigerAdmin(req);

    if (req.method === 'GET' && chemin === '/api/admin/boutiques') {
      return envoyerJson(res, 200, { version, boutiques: registre.boutiques.map(ficheComplete), heureServeur: Date.now() });
    }

    if (req.method === 'GET' && chemin === '/api/admin/sauvegarde') {
      const archive = creerArchive(dossierDonnees, 'ocrousti-donnees');
      res.writeHead(200, {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="${nomSauvegarde()}"`,
        'Cache-Control': 'no-store',
      });
      return res.end(archive);
    }

    if (req.method !== 'POST') return false;
    const corps = await lireCorps(req);

    if (chemin === '/api/admin/mot-de-passe') {
      if (!verifierMotDePasse(corps.actuel)) throw new ErreurClient('Mot de passe actuel incorrect.', 401);
      enregistrerMotDePasse(corps.nouveau);
      sessionsAdmin.clear();
      return envoyerJson(res, 200, { jeton: ouvrirSessionAdmin() });
    }

    if (chemin === '/api/admin/boutiques') {
      const nom = texte(corps.nom, 50, 'Nom de la boutique', true);
      const ville = texte(corps.ville, 50, 'Ville');
      let id = slug(nom);
      for (let n = 2; registre.boutiques.some((b) => b.id === id); n++) id = `${slug(nom)}-${n}`;
      const fiche = { id, nom, ville, code: genererCode(), creeeA: Date.now() };
      registre.boutiques.push(fiche);
      sauverRegistre();
      ouvrirBoutique(fiche);
      console.log(`Boutique créée : ${nom} (${id}).`);
      return envoyerJson(res, 200, ficheComplete(fiche));
    }

    const m = chemin.match(/^\/api\/admin\/boutiques\/([a-z0-9-]+)\/([a-z-]+)(?:\/([a-f0-9]+))?$/);
    if (!m) return false;
    const fiche = registre.boutiques.find((b) => b.id === m[1]);
    if (!fiche) throw new ErreurClient('Boutique introuvable.', 404);
    const action = m[2];

    if (action === 'modifier') {
      fiche.nom = texte(corps.nom, 50, 'Nom de la boutique', true);
      fiche.ville = texte(corps.ville, 50, 'Ville');
      sauverRegistre();
      return envoyerJson(res, 200, ficheComplete(fiche));
    }
    if (action === 'nouveau-code') {
      fiche.code = genererCode();
      sauverRegistre();
      return envoyerJson(res, 200, ficheComplete(fiche));
    }
    if (action === 'reinitialiser-pin') {
      boutiques.get(fiche.id).reinitialiserPin();
      return envoyerJson(res, 200, ficheComplete(fiche));
    }
    if (action === 'retirer-appareil' && m[3]) {
      const appareil = appareils.appareils.find((a) => a.id === m[3] && a.boutiqueId === fiche.id);
      if (!appareil) throw new ErreurClient('Appareil introuvable.', 404);
      retirerAppareil(appareil.id);
      return envoyerJson(res, 200, ficheComplete(fiche));
    }
    return false;
  }

  /* ---------- Sauvegarde automatique (chaque nuit à 3 h 30) ---------- */

  function sauvegarder() {
    try {
      fs.mkdirSync(dossierSauvegardes, { recursive: true });
      const fichier = path.join(dossierSauvegardes, nomSauvegarde());
      fs.writeFileSync(fichier + '.tmp', creerArchive(dossierDonnees, 'ocrousti-donnees'));
      fs.renameSync(fichier + '.tmp', fichier);
      const anciennes = fs.readdirSync(dossierSauvegardes).filter((f) => /^ocrousti-donnees-.*\.tar\.gz$/.test(f)).sort();
      for (const f of anciennes.slice(0, Math.max(0, anciennes.length - SAUVEGARDES_CONSERVEES))) {
        fs.unlinkSync(path.join(dossierSauvegardes, f));
      }
      console.log(`Sauvegarde enregistrée : ${fichier}`);
    } catch (e) {
      console.error('Sauvegarde impossible :', e.message);
    }
  }

  function programmerSauvegarde() {
    const maintenant = new Date();
    const prochaine = new Date(maintenant);
    prochaine.setHours(3, 30, 0, 0);
    if (prochaine <= maintenant) prochaine.setDate(prochaine.getDate() + 1);
    setTimeout(() => {
      sauvegarder();
      programmerSauvegarde();
    }, prochaine - maintenant).unref();
  }
  programmerSauvegarde();

  /* ---------- Aiguillage des requêtes ---------- */

  /**
   * Traite ce qui relève du mode en ligne.
   * Renvoie la boutique de l'appareil si la requête est pour elle, ou null si elle a déjà reçu une réponse.
   */
  async function traiter(req, res, url) {
    const chemin = url.pathname;

    // Sécurité de base pour un service exposé sur Internet.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (estHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');

    // Surveillance (ex. : service de supervision) : aucune donnée sensible.
    if (chemin === '/api/sante') {
      envoyerJson(res, 200, { ok: true, version, boutiques: registre.boutiques.length });
      return null;
    }

    if (chemin.startsWith('/api/admin/')) {
      if ((await routerAdmin(req, res, chemin)) === false) envoyerJson(res, 404, { erreur: 'Route inconnue.' });
      return null;
    }
    if (req.method === 'GET' && chemin === '/admin') {
      servirFichier(res, dossierPublic, 'admin.html');
      return null;
    }

    const appareil = appareilDe(req);

    if (chemin === '/api/appairage' && req.method === 'POST') {
      await appairer(req, res);
      return null;
    }
    if (chemin === '/api/appareil') {
      if (!appareil) envoyerJson(res, 401, { erreur: 'Appareil non appairé.', appairage: true });
      else envoyerJson(res, 200, { mode: 'en-ligne', appareil: appareil.nom, boutique: boutiques.get(appareil.boutiqueId).restaurant() });
      return null;
    }
    if (chemin === '/api/appareil/oublier' && req.method === 'POST') {
      if (appareil) retirerAppareil(appareil.id, false);
      res.setHeader('Set-Cookie', cookieAppareil(req, '', 0));
      envoyerJson(res, 200, { ok: true });
      return null;
    }
    if (req.method === 'GET' && chemin === '/appairage') {
      servirFichier(res, dossierPublic, 'appairage.html');
      return null;
    }
    if (req.method === 'GET' && FICHIERS_PUBLICS.has(chemin)) {
      servirFichier(res, dossierPublic, chemin.slice(1));
      return null;
    }

    if (!appareil) {
      if (chemin.startsWith('/api/')) {
        envoyerJson(res, 401, { erreur: 'Cet appareil doit être appairé à une boutique.', appairage: true });
      } else {
        res.writeHead(302, { Location: '/appairage', 'Cache-Control': 'no-store' });
        res.end();
      }
      return null;
    }
    // Le cookie est prolongé à chaque page ouverte : une tablette utilisée ne se désappaire jamais.
    if (req.method === 'GET' && !chemin.startsWith('/api/')) {
      res.setHeader('Set-Cookie', cookieAppareil(req, lireCookies(req)[COOKIE_APPAREIL]));
    }
    return boutiques.get(appareil.boutiqueId);
  }

  return { traiter, sauvegarder };
}

module.exports = { creerEnLigne };

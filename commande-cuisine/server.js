'use strict';

/*
 * Serveur local : demandes de la caisse vers la cuisine.
 * Aucune dépendance : Node.js (version 18 ou plus) suffit.
 *
 * - Les pages web sont servies depuis /public.
 * - Les tablettes reçoivent l'état en temps réel par Server-Sent Events (/api/events).
 * - L'état est enregistré dans data/etat.json à chaque modification.
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'etat.json');
const HISTO_FILE = path.join(DATA_DIR, 'historique.jsonl'); // une ligne par événement, pour les statistiques
const PLATS_FILE = path.join(__dirname, 'plats.json');

const NB_FAITES_CONSERVEES = 30; // demandes terminées gardées en mémoire
const QTE_MAX = 99;
const QTE_MAX_REGROUPEE = 999;
const HEARTBEAT_MS = 15000;

// Options réglables dans l'écran Réglages : interrupteurs (oui/non) ou choix parmi des valeurs.
const OPTIONS = {
  annulation: { defaut: false },
  retablir: { defaut: false },
  alerteCaisse: { defaut: false },
  relance: { defaut: false },
  ruptures: { defaut: false },
  regroupement: { defaut: false },
  delaiRelance: { defaut: 10, valeurs: [5, 10, 15] }, // minutes
};

function valeurOptionValide(cle, valeur) {
  const def = OPTIONS[cle];
  return def.valeurs ? def.valeurs.includes(valeur) : typeof valeur === 'boolean';
}

const DELAI_RETABLIR_MS = 60000; // une demande validée peut être rétablie pendant 1 minute

/* ---------- Outils ---------- */

function slug(texte) {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function aujourdhui() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const jj = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${jj}`;
}

/* ---------- État ---------- */

function chargerPlatsConfig() {
  const noms = JSON.parse(fs.readFileSync(PLATS_FILE, 'utf8'));
  if (!Array.isArray(noms)) throw new Error('plats.json doit contenir une liste de noms');
  return noms
    .map((n) => String(n).trim())
    .filter(Boolean)
    .map((nom) => ({ id: slug(nom), nom }));
}

function chargerEtat() {
  let etat = { plats: [], demandes: [], faites: [], epuises: [], prochainNumero: 1, jour: aujourdhui() };
  try {
    etat = Object.assign(etat, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('Lecture de etat.json impossible, démarrage à vide :', e.message);
  }

  // La liste des plats est gérée depuis l'écran Réglages.
  // plats.json ne sert qu'à la remplir au tout premier démarrage.
  if (!Array.isArray(etat.plats) || etat.plats.length === 0) etat.plats = chargerPlatsConfig();

  // Options : valeurs enregistrées, sinon valeur par défaut.
  const options = {};
  for (const [cle, def] of Object.entries(OPTIONS)) {
    const enregistree = (etat.options || {})[cle];
    options[cle] = valeurOptionValide(cle, enregistree) ? enregistree : def.defaut;
  }
  etat.options = options;
  return etat;
}

let etat = chargerEtat();
etat.epuises = (etat.epuises || []).filter((id) => etat.plats.some((p) => p.id === id));

function sauvegarder() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(etat, null, 2));
  fs.renameSync(tmp, STATE_FILE); // écriture atomique : pas de fichier corrompu en cas de coupure
}

function trierDemandes(liste) {
  // Urgentes d'abord (dans l'ordre où elles ont été passées en urgent), puis par ancienneté.
  return [...liste].sort((a, b) => {
    if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
    if (a.urgent) return a.urgentAt - b.urgentAt;
    return a.creeeA - b.creeeA;
  });
}

// Chaque nouveau jour : numérotation repartant à 1 et ruptures effacées.
function nouveauJourSiBesoin() {
  if (etat.jour === aujourdhui()) return;
  etat.jour = aujourdhui();
  etat.prochainNumero = 1;
  etat.epuises = [];
  sauvegarder();
}

function estEpuise(platId) {
  return etat.options.ruptures && etat.epuises.includes(platId);
}

function etatPublic() {
  nouveauJourSiBesoin();
  return {
    plats: etat.plats.map((p) => ({ ...p, epuise: estEpuise(p.id) })),
    demandes: trierDemandes(etat.demandes),
    faites: etat.faites.slice(0, 10),
    options: etat.options,
    heureServeur: Date.now(),
  };
}

/* ---------- Temps réel (SSE) ---------- */

const abonnes = new Set();

function diffuser() {
  const message = `event: etat\ndata: ${JSON.stringify(etatPublic())}\n\n`;
  for (const res of abonnes) res.write(message);
}

// Événement ponctuel (ex. : annulation) envoyé en plus de l'état complet.
function signaler(evenement, donnees) {
  const message = `event: ${evenement}\ndata: ${JSON.stringify(donnees)}\n\n`;
  for (const res of abonnes) res.write(message);
}

function modifier(fn) {
  const resultat = fn();
  sauvegarder();
  diffuser();
  return resultat;
}

setInterval(() => {
  for (const res of abonnes) res.write(`event: ping\ndata: ${Date.now()}\n\n`);
}, HEARTBEAT_MS);

/* ---------- Actions ---------- */

// Une demande = un seul plat et sa quantité (ex. : 5 Frites).
function creerDemande(corps) {
  const plat = etat.plats.find((p) => p.id === corps.platId);
  const qte = Number(corps.qte);
  if (!plat) throw new ErreurClient('Plat inconnu.');
  if (estEpuise(plat.id)) throw new ErreurClient(`${plat.nom} est épuisé.`, 409);
  if (!Number.isInteger(qte) || qte < 1 || qte > QTE_MAX) throw new ErreurClient('Quantité invalide.');

  const idClient = typeof corps.idClient === 'string' ? corps.idClient.slice(0, 64) : '';
  if (idClient) {
    // Même demande renvoyée (wifi coupé pendant l'envoi) : on ne la crée pas deux fois.
    const existante = [...etat.demandes, ...etat.faites].find(
      (d) => d.idClient === idClient || (d.idsClients || []).includes(idClient)
    );
    if (existante) return existante;
  }

  // Regroupement (option) : ajout à la demande du même plat déjà en attente, qui garde sa place.
  const enAttente = etat.options.regroupement && etat.demandes.find((d) => d.platId === plat.id);
  if (enAttente) {
    return modifier(() => {
      enAttente.qte = Math.min(QTE_MAX_REGROUPEE, enAttente.qte + qte);
      enAttente.nom = plat.nom;
      if (idClient) enAttente.idsClients = [...(enAttente.idsClients || []), idClient].slice(-50);
      if (corps.urgent === true && !enAttente.urgent) {
        enAttente.urgent = true;
        enAttente.urgentAt = Date.now();
      }
      return { ...enAttente, regroupee: true, ajout: qte };
    });
  }

  return modifier(() => {
    nouveauJourSiBesoin();
    const maintenant = Date.now();
    const urgent = corps.urgent === true;
    const demande = {
      id: `${maintenant.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      numero: etat.prochainNumero++,
      idClient,
      platId: plat.id,
      nom: plat.nom,
      qte,
      urgent,
      urgentAt: urgent ? maintenant : null,
      creeeA: maintenant,
    };
    etat.demandes.push(demande);
    return demande;
  });
}

function trouverEnAttente(id) {
  const demande = etat.demandes.find((d) => d.id === id);
  if (!demande) throw new ErreurClient('Demande introuvable ou déjà terminée.', 404);
  return demande;
}

function terminerDemande(id) {
  const demande = trouverEnAttente(id);
  const faite = modifier(() => {
    etat.demandes = etat.demandes.filter((d) => d !== demande);
    demande.faiteA = Date.now();
    etat.faites.unshift(demande);
    etat.faites = etat.faites.slice(0, NB_FAITES_CONSERVEES);
    return demande;
  });
  journaliser(faite, 'faite');
  signaler('faite', faite);
  return faite;
}

function changerUrgence(id, urgent) {
  const demande = trouverEnAttente(id);
  return modifier(() => {
    demande.urgent = urgent === true;
    demande.urgentAt = demande.urgent ? Date.now() : null;
    return demande;
  });
}

// Remet en attente une demande validée par erreur : elle retrouve sa place (même heure de création).
function retablirDemande(id) {
  if (!etat.options.retablir) throw new ErreurClient("Le rétablissement n'est pas activé dans les réglages.", 403);
  const demande = etat.faites.find((d) => d.id === id);
  if (!demande || Date.now() - demande.faiteA > DELAI_RETABLIR_MS) {
    throw new ErreurClient('Trop tard pour rétablir cette demande.', 404);
  }
  const retablie = modifier(() => {
    etat.faites = etat.faites.filter((d) => d !== demande);
    delete demande.faiteA;
    etat.demandes.push(demande);
    return demande;
  });
  journaliser(retablie, 'retablie');
  signaler('retablie', retablie);
  return retablie;
}

function annulerDemande(id) {
  if (!etat.options.annulation) throw new ErreurClient("L'annulation n'est pas activée dans les réglages.", 403);
  const demande = trouverEnAttente(id);
  const annulee = modifier(() => {
    etat.demandes = etat.demandes.filter((d) => d !== demande);
    return demande;
  });
  journaliser({ ...annulee, annuleeA: Date.now() }, 'annulee');
  signaler('annulation', annulee);
  return annulee;
}

function changerOption(cle, valeur) {
  if (!Object.hasOwn(OPTIONS, cle)) throw new ErreurClient('Option inconnue.');
  if (!valeurOptionValide(cle, valeur)) throw new ErreurClient('Valeur invalide.');
  return modifier(() => {
    etat.options[cle] = valeur;
    return etat.options;
  });
}

function changerRupture(platId, epuise) {
  if (!etat.options.ruptures) throw new ErreurClient("Les ruptures ne sont pas activées dans les réglages.", 403);
  if (!etat.plats.some((p) => p.id === platId)) throw new ErreurClient('Plat inconnu.', 404);
  return modifier(() => {
    etat.epuises = etat.epuises.filter((id) => id !== platId);
    if (epuise === true) etat.epuises.push(platId);
    return { platId, epuise: epuise === true };
  });
}

/* ---------- Historique et statistiques ---------- */

function journaliser(d, statut) {
  const ligne = {
    id: d.id,
    numero: d.numero,
    platId: d.platId,
    nom: d.nom,
    qte: d.qte,
    urgent: d.urgent,
    creeeA: d.creeeA,
    faiteA: d.faiteA || null,
    annuleeA: d.annuleeA || null,
    statut,
  };
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(HISTO_FILE, JSON.stringify(ligne) + '\n');
  } catch (e) {
    console.error("Écriture de l'historique impossible :", e.message); // ne bloque jamais le service
  }
}

function jourLocal(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Demandes de la période : le dernier événement connu de chaque demande fait foi
// (une demande rétablie puis refaite n'est comptée qu'une fois), plus celles encore en attente.
function demandesDePeriode(du, au) {
  const parId = new Map();
  let contenu = '';
  try {
    contenu = fs.readFileSync(HISTO_FILE, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  for (const ligne of contenu.split('\n')) {
    if (!ligne) continue;
    try {
      const d = JSON.parse(ligne);
      parId.set(d.id, d);
    } catch { /* ligne abîmée (coupure de courant) : ignorée */ }
  }
  for (const d of etat.demandes) parId.set(d.id, { ...d, statut: 'attente' });
  return [...parId.values()]
    .filter((d) => d.statut !== 'retablie')
    .filter((d) => {
      const j = jourLocal(d.creeeA);
      return j >= du && j <= au;
    })
    .sort((a, b) => a.creeeA - b.creeeA);
}

function periodeValide(url) {
  const du = url.searchParams.get('du');
  const au = url.searchParams.get('au');
  const format = /^\d{4}-\d{2}-\d{2}$/;
  if (!format.test(du || '') || !format.test(au || '') || du > au) throw new ErreurClient('Période invalide.');
  return { du, au };
}

function statistiques(du, au) {
  const liste = demandesDePeriode(du, au);
  const valides = liste.filter((d) => d.statut !== 'annulee');
  const faites = valides.filter((d) => d.statut === 'faite' && d.faiteA);
  const moyenne = (l) => (l.length ? Math.round(l.reduce((s, d) => s + (d.faiteA - d.creeeA), 0) / l.length) : null);

  const plats = new Map();
  for (const d of valides) {
    const p = plats.get(d.platId) || { nom: d.nom, portions: 0, demandes: 0, faites: [] };
    p.nom = d.nom; // nom le plus récent
    p.portions += d.qte;
    p.demandes += 1;
    if (d.statut === 'faite' && d.faiteA) p.faites.push(d);
    plats.set(d.platId, p);
  }

  const heures = new Array(24).fill(0);
  for (const d of valides) heures[new Date(d.creeeA).getHours()] += d.qte;

  return {
    du,
    au,
    totaux: {
      portions: valides.reduce((s, d) => s + d.qte, 0),
      demandes: valides.length,
      urgentes: valides.filter((d) => d.urgent).length,
      annulees: liste.length - valides.length,
      tempsMoyenMs: moyenne(faites),
    },
    parPlat: [...plats.values()]
      .map((p) => ({ nom: p.nom, portions: p.portions, demandes: p.demandes, tempsMoyenMs: moyenne(p.faites) }))
      .sort((a, b) => b.portions - a.portions),
    parHeure: heures.map((portions, heure) => ({ heure, portions })),
  };
}

function exportCsv(du, au) {
  const champ = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lignes = [['Date', 'Heure', 'Numéro', 'Plat', 'Quantité', 'Urgent', 'Statut', 'Temps de préparation (min)']];
  for (const d of demandesDePeriode(du, au)) {
    const c = new Date(d.creeeA);
    lignes.push([
      jourLocal(d.creeeA),
      `${String(c.getHours()).padStart(2, '0')}:${String(c.getMinutes()).padStart(2, '0')}`,
      d.numero,
      d.nom,
      d.qte,
      d.urgent ? 'oui' : 'non',
      { faite: 'faite', annulee: 'annulée', attente: 'en attente' }[d.statut] || d.statut,
      d.statut === 'faite' && d.faiteA ? ((d.faiteA - d.creeeA) / 60000).toFixed(1).replace('.', ',') : '',
    ]);
  }
  // Point-virgule et BOM : ouverture directe dans Excel en français.
  return '\ufeff' + lignes.map((l) => l.map(champ).join(';')).join('\r\n');
}

/* ---------- Code PIN des Réglages ---------- */
// Protection contre les erreurs de manipulation, pas une sécurité forte (HTTP sur le réseau local).

const PIN_PAR_DEFAUT = '1234';
const DUREE_SESSION_MS = 12 * 60 * 60 * 1000;
const ESSAIS_MAX = 5;
const BLOCAGE_MS = 30000;

const sessions = new Map(); // jeton → date d'expiration
let essaisRates = 0;
let bloqueJusqua = 0;

function hacherPin(pin, sel) {
  return crypto.scryptSync(String(pin), sel, 32).toString('hex');
}

function pinValide(pin) {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

function verifierPin(pin) {
  if (!etat.pin) return pin === PIN_PAR_DEFAUT;
  const attendu = Buffer.from(etat.pin.hash, 'hex');
  const recu = Buffer.from(hacherPin(pin, etat.pin.sel), 'hex');
  return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
}

function connexion(pin) {
  const maintenant = Date.now();
  if (maintenant < bloqueJusqua) {
    const s = Math.ceil((bloqueJusqua - maintenant) / 1000);
    throw new ErreurClient(`Trop d'essais. Réessayez dans ${s} secondes.`, 429);
  }
  if (!pinValide(pin) || !verifierPin(pin)) {
    essaisRates++;
    if (essaisRates >= ESSAIS_MAX) {
      essaisRates = 0;
      bloqueJusqua = maintenant + BLOCAGE_MS;
    }
    throw new ErreurClient('Code incorrect.', 401);
  }
  essaisRates = 0;
  for (const [j, exp] of sessions) if (exp < maintenant) sessions.delete(j);
  const jeton = crypto.randomBytes(24).toString('hex');
  sessions.set(jeton, maintenant + DUREE_SESSION_MS);
  return { jeton, pinParDefaut: !etat.pin };
}

function exigerSession(req) {
  const jeton = req.headers['x-jeton'];
  const expiration = jeton && sessions.get(jeton);
  if (!expiration || expiration < Date.now()) throw new ErreurClient('Code PIN requis.', 401);
}

function changerPin(pin) {
  if (!pinValide(pin)) throw new ErreurClient('Le code doit contenir de 4 à 8 chiffres.');
  const sel = crypto.randomBytes(16).toString('hex');
  modifier(() => {
    etat.pin = { sel, hash: hacherPin(pin, sel) };
  });
  return { ok: true };
}

const NOM_MAX = 40;

function nomPlatValide(nom, idIgnore) {
  const propre = String(nom || '').replace(/\s+/g, ' ').trim();
  if (!propre) throw new ErreurClient('Le nom du plat est vide.');
  if (propre.length > NOM_MAX) throw new ErreurClient(`Nom trop long (${NOM_MAX} caractères maximum).`);
  const doublon = etat.plats.find((p) => p.id !== idIgnore && slug(p.nom) === slug(propre));
  if (doublon) throw new ErreurClient(`« ${doublon.nom} » existe déjà.`, 409);
  return propre;
}

function trouverPlat(id) {
  const plat = etat.plats.find((p) => p.id === id);
  if (!plat) throw new ErreurClient('Plat introuvable.', 404);
  return plat;
}

function ajouterPlat(nom) {
  const propre = nomPlatValide(nom);
  let id = slug(propre) || 'plat';
  for (let n = 2; etat.plats.some((p) => p.id === id); n++) id = `${slug(propre) || 'plat'}-${n}`;
  return modifier(() => {
    const plat = { id, nom: propre };
    etat.plats.push(plat);
    return plat;
  });
}

// Renommer garde le même identifiant : l'ordre et les ruptures sont conservés.
function renommerPlat(id, nom) {
  const plat = trouverPlat(id);
  const propre = nomPlatValide(nom, id);
  return modifier(() => {
    plat.nom = propre;
    return plat;
  });
}

// Les demandes déjà envoyées gardent leur nom : elles restent affichées en cuisine.
function supprimerPlat(id) {
  const plat = trouverPlat(id);
  if (etat.plats.length === 1) throw new ErreurClient('Il faut garder au moins un plat.');
  return modifier(() => {
    etat.plats = etat.plats.filter((p) => p !== plat);
    etat.epuises = etat.epuises.filter((x) => x !== id);
    return plat;
  });
}

function changerOrdrePlats(ids) {
  if (!Array.isArray(ids)) throw new ErreurClient('Ordre invalide.');
  const parId = new Map(etat.plats.map((p) => [p.id, p]));
  const nouveau = [];
  for (const id of ids) {
    const p = parId.get(id);
    if (p && !nouveau.includes(p)) nouveau.push(p);
  }
  for (const p of etat.plats) if (!nouveau.includes(p)) nouveau.push(p);
  return modifier(() => {
    etat.plats = nouveau;
    return etat.plats;
  });
}

/* ---------- HTTP ---------- */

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

function lireCorps(req) {
  return new Promise((resolve, reject) => {
    let taille = 0;
    const morceaux = [];
    req.on('data', (m) => {
      taille += m.length;
      if (taille > 20000) {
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
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const PAGES = { '/': 'index.html', '/caisse': 'caisse.html', '/cuisine': 'cuisine.html', '/reglages': 'reglages.html' };

function servirFichier(res, chemin) {
  const relatif = PAGES[chemin] || chemin.replace(/^\/+/, '');
  const fichier = path.normalize(path.join(PUBLIC_DIR, relatif));
  if (!fichier.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(fichier, (err, contenu) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Page introuvable');
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(fichier)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(contenu);
  });
}

async function router(req, res) {
  const url = new URL(req.url, 'http://local');
  const chemin = url.pathname;

  if (req.method === 'GET' && chemin === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 2000\n\n');
    res.write(`event: etat\ndata: ${JSON.stringify(etatPublic())}\n\n`);
    abonnes.add(res);
    req.on('close', () => abonnes.delete(res));
    return;
  }

  if (req.method === 'GET' && chemin === '/api/etat') return envoyerJson(res, 200, etatPublic());

  if (req.method === 'POST' && chemin === '/api/demandes') {
    return envoyerJson(res, 201, creerDemande(await lireCorps(req)));
  }

  let m = chemin.match(/^\/api\/demandes\/([\w-]+)\/fait$/);
  if (req.method === 'POST' && m) return envoyerJson(res, 200, terminerDemande(m[1]));

  m = chemin.match(/^\/api\/demandes\/([\w-]+)\/urgent$/);
  if (req.method === 'POST' && m) {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, changerUrgence(m[1], corps.urgent));
  }

  m = chemin.match(/^\/api\/demandes\/([\w-]+)\/retablir$/);
  if (req.method === 'POST' && m) return envoyerJson(res, 200, retablirDemande(m[1]));

  m = chemin.match(/^\/api\/demandes\/([\w-]+)\/annuler$/);
  if (req.method === 'POST' && m) return envoyerJson(res, 200, annulerDemande(m[1]));

  if (req.method === 'POST' && chemin === '/api/connexion') {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, connexion(corps.pin));
  }

  // Tout ce qui modifie les réglages exige le code PIN.
  const reglage =
    chemin === '/api/options' ||
    chemin === '/api/pin' ||
    chemin === '/api/plats' ||
    /^\/api\/plats\/[\w-]+\/(renommer|supprimer)$/.test(chemin);
  if (req.method === 'POST' && reglage) exigerSession(req);

  if (req.method === 'GET' && chemin === '/api/stats') {
    exigerSession(req);
    const { du, au } = periodeValide(url);
    return envoyerJson(res, 200, statistiques(du, au));
  }

  if (req.method === 'GET' && chemin === '/api/stats/export') {
    exigerSession(req);
    const { du, au } = periodeValide(url);
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="demandes-${du}-au-${au}.csv"`,
      'Cache-Control': 'no-store',
    });
    return res.end(exportCsv(du, au));
  }

  if (req.method === 'POST' && chemin === '/api/pin') {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, changerPin(corps.pin));
  }

  if (req.method === 'POST' && chemin === '/api/options') {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, changerOption(corps.cle, corps.valeur));
  }

  m = chemin.match(/^\/api\/plats\/([\w-]+)\/rupture$/);
  if (req.method === 'POST' && m) {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, changerRupture(m[1], corps.epuise));
  }

  if (req.method === 'POST' && chemin === '/api/plats') {
    const corps = await lireCorps(req);
    return envoyerJson(res, 201, ajouterPlat(corps.nom));
  }

  m = chemin.match(/^\/api\/plats\/([\w-]+)\/renommer$/);
  if (req.method === 'POST' && m) {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, renommerPlat(m[1], corps.nom));
  }

  m = chemin.match(/^\/api\/plats\/([\w-]+)\/supprimer$/);
  if (req.method === 'POST' && m) return envoyerJson(res, 200, supprimerPlat(m[1]));

  if (req.method === 'POST' && chemin === '/api/plats/ordre') {
    const corps = await lireCorps(req);
    return envoyerJson(res, 200, changerOrdrePlats(corps.ids));
  }

  if (req.method === 'GET') return servirFichier(res, chemin);

  envoyerJson(res, 404, { erreur: 'Route inconnue.' });
}

const serveur = http.createServer((req, res) => {
  router(req, res).catch((err) => {
    if (err instanceof ErreurClient) return envoyerJson(res, err.statut, { erreur: err.message });
    console.error(err);
    envoyerJson(res, 500, { erreur: 'Erreur interne du serveur.' });
  });
});

serveur.listen(PORT, () => {
  const port = PORT === 80 ? '' : `:${PORT}`;
  console.log(`Serveur démarré sur le port ${PORT}`);
  console.log(`  Caisse   : http://<adresse-du-pc>${port}/caisse`);
  console.log(`  Cuisine  : http://<adresse-du-pc>${port}/cuisine`);
  console.log(`  Réglages : http://<adresse-du-pc>${port}/reglages`);
});

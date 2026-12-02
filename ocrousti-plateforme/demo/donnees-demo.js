'use strict';

/*
 * Génère un jeu de données FICTIVES pour présenter la plateforme :
 * 5 semaines d'historique (prévision et statistiques remplies), des demandes en cours,
 * des bacs en vitrine, des ruptures, deux friteuses et une consigne.
 * Les dates sont calculées à partir du moment du lancement.
 */

const fs = require('fs');
const path = require('path');

const slug = (n) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const jourLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function generer(dossier) {
  const racine = path.join(__dirname, '..');
  const maintenant = Date.now();
  const auj = new Date();
  const ecrire = (fichier, contenu) => {
    fs.mkdirSync(path.dirname(path.join(dossier, fichier)), { recursive: true });
    fs.writeFileSync(path.join(dossier, fichier), contenu);
  };
  const json = (fichier, objet) => ecrire(fichier, JSON.stringify(objet, null, 2));
  const lignes = (fichier, liste) => ecrire(fichier, liste.map((l) => JSON.stringify(l)).join('\n') + '\n');

  // Tirages pseudo-aléatoires reproductibles.
  let graine = 7;
  const alea = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
  const tirer = (moyenne) => Math.max(0, Math.round(moyenne * (0.85 + alea() * 0.3)));

  const coefJour = [1.3, 0.8, 0.85, 0.9, 1.0, 1.35, 1.5]; // dimanche → samedi
  const heures = [[11, 0.1], [12, 0.3], [13, 0.18], [14, 0.05], [17, 0.04], [18, 0.08], [19, 0.15], [20, 0.1]];
  const vitrine = { 'Cuisses braisées': 14, 'Pilons braisés': 10, Tenders: 12, 'Ailes de poulet': 6, 'Blanc de poulet': 5, 'Poulet entier': 4, Nems: 4, Bricks: 3, Alloco: 5 };
  const cuisine = { Frites: 60, 'Riz Tasty Thaï': 30, 'Riz Oriental': 28, 'Pâtes Cremo': 22, 'Patates sautées': 18, 'Riz Tasty Curry': 15, Allocos: 10 };

  // Noms des plats tels que définis dans l'application (ex. : en plusieurs langues).
  const nomsPlats = new Map(
    JSON.parse(fs.readFileSync(path.join(racine, 'apps/cuisine/plats-par-defaut.json'), 'utf8')).map((nom) => [slug(nom), nom])
  );

  /* ---------- Historique de 5 semaines ---------- */
  const histoVitrine = [];
  const histoCuisine = [];
  let n = 0;
  for (let k = 35; k >= 1; k--) {
    const d = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - k);
    const c = coefJour[d.getDay()];
    for (const [nom, moy] of Object.entries(vitrine)) {
      for (const [h, part] of heures) {
        for (let i = 0; i < tirer(moy * c * part); i++) {
          const misA = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, Math.floor(alea() * 60)).getTime();
          const jete = alea() < 0.08;
          histoVitrine.push({ id: `v${n++}`, produitId: slug(nom), nom, misA, finA: misA + (jete ? 65 : 40) * 60000, delaiMin: 60, depasse: jete, statut: jete ? 'jete' : 'vendu' });
        }
      }
    }
    let numero = 1;
    for (const [nom, moy] of Object.entries(cuisine)) {
      for (const [h, part] of heures) {
        let reste = tirer(moy * c * part);
        while (reste > 0) {
          const qte = Math.min(reste, [2, 3, 5, 5, 10][Math.floor(alea() * 5)]);
          reste -= qte;
          const creeeA = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, Math.floor(alea() * 60)).getTime();
          histoCuisine.push({
            id: `c${n++}`, numero: numero++, platId: slug(nom), nom: nomsPlats.get(slug(nom)) || nom, qte, urgent: alea() < 0.12,
            creeeA, faiteA: creeeA + (3 + alea() * 6) * 60000, annuleeA: null, statut: 'faite',
          });
        }
      }
    }
  }
  lignes('vitrine/historique.jsonl', histoVitrine);
  lignes('cuisine/historique.jsonl', histoCuisine);

  /* ---------- Situation « en plein service » ---------- */
  const jour = jourLocal(auj);
  const plats = JSON.parse(fs.readFileSync(path.join(racine, 'apps/cuisine/plats-par-defaut.json'), 'utf8')).map((nom) => ({ id: slug(nom), nom }));
  const nomPlat = (id) => plats.find((p) => p.id === id).nom;
  const demande = (numero, platId, qte, minutes, urgent = false) => ({
    id: `demo${numero}`, numero, idClient: '', platId, nom: nomPlat(platId), qte, urgent,
    urgentAt: urgent ? maintenant - 30000 : null, creeeA: maintenant - minutes * 60000,
  });
  json('cuisine/etat.json', {
    plats,
    demandes: [demande(41, 'frites', 10, 11.5), demande(43, 'patates-sautees', 5, 6.2), demande(44, 'riz-tasty-thai', 3, 2.3), demande(45, 'riz-oriental', 4, 0.7, true), demande(46, 'pates-cremo', 2, 0.2)],
    faites: [],
    epuises: ['allocos'],
    prochainNumero: 47,
    jour,
    options: { annulation: true, retablir: true, alerteCaisse: true, relance: false, delaiRelance: 10, ruptures: true, regroupement: false },
  });

  const produits = JSON.parse(fs.readFileSync(path.join(racine, 'apps/vitrine/produits-par-defaut.json'), 'utf8'))
    .map((nom) => ({ id: slug(nom), nom, delaiMin: 60, delaiExemple: true }));
  const bac = (i, id, minutes) => ({ id: `b${i}`, idClient: '', produitId: id, nom: produits.find((p) => p.id === id).nom, misA: maintenant - minutes * 60000, delaiMin: 60 });
  json('vitrine/etat.json', { produits, bacs: [bac(1, 'cuisses-braisees', 12), bac(2, 'tenders', 52), bac(3, 'pilons-braises', 64)], epuises: ['tenders'], jour });

  const j = 24 * 3600 * 1000;
  json('huile/etat.json', {
    friteuses: [
      { id: 'friteuse-1', nom: 'Friteuse 1', seuilJours: 7, seuilExemple: true, dernierChangement: maintenant - 8 * j },
      { id: 'friteuse-2', nom: 'Friteuse 2', seuilJours: 7, seuilExemple: true, dernierChangement: maintenant - 2 * j },
    ],
  });
  lignes('huile/historique.jsonl', [
    { friteuseId: 'friteuse-2', nom: 'Friteuse 2', changeA: maintenant - 9 * j },
    { friteuseId: 'friteuse-1', nom: 'Friteuse 1', changeA: maintenant - 8 * j },
    { friteuseId: 'friteuse-2', nom: 'Friteuse 2', changeA: maintenant - 2 * j },
  ]);

  json('consignes/etat.json', { message: 'Livraison de poulet à 15 h : prévoir de la place en chambre froide.', misA: maintenant, jour, effacerLendemain: true });

  // Code PIN par défaut (1234) ; « Démonstration » rappelle que les données sont fictives.
  json('plateforme.json', { restaurant: { nom: "O'Crousti Poulet", ville: 'Démonstration' }, applications: {}, pin: null });

  return { bacs: histoVitrine.length, demandes: histoCuisine.length };
}

module.exports = { generer };

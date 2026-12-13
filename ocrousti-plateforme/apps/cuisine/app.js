'use strict';

/*
 * Application « Demandes cuisine » : la caisse envoie une demande (un plat, une quantité),
 * la cuisine la voit dans une liste d'attente et la valide avec FAIT.
 *
 * Données (data/cuisine/) :
 *   - etat.json        : plats, demandes en attente, options, ruptures ;
 *   - historique.jsonl : une ligne par demande terminée ou annulée (statistiques).
 */

const fs = require('fs');
const path = require('path');
const Unites = require('./public/unites.js');

const NB_FAITES_CONSERVEES = 30;
const FACTEUR_REGROUPEMENT = 10; // une demande regroupée peut atteindre 10 fois le maximum d'une demande
// Version de la carte par défaut : à chaque nouvelle version, les plats manquants sont ajoutés aux boutiques.
const VERSION_CARTE = 3;
const DELAI_RETABLIR_MS = 60000; // une demande validée peut être rétablie pendant 1 minute
const NOM_MAX = 40;
// Nom affiché seulement sur l'écran cuisine, par exemple en plusieurs langues (« Frites - بطاطس مقلية - ফ্রাই »).
const NOM_CUISINE_MAX = 80;

// Options réglables : interrupteurs (oui/non) ou choix parmi des valeurs.
const OPTIONS = {
  annulation: { defaut: false },
  retablir: { defaut: false },
  alerteCaisse: { defaut: false },
  relance: { defaut: false },
  ruptures: { defaut: false },
  regroupement: { defaut: false },
  vu: { defaut: true },
  delaiRelance: { defaut: 10, valeurs: [5, 10, 15] }, // minutes
};

const valeurOptionValide = (cle, valeur) =>
  OPTIONS[cle].valeurs ? OPTIONS[cle].valeurs.includes(valeur) : typeof valeur === 'boolean';

function slug(texte) {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function jourLocal(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

module.exports = {
  id: 'cuisine',
  nom: 'Demandes cuisine',
  description: 'La caisse demande des plats à la cuisine, qui les valide une fois prêts.',
  ordre: 10,
  // Boutons affichés sur le portail d'accueil.
  entrees: [
    { chemin: '/caisse', libelle: 'Caisse' },
    { chemin: '/cuisine', libelle: 'Cuisine' },
  ],
  // Pages de l'application (fichiers du dossier public/).
  pages: {
    '/caisse': 'caisse.html',
    '/cuisine': 'cuisine.html',
    '/reglages/cuisine': 'reglages.html',
  },
  reglages: '/reglages/cuisine',
  // Alertes sonores, réglables par le gérant dans les Réglages généraux.
  alertes: [
    { id: 'nouvelle', nom: 'Nouvelle demande', ecran: 'Cuisine', son: 'poulet' },
    { id: 'urgente', nom: 'Demande urgente', ecran: 'Cuisine', son: 'alarme' },
    { id: 'relance', nom: 'Demande en retard (relance)', ecran: 'Cuisine', son: 'sirene' },
    { id: 'annulation', nom: 'Demande annulée', ecran: 'Cuisine', son: 'descendant' },
    { id: 'faite', nom: 'Plat prêt (si activé)', ecran: 'Caisse', son: 'validation' },
  ],

  demarrer(ctx) {
    const { stockage, ErreurClient } = ctx;

    /* ---------- État ---------- */

    function platsParDefaut() {
      // Chaque entrée : un nom simple, ou { nom, cuisine } avec le nom affiché en cuisine.
      const entrees = JSON.parse(fs.readFileSync(path.join(ctx.dossierApp, 'plats-par-defaut.json'), 'utf8'));
      return entrees
        .map((e) => (typeof e === 'string' ? { nom: e } : e))
        .map((e) => ({ nom: String(e.nom || '').trim(), nomCuisine: String(e.cuisine || '').trim(), unite: e.unite, reconnu: e.reconnu }))
        .filter((e) => e.nom)
        .map((e) => ({
          id: slug(e.nom),
          nom: e.nom,
          nomCuisine: e.nomCuisine,
          unite: Unites.UNITES_PLAT[e.unite] ? e.unite : Unites.uniteParDefaut(e.nom),
          // Mots qui désignent le même plat s'il a déjà été créé sous un autre nom (non enregistré).
          reconnu: e.reconnu ? new RegExp(e.reconnu) : null,
        }));
    }

    // « Allocos » et « Alloco » désignent le même plat.
    const memePlat = (a, b) => slug(a).replace(/s\b/g, '') === slug(b).replace(/s\b/g, '');

    const etat = Object.assign(
      { plats: [], demandes: [], faites: [], epuises: [], prochainNumero: 1, jour: jourLocal() },
      stockage.lireJson('etat.json', {})
    );
    // La liste des plats se gère dans les Réglages ; le fichier par défaut ne sert qu'au premier démarrage.
    if (!Array.isArray(etat.plats) || etat.plats.length === 0) {
      etat.plats = platsParDefaut().map(({ reconnu, ...p }) => p);
      etat.versionCarte = VERSION_CARTE;
    }
    // Plats créés avant les unités : unité devinée d'après le nom (modifiable dans les Réglages).
    for (const p of etat.plats) if (!Unites.UNITES_PLAT[p.unite]) p.unite = Unites.uniteParDefaut(p.nom);
    // Nouvelle carte par défaut : ajout des plats manquants, une seule fois (un plat supprimé ne revient pas).
    if ((etat.versionCarte || 1) < VERSION_CARTE) {
      for (const { reconnu, ...p } of platsParDefaut()) {
        if (etat.plats.some((x) => x.id === p.id || memePlat(x.nom, p.nom) || (reconnu && reconnu.test(slug(x.nom))))) continue;
        etat.plats.push(p);
      }
      etat.versionCarte = VERSION_CARTE;
    }
    const options = {};
    for (const [cle, def] of Object.entries(OPTIONS)) {
      const enregistree = (etat.options || {})[cle];
      options[cle] = valeurOptionValide(cle, enregistree) ? enregistree : def.defaut;
    }
    etat.options = options;
    etat.epuises = (etat.epuises || []).filter((id) => etat.plats.some((p) => p.id === id));

    const sauvegarder = () => stockage.ecrireJson('etat.json', etat);
    sauvegarder();

    function modifier(fn) {
      const resultat = fn();
      sauvegarder();
      ctx.publierEtat();
      return resultat;
    }

    // Chaque nouveau jour : numérotation repartant à 1 et ruptures effacées.
    function nouveauJourSiBesoin() {
      if (etat.jour === jourLocal()) return;
      etat.jour = jourLocal();
      etat.prochainNumero = 1;
      etat.epuises = [];
      sauvegarder();
    }

    const estEpuise = (platId) => etat.options.ruptures && etat.epuises.includes(platId);

    // Urgentes d'abord (dans l'ordre où elles ont été passées en urgent), puis par ancienneté.
    const trierDemandes = (liste) =>
      [...liste].sort((a, b) => {
        if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
        if (a.urgent) return a.urgentAt - b.urgentAt;
        return a.creeeA - b.creeeA;
      });

    function etatPublic() {
      nouveauJourSiBesoin();
      return {
        plats: etat.plats.map((p) => ({ ...p, epuise: estEpuise(p.id) })),
        demandes: trierDemandes(etat.demandes),
        faites: etat.faites.slice(0, 10),
        options: etat.options,
      };
    }

    /* ---------- Historique ---------- */

    function journaliser(d, statut) {
      stockage.ajouterLigne('historique.jsonl', {
        id: d.id,
        numero: d.numero,
        platId: d.platId,
        nom: d.nom,
        qte: d.qte,
        mesure: d.mesure || 'portion',
        complement: d.complement || null,
        urgent: d.urgent,
        creeeA: d.creeeA,
        faiteA: d.faiteA || null,
        annuleeA: d.annuleeA || null,
        statut,
      });
    }

    /* ---------- Demandes ---------- */

    // Une demande = un seul plat, sa quantité et son unité (ex. : 5 Frites, 1½ grille de Cuisses).
    function creerDemande(corps) {
      const plat = etat.plats.find((p) => p.id === corps.platId);
      const qte = Number(corps.qte);
      if (!plat) throw new ErreurClient('Plat inconnu.');
      if (estEpuise(plat.id)) throw new ErreurClient(`${plat.nom} est épuisé.`, 409);
      const mesures = Unites.mesuresDuPlat(plat);
      const mesure = mesures.includes(corps.mesure) ? corps.mesure : mesures[0];
      if (!Unites.quantiteValide(mesure, qte)) {
        const m = Unites.MESURES[mesure];
        throw new ErreurClient(m.pas === 1 ? 'Quantité invalide.' : `Quantité invalide : par ${Unites.nombre(m.pas)} (${m.rapides.slice(0, 3).map(Unites.nombre).join(', ')}…).`);
      }

      /*
       * Grille partagée : une quantité en « et demi » (½, 1½…) peut être complétée par ½ grille
       * d'un autre plat (½ Cuisses + ½ Ailes). La cuisine prépare l'ensemble : une seule carte, un seul FAIT.
       */
      let complement = null;
      if (corps.complement) {
        const autre = etat.plats.find((p) => p.id === corps.complement);
        if (mesure !== 'grille' || Math.abs((qte % 1) - 0.5) > 1e-9) {
          throw new ErreurClient('Le complément ne sert qu\'à finir une grille entamée (½, 1½…).');
        }
        if (!autre || autre.id === plat.id || !Unites.mesuresDuPlat(autre).includes('grille')) {
          throw new ErreurClient('Complément de grille invalide.');
        }
        if (estEpuise(autre.id)) throw new ErreurClient(`${autre.nom} est épuisé.`, 409);
        complement = { platId: autre.id, nom: autre.nom };
      }

      const idClient = typeof corps.idClient === 'string' ? corps.idClient.slice(0, 64) : '';
      if (idClient) {
        // Même demande renvoyée (wifi coupé pendant l'envoi) : on ne la crée pas deux fois.
        const existante = [...etat.demandes, ...etat.faites].find(
          (d) => d.idClient === idClient || (d.idsClients || []).includes(idClient)
        );
        if (existante) return existante;
      }

      // Regroupement (option) : ajout à la demande du même plat déjà en attente, qui garde sa place.
      // Une grille partagée n'est jamais regroupée : elle se prépare telle quelle.
      const enAttente = etat.options.regroupement && !complement
        && etat.demandes.find((d) => d.platId === plat.id && (d.mesure || 'portion') === mesure && !d.complement);
      if (enAttente) {
        return modifier(() => {
          enAttente.qte = Math.min(Unites.MESURES[mesure].max * FACTEUR_REGROUPEMENT, enAttente.qte + qte);
          enAttente.nom = plat.nom;
          enAttente.vuA = null; // la quantité a changé : la cuisine doit la revoir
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
          mesure,
          complement,
          urgent,
          urgentAt: urgent ? maintenant : null,
          vuA: null,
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
      ctx.signaler('faite', faite);
      return faite;
    }

    // « VU » : la cuisine confirme à la caisse qu'elle a pris la demande en compte.
    function marquerVue(id) {
      const demande = trouverEnAttente(id);
      if (demande.vuA) return demande;
      return modifier(() => {
        demande.vuA = Date.now();
        return demande;
      });
    }

    function changerUrgence(id, urgent) {
      const demande = trouverEnAttente(id);
      return modifier(() => {
        const devientUrgente = urgent === true && !demande.urgent;
        demande.urgent = urgent === true;
        demande.urgentAt = demande.urgent ? Date.now() : null;
        if (devientUrgente) demande.vuA = null; // l'urgence doit, elle aussi, être vue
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
      ctx.signaler('retablie', retablie);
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
      ctx.signaler('annulation', annulee);
      return annulee;
    }

    /* ---------- Options et ruptures ---------- */

    function changerOption(cle, valeur) {
      if (!Object.hasOwn(OPTIONS, cle)) throw new ErreurClient('Option inconnue.');
      if (!valeurOptionValide(cle, valeur)) throw new ErreurClient('Valeur invalide.');
      return modifier(() => {
        etat.options[cle] = valeur;
        return etat.options;
      });
    }

    function changerRupture(platId, epuise) {
      if (!etat.options.ruptures) throw new ErreurClient('Les ruptures ne sont pas activées dans les réglages.', 403);
      if (!etat.plats.some((p) => p.id === platId)) throw new ErreurClient('Plat inconnu.', 404);
      return modifier(() => {
        etat.epuises = etat.epuises.filter((id) => id !== platId);
        if (epuise === true) etat.epuises.push(platId);
        return { platId, epuise: epuise === true };
      });
    }

    /* ---------- Plats ---------- */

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

    // Nom affiché en cuisine : facultatif (vide = le nom normal est utilisé).
    function nomCuisineValide(valeur) {
      const propre = String(valeur || '').replace(/\s+/g, ' ').trim();
      if (propre.length > NOM_CUISINE_MAX) throw new ErreurClient(`Nom en cuisine trop long (${NOM_CUISINE_MAX} caractères maximum).`);
      return propre;
    }

    const uniteValide = (unite, nom) => (Unites.UNITES_PLAT[unite] ? unite : Unites.uniteParDefaut(nom));

    function ajouterPlat(nom, nomCuisine, unite) {
      const propre = nomPlatValide(nom);
      const enCuisine = nomCuisineValide(nomCuisine);
      let id = slug(propre) || 'plat';
      for (let n = 2; etat.plats.some((p) => p.id === id); n++) id = `${slug(propre) || 'plat'}-${n}`;
      return modifier(() => {
        const plat = { id, nom: propre, nomCuisine: enCuisine, unite: uniteValide(unite, propre) };
        etat.plats.push(plat);
        return plat;
      });
    }

    // Renommer garde le même identifiant : l'ordre et les ruptures sont conservés.
    function renommerPlat(id, nom, nomCuisine, unite) {
      const plat = trouverPlat(id);
      const propre = nomPlatValide(nom, id);
      const enCuisine = nomCuisineValide(nomCuisine);
      return modifier(() => {
        plat.nom = propre;
        plat.nomCuisine = enCuisine;
        if (unite !== undefined) plat.unite = uniteValide(unite, propre);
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

    /* ---------- Statistiques ---------- */

    // Le dernier événement connu de chaque demande fait foi (une demande rétablie puis refaite
    // n'est comptée qu'une fois), plus celles encore en attente.
    function demandesDePeriode(du, au) {
      const parId = new Map();
      for (const d of stockage.lireLignes('historique.jsonl')) parId.set(d.id, d);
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
        const mesure = d.mesure || 'portion';
        const cle = `${d.platId}|${mesure}`;
        const libelleMesure = { grille: ' (grilles)', paquet: ' (paquets)', unite: ' (unités)' }[mesure] || '';
        const p = plats.get(cle) || { nom: d.nom, portions: 0, demandes: 0, faites: [] };
        p.nom = d.nom + libelleMesure;
        p.portions += d.qte;
        p.demandes += 1;
        if (d.statut === 'faite' && d.faiteA) p.faites.push(d);
        plats.set(cle, p);
        // Grille partagée : ½ grille du plat de complément (sans compter une demande de plus).
        if (d.complement) {
          const cleC = `${d.complement.platId}|grille`;
          const c = plats.get(cleC) || { nom: `${d.complement.nom} (grilles)`, portions: 0, demandes: 0, faites: [] };
          c.portions += 0.5;
          plats.set(cleC, c);
        }
      }

      const quantite = (d) => d.qte + (d.complement ? 0.5 : 0);
      const heures = new Array(24).fill(0);
      for (const d of valides) heures[new Date(d.creeeA).getHours()] += quantite(d);

      return {
        du,
        au,
        totaux: {
          portions: valides.reduce((s, d) => s + quantite(d), 0),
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
      const lignes = [['Date', 'Heure', 'Numéro', 'Plat', 'Quantité', 'Unité', 'Complément (½ grille)', 'Urgent', 'Statut', 'Temps de préparation (min)']];
      for (const d of demandesDePeriode(du, au)) {
        const c = new Date(d.creeeA);
        lignes.push([
          jourLocal(d.creeeA),
          `${String(c.getHours()).padStart(2, '0')}:${String(c.getMinutes()).padStart(2, '0')}`,
          d.numero,
          d.nom,
          String(d.qte).replace('.', ','),
          { grille: 'grille', paquet: 'paquet', unite: 'unité', piece: 'pièce' }[d.mesure] || 'portion',
          d.complement ? d.complement.nom : '',
          d.urgent ? 'oui' : 'non',
          { faite: 'faite', annulee: 'annulée', attente: 'en attente' }[d.statut] || d.statut,
          d.statut === 'faite' && d.faiteA ? ((d.faiteA - d.creeeA) / 60000).toFixed(1).replace('.', ',') : '',
        ]);
      }
      // Point-virgule et BOM : ouverture directe dans Excel en français.
      return '﻿' + lignes.map((l) => l.map(champ).join(';')).join('\r\n');
    }

    /* ---------- Routes : /api/cuisine/... ---------- */

    // Mise en service : demandes et statistiques d'essai effacées, plats et options gardés.
    function viderActivite() {
      modifier(() => {
        etat.demandes = [];
        etat.faites = [];
        etat.epuises = [];
        etat.prochainNumero = 1;
      });
      stockage.effacer('historique.jsonl');
    }

    return {
      viderActivite,
      etat: etatPublic,
      routes: [
        // Caisse et cuisine (sans code PIN)
        { methode: 'POST', chemin: '/demandes', statut: 201, gestion: ({ corps }) => creerDemande(corps) },
        { methode: 'POST', chemin: '/demandes/:id/fait', gestion: ({ params }) => terminerDemande(params.id) },
        { methode: 'POST', chemin: '/demandes/:id/vu', gestion: ({ params }) => marquerVue(params.id) },
        { methode: 'POST', chemin: '/demandes/:id/urgent', gestion: ({ params, corps }) => changerUrgence(params.id, corps.urgent) },
        { methode: 'POST', chemin: '/demandes/:id/retablir', gestion: ({ params }) => retablirDemande(params.id) },
        { methode: 'POST', chemin: '/demandes/:id/annuler', gestion: ({ params }) => annulerDemande(params.id) },
        { methode: 'POST', chemin: '/plats/ordre', gestion: ({ corps }) => changerOrdrePlats(corps.ids) },
        { methode: 'POST', chemin: '/plats/:id/rupture', gestion: ({ params, corps }) => changerRupture(params.id, corps.epuise) },

        // Réglages (code PIN exigé)
        { methode: 'POST', chemin: '/options', protege: true, gestion: ({ corps }) => changerOption(corps.cle, corps.valeur) },
        { methode: 'POST', chemin: '/plats', protege: true, statut: 201, gestion: ({ corps }) => ajouterPlat(corps.nom, corps.nomCuisine, corps.unite) },
        { methode: 'POST', chemin: '/plats/:id/renommer', protege: true, gestion: ({ params, corps }) => renommerPlat(params.id, corps.nom, corps.nomCuisine, corps.unite) },
        { methode: 'POST', chemin: '/plats/:id/supprimer', protege: true, gestion: ({ params }) => supprimerPlat(params.id) },
        {
          methode: 'GET',
          chemin: '/stats',
          protege: true,
          gestion: ({ url }) => {
            const { du, au } = periodeValide(url);
            return statistiques(du, au);
          },
        },
        {
          methode: 'GET',
          chemin: '/stats/export',
          protege: true,
          gestion: ({ url, res }) => {
            const { du, au } = periodeValide(url);
            res.writeHead(200, {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': `attachment; filename="demandes-${du}-au-${au}.csv"`,
              'Cache-Control': 'no-store',
            });
            res.end(exportCsv(du, au));
          },
        },
      ],
    };
  },
};

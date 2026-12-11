'use strict';

/*
 * Application « Minuteurs de vitrine » : chaque bac mis en vitrine démarre un minuteur.
 * À la fin du délai de maintien (réglé par le gérant, produit par produit), le bac passe en alerte.
 * Le bac est ensuite déclaré « vendu » ou « jeté » : l'historique sert aux pertes et à la prévision.
 *
 * Données (data/vitrine/) :
 *   - etat.json        : produits et délais, bacs en vitrine, ruptures du jour ;
 *   - historique.jsonl : une ligne par bac terminé (vendu ou jeté).
 */

const fs = require('fs');
const path = require('path');

// Valeur d'EXEMPLE pour la démonstration : ce n'est pas une norme. Le gérant règle chaque délai
// selon son plan de maîtrise sanitaire ; tant qu'il ne l'a pas fait, l'écran l'indique.
const DELAI_EXEMPLE_MIN = 60;
const DELAI_MIN = 5;
const DELAI_MAX = 600;
const NOM_MAX = 40;
const BACS_MAX = 60;
const QTE_MAX = 500; // pièces dans un bac

// Nombre de pièces facultatif : null = bac « sans compter ».
function quantiteValide(valeur, max = QTE_MAX, min = 1) {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  const q = Number(valeur);
  if (!Number.isInteger(q) || q < min || q > max) throw new Error(`Quantité entre ${min} et ${max}.`);
  return q;
}

function slug(texte) {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Même produit sous deux noms proches : « Cuisses » / « Cuisses braisées », « Alloco » / « Allocos ».
function racine(nom) {
  return slug(nom)
    .split('-')
    .map((m) => m.replace(/s$/, ''))
    .join('-');
}
function memeProduit(a, b) {
  const ra = racine(a);
  const rb = racine(b);
  return ra === rb || ra.startsWith(`${rb}-`) || rb.startsWith(`${ra}-`);
}

// Version de la liste des produits : à la version 2, les plats de la carte sont ajoutés une fois.
const VERSION_PRODUITS = 2;

function jourLocal(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

module.exports = {
  id: 'vitrine',
  nom: 'Minuteurs de vitrine',
  description: 'Un minuteur par bac en vitrine, une alerte à la fin du délai de maintien, le suivi des pertes.',
  ordre: 20,
  entrees: [{ chemin: '/vitrine', libelle: 'Vitrine' }],
  pages: {
    '/vitrine': 'vitrine.html',
    '/reglages/vitrine': 'reglages.html',
  },
  reglages: '/reglages/vitrine',
  // Alerte sonore, réglable par le gérant dans les Réglages généraux.
  alertes: [{ id: 'bac-depasse', nom: 'Bac dépassé', ecran: 'Vitrine', son: 'sirene' }],

  demarrer(ctx) {
    const { stockage, ErreurClient } = ctx;

    function produitsParDefaut() {
      const noms = JSON.parse(fs.readFileSync(path.join(ctx.dossierApp, 'produits-par-defaut.json'), 'utf8'));
      return noms.map((nom) => ({ id: slug(nom), nom, delaiMin: DELAI_EXEMPLE_MIN, delaiExemple: true }));
    }

    const etat = Object.assign({ produits: [], bacs: [], epuises: [], jour: jourLocal() }, stockage.lireJson('etat.json', {}));
    if (!Array.isArray(etat.produits) || etat.produits.length === 0) etat.produits = produitsParDefaut();

    const sauvegarder = () => stockage.ecrireJson('etat.json', etat);

    // Plats de la carte (Demandes cuisine) ; à défaut, la carte par défaut.
    function platsDeLaCarte() {
      const cuisine = ctx.lireDonneesDe('cuisine').lireJson('etat.json', {});
      if (Array.isArray(cuisine.plats) && cuisine.plats.length) return cuisine.plats.map((p) => p.nom);
      try {
        const defaut = JSON.parse(fs.readFileSync(path.join(ctx.dossierApp, '..', 'cuisine', 'plats-par-defaut.json'), 'utf8'));
        return defaut.map((p) => (typeof p === 'string' ? p : p.nom));
      } catch {
        return [];
      }
    }

    // Ajoute à la vitrine les plats de la carte qui n'y sont pas (délai d'exemple, à régler).
    function completerAvecCarte() {
      const ajoutes = [];
      for (const nom of platsDeLaCarte()) {
        if (!nom || etat.produits.some((p) => memeProduit(p.nom, nom))) continue;
        let id = slug(nom) || 'produit';
        for (let n = 2; etat.produits.some((p) => p.id === id); n++) id = `${slug(nom) || 'produit'}-${n}`;
        etat.produits.push({ id, nom: nom.slice(0, NOM_MAX), delaiMin: DELAI_EXEMPLE_MIN, delaiExemple: true });
        ajoutes.push(nom);
      }
      return ajoutes;
    }

    if ((etat.versionProduits || 1) < VERSION_PRODUITS) {
      const ajoutes = completerAvecCarte();
      etat.versionProduits = VERSION_PRODUITS;
      if (ajoutes.length) console.log(`Vitrine : plats de la carte ajoutés (${ajoutes.join(', ')}).`);
    }
    sauvegarder();

    function modifier(fn) {
      const r = fn();
      sauvegarder();
      ctx.publierEtat();
      return r;
    }

    // Les ruptures s'effacent chaque jour (comme dans Demandes cuisine).
    function nouveauJourSiBesoin() {
      if (etat.jour === jourLocal()) return;
      etat.jour = jourLocal();
      etat.epuises = [];
      sauvegarder();
    }

    function etatPublic() {
      nouveauJourSiBesoin();
      return {
        produits: etat.produits.map((p) => ({ ...p, epuise: etat.epuises.includes(p.id) })),
        // Le bac qui arrive à échéance le premier est en tête.
        bacs: [...etat.bacs].sort((a, b) => a.misA + a.delaiMin * 60000 - (b.misA + b.delaiMin * 60000)),
      };
    }

    const trouverProduit = (id) => {
      const p = etat.produits.find((x) => x.id === id);
      if (!p) throw new ErreurClient('Produit introuvable.', 404);
      return p;
    };

    /* ---------- Bacs ---------- */

    function nouveauBac(corps) {
      const produit = trouverProduit(corps.produitId);
      const idClient = typeof corps.idClient === 'string' ? corps.idClient.slice(0, 64) : '';
      // Même appui renvoyé après une coupure du Wi-Fi : pas de doublon.
      const existant = idClient && etat.bacs.find((b) => b.idClient === idClient);
      if (existant) return existant;
      if (etat.bacs.length >= BACS_MAX) throw new ErreurClient('Trop de bacs en vitrine.');
      let quantite;
      try {
        quantite = quantiteValide(corps.quantite);
      } catch (e) {
        throw new ErreurClient(e.message);
      }
      return modifier(() => {
        const maintenant = Date.now();
        const bac = {
          id: `${maintenant.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          idClient,
          produitId: produit.id,
          nom: produit.nom,
          misA: maintenant,
          delaiMin: produit.delaiMin,
          quantite,
        };
        etat.bacs.push(bac);
        // Remettre un bac en vitrine signifie que le produit est de nouveau disponible.
        etat.epuises = etat.epuises.filter((x) => x !== produit.id);
        return bac;
      });
    }

    /*
     * Retrait d'un bac. Bac compté : « jetes » pièces jetées, le reste est vendu
     * (15 tenders, 6 jetés → 9 vendus). Statut : vendu, jete ou partiel.
     */
    function terminerBac(id, statut, jetesDemandes) {
      const bac = etat.bacs.find((b) => b.id === id);
      if (!bac) throw new ErreurClient('Ce bac a déjà été retiré.', 404);
      let piecesJetees = null;
      let piecesVendues = null;
      if (bac.quantite) {
        if (jetesDemandes === undefined) piecesJetees = statut === 'jete' ? bac.quantite : 0;
        else {
          try {
            piecesJetees = quantiteValide(jetesDemandes, bac.quantite, 0);
          } catch {
            throw new ErreurClient(`Pièces jetées : entre 0 et ${bac.quantite}.`);
          }
          if (piecesJetees === null) throw new ErreurClient('Indiquez le nombre de pièces jetées.');
        }
        piecesVendues = bac.quantite - piecesJetees;
        statut = piecesJetees === 0 ? 'vendu' : piecesVendues === 0 ? 'jete' : 'partiel';
      } else if (jetesDemandes !== undefined) {
        throw new ErreurClient("Ce bac n'a pas de quantité : choisissez Vendu ou Jeté.");
      }
      const fini = modifier(() => {
        etat.bacs = etat.bacs.filter((b) => b !== bac);
        return { ...bac, finA: Date.now(), statut, piecesVendues, piecesJetees };
      });
      stockage.ajouterLigne('historique.jsonl', {
        id: fini.id,
        produitId: fini.produitId,
        nom: fini.nom,
        misA: fini.misA,
        finA: fini.finA,
        delaiMin: fini.delaiMin,
        depasse: fini.finA - fini.misA > fini.delaiMin * 60000,
        statut,
        quantite: fini.quantite || null,
        piecesVendues,
        piecesJetees,
      });
      return fini;
    }

    function changerRupture(produitId, epuise) {
      trouverProduit(produitId);
      return modifier(() => {
        etat.epuises = etat.epuises.filter((x) => x !== produitId);
        if (epuise === true) etat.epuises.push(produitId);
        return { produitId, epuise: epuise === true };
      });
    }

    /* ---------- Produits (réglages) ---------- */

    function nomValide(nom, idIgnore) {
      const propre = String(nom || '').replace(/\s+/g, ' ').trim();
      if (!propre) throw new ErreurClient('Le nom du produit est vide.');
      if (propre.length > NOM_MAX) throw new ErreurClient(`Nom trop long (${NOM_MAX} caractères maximum).`);
      const doublon = etat.produits.find((p) => p.id !== idIgnore && slug(p.nom) === slug(propre));
      if (doublon) throw new ErreurClient(`« ${doublon.nom} » existe déjà.`, 409);
      return propre;
    }

    function delaiValide(valeur) {
      const d = Number(valeur);
      if (!Number.isInteger(d) || d < DELAI_MIN || d > DELAI_MAX) {
        throw new ErreurClient(`Délai en minutes, entre ${DELAI_MIN} et ${DELAI_MAX}.`);
      }
      return d;
    }

    function ajouterProduit(corps) {
      const nom = nomValide(corps.nom);
      const delaiMin = delaiValide(corps.delaiMin);
      let id = slug(nom) || 'produit';
      for (let n = 2; etat.produits.some((p) => p.id === id); n++) id = `${slug(nom) || 'produit'}-${n}`;
      return modifier(() => {
        const p = { id, nom, delaiMin, delaiExemple: false };
        etat.produits.push(p);
        return p;
      });
    }

    // Le nouveau délai s'applique aux prochains bacs ; ceux déjà en vitrine gardent le leur.
    function modifierProduit(id, corps) {
      const p = trouverProduit(id);
      const nom = nomValide(corps.nom, id);
      const delaiMin = delaiValide(corps.delaiMin);
      return modifier(() => {
        p.nom = nom;
        p.delaiMin = delaiMin;
        p.delaiExemple = false;
        return p;
      });
    }

    function supprimerProduit(id) {
      const p = trouverProduit(id);
      if (etat.produits.length === 1) throw new ErreurClient('Il faut garder au moins un produit.');
      return modifier(() => {
        etat.produits = etat.produits.filter((x) => x !== p);
        etat.epuises = etat.epuises.filter((x) => x !== id);
        return p;
      });
    }

    /* ---------- Statistiques (pertes) ---------- */

    function periodeValide(url) {
      const du = url.searchParams.get('du');
      const au = url.searchParams.get('au');
      const format = /^\d{4}-\d{2}-\d{2}$/;
      if (!format.test(du || '') || !format.test(au || '') || du > au) throw new ErreurClient('Période invalide.');
      return { du, au };
    }

    function statistiques(du, au) {
      const lignes = stockage.lireLignes('historique.jsonl').filter((l) => {
        const j = jourLocal(l.misA);
        return j >= du && j <= au;
      });
      const parProduit = new Map();
      for (const l of lignes) {
        const p = parProduit.get(l.produitId) || {
          nom: l.nom, bacs: 0, vendus: 0, jetes: 0, partiels: 0, depasses: 0, pieces: 0, piecesVendues: 0, piecesJetees: 0,
        };
        p.nom = l.nom;
        p.bacs += 1;
        if (l.statut === 'vendu') p.vendus += 1;
        if (l.statut === 'jete') p.jetes += 1;
        if (l.statut === 'partiel') p.partiels += 1;
        if (l.depasse) p.depasses += 1;
        // Bacs comptés en pièces (les anciens bacs et les bacs « sans compter » n'en ont pas).
        if (l.quantite) {
          p.pieces += l.quantite;
          p.piecesVendues += l.piecesVendues || 0;
          p.piecesJetees += l.piecesJetees || 0;
        }
        parProduit.set(l.produitId, p);
      }
      const liste = [...parProduit.values()].sort((a, b) => b.bacs - a.bacs);
      const total = (cle) => liste.reduce((s, p) => s + p[cle], 0);
      return {
        du,
        au,
        totaux: {
          bacs: total('bacs'), vendus: total('vendus'), jetes: total('jetes'), partiels: total('partiels'), depasses: total('depasses'),
          pieces: total('pieces'), piecesVendues: total('piecesVendues'), piecesJetees: total('piecesJetees'),
        },
        parProduit: liste,
      };
    }

    // Bandeau « À faire » : bacs dont le délai de maintien est dépassé.
    function taches() {
      const maintenant = Date.now();
      return etat.bacs
        .filter((b) => maintenant > b.misA + b.delaiMin * 60000)
        .map((b) => ({ id: `vitrine:${b.id}`, niveau: 'alerte', son: 'bac-depasse', lien: '/vitrine', texte: `Bac dépassé : ${b.quantite ? `${b.quantite} ` : ''}${b.nom}` }));
    }

    // Mise en service : bacs, ruptures et pertes d'essai effacés, produits et délais gardés.
    function viderActivite() {
      modifier(() => {
        etat.bacs = [];
        etat.epuises = [];
      });
      stockage.effacer('historique.jsonl');
    }

    return {
      viderActivite,
      etat: etatPublic,
      taches,
      routes: [
        // Comptoir (sans code PIN)
        { methode: 'POST', chemin: '/bacs', statut: 201, gestion: ({ corps }) => nouveauBac(corps) },
        { methode: 'POST', chemin: '/bacs/:id/vendu', gestion: ({ params }) => terminerBac(params.id, 'vendu') },
        { methode: 'POST', chemin: '/bacs/:id/jete', gestion: ({ params }) => terminerBac(params.id, 'jete') },
        { methode: 'POST', chemin: '/bacs/:id/terminer', gestion: ({ params, corps }) => terminerBac(params.id, 'partiel', corps.jetes ?? null) },
        { methode: 'POST', chemin: '/produits/:id/rupture', gestion: ({ params, corps }) => changerRupture(params.id, corps.epuise) },
        // Réglages (code PIN)
        { methode: 'POST', chemin: '/produits', protege: true, statut: 201, gestion: ({ corps }) => ajouterProduit(corps) },
        { methode: 'POST', chemin: '/produits/:id/modifier', protege: true, gestion: ({ params, corps }) => modifierProduit(params.id, corps) },
        {
          methode: 'POST',
          chemin: '/produits/completer',
          protege: true,
          gestion: () => modifier(() => ({ ajoutes: completerAvecCarte() })),
        },
        { methode: 'POST', chemin: '/produits/:id/supprimer', protege: true, gestion: ({ params }) => supprimerProduit(params.id) },
        {
          methode: 'GET',
          chemin: '/stats',
          protege: true,
          gestion: ({ url }) => {
            const { du, au } = periodeValide(url);
            return statistiques(du, au);
          },
        },
      ],
    };
  },
};

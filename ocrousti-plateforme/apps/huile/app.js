'use strict';

/*
 * Application « Suivi de l'huile » : date du dernier changement d'huile de chaque friteuse,
 * alerte quand le nombre de jours choisi par le gérant est atteint, historique des changements.
 *
 * Données (data/huile/) : etat.json (friteuses) et historique.jsonl (un changement par ligne).
 */

// Valeur d'EXEMPLE pour la démonstration, pas une norme : le gérant règle chaque friteuse
// selon son usage et ses procédures ; tant qu'il ne l'a pas fait, l'écran l'indique.
const SEUIL_EXEMPLE_JOURS = 7;
const SEUIL_MIN = 1;
const SEUIL_MAX = 60;
const NOM_MAX = 30;

function slug(texte) {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

module.exports = {
  id: 'huile',
  nom: "Suivi de l'huile",
  description: "Date du dernier changement d'huile de chaque friteuse, avec une alerte quand il est temps de la changer.",
  ordre: 50,
  entrees: [{ chemin: '/huile', libelle: 'Huile' }],
  pages: { '/huile': 'huile.html', '/reglages/huile': 'reglages.html' },
  reglages: '/reglages/huile',
  alertes: [{ id: 'changement', nom: "Huile à changer", ecran: 'Caisse et cuisine', son: 'cloche' }],

  demarrer(ctx) {
    const { stockage, ErreurClient } = ctx;

    const etat = Object.assign({ friteuses: [] }, stockage.lireJson('etat.json', {}));
    if (!Array.isArray(etat.friteuses) || etat.friteuses.length === 0) {
      etat.friteuses = ['Friteuse 1', 'Friteuse 2'].map((nom) => ({
        id: slug(nom),
        nom,
        seuilJours: SEUIL_EXEMPLE_JOURS,
        seuilExemple: true,
        dernierChangement: null,
      }));
    }
    const sauvegarder = () => stockage.ecrireJson('etat.json', etat);
    sauvegarder();

    function modifier(fn) {
      const r = fn();
      sauvegarder();
      ctx.publierEtat();
      return r;
    }

    const trouver = (id) => {
      const f = etat.friteuses.find((x) => x.id === id);
      if (!f) throw new ErreurClient('Friteuse introuvable.', 404);
      return f;
    };

    function etatPublic() {
      return {
        friteuses: etat.friteuses,
        // Les 10 derniers changements, du plus récent au plus ancien.
        historique: stockage.lireLignes('historique.jsonl').slice(-10).reverse(),
      };
    }

    function enregistrerChangement(id) {
      const f = trouver(id);
      const r = modifier(() => {
        f.dernierChangement = Date.now();
        return f;
      });
      stockage.ajouterLigne('historique.jsonl', { friteuseId: f.id, nom: f.nom, changeA: f.dernierChangement });
      ctx.publierEtat(); // l'historique vient de changer
      return r;
    }

    function nomValide(nom, idIgnore) {
      const propre = String(nom || '').replace(/\s+/g, ' ').trim();
      if (!propre) throw new ErreurClient('Le nom est vide.');
      if (propre.length > NOM_MAX) throw new ErreurClient(`Nom trop long (${NOM_MAX} caractères maximum).`);
      if (etat.friteuses.some((f) => f.id !== idIgnore && slug(f.nom) === slug(propre))) throw new ErreurClient('Ce nom existe déjà.', 409);
      return propre;
    }

    function seuilValide(v) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < SEUIL_MIN || n > SEUIL_MAX) throw new ErreurClient(`Nombre de jours entre ${SEUIL_MIN} et ${SEUIL_MAX}.`);
      return n;
    }

    // Jours calendaires depuis le changement (changée hier = 1 jour), comme sur l'écran Huile.
    function joursDepuis(ts) {
      const a = new Date(ts);
      const b = new Date();
      return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
    }

    // Bandeau « À faire » de la caisse et de la cuisine.
    function taches() {
      return etat.friteuses
        .filter((f) => f.dernierChangement && joursDepuis(f.dernierChangement) >= f.seuilJours)
        .map((f) => ({
          id: `huile:${f.id}:${f.dernierChangement}`,
          niveau: 'alerte',
          son: 'changement',
          lien: '/huile',
          texte: `Changer l'huile : ${f.nom} (${joursDepuis(f.dernierChangement)} j)`,
        }));
    }

    // Mise en service : changements d'essai effacés (« Aucun changement enregistré »), friteuses et seuils gardés.
    function viderActivite() {
      modifier(() => {
        for (const f of etat.friteuses) f.dernierChangement = null;
      });
      stockage.effacer('historique.jsonl');
    }

    return {
      viderActivite,
      etat: etatPublic,
      taches,
      routes: [
        { methode: 'POST', chemin: '/friteuses/:id/changement', gestion: ({ params }) => enregistrerChangement(params.id) },
        {
          methode: 'POST',
          chemin: '/friteuses',
          protege: true,
          statut: 201,
          gestion: ({ corps }) => {
            const nom = nomValide(corps.nom);
            const seuilJours = seuilValide(corps.seuilJours);
            let id = slug(nom) || 'friteuse';
            for (let n = 2; etat.friteuses.some((f) => f.id === id); n++) id = `${slug(nom) || 'friteuse'}-${n}`;
            return modifier(() => {
              const f = { id, nom, seuilJours, seuilExemple: false, dernierChangement: null };
              etat.friteuses.push(f);
              return f;
            });
          },
        },
        {
          methode: 'POST',
          chemin: '/friteuses/:id/modifier',
          protege: true,
          gestion: ({ params, corps }) => {
            const f = trouver(params.id);
            const nom = nomValide(corps.nom, f.id);
            const seuilJours = seuilValide(corps.seuilJours);
            return modifier(() => Object.assign(f, { nom, seuilJours, seuilExemple: false }));
          },
        },
        {
          methode: 'POST',
          chemin: '/friteuses/:id/supprimer',
          protege: true,
          gestion: ({ params }) => {
            const f = trouver(params.id);
            if (etat.friteuses.length === 1) throw new ErreurClient('Il faut garder au moins une friteuse.');
            return modifier(() => {
              etat.friteuses = etat.friteuses.filter((x) => x !== f);
              return f;
            });
          },
        },
      ],
    };
  },
};

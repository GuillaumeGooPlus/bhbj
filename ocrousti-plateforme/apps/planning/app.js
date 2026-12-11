'use strict';

/*
 * Application « Planning des corvées » : qui sort les poubelles, qui sort les plastiques…
 * Le gérant inscrit un prénom par corvée et par jour ; une même personne ne peut pas avoir
 * deux corvées le même jour. Le planning du jour s'affiche en bas des écrans caisse et cuisine.
 *
 * Données (data/planning/etat.json) : corvées et affectations { 'AAAA-MM-JJ': { corveeId: prénom } }.
 */

const NOM_MAX = 30;
const PRENOM_MAX = 30;
const JOURS_CONSERVES = 120; // les affectations plus anciennes sont effacées

function slug(texte) {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const propre = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);

function jourLocal(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const dateValide = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(new Date(`${d}T12:00:00`).getTime());

module.exports = {
  id: 'planning',
  nom: 'Planning des corvées',
  description: "Qui sort les poubelles et les plastiques chaque jour : affiché en bas des écrans caisse et cuisine.",
  ordre: 65,
  entrees: [],
  pages: { '/reglages/planning': 'planning.html' },
  reglages: '/reglages/planning',

  demarrer(ctx) {
    const { stockage, ErreurClient } = ctx;

    const etat = Object.assign({ corvees: [], affectations: {} }, stockage.lireJson('etat.json', {}));
    if (!Array.isArray(etat.corvees) || etat.corvees.length === 0) {
      etat.corvees = ['Poubelles', 'Plastiques'].map((nom) => ({ id: slug(nom), nom }));
    }
    const sauvegarder = () => stockage.ecrireJson('etat.json', etat);

    function nettoyer() {
      const limite = jourLocal(Date.now() - JOURS_CONSERVES * 86400000);
      for (const d of Object.keys(etat.affectations)) if (d < limite) delete etat.affectations[d];
    }
    nettoyer();
    sauvegarder();

    function modifier(fn) {
      const r = fn();
      sauvegarder();
      ctx.publierEtat();
      return r;
    }

    // Prénoms déjà utilisés : proposés à la saisie.
    function equipe() {
      const noms = new Map();
      for (const jour of Object.values(etat.affectations)) {
        for (const n of Object.values(jour)) noms.set(n.toLowerCase(), n);
      }
      return [...noms.values()].sort((a, b) => a.localeCompare(b, 'fr'));
    }

    const etatPublic = () => ({ corvees: etat.corvees, affectations: etat.affectations, equipe: equipe(), aujourdhui: jourLocal() });

    function affecter({ date, corveeId, nom }) {
      if (!dateValide(date)) throw new ErreurClient('Date invalide.');
      if (!etat.corvees.some((c) => c.id === corveeId)) throw new ErreurClient('Corvée inconnue.', 404);
      const prenom = propre(nom, PRENOM_MAX + 1);
      if (prenom.length > PRENOM_MAX) throw new ErreurClient(`Prénom trop long (${PRENOM_MAX} caractères maximum).`);
      const jour = etat.affectations[date] || {};
      if (prenom) {
        const autre = etat.corvees.find((c) => c.id !== corveeId && (jour[c.id] || '').toLowerCase() === prenom.toLowerCase());
        if (autre) throw new ErreurClient(`${prenom} s'occupe déjà de « ${autre.nom} » ce jour-là : choisissez une autre personne.`, 409);
      }
      return modifier(() => {
        if (prenom) jour[corveeId] = prenom;
        else delete jour[corveeId];
        if (Object.keys(jour).length) etat.affectations[date] = jour;
        else delete etat.affectations[date];
        return { date, corveeId, nom: prenom };
      });
    }

    // Recopie la semaine précédente sur la semaine commençant le lundi indiqué (cases vides seulement).
    function copierSemaine(lundi) {
      if (!dateValide(lundi)) throw new ErreurClient('Date invalide.');
      let copiees = 0;
      modifier(() => {
        for (let i = 0; i < 7; i++) {
          const jour = new Date(`${lundi}T12:00:00`);
          jour.setDate(jour.getDate() + i);
          const source = new Date(jour);
          source.setDate(source.getDate() - 7);
          const dest = jourLocal(jour.getTime());
          const avant = etat.affectations[jourLocal(source.getTime())] || {};
          const apres = etat.affectations[dest] || {};
          for (const [id, nom] of Object.entries(avant)) {
            if (!apres[id] && etat.corvees.some((c) => c.id === id)) {
              apres[id] = nom;
              copiees++;
            }
          }
          if (Object.keys(apres).length) etat.affectations[dest] = apres;
        }
      });
      return { copiees };
    }

    function nomCorvee(nom, idIgnore) {
      const n = propre(nom, NOM_MAX + 1);
      if (!n) throw new ErreurClient('Le nom est vide.');
      if (n.length > NOM_MAX) throw new ErreurClient(`Nom trop long (${NOM_MAX} caractères maximum).`);
      if (etat.corvees.some((c) => c.id !== idIgnore && slug(c.nom) === slug(n))) throw new ErreurClient('Cette corvée existe déjà.', 409);
      return n;
    }

    // Bandeau du bas des écrans caisse et cuisine : « Poubelles : Karim · Plastiques : à attribuer ».
    function rappels() {
      const jour = etat.affectations[jourLocal()] || {};
      return etat.corvees.map((c) => ({ libelle: c.nom, valeur: jour[c.id] || '', manquant: !jour[c.id] }));
    }

    // Mise en service : prénoms d'essai effacés, corvées gardées.
    function viderActivite() {
      modifier(() => {
        etat.affectations = {};
      });
    }

    return {
      viderActivite,
      etat: etatPublic,
      rappels,
      routes: [
        { methode: 'POST', chemin: '/affectation', protege: true, gestion: ({ corps }) => affecter(corps) },
        { methode: 'POST', chemin: '/copier-semaine', protege: true, gestion: ({ corps }) => copierSemaine(corps.lundi) },
        {
          methode: 'POST',
          chemin: '/corvees',
          protege: true,
          statut: 201,
          gestion: ({ corps }) => {
            const nom = nomCorvee(corps.nom);
            let id = slug(nom) || 'corvee';
            for (let n = 2; etat.corvees.some((c) => c.id === id); n++) id = `${slug(nom) || 'corvee'}-${n}`;
            return modifier(() => {
              const c = { id, nom };
              etat.corvees.push(c);
              return c;
            });
          },
        },
        {
          methode: 'POST',
          chemin: '/corvees/:id/modifier',
          protege: true,
          gestion: ({ params, corps }) => {
            const c = etat.corvees.find((x) => x.id === params.id);
            if (!c) throw new ErreurClient('Corvée introuvable.', 404);
            const nom = nomCorvee(corps.nom, c.id);
            return modifier(() => Object.assign(c, { nom }));
          },
        },
        {
          methode: 'POST',
          chemin: '/corvees/:id/supprimer',
          protege: true,
          gestion: ({ params }) => {
            const c = etat.corvees.find((x) => x.id === params.id);
            if (!c) throw new ErreurClient('Corvée introuvable.', 404);
            return modifier(() => {
              etat.corvees = etat.corvees.filter((x) => x !== c);
              return c;
            });
          },
        },
      ],
    };
  },
};

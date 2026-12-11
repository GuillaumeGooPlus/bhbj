'use strict';

/*
 * Application « Consignes du jour » : un message du gérant, affiché en bandeau jaune
 * sous l'en-tête de toutes les tablettes de l'équipe (caisse, cuisine, vitrine…).
 * Le bandeau est géré par public/commun.js ; l'écran TV des clients ne l'affiche pas.
 */

const MESSAGE_MAX = 160;

function jourLocal(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

module.exports = {
  id: 'consignes',
  nom: 'Consignes du jour',
  description: "Un message du gérant affiché en bandeau sur toutes les tablettes de l'équipe.",
  ordre: 60,
  entrees: [{ chemin: '/consignes', libelle: 'Consignes' }],
  pages: { '/consignes': 'consignes.html' },
  reglages: '/consignes',

  demarrer(ctx) {
    const { stockage, ErreurClient } = ctx;
    const etat = Object.assign({ message: '', misA: null, jour: null, effacerLendemain: true }, stockage.lireJson('etat.json', {}));
    const sauvegarder = () => stockage.ecrireJson('etat.json', etat);

    // Consigne de la veille effacée automatiquement (si l'option est active).
    function nettoyer() {
      if (etat.message && etat.effacerLendemain && etat.jour !== jourLocal()) {
        etat.message = '';
        etat.misA = null;
        sauvegarder();
        ctx.publierEtat();
      }
    }
    setInterval(nettoyer, 60000).unref();

    function publier(message, effacerLendemain) {
      const propre = String(message || '').replace(/\s+/g, ' ').trim();
      if (propre.length > MESSAGE_MAX) throw new ErreurClient(`Message trop long (${MESSAGE_MAX} caractères maximum).`);
      Object.assign(etat, {
        message: propre,
        misA: propre ? Date.now() : null,
        jour: jourLocal(),
        effacerLendemain: effacerLendemain !== false,
      });
      sauvegarder();
      ctx.publierEtat();
      return etat;
    }

    // Mise en service : consigne d'essai effacée.
    function viderActivite() {
      Object.assign(etat, { message: '', misA: null, jour: null });
      sauvegarder();
      ctx.publierEtat();
    }

    return {
      viderActivite,
      etat: () => {
        nettoyer();
        return { message: etat.message, misA: etat.misA, effacerLendemain: etat.effacerLendemain };
      },
      routes: [
        { methode: 'POST', chemin: '/message', protege: true, gestion: ({ corps }) => publier(corps.message, corps.effacerLendemain) },
      ],
    };
  },
};

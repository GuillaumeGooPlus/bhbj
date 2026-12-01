'use strict';

/*
 * Application « Écran TV des ruptures » : page plein écran pour la TV de la salle.
 * Elle affiche ce qui est épuisé aujourd'hui, signalé dans Demandes cuisine (option Ruptures)
 * et dans les Minuteurs de vitrine. Rien à stocker : la page lit directement ces deux applications.
 */

module.exports = {
  id: 'ecran',
  nom: 'Écran TV des ruptures',
  description: "Affiche en salle les produits épuisés, pour ne plus avoir à le répéter à chaque client.",
  ordre: 40,
  entrees: [{ chemin: '/ecran', libelle: 'Écran TV' }],
  pages: { '/ecran': 'ecran.html' },
  reglages: null,

  demarrer() {
    return { routes: [] };
  },
};

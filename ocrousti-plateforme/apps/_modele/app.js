'use strict';

/*
 * MODÈLE D'APPLICATION : à copier pour créer une nouvelle application.
 * Exemple minimal et fonctionnel : un message affiché sur une page, modifiable avec le code PIN.
 *
 * Mode d'emploi : voir README.md dans ce dossier.
 */

module.exports = {
  // Identifiant : minuscules, chiffres et tirets, IDENTIQUE au nom du dossier.
  id: 'modele',
  nom: 'Modèle',
  description: "Exemple d'application à copier.",
  // false : l'application est installée désactivée, le gérant l'active dans les Réglages.
  actifParDefaut: false,

  // Boutons affichés sur le portail d'accueil.
  entrees: [{ chemin: '/modele', libelle: 'Modèle' }],
  // Adresse de la page → fichier du dossier public/ de l'application.
  pages: { '/modele': 'index.html' },
  // Page de réglages de l'application (facultatif).
  reglages: null,

  /*
   * ctx fourni par la plateforme :
   *   ctx.stockage     lireJson(nom, défaut), ecrireJson(nom, valeur), ajouterLigne(nom, objet), lireLignes(nom)
   *                    → fichiers dans data/<id>/
   *   ctx.publierEtat() envoie l'état (renvoyé par etat()) à toutes les tablettes connectées
   *   ctx.signaler(evenement, donnees) envoie un événement ponctuel
   *   ctx.ErreurClient  erreur dont le message s'affiche sur la tablette
   *   ctx.dossierApp    dossier de l'application (fichiers par défaut, etc.)
   */
  demarrer(ctx) {
    const etat = ctx.stockage.lireJson('etat.json', { message: 'Bonjour !' });

    return {
      // État envoyé aux tablettes à la connexion et à chaque ctx.publierEtat().
      etat: () => ({ message: etat.message }),

      // Routes de l'API : /api/<id>/...   (+ /api/<id>/events et /api/<id>/etat fournis automatiquement)
      // protege: true → code PIN exigé.
      routes: [
        {
          methode: 'POST',
          chemin: '/message',
          protege: true,
          gestion: ({ corps }) => {
            const message = String(corps.message || '').trim();
            if (!message) throw new ctx.ErreurClient('Le message est vide.');
            etat.message = message.slice(0, 200);
            ctx.stockage.ecrireJson('etat.json', etat);
            ctx.publierEtat();
            return { message: etat.message };
          },
        },
      ],
    };
  },
};

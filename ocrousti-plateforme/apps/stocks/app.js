'use strict';

/*
 * Application « Stocks » : quantité de chaque article (sacs, couverts…), entrées et sorties
 * en deux appuis depuis la caisse, alerte quand le seuil choisi par le gérant est atteint,
 * puis suivi de la commande : « à commander » → « commandé » → réception (entrée de stock).
 *
 * Données (data/stocks/) : etat.json (articles) et historique.jsonl (un mouvement par ligne).
 */

const NOM_MAX = 40;
const UNITE_MAX = 20;
const QTE_MAX = 100000;
const PAR_MAX = 30;

const ARTICLES_PAR_DEFAUT = ['Sacs plastiques', 'Couverts', 'Sacs Uber', 'Sachets'];

function slug(texte) {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const texte = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);

module.exports = {
  id: 'stocks',
  nom: 'Stocks',
  description: "Sacs, couverts, emballages : entrées et sorties en deux appuis, alerte au seuil et suivi des commandes.",
  ordre: 45,
  entrees: [{ chemin: '/stocks', libelle: 'Stocks' }],
  pages: { '/stocks': 'stocks.html', '/reglages/stocks': 'reglages.html' },
  reglages: '/reglages/stocks',
  alertes: [{ id: 'seuil', nom: 'Article à commander (seuil atteint)', ecran: 'Caisse et cuisine', son: 'carillon' }],

  demarrer(ctx) {
    const { stockage, ErreurClient } = ctx;

    const etat = Object.assign({ articles: [] }, stockage.lireJson('etat.json', {}));
    if (!Array.isArray(etat.articles) || etat.articles.length === 0) {
      // Seuil 0 : pas d'alerte tant que le gérant ne l'a pas réglé.
      etat.articles = ARTICLES_PAR_DEFAUT.map((nom) => ({ id: slug(nom), nom, unite: 'paquets', quantite: 0, seuil: 0, commande: null }));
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
      const a = etat.articles.find((x) => x.id === id);
      if (!a) throw new ErreurClient('Article introuvable.', 404);
      return a;
    };

    // Statut d'un article : ok, a-commander (seuil atteint) ou commande (commande passée, en attente de livraison).
    function statut(a) {
      if (a.seuil > 0 && a.quantite <= a.seuil) return a.commande ? 'commande' : 'a-commander';
      return 'ok';
    }

    const avecStatut = (a) => ({ ...a, statut: statut(a) });

    function etatPublic() {
      return {
        articles: etat.articles.map(avecStatut),
        historique: stockage.lireLignes('historique.jsonl').slice(-15).reverse(),
      };
    }

    const quantiteValide = (v, min = 1) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > QTE_MAX) throw new ErreurClient('Quantité invalide.');
      return n;
    };

    // Entrée (réception), sortie (mise en service) ou inventaire (quantité comptée).
    function mouvement(id, corps) {
      const a = trouver(id);
      const sens = corps.sens;
      if (!['entree', 'sortie', 'inventaire'].includes(sens)) throw new ErreurClient('Mouvement inconnu.');
      const qte = quantiteValide(corps.qte, sens === 'inventaire' ? 0 : 1);
      if (sens === 'sortie' && qte > a.quantite) {
        throw new ErreurClient(`Stock insuffisant : il reste ${a.quantite} ${a.unite}. Si le compte est faux, utilisez « Corriger le stock ».`, 409);
      }
      const avant = a.quantite;
      const r = modifier(() => {
        if (sens === 'entree') a.quantite += qte;
        else if (sens === 'sortie') a.quantite -= qte;
        else a.quantite = qte;
        // Stock remonté au-dessus du seuil : la commande est considérée comme reçue.
        if (statut(a) === 'ok') a.commande = null;
        return avecStatut(a);
      });
      stockage.ajouterLigne('historique.jsonl', {
        a: Date.now(),
        articleId: a.id,
        nom: a.nom,
        unite: a.unite,
        sens,
        qte,
        avant,
        apres: a.quantite,
        par: texte(corps.par, PAR_MAX),
      });
      ctx.publierEtat(); // l'historique vient de changer
      return r;
    }

    function marquerCommande(id, corps) {
      const a = trouver(id);
      if (corps.annuler === true) return modifier(() => ((a.commande = null), avecStatut(a)));
      if (statut(a) === 'ok') throw new ErreurClient("Cet article n'est pas à commander.");
      return modifier(() => {
        a.commande = { a: Date.now(), par: texte(corps.par, PAR_MAX) };
        return avecStatut(a);
      });
    }

    function fiche(corps, idIgnore) {
      const nom = texte(corps.nom, NOM_MAX + 1);
      if (!nom) throw new ErreurClient("Le nom de l'article est vide.");
      if (nom.length > NOM_MAX) throw new ErreurClient(`Nom trop long (${NOM_MAX} caractères maximum).`);
      if (etat.articles.some((a) => a.id !== idIgnore && slug(a.nom) === slug(nom))) throw new ErreurClient('Cet article existe déjà.', 409);
      return { nom, unite: texte(corps.unite, UNITE_MAX) || 'unités', seuil: quantiteValide(corps.seuil ?? 0, 0) };
    }

    // Pour le bandeau « À faire » des écrans caisse et cuisine.
    function taches() {
      const date = (ts) => new Date(ts).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
      return etat.articles
        .filter((a) => statut(a) !== 'ok')
        .map((a) => (statut(a) === 'a-commander'
          ? { id: `stocks:${a.id}`, niveau: 'alerte', son: 'seuil', lien: '/stocks', texte: `À commander : ${a.nom} (reste ${a.quantite})` }
          : { id: `stocks:${a.id}:commande`, niveau: 'info', lien: '/stocks', texte: `Commandé : ${a.nom} (le ${date(a.commande.a)}${a.commande.par ? `, ${a.commande.par}` : ''})` }));
    }

    // Mise en service : quantités remises à 0 (à recompter avec « Corriger le stock »), commandes et
    // mouvements d'essai effacés ; articles, unités et seuils gardés.
    function viderActivite() {
      modifier(() => {
        for (const a of etat.articles) {
          a.quantite = 0;
          a.commande = null;
        }
      });
      stockage.effacer('historique.jsonl');
    }

    return {
      viderActivite,
      etat: etatPublic,
      taches,
      routes: [
        // Équipe (sans code PIN) : mouvements et suivi de commande.
        { methode: 'POST', chemin: '/articles/:id/mouvement', gestion: ({ params, corps }) => mouvement(params.id, corps) },
        { methode: 'POST', chemin: '/articles/:id/commande', gestion: ({ params, corps }) => marquerCommande(params.id, corps) },
        // Gérant (code PIN) : liste des articles, unités et seuils.
        {
          methode: 'POST',
          chemin: '/articles',
          protege: true,
          statut: 201,
          gestion: ({ corps }) => {
            const f = fiche(corps);
            let id = slug(f.nom) || 'article';
            for (let n = 2; etat.articles.some((a) => a.id === id); n++) id = `${slug(f.nom) || 'article'}-${n}`;
            return modifier(() => {
              const a = { id, ...f, quantite: quantiteValide(corps.quantite ?? 0, 0), commande: null };
              etat.articles.push(a);
              return avecStatut(a);
            });
          },
        },
        {
          methode: 'POST',
          chemin: '/articles/:id/modifier',
          protege: true,
          gestion: ({ params, corps }) => {
            const a = trouver(params.id);
            const f = fiche(corps, a.id);
            return modifier(() => {
              Object.assign(a, f);
              if (statut(a) === 'ok') a.commande = null;
              return avecStatut(a);
            });
          },
        },
        {
          methode: 'POST',
          chemin: '/articles/:id/supprimer',
          protege: true,
          gestion: ({ params }) => {
            const a = trouver(params.id);
            return modifier(() => {
              etat.articles = etat.articles.filter((x) => x !== a);
              return a;
            });
          },
        },
      ],
    };
  },
};

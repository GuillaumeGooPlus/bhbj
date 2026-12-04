'use strict';

/*
 * Application « Prévision de production » : combien préparer pour un jour donné.
 *
 * Méthode (volontairement simple et vérifiable par le gérant) :
 *   pour le jour visé, on prend les 4 derniers mêmes jours de la semaine (sur 8 semaines au plus)
 *   où il y a eu de l'activité, et on fait la moyenne, produit par produit et heure par heure.
 *
 * Sources (lecture seule) :
 *   - Minuteurs de vitrine : bacs mis en vitrine (poulet et snacks) ;
 *   - Demandes cuisine : portions d'accompagnements demandées.
 */

const JOURS_REFERENCE = 4;
const SEMAINES_MAX = 8;
const JOURS_MIN_FIABLE = 2;
const NOMS_JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function jourLocal(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateDepuisTexte(texte) {
  const [a, m, j] = texte.split('-').map(Number);
  return new Date(a, m - 1, j);
}

module.exports = {
  id: 'prevision',
  nom: 'Prévision de production',
  description: 'Combien préparer, produit par produit et heure par heure, selon les mêmes jours des semaines passées.',
  ordre: 30,
  entrees: [{ chemin: '/prevision', libelle: 'Prévision' }],
  pages: { '/prevision': 'prevision.html' },
  reglages: null,

  demarrer(ctx) {
    const { ErreurClient } = ctx;

    // Événements datés de chaque source : { jour, heure, cle, nom, quantite }.
    const SOURCES = [
      {
        id: 'vitrine',
        titre: 'Bacs à mettre en vitrine',
        unite: 'bacs',
        lire() {
          return ctx
            .lireDonneesDe('vitrine')
            .lireLignes('historique.jsonl')
            .map((l) => ({ ts: l.misA, cle: l.produitId, nom: l.nom, quantite: 1 }));
        },
      },
      {
        id: 'cuisine',
        titre: 'Accompagnements demandés en cuisine',
        unite: 'portions',
        lire() {
          // Le dernier événement connu de chaque demande fait foi ; les annulées ne comptent pas.
          const parId = new Map();
          for (const l of ctx.lireDonneesDe('cuisine').lireLignes('historique.jsonl')) parId.set(l.id, l);
          return [...parId.values()]
            .filter((l) => l.statut === 'faite')
            .flatMap((l) => [
              { ts: l.creeeA, cle: l.platId, nom: l.nom, quantite: l.qte },
              // Grille partagée : ½ grille du plat de complément.
              ...(l.complement ? [{ ts: l.creeeA, cle: l.complement.platId, nom: l.complement.nom, quantite: 0.5 }] : []),
            ]);
        },
      },
    ];

    function prevoir(source, dateCible) {
      if (!ctx.applicationActive(source.id)) return { ...entete(source), active: false };

      const evenements = source.lire().map((e) => ({ ...e, jour: jourLocal(e.ts), heure: new Date(e.ts).getHours() }));
      const joursAvecActivite = new Set(evenements.map((e) => e.jour));

      // Les mêmes jours de la semaine, avant aujourd'hui (journées terminées), les plus récents d'abord.
      const aujourdhui = jourLocal(Date.now());
      const references = [];
      for (let s = 1; s <= SEMAINES_MAX + 1 && references.length < JOURS_REFERENCE; s++) {
        const d = new Date(dateCible.getFullYear(), dateCible.getMonth(), dateCible.getDate() - 7 * s);
        const j = jourLocal(d);
        if (j < aujourdhui && joursAvecActivite.has(j)) references.push(j);
      }

      const produits = new Map();
      const totalHeures = new Array(24).fill(0);
      for (const e of evenements) {
        const r = references.indexOf(e.jour);
        if (r < 0) continue;
        const p = produits.get(e.cle) || { nom: e.nom, valeurs: new Array(references.length).fill(0), heures: new Array(24).fill(0) };
        p.nom = e.nom;
        p.valeurs[r] += e.quantite;
        p.heures[e.heure] += e.quantite;
        produits.set(e.cle, p);
        totalHeures[e.heure] += e.quantite;
      }

      const n = references.length || 1;
      const arrondi = (x) => Math.round(x * 10) / 10;
      const lignes = [...produits.values()]
        .map((p) => {
          const heures = p.heures.map((h) => h / n);
          const pic = heures.indexOf(Math.max(...heures));
          return {
            nom: p.nom,
            // Arrondi à l'unité supérieure : mieux vaut un bac de trop qu'une rupture.
            prevision: Math.ceil(p.valeurs.reduce((s, v) => s + v, 0) / n),
            valeurs: p.valeurs,
            min: Math.min(...p.valeurs),
            max: Math.max(...p.valeurs),
            pic,
          };
        })
        .sort((a, b) => b.prevision - a.prevision);

      return {
        ...entete(source),
        active: true,
        references,
        fiable: references.length >= JOURS_MIN_FIABLE,
        lignes,
        parHeure: totalHeures.map((total, heure) => ({ heure, quantite: arrondi(total / n) })),
      };
    }

    const entete = (source) => ({ id: source.id, titre: source.titre, unite: source.unite });

    return {
      routes: [
        {
          methode: 'GET',
          chemin: '/calcul',
          gestion: ({ url }) => {
            const texte = url.searchParams.get('date') || '';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) throw new ErreurClient('Date invalide.');
            const dateCible = dateDepuisTexte(texte);
            return {
              date: texte,
              jourSemaine: NOMS_JOURS[dateCible.getDay()],
              joursReference: JOURS_REFERENCE,
              sources: SOURCES.map((s) => prevoir(s, dateCible)),
            };
          },
        },
      ],
    };
  },
};

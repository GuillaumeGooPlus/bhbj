'use strict';

/*
 * Unités de commande des plats, partagées par le serveur (require) et les tablettes (<script>).
 *
 *   portion  : 1, 2, 3…            (riz, frites…)
 *   paquet   : 1, 2, 3… paquets    (donuts, saucisses)
 *   grille   : ½, 1, 1½, 2… grilles (cuisses, ailes, pilons)
 *   piece3   : 3, 6, 9… pièces     (nems, par multiples de 3)
 *   unite-ou-grille : la caisse choisit unités OU grilles (poulets entiers)
 *
 * Une demande enregistre l'unité réellement commandée : portion, paquet, grille, piece ou unite.
 */
(function (racine) {
  // Unités d'une demande : pas, minimum, maximum, boutons rapides et libellés.
  const MESURES = {
    portion: { pas: 1, min: 1, max: 99, rapides: [1, 2, 3, 5, 10], un: '', plusieurs: '' },
    paquet: { pas: 1, min: 1, max: 99, rapides: [1, 2, 3, 4, 5], un: 'paquet', plusieurs: 'paquets' },
    grille: { pas: 0.5, min: 0.5, max: 50, rapides: [0.5, 1, 1.5, 2, 3], un: 'grille', plusieurs: 'grilles' },
    piece: { pas: 3, min: 3, max: 297, rapides: [3, 6, 9, 12, 15], un: '', plusieurs: '' },
    unite: { pas: 1, min: 1, max: 99, rapides: [1, 2, 3, 5, 10], un: 'unité', plusieurs: 'unités' },
  };

  // Unités qu'on peut choisir pour un plat (Réglages), et mesures possibles à la caisse.
  const UNITES_PLAT = {
    portion: { libelle: 'Portions (1, 2, 3…)', mesures: ['portion'] },
    paquet: { libelle: 'Paquets (1, 2, 3…)', mesures: ['paquet'] },
    grille: { libelle: 'Grilles (½, 1, 1½…)', mesures: ['grille'] },
    piece3: { libelle: 'Pièces par 3 (3, 6, 9…)', mesures: ['piece'] },
    'unite-ou-grille': { libelle: 'Unités ou grilles, au choix', mesures: ['unite', 'grille'] },
  };

  // Unité proposée selon le nom du plat (plats existants et nouveaux plats).
  function uniteParDefaut(nom) {
    const n = String(nom || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (/\b(cuisse|aile|pilon)/.test(n)) return 'grille';
    if (/poulet entier|poulets entiers/.test(n)) return 'unite-ou-grille';
    if (/\b(donut|saucisse)/.test(n)) return 'paquet';
    if (/\bnem/.test(n)) return 'piece3';
    return 'portion';
  }

  const uniteDuPlat = (plat) => (plat && UNITES_PLAT[plat.unite] ? plat.unite : 'portion');
  const mesuresDuPlat = (plat) => UNITES_PLAT[uniteDuPlat(plat)].mesures;

  // Quantité valide pour cette mesure : multiple du pas, entre min et max.
  function quantiteValide(mesure, qte) {
    const m = MESURES[mesure];
    if (!m || typeof qte !== 'number' || !Number.isFinite(qte)) return false;
    const n = qte / m.pas;
    return Math.abs(n - Math.round(n)) < 1e-9 && qte >= m.min - 1e-9 && qte <= m.max + 1e-9;
  }

  // 1.5 → « 1½ », 0.5 → « ½ ».
  function nombre(qte) {
    const entier = Math.floor(qte + 1e-9);
    const demi = qte - entier > 0.25;
    if (!demi) return String(entier);
    return entier ? `${entier}½` : '½';
  }

  // « 1½ grille », « 2 paquets », « 6 », « 3 unités ».
  function texteQuantite(qte, mesure) {
    const m = MESURES[mesure] || MESURES.portion;
    const mot = qte >= 2 ? m.plusieurs : m.un; // « 1½ grille », « 2 grilles »
    return mot ? `${nombre(qte)} ${mot}` : nombre(qte);
  }

  const U = { MESURES, UNITES_PLAT, uniteParDefaut, uniteDuPlat, mesuresDuPlat, quantiteValide, nombre, texteQuantite };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else racine.Unites = U;
})(typeof window !== 'undefined' ? window : globalThis);

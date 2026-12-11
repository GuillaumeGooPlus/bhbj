'use strict';

/*
 * Stockage sur disque, propre à chaque application (un dossier par application dans data/).
 * - Fichiers JSON écrits de façon atomique : pas de fichier corrompu en cas de coupure de courant.
 * - Journaux « une ligne JSON par événement » pour l'historique.
 */

const fs = require('fs');
const path = require('path');

function creerStockage(dossier) {
  const chemin = (nom) => {
    if (!/^[\w.-]+$/.test(nom)) throw new Error(`Nom de fichier invalide : ${nom}`);
    return path.join(dossier, nom);
  };

  return {
    dossier,

    lireJson(nom, valeurParDefaut) {
      try {
        return JSON.parse(fs.readFileSync(chemin(nom), 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT') console.error(`Lecture de ${chemin(nom)} impossible, valeur par défaut utilisée :`, e.message);
        return valeurParDefaut;
      }
    },

    ecrireJson(nom, valeur) {
      fs.mkdirSync(dossier, { recursive: true });
      const tmp = chemin(nom) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(valeur, null, 2));
      fs.renameSync(tmp, chemin(nom));
    },

    // N'interrompt jamais le service : une ligne d'historique perdue vaut mieux qu'une panne.
    ajouterLigne(nom, objet) {
      try {
        fs.mkdirSync(dossier, { recursive: true });
        fs.appendFileSync(chemin(nom), JSON.stringify(objet) + '\n');
      } catch (e) {
        console.error(`Écriture dans ${chemin(nom)} impossible :`, e.message);
      }
    },

    // Supprime un fichier (historique vidé) ; absent = déjà fait.
    effacer(nom) {
      try {
        fs.unlinkSync(chemin(nom));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    },

    // Les lignes abîmées (coupure pendant l'écriture) sont ignorées.
    lireLignes(nom) {
      let contenu = '';
      try {
        contenu = fs.readFileSync(chemin(nom), 'utf8');
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      const lignes = [];
      for (const ligne of contenu.split('\n')) {
        if (!ligne) continue;
        try {
          lignes.push(JSON.parse(ligne));
        } catch { /* ignorée */ }
      }
      return lignes;
    },
  };
}

module.exports = { creerStockage };

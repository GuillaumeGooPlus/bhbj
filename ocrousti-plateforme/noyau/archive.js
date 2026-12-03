'use strict';

/*
 * Sauvegarde des données sans dépendance : archive .tar.gz (format ustar, lisible par
 * tar, 7-Zip, WinRAR, l'Archiveur de Windows 11 et macOS).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function lister(racine, relatif = '', exclure = () => false) {
  const fichiers = [];
  for (const nom of fs.readdirSync(path.join(racine, relatif)).sort()) {
    const rel = relatif ? `${relatif}/${nom}` : nom;
    if (exclure(rel)) continue;
    const st = fs.statSync(path.join(racine, rel));
    if (st.isDirectory()) fichiers.push(...lister(racine, rel, exclure));
    else if (st.isFile()) fichiers.push({ rel, st });
  }
  return fichiers;
}

function octal(valeur, longueur) {
  return valeur.toString(8).padStart(longueur - 1, '0') + '\0';
}

function entete(nom, taille, mtime) {
  const h = Buffer.alloc(512, 0);
  let prefixe = '';
  let court = nom;
  if (Buffer.byteLength(nom) > 100) {
    // Découpe « préfixe/nom » au dernier « / » qui respecte les deux longueurs.
    const i = nom.lastIndexOf('/', nom.length - 1);
    prefixe = nom.slice(0, i);
    court = nom.slice(i + 1);
    if (Buffer.byteLength(court) > 100 || Buffer.byteLength(prefixe) > 155) throw new Error(`Nom trop long pour l'archive : ${nom}`);
  }
  h.write(court, 0, 100, 'utf8');
  h.write(octal(0o644, 8), 100, 8, 'ascii');
  h.write(octal(0, 8), 108, 8, 'ascii');
  h.write(octal(0, 8), 116, 8, 'ascii');
  h.write(octal(taille, 12), 124, 12, 'ascii');
  h.write(octal(Math.floor(mtime / 1000), 12), 136, 12, 'ascii');
  h.write('        ', 148, 8, 'ascii'); // somme de contrôle calculée avec des espaces
  h.write('0', 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  h.write(prefixe, 345, 155, 'utf8');
  let somme = 0;
  for (const octet of h) somme += octet;
  h.write(somme.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}

/**
 * Crée l'archive .tar.gz du dossier (en mémoire : les données d'une boutique pèsent quelques Mo).
 * @param {string} racine dossier à archiver
 * @param {string} nomRacine nom du dossier dans l'archive
 * @param {(rel: string) => boolean} [exclure] chemins relatifs à ignorer
 */
function creerArchive(racine, nomRacine, exclure) {
  const morceaux = [];
  for (const { rel, st } of lister(racine, '', exclure)) {
    if (rel.endsWith('.tmp')) continue;
    const contenu = fs.readFileSync(path.join(racine, rel));
    morceaux.push(entete(`${nomRacine}/${rel}`, contenu.length, st.mtimeMs), contenu);
    const reste = contenu.length % 512;
    if (reste) morceaux.push(Buffer.alloc(512 - reste, 0));
  }
  morceaux.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(morceaux));
}

module.exports = { creerArchive };

'use strict';

/*
 * MODE DÉMONSTRATION : lance la plateforme avec des données fictives, sur un autre port,
 * dans un dossier temporaire séparé. Les vraies données ne sont jamais touchées.
 *
 * Fonctionne sur Windows, Mac et Linux (Node.js 18 ou plus) :
 *     node demo/demarrer-demo.js          → port 8080
 *     node demo/demarrer-demo.js 9000     → autre port
 *
 * Les données sont recréées à chaque lancement. Arrêter avec Ctrl + C.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { generer } = require('./donnees-demo');

const port = Number(process.argv[2]) || 8080;
const dossier = path.join(os.tmpdir(), 'ocrousti-demo');

// On ne supprime que le dossier de démonstration, jamais autre chose.
if (path.basename(dossier) === 'ocrousti-demo' && fs.existsSync(dossier)) fs.rmSync(dossier, { recursive: true, force: true });
const r = generer(dossier);

const adresses = Object.values(os.networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => i.address);

console.log('\n=== Plateforme O\'Crousti : MODE DÉMONSTRATION (données fictives) ===');
console.log(`Historique généré : ${r.bacs} bacs de vitrine et ${r.demandes} demandes sur 5 semaines.`);
console.log(`Données dans : ${dossier}`);
console.log('Code PIN des réglages : 1234\n');
for (const ip of adresses.length ? adresses : ['localhost']) {
  console.log(`  Sur les tablettes : http://${ip}:${port}/`);
}
console.log(`  Sur cet ordinateur : http://localhost:${port}/`);
console.log(`  Écran TV           : http://localhost:${port}/ecran\n`);
console.log('Arrêter avec Ctrl + C.\n');

const serveur = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT: String(port), OCROUSTI_DATA: dossier },
  stdio: 'inherit',
});
serveur.on('exit', (code) => process.exit(code || 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => serveur.kill(signal));

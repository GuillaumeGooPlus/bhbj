'use strict';

/*
 * Temps réel par Server-Sent Events : chaque application dispose de son propre canal.
 * À la connexion, la tablette reçoit l'état complet ; ensuite, chaque changement.
 * Un « ping » régulier permet aux tablettes de détecter une connexion perdue.
 */

const PING_MS = 15000;
const canaux = new Set();

setInterval(() => {
  for (const canal of canaux) canal.envoyer('ping', Date.now());
}, PING_MS).unref();

function creerCanal(etatInitial) {
  const abonnes = new Set();

  const canal = {
    envoyer(evenement, donnees) {
      const message = `event: ${evenement}\ndata: ${JSON.stringify(donnees)}\n\n`;
      for (const res of abonnes) res.write(message);
    },

    abonner(req, res) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        // Derrière un serveur mandataire (hébergement en ligne) : ne pas retenir les messages.
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n\n');
      res.write(`event: etat\ndata: ${JSON.stringify(etatInitial())}\n\n`);
      abonnes.add(res);
      req.on('close', () => abonnes.delete(res));
    },

    nbAbonnes: () => abonnes.size,

    // Ferme toutes les connexions (application désactivée, appareil retiré).
    fermer() {
      for (const res of abonnes) res.end();
      abonnes.clear();
    },
  };

  canaux.add(canal);
  return canal;
}

module.exports = { creerCanal };

'use strict';

(() => {
  const message = document.getElementById('message');

  // Reçoit l'état en temps réel (et se reconnecte seul en cas de coupure du Wi-Fi).
  App.connecter('/api/modele/events', (etat) => {
    message.textContent = etat.message;
  }, document.getElementById('statut'));
})();

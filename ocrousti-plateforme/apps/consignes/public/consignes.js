'use strict';

(() => {
  const el = {
    contenu: document.getElementById('contenu'),
    form: document.getElementById('form-consigne'),
    message: document.getElementById('message'),
    nbCar: document.getElementById('nb-car'),
    effacerLendemain: document.getElementById('effacer-lendemain'),
    effacer: document.getElementById('btn-effacer'),
    publiee: document.getElementById('publiee'),
  };
  let rempli = false;

  const verrou = App.protegerParCode({ contenu: el.contenu });

  el.message.addEventListener('input', () => (el.nbCar.textContent = el.message.value.length));

  async function envoyer(message) {
    try {
      await App.api('POST', '/api/consignes/message', { message, effacerLendemain: el.effacerLendemain.checked });
      App.toast(message ? 'Consigne publiée sur toutes les tablettes' : 'Consigne effacée', 'succes');
    } catch (e) {
      verrou.erreur(e);
    }
  }

  el.form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    envoyer(el.message.value);
  });

  el.effacer.addEventListener('click', () => {
    el.message.value = '';
    el.nbCar.textContent = '0';
    envoyer('');
  });

  App.connecter('/api/consignes/events', (etat) => {
    // Le champ est rempli une seule fois, pour ne pas écraser une saisie en cours.
    if (!rempli) {
      el.message.value = etat.message;
      el.nbCar.textContent = etat.message.length;
      el.effacerLendemain.checked = etat.effacerLendemain;
      rempli = true;
    }
    el.publiee.textContent = etat.message
      ? `En ligne depuis ${new Date(etat.misA).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.`
      : 'Aucune consigne en ligne.';
  }, document.getElementById('statut'));
})();

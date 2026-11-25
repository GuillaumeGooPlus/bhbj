'use strict';

(() => {
  // Délais au-delà desquels une demande passe à l'orange puis au rouge.
  const MINUTES_ORANGE = 5;
  const MINUTES_ROUGE = 10;

  const el = {
    liste: document.getElementById('liste'),
    vide: document.getElementById('vide'),
    compteur: document.getElementById('compteur'),
    statut: document.getElementById('statut'),
    demarrer: document.getElementById('demarrer'),
  };

  let demandes = [];
  let connues = null; // id → urgent, pour repérer les nouveautés
  let audio = null;

  /* ---------- Son ---------- */

  // Les navigateurs bloquent le son tant que l'écran n'a pas été touché : d'où le bouton « Démarrer ».
  el.demarrer.addEventListener('click', () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audio = new Ctx();
      audio.resume();
    } catch { /* pas de son disponible : l'alerte visuelle reste active */ }
    el.demarrer.hidden = true;
    bip([660, 880]);
  });

  function bip(frequences, dureeNote = 0.18) {
    if (!audio) return;
    let t = audio.currentTime;
    for (const f of frequences) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'square';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dureeNote);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + dureeNote + 0.02);
      t += dureeNote + 0.08;
    }
  }

  const alerteNouvelle = () => bip([880, 1175]);
  const alerteUrgente = () => bip([1320, 1320, 1320, 1320], 0.14);

  function flash() {
    document.body.classList.remove('flash');
    void document.body.offsetWidth; // relance l'animation
    document.body.classList.add('flash');
  }

  /* ---------- Affichage ---------- */

  function classeAge(creeeA) {
    const minutes = (App.maintenant() - creeeA) / 60000;
    if (minutes >= MINUTES_ROUGE) return 'age-2';
    if (minutes >= MINUTES_ORANGE) return 'age-1';
    return '';
  }

  function afficher() {
    el.vide.hidden = demandes.length > 0;
    el.compteur.textContent = demandes.length ? `${demandes.length} en attente` : '';
    el.liste.innerHTML = demandes
      .map(
        (d) => `
        <li class="carte ${d.urgent ? 'urgent' : ''} ${classeAge(d.creeeA)}" data-id="${d.id}" data-depuis="${d.creeeA}">
          <div class="info">
            <span class="num">n°${d.numero}</span>
            ${d.urgent ? '<span class="badge-urgent">URGENT</span>' : ''}
            <span class="temps">${App.duree(App.maintenant() - d.creeeA)}</span>
          </div>
          <p class="quoi"><span class="q">${d.qte}</span>${App.echapper(d.nom)}</p>
          <button type="button" class="btn-fait" data-fait="${d.id}" aria-label="Terminé : ${d.qte} ${App.echapper(d.nom)}">FAIT</button>
        </li>`
      )
      .join('');
  }

  // Mise à jour des chronomètres sans reconstruire la liste (aucun appui perdu).
  setInterval(() => {
    for (const carte of el.liste.querySelectorAll('.carte')) {
      const depuis = Number(carte.dataset.depuis);
      carte.querySelector('.temps').textContent = App.duree(App.maintenant() - depuis);
      carte.classList.remove('age-1', 'age-2');
      const age = classeAge(depuis);
      if (age) carte.classList.add(age);
    }
  }, 1000);

  el.liste.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-fait]');
    if (!b || b.disabled) return;
    b.disabled = true;
    b.textContent = '…';
    try {
      await App.api('POST', `/api/demandes/${b.dataset.fait}/fait`);
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
      b.textContent = 'FAIT';
    }
  });

  /* ---------- Temps réel ---------- */

  App.connecter((etat) => {
    demandes = etat.demandes;

    if (connues) {
      const nouvelles = demandes.filter((d) => !connues.has(d.id));
      const devenuesUrgentes = demandes.filter((d) => d.urgent && connues.get(d.id) === false);
      if (nouvelles.some((d) => d.urgent) || devenuesUrgentes.length) {
        alerteUrgente();
        flash();
      } else if (nouvelles.length) {
        alerteNouvelle();
        flash();
      }
    }
    connues = new Map(demandes.map((d) => [d.id, d.urgent]));

    afficher();
  }, el.statut, {
    annulation: (d) => {
      App.toast(`ANNULÉ : ${d.qte} ${d.nom} (n°${d.numero})`, 'erreur');
      bip([440, 330], 0.3);
    },
  });
})();

'use strict';

/* Fonctions partagées par les pages caisse et cuisine. */
const App = (() => {
  let decalage = 0; // différence entre l'horloge du serveur et celle de la tablette
  let jeton = null; // session des Réglages (code PIN)

  const definirJeton = (j) => (jeton = j);

  const maintenant = () => Date.now() + decalage;

  // crypto.randomUUID n'existe pas en http sur le réseau local : identifiant maison.
  const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  function echapper(texte) {
    return String(texte).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function duree(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  async function api(methode, url, corps) {
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: methode,
        headers: {
          ...(corps ? { 'Content-Type': 'application/json' } : {}),
          ...(jeton ? { 'X-Jeton': jeton } : {}),
        },
        body: corps ? JSON.stringify(corps) : undefined,
        cache: 'no-store',
        signal: ctrl.signal,
      });
      const donnees = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(donnees.erreur || `Erreur ${res.status}`);
        err.statut = res.status;
        throw err;
      }
      return donnees;
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof TypeError) throw new Error('Pas de connexion au serveur. Réessayez.');
      throw e;
    } finally {
      clearTimeout(minuteur);
    }
  }

  // Téléchargement d'un fichier protégé par le code PIN (export CSV).
  async function telecharger(url, nomFichier) {
    const res = await fetch(url, { headers: jeton ? { 'X-Jeton': jeton } : {}, cache: 'no-store' });
    if (!res.ok) {
      const donnees = await res.json().catch(() => ({}));
      const err = new Error(donnees.erreur || `Erreur ${res.status}`);
      err.statut = res.status;
      throw err;
    }
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(await res.blob());
    lien.download = nomFichier;
    document.body.appendChild(lien);
    lien.click();
    setTimeout(() => {
      URL.revokeObjectURL(lien.href);
      lien.remove();
    }, 1000);
  }

  /* Connexion temps réel, avec reconnexion automatique et surveillance. */
  // autresEvenements : { nomEvenement: fonction(donnees) } pour les signaux ponctuels.
  function connecter(surEtat, elStatut, autresEvenements = {}) {
    let source = null;
    let dernierSignal = 0;

    function statut(ok) {
      elStatut.classList.toggle('ok', ok);
      elStatut.textContent = ok ? 'Connecté' : 'Connexion perdue…';
    }

    function ouvrir() {
      if (source) source.close();
      source = new EventSource('/api/events');
      source.addEventListener('etat', (ev) => {
        dernierSignal = Date.now();
        const etat = JSON.parse(ev.data);
        decalage = etat.heureServeur - Date.now();
        statut(true);
        surEtat(etat);
      });
      for (const [nom, fn] of Object.entries(autresEvenements)) {
        source.addEventListener(nom, (ev) => fn(JSON.parse(ev.data)));
      }
      source.addEventListener('ping', () => {
        dernierSignal = Date.now();
        statut(true);
      });
      source.onerror = () => {
        statut(false);
        if (source.readyState === EventSource.CLOSED) setTimeout(ouvrir, 3000);
      };
    }

    // Si plus aucun signal depuis 40 s (wifi tombé sans erreur visible), on rouvre la connexion.
    setInterval(() => {
      if (dernierSignal && Date.now() - dernierSignal > 40000) {
        statut(false);
        dernierSignal = Date.now();
        ouvrir();
      }
    }, 5000);

    // Retour au premier plan de la tablette : on se reconnecte immédiatement.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - dernierSignal > 20000) ouvrir();
    });

    statut(false);
    ouvrir();
  }

  /* Son : les navigateurs ne l'autorisent qu'après un premier appui sur l'écran. */
  let audio = null;

  function debloquerSon() {
    if (audio) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audio = new Ctx();
      audio.resume();
    } catch { /* pas de son disponible : les alertes visuelles restent actives */ }
  }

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

  let minuteurToast;
  function toast(message, type = 'info') {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = `toast visible ${type}`;
    clearTimeout(minuteurToast);
    minuteurToast = setTimeout(() => (el.className = 'toast'), type === 'erreur' ? 5000 : 2500);
  }

  return { maintenant, nouvelId, echapper, duree, api, connecter, toast, debloquerSon, bip, definirJeton, telecharger };
})();

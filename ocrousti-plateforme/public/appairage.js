'use strict';

/* Appairage d'une tablette à sa boutique (mode en ligne). */
(() => {
  const deja = document.getElementById('deja');
  const form = document.getElementById('form-appairage');
  const champCode = document.getElementById('code');

  // Mise en forme pendant la saisie : majuscules et tiret au milieu (XXXX-XXXX).
  champCode.addEventListener('input', () => {
    const brut = champCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    champCode.value = brut.length > 4 ? `${brut.slice(0, 4)}-${brut.slice(4)}` : brut;
  });

  function afficherFormulaire() {
    deja.hidden = true;
    form.hidden = false;
    champCode.focus();
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const bouton = form.querySelector('button[type="submit"]');
    bouton.disabled = true;
    try {
      const r = await App.api('POST', '/api/appairage', { code: champCode.value, nom: document.getElementById('nom').value });
      const { nom, ville } = r.boutique;
      App.toast(`Appareil rattaché à ${ville ? `${nom} · ${ville}` : nom}`, 'succes');
      setTimeout(() => (location.href = '/'), 1200);
    } catch (e) {
      App.toast(e.message, 'erreur');
      bouton.disabled = false;
    }
  });

  document.getElementById('btn-changer').addEventListener('click', afficherFormulaire);

  (async () => {
    try {
      const res = await fetch('/api/appareil', { cache: 'no-store' });
      const infos = await res.json();
      if (res.ok && infos.mode === 'local') return void (location.href = '/');
      if (res.ok) {
        const { nom, ville } = infos.boutique;
        document.getElementById('deja-boutique').textContent = ville ? `${nom} · ${ville}` : nom;
        document.getElementById('deja-nom').textContent = infos.appareil;
        deja.hidden = false;
        return;
      }
    } catch { /* hors ligne : on affiche le formulaire */ }
    afficherFormulaire();
  })();
})();

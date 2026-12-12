'use strict';

/*
 * Service worker de l'application installée (« Installer l'application » dans Chrome).
 * Il ne met rien en cache : tout vient du serveur, comme dans le navigateur.
 * Seul rôle : si le réseau tombe à l'ouverture d'une page, afficher « Connexion perdue »
 * avec un nouvel essai automatique, au lieu de la page d'erreur du navigateur.
 * L'API et les flux temps réel ne passent pas par ici.
 */
const PAGE_HORS_LIGNE = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connexion perdue</title>
<style>
  html,body{height:100%;margin:0}
  body{display:grid;place-items:center;background:#000;color:#fff;font:600 1.3rem system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
  h1{color:#ffeb00;font-size:2rem;margin:0 0 12px}
  button{margin-top:24px;padding:16px 28px;border:0;border-radius:14px;background:#ffeb00;color:#000;font:800 1.3rem system-ui,sans-serif}
</style></head>
<body><div>
  <h1>Connexion perdue</h1>
  <p>Vérifiez le Wi-Fi de la tablette.<br>Nouvel essai automatique toutes les 5 secondes…</p>
  <button type="button" onclick="location.reload()">Réessayer maintenant</button>
</div>
<script>setInterval(function(){fetch('/api/sante',{cache:'no-store'}).then(function(r){if(r.ok)location.reload()}).catch(function(){})},5000);</script>
</body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (ev) => {
  if (ev.request.mode !== 'navigate') return;
  ev.respondWith(
    fetch(ev.request).catch(() => new Response(PAGE_HORS_LIGNE, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    }))
  );
});

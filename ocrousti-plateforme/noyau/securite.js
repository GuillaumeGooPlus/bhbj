'use strict';

/*
 * Code PIN des Réglages, commun à toutes les applications.
 * Protection contre les erreurs de manipulation, pas une sécurité forte (HTTP sur le réseau local).
 */

const crypto = require('crypto');
const { ErreurClient } = require('./http');

const PIN_PAR_DEFAUT = '1234';
const DUREE_SESSION_MS = 12 * 60 * 60 * 1000;
const ESSAIS_MAX = 5;
const BLOCAGE_MS = 30000;

// lirePin() : { sel, hash } ou null ; enregistrerPin(valeur) : sauvegarde.
function creerSecurite({ lirePin, enregistrerPin }) {
  const sessions = new Map(); // jeton → date d'expiration
  let essaisRates = 0;
  let bloqueJusqua = 0;

  const hacher = (pin, sel) => crypto.scryptSync(String(pin), sel, 32).toString('hex');
  const formatValide = (pin) => typeof pin === 'string' && /^\d{4,8}$/.test(pin);

  function verifier(pin) {
    const enregistre = lirePin();
    if (!enregistre) return pin === PIN_PAR_DEFAUT;
    const attendu = Buffer.from(enregistre.hash, 'hex');
    const recu = Buffer.from(hacher(pin, enregistre.sel), 'hex');
    return attendu.length === recu.length && crypto.timingSafeEqual(attendu, recu);
  }

  return {
    connexion(pin) {
      const maintenant = Date.now();
      if (maintenant < bloqueJusqua) {
        const s = Math.ceil((bloqueJusqua - maintenant) / 1000);
        throw new ErreurClient(`Trop d'essais. Réessayez dans ${s} secondes.`, 429);
      }
      if (!formatValide(pin) || !verifier(pin)) {
        essaisRates++;
        if (essaisRates >= ESSAIS_MAX) {
          essaisRates = 0;
          bloqueJusqua = maintenant + BLOCAGE_MS;
        }
        throw new ErreurClient('Code incorrect.', 401);
      }
      essaisRates = 0;
      for (const [j, exp] of sessions) if (exp < maintenant) sessions.delete(j);
      const jeton = crypto.randomBytes(24).toString('hex');
      sessions.set(jeton, maintenant + DUREE_SESSION_MS);
      return { jeton, pinParDefaut: !lirePin() };
    },

    exigerSession(req) {
      const jeton = req.headers['x-jeton'];
      const expiration = jeton && sessions.get(jeton);
      if (!expiration || expiration < Date.now()) throw new ErreurClient('Code PIN requis.', 401);
    },

    changerPin(pin) {
      if (!formatValide(pin)) throw new ErreurClient('Le code doit contenir de 4 à 8 chiffres.');
      const sel = crypto.randomBytes(16).toString('hex');
      enregistrerPin({ sel, hash: hacher(pin, sel) });
      return { ok: true };
    },

    pinParDefaut: () => !lirePin(),

    // Code remis à zéro par l'administrateur : les sessions ouvertes avec l'ancien code sont fermées.
    fermerSessions: () => sessions.clear(),
  };
}

module.exports = { creerSecurite };

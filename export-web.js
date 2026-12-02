/**
 * Export automatique de WEB.json — à coller dans la console (F12) de la page ouidropaccess du back-end.
 *
 * Principe : le script écoute les requêtes de la page. Au premier appel vers
 *   .../v3/facilities/<site>/lockers?offset=…&limit=…
 * il récupère la réponse et ses en-têtes (dont le jeton d'autorisation, qui ne quitte jamais votre
 * navigateur), complète par les pages suivantes si la liste dépasse « limit » (pagination offset/limit),
 * puis télécharge WEB.json au format attendu par Sync-Lockers.
 *
 * 1. Coller ce script dans la console + Entrée.
 * 2. Ouvrir (ou rafraîchir) la liste des casiers du site voulu dans l'application.
 * 3. WEB.json se télécharge tout seul.
 */
(() => {
  const PAGE_SIZE = 500;            // taille de page demandée en cas de pagination
  if (window.__syncLockersHook) { console.log('[Sync-Lockers] déjà actif : rafraîchissez la liste des casiers.'); return; }
  window.__syncLockersHook = true;
  let started = false;
  const origFetch = window.fetch.bind(window);
  const origOpen = XMLHttpRequest.prototype.open, origSet = XMLHttpRequest.prototype.setRequestHeader, origSend = XMLHttpRequest.prototype.send;

  const isLockerPage = (j) => j && Array.isArray(j.data) && j.data.length && j.data[0] && 'lockerNumber' in j.data[0];
  const isLockerUrl = (u) => /\/lockers(\?|$)/.test(String(u));

  function stop() {
    window.__syncLockersHook = false;
    window.fetch = origFetch;
    XMLHttpRequest.prototype.open = origOpen; XMLHttpRequest.prototype.setRequestHeader = origSet; XMLHttpRequest.prototype.send = origSend;
  }

  async function harvest(url, headers, first) {
    started = true;
    try {
      const u0 = new URL(url, location.href);
      const total = first.total != null ? first.total : (first.count != null ? first.count : null);
      let all = [...first.data];
      const startOffset = +(u0.searchParams.get('offset') || 0);
      const limit = +(u0.searchParams.get('limit') || first.data.length || PAGE_SIZE);
      console.log(`[Sync-Lockers] 1re réponse : ${first.data.length} casiers${total != null ? ' sur ' + total : ''}`);

      // Pagination : seulement si la liste n'est pas complète
      let offset = startOffset + first.data.length;
      while (total != null && startOffset === 0 && all.length < total) {
        const u = new URL(u0);
        u.searchParams.set('offset', offset);
        u.searchParams.set('limit', limit);
        u.searchParams.delete('page');
        // même requête que l'application : pas de cookies (credentials par défaut), mêmes en-têtes
        const r = await origFetch(u.toString(), { headers });
        if (!r.ok) { console.error('[Sync-Lockers] échec', r.status, 'à offset', offset); break; }
        const j = await r.json();
        if (!Array.isArray(j.data) || j.data.length === 0) break;
        all.push(...j.data);
        offset += j.data.length;
        console.log(`[Sync-Lockers] ${all.length}/${total}`);
      }

      const seen = new Set();
      const data = all.filter((x) => (x.id && seen.has(x.id) ? false : (x.id && seen.add(x.id), true)));
      const out = { currentPage: 1, lastPage: 1, count: data.length, total: data.length, data };
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      const facility = (u0.pathname.match(/facilities\/([^/]+)/) || [])[1] || 'WEB';
      a.href = URL.createObjectURL(blob); a.download = 'WEB.json';
      document.body.appendChild(a); a.click(); a.remove();
      console.log(`[Sync-Lockers] WEB.json téléchargé : ${data.length} casiers (${facility})` + (total != null && data.length < total ? ` — attention : ${total} attendus` : ''));
    } catch (e) {
      console.error('[Sync-Lockers] erreur :', e);
      started = false;
      return;
    }
    stop();
  }

  const headersToObj = (h) => { const o = {}; try { new Headers(h || {}).forEach((v, k) => { o[k] = v; }); } catch (e) { } return o; };

  // --- fetch
  window.fetch = async function (input, init) {
    const res = await origFetch(input, init);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || String(input);
      if (!started && isLockerUrl(url)) {
        const j = await res.clone().json();
        if (isLockerPage(j)) harvest(url, headersToObj((init && init.headers) || (input && input.headers)), j);
      }
    } catch (e) { /* réponse non JSON : ignorée */ }
    return res;
  };

  // --- XHR (au cas où l'application n'utilise pas fetch)
  XMLHttpRequest.prototype.open = function (m, u) { this.__u = u; this.__h = {}; return origOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (this.__h) this.__h[k] = v; return origSet.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => {
      try { if (!started && isLockerUrl(this.__u)) { const j = JSON.parse(this.responseText); if (isLockerPage(j)) harvest(this.__u, this.__h, j); } } catch (e) { }
    });
    return origSend.apply(this, arguments);
  };

  console.log('[Sync-Lockers] en écoute : ouvrez ou rafraîchissez la liste des casiers.');
})();
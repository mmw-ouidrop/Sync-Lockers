/**
 * Export automatique de WEB.json — à coller dans la console (F12) de la page web du back-end.
 *
 * Principe : le script écoute les requêtes réseau de la page. Il suffit de recharger / changer de
 * page UNE fois dans la liste des casiers : il repère la requête paginée (réponse contenant
 * "data" + "lockerNumber"), la rejoue pour toutes les pages (paramètre "page"), puis télécharge
 * WEB.json au format attendu par Sync-Lockers.
 *
 * 1. Coller ce script dans la console + Entrée.
 * 2. Sur la page, cliquer sur « page suivante » (ou rafraîchir la liste).
 * 3. Le fichier WEB.json se télécharge tout seul.
 *
 * Réglages si besoin : PAGE_PARAM (nom du paramètre de page), PER_PAGE_PARAM (ex. 'perPage' pour
 * demander plus de lignes à la fois ; laisser '' pour ne pas y toucher).
 */
(() => {
  const PAGE_PARAM = 'page';
  const PER_PAGE_PARAM = '';      // ex. 'perPage'
  const PER_PAGE_VALUE = 100;
  if (window.__syncLockersHook) { console.log('[Sync-Lockers] déjà actif : changez de page dans la liste.'); return; }
  window.__syncLockersHook = true;
  let started = false;

  const isLockerPage = (j) => j && Array.isArray(j.data) && j.data.length && j.data[0] && 'lockerNumber' in j.data[0];

  async function harvest(url, headers, first) {
    started = true;
    const u0 = new URL(url, location.href);
    const all = [];
    const last = first.lastPage || 1;
    console.log(`[Sync-Lockers] ${first.total || '?'} casiers sur ${last} pages — récupération…`);
    for (let p = 1; p <= last; p++) {
      const u = new URL(u0);
      u.searchParams.set(PAGE_PARAM, p);
      if (PER_PAGE_PARAM) u.searchParams.set(PER_PAGE_PARAM, PER_PAGE_VALUE);
      const r = await window.__origFetch(u.toString(), { headers, credentials: 'include' });
      if (!r.ok) { console.error('[Sync-Lockers] échec page', p, r.status); break; }
      const j = await r.json();
      all.push(...j.data);
      console.log(`[Sync-Lockers] page ${p}/${last} (${all.length} casiers)`);
    }
    const seen = new Set();
    const data = all.filter((x) => (seen.has(x.id) ? false : seen.add(x.id)));
    const out = { currentPage: 1, lastPage: 1, count: data.length, total: data.length, data };
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'WEB.json';
    document.body.appendChild(a); a.click(); a.remove();
    console.log(`[Sync-Lockers] WEB.json téléchargé : ${data.length} casiers` + (first.total && data.length < first.total ? ` (attendu ${first.total} — vérifiez PAGE_PARAM)` : ''));
    window.__syncLockersHook = false; window.fetch = window.__origFetch;
  }

  // --- fetch
  window.__origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const res = await window.__origFetch(input, init);
    try {
      if (!started) {
        const j = await res.clone().json();
        if (isLockerPage(j)) {
          const url = typeof input === 'string' ? input : input.url;
          const h = {}; new Headers((init && init.headers) || (input.headers) || {}).forEach((v, k) => { h[k] = v; });
          harvest(url, h, j);
        }
      }
    } catch (e) { /* réponse non JSON : ignorée */ }
    return res;
  };

  // --- XHR (au cas où la page n'utilise pas fetch)
  const oOpen = XMLHttpRequest.prototype.open, oSet = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (m, u) { this.__u = u; this.__h = {}; return oOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { this.__h[k] = v; return oSet.apply(this, arguments); };
  const oSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => {
      try { if (!started) { const j = JSON.parse(this.responseText); if (isLockerPage(j)) harvest(this.__u, this.__h, j); } } catch (e) {}
    });
    return oSend.apply(this, arguments);
  };
  console.log('[Sync-Lockers] en écoute : changez de page dans la liste des casiers.');
})();

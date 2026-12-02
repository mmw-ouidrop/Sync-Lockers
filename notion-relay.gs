/**
 * Relais Notion pour Sync-Lockers — Google Apps Script
 *
 * Installation (5 min) :
 * 1. Notion : https://www.notion.so/profile/integrations > « Nouvelle intégration » (interne).
 *    Copier le « secret » (token). Puis, dans Notion, ouvrir la base des casiers/racks
 *    ET la base des sites > ••• > Connexions > ajouter l'intégration (lecture + mise à jour du contenu).
 * 2. https://script.google.com > Nouveau projet > coller ce fichier.
 * 3. Paramètres du projet > Propriétés du script, ajouter :
 *      NOTION_TOKEN   = secret de l'intégration
 *      DATABASE_ID    = identifiant de la base des RACKS ET CASIERS (32 caractères dans l'URL de la base)
 *      SITES_DB_ID    = identifiant de la base des SITES (celle liée en relation depuis la base casiers)
 *      SHARED_SECRET  = mot de passe de votre choix (à saisir aussi dans l'interface)
 *      SITE_PROP      = (optionnel) nom de la propriété relation du site ; défaut « 🤖 Site »
 *      STATE_PROP     = (optionnel) nom de la propriété d'état ; défaut « État »
 * 4. Déployer > Nouveau déploiement > Application web >
 *      Exécuter en tant que : Moi · Qui a accès : Tout le monde > copier l'URL en /exec.
 * 5. Dans Sync-Lockers : bouton ⚙ > coller l'URL et le secret > Tester.
 *
 * Après toute modification du code : Déployer > Gérer les déploiements > Modifier > Nouvelle version.
 *
 * Dans l'interface : bouton « Importer Notion » > les sites sont chargés > choisir un site > importer.
 *
 * Utilisable aussi directement dans le navigateur :
 *   <URL>?action=sites&secret=XXX                              -> liste des sites (id + nom)
 *   <URL>?action=list&secret=XXX&siteId=<id>&siteName=<nom>&format=csv   -> CSV (Name,Site,État) du site
 *   ...&states=KO,DEAD,Sacrifice                                -> uniquement ces états
 */

var NOTION_VERSION = '2022-06-28';
var ALLOWED_STATES = ['Sous surveillance', 'Sacrifice', 'KO', 'DEAD', 'Diag tech', 'Remis', 'Colis'];

function cfg_() {
  var p = PropertiesService.getScriptProperties();
  return {
    token: p.getProperty('NOTION_TOKEN'),
    db: p.getProperty('DATABASE_ID'),
    secret: p.getProperty('SHARED_SECRET'),
    sitesDb: p.getProperty('SITES_DB_ID'),
    siteProp: p.getProperty('SITE_PROP') || '🤖 Site',
    stateProp: p.getProperty('STATE_PROP') || 'État'
  };
}

function doGet(e) { return handle_(e && e.parameter ? e.parameter : {}); }

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Corps JSON invalide' }); }
  return handle_(body);
}

function handle_(q) {
  try {
    var c = cfg_();
    if (!c.token || !c.db || !c.secret) return json_({ ok: false, error: 'Propriétés du script manquantes (NOTION_TOKEN, DATABASE_ID, SHARED_SECRET)' });
    if (q.secret !== c.secret) return json_({ ok: false, error: 'Secret invalide' });

    if (q.action === 'ping') return json_({ ok: true });

    if (q.action === 'sites') {
      if (!c.sitesDb) return json_({ ok: false, error: 'Propriété SITES_DB_ID manquante' });
      return json_({ ok: true, items: listSites_(c) });
    }

    if (q.action === 'list') {
      if (!/^[0-9a-f-]{32,36}$/i.test(String(q.siteId))) return json_({ ok: false, error: 'siteId manquant ou invalide' });
      var items = listPages_(c, q.siteId);
      if (q.states) {
        var wanted = String(q.states).split(',').map(function (s) { return s.trim().toUpperCase(); });
        items = items.filter(function (it) { return wanted.indexOf(String(it.state).toUpperCase()) >= 0; });
      }
      if (q.format === 'csv') {
        var esc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
        var lines = ['Name,🤖 Site,État'].concat(items.map(function (it) { return [esc(it.name), esc(q.siteName || ''), esc(it.state)].join(','); }));
        return ContentService.createTextOutput(lines.join('\n')).setMimeType(ContentService.MimeType.TEXT);
      }
      return json_({ ok: true, site: q.siteName || '', items: items });
    }

    if (q.action === 'update') {
      if (ALLOWED_STATES.indexOf(q.state) < 0) return json_({ ok: false, error: 'État non autorisé : ' + q.state });
      if (!/^[0-9a-f-]{32,36}$/i.test(String(q.pageId))) return json_({ ok: false, error: 'pageId invalide' });
      updateState_(c, q.pageId, q.state);
      return json_({ ok: true });
    }
    return json_({ ok: false, error: 'Action inconnue' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function notion_(c, method, path, payload) {
  var res = UrlFetchApp.fetch('https://api.notion.com/v1' + path, {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + c.token, 'Notion-Version': NOTION_VERSION },
    payload: payload ? JSON.stringify(payload) : undefined,
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var data = JSON.parse(res.getContentText() || '{}');
  if (code >= 300) throw new Error('Notion ' + code + ' : ' + (data.message || res.getContentText()));
  return data;
}

function titleOf_(pg) {
  var name = '';
  Object.keys(pg.properties).forEach(function (k) {
    var pr = pg.properties[k];
    if (pr.type === 'title') name = pr.title.map(function (t) { return t.plain_text; }).join('');
  });
  return name;
}

function listSites_(c) {
  var out = [], cursor;
  do {
    var body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    var r = notion_(c, 'post', '/databases/' + c.sitesDb + '/query', body);
    r.results.forEach(function (pg) { out.push({ id: pg.id, name: titleOf_(pg) }); });
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  out.sort(function (a, b) { return a.name.localeCompare(b.name); });
  return out;
}

function listPages_(c, siteId) {
  var out = [], cursor;
  do {
    var body = { page_size: 100, filter: { property: c.siteProp, relation: { contains: siteId } } };
    if (cursor) body.start_cursor = cursor;
    var r = notion_(c, 'post', '/databases/' + c.db + '/query', body);
    r.results.forEach(function (pg) {
      var name = '', state = '';
      Object.keys(pg.properties).forEach(function (k) {
        var pr = pg.properties[k];
        if (pr.type === 'title') name = pr.title.map(function (t) { return t.plain_text; }).join('');
      });
      var sp = pg.properties[c.stateProp];
      if (sp) {
        if (sp.type === 'status' && sp.status) state = sp.status.name;
        else if (sp.type === 'select' && sp.select) state = sp.select.name;
      }
      out.push({ id: pg.id, name: name, state: state });
    });
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return out;
}

function updateState_(c, pageId, state) {
  // le type de la propriété (status ou select) est détecté sur la page elle-même
  var pg = notion_(c, 'get', '/pages/' + pageId);
  var sp = pg.properties[c.stateProp];
  if (!sp) throw new Error('Propriété « ' + c.stateProp + ' » introuvable sur la page');
  var props = {};
  if (sp.type === 'status') props[c.stateProp] = { status: { name: state } };
  else if (sp.type === 'select') props[c.stateProp] = { select: { name: state } };
  else throw new Error('Type de propriété non géré : ' + sp.type);
  notion_(c, 'patch', '/pages/' + pageId, { properties: props });
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

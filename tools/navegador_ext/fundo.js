/* OpenRange TV — background page: the portal's commands go to the page, the page's state goes to the portal
   (tools/navegador.py). One tab only (kiosk): a page that opens another tab gets its URL in the first one. */
'use strict';
var BASE = 'http://127.0.0.1:' + OR_CFG.porta + '/api/nav/ext/';
var topo = {}, video = null, quadroVideo = null, enviado = '', ultimoEnvio = 0;

function postar(obj) {
  obj.s = OR_CFG.segredo;
  return fetch(BASE + 'estado', { method: 'POST', body: JSON.stringify(obj) }).catch(function () {});
}

function principal() {
  return browser.tabs.query({}).then(function (abas) {
    if (!abas.length) return browser.tabs.create({ url: 'about:blank' });
    abas.sort(function (a, b) { return a.id - b.id; });
    return abas[0];
  });
}

browser.tabs.onCreated.addListener(function (nova) {
  setTimeout(function () {
    principal().then(function (a) {
      if (a.id === nova.id) return;
      browser.tabs.get(nova.id).then(function (t) {
        if (t.url && /^https?:/.test(t.url)) browser.tabs.update(a.id, { url: t.url, active: true });
        browser.tabs.remove(nova.id);
      }, function () {});
    });
  }, 700);
});

// a new document in the top frame: the old video is gone
browser.webNavigation.onCommitted.addListener(function (d) {
  if (d.frameId === 0) { video = null; quadroVideo = null; topo = {}; relatar(true); }
  else if (d.frameId === quadroVideo) { video = null; quadroVideo = null; relatar(true); }
});

function modo() {
  if (topo.forcaModo) return topo.forcaModo;
  return video && video.grande && (video.tocando || video.t > 1) && !video.acabou ? 'video' : 'nav';
}

function relatar(ja) {
  var e = {
    modo: modo(), url: topo.url || '', titulo: topo.titulo || '', foco: topo.foco || null,
    editavel: !!topo.editavel, inicial: !!topo.inicial, site: topo.site || '', aviso: topo.aviso || '',
    controles: !!topo.controles, pular: topo.pular || '',
    video: video ? { t: video.t, dur: video.dur, pausado: video.pausado, fim: !!video.fim, carregando: video.carregando,
                     titulo: video.titulo || topo.tituloVideo || '' } : null
  };
  var semTempo = JSON.stringify(e, function (k, v) { return k === 't' ? undefined : v; });
  var agora = Date.now();
  // the time alone changes every 0.5 s: sent at most once a second
  if (!ja && semTempo === enviado && agora - ultimoEnvio < 1000) return;
  enviado = semTempo; ultimoEnvio = agora;
  postar({ estado: e });
}

browser.runtime.onMessage.addListener(function (m, sender) {
  if (!sender.tab) return;
  if (m.tipo === 'topo' && sender.frameId === 0) { topo = m.estado; relatar(m.ja); }
  else if (m.tipo === 'video') {
    if (m.estado) {
      // the biggest video wins when several frames have one
      if (quadroVideo === null || quadroVideo === sender.frameId || !video || m.estado.area > video.area) {
        video = m.estado; quadroVideo = sender.frameId;
      }
    } else if (quadroVideo === sender.frameId) { video = null; quadroVideo = null; }
    relatar(false);
  } else if (m.tipo === 'cr-cred') {
    return Promise.resolve(/(^|\.)crunchyroll\.com$/.test(new URL(sender.url).hostname) ? crCred : null);
  } else if (m.tipo === 'para-video') {
    return paraVideo(m.cmd);
  }
});

// ---------------- Crunchyroll's API credentials (www/crunchyroll/, tools/crunchyroll.py) ----------------
// The site's own token request is watched (its Basic client header and form: device id/type, profile), so the
// Crunchyroll tab can ask for fresh tokens by itself, even parked on a page without the site's app. The token and
// these values never leave Firefox: API calls run in the tab (sites.js, crunchyroll.api).
var CR_TOKEN = 'https://www.crunchyroll.com/auth/v1/token';
var crCred = null, crForms = {};
browser.storage.local.get('crCred').then(function (r) { if (r && r.crCred && !crCred) crCred = r.crCred; }, function () {});
browser.webRequest.onBeforeRequest.addListener(function (d) {
  if (d.method === 'POST' && d.requestBody && d.requestBody.formData) crForms[d.requestId] = d.requestBody.formData;
}, { urls: [CR_TOKEN] }, ['requestBody']);
browser.webRequest.onBeforeSendHeaders.addListener(function (d) {
  var form = crForms[d.requestId]; delete crForms[d.requestId];
  if (d.tabId < 0) return;                                      // ours (the extension's own) are not the site's
  var auth = (d.requestHeaders || []).filter(function (h) { return /^authorization$/i.test(h.name); })[0];
  if (!auth || !/^Basic /.test(auth.value) || !form) return;
  var f = {};
  Object.keys(form).forEach(function (k) { f[k] = form[k][0]; });
  if (f.grant_type !== 'etp_rt_cookie') return;
  crCred = { basic: auth.value, form: f, em: Date.now() };
  browser.storage.local.set({ crCred: crCred }).catch(function () {});
}, { urls: [CR_TOKEN] }, ['requestHeaders']);

function paraVideo(cmd) {
  if (quadroVideo === null) return Promise.resolve({ erro: 'sem vídeo' });
  return principal().then(function (a) { return browser.tabs.sendMessage(a.id, cmd, { frameId: quadroVideo }); });
}

function executar(c) {
  return principal().then(function (a) {
    if (c.tipo === 'abrir') return browser.tabs.update(a.id, { url: c.url }).then(function () { return { ok: true }; });
    if (c.tipo === 'tv') { enviado = ''; return browser.tabs.sendMessage(a.id, c, { frameId: 0 }).catch(function () {}); }
    if (c.tipo === 'seek' || c.tipo === 'pausar' || c.tipo === 'video' || c.tipo === 'player') return paraVideo(c);
    return browser.tabs.sendMessage(a.id, c, { frameId: c.quadro || 0 });
  }).then(function (res) {
    if (c.id) postar({ id: c.id, resultado: res === undefined ? null : res });
  }, function (e) {
    if (c.id) postar({ id: c.id, resultado: { erro: String(e) } });
  });
}

function ciclo() {
  fetch(BASE + 'comandos?espera=20&s=' + OR_CFG.segredo).then(function (r) { return r.json(); }).then(function (cmds) {
    // the native app's API calls run at once, side by side: a slow one never holds a key back
    var seq = (cmds || []).filter(function (c) { if (/^cr-/.test(c.tipo)) { executar(c); return false; } return true; });
    return seq.reduce(function (p, c) { return p.then(function () { return executar(c); }); }, Promise.resolve());
  }).catch(function () { return new Promise(function (r) { setTimeout(r, 1000); }); }).then(ciclo);
}
ciclo();

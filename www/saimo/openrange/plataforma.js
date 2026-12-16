/* OpenRange platform layer for SaimoTV (tools/saimo.py). Runs before saimo-tv.js. ES5: the TV is Chrome 56.
 *  - SaimoTV runs on its "browser" platform: Back = 8 is one of its back keys, colour/media keys are standard codes.
 *  - Leaving (its exitApp, patched to call window.close()) → the OpenRange launcher. At its home Back leaves when
 *    pressed twice within 2 s; after the first press a notice says so (the app only logs it).
 *  - The TV's clock runs in UTC: dates are shown in the PC's time zone (__OPENRANGE__.fuso, minutes east of UTC).
 *  - Page errors and console.error → the PC log (logs/relatorios/eventos.jsonl, app "saimo").
 *  - No MediaSource: hls.js never runs (MSE players drop frames and stall on this TV). SaimoTV's webOS player
 *    (patched in) then plays every source in the TV's native player through <video src>.
 *  - Sources through the PC (tools/mkvfiltro.py), only those of SaimoTV's player (it leaves them in window.__orCab):
 *      a file (MKV, an addon's debrid link, a VOD from an Xtream list) → /openrange/video: the file's own subtitles
 *        hidden (the TV would draw its default one), the source's headers sent, and AV1/4K/HDR/DTS converted by the
 *        PC when that is on (asked first, synchronously, as for Nuvio: /openrange/video/decidir; the PC reads a
 *        MKV's header, other files with ffprobe); a .ts/.mp4/.mov without headers is asked about the same way but
 *        plays straight from the source unless it is converted;
 *      a live channel or HLS playlist → straight to the source, unless it asked for request headers (#EXTVLCOPT
 *        http-referrer/http-user-agent): then passed through the PC as it comes (/openrange/video?…&vivo=1) or, for
 *        HLS, with its playlists rewritten (/openrange/lista.m3u8). IPTV providers often allow one connection per
 *        account: a live channel without headers never gets a second one from the PC.
 *    SaimoTV still reads its own URL back from src/currentSrc.
 */
(function () {
  'use strict';
  var w = window, cfg = w.__OPENRANGE__ || {};

  // --- PC log -------------------------------------------------------------------------------------------------
  var enviados = 0;
  function enviar(tipo, msg) {
    if (enviados++ > 200) return;
    try {
      var x = new XMLHttpRequest();
      x.open('POST', '/relatorio', true);
      x.setRequestHeader('Content-Type', 'application/json');
      x.send(JSON.stringify({ tipo: tipo, app: 'saimo', msg: String(msg).slice(0, 600), quando: new Date().toISOString() }));
    } catch (e) { /* no network */ }
  }
  w.__orLog = function (msg) { enviar('log', msg); };
  w.addEventListener('error', function (ev) {
    enviar('erro', (ev.message || 'erro') + ' @ ' + String(ev.filename || '').replace(location.origin, '') + ':' + ev.lineno);
  });
  w.addEventListener('unhandledrejection', function (ev) {
    var r = ev && ev.reason;
    enviar('erro', 'promise: ' + (r && (r.stack || r.message) || r));
  });
  // an object as JSON, URLs without their query (tokens, list passwords) and long strings cut
  function texto(v) {
    if (!v || typeof v !== 'object') return String(v).replace(/(https?:\/\/[^?#\s"]*)[?#][^\s"]*/g, '$1?…');
    try {
      return JSON.stringify(v, function (k, x) {
        return typeof x === 'string' ? x.replace(/(https?:\/\/[^?#\s"]*)[?#][^\s"]*/g, '$1?…').slice(0, 160) : x;
      });
    } catch (e) { return String(v); }
  }
  if (w.console) {
    var errOriginal = console.error, infoOriginal = console.info;
    console.error = function () {
      try {
        var a = arguments[0];
        enviar('log', 'console.error: ' + (a && a.stack ? a.stack : Array.prototype.map.call(arguments, texto).join(' ')));
      } catch (e) {}
      return errOriginal.apply(console, arguments);
    };
    // what SaimoTV says about itself goes to the PC log too (platform, player picked); its "press Back again to
    // leave" becomes a notice on screen
    console.info = function () {
      try {
        var m = String(arguments[0] || '');
        if (/Pressione VOLTAR novamente/.test(m)) aviso('Aperte Voltar de novo para sair');
        else if (/^\[SaimoTV\] (Plataforma detectada|Usando player|Navegando para tela)/.test(m)) enviar('log', m);
      } catch (e) {}
      return infoOriginal.apply(console, arguments);
    };
  }

  // --- notice ---------------------------------------------------------------------------------------------------
  // In the DOM from the start (hidden by visibility): Chrome 56 shows no text until a web font has loaded.
  var caixa = null, tempo = 0;
  function aviso(msg, ms) {
    if (!caixa) return;
    caixa.textContent = msg;
    caixa.style.visibility = 'visible';
    clearTimeout(tempo);
    tempo = setTimeout(function () { caixa.style.visibility = 'hidden'; }, ms || 2500);
  }
  w.__orAviso = aviso;
  document.addEventListener('DOMContentLoaded', function () {
    caixa = document.createElement('div');
    caixa.id = 'or-aviso';
    caixa.style.cssText = 'position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:2147483646;' +
      'visibility:hidden;padding:18px 36px;border-radius:14px;background:rgba(10,12,18,.92);color:#fff;' +
      'font-size:30px;line-height:1.3;box-shadow:0 8px 30px rgba(0,0,0,.5);pointer-events:none';
    caixa.textContent = '.';
    document.body.appendChild(caixa);
  });

  // --- the TV's native player: where it blocks ---------------------------------------------------------------------
  // Leaving the live screen for the guide and back (stop, then the same channel again, in a window) froze the page on
  // the TV for minutes (2026-12-15; fine in Chrome 56). Each load()/src change/removal on SaimoTV's <video> is logged
  // BEFORE it runs (the request leaves even if the call then blocks the page) and again when it took > 300 ms. URLs: host and last
  // path segment only (an Xtream URL holds the account's user and password in its path).
  (function () {
    var M = w.HTMLMediaElement && HTMLMediaElement.prototype, E = w.Element && Element.prototype;
    if (!M || !E) return;
    function medir(v, nome, fn) {
      if (!v || v.id !== 'tv-video') return fn();
      var t0 = Date.now();
      enviar('log', 'vídeo: ' + nome + ' (t=' + (+v.currentTime || 0).toFixed(1) + ' s, estado ' + v.readyState +
        ', ' + (v.style.width || '?') + ')');
      try { return fn(); } finally {
        var dt = Date.now() - t0;
        if (dt > 300) enviar('log', 'vídeo: ' + nome + ' bloqueou a página por ' + dt + ' ms');
      }
    }
    var load = M.load;
    M.load = function () { var v = this; return medir(v, 'load()', function () { return load.call(v); }); };
    var rem = E.removeAttribute;
    E.removeAttribute = function (n) {
      var v = this, a = arguments;
      return String(n).toLowerCase() === 'src' ? medir(v, 'tirar src', function () { return rem.apply(v, a); }) : rem.apply(v, a);
    };
    var d = Object.getOwnPropertyDescriptor(M, 'src');
    if (d && d.set && d.configurable) Object.defineProperty(M, 'src', { configurable: true, enumerable: d.enumerable, get: d.get,
      set: function (u) { var v = this; medir(v, 'src = ' + (u ? String(u).replace(/[?#].*$/, '').replace(/^(\w+:\/\/[^\/]*)\/(?:.*\/)?/, '$1/…/').slice(-70) : '""'), function () { d.set.call(v, u); }); } });
  })();

  // --- no MSE -------------------------------------------------------------------------------------------------
  ['MediaSource', 'WebKitMediaSource', 'ManagedMediaSource', 'SourceBuffer', 'WebKitSourceBuffer'].forEach(function (k) {
    try { delete w[k]; } catch (e) {}
    try { if (w[k]) w[k] = undefined; } catch (e) {}
  });

  // --- sources through the PC -----------------------------------------------------------------------------------
  var VIA = '/openrange/video?u=', LISTA = '/openrange/lista.m3u8?u=', LEG = '/openrange/video/';
  var convertidos = {}, cabs = {}, vistos = {};
  function deSaimo(url) { var c = w.__orCab; return c && c.u === url ? c : null; }
  function cabDe(url) {              // '&h=…' for a source that asked for headers, '' otherwise
    var c = deSaimo(url);
    if (c && cabs[url] === undefined) {
      var h = {}, n = [], todos = {}, k;
      for (k in c.h || {}) todos[k] = c.h[k];
      if (c.r) todos.Referer = c.r;              // an M3U's #EXTVLCOPT:http-referrer / http-user-agent
      if (c.a) todos['User-Agent'] = c.a;
      for (k in todos) if (String(k).trim() && todos[k] != null && String(todos[k]).trim()) { h[k] = String(todos[k]); n.push(k); }
      cabs[url] = n.length ? '&h=' + encodeURIComponent(JSON.stringify(h)) : '';
      if (n.length) enviar('log', 'a fonte pede cabeçalhos (' + n.join(', ') + '): o PC os envia');
    }
    return cabs[url] || '';
  }
  function base() { return location.protocol + '//' + location.host; }
  function uma(chave, msg) { if (!vistos[chave]) { vistos[chave] = 1; enviar('log', msg); } }
  // the URL the TV's player is given for SaimoTV's `url` ('' = the source itself)
  function destino(url, tipo) {
    var c = deSaimo(url);
    if (!c || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return '';
    var a = document.createElement('a');
    a.href = url;
    if (a.host === location.host) return '';
    var cab = cabDe(url), hls = /\.m3u8?$/i.test(a.pathname) || /mpegurl/i.test(tipo || '');
    if (hls || /\.mpd$/i.test(a.pathname)) {
      if (!cab || !hls) return '';
      uma('l' + a.host, 'canal HLS pelo PC, com os cabeçalhos da fonte: ' + a.host);
      return base() + LISTA + encodeURIComponent(url) + cab;
    }
    if (c.l) {
      if (!cab) return '';
      uma('v' + a.host, 'canal ao vivo pelo PC, com os cabeçalhos da fonte: ' + a.host);
      return base() + VIA + encodeURIComponent(url) + '&vivo=1' + cab;
    }
    if (!cab && /\.(mp3|aac|m4a)$/i.test(a.pathname)) return '';
    // a .ts/.mp4/.mov without headers plays straight from the source unless the PC converts it
    var direto = !cab && /\.(ts|mp4|m4v|mov)$/i.test(a.pathname);
    if (!direto) uma('f' + a.host, 'vídeo pelo PC (legendas do arquivo ocultas): ' + a.host);
    // a file this TV can't play (AV1, 4K, HDR, DTS…: often sound with a black picture, no error) is converted by the
    // PC into HLS, when that is on in the control panel: asked before the src is set (synchronously: src is a setter;
    // the PC answers within 9 s). The PC reads a MKV's header or a MP4's index in the first bytes, else ffprobe.
    try {
      var x = new XMLHttpRequest(), t0 = Date.now();
      x.open('GET', LEG + 'decidir?u=' + encodeURIComponent(url) + cab, false);
      x.send();
      var r = x.status === 200 ? JSON.parse(x.responseText) : {};
      if (r && r.hls) {
        var conv = base() + r.hls;
        convertidos[conv.split('?')[0]] = url;
        enviar('log', 'fonte convertida pelo PC (' + r.motivo + '), decidido em ' + (Date.now() - t0) + ' ms');
        aviso('O PC está convertendo este vídeo para a TV (' + r.motivo + ')');
        return conv;
      }
      if (r && r.analisando) {         // the PC's analysis ran past 9 s (a slow provider): it goes on and remembers
        enviar('log', 'o PC não terminou de analisar o vídeo em ' + (Date.now() - t0) + ' ms: vai direto');
        aviso('O PC ainda está analisando este vídeo. Se a imagem ficar preta, saia e abra de novo.', 9000);
      }
    } catch (e) {}
    return direto ? '' : base() + VIA + encodeURIComponent(url) + cab;
  }
  function original(url) {           // SaimoTV's URL (fully encoded in ours, so the first & ends it)
    if (typeof url !== 'string') return url;
    if (convertidos[url.split('?')[0]]) return convertidos[url.split('?')[0]];
    var i = url.indexOf(VIA), n = VIA.length;
    if (i < 0) { i = url.indexOf(LISTA); n = LISTA.length; }
    return i < 0 ? url : decodeURIComponent(url.slice(i + n).split('&')[0]);
  }
  ['HTMLMediaElement', 'HTMLSourceElement'].forEach(function (nome) {
    var P = w[nome] && w[nome].prototype, d = P && Object.getOwnPropertyDescriptor(P, 'src');
    if (!d || !d.set || !d.configurable) return;
    Object.defineProperty(P, 'src', { configurable: true, enumerable: d.enumerable,
      get: function () { return original(d.get.call(this)); },
      set: function (v) { d.set.call(this, destino(v, this.type) || v); } });
  });
  var dCur = w.HTMLMediaElement && Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentSrc');
  if (dCur && dCur.get && dCur.configurable) {
    Object.defineProperty(HTMLMediaElement.prototype, 'currentSrc', { configurable: true, enumerable: dCur.enumerable,
      get: function () { return original(dCur.get.call(this)); } });
  }

  // --- leaving the app -----------------------------------------------------------------------------------------
  var inicio = cfg.pc ? 'http://' + cfg.pc + '/inicio/' : '';
  w.close = function () {
    enviar('log', 'saindo para o launcher');
    if (inicio) location.href = inicio; else history.back();
  };

  // --- time zone ----------------------------------------------------------------------------------------------
  // Only when the engine's offset differs from the PC's (the TV: UTC, or Brasília with its stale DST rules, -02 in
  // Nov–Feb): local getters and locale formatting
  // read a timestamp shifted by the PC's offset, as UTC. Timestamps (getTime, Date.now) stay true. As for Nuvio.
  var fuso = +cfg.fuso || 0;
  if (new Date().getTimezoneOffset() !== -fuso) {
    var P = Date.prototype, desloc = fuso * 60000;
    var mapa = { getHours: 'getUTCHours', getMinutes: 'getUTCMinutes', getSeconds: 'getUTCSeconds', getDate: 'getUTCDate',
                 getDay: 'getUTCDay', getMonth: 'getUTCMonth', getFullYear: 'getUTCFullYear', getMilliseconds: 'getUTCMilliseconds' };
    Object.keys(mapa).forEach(function (k) {
      var utc = P[mapa[k]];
      P[k] = function () { return utc.call(new Date(this.getTime() + desloc)); };
    });
    P.getTimezoneOffset = function () { return -fuso; };
    var comUtc = function (o) {
      var r = {}, k;
      if (o) for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k];
      r.timeZone = 'UTC';
      return r;
    };
    ['toLocaleTimeString', 'toLocaleDateString', 'toLocaleString'].forEach(function (k) {
      var orig = P[k];
      P[k] = function (loc, o) {
        if (o && o.timeZone) return orig.call(this, loc, o);
        return orig.call(new Date(this.getTime() + desloc), loc, comUtc(o));
      };
    });
    if (w.Intl && Intl.DateTimeFormat) {
      var DTF = Intl.DateTimeFormat;
      var Novo = function DateTimeFormat(loc, o) {
        if (o && o.timeZone) return new DTF(loc, o);
        var f = new DTF(loc, comUtc(o));
        var data = function (d) { d = d == null ? new Date() : d instanceof Date ? d : new Date(d); return new Date(d.getTime() + desloc); };
        return {
          format: function (d) { return f.format(data(d)); },
          formatToParts: function (d) { return f.formatToParts ? f.formatToParts(data(d)) : []; },
          resolvedOptions: function () { return f.resolvedOptions(); }
        };
      };
      Novo.supportedLocalesOf = DTF.supportedLocalesOf;
      Novo.prototype = DTF.prototype;
      Intl.DateTimeFormat = Novo;
    }
  }
})();

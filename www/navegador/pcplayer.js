/* pcplayer.js — the TV's player for a video playing in the PC's browser (tools/navegador.py): the PC's live capture
 * (HLS TS) in our <video>, the TV's own bar, "OK: Pular…" pill, gathered ←/→ seeks and the ↑/↓ panel with the
 * site's menus (audio, subtitles, speed, quality, next episode). ES5 (Chrome 56). Used by the PC browser page
 * (www/navegador/nav.js) and the native Crunchyroll app (www/crunchyroll/).
 *
 *   var p = PcPlayer({ video: el, nomeSite: 'Crunchyroll', aoVoltar: fn, teste: '&seg=…' });
 *   p.entrar()            the page plays a big video: start the capture
 *   p.sair(cb)            leave: bar and panel away at once, the <video> unloaded a moment later, then cb()
 *   p.aplicar(estado)     each state of the page (/api/nav/estado)
 *   p.tecla(nome) → bool  the remote's keys while in the video (red is the host's); false when not in the video
 *   p.controles(sim)      the host shows the site's own controls on frames (bar and panel stay away)
 *   p.mostrarOsd(ms), p.ativo(), p.tocou()
 * Rules (docs/tv-platform.md "Video"): never set currentTime inside the live stream, never the "vod" style as a
 * fallback, unload the <video> only after the next screen was drawn. */
(function () {
  'use strict';
  var CSS =
    '#osd .ic, #osd-lista .ic { display: inline-block; width: 24px; height: 24px; vertical-align: middle; }' +
    '#osd-pular { display: none; float: right; margin: -6px 0 12px 24px; padding: 7px 14px 7px 18px; border-radius: 8px;' +
    '  background: #f47521; color: #000; font-size: 22px; font-weight: 600; }' +
    '#osd-pular .ic { width: 22px; height: 22px; margin-left: 10px; vertical-align: -4px; }' +
    '#osd-pular.visivel { display: inline-block; }' +
    '#osd { position: absolute; left: 0; right: 0; bottom: 0; padding: 60px 64px 36px; z-index: 6;' +
    '  background: -webkit-linear-gradient(top, rgba(0,0,0,0), rgba(0,0,0,.85)); background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.85));' +
    '  opacity: 0; -webkit-transition: opacity .2s; transition: opacity .2s; }' +
    '#osd.visivel { opacity: 1; }' +
    '#osd-titulo { display: inline-block; max-width: 800px; vertical-align: middle; font-size: 26px; font-weight: 600; margin-bottom: 14px;' +
    '  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#osd-linha { clear: both; display: -webkit-flex; display: flex; -webkit-align-items: center; align-items: center; }' +
    '#osd-estado { width: 40px; height: 30px; }' +
    '#osd-estado .ic { width: 30px; height: 30px; }' +
    '#osd-barra { -webkit-flex: 1; flex: 1; height: 8px; border-radius: 4px; background: rgba(255,255,255,.25); position: relative; margin: 0 22px; }' +
    '#osd-feito { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; background: #f47521; }' +
    '#osd-alvo { position: absolute; top: -8px; width: 4px; height: 24px; margin-left: -2px; background: #fff; display: none; }' +
    '#osd-tempo { font-size: 22px; min-width: 190px; text-align: right; }' +
    '#osd-barra.foco { height: 12px; box-shadow: 0 0 0 3px #fff; }' +
    '#osd-botoes { display: none; margin-top: 22px; white-space: nowrap; overflow: hidden; }' +
    '.pb { display: inline-block; margin-right: 8px; padding: 8px 15px 8px 12px; border-radius: 22px; background: rgba(255,255,255,.14);' +
    '  font-size: 18px; line-height: 26px; vertical-align: middle; white-space: nowrap; }' +
    '.pb.so-icone { padding: 8px 12px; }' +
    '.pb span { display: inline-block; max-width: 170px; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; margin-left: 8px; }' +
    '.pb.foco { background: #f47521; color: #000; }' +
    '#osd-lista { position: absolute; right: 64px; bottom: 150px; width: 400px; z-index: 7; display: none; border-radius: 10px;' +
    '  background: rgba(22,25,30,.96); padding: 10px 0; }' +
    '#osd-lista .tit { font-size: 20px; font-weight: 600; padding: 6px 22px 10px; color: #9aa4b1; }' +
    '#osd-lista .it { font-size: 21px; padding: 9px 22px; white-space: nowrap; overflow: hidden; position: relative; }' +
    '#osd-lista .it span { display: inline-block; max-width: 300px; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }' +
    '#osd-lista .it .caixa { margin-right: 10px; }' +
    '#osd-lista .it .marca { position: absolute; right: 18px; top: 50%; margin-top: -12px; color: #f47521; }' +
    '#osd-lista .it.foco { background: #f47521; color: #000; }' +
    '#osd-lista .it.foco .marca { color: #000; }' +
    '#osd-lista .it.foco .caixa rect { stroke: #000; }' +
    '#osd-lista .it.foco .caixa path { stroke: #f47521; }' +
    '#osd-lista .mais { font-size: 16px; color: #9aa4b1; padding: 6px 22px 0; text-align: center; }' +
    '#osd-lista .mais .ic { width: 20px; height: 20px; }' +
    '#osd-lista .mais .apagado { opacity: .25; }' +
    '#osd-lista .mais span { margin: 0 10px; vertical-align: middle; }';

  // icons: SVG (the TV's fonts lack or misdraw most symbols)
  var TR = ' fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
  var ICONES = {
    play: '<path d="M7.5 5.3v13.4a1.1 1.1 0 0 0 1.7.93l10.6-6.7a1.1 1.1 0 0 0 0-1.86L9.2 4.37A1.1 1.1 0 0 0 7.5 5.3z"/>',
    pausa: '<rect x="5.8" y="4.5" width="4.4" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.4" height="15" rx="1.4"/>',
    proximo: '<path d="M4.5 6.1v11.8a1 1 0 0 0 1.57.82l8.6-5.9a1 1 0 0 0 0-1.64l-8.6-5.9A1 1 0 0 0 4.5 6.1z"/>' +
             '<rect x="16.4" y="5" width="3.3" height="14" rx="1.4"/>',
    audio: '<path d="M3.5 9.6h3.3l4.4-3.9a.8.8 0 0 1 1.3.6v11.4a.8.8 0 0 1-1.3.6l-4.4-3.9H3.5a.9.9 0 0 1-.9-.9v-3a.9.9 0 0 1 .9-.9z"/>' +
           '<path d="M15.6 8.8a4.4 4.4 0 0 1 0 6.4M18.3 6.2a8.1 8.1 0 0 1 0 11.6"' + TR + '/>',
    legendas: '<rect x="2.6" y="5" width="18.8" height="14" rx="3.2"' + TR + '/><path d="M6.5 14h5M14.2 14h3.3M6.5 10.4h2.6M11.8 10.4h5.7"' + TR + '/>',
    velocidade: '<path d="M4.3 17.6a8.6 8.6 0 1 1 15.4 0"' + TR + '/><path d="M12 14.4l3.9-4.9"' + TR + ' stroke-width="2.3"/><circle cx="12" cy="14.6" r="1.9"/>',
    qualidade: '<path d="M4 7.5h8.6M17.6 7.5H20M4 16.5h2.4M11.4 16.5H20"' + TR + '/><circle cx="15.1" cy="7.5" r="2.4"' + TR + '/>' +
               '<circle cx="8.9" cy="16.5" r="2.4"' + TR + '/>',
    reproducao: '<path d="M19.6 12a7.6 7.6 0 1 1-2.3-5.4"' + TR + '/><path d="M19.9 3.9v4.2h-4.2"' + TR + '/>' +
                '<path d="M10.3 9.2v5.6a.6.6 0 0 0 .92.5l4.3-2.8a.6.6 0 0 0 0-1l-4.3-2.8a.6.6 0 0 0-.92.5z"/>',
    opcoes: '<circle cx="5.5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="18.5" cy="12" r="2"/>',
    marca: '<path d="M5 12.6l4.4 4.4L19 7.4"' + TR + ' stroke-width="2.6"/>',
    caixa: '<rect x="3.5" y="3.5" width="17" height="17" rx="4.2"' + TR + ' stroke-width="2"/>',
    caixaMarcada: '<rect x="2.5" y="2.5" width="19" height="19" rx="4.8"/><path d="M7.2 12.3l3.3 3.3 6.4-6.7" fill="none" ' +
                  'stroke="#16191e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    cima: '<path d="M6 15l6-6 6 6"' + TR + ' stroke-width="2.4"/>',
    baixo: '<path d="M6 9l6 6 6-6"' + TR + ' stroke-width="2.4"/>'
  };
  var ICONE_MENU = { 'Áudio': 'audio', 'Legendas': 'legendas', 'Velocidade': 'velocidade', 'Qualidade': 'qualidade',
                     'Reprodução': 'reproducao' };
  function icone(nome, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="currentColor">' + (ICONES[nome] || '') + '</svg>';
  }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function porHtml(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
  function hms(s) {
    s = Math.max(0, Math.floor(s));
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
  }
  function xhr(metodo, url, corpo, cb, tempo) {
    var x = new XMLHttpRequest();
    x.open(metodo, url, true);
    x.timeout = tempo || 15000;
    x.onload = function () { cb && cb(null, x); };
    x.onerror = function () { cb && cb(new Error('rede'), x); };
    x.ontimeout = function () { cb && cb(new Error('tempo'), x); };
    if (corpo !== null && corpo !== undefined) { x.setRequestHeader('Content-Type', 'application/json'); x.send(JSON.stringify(corpo)); }
    else x.send();
  }
  function postar(url, corpo) { xhr('POST', url, corpo, null, 5000); }

  window.PcPlayer = function (o) {
    var $ = function (id) { return document.getElementById(id); };
    var video = o.video, estilo = o.estilo === 'vod' ? 'vod' : 'vivo', NOME = o.nomeSite || 'site';
    if (!$('pcplayer-css')) {
      var st = document.createElement('style'); st.id = 'pcplayer-css'; st.textContent = CSS; document.head.appendChild(st);
    }
    if (!$('osd')) {
      var raiz = o.raiz || document.body, div = document.createElement('div');
      div.innerHTML = '<div id="osd"><span id="osd-pular"></span><div id="osd-titulo"></div><div id="osd-linha"><span id="osd-estado"></span>' +
        '<div id="osd-barra"><div id="osd-feito"></div><div id="osd-alvo"></div></div><span id="osd-tempo"></span></div>' +
        '<div id="osd-botoes"></div></div><div id="osd-lista"></div>';
      while (div.firstChild) raiz.appendChild(div.firstChild);
    }
    var est = {}, recebidoEm = 0, ativo = false, controles = false, tentou = false;

    // ---------------- capture ----------------
    var tEntrada = 0, tocou = false, vigia = null;
    function entrar() {
      ativo = true;
      tocou = false; tEntrada = Date.now();
      mostrarOsd(4000);
      postar('/api/nav/tecla', { tecla: 'tela-cheia' });
      xhr('GET', '/api/nav/video?estilo=' + estilo + (o.teste || ''), null, function (e, x) {
        var d = null;
        try { d = JSON.parse(x.responseText); } catch (er) {}
        if (!d || !d.hls) { tv.log('vídeo: o PC não começou a captura (' + (x && x.status) + ')'); return; }
        if (!ativo) return;
        video.src = d.hls;
        marcarInicio();
        var p = video.play(); if (p && p.catch) p.catch(function () {});
        clearTimeout(vigia);
        vigia = setTimeout(function () {             // nothing played: one more try with a new capture
          if (!tocou && ativo) tentarDeNovo('não tocou em 10 s (' + estilo + ', readyState ' + video.readyState + ')');
        }, 10000);
      });
    }
    // Never the "vod" style as a fallback: its fake 4 h playlist makes the TV's player wait on segments that don't
    // exist yet, and the page froze for good, keys dead, the TV had to be unplugged (twice, 2026-12-04).
    function tentarDeNovo(porque) {
      tv.log('vídeo ao vivo: ' + porque);
      if (tentou) return;
      tentou = true;
      entrar();
    }
    video.addEventListener('playing', function () {
      if (!tocou) {
        tocou = true; tv.log('vídeo ao vivo tocando em ' + (Date.now() - tEntrada) + ' ms (' + estilo + ')');
        if (o.aoTocar) o.aoTocar();
        setTimeout(function () { if (ativo && !opcoes) pedirOpcoes(); }, 3000);   // the panel opens at once later
      }
    });
    video.addEventListener('error', function () {
      var c = video.error && video.error.code;
      if (ativo && video.getAttribute('src')) tentarDeNovo('erro ' + c + ' (' + estilo + ')');
    });
    setInterval(function () {
      if (!ativo || !tocou) return;
      var b = video.buffered, fim = b.length ? b.end(b.length - 1) : 0;
      tv.log('vídeo ao vivo (' + estilo + '): t ' + video.currentTime.toFixed(1) + ', buffer até ' + fim.toFixed(1) +
             ', readyState ' + video.readyState + (atrasoAgora !== null ? ', ' + atrasoAgora.toFixed(1) + ' s atrás' : ''));
    }, 30000);
    function sair(cb) {
      ativo = false; controles = false;
      fecharPainel(); opcoes = null; urlVideo = '';
      clearTimeout(vigia);
      $('osd').className = '';
      setTimeout(function () {                      // unloading a playing <video> can block the TV for seconds
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        if (cb) cb();
      }, 600);
    }

    // ---------------- distance to the live edge ----------------
    // The player starts a (re)loaded live playlist at its first segment: currentTime 0 = that segment. Our playlist
    // numbers the kept segments, so the edge in currentTime terms = (MEDIA-SEQUENCE + listed - m0) × segment. A seek
    // inside the live stream wedged the TV's player for good (readyState 1, 2026-12-04), and loading the playlist again
    // to catch up left it stuck at readyState 2 for over a minute, then still 7.5 s behind: the distance is only
    // logged. (A fresh start is ~4.5 s behind; stalls add to it.)
    var m0 = null, atrasoAgora = null;
    function lerPlaylist(cb) {
      var src = video.getAttribute('src');
      if (!src) return cb(null);
      xhr('GET', src, null, function (e, x) {
        if (e || x.status !== 200 || video.getAttribute('src') !== src) return cb(null);
        var t = x.responseText;
        cb({ m: +((/MEDIA-SEQUENCE:(\d+)/.exec(t) || [0, 0])[1]), n: (t.match(/\.ts/g) || []).length,
             s: +((/EXTINF:([\d.]+)/.exec(t) || [0, 1])[1]) });
      }, 5000);
    }
    function marcarInicio() {
      m0 = null; atrasoAgora = null;
      if (estilo !== 'vivo') return;
      lerPlaylist(function (p) { if (p) m0 = p.m; });
    }
    setInterval(function () {
      if (!ativo || !tocou || m0 === null || video.paused) return;
      lerPlaylist(function (p) {
        if (!p || m0 === null) return;
        atrasoAgora = (p.m + p.n - m0) * p.s - video.currentTime;
      });
    }, 30000);

    // ---------------- the page's state ----------------
    var urlVideo = '';
    function aplicar(e) {
      est = e; recebidoEm = Date.now();
      if (!ativo) return;
      if (e.url !== urlVideo && e.modo === 'video') {   // a new episode: its menus are read again a bit later
        // and the page's "fullscreen" asked for again: a new episode opened by the host (the next-episode card) is a
        // fresh page load, drawn in the site's own layout (TV 2026-12-18: the page around the video)
        if (urlVideo) postar('/api/nav/tecla', { tecla: 'tela-cheia' });
        urlVideo = e.url; opcoes = null;
        if (tocou) setTimeout(function () { if (ativo && !opcoes) pedirOpcoes(); }, 3000);
      }
      if (e.video && !e.video.pausado && video.paused && tocou && Date.now() - tPausaLocal > 2000) {
        var pl = video.play(); if (pl && pl.catch) pl.catch(function () {});   // resumed on the page itself (red mode)
      }
      verPular();
      desenharOsd();
    }

    // ---------------- OSD ----------------
    var alvoSeek = null, timerSeek = null, timerOsd = null;
    function tempoAgora() {
      var v = est.video;
      if (!v) return 0;
      return v.pausado || v.carregando ? v.t : v.t + (Date.now() - recebidoEm) / 1000;
    }
    function desenharOsd() {
      var v = est.video;
      if (!v) return;
      var t = alvoSeek !== null ? alvoSeek : tempoAgora(), dur = v.dur || 1;
      $('osd-titulo').textContent = (o.titulo && o.titulo(est)) || v.titulo || est.titulo || '';
      porHtml($('osd-estado'), icone(v.pausado ? 'pausa' : 'play'));
      $('osd-feito').style.width = Math.min(100, tempoAgora() / dur * 100) + '%';
      var a = $('osd-alvo');
      a.style.display = alvoSeek !== null ? 'block' : 'none';
      if (alvoSeek !== null) a.style.left = Math.min(100, alvoSeek / dur * 100) + '%';
      $('osd-tempo').textContent = hms(t) + ' / ' + hms(dur);
      var pl = $('osd-pular');
      porHtml(pl, est.pular ? 'OK: ' + esc(est.pular) + icone('proximo') : '');
      pl.className = est.pular ? 'visivel' : '';
      if (v.pausado) $('osd').className = 'visivel';
      if (painel && $('pb-pp')) porHtml($('pb-pp'), icone(v.pausado ? 'play' : 'pausa'));
    }
    setInterval(function () { if (ativo) desenharOsd(); }, 500);
    function mostrarOsd(ms) {
      $('osd').className = 'visivel';
      desenharOsd();
      clearTimeout(timerOsd);
      timerOsd = setTimeout(function () { if (!painel && !(est.video && est.video.pausado)) $('osd').className = ''; }, ms || 3000);
    }
    function esconderOsd() { clearTimeout(timerOsd); $('osd').className = ''; }
    var osdVisivel = function () { return $('osd').className === 'visivel'; };
    // a skippable segment (intro, credits…) starts: the bar comes up with "OK: Pular…" above it, and both go away
    // by themselves after OSD_PULAR_MS without a key; the pill stays offered (any key shows it again) until it ends
    var OSD_PULAR_MS = window.OR_OSD_PULAR_MS || 8000, pularAntes = '', pulouEm = 0;
    function verPular() {
      if (Date.now() - pulouEm < 4000) est.pular = '';      // just skipped: the page may still report it for a moment
      var p = ativo && !controles ? est.pular || '' : '';
      if (p && p !== pularAntes) mostrarOsd(OSD_PULAR_MS);
      pularAntes = p;
    }
    // the stream runs seconds behind the page: the TV's own <video> stops at once and plays on from its buffer (the
    // stretch up to the page's pause point; the PC cuts the still part out of the stream), so both feel immediate
    var tPausaLocal = 0;
    function playPause() {
      postar('/api/nav/tecla', { tecla: 'playpause' });
      if (est.video) {
        est.video.t = tempoAgora(); recebidoEm = Date.now(); est.video.pausado = !est.video.pausado;
        tPausaLocal = Date.now();
        if (est.video.pausado) video.pause();
        else { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
      }
      mostrarOsd(2500);
    }

    // ---------------- the TV's own player panel ----------------
    // ↑/↓: a row of buttons under the bar (←/→ pick, OK acts, ↑ to the bar for seeking, ↓/Back close); a menu button
    // opens a list of the site's choices (audio, subtitles, speed…), read from the page by the extension
    var painel = null, iBotao = 0, lista = null, opcoes = null, pedindo = false, timerPainel = null;
    // audio and subtitle lists: the site's first item stays, then the host's language (o.idioma, a RegExp on the
    // item's name: the user's own language right below Japanese/English); each item keeps its place in the site's menu
    function arrumar(menus) {
      (menus || []).forEach(function (m) {
        m.itens.forEach(function (it, k) { it.orig = k; });
        if (!o.idioma || !/^(Áudio|Legendas)$/.test(m.nome)) return;
        for (var k = 2; k < m.itens.length; k++) {
          if (o.idioma.test(m.itens[k].nome)) { m.itens.splice(1, 0, m.itens.splice(k, 1)[0]); break; }
        }
      });
      return menus;
    }
    function pedirOpcoes() {
      if (pedindo) return;
      pedindo = true;
      var url = est.url, t0 = Date.now();
      xhr('POST', '/api/nav/player', { acao: 'opcoes' }, function (e, x) {
        pedindo = false;
        var d = null;
        try { d = JSON.parse(x.responseText); } catch (er) {}
        if (d && d.menus && est.url !== url) {          // another episode meanwhile: its own menus
          if (ativo) setTimeout(pedirOpcoes, 1500);
        } else if (d && d.menus) {
          opcoes = { url: url, menus: arrumar(d.menus), proximo: !!d.proximo };
          tv.log('player: ' + d.menus.length + ' menus do site em ' + (Date.now() - t0) + ' ms');
        } else tv.log('player: opções indisponíveis (' + ((d && d.erro) || (x && x.status)) + ')');
        if (painel) desenharPainel();
      }, 15000);
    }
    function botoes() {
      var v = est.video || {}, bs = [{ id: 'pp', icone: v.pausado ? 'play' : 'pausa', texto: '' }];
      if (opcoes) {
        opcoes.menus.forEach(function (m, i) {
          if (o.menus && !o.menus(m)) return;            // the host draws this one itself (Crunchyroll's audio = versions)
          var marcado = null;
          // the button shows the choice in short ("Português (Brasil)" → "Português"); the list has it whole
          m.itens.forEach(function (it) { if (it.marcado && !it.caixa) marcado = it.nome.replace(/\s*\(.*\)$/, ''); });
          // icon + the current choice ("🔊 Japonês"); a menu of switches only: icon + its name
          bs.push({ id: 'm' + i, menu: i, icone: ICONE_MENU[m.nome] || 'opcoes', texto: marcado || m.nome });
        });
        if (opcoes.proximo) bs.push({ id: 'prox', icone: 'proximo', texto: 'Próximo episódio' });
      } else bs.push({ id: 'espera', texto: pedindo ? 'Lendo opções…' : 'Opções indisponíveis' });
      return bs;
    }
    function desenharPainel() {
      var caixa = $('osd-botoes'), bs = botoes();
      iBotao = Math.max(0, Math.min(iBotao, bs.length - 1));
      caixa.innerHTML = '';
      bs.forEach(function (b, i) {
        var el = document.createElement('span');
        el.className = 'pb' + (painel === 'botoes' && i === iBotao ? ' foco' : '');
        el.id = 'pb-' + b.id;
        if (!b.texto) el.className += ' so-icone';
        el.innerHTML = (b.icone ? icone(b.icone) : '') + (b.texto ? '<span>' + esc(b.texto) + '</span>' : '');
        caixa.appendChild(el);
      });
      caixa.style.display = painel ? 'block' : 'none';
      var f = caixa.children[iBotao];               // a row wider than the screen follows the focus
      if (f && painel === 'botoes') {
        if (f.offsetLeft + f.offsetWidth > caixa.scrollLeft + caixa.clientWidth) caixa.scrollLeft = f.offsetLeft + f.offsetWidth - caixa.clientWidth;
        else if (f.offsetLeft < caixa.scrollLeft) caixa.scrollLeft = f.offsetLeft;
      }
      $('osd-barra').className = painel === 'barra' ? 'foco' : '';
      var l = $('osd-lista');
      if (!lista || !opcoes || !opcoes.menus[lista.menu]) { l.style.display = 'none'; return; }
      var m = opcoes.menus[lista.menu], N = 8, ini = Math.max(0, Math.min(lista.i - 3, m.itens.length - N));
      l.innerHTML = '';
      var h = document.createElement('div'); h.className = 'tit'; h.textContent = m.nome; l.appendChild(h);
      m.itens.slice(ini, ini + N).forEach(function (it, k) {
        var el = document.createElement('div');
        el.className = 'it' + (ini + k === lista.i ? ' foco' : '') + (it.marcado ? ' marcado' : '');
        el.innerHTML = (it.caixa ? icone(it.marcado ? 'caixaMarcada' : 'caixa', 'caixa') : '') + '<span>' + esc(it.nome) + '</span>' +
          (it.marcado && !it.caixa ? icone('marca', 'marca') : '');
        l.appendChild(el);
      });
      if (m.itens.length > N) {
        var mais = document.createElement('div'); mais.className = 'mais';
        mais.innerHTML = icone('cima', ini > 0 ? '' : 'apagado') + '<span>' + (lista.i + 1) + ' de ' + m.itens.length + '</span>' +
          icone('baixo', ini + N < m.itens.length ? '' : 'apagado');
        l.appendChild(mais);
      }
      l.style.display = 'block';
    }
    function manterPainel() {
      clearTimeout(timerPainel);
      timerPainel = setTimeout(function () { fecharPainel(); mostrarOsd(10); }, lista ? 12000 : 6000);
    }
    function abrirPainel() {
      painel = 'botoes'; iBotao = 0; lista = null;
      if (!opcoes) pedirOpcoes();
      $('osd').className = 'visivel'; clearTimeout(timerOsd);
      desenharPainel(); manterPainel();
    }
    function fecharPainel() {
      painel = null; lista = null; clearTimeout(timerPainel);
      desenharPainel();
    }
    function ativar() {
      var b = botoes()[iBotao];
      if (!b) return;
      if (b.id === 'pp') { playPause(); $('osd').className = 'visivel'; }
      else if (b.menu !== undefined) {
        var m = opcoes.menus[b.menu], i = 0;
        m.itens.forEach(function (it, k) { if (it.marcado && !i) i = k; });
        lista = { menu: b.menu, i: i };
      } else if (b.id === 'prox') {
        tv.log('player: próximo episódio');
        if (o.proximo && o.proximo()) { fecharPainel(); return; }
        xhr('POST', '/api/nav/player', { acao: 'proximo' }, null, 15000);
        opcoes = null; fecharPainel(); mostrarOsd(2500);
      } else if (b.id === 'espera' && !pedindo) pedirOpcoes();
    }
    function escolher() {
      var m = opcoes.menus[lista.menu], it = m.itens[lista.i];
      tv.log('player: ' + m.nome + ' → ' + it.nome);
      // shown at once; the page's own state comes back with the answer
      if (it.caixa) it.marcado = !it.marcado;
      else m.itens.forEach(function (x, k) { x.marcado = k === lista.i; });
      if (o.escolher && o.escolher(m, lista.i)) { lista = null; return; }
      var url = est.url;
      xhr('POST', '/api/nav/player', { acao: 'escolher', menu: m.id, item: it.orig === undefined ? lista.i : it.orig }, function (e, x) {
        var d = null;
        try { d = JSON.parse(x.responseText); } catch (er) {}
        if (d && d.menus && est.url === url) { opcoes = { url: url, menus: arrumar(d.menus), proximo: !!d.proximo }; if (painel) desenharPainel(); }
        else if (!d || d.erro) tv.log('player: a escolha falhou (' + ((d && d.erro) || (x && x.status)) + ')');
      }, 15000);
      lista = null;
    }
    function teclaPainel(nome) {
      if (lista && !(opcoes && opcoes.menus[lista.menu])) lista = null;     // a new episode came meanwhile
      if (lista) {
        var n = opcoes.menus[lista.menu].itens.length;
        if (nome === 'cima') lista.i = Math.max(0, lista.i - 1);
        else if (nome === 'baixo') lista.i = Math.min(n - 1, lista.i + 1);
        else if (nome === 'ok') escolher();
        else if (nome === 'voltar' || nome === 'esquerda' || nome === 'stop') lista = null;
      } else if (painel === 'barra') {
        if (nome === 'esquerda') seek(-10);
        else if (nome === 'direita') seek(10);
        else if (nome === 'baixo') painel = 'botoes';
        else if (nome === 'ok') { playPause(); $('osd').className = 'visivel'; }
        else if (nome === 'voltar' || nome === 'stop') { fecharPainel(); mostrarOsd(10); return; }
      } else {
        var n2 = botoes().length;
        if (nome === 'esquerda') iBotao = Math.max(0, iBotao - 1);
        else if (nome === 'direita') iBotao = Math.min(n2 - 1, iBotao + 1);
        else if (nome === 'cima') painel = 'barra';
        else if (nome === 'ok') ativar();
        else if (nome === 'baixo' || nome === 'voltar' || nome === 'stop') { fecharPainel(); mostrarOsd(10); return; }
      }
      if (painel) { desenharPainel(); manterPainel(); }
    }
    function seek(delta) {
      var v = est.video;
      if (!v) return;
      if (alvoSeek === null) alvoSeek = tempoAgora();
      alvoSeek = Math.max(0, Math.min((v.dur || 0) - 2, alvoSeek + delta));
      mostrarOsd(4000);
      clearTimeout(timerSeek);
      timerSeek = setTimeout(function () {          // gathered: one seek after the last press
        postar('/api/nav/tecla', { t: alvoSeek });
        if (est.video && est.video.pausado) playPause();    // paused, the new picture would never reach the TV
        // the page's time catches up on its next report; until then the bar shows the target
        var alvo = alvoSeek;
        est.video.t = alvo; recebidoEm = Date.now();
        alvoSeek = null;
      }, 700);
    }

    // ---------------- keys ----------------
    function tecla(nome) {
      if (!ativo) return false;
      if (nome === 'retroceder') seek(-10);
      else if (nome === 'avancar') seek(10);
      else if (nome === 'play' || nome === 'pause' || nome === 'playpause') playPause();
      else if (painel) teclaPainel(nome);
      else if (nome === 'esquerda') seek(-10);
      else if (nome === 'direita') seek(10);
      // "Pular" on screen: OK takes it; with the bar hidden, OK first shows it (nothing skipped or paused unseen)
      else if (nome === 'ok' && est.pular && !osdVisivel()) mostrarOsd(OSD_PULAR_MS);
      else if (nome === 'ok' && est.pular) { postar('/api/nav/tecla', { tecla: 'ok' }); est.pular = ''; pularAntes = ''; pulouEm = Date.now(); mostrarOsd(3000); }
      else if (nome === 'ok') playPause();
      else if (nome === 'cima' || nome === 'baixo') abrirPainel();
      else if (nome === 'voltar' || nome === 'stop') {
        // the bar on screen: Back hides it; else it leaves the player
        if (osdVisivel() && !(est.video && est.video.pausado)) esconderOsd();
        else if (o.aoVoltar) o.aoVoltar();
        else postar('/api/nav/tecla', { tecla: 'voltar' });
      }
      return true;                                  // every other key is swallowed in the player
    }

    return {
      entrar: entrar, sair: sair, aplicar: aplicar, tecla: tecla, mostrarOsd: mostrarOsd,
      controles: function (sim) { controles = sim; if (sim) { fecharPainel(); esconderOsd(); } },
      ativo: function () { return ativo; }, tocou: function () { return tocou; },
      tempo: tempoAgora, estado: function () { return est; }, painelAberto: function () { return !!painel; },
      relerOpcoes: function () { opcoes = null; if (ativo) pedirOpcoes(); }
    };
  };
})();

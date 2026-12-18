/* nav.js — the TV side of the PC browser (tools/navegador.py, M4.1). ES5 (Chrome 56).
 * Navigation mode: JPEG frames of the PC's invisible Firefox (each request waits for a frame that differs from the
 * one shown) and the remote's keys sent to the page, where the extension moves its focus ring.
 * Video mode (the page plays a big video): the capture player of pcplayer.js (the PC's live capture in our <video>,
 * the TV's own bar and ↑/↓ panel with the site's menus); red shows the site's controls instead (on frames; red or
 * Back returns to the video).
 * Back on the site's first page leaves to the launcher, and the PC closes its Firefox (any other way out too). */
(function () {
  'use strict';
  var q = {};
  location.search.replace(/^\?/, '').split('&').forEach(function (p) {
    var kv = p.split('='); if (kv[0]) q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
  });
  var SITE = q.site || 'crunchyroll';
  // Crunchyroll has its own native app now (www/crunchyroll/, M4.8); the whole site stays here with &completo=1
  var NATIVOS = { crunchyroll: '/crunchyroll/' };
  if (NATIVOS[SITE] && !q.completo) { location.replace(NATIVOS[SITE]); return; }
  var NOMES = { crunchyroll: 'Crunchyroll' };
  var $ = function (id) { return document.getElementById(id); };
  var imgs = [$('quadro'), $('quadro2')], frente = 0, video = $('video'), capa = $('capa');
  var est = { versao: 0, modo: 'nav' };
  var modo = 'nav', quadrosAtivos = false, saindo = false, controles = false, ultimaTecla = 0;

  tv.iniciar({ app: 'navegador', setas: false });
  $('capa-titulo').textContent = NOMES[SITE] || SITE;

  function mensagem(m, erro) { var p = $('capa-msg'); p.textContent = m; p.className = erro ? 'erro' : ''; capa.className = ''; }

  function xhr(metodo, url, corpo, cb, tempo, tipo) {
    var x = new XMLHttpRequest();
    x.open(metodo, url, true);
    x.timeout = tempo || 15000;
    if (tipo) x.responseType = tipo;
    x.onload = function () { cb && cb(null, x); };
    x.onerror = function () { cb && cb(new Error('rede'), x); };
    x.ontimeout = function () { cb && cb(new Error('tempo'), x); };
    if (corpo) x.setRequestHeader('Content-Type', 'application/json');
    x.send(corpo ? JSON.stringify(corpo) : null);
    return x;
  }
  function postar(url, corpo) { xhr('POST', url, corpo, null, 5000); }

  // ---------------- open ----------------
  function abrir() {
    mensagem('Abrindo no PC… (na primeira vez o PC baixa o navegador, ~1 min)');
    xhr('GET', '/api/nav/abrir?site=' + encodeURIComponent(SITE), null, function (e, x) {
      var d = null;
      try { d = JSON.parse(x.responseText); } catch (er) {}
      if (e || x.status !== 200) {
        mensagem('O navegador do PC não abriu: ' + ((d && d.erro) || (e && e.message) || ('HTTP ' + x.status)) +
                 '. Volte e tente de novo.', true);
        tv.log('não abriu: ' + ((d && d.erro) || x.status));
        return;
      }
      ultimaTecla = Date.now();                  // the first screens come at full rate
      iniciarQuadros();
      estado();
    }, 300000);
  }

  // ---------------- frames (navigation mode) ----------------
  // Plain <img src> (no XHR blobs: the TV has ~133 MB of JS heap and its browser died, screen black, after a few
  // minutes of blob frames). Two images: the next frame loads in the hidden one and is swapped to the front when it
  // has loaded; the PC answers 204 when nothing changed in 2 s (onerror: the front one stays). Full rate for 3 s after
  // a key, then at most ~2 frames a second (the site's animations would keep the TV decoding 12 JPEGs a second).
  function iniciarQuadros() {
    if (quadrosAtivos) return;
    quadrosAtivos = true;
    pedirQuadro();
  }
  var nQuadros = 0, somaMs = 0, nPedidos = 0, vigiaQuadro = null, timerQuadro = null;
  var emPausa = false;
  function proximoQuadro(rapido) {
    clearTimeout(timerQuadro);
    var pausa = rapido || Date.now() - ultimaTecla < 3000 ? 0 : 450;
    emPausa = pausa > 0;
    timerQuadro = setTimeout(pedirQuadro, pausa);
  }
  function pedirQuadro() {
    emPausa = false;
    clearTimeout(vigiaQuadro);
    if ((modo !== 'nav' && !controles) || saindo) { quadrosAtivos = false; return; }
    var t0 = Date.now(), tras = imgs[1 - frente], feito = false;
    function fim(ok) {
      if (feito) return;
      feito = true;
      clearTimeout(vigiaQuadro);
      tras.onload = tras.onerror = null;
      if (ok) {
        tras.className = 'quadro frente';
        imgs[frente].className = 'quadro';
        frente = 1 - frente;
        if (capa.className !== 'fora' && (modo === 'nav' || controles)) capa.className = 'fora';
        nQuadros++; somaMs += Date.now() - t0;
        proximoQuadro();
      } else if (Date.now() - t0 < 300) setTimeout(pedirQuadro, 1000);   // a quick failure: the network, not a 204
      else proximoQuadro(true);
    }
    tras.onload = function () { fim(true); };
    tras.onerror = function () { fim(false); };
    vigiaQuadro = setTimeout(function () { fim(false); }, 10000);          // an <img> has no timeout of its own
    tras.src = '/api/nav/quadro?espera=2&tem=ultimo&n=' + (++nPedidos);
  }
  // health in the PC's log once a minute while open: if the TV dies again, the trend is there
  var nQuadrosAntes = 0;
  setInterval(function () {
    if (saindo) return;
    var m = window.performance && performance.memory;
    tv.log('saúde: modo ' + modo + (controles ? '+controles' : '') + ' · ' + (nQuadros - nQuadrosAntes) + ' quadros/min' +
           (nQuadros ? ' (média ' + Math.round(somaMs / nQuadros) + ' ms)' : '') +
           (m ? ' · heap ' + Math.round(m.usedJSHeapSize / 1048576) + '/' + Math.round(m.jsHeapSizeLimit / 1048576) + ' MB' : '') +
           ' · DOM ' + document.getElementsByTagName('*').length);
    nQuadrosAntes = nQuadros;
  }, 60000);

  // ---------------- page state (long poll) ----------------
  function estado() {
    if (saindo) return;
    xhr('GET', '/api/nav/estado?espera=20&desde=' + est.versao, null, function (e, x) {
      if (!e && x.status === 200) {
        try { aplicar(JSON.parse(x.responseText)); } catch (er) { tv.log('estado inválido: ' + er.message); }
        estado();
      } else setTimeout(estado, 1000);
    }, 30000);
  }
  var viuSite = false;
  function aplicar(e) {
    est = e;
    // opened from the native app, the tab's history still holds its parked page (robots.txt) behind the site: Back
    // into it means the user is done here (TV 2026-12-17: a grey page of text, Back pressed many times)
    if (NATIVOS[SITE] && e.url && !saindo) {
      if (!/\/robots\.txt$/.test(e.url)) viuSite = true;
      else if (viuSite) return sair();
    }
    if (e.fase === 'erro') mensagem('O navegador do PC parou: ' + e.erro, true);
    if (e.modo === 'video' && modo !== 'video') entrarVideo();
    else if (e.modo !== 'video' && modo === 'video') sairVideo();
    if (modo === 'video') {
      if (e.controles && !controles && Date.now() - tSaiuControles > 1500) entrarControles();
      else if (!e.controles && controles && Date.now() - tControles > 1500) sairControles();   // older state: ignored
    }
    player.aplicar(e);
    if (e.editavel && teclado.aberto === false && aguardandoCampo) { aguardandoCampo = false; teclado.abrir(); }
  }

  // ---------------- video mode: the capture player (pcplayer.js) ----------------
  // ?estilo=vod and ?seg/janela/inicio stay for tests only
  var teste = ['seg', 'janela', 'inicio'].map(function (k) { return q[k] ? '&' + k + '=' + q[k] : ''; }).join('');
  var player = PcPlayer({ video: video, nomeSite: NOMES[SITE] || SITE, estilo: q.estilo, teste: teste, idioma: /Portugu[eê]s \(Brasil\)/i });
  function entrarVideo() {
    modo = 'video';
    document.body.className = 'video';
    player.entrar();
  }
  var tControles = 0, tSaiuControles = 0;
  function entrarControles() {
    controles = true; tControles = Date.now();
    player.controles(true);
    document.body.className = 'video controles';
    dica('Controles do ' + (NOMES[SITE] || 'site') + ' · Vermelho ou Voltar: volta ao vídeo');
    iniciarQuadros();
  }
  function sairControles() {
    controles = false; tSaiuControles = Date.now();
    player.controles(false);
    dica('');
    document.body.className = modo === 'video' ? 'video' : '';
  }
  function dica(t) { var d = $('dica'); d.textContent = t; d.style.display = t ? 'block' : 'none'; }
  function sairVideo() {
    modo = 'nav';
    controles = false; dica('');
    document.body.className = '';
    player.sair();                                  // bar away now, the <video> unloaded a moment later
    iniciarQuadros();
  }

  // ---------------- keyboard (the page's text fields) ----------------
  var aguardandoCampo = false;
  var teclado = (function () {
    var LINHAS = ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm.@_'];
    var caixa = $('teclas'), texto = '', foco = [0, 0], timer = null, grade = [];
    LINHAS.forEach(function (l, i) {
      var div = document.createElement('div'); div.className = 'linha-t'; grade[i] = [];
      l.split('').forEach(function (c) { var s = document.createElement('span'); s.className = 't'; s.textContent = c; s.dataset.c = c; div.appendChild(s); grade[i].push(s); });
      caixa.appendChild(div);
    });
    var ult = document.createElement('div'); ult.className = 'linha-t'; grade[4] = [];
    [['espaço', ' '], ['apagar', '⌫'], ['limpar', 'limpar'], ['OK (buscar/entrar)', 'enviar']].forEach(function (p) {
      var s = document.createElement('span'); s.className = 't larga'; s.textContent = p[0] === 'apagar' ? '← apagar' : p[0]; s.dataset.c = p[1];
      ult.appendChild(s); grade[4].push(s);
    });
    caixa.appendChild(ult);
    function desenhar() {
      $('teclado-texto').textContent = texto;
      grade.forEach(function (l, i) { l.forEach(function (s, j) { s.className = s.className.replace(/ foco/g, '') + (i === foco[0] && j === foco[1] ? ' foco' : ''); }); });
    }
    function mandar(enviar) {
      clearTimeout(timer);
      postar('/api/nav/tecla', { texto: texto, enviar: !!enviar });
    }
    var api = {
      aberto: false,
      abrir: function () { api.aberto = true; texto = ''; foco = [1, 0]; $('teclado').className = 'visivel'; desenhar(); },
      fechar: function () { api.aberto = false; $('teclado').className = ''; },
      tecla: function (nome) {
        if (nome === 'voltar') { api.fechar(); return; }
        if (/^\d$/.test(nome)) { texto += nome; desenhar(); timer = setTimeout(mandar, 400); return; }
        var l = grade[foco[0]];
        if (nome === 'cima') foco[0] = Math.max(0, foco[0] - 1);
        else if (nome === 'baixo') foco[0] = Math.min(grade.length - 1, foco[0] + 1);
        else if (nome === 'esquerda') foco[1] = Math.max(0, foco[1] - 1);
        else if (nome === 'direita') foco[1] = Math.min(l.length - 1, foco[1] + 1);
        else if (nome === 'ok') {
          var c = grade[foco[0]][foco[1]].dataset.c;
          if (c === 'enviar') { mandar(true); api.fechar(); return; }
          if (c === '⌫') texto = texto.slice(0, -1); else if (c === 'limpar') texto = ''; else texto += c;
          clearTimeout(timer); timer = setTimeout(mandar, 400);
        }
        foco[1] = Math.min(foco[1], grade[foco[0]].length - 1);
        desenhar();
      }
    };
    return api;
  })();

  // ---------------- keys ----------------
  var SETAS = { cima: 'cima', baixo: 'baixo', esquerda: 'esq', direita: 'dir' };
  function sair() {
    saindo = true;
    if (NATIVOS[SITE]) {                             // opened from the native app: back to it, Firefox stays open
      tv.log('de volta ao app nativo');
      setTimeout(function () { location.href = NATIVOS[SITE]; }, 50);
      return;
    }
    tv.log('saindo para o launcher' + (nQuadros ? ' (' + nQuadros + ' quadros, média ' + Math.round(somaMs / nQuadros) + ' ms)' : ''));
    postar('/api/nav/sair', {});
    setTimeout(function () { location.href = '/inicio/'; }, 150);
  }
  // leaving by any other way (the remote's Home key, a reload): the PC closes its Firefox at once too
  window.addEventListener('pagehide', function () {
    if (!saindo && navigator.sendBeacon) navigator.sendBeacon('/api/nav/sair', '{}');
  });
  function tecla(nome) {
    ultimaTecla = Date.now();
    if (quadrosAtivos && emPausa) proximoQuadro(true);   // idle pause cut short: the answer to this key comes now
    if (teclado.aberto) { teclado.tecla(nome); return true; }
    if (modo === 'video' && controles) {             // the site's own player controls, on frames
      if (nome === 'vermelho') { postar('/api/nav/tecla', { tecla: 'fim-controles' }); sairControles(); }
      else if (SETAS[nome]) postar('/api/nav/tecla', { tecla: SETAS[nome] });
      else if (nome === 'ok') postar('/api/nav/tecla', { tecla: 'ok' });
      else if (nome === 'voltar') postar('/api/nav/tecla', { tecla: 'voltar' });
      return true;
    }
    if (modo === 'video') {
      if (nome === 'vermelho') { postar('/api/nav/tecla', { tecla: 'controles' }); entrarControles(); }
      else player.tecla(nome);
      return true;
    }
    if (SETAS[nome]) postar('/api/nav/tecla', { tecla: SETAS[nome] });
    else if (nome === 'ok') {
      if (est.editavel) teclado.abrir();
      else { postar('/api/nav/tecla', { tecla: 'ok' }); aguardandoCampo = true; setTimeout(function () { aguardandoCampo = false; }, 1500); }
    } else if (nome === 'voltar') {
      if (est.inicial || !est.url || (NATIVOS[SITE] && /\/robots\.txt$/.test(est.url))) sair();
      else postar('/api/nav/tecla', { tecla: 'voltar' });
    } else if (nome === 'vermelho') sair();
    else return false;
    return true;
  }
  ['cima', 'baixo', 'esquerda', 'direita', 'ok', 'voltar', 'play', 'pause', 'playpause', 'stop', 'retroceder', 'avancar',
   'vermelho', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (n) {
    tv.ao(n, function () { return tecla(n); });
  });

  abrir();
})();

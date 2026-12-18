/* app.js — the native Crunchyroll app on the TV (M4.8, docs/crunchyroll.md). ES5 (Chrome 56).
 * Screens modelled on Crunchyroll's TV apps, drawn here at once; data through the PC (cr.js); video = the site's
 * player in the PC's Firefox, shown by the capture player (www/navegador/pcplayer.js).
 * Focus: our own, by rows (no layout reads per key): a screen is a list of rows, each a list of items; ↑/↓ move
 * between rows, ←/→ inside one; ← on the first item opens the left rail. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ultimaTecla = Date.now(), saindo = false;
  tv.iniciar({ app: 'crunchyroll', setas: false });

  function esc(t) { return String(t === undefined || t === null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
  function classe(e, c, sim) { if (e) { if (sim) e.classList.add(c); else e.classList.remove(c); } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { tv.log('cr: cache cheio (' + k + ')'); } }
  function ler(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }

  // ---------------- icons (SVG: the TV's fonts lack most symbols) ----------------
  var TR = ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  var ICONES = {
    busca: '<circle cx="10.5" cy="10.5" r="6.5"' + TR + '/><path d="M15.5 15.5l5 5"' + TR + '/>',
    inicio: '<path d="M3.5 11L12 4l8.5 7M6 9.5V20h4.5v-6h3v6H18V9.5"' + TR + '/>',
    lista: '<path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4.2-6.5 4.2v-16a1 1 0 0 1 1-1z"' + TR + '/>',
    navegar: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.2"' + TR + '/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"' + TR + '/>' +
             '<rect x="3.5" y="13.5" width="7" height="7" rx="1.2"' + TR + '/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"' + TR + '/>',
    simulcast: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"' + TR + '/><path d="M3.5 10h17M8 3v4M16 3v4"' + TR + '/>',
    ajustes: '<circle cx="12" cy="12" r="3.2"' + TR + '/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8' +
             'M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"' + TR + '/>',
    play: '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.6-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8z"/>',
    info: '<circle cx="12" cy="12" r="8.5"' + TR + '/><path d="M12 11v5.5M12 7.6v.2"' + TR + ' stroke-width="2.4"/>',
    mais: '<path d="M12 5v14M5 12h14"' + TR + ' stroke-width="2.4"/>',
    marcado: '<path d="M5 12.5l4.5 4.5L19 7.5"' + TR + ' stroke-width="2.6"/>',
    reiniciar: '<path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4"' + TR + '/><path d="M4.2 3.8v4.6h4.6"' + TR + '/>',
    baixo: '<path d="M6 9.5l6 6 6-6"' + TR + ' stroke-width="2.4"/>'
  };
  function icone(n) { return '<svg class="ic" viewBox="0 0 24 24" fill="currentColor">' + (ICONES[n] || '') + '</svg>'; }

  // ---------------- background art ----------------
  var fundoAtual = '', fundoCamada = 0;
  function fundo(url) {
    if (url === fundoAtual) return;
    fundoAtual = url;
    var a = $(fundoCamada ? 'fundo-a' : 'fundo-b'), b = $(fundoCamada ? 'fundo-b' : 'fundo-a');
    if (!url) { classe(a, 'vis', false); classe(b, 'vis', false); return; }
    a.onload = function () { if (fundoAtual !== url) return; classe(a, 'vis', true); classe(b, 'vis', false); fundoCamada = 1 - fundoCamada; };
    a.onerror = function () { classe(a, 'vis', false); };
    a.src = url;
  }
  function fundoEscuro(sim) { classe($('fundo'), 'escuro', sim); }

  // ---------------- cards ----------------
  // 'serie': 2:3 poster; 'ep': 16:9 thumbnail with progress
  var CARTAO = { serie: { larg: 188, alt: 282, passo: 210 }, ep: { larg: 318, alt: 179, passo: 340 } };
  function cartao(it, tipo, semSerie) {
    var c = el('div', 'cartao c-' + tipo), m = CARTAO[tipo], h;
    if (tipo === 'ep') {
      var p = cr.progresso(it);
      h = '<div class="im"><img alt="" data-src="' + esc(cr.img(it.thumb || it.wide, m.larg, m.alt)) + '">' +
          (it.hora ? '<span class="dur">' + esc(it.hora) + '</span>' : it.duracao && !p ? '<span class="dur">' + cr.min(it.duracao) + '</span>' : '') +
          (p || it.visto ? '<div class="prog"><b style="width:' + Math.round((it.visto ? 1 : p) * 100) + '%"></b></div>' : '') + '</div>' +
          (semSerie ? '<div class="t1 linhas2">' + esc(cr.rotuloEp(it) || it.titulo) + '</div><div class="t2 linha1">' +
                      (it.visto ? 'Assistido' : p ? cr.min(it.duracao - it.playhead) + ' restantes' : '') + '</div>'
                    : '<div class="t2 linha1">' + esc(it.serieTitulo || '') + '</div><div class="t1 linhas2">' + esc(cr.rotuloEp(it) || it.titulo) + '</div>');
    } else {
      h = '<div class="im"><img alt="" data-src="' + esc(cr.img(it.poster || it.wide, m.larg, m.alt)) + '"></div>' +
          '<div class="t1 linhas2">' + esc(it.titulo) + '</div><div class="t2 linha1">' + esc(it.legDub || (it.tipo === 'lista' ? 'Filme' : '')) + '</div>';
    }
    c.innerHTML = h;
    c._item = it;
    return c;
  }
  function tipoCartao(itens) {
    var eps = 0;
    itens.forEach(function (it) { if (it.tipo === 'episodio' || it.tipo === 'filme') eps++; });
    return eps > itens.length / 2 ? 'ep' : 'serie';
  }

  // ---------------- rows of focusable items ----------------
  // linha: {el, itens: [element], i, tipo: 'botoes' | 'cartoes', trilha, passo, vis, ini, oculta,
  //         aoOk(item, i), aoFocar(i), aoBorda(dir) → bool (hero: next/previous slide), aoPerto() (load more)}
  function Fileiras(rolo, opcoes) {
    var f = { linhas: [], l: 0, atual: null };
    opcoes = opcoes || {};
    f.add = function (linha, antes) {
      linha.i = linha.i || 0; linha.ini = linha.ini || 0;
      if (antes !== undefined) f.linhas.splice(antes, 0, linha); else f.linhas.push(linha);
      return linha;
    };
    function visivel(k) { var x = f.linhas[k]; return x && !x.oculta && x.itens.length; }
    f.linha = function () { return f.linhas[f.l]; };
    f.focar = function (semRolar) {
      if (!visivel(f.l)) { for (var k = 0; k < f.linhas.length; k++) if (visivel(k)) { f.l = k; break; } }
      var linha = f.linhas[f.l];
      if (!linha || !linha.itens.length) return;
      linha.i = Math.max(0, Math.min(linha.i, linha.itens.length - 1));
      var e = linha.itens[linha.i];
      if (f.atual && f.atual !== e) classe(f.atual, 'foco', false);
      f.atual = e;
      classe(e, 'foco', true);
      if (linha.trilha) {                            // horizontal: the row slides so the focus stays in view
        if (linha.i < linha.ini) linha.ini = linha.i;
        else if (linha.i >= linha.ini + linha.vis) linha.ini = linha.i - linha.vis + 1;
        var x = -linha.ini * linha.passo;
        linha.trilha.style.webkitTransform = linha.trilha.style.transform = 'translateX(' + x + 'px)';
      }
      if (!semRolar && rolo) {
        f.linhas.forEach(function (x, k) { classe(x.el, 'acima', k < f.l); });   // rows above the focus: out of sight
        var y = linha.fixo ? 0 : Math.max(0, linha.el.offsetTop - (opcoes.topo || 60));
        rolo.style.webkitTransform = rolo.style.transform = 'translateY(' + -y + 'px)';
      }
      for (var j = Math.max(0, f.l - 1); j <= Math.min(f.linhas.length - 1, f.l + 2); j++) imagens(f.linhas[j]);
      if (linha.aoFocar) linha.aoFocar(linha.i);
      if (linha.aoPerto && linha.i >= linha.itens.length - 6) linha.aoPerto();
      if (opcoes.aoMudar) opcoes.aoMudar(linha);
    };
    f.tecla = function (nome) {
      var linha = f.linhas[f.l];
      if (!linha) return nome === 'esquerda' ? 'fora' : false;
      if (nome === 'direita' || nome === 'esquerda') {
        var d = nome === 'direita' ? 1 : -1, n = linha.i + d;
        if (n < 0 || n >= linha.itens.length) {
          if (linha.aoBorda && linha.aoBorda(d)) return true;
          return d < 0 ? 'fora' : true;
        }
        linha.i = n; f.focar(true);
        return true;
      }
      if (nome === 'cima' || nome === 'baixo') {
        var k = f.l + (nome === 'baixo' ? 1 : -1);
        while (k >= 0 && k < f.linhas.length && !visivel(k)) k += nome === 'baixo' ? 1 : -1;
        if (k < 0 || k >= f.linhas.length) return true;
        if (linha.coluna && f.linhas[k].coluna) f.linhas[k].i = Math.min(linha.i, f.linhas[k].itens.length - 1);   // grids
        f.l = k;
        f.focar();
        return true;
      }
      if (nome === 'ok' && linha.aoOk) { linha.aoOk(linha.itens[linha.i]._item, linha.i, linha.itens[linha.i]); return true; }
      return false;
    };
    f.noInicio = function () { var p = 0; while (p < f.linhas.length && !visivel(p)) p++; return f.l === p && f.linhas[f.l].i === 0; };
    f.irInicio = function () { f.l = 0; f.linhas.forEach(function (x) { x.i = 0; x.ini = 0; }); f.focar(); };
    return f;
  }
  // images of the items in view (and a few beyond) only
  function imagens(linha) {
    if (!linha || linha.oculta) return;
    var ate = Math.min(linha.itens.length, linha.ini + (linha.vis || linha.itens.length) + 3);
    for (var k = Math.max(0, linha.ini - 1); k < ate; k++) {
      var im = linha.itens[k].querySelector('img[data-src]');
      if (im) { im.src = im.getAttribute('data-src'); im.removeAttribute('data-src'); im.onerror = falhaImg; }
    }
  }
  function falhaImg() { this.style.visibility = 'hidden'; }
  // a shelf: title + sliding track of cards
  function prateleira(titulo, tipo, largura) {
    var e = el('div', 'fileira'), m = CARTAO[tipo];
    largura = largura || 1152;
    e.innerHTML = '<h2 class="linha1">' + esc(titulo) + '</h2><div class="janela" style="width:' + largura + 'px"><div class="trilha"></div></div>';
    var linha = { el: e, tipo: 'cartoes', cart: tipo, trilha: e.querySelector('.trilha'), passo: m.passo, largura: largura,
                  vis: Math.floor(largura / m.passo), itens: [] };
    return linha;
  }
  // a grid: rows of `colunas` cards that keep the column when moving up and down
  function grade(itens, tipo, colunas, aoOk, titulo) {
    var linhas = [];
    for (var k = 0; k < itens.length; k += colunas) {
      var e = el('div', 'fileira grade' + (k ? '' : ' primeira'));
      if (!k && titulo) e.innerHTML = '<h2 class="linha1">' + esc(titulo) + '</h2>';
      var caixa = el('div', 'trilha'); e.appendChild(caixa);
      var linha = { el: e, tipo: 'cartoes', coluna: true, vis: colunas, ini: 0, aoOk: aoOk, cart: tipo,
                    itens: itens.slice(k, k + colunas).map(function (it) { var c = cartao(it, tipo); caixa.appendChild(c); return c; }) };
      linhas.push(linha);
    }
    return linhas;
  }
  // tabs: a row of buttons; the content follows the focus (a moment after it stops)
  function abas(nomes, aoTrocar) {
    var e = el('div', 'abas'), timer = null;
    var linha = { el: e, tipo: 'botoes', fixo: true, atual: -1, itens: nomes.map(function (n) { var b = el('span', 'aba', esc(n)); e.appendChild(b); return b; }) };
    linha.marcar = function (i) { linha.atual = i; linha.itens.forEach(function (b, k) { classe(b, 'atual', k === i); }); };
    linha.aoFocar = function (i) {
      if (i === linha.atual) return;
      clearTimeout(timer);
      timer = setTimeout(function () { linha.marcar(i); aoTrocar(i); }, 260);
    };
    linha.aoOk = function (x, i) { clearTimeout(timer); if (i !== linha.atual) { linha.marcar(i); aoTrocar(i); } else if (linha.aoOkAtual) linha.aoOkAtual(i); };
    return linha;
  }
  // a list to choose from, over the screen (seasons, simulcast seasons…)
  var escolha = null;
  function escolher(titulo, opcoes, i, cb) {
    var caixa = el('div', 'modal');
    escolha = { i: Math.max(0, i), tecla: function (nome) {
      if (nome === 'cima') escolha.i = Math.max(0, escolha.i - 1);
      else if (nome === 'baixo') escolha.i = Math.min(opcoes.length - 1, escolha.i + 1);
      else if (nome === 'ok' || nome === 'voltar') {
        var k = escolha.i;
        document.body.removeChild(caixa); escolha = null;
        if (topo() && topo().f) topo().f.focar(true);
        if (nome === 'ok') cb(k);
        return true;
      }
      desenhar();
      return true;
    } };
    function desenhar() {
      caixa.innerHTML = '<div class="tit">' + esc(titulo) + '</div><div class="lista">' + opcoes.map(function (o, k) {
        return '<div class="it' + (k === escolha.i ? ' foco' : '') + (o.atual ? ' atual' : '') + '"><span class="linha1">' + esc(o.texto) + '</span>' +
          (o.sub ? '<small>' + esc(o.sub) + '</small>' : '') + '</div>';
      }).join('') + '</div>';
      var l = caixa.querySelector('.lista'), it = l.children[escolha.i];
      l.style.webkitTransform = l.style.transform = 'translateY(' + -Math.max(0, escolha.i - 6) * 56 + 'px)';
    }
    if (topo() && topo().f && topo().f.atual) classe(topo().f.atual, 'foco', false);
    document.body.appendChild(caixa);
    desenhar();
  }
  function encher(linha, itens, tipo) {
    if (tipo && tipo !== linha.cart) {               // the answer says the other card shape
      var m = CARTAO[tipo]; linha.cart = tipo; linha.passo = m.passo; linha.vis = Math.floor(1152 / m.passo);
    }
    linha.trilha.innerHTML = '';
    linha.itens = itens.map(function (it) { var c = cartao(it, linha.cart, linha.semSerie); linha.trilha.appendChild(c); return c; });
    classe(linha.el, 'esqueleto', false);
  }
  function esqueleto(linha, n) {
    classe(linha.el, 'esqueleto', true);
    for (var k = 0; k < n; k++) linha.trilha.appendChild(el('div', 'cartao c-' + linha.cart, '<div class="im"></div>'));
  }

  // ---------------- screens ----------------
  // tela: {el, tecla(nome) → bool, mostrar(), esconder(), secao (a rail section: the root of the stack)}
  var pilha = [];
  function topo() { return pilha[pilha.length - 1]; }
  function empilhar(t) {
    var a = topo();
    if (a) { if (a.esconder) a.esconder(); classe(a.el, 'oculto', true); }
    pilha.push(t);
    if (!t.el.parentNode) $('telas').appendChild(t.el);
    classe(t.el, 'oculto', false);
    if (t.mostrar) t.mostrar();
    classe($('trilho'), 'oculto', !t.secao);
  }
  function desempilhar() {
    if (pilha.length < 2) return;
    var t = pilha.pop();
    if (t.esconder) t.esconder();
    if (t.el.parentNode) t.el.parentNode.removeChild(t.el);
    var a = topo();
    classe(a.el, 'oculto', false);
    if (a.mostrar) a.mostrar();
    classe($('trilho'), 'oculto', !a.secao);
  }
  function irSecao(nome) {
    while (pilha.length) { var t = pilha.pop(); if (t.esconder) t.esconder(); if (t.el.parentNode && t !== secoes[nome]) t.el.parentNode.removeChild(t.el); }
    if (!secoes[nome]) secoes[nome] = FABRICAS[nome]();
    trilho.marcar(nome);
    empilhar(secoes[nome]);
  }
  var secoes = {};

  // ---------------- left rail ----------------
  var trilho = (function () {
    var ITENS = [['perfil', 'Perfil'], ['busca', 'Busca'], ['inicio', 'Início'], ['lista', 'Minha Lista'], ['navegar', 'Navegar'],
                 ['simulcast', 'Simulcast'], ['ajustes', 'Ajustes']];
    var caixa = $('trilho'), els = {}, i = 2, aberto = false, atual = 'inicio';
    ITENS.forEach(function (p) {
      var e = el('div', 'ti ' + p[0], (p[0] === 'perfil' ? '<img class="av" alt="">' : icone(p[0])) + '<span>' + p[1] + '</span>');
      els[p[0]] = e; caixa.appendChild(e);
    });
    function desenhar() {
      ITENS.forEach(function (p, k) { classe(els[p[0]], 'foco', aberto && k === i); classe(els[p[0]], 'atual', p[0] === atual); });
      classe(caixa, 'aberto', aberto);
    }
    var api = {
      abrir: function () {
        aberto = true; ITENS.forEach(function (p, k) { if (p[0] === atual) i = k; });
        if (topo() && topo().f && topo().f.atual) classe(topo().f.atual, 'foco', false);
        desenhar();
      },
      fechar: function () { aberto = false; desenhar(); if (topo() && topo().f) topo().f.focar(true); },
      aberto: function () { return aberto; },
      marcar: function (n) { atual = n; desenhar(); },
      perfil: function (p) {
        els.perfil.querySelector('span').textContent = p.nome || 'Perfil';
        var im = els.perfil.querySelector('img');
        if (p.avatar && im.getAttribute('src') !== p.avatar) im.src = p.avatar;
      },
      tecla: function (nome) {
        if (nome === 'cima') i = Math.max(0, i - 1);
        else if (nome === 'baixo') i = Math.min(ITENS.length - 1, i + 1);
        else if (nome === 'direita') { api.fechar(); return true; }
        else if (nome === 'voltar') {
          if (atual !== 'inicio') { api.fechar(); irSecao('inicio'); }
          else sair();
          return true;
        } else if (nome === 'ok') {
          var n = ITENS[i][0];
          aberto = false; desenhar();
          if (n === 'perfil' && window.CR_APP.abrirPerfis) { window.CR_APP.abrirPerfis(); return true; }
          if (!FABRICAS[n]) { tv.aviso('Em breve'); if (topo().f) topo().f.focar(true); return true; }
          if (n === atual && secoes[n]) { if (topo().f) topo().f.focar(true); return true; }
          irSecao(n);
          return true;
        }
        desenhar();
        return true;
      }
    };
    return api;
  })();

  // ---------------- cover: opening, errors, login missing ----------------
  var capa = (function () {
    var botoes = [], i = 0, ativa = true;
    function desenhar() { botoes.forEach(function (b, k) { classe(b.el, 'foco', k === i); }); }
    var api = {
      ativa: function () { return ativa; },
      mostrar: function (msg, erro, acoes) {
        ativa = true; classe($('capa'), 'oculto', false);
        $('capa-msg').textContent = msg; $('capa-msg').className = erro ? 'erro' : '';
        var caixa = $('capa-acao'); caixa.innerHTML = ''; botoes = []; i = 0;
        if (!acoes) { caixa.className = ''; caixa.innerHTML = '<span class="giro"></span>'; return; }
        caixa.className = 'botoes';
        acoes.forEach(function (a) { var b = el('span', 'bt' + (botoes.length ? '' : ' prim'), esc(a[0])); caixa.appendChild(b); botoes.push({ el: b, f: a[1] }); });
        desenhar();
      },
      esconder: function () { ativa = false; classe($('capa'), 'oculto', true); },
      tecla: function (nome) {
        if (nome === 'esquerda') i = Math.max(0, i - 1);
        else if (nome === 'direita') i = Math.min(botoes.length - 1, i + 1);
        else if (nome === 'ok' && botoes[i]) botoes[i].f();
        else if (nome === 'voltar') sair();
        desenhar();
        return true;
      }
    };
    return api;
  })();
  function siteCompleto() { saindo = true; location.href = '/navegador/?site=crunchyroll&completo=1'; }
  function semLogin() {
    capa.mostrar('Entre na sua conta da Crunchyroll pelo site completo (uma vez só). Depois volte aqui.', false,
      [['Abrir o site completo', siteCompleto], ['Tentar de novo', function () { location.reload(); }]]);
  }
  function falhou(msg) {
    capa.mostrar('Não deu para falar com a Crunchyroll pelo PC: ' + msg + '.', true,
      [['Tentar de novo', function () { location.reload(); }], ['Abrir o site completo', siteCompleto]]);
  }

  // ---------------- the PC's engine (Firefox + credentials), long-polled: also keeps it alive ----------------
  var motor = { versao: 0, estado: '' };
  function vigiarMotor() {
    if (saindo) return;
    cr.estado(motor.versao, function (erro, d) {
      if (!erro && d) {
        var antes = motor.estado; motor = d;
        if (d.estado !== antes) aoMotor();
      }
      setTimeout(vigiarMotor, erro ? 3000 : 50);
    });
  }
  function aoMotor() {
    if (motor.estado === 'sem-login') semLogin();
    else if (motor.estado === 'erro' && !homeCarregada) falhou(motor.erro || 'erro');
    else if (motor.estado === 'abrindo' && !homeCarregada && capa.ativa()) capa.mostrar('Abrindo pelo PC…');
  }

  // another profile: every screen and answer again from the API
  function reiniciar(msg) {
    cr.esquecer();
    try { localStorage.removeItem('cr:home'); } catch (e) {}
    while (pilha.length) { var t = pilha.pop(); if (t.esconder) t.esconder(); }
    var tl = $('telas'); while (tl.firstChild) tl.removeChild(tl.firstChild);
    for (var k in secoes) if (secoes.hasOwnProperty(k)) delete secoes[k];
    homeCarregada = false;
    capa.mostrar(msg || 'Carregando…');
    irSecao('inicio');
  }

  // ---------------- profile (rail avatar) ----------------
  function carregarPerfil() {
    var p = ler('cr:perfil');
    if (p) trilho.perfil(p);
    cr.get('/accounts/v1/me/multiprofile', function (erro, d) {
      if (erro || !d || !d.profiles) return;
      var sel = d.profiles.filter(function (x) { return x.is_selected; })[0] || d.profiles[0];
      if (!sel) return;
      p = { id: sel.profile_id, nome: sel.profile_name, avatar: cr.avatar(sel.avatar), audio: sel.preferred_content_audio_language,
            legenda: sel.preferred_content_subtitle_language, n: d.profiles.length };
      guardar('cr:perfil', p);
      guardar('cr:perfis', d.profiles.map(function (x) {
        return { id: x.profile_id, nome: x.profile_name, avatar: cr.avatar(x.avatar), sel: !!x.is_selected, pode: x.can_switch !== false };
      }));
      trilho.perfil(p);
    });
  }

  // ---------------- Início ----------------
  var homeCarregada = false;
  var FABRICAS = {};
  FABRICAS.inicio = function () {
    var t = { el: el('div', 'tela inicio'), secao: 'inicio' }, rolo = el('div', 'rolo'), hero = el('div', 'hero');
    var heroItens = [], slide = 0, timerSlide = null, timerUpNext = null, vistoProg = 0;
    t.el.appendChild(rolo); rolo.appendChild(hero);
    hero.innerHTML = '<img class="logo oculto" alt=""><h1 class="oculto"></h1><div class="meta"></div><div class="desc linhas3"></div>' +
      '<div class="botoes"><span class="bt prim">' + icone('play') + '<span>Assistir</span></span><span class="bt icone">' + icone('info') +
      '</span></div><div class="pontos"></div>';
    var bts = hero.querySelectorAll('.bt');
    var linhaHero = { el: hero, tipo: 'botoes', fixo: true, itens: [bts[0], bts[1]] };
    var f = t.f = Fileiras(rolo, { aoMudar: function (linha) { fundoEscuro(linha !== linhaHero); if (linha === linhaHero) agendarSlide(); } });
    f.add(linhaHero);
    linhaHero.aoBorda = function (d) {
      if (heroItens.length < 2 || (d < 0 && slide === 0)) return false;
      mostrarSlide((slide + d + heroItens.length) % heroItens.length);
      linhaHero.i = 0; f.focar(true);
      return true;
    };
    linhaHero.aoOk = function (x, i) {
      var it = heroItens[slide];
      if (!it) return;
      if (i === 1) abrirSerie(it);
      else assistirSerie(it, bts[0]._upNext);
    };
    function mostrarSlide(k) {
      slide = k;
      var it = heroItens[k];
      if (!it) return;
      fundo(cr.img(it.fundo || it.wide, 1280, 720));
      var logo = hero.querySelector('.logo'), h1 = hero.querySelector('h1');
      if (it.logo) { logo.src = cr.img(it.logo, 460, 150, true); classe(logo, 'oculto', false); classe(h1, 'oculto', true); }
      else { h1.textContent = it.titulo; classe(h1, 'oculto', false); classe(logo, 'oculto', true); }
      hero.querySelector('.meta').innerHTML = meta(it);
      hero.querySelector('.desc').textContent = it.descricao;
      var p = hero.querySelector('.pontos'), h = '';
      for (var j = 0; j < heroItens.length; j++) h += '<i' + (j === k ? ' class="vis"' : '') + '></i>';
      p.innerHTML = heroItens.length > 1 ? h : '';
      bts[0]._upNext = null;
      bts[0].querySelector('span').textContent = 'Assistir';
      clearTimeout(timerUpNext);
      timerUpNext = setTimeout(function () {         // the button says where it starts ("Continuar T1 E5")
        upNext(it.serieId || it.id, function (u) {
          if (heroItens[slide] !== it || !u) return;
          bts[0]._upNext = u;
          bts[0].querySelector('span').textContent = rotuloAssistir(u);
        });
      }, 500);
      agendarSlide();
    }
    function agendarSlide() {
      clearTimeout(timerSlide);
      timerSlide = setTimeout(function () {          // the hero turns by itself while nobody presses a key there
        if (topo() !== t || f.linha() !== linhaHero || trilho.aberto() || heroItens.length < 2) return;
        if (Date.now() - ultimaTecla < 9000) return agendarSlide();
        mostrarSlide((slide + 1) % heroItens.length);
      }, 10000);
    }

    // the feed: hero = its featured series, shelves in its order
    function montar(dados) {
      heroItens = dados.hero || [];
      if (heroItens.length) mostrarSlide(Math.min(slide, heroItens.length - 1));
      var antes = f.linhas.slice(1), focada = f.l > 0 && f.linha() && f.linha().fonte ? f.linha().fonte.titulo : '';
      antes.forEach(function (x) { if (x.el.parentNode) x.el.parentNode.removeChild(x.el); });
      f.linhas.length = 1;
      (dados.fileiras || []).forEach(function (d, k) {
        var linha = prateleira(d.titulo, d.cart || 'serie');
        linha.fonte = d; linha.aoOk = abrirItem;
        var velha = antes.filter(function (x) { return x.fonte && x.fonte.titulo === d.titulo; })[0];
        if (velha) { linha.i = velha.i; linha.ini = velha.ini; }
        if (d.itens) encher(linha, d.itens); else esqueleto(linha, linha.vis + 1);
        linha.oculta = d.itens && !d.itens.length;
        rolo.appendChild(linha.el);
        f.add(linha);
        if (focada && d.titulo === focada) f.l = f.linhas.length - 1;   // the focus stays on its shelf, wherever it went
      });
      if (topo() === t && !trilho.aberto()) f.focar();
    }
    t.montar = montar;
    t.mostrar = function () {
      if (vistoProg !== progressoVersao) { vistoProg = progressoVersao; carregarHome(t, true); }   // back from the player
      fundoEscuro(f.linha() !== linhaHero);
      // the hero drawn again, as a slide change does (TV 2026-12-17: back from a series page it looked broken until
      // the next slide)
      if (heroItens[slide]) mostrarSlide(slide);
      if (!trilho.aberto()) f.focar(true);
    };
    t.tecla = function (nome) {
      var r = f.tecla(nome);
      if (r === 'fora') { trilho.abrir(); return true; }
      if (r) return true;
      if (nome === 'voltar') {
        if (f.l !== 0) { f.l = 0; linhaHero.i = 0; f.focar(); } else trilho.abrir();
        return true;
      }
      return false;
    };
    var cache = ler('cr:home');
    if (cache && cache.fileiras) { montar(cache); homeCarregada = true; capa.esconder(); }
    carregarHome(t);
    return t;
  };
  function meta(it) {
    var p = [];
    if (it.classif) p.push('<span class="cls">' + esc(it.classif) + '</span>');
    var txt = [];
    if (it.legDub) txt.push(esc(it.legDub));
    if (it.generos && it.generos.length) txt.push(esc(it.generos.join(', ')));
    if (it.temporadas) txt.push(it.temporadas + (it.temporadas > 1 ? ' temporadas' : ' temporada'));
    return p.join('') + txt.join('<span class="sep">•</span>');
  }

  // home feed → {hero: [series], fileiras: [{titulo, caminho | ids, cart, itens}]}; the shelves load 3 at a time
  var PULAR_RESPOSTA = { news_feed: 1, music_video: 1, artist: 1, concert: 1 };
  function carregarHome(t, fresco) {
    var t0 = Date.now();
    cr.get('/content/v2/discover/{conta}/home_feed?n=50', function (erro, d, status) {
      if (erro) {
        if (status === 503 && /sem-login/.test(erro)) return semLogin();
        if (!homeCarregada) return falhou(erro);
        return tv.log('cr: home não atualizou: ' + erro);
      }
      carregarPerfil();
      var heroIds = [], fileiras = [];
      (d.data || []).forEach(function (x) {
        if (x.resource_type === 'panel' && x.panel && x.panel.type === 'series' && heroIds.length < 8) heroIds.push(x.panel.id);
        else if (x.resource_type === 'dynamic_collection' && x.link && !PULAR_RESPOSTA[x.response_type])
          fileiras.push({ titulo: x.title, caminho: x.link.replace(/([?&])n=\d+/, '$1n=20'), resp: x.response_type,
                          cart: /history|episode/.test(x.response_type) ? 'ep' : 'serie' });
        else if (x.resource_type === 'curated_collection' && x.ids && x.ids.length && !PULAR_RESPOSTA[x.response_type])
          fileiras.push({ titulo: x.title, ids: x.ids.slice(0, 30), resp: x.response_type, cart: x.response_type === 'episode' ? 'ep' : 'serie' });
      });
      var novo = { hero: [], fileiras: fileiras }, faltam = fileiras.length + 1;
      function pronto() {
        if (--faltam) return;
        novo.fileiras = novo.fileiras.filter(function (x) { return x.itens && x.itens.length; });
        if (!novo.hero.length && homeCarregada) novo.hero = (ler('cr:home') || {}).hero || [];
        tv.log('cr: home com ' + novo.fileiras.length + ' fileiras e ' + novo.hero.length + ' destaques em ' + (Date.now() - t0) + ' ms');
        guardar('cr:home', compacto(novo));
        t.montar(novo); homeCarregada = true; capa.esconder();
      }
      objetos(heroIds, function (itens) { novo.hero = itens.filter(function (x) { return x.tipo === 'serie'; }); pronto(); });
      var fila = fileiras.slice();
      function proxima() {
        var x = fila.shift();
        if (!x) return;
        var cb = function (itens) {
          x.itens = itens;
          if (itens.length) x.cart = x.resp === 'history' || tipoCartao(itens) === 'ep' ? 'ep' : 'serie';
          pronto(); proxima();
        };
        if (x.ids) objetos(x.ids, cb);
        else cr.get(x.caminho, function (e, r) { cb(e ? [] : cr.itens(r)); }, fresco && /history|watchlist/.test(x.resp));
      }
      proxima(); proxima(); proxima();
    });
  }
  function objetos(ids, cb) {
    if (!ids.length) return setTimeout(function () { cb([]); }, 0);
    cr.get('/content/v2/cms/objects/' + ids.join(','), function (e, r) { cb(e ? [] : cr.itens(r)); });
  }
  function compacto(home) {           // the cached home: no long texts, 20 cards a shelf
    function c(it) {
      var r = {};
      for (var k in it) if (it.hasOwnProperty(k) && k !== 'versoes') r[k] = it[k];
      if (r.descricao && r.descricao.length > 320) r.descricao = r.descricao.slice(0, 320) + '…';
      return r;
    }
    return { hero: home.hero.map(c), fileiras: home.fileiras.map(function (x) {
      return { titulo: x.titulo, caminho: x.caminho, ids: x.ids, resp: x.resp, cart: x.cart, itens: x.itens.slice(0, 20).map(c) };
    }) };
  }

  // ---------------- series page ----------------
  function upNext(serieId, cb) {
    cr.get('/content/v2/discover/up_next/' + serieId, function (e, d) {
      var u = !e && d && d.data && d.data[0];
      cb(u ? cr.item(u) : null);
    }, true);
  }
  function rotuloAssistir(u) {
    if (!u) return 'Assistir';
    if (u.nuncaVisto) return 'Começar ' + cr.curtoEp(u);
    return 'Continuar ' + cr.curtoEp(u);
  }
  function abrirItem(it) {
    if (!it) return;
    if (it.tipo === 'episodio' || it.tipo === 'filme') tocar(it);
    else abrirSerie(it);
  }
  function assistirSerie(it, u) { if (u) tocar(u); else abrirSerie(it); }
  // "Temporada 2", or the season's own name when it says more ("1ª Temporada" alone, "Arco do País dos Doces")
  // two seasons with the same name are usually the same season in two audio versions (Tomb Raider King: pt-BR and
  // ja-JP, both "1ª Temporada"): the audio tells them apart
  function nomeTemporada(s, serieTitulo, todas) {
    var nome = nomeBase(s, serieTitulo);
    if (!s || !todas || !s.audio_locales || !s.audio_locales.length) return nome;
    var igual = todas.some(function (x) { return x !== s && nomeBase(x, serieTitulo) === nome; });
    return igual ? nome + ' (' + s.audio_locales.map(cr.idioma).join(', ') + ')' : nome;
  }
  function nomeBase(s, serieTitulo) {
    if (!s) return 'Episódios';
    var n = s.season_display_number || s.season_number, t = (s.title || '').trim();
    if (!t || t === serieTitulo) return n ? 'Temporada ' + n : 'Episódios';
    if (/temporada|season/i.test(t) || !n) return t;
    return 'Temporada ' + n + ': ' + t;
  }
  // the same episode under another id (each audio version has its own)
  function mesmoEp(a, b) {
    if (!a || !b) return false;
    if (a.id === b.id) return true;
    var ids = {};
    (a.versoes || []).forEach(function (v) { ids[v.guid] = 1; });
    if (ids[b.id]) return true;
    return (b.versoes || []).some(function (v) { return v.guid === a.id; });
  }
  function indice(lista, ep) {
    for (var k = 0; k < (lista || []).length; k++) if (mesmoEp(lista[k], ep)) return k;
    return -1;
  }
  // progress of a list of episodes: one call for all their versions, the latest one wins
  function playheads(eps, cb) {
    var ids = [], dono = {};
    eps.forEach(function (ep, k) {
      [ep.id].concat((ep.versoes || []).map(function (v) { return v.guid; })).forEach(function (id) {
        if (!dono.hasOwnProperty(id)) { dono[id] = k; ids.push(id); }
      });
    });
    if (!ids.length) return cb();
    cr.get('/content/v2/{conta}/playheads?content_ids=' + ids.join(','), function (e, d) {
      var quando = {};
      ((!e && d && d.data) || []).forEach(function (p) {
        var k = dono[p.content_id];
        if (k === undefined || (quando[k] && quando[k] > p.last_modified)) return;
        quando[k] = p.last_modified || '1';
        eps[k].playhead = p.playhead || 0; eps[k].visto = !!p.fully_watched;
      });
      cb();
    }, true);
  }
  function abrirSerie(it) {
    if (!it) return;
    var sid = it.tipo === 'serie' || it.tipo === 'lista' ? it.id : it.serieId;
    if (!sid) return tv.aviso('Série indisponível');
    var filme = it.tipo === 'lista';
    var t = { el: el('div', 'tela serie') }, rolo = el('div', 'rolo'), cab = el('div', 'hero cab');
    t.el.appendChild(rolo); rolo.appendChild(cab);
    cab.innerHTML = '<img class="logo oculto" alt=""><h1></h1><div class="meta"></div><div class="desc linhas3"></div><div class="botoes"></div>';
    var serie = it.tipo === 'serie' || filme ? it : { id: sid, serieId: sid, titulo: it.serieTitulo || '', tipo: 'serie' };
    var up = null, naLista = null, temporadas = [], tAtual = null, eps = [], mostrada = false, vistoProg = progressoVersao;
    var linhaBts = { el: cab, tipo: 'botoes', fixo: true, itens: [] };
    var linhaEps = prateleira(filme ? 'Filmes' : 'Episódios', 'ep'), linhaSim = prateleira('Mais como este', 'serie');
    linhaEps.semSerie = true; linhaSim.oculta = true;
    var f = t.f = Fileiras(rolo, { aoMudar: function (l) { fundoEscuro(l !== linhaBts); } });
    f.add(linhaBts); f.add(linhaEps); f.add(linhaSim);
    rolo.appendChild(linhaEps.el); rolo.appendChild(linhaSim.el);
    esqueleto(linhaEps, 4);
    linhaEps.aoOk = function (ep) { if (ep) tocar(ep, null, eps); };
    linhaSim.aoOk = abrirItem;
    function desenharCab() {
      if (topo() === t) fundo(cr.img(serie.fundo || serie.wide, 1280, 720));
      var logo = cab.querySelector('.logo'), h1 = cab.querySelector('h1');
      if (serie.logo) { logo.src = cr.img(serie.logo, 460, 150, true); classe(logo, 'oculto', false); classe(h1, 'oculto', true); }
      else { h1.textContent = serie.titulo; classe(h1, 'oculto', false); classe(logo, 'oculto', true); }
      cab.querySelector('.meta').innerHTML = meta(serie);
      cab.querySelector('.desc').textContent = serie.descricao || '';
      var bs = [['assistir', icone('play') + '<span>' + esc(rotuloAssistir(up)) + '</span>', ' prim']];
      if (up && up.playhead > 30 && !up.nuncaVisto) bs.push(['inicio', icone('reiniciar') + '<span>Do início</span>', '']);
      if (!filme) bs.push(['lista', icone(naLista ? 'marcado' : 'mais') + '<span>' + (naLista ? 'Na lista' : 'Minha lista') + '</span>', '']);
      if (temporadas.length > 1) bs.push(['temporadas', '<span>' + esc(nomeTemporada(tAtual, serie.titulo, temporadas)) + '</span>' + icone('baixo'), ' temp']);
      var antes = linhaBts.itens[linhaBts.i] && linhaBts.itens[linhaBts.i]._id, caixa = cab.querySelector('.botoes');
      caixa.innerHTML = '';
      linhaBts.itens = bs.map(function (b, k) {
        var e = el('span', 'bt' + b[2], b[1]); e._id = b[0]; e._item = null; caixa.appendChild(e);
        if (b[0] === antes) linhaBts.i = k;
        return e;
      });
      if (topo() === t && f.linha() === linhaBts && !trilho.aberto()) f.focar(true);
    }
    linhaBts.aoOk = function (x, i, e) {
      var id = e._id;
      if (id === 'assistir') { if (up) tocar(up, null, indice(eps, up) >= 0 ? eps : null); else if (eps[0]) tocar(eps[0], null, eps); }
      else if (id === 'inicio') tocar(up, 0, indice(eps, up) >= 0 ? eps : null);
      else if (id === 'lista') alternarLista();
      else if (id === 'temporadas') abrirTemporadas();
    };
    function alternarLista() {
      var era = naLista;
      naLista = !era; desenharCab();
      var feito = function (erro) {
        if (erro) { naLista = era; desenharCab(); tv.aviso('Não deu para mudar a lista: ' + erro); }
        else tv.aviso(naLista ? 'Adicionada à Minha Lista' : 'Removida da Minha Lista');
      };
      if (era) cr.escrever('DELETE', '/content/v2/{conta}/watchlist/' + sid, null, feito);
      else cr.escrever('POST', '/content/v2/{conta}/watchlist', { content_id: sid }, feito);
    }
    function abrirTemporadas() {
      escolher('Temporadas', temporadas.map(function (x) {
        return { texto: nomeTemporada(x, serie.titulo, temporadas), sub: x.number_of_episodes ? x.number_of_episodes + ' ep.' : '', atual: x === tAtual };
      }), temporadas.indexOf(tAtual), function (k) {
        if (temporadas[k] !== tAtual) { carregarTemporada(temporadas[k], null); f.l = 1; f.focar(); }
      });
    }
    function carregarTemporada(s, focoEp) {
      tAtual = s; desenharCab();
      linhaEps.el.querySelector('h2').textContent = nomeTemporada(s, serie.titulo, temporadas);
      linhaEps.trilha.innerHTML = ''; linhaEps.itens = []; esqueleto(linhaEps, 4); linhaEps.i = 0; linhaEps.ini = 0;
      var caminho = filme ? '/content/v2/cms/movie_listings/' + sid + '/movies' : '/content/v2/cms/seasons/' + s.id + '/episodes';
      cr.get(caminho, function (e, d) {
        if (tAtual !== s) return;
        eps = (d && d.data || []).map(function (o) { var x = cr.item(o); if (filme && x.tipo === 'outro') x.tipo = 'filme'; return x; })
          .filter(function (x) { return x && x.id; });
        if (filme) linhaEps.el.querySelector('h2').textContent = eps.length > 1 ? 'Filmes' : 'Filme';
        else linhaEps.el.querySelector('h2').textContent = nomeTemporada(s, serie.titulo, temporadas) + (eps.length ? ' · ' + eps.length + (eps.length > 1 ? ' episódios' : ' episódio') : '');
        mostrarEps(focoEp);
        playheads(eps, function () { if (tAtual === s) mostrarEps(); });
      });
    }
    function mostrarEps(focoEp) {
      var i = linhaEps.i;
      if (focoEp) { var k = indice(eps, focoEp); if (k >= 0) i = k; }
      encher(linhaEps, eps);
      linhaEps.i = Math.min(i, Math.max(0, eps.length - 1));
      linhaEps.ini = Math.max(0, Math.min(linhaEps.i, eps.length - linhaEps.vis));
      linhaEps.oculta = !eps.length;
      if (topo() === t && !escolha) f.focar(f.l !== 1);
      else { imagens(linhaEps); posicionar(linhaEps); }
    }
    function carregar() {
      var faltam = 2, temps = null;
      function seguir() {
        if (--faltam) return;
        temporadas = temps || [];
        var s = null;
        if (up && up.temporadaId) s = temporadas.filter(function (x) { return x.id === up.temporadaId; })[0];
        if (!s && up && up.temporada) s = temporadas.filter(function (x) { return String(x.season_number) === String(up.temporada); })[0];
        carregarTemporada(s || temporadas[0] || { id: '' }, up);
      }
      if (filme) { temps = [{ id: sid, title: '' }]; faltam = 1; seguir(); }
      else {
        upNext(sid, function (u) { up = u; desenharCab(); seguir(); });
        cr.get('/content/v2/cms/series/' + sid + '/seasons', function (e, d) { temps = (d && d.data) || []; seguir(); });
      }
      cr.get(filme ? '/content/v2/cms/movie_listings/' + sid : '/content/v2/cms/series/' + sid, function (e, d) {
        var x = d && d.data && d.data[0] && cr.item(d.data[0]);
        if (x) { for (var k in x) if (x.hasOwnProperty(k) && x[k] !== '' && x[k] !== undefined) serie[k] = x[k]; serie.tipo = filme ? 'lista' : 'serie'; }
        desenharCab();
      });
      if (!filme) {
        cr.get('/content/v2/{conta}/watchlist?content_ids=' + sid, function (e, d) {
          if (!e && d) { naLista = !!(d.data && d.data.length); desenharCab(); }
        }, true);
        cr.get('/content/v2/discover/{conta}/similar_to/' + sid + '?n=20', function (e, d) {
          var l = e ? [] : cr.itens(d);
          if (!l.length) return;
          encher(linhaSim, l); linhaSim.oculta = false;
        });
      }
    }
    // back from the player: where it stopped and what comes next, fresh
    function progresso() {
      if (filme) return playheads(eps, function () { mostrarEps(); });
      upNext(sid, function (u) {
        up = u; desenharCab();
        if (u && tAtual && u.temporadaId && u.temporadaId !== tAtual.id) {
          var s = temporadas.filter(function (x) { return x.id === u.temporadaId; })[0];
          if (s) return carregarTemporada(s, u);
        }
        playheads(eps, function () { mostrarEps(u); });
      });
    }
    t.mostrar = function () {
      fundoEscuro(f.linha() !== linhaBts);
      fundo(cr.img(serie.fundo || serie.wide, 1280, 720));
      if (mostrada && vistoProg !== progressoVersao) { vistoProg = progressoVersao; progresso(); }
      mostrada = true;
      f.focar(true);
    };
    t.tecla = function (nome) {
      var r = f.tecla(nome);
      if (r === 'fora') return true;
      if (r) return true;
      if (nome === 'voltar') { desempilhar(); return true; }
      return false;
    };
    desenharCab();
    empilhar(t);
    carregar();
  }
  function posicionar(linha) {
    if (!linha.trilha) return;
    linha.trilha.style.webkitTransform = linha.trilha.style.transform = 'translateX(' + (-linha.ini * linha.passo) + 'px)';
  }

  // ---------------- playback ----------------
  // the site plays in the PC's Firefox; the TV shows its live capture (pcplayer.js). Leaving: fluir (the PC's pause
  // cut opens, the stream grows again) → our screens back and the <video> unloaded → parar (the tab stops and parks).
  // A starved live <video> unloading froze the TV for minutes (docs/tv-platform.md).
  var sessao = null, progressoVersao = 0, navEst = { versao: 0 }, vigiandoNav = false, proxVisivel = false;
  var player = PcPlayer({
    video: $('video'), nomeSite: 'Crunchyroll', idioma: /Portugu[eê]s \(Brasil\)|pt-BR/i,
    aoVoltar: function () { sairPlayer('voltar'); },
    titulo: function () { return sessao ? (sessao.ep.serieTitulo ? sessao.ep.serieTitulo + ' · ' : '') + cr.rotuloEp(sessao.ep) : ''; },
    proximo: function () { var p = proximoEp(); if (p) { tocar(p, null, sessao.lista); return true; } return false; },
    aoTocar: function () { if (!sessao || Date.now() >= (sessao.cobrirAte || 0)) classe($('espera'), 'vis', false); }
  });
  function versaoPreferida(ep) {
    var p = ler('cr:perfil') || {}, v = (ep.versoes || []).filter(function (x) { return x.audio === p.audio; })[0];
    return v ? v.guid : ep.id;
  }
  function tocar(ep, t, lista) {
    if (!ep || !ep.id) return;
    if (!ep.versoes || !ep.versoes.length || !ep.temporadaId) {     // its versions (audio) and season first
      return objetos([ep.id], function (r) {
        var x = r[0] || ep;
        if (ep.playhead && !x.playhead) x.playhead = ep.playhead;
        if (!x.versoes) x.versoes = [];
        comecar(x, t, lista);
      });
    }
    comecar(ep, t, lista);
  }
  function comecar(ep, t, lista) {
    var guid = versaoPreferida(ep), antes = sessao;
    sessao = { ep: ep, lista: lista || (antes && antes.lista) || null, guid: guid, t0: Date.now(), fim: false, semVideo: 0, dispensado: '',
               esperando: Date.now() };
    if (sessao.lista && indice(sessao.lista, ep) < 0) sessao.lista = null;
    if (!sessao.lista) carregarLista(sessao);
    esconderProximo();
    mostrarEspera(ep);
    document.body.classList.add('tocando');
    tv.log('cr: tocar ' + (ep.serieTitulo || '') + ' ' + cr.curtoEp(ep) + (t !== null && t !== undefined ? ' a partir de ' + t + ' s' : ''));
    var s = sessao;
    cr.tocar(guid, t, function (erro, d) { if (sessao === s && (erro || !d || !d.ok)) falhaTocar(erro || 'o PC não abriu o episódio'); });
    clearTimeout(vigiaInicio);
    vigiaInicio = setTimeout(function () { if (sessao === s && !player.tocou()) falhaTocar('o vídeo não começou em 45 s'); }, 45000);
    vigiarNav();
  }
  var vigiaInicio = null;
  function falhaTocar(msg) {
    tv.log('cr: falhou ao tocar: ' + msg);
    tv.aviso('Não deu para tocar: ' + msg, 6000, 'erro');
    sairPlayer('falha');
  }
  function carregarLista(s) {
    var tid = s.ep.temporadaId;
    if (!tid) return;
    cr.get('/content/v2/cms/seasons/' + tid + '/episodes', function (e, d) {
      if (sessao === s && !e) s.lista = cr.itens(d);
    });
  }
  function proximoEp() {
    if (!sessao || !sessao.lista) return null;
    var k = indice(sessao.lista, sessao.ep);
    return k >= 0 ? sessao.lista[k + 1] || null : null;
  }
  function mostrarEspera(ep, msg) {
    var e = $('espera');
    e.querySelector('img').src = cr.img(ep.thumb || ep.wide, 1280, 720);
    e.querySelector('.s').textContent = msg || ep.serieTitulo || '';
    e.querySelector('.e').textContent = cr.rotuloEp(ep) || ep.titulo || '';
    classe(e, 'vis', true);
  }
  function vigiarNav() {
    if (vigiandoNav) return;
    vigiandoNav = true;
    (function laco() {
      if (!sessao || saindo) { vigiandoNav = false; return; }
      cr.xhr('GET', '/api/nav/estado?espera=20&desde=' + navEst.versao, null, function (erro, d) {
        if (!erro && d) { navEst = d; aoNav(d); }
        setTimeout(laco, erro ? 1000 : 0);
      }, 30000);
    })();
  }
  function idDaUrl(u) { var m = /\/watch\/([A-Z0-9]+)/.exec(u || ''); return m ? m[1] : ''; }
  function aoNav(e) {
    var s = sessao;
    if (!s) return;
    var id = idDaUrl(e.url);
    // until the tab is on the episode asked for, its states are the old one's (TV 2026-12-17: OK on the next-episode
    // card, then the ended episode's state closed the player at once); after 20 s anything goes (a redirect)
    if (s.esperando) {
      if ((id && (id === s.guid || mesmoEp(s.ep, { id: id }))) || Date.now() - s.esperando > 20000) s.esperando = 0;
      else return;
      if (player.ativo()) {
        // opened by us with the player on (the next-episode card): the new page's first moments, in the site's own
        // layout before its "fullscreen", reach the TV ~7 s later (live capture): the waiting screen covers them
        s.cobrirAte = Date.now() + 8000;
        setTimeout(function () { if (sessao === s) classe($('espera'), 'vis', false); }, 8000);
      }
    }
    if (e.modo === 'video') {
      s.semVideo = 0;
      if (id && id !== s.guid && !mesmoEp(s.ep, { id: id })) episodioMudou(id);
      if (!player.ativo()) player.entrar();
      else if (player.tocou() && Date.now() >= (s.cobrirAte || 0)) classe($('espera'), 'vis', false);
      if (e.video) s.fim = !!e.video.fim;
    } else if (player.ativo()) {
      // out of video: the next episode loading (the site's autoplay), or the end
      if (!s.semVideo) s.semVideo = Date.now();
      var auto = (ler('cr:ajustes') || {}).autoplay !== false;
      if (!/\/watch\//.test(e.url || '') || (s.fim && (!proximoEp() || !auto))) return sairPlayer('fim');
      mostrarEspera(proximoEp() || s.ep, s.fim ? 'Próximo episódio' : 'Carregando…');
      setTimeout(function () {
        if (sessao === s && s.semVideo && Date.now() - s.semVideo >= 15000) sairPlayer('sem vídeo');
      }, 15100);
    }
    player.aplicar(e);
    verProximo(e);
  }
  function episodioMudou(id) {
    var s = sessao, k = -1;
    for (var j = 0; s.lista && j < s.lista.length; j++) if (mesmoEp(s.lista[j], { id: id })) k = j;
    tv.log('cr: o site seguiu para ' + (k >= 0 ? cr.curtoEp(s.lista[k]) : id));
    s.guid = id; s.fim = false; s.dispensado = '';
    esconderProximo();
    if (k >= 0) { s.ep = s.lista[k]; player.mostrarOsd(4000); return; }
    objetos([id], function (r) {
      if (sessao !== s || !r[0]) return;
      s.ep = r[0];
      if (indice(s.lista, s.ep) < 0) { s.lista = null; carregarLista(s); }
      player.mostrarOsd(4000);
    });
  }
  // the next episode's card: in the credits, or the last 25 s
  function verProximo(e) {
    var v = e.video, prox = proximoEp(), sim = false;
    if (prox && v && v.dur && e.modo === 'video' && sessao.dispensado !== sessao.ep.id && (ler('cr:ajustes') || {}).autoplay !== false) {
      sim = v.dur - v.t < 25 || /cr[eé]dito|encerramento|ending/i.test(e.pular || '');
    }
    if (sim === proxVisivel) return;
    if (!sim) return esconderProximo();
    proxVisivel = true;
    var c = $('proximo');
    c.querySelector('img').src = cr.img(prox.thumb || prox.wide, 240, 135);
    c.querySelector('.e').textContent = cr.rotuloEp(prox);
    classe(c, 'vis', true);
    classe(document.body, 'proximo', true);          // its OK wins: the player's "OK: Pular créditos" pill hides
  }
  function esconderProximo() { proxVisivel = false; classe($('proximo'), 'vis', false); classe(document.body, 'proximo', false); }
  function sairPlayer(porque) {
    if (!sessao) return;
    var s = sessao, feito = false;
    sessao = null; progressoVersao++;
    clearTimeout(vigiaInicio);
    tv.log('cr: saindo do player (' + porque + ', ' + Math.round((Date.now() - s.t0) / 1000) + ' s)');
    esconderProximo();
    function seguir() {
      if (feito) return;
      feito = true;
      classe($('espera'), 'vis', false);
      document.body.classList.remove('tocando');
      var t = topo();
      if (t && t.mostrar) t.mostrar();
      if (player.ativo()) player.sair(function () { cr.parar(); });
      else cr.parar();
    }
    cr.fluir(seguir);
    setTimeout(seguir, 1500);                        // the PC slow to answer: our screens come back anyway
  }
  function teclaPlayer(nome) {
    if (proxVisivel && nome === 'ok') { var p = proximoEp(); tocar(p, null, sessao.lista); return true; }
    if (proxVisivel && (nome === 'voltar' || nome === 'stop')) { sessao.dispensado = sessao.ep.id; esconderProximo(); return true; }
    if (player.ativo()) { player.tecla(nome); return true; }
    if (nome === 'voltar' || nome === 'stop') sairPlayer('voltar na espera');
    return true;
  }

  // ---------------- keys and leaving ----------------
  function sair() {
    saindo = true;
    tv.log('cr: saindo para o launcher');
    cr.xhr('POST', '/api/nav/sair', {}, null, 5000);
    setTimeout(function () { location.href = '/inicio/'; }, 150);
  }
  window.addEventListener('pagehide', function () {      // any other way out: the PC closes its Firefox at once too
    if (!saindo && navigator.sendBeacon) navigator.sendBeacon('/api/nav/sair', '{}');
  });
  function tecla(nome) {
    ultimaTecla = Date.now();
    if (sessao) return teclaPlayer(nome);
    if (capa.ativa()) return capa.tecla(nome);
    if (escolha) return escolha.tecla(nome);
    if (trilho.aberto()) return trilho.tecla(nome);
    if (nome === 'vermelho') { siteCompleto(); return true; }
    var t = topo();
    if (t && t.tecla && t.tecla(nome)) return true;
    if (nome === 'voltar') { if (pilha.length > 1) desempilhar(); else trilho.abrir(); }
    return true;
  }
  ['cima', 'baixo', 'esquerda', 'direita', 'ok', 'voltar', 'play', 'pause', 'playpause', 'stop', 'retroceder', 'avancar',
   'vermelho', 'verde', 'amarelo', 'azul', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (n) {
    tv.ao(n, function () { return tecla(n); });
  });

  window.CR_APP = { pilha: pilha, trilho: trilho, capa: capa, secoes: secoes, FABRICAS: FABRICAS,   // tvctl.py, tests, secoes.js
    ui: { el: el, esc: esc, classe: classe, icone: icone, ler: ler, guardar: guardar, Fileiras: Fileiras, prateleira: prateleira,
          encher: encher, esqueleto: esqueleto, grade: grade, abas: abas, escolher: escolher, imagens: imagens, fundo: fundo,
          fundoEscuro: fundoEscuro, empilhar: empilhar, reiniciar: reiniciar, siteCompleto: siteCompleto, carregarPerfil: carregarPerfil, desempilhar: desempilhar, topo: topo, trilho: trilho,
          abrirItem: abrirItem, abrirSerie: abrirSerie, tocar: tocar, tipoCartao: tipoCartao, cartao: cartao,
          ultimaTecla: function () { return ultimaTecla; } } };
  vigiarMotor();
  irSecao('inicio');
})();

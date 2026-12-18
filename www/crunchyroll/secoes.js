/* secoes.js — the rail's sections of the native Crunchyroll app (M4.8): Busca, Minha Lista, Navegar, Simulcast.
 * ES5 (Chrome 56). Built on app.js's core (window.CR_APP.ui): rows of cards with our own focus, tabs, grids. */
(function () {
  'use strict';
  var A = window.CR_APP, U = A.ui, el = U.el, esc = U.esc, classe = U.classe;

  // a section: tabs on top, their content below; ← on a first item opens the rail, Back goes to the tabs, then the rail
  function secaoComAbas(nome, nomesAbas, carregar) {
    var t = { el: el('div', 'tela secao ' + nome), secao: nome }, rolo = el('div', 'rolo');
    t.el.appendChild(rolo);
    var aviso = el('div', 'vazio oculto');
    var linhaAbas = U.abas(nomesAbas, function (i) { mostrar(i); });
    var f = t.f = U.Fileiras(rolo, { topo: 40 });
    rolo.appendChild(linhaAbas.el); rolo.appendChild(aviso);
    f.add(linhaAbas);
    var pedido = 0;
    function limpar() {
      f.linhas.slice(1).forEach(function (x) { if (x.el.parentNode) x.el.parentNode.removeChild(x.el); });
      f.linhas.length = 1;
    }
    function mostrar(i) {
      var meu = ++pedido;
      limpar();
      aviso.innerHTML = '<span class="giro"></span>'; classe(aviso, 'oculto', false);
      carregar(i, function (linhas, msg) {
        if (meu !== pedido) return;
        limpar();
        classe(aviso, 'oculto', !!(linhas && linhas.length));
        aviso.textContent = msg || 'Nada aqui ainda.';
        (linhas || []).forEach(function (l) { rolo.appendChild(l.el); f.add(l); });
        U.imagens(f.linhas[1]); U.imagens(f.linhas[2]);
        if (U.topo() === t && !U.trilho.aberto() && f.l !== 0) { f.l = Math.min(f.l, f.linhas.length - 1); f.focar(); }
      }, t);
    }
    t.mais = function (linhas, token) {              // a grid's next page (not if the tab changed meanwhile)
      if (token !== pedido) return;
      linhas.forEach(function (l) { rolo.appendChild(l.el); f.add(l); });
    };
    t.pedidoAtual = function () { return pedido; };
    t.recarregar = function () { mostrar(linhaAbas.atual < 0 ? 0 : linhaAbas.atual); };
    t.mostrar = function () {
      U.fundo(''); U.fundoEscuro(false);
      if (linhaAbas.atual < 0) { linhaAbas.marcar(0); mostrar(0); }
      if (!U.trilho.aberto()) f.focar(true);
    };
    t.tecla = function (nome) {
      if (t.teclaExtra && t.teclaExtra(nome)) return true;
      var r = f.tecla(nome);
      if (r === 'fora') { U.trilho.abrir(); return true; }
      if (r) return true;
      if (nome === 'voltar') {
        if (f.l !== 0) { f.l = 0; f.focar(); } else U.trilho.abrir();
        return true;
      }
      return false;
    };
    t.abas = linhaAbas;
    return t;
  }
  // a paged grid from a browse-like path (…&n=&start=)
  function gradePaginada(caminho, tipo, colunas, t, cb, filtro) {
    var N = 60, carregados = 0, total = 0, buscando = false, token = t.pedidoAtual ? t.pedidoAtual() : 0;
    function pagina(primeira) {
      buscando = true;
      cr.get(caminho + (caminho.indexOf('?') < 0 ? '?' : '&') + 'n=' + N + '&start=' + carregados, function (e, d) {
        buscando = false;
        if (e) return primeira ? cb([], 'Não deu para carregar: ' + e) : null;
        var itens = cr.itens(d);
        if (filtro) itens = itens.filter(filtro);
        total = (d && d.total) || 0; carregados += (d && d.data ? d.data.length : 0);
        var linhas = U.grade(itens, tipo, colunas, U.abrirItem);
        var ultima = linhas[linhas.length - 1];
        if (ultima && carregados < Math.min(total, 600)) ultima.aoPerto = function () { ultima.aoPerto = null; if (!buscando) pagina(false); };
        if (ultima) ultima.aoFocar = function () { if (ultima.aoPerto) ultima.aoPerto(); };
        if (primeira) cb(linhas); else t.mais(linhas, token);
      });
    }
    pagina(true);
  }

  // ---------------- Minha Lista ----------------
  A.FABRICAS.lista = function () {
    var t = secaoComAbas('lista', ['Lista', 'Crunchylists', 'Histórico'], function (i, cb) {
      if (i === 0) {
        cr.get('/content/v2/discover/{conta}/watchlist?order=desc&n=100', function (e, d) {
          if (e) return cb([], 'Não deu para carregar a lista: ' + e);
          // each entry comes as the series' next episode: the grid shows the series' posters
          var ids = [], visto = {};
          cr.itens(d).forEach(function (it) {
            var id = it.tipo === 'episodio' ? it.serieId : it.id;
            if (id && !visto[id]) { visto[id] = 1; ids.push(id); }
          });
          if (!ids.length) return cb([], 'Sua lista está vazia. Na página de uma série, escolha "Minha lista".');
          cr.get('/content/v2/cms/objects/' + ids.join(','), function (e2, d2) {
            var porId = {};
            (e2 ? [] : cr.itens(d2)).forEach(function (x) { porId[x.id] = x; });
            var linhas = U.grade(ids.map(function (id) { return porId[id]; }).filter(Boolean), 'serie', 5, U.abrirItem);
            if (linhas[0]) linhas[0].el.insertBefore(el('div', 'dica', '<span class="tecla-cor amarelo"></span> remove da lista'), linhas[0].el.firstChild);
            cb(linhas, 'Não deu para carregar a lista.');
          });
        }, true);
      } else if (i === 1) {
        cr.get('/content/v2/{conta}/custom-lists', function (e, d) {
          if (e) return cb([], 'Não deu para carregar as Crunchylists: ' + e);
          var listas = (d && d.data) || [], linhas = [], faltam = listas.length;
          if (!faltam) return cb([], 'Nenhuma Crunchylist.');
          listas.slice(0, 12).forEach(function (l, k) {
            var linha = U.prateleira(l.title + ' · ' + l.total, 'serie'); linha.aoOk = U.abrirItem;
            U.esqueleto(linha, 6); linhas[k] = linha;
            cr.get('/content/v2/{conta}/custom-lists/' + l.list_id, function (e2, d2) {
              var itens = e2 ? [] : cr.itens(d2);
              U.encher(linha, itens); linha.oculta = !itens.length;
              if (--faltam === 0 || k < 3) U.imagens(linha);
            }, true);
          });
          cb(linhas);
        }, true);
      } else {
        cr.get('/content/v2/discover/{conta}/history?n=100', function (e, d) {
          if (e) return cb([], 'Não deu para carregar o histórico: ' + e);
          cb(U.grade(cr.itens(d), 'ep', 3, U.abrirItem), 'Nada assistido ainda.');
        }, true);
      }
    });
    // yellow on a series of the list: out of the watchlist
    t.teclaExtra = function (nome) {
      if (nome !== 'amarelo' || t.abas.atual !== 0 || t.f.l === 0) return false;
      var c = t.f.atual, it = c && c._item;
      if (!it) return true;
      cr.escrever('DELETE', '/content/v2/{conta}/watchlist/' + it.id, null, function (erro) {
        if (erro) return tv.aviso('Não deu para remover: ' + erro);
        tv.aviso(it.titulo + ' saiu da Minha Lista');
        t.recarregar();
      });
      return true;
    };
    var antes = t.mostrar;
    t.mostrar = function () { if (t.abas.atual >= 0 && t.vistoEm && Date.now() - t.vistoEm > 30000) t.recarregar(); t.vistoEm = Date.now(); antes(); };
    return t;
  };

  // ---------------- Navegar ----------------
  A.FABRICAS.navegar = function () {
    var t = secaoComAbas('navegar', ['Populares', 'Novidades', 'A–Z', 'Gêneros'], function (i, cb, tela) {
      if (i < 3) return gradePaginada('/content/v2/discover/browse?sort_by=' + ['popularity', 'newly_added', 'alphabetical'][i],
                                      'serie', 5, tela, cb);
      cr.get('/content/v2/discover/categories', function (e, d) {
        if (e) return cb([], 'Não deu para carregar os gêneros: ' + e);
        var cats = ((d && d.data) || []).map(function (c) {
          var im = (c.images && c.images.background) || [], src = '';
          im.forEach(function (x) { if (!src && x.width >= 318) src = x.source; });
          return { tipo: 'genero', id: c.id, titulo: (c.localization && c.localization.title) || c.id, thumb: src || (im[0] && im[0].source) };
        });
        var linhas = U.grade(cats, 'ep', 3, abrirGenero);
        linhas.forEach(function (l) { l.itens.forEach(function (c) { classe(c, 'c-genero', true); }); });
        cb(linhas);
      });
    });
    return t;
  };
  function abrirGenero(g) {
    var t = { el: el('div', 'tela secao genero') }, rolo = el('div', 'rolo');
    t.el.appendChild(rolo);
    var h = el('h1', 'titulo-tela', esc(g.titulo)); rolo.appendChild(h);
    var f = t.f = U.Fileiras(rolo, { topo: 40 });
    t.mais = function (linhas) { linhas.forEach(function (l) { rolo.appendChild(l.el); f.add(l); }); };
    gradePaginada('/content/v2/discover/browse?sort_by=popularity&categories=' + encodeURIComponent(g.id), 'serie', 5, t, function (linhas) {
      t.mais(linhas); if (U.topo() === t) f.focar();
    });
    t.mostrar = function () { U.fundo(''); U.fundoEscuro(false); f.focar(true); };
    t.tecla = function (nome) {
      var r = f.tecla(nome);
      if (r === 'fora') return true;
      if (r) return true;
      if (nome === 'voltar') { U.desempilhar(); return true; }
      return false;
    };
    U.empilhar(t);
  }

  // ---------------- Simulcast ----------------
  function estacaoAtual() {
    var d = new Date(), m = d.getMonth();
    return ['winter', 'winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'fall', 'fall', 'fall'][m] + '-' + d.getFullYear();
  }
  var DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  function dois(n) { return (n < 10 ? '0' : '') + n; }
  A.FABRICAS.simulcast = function () {
    var tags = null, tag = null, t;
    t = secaoComAbas('simulcast', ['Temporada', 'Calendário'], function (i, cb, tela) {
      if (i === 0) {
        if (!tags) {
          return cr.get('/content/v2/discover/seasonal_tags', function (e, d) {
            tags = ((d && d.data) || []).map(function (x) { return { id: x.id, titulo: (x.localization && x.localization.title) || x.id }; });
            var agora = estacaoAtual();
            tag = tags.filter(function (x) { return x.id === agora; })[0] || tags[0];
            if (!tag) return cb([], 'Sem temporadas de simulcast.');
            nomeAba();
            t.abas.aoOkAtual = trocarTemporada;
            gradePaginada('/content/v2/discover/browse?sort_by=popularity&seasonal_tag=' + tag.id, 'serie', 5, tela, cb);
          });
        }
        return gradePaginada('/content/v2/discover/browse?sort_by=popularity&seasonal_tag=' + tag.id, 'serie', 5, tela, cb);
      }
      calendario(cb);
    });
    function nomeAba() { t.abas.itens[0].innerHTML = esc(tag.titulo) + ' ' + U.icone('baixo'); }
    function trocarTemporada() {
      if (!tags || !tags.length) return;
      U.escolher('Temporadas de simulcast', tags.map(function (x) { return { texto: x.titulo, atual: x === tag }; }), tags.indexOf(tag), function (k) {
        tag = tags[k]; nomeAba(); t.recarregar();
      });
    }
    return t;
  };
  // this week's releases (Monday to Sunday), one row a day; the versions of one episode become one card
  function calendario(cb) {
    var hoje = new Date(), seg = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - ((hoje.getDay() + 6) % 7));
    var de = seg.getTime(), ate = de + 7 * 86400000;
    var base = '/content/v2/discover/browse?type=episode&sort_by=newly_added&n=100&from_date=' + de + '&to_date=' + ate, todos = [];
    (function pagina(start) {                       // 100 a call (more is refused), up to 400 releases
      cr.get(base + '&start=' + start, function (e, d) {
        if (e && !todos.length) return cb([], 'Não deu para carregar o calendário: ' + e);
        var l = (!e && d && d.data) || [];
        todos = todos.concat(l);
        if (l.length && todos.length < Math.min((d && d.total) || 0, 400)) return pagina(todos.length);
        montar(todos);
      });
    })(0);
    function montar(lista) {
      var vistos = {}, dias = [[], [], [], [], [], [], []];
      lista.forEach(function (o) {
        var it = cr.item(o), em = o.episode_metadata || {};
        if (!it || it.tipo !== 'episodio') return;
        var quando = new Date(em.premium_available_date || em.availability_starts || em.episode_air_date || 0);
        if (isNaN(quando.getTime()) || quando.getTime() < de || quando.getTime() >= ate) return;
        var chave = it.serieId + '|' + it.temporada + '|' + it.numero;
        if (vistos[chave]) { if (vistos[chave].legDub.indexOf('Dub') < 0 && em.is_dubbed) vistos[chave].legDub += ' | Dub'; return; }
        it.hora = dois(quando.getHours()) + ':' + dois(quando.getMinutes()); it.quando = quando.getTime();
        vistos[chave] = it;
        dias[(quando.getDay() + 6) % 7].push(it);
      });
      var linhas = [], hojeK = (hoje.getDay() + 6) % 7;
      dias.forEach(function (lista, k) {
        if (!lista.length) return;
        lista.sort(function (a, b) { return a.quando - b.quando; });
        var dia = new Date(de + k * 86400000);
        var linha = U.prateleira(DIAS[dia.getDay()] + ', ' + dois(dia.getDate()) + '/' + dois(dia.getMonth() + 1) + (k === hojeK ? ' · hoje' : '') +
                                 ' · ' + lista.length, 'ep');
        linha.aoOk = U.abrirItem;
        U.encher(linha, lista);
        linhas.push(linha);
      });
      cb(linhas, 'Nenhum lançamento nesta semana.');
    }
  }

  // ---------------- Busca ----------------
  // keyboard on the left, results on the right (live, 400 ms after the last key); recent searches kept on the TV
  var TECLAS = ['abcdef', 'ghijkl', 'mnopqr', 'stuvwx', 'yz1234', '567890'];
  A.FABRICAS.busca = function () {
    var t = { el: el('div', 'tela secao busca'), secao: 'busca' }, texto = '', timer = null, zona = 'teclado', pedido = 0;
    var esq = el('div', 'busca-teclado'), dir = el('div', 'busca-res'), rolo = el('div', 'rolo');
    esq.innerHTML = '<div class="campo"><span class="txt"></span><span class="cursor"></span></div>';
    dir.appendChild(rolo); t.el.appendChild(esq); t.el.appendChild(dir);
    var ft = U.Fileiras(null), fr = U.Fileiras(rolo, { topo: 40 });
    t.f = ft;
    TECLAS.concat(['_ ⌫ x']).forEach(function (l, k) {
      var e = el('div', 'tecl'), itens = [];
      (k === TECLAS.length ? [['espaço', ' '], ['apagar', '⌫'], ['limpar', 'x']] : l.split('').map(function (c) { return [c, c]; })).forEach(function (p) {
        var b = el('span', 'tk' + (p[0].length > 1 ? ' larga' : ''), esc(p[0])); b._c = p[1]; b._item = null; e.appendChild(b); itens.push(b);
      });
      esq.appendChild(e);
      ft.add({ el: e, tipo: 'botoes', coluna: true, itens: itens, aoOk: function (x, i, b) { digitar(b._c); },
               aoBorda: function (d) { if (d > 0 && fr.linhas.length) { irZona('res'); return true; } return false; } });
    });
    function digitar(c) {
      if (c === '⌫') texto = texto.slice(0, -1);
      else if (c === 'x') texto = '';
      else if (texto.length < 40) texto += c;
      esq.querySelector('.txt').textContent = texto;
      clearTimeout(timer);
      timer = setTimeout(buscar, 400);
    }
    function irZona(z) {
      zona = z;
      var de = z === 'res' ? ft : fr, para = z === 'res' ? fr : ft;
      if (de.atual) classe(de.atual, 'foco', false);
      t.f = para;
      para.focar(z !== 'res');
    }
    function limparRes() { fr.linhas.forEach(function (x) { if (x.el.parentNode) x.el.parentNode.removeChild(x.el); }); fr.linhas.length = 0; fr.l = 0; fr.atual = null; }
    function recentes() {
      var meu = ++pedido;
      limparRes();
      var r = U.ler('cr:buscas') || [];
      if (r.length) {
        var e = el('div', 'fileira'), caixa = el('div', 'chips');
        e.innerHTML = '<h2>Buscas recentes</h2>'; e.appendChild(caixa);
        var itens = r.map(function (q) { var b = el('span', 'bt chip', esc(q)); b._q = q; caixa.appendChild(b); return b; });
        var l = { el: e, tipo: 'botoes', itens: itens, aoOk: function (x, i, b) { texto = b._q; esq.querySelector('.txt').textContent = texto; buscar(); } };
        rolo.appendChild(e); fr.add(l);
      }
      cr.get('/content/v2/discover/browse?sort_by=popularity&n=20', function (e2, d) {
        if (meu !== pedido || e2) return;
        var l = U.prateleira('Populares', 'serie', 700); l.aoOk = abrir;
        U.encher(l, cr.itens(d)); rolo.appendChild(l.el); fr.add(l); U.imagens(l);
      });
    }
    function abrir(it) {
      if (texto.length >= 2) {
        var r = (U.ler('cr:buscas') || []).filter(function (q) { return q !== texto; });
        r.unshift(texto); U.guardar('cr:buscas', r.slice(0, 8));
      }
      U.abrirItem(it);
    }
    function buscar() {
      if (texto.trim().length < 2) return recentes();
      var meu = ++pedido, q = texto.trim();
      cr.get('/content/v2/discover/search?q=' + encodeURIComponent(q) + '&n=24&type=series,movie_listing,episode', function (e, d) {
        if (meu !== pedido) return;
        limparRes();
        if (e) { rolo.appendChild(el('div', 'vazio', 'Não deu para buscar: ' + esc(e))); return; }
        var series = [], eps = [];
        ((d && d.data) || []).forEach(function (g) {
          var l = cr.itens({ data: g.items || [] });
          if (g.type === 'episode') eps = eps.concat(l); else series = series.concat(l);
        });
        if (!series.length && !eps.length) { rolo.appendChild(el('div', 'vazio', 'Nada encontrado para "' + esc(q) + '".')); return; }
        if (series.length) { var a = U.prateleira('Séries e filmes', 'serie', 700); a.aoOk = abrir; U.encher(a, series); rolo.appendChild(a.el); fr.add(a); }
        if (eps.length) { var b = U.prateleira('Episódios', 'ep', 700); b.aoOk = abrir; U.encher(b, eps); rolo.appendChild(b.el); fr.add(b); }
        fr.linhas.forEach(U.imagens);
        if (zona === 'res') fr.focar();
      });
    }
    t.mostrar = function () {
      U.fundo(''); U.fundoEscuro(false);
      if (!fr.linhas.length) recentes();
      if (!U.trilho.aberto()) t.f.focar(true);
    };
    t.tecla = function (nome) {
      if (/^\d$/.test(nome)) { digitar(nome); return true; }
      var r = t.f.tecla(nome);
      if (r === 'fora') { if (zona === 'res') irZona('teclado'); else U.trilho.abrir(); return true; }
      if (r) return true;
      if (nome === 'voltar') {
        if (zona === 'res') irZona('teclado');
        else if (texto) digitar('⌫');
        else U.trilho.abrir();
        return true;
      }
      return false;
    };
    return t;
  };

  // ---------------- Perfis: "Quem está assistindo?" ----------------
  // switching = a new token for that profile in the PC's tab: the API and the site follow (its history, its list)
  function abrirPerfis(inicio) {
    var lista = U.ler('cr:perfis') || [];
    if (!lista.length) return tv.aviso('Perfis ainda não carregados');
    var t = { el: el('div', 'tela perfis') }, caixa = el('div', 'perfis-lista');
    t.el.innerHTML = '<h1>Quem está assistindo?</h1>';
    t.el.appendChild(caixa);
    var itens = lista.map(function (p) {
      var e = el('div', 'pf' + (p.sel ? ' sel' : ''), '<div class="av"><img alt="" src="' + esc(p.avatar) + '"></div><div class="nome linha1">' + esc(p.nome) + '</div>');
      e._item = p; caixa.appendChild(e);
      return e;
    });
    var f = t.f = U.Fileiras(null);
    var linha = f.add({ el: caixa, tipo: 'botoes', itens: itens, i: Math.max(0, lista.map(function (p) { return p.sel; }).indexOf(true)) });
    linha.aoOk = function (p) {
      if (p.sel) return U.desempilhar();
      if (!p.pode) return tv.aviso('Este perfil não pode ser usado aqui');
      A.capa.mostrar('Trocando para ' + p.nome + '…');
      cr.perfil(p.id, function (erro, d) {
        if (erro || !d || !d.ok) { A.capa.esconder(); tv.aviso('Não deu para trocar de perfil' + (erro ? ': ' + erro : ''), 5000, 'erro'); return; }
        tv.log('cr: perfil trocado');
        U.guardar('cr:perfis', lista.map(function (x) { x.sel = x.id === p.id; return x; }));
        var atual = U.ler('cr:perfil') || {};
        atual.id = p.id; atual.nome = p.nome; atual.avatar = p.avatar;
        U.guardar('cr:perfil', atual);
        U.reiniciar('Carregando o perfil ' + p.nome + '…');
      });
    };
    t.mostrar = function () { U.fundo(''); U.fundoEscuro(false); f.focar(true); };
    t.tecla = function (nome) {
      var r = f.tecla(nome);
      if (r === 'fora') return true;
      if (r) return true;
      if (nome === 'voltar') { U.desempilhar(); return true; }
      return false;
    };
    U.empilhar(t);
  }
  A.abrirPerfis = abrirPerfis;

  // ---------------- Ajustes ----------------
  var AUDIOS = ['ja-JP', 'pt-BR', 'en-US', 'es-419', 'es-ES', 'fr-FR', 'de-DE', 'it-IT', 'ru-RU', 'ar-SA', 'hi-IN', 'ta-IN', 'te-IN'];
  var LEGENDAS = ['pt-BR', 'en-US', 'es-419', 'es-ES', 'fr-FR', 'de-DE', 'it-IT', 'ru-RU', 'ar-SA', 'pt-PT', 'id-ID', 'ms-MY', 'th-TH', 'vi-VN'];
  function ajustes() { return U.ler('cr:ajustes') || {}; }
  A.FABRICAS.ajustes = function () {
    var t = { el: el('div', 'tela secao ajustes'), secao: 'ajustes' }, rolo = el('div', 'rolo'), f;
    t.el.appendChild(rolo);
    rolo.appendChild(el('h1', 'titulo-tela', 'Ajustes'));
    var perfil = {};
    function linhaAj(rotulo, valor, acao, dica) {
      var e = el('div', 'aj'), b = el('div', 'aj-bt', '<span class="r">' + esc(rotulo) + '</span><span class="v">' + esc(valor) + '</span>');
      e.appendChild(b);
      if (dica) e.appendChild(el('div', 'aj-dica', esc(dica)));
      b._item = null;
      return { el: e, tipo: 'botoes', itens: [b], aoOk: acao };
    }
    function montar() {
      var i = f ? f.l : 0;
      while (rolo.children.length > 1) rolo.removeChild(rolo.lastChild);
      f = t.f = U.Fileiras(rolo, { topo: 130 });       // the title stays while the list fits
      var aj = ajustes(), perfis = U.ler('cr:perfis') || [];
      var linhas = [
        linhaAj('Idioma do áudio', cr.idioma(perfil.audio) || '…', function () { idioma('audio', 'preferred_content_audio_language', AUDIOS, 'Idioma do áudio'); },
                'Da sua conta da Crunchyroll: vale também nos outros aparelhos.'),
        linhaAj('Idioma das legendas', cr.idioma(perfil.legenda) || '…', function () { idioma('legenda', 'preferred_content_subtitle_language', LEGENDAS, 'Idioma das legendas'); }),
        linhaAj('Próximo episódio automático', aj.autoplay === false ? 'Desligado' : 'Ligado', function () { mudar('autoplay'); },
                'Desligado: no fim de um episódio, volta para a página da série.')
      ];
      if (perfis.length > 1) linhas.push(linhaAj('Perguntar quem está assistindo ao abrir', aj.perguntar === false ? 'Não' : 'Sim', function () { mudar('perguntar'); }));
      linhas.push(linhaAj('Abrir o site completo (pelo PC)', '', function () { U.siteCompleto(); },
                          'O site da Crunchyroll inteiro, como antes. Também pela tecla vermelha.'));
      linhas.push(linhaAj('Perfil', perfil.nome || '', function () { abrirPerfis(); }));
      linhas.forEach(function (l) { rolo.appendChild(l.el); f.add(l); });
      f.l = Math.min(i, f.linhas.length - 1);
      if (U.topo() === t && !U.trilho.aberto()) f.focar();
    }
    function mudar(k) {
      var aj = ajustes();
      aj[k] = aj[k] === false;
      U.guardar('cr:ajustes', aj);
      montar();
    }
    function idioma(campo, chave, opcoes, titulo) {
      U.escolher(titulo, opcoes.map(function (c) { return { texto: cr.idioma(c), atual: c === perfil[campo] }; }), opcoes.indexOf(perfil[campo]), function (k) {
        var antes = perfil[campo], corpo = {};
        corpo[chave] = opcoes[k];
        perfil[campo] = opcoes[k]; montar();
        cr.escrever('PATCH', '/accounts/v1/me/profile', corpo, function (erro) {
          if (erro) { perfil[campo] = antes; montar(); return tv.aviso('Não deu para mudar: ' + erro, 5000, 'erro'); }
          var p = U.ler('cr:perfil') || {}; p[campo] = opcoes[k]; U.guardar('cr:perfil', p);
          tv.aviso(titulo + ': ' + cr.idioma(opcoes[k]));
        });
      });
    }
    t.mostrar = function () {
      U.fundo(''); U.fundoEscuro(false);
      perfil = U.ler('cr:perfil') || {};
      montar();
      cr.get('/accounts/v1/me/profile', function (e, d) {       // the account's own values, fresh
        if (e || !d) return;
        perfil.audio = d.preferred_content_audio_language || perfil.audio;
        perfil.legenda = d.preferred_content_subtitle_language || perfil.legenda;
        if (U.topo() === t) montar();
      }, true);
    };
    t.tecla = function (nome) {
      var r = f.tecla(nome);
      if (r === 'fora') { U.trilho.abrir(); return true; }
      if (r) return true;
      if (nome === 'voltar') { U.trilho.abrir(); return true; }
      return false;
    };
    return t;
  };

  // at the start: who is watching, when the account has more than one profile (Ajustes can turn it off)
  if ((U.ler('cr:perfis') || []).length > 1 && ajustes().perguntar !== false) abrirPerfis(true);
})();

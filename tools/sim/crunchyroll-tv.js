// crunchyroll-tv.js — the native Crunchyroll app (www/crunchyroll/) in jsdom against a fake /api/cr answering from the
// recorded fixtures (tools/sim/fixtures/crunchyroll/): the cover while the PC opens, the home (hero of featured series
// with their art from the CDN, shelves in the feed's order with the right card shape), focus by rows and the left rail,
// the home cached for the next start, and the login-missing screen.
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const WWW = path.resolve(__dirname, '../../www');
const html = fs.readFileSync(WWW + '/crunchyroll/index.html', 'utf8').replace(/<script[^>]*><\/script>/g, '');
let falhas = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  ERRO ') + m); if (!c) falhas++; };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const { responder, texto, eps } = require('./cr-fixtures.js');

function abrir(opcoes) {
  const dom = new JSDOM(html, { url: 'http://192.168.15.69/crunchyroll/', pretendToBeVisual: true, runScripts: 'outside-only' });
  const w = dom.window, d = w.document, pedidos = [], postados = [], navFila = [], navPendentes = [], srcNoParar = [];
  const nav = (e) => { const x = navPendentes.shift(); if (x) { x.status = 200; x.responseText = JSON.stringify(e); x.onload(); } else navFila.push(e); };
  if (opcoes.cache) w.localStorage.setItem('cr:home', opcoes.cache);
  if (opcoes.perfis) w.localStorage.setItem('cr:perfis', opcoes.perfis);
  w.XMLHttpRequest = function () {
    const x = this; let u, m;
    x.open = (mm, uu) => { m = mm; u = uu; };
    x.setRequestHeader = () => {};
    x.send = (corpo) => {
      if (m === 'POST') {
        if (u === '/api/cr/parar') srcNoParar.push(d.getElementById('video').getAttribute('src'));
        if (u === '/api/nav/player') return setTimeout(() => { x.status = 200; x.responseText = '{"menus":[],"proximo":true}'; x.onload(); }, 2);
        if (u !== '/relatorio') postados.push([u, corpo ? JSON.parse(corpo) : null]);
        return setTimeout(() => { x.status = 200; x.responseText = '{"ok":true}'; x.onload && x.onload(); }, 1);
      }
      pedidos.push(u);
      if (u.indexOf('/api/cr/estado') === 0) {
        if (opcoes.estado && !x._uma) return setTimeout(() => { x.status = 200; x.responseText = JSON.stringify(opcoes.estado); x.onload(); }, 5);
        return;                                      // long poll: nothing changes
      }
      if (u.indexOf('/api/cr/api?p=') === 0) {
        const p = decodeURIComponent(u.slice(14));
        const r = opcoes.semLogin ? { status: 503, corpo: { erro: 'sem-login' } } : responder(p);
        // the PC writes the account id as {conta} in every answer (tools/crunchyroll.py)
        return setTimeout(() => { x.status = r.status; x.responseText = texto(r); x.onload(); }, opcoes.lento || 3);
      }
      if (u.indexOf('/api/nav/estado') === 0) {
        if (navFila.length) { const e = navFila.shift(); return setTimeout(() => { x.status = 200; x.responseText = JSON.stringify(e); x.onload(); }, 1); }
        return navPendentes.push(x);
      }
      if (u.indexOf('/api/nav/video') === 0) return setTimeout(() => { x.status = 200; x.responseText = '{"hls":"/api/nav/hls/abc123/index.m3u8?estilo=vivo"}'; x.onload(); }, 2);
      if (u.indexOf('/openrange/controle') === 0) return;
      setTimeout(() => { x.status = 404; x.responseText = '{}'; x.onload(); }, 1);
    };
  };
  w.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  w.HTMLMediaElement.prototype.load = function () {};
  w.navigator.sendBeacon = () => true;
  const scripts = ['/lib/tv.js', '/navegador/pcplayer.js', '/crunchyroll/cr.js', '/crunchyroll/app.js', '/crunchyroll/secoes.js'];
  for (const f of scripts) w.eval(fs.readFileSync(WWW + f, 'utf8'));
  const tecla = (k) => { const ev = new w.Event('keydown', { bubbles: true }); Object.defineProperty(ev, 'keyCode', { value: k }); d.dispatchEvent(ev); };
  return { w, d, pedidos, postados, tecla, nav, srcNoParar };
}

(async () => {
  // ---- first start: nothing cached, the PC answers a moment later
  let a = abrir({ lento: 40 });
  let { w, d, tecla } = a;
  ok(!d.getElementById('capa').classList.contains('oculto') && /Abrindo/.test(d.getElementById('capa-msg').textContent),
     'sem cache: a capa "Abrindo pelo PC…" até a API responder');
  await espera(700);
  const A = w.CR_APP, inicio = A.secoes.inicio, f = inicio.f;
  ok(d.getElementById('capa').classList.contains('oculto'), 'home carregada: a capa sai');
  const prat = d.querySelectorAll('.inicio .fileira');
  const titulos = Array.from(prat).map((x) => x.querySelector('h2').textContent);
  ok(prat.length >= 5 && titulos[0] === 'Recomendações para Você' && titulos.indexOf('Continue Assistindo') === 1 && titulos.indexOf('Crunchyroll Notícias') < 0,
     'prateleiras na ordem do feed, sem notícias nem música (' + titulos.join(' | ') + ')');
  const cont = Array.from(prat).find((x) => x.querySelector('h2').textContent === 'Continue Assistindo');
  ok(cont.querySelectorAll('.cartao.c-ep').length >= 3 && cont.querySelector('.c-ep .t1').textContent.indexOf('T1 E') === 0,
     'Continue Assistindo: cartões de episódio "T1 E5 - Título" (' + cont.querySelector('.c-ep .t1').textContent + ')');
  ok(prat[0].querySelectorAll('.c-serie').length >= 3, 'Recomendações: pôsteres de série');
  const logo = d.querySelector('.hero .logo');
  ok(/^https:\/\/imgsrv\.crunchyroll\.com\/cdn-cgi\/image\/fit=contain,format=png,width=460,height=150\/display\/keyart\//.test(logo.src) &&
     /fit=cover,format=jpeg,quality=70,width=1280,height=720\//.test(d.getElementById('fundo-a').src + d.getElementById('fundo-b').src),
     'hero: logo e arte de fundo direto do CDN, no tamanho exato');
  ok(d.querySelectorAll('.hero .pontos i').length >= 2 && d.querySelector('.hero .bt.foco'), 'hero com vários destaques e o foco no botão Assistir');
  const imgsCarregadas = () => d.querySelectorAll('.inicio .cartao img[src]').length;
  const antes = imgsCarregadas();
  ok(antes > 0 && d.querySelectorAll('.inicio .cartao img[data-src]').length > antes, 'imagens só das fileiras perto do foco (' + antes + ' carregadas)');
  // focus by rows
  tecla(40);
  ok(f.l === 1 && f.atual === prat[0].querySelectorAll('.cartao')[0], '↓: primeiro cartão da primeira prateleira');
  ok(d.getElementById('fundo').classList.contains('escuro') && d.querySelector('.hero').classList.contains('acima'), 'fora do hero: fundo escurece, hero sai de vista');
  const n0 = prat[0].querySelectorAll('.cartao').length;
  for (let k = 0; k < n0 + 2; k++) tecla(39);
  const tr = prat[0].querySelector('.trilha').style.transform;
  ok(f.linha().i === n0 - 1 && tr === 'translateX(-' + (n0 - 5) * 210 + 'px)', '→ até o fim: a prateleira desliza com o foco e para no último (' + tr + ')');
  tecla(40);
  ok(f.l === 2 && f.linha().i === 0 && imgsCarregadas() > antes, '↓: a próxima prateleira (do começo), com as imagens das seguintes');
  tecla(37);
  ok(A.trilho.aberto() && d.getElementById('trilho').classList.contains('aberto') && d.querySelector('#trilho .ti.foco').textContent === 'Início',
     '← no primeiro cartão: o menu lateral abre no Início');
  tecla(38); tecla(38); tecla(13);
  const nomes = Array.from(d.querySelectorAll('.perfis .pf .nome')).map((x) => x.textContent);
  ok(!A.trilho.aberto() && A.pilha.length === 2 && /Quem está assistindo/.test(d.querySelector('.perfis h1').textContent) && nomes.length >= 2 &&
     d.querySelector('.perfis .pf.foco').classList.contains('sel'), 'Perfil no menu: "Quem está assistindo?" com o perfil atual em foco (' + nomes.join(', ') + ')');
  tecla(8);
  ok(A.pilha.length === 1, 'Voltar: de volta ao Início');
  tecla(8);
  ok(f.l === 0 && !d.getElementById('fundo').classList.contains('escuro'), 'Voltar numa prateleira: de volta ao hero');
  tecla(8);
  ok(A.trilho.aberto(), 'Voltar no hero: o menu lateral');
  // ---- series page and playback
  tecla(39);                                            // the rail closes: the hero
  tecla(40);                                            // Recomendações
  tecla(13);
  await espera(600);                                    // up_next + seasons → episodes → playheads, 40 ms each here
  const serie = A.pilha[A.pilha.length - 1], fs2 = serie.f;
  ok(A.pilha.length === 2 && d.querySelector('.serie .cab .logo').src.indexOf('content_logo') > 0 &&
     d.getElementById('trilho').classList.contains('oculto'), 'OK numa série: a página dela (logo, sem o menu lateral)');
  const bts = Array.from(d.querySelectorAll('.serie .botoes .bt')).map((b) => b.textContent);
  ok(/^Começar T1 E1$/.test(bts[0]) && bts.indexOf('Minha lista') > 0, 'botões: de onde começa (up_next) e Minha lista (' + bts.join(' | ') + ')');
  const cEps = d.querySelectorAll('.serie .fileira')[0];
  ok(cEps.querySelectorAll('.c-ep').length === eps.length && /26 episódios/.test(cEps.querySelector('h2').textContent),
     'a temporada com todos os episódios (' + cEps.querySelector('h2').textContent + ')');
  ok(/restantes/.test(cEps.querySelectorAll('.c-ep')[1].textContent) && cEps.querySelectorAll('.c-ep')[1].querySelector('.prog b'),
     'progresso pelo playhead de qualquer versão do episódio (E2: ' + cEps.querySelectorAll('.c-ep')[1].querySelector('.t2').textContent + ')');
  tecla(40);
  ok(fs2.l === 1 && fs2.linha().i === 0, '↓: os episódios, no que o up_next manda (E1)');
  a.postados.length = 0;
  tecla(13);
  await espera(150);
  const toc = a.postados.find((p) => p[0] === '/api/cr/tocar');
  const jaJP = eps[0].versions.find((v) => v.audio_locale === 'ja-JP').guid;
  ok(toc && toc[1].id === jaJP && toc[1].t === undefined, 'OK no episódio: o PC abre a versão no áudio do perfil (ja-JP), do ponto salvo');
  ok(d.body.classList.contains('tocando') && d.getElementById('espera').classList.contains('vis') &&
     /Undertaker/.test(d.querySelector('#espera .e').textContent), 'tela de espera com o episódio enquanto o PC abre');
  a.nav({ versao: 1, fase: 'pronto', modo: 'nav', url: 'https://www.crunchyroll.com/robots.txt', video: null });
  await espera(20);
  ok(d.body.classList.contains('tocando'), 'o estado antigo da aba (estacionada) não fecha o player');
  a.nav({ versao: 2, fase: 'pronto', modo: 'video', url: 'https://www.crunchyroll.com/pt-br/watch/' + jaJP + '/undertaker',
        video: { t: 12, dur: 1420, pausado: false, titulo: 'x' } });
  await espera(100);
  const v = d.getElementById('video');
  ok(/index\.m3u8/.test(v.getAttribute('src') || ''), 'modo vídeo: a captura ao vivo no <video>');
  v.dispatchEvent(new w.Event('playing'));
  ok(!d.getElementById('espera').classList.contains('vis') && /86 EIGHTY-SIX · T1 E1 - Undertaker/.test(d.getElementById('osd-titulo').textContent),
     'tocando: a espera sai, a barra diz série · episódio (' + d.getElementById('osd-titulo').textContent + ')');
  a.nav({ versao: 3, fase: 'pronto', modo: 'video', url: 'https://www.crunchyroll.com/pt-br/watch/' + jaJP + '/undertaker',
        video: { t: 1400, dur: 1420, pausado: false } });
  await espera(20);
  ok(d.getElementById('proximo').classList.contains('vis') && /E2/.test(d.querySelector('#proximo .e').textContent), 'nos últimos 25 s: cartão do próximo episódio');
  tecla(8);
  ok(!d.getElementById('proximo').classList.contains('vis') && d.body.classList.contains('tocando'), 'Voltar no cartão: só o cartão sai');
  // the site's autoplay goes on to E2 by itself
  const e2 = eps[1].versions.find((x) => x.audio_locale === 'ja-JP').guid;
  a.nav({ versao: 4, fase: 'pronto', modo: 'nav', url: 'https://www.crunchyroll.com/pt-br/watch/' + jaJP + '/undertaker', video: { t: 1420, dur: 1420, pausado: false, fim: true } });
  await espera(20);
  ok(d.body.classList.contains('tocando') && d.getElementById('espera').classList.contains('vis') && /E2/.test(d.querySelector('#espera .e').textContent),
     'fim do episódio com um próximo: espera "Próximo episódio", o player fica');
  a.nav({ versao: 5, fase: 'pronto', modo: 'video', url: 'https://www.crunchyroll.com/pt-br/watch/' + e2 + '/x', video: { t: 1, dur: 1420, pausado: false } });
  await espera(20);
  ok(/T1 E2/.test(d.getElementById('osd-titulo').textContent) && !d.getElementById('espera').classList.contains('vis'),
     'o site seguiu para o E2: a barra acompanha (' + d.getElementById('osd-titulo').textContent + ')');
  // TV 2026-12-17: OK on the card, then the ended E2's state (still on its watch URL) closed the player at once
  a.nav({ versao: 6, fase: 'pronto', modo: 'video', url: 'https://www.crunchyroll.com/pt-br/watch/' + e2 + '/x', video: { t: 1410, dur: 1420, pausado: false }, pular: 'Pular créditos' });
  await espera(20);
  ok(d.body.classList.contains('proximo'), 'cartão do próximo nos créditos: a pílula "Pular" do player some (os dois usavam OK)');
  a.postados.length = 0;
  tecla(13);
  await espera(150);
  const e3 = eps[2].versions.find((x) => x.audio_locale === 'ja-JP').guid;
  ok(a.postados.some((p) => p[0] === '/api/cr/tocar' && p[1].id === e3), 'OK no cartão: o PC abre o E3');
  a.nav({ versao: 7, fase: 'pronto', modo: 'nav', url: 'https://www.crunchyroll.com/pt-br/watch/' + e2 + '/x', video: { t: 1420, dur: 1420, pausado: false, fim: true } });
  a.nav({ versao: 8, fase: 'pronto', modo: 'nav', url: '', video: null });
  await espera(20);
  ok(d.body.classList.contains('tocando') && d.getElementById('espera').classList.contains('vis'), 'o fim do E2 chegando depois do OK não fecha o player');
  a.nav({ versao: 9, fase: 'pronto', modo: 'video', url: 'https://www.crunchyroll.com/pt-br/watch/' + e3 + '/x', video: { t: 1, dur: 1420, pausado: false } });
  await espera(20);
  ok(/T1 E3/.test(d.getElementById('osd-titulo').textContent) && !d.body.classList.contains('proximo'), 'o E3 toca e a barra acompanha');
  ok(d.getElementById('espera').classList.contains('vis'), 'a espera cobre os primeiros quadros da página nova (a captura chega ~7 s depois)');
  // TV 2026-12-18: the E3 page is a fresh load in the site's layout → its "fullscreen" asked for again
  ok(a.postados.some((p) => p[0] === '/api/nav/tecla' && p[1].tecla === 'tela-cheia'), 'o E3 numa página nova: a tela cheia é pedida de novo');
  // leaving: fluir first, our page back, the <video> unloaded, then parar
  a.postados.length = 0;
  tecla(8); tecla(8);                                   // the bar on screen: Back hides it, then leaves
  await espera(30);
  ok(a.postados.length && a.postados[0][0] === '/api/cr/fluir' && !d.body.classList.contains('tocando') && A.pilha.length === 2,
     'Voltar: avisa o PC (fluir) e mostra a página da série na hora');
  await espera(800);
  ok(a.srcNoParar.length === 1 && a.srcNoParar[0] === null && a.postados.findIndex((p) => p[0] === '/api/cr/parar') > 0,
     'o <video> descarrega antes de parar a aba (nunca descarregar um player sem segmentos)');
  ok(a.pedidos.some((u) => /up_next/.test(u) && a.pedidos.indexOf(u) > 0), 'de volta à série: progresso relido');
  tecla(8);
  ok(A.pilha.length === 1 && !d.getElementById('trilho').classList.contains('oculto'), 'Voltar na série: o Início');
  tecla(8); tecla(8);                                   // the hero, then the rail
  for (let k = 0; k < 4; k++) tecla(40);               // Início → Ajustes
  tecla(13);
  await espera(50);
  const ajs = Array.from(d.querySelectorAll('.ajustes .aj-bt')).map((x) => x.textContent);
  ok(A.pilha[0].secao === 'ajustes' && /Idioma do áudioJaponês/.test(ajs[0]) && /Idioma das legendasPortuguês/.test(ajs[1]),
     'Ajustes: os idiomas da conta (' + ajs.slice(0, 2).join(' | ') + ')');
  tecla(40); tecla(40); tecla(13);
  ok(JSON.parse(w.localStorage.getItem('cr:ajustes')).autoplay === false && /Desligado/.test(d.querySelectorAll('.ajustes .aj-bt')[2].textContent),
     'Ajustes: próximo episódio automático desliga');
  tecla(13);
  a.postados.length = 0;
  tecla(38); tecla(38); tecla(13);
  ok(d.querySelector('.modal') && /Idioma do áudio/.test(d.querySelector('.modal .tit').textContent), 'idioma do áudio: lista de idiomas');
  tecla(40); tecla(13);
  await espera(20);
  const patch = a.postados.find((p) => p[0] === '/api/cr/api');
  ok(patch && patch[1].m === 'PATCH' && patch[1].p === '/accounts/v1/me/profile' && patch[1].corpo.preferred_content_audio_language === 'pt-BR' &&
     !d.querySelector('.modal'), 'escolher Português: grava na conta (PATCH do perfil)');
  tecla(8);                                             // the rail
  tecla(38); tecla(38); tecla(38); tecla(38); tecla(13); // back to Início
  tecla(8);
  const cache = w.localStorage.getItem('cr:home'), perfis = w.localStorage.getItem('cr:perfis');
  ok(cache && JSON.parse(cache).fileiras.length === prat.length && cache.length < 400000, 'home guardada para a próxima abertura (' + Math.round(cache.length / 1024) + ' KB)');
  tecla(8);
  await espera(200);
  ok(a.postados.some((p) => p[0] === '/api/nav/sair'), 'Voltar no menu do Início: avisa o PC (fecha o Firefox) e sai');

  // ---- second start: the cached home at once, before the PC answers
  a = abrir({ lento: 300, cache, perfis });
  ({ w, d } = a);
  await espera(20);
  ok(d.getElementById('capa').classList.contains('oculto') && d.querySelectorAll('.inicio .fileira').length === prat.length,
     'com cache: a home aparece na hora, sem esperar o PC');
  ok(w.CR_APP.pilha.length === 2 && d.querySelector('.perfis'), 'conta com vários perfis: "Quem está assistindo?" ao abrir');

  // ---- login missing
  a = abrir({ semLogin: true, estado: { versao: 1, estado: 'sem-login', erro: '' } });
  ({ w, d } = a);
  await espera(100);
  ok(!d.getElementById('capa').classList.contains('oculto') && /Entre na sua conta/.test(d.getElementById('capa-msg').textContent) &&
     d.querySelectorAll('#capa-acao .bt').length === 2, 'sem login no PC: pede para entrar pelo site completo, com os botões');

  console.log(falhas ? 'ERRO: ' + falhas + ' falha(s)' : 'crunchyroll na TV ok');
  process.exit(falhas ? 1 : 0);
})();

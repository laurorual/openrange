// crunchyroll-web.js — the native Crunchyroll app (www/crunchyroll/) in Chrome 56, the TV's engine, against a fake
// PC answering /api/cr from the recorded fixtures (cr-fixtures.js): it starts with no script error (ES5, the CSS the
// TV understands), draws the home (hero with the series' logo, shelves), moves the focus, opens a series page (its
// episodes), searches with the on-screen keyboard, and leaves to the launcher.
// Starts its own static server (test port) and the Chromium (tools/sim/chrome56.sh) and stops both.
// FOTOS=dir: screenshots of the main screens. Images come from Crunchyroll's CDN when online (not checked).
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { execFileSync } = require('child_process');
const cdp = require('./chrome56/cdp.js');
const { responder, texto } = require('./cr-fixtures.js');
const RAIZ = path.resolve(__dirname, '../..'), WWW = path.join(RAIZ, 'www');
const PORTA = 18291;
const espera = (ms) => new Promise(r => setTimeout(r, ms));
let falhas = 0, c = null;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  ERRO ') + msg); if (!cond) falhas++; };
const foto = async (nome) => { if (process.env.FOTOS) await c.foto(path.join(process.env.FOTOS, 'crunchyroll-' + nome + '.png')); };
const pg = (expr) => c.avaliar(expr);
async function ateQue(fn, ms) {
  const fim = Date.now() + (ms || 10000);
  let v;
  while (Date.now() < fim) { try { v = await fn(); if (v) return v; } catch (e) { /* page changing */ } await espera(200); }
  return v;
}
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.woff': 'font/woff' };
const postados = [];
const servidor = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const json = (st, corpo) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(typeof corpo === 'string' ? corpo : JSON.stringify(corpo)); };
  if (req.method === 'POST') {
    let b = ''; req.on('data', (d) => { b += d; });
    return req.on('end', () => { if (p !== '/relatorio') postados.push(p); json(200, { ok: true }); });
  }
  if (p === '/api/cr/api') { const r = responder(u.searchParams.get('p')); return json(r.status, texto(r)); }
  if (p === '/api/cr/estado') return setTimeout(() => json(200, { versao: 1, estado: 'pronto', erro: '' }), 20000);
  if (p.indexOf('/openrange/') === 0 || p.indexOf('/api/') === 0) return json(404, {});
  const arq = path.join(WWW, p.endsWith('/') ? p + 'index.html' : p);
  if (!arq.startsWith(WWW) || !fs.existsSync(arq)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arq)] || 'application/octet-stream' });
  fs.createReadStream(arq).pipe(res);
});

(async () => {
  servidor.listen(PORTA, '127.0.0.1');
  execFileSync(path.join(__dirname, 'chrome56.sh'), ['subir'], { stdio: 'ignore' });
  try {
    c = await cdp.abrir(9356);
    await c.ir(`http://127.0.0.1:${PORTA}/crunchyroll/?or_sem_controle=1`);
    const home = await ateQue(() => pg(`document.querySelectorAll('.inicio .fileira .cartao img').length > 10 && document.getElementById('capa').classList.contains('oculto')`));
    ok(home, 'a home aparece (capa fora, prateleiras com cartões)');
    const r = await pg(`({ f: document.querySelectorAll('.inicio .fileira').length, logo: document.querySelector('.hero .logo').src,
      foco: document.querySelector('.hero .bt.foco') ? 1 : 0, larg: document.querySelector('.inicio .c-serie .im').offsetWidth,
      trilho: document.getElementById('trilho').offsetWidth })`);
    ok(r.f >= 5 && /content_logo/.test(r.logo) && r.foco === 1, 'hero com o logo da série e o foco no Assistir; ' + r.f + ' prateleiras');
    ok(r.larg === 188 && r.trilho === 96, 'medidas do layout no motor da TV (pôster ' + r.larg + ' px, menu ' + r.trilho + ' px)');
    // TV 2026-12-17: pcplayer.js's own #osd rule (injected later) won over ours → the OSD under the <video>
    const z = await pg(`['video', 'espera', 'osd', 'osd-lista'].map(function (id) { return +getComputedStyle(document.getElementById(id)).zIndex; })`);
    ok(z[2] > z[0] && z[2] > z[1] && z[3] > z[0], 'controles do player por cima do vídeo e da espera (z-index ' + z.join(', ') + ')');
    await foto('inicio');
    await c.tecla(40); await espera(400); await c.tecla(39); await espera(400);
    const t = await pg(`({ foco: CR_APP.secoes.inicio.f.linha().i, tr: CR_APP.secoes.inicio.f.linha().trilha.style.transform,
      rolo: document.querySelector('.inicio .rolo').style.transform })`);
    ok(t.foco === 1 && /translateY\(-\d+px\)/.test(t.rolo), '↓ →: o foco anda e a tela rola (' + t.rolo + ')');
    await c.tecla(13);
    const serie = await ateQue(() => pg(`document.querySelectorAll('.serie .fileira .c-ep img').length`));
    ok(serie > 5, 'OK numa série: a página dela com os episódios (' + serie + ')');
    await foto('serie');
    await c.tecla(8); await espera(300);
    for (const k of [37, 37, 37, 38, 13]) { await c.tecla(k); await espera(200); }   // the rail (from the 2nd card), Busca
    for (const k of [39, 39, 39, 39, 39, 13, 40, 40, 13]) { await c.tecla(k); await espera(120); }   // "f", "r"
    const busca = await ateQue(() => pg(`document.querySelector('.busca .campo .txt').textContent === 'fr' && document.querySelectorAll('.busca-res .cartao').length`), 5000);
    ok(busca > 0, 'Busca: o teclado digita e os resultados aparecem (' + busca + ' cartões)');
    await foto('busca');
    const erros = c.console.filter(l => /EXCEÇÃO|error/i.test(l) && !/favicon|ERR_|404/.test(l));
    ok(!erros.length, 'sem erros de script no Chrome 56' + (erros.length ? ': ' + erros.slice(0, 3).join(' | ') : ''));
    for (const k of [37, 37, 37, 37, 37, 37, 37, 40, 13]) { await c.tecla(k); await espera(150); }   // the rail: Início
    for (let k = 0; k < 3 && postados.indexOf('/api/nav/sair') < 0; k++) { await c.tecla(8); await espera(400); }
    ok(postados.indexOf('/api/nav/sair') >= 0, 'Voltar no menu do Início: avisa o PC e sai para o launcher');
  } catch (e) {
    ok(false, 'falhou: ' + e.message);
  } finally {
    if (c) c.fechar();
    execFileSync(path.join(__dirname, 'chrome56.sh'), ['parar'], { stdio: 'ignore' });
    servidor.close();
  }
  console.log(falhas ? 'ERRO: ' + falhas + ' falha(s)' : 'crunchyroll web ok');
  process.exit(falhas ? 1 : 0);
})();

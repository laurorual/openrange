// saimo-web.js — SaimoTV (the official TV app installed by tools/saimo.py in apps-repos/saimotv/) through a test portal
// in Chrome 56, with the TV's QJY quirks emulated (cdp.comoTV). Boot without errors on SaimoTV's webOS player (native
// <video src>, no MediaSource), zoom to 1280x720, time-zone shim, remote control from the PC, a local M3U list added
// through the app's own screen, a channel playing in the native <video>, a channel that asks for a Referer going
// through the PC (playlist rewritten, the PC sends the Referer), Back twice at the home → the launcher.
// Needs SaimoTV installed on this PC (python3 tools/saimo.py instalar); if it isn't, says so and passes ("pulado").
// Starts its own portal (DNS=0, test ports) and the Chromium (tools/sim/chrome56.sh) and stops both.
// FOTOS=dir: screenshots of the main screens.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./chrome56/cdp.js');
const RAIZ = path.resolve(__dirname, '../..');
const P = { http: 18188, https: 18552, celular: 18197, jfweb: 18199, midia: 18605 };
const APP = `http://saimotv.apps.openrange.lan:${P.http}/`;
const MIDIA = 'vp9-720p30-opus.webm';
const espera = (ms) => new Promise(r => setTimeout(r, ms));
let falhas = 0, c = null;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  ERRO ') + msg); if (!cond) falhas++; };
const foto = async (nome) => { if (process.env.FOTOS) await c.foto(path.join(process.env.FOTOS, 'saimo-' + nome + '.png')); };
async function ateQue(fn, ms, passo) {
  const fim = Date.now() + (ms || 15000);
  let v;
  while (Date.now() < fim) { try { v = await fn(); if (v) return v; } catch (e) { /* page changing */ } await espera(passo || 400); }
  return v;
}
const pg = (expr) => c.avaliar(expr);
// clicks the innermost .nav-focusable (or the element itself) whose text matches
const clicar = (re) => pg(`(function(){var r=${re}; var l=[].slice.call(document.querySelectorAll('.nav-focusable,[data-nav]')).filter(function(e){
  return r.test((e.textContent||'').trim()) && e.offsetParent !== null && !e.querySelector('.nav-focusable')}); if(l[0]){l[0].click(); return true} return false})()`);

// the test's media server: an M3U list, a WebM file, and an HLS channel that answers only with its Referer
const vistos = [];                                                // [path, Referer] of the protected channel's requests
function midia() {
  const lista = ['#EXTM3U',
    '#EXTINF:-1 tvg-id="or1" group-title="OpenRange",Alfa VP9', `http://127.0.0.1:${P.midia}/ao-vivo/vp9`,   // no extension: a live channel, not a film
    '#EXTINF:-1 tvg-id="or2" group-title="OpenRange",Beta Protegido', '#EXTVLCOPT:http-referrer=https://fonte.example/',
    `http://127.0.0.1:${P.midia}/protegido/canal.m3u8`, ''].join('\n');
  const s = http.createServer((req, res) => {
    const nome = req.url.split('?')[0];
    if (nome === '/lista.m3u') { res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl', 'Access-Control-Allow-Origin': '*' }); return res.end(lista); }
    if (nome.startsWith('/protegido/')) {
      vistos.push([nome, req.headers.referer || '']);
      if (req.headers.referer !== 'https://fonte.example/') { res.writeHead(403, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
      if (nome === '/protegido/canal.m3u8') {
        res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
        return res.end('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:7\n#EXTINF:4.0,\ns7.ts\n#EXTINF:4.0,\n/protegido/s8.ts\n');
      }
      res.writeHead(200, { 'Content-Type': 'video/mp2t' }); return res.end(Buffer.alloc(188 * 10, 0x47));
    }
    const filme = { '/filmes/4k.mp4': 'h264-2160p30-aac.mp4', '/filmes/720p.mp4': 'h264-main-720p30-aac.mp4' }[nome];
    if (nome === '/ao-vivo/vp9' || filme) {
      const arq = path.join(RAIZ, 'www/midia', filme || MIDIA), tam = fs.statSync(arq).size;
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      const ini = m ? +m[1] : 0, fim = m && m[2] ? +m[2] : tam - 1;
      res.writeHead(m ? 206 : 200, Object.assign({ 'Content-Type': filme ? 'video/mp4' : 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': fim - ini + 1,
                                                   'Access-Control-Allow-Origin': '*' }, m ? { 'Content-Range': `bytes ${ini}-${fim}/${tam}` } : {}));
      return fs.createReadStream(arq, { start: ini, end: fim }).pipe(res);
    }
    res.writeHead(404); res.end();
  });
  s.listen(P.midia, '127.0.0.1');
  return s;
}

(async () => {
  if (!fs.existsSync(path.join(RAIZ, 'apps-repos/saimotv/saimo-tv.js'))) {
    console.log('SaimoTV não instalado neste PC (python3 tools/saimo.py instalar): pulado');
    process.exit(0);
  }
  const chromeJa = (() => { try { execFileSync(path.join(__dirname, 'chrome56.sh'), ['ativo']); return true; } catch (e) { return false; } })();
  if (!chromeJa) execFileSync(path.join(__dirname, 'chrome56.sh'), ['subir'], { stdio: 'inherit' });
  const portal = spawn('python3', ['tools/portal.py'], { cwd: RAIZ, stdio: 'ignore', env: Object.assign({}, process.env, {
    DNS: '0', PORTA_HTTP: P.http, PORTA_HTTPS: P.https, PORTA_CELULAR: P.celular, PORTA_JFWEB: P.jfweb, PYTHONDONTWRITEBYTECODE: '1',
    VIDEO_LOCAL: '1' }) });   // the test media server is on 127.0.0.1
  const srv = midia();
  try {
    ok(await ateQue(async () => (await fetch(`http://127.0.0.1:${P.http}/api/inicio`)).ok, 15000), 'portal de teste no ar');
    c = await cdp.abrir(9356);
    await c.comoTV();
    await c.enviar('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, fitWindow: false });
    await c.ir('about:blank');
    await c.ir(APP);
    try { await c.enviar('Storage.clearDataForOrigin', { origin: new URL(APP).origin, storageTypes: 'all' }); } catch (e) {}
    await c.avaliar('(localStorage.clear(), true)');
    await c.ir('about:blank');
    const n0 = c.console.length;
    await c.ir(APP);
    // first run: the account screen ("Entrar sem login" goes on without an account)
    const boas = await ateQue(() => pg('/Entrar sem login/.test(document.body.innerText)'), 20000);
    ok(boas, 'SaimoTV abre (tela de conta, sem login possível)');
    await foto('conta');
    await clicar('/^Entrar sem login$/');
    const home = await ateQue(() => pg('/Bem-vindo ao Saimo|O que vamos assistir/.test(document.body.innerText)'), 15000);
    ok(home, 'home do SaimoTV');
    await foto('home');
    const cons = () => c.console.slice(n0).join('\n');
    ok(/Plataforma detectada: BROWSER/.test(cons()) && /Usando player acelerado LG webOS/.test(cons()),
       'plataforma "browser" com o player nativo do webOS (<video src>), não o hls.js');
    ok(await pg('typeof MediaSource === "undefined" && typeof SourceBuffer === "undefined"'), 'sem MediaSource: hls.js nunca roda');
    const zoom = await pg('document.documentElement.style.zoom');
    ok(Math.abs(+zoom - 0.667) < 0.01, 'layout 1920x1080 do app com zoom para 1280x720 (' + zoom + ')');
    const off = new Date().getTimezoneOffset();
    ok(await pg('new Date().getTimezoneOffset()') === off, 'relógio da página (UTC) no fuso do PC (' + off + ')');
    ok(await pg('!!document.getElementById("or-aviso") && document.getElementById("tv-video") !== null'), 'aviso do OpenRange e o <video> do app');
    // remote control from this PC (tools/tvctl.py → portal → the page's long poll)
    const ctl = (...a) => { try { return JSON.parse(execFileSync('python3', [path.join(RAIZ, 'tools/tvctl.py'), ...a],
      { env: Object.assign({}, process.env, { PORTA_HTTP: String(P.http) }), timeout: 60000 }).toString()); } catch (e) { return String(e.message).slice(0, 200); } };
    const rjs = ctl('js', 'return location.host.split(":")[0]', '--alvo', 'saimo');
    ok(rjs === 'saimotv.apps.openrange.lan', 'controle remoto pelo PC (tvctl --alvo saimo): ' + JSON.stringify(rjs));

    // a local M3U list, added on the app's own screen (Home → "Adicionar lista")
    await clicar('/^Adicionar lista$/');
    ok(await ateQue(() => pg('!!document.getElementById("ml-link") && document.getElementById("ml-link").offsetParent !== null'), 8000),
       'tela "Minhas listas"');
    await pg(`(function(){var i=document.getElementById('ml-link'); i.value='http://127.0.0.1:${P.midia}/lista.m3u';
      i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('ml-add').click(); return 1})()`);
    const lista = await ateQue(() => pg('/127\\.0\\.0\\.1|2 canais|canais/i.test(document.getElementById("ml-corpo").innerText) && document.getElementById("ml-corpo").innerText'), 20000);
    ok(lista, 'lista M3U adicionada (' + String(lista).replace(/\s+/g, ' ').slice(0, 100) + ')');
    await foto('listas');

    // "Ao vivo": the first channel (no headers) plays at once in the native <video>, straight from the source
    await clicar('/^Ao vivo$/');
    const crua = () => pg('document.getElementById("tv-video").getAttribute("src") || ""');
    const tocou = await ateQue(async () => (await crua()) === `http://127.0.0.1:${P.midia}/ao-vivo/vp9` &&
      (await pg('document.getElementById("tv-video").currentTime')) > 1, 20000);
    ok(tocou, 'canal sem cabeçalhos toca no <video> direto da fonte (' + await crua() + ')');
    ok(await pg('/Beta Protegido/.test(document.body.innerText)'), 'canal que pede Referer aparece na lista (o SaimoTV o esconde nas TVs)');
    await foto('aovivo');
    // the channel that asks for a Referer: its playlist through the PC, rewritten so every request goes through it
    await c.tecla(40, 'ArrowDown'); await espera(400); await c.tecla(13, 'Enter');
    const viaPc = await ateQue(async () => { const u = await crua(); return /\/openrange\/lista\.m3u8\?/.test(u) && u; }, 15000);
    ok(viaPc && /^http:\/\/saimotv\.apps\.openrange\.lan:\d+\/openrange\/lista\.m3u8\?u=/.test(viaPc),
       'canal com Referer: o <video> pede a playlist ao PC (' + String(viaPc).slice(0, 70) + '…)');
    const xhr = (u) => pg(`(function(){var x=new XMLHttpRequest(); x.open('GET', ${JSON.stringify(u)}, false); x.send();
      return x.status + '\\n' + x.responseText})()`);
    const pl = viaPc ? String(await xhr(viaPc)) : '';
    const partes = pl.split('\n').filter(l => /^\/openrange\/video\?vivo=1&u=/.test(l));
    ok(/^200\n#EXTM3U/.test(pl) && partes.length === 2, 'playlist reescrita: os 2 segmentos vêm pelo PC (' + partes.length + ')');
    const seg = partes[1] ? String(await xhr(partes[1])) : '';
    ok(/^200\n/.test(seg), 'segmento pelo PC chega (' + seg.split('\n')[0] + ')');
    const daFonte = vistos.filter(v => v[1] === 'https://fonte.example/').map(v => v[0]);
    ok(daFonte.indexOf('/protegido/canal.m3u8') >= 0 && daFonte.indexOf('/protegido/s8.ts') >= 0 &&
       vistos.every(v => v[1] === 'https://fonte.example/'),
       'a origem recebeu o Referer da lista em todos os pedidos (' + JSON.stringify(vistos.map(v => v[0])) + ')');
    // a film file (.mp4, no headers) the TV can't play (4K): the PC reads it with ffprobe and converts it; one it plays
    // (720p H.264) stays straight from the source. A spare <video>, with SaimoTV's player hand-off (__orCab) by hand.
    if (fs.existsSync(path.join(RAIZ, 'www/midia/h264-2160p30-aac.mp4')) && fs.existsSync(path.join(RAIZ, 'www/midia/h264-main-720p30-aac.mp4'))) {
      const filme = (u) => pg(`(function(){ var v = document.createElement('video'), u = ${JSON.stringify(u)};
        window.__orCab = { u: u, h: null, r: '', a: '', l: false }; var t0 = Date.now(); v.src = u;
        return JSON.stringify({ attr: v.getAttribute('src'), src: v.src, ms: Date.now() - t0 }); })()`);
      const u4k = `http://127.0.0.1:${P.midia}/filmes/4k.mp4`, u720 = `http://127.0.0.1:${P.midia}/filmes/720p.mp4`;
      const k = JSON.parse(await filme(u4k)), n = JSON.parse(await filme(u720));
      ok(/^http:\/\/saimotv\.apps\.openrange\.lan:\d+\/openrange\/hls\/[0-9a-f]+\/index\.m3u8/.test(k.attr) && k.src === u4k,
         'filme .mp4 4K: o PC converte (ffprobe; ' + k.ms + ' ms) e o app ainda lê a URL dele (' + String(k.attr).slice(0, 60) + '…)');
      ok(n.attr === u720, 'filme .mp4 720p H.264: direto da fonte (' + n.ms + ' ms; ' + n.attr + ')');
    } else console.log('  (filmes de teste fora de www/midia: conversão de .mp4 não testada)');
    // Back twice at the home: SaimoTV's notice, then exitApp → window.close() (plataforma.js: the launcher)
    await clicar('/^Início$/');
    await ateQue(() => pg('/O que vamos assistir|Bem-vindo/.test(document.body.innerText)'), 8000);
    await pg('(window.close = function () { window.__orSaiu = 1 }, 1)');
    // (the first Back may close the app's "couldn't play" box: this Chromium has no native HLS, the TV has)
    let avisou = false;
    for (let i = 0; i < 3 && !avisou; i++) {
      await c.tecla(8, 'Backspace');
      avisou = await ateQue(() => pg('/Voltar de novo/.test(document.getElementById("or-aviso").innerText)'), 1200);
    }
    ok(avisou, 'Voltar na home: aviso "Aperte Voltar de novo para sair"');
    await foto('sair');
    await c.tecla(8, 'Backspace');
    ok(await ateQue(() => pg('window.__orSaiu === 1'), 3000), 'Voltar de novo: o app sai (window.close → launcher)');
  } catch (e) {
    ok(false, 'exceção no teste: ' + (e && e.stack || e));
  } finally {
    if (c && process.env.DEPURAR) console.log(c.console.slice(-30).join('\n'));
    try { srv.close(); } catch (e) {}
    portal.kill();
    if (!chromeJa) try { execFileSync(path.join(__dirname, 'chrome56.sh'), ['parar']); } catch (e) {}
  }
  console.log(falhas ? `ERRO: ${falhas} falha(s)` : 'saimo ok');
  process.exit(falhas ? 1 : 0);
})();

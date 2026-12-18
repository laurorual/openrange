/* cr.js — the native Crunchyroll app's data side (M4.8, docs/crunchyroll.md). ES5 (Chrome 56).
 * The API is Crunchyroll's own web API, called by the PC's logged-in Firefox (/api/cr/*, tools/crunchyroll.py): the
 * TV never holds a token or the account id (paths carry `{conta}`, filled in on the PC). Images come straight from
 * Crunchyroll's image CDN at the exact size drawn. Every answer goes through cr.item() into one plain shape, so a
 * change in the API's shapes is fixed here and nowhere else. */
(function (w) {
  'use strict';
  var CDN = 'https://imgsrv.crunchyroll.com/cdn-cgi/image/';
  var AVATAR = 'https://static.crunchyroll.com/assets/avatar/170x170/';

  function xhr(metodo, url, corpo, cb, tempo) {
    var x = new XMLHttpRequest();
    x.open(metodo, url, true);
    x.timeout = tempo || 20000;
    function fim(erro) {
      var d = null;
      try { d = x.responseText ? JSON.parse(x.responseText) : null; } catch (e) {}
      if (!erro && (x.status < 200 || x.status >= 300)) erro = (d && d.erro) || 'HTTP ' + x.status;
      if (cb) cb(erro || null, d, x.status);
    }
    x.onload = function () { fim(null); };
    x.onerror = function () { fim('rede'); };
    x.ontimeout = function () { fim('tempo'); };
    if (corpo !== undefined && corpo !== null) { x.setRequestHeader('Content-Type', 'application/json'); x.send(JSON.stringify(corpo)); }
    else x.send();
    return x;
  }

  // ---------------- API ----------------
  // reads: the same path asked twice at once is fetched once; answers kept 60 s (the PC caches longer)
  var voando = {}, memoria = {};
  function get(caminho, cb, fresco) {
    var m = memoria[caminho];
    if (!fresco && m && Date.now() - m.em < 60000) { setTimeout(function () { cb(null, m.d); }, 0); return; }
    if (voando[caminho]) { voando[caminho].push(cb); return; }
    voando[caminho] = [cb];
    var t0 = Date.now();
    xhr('GET', '/api/cr/api?p=' + encodeURIComponent(caminho), null, function (erro, d, status) {   // 1st: Firefox may still be starting
      var cbs = voando[caminho]; delete voando[caminho];
      if (erro) tv.log('cr: ' + caminho.split('?')[0] + ' → ' + erro + ' (' + status + ', ' + (Date.now() - t0) + ' ms)');
      else memoria[caminho] = { em: Date.now(), d: d };
      cbs.forEach(function (f) { f(erro, d, status); });
    }, 90000);
  }
  function escrever(metodo, caminho, corpo, cb) {
    memoria = {};
    xhr('POST', '/api/cr/api', { m: metodo, p: caminho, corpo: corpo }, function (erro, d, status) {
      if (erro) tv.log('cr: ' + metodo + ' ' + caminho.split('?')[0] + ' → ' + erro);
      if (cb) cb(erro, d, status);
    });
  }
  function postar(url, corpo, cb, tempo) { xhr('POST', url, corpo || {}, cb, tempo || 20000); }

  // ---------------- images ----------------
  // a source from the API (…/imgsrv/display/thumbnail/WxH/catalog/…png, or a keyart template with {:param}) → the
  // CDN's JPEG of exactly w×h (a logo: a PNG that keeps its transparency, fitted inside w×h)
  function img(fonte, larg, alt, logo) {
    if (!fonte) return '';
    var p = (logo ? 'fit=contain,format=png' : 'fit=cover,format=jpeg,quality=' + (larg >= 900 ? 70 : 80)) +
            ',width=' + larg + ',height=' + alt;
    if (fonte.indexOf('{:param}') >= 0) return fonte.replace('{:param}', p);
    var m = /\/((catalog|content)\/.+)$/.exec(fonte);
    return m ? CDN + p + '/' + m[1] : fonte;
  }
  function fonte(lista) {               // images.poster_tall = [[{source, width}, …]]: any one of them names the file
    var l = lista && lista[0];
    return l && l.length ? l[l.length - 1].source : '';
  }
  function localizada(o, nome) {
    var l = o && o.images_localized && o.images_localized[nome];
    return l && l.url || '';
  }
  function avatar(arquivo) { return arquivo ? AVATAR + arquivo : ''; }

  // ---------------- one shape for everything ----------------
  var IDIOMAS = { 'ja-JP': 'Japonês', 'pt-BR': 'Português', 'en-US': 'Inglês', 'es-419': 'Espanhol (América Latina)',
                  'es-ES': 'Espanhol (Espanha)', 'fr-FR': 'Francês', 'de-DE': 'Alemão', 'it-IT': 'Italiano', 'ru-RU': 'Russo',
                  'ar-SA': 'Árabe', 'hi-IN': 'Hindi', 'ta-IN': 'Tâmil', 'te-IN': 'Telugo', 'zh-CN': 'Chinês',
                  'ko-KR': 'Coreano', 'th-TH': 'Tailandês', 'id-ID': 'Indonésio', 'ms-MY': 'Malaio', 'vi-VN': 'Vietnamita',
                  'pt-PT': 'Português (Portugal)', 'pl-PL': 'Polonês', 'ca-ES': 'Catalão', 'tr-TR': 'Turco' };
  function idioma(c) { return IDIOMAS[c] || c || ''; }
  function legDub(m) {
    if (!m) return '';
    var lp = m.language_presentation, partes = [];
    if (m.is_subbed) partes.push('Leg');
    if (m.is_dubbed) partes.push('Dub');
    return partes.length ? partes.join(' | ') : (lp && lp.audio_notation ? lp.audio_notation : '');
  }
  function classif(m) {
    var r = m && (m.extended_maturity_rating && m.extended_maturity_rating.rating || (m.maturity_ratings || [])[0]);
    return r ? String(r).replace(/^A/, '') : '';
  }
  // any object of the API → {tipo: serie|episodio|filme|lista|musica|outro, id, titulo, …}
  function item(o) {
    if (!o) return null;
    var emb = null;
    if (o.panel) { emb = o; o = o.panel; }                // history, watchlist, up_next: {panel, playhead, fully_watched}
    var t = o.type || (o.episode_number !== undefined || o.next_episode_id !== undefined ? 'episode' :   // cms answers: no type
                       o.season_count !== undefined && o.episode_count !== undefined ? 'series' : '');
    var r = { id: o.id, titulo: o.title || '', descricao: o.description || o.promo_description || '' };
    var em = o.episode_metadata || (t === 'episode' ? o : null);
    var sm = o.series_metadata || (t === 'series' ? o : null);
    var mm = o.movie_metadata || (t === 'movie' ? o : null);
    if (t === 'series') r.tipo = 'serie';
    else if (t === 'movie_listing') r.tipo = 'lista';
    else if (t === 'episode') r.tipo = 'episodio';
    else if (t === 'movie') r.tipo = 'filme';
    else if (t === 'music_video' || t === 'musicConcert' || t === 'concert') r.tipo = 'musica';
    else r.tipo = 'outro';
    var im = o.images || {};
    r.poster = fonte(im.poster_tall);
    r.wide = fonte(im.poster_wide) || fonte(im.thumbnail);
    r.thumb = fonte(im.thumbnail) || r.wide;
    r.fundo = localizada(o, 'hero_background') || localizada(o, 'base_asset_16x9');
    r.logo = localizada(o, 'content_logo_polychromatic');
    if (sm) {
      r.serieId = o.id; r.legDub = legDub(sm); r.classif = classif(sm);
      r.ano = sm.series_launch_year || ''; r.temporadas = sm.season_count || 0; r.episodios = sm.episode_count || 0;
      r.generos = (sm.tenant_categories || []).slice(0, 3);
      r.audios = sm.audio_locales || [];
    }
    if (em) {
      r.serieId = em.series_id || o.series_id || ''; r.serieTitulo = em.series_title || o.series_title || '';
      r.temporadaId = em.season_id || o.season_id || '';
      r.temporada = em.season_display_number || em.season_number || '';
      r.numero = em.episode || (em.episode_number !== null && em.episode_number !== undefined ? String(em.episode_number) : '');
      r.duracao = Math.round((em.duration_ms || 0) / 1000);
      r.premium = !!em.is_premium_only; r.legDub = legDub(em); r.classif = classif(em);
      r.proximoId = o.next_episode_id || em.next_episode_id || '';
      r.sequencia = em.sequence_number || o.sequence_number || 0;
      r.versoes = (o.versions || em.versions || []).map(function (v) { return { audio: v.audio_locale, guid: v.guid }; });
      r.audio = em.audio_locale || o.audio_locale || '';
      r.disponivel = (em.available_date || em.premium_available_date || o.episode_air_date || '');
    }
    if (mm) { r.duracao = Math.round((mm.duration_ms || 0) / 1000); r.premium = !!mm.is_premium_only; }
    if (emb) {
      r.playhead = emb.playhead || 0;
      r.visto = !!emb.fully_watched;
      if (emb.never_watched !== undefined) r.nuncaVisto = !!emb.never_watched;
    } else if (o.playhead !== undefined) r.playhead = o.playhead;
    return r;
  }
  function itens(d) {
    var l = (d && d.data) || (d && d.items) || [];
    return l.map(item).filter(function (x) { return x && x.tipo !== 'outro' && x.tipo !== 'musica'; });
  }
  function rotuloEp(r) {                 // "T1 E5 - Título"
    if (!r) return '';
    var p = (r.temporada ? 'T' + r.temporada + ' ' : '') + (r.numero ? 'E' + r.numero : '');
    return p + (p && r.titulo ? ' - ' : '') + (r.titulo || '');
  }
  function curtoEp(r) { return (r.temporada ? 'T' + r.temporada + ' ' : '') + (r.numero ? 'E' + r.numero : ''); }
  function progresso(r) { return r && r.duracao && r.playhead ? Math.min(1, r.playhead / r.duracao) : 0; }
  function min(s) { return Math.max(1, Math.round(s / 60)) + ' min'; }

  w.cr = {
    get: get, escrever: escrever, postar: postar, xhr: xhr, esquecer: function () { memoria = {}; }, IDIOMAS: IDIOMAS,
    estado: function (desde, cb) { xhr('GET', '/api/cr/estado?espera=20&desde=' + desde, null, cb, 30000); },
    tocar: function (id, t, cb) { postar('/api/cr/tocar', t === undefined || t === null ? { id: id } : { id: id, t: t }, cb, 60000); },
    fluir: function (cb) { postar('/api/cr/fluir', {}, cb, 5000); },
    parar: function (cb) { postar('/api/cr/parar', {}, cb, 10000); },
    perfil: function (id, cb) { postar('/api/cr/perfil', { id: id }, cb, 30000); },
    img: img, fonte: fonte, avatar: avatar, item: item, itens: itens, idioma: idioma,
    rotuloEp: rotuloEp, curtoEp: curtoEp, progresso: progresso, min: min
  };
})(window);

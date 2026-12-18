// cr-fixtures.js — the fake PC of the native Crunchyroll app's tests: answers /api/cr/api paths from the recorded
// fixtures (tools/sim/fixtures/crunchyroll/), as tools/crunchyroll.py would (the account id written as {conta}).
'use strict';
const fs = require('fs'), path = require('path');
const FIX = path.join(__dirname, 'fixtures/crunchyroll');
// fixtures by path (no query): the answer the fake PC gives
const fixtures = {};
for (const f of fs.readdirSync(FIX)) {
  const j = JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
  fixtures[j.caminho.split('?')[0]] = j;
}
const series = fixtures['/content/v2/discover/browse'].corpo.data;      // popular series: answers for cms/objects too
function responder(p) {
  const base = p.split('?')[0];
  if (/^\/content\/v2\/cms\/objects\//.test(base)) {
    const ids = base.split('/').pop().split(',');
    return { status: 200, corpo: { total: ids.length, data: ids.map((id, k) => Object.assign({}, series[k % series.length], { id })) } };
  }
  if (/^\/content\/v2\/discover\/\{conta\}\/(recommendations|history|watchlist)$/.test(base)) {
    return fixtures[base] ? { status: 200, corpo: fixtures[base].corpo } : { status: 404, corpo: {} };
  }
  if (base === '/content/v2/discover/browse') {
    return /type=episode/.test(p) ? fixtures['/content/v2/discover/browse'] && { status: 200, corpo: novosEps } : { status: 200, corpo: fixtures[base].corpo };
  }
  const geral = [[/^\/content\/v2\/cms\/series\/[^/]+$/, 'series.json'], [/^\/content\/v2\/cms\/series\/[^/]+\/seasons$/, 'seasons.json'],
                 [/^\/content\/v2\/cms\/seasons\/[^/]+\/episodes$/, 'episodes.json'], [/^\/content\/v2\/discover\/up_next\//, 'up_next.json'],
                 [/^\/content\/v2\/discover\/\{conta\}\/similar_to\//, 'similar.json']];
  for (const [re, arq] of geral) if (re.test(base)) return { status: 200, corpo: JSON.parse(fs.readFileSync(path.join(FIX, arq), 'utf8')).corpo };
  if (base === '/content/v2/{conta}/playheads') {
    return { status: 200, corpo: { data: [{ content_id: eps[1].versions[0].guid, playhead: 300, fully_watched: false, last_modified: '2026-12-17T10:00:00Z' }] } };
  }
  if (base === '/content/v2/{conta}/watchlist') return { status: 200, corpo: { total: 0, data: [] } };
  const f = fixtures[base];
  return f ? { status: f.status || 200, corpo: f.corpo } : { status: 404, corpo: { erro: 'HTTP 404' } };
}
const CONTA = '00000000-0000-4000-8000-000000000001';
const eps = JSON.parse(fs.readFileSync(path.join(FIX, 'episodes.json'), 'utf8')).corpo.data;
const novosEps = JSON.parse(fs.readFileSync(path.join(FIX, 'browse_new_eps.json'), 'utf8')).corpo;
// the answer's body as the PC sends it: the account id is {conta} for the TV
function texto(r) { return JSON.stringify(r.corpo).split(CONTA).join('{conta}'); }
module.exports = { responder, texto, eps, CONTA };

# SaimoTV on OpenRange (M4.7)

SaimoTV (https://saimo-tv.com.br) is a free player for the user's own M3U/Xtream lists, Stremio addons + debrid and
radios. Its website is a React app in ES modules, which Chrome 56 can't run. Its Samsung/LG TV edition is a separate
build for old engines: one ES5 script (`saimo-tv.js`), laid out at 1920×1080 and zoomed to the screen by the app itself
(`document.documentElement.style.zoom`). Each release of https://github.com/SaimoTV/saimo-downloads ships it as
`SaimoTV-Samsung.wgt`. OpenRange runs that official build, as it does for Nuvio (`docs/nuvio.md`): no rewrite, a thin
layer, upstream visuals kept.

## Install and updates
- Control panel → "Repositórios de apps" → **SaimoTV (oficial)**, or add the repository's link. From the command
  line, run `python3 tools/saimo.py instalar`.
- `tools/pacote_tv.py` (shared with Nuvio): latest release → package → SHA-256 checked against GitHub's digest →
  unpacked into `apps-repos/saimotv/` without `config.xml`/signatures → repository app `saimotv` in
  `config/apps-proprios.json`. Update, rollback and remove work as for any repository app (`docs/apps-repo.md`).
- `tools/repos.py` `OFICIAIS` maps the official repositories to their modules (`nuvio`, `saimo`).

## How it is served
`tools/portal.py` serves `http://saimotv.apps.openrange.lan/` (its own origin). `www/saimo/` is laid over the package,
and our files win:

| File | Why |
|---|---|
| `index.html` | The package's body (`#app`, `video#tv-video`, `#tv-screens-container`) with `window.__OPENRANGE__` (PC IP, time zone), `openrange/plataforma.js`, `/lib/controle.js` (`tvctl --alvo saimo`), then `saimo-tv.js`. The package's own `index.html` stays on disk: if its body ids change, the portal log says "AVISO SaimoTV" (check ours). |
| `openrange/plataforma.js` | See its header: exit → launcher, notice after the first Back at the home ("Aperte Voltar de novo para sair"; the app only logs it), UTC clock shifted to the PC's time zone, errors → PC log (app `saimo`), MediaSource removed, sources through the PC when needed. |

`saimo-tv.js` is served with `tools/saimo.py` `CORRECOES_JS` (regexes on the minified code; one that stops matching
is logged as "AVISO SaimoTV: correção não aplicada"):

| Fix | Why |
|---|---|
| Player | Off Tizen/webOS SaimoTV picks its hls.js player (MSE: stutters and stalls on this TV). Its webOS player (`<video src>`, the file's audio/text tracks, hls.js only as a fallback where MSE exists) is used instead. |
| Exit | On platform "browser" `exitApp()` only logs; it calls `window.close()` (→ launcher). |
| Source headers | M3U `#EXTVLCOPT:http-referrer/http-user-agent` and addon `proxyHeaders` become `referer`/`userAgent`/`headers` of the source; the webOS player leaves them in `window.__orCab`, and the PC sends them. |
| Channels that need a Referer | `soOQueATvAbre` drops every source with a Referer (a TV can't send one). Here the PC does, so they stay. |
| Saimo Connect | The phone app as remote control and keyboard (`ws://<phone>/tv`): on, as on the TVs. Typing list links from the phone beats the TV's on-screen keyboard. |
| Account API | `conta.saimo-tv.com.br` refuses our HTTP origin (403 `{"erro":"origem"}`) but accepts a request with no `Origin` header, as a real Samsung TV widget sends it. The API base is pointed at the same-origin path `/openrange/conta`, which `portal.py` `conta()`/`do_PUT` relay to `conta.saimo-tv.com.br` with no Origin (only `Content-Type`/`Authorization` forwarded; body and token never logged). QR and e-mail login then work; login is the user's own, saved to their Saimo account. |

## Video paths (plataforma.js `destino`)
Only the sources of SaimoTV's player are touched (`__orCab.u` = the URL being set).
- **Live channel or HLS without headers** → straight to the source. IPTV accounts often allow one connection: the PC
  never opens a second one.
- **HLS with headers** → `/openrange/lista.m3u8?u=…&h=…`: the PC fetches the playlist with the headers and rewrites
  every URI (variant playlists → `lista.m3u8`, segments and keys → `/openrange/video?vivo=1&u=…&h=…`, passed through as
  they come with Range, `mkvfiltro.repassar`). The URL keeps "m3u8" (the TV's native HLS needs it; a 302 to a
  playlist fails).
- **Other live stream with headers** (raw TS) → `/openrange/video?vivo=1`.
- **File without headers that isn't MKV** (`.ts`, `.mp4`, `.mov`) → `/openrange/video/decidir` first: the PC runs
  ffprobe on it (`conversao.info_arquivo`; it follows redirects and seeks to an index at the end) and converts it
  when the TV can't play it (AV1, above 1080p, HDR, DTS…: on this TV these often play sound with a black picture
  and no error, so only a decision before playing works); otherwise straight to the source. Audio files go
  straight. The page waits up to 9 s (official apps; 5 s elsewhere): the user's IPTV provider takes 3–6 s (two
  redirects, a 7 GB MP4 indexed at its end). Past 9 s the PC goes on and remembers the answer per URL; the page
  says "O PC ainda está analisando…" and the film opened again converts at once. A link without extension is
  read first (it may be MKV); if it's a MP4 indexed at the start, that index answers without ffprobe.
- **Other files** (MKV, debrid links, Xtream VOD) → `/openrange/video/decidir` (synchronous, as for Nuvio): the PC
  hides a MKV's own subtitles, sends the headers, and converts AV1/4K/HDR/DTS when conversion is on.
- An origin that refuses the PC (401/403/429) without source headers gets the TV itself (redirect).

## Channel guide (EPG)
Green (404 on this TV) during a live channel, or OK held ~1 s → "Guia de programação", or ← (channel list) then
green. SaimoTV only reads programme data from a "Saimo address" for channels (settings `urlCanais`: its
`guia.txt` + `epg-leve.json`, matched by channel name, some from meuguia.tv). It has no reader for an M3U list's
XMLTV (`url-tvg`) or an Xtream account's EPG: channels from those show "Este canal não tem guia de programação
publicado." (upstream behaviour).

## Tests
`tools/sim/saimo-web.js` (gate `tudo`, area `saimo`): the installed package in Chrome 56 through a test portal. It
covers boot, the webOS player, no MediaSource, zoom, time zone, `tvctl`, a list added on the app's own screen, a
channel playing straight from the source, a Referer channel through the PC (playlist rewritten, Referer on every
request at the origin), a 4K `.mp4` converted by the PC and a 720p one left straight, and Back twice → exit. `tools/sim/painel.py` covers install and remove with a fake GitHub.

## Not done yet (phase 2, after the first TV check)
- A file's embedded subtitles as `<track>` (Nuvio does it in its layer; SaimoTV reads the video's textTracks).
- Seek gathering and deferred unload (Nuvio's fixes for the TV's slow `load()`), if the TV shows the same stalls.
- Raw TS live channels (`.ts` without HLS): unknown whether the TV's player plays them.
- Multi-screen ("Multi tela") uses several `<video>`s: likely too heavy for this TV.
- The TV's on-screen keyboard (IME) in the list form; Saimo Connect is the alternative.

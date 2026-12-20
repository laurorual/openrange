#!/usr/bin/env python3
"""nuvio.py — Nuvio TV on OpenRange (M4.2): the official Nuvio TV web app with an OpenRange platform layer.

Nuvio TV (https://github.com/NuvioMedia/NuvioTVSmart, GPL-3.0) is the Android TV app's own web edition for Samsung
Tizen 4+ / LG webOS 5+, built for Chromium 56 — our TV's engine. Rather than rewriting the Android app, OpenRange runs
that official build (same features as Android TV: Nuvio account and sync, Stremio addons, catalogs, Trakt/MDBList,
subtitles, profiles, plugins…) with a thin platform layer for this TV:

  - this PC downloads the latest release's Tizen package (.wgt, a zip) from GitHub, checks it against the SHA-256
    GitHub publishes, and unpacks the web app (no Tizen services/config) into apps-repos/nuviotv/;
  - tools/portal.py serves it at http://nuviotv.apps.openrange.lan/ (its own origin, like repository apps), with the
    files in www/nuvio/ laid over it: our index.html (Nuvio's "browser" platform, which already takes Back = 8),
    plataforma.js (exit → launcher, the TV's UTC clock shifted to the PC's time zone, errors to the PC log) and empty
    hls.js/dash.js (present but unsupported, so no CDN copy is fetched): every stream goes to the TV's native
    player through <video src> (never MSE). Notes: docs/nuvio.md;
  - the app joins config/apps-proprios.json as a repository app (slug "nuviotv"): the control panel updates or
    removes it like any app repository, and adding https://github.com/NuvioMedia/NuvioTVSmart there installs it.

  python3 tools/nuvio.py instalar        (also: python3 tools/repos.py adicionar https://github.com/NuvioMedia/NuvioTVSmart)
OPENRANGE_NUVIO_API=http://127.0.0.1:PORT → release JSON + package from there (simulation gate).
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import repos  # noqa: E402
from pacote_tv import FORA_TIZEN, Pacote  # noqa: E402

PACOTE = Pacote("nuviotv", "NuvioMedia/NuvioTVSmart", "Nuvio TV", re.compile(r"^NuvioTV-Tizen-[\w.-]+\.wgt$"),
                exigidos=("app.bundle.js", "nuvio.env.js"), cor="#0d0d0d", api_env="OPENRANGE_NUVIO_API",
                descricao="Nuvio TV {versao} (app oficial, GPL-3.0): addons Stremio, conta e sincronização Nuvio, Trakt.",
                fora=FORA_TIZEN + ("main.js", "services/"))      # main.js and its services need the Tizen runtime
SLUG, REPO, URL_REPO, NOME = PACOTE.slug, PACOTE.repo, PACOTE.url_repo, PACOTE.nome
SOBREPOSICAO = repos.RAIZ / "www" / "nuvio"
ultimo_release, baixar, extrair, manifesto, instalar = (PACOTE.ultimo_release, PACOTE.baixar, PACOTE.extrair,
                                                         PACOTE.manifesto, PACOTE.instalar)


# --- CSS grid for Chromium 56 ---------------------------------------------------------------------------------
# Nuvio's CSS has flex fallbacks (legacy-tizen / no-css-grid) for only some of its grids; ~28 grid containers have none
# (addon rows, search header, library/discover grids, player dialogs…) and collapse on Chromium 56 (no grid before 57).
# Served CSS: every display:grid becomes a wrapping flexbox marked --or-display:grid, with its columns, spans and gaps
# as custom properties; www/nuvio/openrange/grade.js gives the items their widths/margins at runtime (as the Jellyfin
# web mode does with tools/jfweb_compat.py + extras.js, but grid only: Nuvio handles flex gap itself).
VARS_GRADE = "*{--or-display:-;--or-tpl:-;--or-span:1;--or-row-gap:0px;--or-column-gap:0px;--or-justify:-}"
_css_cache = {}


def _grade_declaracoes(bloco):
    from jfweb_compat import _dividir, _span
    novas = []
    for d in _dividir(bloco, ";"):
        nome, _, valor = d.partition(":")
        nome, valor = nome.strip().lower() if not nome.strip().startswith("--") else nome.strip(), valor.strip()
        puro = valor.replace("!important", "").strip()
        imp = "!important" if "!important" in valor else ""
        if nome == "display":
            if puro in ("grid", "inline-grid"):
                novas += [f"display:{'flex' if puro == 'grid' else 'inline-flex'}{imp}", f"flex-wrap:wrap{imp}", f"--or-display:grid{imp}"]
            else:
                novas += [d, f"--or-display:-{imp}"]
        elif nome in ("gap", "grid-gap"):
            v = puro.split()
            novas += [d, f"--or-row-gap:{v[0]}", f"--or-column-gap:{v[-1]}"] if v else [d]
        elif nome in ("row-gap", "column-gap", "grid-row-gap", "grid-column-gap"):
            novas += [d, f"--or-{nome.replace('grid-', '')}:{puro}"]
        elif nome == "grid-template-columns":
            novas += [d, f"--or-tpl:{puro}"]
        elif nome == "grid-column":
            novas += [d, f"--or-span:{_span(puro)}"]
        elif nome in ("justify-items", "place-items"):
            novas += [d, f"--or-justify:{_dividir(puro, ' ')[-1]}"]
        else:
            novas.append(d)
    return ";".join(x for x in novas if x.strip())


def _grade_css(s):
    from jfweb_compat import _fechar
    saida, i = [], 0
    while i < len(s):
        j = s.find("{", i)
        if j < 0:
            saida.append(s[i:])
            break
        cabeca, fim = s[i:j], _fechar(s, j)
        corpo = s[j + 1:fim - 1]
        if cabeca.strip().startswith("@"):
            rec = re.match(r"\s*@(media|supports|layer)\b", cabeca)
            saida.append(cabeca + "{" + (_grade_css(corpo) if rec else corpo) + "}")
        else:
            saida.append(cabeca + "{" + _grade_declaracoes(corpo) + "}")
        i = fim
    return "".join(saida)


def css_tv(caminho):
    """Nuvio's CSS file at `caminho`, its grids made into flexboxes for grade.js (cached by mtime)."""
    st = caminho.stat()
    chave = (str(caminho), st.st_mtime_ns, st.st_size)
    if chave not in _css_cache:
        texto = caminho.read_text(encoding="utf-8", errors="replace")
        _css_cache.clear()
        _css_cache[chave] = (VARS_GRADE + _grade_css(texto) if "grid" in texto else texto).encode("utf-8")
    return _css_cache[chave]


# Fixes inside Nuvio's bundle, applied as it is served (pattern-matched, so a new Nuvio release either still matches
# or is served untouched with a warning in the portal log). Each: (name, regex, replacement).
#  - focus in the stream list: with many sources (≈ 90 on the user's TV) Nuvio switches the list to virtual rows
#    after the full list was drawn; syncStreamVirtualization gives the focus back only if the old focused element is
#    still inside the list, which it isn't (the full list's card, outside the new virtual window) → the focus fell to
#    <body> and ↓ did nothing (TV 2026-12-03). It now restores from its own focus state when that says "card".
#  - addon logos: off Tizen/webOS, Nuvio redraws each addon logo on a canvas and puts it in every stream card as a
#    PNG data URL (Comet's: 39 KB) → 20 cards = ~890 KB of HTML parsed on every virtual-list redraw, 20 decodes of
#    the same image (TV 2026-12-03: 200 ms per innerHTML, list redrawn several times while sources arrive). As on
#    Tizen/webOS, the logo's own URL is used ("direct"; one download and decode, shared), and the data URLs saved
#    in localStorage are no longer loaded.
CORRECOES_JS = [
    # - Update prompt: Nuvio checks its GitHub releases and pops "App Update — Use Nuvio TV Installer" over the home
    #   (2026-12-04, v1.5.5), a tool OpenRange users don't have: here the control panel updates Nuvio.
    ("sem o aviso de atualização do próprio Nuvio (o painel do OpenRange atualiza)",
     re.compile(r'(async function [\w$]+\(\{currentVersion:[\w$]+,fetchImpl:[\w$]+=globalThis\.fetch,timeoutMs:[\w$]+=[\w$]+\}=\{\}\)\{)'
                r'(?=if\(typeof [\w$]+!="function"\)throw new Error\("Fetch is unavailable"\);return [\w$]+\(async [\w$]+=>\{let [\w$]+=await [\w$]+\([\w$]+,)'),
     r'\1return null;'),
    # - Stall guard: in a browser Nuvio gives a playing file 9 s of buffering, then reloads it and opens the source
    #   list (TV 2026-12-04: seeking a 4K source the PC converts pulled the list up: ffmpeg's restart ~4.6 s + the
    #   TV's own seek). 30 s there, as on Tizen/webOS (16–22 s) but with room for the conversion.
    ("30 s de carregamento antes de o Nuvio dar a fonte por travada (conversão pelo PC)",
     re.compile(r'(:[\w$]+\.endsWith\("avplay"\)\?16e3:12e3:)9e3(?=\}\}\})'),
     r'\g<1>3e4'),
    ("logos de addon pela URL própria (como no Tizen)",
     re.compile(r'if\(\(([\w$]+)\.isWebOS\(\)\|\|([\w$]+)\.isTizen\(\)\)&&!([\w$]+)\(([\w$]+)\)\)return ([\w$]+)\.set\(\4,\{status:"direct"'),
     r'if(!\3(\4))return \5.set(\4,{status:"direct"'),
    ("logos de addon pela URL própria também no pré-carregamento",
     re.compile(r'(function [\w$]+\(e=""\)\{let t=[\w$]+\(e\);if\(!t\|\|[\w$]+\.has\(t\)\)return!1;[\w$]+\(\);let r=([\w$]+)\.get\(t\);'
                r'if\(\(r==null\?void 0:r\.status\)==="ready"\|\|\(r==null\?void 0:r\.status\)==="direct"\)return!0;'
                r'if\(\(r==null\?void 0:r\.status\)==="loading"\)return r\.promise\|\|Promise\.resolve\(!1\);)'
                r'(?=let i=\{status:"loading")'),
     r'\1return \2.set(t,{status:"direct",displayUrl:t,updatedAt:Date.now()}),!0;'),
    ("logos de addon salvos como data URL não são recarregados",
     re.compile(r'if\(([\w$]+)\|\|\(\1=!0,([\w$]+)\.isTizen\(\)\)\)return;(let ([\w$]+)=([\w$]+)\.get\(([\w$]+),\{\}\),([\w$]+)=\4&&typeof \4=="object")'),
     r'if(\1||(\1=!0,!0))return;\3'),
    ("o player do Nuvio em window.__orPlayer (troca de áudio e diagnóstico) (tools/tvctl.py)",
     re.compile(r'updateLoadingVisibility\(\)\{'), r'updateLoadingVisibility(){window.__orPlayer=this;'),
    ("hash do arquivo (legendas do OpenSubtitles) calculado pelo PC: a TV não lê faixas de outra origem (CORS)",
     re.compile(r'(async function [\w$]+\(([\w$]+),[\w$]+=\{\}\)\{)(?=let [\w$]+=String\(\2\|\|""\)\.trim\(\),[\w$]+;'
                r'try\{[\w$]+=new URL\([\w$]+\)\}catch\([\w$]+\)\{return null\}return [\w$]+\.protocol!=="http:")'),
     r'\1if(window.__orHash){let __orH=await window.__orHash(\2);if(__orH)return __orH}'),
    # - Request headers: an addon stream can ask for headers (behaviorHints.proxyHeaders: Referer, Origin, a
    #   User-Agent…). Tizen/webOS hand them to AVPlay or Nuvio's local proxy service; on platform "browser" they were
    #   dropped and such sources answered 403 (TV 2026-12-14). plataforma.js reads them here and the PC sends them.
    ("cabeçalhos pedidos pela fonte em window.__orCab (o PC os envia à origem)",
     re.compile(r'this\.currentPlaybackUrl=([\w$]+),this\.currentPlaybackHeaders=([\w$]+)\(\{\},([\w$]+)\|\|\{\}\)'),
     r'\g<0>,window.__orCab={u:\1,h:this.currentPlaybackHeaders}'),
    ("a tela de fontes do Nuvio em window.__orStream (guarda de foco e diagnóstico)",
     re.compile(r'syncStreamVirtualization\(([\w$]+)=null,\{force:([\w$]+)=!1\}=\{\}\)\{'),
     r'syncStreamVirtualization(\1=null,{force:\2=!1}={}){window.__orStream=this;'),
    ("foco na lista de fontes virtualizada",
     re.compile(r'let ([\w$]+)=this\.focusedElement,([\w$]+)=\1&&([\w$]+)\.contains\(\1\)\?String\(\(\(([\w$]+)=\1\.dataset\)==null\?void 0:\4\.cardAction\)\|\|"play"\):""(?=,)'),
     r'let \1=this.focusedElement,\2=\1&&\3.contains(\1)?String(((\4=\1.dataset)==null?void 0:\4.cardAction)||"play")'
     r':(this.focusState&&this.focusState.zone==="card"?String(this.focusState.action||"play"):"")'),
]


# Nuvio's JS files CORRECOES_JS applies to, relative to the app's folder: since 1.6.5 the player (subtitle hash,
# stall guard, __orPlayer) is a lazy chunk loaded on the first playback.
ARQUIVOS_JS = ("app.bundle.js", "chunks/player.js")


def js_tv(caminho, log=print):
    """A JS file of ARQUIVOS_JS with CORRECOES_JS applied (cached by mtime); a fix found in none of them is logged."""
    raiz = caminho.parent.parent if caminho.parent.name == "chunks" else caminho.parent
    juntos = [raiz / a for a in ARQUIVOS_JS if raiz / a != caminho]
    return PACOTE.corrigido(caminho, CORRECOES_JS, log, juntos)


def servir(alvo, log=print):
    """The bytes to serve for a file of the installed app, when OpenRange changes it (else None): portal.py."""
    if alvo.suffix == ".css":
        return css_tv(alvo)                   # grids for Chromium 56
    if alvo.name == "app.bundle.js" or (alvo.name == "player.js" and alvo.parent.name == "chunks"):
        return js_tv(alvo, log)               # bug fixes (CORRECOES_JS), see ARQUIVOS_JS
    return None


if __name__ == "__main__":
    PACOTE.main(sys.argv[1:])

#!/usr/bin/env python3
"""saimo.py — SaimoTV on OpenRange (M4.7): the official SaimoTV TV app with an OpenRange platform layer.

SaimoTV (https://saimo-tv.com.br) is a free player for the user's own M3U/Xtream lists, Stremio addons + debrid and
radios. Its website is a React app in ES modules, which this TV's Chrome 56 can't run; its Samsung/LG TV edition is a
separate app built for old engines (one ES5 script, saimo-tv.js, laid out at 1920x1080 and zoomed to the screen),
published as SaimoTV-Samsung.wgt in every release of https://github.com/SaimoTV/saimo-downloads. OpenRange runs that
official build (tools/pacote_tv.py) with a thin layer for this TV:

  - this PC downloads the latest release's Samsung package, checks it against the SHA-256 GitHub publishes, and
    unpacks it (no config.xml/signatures) into apps-repos/saimotv/;
  - tools/portal.py serves it at http://saimotv.apps.openrange.lan/ (its own origin), with www/saimo/ laid over it:
    our index.html and openrange/plataforma.js (exit → launcher, the TV's UTC clock in the PC's time zone, errors to
    the PC log, no MediaSource so hls.js never runs, videos through the PC). Notes: docs/saimo.md;
  - saimo-tv.js is served with CORRECOES_JS below;
  - the app joins config/apps-proprios.json as a repository app (slug "saimotv"): the control panel installs it
    ("Repositórios de apps" → SaimoTV, or the repository's link), updates it, rolls it back or removes it.

  python3 tools/saimo.py instalar        (also: python3 tools/repos.py adicionar https://github.com/SaimoTV/saimo-downloads)
OPENRANGE_SAIMO_API=http://127.0.0.1:PORT → release JSON + package from there (simulation gate).
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import repos  # noqa: E402
from pacote_tv import Pacote  # noqa: E402

PACOTE = Pacote("saimotv", "SaimoTV/saimo-downloads", "SaimoTV", re.compile(r"^SaimoTV-Samsung\.wgt$"),
                exigidos=("saimo-tv.js",), cor="#316dca", api_env="OPENRANGE_SAIMO_API",
                descricao="SaimoTV {versao} (app oficial para TV): suas listas M3U/Xtream, addons Stremio + debrid, rádios.",
                fora=("config.xml", "author-signature.xml", "signature"))   # its index.html stays: servir() compares
SLUG, REPO, URL_REPO, NOME = PACOTE.slug, PACOTE.repo, PACOTE.url_repo, PACOTE.nome
SOBREPOSICAO = repos.RAIZ / "www" / "saimo"
ultimo_release, manifesto, instalar = PACOTE.ultimo_release, PACOTE.manifesto, PACOTE.instalar

# Fixes inside saimo-tv.js, applied as it is served (pattern-matched: a release where one no longer matches is served
# without it and the portal log says "AVISO SaimoTV"). Each: (name, regex, replacement). window.__OPENRANGE__ is set
# by our index.html before the app runs.
CORRECOES_JS = [
    # - Player: off Tizen (AVPlay) and webOS, SaimoTV picks its hls.js player (MSE, which stutters and stalls on this
    #   TV). Its webOS player plays every source in the native <video src> and only falls back to hls.js where MSE
    #   exists (plataforma.js hides it), and reads the file's audio/text tracks: that one on OpenRange.
    ("player nativo da TV (o do webOS: <video src>), nunca hls.js",
     re.compile(r'([\w$]+)\.isWebOS\?\(console\.info\("\[SaimoTV\] Usando player acelerado LG webOS"\)'),
     r'(\1.isWebOS||window.__OPENRANGE__)?(console.info("[SaimoTV] Usando player acelerado LG webOS")'),
    # - Leaving: on platform "browser" exitApp() only logs ("Simulador"); window.close() → launcher (plataforma.js).
    ("sair do app volta ao launcher do OpenRange",
     re.compile(r'console\.log\("\[SaimoTV\] Sair do app \(Simulador\)"\)'),
     r'window.close()'),
    # - Request headers: an M3U channel or addon stream may name some (#EXTVLCOPT http-user-agent/http-referrer →
    #   the source's userAgent/referer; an addon's proxyHeaders → headers); a <video> can't send them, so the native player leaves them in window.__orCab and
    #   plataforma.js has the PC send them (/openrange/video?…&h=, as for Nuvio). l: a live channel (passed through
    #   as it comes; without headers it goes straight to the source, never through the PC).
    ("cabeçalhos da fonte em window.__orCab (o PC os envia à origem)",
     re.compile(r'(this\.triedNative=!0,this\.handlingFailure=!1,)(this\.video\.src=([\w$]+)\.url)'),
     r'\1window.__orCab={u:\3.url,h:\3.headers,r:\3.referer,a:\3.userAgent,l:!!\3.isLive},\2'),
    # - SaimoTV drops every channel source that needs a Referer ("soOQueATvAbre": a TV can't send one); here the PC
    #   sends it, so all of them stay.
    ("canais que pedem Referer ficam na lista (o PC envia o Referer)",
     re.compile(r'(key:"soOQueATvAbre",value:function soOQueATvAbre\(([\w$]+)\)\{)'),
     r'\1if(window.__OPENRANGE__)return \2;'),
    # - Saimo Connect (the phone app as remote control and keyboard, over the local network) is on for Tizen/webOS
    #   and off in a browser unless ?saimoConnect: on, as on a TV. Typing list URLs from the phone beats the TV's
    #   own on-screen keyboard.
    ("Saimo Connect (controle e teclado pelo celular) ligado, como nas TVs",
     re.compile(r'if\(!([\w$]+)\.isWebOS&&!\1\.isTizen&&!new URLSearchParams\(location\.search\)\.has\(([\w$]+)\)\)return;'),
     r'if(!\1.isWebOS&&!\1.isTizen&&!window.__OPENRANGE__&&!new URLSearchParams(location.search).has(\2))return;'),
    # - Account API (conta.saimo-tv.com.br): we serve the app from an HTTP origin, so the browser attaches
    #   Origin: saimotv.apps.openrange.lan, which Saimo's account API refuses (403 "origem"). A real Samsung TV
    #   widget sends no Origin and is accepted, so the base is pointed at our same-origin path /openrange/conta,
    #   which the PC relays to conta.saimo-tv.com.br with no Origin (portal.py conta()), for the user's own account.
    ("API de conta pelo PC (sem Origin, como numa TV Samsung real)",
     re.compile(r'"https://conta\.saimo-tv\.com\.br"'),
     r'"/openrange/conta"'),
]


def js_tv(caminho, log=print):
    """saimo-tv.js with CORRECOES_JS applied (cached by mtime); a fix that no longer matches is logged."""
    return PACOTE.corrigido(caminho, CORRECOES_JS, log)


_marcacao = {}


def _ids(html):
    return sorted(set(re.findall(r'id="([^"]+)"', html.split("<body", 1)[-1])))


def servir(alvo, log=print):
    """The bytes to serve for a file of the installed app, when OpenRange changes it (else None): portal.py."""
    if alvo.name == "saimo-tv.js":
        return js_tv(alvo, log)
    if alvo.resolve() == (SOBREPOSICAO / "index.html").resolve():   # ours replaces the package's: same body (the app looks it up)
        do_pacote = repos.PASTA / SLUG / "index.html"
        try:
            chave = do_pacote.stat().st_mtime_ns
            if _marcacao.get("chave") != chave:
                _marcacao["chave"] = chave
                pacote, nosso = _ids(do_pacote.read_text(errors="replace")), _ids(alvo.read_text(errors="replace"))
                if pacote != nosso:
                    log(f"AVISO SaimoTV: o index.html do pacote mudou (ids {pacote}, o nosso tem {nosso}): www/saimo/index.html")
        except OSError:
            pass
    return None


if __name__ == "__main__":
    PACOTE.main(sys.argv[1:])

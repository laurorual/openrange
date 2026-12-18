"""crunchyroll.py — the PC side of the native Crunchyroll TV app (www/crunchyroll/, M4.8; docs/crunchyroll.md).

The TV draws its own screens; their data comes from Crunchyroll's web API, called by the PC's logged-in Firefox
(tools/navegador.py) in its Crunchyroll tab (extension: sites.js `crunchyroll.api`). Playback is the site's own
player in that tab, shown on the TV as the existing live capture (/api/nav/video).

- GET  /api/cr/estado?espera=&desde=   the engine (Firefox, credentials, login) for the TV, long-polled; keeps
                                       Firefox alive while the app is open
- GET  /api/cr/api?p=/content/v2/…     a read from the API (whitelist; `{conta}` is filled in the tab; cached)
- POST /api/cr/api {m, p, corpo}       a write (watchlist / Crunchylist items / language preferences only)
- POST /api/cr/perfil {id}             switch profile (API and site; the cache is dropped)
- POST /api/cr/tocar {id, t}           the tab opens the episode (`t` = start time, else the profile's playhead)
- POST /api/cr/fluir                   before the TV unloads its player: the live stream flows again (no pause cut)
- POST /api/cr/parar                   after: the page's video stops and the tab is parked on a tiny page
Never sent to the TV: the token, the account id, e-mail and username. Logs carry paths without query strings."""
import json
import re
import threading
import time
import urllib.parse

import navegador
from navegador import NAV, _json

BASE = "https://www.crunchyroll.com"
INICIO = BASE + "/pt-br/discover"           # the site's app: its token request teaches the extension the credentials
PARQUE = BASE + "/robots.txt"               # where the tab waits: no script of the site's running on the PC
LOCALE = "pt-BR"

LEITURA = re.compile(r"^/(content/v2/[A-Za-z0-9_{}./,-]+|accounts/v1/me(/multiprofile|/profile)?)$")
ESCRITA = [("POST", re.compile(r"^/content/v2/\{conta\}/watchlist$")),
           ("DELETE", re.compile(r"^/content/v2/\{conta\}/watchlist/[A-Z0-9]+$")),
           ("POST", re.compile(r"^/content/v2/\{conta\}/custom-lists/[0-9a-f-]+$")),
           ("DELETE", re.compile(r"^/content/v2/\{conta\}/custom-lists/[0-9a-f-]+/[0-9a-f-]+$")),
           ("PATCH", re.compile(r"^/accounts/v1/me/profile$"))]
# seconds an answer is reused; the rest (history, watchlist, playheads, profiles…) is always fresh
TTL = [(re.compile(r"^/content/v2/cms/"), 3600),
       (re.compile(r"^/content/v2/discover/(browse|categories|seasonal_tags|search)\b"), 300),
       (re.compile(r"^/content/v2/discover/[^/]+/(home_feed|recommendations|similar_to)\b"), 300)]
PRIVADOS = ("email", "username", "phone")
TEMPO_API = 15


def _log(m):
    navegador._base["log"](f"crunchyroll: {m}")


class Motor:
    """The Firefox tab as the app's API engine: started, on Crunchyroll, with credentials."""

    def __init__(self):
        self.cache = {}                     # path → (time, status, body)
        self.conta = ""                     # the account id (told by the tab; written as {conta} for the TV)
        self.lock = threading.Lock()
        self.inicio = threading.Lock()
        self.estado = "parado"              # parado | abrindo | pronto | sem-login | erro
        self.erro = ""
        self.versao = 0
        self.mudou = threading.Condition()

    def _mudar(self, estado, erro=""):
        with self.mudou:
            if (estado, erro) != (self.estado, self.erro):
                self.estado, self.erro = estado, erro
                self.versao += 1
                _log(f"motor {estado}{': ' + erro if erro else ''}")
            self.mudou.notify_all()

    def _na_aba(self):
        url = NAV.estado.get("url", "")
        return urllib.parse.urlsplit(url).netloc.endswith("crunchyroll.com")

    def _esperar_aba(self, s=20):
        fim = time.time() + s
        while time.time() < fim:
            if self._na_aba() and NAV.estado.get("titulo") is not None:
                return True
            time.sleep(0.2)
        return False

    def pronto(self):
        return self.estado == "pronto" and NAV.fase == "pronto" and self._na_aba()

    def garantir(self):
        """Firefox up and its tab on Crunchyroll (a tiny page when it already has credentials)."""
        NAV.visto = time.time()
        with self.inicio:
            if self.pronto():
                return True
            self._mudar("abrindo")
            NAV.site_url, NAV.aberto_em = INICIO, time.time()
            if not NAV.garantir():
                self._mudar("erro", NAV.erro or "o navegador do PC não abriu")
                return False
            if not self._na_aba():
                NAV.comando({"tipo": "abrir", "url": PARQUE})
                self._esperar_aba()
            r = self._chamar("GET", "/accounts/v1/me/profile")
            if r.get("erro") == "sem-credencial":
                # first time on this profile: the site's own app teaches the extension its token request
                NAV.comando({"tipo": "abrir", "url": INICIO})
                fim = time.time() + 30
                while time.time() < fim:
                    time.sleep(1)
                    r = self._chamar("GET", "/accounts/v1/me/profile")
                    if r.get("erro") != "sem-credencial":
                        break
                NAV.comando({"tipo": "abrir", "url": PARQUE})
            if r.get("erro") == "sem-login" or r.get("status") in (401, 403):
                self._mudar("sem-login")
                return False
            if r.get("status") != 200:
                self._mudar("erro", r.get("erro") or f"HTTP {r.get('status')}")
                return False
            self._mudar("pronto")
            return True

    def _chamar(self, metodo, caminho, corpo=None):
        cmd = {"tipo": "cr-api", "metodo": metodo, "caminho": caminho}
        if corpo is not None:
            cmd["corpo"] = corpo
        r = NAV.resultado(NAV.comando(cmd), TEMPO_API)
        return r if isinstance(r, dict) else {"status": 0, "erro": "a aba do PC não respondeu"}

    def api(self, metodo, caminho, corpo=None):
        """(status, body bytes) of one API call, cached reads."""
        NAV.visto = time.time()
        caminho = _com_locale(caminho)
        ttl = next((t for re_, t in TTL if re_.match(caminho.split("?")[0])), 0) if metodo == "GET" else 0
        if ttl:
            with self.lock:
                c = self.cache.get(caminho)
            if c and time.time() - c[0] < ttl:
                return c[1], c[2]
        if not self.pronto() and not self.garantir():
            return 503, json.dumps({"erro": self.estado, "detalhe": self.erro}).encode()
        r = self._chamar(metodo, caminho, corpo)
        for _ in range(3):
            # the tab was navigating (playing an episode, parking): its fetch died with the page; reads only
            if metodo != "GET" or not re.search(r"NetworkError|Failed to fetch|Receiving end", str(r.get("erro"))):
                break
            time.sleep(1.5)
            r = self._chamar(metodo, caminho, corpo)
        if r.get("erro") in ("sem-credencial", "fora do site") and self.garantir():
            r = self._chamar(metodo, caminho, corpo)
        if r.get("erro") == "sem-login":
            self._mudar("sem-login")
        status = r.get("status") or 502
        corpo_r = _limpo(r.get("corpo") or "") if status < 400 else json.dumps({"erro": r.get("erro") or f"HTTP {status}"})
        if isinstance(r.get("conta"), str) and len(r["conta"]) > 8:
            self.conta = r["conta"]
        if self.conta:
            corpo_r = corpo_r.replace(self.conta, "{conta}")      # links and the main profile's id: the TV keeps {conta}
        if status >= 400 or r.get("erro"):
            _log(f"{metodo} {caminho.split('?')[0]} → {status} {r.get('erro') or ''}".rstrip())
        dados = corpo_r.encode()
        with self.lock:
            if ttl and status == 200:
                self.cache[caminho] = (time.time(), status, dados)
                if len(self.cache) > 400:
                    self.cache.pop(next(iter(self.cache)))
            if metodo != "GET":
                self.cache.clear()             # a write changes lists: no stale answers after it
        return status, dados

    def perfil(self, pid):
        if pid == "{conta}":
            pid = self.conta                   # the main profile's id is the account's
        r = NAV.resultado(NAV.comando({"tipo": "cr-perfil", "perfil": pid}), TEMPO_API)
        with self.lock:
            self.cache.clear()
        ok = isinstance(r, dict) and r.get("ok")
        _log("perfil trocado" if ok else f"troca de perfil falhou: {r}")
        return ok

    def tocar(self, eid, t=None):
        if not self.garantir():
            return False
        url = f"{BASE}/pt-br/watch/{eid}" + (f"?t={int(t)}" if t is not None else "")
        NAV.site_url = url
        NAV.comando({"tipo": "abrir", "url": url})
        _log(f"tocar {eid}" + (f" a partir de {int(t)} s" if t is not None else ""))
        return True

    def parar(self):
        NAV.comando({"tipo": "pausar"})
        NAV.comando({"tipo": "abrir", "url": PARQUE})
        NAV.site_url = INICIO

    def estado_tv(self, desde, espera):
        NAV.visto = time.time()
        if not self.pronto() and not self.inicio.locked() and self.estado != "sem-login":
            threading.Thread(target=self.garantir, daemon=True).start()
        fim = time.time() + espera
        with self.mudou:
            while self.versao <= desde and time.time() < fim:
                self.mudou.wait(fim - time.time())
            return {"versao": self.versao, "estado": self.estado, "erro": self.erro}


def _com_locale(caminho):
    if caminho.startswith("/content/") and "locale=" not in caminho:
        caminho += ("&" if "?" in caminho else "?") + "locale=" + LOCALE
    return caminho


def _limpo(texto):
    """The answer without personal fields the TV never needs."""
    if not any(f'"{k}"' in texto for k in PRIVADOS):
        return texto
    try:
        d = json.loads(texto)
    except ValueError:
        return texto

    def tirar(o):
        if isinstance(o, dict):
            for k in PRIVADOS:
                o.pop(k, None)
            for v in o.values():
                tirar(v)
        elif isinstance(o, list):
            for v in o:
                tirar(v)
    tirar(d)
    return json.dumps(d, ensure_ascii=False)


MOTOR = Motor()


def _responder(h, status, dados):
    navegador.conversao._simples(h, status, dados, "application/json; charset=utf-8")


def get(h, caminho, q):
    um = lambda k, d="": q.get(k, [d])[0]
    if caminho == "/api/cr/estado":
        try:
            desde, espera = int(um("desde", "0") or 0), min(float(um("espera", "20") or 0), 25)
        except ValueError:
            desde, espera = 0, 0
        return _json(h, MOTOR.estado_tv(desde, espera))
    if caminho == "/api/cr/api":
        p = um("p")
        if not LEITURA.match(p.split("?")[0]) or ".." in p or "#" in p:
            return _json(h, {"erro": "caminho não permitido"}, 403)
        return _responder(h, *MOTOR.api("GET", p))
    return _json(h, {"erro": "não encontrado"}, 404)


def post(h, caminho, corpo):
    try:
        d = json.loads(corpo or b"{}")
    except ValueError:
        return _json(h, {"erro": "json inválido"}, 400)
    if not isinstance(d, dict):
        return _json(h, {"erro": "json inválido"}, 400)
    NAV.visto = time.time()
    if caminho == "/api/cr/api":
        m, p = str(d.get("m", "")).upper(), str(d.get("p", ""))
        if ".." in p or not any(m == mm and r.match(p.split("?")[0]) for mm, r in ESCRITA):
            return _json(h, {"erro": "escrita não permitida"}, 403)
        return _responder(h, *MOTOR.api(m, p, d.get("corpo")))
    if caminho == "/api/cr/perfil":
        pid = str(d.get("id", ""))
        if not re.fullmatch(r"[0-9a-f-]{36}|\{conta\}", pid):
            return _json(h, {"erro": "perfil inválido"}, 400)
        return _json(h, {"ok": MOTOR.perfil(pid)})
    if caminho == "/api/cr/tocar":
        eid = str(d.get("id", ""))
        t = d.get("t")
        if not re.fullmatch(r"[A-Z0-9]{6,20}", eid) or (t is not None and not isinstance(t, (int, float))):
            return _json(h, {"erro": "episódio inválido"}, 400)
        return _json(h, {"ok": MOTOR.tocar(eid, t)})
    if caminho == "/api/cr/fluir":
        NAV.fluir()
        return _json(h, {"ok": True})
    if caminho == "/api/cr/parar":
        MOTOR.parar()
        return _json(h, {"ok": True})
    return _json(h, {"erro": "não encontrado"}, 404)

#!/usr/bin/env python3
"""crunchyroll.py (sim) — the native Crunchyroll app's PC side (tools/crunchyroll.py) with a fake extension that
answers the `cr-api` commands from the recorded fixtures (tools/sim/fixtures/crunchyroll/). No Firefox, no network.
Checks: reads go through the whitelist (writes too, only the allowed ones), `{conta}` stays for the tab to fill,
locale added, personal fields stripped, the account id never reaches the TV, cache by TTL and dropped by a write,
"no credentials" opens the site's app once and retries, "no login" is reported, tocar/fluir/parar/perfil reach the
browser."""
import io
import json
import re
import sys
import threading
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(RAIZ / "tools"))
FIX = RAIZ / "tools" / "sim" / "fixtures" / "crunchyroll"
CONTA = "00000000-0000-4000-8000-0000000000aa"      # the fake account id (must never reach the TV)
falhas = 0


def ok(c, m):
    global falhas
    print(("  ok  " if c else "  ERRO ") + m, flush=True)
    if not c:
        falhas += 1


import navegador  # noqa: E402
import crunchyroll  # noqa: E402

navegador.configurar(0, log=lambda m: None)
NAV = navegador.NAV


class Ext:
    """The fake extension: commands are answered at once, as the tab would."""

    def __init__(self):
        self.cmds, self.chamadas = [], []
        self.credencial, self.login = True, True
        self.respostas = {}
        for f in FIX.glob("*.json"):
            d = json.loads(f.read_text())
            caminho = d["caminho"].replace("&n=", "&n=").split("?")[0]
            self.respostas[caminho] = json.dumps(d["corpo"]).replace("00000000-0000-4000-8000-000000000001", CONTA)
        self.respostas["/accounts/v1/me/profile"] = json.dumps({"email": "x@y.z", "username": "u", "profile_name": "P",
                                                                 "preferred_content_audio_language": "ja-JP"})

    def comando(self, cmd):
        cid = len(self.cmds) + 1
        self.cmds.append(dict(cmd, id=cid))
        return cid

    def resultado(self, cid, espera=10):
        c = self.cmds[cid - 1]
        if c["tipo"] == "cr-perfil":
            return {"ok": True}
        if c["tipo"] != "cr-api":
            return {"ok": True}
        self.chamadas.append((c["metodo"], c["caminho"]))
        if not self.credencial:
            return {"status": 0, "erro": "sem-credencial"}
        if not self.login:
            return {"status": 0, "erro": "sem-login"}
        if c["metodo"] != "GET":
            return {"status": 204, "corpo": ""}
        base = c["caminho"].split("?")[0]
        corpo = self.respostas.get(base)
        return {"status": 200, "corpo": corpo, "conta": CONTA} if corpo else {"status": 404, "corpo": "{}"}


class H:
    """A request handler as tools/portal.py's, recording the answer."""

    def __init__(self):
        self.command, self.wfile, self.status, self.cab = "GET", io.BytesIO(), 0, {}
        self.client_address = ("192.168.15.70", 1)

    def send_response(self, s): self.status = s
    def send_header(self, k, v): self.cab[k] = v
    def end_headers(self): pass

    def json(self):
        return json.loads(self.wfile.getvalue() or b"null")


def get(caminho, **q):
    h = H()
    crunchyroll.get(h, caminho, {k: [str(v)] for k, v in q.items()})
    return h


def post(caminho, corpo):
    h = H()
    h.command = "POST"
    crunchyroll.post(h, caminho, json.dumps(corpo).encode())
    return h


def main():
    ext = Ext()
    NAV.comando, NAV.resultado = ext.comando, ext.resultado
    NAV.garantir = lambda: True
    NAV.fase = "pronto"
    NAV.estado = {"url": "https://www.crunchyroll.com/robots.txt", "titulo": ""}
    M = crunchyroll.MOTOR

    print("== motor")
    e = get("/api/cr/estado", espera=3, desde=0).json()
    time.sleep(0.3)
    e = get("/api/cr/estado", espera=0, desde=0).json()
    ok(e["estado"] == "pronto", f"o motor fica pronto com o Firefox na aba do Crunchyroll ({e})")

    print("== leituras")
    h = get("/api/cr/api", p="/content/v2/discover/{conta}/home_feed?n=16")
    d = h.json()
    ok(h.status == 200 and d["data"][0]["resource_type"] == "hero_carousel", f"home_feed chega à TV ({h.status})")
    ok(ext.chamadas[-1][1].startswith("/content/v2/discover/{conta}/home_feed?") and "locale=pt-BR" in ext.chamadas[-1][1],
       f"{{conta}} fica para a aba preencher e o locale é acrescentado ({ext.chamadas[-1][1]})")
    tudo = b""
    for p in ("/content/v2/discover/{conta}/history?n=6", "/accounts/v1/me/multiprofile", "/accounts/v1/me/profile",
              "/content/v2/{conta}/custom-lists"):
        h = get("/api/cr/api", p=p)
        tudo += h.wfile.getvalue()
    perfil = get("/api/cr/api", p="/accounts/v1/me/profile").json()
    ok("email" not in perfil and "username" not in perfil and perfil.get("profile_name") == "P",
       f"e-mail e usuário tirados das respostas ({sorted(perfil)})")
    for p in ("/auth/v1/token", "/content/v2/../auth/v1/token", "/accounts/v1/me/credentials", "https://evil/x"):
        h = get("/api/cr/api", p=p)
        ok(h.status == 403, f"leitura fora da lista recusada: {p} ({h.status})")

    print("== cache")
    n = len(ext.chamadas)
    get("/api/cr/api", p="/content/v2/cms/series/GVDHX8DM5")
    get("/api/cr/api", p="/content/v2/cms/series/GVDHX8DM5")
    ok(len(ext.chamadas) == n + 1, f"cms repetido vem do cache ({len(ext.chamadas) - n} chamada)")
    get("/api/cr/api", p="/content/v2/discover/{conta}/history?n=6")
    get("/api/cr/api", p="/content/v2/discover/{conta}/history?n=6")
    ok(len(ext.chamadas) == n + 3, "histórico nunca vem do cache")
    h = post("/api/cr/api", {"m": "POST", "p": "/content/v2/{conta}/watchlist", "corpo": {"content_id": "GVDHX8DM5"}})
    ok(h.status == 204, f"escrita permitida: adicionar à Lista ({h.status})")
    get("/api/cr/api", p="/content/v2/cms/series/GVDHX8DM5")
    ok(len(ext.chamadas) == n + 5, "uma escrita esvazia o cache")
    for m, p in (("POST", "/content/v2/{conta}/playheads"), ("DELETE", "/accounts/v1/me/profile"),
                 ("PATCH", "/accounts/v1/me/multiprofile"), ("DELETE", "/content/v2/{conta}/watchlist/../x")):
        h = post("/api/cr/api", {"m": m, "p": p})
        ok(h.status == 403, f"escrita fora da lista recusada: {m} {p} ({h.status})")

    print("== conta nunca na TV")
    vistos = b""
    for p in ("/content/v2/discover/{conta}/history?n=6", "/content/v2/discover/{conta}/watchlist?n=6",
              "/content/v2/{conta}/custom-lists", "/content/v2/discover/{conta}/home_feed?n=16"):
        vistos += get("/api/cr/api", p=p).wfile.getvalue()
    vistos += get("/api/cr/estado", espera=0).wfile.getvalue()
    vistos += get("/api/cr/api", p="/accounts/v1/me/multiprofile").wfile.getvalue()
    ok(CONTA.encode() not in vistos and b"{conta}" in vistos,
       "o id da conta não chega à TV: links do início e o perfil principal vêm como {conta}")

    print("== credenciais e login")
    ext.credencial = False
    abertos = []
    original = ext.comando

    def comando(cmd):
        if cmd.get("tipo") == "abrir":
            abertos.append(cmd["url"])
            if cmd["url"] == crunchyroll.INICIO:
                threading.Timer(0.5, lambda: setattr(ext, "credencial", True)).start()
        return original(cmd)
    ext.comando = NAV.comando = comando
    M.estado = "parado"
    h = get("/api/cr/api", p="/content/v2/discover/{conta}/history?n=6")
    ok(h.status == 200 and crunchyroll.INICIO in abertos and abertos[-1] == crunchyroll.PARQUE,
       f"sem credencial: abre o app do site uma vez, aprende e estaciona a aba ({h.status}, {abertos})")
    ext.login = False
    M.estado = "parado"
    h = get("/api/cr/api", p="/content/v2/discover/{conta}/history?n=6")
    e = get("/api/cr/estado", espera=0).json()
    ok(h.status == 503 and e["estado"] == "sem-login", f"sem login: a TV sabe ({h.status}, {e['estado']})")
    ext.login = True
    M.estado = "parado"

    print("== reprodução e perfil")
    ext.cmds.clear()
    h = post("/api/cr/tocar", {"id": "GE00384238JAJP", "t": 0})
    ok(h.json().get("ok") and any(c.get("url") == "https://www.crunchyroll.com/pt-br/watch/GE00384238JAJP?t=0" for c in ext.cmds),
       "tocar abre a página do episódio (com ?t=)")
    ok(post("/api/cr/tocar", {"id": "x;rm"}).status == 400, "episódio inválido recusado")
    NAV.v_pausado = True
    NAV._pausa = lambda p: setattr(NAV, "cortou", p)
    post("/api/cr/fluir", {})
    ok(NAV.v_pausado is False and getattr(NAV, "cortou", None) is False and NAV.v_fluir_ate > time.time() + 20,
       "fluir fecha o corte de pausa aberto e não deixa abrir outro por 30 s")
    ext.cmds.clear()
    post("/api/cr/parar", {})
    ok([c["tipo"] for c in ext.cmds] == ["pausar", "abrir"] and ext.cmds[1]["url"] == crunchyroll.PARQUE,
       "parar pausa o vídeo da página e estaciona a aba")
    get("/api/cr/api", p="/content/v2/cms/series/GVDHX8DM5")
    n = len(ext.chamadas)
    h = post("/api/cr/perfil", {"id": "{conta}"})
    trocas = [c for c in ext.cmds if c["tipo"] == "cr-perfil"]
    ok(trocas and trocas[-1]["perfil"] == CONTA, "{conta} volta a ser o id do perfil principal ao trocar")
    get("/api/cr/api", p="/content/v2/cms/series/GVDHX8DM5")
    ok(h.json().get("ok") and len(ext.chamadas) == n + 1, "troca de perfil chega ao navegador e esvazia o cache")
    ok(post("/api/cr/perfil", {"id": "../x"}).status == 400, "perfil inválido recusado")

    print("crunchyroll ok" if not falhas else f"{falhas} ERRO(S)")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())

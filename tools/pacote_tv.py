#!/usr/bin/env python3
"""pacote_tv.py — official TV apps installed from a GitHub release's Samsung Tizen package (.wgt, a zip).

Some apps publish a TV edition built for old engines (Chromium 56 is this TV's): rather than rewriting them, OpenRange
runs that official build with a platform layer of its own (www/<app>/, laid over the package; ours wins). Used by
tools/nuvio.py (Nuvio TV) and tools/saimo.py (SaimoTV). For each, a Pacote:
  - reads the repository's latest release and picks the package asset by name, checks it against the SHA-256 GitHub
    publishes for it, and unpacks the web app (minus the Tizen-only files) into apps-repos/<slug>/ through
    repos.instalar_pasta (the installed version is kept for rollback; repos.py's "Atualizar"/"Restaurar" work);
  - serves the app's main script with regex fixes applied (cached by mtime): a fix that no longer matches a new
    release is logged as "AVISO <app>" and the file is served without it.
The app is registered in repos.OFICIAIS: adding its repository's link in the control panel installs the package.
"""
import hashlib
import io
import os
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request
import json
import zipfile
from pathlib import Path, PurePosixPath

sys.path.insert(0, str(Path(__file__).resolve().parent))
import repos  # noqa: E402

MAX_PACOTE = 80 * 1024 * 1024
MAX_EXTRAIDO = 300 * 1024 * 1024
# Tizen-only parts of a package: our index.html replaces theirs; config.xml, signatures and services need Tizen
FORA_TIZEN = ("index.html", "config.xml", "author-signature.xml", "signature")


class Pacote:
    def __init__(self, slug, repo, nome, re_pacote, exigidos, descricao, cor, api_env, fora=FORA_TIZEN,
                 icone="icon.png"):
        self.slug, self.repo, self.nome, self.re_pacote = slug, repo, nome, re_pacote
        self.exigidos, self.descricao, self.cor, self.fora, self.icone = exigidos, descricao, cor, fora, icone
        self.url_repo = f"https://github.com/{repo}"
        self.api = os.environ.get(api_env, "https://api.github.com")
        self._cache = {}

    def _json(self, url):
        req = urllib.request.Request(url, headers={"User-Agent": "OpenRange", "Accept": "application/vnd.github+json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            raise repos.Erro(f"o GitHub respondeu {e.code} ao procurar o último {self.nome}") from None
        except (urllib.error.URLError, OSError, ValueError) as e:
            raise repos.Erro(f"não consegui consultar o GitHub: {getattr(e, 'reason', e)}") from None

    def ultimo_release(self):
        """(version = the release's tag, asset url, sha256 or '') of the latest release's package."""
        rel = self._json(f"{self.api}/repos/{self.repo}/releases/latest")
        for a in rel.get("assets", []):
            if self.re_pacote.match(a.get("name", "")):
                digest = str(a.get("digest") or "")
                return (str(rel.get("tag_name", "?")), a["browser_download_url"],
                        digest[7:] if digest.startswith("sha256:") else "")
        raise repos.Erro(f"o último release do {self.nome} não tem o pacote para TV (.wgt)")

    def baixar(self, url, sha256):
        req = urllib.request.Request(url, headers={"User-Agent": "OpenRange"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                dados = r.read(MAX_PACOTE + 1)
        except (urllib.error.URLError, OSError) as e:
            raise repos.Erro(f"não consegui baixar o {self.nome}: {getattr(e, 'reason', e)}") from None
        if len(dados) > MAX_PACOTE:
            raise repos.Erro(f"pacote do {self.nome} grande demais")
        if sha256 and hashlib.sha256(dados).hexdigest() != sha256.lower():
            raise repos.Erro("o pacote baixado não confere com o SHA-256 publicado no GitHub")
        return dados

    def extrair(self, dados, destino):
        try:
            z = zipfile.ZipFile(io.BytesIO(dados))
        except zipfile.BadZipFile:
            raise repos.Erro(f"o pacote do {self.nome} não é um zip válido") from None
        total = 0
        with z:
            for info in z.infolist():
                nome = info.filename
                partes = PurePosixPath(nome).parts
                if info.is_dir() or not partes or nome.startswith(self.fora) or nome in self.fora:
                    continue
                if nome.startswith("/") or any(p in ("..", "") for p in partes) or \
                        (info.external_attr >> 16) & 0o170000 == 0o120000:
                    raise repos.Erro(f"o pacote do {self.nome} tem caminhos inválidos")
                total += info.file_size
                if total > MAX_EXTRAIDO:
                    raise repos.Erro(f"pacote do {self.nome} grande demais ao descompactar")
                alvo = destino.joinpath(*partes)
                alvo.parent.mkdir(parents=True, exist_ok=True)
                with z.open(info) as f, open(alvo, "wb") as saida:
                    shutil.copyfileobj(f, saida)
        if not all((destino / e).is_file() for e in self.exigidos):
            raise repos.Erro(f"o pacote do {self.nome} não tem {'/'.join(self.exigidos)} (formato mudou?)")

    def manifesto(self, versao):
        return {"name": self.nome, "apps": [{
            "id": self.slug, "name": self.nome, "folder": ".", "color": self.cor, "icon": self.icone,
            "description": self.descricao.format(versao=versao)}]}

    def instalar(self, log=print):
        """Downloads and installs the latest release; the installed one is kept for rollback (repos.instalar_pasta)."""
        versao, url, sha = self.ultimo_release()
        dados = self.baixar(url, sha)
        with repos._trava:
            repos.PASTA.mkdir(parents=True, exist_ok=True)
            tmp = Path(tempfile.mkdtemp(prefix=f".{self.slug}-", dir=repos.PASTA))
            try:
                self.extrair(dados, tmp)
                (tmp / "openrange-versao.txt").write_text(versao + "\n")
                reg = {"slug": self.slug, "url": self.url_repo, "nome": f"{self.nome} {versao} (oficial)",
                       "versao": versao, "atualizado": int(time.time())}
                n, at, rem = repos.instalar_pasta(self.slug, tmp, self.manifesto(versao), reg)
            except BaseException:
                shutil.rmtree(tmp, ignore_errors=True)
                raise
        log(f"{self.slug}: {self.nome} {versao} instalado ({len(dados) // 1024} KB, "
            f"sha256 {'conferido' if sha else 'não publicado'})")
        return {"slug": self.slug, "versao": versao, "novos": n, "atualizados": at, "removidos": rem}

    def corrigido(self, caminho, correcoes, log=print, juntos=()):
        """The file at `caminho` with `correcoes` [(name, regex, replacement)] applied once each (cached per file by
        mtime). `juntos`: the other files (paths) the same list is applied to, since a release may move code between
        them (Nuvio 1.6.5 moved its player to a lazy chunk); a fix is logged as missing only when it matches none."""
        st = caminho.stat()
        chave = (st.st_mtime_ns, st.st_size)
        feito = self._cache.get(str(caminho))
        if not feito or feito[0] != chave:
            texto = caminho.read_text(encoding="utf-8", errors="surrogateescape")
            outros = [o.read_text(encoding="utf-8", errors="surrogateescape") for o in juntos if o.is_file()]
            for nome, rx, novo in correcoes:
                texto, n = rx.subn(novo, texto, count=1)
                if not n and not any(rx.search(o) for o in outros):
                    log(f"AVISO {self.nome}: correção não aplicada ({self.nome} mudou?): {nome}")
            feito = self._cache[str(caminho)] = (chave, texto.encode("utf-8", errors="surrogateescape"))
        return feito[1]

    def main(self, argv):
        if argv == ["instalar"]:
            try:
                print(self.instalar())
            except repos.Erro as e:
                print(f"ERRO: {e}", file=sys.stderr)
                sys.exit(1)
        else:
            print(sys.modules["__main__"].__doc__)
            sys.exit(2)

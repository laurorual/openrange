#!/usr/bin/env bash
# rodar.sh — simulation gate. Runs without the TV.
#   tools/sim/rodar.sh [-v]              every BASE test (table below; seconds to ~2 min)
#   tools/sim/rodar.sh [-v] mudou [REF]  only the tests for what changed since REF (default HEAD: uncommitted work)
#                                        + untracked files. A cross-cutting file (portal, lib/tv.js…) runs every BASE
#                                        test. The privacy scan always runs. Nothing matched (docs only) → privacy only.
#   tools/sim/rodar.sh [-v] AREA…        only those areas (e.g. `painel jellyfin`); -v to rerun a failed one in full
#   tools/sim/rodar.sh [-v] [-f] tudo    BASE + TUDO tests: the local TEST Jellyfin (tools/sim/jellyfin-teste.sh,
#                                        started here if down and stopped at the end; login/pairing need
#                                        JF_USUARIO/JF_SENHA from env or ~/.cache/openrange/sim.env), web mode and
#                                        Nuvio TV and SaimoTV in Chrome 56 (podman, tools/sim/chrome56.sh). Passing with no
#                                        uncommitted code writes the gate seal cache/portao-ok, which publicar.sh
#                                        requires; if the seal already matches the code, `tudo` alone stops at once
#                                        (-f runs it anyway). `mudou tudo` / `AREA tudo` include the area's TUDO tests.
#   tools/sim/rodar.sh [-v] limpa        also: real install → remove → reinstall on clean Fedora 43 / Debian 12 /
#                                        Ubuntu 22.04 systemd containers (instalacao-limpa.sh; minutes, internet once)
#   -n                                   only list the tests the other arguments select, run nothing
# Without -v only step titles and errors are shown. Ends with "simulação ok" only if every selected test passed.
# First run installs jsdom in ~/.cache/openrange/sim (outside the project).
set -uo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
DEPS="$HOME/.cache/openrange/sim"
SELO="$RAIZ/cache/portao-ok"

# Tests: "id area block paths". block: base | tudo | limpa. paths: ERE on repo-relative paths that select the test in
# `mudou` (the test's own file in tools/sim/ always does). Add a new test here and in executar() below.
TESTES=(
  "jellyfin-sim.js      jellyfin    base  ^www/jellyfin/"
  "inicio.js            inicio      base  ^www/inicio/"
  "instalacao.sh        instalacao  base  ^(install\.sh|tools/(instalar|openrange)\.sh|tools/sim/polkit-regra\.js)$"
  "privacidade          privacidade base  ^tools/publicar\.sh$"
  "portal-loja.py       loja        base  ^tools/repos\.py$"
  "firewall.sh          firewall    base  ^tools/(firewall|sim/firewall)\.sh$"
  "painel.py            painel      base  ^(www/painel/|tools/(painel|atualizacoes|repos|config)\.py$|tools/sim/painel-ui\.js$)"
  "jfweb.py             jfweb       base  ^tools/(jfweb|jfweb_compat)\.py$"
  "mkvfiltro.py         mkv         base  ^tools/mkvfiltro\.py$"
  "conversao.py         conversao   base  ^tools/conversao\.py$"
  "controle.py          controle    base  ^(www/lib/controle\.js|tools/tvctl\.py)$"
  "navegador-tv.js      navegador   base  ^www/navegador/"
  "sites-crunchyroll.js navegador   base  ^tools/navegador_ext/"
  "navegador.py         navegador   base  ^(tools/(navegador|navctl)\.py$|tools/navegador_ext/)"
  "crunchyroll.py       crunchyroll base  ^(tools/(crunchyroll|navegador)\.py$|tools/navegador_ext/|tools/sim/fixtures/crunchyroll/)"
  "crunchyroll-tv.js    crunchyroll base  ^(www/crunchyroll/|www/navegador/pcplayer\.js$|tools/sim/cr-fixtures\.js$|tools/sim/fixtures/crunchyroll/)"
  "crunchyroll-web.js   crunchyroll tudo  ^(www/crunchyroll/|www/navegador/pcplayer\.js$|tools/sim/cr-fixtures\.js$|tools/sim/fixtures/crunchyroll/|tools/sim/chrome56)"
  "jellyfin-real.js     jellyfin    tudo  ^www/jellyfin/"
  "jellyfin-web.js      jfweb       tudo  ^(www/jellyfin/web/|tools/(jfweb|jfweb_compat)\.py$|tools/sim/chrome56)"
  "nuvio-web.js         nuvio       tudo  ^(www/nuvio/|tools/(nuvio|pacote_tv)\.py$|tools/sim/chrome56)"
  "saimo-web.js         saimo       tudo  ^(www/saimo/|tools/(saimo|pacote_tv)\.py$|tools/sim/chrome56)"
  "jellyfin-j5.js       jellyfin    tudo  ^www/jellyfin/"
  "jellyfin-par.js      jellyfin    tudo  ^(www/jellyfin/|tools/portal\.py$)"
  "instalacao-limpa.sh  limpa       limpa ^$"
)
# changing one of these can break any page or test: `mudou` runs every BASE test
TRANSVERSAL='^(tools/portal\.py|tools/dns_openrange\.py|www/lib/tv\.(js|css)|tools/sim/rodar\.sh)$'

LISTAR=0; VERBOSO=0; TUDO=0; LIMPA=0; FORCAR=0; MUDOU=0; REF=HEAD; AREAS=()
areas_validas=" $(for t in "${TESTES[@]}"; do read -r _ a _ <<<"$t"; echo "$a"; done | awk '!v[$0]++' | tr '\n' ' ')"
uso() { echo "uso: $0 [-n] [-v] [-f] [tudo] [limpa] [mudou [REF]] [ÁREA…]   áreas:$areas_validas" >&2; exit 2; }
anterior=""
for a in "$@"; do
  case "$a" in
    -n) LISTAR=1 ;; -v) VERBOSO=1 ;; -f) FORCAR=1 ;; tudo) TUDO=1 ;; limpa) LIMPA=1 ;; mudou) MUDOU=1 ;;
    *)
      if [[ $areas_validas == *" $a "* ]]; then AREAS+=("$a")
      elif [[ $anterior == mudou ]] && git -C "$RAIZ" rev-parse -q --verify "$a^{commit}" >/dev/null; then REF="$a"
      else uso; fi ;;
  esac
  anterior="$a"
done

# --- selection -------------------------------------------------------------------------------------------------
declare -A SEL=()
pulados=()
if (( MUDOU )); then
  mudados="$(cd "$RAIZ" && { git diff --name-only "$REF" --; git ls-files -o --exclude-standard; } | sort -u)"
  if echo "$mudados" | grep -qE "$TRANSVERSAL"; then
    echo "mudança transversal ($(echo "$mudados" | grep -E "$TRANSVERSAL" | tr '\n' ' ')): todos os testes base"
    echo "  (antes de publicar: rodar.sh tudo)"
    for t in "${TESTES[@]}"; do read -r id _ bloco _ <<<"$t"; [[ $bloco == base ]] && SEL[$id]=1; done
  fi
  for t in "${TESTES[@]}"; do
    read -r id _ bloco padrao <<<"$t"
    [[ $bloco == limpa ]] && continue
    echo "$mudados" | grep -qE "$padrao|^tools/sim/${id//./\\.}$" || continue
    if [[ $bloco == tudo ]] && (( ! TUDO )); then pulados+=("$id"); else SEL[$id]=1; fi
  done
  SEL[privacidade]=1
fi
for area in "${AREAS[@]}"; do
  for t in "${TESTES[@]}"; do
    read -r id a bloco _ <<<"$t"
    [[ $a == "$area" ]] || continue
    if [[ $bloco == tudo ]] && (( ! TUDO )); then pulados+=("$id"); else SEL[$id]=1; fi
  done
done
if (( ! MUDOU )) && (( ${#AREAS[@]} == 0 )); then
  for t in "${TESTES[@]}"; do
    read -r id _ bloco _ <<<"$t"
    [[ $bloco == base ]] && SEL[$id]=1
    [[ $bloco == tudo ]] && (( TUDO )) && SEL[$id]=1
  done
fi
(( LIMPA )) && SEL[instalacao-limpa.sh]=1
if (( LISTAR )); then
  for t in "${TESTES[@]}"; do read -r id _ <<<"$t"; [[ -n ${SEL[$id]:-} ]] && echo "$id"; done
  (( ${#pulados[@]} )) && echo "pulado (precisa de tudo): ${pulados[*]}"
  exit 0
fi

# the full gate already passed on this exact code: don't spend minutes on it again
impressao() { "$RAIZ/tools/publicar.sh" --impressao 2>/dev/null; }
GATE_COMPLETO=0
(( TUDO && ! MUDOU && ${#AREAS[@]} == 0 )) && GATE_COMPLETO=1
if (( GATE_COMPLETO && ! FORCAR && ! LIMPA )); then
  imp="$(impressao)"
  if [[ -n $imp && -f $SELO && "$(cat "$SELO")" == "$imp" ]]; then
    echo "portão já passou neste código ($imp); -f para rodar de novo"; echo "simulação ok"; exit 0
  fi
fi

# --- run -------------------------------------------------------------------------------------------------------
if [[ ! -d "$DEPS/node_modules/jsdom" ]]; then
  mkdir -p "$DEPS" && (cd "$DEPS" && npm init -y >/dev/null && npm i --silent jsdom@24.1.3) || { echo "FALHOU: npm i jsdom"; exit 1; }
fi
export NODE_PATH="$DEPS/node_modules"
# local test Jellyfin user, kept outside git (the environment wins if JF_USUARIO is already set)
if [[ -z "${JF_USUARIO:-}" && -f "$HOME/.cache/openrange/sim.env" ]]; then set -a; . "$HOME/.cache/openrange/sim.env"; set +a; fi
falhas=0

# r TITLE PATTERN CMD... — runs a test; fails on non-zero exit or an error line in the output
r() {
  local titulo="$1" padrao="$2" saida rc; shift 2
  echo; echo "=== $titulo"
  saida="$("$@" 2>&1)"; rc=$?
  if (( VERBOSO )); then echo "$saida"; else echo "$saida" | grep -E "$padrao" | cut -c1-220; fi
  if (( rc != 0 )) || echo "$saida" | grep -qE "ERRO|!!|TypeError"; then
    echo "--- FALHOU: $titulo (saída $rc)"; falhas=$((falhas + 1))
  fi
}

jellyfin_teste_pronto=0
jellyfin_teste() {   # starts the local TEST Jellyfin once, for the TUDO tests
  (( jellyfin_teste_pronto )) && return
  jellyfin_teste_pronto=1
  "$AQUI/jellyfin-teste.sh" ativo && return
  echo; echo "=== subindo o Jellyfin de teste"
  if "$AQUI/jellyfin-teste.sh" subir; then trap '"$AQUI/jellyfin-teste.sh" parar' EXIT
  else echo "--- FALHOU: Jellyfin de teste"; falhas=$((falhas + 1)); fi
}
sem_usuario() { echo; echo "!! $1: defina JF_USUARIO e JF_SENHA (login e pareamento fazem parte do portão)"; falhas=$((falhas + 1)); }

executar() {
  case "$1" in
    jellyfin-sim.js) r "cliente Jellyfin (API falsa)" "^## |ERRO|!!|TypeError|Error" timeout 180 node "$AQUI/jellyfin-sim.js" ;;
    inicio.js) r "launcher (ocultos, Todos os apps)" "ERRO|ok$" timeout 60 node "$AQUI/inicio.js" ;;
    instalacao.sh) r "instalação (--simular)" "ERRO|ok$" "$AQUI/instalacao.sh" ;;
    privacidade) r "privacidade do snapshot público" "publicar|ok" "$RAIZ/tools/publicar.sh" --checar ;;
    portal-loja.py) r "portal: loja real vs. launcher" "ERRO|ok$" python3 "$AQUI/portal-loja.py" ;;
    firewall.sh) r "firewall: regras de IP antigo da TV" "ERRO|ok" "$AQUI/firewall.sh" ;;
    painel.py) r "painel de controle (API + página)" "ERRO|^## |ok$" timeout 240 python3 "$AQUI/painel.py" ;;
    jfweb.py) r "modo web: proxy (servidor falso)" "ERRO|^ok$" timeout 60 python3 "$AQUI/jfweb.py" ;;
    mkvfiltro.py) r "vídeo MKV sem as legendas do arquivo (/api/video)" "ERRO|mkv ok|pulado" timeout 120 python3 "$AQUI/mkvfiltro.py" ;;
    conversao.py) r "conversão pelo PC do que a TV não toca (HLS)" "ERRO|conversão ok|pulado" timeout 300 python3 "$AQUI/conversao.py" ;;
    controle.py) r "controle remoto das páginas da TV (tvctl, alvos)" "ERRO|controle ok" timeout 60 python3 "$AQUI/controle.py" ;;
    navegador-tv.js) r "navegador no PC: página da TV (quadros, teclas, modo vídeo)" "ERRO|ok$" timeout 60 node "$AQUI/navegador-tv.js" ;;
    sites-crunchyroll.js) r "navegador no PC: adaptador do Crunchyroll (tempo após propaganda, Pular)" "ERRO|ok$" timeout 30 node "$AQUI/sites-crunchyroll.js" ;;
    crunchyroll.py) r "Crunchyroll nativo: API pelo PC (extensão falsa, fixtures)" "ERRO|crunchyroll ok" timeout 60 python3 "$AQUI/crunchyroll.py" ;;
    crunchyroll-tv.js) r "Crunchyroll nativo: app da TV (jsdom, fixtures)" "ERRO|ok$" timeout 60 node "$AQUI/crunchyroll-tv.js" ;;
    crunchyroll-web.js) r "Crunchyroll nativo no Chrome 56 (como a TV)" "ERRO|crunchyroll web ok" timeout 300 node "$AQUI/crunchyroll-web.js" ;;
    navegador.py) r "navegador no PC: Firefox invisível, D-pad, captura ao vivo" "ERRO|navegador ok|pulado" timeout 400 python3 "$AQUI/navegador.py" ;;
    jellyfin-real.js) jellyfin_teste; r "servidor real (J3/J4)" "ERRO|suspeitos" timeout 180 node "$AQUI/jellyfin-real.js" ;;
    jellyfin-web.js) jellyfin_teste; r "modo web: interface do servidor no Chrome 56" "ERRO|modo web" timeout 400 node "$AQUI/jellyfin-web.js" ;;
    nuvio-web.js) r "Nuvio TV no Chrome 56 (como a TV)" "ERRO|nuvio ok|pulado" timeout 300 node "$AQUI/nuvio-web.js" ;;
    saimo-web.js) r "SaimoTV no Chrome 56 (como a TV)" "ERRO|saimo ok|pulado" timeout 300 node "$AQUI/saimo-web.js" ;;
    jellyfin-j5.js)
      [[ -n "${JF_USUARIO:-}" ]] || { sem_usuario J5; return; }
      jellyfin_teste; r "J5 (login, ajustes, servidores)" "ERRO|ok \(" timeout 180 node "$AQUI/jellyfin-j5.js" ;;
    jellyfin-par.js)
      [[ -n "${JF_USUARIO:-}" ]] || { sem_usuario pareamento; return; }
      jellyfin_teste
      (cd "$RAIZ" && DNS=0 PORTA_HTTP=18080 PORTA_HTTPS=18443 PORTA_CELULAR=18090 PORTA_JFWEB=18094 timeout 120 python3 tools/portal.py >/dev/null 2>&1 &)
      sleep 2
      r "pareamento com o celular" "ERRO|pareamento ok|ocorrências" timeout 100 node "$AQUI/jellyfin-par.js" ;;
    instalacao-limpa.sh) r "instalação em sistemas limpos" "ERRO|^[a-z]+: polkit|^remoto:|ok$" timeout 1800 "$AQUI/instalacao-limpa.sh" ;;
  esac
}

for t in "${TESTES[@]}"; do read -r id _ <<<"$t"; [[ -n ${SEL[$id]:-} ]] && executar "$id"; done

echo
(( ${#pulados[@]} )) && echo "pulado (precisa de tudo): ${pulados[*]}"
(( falhas )) && { echo "FALHOU: $falhas teste(s) (repita só o teste: rodar.sh ÁREA -v)"; exit 1; }
if (( GATE_COMPLETO )); then
  imp="$(impressao)"
  if [[ -n $imp ]]; then mkdir -p "$(dirname "$SELO")"; echo "$imp" >"$SELO"; echo "selo do portão gravado ($imp)"
  else echo "sem selo do portão: há mudanças de código sem commit (faça o commit e rode tudo de novo para publicar)"; fi
fi
echo "simulação ok"

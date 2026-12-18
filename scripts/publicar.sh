#!/bin/sh
# Publica o main no servidor do DIGITAL ISP e aquece o cache da Cloudflare (docs/SERVIDOR.md).
# Uso (na pasta do repositório, com o main já no GitHub): sh scripts/publicar.sh
# Precisa do atalho "digitalisp-servidor" no ~/.ssh/config deste PC.
set -e
GIT_SSH_COMMAND=ssh git push -q digitalisp-servidor:/opt/digitalisp/repo.git main:main
ssh digitalisp-servidor '
  set -e
  cd /opt/digitalisp && git --git-dir=repo.git --work-tree=app checkout -q -f main
  # a versão que o painel mostra no rodapé do menu: número de publicações, commit e a hora em que foi ao ar
  printf "%s|%s|%s
" "$(git --git-dir=repo.git rev-list --count main)" "$(git --git-dir=repo.git log -1 --format=%h main)" "$(date -Iseconds)" > app/VERSAO
  cd app && npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1
  # o esbuild-wasm do apps-tv: o servidor gera a prévia das TVs ao iniciar (o código que Samsung e LG baixam de /tv-app/)
  (cd apps-tv && npm ci --no-audit --no-fund >/dev/null 2>&1) || echo "aviso: npm ci do apps-tv falhou (as TVs ficam sem a prévia nova)"
  export XDG_RUNTIME_DIR=/run/user/$(id -u)
  systemctl --user restart digitalisp
  for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -m 2 http://127.0.0.1:3400/healthz >/dev/null && break; sleep 1; done
  # cada subida troca a versão dos arquivos do painel (/_v/<versão>/): pede todos uma vez pela Cloudflare, para o primeiro
  # acesso de quem usa já encontrar tudo guardado
  B=https://www.digitalisp.com.br
  for u in $(curl -s "$B/admin/" | grep -oE "(modulepreload\" href|stylesheet\" href)=\"/_v/[^\"]+" | sed "s/.*=\"//"); do curl -s -o /dev/null "$B$u" & done; wait
  echo "no ar: $(git --git-dir=/opt/digitalisp/repo.git log --oneline -1)"
'

# Servidor de produção do DIGITAL ISP

Instalado em 22/11/2026. O painel e a API ficam em **https://painel.digitalisp.com.br**. O site fica em
**https://www.digitalisp.com.br**, no Cloudflare Pages, publicado do `main`, pasta `site/`.

## Onde roda

- É um VPS da KingHost com Ubuntu 24.04. O endereço e a chave ficam só neste PC: o atalho `digitalisp-servidor` está em
  `~/.ssh/config` e a chave em `~/.ssh/digitalisp_servidor`. Nada disso vai para o repositório.
- **Divide a máquina com o Radar de Leads.** Nunca mexa em `/opt/radar`, `/etc/radar`, `/var/lib/radar`, no usuário `radar`
  nem na porta 3333.
- Usuário `digitalisp`, sem sudo, com entrada só por chave e limite de 1 núcleo e 1,5 GB de memória. O que precisar de
  root, o dono pede à sessão do Radar.

```
ssh digitalisp-servidor
export XDG_RUNTIME_DIR=/run/user/$(id -u)   # para o systemctl --user funcionar pelo SSH
```

## Como está montado

| O quê | Onde |
|---|---|
| Código (checkout do `main`) | `/opt/digitalisp/app` |
| Repositório que recebe o push | `/opt/digitalisp/repo.git` |
| Dados locais (imagens e cache, enquanto não há R2) | `/opt/digitalisp/dados` |
| Logs | `/opt/digitalisp/logs/servidor.log` e `tunel.log` |
| Variáveis e segredos (permissão 600, fora do git) | `~/.config/digitalisp/digitalisp.env` e `tunel.env` |
| Backup do banco (`pg_dump` às 03:30, guarda 14 dias) | `/opt/digitalisp/backup`, script `/opt/digitalisp/backup.sh` |

> **Atenção (novembro de 2026):** o túnel do DIGITAL ISP foi trocado pelo Caddy do servidor. **Não religue o `digitalisp-tunel`.**
> Mantenha `CF_TUNNEL=1` em `~/.config/digitalisp/digitalisp.env`: é isso que mantém certo o IP do visitante (`CF-Connecting-IP`).

- **Serviços de usuário** (systemd), que sobem no boot: `digitalisp` e `digitalisp-backup.timer` (o `digitalisp-tunel` foi desligado: a entrada agora é pelo Caddy).
- **Banco:** PostgreSQL 16 local, banco `digitalisp`, acesso pelo socket sem senha.
- **Rede:** o servidor escuta só em `127.0.0.1:3400`.
  - A entrada vem pelo túnel `digitalisp` da Cloudflare (Zero Trust, Rede, Túneis), com a rota
    `painel.digitalisp.com.br` → `http://localhost:3400`.
  - Com `CF_TUNNEL=1`, o IP real vem no `CF-Connecting-IP`.
- **Senhas iniciais:** as do `superadmin` e do `admin` da revenda padrão foram geradas no servidor e ficam no `.env`. O dono
  as lê pelo terminal dele e troca no primeiro acesso.
- **Token do túnel:** gravado com `bin/gravar-token`, no servidor.

## Atualizar (depois de subir o `main` para o GitHub)

```
GIT_SSH_COMMAND="ssh" git push digitalisp-servidor:/opt/digitalisp/repo.git main:main
ssh digitalisp-servidor 'cd /opt/digitalisp && git --git-dir=repo.git --work-tree=app checkout -f main &&
  cd app && npm ci --omit=dev --no-audit --no-fund &&
  export XDG_RUNTIME_DIR=/run/user/$(id -u) && systemctl --user restart digitalisp && sleep 4 &&
  curl -s http://127.0.0.1:3400/healthz'
```

## Pendências

- Bucket R2: configurar `STORAGE_DRIVER=r2` e as chaves no `.env`, e mandar o backup do banco também para o R2.
- Cache longo dos arquivos do painel (`/admin`), com versão no endereço. Hoje o primeiro carregamento busca uns 45
  arquivos.

## Domínio próprio (domínios automáticos)

As revendas e os clientes cadastram o próprio endereço (ex.: `provedor.com.br` ou `telas.provedor.com.br`) na aba
**Domínio próprio** do painel. Todo domínio vai para a **conta central da DIGITAL ISP no Cloudflare**
(`server/cloudflare-central.js`):

1. O sistema acha a zona do domínio na conta central (subindo os rótulos: `telas.x.com.br` → `x.com.br`) ou cria a zona do
   domínio registrável (tipo "full", plano Free, os registros atuais importados, como o e-mail).
2. Cria os registros que apontam para este servidor, todos com o comentário `gerenciado-pelo-digital-isp`: `A` (IPv4) e
   `AAAA` (IPv6, se houver) no domínio e, no domínio raiz (ou quando o cliente digitou `www.`), o `CNAME` `www` → domínio.
   O proxy (nuvem laranja) segue a opção da integração; **neste servidor ele fica ligado** (o firewall só deixa a Cloudflare
   entrar; veja o item 3 abaixo).
3. A tela mostra os **2 nameservers** da zona; o cliente troca no registro.br (Domínio → DNS → Alterar servidores DNS).
4. Quando a zona fica ativa, o domínio passa a `verified`, o Caddy emite o certificado interno (on-demand TLS, atrás da Cloudflare) e o sistema testa o
   `https://<domínio>/healthz`. O servidor confere sozinho a cada 10 minutos os domínios ainda pendentes.

Regras de segurança: um registro que já existe com o mesmo nome apontando para outro lugar **nunca** é sobrescrito; o conflito
aparece na tela e só é substituído com a confirmação do cliente (o original fica guardado).

Exclusão (automática: excluiu no painel, sai da Cloudflare; não há mais a caixa "Remover também da Cloudflare", e o
`?cloudflare=` antigo da rota é ignorado):

- **Zona criada pelo sistema** e que nenhum outro domínio cadastrado usa: a zona é apagada, **mesmo que o registro.br ainda
  aponte para ela**. O NS público (DoH em `cloudflare-dns.com` e `dns.google`) só serve para **avisar** na janela de exclusão,
  antes de confirmar ("Este domínio ainda usa os nameservers da DIGITAL ISP: ao excluir, o site e o e-mail dele param…", via
  `GET /api/dominios/:id/exclusao`); se o DoH não responder, não avisa nem trava.
- **Zona que já existia** (não criada pelo sistema) **ou compartilhada** com outro domínio cadastrado: a zona nunca é apagada;
  saem só os registros com a marca e ainda iguais ao que o sistema criou, e os substituídos e os proxies voltam como estavam.
- **A Cloudflare falhou na hora** (rede, 429, 5xx, integração desligada): o domínio sai do banco do mesmo jeito e o que faltou
  vai para a **fila de remoções pendentes** (chave `cf_remocoes_pendentes` na tabela `settings`, JSON com o estado guardado do
  domínio; nada de tabela nova). A verificação periódica (a cada 10 min) tenta de novo até conseguir; o 404 da zona ou do
  registro conta como feito. Se o mesmo domínio (ou outro na mesma zona) for cadastrado antes, a nova tentativa não mexe no
  que ele usa. A tela avisa que a limpeza ficou para depois, e o superadmin (Integrações → Cloudflare) mostra "N remoções
  pendentes" com o último erro de cada uma.

Domínios antigos do Cloudflare for SaaS continuam aparecendo e podem ser excluídos.

### Uma vez só

1. **Token do Cloudflare** (na conta da DIGITAL ISP): Meu perfil → Tokens de API → Criar token → Personalizado, com as
   permissões mínimas **Zone › Zone Edit**, **Zone › DNS Edit** e **Account › Account Settings Read**, para a conta da DIGITAL
   ISP (todas as zonas da conta). No superadmin, em **Integrações → Cloudflare**: o Account ID, o token (fica cifrado; a tela
   mostra só os 4 últimos caracteres), o IPv4 e o IPv6 do servidor e "Testar conexão". Reserva nas variáveis (abaixo).
2. **Variáveis** em `~/.config/digitalisp/digitalisp.env` (permissão 600, fora do git):
   ```
   SERVER_IPV4=<IPv4 público do servidor>
   SERVER_IPV6=<IPv6 público, se houver>
   CADDY_ASK_PORT=3401
   # reserva, se não quiser salvar no superadmin:
   # CLOUDFLARE_ACCOUNT_ID=<32 letras e números>
   # CLOUDFLARE_API_TOKEN=<token>
   ```
   Depois, `systemctl --user restart digitalisp`. O servidor abre o "ask" do Caddy só em `127.0.0.1:3401`
   (`GET /internal/caddy-ask?domain=…`: 200 para domínio verificado, 404 para o resto). Na porta principal (3400), qualquer
   `/internal/*` responde 404, porque todo o tráfego público também chega lá por `127.0.0.1` (via Caddy).
3. **Caddy e Cloudflare neste servidor** (aplicado em 02/12/2026, como root). O servidor só recebe visitantes **pela
   Cloudflare**: o `ufw` libera as portas 80 e 443 apenas para as faixas de IP da Cloudflare, e o Caddy roda com
   `auto_https off` e o "certificado de origem" da Cloudflare em cada site. Por isso os domínios dos clientes vão com o
   **proxy ligado** (nuvem laranja): em **Integrações → Cloudflare**, marque "Proxy do Cloudflare … ligado".
   - opções globais do `/etc/caddy/Caddyfile`:
     ```
     {
     	auto_https off
     	admin localhost:2019
     	skip_install_trust
     	on_demand_tls {
     		ask http://127.0.0.1:3401/internal/caddy-ask
     	}
     }
     ```
   - o pega-tudo dos clientes, em `/etc/caddy/sites/zz-dominios-clientes.caddy` (os sites com nome, como o painel e o
     Radar, vêm antes e não mudam). O certificado é **interno** do Caddy e sai na hora, só para o domínio que o DIGITAL ISP
     aprova (o ask); a Cloudflare, no modo "Completo", aceita esse certificado:
     ```
     https:// {
     	tls internal {
     		on_demand
     	}
     	reverse_proxy 127.0.0.1:3400
     	log { output file /var/log/caddy/dominios-clientes.log }
     }
     ```
   - o bloco `http://` redireciona para https só os nossos nomes; o resto (domínio de cliente com a zona no modo
     "Flexível" da Cloudflare) vai direto ao painel, para a Cloudflare não entrar em laço:
     ```
     http:// {
     	@nossos host painel.digitalisp.com.br digitalisp.com.br www.digitalisp.com.br radar.ispsummit.com.br
     	redir @nossos https://{host}{uri} 308
     	reverse_proxy 127.0.0.1:3400
     }
     ```
   - O IP real do visitante chega no `CF-Connecting-IP` (a Cloudflare põe; só ela chega às portas 80/443), e o app confia
     nele vindo do loopback (`CF_TUNNEL=1`, `server/clientip.js`).
   - Para mudar: copie `/etc/caddy` antes, `caddy validate --config /etc/caddy/Caddyfile` e `systemctl reload caddy`
     (o reload mantém a configuração antiga se a nova falhar). A cópia de 02/12 está em `/root/caddy-backup-20261202-012408`.
   - Teste feito em 02/12: painel e www 200, Radar com o login dele (401, como antes), domínio desconhecido recusado no TLS e
     certificado interno emitido sob demanda num Caddy de teste à parte.

O servidor reconhece o domínio verificado (`domains`, status `verified`, com o `www` quando `include_www = 1`) e abre a entrada
com a marca da conta dona (`/c/<identificador>`). Sem a integração, o cadastro fica "aguardando a plataforma".

## Site de vendas ao cliente final (`site-final/`)

Um segundo site, para a empresa que quer a TV no próprio negócio (1 tela por R$ 100 por mês), num endereço próprio. Ele sai
**deste servidor** (`server/site-final.js`), não do Cloudflare Pages. Detalhes e as frases comerciais que o dono precisa
confirmar: `site-final/LEIAME.md`.

- **Prévia** sem o domínio: `https://painel.digitalisp.com.br/cliente-final/`, com `X-Robots-Tag: noindex, nofollow`.
- **Por Host:** quando o Host está em `SITE_FINAL_HOSTS`, a raiz e os arquivos de `site-final/` vêm antes do `site/`.
  `/admin`, `/api` e o resto continuam iguais. As fotos e os ícones (`/img/...`, `/favicon.*`) vêm do `site/`.

Para ligar o domínio novo:

1. **DNS no Cloudflare da DIGITAL ISP** (zona do domínio na conta central): `A` em `@` e em `www` para o IPv4 do servidor
   (`AAAA` também, se houver IPv6). Use **"Somente DNS"**, como os domínios dos clientes. Proxied também funciona, com o
   SSL/TLS em **Full (strict)**, mas aí o IP que chega é o da Cloudflare.
2. **Variável** em `~/.config/digitalisp/digitalisp.env`:
   ```
   SITE_FINAL_HOSTS=seudominio.com.br,www.seudominio.com.br
   ```
   Separe por vírgulas; cada nome vale com e sem `www`.
3. `systemctl --user restart digitalisp`. O ask do Caddy (`127.0.0.1:3401/internal/caddy-ask`) passa a responder 200 para
   esses nomes, e o pega-tudo do Caddy (seção acima) emite o certificado no primeiro acesso. Nada muda no Caddyfile.
4. Em `site-final/index.html`, ligue o `canonical` e o `og:url` com o endereço e use o endereço completo na `og:image`.

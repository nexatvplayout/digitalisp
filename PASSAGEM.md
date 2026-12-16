# Passagem: como continuar o DIGITAL ISP

Criado em 22/11/2026 pela sessão coordenadora do NEXA Broadcast. Daqui para frente, este projeto tem **sessão própria**.
Não mexa no repositório do NEXA Broadcast (`C:\Projetos\nexatvplayout`), e o NEXA Broadcast não mexe aqui.

**Atualizado em 15/12/2026 (leitura completa do código): o sistema roda em produção** — site em
**www.digitalisp.com.br** e painel em **painel.digitalisp.com.br** (conferido: ambos HTTP 200 e `/healthz` ok).
Os trechos datados de 22/11/2026 abaixo ficam como histórico; onde eles dizem que algo "falta" ou "não roda ainda",
vale a seção "Estado atual" e os commits do `main`.

## Estado atual (15/12/2026)

- **Produção no ar:** servidor próprio (`server/index.js`), painel com marca DIGITAL ISP
  (`public/admin/index.html`, `main.js`, `digitalisp.css`) e site de vendas (`site/`, publicado no Cloudflare Pages a
  partir do `main`, pasta `site/`). Há também o site de vendas do cliente final em `site-final/` (ver
  `site-final/LEIAME.md` e a variável `SITE_FINAL_HOSTS`).
- **GitHub ligado:** remoto `origin` = `https://github.com/nexatvplayout/digitalisp.git`. O `main` é a branch de
  produção; o servidor de produção é um checkout dele.
- **Infraestrutura de produção:** VPS KingHost (Ubuntu 24.04), entrada pelo **Caddy** do servidor — o antigo túnel
  `digitalisp-tunel` (cloudflared) foi trocado e **não deve ser religado**; manter `CF_TUNNEL=1` no ambiente do
  servidor (é isso que mantém certo o IP do visitante). PostgreSQL 16 local, backup diário às 03:30 (14 dias),
  domínios dos clientes com proxy da **Cloudflare ligado** e TLS sob demanda do Caddy, acesso root só por chave.
  Detalhes operacionais em `docs/SERVIDOR.md`; variáveis em `.env.exemplo`.
- **E-mail funcionando** desde 05/12/2026: SMTP configurado pelo dono em Configurações → Integrações → E-mail.
  Avisos novos usam `enviar()`/`emailDeAcesso()` de `server/email.js`; a senha do SMTP nunca vai para o chat nem
  para o repositório.
- **Publicar automático:** trabalho feito e verificado vai para produção **sem pedir OK** — juntar a branch da
  sessão, rodar os testes, conferir no navegador, merge para o `main`, push e `scripts/publicar.sh`; depois só avisar
  o dono o que subiu (e a versão nova dos apps de TV). Nunca publicar com teste falhando ou problema no navegador.
  O rodapé do painel mostra a versão viva (major.minor do `package.json` + número de commits do `main`, gravados no
  arquivo `VERSAO` pelo `scripts/publicar.sh`).
- **Apps de TV** (versões do commit 0967543, 12/12/2026): Android **0.3.23** (pacote `br.com.digitalisp.telas`,
  já renomeado para a marca, white-label pela logo da revenda); Samsung/LG **1.0.48** (`apps-tv/`). Instalador pelo
  celular em `apps-celular/instalador/`. Contratos em `docs/CONTRATO-APP-MARCA.md`, `docs/CONTRATO-APP-SLIDES.md`,
  `docs/APP-ANDROID.md` e pendências em `docs/APP-ANDROID-PENDENTE.md`.
- **Modelo revenda → cliente final vigente:** plataforma → revenda (cliente do DIGITAL ISP, PJ) → cliente final →
  telas, com planos por funcionalidades e número de telas, links de controle, mapa/gestão remota e cobrança dentro
  do sistema (Asaas: boleto/Pix) ou registrada só como plano. A prefeitura **continua no código**
  (`server/prefeitura*.js`, desaparecidos, segurança, malha do IBGE) — o corte previsto em 22/11 não foi feito;
  trate esses módulos como estão hoje, não os remova sem decisão nova do dono.
- **Como rodar local:** `npm install` e `npm run dev` (ou `npm start`), abre em `http://localhost:3000/admin/`,
  com SQLite e arquivos locais em `./data` quando não há `DATABASE_URL`/R2 no `.env`. Testes: `npm test` (unidade)
  e `npm run test:servidor` (sobe o servidor). Uma bateria pesada por vez.
- **Novidades recentes no `main`:** fundos de quadros por zona (20 artes do OpenArt, commit 0967543), conteúdos do
  dia (curiosidades, saúde, charadas), comprovante de exibição para o anunciante (inclusive por link público),
  YouTube contínuo na troca de layout, migração arrastando pasta inteira de mídias e passo a passo de token do
  Instagram. Comparação viva com o concorrente em `docs/CONCORRENCIA-YELOO.md`.
- **Mapa do código (leitura de 15/12/2026):**
  - `server/index.js` (~557 linhas): montagem central — guarda de plano (`createPlanGate`, antes das rotas), plataforma
    (`plataforma.js`), revenda (`revenda.js`), integrações/e-mail/Asaas (`integracoes.js`, `email.js`, `asaas.js`),
    domínios automáticos + ask do Caddy (`dominios.js`, porta 3401), QR codes, rádios/spots, telas (`telas.js`, contrato
    dos players em `/api/telas/*`), TV Corporativa (`tvcorp.js` + `tvcorp-dados.js`), parceiros comerciais (`parceiros.js`,
    painel em `/parceiro/`), prefeitura/município (`prefeitura.js`), HLS (`hls.js`), assinatura pelo site
    (`assinatura.js`, `POST /api/site/assinar`), compra de telas (`compra-telas.js`), site-final por host
    (`SITE_FINAL_HOSTS`, ver `site-final/LEIAME.md`), estáticos versionados em `/_v/<versão>/` e `/healthz`.
  - `server/funcionalidades.js`: o catálogo `public/shared/funcionalidades.js` vira guardas de rota (403
    `feature_unavailable`); permissões de usuário continuam nos `needs()` de cada rota. Perfis e planos sugeridos ficam
    em `server/plataforma.js`/`revendas.js`.
  - Banco: `server/db.js` escolhe Postgres (`DATABASE_URL`) ou SQLite local; esquemas aditivos em `server/db/schema*.js`
    (base, telas, tvcorp, tvcorp-dados, digital, funcionalidades, asaas). Em produção: só mudanças aditivas.
  - Painel: casca em `public/admin/main.js` (duas portas: `/admin/` revenda e `/superadmin/` plataforma) carrega sob
    demanda as views de TV Corporativa (`public/admin/views/tvcorp*.js`, layouts em `tvcorp-layouts.js`), prefeitura e
    senhas. Player web da TV em `public/tvcorp/` (mais artes em `public/tvcorp/arte/`).
  - Apps: Android/TV box em `android/` (Kotlin, `br.com.digitalisp.telas`, **0.3.23**/vc 26 — o `docs/APP-ANDROID.md`
    ainda cita 0.2.0, está defasado); Samsung Tizen + LG webOS empacotados de um player web comum em `apps-tv/comum/`
    (**1.0.48** nos dois manifestos); instalador do técnico pelo celular em `apps-celular/instalador/`
    (`br.com.digitalisp.instalador`, **0.2.0**, APK em `/instalador`). Os três players falam o mesmo contrato
    `/api/telas/*` (ativação, `/config` com `rev`, sinal de vida, comandos, offline total).
  - Testes: `npm test` (unidade, `scripts/testes.mjs unidade`) e `npm run test:servidor` (sobe o servidor). Há ~90
    arquivos em `test/` (telas, tvcorp, layouts, fundos, migração, domínios, e-mail, Asaas, parceiros, prefeitura,
    instalador, Instagram etc.) e testes próprios em `apps-tv/teste/`. Rode **uma bateria pesada por vez**.
- **Pendente:** ver "Trabalho em andamento" e "Branches com trabalho que NÃO está no `main`" na seção
  "Passagem completa (15/12/2026)" abaixo.
- **Outras pendências reais:** Samsung exige DUID por TV no certificado para assinar/publicar o `.wgt` (ou certificado
  partner); LG depende da conta Developer Mode por TV (sessão que vence e o instalador renova); chave própria do
  instalador e jurídico da LGPL do spake2-java (`apps-celular/instalador/LEIAME.md`). 5.000 templates por segmento,
  relatório para anunciante/publicidade paga, WhatsApp, API/webhooks e fase 2 (redes sociais, videowall, toque, SSO)
  constam do plano em `docs/FUNCIONALIDADES.md` conforme o estágio atual de cada um — confira lá antes de prometer.

## Passagem completa (15/12/2026): acessos, como atualizar, aparelhos, sessões e branches

> **Segredos:** nenhuma senha, chave ou token está escrito aqui nem em lugar nenhum do repositório (regra do dono).
> Abaixo está **onde** cada segredo mora e **como usar sem ver o valor**. A sessão nova roda neste mesmo PC
> (usuário `mikro`), então todos esses arquivos já estão acessíveis a ela. Nunca copie os valores para o chat, para
> commits, para docs nem para mensagens.

### Onde ficam os acessos (só os nomes)

| Acesso | Onde fica | Como usar |
|---|---|---|
| SSH do servidor de produção (VPS KingHost, usuário `digitalisp`, sem sudo) | `~/.ssh/config` (atalho `digitalisp-servidor`) e a chave `~/.ssh/digitalisp_servidor` | `ssh digitalisp-servidor` |
| Variáveis do servidor (`SESSION_SECRET`, `SUPERADMIN_USER`, `SUPERADMIN_PASSWORD`, `ADMIN_USER`, `ADMIN_PASSWORD`, `DATABASE_URL`, `R2_*`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CF_TUNNEL`, `SITE_FINAL_HOSTS`, `SERVER_IPV4/6`, `CADDY_ASK_PORT`…) | no servidor: `~/.config/digitalisp/digitalisp.env` (permissão 600) | ler só o NOME com `grep -oE '^[A-Z_0-9]+=' ~/.config/digitalisp/digitalisp.env`; mudar valor só se o dono pedir |
| Banco de produção (PostgreSQL 16, banco `digitalisp`) | no servidor, socket local sem senha | `ssh digitalisp-servidor 'psql digitalisp -c "…"'` — **só leitura ou mudança aditiva** |
| Login do painel (superadmin e admin) | as senhas são as do `.env` do servidor; o dono as tem | **nunca digitar a senha do dono**; peça para ele entrar quando precisar |
| SMTP (e-mail) e Asaas | gravados no banco pelo painel (Configurações → Integrações) | usar `server/email.js` / `server/asaas.js`; nunca ler a senha |
| GitHub (`origin` = `github.com/nexatvplayout/digitalisp`) | credencial do Git deste PC (usuário `nexatvplayout`) | `git push origin main` |
| Assinatura do app Samsung (Tizen) | perfil **NEXA** do Tizen Studio (`C:\tizen-studio-data\profile\profiles.xml`) | `--perfil=NEXA` no empacotador (abaixo) |
| Assinatura do APK Android | build assinado com a chave de debug (`-Ptelas.assinarComDebug=true`) | ver "Atualizar o app Android" |
| OpenArt (imagens, sempre `gpt-image-2`, no máx. 1080/2K) | conector OpenArt do Claude | projeto `seMp4Wfswn54EQCJUBu7` (Personal Project), pasta `42RWkwahAzGJzCiy8lQP` ("DIGITAL ISP") |
| Cloudflare (DNS, proxy, Pages do site) | painel da Cloudflare do dono; token só no `.env` do servidor | proxy LIGADO; não abrir 80/443; não religar o túnel |
| Outras chaves no `~/.ssh` (`radar_vps`, `nexa_sp2`) | são de outros projetos | **não usar aqui** (o Radar divide a máquina: não mexer em nada dele) |

### Como atualizar o sistema (fluxo usado em todas as publicações)

Trabalhe numa worktree própria (`C:\Projetos\digital-isp\.claude\worktrees\<nome>`). Outras sessões também publicam
no `main`: **sempre rebase antes**.

```sh
# 1) testes (uma bateria pesada por vez); precisa dar "fail 0"
timeout 560 npm test > /tmp/t.log; grep "^ℹ fail" /tmp/t.log
# 2) commit (mensagem em português, explicando o que muda para o dono), terminando com:
#    Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
git commit -q -F msg.txt
# 3) rebase no main, merge rápido no checkout principal, push e publicar
git rebase -q main
cd /c/Projetos/digital-isp && git merge -q --ff-only refs/heads/<sua-branch> && git push -q origin main && sh scripts/publicar.sh
# 4) conferir no ar
curl -s https://www.digitalisp.com.br/api/versao     # o "commit" tem que ser o seu
```

- `scripts/publicar.sh` empurra o `main` para `digitalisp-servidor:/opt/digitalisp/repo.git`, faz o checkout em
  `/opt/digitalisp/app`, grava `VERSAO`, roda `npm ci`, reinicia `systemctl --user restart digitalisp`, espera o
  `/healthz` e aquece o cache da Cloudflare. Log do servidor: `/opt/digitalisp/logs/servidor.log`.
- A Cloudflare guarda `/tvcorp/*` por 4 h: arquivo novo nessa pasta precisa de nome novo ou `?v=` com a versão.
- Nunca usar `git stash` (a pilha é compartilhada entre worktrees). Para guardar trabalho, faça um commit `WIP`.
- Rodar local: `npm install` e `npm run dev` → `http://localhost:3000/admin/` (SQLite em `./data`).

### Atualizar o app Android (TV box / stick) — hoje 0.3.23 (versionCode 26)

```sh
# subir versionCode e versionName em android/app/build.gradle.kts
export JAVA_HOME=/c/Projetos/nexa-ferramentas/jdk-21.0.13+9      # com Java 8 o Gradle falha
cd android && ./gradlew.bat --no-daemon -q testReleaseUnitTest assembleRelease -Ptelas.assinarComDebug=true
cd .. && node scripts/telas-app-publicar.mjs   # copia o APK para server/assets/telas-app + latest.json
# commitar server/assets/telas-app e publicar: as TVs se atualizam sozinhas por /telas/app/latest.json
```

Instalar direto no stick da bancada (Android 9, Wi-Fi):

```sh
A=/c/Projetos/nexa-ferramentas/android-sdk/platform-tools/adb.exe
$A connect 192.168.100.122:5555
$A -s 192.168.100.122:5555 install -r -g server/assets/telas-app/*.apk
$A -s 192.168.100.122:5555 shell monkey -p br.com.digitalisp.telas -c android.intent.category.LEANBACK_LAUNCHER 1
$A -s 192.168.100.122:5555 exec-out screencap -p > tela.png    # ver a tela
```

O stick tem tabela de fuso antiga (horário de verão): o app corrige com `core/Fusos.kt`; não mexer no fuso do aparelho.

### Atualizar os apps Samsung/LG — hoje 1.0.48

```sh
# subir a versão nos 5 lugares: apps-tv/comum/js/nucleo.js (VERSAO), apps-tv/package.json, package-lock.json,
# apps-tv/tizen/config.xml e apps-tv/webos/appinfo.json
node apps-tv/scripts/previa.js                      # regera a prévia das TVs a partir de public/shared/tvcorp-previa.*
(cd apps-tv && npm test)                            # fail 0
export PATH="$PATH:/c/tizen-studio/tools/ide/bin:/c/tizen-studio/tools"
node apps-tv/scripts/empacotar.js tizen --perfil=NEXA --saida=C:/Projetos/digital-isp-pacotes/tv-<versão>
sdb.exe connect 192.168.100.107                     # a TV Samsung da bancada (UN58TU7020GXZD); o IP já foi .131
tizen.bat install -n DigitalISP-<versão>.wgt -t UN58TU7020GXZD   # rodar dentro de .../tv-<versão>/tizen (o -s dá erro 116)
tizen.bat run -p DgIspTela1.Telas -t UN58TU7020GXZD
```

Pacotes prontos ficam em `C:\Projetos\digital-isp-pacotes\tv-<versão>\` (o `.ipk` da LG sai com `empacotar.js webos`).

### Trabalho em andamento quando esta passagem foi escrita

- **Posição da zona suspensa** (pedido do dono em 15/12): "em layouts que têm relógio ou gadgets suspensos (sobre a
  imagem), permita escolher onde ele vai aparecer (inferior esquerdo/direito, superior esquerdo/direito etc.)".
  Feito no editor (`public/admin/views/tvcorp-layouts.js`: `POSICOES`, `posXY`, `posPick`, um seletor "Posição"
  ao lado do "fundo N%" quando a zona está "por cima"; 9 posições, a 2% da borda, mantendo o tamanho). Só muda
  `x`/`y` da zona, que os três players já leem: **não precisa de versão nova dos apps**.
  Está no commit **WIP** da branch `claude/digital-isp-setup-c10b7c` (worktree `digital-isp-setup-c10b7c`).
  **Falta:** conferir no painel local (marcar uma zona como "por cima", trocar a posição e ver a prévia e o
  quadro), rodar `npm test`, trocar a mensagem do commit WIP por uma de verdade e publicar.

### Branches com trabalho que NÃO está no `main` (conferido em 15/12 com `git cherry main <branch>`)

| Branch | O que tem | O que fazer |
|---|---|---|
| `origin/claude/kind-mendel-1zuw18` (só no GitHub) | `3b0a6cd` "Esqueci minha senha" por e-mail na revenda e no cliente final; `npm run admin:reset` | **não está no main**. Revisar contra o main atual (o e-mail já funciona), testar e publicar se o dono quiser |
| `claude/competent-mahavira-0a5b45` | `37f6627` tipos de negócio em ordem alfabética no controle da demonstração (`public/parceiro/controle.js`, 3 linhas) | **não está no main**. Aplicar com `git cherry-pick 37f6627`, testar e publicar |
| `claude/windows-whatsapp-100-instances-2dc2cb` | 40 commits da **Central WhatsApp** (app Windows, até a 1.0.39) | projeto à parte, por decisão; continua na própria sessão "App Windows 100 instâncias WhatsApp". Não juntar ao main sem pedido |
| `backup-yt-d638687` | cópia de segurança antiga (YouTube contínuo, fusos, demo no site) | já publicado no main por outros commits; pode ser apagada quando o dono quiser |
| `claude/digital-isp-setup-c10b7c` | o WIP da posição da zona suspensa (acima) | terminar e publicar |

As outras branches `claude/*` das worktrees (`sad-yalow`, `sharp-kilby`, `zealous-galileo`, `friendly-murdock`,
`relaxed-mcclintock`, `photo-improvement`, `telecom-event-experience-design`, `video-correcao-dia-17-27`) **já estão no main**.

### Sessões do Claude ligadas ao DIGITAL ISP (grupo "DIGITAL ISP" na barra lateral)

| Sessão | Pasta | Situação |
|---|---|---|
| **Coordenadora / setup** (esta; id `local_c0accf7e-51db-4d87-a1d2-7e8a13f5b9df`) | worktree `digital-isp-setup-c10b7c` | instalação do stick e da Samsung, fundos dos quadros, YouTube contínuo, demo no site, login, fusos. Abriu as sessões abaixo |
| Comparar com o Yeloo Player e implantar o que falta | `sharp-kilby-61a466` | terminada e publicada; decisões pendentes do dono em `docs/CONCORRENCIA-YELOO.md` |
| Agenda por telas, playlist de áudios e vinhetas por cima | `sad-yalow-397fc5` | terminada e publicada (APK 0.3.22, TVs 1.0.47) |
| Painel de revenda com comissão no superadmin | `zealous-galileo-9a7959` | terminada e publicada |
| 100 modelos de slides com GPT Image nas Mídias | `friendly-murdock-956ae7` | terminada e publicada (hoje são 400 artes) |
| Planos e módulos da revenda e gestão remota | `C:\Projetos\digital-isp` | terminada e publicada |
| Ligar o Cloudflare R2 no servidor | `digital-isp-setup-c10b7c` | terminada |
| Biblioteca de 5.000 templates por segmento | `relaxed-mcclintock-1c97a6` | terminada e publicada |
| Tipos de negócio em ordem alfabética na demonstração | `competent-mahavira-0a5b45` | **commit fora do main** (ver tabela de branches) |
| App Windows 100 instâncias WhatsApp | `windows-whatsapp-100-instances-2dc2cb` | projeto à parte (Central WhatsApp 1.0.39) |
| Experiência interativa para evento telecom | `telecom-event-experience-design-891fc2` | parada desde 12/12 |
| Melhoria de fotos / Vídeo correção dia 17/27 | `photo-improvement-42d9d9`, `video-correcao-dia-17-27-62f5bd` | antigas, já no main |

Outros projetos do dono (NEXA Broadcast, Radar de Leads, OMNIEVENTS, StudioFy) têm sessões próprias: **não mexer
neles a partir daqui**.

### Como uma sessão nova lê as conversas anteriores (para nada se perder)

Cada conversa do Claude Code fica gravada neste PC como `.jsonl` (uma linha JSON por mensagem):

- Pasta de cada worktree: `C:\Users\mikro\.claude\projects\C--Projetos-digital-isp--claude-worktrees-<nome-da-worktree>\`
- Esta conversa (coordenadora, a mais longa):
  `C:\Users\mikro\.claude\projects\C--Projetos-digital-isp--claude-worktrees-digital-isp-setup-c10b7c\a44ad457-d2bf-47d3-9848-efc5b22d8b7d.jsonl`
  (a mesma pasta tem mais 3 conversas antigas desta worktree)
- Memória que vale para todas as sessões do projeto: `C:\Users\mikro\.claude\projects\C--Projetos-digital-isp\memory\`
  (`MEMORY.md` e um arquivo por regra: publicar automático, Samsung, OpenArt, túnel, Cloudflare, e-mail etc.)
- Para procurar um assunto: `grep -l "palavra" C:/Users/mikro/.claude/projects/C--Projetos-digital-isp*/*.jsonl`, ou
  pela ferramenta de busca de conversas do app (`search_session_transcripts`).
- Os `.jsonl` podem ter trechos de saída de comandos: **não copie dali nenhum segredo** para lugar nenhum.

## De onde veio o código

- Copiado do NEXA Broadcast no commit **c51d2469** (main, 22/11/2026), **sem o histórico** e sem vínculo de git.
- O que foi copiado, arquivo por arquivo: `docs/origem-nexa/arquivos-copiados.txt`.
  - Servidor: as telas (`server/telas*.js`), a TV Corporativa (`server/tvcorp*.js`), os esquemas do banco, e a base de
    que eles dependem (login e permissões `authcore.js`, clientes `tenancy.js`, banco `db.js`, armazenamento R2
    `storage.js`, funcionalidades por plano, limite de pedidos, fuso).
  - Painel: as abas da TV Corporativa (`public/admin/views/tvcorp*.js`), as páginas da repartição, do celular
    (`public/tvc/`) e as artes.
  - App: o NEXA Telas 1.3.1 inteiro (`android/`), com as vozes da chamada.
  - Testes: `test/telas*` e `test/tvcorp*`.
- ~~**Não roda ainda.** Falta o `server/index.js` próprio...~~ Resolvido em 22–23/11/2026: o servidor ganhou
  `server/index.js` próprio e casca de painel própria (ver "Andamento" abaixo); hoje roda em produção.

## Decisões do dono (22/11/2026)

1. **Totalmente independente** do NEXA Broadcast. A ligação opcional é tocar o HLS de um canal do NEXA Broadcast numa zona.
2. **Nasce para ser revendido.** Os planos são definidos principalmente pelo **número de telas**. Os níveis:
   - plataforma;
   - revenda: o gestor de telas, que cadastra os clientes dele e cria os planos desses clientes;
   - cliente final: uma ou mais telas, em grupos.
3. **Links de controle** por cliente final, um ou mais, para subir campanhas e mensagens. Cada tela ou grupo é
   independente por cliente final.
4. **5.000 templates** por tipo de comércio, empresa e indústria; **dezenas de layouts**.
5. **Offline total:** a tela baixa o conteúdo e roda sem internet; atualiza quando volta.
6. **Mapa** de todas as telas com o estado (no ar, fora, etc.) e gestão remota, para a revenda e para o cliente dela.
7. **App Android** com as mesmas características do NEXA Telas (abre sozinho ao ligar, quiosque, vigia, atualização
   automática). Depois: **apps Samsung e LG** e um **instalador pelo celular** (instala na TV por fora da loja).
8. **Site** simples e objetivo em www.digitalisp.com.br, sem preços até o dono definir.
9. GitHub: repositório criado e remoto ligado (`origin` = `github.com/nexatvplayout/digitalisp`). ~~Falta o endereço.~~
10. **Nomes (definição do dono):**
    - **revenda** = o cliente do DIGITAL ISP: o provedor, sempre pessoa jurídica, que tem clientes;
    - **cliente final** = o cliente da revenda, pessoa física ou jurídica.
11. **Cobrança: as duas formas.** Dentro do sistema (boleto e Pix) e por fora. A revenda escolhe, para ela e para cada
    cliente final dela, se cobra pelo sistema ou registra só o plano e cobra por conta própria.
12. **App da TV box white-label:** na tela não aparece nada do app nem do DIGITAL ISP, só o conteúdo do cliente.
    - Abertura, tela de cadastro e imagem sem internet com a **logo da revenda**, que é a que chega ao cliente final.
    - O nome do app no aparelho é neutro (por exemplo "Telas").
    - Um APK só para todas as revendas: a marca vem do servidor no cadastro da tela.

## Primeiros passos (histórico de 22/11/2026 — já cumpridos, mantidos como referência)

1. Ligar o remoto do GitHub e subir o `main`. ✅
2. Fazer o sistema subir sozinho:
   - `server/index.js` próprio; ✅
   - casca do painel com a marca DIGITAL ISP; ✅
   - tirar o que é só do NEXA Broadcast: provedor Railway, motor do canal, prefeitura (desaparecidos, segurança, IBGE).
     ✅ Railway/motor do canal fora; ⚠️ **prefeitura ainda presente no código** (ver "Estado atual").
3. Revenda em três níveis, com planos por telas, links de controle e mapa. ✅ (modelo vigente; ver `server/plataforma.js`,
   `server/revenda.js`/`revendas.js`)
4. App Android com outro pacote (`br.com.digitalisp.telas`), nome e ícone da marca, e o próprio endereço de
   atualização. Publicar **sempre o build de release** (`assembleRelease`): o de depuração é lento na TV box. ✅
5. Seguir a ordem de `docs/FUNCIONALIDADES.md`.

## Andamento (22/11/2026)

**Passo 2 feito, menos a prefeitura.** O sistema sobe sozinho: `npm install` e `npm start` (ou `npm run dev`). Abre em
`http://localhost:3000/admin/`. As variáveis estão em `.env.exemplo`.

- A cópia veio incompleta. Faltavam 47 arquivos de que o servidor precisava, trazidos do mesmo commit c51d2469 (lista em
  `docs/origem-nexa/arquivos-complemento.txt`). O `index.js` e a casca do painel do NEXA ficam só como referência em
  `docs/origem-nexa/referencia/`.
- Servidor novo e enxuto: `server/index.js`, a plataforma em `server/plataforma.js` (login da equipe, revendas, planos,
  perfis de funcionalidades) e a configuração em `server/config.js`, com cerca de 100 linhas.
- Banco novo: `server/db/schema.js` tem só as tabelas de acesso, revendas, planos, auditoria e domínios, mais as das telas
  e da TV Corporativa. Ficaram de fora mais de 200 tabelas de canal. Não há migração de versões antigas.
  `server/db/schema-digital.js` está vazio, à espera das tabelas do passo 3.
- Saíram o Railway (provedores de domínio), o motor do canal, o gerador de caracteres, o chat, a censura e o som 5.1.
  `server/domains.js` só diz qual revenda atende um endereço.
- Painel: `public/admin/index.html`, `main.js` e `digitalisp.css`, com a marca. Tem a entrada como revenda ou plataforma.
  A revenda vê "Telas e conteúdo" (as abas da TV Corporativa). A plataforma vê as revendas e cadastra revendas novas.
- Testes: `npm test` roda os 98 testes de unidade, todos passando. `npm run test:servidor` roda os que sobem o servidor;
  esses ainda criam canais do NEXA (`POST /api/channels`) e falham até o passo 3. Quatro testes que conferiam o painel e
  o banco do NEXA saíram, e o teste de migração da 0.5.188 também. Em cada lugar ficou um comentário dizendo isso.
  *(Contagem de 22/11/2026; hoje há mais testes — confira com `npm test`.)*

**Ainda não feito (vai junto com o passo 3):** tirar a prefeitura de `server/telas.js`. Desaparecidos
(`telas-desaparecidos.js`), botão de pânico (`telas-seguranca.js`), município e malha do IBGE (`telas-malha.js`), tipos de
repartição (Polícia, Defesa Civil), aprovação da SECOM, modo eleitoral e EAS estão entrelaçados no módulo das telas.
O passo 3 troca "repartição" por "cliente final", e esse corte se faz no mesmo movimento, com os testes de servidor
reescritos para o modelo revenda → cliente final.
*(Nota de 15/12/2026: o modelo revenda → cliente final já vigora e a prefeitura **continua** no código
— `server/prefeitura.js`, `server/prefeitura-contas.js`, `server/telas-malha.js` etc. Não remova sem decisão nova.)*

**Sessões paralelas abertas (22/11/2026), cada uma no seu branch:** site (`site/`), app Android white-label (`android/`,
que escreve `docs/CONTRATO-APP-MARCA.md`, o contrato que o servidor vai seguir), apps Samsung/LG (`apps-tv/`) e
instalador pelo celular (`apps-celular/instalador/`). *(Todas já entregues e publicadas; ver "Estado atual".)*

## Regras herdadas que continuam valendo

- Nunca digitar senhas do dono; segredos ficam em arquivos locais, nunca no chat nem no repositório.
- Banco de produção: só mudanças aditivas.
- Nada de concorrentes no site.
- O nome é sempre **DIGITAL ISP**.
- Testes de navegador sem som.
- Uma bateria de testes pesada por vez.
- Nunca usar `git stash`.
- O JDK e o SDK Android ficam em `C:\Projetos\nexa-ferramentas` (`jdk-21.0.13+9`, `android-sdk`).
- **Publicar automático** (decisão do dono em 23/11/2026): feito e verificado, publica sem pedir OK (site, painel
  e versões novas dos apps de TV) e só avisa o que subiu. Nunca com teste falhando.
- **Não religue o túnel** `digitalisp-tunel`: a entrada pública é o Caddy; mantenha `CF_TUNNEL=1` no servidor.
- Artes e imagens novas são criadas no **OpenArt**, nunca desenhadas com código.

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
- **Pendente nesta cópia (não publicado):** edição não commitada em `public/admin/views/tvcorp-layouts.js` — posição
  da zona suspensa (canto/meio/centro, a 2% da borda, mantendo o tamanho). Segue sem commit até ser verificada e
  publicada pelo fluxo normal; a pasta `entregas/` (não rastreada) também ficou de fora.
- **Outras pendências reais:** Samsung exige DUID por TV no certificado para assinar/publicar o `.wgt` (ou certificado
  partner); LG depende da conta Developer Mode por TV (sessão que vence e o instalador renova); chave própria do
  instalador e jurídico da LGPL do spake2-java (`apps-celular/instalador/LEIAME.md`). 5.000 templates por segmento,
  relatório para anunciante/publicidade paga, WhatsApp, API/webhooks e fase 2 (redes sociais, videowall, toque, SSO)
  constam do plano em `docs/FUNCIONALIDADES.md` conforme o estágio atual de cada um — confira lá antes de prometer.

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

# DIGITAL ISP × Yeloo Player

Página lida em 11/12/2026: yeloo.com.br/yeloo-player-lp. Uso interno: nada de concorrentes no site.

## O que o Yeloo Player oferece, segundo a página

- **Funções:**
  - painel pelo navegador ou pelo app;
  - monitoramento das telas de qualquer lugar;
  - anúncios e playlists em tempo real;
  - relatório de exibição das campanhas para os clientes;
  - funciona sem internet e sincroniza na volta;
  - telas deitadas e em pé;
  - "Grupo de Mídias" (carrossel);
  - biblioteca de conteúdo premium ("dezenas de mídias").
- **Integrações:**
  - posts e carrosséis do Instagram;
  - mídia programática ("anúncios de grandes anunciantes automaticamente");
  - "mais de 20 temas" ou "mais de 25 conteúdos", atualizados todo dia. Os dois números estão na própria página. Os
    temas são cinema, esporte, humor, memes, charadas, saúde, Brasil, mundo e famosos.
- **Aparelhos:**
  - Android: aparelhos baratos e tablet;
  - Android TV, direto na TV.
  - A página não cita Samsung, LG, Windows nem navegador.
- **Planos e preços:** sem preço na página. O teste grátis é por formulário e depende de contato; o prazo não aparece.
- **Política:**
  - pré-pago de 30 dias;
  - **sem fidelidade**;
  - cancela quando quiser, sem multa.
  - A página não fala de reembolso.
- **Suporte:**
  - WhatsApp, e-mail e telefone. Na página só aparece o WhatsApp.
  - A página promete atendimento "próximo"; não há horário.
  - Há um convite para migrar uma rede DOOH, com reunião marcada.
- **Argumentos de venda:**
  - "milhares de empresas";
  - leve;
  - "só um Android e uma TV";
  - depoimentos de três empresas de mídia;
  - segmentos: mídia indoor, painel de LED, TV corporativa, cardápio, vitrine e TV de prefeitura.
- **Público:** quem vende mídia indoor (DOOH) e quer anunciante e comprovação. Provedor de internet não é o foco.

## 1. Comparação

### Eles têm e nós não

| Item | No DIGITAL ISP |
|---|---|
| Mídia programática (anúncios de redes DOOH automaticamente) | não existe |
| Conteúdos de entretenimento atualizados todo dia (curiosidades, charadas, saúde, Brasil e mundo) | não existe. Temos notícias das agências públicas, clima, cotações e datas comemorativas (`server/tvcorp-fontes.js`, `public/shared/tvcorp-datas.js`) |
| "Sem fidelidade, cancele quando quiser" dito na venda | não existe no site (`site/index.html`). A regra comercial é decisão do dono |
| Convite para migrar uma rede já existente | não existe |
| Painel de LED citado como uso | não existe como oferta. A tela pelo navegador existe (`site/index.html`, Navegador) |
| E-mail e telefone de suporte | não existe no site: só o WhatsApp (`site/index.html`) |

### Nós temos e eles não

| Item | Onde está |
|---|---|
| Revenda em três níveis, planos por número de telas e marca própria (white-label) | `server/revenda.js`, `server/revendas.js`, `server/marca-contas.js`, `server/funcionalidades.js` |
| Domínio próprio da revenda e do cliente | `server/dominios.js`, `public/admin/views/dominios.js` |
| Cobrança por boleto, Pix e cartão, assinatura pelo site | `server/asaas.js`, `server/assinatura.js`, `server/compra-telas.js` |
| Preços públicos e assinatura direta no site | `server/site-planos.js`, `site/index.html` (Planos) |
| Mapa das telas com o estado de cada uma | `public/admin/views/tvcorp-rede.js`, `server/telas-geocode.js` |
| Aviso de tela caída por WhatsApp e e-mail | `public/admin/views/avisos.js`, `server/email.js` |
| Apps Samsung (Tizen) e LG (webOS), navegador como tela | `apps-tv/tizen`, `apps-tv/webos`, `public/tvc/` |
| Instalador pelo celular | `apps-celular/instalador` |
| Controle pelo celular ("Na TV agora") | `public/admin/views/na-tv.js`, `public/admin/views/tvcorp-celular.js` |
| Ao vivo (HLS), YouTube e rádio | `public/admin/views/tvcorp-aovivo.js`, `tvcorp-youtube.js`, `tvcorp-radio.js`, `server/radios.js` |
| Senhas e fila com chamada falada, totem | `server/telas-senha.js`, `public/admin/views/senhas.js` |
| Quadros: relógio, clima, cotações, notícias, QR, contagem e outros | `public/shared/quadros.js`, `public/admin/views/tvcorp-quadros.js`, `tvcorp-gadgets.js` |
| 5.320 templates, 36 nichos premium e 400 modelos prontos | `public/shared/templates-dados.js`, `templates-premium.js`, `public/admin/views/tvcorp-templates.js` |
| Layouts com zonas e videowall | `public/admin/views/tvcorp-layouts.js`, `test/tvcorp-wall.test.js` |
| Alerta em tela cheia | `server/telas.js` |
| Aprovação do que o cliente sobe | `server/tvcorp.js` (aprovação) |
| API e webhooks | `server/tvcorp.js` (integração por API) |
| Modo prefeitura completo | `server/prefeitura.js`, `public/admin/views/prefeitura*.js` |
| Parceiros comerciais | `server/parceiros.js`, `public/admin/views/parceiros.js` |
| Demonstração ao vivo no site | `server/tvcorp-demo-rodizio.js`, `site/index.html` (Ao vivo) |

### Os dois têm, mas o nosso pode melhorar

| Item | Onde está | Como melhorar |
|---|---|---|
| Relatório de exibição para o anunciante | `public/admin/views/tvcorp-relatorios.js`, `server/tvcorp.js` (`/reports/plays`). O módulo `relatorioAnunciante` existia no plano, mas não havia um relatório próprio para o anunciante | **Feito em 11/12:** o comprovante para o anunciante (ver abaixo). Próximo passo: o link do comprovante |
| Instagram | `server/tvcorp-fontes.js` (fonte `instagram`), `public/admin/views/tvcorp-dados.js` | Hoje pede um token do Meta for Developers, difícil para o cliente comum. Falta ligar em um clique |
| Teste grátis | `server/site-planos.js` (`trialDays`), `site/index.html` | O prazo já aparece no cartão do plano. Pode ser mais claro no topo do site |
| Funciona sem internet | `android/`, `server/telas-imagem-offline.js` | O nosso já troca de programação no horário sem rede. Falta dizer isso no site com a mesma clareza do FAQ deles |
| Telas em pé e deitadas | templates com `orient` (`public/shared/templates-catalogo.js`) e girar a tela (`public/admin/views/tvcorp-comandos.js`) | Igual. Nada a fazer |
| Carrossel de mídias | `public/admin/views/tvcorp-playlists.js` | Igual. Nada a fazer |

## 2. Ordem de implantação

Valor para a revenda (R) e para o cliente PJ (C); esforço.

1. **Comprovante de exibição para o anunciante.** Valor alto (R), esforço médio. **Feito em 11/12.**
   - Como funciona: em Relatórios, Comprovante para o anunciante. A revenda marca as peças de um anunciante, escreve o
     nome dele e escolhe o período.
   - O comprovante sai com a marca dela:
     - o total;
     - dia a dia;
     - tela a tela, com a unidade e o endereço.
   - A contagem é a da própria tela, guardada mesmo sem internet. Imprimir gera o PDF.
   - Rota: `GET /api/tvcorp/reports/proof`, guardada pelo módulo do plano.
   - O que ganhamos sobre eles: o comprovante sai com a marca de quem vende e mostra o local de cada tela.
2. **Link do comprovante para o anunciante.** Valor alto (R), esforço médio. **Feito em 12/12.**
   - Feito: "Criar link e copiar" gera `/comprovante/<token>`, sem login, com a marca de quem emite; vale de 30 dias a
     1 ano, pode ser desligado e para se o plano perde o módulo. Tabela nova `tvcorp_proof_links` (só acrescenta).
   - Como fazer: um endereço sem login, com validade, para o anunciante abrir quando quiser, sempre atualizado. Pede uma
     tabela nova no banco (mudança aditiva).
   - O que ganhamos sobre eles: o anunciante confere sozinho, sem pedir relatório.
3. **Conteúdos do dia.** Valor alto (C), esforço médio para alto. **Feito em 12/12.**
   - Feito: as fontes "Você sabia?", "Dica de saúde" e "Charada do dia" em Dados → Notícias
     (`server/conteudos-dia.js`), com 123 textos próprios e 18 fotos do OpenArt (`public/tvcorp/arte/conteudos/`); 8 novos
     por dia de cada tema, em rodízio.
   - Temas: curiosidades do Brasil e do mundo, dicas de saúde e bem-estar e charadas, renovados todo dia.
   - Como fazer: entrar como uma fonte pronta na aba Dados, ao lado das agências públicas, no mesmo formato da notícia
     com foto.
   - O que pesa: a regra do dono é que só notícia com foto vai à tela, e as fotos de cada tema precisam ser feitas no
     OpenArt.
   - O que ganhamos sobre eles:
     - texto próprio, revisado e em português;
     - sem conteúdo de terceiros: nada de memes nem de famosos, que trazem risco de direito de imagem;
     - foto própria em cada tema.
4. **Política comercial clara no site.** Valor alto (R e C), esforço baixo, mas depende do dono. **Em parte em 12/12.**
   - Feito: o site diz que a demonstração abre sem cadastro, cita os conteúdos do dia e a contagem feita sem internet.
   - Falta o dono decidir: "sem fidelidade", "cancele quando quiser", teste grátis (hoje a assinatura pelo site não tem
     dias de teste) e um e-mail de suporte. Não foi escrito nada disso sem a decisão.
   - Itens:
     - "sem fidelidade";
     - "cancele quando quiser";
     - teste grátis com prazo escrito;
     - e-mail e telefone de suporte.
   - O que ganhamos sobre eles: o preço público já está no site; eles não mostram preço.
5. **Instagram em um clique.** Valor alto (C), esforço alto.
   - Como fazer: "Entrar com Instagram" no painel, no lugar de colar um token. Pede um app no Meta com revisão.
   - Até lá: um passo a passo no painel, de esforço baixo. **Feito em 12/12** (6 passos, em Dados → + Notícias →
     Instagram); o clique único segue como proposta.
6. **Migração de rede.** Valor médio (R), esforço médio. **Em parte em 12/12.**
   - Feito: arrastar uma pasta inteira para Mídias (subpastas, só imagens e vídeos, ordem natural); no lote, o andamento
     e um arquivo que falha não para os outros. O site convida quem vem de outro sistema.
   - Falta: copiar a programação de uma planilha.
   - Como fazer:
     - importar as mídias em massa (um ZIP);
     - copiar a programação de uma planilha;
     - oferecer no site, para quem vem de outro sistema.
7. **Mídia programática (DOOH).** Valor alto (R), esforço alto. Integração paga, fica como proposta.
   - Como fazer: ligar a uma plataforma de venda de mídia DOOH. A revenda define:
     - o preço mínimo;
     - quais telas entram;
     - que só os horários vagos são preenchidos.
   - A comprovação entra no mesmo comprovante do item 1.
   - Precisa de contrato com a plataforma e de medição de público.

Ficam como proposta, sem implantar agora:

- os itens 5 (clique único) e 7 (integração paga ou app externo);
- o resto do item 4, que depende de decisão comercial do dono;
- a programação por planilha do item 6.

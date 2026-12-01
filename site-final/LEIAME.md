# Site de vendas ao cliente final (DIGITAL ISP)

Página única para a empresa que quer a TV corporativa no próprio negócio (loja, clínica, restaurante, escritório...), com a
oferta **1 tela por R$ 100 por mês**. HTML e CSS estáticos, sem framework e sem nada carregado de fora (sem CDN, sem Google
Fonts). Não fala de revenda nem de provedor e não cita concorrentes.

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html` | A página e um pequeno script do formulário (abre o WhatsApp com a mensagem pronta) |
| `estilo.css` | O visual, com as mesmas cores do site das revendas (`site/estilo.css`) |
| `LEIAME.md` | Este arquivo. O servidor **não** entrega `.md` deste site pela web |

As fotos de exemplo, os logos, os ícones e a imagem de compartilhamento do site das revendas **não foram copiados**: a página usa os do site das revendas
pelo caminho absoluto (`/img/...`, `/favicon.svg`, `/site.webmanifest`). O servidor procura primeiro em `site-final/` e,
se não achar, entrega de `site/`. Por isso a página precisa ser aberta pelo servidor, e não com dois cliques no arquivo.

Feito para o dono de comércio de bairro que não entende de tecnologia, e para o celular primeiro: frases curtas, letra
grande, contraste alto, sem jargão ("layout", "playlist", "sinalização digital" ficaram de fora; QR Code, HDMI e TV box
vêm explicados em palavras do dia a dia) e um botão de WhatsApp em cada seção.

Seções, na ordem: topo (a frase "Você coloca na TV do seu comércio as suas ofertas, preços e avisos, e muda tudo pelo
celular" e o preço), antes e depois (TV desligada com cartaz de papel × TV com ofertas, desenhados em HTML/CSS), exemplos
por tipo de comércio (18 cartões: padaria, farmácia, mercadinho, lanchonete, pizzaria, açougue, hortifrúti, pet shop, salão
de beleza, barbearia, lava-rápido, açaí e sorveteria, depósito de bebidas, papelaria, oficina, posto, loja de roupas e
material de construção; em cada um, a TV desenhada em HTML/CSS com preços ilustrativos alterna com a arte pronta do sistema
e tem o lugar da foto real do comércio), veja como fica (capturas reais da TV e do celular e as fotos de exemplo de
`site/img/exemplos` e `site/img/layouts`), o que você precisa (TV, internet, celular), passo a passo do zero até a TV
funcionando (5 passos com desenhos em SVG no próprio HTML), o que dá para mostrar, preço, perguntas frequentes e contato.

As TVs desenhadas usam o mesmo bloco (`.tv`, `.tv-tela`, `.tv-destaque`, `.tv-lista`, `.tv-barra`): para criar outra,
copie um `<li class="negocio">` e troque as cores em `style="--cor:…;--fundo:…;--txt:…"`, os textos e o `aria-label`
(a descrição para quem usa leitor de tela). Nenhuma imagem nova foi gerada para este site: as artes e as fotos já
estavam no repositório, e as capturas saíram do próprio sistema.

## Imagens do site novo (`site-final/img/`)

| Pasta | O que é |
|---|---|
| `img/sistema/tela-*-800.webp` e `-1600.webp` | **Capturas reais** do que a TV mostra: layouts de demonstração do sistema (`public/shared/tvcorp-demos.js`: padaria, mercado, lanchonete, farmácia, pet shop, restaurante e senha), abertos pelo link público da demonstração (`/demo/<token>`) num servidor local de teste, em 1600×900. Ficaram de fora as capturas em que o QR code aparecia como um quadro listrado |
| `img/sistema/celular-*-400.webp` e `-780.webp` | **Capturas reais** do painel no celular (390×844, tela de retina): o editor de slide trocando o preço, a prévia "Como aparece na TV" e os modelos prontos. Sem e-mail nem dado pessoal |
| `img/artes/<tipo>-800.webp` e `-1600.webp` | Os **modelos de slide prontos** do sistema, **só as versões sem molduras** (`modelos-slides/sem/`: sem o quadrado da logo nem a faixa branca), um por tipo de comércio; nos cartões, alternam com a tela desenhada com preços |
| `img/negocios/<tipo>-800.webp` e `-1600.webp` | **Fotos reais do comércio com a TV** (ainda não existem; veja abaixo) |

As fotos de `site/img/exemplos` e `site/img/layouts` continuam vindo do site das revendas por `/img/...`.

### Fotos reais dos comércios (para gerar depois)

Cada cartão de "Veja como fica no seu tipo de negócio" já tem o lugar da foto. Basta salvar o arquivo com o nome abaixo, em
16:9 (1600×900 e 800×450, WebP): a foto aparece por cima da TV desenhada. Enquanto o arquivo não existir, a imagem sai
da página sozinha (`onerror`) e o cartão mostra a TV desenhada alternando com a arte do sistema, sem imagem quebrada.

Os nomes (os mesmos das fotos que o dono está gerando): `padaria`, `lanchonete`, `mercadinho`, `acougue`, `hortifruti`,
`petshop`, `barbearia`, `salao`, `lavarapido`, `acai`, `deposito` (cartão "Depósito de bebidas"), `papelaria`, `oficina`,
`farmacia`, `pizzaria` → `site-final/img/negocios/<nome>-800.webp` e `site-final/img/negocios/<nome>-1600.webp`
(ex.: `img/negocios/padaria-800.webp`). Os cartões de posto, loja de roupas e material de construção não têm foto prevista.

`celular` (o dono trocando o preço pelo celular) → `img/negocios/celular-800.webp` e `-1600.webp`: aparece como primeira
foto de "No seu celular", em "Veja como fica"; sem o arquivo, o item inteiro sai da página.

O texto alternativo diz "Foto de exemplo: <tipo> com a TV na parede mostrando ofertas" (e, no celular, "o dono do comércio
trocando o preço da TV pelo celular"); se a foto mostrar outra coisa, ajuste o `alt` em `index.html`.

## Como o servidor entrega (server/site-final.js)

- **No domínio próprio:** quando o Host do pedido está em `SITE_FINAL_HOSTS`, a raiz e os arquivos deste site vêm antes do
  site das revendas. `/admin`, `/api`, `/c/...` e o resto funcionam igual em qualquer endereço. O link "Entrar" leva ao
  `/admin/` do mesmo endereço.
- **Prévia, antes do domínio:** `https://painel.digitalisp.com.br/cliente-final/` (ou qualquer endereço atual do servidor),
  com o cabeçalho `X-Robots-Tag: noindex, nofollow`, fora das buscas. O site das revendas não tem link para a prévia.

## Pôr no ar com o domínio novo

1. **DNS, no Cloudflare da DIGITAL ISP** (a zona do domínio novo na conta central):
   - registro `A` com o nome `@` (o domínio) apontando para o **IPv4 do servidor** (o mesmo `SERVER_IPV4` do `.env`);
   - registro `A` com o nome `www` para o mesmo IP (ou um `CNAME` `www` → domínio); `AAAA` também, se o servidor tiver IPv6;
   - **recomendado: "Somente DNS" (nuvem cinza)**, como os domínios dos clientes: o Caddy emite o certificado sozinho.
     Se preferir **proxied** (nuvem laranja), use o SSL/TLS em **Full (strict)** no Cloudflare. Com o proxy ligado, o IP que
     chega ao servidor é o da Cloudflare (o pega-tudo do Caddy troca o `CF-Connecting-IP` pelo endereço de quem conectou).
2. **Variável** em `~/.config/digitalisp/digitalisp.env` no servidor (veja `.env.exemplo`):
   ```
   SITE_FINAL_HOSTS=seudominio.com.br,www.seudominio.com.br
   ```
   Separe por vírgulas. Cada nome já vale com e sem `www`.
3. **Reiniciar:** `systemctl --user restart digitalisp` (com `export XDG_RUNTIME_DIR=/run/user/$(id -u)` pelo SSH).
4. O "ask" do Caddy (`127.0.0.1:3401`) passa a responder 200 para esses nomes. Assim, o Caddy emite o certificado no
   primeiro acesso pelo pega-tudo de `docs/SERVIDOR.md` ("Domínio próprio"). Nada muda no Caddyfile.
5. **No `index.html`:** ligue as linhas comentadas do `canonical` e do `og:url` com o endereço final e troque
   `og:image`/`twitter:image` de `/img/og-digitalisp.png` para o endereço completo
   (`https://seudominio.com.br/img/og-digitalisp.png`). Algumas redes sociais só leem a imagem com o endereço completo.

## Contato (WhatsApp)

Mesmo número do site das revendas: **(21) 99908-9151** (`https://wa.me/5521999089151`). O texto pronto dos botões é
"Olá! Quero contratar o DIGITAL ISP: 1 tela por R$ 100/mês". Os outros botões têm textos próprios (dúvida, "minha TV
serve?", mais TVs e um por tipo de comércio, com o nome dele). O formulário **não manda nada a servidor nenhum**: abre
o WhatsApp com os dados escritos na mensagem, e a última linha é **"Origem: site cliente final"**, para separar estes contatos dos do site das revendas.
Para trocar o número: substitua `5521999089151` (todos os links e a variável `WHATSAPP` do script) e o texto
`(21) 99908-9151` em `index.html`.

## Frases comerciais para o dono confirmar

Nada de fidelidade, multa, teste grátis, instalação grátis ou prazo foi prometido. Confira e ajuste em `index.html`:

1. **Preço:** "R$ 100 por mês, para 1 TV" e "Valor mensal da licença por TV. A TV e o aparelhinho Android não estão
   incluídos."
2. **Condições:** "Forma de pagamento e outras condições: fale com a gente pelo WhatsApp" (seção Preço) e "Como pago? Fale
   com a gente pelo WhatsApp" (perguntas). Se houver regra de fidelidade, cancelamento, teste ou instalação, escreva aqui.
3. **O que o plano de 1 TV inclui** (lista do cartão de preço): 100 artes prontas, ofertas, cardápio, avisos, fotos,
   vídeos, hora, clima, notícias, QR Code e o funcionamento sem internet. **Confirme que o plano criado no painel
   para essa oferta liga esses módulos.** Os outros itens de "O que dá para mostrar" (chamada de senha, combustível,
   loterias, futebol, Instagram, canal de TV na Samsung) existem no sistema, mas dependem dos módulos do plano.
4. **"Mais TVs: fale com a gente"** e "a gente faz a proposta": não há preço por volume escrito.
5. **"Minha TV serve? Perguntar no WhatsApp"** e "a gente confere": a equipe responde se o modelo da TV serve.
6. **"100 artes prontas"**: os 100 modelos de slide da pasta `modelos-slides/` (troca-se o título). Os recursos de
   "O que dá para mostrar" levam a nota "Alguns recursos dependem do plano".
7. **Instalação (passo 3):** o site diz que o aplicativo **não está na loja de aplicativos da TV** e é instalado pelo
   **Instalador DIGITAL ISP** (app de celular Android que acha a TV no Wi-Fi). É o que o sistema tem hoje
   (`apps-celular/instalador`, `apps-tv/LEIAME.md`). Atenção: na **LG**, o app vai pelo modo desenvolvedor, que
   **expira** se não for renovado; na **Samsung**, também é fora da loja. Se a DIGITAL ISP instala ou orienta a instalação,
   dá para dizer isso no passo 3. Se o app entrar nas lojas, troque o texto.
8. **"Smart TV com Android TV ou Google TV (várias marcas, como Philips, TCL e Sony)":** vale para as TVs dessas marcas que
   rodam Android TV/Google TV; algumas Philips usam outro sistema. O site pede para conferir o modelo pelo WhatsApp.
9. **Passo 2, "o endereço para entrar e a sua senha":** confirme que o cliente recebe usuário e senha do painel (ou troque
   pelo link de controle, se for esse o acesso entregue).
10. **"Logo depois de salvar, a TV já mostra o novo":** a TV confere as mudanças a cada poucos segundos; não há prazo escrito.
11. **"A TV pode ligar e desligar no horário que você escolher"** e **"Muda sozinha pelo horário"**: recursos do painel
    (horário da tela e programação por dia e horário); confirme que estão no plano de 1 TV.
12. **Exemplos por tipo de comércio:** preços, nomes de pets e frases ("Aceitamos Pix", "Entregamos no bairro") são
    **ilustrativos**, marcados "exemplo" e com a nota "Preços e nomes ilustrativos".

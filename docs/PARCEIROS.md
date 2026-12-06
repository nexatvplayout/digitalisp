# Parceiros comerciais

Agentes comerciais (pessoa física com CPF ou jurídica com CNPJ) que indicam clientes e ganham uma porcentagem de cada
negócio. **Não é a revenda** (o provedor, tenant): o parceiro não tem telas no sistema, só os negócios que indicou.
O contrato e a cobrança ficam com o dono: o sistema só registra e calcula.

- Servidor: `server/parceiros.js` (rotas) e `server/parceiros-core.js` (cálculos). Tabelas `isp_parceiro`,
  `isp_parceiro_negocio`, `isp_parceiro_lancamento` (`server/db/schema-digital.js`).
- Superadmin: menu **Parceiros comerciais** (`public/admin/views/parceiros.js`).
- Painel do parceiro: **www.digitalisp.com.br/revenda/** (pedido do dono; `/parceiro/` também abre) (login próprio, fora de `users`; sessão de 7 dias com chave separada).
- Links: `/revenda/demo/<token>` (a tela simulada, sem login) e `/revenda/controle/<token>` (o celular do parceiro
  troca o layout ou liga o rodízio e põe o nome do cliente; a tela confere a cada 2 s). Os layouts vêm da conta escolhida
  no superadmin (padrão: a conta principal), os mesmos do link público de demonstração.

## Regras

- A % é do dono, negócio por negócio (o parceiro nunca define a dele; começa com a "comissão padrão" do parceiro).
- Estimado = mensalidade × % dos negócios **fechados** (recorrente: todo mês; única: até o primeiro pagamento).
- Potencial = o mesmo cálculo para os indicados e em negociação.
- "Pagou" registra o pagamento do cliente: vira **confirmado** com a % congelada. "Repassado" marca que o dono pagou o
  parceiro. A receber = confirmado − repassado.
- O parceiro só vê os negócios dele (o de outro dá 404) e não vê a observação interna nem a conta vinculada.
- Desativar o parceiro derruba as sessões e para os dois links.

## Senha esquecida

- No login do `/revenda` (e do `/admin`) há "Esqueci minha senha": um link de uso único, válido por 1 hora, vai para o e-mail do cadastro (`server/senha-reset.js`, página `/redefinir-senha/<token>`). A resposta é a mesma para login que existe ou não; no máximo 3 e-mails por conta a cada 15 minutos.
- No superadmin, "Redefinir senha (link por e-mail)" manda o mesmo link para o parceiro ou para o administrador da revenda. "Gerar nova senha" continua existindo (senha provisória mostrada na tela).
- A equipe da plataforma (superadmin) não usa o link.

## Próximas etapas sugeridas

1. Link/QR de indicação com rastreio (o cliente se cadastra pelo site e o lead cai no parceiro).
2. Funil com etapas e lembretes; metas e níveis de comissão (bronze/prata/ouro), ranking.
3. Termo de parceria para aceite no primeiro acesso (com data e IP).
4. Simulador de proposta (telas × plano) gerando PDF com a marca; kit de apresentação em PDF.
5. Avisos por WhatsApp Web (cliente pagou, comissão repassada) e relatório mensal do repasse (CSV/PDF).
6. Treinamento/FAQ do parceiro e vídeos curtos de venda.

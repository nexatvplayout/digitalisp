// A chamada de senha em um clique (DIGITAL ISP, 29/11, pedido do dono): os modelos por segmento. Cada modelo traz as filas
// (nome, letra e se tem a prioritária da lei) e a configuração do painel (título, voz, classificação de risco, totem que
// imprime). O painel cria só as filas cuja letra ainda não existe na unidade; o resto continua como estava.
// Letras: até 3, sem repetir no mesmo modelo (a prioritária vira <letra>P: AP001).
// Modelo com `layout` e `orders` (a Lanchonete, 01/12): também põe o painel da TV da unidade (o layout, na própria unidade) e
// grava os textos do cartão "pronto" e da faixa do modo Pedidos (PUT .../queue/orders/config).

const F = (name, prefix, priority = true) => Object.freeze({ name, prefix, priority });

export const SENHA_MODELOS = Object.freeze([
  { key: 'loterica', label: 'Lotérica', icon: '🍀', title: 'Lotérica', desc: 'Pagamentos e saques no caixa, apostas e bolões.',
    services: [F('Pagamentos e saques', 'C'), F('Apostas e bolões', 'A', false)] },
  { key: 'banco', label: 'Banco e cooperativa', icon: '🏦', title: 'Atendimento', desc: 'Caixa, gerência e abertura de conta.',
    services: [F('Caixa', 'C'), F('Gerência e negócios', 'G'), F('Abertura de conta', 'A')] },
  { key: 'loja', label: 'Loja', icon: '🛍️', title: 'Atendimento', desc: 'Vendas, trocas e devoluções, retirada de compras e crediário.',
    services: [F('Vendas', 'V'), F('Trocas e devoluções', 'T', false), F('Retirada de compras', 'R', false), F('Crediário', 'C')] },
  // 01/12 (pedido do dono): a lanchonete no modo Pedidos. O pedido entra em PREPARANDO e vai para PRONTO na TV (o painel
  // queue-pedidos, com o cartão grande do pedido pronto); o atendente lança e marca pelos botões de pedido (Senhas → Pedidos
  // ou o link do guichê)
  { key: 'pedidos', label: 'Lanchonete', icon: '🍟', title: 'Pedidos', desc: 'Modo Pedidos: PREPARANDO | PRONTO na TV, o cartão grande quando o pedido fica pronto e os botões de pedido no guichê.',
    services: [F('Pedidos', 'P', false)], layout: 'queue-pedidos',
    orders: Object.freeze({ title: 'Ficou pronto!', hint: 'Vá até o balcão e retire seu pedido. Bom apetite :)', message: 'Acompanhe o seu pedido nesta tela', seconds: 8 }) },
  { key: 'lanchonete', label: 'Lanchonete e restaurante', icon: '🍔', title: 'Pedidos', desc: 'O número do pedido na tela quando fica pronto (balcão e retirada).',
    services: [F('Pedidos no balcão', 'P', false), F('Retirada do delivery', 'R', false)], voice: true, print: true },
  { key: 'balcao', label: 'Padaria, açougue e balcão', icon: '🥖', title: 'Balcão', desc: 'A vez no açougue, nos frios e na padaria.',
    services: [F('Açougue', 'A'), F('Frios e laticínios', 'F'), F('Padaria', 'P')] },
  { key: 'farmacia', label: 'Farmácia', icon: '💊', title: 'Farmácia', desc: 'Atendimento, receitas e aplicação de injetáveis.',
    services: [F('Atendimento', 'A'), F('Receitas e controlados', 'R'), F('Aplicação de injetáveis', 'I')] },
  { key: 'clinica', label: 'Clínica e consultório', icon: '🩺', title: 'Recepção', desc: 'Recepção, consultas, exames e retorno.',
    services: [F('Recepção e agendamento', 'A'), F('Consulta', 'C'), F('Exames', 'E'), F('Retorno', 'R')] },
  { key: 'laboratorio', label: 'Laboratório', icon: '🧪', title: 'Laboratório', desc: 'Cadastro, coleta e entrega de resultados.',
    services: [F('Cadastro', 'A'), F('Coleta', 'C'), F('Resultados', 'R')] },
  { key: 'hospital', label: 'Hospital e pronto-socorro', icon: '🏥', title: 'Pronto atendimento', desc: 'Acolhimento com classificação de risco por cor, recepção, exames e visitas.',
    services: [F('Acolhimento e triagem', 'T'), F('Recepção', 'R'), F('Exames', 'E'), F('Visitas', 'V', false)], risk: true },
  { key: 'reparticao', label: 'Repartição pública', icon: '🏛️', title: 'Atendimento ao cidadão', desc: 'Atendimento geral, protocolo e tributos.',
    services: [F('Atendimento geral', 'A'), F('Protocolo', 'P'), F('Tributos e IPTU', 'T')] },
  { key: 'cartorio', label: 'Cartório', icon: '📜', title: 'Cartório', desc: 'Firmas e autenticações, certidões e escrituras.',
    services: [F('Firmas e autenticações', 'F'), F('Certidões', 'C'), F('Escrituras', 'E')] },
  { key: 'provedor', label: 'Provedor e telefonia', icon: '📶', title: 'Atendimento', desc: 'Vendas, suporte técnico e financeiro.',
    services: [F('Vendas', 'V'), F('Suporte técnico', 'S'), F('Financeiro', 'F')] },
  { key: 'oficina', label: 'Oficina e auto center', icon: '🔧', title: 'Atendimento', desc: 'Orçamento, entrega e retirada do veículo.',
    services: [F('Orçamento', 'O', false), F('Entrega do veículo', 'E', false), F('Retirada do veículo', 'R', false)] },
  { key: 'petshop', label: 'Pet shop e veterinária', icon: '🐾', title: 'Atendimento', desc: 'Consulta, vacina e banho e tosa.',
    services: [F('Consulta', 'C', false), F('Vacina', 'V', false), F('Banho e tosa', 'B', false)] },
  { key: 'escola', label: 'Escola e secretaria', icon: '🎓', title: 'Secretaria', desc: 'Secretaria, matrículas e financeiro.',
    services: [F('Secretaria', 'S'), F('Matrículas', 'M'), F('Financeiro', 'F')] },
  { key: 'simples', label: 'Só uma fila', icon: '🔢', title: 'Atendimento', desc: 'O mais simples: uma fila só, com a prioritária da lei.',
    services: [F('Atendimento', 'A')] },
].map((m) => Object.freeze({ voice: true, print: true, risk: false, ...m, services: Object.freeze(m.services) })));

export const SENHA_MODELO = Object.freeze(Object.fromEntries(SENHA_MODELOS.map((m) => [m.key, m])));

/** As filas do modelo que ainda faltam na unidade (pela letra, sem diferenciar maiúscula). */
export function filasQueFaltam(modelo, existentes = []) {
  const tem = new Set(existentes.map((s) => String(s.prefix || '').toUpperCase()));
  return (modelo?.services || []).filter((s) => !tem.has(s.prefix.toUpperCase()));
}

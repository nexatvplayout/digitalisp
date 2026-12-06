// PARCEIROS COMERCIAIS (DIGITAL ISP): as contas sem banco. O parceiro é um agente comercial (pessoa física com CPF ou
// jurídica com CNPJ) que indica clientes e ganha uma porcentagem de cada negócio. Não confundir com a revenda (o provedor,
// tenant): o parceiro não tem telas nem clientes no sistema, só os negócios que indicou.
// O sistema não cobra o cliente nem paga o parceiro: o dono registra quando o cliente pagou (vira "confirmado") e quando
// repassou a comissão ao parceiro ("repassado"). Aqui ficam os cálculos, iguais no servidor, no painel e nos testes.

import { ehYoutube, youtubeDe } from '../public/shared/youtube.js';

export const STATUS_NEGOCIO = {
  lead: 'Indicado',
  negociacao: 'Em negociação',
  fechado: 'Fechado (cliente ativo)',
  perdido: 'Não fechou',
  cancelado: 'Cancelado',
};
export const MODOS_COMISSAO = { recorrente: 'Todo mês (recorrente)', unica: 'Uma vez só (primeiro pagamento)' };
/** Os negócios que o parceiro ainda pode editar (os dados do cliente); depois o dono cuida. */
export const EDITAVEL_PELO_PARCEIRO = new Set(['lead']);

/** A porcentagem limpa: número de 0 a 100 com até 2 casas, ou null (a definir). Lança Error se inválida. */
export function limparPct(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw Object.assign(new Error('A porcentagem vai de 0 a 100.'), { status: 400 });
  return Math.round(n * 100) / 100;
}

/** Centavos limpos (inteiro ≥ 0) ou null. Aceita número em centavos. */
export function limparCentavos(v, { obrigatorio = false, rotulo = 'Valor' } = {}) {
  if (v === null || v === undefined || v === '') {
    if (obrigatorio) throw Object.assign(new Error(`${rotulo}: informe o valor.`), { status: 400 });
    return null;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 1_000_000_000) throw Object.assign(new Error(`${rotulo}: inteiro em centavos, 0 ou mais.`), { status: 400 });
  return n;
}

/** A comissão em centavos de um valor (centavos) com a porcentagem: arredonda para o centavo mais próximo. */
export function comissaoCents(valorCents, pct) {
  const v = Number(valorCents); const p = Number(pct);
  if (!Number.isFinite(v) || !Number.isFinite(p) || v <= 0 || p <= 0) return 0;
  return Math.round((v * p) / 100);
}

/** A referência (mês de competência) "AAAA-MM"; vazio = o mês de `t`. Lança Error se inválida. */
export function limparReferencia(v, t = Date.now()) {
  const s = String(v ?? '').trim();
  if (!s) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw Object.assign(new Error('Mês de referência: AAAA-MM (ex.: 2026-12).'), { status: 400 });
  return s;
}

/**
 * O estimado de um negócio: quanto o parceiro deve ganhar por mês com ele (centavos), pelo combinado.
 * - fechado + recorrente: mensalidade × %, todo mês;
 * - fechado + única: mensalidade × % até o primeiro pagamento confirmado; depois 0;
 * - lead / negociação: entra no "potencial", não no estimado;
 * - sem % ou sem mensalidade: 0 (a definir).
 */
export function estimadoDoNegocio(n, confirmados = 0) {
  if (!n || n.status !== 'fechado') return 0;
  const c = comissaoCents(n.mensalidadeCents, n.comissaoPct);
  if (n.comissaoModo === 'unica' && confirmados > 0) return 0;
  return c;
}
/** O potencial (negócios ainda abertos: indicado ou em negociação) com o combinado até aqui. */
export function potencialDoNegocio(n) {
  if (!n || !['lead', 'negociacao'].includes(n.status)) return 0;
  return comissaoCents(n.mensalidadeCents, n.comissaoPct);
}

/**
 * O resumo financeiro do parceiro.
 * negocios: [{ id, status, mensalidadeCents, comissaoPct, comissaoModo }]
 * lancamentos: [{ negocioId, comissaoCents, pagoEm, repassadoEm }]
 * Devolve centavos: estimadoMensal (fechados), potencial (abertos), confirmado (cliente pagou), repassado (o dono pagou o
 * parceiro), aReceber (confirmado − repassado) e as contagens.
 */
export function resumoParceiro(negocios = [], lancamentos = []) {
  const porNegocio = new Map();
  for (const l of lancamentos) if (l.pagoEm) porNegocio.set(Number(l.negocioId), (porNegocio.get(Number(l.negocioId)) || 0) + 1);
  let estimadoMensal = 0; let potencial = 0; let confirmado = 0; let repassado = 0;
  const contagem = Object.fromEntries(Object.keys(STATUS_NEGOCIO).map((k) => [k, 0]));
  for (const n of negocios) {
    estimadoMensal += estimadoDoNegocio(n, porNegocio.get(Number(n.id)) || 0);
    potencial += potencialDoNegocio(n);
    if (contagem[n.status] !== undefined) contagem[n.status]++;
  }
  for (const l of lancamentos) {
    if (!l.pagoEm) continue;
    const c = Number(l.comissaoCents) || 0;
    confirmado += c;
    if (l.repassadoEm) repassado += c;
  }
  return { estimadoMensal, potencial, confirmado, repassado, aReceber: confirmado - repassado, negocios: negocios.length, contagem };
}

/* ------------------------------------------------------------------ o par de links da demonstração do parceiro
   Estado do controle (o que o celular do parceiro manda a demonstração mostrar):
   { modo: 'auto' | 'fixo', layoutId, seconds, cliente (o nome na faixa), v (versão: muda a cada troca) } */
export const DEMO_SEG = 60;
export const DEMO_SEG_MIN = 8;
export const DEMO_SEG_MAX = 600;
/** Um link do YouTube aceito (vídeo, ao vivo ou canal), limpo; o resto vira ''. */
export function linkYoutube(v) {
  const s = String(v ?? '').trim().slice(0, 200);
  const y = /^https:\/\//.test(s) && ehYoutube(s) ? youtubeDe(s) : null;
  return y && (y.v || y.c) ? s : ''; // o @nome do canal não toca no quadro: só vídeo (v) ou canal (UC…)
}
/** O layout escolhido para cada negócio: ids 9000 a 9999, nomes de desenho; 'auto' tira a escolha. */
export function limparPorNegocio(o) {
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const [k, d] of Object.entries(o).slice(0, 200)) if (/^9\d{3}$/.test(k) && /^[a-zA-Z]{3,12}$/.test(String(d)) && d !== 'auto') out[k] = String(d);
  return out;
}
export function limparEstadoDemo(v = {}, antes = {}) {
  const lid = Number(v.layoutId ?? antes.layoutId);
  const cliente = String(v.cliente ?? antes.cliente ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return {
    modo: (v.modo ?? antes.modo) === 'fixo' ? 'fixo' : 'auto',
    layoutId: Number.isInteger(lid) && lid > 0 ? lid : null,
    seconds: DEMO_SEG, // sempre 1 minuto por tela (pedido do dono); o intervalo não é mais escolhido no controle
    cliente,
    // o desenho das telas: 'auto' (cada negócio no seu) ou um só para todas (as chaves de server/parceiros-cenas.js DESENHOS)
    faixa: (v.faixa ?? antes.faixa) !== false, // o texto rolante embaixo: ligado, a não ser que o controle desligue
    faixaNoticias: Boolean(v.faixaNoticias ?? antes.faixaNoticias),
    velocidade: ['lenta', 'normal', 'rapida'].includes(v.velocidade ?? antes.velocidade) ? (v.velocidade ?? antes.velocidade) : 'normal', // da faixa rolante
    legenda: Boolean(v.legenda ?? antes.legenda),
    radio: /^[0-9a-z]{4,24}$/i.test(String(v.radio ?? antes.radio ?? '')) ? String(v.radio ?? antes.radio) : '', // a rádio dos layouts sem vídeo (id da lista)
    porNegocio: limparPorNegocio(v.porNegocio ?? antes.porNegocio), // o layout de um negócio só: { id da cena: desenho } // a legenda do vídeo do YouTube: desligada, a não ser que o controle ligue // a faixa passa as manchetes do dia no lugar dos avisos
    // o vídeo do YouTube da demonstração (o link que o parceiro cola no controle); vazio = o canal da conta da demonstração
    youtube: linkYoutube(v.youtube ?? antes.youtube),
    desenho: /^[a-zA-Z]{3,12}$/.test(String(v.desenho ?? antes.desenho ?? '')) ? String(v.desenho ?? antes.desenho) : 'auto',
    v: (Number(antes.v) || 0) + 1,
  };
}

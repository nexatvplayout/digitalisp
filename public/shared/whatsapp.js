// DIGITAL ISP · avisos pelo WhatsApp Web (sem API e sem contrato): o painel monta o link de conversa do WhatsApp com o
// número e a mensagem prontos; a pessoa clica, o WhatsApp abre (o Web no computador, o app no celular) já na conversa e
// ela só aperta enviar. Sem robô, sem chave, sem nada guardado na Meta.
//
// Este é o ÚNICO ponto do código com o endereço do WhatsApp (WA_BASE). O teste do painel (test/tvcorp-painel.test.js)
// proíbe endereços de fora nos scripts do painel e abre exceção só para esta constante, neste arquivo.
// Usado pelo painel (public/admin/whatsapp.js, o botão) e pelo servidor (server/revenda.js, o telefone de cada aviso).

/** O começo do link de conversa: WA_BASE + número + "?text=" + a mensagem codificada. */
export const WA_BASE = 'https://wa.me/';

/**
 * O número no formato internacional do Brasil para o link: 55 + DDD + número, só dígitos (12 ou 13 dígitos).
 * Aceita o que se digita no cadastro: com máscara, com +55, com o 0 da operadora na frente ("021 ..."). Um número que
 * começa com "+" de outro país fica como está (8 a 15 dígitos). E-mail, texto ou número curto: null.
 * Número de 11 dígitos começando com 55 é do DDD 55 (RS), não o código do país: ganha o 55 na frente.
 */
export function numeroWhatsapp(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw || raw.includes('@') || /[a-z]/i.test(raw.replace(/^tel:/i, ''))) return null;
  let d = raw.replace(/\D/g, '');
  if (raw.replace(/^tel:/i, '').trim().startsWith('+')) {
    if (d.startsWith('55')) return /^55[1-9]{2}\d{8,9}$/.test(d) ? d : null;
    return /^[1-9]\d{7,14}$/.test(d) ? d : null;
  }
  d = d.replace(/^0+/, ''); // 0 da ligação interurbana ("0 21 ...")
  if (/^[1-9]{2}\d{8,9}$/.test(d)) return `55${d}`; // DDD + número (fixo com 8, celular com 9)
  if (/^55[1-9]{2}\d{8,9}$/.test(d)) return d; // já com o 55 do Brasil
  return null;
}

/** O primeiro dos valores que é um número de WhatsApp válido (já normalizado), ou null. */
export const primeiroWhatsapp = (...valores) => {
  for (const v of valores.flat()) { const n = numeroWhatsapp(v); if (n) return n; }
  return null;
};

/** O link de conversa (texto opcional, codificado). Número inválido: null. */
export function linkWhatsapp(numero, texto = '') {
  const n = numeroWhatsapp(numero);
  if (!n) return null;
  const t = String(texto ?? '').trim();
  return `${WA_BASE}${n}${t ? `?text=${encodeURIComponent(t)}` : ''}`;
}

const pad = (n) => String(n).padStart(2, '0');
/** "02/12 às 14:05" (hora local). */
export const dataHora = (ms) => { const d = new Date(Number(ms)); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** "R$ 1.234,50" (com espaço comum: a mensagem vai para o WhatsApp). */
export const reais = (cents) => `R$ ${(Number(cents || 0) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
/** "2026-12-10" -> "10/12/2026". */
export const dataBr = (iso) => String(iso || '').split('-').reverse().join('/');
/** "Olá, Ana Souza!" (o nome do cadastro: pode ser o da empresa, por isso inteiro); sem nome, "Olá!". */
const ola = (nome) => { const p = String(nome || '').trim().replace(/\s+/g, ' '); return p ? `Olá, ${p}!` : 'Olá!'; };
const assina = (a) => (String(a || '').trim() ? ` — ${String(a).trim()}` : '');

/**
 * O aviso de tela fora do ar: "Olá, Ana! A tela Recepção (Loja Centro) está sem sinal desde 02/12 às 14:05. Pode conferir
 * se a TV e o aparelho estão ligados e na internet? — Provedor X". Tela que nunca deu sinal: "ainda não deu sinal".
 */
export function mensagemTelaFora({ nome, tela, unidade, desde, assinatura } = {}) {
  const qual = `A tela ${String(tela || '').trim() || 'sem nome'}${String(unidade || '').trim() ? ` (${String(unidade).trim()})` : ''}`;
  const estado = desde ? `está sem sinal desde ${dataHora(desde)}` : 'ainda não deu sinal';
  return `${ola(nome)} ${qual} ${estado}. Pode conferir se a TV e o aparelho estão ligados e na internet?${assina(assinatura)}`;
}

/**
 * A cobrança de uma fatura em aberto: o valor, o vencimento (e se já venceu) e o link de pagamento, se a fatura tiver.
 */
export function mensagemCobranca({ nome, descricao, valorCents, vencimento, vencida = false, link, assinatura } = {}) {
  const oque = String(descricao || '').trim() || 'mensalidade';
  const pagar = String(link || '').trim() ? ` Para pagar: ${String(link).trim()}` : '';
  return `${ola(nome)} ${vencida ? 'Consta em aberto' : 'Lembrete'}: ${oque}, no valor de ${reais(valorCents)}, ${vencida ? 'venceu' : 'vence'} em ${dataBr(vencimento)}.${pagar} Se já pagou, desconsidere.${assina(assinatura)}`;
}

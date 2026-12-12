// DIGITAL ISP · os SPOTS (11/12): a lista de áudios que INTERROMPE a programação em horários marcados (a cada N minutos ou em
// horários fixos), por tela, grupo, unidade ou layout. Na hora, a TV cala a rádio, o som de fundo, o vídeo e o YouTube, toca
// os áudios do spot em sequência e depois devolve o som da programação.
//
// Puro (sem banco nem relógio): usado pelo servidor (server/spots.js, conferir o que o painel manda), pelo painel e pelos
// testes. Os apps repetem a mesma conta de spotNaHora (android core/Spots.kt e apps-tv comum/js/nucleo.js).
//
// O contrato na tela (signage.spots, o app antigo ignora):
//   { id: 'p3', name, tracks: [{ url, name }], volume: 10..100, days: [0..6] (vazio = todos),
//     every: minutos (0 = só os horários), from, to: a faixa do "a cada" em minutos do dia, times: [minutos do dia],
//     blocks: ['s12', …] (só nesses blocos da grade, isto é, nos layouts escolhidos) ou ausente (qualquer bloco) }

export const SPOT_LIMITS = Object.freeze({ porEmpresa: 30, faixas: 20, horarios: 48, everyMin: 5, everyMax: 720, nome: 80 });

const HM_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** "08:30" -> 510; inválido -> null. */
export function hmMin(s) {
  const m = HM_RE.exec(String(s ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
/** 510 -> "08:30". */
export const minHm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** A hora como "HH:MM" ou já em minutos do dia (o que o GET devolve), até max; inválida -> null. */
const minOu = (v, max) => (typeof v === 'number' ? (Number.isInteger(v) && v >= 0 && v <= max ? v : null) : hmMin(v));
const erro = (msg) => Object.assign(new Error(msg), { status: 400 });

/**
 * Confere e limpa o spot que o painel manda. b: { nome, itens: [ids de áudio], modo: 'intervalo'|'horarios', intervalo,
 * horarios: ['09:00', …], dias: [0..6], de: '08:00', ate: '22:00', layouts: [ids], volume, ativo }. O alcance (scope) é
 * conferido à parte (cleanTvcScope). Lança erro 400 com a mensagem para a pessoa.
 */
export function limparSpot(b = {}) {
  const nome = String(b.nome ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, SPOT_LIMITS.nome);
  if (!nome) throw erro('Dê um nome ao spot (ex.: Ofertas do dia).');
  const itens = [...new Set((Array.isArray(b.itens) ? b.itens : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!itens.length) throw erro('Escolha pelo menos um áudio para o spot.');
  if (itens.length > SPOT_LIMITS.faixas) throw erro(`No máximo ${SPOT_LIMITS.faixas} áudios por spot.`);
  const modo = b.modo === 'horarios' ? 'horarios' : 'intervalo';
  let intervalo = 0; let horarios = [];
  if (modo === 'intervalo') {
    intervalo = Math.round(Number(b.intervalo));
    if (!Number.isFinite(intervalo) || intervalo < SPOT_LIMITS.everyMin || intervalo > SPOT_LIMITS.everyMax) throw erro(`O intervalo vai de ${SPOT_LIMITS.everyMin} a ${SPOT_LIMITS.everyMax} minutos.`);
  } else {
    const hs = (Array.isArray(b.horarios) ? b.horarios : String(b.horarios ?? '').split(/[\s,;]+/)).filter((x) => String(x).trim());
    for (const h of hs) { const m = minOu(h, 1439); if (m == null) throw erro(`Horário inválido: "${h}". Use HH:MM, como 09:30.`); horarios.push(m); }
    horarios = [...new Set(horarios)].sort((x, y) => x - y);
    if (!horarios.length) throw erro('Diga pelo menos um horário (ex.: 09:00, 12:00, 18:00).');
    if (horarios.length > SPOT_LIMITS.horarios) throw erro(`No máximo ${SPOT_LIMITS.horarios} horários por spot.`);
  }
  const dias = [...new Set((Array.isArray(b.dias) ? b.dias : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  const de = b.de == null || b.de === '' ? 0 : minOu(b.de, 1439);
  const ate0 = b.ate == null || b.ate === '' ? 1440 : minOu(b.ate, 1440);
  if (de == null || ate0 == null) throw erro('A faixa do dia: use HH:MM, como 08:00 e 22:00.');
  const ate = ate0 === 0 ? 1440 : ate0;
  if (modo === 'intervalo' && ate <= de) throw erro('O fim da faixa do dia vem depois do começo (ex.: das 08:00 às 22:00).');
  const layouts = [...new Set((Array.isArray(b.layouts) ? b.layouts : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
  const volume = Math.min(100, Math.max(10, Math.round(Number(b.volume) || 100)));
  return { nome, itens, modo, intervalo, horarios, dias, de, ate, layouts, volume, ativo: b.ativo !== false };
}

/**
 * O spot toca neste minuto? s: o contrato ({ days, every, from, to, times }); l: a hora local { dow, minuto }.
 * "A cada 15 min das 08:00 às 22:00" toca às 08:00, 08:15… até 21:45 (o fim não entra).
 */
export function spotNaHora(s, l) {
  if (!s || !l) return false;
  if (Array.isArray(s.days) && s.days.length && !s.days.includes(l.dow)) return false;
  if (Array.isArray(s.times) && s.times.includes(l.minuto)) return true;
  const every = Number(s.every) || 0;
  if (every <= 0) return false;
  const from = Number(s.from) || 0; const to = s.to == null ? 1440 : Number(s.to);
  return l.minuto >= from && l.minuto < to && (l.minuto - from) % every === 0;
}

/** As próximas n vezes que o spot toca a partir da hora local l ({ dow, minuto }), como { dia: 0..6, minuto } (para o painel). */
export function proximasVezes(s, l, n = 3) {
  const out = [];
  for (let k = 1; k <= 7 * 1440 && out.length < n; k++) {
    const t = l.minuto + k; const dow = (l.dow + Math.floor(t / 1440)) % 7; const minuto = t % 1440;
    if (spotNaHora(s, { dow, minuto })) out.push({ dia: dow, minuto });
  }
  return out;
}

/** O spot guardado (linha limpa) no formato do contrato, sem as faixas (o servidor completa tracks e blocks). */
export const regraDoSpot = (sp) => ({
  days: sp.dias || [], every: sp.modo === 'intervalo' ? sp.intervalo : 0,
  from: sp.modo === 'intervalo' ? sp.de : 0, to: sp.modo === 'intervalo' ? sp.ate : 1440,
  times: sp.modo === 'horarios' ? sp.horarios : [],
});

/** Texto curto para a lista do painel: "a cada 15 min, das 08:00 às 22:00, seg a sex". */
export function textoDoSpot(sp) {
  const NOMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const dias = !sp.dias?.length || sp.dias.length === 7 ? 'todos os dias' : sp.dias.join(',') === '1,2,3,4,5' ? 'seg a sex' : sp.dias.map((d) => NOMES[d]).join(', ');
  const quando = sp.modo === 'horarios' ? `às ${sp.horarios.map(minHm).join(', ')}`
    : `a cada ${sp.intervalo} min${sp.de === 0 && sp.ate === 1440 ? '' : `, das ${minHm(sp.de)} às ${minHm(sp.ate % 1440)}`}`;
  return `${quando}, ${dias}`;
}

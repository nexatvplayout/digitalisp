// Os quadros da tela (29/11): as listas e o desenho dos que não dependem de fonte de fora (combustível e balança). O mesmo
// código no servidor (server/quadros.js) e no painel (a prévia ao vivo do editor dos gadgets).

export const LOTERIAS = Object.freeze([
  ['megasena', 'Mega-Sena'], ['lotofacil', 'Lotofácil'], ['quina', 'Quina'], ['lotomania', 'Lotomania'], ['timemania', 'Timemania'],
  ['duplasena', 'Dupla Sena'], ['diadesorte', 'Dia de Sorte'], ['supersete', 'Super Sete'], ['maismilionaria', '+Milionária'],
].map(([key, label]) => Object.freeze({ key, label })));
export const LIGAS = Object.freeze([
  ['bra.1', 'Brasileirão Série A'], ['bra.2', 'Brasileirão Série B'], ['bra.copa_do_brazil', 'Copa do Brasil'],
  ['conmebol.libertadores', 'Libertadores'], ['conmebol.sudamericana', 'Sul-Americana'],
  ['uefa.champions', 'Champions League'], ['eng.1', 'Campeonato Inglês'], ['esp.1', 'Campeonato Espanhol'], ['ita.1', 'Campeonato Italiano'],
].map(([key, label]) => Object.freeze({ key, label })));
export const COMBUSTIVEIS = Object.freeze(['Gasolina comum', 'Gasolina aditivada', 'Etanol', 'Diesel S10', 'Diesel S500', 'GNV']);

export const brl = (n, d = 2) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: d, maximumFractionDigits: d });

/** O item "board" do combustível e da balança (os dados já limpos). */
export function boardLocal(id, kind, d) {
  const base = { id, kind: 'board', look: kind };
  if (kind === 'fuel') {
    return { ...base, title: d.title || 'Preços de hoje', head: ['Combustível', 'R$/litro'], rows: (d.items || []).map((x) => ({ c: [x.name, brl(x.price, 3)], ...(x.hl ? { hl: true } : {}) })), foot: [d.note || 'Preço por litro', d.payment].filter(Boolean).join(' · ') };
  }
  if (kind === 'scale') {
    const r = d.reading;
    if (!r) return { ...base, title: d.title || 'Balança', tiles: [{ label: 'Peso', value: '0,000 kg' }, { label: 'Preço do kg', value: '—' }, { label: 'Total', value: brl(0), hl: true }], foot: 'Coloque o produto na balança' };
    const total = Math.round(r.kg * r.pricePerKg * 100) / 100;
    return { ...base, title: d.title || 'Balança', sub: r.product || '', tiles: [{ label: 'Peso', value: `${Number(r.kg).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg` }, { label: 'Preço do kg', value: brl(r.pricePerKg) }, { label: 'Total', value: brl(total), hl: true }] };
  }
  return null;
}

/** Um exemplo para a prévia, enquanto o resultado de verdade não chega (loteria e futebol vêm de fora). */
export function boardExemplo(kind, d = {}) {
  if (kind === 'lottery') {
    const nome = LOTERIAS.find((l) => l.key === d.game)?.label || 'Mega-Sena';
    return { kind: 'board', look: 'lottery', title: d.title || nome, sub: 'Concurso 0000 · exemplo', balls: ['04', '12', '23', '35', '41', '58'], rows: [{ c: ['Próximo sorteio', 'Estimativa R$ 3.000.000'], hl: true }], foot: 'Resultado oficial da CAIXA' };
  }
  if (kind === 'football') {
    const nome = LIGAS.find((l) => l.key === d.league)?.label || 'Campeonato';
    return d.mode === 'games'
      ? { kind: 'board', look: 'football', title: d.title || nome, sub: 'Jogos da rodada · exemplo', rows: [{ c: ['Time A', '2 × 1', 'Time B', 'Fim'] }, { c: ['Time C', '×', 'Time D', '18:30'] }], foot: 'Placar ESPN' }
      : { kind: 'board', look: 'football', title: d.title || nome, sub: 'Classificação · exemplo', head: ['#', 'Time', 'P', 'J', 'SG'], rows: [['1', 'Time A', '70', '35', '30'], ['2', 'Time B', '66', '35', '22'], ['3', 'Time C', '60', '35', '12']].map((c, i) => ({ c, ...(i < 2 ? { hl: true } : {}) })), foot: 'Fonte: ESPN' };
  }
  return null;
}

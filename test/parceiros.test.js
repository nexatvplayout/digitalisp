// PARCEIROS COMERCIAIS: os cálculos (server/parceiros-core.js). A comissão é mensalidade × % do negócio; "fechado" entra no
// estimado (todo mês, ou só até o primeiro pagamento na comissão única); indicado e em negociação entram no potencial; o
// confirmado é o que o cliente pagou; a receber = confirmado − repassado.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../server/parceiros-core.js';

test('parceiros: comissão em centavos, arredondada', () => {
  assert.equal(C.comissaoCents(10000, 10), 1000);
  assert.equal(C.comissaoCents(19990, 15), 2999); // 2998,5 -> 2999
  assert.equal(C.comissaoCents(33333, 12.5), 4167); // 4166,6 -> 4167
  assert.equal(C.comissaoCents(10000, 0), 0);
  assert.equal(C.comissaoCents(null, 10), 0);
  assert.equal(C.comissaoCents(10000, null), 0);
  assert.equal(C.comissaoCents(-5, 10), 0);
});

test('parceiros: porcentagem, centavos e mês de referência limpos', () => {
  assert.equal(C.limparPct('12,5'), 12.5);
  assert.equal(C.limparPct(' 7.333 '), 7.33);
  assert.equal(C.limparPct(''), null);
  assert.equal(C.limparPct(null), null);
  assert.throws(() => C.limparPct(101), /0 a 100/);
  assert.throws(() => C.limparPct(-1), /0 a 100/);
  assert.throws(() => C.limparPct('abc'), /0 a 100/);
  assert.equal(C.limparCentavos(4990), 4990);
  assert.equal(C.limparCentavos(''), null);
  assert.throws(() => C.limparCentavos(1.5), /centavos/);
  assert.throws(() => C.limparCentavos(null, { obrigatorio: true }), /informe/);
  assert.equal(C.limparReferencia('2026-12'), '2026-12');
  assert.equal(C.limparReferencia('', new Date(2026, 0, 15).getTime()), '2026-01');
  assert.throws(() => C.limparReferencia('2026-13'), /AAAA-MM/);
  assert.throws(() => C.limparReferencia('12/2026'), /AAAA-MM/);
});

test('parceiros: estimado × potencial × confirmado × repassado', () => {
  const negocios = [
    { id: 1, status: 'fechado', mensalidadeCents: 20000, comissaoPct: 10, comissaoModo: 'recorrente' }, // 2000/mês
    { id: 2, status: 'fechado', mensalidadeCents: 50000, comissaoPct: 20, comissaoModo: 'unica' }, // 10000 uma vez (já pago abaixo)
    { id: 3, status: 'fechado', mensalidadeCents: 30000, comissaoPct: 5, comissaoModo: 'unica' }, // 1500 (ainda não pago)
    { id: 4, status: 'negociacao', mensalidadeCents: 10000, comissaoPct: 10, comissaoModo: 'recorrente' }, // potencial 1000
    { id: 5, status: 'lead', mensalidadeCents: null, comissaoPct: null, comissaoModo: 'recorrente' }, // a definir
    { id: 6, status: 'perdido', mensalidadeCents: 99900, comissaoPct: 50, comissaoModo: 'recorrente' }, // não conta
    { id: 7, status: 'fechado', mensalidadeCents: 10000, comissaoPct: null, comissaoModo: 'recorrente' }, // % a definir: 0
  ];
  const lancamentos = [
    { negocioId: 1, comissaoCents: 2000, pagoEm: 1, repassadoEm: 2 },
    { negocioId: 1, comissaoCents: 2000, pagoEm: 3, repassadoEm: null },
    { negocioId: 2, comissaoCents: 10000, pagoEm: 3, repassadoEm: null },
    { negocioId: 3, comissaoCents: 999, pagoEm: null, repassadoEm: null }, // sem pagamento: não conta
  ];
  const r = C.resumoParceiro(negocios, lancamentos);
  assert.equal(r.estimadoMensal, 2000 + 0 + 1500);
  assert.equal(r.potencial, 1000);
  assert.equal(r.confirmado, 14000);
  assert.equal(r.repassado, 2000);
  assert.equal(r.aReceber, 12000);
  assert.equal(r.negocios, 7);
  assert.deepEqual(r.contagem, { lead: 1, negociacao: 1, fechado: 4, perdido: 1, cancelado: 0 });
  assert.deepEqual(C.resumoParceiro(), { estimadoMensal: 0, potencial: 0, confirmado: 0, repassado: 0, aReceber: 0, negocios: 0, contagem: { lead: 0, negociacao: 0, fechado: 0, perdido: 0, cancelado: 0 } });
});

test('parceiros: o estado do controle da demonstração', () => {
  const a = C.limparEstadoDemo({});
  assert.deepEqual(a, { modo: 'auto', layoutId: null, seconds: 60, cliente: '', faixa: true, faixaNoticias: false, velocidade: 'normal', legenda: false, radio: '', porNegocio: {}, youtube: '', desenho: 'auto', v: 1 });
  const b = C.limparEstadoDemo({ modo: 'fixo', layoutId: 7, cliente: '  Padaria\nPão  Quente ' }, a);
  assert.deepEqual(b, { modo: 'fixo', layoutId: 7, seconds: 60, cliente: 'Padaria Pão Quente', faixa: true, faixaNoticias: false, velocidade: 'normal', legenda: false, radio: '', porNegocio: {}, youtube: '', desenho: 'auto', v: 2 });
  const c = C.limparEstadoDemo({ seconds: 2 }, b); // o intervalo é sempre 1 minuto: o pedido não muda nada além da versão
  assert.equal(c.modo, 'fixo'); assert.equal(c.layoutId, 7); assert.equal(c.seconds, 60); assert.equal(c.v, 3);
  assert.equal(C.limparEstadoDemo({ seconds: 99999 }).seconds, 60);
  assert.equal(C.limparEstadoDemo({ modo: 'qualquer' }).modo, 'auto');
  assert.equal(C.limparEstadoDemo({ cliente: 'x'.repeat(200) }).cliente.length, 80);
  // o layout das telas escolhido no controle: fica até mudar; o que não é um nome de desenho volta a Variado
  const d = C.limparEstadoDemo({ desenho: 'mosaico' }, c);
  assert.equal(d.desenho, 'mosaico'); assert.equal(C.limparEstadoDemo({ cliente: 'X' }, d).desenho, 'mosaico');
  assert.equal(C.limparEstadoDemo({ desenho: '<script>' }).desenho, 'auto');
  // a faixa rolante: desligada fica desligada até ligar de novo
  const f = C.limparEstadoDemo({ faixa: false }, d);
  // as notícias na faixa e o vídeo do YouTube: ficam até mudar; link que não é vídeo ou canal do YouTube não entra
  const n = C.limparEstadoDemo({ faixaNoticias: true, youtube: 'https://www.youtube.com/watch?v=MxAiTjj993g' }, d);
  assert.equal(n.faixaNoticias, true); assert.equal(n.youtube, 'https://www.youtube.com/watch?v=MxAiTjj993g');
  assert.equal(C.limparEstadoDemo({ cliente: 'Z' }, n).youtube, n.youtube);
  for (const ruim of ['https://evil.test/?youtube.com', 'http://www.youtube.com/watch?v=x', 'https://www.youtube.com/@canal', 'javascript:alert(1)']) assert.equal(C.linkYoutube(ruim), '', ruim);
  assert.equal(C.limparEstadoDemo({ youtube: '' }, n).youtube, '');
  assert.equal(C.limparEstadoDemo({ velocidade: 'lenta' }, n).velocidade, 'lenta'); assert.equal(C.limparEstadoDemo({ velocidade: 'turbo' }).velocidade, 'normal');
  // o layout de um negócio só: fica até mudar; id ou nome estranho não entra; 'auto' tira
  const pn = C.limparEstadoDemo({ porNegocio: { 9002: 'videoLado', 1: 'mosaico', 9003: '<x>', 9004: 'auto' } }, n);
  assert.deepEqual(pn.porNegocio, { 9002: 'videoLado' }); assert.deepEqual(C.limparEstadoDemo({ cliente: 'K' }, pn).porNegocio, { 9002: 'videoLado' });
  const lg = C.limparEstadoDemo({ legenda: true }, n); assert.equal(lg.legenda, true); assert.equal(C.limparEstadoDemo({ cliente: 'W' }, lg).legenda, true); assert.equal(C.limparEstadoDemo({ legenda: false }, lg).legenda, false);
  assert.equal(f.faixa, false); assert.equal(C.limparEstadoDemo({ cliente: 'Y' }, f).faixa, false); assert.equal(C.limparEstadoDemo({ faixa: true }, f).faixa, true);
});

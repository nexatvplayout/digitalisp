// Os spots (11/12, public/shared/spots.js): conferir o que o painel manda e a conta de "toca neste minuto?" que os apps repetem.
import test from 'node:test';
import assert from 'node:assert/strict';
import { limparSpot, spotNaHora, proximasVezes, regraDoSpot, textoDoSpot, hmMin, minHm } from '../public/shared/spots.js';

test('spots: horas', () => {
  assert.equal(hmMin('08:30'), 510); assert.equal(hmMin('8:05'), 485); assert.equal(hmMin('24:00'), null); assert.equal(hmMin('x'), null);
  assert.equal(minHm(510), '08:30'); assert.equal(minHm(1440), '00:00');
});

test('spots: limparSpot confere e limpa', () => {
  const s = limparSpot({ nome: '  Ofertas\n do dia ', itens: [3, '3', 7, -1, 'x'], modo: 'intervalo', intervalo: '15', de: '08:00', ate: '22:00', dias: [5, 1, 1, 9], volume: 3 });
  assert.deepEqual(s, { nome: 'Ofertas do dia', itens: [3, 7], modo: 'intervalo', intervalo: 15, horarios: [], dias: [1, 5], de: 480, ate: 1320, layouts: [], volume: 10, ativo: true });
  const h = limparSpot({ nome: 'H', itens: [1], modo: 'horarios', horarios: '18:00, 09:00;09:00 12:30' });
  assert.deepEqual(h.horarios, [540, 750, 1080]); assert.equal(h.intervalo, 0); assert.equal(h.ate, 1440);
  assert.equal(limparSpot({ nome: 'A', itens: [1], intervalo: 30, ate: '00:00' }).ate, 1440, '00:00 no fim = meia-noite');
  const bad = (b, re) => assert.throws(() => limparSpot(b), (e) => e.status === 400 && re.test(e.message));
  bad({ itens: [1], intervalo: 15 }, /nome/);
  bad({ nome: 'A', itens: [], intervalo: 15 }, /pelo menos um áudio/);
  bad({ nome: 'A', itens: Array.from({ length: 21 }, (_, i) => i + 1), intervalo: 15 }, /20 áudios/);
  bad({ nome: 'A', itens: [1], intervalo: 4 }, /5 a 720/);
  bad({ nome: 'A', itens: [1], modo: 'horarios', horarios: [] }, /pelo menos um horário/);
  bad({ nome: 'A', itens: [1], modo: 'horarios', horarios: ['9h'] }, /inválido/);
  bad({ nome: 'A', itens: [1], intervalo: 15, de: '22:00', ate: '08:00' }, /fim da faixa/);
});

test('spots: spotNaHora e as próximas vezes', () => {
  const r = regraDoSpot(limparSpot({ nome: 'A', itens: [1], intervalo: 15, de: '08:00', ate: '22:00', dias: [1, 2, 3, 4, 5] }));
  assert.deepEqual(r, { days: [1, 2, 3, 4, 5], every: 15, from: 480, to: 1320, times: [] });
  assert.equal(spotNaHora(r, { dow: 1, minuto: 480 }), true, '08:00 de segunda');
  assert.equal(spotNaHora(r, { dow: 1, minuto: 495 }), true, '08:15');
  assert.equal(spotNaHora(r, { dow: 1, minuto: 496 }), false);
  assert.equal(spotNaHora(r, { dow: 1, minuto: 1320 }), false, 'o fim não entra');
  assert.equal(spotNaHora(r, { dow: 1, minuto: 465 }), false, 'antes da faixa');
  assert.equal(spotNaHora(r, { dow: 0, minuto: 480 }), false, 'domingo não');
  const h = regraDoSpot(limparSpot({ nome: 'B', itens: [1], modo: 'horarios', horarios: ['12:00', '18:30'] }));
  assert.equal(spotNaHora(h, { dow: 0, minuto: 720 }), true); assert.equal(spotNaHora(h, { dow: 3, minuto: 1110 }), true); assert.equal(spotNaHora(h, { dow: 3, minuto: 721 }), false);
  assert.deepEqual(proximasVezes(r, { dow: 5, minuto: 1310 }, 2), [{ dia: 1, minuto: 480 }, { dia: 1, minuto: 495 }], 'sexta à noite: a próxima é segunda 08:00');
  assert.equal(spotNaHora(null, { dow: 1, minuto: 0 }), false);
  assert.equal(textoDoSpot(limparSpot({ nome: 'A', itens: [1], intervalo: 15, de: '08:00', ate: '22:00', dias: [1, 2, 3, 4, 5] })), 'a cada 15 min, das 08:00 às 22:00, seg a sex');
  assert.equal(textoDoSpot(limparSpot({ nome: 'B', itens: [1], modo: 'horarios', horarios: ['12:00'] })), 'às 12:00, todos os dias');
});

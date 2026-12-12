'use strict';
// Os spots e a lista de músicas (11/12): a leitura do contrato e a conta de "toca neste minuto?" (a mesma do servidor).
const test = require('node:test');
const assert = require('node:assert');
const N = require('../comum/js/nucleo.js');

const H = (c) => c.repeat(64);
const img = { id: 'm1', kind: 'image', seconds: 5, url: 'https://cdn.x/m1.jpg', sha256: H('a'), bytes: 100 };
const zonas = [{ id: 'z', x: 0, y: 0, w: 100, h: 100, kind: 'playlist' }];
function cfg(spots, audio) {
  const layout = { zones: zonas }; if (audio) layout.audio = audio;
  return { rev: 'r1', signage: { tz: 'America/Sao_Paulo', blocks: [{ id: 's1', layout, days: [], from: 0, to: 1440, zones: { z: [img] } }], fallback: 's1', spots } };
}
const t = (u) => ({ url: u, name: 'x' });

test('spots: lidos do contrato, os sem faixa ou sem regra ficam de fora', () => {
  const p = N.lerConfig(cfg([
    { id: 'p1', name: 'Ofertas', tracks: [t('https://a.x/o.mp3')], volume: 90, days: [1, 2, 3, 4, 5], every: 15, from: 480, to: 1320, times: [] },
    { id: 'p2', name: 'Fechamento', tracks: [t('https://a.x/f.mp3'), t('ftp://nao')], every: 0, times: [1310], blocks: ['s1'] },
    { id: 'p3', tracks: [], every: 15 },
    { id: 'p4', tracks: [t('https://a.x/z.mp3')], every: 2 },
  ]));
  assert.deepStrictEqual(p.spots.map((s) => s.id), ['p1', 'p2']);
  assert.strictEqual(p.spots[0].cada, 15); assert.strictEqual(p.spots[0].volume, 90); assert.strictEqual(p.spots[0].blocos, null);
  assert.deepStrictEqual(p.spots[1].faixas.map((f) => f.url), ['https://a.x/f.mp3']);
  assert.deepStrictEqual(p.spots[1].blocos, ['s1']);
  assert.deepStrictEqual(N.lerConfig(cfg(undefined)).spots, [], 'servidor antigo: nenhum');
});

test('spots: na hora certa, uma vez por minuto, só no bloco escolhido', () => {
  const [p1, p2] = N.lerConfig(cfg([
    { id: 'p1', tracks: [t('https://a.x/o.mp3')], days: [1, 2, 3, 4, 5], every: 15, from: 480, to: 1320 },
    { id: 'p2', tracks: [t('https://a.x/f.mp3')], times: [600], blocks: ['s9'] },
  ])).spots;
  assert.strictEqual(N.spotNaHora(p1, { dow: 1, minuto: 480 }), true);
  assert.strictEqual(N.spotNaHora(p1, { dow: 1, minuto: 495 }), true);
  assert.strictEqual(N.spotNaHora(p1, { dow: 1, minuto: 496 }), false);
  assert.strictEqual(N.spotNaHora(p1, { dow: 1, minuto: 1320 }), false, 'o fim não entra');
  assert.strictEqual(N.spotNaHora(p1, { dow: 0, minuto: 480 }), false, 'domingo não');
  // segunda, 23/11/2026, 10:00 em São Paulo
  const ms = Date.parse('2026-11-23T10:00:05-03:00');
  const l = N.horaLocal(ms, 'America/Sao_Paulo');
  const e = N.escolherSpot([p2, p1], l, 5000, 's1', {});
  assert.strictEqual(e.spot.id, 'p1', 'o p2 é só do bloco s9');
  assert.strictEqual(e.chave, 'p1|2026-11-23|600');
  assert.strictEqual(N.escolherSpot([p2, p1], l, 5000, 's1', { [e.chave]: true }), null, 'já tocou neste minuto');
  assert.strictEqual(N.escolherSpot([p1], l, 55000, 's1', {}), null, 'tarde demais no minuto');
  assert.strictEqual(N.escolherSpot([p2], l, 0, 's9', {}).spot.id, 'p2');
});

test('lista de músicas: as faixas e a ordem aleatória na rádio do layout', () => {
  const p = N.lerConfig(cfg(undefined, { kind: 'radio', id: 'lista:3', name: 'Loja', url: 'https://a.x/1.mp3', volume: 80, loop: true, shuffle: true,
    tracks: [t('https://a.x/1.mp3'), t('https://a.x/2.mp3'), t('javascript:alert(1)')] }));
  const a = p.blocos[0].layout.audio;
  assert.deepStrictEqual(a.faixas.map((f) => f.url), ['https://a.x/1.mp3', 'https://a.x/2.mp3']);
  assert.strictEqual(a.aleatorio, true);
  const r = N.lerConfig(cfg(undefined, { kind: 'radio', id: '7', name: 'R', url: 'http://r.x/s', volume: 50 })).blocos[0].layout.audio;
  assert.deepStrictEqual(r.faixas, []); assert.strictEqual(r.aleatorio, false);
});

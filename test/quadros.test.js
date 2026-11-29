// Os quadros da tela (combustível, loteria, futebol e balança): os dados limpos e o item "board" que vai à tela, com as fontes
// de fora (CAIXA e ESPN) trocadas por respostas falsas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuadro, cleanReading, boardOf } from '../server/quadros.js';
import { cleanFeed } from '../server/tvcorp-fontes.js';

const fake = (map) => async (url) => {
  const hit = Object.entries(map).find(([k]) => url.includes(k));
  if (!hit) return { status: 404, text: () => '' };
  return { status: 200, text: () => JSON.stringify(hit[1]) };
};

test('combustível: preços em reais, destaque e o quadro', async () => {
  const d = cleanQuadro('fuel', { items: [{ name: 'Gasolina comum', price: '5,899' }, { name: 'Etanol', price: '3.99', hl: true }] });
  assert.equal(d.items[0].price, 5.899);
  const b = await boardOf('w1', 'fuel', d);
  assert.equal(b.kind, 'board');
  assert.deepEqual({ ...b.rows[1], c: b.rows[1].c.map((s) => s.replace(/\s/g, ' ')) }, { c: ['Etanol', 'R$ 3,990'], hl: true });
  assert.throws(() => cleanQuadro('fuel', { items: [{ name: 'Gasolina', price: 'abc' }] }), /preço/);
  assert.throws(() => cleanQuadro('fuel', { items: [] }), /1 a 10/);
});

test('balança: a leitura, o total e o quadro sem leitura', async () => {
  const r = cleanReading({ produto: 'Picanha', kg: '0,742', precoKg: '89,90' }, 1000);
  assert.deepEqual(r, { product: 'Picanha', kg: 0.742, pricePerKg: 89.9, at: 1000 });
  const b = await boardOf('w2', 'scale', cleanQuadro('scale', { reading: { product: 'Picanha', kg: 0.742, pricePerKg: 89.9 } }));
  assert.equal(b.tiles[2].value.replace(/\s/g, ' '), 'R$ 66,71');
  assert.equal((await boardOf('w2', 'scale', cleanQuadro('scale', {}))).tiles.length, 3);
  assert.throws(() => cleanReading({ kg: -1, pricePerKg: 10 }), /peso/);
});

test('loteria: as dezenas da CAIXA e a estimativa', async () => {
  const fetcher = fake({ 'portaldeloterias/api/quina': { numero: 7000, dataApuracao: '28/11/2026', acumulado: true, listaDezenas: ['05', '17', '33', '48', '71'], listaRateioPremio: [{ descricaoFaixa: '5 acertos', numeroDeGanhadores: 0, valorPremio: 0 }], valorEstimadoProximoConcurso: 12000000, dataProximoConcurso: '29/11/2026' } });
  const b = await boardOf('w3', 'lottery', cleanQuadro('lottery', { game: 'quina' }), { fetcher });
  assert.equal(b.title, 'Quina');
  assert.deepEqual(b.balls, ['05', '17', '33', '48', '71']);
  assert.match(b.sub, /Concurso 7000 .*ACUMULOU/);
  assert.ok(b.rows.some((r) => r.hl && /Estimativa/.test(r.c[1])));
  assert.throws(() => cleanQuadro('lottery', { game: 'inventada' }), /jogo/);
});

test('futebol: a tabela e, na copa sem tabela, os jogos', async () => {
  const st = (name, rank, points) => ({ team: { shortDisplayName: name }, stats: [{ name: 'rank', value: rank }, { name: 'points', value: points }, { name: 'gamesPlayed', value: 30 }, { name: 'pointDifferential', value: 5 }] });
  const fetcher = fake({
    'soccer/eng.1/standings': { children: [{ standings: { entries: [st('B', 2, 60), st('A', 1, 70)] } }] },
    'soccer/bra.copa_do_brazil/standings': { children: [] },
    'soccer/bra.copa_do_brazil/scoreboard': { events: [{ date: '2026-11-29T21:00Z', competitions: [{ status: { type: { state: 'in' } }, competitors: [{ homeAway: 'home', score: '1', team: { shortDisplayName: 'Casa' } }, { homeAway: 'away', score: '0', team: { shortDisplayName: 'Fora' } }] }] }] },
  });
  const t = await boardOf('w4', 'football', cleanQuadro('football', { league: 'eng.1', mode: 'table', rows: 5 }), { fetcher });
  assert.deepEqual(t.rows.map((r) => r.c[1]), ['A', 'B']);
  const g = await boardOf('w5', 'football', cleanQuadro('football', { league: 'bra.copa_do_brazil', mode: 'table' }), { fetcher });
  assert.deepEqual(g.rows[0].c.slice(0, 3), ['Casa', '1 × 0', 'Fora']);
  assert.equal(g.rows[0].hl, true, 'jogo ao vivo em destaque');
});

test('Instagram: o token é obrigatório e fica quando o painel não manda outro', () => {
  const tok = 'IGAA' + 'x'.repeat(60);
  assert.throws(() => cleanFeed('rss', { name: 'Insta', config: { source: 'instagram' } }), /token/);
  const a = cleanFeed('rss', { name: 'Insta', config: { source: 'instagram', token: tok, credit: '@loja' } });
  assert.equal(a.config.token, tok);
  const b = cleanFeed('rss', { config: { source: 'instagram', credit: '@loja2' } }, { partial: true, cur: a.config });
  assert.equal(b.config.token, tok);
  assert.equal(b.config.credit, '@loja2');
});

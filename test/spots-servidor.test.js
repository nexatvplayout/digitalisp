// A lista de músicas e os spots pelo servidor (11/12): criar a lista com os áudios próprios, pôr no layout sem vídeo (a TV
// recebe as faixas em layout.audio.tracks), criar o spot "a cada 15 min" para uma tela e ver signage.spots no /config; o
// spot só de um layout não vai à tela que não usa esse layout; apagar o áudio tira ele da lista e do spot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-spots');

test('lista de músicas e spots chegam à TV', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const ok = async (X, method, url, body, want = 200, h) => { const r = await X(method, url, body, h); assert.equal(r.status, want, `${method} ${url}: ${JSON.stringify(r.data)}`); return r.data; };
  const P = api(s.base, await platformLogin(s.base));
  const prof = await ok(P, 'POST', '/api/platform/feature-profiles', { name: 'Empresa', code: 'tvc-spots', features: { tvcorp: true } }, 201);
  await ok(P, 'POST', '/api/platform/plans', { code: 'p-spots', name: 'TV', priceCents: 0, profileId: prof.id }, 201);
  const A = await newTenant(P, s.base, { slug: 'spots-a', planCode: 'p-spots', status: 'active' });
  const B = await newTenant(P, s.base, { slug: 'spots-b', planCode: 'p-spots', status: 'active' });

  const mp3 = (n) => Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, 0, 0]), Buffer.alloc(3000 + n, 0x55)]);
  const up = async (X, nome, n) => ok(X, 'POST', `/api/audios?nome=${encodeURIComponent(nome)}`, mp3(n), 201, { 'content-type': 'audio/mpeg' });
  const m1 = await up(A.api, 'Música um', 1); const m2 = await up(A.api, 'Música dois', 2); const sp1 = await up(A.api, 'Oferta do dia', 3);
  const bAudio = await up(B.api, 'De outra empresa', 4);

  /* ---- a lista de músicas */
  assert.equal((await A.api('POST', '/api/audio-listas', { nome: '', itens: [m1.id] })).status, 400, 'sem nome');
  assert.equal((await A.api('POST', '/api/audio-listas', { nome: 'X', itens: [bAudio.id] })).status, 400, 'áudio de outra empresa');
  const lista = await ok(A.api, 'POST', '/api/audio-listas', { nome: 'Músicas da loja', itens: [m1.id, m2.id], aleatorio: false }, 201);
  assert.equal(lista.station, `lista:${lista.id}`);
  assert.deepEqual((await ok(B.api, 'GET', '/api/audio-listas')).listas, [], 'a outra empresa não vê');
  assert.equal((await B.api('PUT', `/api/audio-listas/${lista.id}`, { nome: 'Minha', itens: [] })).status, 404);

  // o layout sem vídeo toca a lista
  const loja = await ok(A.api, 'POST', '/api/tvcorp/rede/offices', { name: 'Loja', type: 'matriz' }, 201);
  const lay = await ok(A.api, 'POST', '/api/tvcorp/layouts', { factoryKey: 'so-conteudo', name: 'Loja' }, 201);
  const lay2 = await ok(A.api, 'POST', '/api/tvcorp/layouts', { factoryKey: 'so-conteudo', name: 'Outro' }, 201);
  await ok(A.api, 'PUT', `/api/tvcorp/layouts/${lay.id}/radio`, { station: lista.station, volume: 80 });
  assert.deepEqual((await ok(A.api, 'GET', `/api/tvcorp/layouts/${lay.id}/radio`)).station, { id: lista.station, n: 'Músicas da loja', lista: true });
  assert.equal((await B.api('PUT', `/api/tvcorp/layouts/${lay.id}/radio`, { station: lista.station })).status, 404);

  const key = await ok(A.api, 'POST', '/api/tvcorp/rede/keys', { officeId: loja.id, name: 'TV da loja' }, 201);
  const anon = api(s.base);
  const act = await ok(anon, 'POST', '/api/telas/activate', { key: key.key, device: { model: 'AFTKA', android: '9', appVersion: '0.3.22' } });
  const config = async () => (await ok(anon, 'GET', '/api/telas/config', undefined, 200, { authorization: `Bearer ${act.token}` })).signage;
  const grade = await ok(A.api, 'POST', '/api/tvcorp/schedules', { name: 'Todo dia', layoutId: lay.id, scope: { kind: 'all' } }, 201);
  let sg = await config();
  const audio = sg.blocks[0].layout.audio;
  assert.equal(audio.kind, 'radio'); assert.equal(audio.volume, 80); assert.equal(audio.loop, true);
  assert.deepEqual(audio.tracks.map((x) => x.name), ['Música um', 'Música dois']);
  assert.equal(audio.url, audio.tracks[0].url, 'o app antigo toca a primeira');
  assert.equal(sg.spots, undefined, 'sem spot, a chave não vai');

  /* ---- os spots */
  assert.equal((await A.api('POST', '/api/spots', { nome: 'Sem áudio', itens: [], modo: 'intervalo', intervalo: 15 })).status, 400);
  assert.equal((await A.api('POST', '/api/spots', { nome: 'Curto', itens: [sp1.id], modo: 'intervalo', intervalo: 2 })).status, 400, 'menos de 5 min');
  assert.equal((await A.api('POST', '/api/spots', { nome: 'Alheio', itens: [bAudio.id], modo: 'intervalo', intervalo: 15 })).status, 400);
  assert.equal((await A.api('POST', '/api/spots', { nome: 'Hora ruim', itens: [sp1.id], modo: 'horarios', horarios: ['25:00'] })).status, 400);
  const spot = await ok(A.api, 'POST', '/api/spots', { nome: 'Ofertas', itens: [sp1.id], modo: 'intervalo', intervalo: 15, de: '08:00', ate: '22:00', dias: [1, 2, 3, 4, 5], volume: 90,
    scope: { kind: 'devices', devices: [act.deviceId] } }, 201);
  assert.equal(spot.intervalo, 15); assert.equal(spot.de, 480); assert.equal(spot.ate, 1320);
  sg = await config();
  assert.equal(sg.spots.length, 1);
  const c = sg.spots[0];
  assert.equal(c.id, `p${spot.id}`); assert.equal(c.name, 'Ofertas'); assert.equal(c.every, 15); assert.equal(c.from, 480); assert.equal(c.to, 1320);
  assert.deepEqual(c.days, [1, 2, 3, 4, 5]); assert.deepEqual(c.times, []); assert.equal(c.volume, 90);
  assert.deepEqual(c.tracks.map((x) => x.name), ['Oferta do dia']); assert.match(c.tracks[0].url, /^https?:\/\//);
  assert.equal(c.blocks, undefined, 'sem layout escolhido: vale em qualquer bloco');
  assert.deepEqual((await ok(B.api, 'GET', '/api/spots')).spots, []);

  // spot em horários fixos, só no layout que a tela não usa: não vai
  const hs = await ok(A.api, 'POST', '/api/spots', { nome: 'Fechamento', itens: [sp1.id, m1.id], modo: 'horarios', horarios: '21:50, 09:00', layouts: [lay2.id] }, 201);
  assert.deepEqual(hs.horarios, [540, 1310]);
  assert.deepEqual((await config()).spots.map((x) => x.name), ['Ofertas']);
  // no layout que a tela usa: vai, com o bloco dele
  await ok(A.api, 'PUT', `/api/spots/${hs.id}`, { ...hs, horarios: ['09:00', '21:50'], layouts: [lay.id] });
  sg = await config();
  const f = sg.spots.find((x) => x.name === 'Fechamento');
  assert.deepEqual(f.times, [540, 1310]); assert.equal(f.every, 0); assert.deepEqual(f.blocks, [`s${grade.id}`]);
  assert.deepEqual(f.tracks.map((x) => x.name), ['Oferta do dia', 'Música um']);
  // pausado: não vai
  await ok(A.api, 'PUT', `/api/spots/${hs.id}`, { ...hs, horarios: ['09:00'], layouts: [lay.id], ativo: false });
  assert.deepEqual((await config()).spots.map((x) => x.name), ['Ofertas']);

  // apagar o áudio: sai da lista e do spot (o spot sem áudio nenhum não vai)
  await ok(A.api, 'DELETE', `/api/audios/${m1.id}`);
  assert.deepEqual((await ok(A.api, 'GET', '/api/audio-listas')).listas[0].itens, [m2.id]);
  await ok(A.api, 'DELETE', `/api/audios/${sp1.id}`);
  sg = await config();
  assert.equal(sg.spots, undefined);
  assert.deepEqual(sg.blocks[0].layout.audio.tracks.map((x) => x.name), ['Música dois']);
  // apagar a lista: o layout fica sem som; apagar o spot
  await ok(A.api, 'DELETE', `/api/audio-listas/${lista.id}`);
  assert.equal((await ok(A.api, 'GET', `/api/tvcorp/layouts/${lay.id}/radio`)).station, null);
  await ok(A.api, 'DELETE', `/api/spots/${spot.id}`);
  assert.deepEqual((await ok(A.api, 'GET', '/api/spots')).spots.map((x) => x.nome), ['Fechamento']);
});

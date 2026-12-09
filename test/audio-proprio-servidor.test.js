// O áudio próprio pelo servidor (09/12): enviar o MP3, tocar no layout no lugar da rádio, listar e apagar (o layout fica sem som).
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-audio-proprio');

test('áudio próprio: enviar, tocar no layout, listar e apagar', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));
  assert.equal((await P('POST', '/api/platform/plans', { code: 'p-aud', name: 'Aud', priceCents: 0, features: { tvcorp: true } })).status, 201);
  const R = await newTenant(P, s.base, { slug: 'aud-um', name: 'Áudio Um', planCode: 'p-aud', status: 'active' });
  const O = await newTenant(P, s.base, { slug: 'aud-outro', name: 'Outra', planCode: 'p-aud', status: 'active' });
  const lay = await R.api('POST', '/api/tvcorp/layouts', { factoryKey: 'so-conteudo', name: 'Loja' });
  assert.equal(lay.status, 201, JSON.stringify(lay.data));
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, 0, 0]), Buffer.alloc(4000, 0x55)]);
  // formato errado e áudio de outra empresa não entram
  assert.equal((await R.api('POST', '/api/audios?nome=Foto', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), { 'content-type': 'image/png' })).status, 400);
  const a = await R.api('POST', '/api/audios?nome=Jingle da loja', mp3, { 'content-type': 'audio/mpeg' });
  assert.equal(a.status, 201, JSON.stringify(a.data)); assert.equal(a.data.station, `audio:${a.data.id}`);
  assert.deepEqual((await R.api('GET', '/api/audios')).data.audios.map((x) => x.nome), ['Jingle da loja']);
  assert.deepEqual((await O.api('GET', '/api/audios')).data.audios, [], 'a outra empresa não vê');
  const olay = await O.api('POST', '/api/tvcorp/layouts', { factoryKey: 'so-conteudo', name: 'Outra' });
  assert.equal((await O.api('PUT', `/api/tvcorp/layouts/${olay.data.id}/radio`, { station: a.data.station })).status, 400, 'o áudio de outra empresa não toca');
  // toca no layout no lugar da rádio
  assert.equal((await R.api('PUT', `/api/tvcorp/layouts/${lay.data.id}/radio`, { station: a.data.station })).status, 200);
  const r = (await R.api('GET', `/api/tvcorp/layouts/${lay.data.id}/radio`)).data;
  assert.deepEqual(r.station, { id: a.data.station, n: 'Jingle da loja', audio: true });
  // apagar: some da lista e o layout fica sem som de fundo
  assert.equal((await R.api('DELETE', `/api/audios/${a.data.id}`)).status, 200);
  assert.deepEqual((await R.api('GET', '/api/audios')).data.audios, []);
  assert.equal((await R.api('GET', `/api/tvcorp/layouts/${lay.data.id}/radio`)).data.station, null);
});

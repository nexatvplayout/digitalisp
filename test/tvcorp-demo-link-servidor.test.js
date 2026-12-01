// O LINK PÚBLICO da demonstração (/demo/<token>): o painel cria o link na primeira leitura, a rota pública (sem login) devolve
// os layouts do rodízio salvo (mesmo com o rodízio desligado nas TVs) com os itens das zonas, gerar um novo link faz o antigo
// parar de abrir, desligar (o link ou a demonstração da conta) dá 404 e a resposta não traz dados da conta além do conteúdo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-demo-link');

test('demonstração: o link público mostra o rodízio sem login; novo link e desligar', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));
  const anon = api(s.base);
  assert.equal((await P('POST', '/api/platform/plans', { code: 'p-demo-link', name: 'Demo link', priceCents: 0, features: { tvcorp: true } })).status, 201);
  const R = await newTenant(P, s.base, { slug: 'rev-demo-link', name: 'Provedor Vitrine', planCode: 'p-demo-link', status: 'active' });

  // sem a demonstração ligada na conta: as rotas do painel recusam
  assert.equal((await R.api('GET', '/api/tvcorp/demo-link')).status, 403);
  assert.equal((await P('PUT', `/api/platform/tenants/${R.id}/demo`, { on: true })).status, 200);

  // o conteúdo: um slide numa playlist, em dois layouts
  const ok = async (m, u, b, st = 200) => { const r = await R.api(m, u, b); assert.equal(r.status, st, `${m} ${u}: ${JSON.stringify(r.data)}`); return r.data; };
  const slide = await ok('POST', '/api/tvcorp/media', { template: 'comunicado', seconds: 12, fields: { title: 'Bem-vindo à vitrine', text: 'Internet rápida para toda a cidade.' } }, 201);
  const pl = await ok('POST', '/api/tvcorp/playlists', { name: 'Vitrine' }, 201);
  await ok('PUT', `/api/tvcorp/playlists/${pl.id}/items`, { items: [{ refKind: 'media', refId: slide.id, seconds: 12 }] });
  const novoLayout = async (name) => {
    const l = await ok('POST', '/api/tvcorp/layouts', { factoryKey: 'so-conteudo', name }, 201);
    return ok('PATCH', `/api/tvcorp/layouts/${l.id}`, { zones: l.zones.map((z) => (z.kind === 'playlist' ? { ...z, playlist: pl.id } : z)) });
  };
  const A = await novoLayout('Vitrine A');
  const B = await novoLayout('Vitrine B');
  const roda = await ok('PUT', '/api/tvcorp/demo-rodizio', { on: true, seconds: 20, layoutIds: [B.id, A.id], devices: [] });

  // 1) o link: criado na primeira leitura, o mesmo na segunda
  const l1 = await ok('GET', '/api/tvcorp/demo-link');
  assert.equal(l1.on, true);
  assert.match(l1.token, /^[A-Za-z0-9_-]{32,}$/, 'token aleatório de 24 bytes ou mais (base64url)');
  assert.equal((await ok('GET', '/api/tvcorp/demo-link')).token, l1.token, 'a segunda leitura devolve o mesmo link');

  // 2) a rota pública, sem login: os layouts do rodízio, na ordem dele, com os itens das zonas
  const pub = await anon('GET', `/api/demo-publica/${l1.token}`);
  assert.equal(pub.status, 200, JSON.stringify(pub.data));
  assert.equal(pub.headers.get('cache-control'), 'no-store');
  assert.equal(pub.data.seconds, 20);
  assert.equal(pub.data.startedAt, roda.startedAt);
  assert.ok(Number.isFinite(pub.data.agora), 'a hora do servidor');
  assert.equal(pub.data.nome, 'Provedor Vitrine');
  assert.deepEqual(pub.data.layouts.map((l) => l.name), ['Vitrine B', 'Vitrine A']);
  const zonaPl = pub.data.layouts[0].zones.find((z) => z.kind === 'playlist');
  const itens = pub.data.layouts[0].itens[zonaPl.id];
  assert.equal(itens.length, 1);
  assert.equal(itens[0].kind, 'slide');
  assert.equal(itens[0].fields.title, 'Bem-vindo à vitrine');
  // nada da conta além do conteúdo
  const texto = JSON.stringify(pub.data);
  for (const proibido of ['contato@', 'admin.rev-demo-link', 'rev-demo-link', 'sha256', '"playlist":', '"devices":', '"tenant', 'token', 'email', 'password']) {
    assert.ok(!texto.includes(proibido), `a resposta pública não traz ${proibido}`);
  }
  assert.equal(itens[0].id, undefined, 'sem a referência interna do item');
  // a página pública (HTML estático, sem o painel)
  const pagina = await anon('GET', `/demo/${l1.token}`);
  assert.equal(pagina.status, 200);
  assert.match(String(pagina.data), /demo\.js/);
  assert.equal(pagina.headers.get('referrer-policy'), 'no-referrer');

  // 3) com o rodízio desligado nas TVs o link continua mostrando a mesma lista
  await ok('PUT', '/api/tvcorp/demo-rodizio', { ...roda, on: false });
  const pub2 = await anon('GET', `/api/demo-publica/${l1.token}`);
  assert.equal(pub2.status, 200);
  assert.deepEqual(pub2.data.layouts.map((l) => l.name), ['Vitrine B', 'Vitrine A']);

  // 4) token inválido e link novo: o antigo para de abrir
  assert.equal((await anon('GET', '/api/demo-publica/nada')).status, 404);
  assert.equal((await anon('GET', `/api/demo-publica/${'x'.repeat(32)}`)).status, 404);
  const l2 = await ok('POST', '/api/tvcorp/demo-link/novo', {});
  assert.notEqual(l2.token, l1.token);
  assert.equal(l2.on, true);
  const velho = await anon('GET', `/api/demo-publica/${l1.token}`);
  assert.equal(velho.status, 404);
  assert.ok(velho.data.error, 'com a mensagem');
  assert.equal((await anon('GET', `/api/demo-publica/${l2.token}`)).status, 200);

  // 5) desligar o link: 404; ligar de novo dá outro endereço
  const off = await ok('POST', '/api/tvcorp/demo-link/desligar', {});
  assert.equal(off.on, false);
  assert.equal((await ok('GET', '/api/tvcorp/demo-link')).on, false, 'continua desligado na leitura');
  assert.equal((await anon('GET', `/api/demo-publica/${l2.token}`)).status, 404);
  const l3 = await ok('POST', '/api/tvcorp/demo-link/novo', {});
  assert.equal((await anon('GET', `/api/demo-publica/${l3.token}`)).status, 200);

  // 6) a demonstração desligada na conta (superadmin): o link para de abrir
  assert.equal((await P('PUT', `/api/platform/tenants/${R.id}/demo`, { on: false })).status, 200);
  assert.equal((await anon('GET', `/api/demo-publica/${l3.token}`)).status, 404);

  // 7) outra conta não vê o link desta
  const O = await newTenant(P, s.base, { slug: 'rev-outra-link', planCode: 'p-demo-link', status: 'active' });
  assert.equal((await O.api('GET', '/api/tvcorp/demo-link')).status, 403);
});

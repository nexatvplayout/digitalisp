// DIGITAL ISP (01/12, pedidos do dono): o modo pedidos da chamada de senha (preparando -> pronto -> entregue) no servidor de
// verdade (painel, link da repartição, guichê, a TV e o contrato) e os módulos "Senhas de atendimento" e "Totem de
// atendimento" no plano do cliente final (sem senhas: as rotas de senha recusam e a TV não recebe os layouts de senha; sem
// totem: só o totem para).
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, cleanup, api, platformLogin, newTenant, sleep } from './helpers/srv.js';
import { canal } from './helpers/prefeitura.js';
import { tmpDir } from './helpers/tmp.js';
import * as CAT from '../public/shared/funcionalidades.js';
import * as S from '../server/telas-senha-core.js';

process.env.DATA_DIR = tmpDir('nexa-pedidos');

test('regras dos pedidos: número, textos e as colunas da TV', () => {
  assert.equal(S.cleanOrderCode(' 37 '), '37'); assert.equal(S.cleanOrderCode('b-12'), 'B12'); assert.equal(S.cleanOrderCode(''), null); assert.equal(S.cleanOrderCode(null), null);
  assert.throws(() => S.cleanOrderCode('1234567'), /1 a 6/); assert.throws(() => S.cleanOrderCode('A#1'), /1 a 6/);
  assert.equal(S.orderSeq('037'), 37); assert.equal(S.orderSeq('B12'), 0);
  assert.deepEqual(S.ordersConfigOf(null), { title: 'Ficou pronto!', hint: 'Vá até o balcão e retire seu pedido. Bom apetite :)', message: '', seconds: 8 });
  assert.equal(S.ordersConfigOf({ seconds: 99 }).seconds, 30); assert.equal(S.ordersConfigOf({ seconds: 1 }).seconds, 3);
  const c = S.cleanOrdersConfig({ title: 'Saiu!', message: 'Combo do dia', seconds: 10 }, null);
  assert.deepEqual(c, { title: 'Saiu!', hint: S.ORDER_DEFAULTS.hint, message: 'Combo do dia', seconds: 10 });
  assert.equal(S.cleanOrdersConfig({ title: '' }, c).title, 'Ficou pronto!', 'vazio volta ao de fábrica');
  assert.equal(S.cleanOrdersConfig({ message: '' }, c).message, '', 'a faixa pode ficar vazia');
  assert.throws(() => S.cleanOrdersConfig({ seconds: 60 }, null), /3 a 30/);
  assert.throws(() => S.cleanOrdersConfig({ title: 5 }, null), /texto/);
  const b = S.ordersBoard([
    { id: 1, code: '1', status: 'preparing', created_at: 300 }, { id: 2, code: '2', status: 'preparing', created_at: 100 },
    { id: 3, code: '3', status: 'ready', created_at: 50, ready_at: 400 }, { id: 4, code: '4', status: 'ready', created_at: 60, ready_at: 900 },
  ]);
  assert.deepEqual(b.preparing.map((x) => x.code), ['2', '1'], 'preparando: a ordem de chegada');
  assert.deepEqual(b.ready.map((x) => [x.code, x.at]), [['4', 900], ['3', 400]], 'pronto: o mais novo primeiro');
});

test('catálogo: Senhas e Totem de atendimento são módulos do plano (o totem depende das senhas; o plano antigo continua)', () => {
  for (const k of ['senhas', 'totem']) {
    assert.ok(CAT.FEATURE_KEYS.includes(k), k);
    assert.equal(CAT.BY_KEY[k].legacy, true, k);
    assert.ok(CAT.BY_KEY[k].clienteRoutes?.length, k);
  }
  assert.deepEqual(CAT.BY_KEY.totem.requires, ['senhas']);
  const r = CAT.resolveFeatures({ tvcorp: true });
  assert.equal(r.senhas, true); assert.equal(r.totem, true);
  assert.equal(CAT.resolveFeatures({ senhas: false, totem: true }).totem, false, 'sem senhas, sem totem');
  assert.equal(CAT.resolveFeatures({ senhas: true, totem: false }).senhas, true);
});

test('modo pedidos: novo (automático ou digitado), pronto, entregue, voltar; a TV recebe as colunas e os textos', { timeout: 240000 }, async () => {
  const s = await boot({ PUBLIC_HLS_URL: 'https://hls.exemplo.test', PLATFORM_PUBLIC_URL: 'https://painel.exemplo.test', TELAS_ACTIVATE_PER_IP: '50' });
  try {
    const anon = api(s.base);
    const bearer = (token) => (method, url, body, headers = {}) => anon(method, url, body, { authorization: `Bearer ${token}`, ...headers });
    const P = api(s.base, await platformLogin(s.base));
    const prof = await P('POST', '/api/platform/feature-profiles', { name: 'Prefeitura', code: 'prefeitura', features: { prefeitura: true } });
    assert.equal(prof.status, 201, JSON.stringify(prof.data));
    assert.equal((await P('POST', '/api/platform/plans', { code: 'p-ped', name: 'Prefeitura', priceCents: 0, profileId: prof.data.id, limits: { channels: 1 } })).status, 201);
    const A = await newTenant(P, s.base, { slug: 'pref-ped', planCode: 'p-ped', status: 'active' });
    await canal(A.api, 'TV');
    const ok = async (m, url, body, want = 200) => { const r = await A.api(m, url, body); assert.equal(r.status, want, `${m} ${url}: ${JSON.stringify(r.data)}`); return r.data; };
    const o = await ok('POST', '/api/prefeitura/offices', { name: 'Central do Cidadão', type: 'central-cidadao' }, 201);
    const k = await ok('POST', '/api/prefeitura/keys', { officeId: o.id, name: 'TV do balcão' }, 201);
    const a = await anon('POST', '/api/telas/activate', { key: k.key, device: { model: 'B13', android: '11', appVersion: '1.2.5' } });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    const tv = bearer(a.data.token);
    await ok('PATCH', `/api/prefeitura/offices/${o.id}`, { config: { layout: 'queue-pedidos' } });
    const Q = `/api/prefeitura/offices/${o.id}/queue`;

    // sem pedido nenhum no dia, a TV não recebe "orders"
    assert.equal((await tv('GET', '/api/telas/queue')).data.orders, undefined);
    const n1 = await ok('POST', `${Q}/orders`, {}, 201);
    assert.equal(n1.order.code, '1'); assert.equal(n1.order.status, 'preparing');
    const n37 = await ok('POST', `${Q}/orders`, { code: '37' }, 201);
    assert.equal(n37.order.code, '37');
    assert.equal((await A.api('POST', `${Q}/orders`, { code: '37' })).status, 409, 'o mesmo número aberto');
    assert.equal((await A.api('POST', `${Q}/orders`, { code: 'X#' })).status, 400);
    const n38 = await ok('POST', `${Q}/orders`, {}, 201);
    assert.equal(n38.order.code, '38', 'o automático segue o maior número do dia');

    // pronto: sai do preparando e vai ao pronto (a TV também)
    const r37 = await ok('POST', `${Q}/orders/${n37.order.id}/ready`);
    assert.equal(r37.order.status, 'ready'); assert.ok(r37.order.readyAt > 0);
    assert.equal((await A.api('POST', `${Q}/orders/${n37.order.id}/ready`)).status, 409, 'já está pronto');
    let q = (await tv('GET', '/api/telas/queue')).data;
    assert.deepEqual(q.orders.preparing.map((x) => x.code), ['1', '38']);
    assert.deepEqual(q.orders.ready.map((x) => x.code), ['37']);
    // voltar a preparando e pronto de novo; entregue sai das colunas
    assert.equal((await ok('POST', `${Q}/orders/${n37.order.id}/back`)).order.status, 'preparing');
    assert.equal((await A.api('POST', `${Q}/orders/${n37.order.id}/back`)).status, 409, 'só volta quem está pronto');
    await ok('POST', `${Q}/orders/${n37.order.id}/ready`);
    assert.equal((await ok('POST', `${Q}/orders/${n37.order.id}/done`)).order.status, 'done');
    assert.equal((await A.api('POST', `${Q}/orders/${n37.order.id}/ready`)).status, 409, 'entregue não volta a pronto');
    await ok('POST', `${Q}/orders/${n1.order.id}/cancel`);
    q = (await tv('GET', '/api/telas/queue')).data;
    assert.deepEqual(q.orders, { preparing: [{ id: n38.order.id, code: '38', at: n38.order.at }], ready: [] });
    // o número entregue pode ser usado de novo
    assert.equal((await ok('POST', `${Q}/orders`, { code: '37' }, 201)).order.code, '37');

    // a tela do balcão e o resumo
    const panel = await ok('GET', `${Q}/orders`);
    assert.deepEqual(panel.preparing.map((x) => x.code), ['38', '37']); assert.deepEqual(panel.done.map((x) => x.code), ['37']);
    assert.deepEqual((await ok('GET', Q)).orders, { preparing: 2, ready: 0 });

    // os textos do cartão "pronto" e da faixa: no painel e no contrato da TV
    assert.equal((await A.api('PUT', `${Q}/orders/config`, { seconds: 90 })).status, 400);
    const cfgOut = await ok('PUT', `${Q}/orders/config`, { title: 'Saiu do forno!', message: 'Combo do dia: R$ 19,90', seconds: 6 });
    assert.equal(cfgOut.config.hint, S.ORDER_DEFAULTS.hint);
    await sleep(2100);
    const cfg = (await tv('GET', '/api/telas/config')).data;
    assert.equal(cfg.layout, 'queue-pedidos');
    assert.deepEqual(cfg.queue.orders, { title: 'Saiu do forno!', hint: S.ORDER_DEFAULTS.hint, message: 'Combo do dia: R$ 19,90', seconds: 6 });

    // o guichê (o balcão e a cozinha pelo link do atendente) também marca os pedidos
    const g = await ok('POST', `${Q}/guiche`, {}, 201);
    const G = bearer(g.url.split('/').slice(-2)[0]);
    const gl = await G('GET', '/api/guiche/orders');
    assert.equal(gl.status, 200, JSON.stringify(gl.data)); assert.equal(gl.data.preparing.length, 2);
    const gn = await G('POST', '/api/guiche/orders', { code: 'B7' });
    assert.equal(gn.status, 201, JSON.stringify(gn.data));
    assert.equal((await G('POST', `/api/guiche/orders/${gn.data.order.id}/ready`)).status, 200);
    assert.equal((await G('POST', `/api/guiche/orders/${gn.data.order.id}/done`)).status, 200);
    assert.equal((await G('POST', `/api/guiche/orders/${gn.data.order.id}/cancel`)).status, 404, 'o guichê não cancela');

    // a repartição sem a senha ligada: o pedido recusa
    const esc = await ok('POST', '/api/prefeitura/offices', { name: 'Escola', type: 'escola' }, 201);
    assert.equal((await A.api('POST', `/api/prefeitura/offices/${esc.id}/queue/orders`, {})).status, 403);
  } finally { await s.stop(); cleanup(s.dataDir); }
});

async function entrarCliente(base, slug, acesso) {
  const anon = api(base);
  const l = await anon('POST', '/api/admin/login', { tenant: slug, username: acesso.login, password: acesso.senha });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const nova = 'senha-nova-da-conta-2026';
  assert.equal((await api(base, l.data.token)('POST', '/api/me/password', { current: acesso.senha, next: nova })).status, 200);
  const l2 = await anon('POST', '/api/admin/login', { tenant: slug, username: acesso.login, password: nova });
  return api(base, l2.data.token);
}

test('plano do cliente final: sem Senhas as rotas de senha recusam e a TV não recebe o layout; sem Totem só o totem para', { timeout: 300000 }, async () => {
  const s = await boot({ TELAS_ACTIVATE_PER_IP: '50' });
  try {
    const anon = api(s.base);
    const P = api(s.base, await platformLogin(s.base));
    assert.equal((await P('POST', '/api/platform/plans', { code: 'rev-sen', name: 'Revenda Senhas', priceCents: 0, features: { tvcorp: true } })).status, 201);
    const R = await newTenant(P, s.base, { slug: 'prov-sen', planCode: 'rev-sen', status: 'active' });
    // a revenda (plano sem citar as chaves novas) tem as duas: a tela de planos dela oferece
    const disp = (await R.api('GET', '/api/revenda/planos')).data.disponiveis.flatMap((x) => x.modulos);
    for (const k of ['senhas', 'totem']) assert.equal(disp.find((x) => x.key === k)?.liberado, true, k);

    const cliente = async (nome, email, modulos) => {
      const pl = await R.api('POST', '/api/revenda/planos', { nome: `Plano ${nome}`, telas: 2, modulos });
      assert.equal(pl.status, 201, JSON.stringify(pl.data));
      const c = await R.api('POST', '/api/revenda/clientes', { name: nome, contactEmail: email, pessoa: 'pj', planoId: pl.data.id });
      assert.equal(c.status, 201, JSON.stringify(c.data));
      return entrarCliente(s.base, c.data.cliente.slug, c.data.acesso);
    };
    const sem = await cliente('Clínica Sem', 'a@clinica.example.com', { tvcorp: true, senhas: false, totem: false });
    const semTotem = await cliente('Clínica Meia', 'b@clinica.example.com', { tvcorp: true, senhas: true, totem: false });
    const com = await cliente('Clínica Com', 'c@clinica.example.com', { tvcorp: true, senhas: true, totem: true });
    assert.equal((await sem('GET', '/api/me')).data.planFeatures.senhas, false);
    assert.equal((await semTotem('GET', '/api/me')).data.planFeatures.totem, false);
    assert.equal((await com('GET', '/api/me')).data.planFeatures.totem, true);

    const preparar = async (C) => {
      const o = await C('POST', '/api/tvcorp/rede/offices', { name: 'Recepção', type: 'recepcao' });
      assert.equal(o.status, 201, JSON.stringify(o.data));
      assert.equal((await C('PATCH', `/api/tvcorp/rede/offices/${o.data.id}`, { modules: { senha: true }, config: { layout: 'queue-clinica' } })).status, 200);
      const k = await C('POST', '/api/tvcorp/rede/keys', { officeId: o.data.id, name: 'TV da recepção' });
      assert.equal(k.status, 201, JSON.stringify(k.data));
      const a = await anon('POST', '/api/telas/activate', { key: k.data.key, device: { model: 'B13', android: '11', appVersion: '1.2.5' } });
      assert.equal(a.status, 200, JSON.stringify(a.data));
      return { id: o.data.id, tv: (m, url) => anon(m, url, undefined, { authorization: `Bearer ${a.data.token}` }) };
    };
    const [oSem, oMeia, oCom] = [await preparar(sem), await preparar(semTotem), await preparar(com)];
    const Q = (o) => `/api/tvcorp/rede/offices/${o.id}/queue`;

    // sem Senhas: tudo da fila recusa (403 feature_unavailable), inclusive o relatório e os pedidos
    for (const [m, url, body] of [['GET', Q(oSem)], ['POST', `${Q(oSem)}/services`, { name: 'Geral', prefix: 'A' }], ['POST', `${Q(oSem)}/orders`, {}], ['POST', `${Q(oSem)}/totem`, {}], ['GET', '/api/tvcorp/rede/queue/report']]) {
      const r = await sem(m, url, body);
      assert.equal(r.status, 403, `${m} ${url}: ${JSON.stringify(r.data)}`); assert.equal(r.data.code, 'feature_unavailable');
    }
    // sem Totem: a fila funciona, só o totem recusa
    assert.equal((await semTotem('GET', Q(oMeia))).status, 200);
    assert.equal((await semTotem('POST', `${Q(oMeia)}/services`, { name: 'Geral', prefix: 'A' })).status, 201);
    assert.equal((await semTotem('POST', `${Q(oMeia)}/guiche`, {})).status, 201, 'o guichê segue');
    const t1 = await semTotem('POST', `${Q(oMeia)}/totem`, {});
    assert.equal(t1.status, 403, JSON.stringify(t1.data)); assert.equal(t1.data.code, 'feature_unavailable');
    // com os dois: o totem sai e funciona
    assert.equal((await com('POST', `${Q(oCom)}/services`, { name: 'Geral', prefix: 'A' })).status, 201);
    const t2 = await com('POST', `${Q(oCom)}/totem`, {});
    assert.equal(t2.status, 201, JSON.stringify(t2.data));
    const totemTok = t2.data.url.split('/').slice(-2)[0];
    assert.equal((await anon('GET', '/api/totem', undefined, { authorization: `Bearer ${totemTok}` })).status, 200);
    // o relatório da conta sem o modo prefeitura: a coluna é "Unidade" (no CSV também), nunca "Repartição"
    const csvU = await com('GET', '/api/tvcorp/rede/queue/report?format=csv');
    assert.equal(csvU.status, 200, String(csvU.data));
    assert.match(csvU.data, /Dia;Unidade;Fila;Letra;Senhas emitidas/); assert.doesNotMatch(csvU.data, /Repartição/);

    // a TV: sem Senhas, a senha vai desligada (o layout de senha vira "full") e a fila vem vazia
    await sleep(2100);
    assert.equal((await oSem.tv('GET', '/api/telas/config')).data.layout, 'full');
    assert.equal((await oSem.tv('GET', '/api/telas/config')).data.queue.enabled, false);
    assert.equal((await oSem.tv('GET', '/api/telas/queue')).data.current, null);
    assert.equal((await oMeia.tv('GET', '/api/telas/config')).data.layout, 'queue-clinica');
    assert.equal((await oCom.tv('GET', '/api/telas/config')).data.layout, 'queue-clinica');

    // a revenda tira o totem do plano do cliente "com": o totem que já existia para (401), a fila segue
    const planos = (await R.api('GET', '/api/revenda/planos')).data.planos;
    const pCom = planos.find((p) => p.nome === 'Plano Clínica Com');
    const up = await R.api('PATCH', `/api/revenda/planos/${pCom.id}`, { modulos: { ...pCom.modulos, totem: false } });
    assert.equal(up.status, 200, JSON.stringify(up.data));
    await sleep(1100);
    assert.equal((await anon('GET', '/api/totem', undefined, { authorization: `Bearer ${totemTok}` })).status, 401, 'o totem para');
    assert.equal((await com('GET', Q(oCom))).status, 200, 'a fila segue');
    assert.equal((await com('POST', `${Q(oCom)}/totem`, {})).status, 403, 'e não gera outro');
  } finally { await s.stop(); cleanup(s.dataDir); }
});

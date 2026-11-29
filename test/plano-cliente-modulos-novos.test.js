// Os módulos que vieram depois no plano do cliente final: QR Codes (qrcodes) e Barras e blocos (gadgets).
// Desligados no plano: somem do painel do cliente (planFeatures) e o servidor recusa criar e alterar; ler continua.
// O plano gravado ANTES deles (sem a chave no banco) continua com acesso: a chave ausente vale ligada (legacy: true).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';
import * as CAT from '../public/shared/funcionalidades.js';

process.env.DATA_DIR = tmpDir('nexa-plano-cliente-novos');

async function entrarCliente(base, slug, acesso) {
  const anon = api(base);
  const l = await anon('POST', '/api/admin/login', { tenant: slug, username: acesso.login, password: acesso.senha });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const nova = 'senha-nova-da-conta-2026';
  assert.equal((await api(base, l.data.token)('POST', '/api/me/password', { current: acesso.senha, next: nova })).status, 200);
  const l2 = await anon('POST', '/api/admin/login', { tenant: slug, username: acesso.login, password: nova });
  return api(base, l2.data.token);
}

test('catálogo: QR Codes e Barras e blocos são módulos do plano', () => {
  for (const k of ['qrcodes', 'gadgets']) {
    assert.ok(CAT.FEATURE_KEYS.includes(k), k);
    assert.equal(CAT.BY_KEY[k].legacy, true, k);
    assert.ok(CAT.BY_KEY[k].clienteRoutes?.length, k);
  }
  // o plano da plataforma gravado antes (sem as chaves) também continua com eles
  const r = CAT.resolveFeatures({ tvcorp: true });
  assert.equal(r.qrcodes, true);
  assert.equal(r.gadgets, true);
  assert.equal(CAT.resolveFeatures({ qrcodes: false }).qrcodes, false);
});

test('plano do cliente final: QR Codes e Barras e blocos desligados somem e o servidor recusa; o plano antigo continua', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));
  // o plano da revenda com a plataforma: sem citar as chaves novas (gravado antes), elas valem ligadas
  assert.equal((await P('POST', '/api/platform/plans', { code: 'rev-qr', name: 'Revenda QR', priceCents: 0, features: { tvcorp: true, dados: true } })).status, 201);
  const R = await newTenant(P, s.base, { slug: 'prov-qr', planCode: 'rev-qr', status: 'active' });

  // a tela de planos da revenda lista os módulos novos (vêm do catálogo)
  const lista = (await R.api('GET', '/api/revenda/planos')).data;
  const disp = lista.disponiveis.flatMap((x) => x.modulos);
  for (const k of ['qrcodes', 'gadgets']) {
    const m = disp.find((x) => x.key === k);
    assert.ok(m, k);
    assert.equal(m.liberado, true, k);
  }

  const cliente = async (nome, email, modulos) => {
    const pl = await R.api('POST', '/api/revenda/planos', { nome: `Plano ${nome}`, telas: 2, modulos });
    assert.equal(pl.status, 201, JSON.stringify(pl.data));
    const c = await R.api('POST', '/api/revenda/clientes', { name: nome, contactEmail: email, pessoa: 'pj', planoId: pl.data.id });
    assert.equal(c.status, 201, JSON.stringify(c.data));
    return { plano: pl.data, slug: c.data.cliente.slug, acesso: c.data.acesso };
  };
  const semC = await cliente('Loja Sem', 'a@loja.example.com', { tvcorp: true, dados: true, qrcodes: false, gadgets: false });
  const comC = await cliente('Loja Com', 'b@loja.example.com', { tvcorp: true, dados: true, qrcodes: true, gadgets: true });
  const antC = await cliente('Loja Antiga', 'c@loja.example.com', { tvcorp: true, dados: true, qrcodes: false, gadgets: false });

  // o plano "antigo": gravado antes dos módulos novos (sem as chaves qrcodes e gadgets no banco)
  const db = new DatabaseSync(path.join(s.dataDir, 'digitalisp.db'), { timeout: 15000 });
  try {
    const row = db.prepare('SELECT modulos FROM isp_planos_cliente WHERE id = ?').get(antC.plano.id);
    const m = JSON.parse(row.modulos);
    assert.equal(m.qrcodes, false);
    delete m.qrcodes; delete m.gadgets;
    db.prepare('UPDATE isp_planos_cliente SET modulos = ? WHERE id = ?').run(JSON.stringify(m), antC.plano.id);
  } finally { db.close(); }

  const sem = await entrarCliente(s.base, semC.slug, semC.acesso);
  const com = await entrarCliente(s.base, comC.slug, comC.acesso);
  const ant = await entrarCliente(s.base, antC.slug, antC.acesso);

  // o painel recebe o que o plano liga
  const meSem = (await sem('GET', '/api/me')).data;
  assert.match(meSem.plan.code, /^cliente-/);
  assert.equal(meSem.planFeatures.qrcodes, false);
  assert.equal(meSem.planFeatures.gadgets, false);
  assert.equal(meSem.planFeatures.dados, true);
  assert.equal((await com('GET', '/api/me')).data.planFeatures.qrcodes, true);
  const meAnt = (await ant('GET', '/api/me')).data;
  assert.equal(meAnt.planFeatures.qrcodes, true, 'plano antigo sem a chave continua com QR Codes');
  assert.equal(meAnt.planFeatures.gadgets, true, 'plano antigo sem a chave continua com Barras e blocos');

  // a revenda vê o plano antigo com os módulos marcados (salvar de novo não desliga sem querer)
  const plAnt = (await R.api('GET', '/api/revenda/planos')).data.planos.find((p) => p.id === antC.plano.id);
  assert.equal(plAnt.modulos.qrcodes, true);
  assert.equal(plAnt.modulos.gadgets, true);

  const qr = { nome: 'Cardápio', tipo: 'link', alvo: 'https://exemplo.test/cardapio' };
  const gadget = { kind: 'countdown', name: 'Inauguração', data: { target: Date.now() + 86400000, title: 'Inauguração' } };

  // sem os módulos: não cria (403 feature_unavailable), mas a lista ainda abre
  const r1 = await sem('POST', '/api/qrcodes', qr);
  assert.equal(r1.status, 403, JSON.stringify(r1.data));
  assert.equal(r1.data.code, 'feature_unavailable');
  assert.equal((await sem('GET', '/api/qrcodes')).status, 200);
  const r2 = await sem('POST', '/api/tvcorp/widgets', gadget);
  assert.equal(r2.status, 403, JSON.stringify(r2.data));
  assert.equal(r2.data.code, 'feature_unavailable');
  assert.equal((await sem('GET', '/api/tvcorp/widgets')).status, 200);
  // as notícias (dados) seguem liberadas para ele: a regra é por módulo
  assert.notEqual((await sem('POST', '/api/tvcorp/feeds', { kind: 'rss', name: 'Notícias', url: 'https://exemplo.test/rss.xml' })).status, 403);

  // com os módulos, e o plano antigo: cria
  for (const [quem, c] of [['com', com], ['antigo', ant]]) {
    assert.equal((await c('POST', '/api/qrcodes', qr)).status, 201, `${quem}: QR`);
    assert.notEqual((await c('POST', '/api/tvcorp/widgets', gadget)).status, 403, `${quem}: gadget`);
  }

  // a revenda segue como antes (a regra só vale para o cliente final)
  assert.equal((await R.api('POST', '/api/qrcodes', qr)).status, 201);
});

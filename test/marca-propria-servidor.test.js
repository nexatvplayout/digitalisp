// Marca própria por conta (white-label): o superadmin liga a marca numa conta cujo plano não traz o módulo, já na criação
// ou depois, e ela passa a poder abrir o Domínio próprio; desligada, volta o 402. Com a marca, o /api/conta devolve o logo
// para o cabeçalho do painel (o cliente final herda o da revenda), o login pelo domínio mostra a marca da conta e o link
// do cliente final sai no domínio principal ATIVO (simulado direto no banco: sem a integração do Cloudflare nada fica ativo).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, cnpjFor, getWithHost } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-marca');
const rawDb = (dataDir) => new DatabaseSync(path.join(dataDir, 'digitalisp.db'), { timeout: 15000 });

test('marca própria: o superadmin liga por conta; logo no painel e domínio principal nos links', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));
  // um plano SEM o módulo Marca própria
  const pl = await P('POST', '/api/platform/plans', { code: 'sem-marca', name: 'Sem marca', priceCents: 0, features: { mapa: true } });
  assert.equal(pl.status, 201, JSON.stringify(pl.data));
  assert.equal(pl.data.features?.marcaPropria, false, 'o plano não traz a marca própria');

  const criar = async (slug, extra = {}) => {
    const r = await P('POST', '/api/platform/tenants', { name: `Provedor ${slug}`, slug, planCode: 'sem-marca', status: 'active', document: cnpjFor(Math.floor(Math.random() * 1e7)), contactEmail: `contato@${slug}.example.com`, adminUsername: `admin@${slug}.example.com`, adminPassword: 'senha-do-provedor-123', mustChange: false, ...extra });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const l = await api(s.base)('POST', '/api/admin/login', { tenant: slug, username: `admin@${slug}.example.com`, password: 'senha-do-provedor-123' });
    assert.equal(l.status, 200, JSON.stringify(l.data));
    return { id: r.data.tenant.id, slug, tenant: r.data.tenant, api: api(s.base, l.data.token) };
  };

  // 1) ligada já na criação (o corpo do POST leva marcaPropria: true)
  const A = await criar('prov-marca', { marcaPropria: true });
  assert.equal(A.tenant.marcaPropria, true);
  assert.equal((await A.api('GET', '/api/me')).data.planFeatures?.marcaPropria, true);
  assert.equal((await A.api('GET', '/api/dominios')).data.pode, true);
  assert.equal((await A.api('POST', '/api/dominios', { hostname: 'painel.provmarca.com.br' })).status, 201, 'abre o Domínio próprio');

  // 2) sem a marca: 402; o superadmin liga na edição; desliga e volta o 402
  const B = await criar('prov-comum');
  assert.equal(B.tenant.marcaPropria, false);
  assert.equal((await B.api('GET', '/api/dominios')).data.pode, false);
  assert.equal((await B.api('POST', '/api/dominios', { hostname: 'telas.provcomum.com.br' })).status, 402);
  assert.ok((await B.api('PATCH', `/api/platform/tenants/${B.id}`, { marcaPropria: true })).status >= 401, 'a revenda não liga sozinha');
  const lig = await P('PATCH', `/api/platform/tenants/${B.id}`, { marcaPropria: true });
  assert.equal(lig.status, 200, JSON.stringify(lig.data));
  assert.equal(lig.data.marcaPropria, true);
  assert.equal((await P('GET', '/api/platform/tenants')).data.find((x) => x.id === B.id).marcaPropria, true);
  assert.equal((await B.api('GET', '/api/dominios')).data.pode, true);
  assert.equal((await B.api('POST', '/api/dominios', { hostname: 'telas.provcomum.com.br' })).status, 201);
  assert.equal((await P('PATCH', `/api/platform/tenants/${B.id}`, { marcaPropria: false })).status, 200);
  assert.equal((await B.api('GET', '/api/dominios')).data.pode, false);
  assert.equal((await B.api('POST', '/api/dominios', { hostname: 'outro.provcomum.com.br' })).status, 402, 'desligada, volta o 402');
  assert.equal((await B.api('GET', '/api/conta')).data.painel, null);

  // 3) o logo no painel: sem logo enviada, fica o DIGITAL ISP (painel = null); com a logomarca, o logo da conta
  let conta = (await A.api('GET', '/api/conta')).data;
  assert.equal(conta.marcaPropria, true);
  assert.equal(conta.painel, null, 'sem logo: o DIGITAL ISP');
  const db = rawDb(s.dataDir);
  t.after(() => { try { db.close(); } catch { /* já fechado */ } });
  db.prepare('INSERT INTO tvcorp_settings(tenant_id, data, updated_at) VALUES(?,?,?)').run(A.id, JSON.stringify({ logo: { file: 'tvclogo-teste.png' } }), Date.now());
  conta = (await A.api('GET', '/api/conta')).data;
  assert.equal(conta.painel?.logo, '/graphics/tvclogo-teste.png');
  assert.equal(conta.painel?.nome, 'Provedor prov-marca');

  // o cliente final da revenda herda a marca (e o logo) da revenda
  const plano = await A.api('POST', '/api/revenda/planos', { nome: 'Básico', telas: 5, modulos: { mapa: true } });
  assert.equal(plano.status, 201, JSON.stringify(plano.data));
  const cli = await A.api('POST', '/api/revenda/clientes', { name: 'Loja Azul', contactEmail: 'dono@lojaazul.example.com', pessoa: 'pj', planoId: plano.data.id });
  assert.equal(cli.status, 201, JSON.stringify(cli.data));
  assert.match(cli.data.acesso.link, /\/c\/[a-z0-9-]+$/);
  // o acesso vai por e-mail ao cliente (sem o envio configurado no teste: não sai, e a tela diz por quê; o cadastro fica)
  assert.equal(cli.data.email.enviado, false); assert.equal(cli.data.email.para, 'dono@lojaazul.example.com'); assert.match(cli.data.email.motivo, /configurado/);
  assert.ok(!cli.data.acesso.link.includes('provmarca'), 'sem domínio ativo, o link segue no endereço da plataforma');
  const lc = await api(s.base)('POST', '/api/admin/login', { tenant: cli.data.cliente.slug, username: cli.data.acesso.login, password: cli.data.acesso.senha });
  assert.equal(lc.status, 200, JSON.stringify(lc.data));
  const contaCli = (await api(s.base, lc.data.token)('GET', '/api/conta')).data;
  assert.equal(contaCli.marcaPropria, true, 'o cliente herda a marca da revenda');
  assert.equal(contaCli.painel?.logo, '/graphics/tvclogo-teste.png');

  // 4) o domínio principal: simulado ativo no banco (como se a zona no Cloudflare tivesse ficado ativa)
  db.prepare("UPDATE domains SET status = 'verified', verified_at = ? WHERE hostname = ?").run(Date.now(), 'painel.provmarca.com.br');
  const link = (await A.api('GET', `/api/revenda/clientes/${cli.data.cliente.id}`)).data.acesso.link;
  assert.equal(link, `https://painel.provmarca.com.br/c/${cli.data.cliente.slug}`);
  assert.equal((await A.api('GET', '/api/conta')).data.urlPrincipal, 'https://painel.provmarca.com.br');
  const doms = (await A.api('GET', '/api/dominios')).data.domains;
  assert.equal(doms.find((d) => d.hostname === 'painel.provmarca.com.br').principal, true);

  // um segundo domínio ativo escolhido como principal; o pendente não pode
  const d2 = await A.api('POST', '/api/dominios', { hostname: 'telas.provmarca.com.br' });
  assert.equal(d2.status, 201, JSON.stringify(d2.data));
  assert.equal((await A.api('PUT', `/api/dominios/${d2.data.id}/principal`, { on: true })).status, 409, 'só domínio ativo');
  db.prepare("UPDATE domains SET status = 'verified', verified_at = ? WHERE id = ?").run(Date.now(), d2.data.id);
  const pr = await A.api('PUT', `/api/dominios/${d2.data.id}/principal`, { on: true });
  assert.equal(pr.status, 200, JSON.stringify(pr.data));
  assert.equal(pr.data.principal, true);
  assert.equal((await A.api('GET', `/api/revenda/clientes/${cli.data.cliente.id}`)).data.acesso.link, `https://telas.provmarca.com.br/c/${cli.data.cliente.slug}`);

  // o login pelo domínio: a marca da conta dona do endereço (o Host); domínio desconhecido: 404
  const m = await getWithHost(s.base, '/api/marca', 'painel.provmarca.com.br');
  assert.equal(m.status, 200, JSON.stringify(m.data));
  assert.equal(m.data.logo, '/graphics/tvclogo-teste.png');
  assert.equal(m.data.nome, 'Provedor prov-marca');
  assert.equal((await getWithHost(s.base, '/api/marca', 'nada.example.com')).status, 404);

  // a marca desligada: os links voltam ao endereço da plataforma e o logo sai do painel
  assert.equal((await P('PATCH', `/api/platform/tenants/${A.id}`, { marcaPropria: false })).status, 200);
  assert.ok(!(await A.api('GET', `/api/revenda/clientes/${cli.data.cliente.id}`)).data.acesso.link.includes('provmarca'));
  assert.equal((await A.api('GET', '/api/conta')).data.painel, null);
  assert.equal((await getWithHost(s.base, '/api/marca', 'painel.provmarca.com.br')).status, 404);
});

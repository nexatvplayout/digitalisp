// Domínios automáticos (server/dominios.js + server/cloudflare-central.js): o domínio vai para a conta central da DIGITAL ISP
// no Cloudflare, com a API simulada por um fetch falso com estado. Confere: criar a zona (e o 1061), os registros com a
// marca, a idempotência (2x não duplica), o conflito devolvido e substituído só com a confirmação, a exclusão restaurando o
// substituído e o proxy, a zona compartilhada e a preexistente que não são apagadas, a zona criada pelo sistema que sai mesmo
// com o NS ainda apontando (o NS só gera o aviso da pré-exclusão; o DoH fora do ar não trava), a Cloudflare fora do ar que
// põe a limpeza na fila de remoções pendentes (e a varredura que conclui), a janela de exclusão sem a caixa, o ask do Caddy
// (200/404, com o www e o não verificado), o /internal/* 404 na porta principal e o token que nunca aparece no GET da
// integração nem nas mensagens de erro.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-dom-auto');
process.env.SESSION_SECRET = 'segredo-do-teste-dos-dominios-automaticos';
for (const k of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'SERVER_IPV4', 'SERVER_IPV6', 'DATABASE_URL']) delete process.env[k];

const { db } = await import('../server/db.js');
const { mountDominios, caddyAsk, normalizarDominio } = await import('../server/dominios.js');
const { mountIntegracoes } = await import('../server/integracoes.js');
const { ligarMarca } = await import('../server/marca-contas.js');
const CFM = await import('../server/cloudflare-central.js');

const TOKEN = 'tokenSecretoDoTeste_1234567890abcdefWXYZ';
const CONTA = 'a'.repeat(32);
const IPV4 = '203.0.113.10';
const NS = ['ana.ns.cloudflare.com', 'bob.ns.cloudflare.com'];

/* ------------------------------------------------------------------ o Cloudflare de mentira */
function cloudflareFalso() {
  const zonas = new Map(); // id → zona
  const regs = new Map(); // zonaId → registros
  const chamadas = [];
  let seq = 0;
  const S = { zonas, regs, chamadas, esconderUmaVez: new Set(), doh: {}, ecoarToken: false, https: new Set() };
  const id = () => (++seq).toString(16).padStart(32, '0');
  S.zona = (name, { status = 'pending', registros = [] } = {}) => {
    const z = { id: id(), name, status, name_servers: NS, original_name_servers: ['a.dns.br', 'b.dns.br'], account: { id: CONTA }, plan: { legacy_id: 'free' } };
    zonas.set(z.id, z); regs.set(z.id, registros.map((r) => ({ id: id(), ttl: 1, proxied: false, ...r })));
    return z;
  };
  S.registros = (nome) => [...regs.values()].flat().filter((r) => !nome || r.name === nome);
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const ok = (result, extra = {}) => json(200, { success: true, errors: [], result, ...extra });
  const nao = (status, code, message) => json(status, { success: false, errors: [{ code, message }], result: null });
  S.fetch = async (url, init = {}) => {
    const u = new URL(url); const m = (init.method || 'GET').toUpperCase(); const p = u.pathname.replace('/client/v4', '');
    chamadas.push(`${m} ${p}${u.search}`);
    if (S.foraDoAr === 'rede') throw new TypeError('fetch failed'); // Cloudflare fora do ar: sem rede, 429 ou 5xx
    if (S.foraDoAr) return nao(S.foraDoAr, 0, 'indisponível');
    if (init.headers?.authorization !== `Bearer ${TOKEN}`) return nao(401, 10000, S.ecoarToken ? `Authentication error for ${String(init.headers?.authorization)}` : 'Authentication error');
    const body = init.body ? JSON.parse(init.body) : null;
    let g;
    if (p === '/user/tokens/verify') return ok({ status: 'active' });
    if ((g = p.match(/^\/accounts\/([^/]+)$/))) return g[1] === CONTA ? ok({ id: CONTA, name: 'DIGITAL ISP' }) : nao(404, 7003, 'not found');
    if (p === '/zones' && m === 'GET') {
      const name = u.searchParams.get('name');
      if (S.esconderUmaVez.has(name)) { S.esconderUmaVez.delete(name); return ok([]); }
      return ok([...zonas.values()].filter((z) => z.name === name && z.account.id === u.searchParams.get('account.id')));
    }
    if (p === '/zones' && m === 'POST') {
      if (S.ecoarToken) return nao(400, 1000, `token ${TOKEN} recusado`);
      if ([...zonas.values()].some((z) => z.name === body.name)) return nao(400, 1061, `${body.name} already exists`);
      assert.equal(body.type, 'full'); assert.equal(body.jump_start, true); assert.equal(body.account.id, CONTA);
      return ok(S.zona(body.name));
    }
    if ((g = p.match(/^\/zones\/([^/]+)$/))) {
      const z = zonas.get(g[1]); if (!z) return nao(404, 1001, 'zone not found');
      if (m === 'GET') return ok(z);
      if (m === 'DELETE') { zonas.delete(g[1]); regs.delete(g[1]); return ok({ id: g[1] }); }
    }
    if ((g = p.match(/^\/zones\/([^/]+)\/dns_records$/))) {
      const lista = regs.get(g[1]); if (!lista) return nao(404, 1001, 'zone not found');
      if (m === 'GET') { const n = u.searchParams.get('name.exact'); return ok(lista.filter((r) => !n || r.name === n)); }
      if (m === 'POST') {
        if (lista.some((r) => r.type === body.type && r.name === body.name && r.content === body.content)) return nao(400, 81058, 'An identical record already exists.');
        const r = { id: id(), ttl: 1, proxied: false, ...body }; lista.push(r); return ok(r);
      }
    }
    if ((g = p.match(/^\/zones\/([^/]+)\/dns_records\/([^/]+)$/))) {
      const lista = regs.get(g[1]); const r = lista?.find((x) => x.id === g[2]);
      if (!r) return nao(404, 81044, 'Record does not exist.');
      if (m === 'GET') return ok(r);
      if (m === 'PATCH') { Object.assign(r, body); return ok(r); }
      if (m === 'DELETE') { lista.splice(lista.indexOf(r), 1); return ok({ id: r.id }); }
    }
    return nao(400, 9999, `rota falsa sem resposta: ${m} ${p}`);
  };
  // DoH: S.doh[zona] = 'nx' | 'falha' | [nameservers]
  S.fetchDoh = async (url) => {
    const name = new URL(url).searchParams.get('name');
    const v = S.doh[name];
    if (v === 'falha' || v === undefined) throw new Error('sem rede');
    if (v === 'nx') return json(200, { Status: 3 });
    return json(200, { Status: 0, Answer: v.map((d) => ({ type: 2, data: `${d}.` })) });
  };
  S.fetchHttps = async (url) => {
    const h = new URL(url).hostname;
    if (S.https.has(h)) return json(200, { ok: true });
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ERR_TLS_CERT_ALTNAME_INVALID' } });
  };
  return S;
}

/* ------------------------------------------------------------------ o app de teste (sem subir o servidor inteiro) */
async function montar(cf, limite = { max: 1000, janelaMs: 600000 }) {
  const app = express();
  const needs = () => (req, _res, next) => { req.tenantId = Number(req.get('x-tenant')); req.user = { id: 7, tenantId: req.tenantId }; next(); };
  const needsPlatform = () => (req, _res, next) => { req.user = { id: 1, platform: true }; next(); };
  // na mesma ordem do server/index.js: a rota genérica de teste das integrações vem antes e não pode engolir a do Cloudflare
  mountIntegracoes(app, { needsPlatform });
  const dom = mountDominios(app, { needs, needsPlatform, fetch: cf.fetch, fetchDoh: cf.fetchDoh, fetchHttps: cf.fetchHttps, limite, periodico: false });
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => res.status(Number(err.status) || 500).json({ error: err.message }));
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (tid, method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'x-tenant': String(tid), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, text };
  };
  return { call, varrer: dom.varrer, processarFila: dom.processarFila, close: () => new Promise((r) => srv.close(r)) };
}
async function conta(slug) {
  const id = await db.insert('INSERT INTO tenants(slug, name, status, created_at, updated_at) VALUES(?,?,?,?,?)', [slug, `Provedor ${slug}`, 'active', Date.now(), Date.now()]);
  await ligarMarca(id, true);
  return id;
}
/** O ask do Caddy chamado direto (o handler exportado), sem abrir a porta. */
async function ask(domain) {
  return new Promise((resolve) => {
    const res = { code: 0, writeHead(c) { this.code = c; return this; }, end() { resolve(this.code); } };
    caddyAsk({ method: 'GET', url: `/internal/caddy-ask?domain=${encodeURIComponent(domain)}` }, res);
  });
}
const linhaDe = async (id) => db.get('SELECT * FROM domains WHERE id = ?', [id]);
const estadoDe = async (id) => JSON.parse((await linhaDe(id)).cf_state);

test('normalização e validação do endereço', () => {
  assert.deepEqual(normalizarDominio('https://WWW.Norm.com.br:8443/painel?x=1'), { hostname: 'norm.com.br', includeWww: true });
  assert.deepEqual(normalizarDominio('telas.norm.com.br.'), { hostname: 'telas.norm.com.br', includeWww: false });
  assert.deepEqual(normalizarDominio('exemplo.com'), { hostname: 'exemplo.com', includeWww: true });
  for (const ruim of ['203.0.113.5', '[2001:db8::1]', 'localhost', 'painel.localhost', 'nas.local', 'x.internal', 'pc.lan', 'site.test', 'a.example', 'b.invalid', 'painel.digitalisp.com.br', 'digitalisp.com.br', 'semponto', '']) {
    assert.throws(() => normalizarDominio(ruim), (e) => e.status === 400, ruim);
  }
  assert.equal(CFM.apexRegistravel('telas.x.com.br'), 'x.com.br');
  assert.equal(CFM.apexRegistravel('a.b.example.com'), 'example.com');
  assert.equal(CFM.apexRegistravel('loja.co.uk'), 'loja.co.uk');
  assert.deepEqual(CFM.candidatosDeZona('telas.x.com.br'), ['telas.x.com.br', 'x.com.br']);
});

test('domínios automáticos na conta central do Cloudflare', { timeout: 120000 }, async (t) => {
  const cf = cloudflareFalso();
  const A = await montar(cf);
  t.after(() => A.close());
  const tid = await conta('prov-auto');

  // sem a integração: cadastra e fica "aguardando a plataforma", sem chamar o Cloudflare
  const espera = await A.call(tid, 'POST', '/api/dominios', { hostname: 'espera.com.br' });
  assert.equal(espera.status, 201, espera.text);
  assert.equal(espera.data.estado, 'aguardando a plataforma');
  assert.equal(cf.chamadas.length, 0);

  // a integração do superadmin: o token nunca volta inteiro
  assert.equal((await A.call(0, 'PUT', '/api/platform/integracoes/cloudflare', { accountId: 'curto', token: TOKEN })).status, 400);
  assert.equal((await A.call(0, 'PUT', '/api/platform/integracoes/cloudflare', { accountId: CONTA, token: TOKEN, ipv4: '999.1.1.1' })).status, 400);
  assert.equal((await A.call(0, 'PUT', '/api/platform/integracoes/cloudflare', { accountId: CONTA, token: TOKEN, ipv4: IPV4, ipv6: '', proxied: false })).status, 200);
  const integ = await A.call(0, 'GET', '/api/platform/integracoes/cloudflare');
  assert.equal(integ.status, 200);
  assert.ok(!integ.text.includes(TOKEN), 'o token não aparece no GET');
  assert.equal(integ.data.tokenFim, TOKEN.slice(-4));
  assert.equal(integ.data.pronta, true);
  assert.equal(integ.data.accountId, CONTA);
  const testar = await A.call(0, 'POST', '/api/platform/integracoes/cloudflare/testar');
  assert.equal(testar.data.ok, true, testar.text);
  const salvo = (await db.get("SELECT value FROM settings WHERE key = 'cf_central'")).value;
  assert.ok(!salvo.includes(TOKEN), 'o token fica cifrado no banco');

  /* 1) criar a zona e os registros com a marca; 2x não duplica */
  const d = await A.call(tid, 'POST', '/api/dominios', { hostname: 'https://www.Provauto.com.br/' });
  assert.equal(d.status, 201, d.text);
  assert.equal(d.data.hostname, 'provauto.com.br');
  assert.equal(d.data.www, 'www.provauto.com.br');
  assert.deepEqual(d.data.nameservers, NS);
  assert.equal(d.data.estado, 'aguardando os nameservers');
  const etapa = (x, k) => x.etapas.find((e) => e.chave === k).feito;
  assert.equal(etapa(d.data, 'zona'), true); assert.equal(etapa(d.data, 'registros'), true); assert.equal(etapa(d.data, 'zonaAtiva'), false);
  const regsA = cf.registros().filter((r) => r.name.endsWith('provauto.com.br'));
  assert.deepEqual(regsA.map((r) => `${r.type} ${r.name} ${r.content} ${r.proxied}`).sort(), [`A provauto.com.br ${IPV4} false`, 'CNAME www.provauto.com.br provauto.com.br false']);
  assert.ok(regsA.every((r) => r.comment === CFM.MARCA), 'todo registro criado leva a marca');
  assert.equal((await linhaDe(d.data.id)).mode, 'cloudflare-zona');
  assert.equal((await linhaDe(d.data.id)).created_by, 7);
  const posts = () => cf.chamadas.filter((c) => c.startsWith('POST /zones')).length;
  const antes = posts();
  assert.equal((await A.call(tid, 'POST', `/api/dominios/${d.data.id}/verificar`)).status, 200);
  assert.equal((await A.call(tid, 'POST', `/api/dominios/${d.data.id}/verificar`)).status, 200);
  assert.equal(posts(), antes, 'verificar de novo não cria zona nem registro');
  assert.equal(cf.registros().filter((r) => r.name.endsWith('provauto.com.br')).length, 2);
  assert.equal(cf.zonas.size, 1);

  // duplicado e o gêmeo
  assert.equal((await A.call(tid, 'POST', '/api/dominios', { hostname: 'provauto.com.br' })).status, 409);
  assert.equal((await A.call(tid, 'POST', '/api/dominios', { hostname: 'www.provauto.com.br' })).status, 409);
  await db.run("INSERT INTO domains(tenant_id, hostname, kind, status, verify_token, created_at, mode) VALUES(?,?,?,?,?,?,?)", [tid, 'www.gemeo.com.br', 'panel', 'pending', 'x', Date.now(), 'manual']);
  assert.equal((await A.call(tid, 'POST', '/api/dominios', { hostname: 'gemeo.com.br' })).status, 409, 'x.com quando já existe www.x.com');

  // ask do Caddy: pendente = 404
  assert.equal(await ask('provauto.com.br'), 404);

  /* zona ativa → verificado → https */
  [...cf.zonas.values()].find((z) => z.name === 'provauto.com.br').status = 'active';
  let v = await A.call(tid, 'POST', `/api/dominios/${d.data.id}/verificar`);
  assert.equal(v.data.status, 'verified');
  assert.equal(v.data.estado, 'ativo');
  assert.equal(etapa(v.data, 'https'), false);
  assert.match(v.data.httpsStatus, /certificado/);
  assert.equal(await ask('provauto.com.br'), 200);
  assert.equal(await ask('www.provauto.com.br'), 200, 'o www da mesma linha');
  assert.equal(await ask('outro.provauto.com.br'), 404);
  assert.equal(await ask('espera.com.br'), 404, 'não verificado');
  assert.equal(await ask('nada.example.com'), 404);
  cf.https.add('provauto.com.br');
  v = await A.call(tid, 'POST', `/api/dominios/${d.data.id}/verificar`);
  assert.equal(v.data.httpsStatus, 'ativo');
  assert.equal(etapa(v.data, 'https'), true);

  /* 1061: a zona apareceu entre a busca e a criação → usa a existente, sem marcar como criada pelo sistema */
  cf.zona('corrida.com.br');
  cf.esconderUmaVez.add('corrida.com.br');
  const c1 = await A.call(tid, 'POST', '/api/dominios', { hostname: 'corrida.com.br' });
  assert.equal(c1.status, 201, c1.text);
  assert.equal(c1.data.lastError, null, c1.text);
  assert.equal(c1.data.zonaCriada, false);
  assert.ok(cf.chamadas.some((c) => c === 'POST /zones'));

  /* 2) conflito: devolvido; substituído só com a confirmação; o proxy do registro certo é desligado */
  const zc = cf.zona('conflito.com.br', { registros: [
    { type: 'A', name: 'conflito.com.br', content: '198.51.100.7', proxied: true, comment: 'site antigo', ttl: 300 },
    { type: 'CNAME', name: 'www.conflito.com.br', content: 'conflito.com.br', proxied: true },
    { type: 'MX', name: 'conflito.com.br', content: 'mx.provedor-de-email.com.br', priority: 10 },
  ] });
  const k = await A.call(tid, 'POST', '/api/dominios', { hostname: 'conflito.com.br' });
  assert.equal(k.status, 201, k.text);
  assert.equal(k.data.estado, 'conflito');
  assert.deepEqual(k.data.conflitos, [{ type: 'A', name: 'conflito.com.br', atual: '198.51.100.7', novo: IPV4 }]);
  assert.equal(cf.registros('conflito.com.br').find((r) => r.type === 'A').content, '198.51.100.7', 'nada foi sobrescrito');
  const wwwC = cf.registros('www.conflito.com.br')[0];
  assert.equal(wwwC.proxied, false, 'o registro certo com o proxy ligado tem o proxy desligado');
  assert.deepEqual((await estadoDe(k.data.id)).proxiesDesligados, [wwwC.id]);
  assert.equal((await A.call(tid, 'POST', `/api/dominios/${k.data.id}/substituir`, {})).status, 400, 'sem a confirmação');
  assert.equal(cf.registros('conflito.com.br').find((r) => r.type === 'A').content, '198.51.100.7');
  const sub = await A.call(tid, 'POST', `/api/dominios/${k.data.id}/substituir`, { confirmar: true });
  assert.equal(sub.status, 200, sub.text);
  assert.deepEqual(sub.data.conflitos, []);
  assert.deepEqual(cf.registros('conflito.com.br').filter((r) => r.type === 'A').map((r) => r.content), [IPV4]);
  const stK = await estadoDe(k.data.id);
  assert.equal(stK.substituidos.length, 1);
  assert.equal(stK.substituidos[0].original.content, '198.51.100.7');
  assert.equal(stK.substituidos[0].original.comment, 'site antigo');
  assert.equal(stK.criada, false);

  /* 3) exclusão: restaura o substituído e o proxy; a zona preexistente fica */
  const del = await A.call(tid, 'DELETE', `/api/dominios/${k.data.id}`);
  assert.equal(del.status, 200, del.text);
  assert.ok(cf.zonas.has(zc.id), 'zona preexistente nunca é apagada');
  const aRest = cf.registros('conflito.com.br').filter((r) => r.type === 'A');
  assert.deepEqual(aRest.map((r) => [r.content, r.comment, r.proxied, r.ttl]), [['198.51.100.7', 'site antigo', true, 300]]);
  assert.equal(cf.registros('www.conflito.com.br')[0].proxied, true, 'o proxy volta como estava');
  assert.equal(cf.registros('conflito.com.br').filter((r) => r.type === 'MX').length, 1, 'o e-mail fica');
  assert.ok(!cf.registros().some((r) => r.name.endsWith('conflito.com.br') && r.comment === CFM.MARCA));
  assert.equal(await linhaDe(k.data.id), undefined);
  assert.equal((await A.call(tid, 'DELETE', `/api/dominios/${k.data.id}`)).status, 200, 'repetir a exclusão não é erro');

  /* 4) zona compartilhada: dois subdomínios na mesma zona criada pelo sistema */
  const tid2 = await conta('prov-auto-2'); // no máximo 5 por conta: a segunda conta segue
  const s1 = await A.call(tid2, 'POST', '/api/dominios', { hostname: 'a.junto.com.br' });
  const s2 = await A.call(tid2, 'POST', '/api/dominios', { hostname: 'b.junto.com.br' });
  assert.equal(s1.data.zona, 'junto.com.br'); assert.equal(s2.data.zona, 'junto.com.br');
  assert.equal(s1.data.www, null, 'subdomínio não leva o www');
  assert.equal([...cf.zonas.values()].filter((z) => z.name === 'junto.com.br').length, 1);
  const zj = [...cf.zonas.values()].find((z) => z.name === 'junto.com.br');
  cf.doh['junto.com.br'] = [...NS]; // ainda delegada: não muda nada na exclusão
  const preJ = await A.call(tid2, 'GET', `/api/dominios/${s1.data.id}/exclusao`);
  assert.deepEqual([preJ.data.apagaZona, preJ.data.soRegistros], [false, true], 'compartilhada: só os registros');
  assert.equal((await A.call(tid2, 'DELETE', `/api/dominios/${s1.data.id}`)).status, 200);
  assert.ok(cf.zonas.has(zj.id), 'outro domínio usa a zona: fica');
  assert.equal(cf.registros('a.junto.com.br').length, 0);
  assert.equal(cf.registros('b.junto.com.br').length, 1);
  assert.equal((await A.call(tid2, 'DELETE', `/api/dominios/${s2.data.id}`)).status, 200);
  assert.ok(!cf.zonas.has(zj.id), 'o último domínio da zona criada pelo sistema leva a zona (mesmo com o NS apontando)');

  /* 5) a zona criada pelo sistema sai mesmo com o NS ainda apontando (o NS só gera o aviso antes); o ?cloudflare=0 antigo é ignorado */
  const n = await A.call(tid2, 'POST', '/api/dominios', { hostname: 'delegado.com.br' });
  assert.equal(n.data.zonaCriada, true);
  const zn = [...cf.zonas.values()].find((z) => z.name === 'delegado.com.br');
  cf.doh['delegado.com.br'] = [...NS];
  let pre = await A.call(tid2, 'GET', `/api/dominios/${n.data.id}/exclusao`);
  assert.equal(pre.status, 200, pre.text);
  assert.deepEqual([pre.data.apagaZona, pre.data.soRegistros, pre.data.delegado], [true, false, true], 'avisa: ainda usa os nameservers');
  assert.deepEqual(pre.data.nameserversOriginais, ['a.dns.br', 'b.dns.br']);
  let x = await A.call(tid2, 'DELETE', `/api/dominios/${n.data.id}?cloudflare=0`);
  assert.equal(x.status, 200, x.text);
  assert.equal(x.data.pendente, false);
  assert.equal(x.data.cloudflare.zonaRemovida, true);
  assert.ok(!cf.zonas.has(zn.id), 'a zona criada pelo sistema sai mesmo com o NS apontando');
  assert.equal(await linhaDe(n.data.id), undefined);

  /* 5b) DoH fora do ar não avisa nem trava */
  const n2 = await A.call(tid2, 'POST', '/api/dominios', { hostname: 'semdoh.com.br' });
  const zn2 = [...cf.zonas.values()].find((z) => z.name === 'semdoh.com.br');
  cf.doh['semdoh.com.br'] = 'falha';
  pre = await A.call(tid2, 'GET', `/api/dominios/${n2.data.id}/exclusao`);
  assert.equal(pre.status, 200, pre.text);
  assert.equal(pre.data.delegado, null, 'sem resposta do DoH: sem aviso');
  cf.doh['semdoh.com.br'] = 'nx';
  assert.equal((await A.call(tid2, 'GET', `/api/dominios/${n2.data.id}/exclusao`)).data.delegado, false);
  cf.doh['semdoh.com.br'] = 'falha';
  x = await A.call(tid2, 'DELETE', `/api/dominios/${n2.data.id}`);
  assert.equal(x.status, 200, x.text);
  assert.equal(x.data.pendente, false);
  assert.ok(!cf.zonas.has(zn2.id), 'DoH fora do ar não trava a exclusão');
  assert.ok(!cf.chamadas.some((c) => c.includes('dns-query')), 'a exclusão não consulta o DoH');

  /* 5c) zona preexistente: a pré-exclusão diz que só saem os registros; a zona fica mesmo sem nenhum outro domínio */
  const zp = cf.zona('preexiste.com.br', { registros: [{ type: 'MX', name: 'preexiste.com.br', content: 'mx.exemplo.net', priority: 10 }] });
  const p1 = await A.call(tid2, 'POST', '/api/dominios', { hostname: 'preexiste.com.br' });
  assert.equal(p1.data.zonaCriada, false);
  pre = await A.call(tid2, 'GET', `/api/dominios/${p1.data.id}/exclusao`);
  assert.deepEqual([pre.data.apagaZona, pre.data.soRegistros, pre.data.delegado], [false, true, null]);
  x = await A.call(tid2, 'DELETE', `/api/dominios/${p1.data.id}`);
  assert.equal(x.status, 200, x.text);
  assert.ok(cf.zonas.has(zp.id), 'zona preexistente nunca é apagada');
  assert.deepEqual(cf.registros().filter((r) => r.name.endsWith('preexiste.com.br')).map((r) => r.type), ['MX'], 'só os registros marcados saíram');

  /* 5d) Cloudflare fora do ar: o domínio sai do banco, a limpeza vai para a fila e a próxima varredura conclui */
  const tid3 = await conta('prov-fila');
  const fz = await A.call(tid3, 'POST', '/api/dominios', { hostname: 'fila.com.br' }); // zona criada pelo sistema
  const zf = [...cf.zonas.values()].find((z) => z.name === 'fila.com.br');
  const zfp = cf.zona('filapre.com.br', { registros: [{ type: 'MX', name: 'filapre.com.br', content: 'mx.exemplo.net', priority: 10 }] });
  const fp = await A.call(tid3, 'POST', '/api/dominios', { hostname: 'filapre.com.br' }); // zona preexistente: só os registros
  const f404 = await A.call(tid3, 'POST', '/api/dominios', { hostname: 'sumiu.com.br' }); // a zona some antes da nova tentativa
  const freg = await A.call(tid3, 'POST', '/api/dominios', { hostname: 'volta.com.br' }); // recadastrado enquanto está na fila
  const zv = [...cf.zonas.values()].find((z) => z.name === 'volta.com.br');
  const fila = async () => JSON.parse((await db.get("SELECT value FROM settings WHERE key = 'cf_remocoes_pendentes'"))?.value || '[]');
  cf.foraDoAr = 503;
  x = await A.call(tid3, 'DELETE', `/api/dominios/${fz.data.id}`);
  assert.equal(x.status, 200, x.text);
  assert.equal(x.data.pendente, true, 'a tela fica sabendo que a limpeza ficou para depois');
  assert.equal(await linhaDe(fz.data.id), undefined, 'o domínio sai do banco do mesmo jeito');
  assert.ok(cf.zonas.has(zf.id));
  cf.foraDoAr = 'rede';
  assert.equal((await A.call(tid3, 'DELETE', `/api/dominios/${fp.data.id}`)).data.pendente, true);
  cf.foraDoAr = 429;
  assert.equal((await A.call(tid3, 'DELETE', `/api/dominios/${f404.data.id}`)).data.pendente, true);
  assert.equal((await A.call(tid3, 'DELETE', `/api/dominios/${freg.data.id}`)).data.pendente, true);
  let pend = await fila();
  assert.deepEqual(pend.map((p) => p.dominio), ['fila.com.br', 'filapre.com.br', 'sumiu.com.br', 'volta.com.br']);
  assert.ok(pend.every((p) => p.ultimoErro && p.tentativas === 1 && p.estado.zonaId));
  assert.ok(!JSON.stringify(pend).includes(TOKEN), 'sem o token na fila');
  let integP = await A.call(0, 'GET', '/api/platform/integracoes/cloudflare');
  assert.equal(integP.data.remocoesPendentes, 4);
  assert.deepEqual(integP.data.remocoesPendentesLista.map((p) => p.dominio), pend.map((p) => p.dominio));
  // ainda fora (429): a varredura tenta, conta a tentativa e para (o resto fica para a próxima volta)
  assert.equal(await A.processarFila(), 0);
  pend = await fila();
  assert.equal(pend.length, 4);
  assert.equal(pend[0].tentativas, 2);
  assert.equal(pend[1].tentativas, 1, 'depois do 429 a volta para');
  // voltou: a zona de sumiu.com.br foi apagada por fora (404 = feito) e volta.com.br foi cadastrado de novo
  cf.foraDoAr = false;
  cf.zonas.delete([...cf.zonas.values()].find((z) => z.name === 'sumiu.com.br').id);
  const volta = await A.call(tid3, 'POST', '/api/dominios', { hostname: 'volta.com.br' });
  assert.equal(volta.status, 201, volta.text);
  assert.equal(volta.data.zonaCriada, true, 'a zona na fila continua sendo do sistema');
  await A.varrer();
  assert.deepEqual(await fila(), [], 'a fila esvaziou');
  assert.ok(!cf.zonas.has(zf.id), 'a zona criada pelo sistema saiu');
  assert.ok(cf.zonas.has(zfp.id), 'a zona preexistente ficou');
  assert.deepEqual(cf.registros().filter((r) => r.name.endsWith('filapre.com.br')).map((r) => r.type), ['MX']);
  assert.ok(cf.zonas.has(zv.id), 'a zona de volta.com.br, usada de novo, não sai');
  assert.equal(cf.registros().filter((r) => r.name.endsWith('volta.com.br') && r.comment === CFM.MARCA).length, 2, 'os registros do recadastrado ficam');
  integP = await A.call(0, 'GET', '/api/platform/integracoes/cloudflare');
  assert.equal(integP.data.remocoesPendentes, 0);
  // e a exclusão do recadastrado leva a zona
  assert.equal((await A.call(tid3, 'DELETE', `/api/dominios/${volta.data.id}`)).data.pendente, false);
  assert.ok(!cf.zonas.has(zv.id));

  /* 6) o token nunca aparece nas mensagens de erro */
  cf.ecoarToken = true;
  const e1 = await A.call(tid2, 'POST', '/api/dominios', { hostname: 'eco.com.br' });
  assert.equal(e1.status, 201);
  assert.ok(e1.data.lastError, 'o erro fica na linha');
  assert.ok(!e1.text.includes(TOKEN), 'sem o token na resposta');
  assert.ok(!(await linhaDe(e1.data.id)).last_error.includes(TOKEN), 'sem o token no banco');
  await A.call(0, 'PUT', '/api/platform/integracoes/cloudflare', { token: 'outroTokenErrado_0987654321zyxwvuts' });
  const t2 = await A.call(0, 'POST', '/api/platform/integracoes/cloudflare/testar');
  assert.equal(t2.data.ok, false);
  assert.ok(!t2.text.includes('outroTokenErrado_0987654321zyxwvuts'), t2.text);
  assert.ok(!(await A.call(0, 'GET', '/api/platform/integracoes/cloudflare')).text.includes('outroTokenErrado_0987654321zyxwvuts'));
  cf.ecoarToken = false;

  /* 7) o limite de operações por conta */
  const L = await montar(cf, { max: 2, janelaMs: 600000 });
  t.after(() => L.close());
  const tl = await conta('prov-limite');
  assert.equal((await L.call(tl, 'POST', '/api/dominios', { hostname: 'lim1.com.br' })).status, 201);
  assert.equal((await L.call(tl, 'POST', '/api/dominios', { hostname: 'lim2.com.br' })).status, 201);
  assert.equal((await L.call(tl, 'POST', '/api/dominios', { hostname: 'lim3.com.br' })).status, 429);
});

test('a janela de exclusão não tem mais a caixa "Remover também da Cloudflare"', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../public/admin/views/dominios.js', import.meta.url), 'utf8');
  const ini = src.indexOf('function excluir(');
  const corpo = src.slice(ini, src.indexOf('\nexport async function paintDominios', ini));
  assert.ok(ini > 0 && corpo.length > 100);
  assert.ok(!/Remover também da Cloudflare/.test(src), 'sem o texto da caixa');
  assert.ok(!/checkbox/.test(corpo), 'sem caixa de marcar na exclusão');
  assert.ok(!/cloudflare=/.test(src), 'a exclusão não manda mais o ?cloudflare=');
  assert.match(corpo, /\/exclusao`/, 'pergunta antes o que sai e se ainda usa os nameservers');
  assert.match(corpo, /ainda usa os nameservers da DIGITAL ISP: ao excluir, o site e o e-mail dele param até o dono voltar os nameservers antigos/);
  assert.match(corpo, /pendente/, 'mostra que a limpeza ficou para depois');
});

test('o /internal/* não abre na porta principal', { timeout: 120000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const r = await fetch(`${s.base}/internal/caddy-ask?domain=qualquer.com.br`);
  assert.equal(r.status, 404);
  assert.equal((await fetch(`${s.base}/internal/`)).status, 404);
});

// A assinatura pelo site (server/assinatura.js): POST /api/site/assinar cria a conta aguardando a 1ª mensalidade no Asaas e
// devolve o link da fatura. Aqui (sem o Asaas configurado) a cobrança não sai: o cadastro é desfeito e a resposta pede o WhatsApp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin } from './helpers/srv.js';
import { diaDoVencimento } from '../server/assinatura.js';

process.env.DATA_DIR = tmpDir('nexa-assinatura');

test('o vencimento da 1ª mensalidade: daqui a 3 dias, de 1 a 28', () => {
  const dia = (d) => diaDoVencimento(Date.UTC(2026, 11, d, 15));
  assert.equal(dia(7), 10); assert.equal(dia(25), 28); assert.equal(dia(26), 1); assert.equal(dia(31), 6);
});

test('assinatura pelo site: valida, e sem a cobrança no Asaas não deixa conta pela metade', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));
  const anon = api(s.base);
  assert.equal((await P('POST', '/api/platform/plans', { code: 'tela-1', name: 'Plano 1 tela', priceCents: 10000, limits: { telas: 1, clientes: 1, users: 3 }, features: { tvcorp: true } })).status, 201);
  assert.equal((await P('POST', '/api/platform/plans', { code: 'rev-10', name: 'Plano 10', priceCents: 70000, limits: { telas: 10, clientes: 10, users: 10 }, features: { tvcorp: true } })).status, 201);
  const ok = { plano: 'tela-1', empresa: 'Padaria Teste', responsavel: 'Ana Teste', documento: '529.982.247-25', email: 'ana@padariateste.example.com', whatsapp: '(11) 98888-7777' };
  const contas = async () => Number((await P('GET', '/api/platform/tenants')).data.tenants?.length ?? (await P('GET', '/api/platform/tenants')).data.length);
  const antes = await contas();
  // validações
  assert.equal((await anon('POST', '/api/site/assinar', { ...ok, plano: 'nao-existe' })).status, 400);
  assert.match((await anon('POST', '/api/site/assinar', { ...ok, plano: 'rev-10' })).data.error, /pelo WhatsApp/, 'plano de revenda: só pelo WhatsApp');
  assert.equal((await anon('POST', '/api/site/assinar', { ...ok, telas: 0 })).status, 400);
  assert.equal((await anon('POST', '/api/site/assinar', { ...ok, telas: 101 })).status, 400);
  // o site: todos com o preço do superadmin (18/12); o de revenda se contrata pelo WhatsApp
  const site = (await anon('GET', '/api/site/planos')).data.plans;
  assert.equal(site.find((p) => p.code === 'tela-1').priceCents, 10000); assert.equal(site.find((p) => p.code === 'tela-1').porTela, true);
  assert.equal(site.find((p) => p.code === 'rev-10').priceCents, 70000, 'revenda: o preço do superadmin no site (18/12); a contratação segue pelo WhatsApp');
  assert.equal((await anon('POST', '/api/site/assinar', { ...ok, email: 'sem-arroba' })).status, 400);
  assert.equal((await anon('POST', '/api/site/assinar', { ...ok, whatsapp: '123' })).status, 400);
  assert.equal((await anon('POST', '/api/site/assinar', { ...ok, site: 'http://robo' })).status, 400, 'o campo escondido do robô');
  // sem o Asaas: 503, e nada fica no banco (o e-mail continua livre)
  const r = await anon('POST', '/api/site/assinar', ok);
  assert.equal(r.status, 503, JSON.stringify(r.data)); assert.match(r.data.error, /WhatsApp/);
  assert.equal(await contas(), antes, 'o cadastro foi desfeito');
  assert.equal((await anon('POST', '/api/site/assinar', ok)).status, 503, 'o mesmo e-mail pode tentar de novo');
  // freio por IP: depois de 5 tentativas que passaram da validação, 429
  for (let i = 0; i < 3; i++) await anon('POST', '/api/site/assinar', ok);
  assert.equal((await anon('POST', '/api/site/assinar', ok)).status, 429);
});

// O superadmin escolhe o TIPO da conta que cria: revenda (cria clientes e planos) ou usuário final direto (só as telas
// dele). O usuário final fica no menu Clientes diretos (tipo 'final' na lista), entra como cliente e não usa as rotas
// da revenda; a revenda com clientes não vira usuário final.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-conta-final');

test('conta do superadmin: revenda ou usuário final', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop?.(); cleanup(process.env.DATA_DIR); });
  const anon = api(s.base);
  const P = api(s.base, await platformLogin(s.base));
  const senha = 'senha-forte-do-cliente-1';
  const entrar = async (email) => {
    const l = await anon('POST', '/api/admin/login', { username: email, password: senha });
    assert.equal(l.status, 200, JSON.stringify(l.data));
    return api(s.base, l.data.token);
  };

  // usuário final com CPF (a revenda exige CNPJ)
  const fin = await P('POST', '/api/platform/tenants', { tipo: 'final', name: 'Padaria do Joao', document: '529.982.247-25', contactEmail: 'joao@final.example.com', adminUsername: 'joao@final.example.com', adminPassword: senha, mustChange: false, status: 'active' });
  assert.equal(fin.status, 201, JSON.stringify(fin.data));
  assert.equal(fin.data.tenant.tipo, 'final');
  const semCnpj = await P('POST', '/api/platform/tenants', { name: 'Revenda Sem CNPJ', document: '529.982.247-25', contactEmail: 'x@rev.example.com', adminUsername: 'x@rev.example.com', adminPassword: senha });
  assert.equal(semCnpj.status, 400, 'a revenda continua exigindo CNPJ');

  const rev = await P('POST', '/api/platform/tenants', { tipo: 'revenda', name: 'Provedor Rev', document: '11.222.333/0001-81', contactEmail: 'dono@rev.example.com', adminUsername: 'dono@rev.example.com', adminPassword: senha, mustChange: false, status: 'active' });
  assert.equal(rev.status, 201, JSON.stringify(rev.data));
  assert.equal(rev.data.tenant.tipo, 'revenda');

  const lista = (await P('GET', '/api/platform/tenants')).data;
  assert.equal(lista.find((x) => x.id === fin.data.tenant.id).tipo, 'final');
  assert.equal(lista.find((x) => x.id === rev.data.tenant.id).tipo, 'revenda');
  const ov = (await P('GET', '/api/platform/overview')).data;
  assert.equal(ov.finais, 1);
  assert.equal(ov.revendas, lista.filter((x) => x.tipo === 'revenda').length, 'o número de revendas não conta o usuário final');

  // o usuário final entra como cliente: sem as rotas da revenda
  const F = await entrar('joao@final.example.com');
  assert.equal((await F('GET', '/api/conta')).data.tipo, 'final');
  assert.equal((await F('GET', '/api/revenda/clientes')).status, 403);
  assert.equal((await F('POST', '/api/revenda/planos', { nome: 'X', telas: 1, modulos: { tvcorp: true } })).status, 403);

  // a revenda cria cliente; com cliente, não vira usuário final
  const R = await entrar('dono@rev.example.com');
  const pl = await R('POST', '/api/revenda/planos', { nome: 'Plano A', telas: 2, modulos: { tvcorp: true } });
  assert.equal(pl.status, 201, JSON.stringify(pl.data));
  assert.equal((await R('POST', '/api/revenda/clientes', { name: 'Loja Filha', contactEmail: 'loja@filha.example.com', pessoa: 'pj', planoId: pl.data.id })).status, 201);
  assert.equal((await P('PATCH', `/api/platform/tenants/${rev.data.tenant.id}`, { tipo: 'final' })).status, 409);

  // o usuário final vira revenda (e volta, sem clientes)
  const vira = await P('PATCH', `/api/platform/tenants/${fin.data.tenant.id}`, { tipo: 'revenda', document: '11.444.777/0001-61' });
  assert.equal(vira.status, 200, JSON.stringify(vira.data));
  assert.equal(vira.data.tipo, 'revenda');
  assert.equal((await F('GET', '/api/revenda/clientes')).status, 200);
  assert.equal((await P('PATCH', `/api/platform/tenants/${fin.data.tenant.id}`, { tipo: 'final' })).data.tipo, 'final');
});

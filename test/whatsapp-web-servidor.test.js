// WhatsApp pelo WhatsApp Web: o cartão em Integrações (superadmin) é "ativa · sem chave" (sai do "a contratar"), e as
// rotas da revenda mandam o telefone de cada aviso: o do cliente nas cobranças; o do responsável da unidade (ou o do
// cliente) em cada tela, para o "Avisar no WhatsApp" de tela fora do ar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-whatsapp-web');

async function entrarCliente(base, slug, acesso) {
  const anon = api(base);
  const l = await anon('POST', '/api/admin/login', { tenant: slug, username: acesso.login, password: acesso.senha });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const nova = 'senha-nova-da-conta-2026';
  assert.equal((await api(base, l.data.token)('POST', '/api/me/password', { current: acesso.senha, next: nova })).status, 200);
  const l2 = await anon('POST', '/api/admin/login', { tenant: slug, username: acesso.login, password: nova });
  return api(base, l2.data.token);
}

test('WhatsApp Web: o cartão da integração e o telefone dos avisos da revenda', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));

  // o cartão: entre as ativas sem chave, com a explicação do WhatsApp Web e a linha da API oficial
  const ig = await P('GET', '/api/platform/integracoes');
  assert.equal(ig.status, 200, JSON.stringify(ig.data));
  const wa = ig.data.fixas.find((f) => f.id === 'whatsapp');
  assert.ok(wa, 'o WhatsApp entre as integrações ativas');
  assert.equal(wa.chave, false);
  assert.equal(wa.testavel, false, 'não há o que testar: é só um link');
  assert.match(wa.fonte, /WhatsApp Web/);
  assert.match(wa.usa, /tela fora do ar/);
  assert.match(wa.nota, /abre a conversa/);
  assert.match(wa.nota, /Sem robô e sem contrato/);
  assert.match(wa.obs, /API oficial.*volume grande/);
  assert.ok(!ig.data.pendentes.some((p) => p.id === 'whatsapp'), 'saiu do "a contratar"');
  assert.deepEqual(ig.data.pendentes.map((p) => p.id), [], 'o boleto e o Pix agora são do Asaas; o e-mail é o SMTP');

  // a revenda, um cliente com WhatsApp e outro sem telefone
  assert.equal((await P('POST', '/api/platform/plans', { code: 'rev-wa', name: 'Revenda WA', priceCents: 0, features: { tvcorp: true } })).status, 201);
  const R = await newTenant(P, s.base, { slug: 'prov-wa', planCode: 'rev-wa', status: 'active' });
  const plano = await R.api('POST', '/api/revenda/planos', { nome: 'Três telas', telas: 3, modulos: { tvcorp: true } });
  assert.equal(plano.status, 201, JSON.stringify(plano.data));
  const com = await R.api('POST', '/api/revenda/clientes', { name: 'Lanchonete Teste', contactName: 'Ana Souza', contactEmail: 'ana@lanche.example.com', whatsapp: '(21) 99908-9151', pessoa: 'pj', planoId: plano.data.id });
  assert.equal(com.status, 201, JSON.stringify(com.data));
  const sem = await R.api('POST', '/api/revenda/clientes', { name: 'Padaria Sem Fone', contactEmail: 'dono@padaria.example.com', pessoa: 'pj', planoId: plano.data.id });
  assert.equal(sem.status, 201, JSON.stringify(sem.data));
  const idCom = com.data.cliente.id; const idSem = sem.data.cliente.id;

  // as cobranças: o contato do cliente em cada fatura (o número já no formato do link)
  for (const clienteId of [idCom, idSem]) {
    assert.equal((await R.api('POST', '/api/revenda/faturas', { clienteId, descricao: 'Instalação', valorCents: 9990, vencimento: '2026-11-05' })).status, 201);
  }
  const fat = await R.api('GET', '/api/revenda/faturas');
  assert.equal(fat.status, 200, JSON.stringify(fat.data));
  const fCom = fat.data.faturas.find((f) => f.clienteId === idCom); const fSem = fat.data.faturas.find((f) => f.clienteId === idSem);
  assert.deepEqual(fCom.contato, { nome: 'Ana Souza', numero: '5521999089151' });
  assert.equal(fSem.contato.numero, null, 'sem telefone: o botão fica desabilitado');
  assert.equal(fCom.link, null, 'sem empresa de cobrança: sem link de pagamento');
  assert.equal(fCom.vencida, true);

  // as telas: o responsável da unidade, quando o contato dele é telefone; senão, o do cliente
  const C = await entrarCliente(s.base, com.data.cliente.slug, com.data.acesso);
  const o1 = await C('POST', '/api/tvcorp/rede/offices', { name: 'Loja Centro', type: 'outro', respName: 'Carlos Lima', respContact: '(11) 98888-7777' });
  assert.equal(o1.status, 201, JSON.stringify(o1.data));
  const o2 = await C('POST', '/api/tvcorp/rede/offices', { name: 'Depósito', type: 'outro', respName: 'Bia', respContact: 'bia@lanche.example.com' });
  assert.equal(o2.status, 201, JSON.stringify(o2.data));
  for (const [office, name] of [[o1.data.id, 'Balcão'], [o2.data.id, 'Estoque']]) {
    const k = await R.api('POST', `/api/revenda/clientes/${idCom}/telas/chave`, { officeId: office, name });
    assert.equal(k.status, 201, JSON.stringify(k.data));
    assert.equal((await api(s.base)('POST', '/api/telas/activate', { key: k.data.key, device: { model: 'TV de teste' } })).status, 200);
  }
  const esperado = { Balcão: { nome: 'Carlos Lima', numero: '5511988887777', origem: 'unidade' }, Estoque: { nome: 'Ana Souza', numero: '5521999089151', origem: 'cliente' } };
  const d = await R.api('GET', `/api/revenda/clientes/${idCom}/telas`);
  assert.equal(d.status, 200, JSON.stringify(d.data));
  for (const x of d.data.telas) assert.deepEqual(x.contato, esperado[x.name], x.name);
  const todas = await R.api('GET', '/api/revenda/telas');
  assert.equal(todas.status, 200, JSON.stringify(todas.data));
  for (const x of todas.data.telas) assert.deepEqual(x.contato, esperado[x.name], x.name);
  assert.ok(!JSON.stringify(todas.data.unidades).includes('resp'), 'a lista de unidades segue sem o contato do responsável');
});

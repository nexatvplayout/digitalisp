// Asaas (server/asaas.js) com o Asaas SIMULADO: nenhum pedido sai para a internet (o fetch de verdade é trocado por um que
// falha). Cobre a configuração cifrada (a chave nunca volta), o cliente criado ou achado pelo CPF/CNPJ, a cobrança com
// boleto, Pix copia-e-cola e QR Code nas faturas da plataforma (avulsa e mensalidade), o cancelamento e o pagamento por fora
// avisados ao Asaas, e o webhook com token: paga, vencida, cancelada, restaurada e estornada, cada evento uma vez só.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { tmpDir } from './helpers/tmp.js';

process.env.DATA_DIR = tmpDir('nexa-asaas');
process.env.SESSION_SECRET = 'segredo-do-teste-asaas-com-mais-de-32-letras';
delete process.env.DATABASE_URL;
delete process.env.PLATFORM_PUBLIC_URL;

const { db } = await import('../server/db.js');
const ASAAS = await import('../server/asaas.js');
const { mountRevendas, primeiraCobranca, primeiroVencimento } = await import('../server/revendas.js');
const access = await import('../server/auth.js');
const LIB = await import('../server/liberacao.js'); // a conta nova "pelo sistema" aguarda a 1ª mensalidade

// nada de rede: o fetch global falha alto se alguém tentar
const fetchDeVerdade = globalThis.fetch;
globalThis.fetch = async (url) => { throw new Error(`rede proibida no teste: ${url}`); };

/* ------------------------------------------------------------------ o Asaas simulado */
const CHAVE = '$aact_hmlg_000MzkwODA2MWY2OGM3MWRlMDU2NWM3MzJlNzZmNGZhZGY6OmNoYXZlLWRlLXRlc3Rl';
const fake = { calls: [], customers: new Map(), payments: new Map(), n: 0, semPix: false };
ASAAS._trocarFetch(async (url, opts = {}) => {
  const u = new URL(url);
  const method = opts.method || 'GET';
  const body = opts.body ? JSON.parse(opts.body) : null;
  fake.calls.push({ method, base: u.origin, path: u.pathname.replace(/^\/v3/, ''), query: u.search, body, token: opts.headers?.access_token });
  const json = (status, j) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
  if (opts.headers?.access_token !== CHAVE) return json(401, { errors: [{ code: 'invalid_access_token', description: 'A chave de API fornecida é inválida' }] });
  if (u.origin !== 'https://api-sandbox.asaas.com') return json(404, { errors: [{ description: 'ambiente errado' }] });
  const p = u.pathname.replace(/^\/v3/, '');
  let m;
  if (p === '/finance/balance') return json(200, { balance: 1234.5 });
  if (p === '/customers' && method === 'GET') return json(200, { data: [...fake.customers.values()].filter((c) => c.cpfCnpj === u.searchParams.get('cpfCnpj')) });
  if (p === '/customers' && method === 'POST') {
    if (!body.cpfCnpj) return json(400, { errors: [{ description: 'O CPF/CNPJ é obrigatório' }] });
    const c = { id: `cus_${++fake.n}`, deleted: false, ...body }; fake.customers.set(c.id, c); return json(200, c);
  }
  if ((m = /^\/customers\/([^/]+)$/.exec(p)) && method === 'POST') { const c = fake.customers.get(m[1]); if (!c) return json(404, { errors: [{ description: 'não encontrado' }] }); Object.assign(c, body); return json(200, c); }
  if (p === '/payments' && method === 'POST') {
    const id = `pay_${++fake.n}`;
    const pay = { id, status: 'PENDING', ...body, invoiceUrl: `https://sandbox.asaas.com/i/${id}`, bankSlipUrl: `https://sandbox.asaas.com/b/pdf/${id}` };
    fake.payments.set(id, pay); return json(200, pay);
  }
  if ((m = /^\/payments\/([^/]+)\/identificationField$/.exec(p))) return json(200, { identificationField: '23793381286000000012345678901234567890000010000', barCode: '2379' });
  if ((m = /^\/payments\/([^/]+)\/pixQrCode$/.exec(p))) {
    if (fake.semPix) return json(400, { errors: [{ description: 'Não há chave Pix cadastrada.' }] });
    return json(200, { encodedImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==', payload: `00020101021226820014br.gov.bcb.pix2560${m[1]}5204000053039865802BR6304ABCD`, expirationDate: '2027-01-10 23:59:59' });
  }
  if ((m = /^\/payments\/([^/]+)$/.exec(p)) && method === 'DELETE') { if (!fake.payments.has(m[1])) return json(404, { errors: [{ description: 'não encontrada' }] }); fake.payments.get(m[1]).deleted = true; return json(200, { deleted: true, id: m[1] }); }
  if ((m = /^\/payments\/([^/]+)\/receiveInCash$/.exec(p)) && method === 'POST') { fake.payments.get(m[1]).status = 'RECEIVED_IN_CASH'; return json(200, fake.payments.get(m[1])); }
  return json(404, { errors: [{ description: `rota simulada inexistente: ${method} ${p}` }] });
});
const chamadas = (method, re) => fake.calls.filter((c) => c.method === method && re.test(c.path));

/* ------------------------------------------------------------------ o servidor (só as rotas da cobrança) */
const app = express();
app.use(express.json());
const needsPlatform = () => (req, _res, next) => { req.user = { id: 1, username: 'superadmin', platform: true }; next(); };
ASAAS.mountAsaas(app, { needsPlatform });
const r = express.Router();
LIB.mountLiberacao(r, { A: needsPlatform, ah: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next), aud: () => {} });
mountRevendas(r, { A: needsPlatform, ah: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next), aud: () => {} });
app.use('/api/platform', r);
app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
const server = http.createServer(app);
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); globalThis.fetch = fetchDeVerdade; });

const api = async (method, path, body, headers = {}) => {
  const resp = await fetchDeVerdade(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await resp.text();
  let data = null; try { data = JSON.parse(t); } catch { data = t; }
  return { status: resp.status, data };
};

/** Uma conta (revenda ou cliente direto) com a forma de cobrança. */
async function conta(slug, { doc = '11222333000181', modo = 'sistema', email = `${slug}@exemplo.com.br`, whatsapp = '5521999089151' } = {}) {
  const now = Date.now();
  const id = await db.insert('INSERT INTO tenants(slug, name, status, contact_name, contact_email, created_at, updated_at, document, document_type, phone) VALUES(?,?,?,?,?,?,?,?,?,?)',
    [slug, `Empresa ${slug}`, 'active', 'Ana Souza', email, now, now, doc, doc ? (doc.length === 11 ? 'cpf' : 'cnpj') : null, '2133334444']);
  await db.run('INSERT INTO isp_revenda(tenant_id, fantasia, whatsapp, cobranca_modo, dia_vencimento, valor_cents) VALUES(?,?,?,?,?,?)', [id, `Fantasia ${slug}`, whatsapp, modo, 10, 15000]);
  return id;
}

let tokenWebhook = '';
const webhook = (ev, token = tokenWebhook) => api('POST', '/api/asaas/webhook', ev, token ? { 'asaas-access-token': token } : {});

test('configuração: a chave fica cifrada, nunca volta, e o ambiente sai da própria chave', async () => {
  const antes = await api('GET', '/api/platform/asaas');
  assert.equal(antes.status, 200);
  assert.equal(antes.data.pronto, false);
  assert.equal(antes.data.chaveGuardada, false);
  assert.match(antes.data.webhookUrl, /\/api\/asaas\/webhook$/);

  // sem chave, gerar dá o recado de configurar (e não chama nada)
  assert.equal((await api('POST', '/api/platform/asaas/testar')).data.ok, false);

  assert.equal((await api('PUT', '/api/platform/asaas', { key: 'curta' })).status, 400);
  const put = await api('PUT', '/api/platform/asaas', { key: CHAVE });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  assert.equal(put.data.pronto, true);
  assert.equal(put.data.ambiente, 'sandbox', 'chave _hmlg_ = sandbox');
  assert.equal(put.data.chaveFim, CHAVE.slice(-4));
  assert.equal(put.data.webhookTokenGuardado, true);
  assert.ok(!JSON.stringify(put.data).includes(CHAVE), 'a chave não volta');
  const guardado = (await db.get("SELECT value FROM settings WHERE key = 'asaas.config'")).value;
  assert.ok(!guardado.includes(CHAVE) && !guardado.includes('aact'), 'a chave fica cifrada no banco');

  // produção com chave de sandbox: avisa
  const prod = await api('PUT', '/api/platform/asaas', { ambiente: 'producao' });
  assert.equal(prod.data.chaveDoOutroAmbiente, true);
  assert.equal((await api('PUT', '/api/platform/asaas', { ambiente: 'nuvem' })).status, 400);
  assert.equal((await api('PUT', '/api/platform/asaas', { ambiente: 'sandbox' })).data.chaveDoOutroAmbiente, false);

  const tk = await api('GET', '/api/platform/asaas/webhook-token');
  assert.equal(tk.status, 200);
  assert.match(tk.data.token, /^[A-Za-z0-9]{48}$/);
  tokenWebhook = tk.data.token;
  assert.ok(!guardado.includes(tokenWebhook), 'o token também fica cifrado');

  const teste = await api('POST', '/api/platform/asaas/testar');
  assert.equal(teste.data.ok, true, teste.data.message);
  assert.match(teste.data.message, /sandbox.*R\$\s*1\.234,50/);
  assert.ok(fake.calls.every((c) => c.base === 'https://api-sandbox.asaas.com' && c.token === CHAVE));
});

test('cobrança avulsa "pelo sistema": cliente no Asaas, boleto, Pix copia-e-cola e QR Code', async () => {
  const tid = await conta('prov-um');
  const f = await api('POST', '/api/platform/faturas', { tenantId: tid, descricao: 'Instalação de 10 telas', valorCents: 49990, vencimento: '2099-01-15' });
  assert.equal(f.status, 201, JSON.stringify(f.data));
  assert.equal(f.data.asaasErro, undefined);
  assert.equal(f.data.modo, 'sistema');
  assert.ok(f.data.asaas?.paymentId?.startsWith('pay_'));
  assert.equal(f.data.link, f.data.asaas.invoiceUrl);
  assert.ok(f.data.asaas.pixCopiaECola && f.data.asaas.linhaDigitavel && f.data.asaas.temQrCode);
  assert.equal(f.data.asaas.pixQrCode, undefined, 'a lista não leva a imagem do QR Code');
  assert.equal(f.data.asaasEmail?.enviado, false, 'sem SMTP configurado o e-mail não sai, mas a cobrança fica');

  const cli = chamadas('POST', /^\/customers$/).at(-1).body;
  assert.equal(cli.cpfCnpj, '11222333000181');
  assert.equal(cli.name, 'Empresa prov-um');
  assert.equal(cli.email, 'prov-um@exemplo.com.br');
  assert.equal(cli.mobilePhone, '21999089151', 'o celular sem o 55');
  assert.equal(cli.notificationDisabled, true, 'avisos do Asaas desligados de fábrica');
  const pay = chamadas('POST', /^\/payments$/).at(-1).body;
  assert.equal(pay.value, 499.9);
  assert.equal(pay.dueDate, '2099-01-15');
  assert.equal(pay.billingType, 'UNDEFINED', 'o pagador escolhe boleto, Pix ou cartão');
  assert.equal(pay.externalReference, `digitalisp:fatura:${f.data.id}`);
  assert.equal(pay.customer, cli.id ?? [...fake.customers.keys()].at(-1));

  const det = await api('GET', `/api/platform/faturas/${f.data.id}/asaas`);
  assert.equal(det.status, 200);
  assert.match(det.data.pixQrCode, /^data:image\/png;base64,iVBOR/);
  assert.match(det.data.pixCopiaECola, /^000201/);
  assert.match(det.data.boletoUrl, /\/b\/pdf\//);

  // a mesma fatura não gera duas vezes
  assert.equal((await api('POST', `/api/platform/faturas/${f.data.id}/asaas`, {})).status, 409);

  // a conta "por fora" não vai ao Asaas, a menos que se peça
  const fora = await conta('prov-fora', { modo: 'fora', doc: '52998224725' });
  const ff = await api('POST', '/api/platform/faturas', { tenantId: fora, valorCents: 1000, vencimento: '2099-02-01' });
  assert.equal(ff.data.asaas, null);
  assert.equal(ff.data.modo, 'fora');
  const gerado = await api('POST', `/api/platform/faturas/${ff.data.id}/asaas`, {});
  assert.equal(gerado.status, 200, JSON.stringify(gerado.data));
  assert.equal(gerado.data.modo, 'sistema');
  assert.equal(chamadas('POST', /^\/customers$/).at(-1).body.cpfCnpj, '52998224725', 'pessoa física pelo CPF');
});

test('sem CPF/CNPJ: a fatura fica, sem boleto, e o motivo volta', async () => {
  const tid = await conta('prov-semdoc', { doc: null });
  const f = await api('POST', '/api/platform/faturas', { tenantId: tid, valorCents: 5000, vencimento: '2099-03-01' });
  assert.equal(f.status, 201);
  assert.match(f.data.asaasErro, /CPF ou o CNPJ/);
  assert.equal(f.data.modo, 'fora');
  assert.equal(f.data.asaas, null);
});

test('vencimento no passado vai ao Asaas como hoje; Pix ausente vira aviso; o cliente é achado pelo CPF/CNPJ', async () => {
  fake.semPix = true;
  const tid = await conta('prov-dois', { doc: '11444777000161' });
  fake.customers.set('cus_antigo', { id: 'cus_antigo', cpfCnpj: '11444777000161', deleted: false, name: 'Cadastro antigo' });
  const antes = chamadas('POST', /^\/customers$/).length;
  const f = await api('POST', '/api/platform/faturas', { tenantId: tid, valorCents: 2500, vencimento: '2020-01-10' });
  fake.semPix = false;
  assert.equal(f.status, 201, JSON.stringify(f.data));
  assert.equal(chamadas('POST', /^\/customers$/).length, antes, 'não cria outro cliente com o mesmo CPF/CNPJ');
  assert.equal(chamadas('POST', /^\/payments$/).at(-1).body.customer, 'cus_antigo');
  assert.equal(fake.customers.get('cus_antigo').name, 'Empresa prov-dois', 'e atualiza os dados dele');
  assert.notEqual(chamadas('POST', /^\/payments$/).at(-1).body.dueDate, '2020-01-10');
  assert.equal(f.data.asaas.pixCopiaECola, null);
  assert.match(f.data.asaas.aviso, /chave Pix/);
  assert.equal(f.data.vencida, true);
  // buscar de novo traz o Pix
  const n = await api('GET', `/api/platform/faturas/${f.data.id}/asaas?atualizar=1`);
  assert.match(n.data.pixCopiaECola, /^000201/);
  assert.equal(n.data.aviso, null);
});

test('mensalidades do mês: as contas "pelo sistema" ganham a cobrança; o cliente do Asaas é reaproveitado', async () => {
  await db.run("UPDATE isp_revenda SET cobranca_modo = 'fora'"); // só as duas abaixo
  await db.run("UPDATE tenants SET status = 'canceled'");
  const a = await conta('mes-a', { doc: '45723174000110' });
  const b = await conta('mes-b', { doc: '27865757000102' });
  await conta('mes-fora', { modo: 'fora', doc: '04252011000110' });
  const g = await api('POST', '/api/platform/faturas/gerar-mes', { referencia: '2099-05' });
  assert.equal(g.status, 200, JSON.stringify(g.data));
  assert.equal(g.data.criadas.length, 3);
  assert.equal(g.data.asaas.geradas, 2);
  assert.deepEqual(g.data.asaas.erros, []);
  const lista = (await api('GET', '/api/platform/faturas')).data.faturas.filter((f) => f.referencia === '2099-05');
  assert.equal(lista.filter((f) => f.asaas).length, 2);
  assert.equal(chamadas('POST', /^\/payments$/).at(-1).body.dueDate, '2099-05-10');
  // uma avulsa para a mesma conta: o cliente já existe (nem busca nem cria de novo)
  const nCli = chamadas('POST', /^\/customers/).length + chamadas('GET', /^\/customers/).length;
  await api('POST', '/api/platform/faturas', { tenantId: a, valorCents: 700, vencimento: '2099-06-01' });
  assert.equal(chamadas('POST', /^\/customers/).length + chamadas('GET', /^\/customers/).length, nCli);
  // mudou o e-mail: atualiza no Asaas
  await db.run('UPDATE tenants SET contact_email = ? WHERE id = ?', ['novo@mes-b.com.br', b]);
  await api('POST', '/api/platform/faturas', { tenantId: b, valorCents: 700, vencimento: '2099-06-01' });
  const upd = chamadas('POST', /^\/customers\/cus_/).at(-1);
  assert.equal(upd.body.email, 'novo@mes-b.com.br');
});

test('cancelar e registrar o pagamento por fora avisam o Asaas', async () => {
  const tid = await conta('prov-tres', { doc: '19131243000197' });
  const f1 = (await api('POST', '/api/platform/faturas', { tenantId: tid, valorCents: 3000, vencimento: '2099-07-01' })).data;
  const c = await api('POST', `/api/platform/faturas/${f1.id}/cancelar`, {});
  assert.equal(c.status, 200);
  assert.equal(c.data.status, 'cancelada');
  assert.ok(chamadas('DELETE', new RegExp(`^/payments/${f1.asaas.paymentId}$`)).length === 1);
  assert.equal(c.data.asaas.status, 'DELETED');

  const f2 = (await api('POST', '/api/platform/faturas', { tenantId: tid, valorCents: 3000, vencimento: '2099-08-01' })).data;
  const p = await api('POST', `/api/platform/faturas/${f2.id}/pagar`, { forma: 'Transferência' });
  assert.equal(p.status, 200);
  assert.equal(p.data.status, 'paga');
  assert.equal(p.data.asaasErro, undefined);
  const rc = chamadas('POST', new RegExp(`^/payments/${f2.asaas.paymentId}/receiveInCash$`));
  assert.equal(rc.length, 1);
  assert.equal(rc[0].body.value, 30);
  assert.equal(rc[0].body.notifyCustomer, false);
});

test('webhook: token obrigatório; paga, vencida, cancelada, restaurada e estornada; cada evento uma vez', async () => {
  const tid = await conta('prov-hook', { doc: '60701190000104' });
  const mk = async (venc = '2099-09-10') => (await api('POST', '/api/platform/faturas', { tenantId: tid, valorCents: 15000, vencimento: venc })).data;
  const f = await mk();
  const pay = (over = {}) => ({ object: 'payment', id: f.asaas.paymentId, value: 150, billingType: 'PIX', status: 'RECEIVED', externalReference: `fatura:${f.id}`, paymentDate: '2099-09-08', clientPaymentDate: '2099-09-08', ...over });

  assert.equal((await webhook({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: pay() }, '')).status, 401);
  assert.equal((await webhook({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: pay() }, 'token-errado')).status, 401);
  assert.equal((await db.get('SELECT status FROM isp_faturas WHERE id = ?', [f.id])).status, 'aberta');

  const ok = await webhook({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: pay() });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.resultado, 'paga');
  const paga = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [f.id]);
  assert.equal(paga.status, 'paga');
  assert.equal(Number(paga.pago_valor_cents), 15000);
  assert.equal(paga.pago_forma, 'Asaas · Pix');
  assert.equal(new Date(Number(paga.pago_em)).toISOString().slice(0, 10), '2099-09-08');
  assert.equal((await webhook({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: pay() })).data.resultado, 'repetido');
  assert.equal((await webhook({ id: 'evt_1b', event: 'PAYMENT_CONFIRMED', payment: pay({ status: 'CONFIRMED' }) })).data.resultado, 'já paga');

  // estorno da paga
  const est = await webhook({ id: 'evt_2', event: 'PAYMENT_REFUNDED', payment: pay({ status: 'REFUNDED' }) });
  assert.equal(est.data.resultado, 'estornada');
  assert.equal((await db.get('SELECT status FROM isp_faturas WHERE id = ?', [f.id])).status, 'estornada');
  const est2 = (await api('GET', '/api/platform/faturas?status=estornada')).data.faturas;
  assert.ok(est2.some((x) => x.id === f.id));

  // vencida: o Asaas avisa e a lista mostra vencida (mesmo com o vencimento no futuro aqui)
  const g = await mk('2099-10-10');
  const pg = { id: g.asaas.paymentId, value: 150, billingType: 'BOLETO', externalReference: `fatura:${g.id}` };
  assert.equal((await webhook({ id: 'evt_3', event: 'PAYMENT_OVERDUE', payment: { ...pg, status: 'OVERDUE' } })).data.resultado, 'vencida');
  const naLista = (await api('GET', '/api/platform/faturas')).data.faturas.find((x) => x.id === g.id);
  assert.equal(naLista.status, 'aberta');
  assert.equal(naLista.vencida, true);
  assert.equal(naLista.asaas.status, 'OVERDUE');

  // apagada no Asaas: cancelada; restaurada: aberta de novo; confirmada por cartão: paga
  assert.equal((await webhook({ id: 'evt_4', event: 'PAYMENT_DELETED', payment: { ...pg, status: 'OVERDUE', deleted: true } })).data.resultado, 'cancelada');
  assert.equal((await db.get('SELECT status FROM isp_faturas WHERE id = ?', [g.id])).status, 'cancelada');
  assert.equal((await webhook({ id: 'evt_5', event: 'PAYMENT_RESTORED', payment: { ...pg, status: 'OVERDUE' } })).data.resultado, 'aberta');
  assert.equal((await webhook({ id: 'evt_6', event: 'PAYMENT_CONFIRMED', payment: { ...pg, billingType: 'CREDIT_CARD', status: 'CONFIRMED', confirmedDate: '2099-10-12' } })).data.resultado, 'paga');
  const g2 = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [g.id]);
  assert.equal(g2.pago_forma, 'Asaas · Cartão de crédito');
  assert.match(g2.obs, /baixa automática pelo Asaas/);
  // chargeback no cartão: estornada
  assert.equal((await webhook({ id: 'evt_7', event: 'PAYMENT_CHARGEBACK_REQUESTED', payment: { ...pg, status: 'CHARGEBACK_REQUESTED' } })).data.resultado, 'estornada');

  // cobrança que não é nossa: 200 (o Asaas não pausa a fila) e nada muda
  const alheia = await webhook({ id: 'evt_8', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_de_outro_sistema', value: 10, externalReference: 'pedido-123' } });
  assert.equal(alheia.status, 200);
  assert.equal(alheia.data.resultado, 'cobrança desconhecida');
  // pela referência quando o id ainda não foi gravado (externalReference fatura:N sem gateway)
  const h = await mk('2099-11-10');
  await db.run('DELETE FROM isp_asaas_cobranca WHERE fatura_id = ?', [h.id]);
  await db.run('UPDATE isp_faturas SET gateway_id = NULL WHERE id = ?', [h.id]);
  // a conta do Asaas é dividida com outros sistemas: o mesmo "fatura:N" vindo de um cliente que não é o desta conta não dá baixa
  assert.equal((await webhook({ id: 'evt_9a', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_outro', value: 150, billingType: 'PIX', customer: 'cus_de_outro_sistema', externalReference: `fatura:${h.id}` } })).data.resultado, 'cobrança desconhecida');
  assert.equal((await webhook({ id: 'evt_9b', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_sem_cliente', value: 150, billingType: 'PIX', externalReference: `fatura:${h.id}` } })).data.resultado, 'cobrança desconhecida');
  const hf = await db.get('SELECT tenant_id FROM isp_faturas WHERE id = ?', [h.id]);
  const hc = await db.get('SELECT customer_id FROM isp_asaas_cliente WHERE tenant_id = ?', [hf.tenant_id]);
  assert.equal((await webhook({ id: 'evt_9', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_x', value: 150, billingType: 'BOLETO', customer: hc.customer_id, externalReference: `fatura:${h.id}` } })).data.resultado, 'paga');

  const evs = await db.all('SELECT evento_id FROM isp_asaas_evento');
  assert.equal(evs.length, new Set(evs.map((e) => e.evento_id)).size);

  // token novo: o antigo para de valer
  await api('PUT', '/api/platform/asaas', { novoToken: true });
  assert.equal((await webhook({ id: 'evt_10', event: 'PAYMENT_OVERDUE', payment: pg })).status, 401);
  tokenWebhook = (await api('GET', '/api/platform/asaas/webhook-token')).data.token;
  assert.equal((await webhook({ id: 'evt_10', event: 'PAYMENT_OVERDUE', payment: pg })).status, 200);
});

test('primeira cobrança no cadastro: o vencimento pelo dia do cadastro', () => {
  const em = (iso) => Date.parse(`${iso}T15:00:00Z`); // meio-dia em Brasília
  assert.deepEqual(primeiroVencimento(10, em('2026-12-05')), { referencia: '2026-12', vencimento: '2026-12-10' });
  assert.deepEqual(primeiroVencimento(10, em('2026-12-10')), { referencia: '2027-01', vencimento: '2027-01-10' }, 'o dia de hoje já vai para o mês seguinte');
  assert.deepEqual(primeiroVencimento(5, em('2026-12-20')), { referencia: '2027-01', vencimento: '2027-01-05' });
  assert.deepEqual(primeiroVencimento(28, em('2026-02-03')), { referencia: '2026-02', vencimento: '2026-02-28' });
});

test('primeira cobrança no cadastro: boleto e Pix no Asaas na hora; sem CPF/CNPJ ou e-mail avisa; o mês não duplica', async () => {
  // a conta "por fora": nada
  assert.equal(await primeiraCobranca(await conta('cad-fora', { modo: 'fora', doc: '07526557000100' }), 'superadmin'), null);
  // falta CPF/CNPJ e e-mail: o motivo, sem fatura
  const semNada = await conta('cad-semnada', { doc: null, email: '' });
  const r0 = await primeiraCobranca(semNada, 'superadmin');
  assert.equal(r0.enviada, false);
  assert.match(r0.motivo, /CPF\/CNPJ e o e-mail/);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM isp_faturas WHERE tenant_id = ?', [semNada])).n, 0);

  // completa: a mensalidade do valor combinado (R$ 150) no dia 10, com a cobrança no Asaas e o e-mail tentado
  const tid = await conta('cad-ok', { doc: '42274696000118' });
  const antes = chamadas('POST', /^\/payments$/).length;
  const r = await primeiraCobranca(tid, 'superadmin');
  assert.equal(chamadas('POST', /^\/payments$/).length, antes + 1);
  const { referencia, vencimento } = primeiroVencimento(10);
  assert.equal(r.referencia, referencia);
  assert.equal(r.vencimento, vencimento);
  assert.equal(r.valorCents, 15000);
  assert.equal(chamadas('POST', /^\/payments$/).at(-1).body.value, 150);
  const f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [r.faturaId]);
  assert.equal(f.modo, 'sistema');
  // o mês por extenso (dez/2026), na fatura e na descrição que vai ao Asaas (e no e-mail que o Asaas manda)
  const [ano, mes] = referencia.split('-');
  const ext = `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(mes) - 1]}/${ano}`;
  assert.equal(f.descricao, `Mensalidade ${ext}`);
  assert.equal(chamadas('POST', /^\/payments$/).at(-1).body.description, `Mensalidade ${ext} · DIGITAL ISP`);
  assert.equal(ASAAS.comMesAno('Mensalidade 2026-12'), 'Mensalidade dez/2026', 'as descrições antigas também');
  assert.ok(f.gateway_id);
  // sem SMTP no teste o e-mail não sai: a tela recebe o porquê (a cobrança ficou no Asaas)
  assert.equal(r.enviada, false);
  assert.match(r.motivo, /e-mail não saiu/);

  // de novo (ou o "Gerar mensalidades do mês" depois): não cria outra para o mesmo mês
  const r2 = await primeiraCobranca(tid, 'superadmin');
  assert.match(r2.motivo, /já existe/);
  assert.equal(chamadas('POST', /^\/payments$/).length, antes + 1);
  const g = await api('POST', '/api/platform/faturas/gerar-mes', { referencia });
  assert.ok(g.data.puladas.some((x) => x.id === tid && x.motivo === 'já tem'));
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM isp_faturas WHERE tenant_id = ? AND referencia = ?', [tid, referencia])).n, 1);
});

/** Cadastro como o do superadmin: a conta, o administrador, a 1ª mensalidade e, com ela no Asaas, o bloqueio. */
async function cadastrar(slug, opts = {}) {
  const tid = await conta(slug, opts);
  const g = await access.createTenantGroups(tid);
  await access.createUser({ username: `${slug}@exemplo.com.br`, name: 'Ana', password: 'senha-inicial-bem-longa-123', mustChange: true, groupIds: [g] }, tid);
  const c = await primeiraCobranca(tid, 'superadmin');
  if (c?.gerada) await LIB.bloquearAtePagar(tid, c.faturaId);
  return { tid, c };
}
const statusDe = async (tid) => (await db.get('SELECT status FROM tenants WHERE id = ?', [tid])).status;
const senhaDe = async (tid) => (await db.get('SELECT password_hash AS h, must_change AS m FROM users WHERE tenant_id = ?', [tid]));

test('conta nova "pelo sistema": aguarda o pagamento e o webhook do Asaas libera sozinho', async () => {
  const { tid, c } = await cadastrar('lib-pix', { doc: '03778130000148' });
  assert.equal(c.gerada, true);
  assert.equal(await statusDe(tid), 'suspended', 'painel e telas bloqueados até pagar');
  assert.ok((await LIB.aguardandoPagamento()).has(tid));
  assert.equal((await LIB.liberacaoDe(tid)).aguardando, true);
  const antes = await senhaDe(tid);

  // outra fatura da conta paga não libera; só a da 1ª mensalidade
  const pay = (await db.get('SELECT payment_id FROM isp_asaas_cobranca WHERE fatura_id = ?', [c.faturaId])).payment_id;
  const ok = await webhook({ id: 'evt_lib_1', event: 'PAYMENT_RECEIVED', payment: { id: pay, value: 150, billingType: 'PIX', status: 'RECEIVED', externalReference: `fatura:${c.faturaId}`, paymentDate: '2026-12-06' } });
  assert.equal(ok.data.resultado, 'paga');
  assert.equal(await statusDe(tid), 'active', 'liberada');
  assert.ok(!(await LIB.aguardandoPagamento()).has(tid));
  const lib = await LIB.liberacaoDe(tid);
  assert.equal(lib.aguardando, false);
  assert.match(lib.liberadoPor, /Asaas/);
  const depois = await senhaDe(tid);
  assert.notEqual(depois.h, antes.h, 'senha provisória nova (vai no e-mail do acesso)');
  assert.equal(Number(depois.m), 1, 'troca no primeiro acesso');
  // o webhook repetido não troca a senha de novo
  await webhook({ id: 'evt_lib_1b', event: 'PAYMENT_CONFIRMED', payment: { id: pay, value: 150, billingType: 'PIX', status: 'CONFIRMED', externalReference: `fatura:${c.faturaId}` } });
  assert.equal((await senhaDe(tid)).h, depois.h);
});

test('liberação à mão ("Liberar agora") e pelo pagamento registrado em Cobranças; contas antigas e sem cobrança não são bloqueadas', async () => {
  const { tid } = await cadastrar('lib-mao', { doc: '61695227000193' });
  assert.equal(await statusDe(tid), 'suspended');
  const r1 = await api('POST', `/api/platform/tenants/${tid}/liberar`, {});
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.equal(r1.data.liberada, true);
  assert.equal(r1.data.login, 'lib-mao@exemplo.com.br');
  assert.match(r1.data.senha, /^[A-Za-z0-9]{16}$/);
  assert.equal(r1.data.email.enviado, false, 'sem SMTP no teste');
  assert.equal(await statusDe(tid), 'active');
  assert.equal((await api('POST', `/api/platform/tenants/${tid}/liberar`, {})).status, 409, 'já liberada');

  const { tid: t2, c: c2 } = await cadastrar('lib-fora', { doc: '33592510000154' });
  const pg = await api('POST', `/api/platform/faturas/${c2.faturaId}/pagar`, { forma: 'Dinheiro' });
  assert.equal(pg.status, 200);
  assert.equal(await statusDe(t2), 'active', 'o pagamento registrado à mão também libera');

  // sem CPF/CNPJ (cobrança não sai): o cadastro segue normal, sem bloqueio
  const { tid: t3, c: c3 } = await cadastrar('lib-semdoc', { doc: null });
  assert.equal(c3.gerada, undefined);
  assert.equal(await statusDe(t3), 'active');
  // conta antiga, por fora: nunca entra na fila
  const antiga = await conta('lib-antiga', { modo: 'fora', doc: '00000000000191' });
  assert.equal(await statusDe(antiga), 'active');
  assert.ok(!(await LIB.aguardandoPagamento()).has(antiga));
  assert.equal((await api('POST', `/api/platform/tenants/${antiga}/liberar`, {})).status, 409);
});

test('assinatura pelo site: a conta nasce aguardando, o visitante vai para a fatura do Asaas e o pagamento libera', async () => {
  const { mountAssinatura } = await import('../server/assinatura.js');
  await db.run("INSERT INTO plans(code,name,description,price_cents,currency,interval,trial_days,limits,features,active,public,sort,gateway_refs,created_at) VALUES('tela-site','Plano 1 tela','',10000,'brl','month',0,?,?,1,1,0,'{}',?)",
    [JSON.stringify({ telas: 1, clientes: 1, users: 3 }), JSON.stringify({ tvcorp: true }), Date.now()]);
  const app2 = express(); app2.use(express.json());
  mountAssinatura(app2, { ah: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next) });
  app2.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
  const srv2 = http.createServer(app2); await new Promise((ok) => srv2.listen(0, '127.0.0.1', ok));
  try {
    const resp = await fetchDeVerdade(`http://127.0.0.1:${srv2.address().port}/api/site/assinar`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plano: 'tela-site', telas: 3, empresa: 'Ótica Site', responsavel: 'Bia Site', documento: '529.982.247-25', email: 'bia@oticasite.example.com', whatsapp: '(21) 99908-9151' }) });
    const j = await resp.json();
    assert.equal(resp.status, 201, JSON.stringify(j));
    assert.match(j.pagarEm, /^https:\/\/sandbox\.asaas\.com\/i\/pay_/, 'o link da fatura do Asaas');
    assert.equal(j.valorCents, 30000, '3 telas × R$ 100'); assert.equal(j.telas, 3);
    // o acompanhar da página: só diz se foi paga; o código adulterado não vale
    const { faturaDoCodigo } = await import('../server/assinatura.js');
    assert.ok(faturaDoCodigo(j.acompanhar) > 0);
    assert.equal(faturaDoCodigo(j.acompanhar.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
    assert.equal(faturaDoCodigo(`${faturaDoCodigo(j.acompanhar) + 1}.${j.acompanhar.split('.')[1]}`), null, 'o código de uma fatura não abre outra');
    const consulta = async () => (await fetchDeVerdade(`http://127.0.0.1:${srv2.address().port}/api/site/pagamento/${j.acompanhar}`)).json();
    assert.deepEqual(await consulta(), { pago: false });
    const t = await db.get("SELECT * FROM tenants WHERE contact_email = 'bia@oticasite.example.com'");
    assert.equal(t.status, 'suspended', 'aguardando o pagamento');
    assert.equal((await db.get('SELECT tipo FROM isp_conta WHERE tenant_id = ?', [t.id]))?.tipo, 'final', 'o plano de 1 tela é usuário final');
    const T = await import('../server/tenancy.js');
    assert.equal((await T.effectivePlan(t)).limits.telas, 3, 'as telas contratadas valem no lugar do limite do plano');
    const f = await db.get('SELECT * FROM isp_faturas WHERE tenant_id = ?', [t.id]);
    const pay = (await db.get('SELECT payment_id FROM isp_asaas_cobranca WHERE fatura_id = ?', [f.id])).payment_id;
    const ok = await webhook({ id: 'evt_site_1', event: 'PAYMENT_RECEIVED', payment: { id: pay, value: 300, billingType: 'PIX', status: 'RECEIVED', externalReference: `digitalisp:fatura:${f.id}`, paymentDate: '2026-12-07' } });
    assert.equal(ok.data.resultado, 'paga');
    assert.equal(await statusDe(t.id), 'active', 'o pagamento libera a conta (e o acesso vai por e-mail)');
    assert.deepEqual(await consulta(), { pago: true }, 'a página fica sabendo');

    // MINHA CONTA → SUAS TELAS: o administrador compra mais 2 telas; o pagamento sobe as telas e a mensalidade
    const { mountCompraTelas } = await import('../server/compra-telas.js');
    const adm = (await access.tenantAdmins(t.id))[0];
    const app3 = express(); app3.use(express.json());
    const logado = (req, _res, next) => { req.user = { id: adm.id, username: adm.username, tenantId: t.id }; next(); };
    mountCompraTelas(app3, { signedIn: logado, ah: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next) });
    app3.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
    const srv3 = http.createServer(app3); await new Promise((ok) => srv3.listen(0, '127.0.0.1', ok));
    const b3 = `http://127.0.0.1:${srv3.address().port}`;
    const j3 = async (method, path, body) => { const r = await fetchDeVerdade(b3 + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json() }; };
    try {
      const s1 = (await j3('GET', '/api/minhas-telas')).data;
      assert.equal(s1.pode, true); assert.equal(s1.telas, 3); assert.equal(s1.mensalCents, 30000); assert.equal(s1.podeComprar, true);
      assert.equal((await j3('POST', '/api/minhas-telas/comprar', { telas: 0 })).status, 400);
      const c = await j3('POST', '/api/minhas-telas/comprar', { telas: 2 });
      assert.equal(c.status, 201, JSON.stringify(c.data)); assert.equal(c.data.valorCents, 20000);
      assert.ok(c.data.pix?.copiaECola, 'o Pix primeiro'); assert.match(c.data.pagarEm, /^https:\/\/sandbox\.asaas\.com\/i\//);
      assert.equal((await j3('POST', '/api/minhas-telas/comprar', { telas: 1 })).status, 409, 'uma compra por vez');
      assert.equal((await j3('GET', '/api/minhas-telas')).data.pendente.telas, 2);
      const f2 = await db.get("SELECT * FROM isp_faturas WHERE tenant_id = ? AND referencia LIKE '%-telas-%'", [t.id]);
      const pay2 = (await db.get('SELECT payment_id FROM isp_asaas_cobranca WHERE fatura_id = ?', [f2.id])).payment_id;
      assert.equal((await webhook({ id: 'evt_telas_1', event: 'PAYMENT_RECEIVED', payment: { id: pay2, value: 200, billingType: 'PIX', status: 'RECEIVED', externalReference: `digitalisp:fatura:${f2.id}`, paymentDate: '2026-12-07' } })).data.resultado, 'paga');
      const s2 = (await j3('GET', '/api/minhas-telas')).data;
      assert.equal(s2.telas, 5, '3 + 2 telas'); assert.equal(s2.mensalCents, 50000); assert.equal(s2.pendente, null);
      const T2 = await import('../server/tenancy.js');
      assert.equal((await T2.effectivePlan(await T2.getTenant(t.id))).limits.telas, 5);
      const { loadExtras } = await import('../server/revendas.js');
      assert.equal((await loadExtras(t.id)).cobranca.valorCents, 50000, 'a mensalidade dos próximos meses pelo total');
    } finally { srv3.close(); }
  } finally { srv2.close(); }
});

test('chave recusada pelo Asaas e chave apagada', async () => {
  await api('PUT', '/api/platform/asaas', { key: '$aact_hmlg_outra-chave-que-o-asaas-nao-conhece-000000' });
  const t = await api('POST', '/api/platform/asaas/testar');
  assert.equal(t.data.ok, false);
  assert.match(t.data.message, /recusou a chave/);
  const apagou = await api('PUT', '/api/platform/asaas', { key: null });
  assert.equal(apagou.data.pronto, false);
  assert.equal(apagou.data.chaveGuardada, false);
  const tid = await conta('prov-semchave', { doc: '33000167000101' });
  const f = await api('POST', '/api/platform/faturas', { tenantId: tid, valorCents: 100, vencimento: '2099-12-01', asaas: true });
  assert.equal(f.status, 201);
  assert.match(f.data.asaasErro, /ainda não foi configurado/);
});

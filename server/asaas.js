// DIGITAL ISP · Asaas (boleto, Pix e cartão) nas faturas da PLATAFORMA (isp_faturas: as revendas e os clientes diretos).
// O dono cola a chave da API em superadmin > Integrações > "Boleto e Pix (Asaas)" e escolhe sandbox ou produção; a chave e o
// token do webhook ficam cifrados no servidor (AES-256-GCM com a chave derivada do SESSION_SECRET), como a senha do SMTP, e
// nunca voltam à tela (o token do webhook só aparece quando o dono pede, para colar no painel do Asaas).
//
// Fluxo: a fatura "pelo sistema" ganha uma cobrança no Asaas (o cliente é criado ou atualizado pelo CPF/CNPJ; billingType
// UNDEFINED: o pagador escolhe boleto, Pix ou cartão na fatura do Asaas). Guardamos o link da fatura, o do boleto, a linha
// digitável, o Pix copia-e-cola e o QR Code (isp_asaas_cobranca). O webhook dá a baixa sozinho: pago (CONFIRMED/RECEIVED),
// vencido (OVERDUE), cancelado (DELETED), restaurado (RESTORED) e estornado (REFUNDED, CHARGEBACK).
//
// GET  /api/platform/asaas                 a configuração (sem a chave)
// PUT  /api/platform/asaas                 { ambiente?, key?, avisosAsaas?, novoToken? } (platform.settings; key null = apaga)
// POST /api/platform/asaas/testar          confere a chave (saldo da conta)
// GET  /api/platform/asaas/webhook-token   o token do webhook, para colar no Asaas (platform.settings)
// POST /api/asaas/webhook                  o webhook (cabeçalho asaas-access-token)
import express from 'express';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { db, getSetting, setSetting } from './db.js';
import { enviar } from './email.js';

const KEY = 'asaas.config';
export const AMBIENTES = { sandbox: 'https://api-sandbox.asaas.com/v3', producao: 'https://api.asaas.com/v3' };
const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // a data em Brasília
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------------ cofre (o mesmo jeito da senha do SMTP) */
const sealKey = () => (config.sessionSecret ? createHash('sha256').update(`digitalisp-asaas:${config.sessionSecret}`).digest() : null);
function seal(plain) {
  const k = sealKey();
  if (!k) throw fail(400, 'O servidor precisa de SESSION_SECRET para guardar a chave cifrada.');
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')}`;
}
function unseal(s) {
  const k = sealKey();
  if (!k || typeof s !== 'string' || !s.startsWith('v1:')) return null;
  try {
    const b = Buffer.from(s.slice(3), 'base64');
    const d = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

let memo = null;
async function ler() {
  if (memo) return memo;
  let v = {}; try { v = JSON.parse(await getSetting(KEY, '{}')) || {}; } catch { /* estragado */ }
  memo = v;
  return v;
}
async function gravar(v) { v.updatedAt = Date.now(); await setSetting(KEY, JSON.stringify(v)); memo = v; }

/** O ambiente que a chave diz ser ($aact_prod_… / $aact_hmlg_…), ou null quando não dá para saber. */
export const ambienteDaChave = (k) => (/_prod_/.test(k || '') ? 'producao' : /_hmlg_/.test(k || '') ? 'sandbox' : null);
/** Token do webhook: 48 letras e números (o Asaas pede de 32 a 255, sem espaços). */
const novoToken = () => { const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...randomBytes(48)].map((b) => abc[b % abc.length]).join(''); };

const publicBase = (req) => config.platform.publicUrl || (req ? `${req.protocol}://${req.get('host')}` : '');
export const WEBHOOK_PATH = '/api/asaas/webhook';

/** Para a tela: tudo menos a chave (só o fim dela) e o token. */
export async function asaasConfig(req = null) {
  const v = await ler();
  const key = v.key ? unseal(v.key) : null;
  const detectado = ambienteDaChave(key);
  const ambiente = v.ambiente === 'producao' ? 'producao' : 'sandbox';
  return {
    ambiente, ambientes: [{ id: 'sandbox', label: 'Sandbox (testes, dinheiro de mentira)' }, { id: 'producao', label: 'Produção (cobranças de verdade)' }],
    chaveGuardada: Boolean(v.key), chaveLegivel: key != null, chaveFim: key ? key.slice(-4) : null,
    chaveDoOutroAmbiente: Boolean(detectado && detectado !== ambiente),
    avisosAsaas: Boolean(v.avisosAsaas),
    webhookUrl: `${publicBase(req)}${WEBHOOK_PATH}`, webhookTokenGuardado: Boolean(v.webhookToken && unseal(v.webhookToken)),
    pronto: key != null, updatedAt: Number(v.updatedAt) || null,
  };
}

export async function setAsaasConfig(b = {}) {
  const v = { ...(await ler()) };
  if (b.ambiente !== undefined) { if (!AMBIENTES[b.ambiente]) throw fail(400, 'Ambiente: "sandbox" ou "producao".'); v.ambiente = b.ambiente; }
  if (b.key === null) delete v.key;
  else if (b.key !== undefined && String(b.key).trim() !== '') {
    const k = String(b.key).trim();
    if (k.length < 20 || k.length > 400 || /\s/.test(k)) throw fail(400, 'Chave da API inválida: copie a chave inteira do Asaas (começa com $aact_).');
    v.key = seal(k);
    const det = ambienteDaChave(k);
    if (det && b.ambiente === undefined) v.ambiente = det; // colou a chave sem escolher: vale o ambiente da própria chave
  }
  if (b.avisosAsaas !== undefined) v.avisosAsaas = Boolean(b.avisosAsaas);
  if (b.novoToken || !v.webhookToken || unseal(v.webhookToken) == null) v.webhookToken = seal(novoToken());
  await gravar(v);
  return asaasConfig();
}

export async function webhookToken() { const v = await ler(); return v.webhookToken ? unseal(v.webhookToken) : null; }
export const asaasPronto = async () => { const v = await ler(); return Boolean(v.key && unseal(v.key) != null); };

/* ------------------------------------------------------------------ cliente HTTP da API */
let fetcher = (...a) => fetch(...a);
/** Só para os testes: troca o fetch (o Asaas simulado). Nunca chamado pelo servidor. */
export function _trocarFetch(fn) { fetcher = fn || ((...a) => fetch(...a)); memo = null; }

async function chamar(method, path, body) {
  const v = await ler();
  const key = v.key ? unseal(v.key) : null;
  if (!key) throw fail(409, v.key ? 'A chave do Asaas guardada não pode ser lida: cole de novo em Integrações.' : 'O Asaas ainda não foi configurado (superadmin > Integrações > Boleto e Pix).');
  const base = AMBIENTES[v.ambiente === 'producao' ? 'producao' : 'sandbox'];
  let resp;
  try {
    resp = await fetcher(`${base}${path}`, {
      method, headers: { access_token: key, 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'DIGITAL-ISP' },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000),
    });
  } catch (e) { throw fail(502, `O Asaas não respondeu (${String(e?.message || e).slice(0, 120)}).`); }
  const raw = await resp.text();
  let j = null; try { j = raw ? JSON.parse(raw) : null; } catch { /* não é JSON */ }
  if (!resp.ok) {
    const msg = j?.errors?.map((x) => x.description).filter(Boolean).join(' ') || `HTTP ${resp.status}`;
    throw Object.assign(fail(resp.status === 401 ? 409 : 502, resp.status === 401 ? 'O Asaas recusou a chave da API (confira a chave e o ambiente em Integrações).' : `Asaas: ${msg.slice(0, 300)}`), { asaasStatus: resp.status });
  }
  return j;
}

export async function testarAsaas() {
  const v = await ler();
  const amb = v.ambiente === 'producao' ? 'produção' : 'sandbox';
  try {
    const t0 = Date.now();
    const b = await chamar('GET', '/finance/balance');
    const saldo = Number(b?.balance ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    return { ok: true, message: `Conectado ao Asaas (${amb}). Saldo da conta: ${saldo}.`, latencyMs: Date.now() - t0 };
  } catch (e) { return { ok: false, message: e.message }; }
}

/* ------------------------------------------------------------------ cliente no Asaas */
const ambienteAtual = async () => ((await ler()).ambiente === 'producao' ? 'producao' : 'sandbox');
/** Telefone para o Asaas: só DDD + número (sem o 55). */
const foneBr = (v) => { let d = digits(v); if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2); return d.length >= 10 && d.length <= 11 ? d : ''; };

/** Os dados da conta para o cadastro no Asaas. Lança 400 sem CPF/CNPJ. */
async function dadosDoCliente(tenantId) {
  const t = await db.get('SELECT id, name, contact_email, phone, document FROM tenants WHERE id = ?', [tenantId]);
  if (!t) throw fail(404, 'Conta inexistente.');
  const x = (await db.get('SELECT fantasia, whatsapp FROM isp_revenda WHERE tenant_id = ?', [tenantId])) || {};
  const doc = String(t.document || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  if (!doc) throw fail(400, `${t.name}: cadastre o CPF ou o CNPJ antes de gerar o boleto e o Pix.`);
  const avisos = Boolean((await ler()).avisosAsaas);
  const celular = foneBr(x.whatsapp) || foneBr(t.phone);
  return {
    name: text(t.name, 100), cpfCnpj: doc, email: text(t.contact_email, 120) || undefined,
    mobilePhone: celular && celular.length === 11 ? celular : undefined, phone: foneBr(t.phone) || undefined,
    company: x.fantasia ? text(x.fantasia, 100) : undefined, externalReference: `digitalisp:conta:${t.id}`, notificationDisabled: !avisos,
  };
}

/** Cria o cliente no Asaas (ou acha pelo CPF/CNPJ) e o atualiza quando os dados mudaram. Devolve o id (cus_…). */
export async function garantirCliente(tenantId) {
  const amb = await ambienteAtual();
  const dados = await dadosDoCliente(tenantId);
  const hash = createHash('sha256').update(JSON.stringify(dados)).digest('hex').slice(0, 32);
  const cur = await db.get('SELECT customer_id, dados_hash FROM isp_asaas_cliente WHERE tenant_id = ? AND ambiente = ?', [tenantId, amb]);
  let id = cur?.customer_id || null;
  if (id && cur.dados_hash !== hash) {
    try { await chamar('POST', `/customers/${encodeURIComponent(id)}`, dados); } catch (e) { if (e.asaasStatus === 404) id = null; else throw e; }
  }
  if (!id) {
    const achou = await chamar('GET', `/customers?cpfCnpj=${encodeURIComponent(dados.cpfCnpj)}&limit=10`);
    const c = (achou?.data || []).find((x) => !x.deleted);
    if (c) { id = c.id; await chamar('POST', `/customers/${encodeURIComponent(id)}`, dados); } else id = (await chamar('POST', '/customers', dados))?.id;
    if (!id) throw fail(502, 'O Asaas não devolveu o cliente criado.');
  }
  await db.run('DELETE FROM isp_asaas_cliente WHERE tenant_id = ? AND ambiente = ?', [tenantId, amb]);
  await db.run('INSERT INTO isp_asaas_cliente(tenant_id, ambiente, customer_id, dados_hash, updated_at) VALUES(?,?,?,?,?)', [tenantId, amb, id, hash, Date.now()]);
  return id;
}

/* ------------------------------------------------------------------ cobranças */
const FORMA = { PIX: 'Pix', BOLETO: 'Boleto', CREDIT_CARD: 'Cartão de crédito', DEBIT_CARD: 'Cartão de débito', UNDEFINED: 'Asaas' };
const brl = (c) => (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Os dados da cobrança no Asaas de uma fatura (para a lista; qr = inclui a imagem do QR Code, que é grande). */
export function cobrancaDto(c, { qr = false } = {}) {
  if (!c) return null;
  return {
    ambiente: c.ambiente, paymentId: c.payment_id, status: c.status_asaas || null, invoiceUrl: c.invoice_url || null, boletoUrl: c.boleto_url || null,
    linhaDigitavel: c.linha_digitavel || null, pixCopiaECola: c.pix_payload || null, pixExpira: c.pix_expira || null, temQrCode: Boolean(c.pix_qr),
    ...(qr ? { pixQrCode: c.pix_qr ? `data:image/png;base64,${c.pix_qr}` : null } : {}), aviso: c.aviso || null, updatedAt: Number(c.updated_at),
  };
}
export async function cobrancasDe(faturaIds) {
  if (!faturaIds.length) return new Map();
  const rows = await db.all(`SELECT * FROM isp_asaas_cobranca WHERE fatura_id IN (${faturaIds.map(() => '?').join(',')})`, faturaIds);
  return new Map(rows.map((c) => [Number(c.fatura_id), c]));
}

/** Busca no Asaas a linha digitável e o Pix (cada um pode faltar: a conta sem chave Pix não gera o QR Code). */
async function detalhes(paymentId) {
  const out = { linha: '', pix: '', qr: '', expira: '', avisos: [] };
  try { const l = await chamar('GET', `/payments/${encodeURIComponent(paymentId)}/identificationField`); out.linha = text(l?.identificationField, 120); } catch (e) { out.avisos.push(`boleto: ${e.message}`); }
  try {
    const p = await chamar('GET', `/payments/${encodeURIComponent(paymentId)}/pixQrCode`);
    out.pix = String(p?.payload || '').slice(0, 1000); out.qr = String(p?.encodedImage || '').replace(/[^A-Za-z0-9+/=]/g, '').slice(0, 200000); out.expira = text(p?.expirationDate, 40);
  } catch (e) { out.avisos.push(`Pix: ${e.message} (a conta do Asaas precisa de uma chave Pix cadastrada)`); }
  return out;
}

const emAndamento = new Set();
/**
 * Gera (uma vez) a cobrança no Asaas da fatura aberta: o cliente, o pagamento (boleto, Pix ou cartão), a linha digitável e o
 * Pix. A fatura passa a "sistema", com o id e o link da fatura do Asaas. avisar: manda o e-mail ao cliente (SMTP).
 * Devolve { cobranca, email }.
 */
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Troca a referência AAAA-MM de um texto pelo mês por extenso: "Mensalidade 2026-12" -> "Mensalidade dez/2026". */
export const comMesAno = (t) => String(t || '').replace(/\b(\d{4})-(0[1-9]|1[0-2])\b(?!-)/g, (_x, a, m) => `${MESES[Number(m) - 1]}/${a}`);

export async function gerarCobranca(faturaId, { avisar = true } = {}) {
  if (emAndamento.has(faturaId)) throw fail(409, 'A cobrança desta fatura já está sendo gerada.');
  emAndamento.add(faturaId);
  try {
    const f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [faturaId]);
    if (!f) throw fail(404, 'Fatura inexistente.');
    if (f.status !== 'aberta') throw fail(409, 'Só uma fatura aberta ganha boleto e Pix.');
    const amb = await ambienteAtual();
    const ja = await db.get('SELECT * FROM isp_asaas_cobranca WHERE fatura_id = ?', [f.id]);
    if (ja && ja.ambiente === amb) throw fail(409, 'Esta fatura já tem boleto e Pix no Asaas.');
    const customer = await garantirCliente(Number(f.tenant_id));
    const venc = f.vencimento < hoje() ? hoje() : f.vencimento; // o Asaas não aceita vencimento no passado
    const p = await chamar('POST', '/payments', {
      customer, billingType: 'UNDEFINED', value: Number(f.valor_cents) / 100, dueDate: venc,
      // a descrição com o mês por extenso (dez/2026), também nas antigas (AAAA-MM)
      description: text(`${comMesAno(f.descricao) || 'Fatura'} · DIGITAL ISP`, 500), externalReference: `digitalisp:fatura:${f.id}`, // com o prefixo: a conta do Asaas é dividida com outros sistemas do dono
    });
    if (!p?.id) throw fail(502, 'O Asaas não devolveu a cobrança criada.');
    const d = await detalhes(p.id);
    const now = Date.now();
    const row = [amb, p.id, customer, text(p.status, 40), text(p.invoiceUrl, 500), text(p.bankSlipUrl, 500), d.linha, d.pix, d.qr, d.expira, d.avisos.join(' · ').slice(0, 500), now];
    if (ja) await db.run('UPDATE isp_asaas_cobranca SET ambiente=?, payment_id=?, customer_id=?, status_asaas=?, invoice_url=?, boleto_url=?, linha_digitavel=?, pix_payload=?, pix_qr=?, pix_expira=?, aviso=?, updated_at=? WHERE fatura_id=?', [...row, f.id]);
    else await db.run('INSERT INTO isp_asaas_cobranca(ambiente, payment_id, customer_id, status_asaas, invoice_url, boleto_url, linha_digitavel, pix_payload, pix_qr, pix_expira, aviso, updated_at, fatura_id, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [...row, f.id, now]);
    await db.run("UPDATE isp_faturas SET modo = 'sistema', gateway_id = ?, link = ? WHERE id = ?", [p.id, text(p.invoiceUrl, 500) || null, f.id]);
    const c = await db.get('SELECT * FROM isp_asaas_cobranca WHERE fatura_id = ?', [f.id]);
    const email = avisar ? await avisarCliente(f, c).catch((e) => ({ enviado: false, motivo: e.message })) : null;
    return { cobranca: cobrancaDto(c), email };
  } finally { emAndamento.delete(faturaId); }
}

/** Busca de novo no Asaas o Pix e a linha digitável (o QR Code que faltou, ou o Pix que expirou). */
export async function atualizarDetalhes(faturaId) {
  const c = await db.get('SELECT * FROM isp_asaas_cobranca WHERE fatura_id = ?', [faturaId]);
  if (!c) throw fail(404, 'Esta fatura não tem cobrança no Asaas.');
  const d = await detalhes(c.payment_id);
  await db.run('UPDATE isp_asaas_cobranca SET linha_digitavel = ?, pix_payload = ?, pix_qr = ?, pix_expira = ?, aviso = ?, updated_at = ? WHERE fatura_id = ?',
    [d.linha || c.linha_digitavel, d.pix || c.pix_payload, d.qr || c.pix_qr, d.expira || c.pix_expira, d.avisos.join(' · ').slice(0, 500), Date.now(), faturaId]);
  return cobrancaDto(await db.get('SELECT * FROM isp_asaas_cobranca WHERE fatura_id = ?', [faturaId]), { qr: true });
}

/** Cancelou no painel: apaga a cobrança no Asaas (a que já não existe lá não impede). */
export async function cancelarNoAsaas(f) {
  const c = await db.get('SELECT * FROM isp_asaas_cobranca WHERE fatura_id = ?', [f.id]);
  if (!c) return null;
  try { await chamar('DELETE', `/payments/${encodeURIComponent(c.payment_id)}`); } catch (e) { if (e.asaasStatus !== 404) throw e; }
  await db.run("UPDATE isp_asaas_cobranca SET status_asaas = 'DELETED', updated_at = ? WHERE fatura_id = ?", [Date.now(), f.id]);
  return true;
}

/** Recebeu por fora uma fatura que tem cobrança no Asaas: avisa o Asaas (para ele parar de cobrar). Nunca lança. */
export async function recebidoPorFora(f, { valorCents, quando }) {
  const c = await db.get('SELECT * FROM isp_asaas_cobranca WHERE fatura_id = ?', [f.id]);
  if (!c) return null;
  try {
    await chamar('POST', `/payments/${encodeURIComponent(c.payment_id)}/receiveInCash`, { paymentDate: new Date(quando - 3 * 3600_000).toISOString().slice(0, 10), value: valorCents / 100, notifyCustomer: false });
    await db.run("UPDATE isp_asaas_cobranca SET status_asaas = 'RECEIVED_IN_CASH', updated_at = ? WHERE fatura_id = ?", [Date.now(), f.id]);
    return { ok: true };
  } catch (e) { return { ok: false, motivo: e.message }; }
}

/** O e-mail da fatura ao cliente: valor, vencimento, o link (boleto, Pix ou cartão) e o Pix copia-e-cola. */
async function avisarCliente(f, c) {
  const t = await db.get('SELECT name, contact_name, contact_email FROM tenants WHERE id = ?', [f.tenant_id]);
  if (!t?.contact_email) return { enviado: false, motivo: 'a conta não tem e-mail de contato' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const venc = f.vencimento.split('-').reverse().join('/');
  const nome = t.contact_name || t.name;
  const link = c.invoice_url || c.boleto_url;
  const texto = [`Olá, ${nome}!`, '', `Sua fatura DIGITAL ISP está disponível: ${f.descricao} · ${brl(f.valor_cents)} · vencimento ${venc}.`, '',
    link ? `Pague por boleto, Pix ou cartão: ${link}` : '', c.linha_digitavel ? `Linha digitável do boleto: ${c.linha_digitavel}` : '',
    c.pix_payload ? `Pix copia e cola: ${c.pix_payload}` : '', '', 'A baixa é automática assim que o pagamento é confirmado.', '', 'DIGITAL ISP · www.digitalisp.com.br'].filter((x, i, a) => x || a[i - 1]).join('\n');
  const html = `<div style="font-family:Segoe UI,Roboto,Arial,sans-serif;font-size:15px;color:#111;max-width:560px">
<p>Olá, <b>${esc(nome)}</b>!</p><p>Sua fatura <b>DIGITAL ISP</b> está disponível.</p>
<table style="border-collapse:collapse;margin:10px 0"><tr><td style="padding:3px 12px 3px 0;color:#555">Descrição</td><td>${esc(f.descricao)}</td></tr>
<tr><td style="padding:3px 12px 3px 0;color:#555">Valor</td><td><b>${esc(brl(f.valor_cents))}</b></td></tr><tr><td style="padding:3px 12px 3px 0;color:#555">Vencimento</td><td>${esc(venc)}</td></tr></table>
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Pagar (boleto, Pix ou cartão)</a></p>` : ''}
${c.linha_digitavel ? `<p style="color:#555;margin-bottom:2px">Linha digitável do boleto</p><p style="font-family:Consolas,monospace">${esc(c.linha_digitavel)}</p>` : ''}
${c.pix_payload ? `<p style="color:#555;margin-bottom:2px">Pix copia e cola</p><p style="font-family:Consolas,monospace;word-break:break-all;background:#f3f5f9;padding:10px;border-radius:8px">${esc(c.pix_payload)}</p>` : ''}
<p style="color:#555">A baixa é automática assim que o pagamento é confirmado.</p><p style="color:#888;font-size:13px">DIGITAL ISP · www.digitalisp.com.br</p></div>`;
  return enviar({ para: t.contact_email, assunto: `Fatura DIGITAL ISP · ${f.descricao} · vence ${venc}`, texto, html });
}

/* ------------------------------------------------------------------ fatura paga: quem quer saber */
const aoPagarFns = [];
/** Registra quem age quando uma fatura é paga (o webhook do Asaas ou o pagamento registrado à mão). fn(faturaId, info). */
export const aoPagar = (fn) => { aoPagarFns.push(fn); };
/** Avisa que a fatura foi paga. Nunca lança (quem escuta e falha só vai para o log). */
export async function faturaPaga(faturaId, info = {}) {
  for (const fn of aoPagarFns) {
    try { await fn(Number(faturaId), info); } catch (e) { console.error(`[asaas] depois do pagamento da fatura #${faturaId}: ${e?.message || e}`); }
  }
}

/* ------------------------------------------------------------------ webhook */
const PAGO = new Set(['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED']);
const ESTORNO = new Set(['PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE']);
const obsMais = (obs, linha) => text([obs, linha].filter(Boolean).join(' · '), 300);

/** Trata um evento do webhook (já autenticado). Devolve o que foi feito (texto curto). Idempotente pelo id do evento. */
export async function tratarEvento(ev) {
  const evento = text(ev?.event, 60);
  const p = ev?.payment || null;
  const evId = text(ev?.id, 120) || `${evento}:${p?.id || ''}:${p?.status || ''}:${p?.dateCreated || ''}`;
  if (!evento) return 'sem evento';
  if (await db.get('SELECT evento_id FROM isp_asaas_evento WHERE evento_id = ?', [evId])) return 'repetido';
  let resultado = 'ignorado'; let faturaId = null;
  if (p?.id) {
    const c = await db.get('SELECT * FROM isp_asaas_cobranca WHERE payment_id = ?', [String(p.id)]);
    faturaId = c ? Number(c.fatura_id) : null;
    // pela referência (fatura:N) só quando o id ainda não foi gravado E o cliente do Asaas é o desta conta: a conta do Asaas é
    // dividida com outros sistemas do dono (outros webhooks), e um "fatura:5" de lá não pode dar baixa na fatura 5 daqui
    if (!faturaId) {
      const m = /^(?:digitalisp:)?fatura:(\d+)$/.exec(String(p.externalReference || '')); // as cobranças antigas não têm o prefixo
      const f0 = m ? await db.get('SELECT id, gateway_id, tenant_id FROM isp_faturas WHERE id = ?', [Number(m[1])]) : null;
      if (f0 && f0.gateway_id === p.id) faturaId = Number(f0.id);
      else if (f0 && !f0.gateway_id && p.customer) {
        const cli = await db.get('SELECT customer_id FROM isp_asaas_cliente WHERE tenant_id = ? AND customer_id = ?', [f0.tenant_id, String(p.customer)]);
        if (cli) faturaId = Number(f0.id);
      }
    }
    const f = faturaId ? await db.get('SELECT * FROM isp_faturas WHERE id = ?', [faturaId]) : null;
    if (!f) resultado = 'cobrança desconhecida';
    else {
      if (c) await db.run('UPDATE isp_asaas_cobranca SET status_asaas = ?, updated_at = ? WHERE fatura_id = ?', [text(p.status, 40) || evento.replace('PAYMENT_', ''), Date.now(), f.id]);
      if (PAGO.has(evento)) {
        if (f.status === 'aberta') {
          const dia = p.clientPaymentDate || p.paymentDate || p.confirmedDate;
          const quando = dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? Date.parse(`${dia}T12:00:00-03:00`) : Date.now();
          const valor = Math.round(Number(p.value ?? Number(f.valor_cents) / 100) * 100);
          await db.run("UPDATE isp_faturas SET status = 'paga', pago_em = ?, pago_valor_cents = ?, pago_forma = ?, obs = ? WHERE id = ? AND status = 'aberta'",
            [quando, valor, `Asaas · ${FORMA[p.billingType] || 'Asaas'}`, obsMais(f.obs, `baixa automática pelo Asaas (${evento === 'PAYMENT_RECEIVED' ? 'recebido' : 'confirmado'})`), f.id]);
          resultado = 'paga';
          await faturaPaga(f.id, { origem: 'asaas', forma: FORMA[p.billingType] || 'Asaas', valorCents: valor, quando });
        } else resultado = `já ${f.status}`;
      } else if (evento === 'PAYMENT_OVERDUE') {
        resultado = f.status === 'aberta' ? 'vencida' : `já ${f.status}`;
      } else if (evento === 'PAYMENT_DELETED') {
        if (f.status === 'aberta') { await db.run("UPDATE isp_faturas SET status = 'cancelada', obs = ? WHERE id = ? AND status = 'aberta'", [obsMais(f.obs, 'cancelada no Asaas'), f.id]); resultado = 'cancelada'; } else resultado = `já ${f.status}`;
      } else if (evento === 'PAYMENT_RESTORED') {
        if (f.status === 'cancelada') { await db.run("UPDATE isp_faturas SET status = 'aberta', obs = ? WHERE id = ? AND status = 'cancelada'", [obsMais(f.obs, 'restaurada no Asaas'), f.id]); resultado = 'aberta'; } else resultado = `já ${f.status}`;
      } else if (ESTORNO.has(evento)) {
        if (f.status === 'paga' || f.status === 'aberta') { await db.run("UPDATE isp_faturas SET status = 'estornada', obs = ? WHERE id = ?", [obsMais(f.obs, evento === 'PAYMENT_REFUNDED' ? 'estornada no Asaas' : 'chargeback no cartão (Asaas)'), f.id]); resultado = 'estornada'; } else resultado = `já ${f.status}`;
      } else if (evento === 'PAYMENT_PARTIALLY_REFUNDED') {
        await db.run('UPDATE isp_faturas SET obs = ? WHERE id = ?', [obsMais(f.obs, `estorno parcial no Asaas${p.refundedValue ? ` (R$ ${Number(p.refundedValue).toFixed(2).replace('.', ',')})` : ''}`), f.id]); resultado = 'estorno parcial';
      } else resultado = 'registrado';
    }
  }
  try {
    await db.run('INSERT INTO isp_asaas_evento(evento_id, evento, payment_id, fatura_id, resultado, recebido_em) VALUES(?,?,?,?,?,?)', [evId, evento, text(p?.id, 80), faturaId, resultado, Date.now()]);
  } catch { /* o mesmo evento chegou em paralelo: já tratado */ }
  return resultado;
}

const igual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

/* ------------------------------------------------------------------ rotas */
export function mountAsaas(app, { needsPlatform }) {
  // o webhook: público, autenticado pelo token que o dono cadastra no Asaas (cabeçalho asaas-access-token)
  app.post(WEBHOOK_PATH, ah(async (req, res) => {
    const tk = await webhookToken();
    const veio = req.get('asaas-access-token') || '';
    if (!tk || !veio || !igual(veio, tk)) return res.status(401).json({ error: 'Token do webhook inválido.' });
    const resultado = await tratarEvento(req.body || {});
    res.json({ ok: true, resultado });
  }));

  const r = express.Router();
  r.use(express.json({ limit: '16kb' }));
  const V = needsPlatform('platform.view'); const S = needsPlatform('platform.settings');
  r.get('/', V, ah(async (req, res) => res.set('Cache-Control', 'no-store').json(await asaasConfig(req))));
  r.put('/', S, ah(async (req, res) => {
    const b = req.body || {};
    await setAsaasConfig(b);
    const out = await asaasConfig(req);
    res.locals.audit = `integrações: Asaas (${out.ambiente})${b.key === null ? ' chave apagada' : b.key ? ' chave nova' : ''}${b.novoToken ? ' token do webhook novo' : ''}`;
    res.json(out);
  }));
  r.post('/testar', S, ah(async (_req, res) => res.json(await testarAsaas())));
  r.get('/webhook-token', S, ah(async (req, res) => {
    let tk = await webhookToken();
    if (!tk) { await setAsaasConfig({}); tk = await webhookToken(); }
    res.locals.audit = 'integrações: viu o token do webhook do Asaas';
    res.set('Cache-Control', 'no-store').json({ token: tk, url: `${publicBase(req)}${WEBHOOK_PATH}` });
  }));
  app.use('/api/platform/asaas', r);
}

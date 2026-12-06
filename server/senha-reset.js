// DIGITAL ISP · REDEFINIR A SENHA por e-mail: um link de uso único que vale 1 hora. Serve o parceiro comercial (login do
// /revenda) e quem entra no painel (/admin: a revenda, o cliente direto e a equipe deles). A equipe da plataforma (superadmin)
// fica de fora: a senha dela se troca no próprio painel ou por outro superadmin.
//
// Público (sem login):
//   POST /api/senha/esqueci            { tipo: 'parceiro' | 'painel', login }  sempre a mesma resposta (não revela quem existe)
//   GET  /api/senha/redefinir/:token   o link ainda vale? { tipo, nome, login } (ou 410)
//   POST /api/senha/redefinir          { token, senha }  grava a senha nova, queima o link e derruba as sessões abertas
// Superadmin:
//   POST /api/platform/parceiros/:id/redefinir   manda o link para o e-mail do parceiro
//   POST /api/platform/tenants/:id/redefinir     manda o link para o administrador da revenda / cliente direto
//
// No banco fica só o SHA-256 do token (isp_senha_reset): quem lê o banco não consegue usar um link que ainda vale.
import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import * as access from './auth.js';
import { hashPassword, checkPasswordPolicy } from './authcore.js';
import * as T from './tenancy.js';
import { clientIp } from './clientip.js';
import { createLimiter } from './ratelimit.js';
import { enviar, emailDeRedefinicao } from './email.js';

export const VALIDADE_MS = 60 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fail = (status, message) => Object.assign(new Error(message), { status });
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const hashDe = (token) => createHash('sha256').update(String(token)).digest('hex');
const RESPOSTA = 'Se o login existir e tiver e-mail cadastrado, mandamos um link para criar a senha nova. Confira a caixa de entrada e o spam.';

/** Quem é o dono do pedido: { tipo, id, nome, login, email } ou null (não existe, inativo, sem e-mail ou da plataforma). */
async function alvo(tipo, { id = null, login = null } = {}) {
  if (tipo === 'parceiro') {
    const p = id != null ? await db.get('SELECT * FROM isp_parceiro WHERE id = ?', [id]) : await db.get('SELECT * FROM isp_parceiro WHERE login = ?', [login]);
    if (!p) return null;
    return { tipo, id: Number(p.id), nome: p.fantasia || p.nome, login: p.login, email: EMAIL.test(p.email || '') ? p.email : '', ativo: Boolean(Number(p.ativo)) };
  }
  const u = id != null ? await db.get('SELECT * FROM users WHERE id = ?', [id]) : await db.get('SELECT * FROM users WHERE username = ?', [login]);
  if (!u || u.tenant_id == null) return null; // a equipe da plataforma não redefine por aqui
  const t = await T.getTenant(Number(u.tenant_id));
  let email = EMAIL.test(u.username) ? u.username : '';
  if (!email && t?.contact_email && (await access.tenantAdmins(t.id)).some((a) => Number(a.id) === Number(u.id))) email = t.contact_email;
  return { tipo: 'painel', id: Number(u.id), nome: u.name || u.username, login: u.username, email, ativo: Boolean(Number(u.active)), tenantId: Number(u.tenant_id) };
}

const origem = (req) => (config.platform?.canonicalHost ? `https://${config.platform.canonicalHost}` : `${req.protocol}://${req.get('host')}`);
const entradaDe = (tipo) => (tipo === 'parceiro' ? '/revenda/' : '/admin/');

/** Cria o link (o anterior que ainda valia deixa de valer) e manda por e-mail. Devolve { enviado, para, motivo }. */
async function mandarLink(req, a, now) {
  if (!a.email) return { enviado: false, para: null, motivo: 'sem e-mail válido no cadastro' };
  const token = randomBytes(32).toString('base64url');
  const t = now();
  await db.run('UPDATE isp_senha_reset SET usado_em = ? WHERE tipo = ? AND alvo_id = ? AND usado_em IS NULL', [t, a.tipo, a.id]);
  await db.run('INSERT INTO isp_senha_reset(tipo, alvo_id, token_hash, criado_em, expira_em, ip) VALUES(?,?,?,?,?,?)', [a.tipo, a.id, hashDe(token), t, t + VALIDADE_MS, clientIp(req).slice(0, 64)]);
  const link = `${origem(req)}/redefinir-senha/${token}`;
  const m = emailDeRedefinicao({ nome: a.nome, link, login: a.login, minutos: VALIDADE_MS / 60000 });
  return { ...(await enviar({ para: a.email, assunto: m.assunto, texto: m.texto, html: m.html })), para: a.email };
}

/** O pedido que o link aponta, se ainda vale. */
async function pedidoValido(token, now) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const r = await db.get('SELECT * FROM isp_senha_reset WHERE token_hash = ?', [hashDe(token)]);
  if (!r || r.usado_em != null || Number(r.expira_em) <= now()) return null;
  return r;
}

export function mountSenhaReset(app, { needsPlatform = access.needsPlatform, now = () => Date.now() } = {}) {
  const porIp = createLimiter({ windowMs: 15 * 60 * 1000, max: 10, maxKeys: 50_000, now });
  const porConta = createLimiter({ windowMs: 15 * 60 * 1000, max: 3, maxKeys: 50_000, now });
  const tentativas = createLimiter({ windowMs: 15 * 60 * 1000, max: 30, maxKeys: 50_000, now });
  const noStore = (res) => res.set('Cache-Control', 'no-store');

  app.post('/api/senha/esqueci', ah(async (req, res) => {
    noStore(res);
    if (!porIp.hit(clientIp(req))) throw fail(429, 'Muitos pedidos. Aguarde alguns minutos.');
    const tipo = req.body?.tipo === 'parceiro' ? 'parceiro' : 'painel';
    const login = String(req.body?.login ?? '').trim().toLowerCase().slice(0, 120);
    if (!login) throw fail(400, 'Informe o seu login (e-mail).');
    const a = await alvo(tipo, { login });
    // mesma resposta exista ou não: ninguém descobre logins por aqui. Por conta, no máximo 3 e-mails a cada 15 minutos
    if (a && a.ativo && a.email && porConta.hit(`${a.tipo}:${a.id}`)) {
      const r = await mandarLink(req, a, now);
      await access.audit({ username: (a.tipo === 'parceiro' ? `parceiro:${a.login}` : a.login).slice(0, 64), action: 'POST /api/senha/esqueci',
        detail: r.enviado ? 'pediu o link de redefinição de senha (enviado por e-mail)' : `pediu o link de redefinição de senha (não enviado: ${r.motivo})`, status: 200, ip: clientIp(req), tenantId: a.tenantId ?? null });
    }
    res.json({ ok: true, mensagem: RESPOSTA });
  }));

  app.get('/api/senha/redefinir/:token', ah(async (req, res) => {
    noStore(res);
    if (!tentativas.hit(clientIp(req))) throw fail(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const r = await pedidoValido(req.params.token, now);
    const a = r && await alvo(r.tipo, { id: Number(r.alvo_id) });
    if (!a || !a.ativo) throw fail(410, 'Este link não vale mais (já foi usado ou passou de 1 hora). Peça outro em "Esqueci minha senha".');
    res.json({ tipo: a.tipo, nome: a.nome, login: a.login, entrada: entradaDe(a.tipo), expiraEm: Number(r.expira_em) });
  }));

  app.post('/api/senha/redefinir', ah(async (req, res) => {
    noStore(res);
    if (!tentativas.hit(clientIp(req))) throw fail(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const r = await pedidoValido(req.body?.token, now);
    const a = r && await alvo(r.tipo, { id: Number(r.alvo_id) });
    if (!a || !a.ativo) throw fail(410, 'Este link não vale mais (já foi usado ou passou de 1 hora). Peça outro em "Esqueci minha senha".');
    const senha = String(req.body?.senha ?? '');
    try { checkPasswordPolicy(senha, { username: a.login, production: config.production }); } catch (e) { throw fail(400, e.message); }
    // queima o link antes de gravar: dois envios ao mesmo tempo não usam o mesmo link duas vezes
    const t = now();
    const q = await db.run('UPDATE isp_senha_reset SET usado_em = ? WHERE id = ? AND usado_em IS NULL', [t, r.id]);
    if (q && q.changes === 0) throw fail(410, 'Este link já foi usado. Peça outro em "Esqueci minha senha".');
    if (a.tipo === 'parceiro') {
      await db.run('UPDATE isp_parceiro SET senha_hash = ?, must_change = 0, token_ver = token_ver + 1, falhas = 0, bloqueado_ate = NULL, updated_at = ? WHERE id = ?', [await hashPassword(senha), t, a.id]);
    } else {
      await access.resetPassword(a.id, senha, { mustChange: false }, a.tenantId);
    }
    await access.audit({ username: (a.tipo === 'parceiro' ? `parceiro:${a.login}` : a.login).slice(0, 64), action: 'POST /api/senha/redefinir', detail: 'criou a senha nova pelo link do e-mail', status: 200, ip: clientIp(req), tenantId: a.tenantId ?? null });
    res.json({ ok: true, tipo: a.tipo, login: a.login, entrada: entradaDe(a.tipo) });
  }));

  // o superadmin manda o link (botão "Redefinir senha" ao lado de "Gerar nova senha")
  const pelaPlataforma = (tipo) => ah(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw fail(400, 'Identificador inválido.');
    let a;
    if (tipo === 'parceiro') {
      a = await alvo('parceiro', { id });
      if (!a) throw fail(404, 'Parceiro inexistente.');
    } else {
      const t = await T.getTenant(id);
      if (!t) throw fail(404, 'Revenda inexistente.');
      const u = (await access.tenantAdmins(t.id))[0];
      if (!u) throw fail(404, 'A revenda não tem administrador.');
      a = await alvo('painel', { id: Number(u.id) });
      if (a && !a.email && EMAIL.test(t.contact_email || '')) a.email = t.contact_email;
      res.locals.auditTenant = t.id;
    }
    if (!a.ativo) throw fail(400, 'O acesso está desativado. Ative antes de mandar o link.');
    if (!a.email) throw fail(400, 'O cadastro não tem e-mail válido. Preencha o e-mail ou use "Gerar nova senha".');
    const r = await mandarLink(req, a, now);
    res.locals.audit = `mandou o link de redefinição de senha para ${a.login} (${r.enviado ? `enviado para ${r.para}` : `não enviado: ${r.motivo}`})`;
    res.json({ login: a.login, email: r, validadeMin: VALIDADE_MS / 60000 });
  });
  app.post('/api/platform/parceiros/:id/redefinir', needsPlatform('platform.tenants'), pelaPlataforma('parceiro'));
  app.post('/api/platform/tenants/:id/redefinir', needsPlatform('platform.tenants'), pelaPlataforma('painel'));
}

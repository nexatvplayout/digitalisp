// DIGITAL ISP · envio de E-MAIL (SMTP, pelo nodemailer). O dono configura em Integrações (superadmin): servidor, porta,
// usuário, senha e remetente. A senha fica cifrada no servidor (AES-256-GCM com a chave derivada do SESSION_SECRET) e nunca
// volta à tela. Sem configuração, enviar() devolve { enviado: false, motivo } e quem chamou mostra os dados para copiar.
//
// GET  /api/platform/email          a configuração (sem a senha)
// PUT  /api/platform/email          { host, port, secure, user, pass?, from, fromName } (platform.settings; pass vazio = mantém)
// POST /api/platform/email/testar   { para } manda um e-mail de teste
import express from 'express';
import nodemailer from 'nodemailer';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from './config.js';
import { getSetting, setSetting } from './db.js';

const KEY = 'email.smtp';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

const sealKey = () => (config.sessionSecret ? createHash('sha256').update(`digitalisp-email-smtp:${config.sessionSecret}`).digest() : null);
function seal(plain) {
  const k = sealKey();
  if (!k) throw fail(400, 'O servidor precisa de SESSION_SECRET para guardar a senha cifrada.');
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
/** Para a tela: tudo menos a senha (só se está guardada e se ainda dá para ler). */
export async function emailConfig() {
  const v = await ler();
  const legivel = v.pass ? unseal(v.pass) != null : false;
  return {
    host: v.host || '', port: Number(v.port) || 587, secure: Boolean(v.secure), user: v.user || '', from: v.from || '', fromName: v.fromName || 'DIGITAL ISP',
    senhaGuardada: Boolean(v.pass), senhaLegivel: legivel, pronto: Boolean(v.host && v.from && (!v.user || legivel)), updatedAt: Number(v.updatedAt) || null,
  };
}
export async function setEmailConfig(b = {}) {
  const v = { ...(await ler()) };
  if (b.host !== undefined) { const h = text(b.host, 200).toLowerCase(); if (h && !/^[a-z0-9.-]+$/.test(h)) throw fail(400, 'Servidor SMTP inválido (ex.: smtp.seudominio.com.br).'); v.host = h; }
  if (b.port !== undefined) { const p = Number(b.port); if (!Number.isInteger(p) || p < 1 || p > 65535) throw fail(400, 'Porta inválida (normalmente 587 ou 465).'); v.port = p; }
  if (b.secure !== undefined) v.secure = Boolean(b.secure);
  if (b.user !== undefined) v.user = text(b.user, 200);
  if (b.pass !== undefined && b.pass !== '') { if (b.pass === null) delete v.pass; else v.pass = seal(String(b.pass).slice(0, 500)); }
  if (b.from !== undefined) { const f = text(b.from, 200).toLowerCase(); if (f && !EMAIL.test(f)) throw fail(400, 'Remetente inválido (ex.: nao-responda@digitalisp.com.br).'); v.from = f; }
  if (b.fromName !== undefined) v.fromName = text(b.fromName, 80);
  v.updatedAt = Date.now();
  await setSetting(KEY, JSON.stringify(v));
  memo = v;
  return emailConfig();
}

/** Envia. { para, assunto, texto, html } -> { enviado: true } ou { enviado: false, motivo }. Nunca lança. */
export async function enviar({ para, assunto, texto, html }) {
  const to = String(para || '').trim();
  if (!EMAIL.test(to)) return { enviado: false, motivo: 'sem e-mail válido no cadastro' };
  const v = await ler();
  if (!v.host || !v.from) return { enviado: false, motivo: 'o envio de e-mail ainda não foi configurado (superadmin > Integrações > E-mail)' };
  const pass = v.pass ? unseal(v.pass) : null;
  if (v.user && pass == null) return { enviado: false, motivo: 'a senha do e-mail guardada não pode ser lida: salve de novo em Integrações' };
  try {
    const t = nodemailer.createTransport({ host: v.host, port: Number(v.port) || 587, secure: Boolean(v.secure), auth: v.user ? { user: v.user, pass } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });
    await t.sendMail({ from: v.fromName ? `"${v.fromName.replace(/"/g, '')}" <${v.from}>` : v.from, to, subject: assunto, text: texto, html });
    return { enviado: true };
  } catch (e) {
    return { enviado: false, motivo: `o servidor de e-mail recusou (${String(e?.message || e).slice(0, 160)})` };
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/**
 * O e-mail de acesso (cadastro novo ou senha nova): os dados, o login, a senha provisória e o link para entrar.
 * linhas: [[rótulo, valor], …] (os dados do cadastro). Devolve { assunto, texto, html }.
 */
export function emailDeAcesso({ nome, titulo, intro, link, login, senha, linhas = [], passos = [], links = [], rodape = 'DIGITAL ISP · www.digitalisp.com.br' }) {
  // passos: o passo a passo de uso (07/12, server/email-instrucoes.js); links: [[rótulo, endereço], …]; rodape: quem assina
  // (o cliente de uma revenda recebe assinado pela revenda)
  const assunto = titulo;
  const dados = linhas.filter(([, v]) => v);
  const ps = passos.filter(Boolean);
  const ls = links.filter(([, u]) => /^https?:\/\//.test(String(u || '')));
  const texto = [`Olá, ${nome}!`, '', intro, '', ...dados.map(([k, v]) => `${k}: ${v}`), '', `Endereço para entrar: ${link}`, `Login: ${login}`, `Senha provisória: ${senha}`, '',
    'No primeiro acesso o sistema pede para você criar uma senha só sua.',
    ...(ps.length ? ['', 'Como começar:', ...ps.map((x, i) => `${i + 1}. ${x}`)] : []),
    ...(ls.length ? ['', 'Links úteis:', ...ls.map(([k, u]) => `- ${k}: ${u}`)] : []),
    '', rodape].join('\n');
  const html = `<div style="font-family:Segoe UI,Roboto,Arial,sans-serif;font-size:15px;color:#111;max-width:560px">
<p>Olá, <b>${esc(nome)}</b>!</p><p>${esc(intro)}</p>
${dados.length ? `<table style="border-collapse:collapse;margin:10px 0">${dados.map(([k, v]) => `<tr><td style="padding:3px 12px 3px 0;color:#555">${esc(k)}</td><td style="padding:3px 0">${esc(v)}</td></tr>`).join('')}</table>` : ''}
<div style="background:#f3f5f9;border-radius:10px;padding:14px 16px;margin:14px 0">
<p style="margin:0 0 6px">Login: <b>${esc(login)}</b></p><p style="margin:0">Senha provisória: <b style="font-family:Consolas,monospace">${esc(senha)}</b></p></div>
<p><a href="${esc(link)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Entrar agora</a></p>
<p style="color:#555">No primeiro acesso o sistema pede para você criar uma senha só sua.</p>
${ps.length ? `<h3 style="font-size:16px;margin:22px 0 8px">Como começar</h3><ol style="padding-left:20px;margin:0">${ps.map((x) => `<li style="margin:0 0 7px">${esc(x)}</li>`).join('')}</ol>` : ''}
${ls.length ? `<h3 style="font-size:16px;margin:22px 0 8px">Links úteis</h3><ul style="padding-left:20px;margin:0">${ls.map(([k, u]) => `<li style="margin:0 0 6px"><a href="${esc(u)}" style="color:#1d4ed8">${esc(k)}</a></li>`).join('')}</ul>` : ''}
<p style="color:#888;font-size:13px;margin-top:22px">${esc(rodape)}</p></div>`;
  return { assunto, texto, html };
}

/** O e-mail com o LINK DE REDEFINIÇÃO de senha (uso único, vale por `minutos`). Devolve { assunto, texto, html }. */
export function emailDeRedefinicao({ nome, link, login, minutos = 60 }) {
  const assunto = 'Redefinir sua senha · DIGITAL ISP';
  const validade = minutos >= 60 && minutos % 60 === 0 ? `${minutos / 60} hora${minutos > 60 ? 's' : ''}` : `${minutos} minutos`;
  const texto = [`Olá, ${nome}!`, '', `Recebemos um pedido para redefinir a senha do login ${login}.`, '', `Para criar a senha nova, abra: ${link}`, '',
    `O link vale por ${validade} e só pode ser usado uma vez.`, 'Se não foi você que pediu, ignore este e-mail: a senha atual continua valendo.', '', 'DIGITAL ISP · www.digitalisp.com.br'].join('\n');
  const html = `<div style="font-family:Segoe UI,Roboto,Arial,sans-serif;font-size:15px;color:#111;max-width:560px">
<p>Olá, <b>${esc(nome)}</b>!</p><p>Recebemos um pedido para redefinir a senha do login <b>${esc(login)}</b>.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Criar a senha nova</a></p>
<p style="color:#555">O link vale por ${esc(validade)} e só pode ser usado uma vez. Se não foi você que pediu, ignore este e-mail: a senha atual continua valendo.</p>
<p style="color:#888;font-size:12px;word-break:break-all">Se o botão não abrir, copie no navegador: ${esc(link)}</p>
<p style="color:#888;font-size:13px">DIGITAL ISP · www.digitalisp.com.br</p></div>`;
  return { assunto, texto, html };
}

export function mountEmail(app, { needsPlatform }) {
  const r = express.Router();
  r.get('/', needsPlatform('platform.view'), async (_req, res, next) => { try { res.set('Cache-Control', 'no-store').json(await emailConfig()); } catch (e) { next(e); } });
  r.put('/', needsPlatform('platform.settings'), async (req, res, next) => {
    try { const out = await setEmailConfig(req.body || {}); res.locals.audit = `integrações: e-mail (SMTP ${out.host || 'sem servidor'})`; res.json(out); } catch (e) { next(e); }
  });
  r.post('/testar', needsPlatform('platform.settings'), async (req, res, next) => {
    try {
      const para = String(req.body?.para || '').trim();
      if (!EMAIL.test(para)) throw fail(400, 'Informe o e-mail que vai receber o teste.');
      res.json(await enviar({ para, assunto: 'Teste de e-mail · DIGITAL ISP', texto: 'Se você recebeu esta mensagem, o envio de e-mail do DIGITAL ISP está funcionando.', html: '<p>Se você recebeu esta mensagem, o envio de e-mail do <b>DIGITAL ISP</b> está funcionando.</p>' }));
    } catch (e) { next(e); }
  });
  app.use('/api/platform/email', r);
}

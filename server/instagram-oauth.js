// DIGITAL ISP · "Entrar com Instagram" em um clique (docs/CONCORRENCIA-YELOO.md, item 5, 15/12/2026).
//
// O que falta ao dono (uma vez só): criar o app "DIGITAL ISP" no Meta for Developers (uso "Gerenciar mensagens e
// conteúdo no Instagram"), cadastrar o redirect abaixo e passar o app por revisão da Meta para publicar. As
// credenciais (App ID/Secret) são salvas pelo superadmin em Integrações → Instagram e ficam só no servidor, nunca
// no navegador nem no git. Sem o app cadastrado, as rotas respondem 503 com o aviso claro e o painel segue com o
// passo a passo do token (que continua valendo como plano B).
//
// Rotas (painel autenticado, permissão tvcorp.manage — a mesma das fontes):
//   GET  /api/tvcorp/instagram/estado          -> { conectado, configurado, appId?... } (nunca devolve o segredo)
//   GET  /api/tvcorp/instagram/url?redirect=..  -> { url } (redirect do flow, com state assinado por tenant)
//   GET  /api/tvcorp/instagram/callback?code&state  -> troca o code, guarda o token de longa duração na fonte e
//                                                     redireciona de volta ao painel (sem vazar token nem code na URL)
//   POST /api/tvcorp/instagram/conectar           { feedId, token } -> valida o token e guarda (plano B / teste)
//
// O token fica no mesmo lugar de hoje: tvcorp_feeds.config.token (server/tvcorp-fontes.js renova sozinho e o painel
// recebe só "hasToken"). Aqui só escrevemos esse campo, nunca em log nem em resposta.
import express from 'express';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { config } from './config.js';
import * as T from './tenancy.js';

const { fail } = T;
const KEY = 'instagram_oauth';

/** As credenciais do app Meta (superadmin, Integrações): só { appId, appSecret } no servidor, nunca ao navegador. */
export async function instagramCredenciais() {
  let saved = {};
  try { saved = JSON.parse((await getSetting(KEY)) || '{}') || {}; } catch { saved = {}; }
  return {
    appId: String(saved.appId || process.env.INSTAGRAM_APP_ID || '').trim(),
    appSecret: String(saved.appSecret || process.env.INSTAGRAM_APP_SECRET || '').trim(),
  };
}

const urlPublica = (req) => String(config.platform?.publicUrl || `${req.protocol}://${req.get('host')}` || '').replace(/\/+$/, '');
const redirectUri = (req, redirect) => {
  // O redirect do painel pede um caminho da casa (começa com /, sem //, sem ".."): é onde voltamos ao fim do flow.
  const rel = String(redirect || '/admin/').trim();
  const safe = rel.startsWith('/') && !rel.startsWith('//') && !rel.includes('..') ? rel : '/admin/';
  return `${urlPublica(req)}/api/tvcorp/instagram/callback?redirect=${encodeURIComponent(safe)}`;
};

/** State assinado (tenant + nonce + exp): o callback só aceita o que este servidor emitiu para aquele cliente. */
const segredo = () => config.sessionSecret || 'digitalisp-dev-sem-segredo';
function assinarState(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', segredo()).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function conferirState(state) {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) return null;
  const esperado = createHmac('sha256', segredo()).update(body).digest('base64url');
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  } catch { return null; }
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
}

async function trocarCodePorToken(code, redirectUriCompleto, creds, fetcher) {
  const form = new URLSearchParams({
    client_id: creds.appId, client_secret: creds.appSecret, grant_type: 'authorization_code',
    redirect_uri: redirectUriCompleto, code: String(code),
  });
  const r = await fetcher('https://api.instagram.com/oauth/access_token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(), timeout: 15_000,
  });
  const j = typeof r.json === 'function' ? await r.json().catch(() => null) : null;
  const curto = j?.access_token;
  if (!curto) throw fail(502, 'O Instagram não respondeu ao código. Tente de novo.');
  // curto (1 h) -> longo (60 dias): o mesmo formato que server/tvcorp-fontes.js sabe renovar sozinho.
  const lr = await fetcher(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(creds.appSecret)}&access_token=${encodeURIComponent(curto)}`, { timeout: 15_000 });
  const lj = typeof lr.json === 'function' ? await lr.json().catch(() => null) : null;
  return lj?.access_token || curto;
}

export function mountInstagramOauth(app, { needs, signedIn, ah, fetcher = null, auditar = async () => {} }) {
  const M = [signedIn, needs('tvcorp.manage')];
  const buscar = fetcher || ((url, opts) => fetch(url, opts));

  app.get('/api/tvcorp/instagram/estado', ...M, ah(async (req, res) => {
    const creds = await instagramCredenciais();
    res.set('Cache-Control', 'no-store').json({
      configurado: Boolean(creds.appId && creds.appSecret),
      appId: creds.appId || null,
      redirectUri: redirectUri(req),
    });
  }));

  app.get('/api/tvcorp/instagram/url', ...M, ah(async (req, res) => {
    const creds = await instagramCredenciais();
    if (!creds.appId || !creds.appSecret) throw fail(503, 'O "Entrar com Instagram" ainda não foi ligado: falta o app da DIGITAL ISP no Meta (o superadmin cadastra em Integrações → Instagram). Enquanto isso, vale o passo a passo do token.');
    const tenantId = Number(req.user?.tenantId);
    if (!tenantId) throw fail(403, 'Entre no painel da sua conta para conectar o Instagram.');
    const redirect = String(req.query?.redirect || '/admin/');
    const state = assinarState({ tenantId, redirect, nonce: randomBytes(12).toString('hex'), exp: Date.now() + 10 * 60_000 });
    const params = new URLSearchParams({
      client_id: creds.appId, redirect_uri: redirectUri(req, redirect), response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_content_publish', state,
    });
    res.set('Cache-Control', 'no-store').json({ url: `https://www.instagram.com/oauth/authorize?${params}` });
  }));

  app.get('/api/tvcorp/instagram/callback', ah(async (req, res) => {
    const code = String(req.query?.code || '');
    const payload = conferirState(String(req.query?.state || ''));
    const voltar = (msg) => {
      const base = redirectUri(req, req.query?.redirect || payload?.redirect || '/admin/');
      const sep = base.includes('?') ? '&' : '?';
      res.redirect(`${base}${sep}instagram=${encodeURIComponent(msg)}`);
    };
    if (!code || !payload) return voltar('erro');
    if (!payload.exp || Date.now() > Number(payload.exp)) return voltar('expirado');
    const creds = await instagramCredenciais();
    if (!creds.appId || !creds.appSecret) return voltar('nao-configurado');
    let token;
    try { token = await trocarCodePorToken(code, redirectUri(req, payload.redirect), creds, buscar); }
    catch { return voltar('erro'); }
    if (!/^[A-Za-z0-9_.|-]{40,600}$/.test(token)) return voltar('erro');
    // guarda na fonte Instagram da conta (a primeira ligada dela); sem fonte, cria a de rascunho pronta para editar
    const tenantId = Number(payload.tenantId);
    const row = await db.get("SELECT id, config FROM tvcorp_feeds WHERE tenant_id = ? AND kind = 'rss' ORDER BY id LIMIT 1", [tenantId]);
    const agora = Date.now();
    if (row) {
      let cfg = {}; try { cfg = JSON.parse(row.config || '{}') || {}; } catch { cfg = {}; }
      cfg = { ...cfg, source: 'instagram', token, credit: cfg.credit || 'Instagram' };
      await db.run('UPDATE tvcorp_feeds SET config = ?, updated_at = ? WHERE id = ?', [JSON.stringify(cfg), agora, row.id]);
    } else {
      await db.insert('INSERT INTO tvcorp_feeds(tenant_id,kind,name,refresh_min,enabled,config,cache,fetched_at,tried_at,last_error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        [tenantId, 'rss', 'Instagram da empresa', 60, 1, JSON.stringify({ source: 'instagram', token, credit: 'Instagram', secondsEach: 12 }), null, null, null, null, agora, agora]);
    }
    await auditar({ userId: null, username: 'instagram', action: 'Instagram conectado em um clique', detail: `tenant ${tenantId}`, status: 200, ip: req.ip, tenantId }).catch(() => {});
    return voltar('ok');
  }));

  app.post('/api/tvcorp/instagram/conectar', ...M, ah(async (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!/^[A-Za-z0-9_.|-]{40,600}$/.test(token)) throw fail(400, 'Cole o token de acesso do Instagram (40 a 600 caracteres).');
    const tenantId = Number(req.user?.tenantId);
    if (!tenantId) throw fail(403, 'Entre no painel da sua conta.');
    const feedId = Number(req.body?.feedId);
    const credit = String(req.body?.credit || 'Instagram').trim().slice(0, 60) || 'Instagram';
    const agora = Date.now();
    if (feedId) {
      const row = await db.get('SELECT id FROM tvcorp_feeds WHERE id = ? AND tenant_id = ?', [feedId, tenantId]);
      if (!row) throw fail(404, 'Fonte não encontrada.');
      let cfg = {}; try { cfg = JSON.parse((await db.get('SELECT config FROM tvcorp_feeds WHERE id = ?', [feedId]))?.config || '{}') || {}; } catch { cfg = {}; }
      await db.run('UPDATE tvcorp_feeds SET config = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...cfg, source: 'instagram', token, credit }), agora, feedId]);
      return res.json({ ok: true, feedId });
    }
    const id = await db.insert('INSERT INTO tvcorp_feeds(tenant_id,kind,name,refresh_min,enabled,config,cache,fetched_at,tried_at,last_error,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      [tenantId, 'rss', 'Instagram da empresa', 60, 1, JSON.stringify({ source: 'instagram', token, credit, secondsEach: 12 }), null, null, null, null, agora, agora]);
    return res.status(201).json({ ok: true, feedId: id });
  }));

  // superadmin: credenciais do app Meta (nunca devolvem o segredo — só "configurado" e o App ID público)
  app.get('/api/platform/integracoes/instagram', signedIn, needs('platform.settings'), ah(async (_req, res) => {
    const creds = await instagramCredenciais();
    res.set('Cache-Control', 'no-store').json({ configurado: Boolean(creds.appId && creds.appSecret), appId: creds.appId || null });
  }));
  app.put('/api/platform/integracoes/instagram', signedIn, needs('platform.settings'), ah(async (req, res) => {
    const cur = await instagramCredenciais();
    const appId = String(req.body?.appId ?? cur.appId).trim().slice(0, 80);
    const appSecret = String(req.body?.appSecret ?? cur.appSecret).trim().slice(0, 200);
    await setSetting(KEY, JSON.stringify({ appId, appSecret }));
    res.set('Cache-Control', 'no-store').json({ configurado: Boolean(appId && appSecret), appId: appId || null });
  }));
}

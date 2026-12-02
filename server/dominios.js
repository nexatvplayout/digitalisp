// DIGITAL ISP · domínio próprio (white-label): a revenda (ou o cliente final dela) abre o painel e a entrada com a marca dela
// no endereço dela, ex.: telas.provedor.com.br.
//
// Domínios automáticos: todo domínio novo vai para a CONTA CENTRAL da DIGITAL ISP no Cloudflare (server/cloudflare-central.js).
// O sistema cria (ou acha) a zona do domínio, cria os registros que apontam para este servidor (A/AAAA e o CNAME do www) e a
// tela mostra os 2 nameservers que o cliente troca no registro.br. Quando a zona fica ativa, o domínio é verificado e o Caddy
// do servidor emite o certificado sozinho (on-demand TLS, perguntando ao caddyAsk abaixo, numa porta só do loopback).
// O gêmeo www é a MESMA linha (include_www = 1): cadastrar www.x.com vira x.com com o www.
//
// Superadmin (Integrações → Cloudflare): Account ID, token (cifrado com SESSION_SECRET, nunca volta ao navegador: só os 4
// últimos caracteres), proxy (padrão: desligado) e o IPv4/IPv6 do servidor; reserva nas variáveis CLOUDFLARE_API_TOKEN,
// CLOUDFLARE_ACCOUNT_ID, SERVER_IPV4 e SERVER_IPV6. Sem a integração, o domínio fica "aguardando a plataforma".
// Linhas antigas (modo 'cloudflare-saas' ou 'manual') continuam aparecendo e podem ser excluídas.
//
// GET    /api/dominios                         os domínios da conta (a revenda vê também os dos clientes dela)
// POST   /api/dominios                         { hostname, tenantId? (um cliente da revenda) }
// POST   /api/dominios/:id/verificar           refaz as etapas pendentes e confere a zona e o https
// POST   /api/dominios/:id/substituir          { confirmar: true } troca os registros em conflito (guarda os originais)
// GET    /api/dominios/:id/exclusao            antes de excluir: o que sai da Cloudflare e se o domínio ainda usa os nameservers
// DELETE /api/dominios/:id                     sai do cadastro E da Cloudflare (o ?cloudflare= antigo é ignorado); o que falhar
//                                              na Cloudflare vai para a fila de remoções pendentes (settings 'cf_remocoes_pendentes')
// PUT    /api/dominios/:id/principal           { on } o endereço principal da conta (os links que o sistema gera para ela)
// GET|PUT /api/platform/integracoes/cloudflare  · POST …/cloudflare/testar
import express from 'express';
import http from 'node:http';
import net from 'node:net';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { config } from './config.js';
import { invalidateHosts, hostTenantId } from './domains.js';
import * as T from './tenancy.js';
import { contaOf, clientesDe } from './contas.js';
import { hostPrincipal, principalEscolhido, definirPrincipal } from './marca-contas.js';
import * as CF from './cloudflare-central.js';

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, expose: true, ...extra }); // expose: a mensagem vale também num 5xx
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const CFG_KEY = 'cf_central';
const LEGADO_KEY = 'cf_saas'; // a integração antiga (Cloudflare for SaaS): só para retirar os domínios antigos
const MODO = 'cloudflare-zona';
const HOST_RE = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/;
const OWN = /(^|\.)digitalisp\.com\.br$/;
const TLD_PROIBIDO = /\.(local|internal|lan|test|example|invalid|localhost|home|corp|intranet)$/;
const CONTA_RE = /^[a-f0-9]{32}$/;

/* ------------------------------------------------------------------ configuração cifrada (superadmin) */
const sealKey = () => (config.sessionSecret ? createHash('sha256').update(`digitalisp-cf-token:${config.sessionSecret}`).digest() : null);
function seal(plain) {
  const k = sealKey(); if (!k) throw fail(400, 'O servidor precisa de SESSION_SECRET para guardar o token cifrado.');
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')}`;
}
function unseal(s) {
  const k = sealKey(); if (!k || typeof s !== 'string' || !s.startsWith('v1:')) return null;
  try { const b = Buffer.from(s.slice(3), 'base64'); const d = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12), { authTagLength: 16 }); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch { return null; }
}
const lerJson = async (key) => { try { return JSON.parse(await getSetting(key)) || {}; } catch { return {}; } };

/* ------------------------------------------------------------------ a fila de remoções pendentes */
// O domínio excluído sai do banco na hora; o que não deu para desfazer na Cloudflare (rede, 429, 5xx, integração fora) fica
// aqui (uma chave em settings, JSON: aditivo, sem tabela nova) e a verificação periódica tenta de novo até conseguir.
// Cada item: { id, dominio, tenantId, estado (o cf_state do domínio), criadoEm, tentativas, ultimaTentativa, ultimoErro }.
export const FILA_KEY = 'cf_remocoes_pendentes';
let travaFila = Promise.resolve();
/** Lê e regrava a fila sob uma trava (a exclusão e a varredura mexem nela). fn(lista) devolve a lista nova. */
function mexerNaFila(fn) {
  const p = travaFila.then(async () => {
    let lista; try { lista = JSON.parse(await getSetting(FILA_KEY)); } catch { lista = null; }
    if (!Array.isArray(lista)) lista = [];
    const nova = await fn(lista);
    if (Array.isArray(nova)) await setSetting(FILA_KEY, JSON.stringify(nova));
    return Array.isArray(nova) ? nova : lista;
  });
  travaFila = p.catch(() => {});
  return p;
}
export const remocoesPendentes = () => mexerNaFila(() => null);

/** A integração em uso: o que o superadmin salvou e, na falta, as variáveis de ambiente. */
async function central() {
  const c = await lerJson(CFG_KEY);
  const tokenPainel = unseal(c.token);
  const token = tokenPainel || config.cloudflare.token || '';
  return {
    salvo: c, token, tokenOrigem: tokenPainel ? 'painel' : config.cloudflare.token ? 'variavel' : '',
    accountId: c.accountId || config.cloudflare.accountId || '',
    ipv4: c.ipv4 || config.cloudflare.serverIpv4 || '', ipv6: c.ipv6 || config.cloudflare.serverIpv6 || '',
    proxied: c.proxied === true,
  };
}
const pronta = (k) => Boolean(k.token && CONTA_RE.test(k.accountId) && CF.ipValido.v4(k.ipv4));

/* ------------------------------------------------------------------ o endereço digitado */
/** Normaliza (minúsculas, sem http/caminho/porta/ponto final, sem o www) e valida. Lança 400 com o motivo. */
export function normalizarDominio(entrada) {
  let h = String(entrada || '').trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/^.*@/, '');
  if (/^\[.*\](:\d+)?$/.test(h) || net.isIP(h)) throw fail(400, 'Use um nome de domínio, não um endereço IP.');
  h = h.replace(/:\d*$/, '').replace(/\.+$/, '');
  if (net.isIP(h)) throw fail(400, 'Use um nome de domínio, não um endereço IP.');
  let includeWww = false;
  if (h.startsWith('www.') && h.split('.').length > 2) { h = h.slice(4); includeWww = true; }
  if (h === 'localhost' || h.endsWith('.localhost') || TLD_PROIBIDO.test(h)) throw fail(400, 'Esse endereço é de rede local ou de teste. Use o domínio público da sua empresa.');
  if (!HOST_RE.test(h)) throw fail(400, 'Endereço inválido. Use algo como telas.suaempresa.com.br (sem https:// e sem barra).');
  const proprios = [config.platform.host, config.platform.canonicalHost, (() => { try { return new URL(config.platform.publicUrl).hostname; } catch { return ''; } })()]
    .map((x) => String(x || '').toLowerCase().replace(/^www\./, '')).filter(Boolean);
  if (OWN.test(h) || proprios.some((p) => h === p || h.endsWith(`.${p}`))) throw fail(400, 'Use um domínio seu, não um endereço da DIGITAL ISP.');
  if (h === CF.apexRegistravel(h)) includeWww = true; // o domínio raiz leva o www junto
  return { hostname: h, includeWww };
}

/* ------------------------------------------------------------------ o que o endereço abre */
/** O caminho de entrada de um domínio verificado: a entrada com a marca da conta dona (/c/<slug>). */
export async function entradaDoDominio(tenantId) {
  const t = await T.getTenant(tenantId);
  return t ? `/c/${t.slug}` : '/admin/';
}

/**
 * O endereço principal (https://<domínio>) dos links que o sistema gera para a conta: o da própria conta e, no cliente final,
 * o da revenda dele. Só com a marca própria (o plano ou o superadmin) e o domínio ATIVO (verificado); senão null, e o link
 * segue com o endereço da plataforma.
 */
export async function urlPrincipal(tenantId) {
  const tid = Number(tenantId);
  if (!Number.isInteger(tid) || tid <= 0) return null;
  const c = await contaOf(tid).catch(() => null);
  for (const id of c?.tipo === 'cliente' && c.revendaId ? [tid, c.revendaId] : [tid]) {
    if (!(await T.hasFeature(id, 'marcaPropria').catch(() => false))) continue;
    const h = await hostPrincipal(id).catch(() => null);
    if (h) return `https://${h}`;
  }
  return null;
}

/* ------------------------------------------------------------------ Caddy on-demand TLS */
/**
 * GET /internal/caddy-ask?domain=… (só no loopback, porta CADDY_ASK_PORT): 200 se o domínio (ou o www de uma linha com o
 * www) está verificado ou é um endereço de SITE_FINAL_HOSTS; 404 senão. Só o banco (hostname é UNIQUE) e a configuração,
 * sem chamar API nenhuma.
 */
export async function caddyAsk(req, res) {
  let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch { u = null; }
  if (!u || req.method !== 'GET' || u.pathname !== '/internal/caddy-ask') { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('não encontrado'); return; }
  const d = String(u.searchParams.get('domain') || '').trim().toLowerCase().replace(/\.$/, '');
  // os endereços do site do cliente final (SITE_FINAL_HOSTS, server/site-final.js) também ganham certificado
  const ok = HOST_RE.test(d) && (config.siteFinalHosts.includes(d) || (await hostTenantId(d).catch(() => null)) != null);
  res.writeHead(ok ? 200 : 404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end(ok ? 'ok' : 'não');
}
/** Abre o "ask" em 127.0.0.1:CADDY_ASK_PORT (nunca nos testes; porta 0 desliga). */
export function abrirCaddyAsk(port = config.caddyAskPort) {
  if (!port || process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT) return null;
  const s = http.createServer((req, res) => { caddyAsk(req, res).catch(() => { try { res.writeHead(500).end(); } catch { /* já respondeu */ } }); });
  s.on('error', (e) => console.warn(`[dominios] o ask do Caddy não abriu em 127.0.0.1:${port} (${e.code || e.message})`));
  s.listen(port, '127.0.0.1');
  return s;
}

/* ------------------------------------------------------------------ rotas */
export function mountDominios(app, { needs, needsPlatform, fetch: fetchCf = globalThis.fetch, fetchDoh = globalThis.fetch, fetchHttps = globalThis.fetch, limite = { max: 20, janelaMs: 10 * 60 * 1000 }, periodico } = {}) {
  const M = needs('users.manage');
  const cfDe = (k) => CF.clienteCloudflare({ token: k.token, contaId: k.accountId, fetch: fetchCf });
  const estadoDe = (r) => { try { return CF.estadoVazio(JSON.parse(r.cf_state || '{}')); } catch { return CF.estadoVazio({}); } };

  // limite simples em memória: N operações de domínio por conta a cada janela
  const usos = new Map();
  const limitar = (tid) => {
    const agora = Date.now();
    const l = (usos.get(tid) || []).filter((t) => agora - t < limite.janelaMs);
    if (l.length >= limite.max) throw fail(429, 'Muitas operações de domínio seguidas. Aguarde alguns minutos e tente de novo.');
    l.push(agora); usos.set(tid, l);
    if (usos.size > 5000) usos.clear();
  };

  const ETAPAS = [
    ['cadastrado', 'Cadastrado'], ['zona', 'Zona criada na Cloudflare'], ['registros', 'Registros criados'],
    ['nameservers', 'Aguardando troca dos nameservers no registro.br'], ['zonaAtiva', 'Zona ativa'], ['https', 'HTTPS ativo'],
  ];
  function estadoNovo(r, st, integrada) {
    if (r.status === 'verified') return 'ativo';
    if (!integrada) return 'aguardando a plataforma';
    if (st.erro) return 'erro';
    if (st.conflitos.length) return 'conflito';
    if (!st.zonaId) return 'cadastrado';
    if (st.status !== 'active') return 'aguardando os nameservers';
    return 'conferindo';
  }
  const dto = async (r, ctx) => {
    const tid = Number(r.tenant_id);
    const t = await T.getTenant(tid);
    const principal = r.status === 'verified' && (await hostPrincipal(tid).catch(() => null)) === r.hostname;
    const base = {
      id: Number(r.id), principal, principalEscolhido: (await principalEscolhido(tid)) === Number(r.id), hostname: r.hostname,
      www: Number(r.include_www) === 1 ? `www.${r.hostname}` : null, tenantId: tid, conta: t?.name || '', status: r.status, modo: r.mode,
      lastError: r.last_error || null, verifiedAt: r.verified_at ? Number(r.verified_at) : null, createdAt: Number(r.created_at),
    };
    if (r.mode !== MODO) { // linha antiga: o que o Cloudflare for SaaS tinha devolvido
      let extra = {}; try { extra = JSON.parse((await db.get('SELECT records FROM isp_dominio_dns WHERE domain_id = ?', [r.id]))?.records || '{}'); } catch { /* sem registros */ }
      return { ...base, antigo: true, estado: r.status === 'verified' ? 'ativo' : extra.estado || 'aguardando o DNS', records: extra.records || [], etapas: [], nameservers: [], conflitos: [] };
    }
    const st = estadoDe(r);
    const ativa = st.status === 'active';
    const feito = { cadastrado: true, zona: Boolean(st.zonaId), registros: st.registrosOk, nameservers: ativa, zonaAtiva: ativa, https: r.https_status === 'ativo' };
    const detalhe = {
      zona: st.zonaId ? (st.criada ? `zona ${st.zona} na conta da DIGITAL ISP` : `a zona ${st.zona} já estava na conta da DIGITAL ISP`) : null,
      nameservers: st.nameservers.length ? st.nameservers.join(' · ') : null,
      https: r.https_status && r.https_status !== 'ativo' ? r.https_status : null,
    };
    return {
      ...base, estado: estadoNovo(r, st, ctx.integrada), zona: st.zona, zonaCriada: st.criada, zonaStatus: st.status, nameservers: st.nameservers.slice(0, 2),
      conflitos: st.conflitos.map((c) => ({ type: c.type, name: c.name, atual: c.atual, novo: c.novo == null ? '(removido)' : `${c.novoTipo !== c.type ? `${c.novoTipo} ` : ''}${c.novo}` })),
      substituidos: st.substituidos.length, httpsStatus: r.https_status || null, aviso: st.aviso, conferidoEm: st.conferidoEm,
      etapas: ETAPAS.map(([chave, nome]) => ({ chave, nome, feito: Boolean(feito[chave]), detalhe: detalhe[chave] || null })),
    };
  };
  const ctxAgora = async () => ({ integrada: pronta(await central()) });
  const contas = async (tid) => { const c = await contaOf(tid); return c.tipo === 'revenda' ? [tid, ...(await clientesDe(tid))] : [tid]; };
  const own = async (req) => {
    const r = await db.get('SELECT * FROM domains WHERE id = ?', [Number(req.params.id)]);
    if (!r || !(await contas(req.tenantId)).includes(Number(r.tenant_id))) throw fail(404, 'Domínio não encontrado.');
    return r;
  };
  const linha = (id) => db.get('SELECT * FROM domains WHERE id = ?', [Number(id)]);
  /** Os outros domínios (do fluxo novo) na mesma zona. */
  const outrosNaZona = async (id, zonaId) => (zonaId ? (await db.all('SELECT id, hostname, cf_state FROM domains WHERE id <> ? AND cf_zone_id = ? AND mode = ?', [Number(id), String(zonaId), MODO])).map((x) => ({ id: Number(x.id), hostname: String(x.hostname), st: estadoDe(x) })) : []);
  /** Tira do estado o que outro domínio cadastrado usa agora na mesma zona (registros, nomes e proxies): isso nunca é desfeito. */
  const semOsDeOutros = (st, outros) => {
    if (!outros.length) return st;
    const ids = new Set(); const nomes = new Set();
    for (const o of outros) {
      nomes.add(o.hostname); nomes.add(`www.${o.hostname}`);
      for (const c of o.st.criados) { ids.add(String(c.id)); nomes.add(String(c.name).toLowerCase()); }
      for (const pid of o.st.proxiesDesligados) ids.add(String(pid));
    }
    return {
      ...st,
      criados: st.criados.filter((c) => !ids.has(String(c.id)) && !nomes.has(String(c.name).toLowerCase())),
      substituidos: st.substituidos.filter((s) => !nomes.has(String(s.original?.name || '').toLowerCase().replace(/\.$/, ''))),
      proxiesDesligados: st.proxiesDesligados.filter((pid) => !ids.has(String(pid))),
    };
  };
  /**
   * Desfaz na Cloudflare o que o sistema fez para um domínio (o da linha idLinha, ou 0 para um item da fila). A zona criada
   * pelo sistema sai inteira quando nenhum outro domínio cadastrado a usa; senão, saem só os registros marcados.
   */
  async function desfazerNaCloudflare(k, estado, idLinha) {
    const st = CF.estadoVazio(estado);
    const outros = await outrosNaZona(idLinha, st.zonaId);
    return CF.removerDominio(cfDe(k), semOsDeOutros(st, outros), { zonaCompartilhada: outros.length > 0 });
  }
  /** A fila de remoções pendentes: tenta cada item de novo; o que deu certo (ou já não estava: 404) sai da fila. */
  async function processarFila() {
    const lista = await remocoesPendentes();
    if (!lista.length) return 0;
    const k = await central();
    if (!k.token) return 0;
    let feitos = 0;
    for (const item of lista) {
      let erroMsg = null; let esperar = false;
      try { await desfazerNaCloudflare(k, item.estado, 0); feitos++; }
      catch (e) { erroMsg = String(e?.message || 'Falha no Cloudflare.').slice(0, 300); esperar = e?.statusCf === 429; }
      await mexerNaFila((l) => (erroMsg == null ? l.filter((x) => x.id !== item.id)
        : l.map((x) => (x.id === item.id ? { ...x, tentativas: (Number(x.tentativas) || 0) + 1, ultimaTentativa: Date.now(), ultimoErro: erroMsg } : x))));
      if (erroMsg == null) console.log(`[dominios] ${item.dominio}: limpeza pendente na Cloudflare concluída`);
      if (esperar) break; // a Cloudflare pediu para esperar: o resto fica para a próxima volta
    }
    return feitos;
  }

  /** Roda as etapas na Cloudflare e grava o resultado (o domínio fica verificado quando a zona está ativa e os registros prontos). */
  async function rodarEtapas(r, { substituir = false } = {}) {
    const k = await central();
    if (!pronta(k)) { await db.run('UPDATE domains SET last_check_at = ? WHERE id = ?', [Date.now(), r.id]); return null; }
    const st = await CF.aplicarDominio(cfDe(k), estadoDe(r), {
      dominio: r.hostname, includeWww: Number(r.include_www) === 1, ipv4: k.ipv4, ipv6: k.ipv6, proxied: k.proxied, substituir,
      // a zona de um domínio excluído que ainda está na fila de remoções também é "do sistema"
      zonaCriadaPorOutro: async (zid) => (await outrosNaZona(r.id, zid)).some((o) => o.st.criada)
        || (await remocoesPendentes()).some((p) => p?.estado?.criada && String(p.estado.zonaId) === String(zid)),
    });
    const pronto = !st.erro && st.status === 'active' && st.registrosOk;
    const status = st.erro ? r.status : pronto ? 'verified' : 'pending'; // erro passageiro não derruba um domínio ativo
    let https = r.https_status || null;
    if (status === 'verified' && !st.erro) https = await CF.testarHttps(r.hostname, fetchHttps);
    else if (status !== 'verified') https = null;
    const erroStatus = st.erroStatus; delete st.erroStatus;
    await db.run('UPDATE domains SET cf_state = ?, status = ?, verified_at = ?, last_check_at = ?, last_error = ?, cf_zone_id = ?, cf_status = ?, name_servers = ?, https_status = ?, mode = ? WHERE id = ?',
      [JSON.stringify(st), status, status === 'verified' ? Number(r.verified_at) || Date.now() : null, Date.now(), st.erro, st.zonaId, st.status, JSON.stringify(st.nameservers), https, MODO, r.id]);
    invalidateHosts();
    return { st, erroStatus };
  }

  app.get('/api/dominios', M, ah(async (req, res) => {
    const ids = await contas(req.tenantId);
    const rows = await db.all(`SELECT * FROM domains WHERE tenant_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
    const ctx = await ctxAgora();
    const pode = await T.hasFeature(req.tenantId, 'marcaPropria');
    res.set('Cache-Control', 'no-store').json({ domains: await Promise.all(rows.map((r) => dto(r, ctx))), integrado: ctx.integrada, pode });
  }));
  app.post('/api/dominios', M, express.json({ limit: '4kb' }), ah(async (req, res) => {
    if (!(await T.hasFeature(req.tenantId, 'marcaPropria'))) throw fail(402, 'O domínio próprio faz parte do módulo "Marca própria". Peça a liberação no seu plano.');
    const { hostname, includeWww } = normalizarDominio(req.body?.hostname);
    const alvo = req.body?.tenantId ? Number(req.body.tenantId) : Number(req.tenantId);
    if (!(await contas(req.tenantId)).includes(alvo)) throw fail(404, 'Conta não encontrada.');
    // duplicado, inclusive o gêmeo (x.com quando já existe www.x.com, e vice-versa)
    if (await db.get('SELECT id FROM domains WHERE hostname IN (?, ?)', [hostname, `www.${hostname}`])) throw fail(409, 'Esse endereço já está cadastrado.');
    if (Number((await db.get('SELECT COUNT(*) AS n FROM domains WHERE tenant_id = ?', [alvo])).n) >= 5) throw fail(400, 'No máximo 5 domínios por conta.');
    limitar(Number(req.tenantId));
    const id = await db.insert('INSERT INTO domains(tenant_id, hostname, kind, status, verify_token, created_at, mode, include_www, created_by, cf_state) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [alvo, hostname, 'panel', 'pending', randomBytes(12).toString('hex'), Date.now(), MODO, includeWww ? 1 : 0, req.user?.id != null ? Number(req.user.id) : null, JSON.stringify(CF.estadoVazio({}))]);
    await rodarEtapas(await linha(id));
    res.locals.audit = `domínio ${hostname}${includeWww ? ' (com www)' : ''} cadastrado para a conta #${alvo}`;
    res.status(201).json(await dto(await linha(id), await ctxAgora()));
  }));
  app.post('/api/dominios/:id/verificar', M, ah(async (req, res) => {
    const r = await own(req);
    if (r.mode !== MODO && r.status === 'verified') return res.json(await dto(r, await ctxAgora())); // antigo e ativo: fica como está
    limitar(Number(req.tenantId));
    await rodarEtapas(r);
    res.json(await dto(await linha(r.id), await ctxAgora()));
  }));
  app.post('/api/dominios/:id/substituir', M, express.json({ limit: '1kb' }), ah(async (req, res) => {
    const r = await own(req);
    if (req.body?.confirmar !== true) throw fail(400, 'Confirme a substituição dos registros (confirmar: true).');
    if (!pronta(await central())) throw fail(503, 'A integração da DIGITAL ISP com o Cloudflare ainda não está configurada.');
    limitar(Number(req.tenantId));
    const out = await rodarEtapas(r, { substituir: true });
    res.locals.audit = `domínio ${r.hostname}: registros em conflito substituídos`;
    if (out?.st?.erro) throw fail(out.erroStatus || 502, out.st.erro);
    res.json(await dto(await linha(r.id), await ctxAgora()));
  }));
  // o endereço principal: a conta com a marca própria escolhe qual domínio ATIVO vai nos links (o do cliente final, o do
  // totem, do guichê e das salas da senha); sem escolha, vale o ativo mais antigo
  app.put('/api/dominios/:id/principal', M, express.json({ limit: '1kb' }), ah(async (req, res) => {
    const r = await own(req);
    if (!(await T.hasFeature(Number(r.tenant_id), 'marcaPropria'))) throw fail(402, 'O endereço principal faz parte do módulo "Marca própria". Peça a liberação no seu plano.');
    const on = req.body?.on !== false;
    if (on && r.status !== 'verified') throw fail(409, 'Só um domínio ativo pode ser o principal. Termine o DNS e clique em "Verificar agora".');
    if (on) await definirPrincipal(Number(r.tenant_id), Number(r.id));
    else if ((await principalEscolhido(Number(r.tenant_id))) === Number(r.id)) await definirPrincipal(Number(r.tenant_id), null);
    res.locals.audit = on ? `domínio ${r.hostname} é o endereço principal da conta #${r.tenant_id}` : `domínio ${r.hostname} deixou de ser o principal`;
    res.json(await dto(await linha(r.id), await ctxAgora()));
  }));
  // antes de excluir (só leitura, não conta no limite): o que vai sair da Cloudflare e, quando a zona inteira sai, se o
  // domínio ainda usa os nameservers dela (DoH; só para avisar, nunca trava: sem resposta, delegado = null)
  app.get('/api/dominios/:id/exclusao', M, ah(async (req, res) => {
    const r = await own(req);
    const st = r.mode === MODO ? estadoDe(r) : CF.estadoVazio({});
    const outros = st.zonaId ? await outrosNaZona(r.id, st.zonaId) : [];
    const apagaZona = Boolean(st.zonaId && st.criada && !outros.length);
    const delegado = apagaZona ? await CF.aindaDelegada(st.zona, st.nameservers, fetchDoh).catch(() => null) : null;
    res.set('Cache-Control', 'no-store').json({ zona: st.zona, apagaZona, soRegistros: Boolean(st.zonaId && !apagaZona), delegado, nameserversOriginais: st.nameserversOriginais.slice(0, 4) });
  }));
  // a exclusão sempre tira também da Cloudflare (o ?cloudflare= antigo é ignorado). O domínio sai do banco mesmo que a
  // Cloudflare falhe agora: o que faltou vai para a fila de remoções pendentes e a verificação periódica conclui depois.
  app.delete('/api/dominios/:id', M, ah(async (req, res) => {
    if (!(await linha(req.params.id))) return res.json({ ok: true, jaRemovido: true }); // repetir a exclusão não é erro
    const r = await own(req);
    limitar(Number(req.tenantId));
    let cloudflare = null; let pendente = false;
    if (r.mode === MODO) {
      const st = estadoDe(r);
      if (st.zonaId) {
        try { cloudflare = await desfazerNaCloudflare(await central(), st, r.id); }
        catch (e) {
          pendente = true;
          const ultimoErro = String(e?.message || 'Falha no Cloudflare.').slice(0, 300);
          await mexerNaFila((l) => [...l, { id: randomBytes(8).toString('hex'), dominio: r.hostname, tenantId: Number(r.tenant_id), estado: st, criadoEm: Date.now(), tentativas: 1, ultimaTentativa: Date.now(), ultimoErro }]);
          console.warn(`[dominios] ${r.hostname}: a limpeza na Cloudflare ficou na fila (${ultimoErro})`);
        }
      }
    } else if (r.cf_id) { // linha antiga do Cloudflare for SaaS: retira o custom hostname, como antes
      const c = await lerJson(LEGADO_KEY); const token = unseal(c.token);
      if (c.zoneId && token) await CF.clienteCloudflare({ token, fetch: fetchCf }).chamar('DELETE', `/zones/${c.zoneId}/custom_hostnames/${r.cf_id}`).catch(() => null);
    }
    await db.run('DELETE FROM isp_dominio_dns WHERE domain_id = ?', [r.id]);
    await db.run('DELETE FROM domains WHERE id = ?', [r.id]);
    if ((await principalEscolhido(Number(r.tenant_id))) === Number(r.id)) await definirPrincipal(Number(r.tenant_id), null);
    invalidateHosts();
    res.locals.audit = `domínio ${r.hostname} retirado${pendente ? ' (a limpeza na Cloudflare ficou na fila de pendentes)' : ''}`;
    res.json({ ok: true, cloudflare, pendente });
  }));

  /* superadmin: a conta central do Cloudflare */
  const V = needsPlatform('platform.view'); const S = needsPlatform('platform.settings');
  app.get('/api/platform/integracoes/cloudflare', V, ah(async (_req, res) => {
    const k = await central(); const c = k.salvo;
    const total = Number((await db.get('SELECT COUNT(*) AS n FROM domains')).n);
    const fila = await remocoesPendentes();
    res.set('Cache-Control', 'no-store').json({
      accountId: c.accountId || '', accountReserva: Boolean(config.cloudflare.accountId),
      tokenSet: Boolean(k.token), tokenFim: k.token ? k.token.slice(-4) : '', tokenOrigem: k.tokenOrigem,
      tokenReadable: c.token ? unseal(c.token) != null : null, canSeal: Boolean(sealKey()),
      proxied: k.proxied, ipv4: c.ipv4 || '', ipv6: c.ipv6 || '', ipv4Reserva: config.cloudflare.serverIpv4 || '', ipv6Reserva: config.cloudflare.serverIpv6 || '',
      pronta: pronta(k), dominios: total,
      remocoesPendentes: fila.length, // a fila de remoções pendentes na Cloudflare (o nome, as tentativas e o último erro)
      remocoesPendentesLista: fila.slice(0, 20).map((p) => ({ dominio: String(p.dominio || ''), tentativas: Number(p.tentativas) || 0, ultimoErro: p.ultimoErro || null })),
    });
  }));
  app.put('/api/platform/integracoes/cloudflare', S, express.json({ limit: '4kb' }), ah(async (req, res) => {
    const c = await lerJson(CFG_KEY); const b = req.body || {};
    const accountId = b.accountId === undefined ? c.accountId || '' : String(b.accountId || '').trim().toLowerCase();
    if (accountId && !CONTA_RE.test(accountId)) throw fail(400, 'Account ID: 32 letras e números (Cloudflare → a conta → coluna da direita, "Account ID").');
    const ipv4 = b.ipv4 === undefined ? c.ipv4 || '' : String(b.ipv4 || '').trim();
    if (ipv4 && !CF.ipValido.v4(ipv4)) throw fail(400, 'IPv4 do servidor inválido (ex.: 203.0.113.10).');
    const ipv6 = b.ipv6 === undefined ? c.ipv6 || '' : String(b.ipv6 || '').trim().toLowerCase();
    if (ipv6 && !CF.ipValido.v6(ipv6)) throw fail(400, 'IPv6 do servidor inválido (ex.: 2001:db8::10).');
    const proxied = b.proxied === undefined ? c.proxied === true : b.proxied === true;
    let token = c.token;
    if (b.token === null || b.token === '') token = undefined;
    else if (b.token !== undefined) { const t = String(b.token).trim(); if (!/^[\x21-\x7e]{20,200}$/.test(t)) throw fail(400, 'Token inválido.'); token = seal(t); }
    await setSetting(CFG_KEY, JSON.stringify({ accountId, ipv4, ipv6, proxied, ...(token ? { token } : {}), updatedAt: Date.now() }));
    res.locals.audit = `integrações: cloudflare (conta ${accountId ? 'definida' : 'vazia'}, token ${token ? 'definido' : 'vazio'}, proxy ${proxied ? 'ligado' : 'desligado'})`;
    res.json({ ok: true });
  }));
  app.post('/api/platform/integracoes/cloudflare/testar', V, ah(async (_req, res) => {
    const k = await central();
    if (!k.token) return res.json({ ok: false, message: 'Falta o token da API do Cloudflare.' });
    if (!CONTA_RE.test(k.accountId)) return res.json({ ok: false, message: 'Falta o Account ID (32 letras e números).' });
    const cf = cfDe(k);
    try {
      const { conta } = await CF.testarConexao(cf);
      const ip = CF.ipValido.v4(k.ipv4) ? '' : ' Falta o IPv4 do servidor: sem ele os registros não são criados.';
      res.json({ ok: !ip, message: `Token ativo e conta "${conta}" acessível.${ip}` });
    } catch (e) { res.json({ ok: false, message: cf.semToken(e.message) }); }
  }));

  /* verificação periódica leve: a cada 10 min, a fila de remoções pendentes e os domínios ainda não ativos (ou sem https), um por vez */
  let rodando = false;
  async function varrer() {
    if (rodando) return 0;
    rodando = true;
    let n = 0;
    try {
      await processarFila().catch((e) => console.warn(`[dominios] fila de remoções: ${e.message}`));
      if (!pronta(await central())) return 0;
      const rows = await db.all("SELECT * FROM domains WHERE mode = ? AND (status <> 'verified' OR https_status IS NULL OR https_status <> 'ativo') ORDER BY last_check_at", [MODO]);
      for (const r of rows) { await rodarEtapas(r).catch((e) => console.warn(`[dominios] ${r.hostname}: ${e.message}`)); n++; }
    } finally { rodando = false; }
    return n;
  }
  if (periodico ?? (process.env.NODE_ENV !== 'test' && !process.env.NODE_TEST_CONTEXT)) setInterval(() => { varrer().catch(() => {}); }, 10 * 60 * 1000).unref();
  return { varrer, processarFila };
}

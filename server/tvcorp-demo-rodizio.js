// DIGITAL ISP · o rodízio de DEMONSTRAÇÃO (aba Telas, botão "DEMONSTRAÇÃO", só nas contas com a demonstração ligada:
// server/demo-contas.js). Ligado, as telas escolhidas (ou todas) trocam de layout sozinhas, na ordem da lista, a cada
// intervalo. O servidor escolhe o layout pela hora (sem tarefa em segundo plano): a TV percebe a troca no sinal de vida.
// Guardado numa configuração por conta, sem mexer em tabela.
import { randomBytes } from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { demoLigada } from './demo-contas.js';

export const RODIZIO_MIN_S = 10;
export const RODIZIO_MAX_S = 3600;
const key = (t) => `tvcorp.demo.rodizio.${Number(t)}`;
const cache = new Map();

const ids = (v, max) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);

/** O rodízio limpo: { on, seconds, layoutIds, devices (vazio = todas as telas), startedAt }. */
export function limparRodizio(v = {}, t = Date.now()) {
  const s = Math.round(Number(v.seconds));
  return {
    on: Boolean(v.on),
    seconds: Number.isFinite(s) ? Math.min(RODIZIO_MAX_S, Math.max(RODIZIO_MIN_S, s)) : 30,
    layoutIds: ids(v.layoutIds, 300),
    devices: ids(v.devices, 2000),
    startedAt: Number.isFinite(Number(v.startedAt)) && Number(v.startedAt) > 0 ? Number(v.startedAt) : t,
  };
}

export async function lerRodizio(tenantId) {
  const t = Number(tenantId);
  if (cache.has(t)) return cache.get(t);
  let v = null; try { v = JSON.parse(await getSetting(key(t), 'null')); } catch { /* nada guardado */ }
  const r = limparRodizio(v || { on: false });
  cache.set(t, r);
  return r;
}

export async function salvarRodizio(tenantId, body, t = Date.now()) {
  const r = limparRodizio({ ...body, startedAt: t }, t); // ligar (ou mudar) recomeça do primeiro layout
  if (r.on && r.layoutIds.length < 2) { const e = new Error('Escolha pelo menos 2 layouts para o rodízio.'); e.status = 400; throw e; }
  await setSetting(key(tenantId), JSON.stringify(r));
  cache.set(Number(tenantId), r);
  return r;
}

/** O layout que a tela mostra agora no rodízio ({ layoutId, pos }), ou null (desligado ou tela fora do rodízio). */
export async function layoutDoRodizio(tenantId, deviceId, t = Date.now(), existe = () => true) {
  const r = await lerRodizio(tenantId);
  if (!r.on || r.layoutIds.length < 1) return null;
  if (r.devices.length && !r.devices.includes(Number(deviceId))) return null;
  if (!(await demoLigada(tenantId))) return null;
  const lista = r.layoutIds.filter(existe); // um layout apagado sai da roda
  if (!lista.length) return null;
  const pos = Math.floor(Math.max(0, t - r.startedAt) / (r.seconds * 1000)) % lista.length;
  return { layoutId: lista[pos], pos };
}

/* ------------------------------------------------------------------ o LINK PÚBLICO da demonstração
   Um endereço (/demo/<token>) que a conta manda a qualquer pessoa: abre a demonstração em tela cheia no computador ou no
   celular, sem login. Um token por conta, guardado na configuração `tvcorp.demo.link.<conta>` = { token, on, criadoEm }.
   Gerar um novo troca o token (o antigo para de abrir); desligar guarda on = false. */
const linkKey = (t) => `tvcorp.demo.link.${Number(t)}`;
const LINK_PREFIXO = 'tvcorp.demo.link.';
export const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const novoToken = () => randomBytes(24).toString('base64url'); // 24 bytes = 32 caracteres
let porToken = null; // token -> conta (os links ligados), refeito a cada mudança e a cada minuto
let porTokenEm = 0;

async function mapaDosTokens(t = Date.now()) {
  if (porToken && t - porTokenEm < 60_000) return porToken;
  const m = new Map();
  for (const r of await db.all('SELECT key, value FROM settings WHERE key LIKE ?', [`${LINK_PREFIXO}%`])) {
    const tid = Number(String(r.key).slice(LINK_PREFIXO.length));
    let v = null; try { v = JSON.parse(r.value); } catch { /* estragado: ignora */ }
    if (Number.isInteger(tid) && tid > 0 && v?.on && TOKEN_RE.test(String(v.token || ''))) m.set(v.token, tid);
  }
  porToken = m; porTokenEm = t;
  return m;
}
const esquecerTokens = () => { porToken = null; };

/** O link da conta: { on, token, criadoEm }. Na primeira vez, cria (ligado). */
export async function lerLink(tenantId, t = Date.now()) {
  let v = null; try { v = JSON.parse(await getSetting(linkKey(tenantId), 'null')); } catch { /* nada guardado */ }
  if (v && TOKEN_RE.test(String(v.token || ''))) return { on: Boolean(v.on), token: v.token, criadoEm: Number(v.criadoEm) || null };
  return novoLink(tenantId, t);
}
/** Gera um token novo (e liga o link): o antigo deixa de abrir na hora. */
export async function novoLink(tenantId, t = Date.now()) {
  const v = { on: true, token: novoToken(), criadoEm: t };
  await setSetting(linkKey(tenantId), JSON.stringify(v));
  esquecerTokens();
  return v;
}
/** Desliga o link (o endereço para de abrir; Gerar novo link liga de novo, com outro endereço). */
export async function desligarLink(tenantId) {
  const v = await lerLink(tenantId);
  const r = { ...v, on: false };
  await setSetting(linkKey(tenantId), JSON.stringify(r));
  esquecerTokens();
  return r;
}
/** A conta do token (só link ligado), ou null. */
export async function contaDoLink(token, t = Date.now()) {
  const k = String(token || '');
  if (!TOKEN_RE.test(k)) return null;
  return (await mapaDosTokens(t)).get(k) ?? null;
}

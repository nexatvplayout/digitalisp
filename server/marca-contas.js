// Marca própria por conta (DIGITAL ISP, white-label): o superadmin liga, conta por conta, o módulo "Marca própria" (o logo
// da conta no painel e o domínio dela nos links), mesmo que o plano não traga o módulo. O cliente final de uma revenda
// ligada herda a marca da revenda. A lista das contas ligadas e o domínio principal escolhido por cada uma ficam em
// configurações, sem mexer em tabela (só acrescenta).
import { db, getSetting, setSetting } from './db.js';

const KEY = 'marca.contas';
const KEY_PRINCIPAL = 'dominios.principal'; // { "<tenantId>": <id do domínio> }
let cache = null;

/** Os ids das contas com a marca própria ligada pelo superadmin. */
export async function contasComMarca() {
  if (cache) return cache;
  let ids = [];
  try { const v = JSON.parse(await getSetting(KEY, '[]')); if (Array.isArray(v)) ids = v.map(Number).filter((n) => Number.isInteger(n) && n > 0); } catch { /* lista vazia */ }
  cache = new Set(ids);
  return cache;
}
/** A própria conta está na lista? */
export const marcaLigada = async (tenantId) => (await contasComMarca()).has(Number(tenantId));

/** A conta está na lista, ou é cliente final de uma revenda que está (herda a marca da revenda). */
export async function marcaLigadaPara(tenantId) {
  const s = await contasComMarca();
  if (!s.size) return false;
  if (s.has(Number(tenantId))) return true;
  const r = await db.get("SELECT revenda_id FROM isp_conta WHERE tenant_id = ? AND tipo = 'cliente'", [Number(tenantId)]).catch(() => null);
  return Boolean(r?.revenda_id != null && s.has(Number(r.revenda_id)));
}

/** Liga (true) ou desliga (false) a marca própria de uma conta. */
export async function ligarMarca(tenantId, on) {
  const s = new Set(await contasComMarca());
  if (on) s.add(Number(tenantId)); else s.delete(Number(tenantId));
  await setSetting(KEY, JSON.stringify([...s].sort((a, b) => a - b)));
  cache = s;
}

/* ------------------------------------------------------------------ o domínio principal de cada conta */
async function principais() {
  try { const v = JSON.parse(await getSetting(KEY_PRINCIPAL, '{}')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
/** O id do domínio escolhido como principal pela conta (ou null: vale o ativo mais antigo). */
export const principalEscolhido = async (tenantId) => { const id = Number((await principais())[String(Number(tenantId))]); return Number.isInteger(id) && id > 0 ? id : null; };
/** Grava (ou limpa, com null) o domínio principal da conta. */
export async function definirPrincipal(tenantId, domainId) {
  const p = await principais();
  if (domainId) p[String(Number(tenantId))] = Number(domainId); else delete p[String(Number(tenantId))];
  await setSetting(KEY_PRINCIPAL, JSON.stringify(p));
}

/**
 * O endereço principal ATIVO da própria conta (o hostname), sem olhar o módulo: o escolhido, se ainda estiver ativo; senão
 * o domínio ativo mais antigo. Sem domínio ativo: null.
 */
export async function hostPrincipal(tenantId) {
  const tid = Number(tenantId);
  const esc = await principalEscolhido(tid);
  if (esc) {
    const r = await db.get("SELECT hostname FROM domains WHERE id = ? AND tenant_id = ? AND status = 'verified'", [esc, tid]);
    if (r) return r.hostname;
  }
  const r = await db.get("SELECT hostname FROM domains WHERE tenant_id = ? AND status = 'verified' ORDER BY id LIMIT 1", [tid]);
  return r?.hostname || null;
}

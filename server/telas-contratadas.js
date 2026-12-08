// As TELAS CONTRATADAS por conta (07/12): no plano por tela (o de 1 tela, R$ 100 cada), a pessoa escolhe quantas telas quer
// na assinatura pelo site, e esse número vale no lugar do limite de telas do plano (tenancy.effectivePlan). Fica numa
// configuração ({ "<tenantId>": telas }), sem mexer em tabela, como a marca própria (server/marca-contas.js).
import { getSetting, setSetting } from './db.js';

const KEY = 'contas.telas';
export const TELAS_MAX = 100;
let cache = null;

async function mapa() {
  if (cache) return cache;
  let o = {};
  try { const v = JSON.parse(await getSetting(KEY, '{}')); if (v && typeof v === 'object' && !Array.isArray(v)) o = v; } catch { /* vazio */ }
  cache = new Map(Object.entries(o).map(([k, n]) => [Number(k), Number(n)]).filter(([k, n]) => k > 0 && Number.isInteger(n) && n > 0));
  return cache;
}

/** As telas contratadas da conta, ou null (vale o limite do plano). */
export async function telasContratadas(tenantId) { return (await mapa()).get(Number(tenantId)) ?? null; }

/** Grava (1 a TELAS_MAX) ou tira (null) as telas contratadas da conta. */
export async function setTelasContratadas(tenantId, telas) {
  const m = new Map(await mapa());
  const n = Number(telas);
  if (telas == null || telas === '') m.delete(Number(tenantId));
  else if (Number.isInteger(n) && n >= 1 && n <= TELAS_MAX) m.set(Number(tenantId), n);
  else throw Object.assign(new Error(`Telas contratadas: de 1 a ${TELAS_MAX}.`), { status: 400 });
  await setSetting(KEY, JSON.stringify(Object.fromEntries([...m].sort((a, b) => a[0] - b[0]))));
  cache = m;
}

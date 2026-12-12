// DIGITAL ISP · os SPOTS (11/12): áudios que INTERROMPEM a programação (ofertas, avisos, vinhetas). Cada spot tem a lista
// de áudios próprios (Meus áudios, server/radios.js), a regra de quando toca (a cada N minutos numa faixa do dia, ou em
// horários fixos; nos dias escolhidos), o alcance (empresa toda, unidades, grupos ou telas, como a grade) e, se quiser,
// só em alguns layouts. Na tela: signage.spots (contrato em public/shared/spots.js); a TV cala o som da programação
// (rádio, lista de músicas, vídeo, YouTube), toca os áudios em sequência e devolve o som.
//
// GET /api/spots · POST /api/spots · PUT /api/spots/:id · DELETE /api/spots/:id   (permissão tvcorp.manage)
// spotsFor(tenantId, at, blocks) -> a lista do contrato para a tela (blocks: [{ id: 's12', layoutId }] dos blocos dela)
import { db } from './db.js';
import { cleanTvcScope } from './tvcorp-core.js';
import { tvcScopeHits } from '../public/shared/tvcorp-tipos.js';
import { limparSpot, regraDoSpot, SPOT_LIMITS } from '../public/shared/spots.js';
import { faixaDe, audioDaEmpresa } from './radios.js';

const spots = new Map(); // id -> { tenantId, regra (limparSpot), scope, ativo }
const jsonOu = (t, fb) => { try { const v = JSON.parse(t); return v ?? fb; } catch { return fb; } };
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function loadSpots() {
  spots.clear();
  for (const r of await db.all('SELECT id, tenant_id, regra, scope, ativo FROM isp_spot').catch(() => [])) {
    spots.set(Number(r.id), { tenantId: Number(r.tenant_id), regra: jsonOu(r.regra, {}), scope: jsonOu(r.scope, { kind: 'all' }), ativo: Boolean(Number(r.ativo)) });
  }
}

/**
 * Os spots da tela, no formato do contrato. at: { deviceId, officeId, regionId, groupIds }; blocks: os blocos da grade que
 * a tela recebe ([{ id, layoutId }]): o spot com layouts escolhidos leva a lista dos blocos desses layouts (e não vai se
 * nenhum bloco da tela usa um deles).
 */
export function spotsFor(tenantId, at, blocks = []) {
  const out = [];
  for (const [id, s] of spots) {
    if (s.tenantId !== Number(tenantId) || !s.ativo || !tvcScopeHits(s.scope, at)) continue;
    const tracks = (s.regra.itens || []).map((a) => faixaDe(tenantId, a)).filter(Boolean);
    if (!tracks.length) continue;
    let only = null;
    if (s.regra.layouts?.length) {
      only = blocks.filter((b) => s.regra.layouts.includes(Number(b.layoutId))).map((b) => b.id);
      if (!only.length) continue;
    }
    out.push({ id: `p${id}`, name: s.regra.nome, tracks, volume: s.regra.volume || 100, ...regraDoSpot(s.regra), ...(only ? { blocks: only } : {}) });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function mountSpots(app, { needs, ah, onChange = () => {} }) {
  const M = needs('tvcorp.manage');
  const dto = (id, s) => ({ id, ...s.regra, scope: s.scope, ativo: s.ativo });
  const conferir = async (req) => {
    const regra = limparSpot(req.body || {});
    if (regra.itens.some((a) => !audioDaEmpresa(req.tenantId, a))) throw fail(400, 'Um dos áudios não foi encontrado (envie em Meus áudios).');
    if (regra.layouts.length) {
      const ok = await db.all(`SELECT id FROM tvcorp_layouts WHERE tenant_id = ? AND id IN (${regra.layouts.map(() => '?').join(',')})`, [req.tenantId, ...regra.layouts]);
      if (ok.length !== regra.layouts.length) throw fail(400, 'Um dos layouts não foi encontrado.');
    }
    const scope = cleanTvcScope(req.body?.scope || { kind: 'all' });
    return { regra, scope, ativo: regra.ativo };
  };
  const meu = (req) => {
    const id = Number(req.params.id); const s = spots.get(id);
    if (!s || s.tenantId !== Number(req.tenantId)) throw fail(404, 'Spot não encontrado.');
    return id;
  };
  app.get('/api/spots', M, (req, res) => {
    const lista = [...spots.entries()].filter(([, s]) => s.tenantId === Number(req.tenantId)).map(([id, s]) => dto(id, s));
    res.set('Cache-Control', 'no-store').json({ spots: lista.sort((a, b) => b.id - a.id), limites: SPOT_LIMITS });
  });
  app.post('/api/spots', M, ah(async (req, res) => {
    const v = await conferir(req);
    if ([...spots.values()].filter((s) => s.tenantId === Number(req.tenantId)).length >= SPOT_LIMITS.porEmpresa) throw fail(409, `A empresa já tem ${SPOT_LIMITS.porEmpresa} spots: apague os que não usa.`);
    const id = Number(await db.insert('INSERT INTO isp_spot(tenant_id, nome, regra, scope, ativo, created_at) VALUES(?,?,?,?,?,?)',
      [req.tenantId, v.regra.nome, JSON.stringify(v.regra), JSON.stringify(v.scope), v.ativo ? 1 : 0, Date.now()]));
    spots.set(id, { tenantId: Number(req.tenantId), ...v });
    onChange(req.tenantId);
    res.locals.audit = `spot criado: ${v.regra.nome}`;
    res.status(201).json(dto(id, spots.get(id)));
  }));
  app.put('/api/spots/:id', M, ah(async (req, res) => {
    const id = meu(req);
    const v = await conferir(req);
    await db.run('UPDATE isp_spot SET nome = ?, regra = ?, scope = ?, ativo = ? WHERE id = ? AND tenant_id = ?',
      [v.regra.nome, JSON.stringify(v.regra), JSON.stringify(v.scope), v.ativo ? 1 : 0, id, req.tenantId]);
    spots.set(id, { tenantId: Number(req.tenantId), ...v });
    onChange(req.tenantId);
    res.locals.audit = `spot alterado: ${v.regra.nome}${v.ativo ? '' : ' (pausado)'}`;
    res.json(dto(id, spots.get(id)));
  }));
  app.delete('/api/spots/:id', M, ah(async (req, res) => {
    const id = meu(req);
    const nome = spots.get(id).regra.nome;
    await db.run('DELETE FROM isp_spot WHERE id = ? AND tenant_id = ?', [id, req.tenantId]);
    spots.delete(id);
    onChange(req.tenantId);
    res.locals.audit = `spot apagado: ${nome}`;
    res.json({ ok: true });
  }));
}

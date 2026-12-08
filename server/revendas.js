// Superadmin do DIGITAL ISP: os dados completos da revenda, o mapa do Brasil (revendas, clientes finais e telas) e as
// cobranças da plataforma para as revendas (faturas mensais, pelo sistema ou por fora). Montado em /api/platform.
//
// Cobrança: "fora" = a plataforma lança a fatura e registra o pagamento à mão (Pix, transferência, boleto de outro banco);
// "sistema" = a fatura sai com boleto, Pix e cartão pelo Asaas (server/asaas.js): gateway_id é o id da cobrança no Asaas e
// link, a fatura do Asaas; o webhook dá a baixa sozinho (paga, cancelada, estornada). Sem o Asaas configurado, ou se ele
// recusar, a fatura fica "fora" e o motivo volta na resposta (asaasErro).
import { db } from './db.js';
import * as T from './tenancy.js';
import { cleanBrPlace } from './br-places.js';
import { geocode } from './web/fontes.js';
import { onlyDigits, validCpf } from '../public/shared/br-docs.js';
import * as ASAAS from './asaas.js'; // boleto, Pix e cartão das faturas "pelo sistema"

const { fail } = T;
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v) => (v == null || v === '' ? null : Number(v));
const ONLINE_MS = 2 * 60_000; // a tela manda sinal de vida a cada 30 s: 2 min sem sinal = fora do ar
const UF_NOME = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo',
  GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba',
  PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul',
  RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};

/* ------------------------------------------------------------------ dados da revenda */
export const extrasDto = (r) => ({
  fantasia: r?.fantasia || '', whatsapp: r?.whatsapp || '', responsavel: r?.responsavel || '', respCpf: r?.resp_cpf || '', site: r?.site || '',
  uf: r?.uf || '', municipio: r?.municipio || '', municipioIbge: r?.municipio_ibge != null ? Number(r.municipio_ibge) : null,
  lat: r?.lat != null ? Number(r.lat) : null, lng: r?.lng != null ? Number(r.lng) : null,
  cobranca: { modo: r?.cobranca_modo || 'fora', diaVencimento: Number(r?.dia_vencimento) || 10, valorCents: r?.valor_cents != null ? Number(r.valor_cents) : null },
});
export const loadExtras = async (tenantId) => extrasDto(await db.get('SELECT * FROM isp_revenda WHERE tenant_id = ?', [tenantId]));

/** O ponto do município no mapa (busca de cidade sem chave; falhou = sem ponto, nunca impede o cadastro). */
async function pointOf(municipio, uf) {
  try {
    const list = await geocode(municipio);
    const hit = list.find((x) => x.pais === 'Brasil' && x.estado === UF_NOME[uf]) || list.find((x) => x.pais === 'Brasil');
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  } catch { return null; }
}

/** Grava os dados completos que vieram no corpo (só os citados mudam). */
export async function saveExtras(tenantId, b = {}) {
  const cur = await db.get('SELECT * FROM isp_revenda WHERE tenant_id = ?', [tenantId]);
  const v = { ...extrasDto(cur) };
  if (b.fantasia !== undefined) v.fantasia = text(b.fantasia, 80);
  if (b.whatsapp !== undefined) { const w = onlyDigits(b.whatsapp); if (w && (w.length < 10 || w.length > 13)) throw fail(400, 'WhatsApp inválido: DDD e número.'); v.whatsapp = w; }
  if (b.responsavel !== undefined) v.responsavel = text(b.responsavel, 80);
  if (b.respCpf !== undefined) { const c = onlyDigits(b.respCpf); if (c && !validCpf(c)) throw fail(400, 'CPF do responsável inválido.'); v.respCpf = c; }
  if (b.site !== undefined) v.site = text(b.site, 120);
  let moved = false;
  if (b.uf !== undefined || b.municipio !== undefined || b.municipioIbge !== undefined) {
    let p; try { p = cleanBrPlace({ uf: b.uf ?? v.uf, city: b.municipio ?? v.municipio, cityIbge: b.municipioIbge ?? null }); } catch (e) { throw fail(400, e.message); }
    moved = p.city_ibge !== v.municipioIbge;
    v.uf = p.uf || ''; v.municipio = p.city || ''; v.municipioIbge = p.city_ibge;
  }
  if ((moved || v.lat == null) && v.municipio) { const pt = await pointOf(v.municipio, v.uf); v.lat = pt?.lat ?? null; v.lng = pt?.lng ?? null; }
  if (!v.municipio) { v.lat = null; v.lng = null; }
  const c = b.cobranca || {};
  if (c.modo !== undefined) { if (!['fora', 'sistema'].includes(c.modo)) throw fail(400, 'Forma de cobrança: "fora" ou "sistema".'); v.cobranca.modo = c.modo; }
  if (c.diaVencimento !== undefined) { const d = Number(c.diaVencimento); if (!Number.isInteger(d) || d < 1 || d > 28) throw fail(400, 'Dia do vencimento: de 1 a 28.'); v.cobranca.diaVencimento = d; }
  if (c.valorCents !== undefined) { const x = num(c.valorCents); if (x != null && (!Number.isInteger(x) || x < 0)) throw fail(400, 'Valor mensal inválido.'); v.cobranca.valorCents = x; }
  const row = [v.fantasia, v.whatsapp, v.responsavel, v.respCpf, v.site, v.uf, v.municipio, v.municipioIbge, v.lat, v.lng, v.cobranca.modo, v.cobranca.diaVencimento, v.cobranca.valorCents, Date.now()];
  if (cur) await db.run('UPDATE isp_revenda SET fantasia=?, whatsapp=?, responsavel=?, resp_cpf=?, site=?, uf=?, municipio=?, municipio_ibge=?, lat=?, lng=?, cobranca_modo=?, dia_vencimento=?, valor_cents=?, updated_at=? WHERE tenant_id=?', [...row, tenantId]);
  else await db.run('INSERT INTO isp_revenda(fantasia, whatsapp, responsavel, resp_cpf, site, uf, municipio, municipio_ibge, lat, lng, cobranca_modo, dia_vencimento, valor_cents, updated_at, tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [...row, tenantId]);
  return v;
}

/* ------------------------------------------------------------------ faturas */
const STATUS = ['aberta', 'paga', 'cancelada', 'estornada']; // estornada: o Asaas devolveu o pagamento (webhook)
const REF_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const faturaDto = (f, names = new Map(), cob = null) => ({
  id: Number(f.id), tenantId: Number(f.tenant_id), revenda: names.get(Number(f.tenant_id)) || null, referencia: f.referencia, descricao: f.descricao,
  valorCents: Number(f.valor_cents), vencimento: f.vencimento, status: f.status, modo: f.modo,
  vencida: f.status === 'aberta' && (f.vencimento < new Date().toISOString().slice(0, 10) || cob?.status_asaas === 'OVERDUE'),
  asaas: ASAAS.cobrancaDto(cob),
  pagoEm: f.pago_em != null ? Number(f.pago_em) : null, pagoValorCents: f.pago_valor_cents != null ? Number(f.pago_valor_cents) : null, pagoForma: f.pago_forma || null,
  obs: f.obs, link: f.link || null, createdAt: Number(f.created_at), createdBy: f.created_by,
});
/** A fatura pronta para a resposta, com a cobrança do Asaas. */
const umaFatura = async (id, extra = {}) => { const f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [id]); return { ...faturaDto(f, await tenantNames(), (await ASAAS.cobrancasDe([Number(id)])).get(Number(id))), ...extra }; };
/** Gera o boleto e o Pix no Asaas; o erro não desfaz a fatura: volta como asaasErro. */
async function tentarAsaas(id) {
  try { const r = await ASAAS.gerarCobranca(id); return { asaasEmail: r.email }; } catch (e) { return { asaasErro: e.message }; }
}
const tenantNames = async () => new Map((await db.all('SELECT id, name FROM tenants')).map((t) => [Number(t.id), t.name]));
/** O valor mensal da revenda: o combinado com ela ou, sem ele, o preço do plano. */
export async function monthlyOf(t) {
  const x = await loadExtras(t.id);
  if (x.cobranca.valorCents != null) return x.cobranca.valorCents;
  const plan = t.plan_id ? await T.getPlan(Number(t.plan_id)) : null;
  return plan ? (plan.interval === 'year' ? Math.round(plan.priceCents / 12) : plan.priceCents) : 0;
}

/** O vencimento da primeira mensalidade: o dia do cadastro ainda neste mês (se ainda não passou), senão no mês seguinte. */
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** A referência do mês (2026-12) como se lê: dez/2026 (07/12: a descrição da cobrança no e-mail do Asaas). */
export const mesAno = (ref) => { const m = /^(\d{4})-(\d{2})/.exec(String(ref || '')); return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${MESES[Number(m[2]) - 1]}/${m[1]}` : String(ref || ''); };

export function primeiroVencimento(dia, agora = Date.now()) {
  const hoje = new Date(agora - 3 * 3600_000); // a data em Brasília
  let y = hoje.getUTCFullYear(); let m = hoje.getUTCMonth() + 1;
  if (dia <= hoje.getUTCDate()) { m += 1; if (m > 12) { m = 1; y += 1; } }
  const ref = `${y}-${String(m).padStart(2, '0')}`;
  return { referencia: ref, vencimento: `${ref}-${String(dia).padStart(2, '0')}` };
}

/**
 * No cadastro de uma revenda ou de um cliente direto com a cobrança "pelo sistema": lança a primeira mensalidade (o valor
 * combinado ou o do plano, no dia do vencimento do cadastro), gera o boleto e o Pix no Asaas e manda o e-mail ao cliente.
 * A referência é o mês do vencimento: o "Gerar mensalidades do mês" depois pula essa conta (já tem). Nunca lança: devolve
 * null (cobrança por fora) ou { enviada, motivo?, faturaId?, referencia?, vencimento?, valorCents?, email? }.
 */
export async function primeiraCobranca(tenantId, by = '') {
  try {
    const t = await T.getTenant(Number(tenantId));
    const x = await loadExtras(tenantId);
    if (!t || x.cobranca.modo !== 'sistema') return null;
    const falta = [];
    if (!String(t.document || '').trim()) falta.push('o CPF/CNPJ');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(t.contact_email || ''))) falta.push('o e-mail de contato');
    if (falta.length) return { enviada: false, motivo: `falta ${falta.join(' e ')} no cadastro` };
    if (!(await ASAAS.asaasPronto())) return { enviada: false, motivo: 'o Asaas ainda não foi configurado (Integrações)' };
    const valor = await monthlyOf(t);
    if (!valor) return { enviada: false, motivo: 'a conta não tem valor mensal (nem no combinado, nem no plano)' };
    const { referencia, vencimento } = primeiroVencimento(x.cobranca.diaVencimento);
    let f = await db.get('SELECT * FROM isp_faturas WHERE tenant_id = ? AND referencia = ?', [t.id, referencia]);
    if (f && (f.status !== 'aberta' || (await ASAAS.cobrancasDe([Number(f.id)])).size)) return { enviada: false, motivo: `a mensalidade de ${referencia} já existe`, faturaId: Number(f.id) };
    if (!f) {
      const id = await db.insert('INSERT INTO isp_faturas(tenant_id, referencia, descricao, valor_cents, vencimento, status, modo, created_at, created_by) VALUES(?,?,?,?,?,?,?,?,?)',
        [t.id, referencia, `Mensalidade ${mesAno(referencia)}`, valor, vencimento, 'aberta', 'fora', Date.now(), by]);
      f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [id]);
    }
    const base = { faturaId: Number(f.id), referencia, vencimento: f.vencimento, valorCents: Number(f.valor_cents) };
    try {
      const r = await ASAAS.gerarCobranca(Number(f.id), { avisar: true });
      base.gerada = true; // a cobrança existe no Asaas: a conta pode aguardar o pagamento
      return r.email?.enviado ? { enviada: true, ...base, email: r.email } : { enviada: false, ...base, motivo: `a cobrança foi gerada no Asaas, mas o e-mail não saiu (${r.email?.motivo || 'sem motivo'})`, email: r.email };
    } catch (e) { return { enviada: false, ...base, motivo: `a mensalidade ficou lançada, mas o Asaas recusou: ${e.message}` }; }
  } catch (e) { return { enviada: false, motivo: e.message }; }
}

/* ------------------------------------------------------------------ rotas */
export function mountRevendas(r, { A, ah, aud }) {
  /* mapa do Brasil: revendas (pelo município), clientes finais e telas, com o estado de cada tela */
  r.get('/mapa', A('platform.view'), ah(async (_req, res) => {
    const now = Date.now();
    const [tenants, extras, offices, devices, contas] = await Promise.all([
      db.all('SELECT id, name, slug, status FROM tenants ORDER BY name'),
      db.all('SELECT tenant_id, fantasia, uf, municipio, lat, lng FROM isp_revenda'),
      db.all('SELECT id, tenant_id, name, type, lat, lng FROM telas_offices'),
      db.all('SELECT id, tenant_id, office_id, name, lat, lng, last_seen FROM telas_devices WHERE revoked_at IS NULL'),
      db.all("SELECT tenant_id, revenda_id FROM isp_conta WHERE tipo = 'cliente'"),
    ]);
    const revDe = new Map(contas.map((c) => [Number(c.tenant_id), Number(c.revenda_id)]));
    const rv = (tid) => revDe.get(Number(tid)) ?? Number(tid);
    const nomeT = new Map(tenants.map((t) => [Number(t.id), t.name]));
    const ex = new Map(extras.map((x) => [Number(x.tenant_id), x]));
    const off = new Map(offices.map((o) => [Number(o.id), o]));
    const n = (v) => (v == null ? null : Number(v));
    res.json({
      serverTime: now, onlineMs: ONLINE_MS,
      revendas: tenants.filter((t) => !revDe.has(Number(t.id))).map((t) => { const x = ex.get(Number(t.id)) || {}; return { id: Number(t.id), name: t.name, fantasia: x.fantasia || '', status: t.status, uf: x.uf || '', municipio: x.municipio || '', lat: n(x.lat), lng: n(x.lng) }; }),
      // clientes finais: as unidades (lojas, filiais) de cada cliente, com o cliente e a revenda dele
      clientes: offices.map((o) => ({ id: Number(o.id), tenantId: rv(o.tenant_id), cliente: revDe.has(Number(o.tenant_id)) ? nomeT.get(Number(o.tenant_id)) : null, name: o.name, lat: n(o.lat), lng: n(o.lng) })),
      telas: devices.map((d) => {
        const o = off.get(Number(d.office_id));
        const seen = n(d.last_seen);
        return {
          id: Number(d.id), tenantId: rv(d.tenant_id), clienteId: n(d.office_id), cliente: [revDe.has(Number(d.tenant_id)) ? nomeT.get(Number(d.tenant_id)) : null, o?.name].filter(Boolean).join(' · ') || null, name: d.name,
          lat: d.lat != null ? Number(d.lat) : n(o?.lat), lng: d.lng != null ? Number(d.lng) : n(o?.lng),
          lastSeen: seen, status: !seen ? 'nunca' : now - seen <= ONLINE_MS ? 'no-ar' : 'fora',
        };
      }),
    });
  }));

  /* faturas */
  r.get('/faturas', A('platform.view'), ah(async (req, res) => {
    const where = []; const args = [];
    if (req.query.status && STATUS.includes(req.query.status)) { where.push('status = ?'); args.push(req.query.status); }
    if (req.query.tenant) { where.push('tenant_id = ?'); args.push(Number(req.query.tenant)); }
    const rows = await db.all(`SELECT * FROM isp_faturas ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY vencimento DESC, id DESC LIMIT 500`, args);
    const names = await tenantNames();
    const cobs = await ASAAS.cobrancasDe(rows.map((f) => Number(f.id)));
    const list = rows.map((f) => faturaDto(f, names, cobs.get(Number(f.id))));
    const sum = (fn) => list.filter(fn).reduce((s, f) => s + f.valorCents, 0);
    res.json({ faturas: list, totais: { abertoCents: sum((f) => f.status === 'aberta'), vencidoCents: sum((f) => f.vencida), pagoCents: list.filter((f) => f.status === 'paga').reduce((s, f) => s + (f.pagoValorCents ?? f.valorCents), 0) } });
  }));

  r.post('/faturas', A('platform.billing'), ah(async (req, res) => {
    const b = req.body || {};
    const t = await T.getTenant(Number(b.tenantId));
    if (!t) throw fail(404, 'Revenda inexistente.');
    const valor = num(b.valorCents);
    if (!Number.isInteger(valor) || valor <= 0) throw fail(400, 'Informe o valor (em centavos, maior que zero).');
    if (!DATE_RE.test(String(b.vencimento || ''))) throw fail(400, 'Vencimento inválido (AAAA-MM-DD).');
    const ref = b.referencia ? String(b.referencia) : `avulsa-${Date.now()}`;
    if (b.referencia && !REF_RE.test(ref)) throw fail(400, 'Referência: o mês, AAAA-MM.');
    if (await db.get('SELECT id FROM isp_faturas WHERE tenant_id = ? AND referencia = ?', [t.id, ref])) throw fail(409, `Já existe fatura de ${ref} para esta revenda.`);
    const id = await db.insert('INSERT INTO isp_faturas(tenant_id, referencia, descricao, valor_cents, vencimento, status, modo, obs, created_at, created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [t.id, ref, text(b.descricao, 120) || (b.referencia ? `Mensalidade ${mesAno(ref)}` : 'Cobrança avulsa'), valor, b.vencimento, 'aberta', 'fora', text(b.obs, 300), Date.now(), req.user.username]);
    // boleto e Pix no Asaas: o que veio no pedido (asaas: true/false) ou, sem ele, a forma de cobrança da conta
    const viaAsaas = b.asaas !== undefined ? Boolean(b.asaas) : (await loadExtras(t.id)).cobranca.modo === 'sistema' && (await ASAAS.asaasPronto());
    const extra = viaAsaas ? await tentarAsaas(id) : {};
    aud(res, t.id, `lançou a fatura #${id} (${ref}) de ${t.slug}${viaAsaas ? (extra.asaasErro ? ' (Asaas recusou)' : ' com boleto e Pix no Asaas') : ''}`);
    res.status(201).json(await umaFatura(id, extra));
  }));

  /* gera as mensalidades de um mês para as revendas ativas (as que já têm a do mês ficam como estão) */
  r.post('/faturas/gerar-mes', A('platform.billing'), ah(async (req, res) => {
    const ref = String(req.body?.referencia || '');
    if (!REF_RE.test(ref)) throw fail(400, 'Referência: o mês, AAAA-MM.');
    const out = { criadas: [], puladas: [], asaas: { geradas: 0, erros: [] } };
    const asaasOk = await ASAAS.asaasPronto();
    for (const t of await db.all("SELECT * FROM tenants WHERE status IN ('active', 'past_due') AND id NOT IN (SELECT tenant_id FROM isp_conta WHERE tipo = 'cliente') ORDER BY id")) {
      if (await db.get('SELECT id FROM isp_faturas WHERE tenant_id = ? AND referencia = ?', [t.id, ref])) { out.puladas.push({ id: Number(t.id), name: t.name, motivo: 'já tem' }); continue; }
      const valor = await monthlyOf(t);
      if (!valor) { out.puladas.push({ id: Number(t.id), name: t.name, motivo: 'sem valor' }); continue; }
      const x = await loadExtras(t.id);
      const venc = `${ref}-${String(x.cobranca.diaVencimento).padStart(2, '0')}`;
      const fid = await db.insert('INSERT INTO isp_faturas(tenant_id, referencia, descricao, valor_cents, vencimento, status, modo, created_at, created_by) VALUES(?,?,?,?,?,?,?,?,?)',
        [t.id, ref, `Mensalidade ${mesAno(ref)}`, valor, venc, 'aberta', 'fora', Date.now(), req.user.username]);
      out.criadas.push({ id: Number(t.id), name: t.name, valorCents: valor });
      if (x.cobranca.modo === 'sistema') {
        if (!asaasOk) out.asaas.erros.push({ id: Number(t.id), name: t.name, motivo: 'o Asaas ainda não foi configurado' });
        else { const a = await tentarAsaas(fid); if (a.asaasErro) out.asaas.erros.push({ id: Number(t.id), name: t.name, motivo: a.asaasErro }); else out.asaas.geradas++; }
      }
    }
    aud(res, null, `gerou as mensalidades de ${ref}: ${out.criadas.length} criada(s)${out.asaas.geradas ? `, ${out.asaas.geradas} com boleto e Pix no Asaas` : ''}`);
    res.json(out);
  }));

  r.post('/faturas/:id/pagar', A('platform.billing'), ah(async (req, res) => {
    const f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [Number(req.params.id)]);
    if (!f) throw fail(404, 'Fatura inexistente.');
    if (f.status !== 'aberta') throw fail(409, 'Só uma fatura aberta pode ser paga.');
    const b = req.body || {};
    const valor = b.valorCents == null || b.valorCents === '' ? Number(f.valor_cents) : Number(b.valorCents);
    if (!Number.isInteger(valor) || valor <= 0) throw fail(400, 'Valor pago inválido.');
    const quando = b.data && DATE_RE.test(b.data) ? Date.parse(`${b.data}T12:00:00-03:00`) : Date.now();
    await db.run("UPDATE isp_faturas SET status = 'paga', pago_em = ?, pago_valor_cents = ?, pago_forma = ?, obs = ? WHERE id = ?",
      [quando, valor, text(b.forma, 40) || 'Pix', text(b.obs ?? f.obs, 300), f.id]);
    // tinha boleto e Pix no Asaas: avisa que foi recebido por fora (senão o Asaas segue cobrando)
    const noAsaas = await ASAAS.recebidoPorFora(f, { valorCents: valor, quando });
    await ASAAS.faturaPaga(f.id, { origem: 'manual', forma: text(b.forma, 40) || 'Pix', valorCents: valor, quando }); // ex.: libera a conta que aguardava a 1ª mensalidade
    aud(res, Number(f.tenant_id), `registrou o pagamento da fatura #${f.id}`);
    res.json(await umaFatura(f.id, noAsaas && !noAsaas.ok ? { asaasErro: `Pagamento registrado aqui, mas o Asaas não recebeu a baixa: ${noAsaas.motivo}` } : {}));
  }));

  r.post('/faturas/:id/cancelar', A('platform.billing'), ah(async (req, res) => {
    const f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [Number(req.params.id)]);
    if (!f) throw fail(404, 'Fatura inexistente.');
    if (f.status !== 'aberta') throw fail(409, 'Só uma fatura aberta pode ser cancelada.');
    await ASAAS.cancelarNoAsaas(f); // apaga o boleto e o Pix no Asaas antes (se o Asaas recusar, a fatura fica aberta)
    await db.run("UPDATE isp_faturas SET status = 'cancelada', obs = ? WHERE id = ?", [text(req.body?.obs ?? f.obs, 300), f.id]);
    aud(res, Number(f.tenant_id), `cancelou a fatura #${f.id}`);
    res.json(await umaFatura(f.id));
  }));

  /* boleto, Pix e cartão pelo Asaas numa fatura aberta que ainda não tem (ou que veio "por fora") */
  r.post('/faturas/:id/asaas', A('platform.billing'), ah(async (req, res) => {
    const f = await db.get('SELECT * FROM isp_faturas WHERE id = ?', [Number(req.params.id)]);
    if (!f) throw fail(404, 'Fatura inexistente.');
    const out = await ASAAS.gerarCobranca(f.id, { avisar: req.body?.avisar !== false });
    aud(res, Number(f.tenant_id), `gerou boleto e Pix no Asaas para a fatura #${f.id}`);
    res.json(await umaFatura(f.id, { asaasEmail: out.email }));
  }));
  /* os dados de pagamento (com a imagem do QR Code do Pix); atualizar=1 busca de novo no Asaas */
  r.get('/faturas/:id/asaas', A('platform.view'), ah(async (req, res) => {
    const id = Number(req.params.id);
    const c = req.query.atualizar ? await ASAAS.atualizarDetalhes(id) : ASAAS.cobrancaDto((await ASAAS.cobrancasDe([id])).get(id), { qr: true });
    if (!c) throw fail(404, 'Esta fatura não tem cobrança no Asaas.');
    res.set('Cache-Control', 'no-store').json(c);
  }));
}

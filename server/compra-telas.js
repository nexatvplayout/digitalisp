// A COMPRA DE MAIS TELAS no painel do assinante (07/12): a conta direta no plano por tela (R$ 100 cada, assinada pelo site)
// compra mais telas sozinha. A compra vira uma fatura no Asaas (as telas novas × o preço da tela, vence em 3 dias); quando o
// pagamento é confirmado (webhook ou à mão, aoPagar), as telas contratadas sobem e a mensalidade passa a ser pelo total.
//   GET  /api/minhas-telas            { pode, motivo?, telas, usadas, precoCents, mensalCents, pendente: { telas, link } | null }
//   POST /api/minhas-telas/comprar    { telas: 1..99 }  -> { pagarEm, telas, valorCents }
// As compras aguardando o pagamento ficam numa configuração ({ faturaId: { tid, telas, at } }), sem tabela nova.
import { db, getSetting, setSetting } from './db.js';
import * as T from './tenancy.js';
import * as access from './auth.js';
import * as ASAAS from './asaas.js';
import { contaOf, telasDe } from './contas.js';
import { loadExtras, saveExtras } from './revendas.js';
import { telasContratadas, setTelasContratadas, TELAS_MAX } from './telas-contratadas.js';
import { porTela } from './site-planos.js';

const KEY = 'compras.telas';
// expose: a mensagem foi escrita para a tela e aparece mesmo num 503 (o servidor esconde os 5xx em produção)
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

async function pendentes() {
  try { const v = JSON.parse(await getSetting(KEY, '{}')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
const gravar = (o) => setSetting(KEY, JSON.stringify(o));

/** O vencimento da compra: daqui a 3 dias (a data em Brasília), YYYY-MM-DD. */
const venceEm3 = (agora = Date.now()) => new Date(agora - 3 * 3600_000 + 3 * 86_400_000).toISOString().slice(0, 10);

/** A situação da conta para comprar telas: só a conta direta (não o cliente de uma revenda) no plano por tela. */
async function situacao(tid) {
  const t = await T.getTenant(tid);
  const c = await contaOf(tid);
  const plan = t?.plan_id ? await T.getPlan(Number(t.plan_id)) : null;
  if (!t || c.tipo === 'cliente' || !plan || !porTela(plan) || !(plan.priceCents > 0)) return { pode: false, motivo: 'Este plano não é por tela: fale com a DIGITAL ISP para mudar a quantidade de telas.' };
  const telas = (await telasContratadas(tid)) ?? plan.limits.telas ?? 1;
  const u = await telasDe([tid]);
  const p = await pendentes();
  const pend = Object.entries(p).find(([, v]) => Number(v.tid) === Number(tid));
  let pendente = null;
  if (pend) {
    const f = await db.get('SELECT status, link FROM isp_faturas WHERE id = ?', [Number(pend[0])]);
    if (f?.status === 'aberta') pendente = { faturaId: Number(pend[0]), telas: Number(pend[1].telas), link: f.link || null };
  }
  return { pode: true, t, plan, telas, usadas: u.telas + u.chaves, precoCents: plan.priceCents, mensalCents: plan.priceCents * telas, pendente };
}

/** O pagamento de uma compra de telas: sobe as telas contratadas e a mensalidade da conta. */
export async function compraPaga(faturaId) {
  const p = await pendentes();
  const v = p[String(faturaId)];
  if (!v) return false;
  delete p[String(faturaId)];
  await gravar(p);
  const t = await T.getTenant(Number(v.tid));
  const plan = t?.plan_id ? await T.getPlan(Number(t.plan_id)) : null;
  if (!t || !plan) return false;
  const antes = (await telasContratadas(t.id)) ?? plan.limits.telas ?? 1;
  const total = Math.min(TELAS_MAX, antes + Number(v.telas));
  await setTelasContratadas(t.id, total);
  // a mensalidade dos próximos meses pelo total de telas (a cobrança "pelo sistema" usa o valor combinado da conta)
  const x = await loadExtras(t.id);
  await saveExtras(t.id, { cobranca: { ...x.cobranca, valorCents: plan.priceCents * total } });
  T.invalidateTenants();
  await access.audit({ userId: null, username: 'sistema', action: 'compra de telas', detail: `${t.slug}: +${v.telas} tela(s) paga(s) (fatura #${faturaId}); agora ${total} telas, mensalidade de ${(plan.priceCents * total / 100).toFixed(2)}`, status: 200, ip: null, tenantId: t.id }).catch(() => {});
  return true;
}

export function mountCompraTelas(app, { signedIn, ah }) {
  // só quem administra a conta compra (a equipe do cliente vê, mas não compra)
  const admin = async (req) => {
    if (req.user?.tenantId == null) throw fail(403, 'Só para a conta do assinante.');
    const adms = await access.tenantAdmins(req.user.tenantId);
    return adms.some((a) => Number(a.id) === Number(req.user.id));
  };
  app.get('/api/minhas-telas', signedIn, ah(async (req, res) => {
    if (req.user?.tenantId == null) return res.json({ pode: false });
    const s = await situacao(Number(req.user.tenantId));
    res.set('Cache-Control', 'no-store').json(s.pode
      ? { pode: true, podeComprar: await admin(req), telas: s.telas, usadas: s.usadas, precoCents: s.precoCents, mensalCents: s.mensalCents, pendente: s.pendente, maximo: TELAS_MAX }
      : { pode: false, motivo: s.motivo });
  }));
  app.post('/api/minhas-telas/comprar', signedIn, ah(async (req, res) => {
    if (!(await admin(req))) throw fail(403, 'Só o administrador da conta pode comprar telas.');
    const tid = Number(req.user.tenantId);
    const s = await situacao(tid);
    if (!s.pode) throw fail(400, s.motivo);
    if (s.pendente) throw fail(409, 'Já existe uma compra de telas aguardando o pagamento. Pague a fatura aberta (ou fale com a gente para cancelar).');
    const n = Number((req.body || {}).telas);
    if (!Number.isInteger(n) || n < 1 || s.telas + n > TELAS_MAX) throw fail(400, `Escolha de 1 a ${TELAS_MAX - s.telas} telas.`);
    if (!(await ASAAS.asaasPronto())) throw fail(503, 'A compra pelo painel não está disponível agora. Fale com a gente pelo WhatsApp.');
    const valor = s.precoCents * n;
    const ts = Date.now();
    const ref = `${venceEm3(ts).slice(0, 7)}-telas-${ts.toString(36)}`;
    const fid = await db.insert('INSERT INTO isp_faturas(tenant_id, referencia, descricao, valor_cents, vencimento, status, modo, created_at, created_by) VALUES(?,?,?,?,?,?,?,?,?)',
      [tid, ref, `Mais ${n} tela${n > 1 ? 's' : ''} (1º mês)`, valor, venceEm3(ts), 'aberta', 'fora', ts, req.user.username]);
    const p = await pendentes(); p[String(fid)] = { tid, telas: n, at: ts }; await gravar(p);
    try {
      await ASAAS.gerarCobranca(fid, { avisar: true });
    } catch (e) {
      const q = await pendentes(); delete q[String(fid)]; await gravar(q);
      await db.run('DELETE FROM isp_faturas WHERE id = ?', [fid]);
      throw fail(503, `Não conseguimos gerar a cobrança agora (${e.message}). Fale com a gente pelo WhatsApp.`);
    }
    const f = await db.get('SELECT link FROM isp_faturas WHERE id = ?', [fid]);
    const c = await db.get('SELECT pix_payload, pix_qr FROM isp_asaas_cobranca WHERE fatura_id = ?', [fid]);
    res.locals.audit = `comprou ${n} tela(s) pelo painel; aguardando o pagamento (fatura #${fid})`;
    res.status(201).json({ pix: c?.pix_payload ? { copiaECola: c.pix_payload, qrCode: c.pix_qr ? `data:image/png;base64,${c.pix_qr}` : null } : null, pagarEm: f?.link || null, telas: n, valorCents: valor });
  }));
  ASAAS.aoPagar(async (faturaId) => { await compraPaga(faturaId); });
}

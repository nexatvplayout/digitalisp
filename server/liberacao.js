// DIGITAL ISP · a conta nova "pelo sistema" aguarda o pagamento da 1ª mensalidade (boleto, Pix ou cartão pelo Asaas).
// No cadastro (server/plataforma.js), quando a cobrança sai no Asaas, a conta fica SUSPENSA (a situação que já bloqueia o
// painel e as telas: tenancy BLOCKED) e o acesso não é mandado. Quando a fatura é paga (o webhook do Asaas, ou o pagamento
// registrado à mão em Cobranças) ou o superadmin clica em "Liberar agora", a conta fica ATIVA e o cliente recebe por e-mail
// a confirmação do pagamento com o acesso (link, login e uma senha provisória nova, trocada no primeiro acesso).
// As contas que já existem não passam por aqui: só as cadastradas assim, com a linha em isp_conta_liberacao.
//
// POST /api/platform/tenants/:id/liberar   libera à mão (ex.: pagamento feito por fora); devolve o login e a senha
import { randomBytes } from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import * as T from './tenancy.js';
import * as access from './auth.js';
import { aoPagar } from './asaas.js';
import { enviar, emailDeAcesso } from './email.js';
import { instrucoesRevenda, instrucoesCliente } from './email-instrucoes.js';
import { contaOf } from './contas.js';

const { fail } = T;
const randomPassword = () => { const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...randomBytes(16)].map((b) => abc[b % abc.length]).join(''); };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const brl = (c) => (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const painel = () => (config.platform.canonicalHost ? `https://${config.platform.canonicalHost}/admin/` : `${config.platform.publicUrl || 'https://www.digitalisp.com.br'}/admin/`);

/** As contas que aguardam o pagamento (Set de ids). */
export async function aguardandoPagamento() {
  return new Set((await db.all('SELECT l.tenant_id FROM isp_conta_liberacao l JOIN tenants t ON t.id = l.tenant_id WHERE l.liberado_em IS NULL AND t.status = ?', ['suspended'])).map((r) => Number(r.tenant_id)));
}
export async function liberacaoDe(tenantId) {
  const l = await db.get('SELECT * FROM isp_conta_liberacao WHERE tenant_id = ?', [tenantId]);
  if (!l) return null;
  return { aguardando: l.liberado_em == null, faturaId: l.fatura_id != null ? Number(l.fatura_id) : null, desde: Number(l.created_at), liberadoEm: l.liberado_em != null ? Number(l.liberado_em) : null, liberadoPor: l.liberado_por || null };
}

/** Deixa a conta recém-cadastrada suspensa até a fatura ser paga. */
export async function bloquearAtePagar(tenantId, faturaId) {
  const t = await T.getTenant(Number(tenantId));
  if (!t) throw fail(404, 'Conta inexistente.');
  await db.run('DELETE FROM isp_conta_liberacao WHERE tenant_id = ?', [t.id]);
  await db.run('INSERT INTO isp_conta_liberacao(tenant_id, fatura_id, status_antes, created_at) VALUES(?,?,?,?)', [t.id, faturaId, t.status, Date.now()]);
  await T.setTenantStatus(t.id, 'suspended');
  T.invalidateTenants();
}

/**
 * Libera a conta que aguardava o pagamento: ativa, senha provisória nova para o administrador e o e-mail com a
 * confirmação do pagamento e o acesso. por: quem liberou ('asaas', 'pagamento registrado' ou o usuário).
 * Devolve null (não aguardava) ou { liberada, login, senha, email }.
 */
export async function liberarConta(tenantId, { por = '', pagamento = null } = {}) {
  const l = await db.get('SELECT * FROM isp_conta_liberacao WHERE tenant_id = ? AND liberado_em IS NULL', [tenantId]);
  if (!l) return null;
  const marcou = await db.run('UPDATE isp_conta_liberacao SET liberado_em = ?, liberado_por = ? WHERE tenant_id = ? AND liberado_em IS NULL', [Date.now(), String(por).slice(0, 80), tenantId]);
  if (!marcou.changes) return null; // outro pedido liberou junto
  const t = await T.getTenant(Number(tenantId));
  if (!t) return null;
  // o superadmin já tirou a conta da suspensão à mão: só registra (não troca a senha de quem pode já ter entrado)
  if (t.status !== 'suspended') return { liberada: true, jaEstava: true, login: null, senha: null, email: null };
  await T.setTenantStatus(t.id, 'active', { trial_ends_at: null, grace_until: null });
  T.invalidateTenants();
  const u = (await access.tenantAdmins(t.id))[0];
  if (!u) return { liberada: true, login: null, senha: null, email: { enviado: false, motivo: 'a conta não tem administrador' } };
  const senha = randomPassword();
  await access.resetPassword(u.id, senha, { mustChange: true }, t.id);
  if (!u.active) await db.run('UPDATE users SET active = 1 WHERE id = ?', [u.id]);
  const f = l.fatura_id != null ? await db.get('SELECT descricao, valor_cents, pago_valor_cents FROM isp_faturas WHERE id = ?', [l.fatura_id]) : null;
  const plano = t.plan_id ? await T.getPlan(Number(t.plan_id)).catch(() => null) : null;
  const pago = pagamento || (f ? { valorCents: Number(f.pago_valor_cents ?? f.valor_cents) } : null);
  const m = emailDeAcesso({
    nome: t.contact_name || t.name, titulo: pagamento ? 'Pagamento confirmado: seu acesso ao DIGITAL ISP' : 'Seu acesso ao DIGITAL ISP está liberado', link: painel(), login: u.username, senha,
    intro: pagamento ? 'Recebemos o pagamento da sua primeira mensalidade e o seu acesso ao DIGITAL ISP está liberado. Entre no painel para cadastrar as telas.' : 'O seu acesso ao DIGITAL ISP está liberado. Entre no painel para cadastrar as telas.',
    linhas: [['Empresa', t.name], ['Plano', plano?.name], ['Pagamento', pago && f ? `${f.descricao} · ${brl(pago.valorCents)}${pagamento?.forma ? ` · ${pagamento.forma}` : ''} · confirmado` : null]],
    // o passo a passo e os links (a revenda monta o negócio; o usuário final monta as telas)
    ...((await contaOf(t.id).catch(() => null))?.tipo === 'revenda' ? instrucoesRevenda(painel()) : instrucoesCliente(painel(), { origem: painel().replace(/\/admin\/$/, '') })),
  });
  const para = t.contact_email || (EMAIL.test(u.username) ? u.username : '');
  const email = await enviar({ para, assunto: m.assunto, texto: m.texto, html: m.html });
  await access.audit({ userId: null, username: por || 'sistema', action: 'liberação da conta', detail: `${t.slug} liberada (${pagamento ? `pagamento: ${pagamento.origem === 'asaas' ? 'Asaas' : 'registrado à mão'}` : 'à mão'})${email.enviado ? '; acesso enviado por e-mail' : ''}`, status: 200, ip: null, tenantId: t.id }).catch(() => {});
  return { liberada: true, login: u.username, senha, email };
}

// a fatura da 1ª mensalidade foi paga (webhook do Asaas ou registrada à mão): libera a conta dona dela
aoPagar(async (faturaId, info) => {
  const l = await db.get('SELECT tenant_id FROM isp_conta_liberacao WHERE fatura_id = ? AND liberado_em IS NULL', [faturaId]);
  if (l) await liberarConta(Number(l.tenant_id), { por: info.origem === 'asaas' ? 'Asaas (pagamento confirmado)' : 'pagamento registrado', pagamento: info });
});

export function mountLiberacao(r, { A, ah, aud }) {
  r.post('/tenants/:id/liberar', A('platform.tenants'), ah(async (req, res) => {
    const id = Number(req.params.id);
    const t = await T.getTenant(id);
    if (!t) throw fail(404, 'Conta inexistente.');
    const out = await liberarConta(id, { por: req.user.username });
    if (!out) throw fail(409, 'Esta conta não está aguardando pagamento.');
    aud(res, id, `liberou à mão a conta ${t.slug} (aguardava o pagamento)${out.email?.enviado ? '; acesso enviado por e-mail' : ''}`);
    res.json(out);
  }));
}

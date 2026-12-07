// Área da plataforma (equipe DIGITAL ISP): login da equipe, revendas e planos das revendas.
// Base enxuta tirada do server/platform.js do NEXA Broadcast (c51d2469), sem canal, mídia, censura nem cobrança.
// A cobrança (boleto e Pix pelo sistema, ou por fora) entra no passo 3 (PASSAGEM.md).
import express from 'express';
import { randomBytes } from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import * as access from './auth.js';
import { needsPlatform } from './auth.js';
import * as T from './tenancy.js';
import { PLATFORM_PERMISSIONS, checkPasswordPolicy, USERNAME_RE } from './authcore.js';
import { clientIp } from './clientip.js';
import { mountFeatureProfiles, storedFeatures } from './funcionalidades.js';
import { hiddenCodes, setSiteVisible } from './site-planos.js'; // "Mostrar no site" de cada plano
import { mountRevendas, saveExtras, loadExtras, extrasDto, monthlyOf, primeiraCobranca } from './revendas.js';
import { clientesDe, setTipoTopo } from './contas.js';
/** O tipo das contas do topo: 'final' (usuário final direto) ou 'revenda' (sem linha = revenda). */
const tiposTopo = async () => new Map((await db.all("SELECT tenant_id, tipo FROM isp_conta WHERE tipo = 'final'")).map((x) => [Number(x.tenant_id), x.tipo]));
const TIPO_OK = (v) => (v === 'final' ? 'final' : 'revenda');
import { contasComPrefeitura, ligarPrefeitura } from './prefeitura-contas.js';
import { contasComMarca, ligarMarca } from './marca-contas.js'; // a marca própria (logo e domínio da conta), conta por conta
import { enviar, emailDeAcesso } from './email.js';
import { instrucoesRevenda, instrucoesCliente } from './email-instrucoes.js';
import { aguardandoPagamento, bloquearAtePagar, liberacaoDe, mountLiberacao } from './liberacao.js'; // a conta nova "pelo sistema" aguarda a 1ª mensalidade // o acesso da revenda por e-mail (SMTP em Integrações)
import { demoLigada, ligarDemo } from './demo-contas.js'; // os layouts de demonstração, só nas contas ligadas // o módulo Prefeitura, conta por conta

const { fail } = T;
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const idParam = (req) => { const id = Number(req.params.id); if (!Number.isInteger(id) || id < 1) throw fail(400, 'Id inválido.'); return id; };
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const randomPassword = () => {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...randomBytes(16)].map((b) => abc[b % abc.length]).join('');
};

async function tenantOr404(id) {
  const t = await T.getTenant(id);
  if (!t) throw fail(404, 'Revenda inexistente.');
  return t;
}

/** Telas, unidades (clientes finais) e usuários de cada revenda, numa consulta por tabela. */
/** Por revenda: as telas dela e dos clientes finais dela, quantos clientes finais e quantos usuários. */
const NAO_CLIENTE = "id NOT IN (SELECT tenant_id FROM isp_conta WHERE tipo = 'cliente')";
const REVENDA_DE = "COALESCE((SELECT c.revenda_id FROM isp_conta c WHERE c.tenant_id = x.tenant_id AND c.tipo = 'cliente'), x.tenant_id)";
async function countsByTenant() {
  const m = (rows) => new Map(rows.map((x) => [Number(x.r), Number(x.n)]));
  const [telas, unidades, usuarios] = await Promise.all([
    db.all(`SELECT ${REVENDA_DE} AS r, COUNT(*) AS n FROM telas_devices x WHERE x.revoked_at IS NULL GROUP BY 1`),
    db.all("SELECT revenda_id AS r, COUNT(*) AS n FROM isp_conta WHERE tipo = 'cliente' GROUP BY revenda_id"),
    db.all('SELECT tenant_id AS r, COUNT(*) AS n FROM users WHERE tenant_id IS NOT NULL GROUP BY tenant_id'),
  ]);
  return { telas: m(telas), unidades: m(unidades), usuarios: m(usuarios) };
}

export function mountPlataforma(app) {
  const r = express.Router();
  const A = (...p) => needsPlatform(...p);
  const aud = (res, tenantId, detail) => { if (tenantId != null) res.locals.auditTenant = tenantId; if (detail) res.locals.audit = detail; };

  /* ------------------------------------------------------------------ login e conta da equipe */
  const fails = new Map();
  r.post('/login', ah(async (req, res) => {
    const ip = clientIp(req);
    const recent = (fails.get(ip) || []).filter((t) => Date.now() - t < 10 * 60 * 1000);
    if (recent.length >= 20) return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
    try {
      res.json(await access.login(req.body?.username, req.body?.password, ip, { platform: true }));
    } catch (err) {
      if (err.status === 401) fails.set(ip, [...recent, Date.now()]);
      throw err;
    }
  }));
  r.get('/me', A(), (req, res) => res.json({ ...access.meDto(req.user), catalog: PLATFORM_PERMISSIONS.map(({ id, label, area }) => ({ id, label, area })), env: config.production ? 'production' : 'development' }));
  r.post('/me/password', A(), ah(async (req, res) => {
    res.locals.audit = 'troca da própria senha';
    res.json(await access.changeOwnPassword(req.user.id, req.body?.current, req.body?.next));
  }));
  r.post('/logout', ah(async (req, res) => {
    const user = await access.authenticate(req);
    if (!user) return res.json({ ok: true, revoked: false });
    if (!user.platform || user.impersonator) return res.status(403).json({ error: 'Esta rota é só da equipe da plataforma. Para sair do painel da revenda use POST /api/me/logout.', code: 'not_platform' });
    req.user = user;
    res.json({ ok: true, revoked: await access.revokeRequestToken(req) });
  }));

  /* ------------------------------------------------------------------ visão geral */
  r.get('/overview', A('platform.view'), ah(async (_req, res) => {
    const n = async (sql) => Number((await db.get(sql))?.n) || 0;
    res.json({
      revendas: await n(`SELECT COUNT(*) AS n FROM tenants WHERE ${NAO_CLIENTE} AND id NOT IN (SELECT tenant_id FROM isp_conta WHERE tipo = 'final')`),
      finais: await n("SELECT COUNT(*) AS n FROM isp_conta WHERE tipo = 'final'"),
      unidades: await n("SELECT COUNT(*) AS n FROM isp_conta WHERE tipo = 'cliente'"),
      telas: await n('SELECT COUNT(*) AS n FROM telas_devices WHERE revoked_at IS NULL'),
    });
  }));

  /* ------------------------------------------------------------------ dashboard (o primeiro do menu do superadmin)
     Tudo num pedido: revendas (por situação, clientes finais e telas), clientes diretos, telas no ar, parceiros comerciais
     (indicações em aberto, comissão estimada e a repassar) e cobranças (em aberto, vencidas, recebidas no mês). */
  r.get('/dashboard', A('platform.view'), ah(async (_req, res) => {
    const agora = Date.now();
    const ONLINE_MS = 2 * 60_000; // o mesmo critério do mapa (server/revendas.js): 2 min sem sinal = fora do ar
    const n = async (sql, a = []) => Number((await db.get(sql, a))?.n) || 0;
    const FINAL = "SELECT tenant_id FROM isp_conta WHERE tipo = 'final'";
    const revendas = await db.all(`SELECT status, COUNT(*) AS n FROM tenants WHERE ${NAO_CLIENTE} AND id NOT IN (${FINAL}) GROUP BY status`);
    const porStatus = Object.fromEntries(revendas.map((x) => [x.status, Number(x.n)]));
    const telasPor = await db.all(`SELECT ${REVENDA_DE} AS r, COUNT(*) AS n, SUM(CASE WHEN x.last_seen >= ? THEN 1 ELSE 0 END) AS ar FROM telas_devices x WHERE x.revoked_at IS NULL GROUP BY 1`, [agora - ONLINE_MS]);
    const finais = new Set((await db.all(FINAL)).map((x) => Number(x.tenant_id)));
    const soma = (f, k) => telasPor.filter((x) => f(Number(x.r))).reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const hoje = new Date(agora).toISOString().slice(0, 10);
    const mes = hoje.slice(0, 7);
    const fat = await db.all('SELECT status, vencimento, valor_cents, pago_valor_cents, pago_em FROM isp_faturas').catch(() => []);
    const inicioMes = new Date(`${mes}-01T00:00:00`).getTime();
    const par = await db.all('SELECT status, COUNT(*) AS n FROM isp_parceiro_negocio GROUP BY status').catch(() => []);
    const parStatus = Object.fromEntries(par.map((x) => [x.status, Number(x.n)]));
    const C = await import('./parceiros-core.js');
    const negs = (await db.all('SELECT id, status, mensalidade_cents, comissao_pct, comissao_modo FROM isp_parceiro_negocio').catch(() => []))
      .map((x) => ({ id: Number(x.id), status: x.status, mensalidadeCents: x.mensalidade_cents == null ? null : Number(x.mensalidade_cents), comissaoPct: x.comissao_pct == null ? null : Number(x.comissao_pct), comissaoModo: x.comissao_modo }));
    const lans = (await db.all('SELECT negocio_id, comissao_cents, pago_em, repassado_em FROM isp_parceiro_lancamento').catch(() => []))
      .map((x) => ({ negocioId: Number(x.negocio_id), comissaoCents: Number(x.comissao_cents), pagoEm: x.pago_em, repassadoEm: x.repassado_em }));
    const resumoPar = C.resumoParceiro(negs, lans);
    // a receita mensal prevista: a mensalidade combinada (ou a do plano) das contas do topo ativas ou em atraso
    let mrr = 0; let pagantes = 0;
    for (const t of await db.all(`SELECT * FROM tenants WHERE ${NAO_CLIENTE} AND status IN ('active', 'past_due')`)) { const v = await monthlyOf(t); if (v > 0) { mrr += v; pagantes++; } }
    const comissaoMes = (await db.all('SELECT comissao_cents, pago_em FROM isp_parceiro_lancamento WHERE pago_em >= ?', [inicioMes]).catch(() => [])).reduce((s, x) => s + Number(x.comissao_cents), 0);
    const indicacoes = (await db.all(`SELECT n.id, n.cliente_nome, n.municipio, n.uf, n.telas_previstas, n.created_at, p.id AS pid, p.nome, p.fantasia
      FROM isp_parceiro_negocio n JOIN isp_parceiro p ON p.id = n.parceiro_id WHERE n.status IN ('lead', 'negociacao') ORDER BY n.created_at DESC LIMIT 6`).catch(() => []))
      .map((x) => ({ id: Number(x.id), cliente: x.cliente_nome, cidade: x.municipio ? `${x.municipio}${x.uf ? `/${x.uf}` : ''}` : '', telas: Number(x.telas_previstas) || 0, em: Number(x.created_at), parceiroId: Number(x.pid), parceiro: x.fantasia || x.nome }));
    const names = new Map((await db.all('SELECT id, name FROM tenants')).map((x) => [Number(x.id), x.name]));
    const vencidas = (await db.all("SELECT id, tenant_id, referencia, valor_cents, vencimento FROM isp_faturas WHERE status = 'aberta' AND vencimento < ? ORDER BY vencimento LIMIT 6", [hoje]).catch(() => []))
      .map((x) => ({ id: Number(x.id), tenantId: Number(x.tenant_id), conta: names.get(Number(x.tenant_id)) || `#${x.tenant_id}`, referencia: x.referencia, valorCents: Number(x.valor_cents), vencimento: x.vencimento }));
    const novas = (await db.all(`SELECT id, name, status, created_at FROM tenants WHERE ${NAO_CLIENTE} ORDER BY created_at DESC LIMIT 5`))
      .map((x) => ({ id: Number(x.id), nome: x.name, status: x.status, tipo: finais.has(Number(x.id)) ? 'final' : 'revenda', em: Number(x.created_at) || null }));
    res.set('Cache-Control', 'no-store').json({
      revendas: { total: revendas.reduce((s, x) => s + Number(x.n), 0), porStatus, clientesFinais: await n("SELECT COUNT(*) AS n FROM isp_conta WHERE tipo = 'cliente'"), telas: soma((r) => !finais.has(r), 'n'), telasNoAr: soma((r) => !finais.has(r), 'ar') },
      diretos: { total: finais.size, telas: soma((r) => finais.has(r), 'n'), telasNoAr: soma((r) => finais.has(r), 'ar') },
      telas: { total: soma(() => true, 'n'), noAr: soma(() => true, 'ar') },
      parceiros: { total: await n('SELECT COUNT(*) AS n FROM isp_parceiro').catch(() => 0), ativos: await n('SELECT COUNT(*) AS n FROM isp_parceiro WHERE ativo = 1').catch(() => 0), negocios: parStatus, resumo: resumoPar },
      cobrancas: {
        abertoCents: fat.filter((f) => f.status === 'aberta').reduce((s, f) => s + Number(f.valor_cents), 0),
        vencidoCents: fat.filter((f) => f.status === 'aberta' && f.vencimento < hoje).reduce((s, f) => s + Number(f.valor_cents), 0),
        vencidas: fat.filter((f) => f.status === 'aberta' && f.vencimento < hoje).length,
        recebidoMesCents: fat.filter((f) => f.status === 'paga' && Number(f.pago_em) >= inicioMes).reduce((s, f) => s + Number(f.pago_valor_cents ?? f.valor_cents), 0),
        receitaMensalCents: mrr, contasPagantes: pagantes,
        comissaoConfirmadaMesCents: comissaoMes, comissaoAReceberCents: resumoPar.aReceber, comissaoEstimadaMensalCents: resumoPar.estimadoMensal,
      },
      listas: { indicacoes, vencidas, novas },
    });
  }));

  /* ------------------------------------------------------------------ revendas */
  r.get('/tenants', A('platform.view'), ah(async (req, res) => {
    const where = []; const args = [];
    if (req.query.status) { where.push('t.status = ?'); args.push(String(req.query.status)); }
    if (req.query.q) { const like = `%${text(req.query.q, 60).toLowerCase()}%`; where.push('(LOWER(t.name) LIKE ? OR LOWER(t.slug) LIKE ? OR LOWER(t.contact_email) LIKE ?)'); args.push(like, like, like); }
    where.push(`t.${NAO_CLIENTE}`); // os clientes finais aparecem dentro da revenda deles
    const rows = await db.all(`SELECT t.* FROM tenants t WHERE ${where.join(' AND ')} ORDER BY t.id`, args);
    const plans = new Map((await T.listPlans()).map((p) => [p.id, p]));
    const c = await countsByTenant();
    const ex = new Map((await db.all('SELECT * FROM isp_revenda')).map((x) => [Number(x.tenant_id), x]));
    const tipos = await tiposTopo();
    const marcas = await contasComMarca();
    const aguardando = await aguardandoPagamento();
    res.json(rows.map((t) => ({
      ...T.tenantDto(t, plans.get(Number(t.plan_id))), tipo: tipos.get(Number(t.id)) || 'revenda', marcaPropria: marcas.has(Number(t.id)), aguardandoPagamento: aguardando.has(Number(t.id)),
      ...extrasDto(ex.get(Number(t.id))),
      uso: { telas: c.telas.get(Number(t.id)) || 0, unidades: c.unidades.get(Number(t.id)) || 0, usuarios: c.usuarios.get(Number(t.id)) || 0 },
    })));
  }));

  async function uniqueSlug(base) {
    let slug = T.slugify(base) || 'revenda';
    if (slug.length < 2) slug = `${slug}-1`;
    for (let i = 1; await db.get('SELECT id FROM tenants WHERE slug = ?', [slug]); i++) slug = `${T.slugify(base).slice(0, 36)}-${i + 1}`;
    return slug;
  }

  r.post('/tenants', A('platform.tenants'), ah(async (req, res) => {
    const b = req.body || {};
    const tipo = TIPO_OK(b.tipo);
    const name = text(b.name, 80);
    if (name.length < 2) throw fail(400, `Informe o nome ${tipo === 'final' ? 'do cliente' : 'da revenda'} (2 a 80 caracteres).`);
    const slug = b.slug ? T.validSlug(String(b.slug).trim().toLowerCase()) : await uniqueSlug(name);
    if (await db.get('SELECT id FROM tenants WHERE slug = ?', [slug])) throw fail(409, 'Já existe uma revenda com esse identificador.');
    const settings = await T.getPlatformSettings();
    const plan = await T.getPlanByCode(b.planCode || settings.defaultPlanCode);
    if (!plan || !plan.active) throw fail(400, 'Plano inexistente ou inativo.');
    const contactEmail = text(b.contactEmail, 120).toLowerCase();
    if (contactEmail && !EMAIL.test(contactEmail)) throw fail(400, 'E-mail de contato inválido.');
    const adminUsername = String(b.adminUsername || contactEmail || '').trim().toLowerCase();
    if (!USERNAME_RE.test(adminUsername)) throw fail(400, 'Informe o usuário do administrador da revenda (3 a 64 caracteres; pode ser um e-mail).');
    if (await db.get('SELECT id FROM users WHERE username = ?', [adminUsername])) throw fail(400, 'Já existe um usuário com esse nome (o usuário é único na plataforma).');
    const generated = !b.adminPassword;
    const adminPassword = generated ? randomPassword() : String(b.adminPassword);
    checkPasswordPolicy(adminPassword, { username: adminUsername, production: config.production });
    const status = b.status === 'active' ? 'active' : 'trial';
    const ts = T.now();
    const trialDays = plan.trialDays > 0 ? plan.trialDays : settings.trialDays;
    // a revenda é sempre pessoa jurídica: CNPJ obrigatório; o usuário final pode ser CPF ou CNPJ
    const doc = T.cleanDocument(b.document);
    if (tipo === 'revenda' && doc.document_type !== 'cnpj') throw fail(400, 'Informe o CNPJ da revenda (a revenda é sempre pessoa jurídica).');
    if (tipo === 'final' && !doc.document_type) throw fail(400, 'Informe o CPF ou o CNPJ do cliente.');
    const id = await T.insertTenant({
      slug, name, status, plan_id: plan.id, contact_name: text(b.contactName, 80), contact_email: contactEmail, notes: text(b.notes, 1000),
      ...doc, phone: T.cleanPhone(b.phone), address: T.cleanAddress(b.address),
      trial_ends_at: status === 'trial' ? ts + trialDays * T.DAY : null,
    });
    try {
      await saveExtras(id, b);
      if (tipo === 'final') await setTipoTopo(id, 'final');
      if (b.marcaPropria === true) await ligarMarca(id, true); // a marca própria ligada já na criação
      const adminGroup = await access.createTenantGroups(id);
      await access.createUser({ username: adminUsername, name: text(b.contactName, 80) || adminUsername, password: adminPassword, mustChange: b.mustChange !== false, groupIds: [adminGroup] }, id);
    } catch (err) { // desfaz o cadastro pela metade
      await db.run('DELETE FROM user_groups WHERE group_id IN (SELECT id FROM access_groups WHERE tenant_id = ?)', [id]);
      await db.run('DELETE FROM users WHERE tenant_id = ?', [id]);
      await db.run('DELETE FROM access_groups WHERE tenant_id = ?', [id]);
      await db.run('DELETE FROM isp_revenda WHERE tenant_id = ?', [id]);
      await db.run('DELETE FROM isp_conta WHERE tenant_id = ?', [id]);
      await db.run('DELETE FROM tenants WHERE id = ?', [id]);
      T.invalidateTenants();
      throw err;
    }
    // cobrança "pelo sistema": a primeira mensalidade sai na hora no Asaas, com o e-mail ao cliente (server/revendas.js); com
    // a cobrança no Asaas, a conta fica suspensa até o pagamento e o acesso só vai por e-mail na liberação (server/liberacao.js)
    const cobranca = await primeiraCobranca(id, req.user.username);
    const link = config.platform.canonicalHost ? `https://${config.platform.canonicalHost}/admin/` : `${req.protocol}://${req.get('host')}/admin/`;
    if (cobranca?.gerada) {
      await bloquearAtePagar(id, cobranca.faturaId);
      aud(res, id, `criou ${tipo === 'final' ? 'o usuário final' : 'a revenda'} ${slug} (plano ${plan.code}); aguardando o pagamento da 1ª mensalidade (${cobranca.referencia})${cobranca.enviada ? ', cobrança enviada por e-mail' : ''}`);
      return res.status(201).json({ cobranca, aguardandoPagamento: true,
        email: { enviado: false, aguardando: true, motivo: 'o acesso vai por e-mail quando o pagamento for confirmado', link },
        tenant: { ...T.tenantDto(await T.getTenant(id), plan), ...(await loadExtras(id)), tipo, marcaPropria: (await contasComMarca()).has(Number(id)), aguardandoPagamento: true },
        admin: { username: adminUsername, password: null, mustChange: true, note: 'A senha provisória vai por e-mail com a liberação da conta (pagamento confirmado ou "Liberar agora").' },
      });
    }
    // o acesso por e-mail (o login é o e-mail de contato): link, login e a senha provisória
    const m = emailDeAcesso({ nome: text(b.contactName, 80) || name, titulo: 'Seu acesso ao DIGITAL ISP', link, login: adminUsername, senha: adminPassword,
      intro: `O cadastro ${tipo === 'final' ? 'da sua empresa' : 'da sua revenda'} no DIGITAL ISP está pronto. Entre no painel para cadastrar as telas${tipo === 'final' ? '' : ' e os seus clientes'}.`,
      linhas: [['Empresa', name], ['Documento', doc.document], ['Plano', plan.name]],
      // o passo a passo e os links de cada um (server/email-instrucoes.js)
      ...(tipo === 'final' ? instrucoesCliente(link, { origem: link.replace(/\/admin\/$/, '') }) : instrucoesRevenda(link)) });
    const email = { ...(await enviar({ para: contactEmail || (EMAIL.test(adminUsername) ? adminUsername : ''), assunto: m.assunto, texto: m.texto, html: m.html })), link };
    aud(res, id, `criou ${tipo === 'final' ? 'o usuário final' : 'a revenda'} ${slug} (plano ${plan.code}${b.marcaPropria === true ? ', com a marca própria' : ''}${email.enviado ? '; acesso enviado por e-mail' : ''}${cobranca?.enviada ? `; 1ª mensalidade (${cobranca.referencia}) enviada por e-mail com boleto e Pix` : ''})`);
    res.status(201).json({ email, cobranca,
      tenant: { ...T.tenantDto(await T.getTenant(id), plan), ...(await loadExtras(id)), tipo, marcaPropria: (await contasComMarca()).has(Number(id)) },
      admin: { username: adminUsername, password: generated ? adminPassword : null, mustChange: b.mustChange !== false, note: generated ? 'Senha gerada: mostrada só desta vez.' : 'Senha definida por você.' },
    });
  }));

  r.get('/tenants/:id', A('platform.view'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    const plan = await T.effectivePlan(t);
    const c = await countsByTenant();
    const lib = await liberacaoDe(t.id);
    res.json({ ...T.tenantDto(t, plan), ...(await loadExtras(t.id)), tipo: (await tiposTopo()).get(Number(t.id)) || 'revenda', marcaPropria: (await contasComMarca()).has(Number(t.id)), plan,
      aguardandoPagamento: Boolean(lib?.aguardando && t.status === 'suspended'), liberacao: lib, admins: await access.tenantAdmins(t.id),
      uso: { telas: c.telas.get(Number(t.id)) || 0, unidades: c.unidades.get(Number(t.id)) || 0, usuarios: c.usuarios.get(Number(t.id)) || 0 } });
  }));

  r.patch('/tenants/:id', A('platform.tenants'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    const b = req.body || {};
    const f = {};
    if (b.name !== undefined) { const name = text(b.name, 80); if (name.length < 2) throw fail(400, 'Nome inválido.'); f.name = name; }
    if (b.slug !== undefined && b.slug !== t.slug) {
      // o identificador é o endereço de entrada dos clientes da revenda: /c/<identificador>
      const slug = T.validSlug(String(b.slug).trim().toLowerCase());
      if (await db.get('SELECT id FROM tenants WHERE slug = ? AND id <> ?', [slug, t.id])) throw fail(409, 'Já existe uma revenda com esse identificador.');
      f.slug = slug;
    }
    if (b.contactName !== undefined) f.contact_name = text(b.contactName, 80);
    if (b.contactEmail !== undefined) { const e = text(b.contactEmail, 120).toLowerCase(); if (e && !EMAIL.test(e)) throw fail(400, 'E-mail de contato inválido.'); f.contact_email = e; }
    if (b.notes !== undefined) f.notes = text(b.notes, 1000);
    if (b.phone !== undefined) f.phone = T.cleanPhone(b.phone);
    if (b.address !== undefined) f.address = T.cleanAddress(b.address);
    const tipoAtual = (await tiposTopo()).get(Number(t.id)) || 'revenda';
    const tipo = b.tipo !== undefined ? TIPO_OK(b.tipo) : tipoAtual;
    if (b.document !== undefined) {
      const doc = T.cleanDocument(b.document);
      if (tipo === 'revenda' && doc.document_type !== 'cnpj') throw fail(400, 'Informe o CNPJ da revenda (a revenda é sempre pessoa jurídica).');
      if (tipo === 'final' && !doc.document_type) throw fail(400, 'Informe o CPF ou o CNPJ do cliente.');
      Object.assign(f, doc);
    }
    if (b.planCode !== undefined) {
      const plan = await T.getPlanByCode(b.planCode);
      if (!plan || !plan.active) throw fail(400, 'Plano inexistente ou inativo.');
      f.plan_id = plan.id;
    }
    if (tipo !== tipoAtual) await setTipoTopo(t.id, tipo); // antes do resto: com clientes, não vira usuário final
    if (Object.keys(f).length) await T.updateTenant(t.id, f);
    await saveExtras(t.id, b);
    let marcaMsg = '';
    if (typeof b.marcaPropria === 'boolean' && b.marcaPropria !== (await contasComMarca()).has(Number(t.id))) {
      await ligarMarca(t.id, b.marcaPropria);
      marcaMsg = ` (${b.marcaPropria ? 'ligou' : 'desligou'} a marca própria)`;
    }
    if (b.status !== undefined) {
      if (!T.TENANT_STATUS.includes(b.status)) throw fail(400, 'Situação inválida.');
      await T.setTenantStatus(t.id, b.status);
    }
    T.invalidateTenants();
    aud(res, t.id, `alterou a revenda ${t.slug}${marcaMsg}`);
    const fresh = await T.getTenant(t.id);
    res.json({ ...T.tenantDto(fresh, await T.effectivePlan(fresh)), ...(await loadExtras(t.id)), tipo, marcaPropria: (await contasComMarca()).has(Number(t.id)) });
  }));

  r.post('/tenants/:id/impersonate', A('platform.impersonate'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    aud(res, t.id, `entrou no painel da revenda ${t.slug}`);
    res.json(access.issueImpersonation(req.user, t.id));
  }));

  // o módulo Prefeitura da revenda e de cada cliente dela: desligado por padrão; o superadmin liga conta por conta
  r.get('/tenants/:id/prefeitura', A('platform.view'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    const on = await contasComPrefeitura();
    const clientes = [];
    for (const id of await clientesDe(t.id)) { const c = await T.getTenant(id); if (c) clientes.push({ id: Number(c.id), name: c.name, on: on.has(Number(c.id)) }); }
    clientes.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    res.set('Cache-Control', 'no-store').json({ revenda: { id: Number(t.id), name: t.name, on: on.has(Number(t.id)) }, clientes });
  }));
  r.put('/tenants/:id/prefeitura/:conta', A('platform.tenants'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    const conta = Number(req.params.conta);
    if (conta !== Number(t.id) && !(await clientesDe(t.id)).includes(conta)) throw fail(404, 'A conta não é desta revenda.');
    const on = Boolean(req.body?.on);
    await ligarPrefeitura(conta, on);
    T.invalidateTenants();
    aud(res, conta, `${on ? 'ligou' : 'desligou'} o módulo Prefeitura da conta #${conta} (revenda ${t.slug})`);
    res.json({ id: conta, on });
  }));

  // os layouts de demonstração (o fim da aba Layouts): por padrão só a conta principal; o superadmin liga outra revenda
  r.get('/tenants/:id/demo', A('platform.view'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    res.set('Cache-Control', 'no-store').json({ id: Number(t.id), on: await demoLigada(t.id) });
  }));
  r.put('/tenants/:id/demo', A('platform.tenants'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    const on = Boolean(req.body?.on);
    await ligarDemo(t.id, on);
    aud(res, t.id, `${on ? 'ligou' : 'desligou'} os layouts de demonstração da revenda ${t.slug}`);
    res.json({ id: Number(t.id), on });
  }));

  // a revenda esqueceu a senha: gera uma nova para o administrador dela (mostrada uma vez; troca no primeiro acesso)
  r.post('/tenants/:id/senha', A('platform.tenants'), ah(async (req, res) => {
    const t = await tenantOr404(idParam(req));
    const u = (await access.tenantAdmins(t.id))[0];
    if (!u) throw fail(404, 'A revenda não tem administrador.');
    const password = randomPassword();
    await access.resetPassword(u.id, password, { mustChange: true }, t.id);
    if (!u.active) await db.run('UPDATE users SET active = 1 WHERE id = ?', [u.id]);
    const link = config.platform.canonicalHost ? `https://${config.platform.canonicalHost}/admin/` : `${req.protocol}://${req.get('host')}/admin/`;
    const m = emailDeAcesso({ nome: t.contact_name || t.name, titulo: 'Sua nova senha do DIGITAL ISP', link, login: u.username, senha: password, intro: 'Uma nova senha provisória foi gerada para o seu acesso ao painel.' });
    const email = { ...(await enviar({ para: t.contact_email || (EMAIL.test(u.username) ? u.username : ''), assunto: m.assunto, texto: m.texto, html: m.html })), link };
    aud(res, t.id, `gerou nova senha para a revenda ${t.slug}${email.enviado ? ' (enviada por e-mail)' : ''}`);
    res.json({ login: u.username, senha: password, email });
  }));

  /* ------------------------------------------------------------------ perfis de funcionalidades e planos das revendas */
  // Herdados do NEXA (c51d2469). O plano por número de telas, os planos dos clientes finais e a cobrança vêm no passo 3.
  mountFeatureProfiles(r, { A, ah, aud });
  mountLiberacao(r, { A, ah, aud }); // "Liberar agora" da conta que aguarda a 1ª mensalidade (server/liberacao.js)
  mountRevendas(r, { A, ah, aud }); // mapa do Brasil e cobranças das revendas (server/revendas.js)
  /** Perfil pedido no plano: profileId (número; null = funcionalidades próprias) ou profileCode. undefined = não mexe. */
  const profileOf = async (b) => {
    if (b.profileId === undefined && b.profileCode === undefined) return undefined;
    if (b.profileId === null || b.profileCode === null || b.profileCode === '') return null;
    const row = b.profileId !== undefined
      ? await db.get('SELECT id FROM feature_profiles WHERE id = ?', [Number(b.profileId)])
      : await db.get('SELECT id FROM feature_profiles WHERE code = ?', [String(b.profileCode).trim().toLowerCase()]);
    if (!row) throw fail(400, 'Perfil de funcionalidades inexistente.');
    return Number(row.id);
  };
  const planInput = (b, cur = null) => {
    const out = {};
    if (!cur || b.code !== undefined) {
      const code = String(b.code ?? '').trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(code)) throw fail(400, 'Código do plano: 2 a 40 caracteres (letras minúsculas, números, hífen e sublinhado).');
      out.code = code;
    }
    if (!cur || b.name !== undefined) { const n = text(b.name, 60); if (n.length < 2) throw fail(400, 'Nome do plano: 2 a 60 caracteres.'); out.name = n; }
    if (b.description !== undefined) out.description = text(b.description, 300);
    if (b.priceCents !== undefined || !cur) { const p = Number(b.priceCents ?? 0); if (!Number.isInteger(p) || p < 0 || p > 100_000_000) throw fail(400, 'Preço (priceCents): inteiro em centavos, 0 ou mais.'); out.price_cents = p; }
    if (b.currency !== undefined) { const c = String(b.currency).toLowerCase(); if (!/^[a-z]{3}$/.test(c)) throw fail(400, 'Moeda: código de 3 letras (ex.: brl).'); out.currency = c; }
    if (b.interval !== undefined) { if (!['month', 'year'].includes(b.interval)) throw fail(400, 'Intervalo: month ou year.'); out.interval = b.interval; }
    if (b.trialDays !== undefined) { const d = Number(b.trialDays); if (!Number.isInteger(d) || d < 0 || d > 365) throw fail(400, 'Dias de teste: 0 a 365.'); out.trial_days = d; }
    if (b.limits !== undefined) out.limits = JSON.stringify(T.cleanLimits(b.limits));
    else if (!cur) out.limits = JSON.stringify(T.cleanLimits({}));
    if (b.features !== undefined) out.features = JSON.stringify(storedFeatures(b.features));
    else if (!cur) out.features = JSON.stringify(storedFeatures({}));
    if (b.active !== undefined) out.active = b.active ? 1 : 0;
    if (b.public !== undefined) out.public = b.public ? 1 : 0;
    if (b.sort !== undefined) { const s = Number(b.sort); if (!Number.isInteger(s)) throw fail(400, 'Ordem (sort): número inteiro.'); out.sort = s; }
    return out;
  };

  r.get('/plans', A('platform.view'), ah(async (_req, res) => {
    const hidden = await hiddenCodes();
    res.json((await T.listPlans()).map((p) => ({ ...p, siteVisible: p.code !== T.UNLIMITED_PLAN && !hidden.has(p.code) })));
  }));
  r.post('/plans', A('platform.plans'), ah(async (req, res) => {
    const f = planInput(req.body || {});
    const profileId = await profileOf(req.body || {});
    if (await db.get('SELECT id FROM plans WHERE code = ?', [f.code])) throw fail(409, 'Já existe um plano com esse código.');
    const id = await db.insert('INSERT INTO plans(code,name,description,price_cents,currency,interval,trial_days,limits,features,active,public,sort,gateway_refs,created_at,profile_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [f.code, f.name, f.description ?? '', f.price_cents, f.currency ?? 'brl', f.interval ?? 'month', f.trial_days ?? 0, f.limits, f.features, f.active ?? 1, f.public ?? 1, f.sort ?? 0, '{}', Date.now(), profileId ?? null]);
    T.invalidateTenants();
    aud(res, null, `criou o plano ${f.code}${profileId ? ` (perfil #${profileId})` : ''}`);
    res.status(201).json(await T.planDto(await db.get('SELECT * FROM plans WHERE id = ?', [id])));
  }));
  r.patch('/plans/:id', A('platform.plans'), ah(async (req, res) => {
    const cur = await db.get('SELECT * FROM plans WHERE id = ?', [idParam(req)]);
    if (!cur) throw fail(404, 'Plano inexistente.');
    const b = req.body || {};
    if (cur.code === T.UNLIMITED_PLAN && (b.limits !== undefined || b.features !== undefined || b.code !== undefined || b.active === false || (b.profileId != null || (b.profileCode != null && b.profileCode !== '')))) throw fail(400, 'O plano Ilimitado é fixo: não dá para mudar código, limites ou recursos, nem desativá-lo.');
    const f = planInput(b, cur);
    const profileId = await profileOf(b);
    if (profileId !== undefined) f.profile_id = profileId;
    if (f.code && f.code !== cur.code && await db.get('SELECT id FROM plans WHERE code = ?', [f.code])) throw fail(409, 'Já existe um plano com esse código.');
    if (b.siteVisible !== undefined && cur.code !== T.UNLIMITED_PLAN) await setSiteVisible(f.code || cur.code, Boolean(b.siteVisible));
    const keys = Object.keys(f);
    if (keys.length) await db.run(`UPDATE plans SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => f[k]), cur.id]);
    T.invalidateTenants();
    aud(res, null, `alterou o plano ${cur.code}: ${keys.join(', ')}`);
    res.json(await T.planDto(await db.get('SELECT * FROM plans WHERE id = ?', [cur.id])));
  }));
  r.delete('/plans/:id', A('platform.plans'), ah(async (req, res) => {
    const cur = await db.get('SELECT * FROM plans WHERE id = ?', [idParam(req)]);
    if (!cur) throw fail(404, 'Plano inexistente.');
    if (cur.code === T.UNLIMITED_PLAN) throw fail(400, 'O plano Ilimitado não pode ser excluído.');
    const n = Number((await db.get('SELECT COUNT(*) AS n FROM tenants WHERE plan_id = ?', [cur.id])).n);
    if (n) throw fail(409, `Há ${n} revenda(s) neste plano. Mude o plano delas antes de excluir (ou apenas desative o plano).`);
    if ((await T.getPlatformSettings()).defaultPlanCode === cur.code) throw fail(409, 'Este é o plano padrão das novas revendas. Troque o plano padrão antes de excluir.');
    await db.run('DELETE FROM plans WHERE id = ?', [cur.id]);
    T.invalidateTenants();
    aud(res, null, `excluiu o plano ${cur.code}`);
    res.json({ ok: true });
  }));

  app.use('/api/platform', r);
}

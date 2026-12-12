// PARCEIROS COMERCIAIS (DIGITAL ISP): agentes comerciais, pessoa física (CPF) ou jurídica (CNPJ), que indicam clientes e
// ganham uma porcentagem de cada negócio. Não é a revenda (o provedor, tenant): o parceiro não tem telas no sistema, só os
// negócios que indicou. Os cálculos ficam em server/parceiros-core.js.
//
//   /api/platform/parceiros/*   o superadmin: cadastro, login, % por negócio, pagamento do cliente e repasse ao parceiro
//   /api/parceiro/*             o painel do parceiro (/parceiro/), login próprio (fora de users): só os negócios DELE
//   /api/parceiro-demo/:token   o link de DEMONSTRAÇÃO (/parceiro/demo/<token>): a tela simulada, sem login
//   /api/parceiro-controle/:token o link de CONTROLE (/parceiro/controle/<token>): o celular do parceiro troca o que a
//                               demonstração mostra (rodízio automático ou um layout fixo, o nome do cliente na faixa)
//
// O contrato e a cobrança ficam com o dono: o sistema não cobra o cliente nem paga o parceiro, só registra e calcula.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHmac } from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { config } from './config.js';
import { needsPlatform, audit } from './auth.js';
import { hashPassword, verifyPassword, DUMMY_HASH, checkPasswordPolicy, USERNAME_RE, createSessions } from './authcore.js';
import * as T from './tenancy.js';
import { clientIp } from './clientip.js';
import { createLimiter } from './ratelimit.js';
import * as C from './parceiros-core.js';
import { cenasDemo, DESENHOS_IDS, DESENHO_NOMES } from './parceiros-cenas.js';
import { fetchFeed } from './tvcorp-fontes.js';
import { stationOf, RADIOS_FILE } from './radios.js';
import { enviar, emailDeAcesso } from './email.js';
import { instrucoesParceiro } from './email-instrucoes.js';

const { fail } = T;
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const longText = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UFS = new Set(['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']);
const PIX_TIPOS = new Set(['', 'cpf', 'cnpj', 'email', 'telefone', 'aleatoria']);
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const novoToken = () => randomBytes(24).toString('base64url');
const idOf = (v, rotulo = 'Id') => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw fail(400, `${rotulo} inválido.`); return n; };
const noStore = (res) => res.set('Cache-Control', 'no-store');
const randomPassword = () => {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...randomBytes(14)].map((b) => abc[b % abc.length]).join('');
};
const LOCK_AFTER = 5;
const LOCK_MS = 5 * 60 * 1000;
const SESSION_MS = 7 * 24 * 3600 * 1000; // o parceiro usa no celular: uma semana
const ENTRAR_MS = 3600 * 1000; // o superadmin entrando como o parceiro (sem senha): 1 hora

// sessões próprias do parceiro: outra chave (um token da revenda ou da equipe nunca vale aqui, e vice-versa)
const sessions = createSessions(createHmac('sha256', config.sessionSecret || randomBytes(32).toString('hex')).update('parceiros-comerciais').digest('hex'));

const uf = (v) => { const s = text(v, 2).toUpperCase(); if (s && !UFS.has(s)) throw fail(400, 'UF inválida (use a sigla do estado, ex.: SP).'); return s; };
const email = (v) => { const e = text(v, 120).toLowerCase(); if (e && !EMAIL.test(e)) throw fail(400, 'E-mail inválido.'); return e; };
const pct = (v) => { try { return C.limparPct(v); } catch (e) { throw fail(400, e.message); } };
const cents = (v, o) => { try { return C.limparCentavos(v, o); } catch (e) { throw fail(400, e.message); } };
const docOf = (v) => T.cleanDocument(v); // { document, document_type }

/* ------------------------------------------------------------------ DTOs */
export function parceiroDto(p) {
  return {
    id: Number(p.id), tipo: p.tipo === 'pj' ? 'pj' : 'pf', nome: p.nome, fantasia: p.fantasia || '', documento: p.documento || null,
    email: p.email || '', telefone: p.telefone || '', uf: p.uf || '', municipio: p.municipio || '',
    pixTipo: p.pix_tipo || '', pixChave: p.pix_chave || '', banco: p.banco || '',
    comissaoPadrao: p.comissao_padrao == null ? null : Number(p.comissao_padrao),
    ativo: Boolean(Number(p.ativo)), login: p.login, mustChange: Boolean(Number(p.must_change)),
    lastLogin: p.last_login == null ? null : Number(p.last_login), createdAt: Number(p.created_at),
  };
}
const negocioBase = (n) => ({
  id: Number(n.id), parceiroId: Number(n.parceiro_id), clienteNome: n.cliente_nome, clienteTipo: n.cliente_tipo === 'pf' ? 'pf' : 'pj',
  documento: n.documento || null, contato: n.contato || '', telefone: n.telefone || '', email: n.email || '', uf: n.uf || '',
  municipio: n.municipio || '', segmento: n.segmento || '', telasPrevistas: Number(n.telas_previstas) || 0,
  mensalidadeCents: n.mensalidade_cents == null ? null : Number(n.mensalidade_cents),
  comissaoPct: n.comissao_pct == null ? null : Number(n.comissao_pct), comissaoModo: n.comissao_modo === 'unica' ? 'unica' : 'recorrente',
  status: C.STATUS_NEGOCIO[n.status] ? n.status : 'lead', obsParceiro: n.obs_parceiro || '', origem: n.origem || 'parceiro',
  createdAt: Number(n.created_at), updatedAt: Number(n.updated_at) || null,
});
const lancamentoDto = (l, nomes = null) => ({
  id: Number(l.id), negocioId: Number(l.negocio_id), parceiroId: Number(l.parceiro_id), clienteNome: nomes?.get(Number(l.negocio_id)) ?? null,
  referencia: l.referencia, valorPagoCents: Number(l.valor_pago_cents), comissaoPct: Number(l.comissao_pct), comissaoCents: Number(l.comissao_cents),
  pagoEm: l.pago_em == null ? null : Number(l.pago_em), repassadoEm: l.repassado_em == null ? null : Number(l.repassado_em), obs: l.obs || '',
});

/** As telas no ar de cada conta (a revenda soma as dos clientes finais dela), numa consulta. */
async function telasPorConta() {
  const rows = await db.all(`SELECT COALESCE((SELECT c.revenda_id FROM isp_conta c WHERE c.tenant_id = x.tenant_id AND c.tipo = 'cliente'), x.tenant_id) AS r, COUNT(*) AS n
    FROM telas_devices x WHERE x.revoked_at IS NULL GROUP BY 1`).catch(() => []);
  return new Map(rows.map((x) => [Number(x.r), Number(x.n)]));
}

/** Os negócios e os lançamentos de um parceiro (ou de todos: parceiroId null), já como DTO, com o estimado de cada um. */
async function carregar(parceiroId, { interno }) {
  const w = parceiroId == null ? '' : ' WHERE parceiro_id = ?';
  const a = parceiroId == null ? [] : [parceiroId];
  const [ns, ls, telas] = await Promise.all([
    db.all(`SELECT * FROM isp_parceiro_negocio${w} ORDER BY id DESC`, a),
    db.all(`SELECT * FROM isp_parceiro_lancamento${w} ORDER BY referencia DESC, id DESC`, a),
    telasPorConta(),
  ]);
  const contas = new Map();
  if (interno) {
    const ids = [...new Set(ns.map((n) => Number(n.tenant_id)).filter(Boolean))];
    for (const id of ids) { const t = await T.getTenant(id); if (t) contas.set(id, { id, nome: t.name, status: t.status }); }
  }
  const pagos = new Map();
  for (const l of ls) if (l.pago_em) pagos.set(Number(l.negocio_id), (pagos.get(Number(l.negocio_id)) || 0) + 1);
  const nomes = new Map(ns.map((n) => [Number(n.id), n.cliente_nome]));
  const negocios = ns.map((n) => {
    const d = negocioBase(n);
    const tid = n.tenant_id == null ? null : Number(n.tenant_id);
    d.telasNoAr = tid ? telas.get(tid) || 0 : null;
    d.contaVinculada = Boolean(tid);
    d.estimadoCents = C.estimadoDoNegocio(d, pagos.get(d.id) || 0);
    d.potencialCents = C.potencialDoNegocio(d);
    if (interno) { d.tenantId = tid; d.conta = tid ? contas.get(tid) || null : null; d.obsInterna = n.obs_interna || ''; }
    return d;
  });
  const lancamentos = ls.map((l) => lancamentoDto(l, nomes));
  return { negocios, lancamentos, resumo: C.resumoParceiro(negocios, lancamentos) };
}

/* ------------------------------------------------------------------ o material de divulgação (arquivos que já existem) */
function montarMaterial(root) {
  const lista = (dir, url, filtro = () => true) => {
    try { return fs.readdirSync(path.join(root, dir)).filter((f) => /\.(png|jpe?g|webp|svg|pdf)$/i.test(f) && filtro(f)).sort().map((f) => ({ nome: f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), url: `${url}/${f}`, arquivo: f })); } catch { return []; }
  };
  const grupos = [
    { id: 'kit', titulo: 'Kit de apresentação', itens: lista('marca', '/marca', (f) => /apresentacao/i.test(f)) },
    { id: 'exemplos', titulo: 'Exemplos de telas (para mostrar ao cliente)', itens: lista('site/img/exemplos', '/img/exemplos', (f) => /1600/.test(f)) },
    { id: 'layouts', titulo: 'Layouts prontos', itens: lista('site/img/layouts', '/img/layouts', (f) => /1600/.test(f)) },
    { id: 'aparelhos', titulo: 'Aparelhos compatíveis', itens: lista('site/img/aparelhos', '/img/aparelhos') },
    { id: 'logos', titulo: 'Logomarca DIGITAL ISP', itens: [...lista('marca/png', '/marca/png', (f) => /1200px/.test(f)), ...lista('marca/svg', '/marca/svg')] },
  ].filter((g) => g.itens.length);
  let modelos = [];
  try {
    modelos = JSON.parse(fs.readFileSync(path.join(root, 'modelos-slides', 'modelos.json'), 'utf8'))
      .map((m) => ({ id: m.id, setor: m.setor, nome: m.nome, mini: `/modelos-slides/mini/${m.arquivo}`, url: `/modelos-slides/${m.arquivo}` }));
  } catch { /* sem os modelos */ }
  return { grupos, modelos, links: [{ titulo: 'Site DIGITAL ISP', url: 'https://www.digitalisp.com.br/' }] };
}

/* ------------------------------------------------------------------ autenticação do parceiro */
async function parceiroDoToken(req) {
  const tok = (req.get('authorization') || '').replace(/^Bearer /i, '');
  const s = sessions.read(tok);
  if (!s) return null;
  const p = await db.get('SELECT * FROM isp_parceiro WHERE id = ?', [s.uid]);
  if (!p || !Number(p.ativo) || Number(p.token_ver) !== Number(s.ver)) return null;
  if (s.imp != null) p.imp = s.imp; // o superadmin entrou como o parceiro (sem a senha dele)
  return p;
}
const emitir = (p) => ({ token: sessions.issue({ id: Number(p.id), ver: Number(p.token_ver) }, { ttlMs: SESSION_MS }), expiresAt: Date.now() + SESSION_MS });

/**
 * Monta as rotas. demo: { conta: () => id da conta que alimenta a demonstração, publica: (tid, req) => corpo da demonstração }.
 */
export function mountParceiros(app, { demoPublica = null, root = config.root, now = () => Date.now() } = {}) {
  const material = montarMaterial(root);
  let modelosCru = null; // modelos-slides/modelos.json inteiro (as artes das cenas da demonstração), lido uma vez
  const lerModelos = () => (modelosCru ||= JSON.parse(fs.readFileSync(path.join(root, 'modelos-slides', 'modelos.json'), 'utf8')));
  const CONTA_KEY = 'parceiros.demo.conta';
  const contaDemo = async () => { const n = Number(await getSetting(CONTA_KEY, String(T.DEFAULT_TENANT_ID))); return Number.isInteger(n) && n > 0 ? n : T.DEFAULT_TENANT_ID; };
  const links = (p, req) => {
    const base = `${req.protocol}://${req.get('host')}`;
    return { demo: p.demo_token ? `${base}/revenda/demo/${p.demo_token}` : null, controle: p.controle_token ? `${base}/revenda/controle/${p.controle_token}` : null };
  };
  const garantirTokens = async (p, qual = null) => {
    const f = {};
    if (!p.demo_token || qual === 'demo' || qual === 'ambos') f.demo_token = novoToken();
    if (!p.controle_token || qual === 'controle' || qual === 'ambos') f.controle_token = novoToken();
    if (Object.keys(f).length) {
      await db.run(`UPDATE isp_parceiro SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(f), p.id]);
      Object.assign(p, f);
    }
    return p;
  };
  // o endereço do painel do parceiro que vai no e-mail: o do site (CANONICAL_HOST) ou o deste pedido
  const painelUrl = (req) => (config.platform?.canonicalHost ? `https://${config.platform.canonicalHost}/revenda/` : `${req.protocol}://${req.get('host')}/revenda/`);
  /** Manda o acesso (link, login e senha provisória) por e-mail. Nunca falha o cadastro: devolve { enviado, para, motivo }. */
  const mandarAcesso = async (req, p, senha, novo) => {
    const tipoDoc = p.tipo === 'pj' ? 'CNPJ' : 'CPF';
    const m = emailDeAcesso({
      nome: p.fantasia || p.nome, link: painelUrl(req), login: p.login, senha,
      titulo: novo ? 'Seu acesso de parceiro DIGITAL ISP' : 'Sua nova senha de parceiro DIGITAL ISP',
      intro: novo ? 'Seu cadastro de parceiro comercial DIGITAL ISP está pronto. No painel você indica clientes, acompanha as comissões e abre a demonstração para os seus clientes.' : 'Uma nova senha provisória foi gerada para o seu acesso de parceiro.',
      linhas: novo ? [['Nome', p.nome], [tipoDoc, p.documento], ['Telefone', p.telefone], ['Chave PIX', p.pix_chave], ['Comissão padrão', p.comissao_padrao != null ? `${String(p.comissao_padrao).replace('.', ',')}%` : '']] : [],
      // o cadastro novo leva o passo a passo e os links da demonstração e do controle (no endereço do site, https)
      ...(novo ? instrucoesParceiro(painelUrl(req), (() => { const o = painelUrl(req).replace(/\/revenda\/$/, ''); return { demo: p.demo_token ? `${o}/revenda/demo/${p.demo_token}` : null, controle: p.controle_token ? `${o}/revenda/controle/${p.controle_token}` : null }; })()) : {}),
    });
    const r = await enviar({ para: p.email, assunto: m.assunto, texto: m.texto, html: m.html });
    return { ...r, para: p.email || null, link: painelUrl(req) };
  };
  const estadoDe = (p) => { let e = {}; try { e = JSON.parse(p.demo_estado || '{}') || {}; } catch { /* estragado */ } return { ...C.limparEstadoDemo(e, {}), v: Number(e.v) || 0, em: Number(e.em) || 0 }; };

  /* ================================================================== o superadmin */
  const r = express.Router();
  const VER = needsPlatform('platform.view');
  const EDIT = needsPlatform('platform.tenants', 'platform.billing');
  const aud = (res, detail) => { res.locals.audit = detail; };
  const parceiroOr404 = async (id) => { const p = await db.get('SELECT * FROM isp_parceiro WHERE id = ?', [idOf(id)]); if (!p) throw fail(404, 'Parceiro inexistente.'); return p; };
  const negocioOr404 = async (id) => { const n = await db.get('SELECT * FROM isp_parceiro_negocio WHERE id = ?', [idOf(id)]); if (!n) throw fail(404, 'Negócio inexistente.'); return n; };

  /** Os campos do parceiro vindos do formulário (b), para criar (cur null) ou alterar. */
  const camposParceiro = (b, cur = null) => {
    const f = {};
    const tipo = b.tipo !== undefined ? (b.tipo === 'pj' ? 'pj' : 'pf') : cur?.tipo || 'pf';
    if (!cur || b.tipo !== undefined) f.tipo = tipo;
    if (!cur || b.nome !== undefined) { const n = text(b.nome, 100); if (n.length < 2) throw fail(400, 'Informe o nome do parceiro (2 a 100 caracteres).'); f.nome = n; }
    if (b.fantasia !== undefined) f.fantasia = text(b.fantasia, 100);
    if (!cur || b.documento !== undefined || b.tipo !== undefined) {
      const d = docOf(b.documento !== undefined ? b.documento : cur?.documento);
      if (d.document_type && d.document_type !== (tipo === 'pj' ? 'cnpj' : 'cpf')) throw fail(400, tipo === 'pj' ? 'Pessoa jurídica: informe o CNPJ.' : 'Pessoa física: informe o CPF.');
      f.documento = d.document; f.documento_tipo = d.document_type;
    }
    if (b.email !== undefined) f.email = email(b.email);
    if (b.telefone !== undefined) f.telefone = T.cleanPhone(b.telefone);
    if (b.uf !== undefined) f.uf = uf(b.uf);
    if (b.municipio !== undefined) f.municipio = text(b.municipio, 80);
    if (b.pixTipo !== undefined) { const t = String(b.pixTipo || ''); if (!PIX_TIPOS.has(t)) throw fail(400, 'Tipo da chave PIX inválido.'); f.pix_tipo = t; }
    if (b.pixChave !== undefined) f.pix_chave = text(b.pixChave, 140);
    if (b.banco !== undefined) f.banco = text(b.banco, 200);
    if (b.comissaoPadrao !== undefined) f.comissao_padrao = pct(b.comissaoPadrao);
    if (b.ativo !== undefined) f.ativo = b.ativo ? 1 : 0;
    if (b.obs !== undefined) f.obs = longText(b.obs, 2000);
    return f;
  };

  r.get('/', VER, ah(async (_req, res) => {
    const ps = await db.all('SELECT * FROM isp_parceiro ORDER BY nome');
    const { negocios, lancamentos } = await carregar(null, { interno: true });
    const lista = ps.map((p) => {
      const ns = negocios.filter((n) => n.parceiroId === Number(p.id));
      const ls = lancamentos.filter((l) => l.parceiroId === Number(p.id));
      return { ...parceiroDto(p), resumo: C.resumoParceiro(ns, ls) };
    });
    noStore(res).json({ parceiros: lista, total: C.resumoParceiro(negocios, lancamentos), contaDemo: await contaDemo() });
  }));

  r.post('/', EDIT, ah(async (req, res) => {
    const b = req.body || {};
    const f = camposParceiro(b);
    const login = String(b.login || f.email || '').trim().toLowerCase();
    if (!USERNAME_RE.test(login)) throw fail(400, 'Informe o login do parceiro (3 a 64 caracteres; pode ser o e-mail).');
    if (await db.get('SELECT id FROM isp_parceiro WHERE login = ?', [login])) throw fail(409, 'Já existe um parceiro com esse login.');
    if (await db.get('SELECT id FROM users WHERE username = ?', [login])) throw fail(409, 'Esse login já é de um usuário do painel. Escolha outro.');
    const gerada = !b.senha;
    const senha = gerada ? randomPassword() : String(b.senha);
    try { checkPasswordPolicy(senha, { username: login, production: config.production }); } catch (e) { throw fail(400, e.message); }
    const t = now();
    const cols = { ...f, login, senha_hash: await hashPassword(senha), must_change: b.mustChange === false ? 0 : 1, created_at: t, updated_at: t, demo_token: novoToken(), controle_token: novoToken(), demo_estado: '{}' };
    const id = await db.insert(`INSERT INTO isp_parceiro(${Object.keys(cols).join(',')}) VALUES(${Object.keys(cols).map(() => '?').join(',')})`, Object.values(cols));
    const novo = await db.get('SELECT * FROM isp_parceiro WHERE id = ?', [id]);
    const email = await mandarAcesso(req, novo, senha, true);
    aud(res, `cadastrou o parceiro comercial #${id} ${f.nome} (login ${login}${email.enviado ? `; acesso enviado por e-mail` : ''})`);
    res.status(201).json({ parceiro: parceiroDto(novo), acesso: { login, senha: gerada ? senha : null, link: email.link, nota: gerada ? 'Senha gerada: mostrada só desta vez.' : 'Senha definida por você.' }, email });
  }));

  r.get('/config', VER, ah(async (_req, res) => noStore(res).json({ contaDemo: await contaDemo() })));
  r.put('/config', needsPlatform('platform.tenants'), ah(async (req, res) => {
    const id = idOf(req.body?.contaDemo, 'Conta');
    if (!(await T.getTenant(id))) throw fail(404, 'Conta inexistente.');
    await setSetting(CONTA_KEY, String(id));
    demoCache.clear();
    aud(res, `a demonstração dos parceiros comerciais passou a usar a conta #${id}`);
    res.json({ contaDemo: id });
  }));

  r.get('/:id', VER, ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    await garantirTokens(p);
    noStore(res).json({ parceiro: { ...parceiroDto(p), obs: p.obs || '' }, links: links(p, req), ...(await carregar(Number(p.id), { interno: true })) });
  }));

  r.patch('/:id', EDIT, ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    const b = req.body || {};
    const f = camposParceiro(b, p);
    if (b.login !== undefined) {
      const login = String(b.login).trim().toLowerCase();
      if (!USERNAME_RE.test(login)) throw fail(400, 'Login inválido (3 a 64 caracteres).');
      if (login !== p.login) {
        if (await db.get('SELECT id FROM isp_parceiro WHERE login = ? AND id <> ?', [login, p.id]) || await db.get('SELECT id FROM users WHERE username = ?', [login])) throw fail(409, 'Esse login já está em uso.');
        f.login = login;
      }
    }
    if (f.ativo === 0) f.token_ver = Number(p.token_ver) + 1; // desativar derruba as sessões abertas
    f.updated_at = now();
    await db.run(`UPDATE isp_parceiro SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(f), p.id]);
    aud(res, `alterou o parceiro comercial #${p.id} ${p.nome}`);
    res.json({ parceiro: parceiroDto(await db.get('SELECT * FROM isp_parceiro WHERE id = ?', [p.id])) });
  }));

  r.post('/:id/senha', needsPlatform('platform.tenants'), ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    const senha = randomPassword();
    await db.run('UPDATE isp_parceiro SET senha_hash = ?, must_change = 1, token_ver = token_ver + 1, falhas = 0, bloqueado_ate = NULL, updated_at = ? WHERE id = ?', [await hashPassword(senha), now(), p.id]);
    const email = await mandarAcesso(req, p, senha, false);
    aud(res, `gerou nova senha para o parceiro comercial #${p.id}${email.enviado ? ' (enviada por e-mail)' : ''}`);
    res.json({ login: p.login, senha, link: email.link, email });
  }));

  // ENTRAR COMO o parceiro, sem a senha dele (o dono pediu): uma sessão de 1 hora, auditada; a senha provisória não trava
  r.post('/:id/entrar', needsPlatform('platform.impersonate'), ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    if (!Number(p.ativo)) throw fail(409, 'O parceiro está inativo: ative antes de entrar.');
    aud(res, `entrou no painel do parceiro comercial #${p.id} ${p.nome} (sem senha)`);
    res.json({ token: sessions.issue({ id: Number(p.id), ver: Number(p.token_ver) }, { ttlMs: ENTRAR_MS, imp: req.user.id }), expiresAt: now() + ENTRAR_MS, url: '/revenda/#entrar' });
  }));

  r.post('/:id/links', EDIT, ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    const qual = ['demo', 'controle', 'ambos'].includes(req.body?.qual) ? req.body.qual : 'ambos';
    await garantirTokens(p, qual);
    aud(res, `gerou novos links de demonstração (${qual}) do parceiro comercial #${p.id}`);
    res.json(links(p, req));
  }));

  /** Os campos do negócio (o dono pode tudo; o parceiro só os do cliente: soParceiro). */
  const camposNegocio = (b, cur = null, { soParceiro = false } = {}) => {
    const f = {};
    if (!cur || b.clienteNome !== undefined) { const n = text(b.clienteNome, 120); if (n.length < 2) throw fail(400, 'Informe o nome do cliente (2 a 120 caracteres).'); f.cliente_nome = n; }
    if (b.clienteTipo !== undefined || !cur) f.cliente_tipo = b.clienteTipo === 'pf' ? 'pf' : 'pj';
    if (b.documento !== undefined) f.documento = docOf(b.documento).document;
    if (b.contato !== undefined) f.contato = text(b.contato, 100);
    if (b.telefone !== undefined) f.telefone = T.cleanPhone(b.telefone);
    if (b.email !== undefined) f.email = email(b.email);
    if (b.uf !== undefined) f.uf = uf(b.uf);
    if (b.municipio !== undefined) f.municipio = text(b.municipio, 80);
    if (b.segmento !== undefined) f.segmento = text(b.segmento, 80);
    if (b.telasPrevistas !== undefined) { const n = Number(b.telasPrevistas); if (!Number.isInteger(n) || n < 0 || n > 100000) throw fail(400, 'Quantidade de telas: número inteiro, 0 ou mais.'); f.telas_previstas = n; }
    if (b.obsParceiro !== undefined) f.obs_parceiro = longText(b.obsParceiro, 2000);
    if (soParceiro) return f;
    if (b.mensalidadeCents !== undefined) f.mensalidade_cents = cents(b.mensalidadeCents, { rotulo: 'Mensalidade' });
    if (b.comissaoPct !== undefined) f.comissao_pct = pct(b.comissaoPct);
    if (b.comissaoModo !== undefined) f.comissao_modo = b.comissaoModo === 'unica' ? 'unica' : 'recorrente';
    if (b.status !== undefined) { if (!C.STATUS_NEGOCIO[b.status]) throw fail(400, 'Situação do negócio inválida.'); f.status = b.status; }
    if (b.obsInterna !== undefined) f.obs_interna = longText(b.obsInterna, 2000);
    return f;
  };
  const vincularConta = async (f, b) => {
    if (b.tenantId === undefined) return;
    if (b.tenantId === null || b.tenantId === '') { f.tenant_id = null; return; }
    const id = idOf(b.tenantId, 'Conta');
    if (!(await T.getTenant(id))) throw fail(404, 'Conta inexistente.');
    f.tenant_id = id;
  };

  r.post('/:id/negocios', EDIT, ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    const b = req.body || {};
    const f = camposNegocio(b);
    await vincularConta(f, b);
    if (f.comissao_pct === undefined && p.comissao_padrao != null) f.comissao_pct = Number(p.comissao_padrao);
    const t = now();
    const cols = { ...f, parceiro_id: p.id, origem: 'plataforma', created_at: t, updated_at: t };
    const id = await db.insert(`INSERT INTO isp_parceiro_negocio(${Object.keys(cols).join(',')}) VALUES(${Object.keys(cols).map(() => '?').join(',')})`, Object.values(cols));
    aud(res, `cadastrou o negócio #${id} (${f.cliente_nome}) do parceiro comercial #${p.id}`);
    res.status(201).json({ id });
  }));

  r.patch('/negocios/:nid', EDIT, ah(async (req, res) => {
    const n = await negocioOr404(req.params.nid);
    const b = req.body || {};
    const f = camposNegocio(b, n);
    await vincularConta(f, b);
    f.updated_at = now();
    await db.run(`UPDATE isp_parceiro_negocio SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(f), n.id]);
    const mud = [f.comissao_pct !== undefined ? `comissão ${f.comissao_pct ?? 'a definir'}%` : '', f.status ? `situação ${f.status}` : ''].filter(Boolean).join(', ');
    aud(res, `alterou o negócio #${n.id} (${n.cliente_nome}) do parceiro comercial #${n.parceiro_id}${mud ? `: ${mud}` : ''}`);
    res.json({ ok: true });
  }));

  // o cliente pagou: vira "confirmado" (a % do negócio fica congelada no lançamento)
  r.post('/negocios/:nid/pagamentos', EDIT, ah(async (req, res) => {
    const n = await negocioOr404(req.params.nid);
    const b = req.body || {};
    if (n.comissao_pct == null) throw fail(400, 'Defina a porcentagem do parceiro neste negócio antes de registrar o pagamento.');
    const valor = cents(b.valorPagoCents ?? n.mensalidade_cents, { obrigatorio: true, rotulo: 'Valor pago pelo cliente' });
    let referencia; try { referencia = C.limparReferencia(b.referencia, now()); } catch (e) { throw fail(400, e.message); }
    const p = b.comissaoPct !== undefined && b.comissaoPct !== null && b.comissaoPct !== '' ? pct(b.comissaoPct) : Number(n.comissao_pct);
    const t = now();
    const id = await db.insert('INSERT INTO isp_parceiro_lancamento(negocio_id, parceiro_id, referencia, valor_pago_cents, comissao_pct, comissao_cents, pago_em, repassado_em, obs, created_at, created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [n.id, n.parceiro_id, referencia, valor, p, C.comissaoCents(valor, p), t, b.repassado ? t : null, longText(b.obs, 500), t, String(req.user?.username || '').slice(0, 64)]);
    aud(res, `registrou o pagamento de ${referencia} do negócio #${n.id} (${n.cliente_nome}) do parceiro comercial #${n.parceiro_id}`);
    res.status(201).json(lancamentoDto(await db.get('SELECT * FROM isp_parceiro_lancamento WHERE id = ?', [id])));
  }));

  r.patch('/lancamentos/:lid', EDIT, ah(async (req, res) => {
    const l = await db.get('SELECT * FROM isp_parceiro_lancamento WHERE id = ?', [idOf(req.params.lid)]);
    if (!l) throw fail(404, 'Lançamento inexistente.');
    const b = req.body || {};
    const f = {};
    if (b.repassado !== undefined) f.repassado_em = b.repassado ? (l.repassado_em || now()) : null;
    if (b.obs !== undefined) f.obs = longText(b.obs, 500);
    if (Object.keys(f).length) await db.run(`UPDATE isp_parceiro_lancamento SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(f), l.id]);
    aud(res, `alterou o lançamento #${l.id} (${l.referencia}) do parceiro comercial #${l.parceiro_id}${b.repassado !== undefined ? (b.repassado ? ': repassado' : ': repasse desfeito') : ''}`);
    res.json(lancamentoDto(await db.get('SELECT * FROM isp_parceiro_lancamento WHERE id = ?', [l.id])));
  }));
  r.delete('/lancamentos/:lid', EDIT, ah(async (req, res) => {
    const l = await db.get('SELECT * FROM isp_parceiro_lancamento WHERE id = ?', [idOf(req.params.lid)]);
    if (!l) throw fail(404, 'Lançamento inexistente.');
    await db.run('DELETE FROM isp_parceiro_lancamento WHERE id = ?', [l.id]);
    aud(res, `apagou o lançamento #${l.id} (${l.referencia}, ${l.comissao_cents} centavos) do parceiro comercial #${l.parceiro_id}`);
    res.json({ ok: true });
  }));
  // repassou ao parceiro: marca de uma vez tudo o que está confirmado e ainda não repassado
  r.post('/:id/repassar', EDIT, ah(async (req, res) => {
    const p = await parceiroOr404(req.params.id);
    const pend = await db.all('SELECT id, comissao_cents FROM isp_parceiro_lancamento WHERE parceiro_id = ? AND pago_em IS NOT NULL AND repassado_em IS NULL', [p.id]);
    const total = pend.reduce((s, x) => s + Number(x.comissao_cents), 0);
    if (pend.length) await db.run('UPDATE isp_parceiro_lancamento SET repassado_em = ? WHERE parceiro_id = ? AND pago_em IS NOT NULL AND repassado_em IS NULL', [now(), p.id]);
    aud(res, `marcou como repassados ${pend.length} lançamento(s) (${total} centavos) do parceiro comercial #${p.id}`);
    res.json({ lancamentos: pend.length, totalCents: total });
  }));

  app.use('/api/platform/parceiros', r);

  /* ================================================================== o painel do parceiro */
  const P = express.Router();
  const auditP = (req, p, action, detail, status = 200) => audit({ username: `parceiro:${p.login}`.slice(0, 64), action, detail, status, ip: clientIp(req), tenantId: null });
  const falhas = createLimiter({ windowMs: 10 * 60 * 1000, max: 20, maxKeys: 50_000, now });
  P.post('/login', ah(async (req, res) => {
    const ip = String(clientIp(req) || '');
    if (falhas.peek(ip) >= 20) return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
    const login = String(req.body?.login ?? req.body?.username ?? '').trim().toLowerCase();
    const senha = String(req.body?.senha ?? req.body?.password ?? '');
    const p = login ? await db.get('SELECT * FROM isp_parceiro WHERE login = ?', [login]) : null;
    if (p && Number(p.bloqueado_ate) > now()) { falhas.hit(ip); return res.status(429).json({ error: 'Login bloqueado por alguns minutos (muitas senhas erradas).' }); }
    const ok = await verifyPassword(senha, p ? p.senha_hash : DUMMY_HASH);
    if (!p || !ok || !Number(p.ativo)) {
      falhas.hit(ip);
      if (p && !ok) {
        const n = Number(p.falhas) + 1;
        await db.run('UPDATE isp_parceiro SET falhas = ?, bloqueado_ate = ? WHERE id = ?', [n >= LOCK_AFTER ? 0 : n, n >= LOCK_AFTER ? now() + LOCK_MS : null, p.id]);
      }
      return res.status(401).json({ error: p && ok ? 'Acesso desativado. Fale com a DIGITAL ISP.' : 'Login ou senha incorretos.' });
    }
    await db.run('UPDATE isp_parceiro SET falhas = 0, bloqueado_ate = NULL, last_login = ? WHERE id = ?', [now(), p.id]);
    auditP(req, p, 'POST /api/parceiro/login', 'parceiro comercial entrou');
    noStore(res).json({ ...emitir(p), parceiro: parceiroDto(p) });
  }));

  /** Guarda: o parceiro logado (req.parceiro). Com a senha provisória, só /me e a troca de senha. */
  const LOGADO = ah(async (req, res, next) => {
    const p = await parceiroDoToken(req);
    if (!p) return res.status(401).json({ error: 'Sessão inválida. Entre novamente.' });
    if (Number(p.must_change) && p.imp == null && !req.path.startsWith('/me')) return res.status(403).json({ error: 'Troque a senha para continuar.', code: 'must_change' });
    req.parceiro = p;
    next();
  });

  P.get('/me', LOGADO, (req, res) => noStore(res).json({ parceiro: { ...parceiroDto(req.parceiro), ...(req.parceiro.imp != null ? { mustChange: false } : {}) }, superadmin: req.parceiro.imp != null }));
  P.post('/me/senha', LOGADO, ah(async (req, res) => {
    const p = req.parceiro;
    if (p.imp != null) throw fail(403, 'Você entrou como superadmin: a senha é do parceiro e só ele troca.');
    if (!(await verifyPassword(String(req.body?.atual ?? ''), p.senha_hash))) throw fail(400, 'A senha atual não confere.');
    const nova = String(req.body?.nova ?? '');
    try { checkPasswordPolicy(nova, { username: p.login, production: config.production }); } catch (e) { throw fail(400, e.message); }
    await db.run('UPDATE isp_parceiro SET senha_hash = ?, must_change = 0, token_ver = token_ver + 1, updated_at = ? WHERE id = ?', [await hashPassword(nova), now(), p.id]);
    const fresh = await db.get('SELECT * FROM isp_parceiro WHERE id = ?', [p.id]);
    auditP(req, p, 'POST /api/parceiro/me/senha', 'parceiro comercial trocou a senha');
    noStore(res).json({ ...emitir(fresh), parceiro: parceiroDto(fresh) });
  }));

  P.get('/painel', LOGADO, ah(async (req, res) => {
    const p = req.parceiro;
    noStore(res).json({ parceiro: parceiroDto(p), ...(await carregar(Number(p.id), { interno: false })), status: C.STATUS_NEGOCIO, modos: C.MODOS_COMISSAO });
  }));

  P.post('/negocios', LOGADO, ah(async (req, res) => {
    const p = req.parceiro;
    const f = camposNegocio(req.body || {}, null, { soParceiro: true });
    const dup = await db.get('SELECT id FROM isp_parceiro_negocio WHERE parceiro_id = ? AND LOWER(cliente_nome) = ? AND status IN (\'lead\', \'negociacao\')', [p.id, f.cliente_nome.toLowerCase()]);
    if (dup) throw fail(409, 'Você já indicou um cliente com esse nome (ainda em aberto).');
    const t = now();
    // a % é do dono: começa com a padrão do parceiro (se houver), e o dono ajusta negócio por negócio
    const cols = { ...f, parceiro_id: p.id, status: 'lead', origem: 'parceiro', comissao_pct: p.comissao_padrao == null ? null : Number(p.comissao_padrao), created_at: t, updated_at: t };
    const id = await db.insert(`INSERT INTO isp_parceiro_negocio(${Object.keys(cols).join(',')}) VALUES(${Object.keys(cols).map(() => '?').join(',')})`, Object.values(cols));
    auditP(req, p, 'POST /api/parceiro/negocios', `parceiro comercial #${p.id} indicou o cliente ${f.cliente_nome} (negócio #${id})`, 201);
    res.status(201).json({ id });
  }));

  P.patch('/negocios/:nid', LOGADO, ah(async (req, res) => {
    const p = req.parceiro;
    const n = await db.get('SELECT * FROM isp_parceiro_negocio WHERE id = ? AND parceiro_id = ?', [idOf(req.params.nid), p.id]);
    if (!n) throw fail(404, 'Negócio inexistente.'); // de outro parceiro: o mesmo 404 (não revela que existe)
    const b = req.body || {};
    // depois de indicado, o parceiro só acrescenta observações; os dados do cliente ficam com o dono
    const f = C.EDITAVEL_PELO_PARCEIRO.has(n.status) ? camposNegocio(b, n, { soParceiro: true }) : (b.obsParceiro !== undefined ? { obs_parceiro: longText(b.obsParceiro, 2000) } : {});
    if (!Object.keys(f).length) throw fail(400, 'Nada para alterar (os dados do cliente só mudam enquanto ele está como Indicado).');
    f.updated_at = now();
    await db.run(`UPDATE isp_parceiro_negocio SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(f), n.id]);
    res.json({ ok: true });
  }));

  P.get('/material', LOGADO, (_req, res) => res.set('Cache-Control', 'private, max-age=300').json(material));

  P.get('/demo', LOGADO, ah(async (req, res) => {
    const p = await garantirTokens(req.parceiro);
    noStore(res).json({ links: links(p, req), estado: estadoDe(p) });
  }));
  P.post('/demo/novo', LOGADO, ah(async (req, res) => {
    const qual = ['demo', 'controle', 'ambos'].includes(req.body?.qual) ? req.body.qual : 'ambos';
    const p = await garantirTokens(req.parceiro, qual);
    auditP(req, p, 'POST /api/parceiro/demo/novo', `parceiro comercial #${p.id} gerou novos links (${qual})`);
    noStore(res).json({ links: links(p, req), estado: estadoDe(p) });
  }));

  app.use('/api/parceiro', P);

  /* ================================================================== os links públicos (demonstração e controle) */
  const demoCache = new Map(); // conta|host -> { at, body }
  const freio = createLimiter({ windowMs: 60_000, max: 150, maxKeys: 50_000, now });
  const porToken = async (col, token) => {
    const k = String(token || '');
    if (!TOKEN_RE.test(k)) return null;
    const p = await db.get(`SELECT * FROM isp_parceiro WHERE ${col} = ?`, [k]);
    return p && Number(p.ativo) ? p : null;
  };
  const publico = (req, res) => {
    noStore(res).set({ 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    return freio.hit(String(clientIp(req) || ''));
  };
  const SEM_LINK = 'Este link não existe ou foi trocado. Peça o link novo a quem mandou.';
  // as manchetes de agora (Agência Brasil, licença CC BY), para o quadro e a faixa de notícias da demonstração; 15 min em memória
  const FONTES_DEMO = [
    { key: 'agencia-brasil', nome: 'Agência Brasil', icone: 'https://agenciabrasil.ebc.com.br/sites/default/themes/agenciabrasil_v3/favicon.ico' },
    { key: 'agencia-senado', nome: 'Agência Senado', icone: 'https://www12.senado.leg.br/noticias/++plone++senado_noticias/favicon/apple-touch-icon.png?v=697oma3x8q' },
    { key: 'agencia-camara', nome: 'Agência Câmara', icone: 'https://www.camara.leg.br/tema/apple-touch-icon.png' },
    { key: 'gov-br', nome: 'gov.br', icone: 'https://www.gov.br/++theme++padrao_govbr/favicons/apple-touch-icon.png' },
  ];
  let noticiasCache = { at: 0, itens: [] };
  let noticiasBuscando = null;
  async function noticiasDemo() {
    if (now() - noticiasCache.at < 15 * 60_000) return noticiasCache.itens;
    noticiasBuscando ||= (async () => {
      try {
        // as quatro fontes públicas do catálogo, cada manchete com o nome e o ícone do site; misturadas uma de cada
        const r = await Promise.allSettled(FONTES_DEMO.map((fo) => fetchFeed({ kind: 'rss', config: { source: fo.key } })
          .then((f) => (f.items || []).filter((i) => i.title).slice(0, 6).map((i) => ({ title: i.title, source: fo.nome, icone: fo.icone, at: i.at || null, ...(/^https:\/\//i.test(i.image || '') ? { image: i.image } : {}) })))));
        const listas = r.map((x) => (x.status === 'fulfilled' ? x.value : []));
        const itens = [];
        for (let i = 0; i < 6; i++) for (const l of listas) if (l[i]) itens.push(l[i]);
        noticiasCache = { at: now(), itens: itens.length ? itens : noticiasCache.itens };
      } catch { noticiasCache = { at: now() - 10 * 60_000, itens: noticiasCache.itens }; } // sem internet: tenta de novo em 5 min
      finally { noticiasBuscando = null; }
    })();
    await noticiasBuscando;
    return noticiasCache.itens;
  }
  /** A rádio escolhida no controle, no formato do áudio do layout (só stream https: a página é https). */
  const radioDe = (id) => { const s = id ? stationOf(id) : null; return s && /^https:\/\//i.test(s.u || '') ? { kind: 'radio', id: String(s.id), name: s.n, url: s.u, volume: 100 } : null; };
  // a lista para o controle escolher: só as de stream https, compacta (nome, gêneros, UF), lida uma vez
  let radiosLista = null;
  const radiosControle = () => {
    if (radiosLista) return radiosLista;
    try {
      const j = JSON.parse(fs.readFileSync(RADIOS_FILE, 'utf8'));
      radiosLista = { generos: (j.genres || []).map((g) => ({ id: g.id, nome: g.name })), radios: (j.stations || []).filter((s) => /^https:\/\//i.test(s.u || '')).map((s) => ({ id: s.id, n: s.n, g: s.g || [], uf: s.uf || null })) };
    } catch { radiosLista = { generos: [], radios: [] }; }
    return radiosLista;
  };
  /** O corpo da demonstração do parceiro: o da conta (clima, canal, tema; 15 s em memória) com as CENAS do estado do controle. */
  async function corpoDemo(req, e = {}) {
    const tid = await contaDemo();
    const chave = `${tid}|${req.get('host') || ''}`;
    let c = demoCache.get(chave);
    if (!c || now() - c.at > 15_000) {
      const body = (demoPublica ? await demoPublica(tid, req).catch(() => null) : null) || { layouts: [], seconds: 60, startedAt: 0, theme: null, clima: null, canal: null };
      c = { at: now(), body };
      demoCache.set(chave, c);
      if (demoCache.size > 200) demoCache.delete(demoCache.keys().next().value);
    }
    // a demonstração do parceiro passa as CENAS prontas de cada tipo de negócio (padaria, clínica, farmácia…, com as artes dos
    // modelos e os dados que mudam simulados: server/parceiros-cenas.js); da conta da demonstração vêm o clima e o tema. O vídeo:
    // o link do YouTube que o parceiro pôs no controle, ou o canal da conta
    const canal = e.youtube || c.body.canal || null;
    const precisaNoticias = e.faixaNoticias || (e.desenho || 'auto') === 'auto' || e.desenho === 'noticias' || e.desenho === 'youtube'
      || Object.values(e.porNegocio || {}).some((d) => d === 'noticias' || d === 'youtube');
    const noticias = precisaNoticias ? await noticiasDemo().catch(() => []) : [];
    let cenas = [];
    try { cenas = cenasDemo(lerModelos(), { canal, agora: now(), desenho: e.desenho || 'auto', faixa: e.faixa !== false, noticias, faixaNoticias: Boolean(e.faixaNoticias), porCena: e.porNegocio || {}, radio: radioDe(e.radio) }); } catch { /* sem os modelos: os layouts da conta */ }
    return { ...c.body, canal, ...(cenas.length ? { layouts: cenas } : {}) };
  }
  // a faixa da demonstração com avisos de verdade, como uma empresa usaria (nada de "aqui passa o texto"); com o nome do cliente, a abertura é para ele
  const AVISOS_DEMO = ['Confira as ofertas da semana', 'Wi-Fi grátis para clientes: peça a senha no balcão', 'Atendimento de segunda a sábado, das 8h às 18h', 'Siga a gente no Instagram e fique por dentro das novidades', 'Pagamento no Pix, cartão ou dinheiro'];
  const boasVindas = (e) => (e.cliente ? `${e.cliente} · Seja bem-vindo!` : 'Seja bem-vindo!');
  const ticker = (e) => [boasVindas(e), ...AVISOS_DEMO];
  // cada cena tem o texto rolante dela; o nome do cliente (do controle) abre a faixa
  const comCliente = (layouts, e) => (layouts || []).map((l) => (Array.isArray(l.faixa) ? { ...l, faixa: [boasVindas(e), ...l.faixa] } : l));

  app.get('/api/parceiro-demo/:token', ah(async (req, res) => {
    if (!publico(req, res)) return res.status(429).json({ error: 'Muitos pedidos deste endereço. Aguarde um minuto.' });
    const p = await porToken('demo_token', req.params.token);
    if (!p) return res.status(404).json({ error: SEM_LINK });
    const e = estadoDe(p);
    const body = await corpoDemo(req, e);
    res.json({ ...body, layouts: comCliente(body.layouts, e), nome: e.cliente || 'DIGITAL ISP', seconds: e.seconds, startedAt: e.em || body.startedAt || 0, ticker: ticker(e), controle: e, agora: now() });
  }));
  // o "sinal" leve que a tela da demonstração consulta a cada 2 s: só o estado do controle
  app.get('/api/parceiro-demo/:token/estado', ah(async (req, res) => {
    if (!publico(req, res)) return res.status(429).json({ error: 'Muitos pedidos deste endereço. Aguarde um minuto.' });
    const p = await porToken('demo_token', req.params.token);
    if (!p) return res.status(404).json({ error: SEM_LINK });
    res.json({ controle: estadoDe(p), agora: now() });
  }));

  // a demonstração AO VIVO do site (www.digitalisp.com.br, a TV da seção "Ao vivo"; /demo-site): as mesmas cenas do parceiro em
  // rodízio automático, sem token e sem controle
  app.get('/api/site-demo', ah(async (req, res) => {
    if (!publico(req, res)) return res.status(429).json({ error: 'Muitos pedidos deste endereço. Aguarde um minuto.' });
    const e = { ...C.limparEstadoDemo({}, {}), v: 0, em: 0 };
    const body = await corpoDemo(req, e);
    res.json({ ...body, layouts: comCliente(body.layouts, e), nome: 'DIGITAL ISP', seconds: 20, startedAt: 0, ticker: ticker(e), controle: e, agora: now() }); // 20 s por cena: o visitante vê vários negócios
  }));

  app.get('/api/parceiro-controle/:token', ah(async (req, res) => {
    if (!publico(req, res)) return res.status(429).json({ error: 'Muitos pedidos deste endereço. Aguarde um minuto.' });
    const p = await porToken('controle_token', req.params.token);
    if (!p) return res.status(404).json({ error: SEM_LINK });
    await garantirTokens(p);
    const e = estadoDe(p);
    const body = await corpoDemo(req, e);
    res.json({
      parceiro: p.fantasia || p.nome, estado: e, demo: links(p, req).demo, radioNome: radioDe(e.radio)?.name || null,
      layouts: (body.layouts || []).map((l) => ({ id: l.id, name: l.name, orientation: l.orientation, desenho: l.desenho || null })),
      desenhos: DESENHOS_IDS.filter((k) => !['tv', 'youtube', 'videoLado'].includes(k) || body.canal).map((k) => ({ id: k, nome: DESENHO_NOMES[k] })), agora: now(), // TV ao vivo só com o canal
    });
  }));
  // as rádios para o controle escolher (as de stream https)
  app.get('/api/parceiro-controle/:token/radios', ah(async (req, res) => {
    if (!publico(req, res)) return res.status(429).json({ error: 'Muitos pedidos deste endereço. Aguarde um minuto.' });
    const p = await porToken('controle_token', req.params.token);
    if (!p) return res.status(404).json({ error: SEM_LINK });
    res.set('Cache-Control', 'private, max-age=3600').json(radiosControle());
  }));
  app.put('/api/parceiro-controle/:token', ah(async (req, res) => {
    if (!publico(req, res)) return res.status(429).json({ error: 'Muitos pedidos deste endereço. Aguarde um minuto.' });
    const p = await porToken('controle_token', req.params.token);
    if (!p) return res.status(404).json({ error: SEM_LINK });
    const antes = estadoDe(p);
    const e = { ...C.limparEstadoDemo(req.body || {}, antes), em: now() };
    if (e.desenho !== 'auto' && !DESENHOS_IDS.includes(e.desenho)) e.desenho = 'auto';
    for (const k of Object.keys(e.porNegocio)) if (!DESENHOS_IDS.includes(e.porNegocio[k])) delete e.porNegocio[k];
    if (e.radio && !radioDe(e.radio)) e.radio = ''; // rádio que não está na lista (ou sem stream https): fica sem
    await db.run('UPDATE isp_parceiro SET demo_estado = ? WHERE id = ?', [JSON.stringify(e), p.id]);
    res.json({ estado: e, agora: now() });
  }));
}

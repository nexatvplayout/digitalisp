// DIGITAL ISP · a ASSINATURA pelo site (07/12): o visitante escolhe um plano do site (www.digitalisp.com.br/#planos), preenche
// a empresa, o CPF/CNPJ, o e-mail e o WhatsApp, e é levado à fatura do Asaas (Pix, boleto ou cartão) da 1ª mensalidade.
//   POST /api/site/assinar  { plano, empresa, responsavel, documento, email, whatsapp }  -> { pagarEm, referencia, valorCents }
// A conta nasce como no cadastro do superadmin com a cobrança "pelo sistema" (server/plataforma.js): suspensa até o pagamento
// (server/liberacao.js). Quando o Asaas confirma, a liberação ativa a conta e manda por e-mail o login, a senha provisória e o
// passo a passo (server/email-instrucoes.js). O plano de 1 tela vira usuário final (CPF ou CNPJ); os outros, revenda (CNPJ).
// Sem a cobrança no Asaas (não configurado, recusou), o cadastro é desfeito e a página pede para falar pelo WhatsApp.
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { db } from './db.js';
import * as T from './tenancy.js';
import * as access from './auth.js';
import { USERNAME_RE } from './authcore.js';
import { saveExtras, primeiraCobranca } from './revendas.js';
import { setTipoTopo } from './contas.js';
import { bloquearAtePagar } from './liberacao.js';
import { hiddenCodes, porTela } from './site-planos.js';
import { setTelasContratadas, TELAS_MAX } from './telas-contratadas.js';
import { clientIp } from './clientip.js';
import { createLimiter } from './ratelimit.js';
import { planoComercial } from './plano-comercial.js';



const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// expose: a mensagem foi escrita para a tela e aparece mesmo num 503 (o servidor esconde os 5xx em produção)
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const senhaNova = () => { const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...randomBytes(16)].map((b) => abc[b % abc.length]).join(''); };

/** O dia do vencimento da 1ª mensalidade: daqui a 3 dias (1 a 28; passou do 28, cai no começo do mês seguinte). */
export function diaDoVencimento(agora = Date.now()) {
  const d = new Date(agora - 3 * 3600_000).getUTCDate(); // a data em Brasília
  return ((d + 3 - 1) % 28) + 1;
}

async function slugLivre(base) {
  let slug = T.slugify(base) || 'cliente';
  if (slug.length < 2) slug = `${slug}-1`;
  for (let i = 1; await db.get('SELECT id FROM tenants WHERE slug = ?', [slug]); i++) slug = `${(T.slugify(base) || 'cliente').slice(0, 36)}-${i + 1}`;
  return slug;
}

async function desfazer(id) {
  await db.run('DELETE FROM isp_conta_liberacao WHERE tenant_id = ?', [id]).catch(() => {});
  await db.run('DELETE FROM isp_asaas_cobranca WHERE fatura_id IN (SELECT id FROM isp_faturas WHERE tenant_id = ?)', [id]).catch(() => {});
  await db.run('DELETE FROM isp_faturas WHERE tenant_id = ?', [id]).catch(() => {});
  await db.run('DELETE FROM user_groups WHERE group_id IN (SELECT id FROM access_groups WHERE tenant_id = ?)', [id]);
  await db.run('DELETE FROM users WHERE tenant_id = ?', [id]);
  await db.run('DELETE FROM access_groups WHERE tenant_id = ?', [id]);
  await db.run('DELETE FROM isp_revenda WHERE tenant_id = ?', [id]);
  await db.run('DELETE FROM isp_conta WHERE tenant_id = ?', [id]);
  await db.run('DELETE FROM tenants WHERE id = ?', [id]);
  T.invalidateTenants();
}

/**
 * O "acompanhar" da página (07/12): um código assinado da fatura (id.assinatura), para a página perguntar só se já foi paga,
 * sem login e sem mostrar nada da conta. GET /api/site/pagamento/:codigo -> { pago }.
 */
const segredo = () => config.sessionSecret || 'digitalisp-dev-sem-segredo';
const assinar = (fid) => createHmac('sha256', segredo()).update(`pagamento:${fid}`).digest('base64url').slice(0, 22);
export const codigoAcompanhar = (fid) => `${Number(fid)}.${assinar(fid)}`;
export function faturaDoCodigo(cod) {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{22})$/.exec(String(cod || ''));
  if (!m) return null;
  const a = Buffer.from(assinar(m[1])); const b = Buffer.from(m[2]);
  return a.length === b.length && timingSafeEqual(a, b) ? Number(m[1]) : null;
}

export function mountAssinatura(app, { ah, now = () => Date.now(), auditar = async () => {} } = {}) {
  // freio por IP: 5 assinaturas por hora (a página só manda quando a pessoa confirma)
  const freio = createLimiter({ windowMs: 3600_000, max: 5, maxKeys: 50_000, now });
  app.get('/api/site/pagamento/:codigo', ah(async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    const fid = faturaDoCodigo(req.params.codigo);
    const f = fid ? await db.get('SELECT status FROM isp_faturas WHERE id = ?', [fid]) : null;
    if (!f) throw fail(404, 'Pagamento não encontrado.');
    res.json({ pago: f.status === 'paga' });
  }));
  app.post('/api/site/assinar', ah(async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    const b = req.body || {};
    if (text(b.site, 200)) throw fail(400, 'Pedido inválido.'); // o campo escondido que só robô preenche
    const plan = await T.getPlanByCode(text(b.plano, 40));
    if (!plan || !plan.active || plan.code === T.UNLIMITED_PLAN || (await hiddenCodes()).has(plan.code) || !(plan.priceCents > 0)) throw fail(400, 'Escolha um dos planos do site.');
    // só o plano por tela se assina pelo site (os de revenda são sob consulta, pelo WhatsApp); a pessoa escolhe quantas telas
    if (!porTela(plan)) throw fail(400, 'Os planos de revenda são sob consulta: fale com a gente pelo WhatsApp.');
    const telas = Number(b.telas ?? 1);
    if (!Number.isInteger(telas) || telas < 1 || telas > TELAS_MAX) throw fail(400, `Escolha de 1 a ${TELAS_MAX} telas.`);
    const valorCents = plan.priceCents * telas;
    const tipo = 'final';
    const name = text(b.empresa, 80);
    if (name.length < 2) throw fail(400, 'Informe o nome da empresa.');
    const responsavel = text(b.responsavel, 80);
    if (responsavel.length < 2) throw fail(400, 'Informe o nome do responsável.');
    const doc = T.cleanDocument(b.documento);
    if (tipo === 'revenda' && doc.document_type !== 'cnpj') throw fail(400, 'Para este plano, informe o CNPJ da empresa.');
    if (!doc.document_type) throw fail(400, 'Informe o CPF ou o CNPJ.');
    const email = text(b.email, 120).toLowerCase();
    if (!EMAIL.test(email) || !USERNAME_RE.test(email)) throw fail(400, 'Informe um e-mail válido: ele é o seu login.');
    if (await db.get('SELECT id FROM users WHERE username = ?', [email]) || await db.get('SELECT id FROM tenants WHERE lower(contact_email) = ?', [email])) {
      // quem já assina compra mais telas pelo painel (Minha conta → Suas telas: server/compra-telas.js)
      throw Object.assign(fail(409, 'Este e-mail já tem cadastro. Para ter mais telas, entre no painel e vá em Minha conta → Suas telas → Comprar mais telas.'), { extra: { painel: '/admin/#conta' } });
    }
    const whats = String(b.whatsapp || '').replace(/\D/g, '');
    if (whats.length < 10 || whats.length > 13) throw fail(400, 'Informe o WhatsApp com DDD.');
    // o freio conta só o que vai criar uma conta (o erro de digitação não gasta)
    if (!freio.hit(String(clientIp(req) || ''))) throw fail(429, 'Muitas tentativas deste endereço. Aguarde um pouco ou fale com a gente pelo WhatsApp.');

    const id = await T.insertTenant({ slug: await slugLivre(name), name, status: 'active', plan_id: plan.id, contact_name: responsavel, contact_email: email,
      notes: 'Assinatura pelo site', ...doc, phone: T.cleanPhone(whats), address: null, trial_ends_at: null });
    let cobranca = null;
    try {
      await saveExtras(id, { responsavel, whatsapp: whats, cobranca: { modo: 'sistema', diaVencimento: diaDoVencimento(now()), valorCents } });
      await setTelasContratadas(id, telas); // o limite de telas da conta (no lugar do 1 do plano)
      if (tipo === 'final') await setTipoTopo(id, 'final');
      const grupo = await access.createTenantGroups(id);
      await access.createUser({ username: email, name: responsavel, password: senhaNova(), mustChange: true, groupIds: [grupo] }, id);
      // Teste grátis sem cartão (docs/CONCORRENCIA-YELOO.md, item 4, 15/12/2026): o plano começa como `trial` por
      // `testeGratisDias` (padrão 14) com `current_period_end` marcado, sem gerar fatura no Asaas e sem bloquear a
      // conta até o pagamento. A conta nasce ativa no teste e o acesso chega por e-mail como na liberação.
      const pol = await planoComercial();
      if (b.teste === true && pol.testeGratisDias > 0) {
        const ate = Date.now() + pol.testeGratisDias * 86_400_000;
        await T.setTenantStatus(id, 'trial', { trial_ends_at: ate, current_period_end: ate, cancel_at_period_end: 0 });
        T.invalidateTenants();
        await auditar({ userId: null, username: 'site', action: 'teste grátis pelo site', detail: `${name} (${tipo === 'final' ? 'usuário final' : 'revenda'}, plano ${plan.code}, ${telas} tela${telas > 1 ? 's' : ''}); teste de ${pol.testeGratisDias} dias até ${new Date(ate).toLocaleDateString('pt-BR')}, sem cartão e sem cobrança`, status: 201, ip: clientIp(req), tenantId: id }).catch(() => {});
        return res.status(201).json({ teste: true, dias: pol.testeGratisDias, ate, email, plano: plan.name, telas, valorCents: 0 });
      }
      cobranca = await primeiraCobranca(id, 'site');
      if (!cobranca?.gerada) throw fail(503, 'Não conseguimos gerar a cobrança agora. Fale com a gente pelo WhatsApp que a gente finaliza com você.');
      await bloquearAtePagar(id, cobranca.faturaId);
    } catch (err) {
      await setTelasContratadas(id, null).catch(() => {});
      await desfazer(id);
      if (err.status) throw err;
      throw fail(503, 'Não conseguimos concluir agora. Fale com a gente pelo WhatsApp que a gente finaliza com você.');
    }
    const c = await db.get('SELECT invoice_url, boleto_url, pix_payload, pix_qr FROM isp_asaas_cobranca WHERE fatura_id = ?', [cobranca.faturaId]);
    await auditar({ userId: null, username: 'site', action: 'assinatura pelo site', detail: `${name} (${tipo === 'final' ? 'usuário final' : 'revenda'}, plano ${plan.code}, ${telas} tela${telas > 1 ? 's' : ''}); aguardando o pagamento da 1ª mensalidade (${cobranca.referencia})`, status: 201, ip: clientIp(req), tenantId: id }).catch(() => {});
    // o Pix primeiro (o QR Code e o copia e cola, quando a conta do Asaas tem chave Pix); boleto e cartão na fatura do Asaas
    res.status(201).json({ acompanhar: codigoAcompanhar(cobranca.faturaId), pix: c?.pix_payload ? { copiaECola: c.pix_payload, qrCode: c.pix_qr ? `data:image/png;base64,${c.pix_qr}` : null } : null, pagarEm: c?.invoice_url || c?.boleto_url || null, referencia: cobranca.referencia, vencimento: cobranca.vencimento, valorCents: cobranca.valorCents, email, plano: plan.name, telas });
  }));
}

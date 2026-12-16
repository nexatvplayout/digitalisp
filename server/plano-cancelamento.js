// DIGITAL ISP · cancelar quando quiser (docs/CONCORRENCIA-YELOO.md, item 4, decidido pelo dono em 15/12/2026).
// O cliente cancela direto no painel, sem multa e sem precisar falar com o suporte:
//   POST /api/conta/cancelar { senha }  -> agenda o cancelamento para o fim do período já pago (cancel_at_period_end)
//   POST /api/conta/cancelar/reverter   -> desfaz o agendamento
// O acesso continua até o fim do período (current_period_end); ao vencer, as tarefas de fundo (server/asaas.js)
// passam para 'canceled'. Conta em teste grátis: cancela na hora. A senha é conferida antes de qualquer mudança,
// e quem cancela é o próprio dono/cliente autenticado (a conta em que está logado); o superadmin usa as rotas da
// plataforma (server/plataforma.js) como hoje.
import { db } from './db.js';
import * as T from './tenancy.js';
import { verifyPassword } from './authcore.js';
import { planoComercial } from './plano-comercial.js';

const { fail } = T;

export function mountPlanoCancelamento(app, { needs, signedIn, ah, auditar = async () => {} }) {
  app.post('/api/conta/cancelar', signedIn, ah(async (req, res) => {
    const tid = Number(req.user?.tenantId);
    if (!tid) throw fail(403, 'Entre no painel da sua conta para cancelar.');
    const t = await T.getTenant(tid);
    if (!t || t.status === 'canceled') throw fail(400, 'Esta conta já está cancelada.');
    const me = await db.get('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!me || !(await verifyPassword(String(req.body?.senha || ''), me.password_hash))) throw fail(400, 'Senha incorreta.');
    const pol = await planoComercial();
    if (!pol.cancelaQuandoQuiser) throw fail(403, 'O cancelamento pelo painel está desativado. Fale com o suporte.');
    const agora = Date.now();
    const emTeste = t.status === 'trial';
    const ate = emTeste ? agora : Math.max(agora, Number(t.current_period_end || 0) || agora);
    await db.run('UPDATE tenants SET cancel_at_period_end = ?, updated_at = ? WHERE id = ?', [1, agora, tid]);
    if (emTeste) await T.setTenantStatus(tid, 'canceled', { cancel_at_period_end: 0, trial_ends_at: ate });
    T.invalidateTenants();
    await auditar({ userId: req.user.id, username: req.user.username, action: 'cancelamento agendado', detail: emTeste ? 'cancelado no teste grátis' : `mantém o acesso até ${new Date(ate).toLocaleDateString('pt-BR')}`, status: 200, ip: req.ip, tenantId: tid }).catch(() => {});
    res.json({ ok: true, cancelaEm: ate, emTeste, multa: pol.semMulta ? 0 : null, periodoDias: pol.periodoDias });
  }));
  app.post('/api/conta/cancelar/reverter', signedIn, needs('plano.manage'), ah(async (req, res) => {
    const tid = Number(req.user?.tenantId);
    if (!tid) throw fail(403, 'Entre no painel da sua conta.');
    await db.run('UPDATE tenants SET cancel_at_period_end = 0, updated_at = ? WHERE id = ?', [Date.now(), tid]);
    T.invalidateTenants();
    res.json({ ok: true });
  }));
}

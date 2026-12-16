// DIGITAL ISP · a política comercial como serviço (docs/CONCORRENCIA-YELOO.md, item 4, decidido pelo dono em 15/12/2026):
// pré-pago de 30 dias, sem fidelidade, cancele quando quiser sem multa, teste grátis de 14 dias (sem cartão),
// suporte com e-mail e telefone publicados. Estas regras são a fonte de verdade do site e do painel: o que o site promete
// está implementado no servidor (server/assinatura.js, server/plano-cancelamento.js e a guarda `mayAccess` de
// server/tenancy.js) e o texto é lido de public/shared/plano-comercial.js.
import { db, getSetting, setSetting } from './db.js';
import { DEFAULTS } from '../public/shared/plano-comercial.js';

const KEY = 'plano_comercial';
export { DEFAULTS };

const str = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const int = (v, fallback, min, max) => (Number.isInteger(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback);
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);

/** A política comercial vigente (DEFAULTS do texto público + o que o superadmin ajustar em Integrações). */
export async function planoComercial() {
  let saved = {};
  try { saved = JSON.parse((await getSetting(KEY)) || '{}') || {}; } catch { saved = {}; }
  return {
    periodoDias: int(saved.periodoDias, DEFAULTS.periodoDias, 1, 365),
    semFidelidade: bool(saved.semFidelidade, DEFAULTS.semFidelidade),
    cancelaQuandoQuiser: bool(saved.cancelaQuandoQuiser, DEFAULTS.cancelaQuandoQuiser),
    semMulta: bool(saved.semMulta, DEFAULTS.semMulta),
    testeGratisDias: int(saved.testeGratisDias, DEFAULTS.testeGratisDias, 0, 365),
    testeSemCartao: bool(saved.testeSemCartao, DEFAULTS.testeSemCartao),
    suporteEmail: str(saved.suporteEmail, DEFAULTS.suporteEmail),
    suporteTelefone: str(saved.suporteTelefone, DEFAULTS.suporteTelefone),
    suporteWhatsApp: str(saved.suporteWhatsApp, DEFAULTS.suporteWhatsApp),
    suporteHorario: str(saved.suporteHorario, DEFAULTS.suporteHorario),
    migracaoConvidada: bool(saved.migracaoConvidada, DEFAULTS.migracaoConvidada),
    painelLed: bool(saved.painelLed, DEFAULTS.painelLed),
  };
}

/** Grava a política (superadmin). Valida igual à leitura: inteiro dentro da faixa ou erro 400 com `fail` do chamador. */
export async function salvarPlanoComercial(input, fail) {
  const cur = await planoComercial();
  const patch = {};
  const num = (v, name, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw fail(400, `${name}: ${min} a ${max}.`); return n; };
  if (input?.periodoDias !== undefined) patch.periodoDias = num(input.periodoDias, 'Período (dias)', 1, 365);
  if (input?.testeGratisDias !== undefined) patch.testeGratisDias = num(input.testeGratisDias, 'Dias de teste grátis', 0, 365);
  for (const k of ['semFidelidade', 'cancelaQuandoQuiser', 'semMulta', 'testeSemCartao', 'migracaoConvidada', 'painelLed']) {
    if (input?.[k] !== undefined) patch[k] = Boolean(input[k]);
  }
  for (const k of ['suporteEmail', 'suporteTelefone', 'suporteWhatsApp', 'suporteHorario']) {
    if (input?.[k] !== undefined) patch[k] = str(input[k], '').slice(0, 120);
  }
  const next = { ...cur, ...patch };
  await setSetting(KEY, JSON.stringify(next));
  return next;
}

/** O bloco público que o site consome (textos curtos já montados, sem segredo). */
export async function planoComercialPublico() {
  const p = await planoComercial();
  return { ...p };
}

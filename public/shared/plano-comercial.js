// DIGITAL ISP · a política comercial pública (docs/CONCORRENCIA-YELOO.md, item 4, decidido pelo dono em 15/12/2026).
// Textos do site (/api/plano-comercial) e os padrões que o superadmin pode ajustar em Integrações. Pré-pago de 30 dias,
// sem fidelidade, cancele quando quiser sem multa, teste grátis de 14 dias sem cartão, suporte com e-mail e telefone.
// A guarda de acesso em server/tenancy.js e o fluxo de assinatura em server/assinatura.js seguem exatamente estas regras.
export const DEFAULTS = {
  periodoDias: 30,
  semFidelidade: true,
  cancelaQuandoQuiser: true,
  semMulta: true,
  testeGratisDias: 14,
  testeSemCartao: true,
  suporteEmail: 'suporte@digitalisp.com.br',
  suporteTelefone: '(21) 99908-9151',
  suporteWhatsApp: '5521999089151',
  suporteHorario: 'Seg–Sex, 9h–18h (Brasília)',
  migracaoConvidada: true,
  painelLed: false,
};

/** Os textos curtos que o site mostra na seção Planos e no Contato, montados da política vigente. */
export const textosPolitica = (p = DEFAULTS) => {
  const linhas = [];
  if (p.periodoDias) linhas.push(`Pré-pago, renovado a cada ${p.periodoDias} dias.`);
  if (p.semFidelidade) linhas.push('Sem fidelidade.');
  if (p.cancelaQuandoQuiser) linhas.push('Cancele quando quiser, direto no painel, sem multa.');
  if (p.testeGratisDias > 0) linhas.push(`Teste grátis de ${p.testeGratisDias} dias${p.testeSemCartao ? ', sem cartão de crédito' : ''}.`);
  if (p.migracaoConvidada) linhas.push('Migração de outro sistema: arraste a pasta de mídias para o painel.');
  return linhas;
};

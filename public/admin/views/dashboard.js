// Superadmin · DASHBOARD (o primeiro do menu): a plataforma inteira numa tela. Revendas, parceiros comerciais, clientes
// diretos, telas no ar e o financeiro (receita mensal prevista, cobranças e comissões). Cada bloco leva ao menu dele.
// Dados: GET /api/platform/dashboard (server/plataforma.js).
import { el, api } from '../lib.js';

const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('pt-BR') : '—');
const diaBr = (iso) => String(iso || '').split('-').reverse().join('/');
const STATUS = { trial: 'em teste', active: 'ativas', past_due: 'em atraso', suspended: 'suspensas', canceled: 'canceladas' };
const kpi = (v, t, href = null, cls = '') => {
  const corpo = [el('b', { text: String(v) }), el('span', { class: 'dim', text: t })];
  return href ? el('a', { class: `card kpi db-kpi ${cls}`, href }, ...corpo) : el('div', { class: `card kpi db-kpi ${cls}` }, ...corpo);
};
const bloco = (titulo, href, ...kids) => el('section', { class: 'db-bloco' },
  el('div', { class: 'db-tit' }, el('h3', { text: titulo }), href ? el('a', { class: 'small', href, text: 'Abrir →' }) : null),
  ...kids);

export async function paintDashboard(root) {
  root.replaceChildren(el('p', { class: 'dim', text: 'Carregando…' }));
  const d = await api('/api/platform/dashboard');
  const r = d.revendas; const f = d.cobrancas; const p = d.parceiros;
  const statusTxt = Object.entries(r.porStatus).filter(([, n]) => n).map(([k, n]) => `${n} ${STATUS[k] || k}`).join(' · ') || 'nenhuma ainda';
  const abertos = (p.negocios.lead || 0) + (p.negocios.negociacao || 0);
  const lista = (itens, vazio, linha) => (itens.length ? el('ul', { class: 'db-lista' }, ...itens.map((x) => el('li', {}, ...linha(x)))) : el('p', { class: 'dim small', text: vazio }));

  root.replaceChildren(
    el('style', { text: `
      .db-grade { display: grid; gap: 18px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); align-items: start; }
      .db-bloco { display: grid; gap: 10px; }
      .db-tit { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
      .db-tit h3 { margin: 0; }
      .db-kpis { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
      .db-kpi b { display: block; font-size: 1.35rem; line-height: 1.2; margin-bottom: 2px; white-space: nowrap; }
      .db-kpi h4, .db-bloco h4 { margin: 6px 0 0; }
      a.db-kpi { text-decoration: none; color: inherit; }
      a.db-kpi:hover { border-color: var(--c-line-hover, #3a4250); }
      .db-kpi.bom b { color: var(--c-ok); } .db-kpi.alerta b { color: var(--c-warn); } .db-kpi.ruim b { color: var(--c-danger); }
      .db-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
      .db-lista li { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px solid var(--c-line-soft, #1d222c); padding-bottom: 6px; }
    ` }),
    el('div', { class: 'db-kpis' },
      kpi(r.total, 'revendas', '#revendas'),
      kpi(p.ativos, 'parceiros ativos', '#parceiros'),
      kpi(d.diretos.total, 'clientes diretos', '#diretos'),
      kpi(`${d.telas.noAr} / ${d.telas.total}`, 'telas no ar / cadastradas', '#mapa', d.telas.total && d.telas.noAr < d.telas.total ? 'alerta' : 'bom'),
      kpi(brl(f.receitaMensalCents), `receita mensal prevista (${f.contasPagantes} conta(s))`, '#cobrancas', 'bom')),
    el('div', { class: 'db-grade', style: 'margin-top:18px' },
      bloco('Financeiro', '#cobrancas',
        el('div', { class: 'db-kpis' },
          kpi(brl(f.recebidoMesCents), 'recebido este mês', '#cobrancas', 'bom'),
          kpi(brl(f.abertoCents), 'cobranças em aberto', '#cobrancas'),
          kpi(brl(f.vencidoCents), `vencido (${f.vencidas} fatura(s))`, '#cobrancas', f.vencidas ? 'ruim' : ''),
          kpi(brl(f.comissaoAReceberCents), 'comissão a repassar aos parceiros', '#parceiros', f.comissaoAReceberCents ? 'alerta' : ''),
          kpi(brl(f.comissaoConfirmadaMesCents), 'comissão confirmada este mês', '#parceiros'),
          kpi(brl(f.receitaMensalCents - f.comissaoEstimadaMensalCents), 'receita mensal menos comissões estimadas', null)),
        el('h4', { text: 'Faturas vencidas' }),
        lista(d.listas.vencidas, 'Nenhuma fatura vencida.', (x) => [el('span', { text: `${x.conta} · ${x.referencia}` }), el('span', { class: 'dim', text: `${brl(x.valorCents)} · venceu ${diaBr(x.vencimento)}` })])),
      bloco('Revendas', '#revendas',
        el('div', { class: 'db-kpis' },
          kpi(r.clientesFinais, 'clientes finais das revendas', '#revendas'),
          kpi(`${r.telasNoAr} / ${r.telas}`, 'telas no ar / cadastradas', '#mapa')),
        el('p', { class: 'dim small', text: `Situação: ${statusTxt}.` }),
        el('h4', { text: 'Cadastros recentes' }),
        lista(d.listas.novas, 'Nenhum cadastro ainda.', (x) => [el('a', { href: x.tipo === 'final' ? '#diretos' : '#revendas', text: x.nome }), el('span', { class: 'dim', text: `${x.tipo === 'final' ? 'cliente direto' : 'revenda'} · ${dataBr(x.em)}` })])),
      bloco('Parceiros comerciais', '#parceiros',
        el('div', { class: 'db-kpis' },
          kpi(abertos, 'indicações em aberto', '#parceiros', abertos ? 'alerta' : ''),
          kpi(p.negocios.fechado || 0, 'negócios fechados', '#parceiros'),
          kpi(brl(p.resumo.estimadoMensal), 'comissão estimada por mês', '#parceiros')),
        el('h4', { text: 'Indicações para atender' }),
        lista(d.listas.indicacoes, 'Nenhuma indicação em aberto.', (x) => [el('span', { text: `${x.cliente}${x.cidade ? ` · ${x.cidade}` : ''}` }), el('span', { class: 'dim', text: `${x.parceiro} · ${dataBr(x.em)}` })])),
      bloco('Clientes diretos', '#diretos',
        el('div', { class: 'db-kpis' },
          kpi(d.diretos.total, 'clientes diretos', '#diretos'),
          kpi(`${d.diretos.telasNoAr} / ${d.diretos.telas}`, 'telas no ar / cadastradas', '#diretos')))),
  );
}

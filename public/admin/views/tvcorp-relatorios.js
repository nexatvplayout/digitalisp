// TV Corporativa · aba Relatórios (docs/TV-CORPORATIVA.md §2.6 e §6): o relatório de exibição (o que passou, onde,
// quantas vezes e por quanto tempo; por item, tela ou unidade), as horas em exibição por tela e a disponibilidade das
// telas (7 e 30 dias). CSV para planilha e Imprimir (o navegador salva em PDF). O vídeo do canal não entra aqui: a
// audiência do canal fica nos relatórios do canal.
// Rotas: GET /api/tvcorp/reports/plays?from=&to=&by=&format=csv, GET /api/tvcorp/reports/hours, GET /api/tvcorp/rede/availability.
import { T, el, guard, toast, tapi, tdownload, put, f, opt, table, label, note, empty, btn, btns, D, isoDay, dayText, pct, officeOf } from './tvcorp-base.js';
import { hoursText } from './tvcorp-catalogo.js';
import { state } from '../lib.js';
import { BY_KEY } from '../../shared/funcionalidades.js';

const V = { from: null, to: null, by: 'item', sec: 'exibicao', advertiser: '', picked: new Set() };
/** O plano tem o comprovante para o anunciante? Sem a lista do plano (servidor antigo, dados de exemplo): tem. */
const hasProof = () => T.demo || !state.me?.planFeatures || Boolean(state.me.planFeatures.relatorioAnunciante);
const BY = [['item', 'Por item'], ['device', 'Por tela'], ['office', 'Por unidade']];
const KIND = { media: 'Imagem ou slide', posts: 'Comunicados em vigor', card: 'Cartão', image: 'Imagem', slide: 'Slide', post: 'Comunicado', kpi: 'Indicador', birthdays: 'Aniversariantes', news: 'Notícias', quotes: 'Cotações', widget: 'Widget', menu: 'Cardápio' };
const print = () => { document.body.classList.add('tc-printing-report'); window.print(); setTimeout(() => document.body.classList.remove('tc-printing-report'), 500); };

export default async function paintRelatorios(box, ctx) {
  V.from ??= isoDay(6); V.to ??= isoDay(0);
  const from = el('input', { type: 'date', value: V.from, 'aria-label': 'De' }); const to = el('input', { type: 'date', value: V.to, 'aria-label': 'Até' });
  const by = el('select', { 'aria-label': 'Agrupar' }, ...BY.map(([k, t]) => opt(k, t, V.by === k)));
  const out = el('div', { class: 'tc-report' });
  const q = () => `from=${encodeURIComponent(V.from)}&to=${encodeURIComponent(V.to)}`;
  const read = () => { V.from = from.value; V.to = to.value; V.by = by.value; if (V.to < V.from) throw new Error('O fim do período vem antes do começo.'); };
  const show = guard(async () => {
    read();
    if (V.sec === 'exibicao') {
      const r = await tapi(`/api/tvcorp/reports/plays?${q()}&by=${V.by}`);
      const rows = r.rows || [];
      const tot = rows.reduce((a, x) => ({ plays: a.plays + (x.plays || 0), seconds: a.seconds + (x.seconds || 0) }), { plays: 0, seconds: 0 });
      put(out, el('h3', { text: `Relatório de exibição · ${dayText(V.from)} a ${dayText(V.to)} · ${BY.find(([k]) => k === V.by)[1].toLowerCase()}` }),
        rows.length ? table(V.by === 'item' ? ['Item', 'Tipo', 'Vezes', 'Tempo na tela', 'Telas'] : V.by === 'device' ? ['Tela', 'Unidade', 'Vezes', 'Tempo na tela', 'Dias com exibição'] : ['Unidade', 'Vezes', 'Tempo na tela', 'Telas'],
          [...rows.map((x) => el('tr', {}, el('td', { text: x.name || x.label || x.ref || '—' }), V.by === 'office' ? null : el('td', { text: V.by === 'item' ? KIND[x.kind] || x.kind || '—' : x.office || '—' }),
            el('td', { text: (x.plays || 0).toLocaleString('pt-BR') }), el('td', { text: hoursText(x.seconds) }), el('td', { text: String(V.by === 'device' ? x.days ?? '—' : x.devices ?? '—') }))),
          el('tr', { class: 'tc-total' }, el('td', { text: 'Total' }), V.by === 'office' ? null : el('td', { text: '' }), el('td', { text: tot.plays.toLocaleString('pt-BR') }), el('td', { text: hoursText(tot.seconds) }), el('td', { text: '' }))])
          : empty('Nada passou neste período (ou as telas ainda não mandaram a contagem).'),
        note('Conta cada vez que um item apareceu numa tela e por quanto tempo, pelo que a própria TV box informa a cada sinal de vida.'));
    } else if (V.sec === 'horas') {
      const r = await tapi(`/api/tvcorp/reports/hours?${q()}`);
      const rows = r.rows || [];
      put(out, el('h3', { text: `Horas em exibição · ${dayText(V.from)} a ${dayText(V.to)}` }),
        rows.length ? table(['Tela', 'Unidade', 'Horas em exibição', 'Dias com sinal'], rows.map((x) => el('tr', {}, el('td', { text: x.name || x.device || `#${x.deviceId}` }), el('td', { text: x.office || officeOf(x.officeId)?.name || '—' }), el('td', { text: hoursText(x.seconds) }), el('td', { text: String(x.days ?? '—') }))))
          : empty('Sem horas registradas neste período.'));
    } else if (V.sec === 'anunciante') {
      await paintProof(out);
    } else {
      const r = await tapi('/api/tvcorp/rede/availability');
      const byId = new Map((r.devices || []).map((x) => [x.id, x]));
      const devs = D().devices.filter((x) => !x.revokedAt);
      put(out, el('h3', { text: 'Disponibilidade das telas (tempo no ar sobre o tempo acompanhado)' }),
        devs.length ? table(['Tela', 'Unidade', 'Últimos 7 dias', 'Últimos 30 dias'], devs.map((x) => el('tr', {}, el('td', { text: x.name }), el('td', { text: officeOf(x.officeId)?.name || '—' }), el('td', { text: pct(byId.get(x.id)?.d7) }), el('td', { text: pct(byId.get(x.id)?.d30) }))))
          : empty('Nenhuma tela ainda.'));
    }
  });
  const csv = guard(async () => { read(); await tdownload(V.sec === 'horas' ? `/api/tvcorp/reports/hours?${q()}&format=csv` : `/api/tvcorp/reports/plays?${q()}&by=${V.by}&format=csv`, `${V.sec === 'horas' ? 'horas-em-exibicao' : 'relatorio-de-exibicao'}-${V.from}-a-${V.to}.csv`); });
  const seg = (id, text) => el('button', { class: `btn small${V.sec === id ? ' primary' : ''}`, type: 'button', 'aria-pressed': String(V.sec === id), onclick: () => { V.sec = id; paintRelatorios(box, ctx); } }, text);
  put(box,
    el('div', { class: 'pf-btns left tc-seg' }, seg('exibicao', 'Relatório de exibição'), seg('horas', 'Horas em exibição'), seg('disponibilidade', 'Disponibilidade das telas'), seg('anunciante', 'Comprovante para o anunciante')),
    V.sec === 'disponibilidade' ? null : el('div', { class: 'pf-bar' }, f('De', from), f('Até', to), V.sec === 'exibicao' ? f('Agrupar', by) : null,
      btn('Ver', show, 'primary'), V.sec === 'anunciante' ? null : btn('Baixar CSV', csv), V.sec === 'anunciante' ? null : btn('Imprimir ou salvar em PDF', print)),
    V.sec === 'disponibilidade' ? btns(btn('Imprimir ou salvar em PDF', print)) : null,
    out);
  await show();
}

/* ------------------------------------------------------------------ o comprovante para o anunciante (11/12) */
// A revenda (ou o cliente que vende espaço nas telas) escolhe as peças de um anunciante e o período; sai uma página com a
// marca dela: o total, dia a dia e tela a tela (unidade e endereço), contado pela própria tela, mesmo sem internet. Imprimir
// salva em PDF. Rota: GET /api/tvcorp/reports/proof?from=&to=&items=m12,m13&advertiser= (módulo relatorioAnunciante).
const q2 = () => `from=${encodeURIComponent(V.from)}&to=${encodeURIComponent(V.to)}`;
async function paintProof(out) {
  if (!hasProof()) {
    const m = BY_KEY.relatorioAnunciante;
    put(out, el('div', { class: 'card pf-empty tc-off' }, el('h3', { text: `${m?.label || 'Relatório para anunciante'}: não incluído no seu plano` }),
      note(m?.desc || '', 'dim'), note('Para liberar, peça o módulo "Relatório para anunciante" no seu plano.', 'dim')));
    return;
  }
  // as peças que passaram no período (as mais vistas primeiro); as marcadas continuam marcadas ao trocar o período
  const r = await tapi(`/api/tvcorp/reports/plays?${q2()}&by=item`);
  const rows = (r.rows || []).map((x) => ({ ref: x.ref || x.key, name: x.name || x.label || x.ref || x.key, plays: x.plays || 0 })).filter((x) => x.ref);
  const adv = el('input', { type: 'text', value: V.advertiser, maxlength: '80', placeholder: 'Ex.: Farmácia Bem Estar', 'aria-label': 'Anunciante', oninput: (e) => { V.advertiser = e.target.value; } });
  const doc = el('div', { class: 'tc-report tc-proof' });
  const boxes = rows.map((x) => el('label', { class: 'tc-proof-pick' }, el('input', { type: 'checkbox', value: x.ref, checked: V.picked.has(x.ref), onchange: (e) => { if (e.target.checked) V.picked.add(x.ref); else V.picked.delete(x.ref); } }),
    el('span', { text: ` ${x.name} · ${x.plays.toLocaleString('pt-BR')} vezes` })));
  const gerar = guard(async () => {
    const items = rows.map((x) => x.ref).filter((k) => V.picked.has(k));
    if (!items.length) throw new Error('Marque ao menos uma peça do anunciante.');
    const p = await tapi(`/api/tvcorp/reports/proof?${q2()}&items=${encodeURIComponent(items.join(','))}&advertiser=${encodeURIComponent(V.advertiser.trim())}`);
    put(doc, ...proofDoc(p));
  });
  // o LINK para o anunciante (12/12): ele abre sozinho, sem login, e vê a contagem de agora (até hoje ou só este período)
  const validade = el('select', { 'aria-label': 'O link vale por' }, ...[[30, '30 dias'], [90, '90 dias'], [180, '180 dias'], [365, '1 ano']].map(([d, t]) => opt(String(d), t, d === 90)));
  const aberto = el('input', { type: 'checkbox', checked: true });
  const links = el('div', { class: 'tc-proof-links' });
  const urlDe = (x) => `${location.origin}${x.path}`;
  const copiar = (x) => guard(async () => { await navigator.clipboard?.writeText(urlDe(x)); toast('Link copiado. Mande ao anunciante pelo WhatsApp ou por e-mail.'); });
  const pintarLinks = guard(async () => {
    const r = await tapi('/api/tvcorp/reports/proof/links');
    const ls = r.links || [];
    put(links, ls.length ? table(['Anunciante', 'Período', 'Vale até', 'Situação', ''], ls.map((x) => el('tr', {},
      el('td', { text: x.advertiser }), el('td', { text: `${dayText(x.from)} a ${x.to ? dayText(x.to) : 'hoje (atualiza sozinho)'}` }),
      el('td', { text: new Date(x.expiresAt).toLocaleDateString('pt-BR') }), el('td', { text: x.active ? 'Ativo' : x.revokedAt ? 'Desligado' : 'Vencido' }),
      el('td', {}, x.active ? btns(btn('Copiar link', copiar(x), 'small'), btn('Abrir', () => window.open(urlDe(x), '_blank', 'noopener'), 'small'), btn('Desligar', guard(async () => { if (!confirm(`Desligar o link de "${x.advertiser}"? Quem tiver o link deixa de ver o comprovante.`)) return; await tapi(`/api/tvcorp/reports/proof/links/${x.id}`, { method: 'DELETE' }); await pintarLinks(); }), 'small danger')) : null))))
      : note('Nenhum link criado ainda.', 'dim small'));
  });
  const criarLink = guard(async () => {
    const items = rows.map((x) => x.ref).filter((k) => V.picked.has(k));
    if (!items.length) throw new Error('Marque ao menos uma peça do anunciante.');
    if (!V.advertiser.trim()) throw new Error('Escreva o nome do anunciante.');
    const x = await tapi('/api/tvcorp/reports/proof/links', { method: 'POST', body: { items, advertiser: V.advertiser.trim(), from: V.from, to: aberto.checked ? null : V.to, days: Number(validade.value) } });
    await navigator.clipboard?.writeText(urlDe(x)).catch(() => {});
    toast('Link criado e copiado. Mande ao anunciante pelo WhatsApp ou por e-mail.');
    await pintarLinks();
  });
  // o formulário não sai na impressão (.tc-noprint): só o comprovante
  put(out, el('div', { class: 'tc-noprint' }, el('h3', { text: `Comprovante de exibição · ${dayText(V.from)} a ${dayText(V.to)}` }),
    note('Marque as peças de um anunciante, escreva o nome dele e gere o comprovante. Ele sai com a sua marca, dia a dia e tela a tela; "Imprimir" salva em PDF para mandar ao anunciante.', 'dim'),
    rows.length ? el('div', {}, f('Anunciante', adv), el('fieldset', { class: 'tc-proof-list' }, el('legend', { text: 'Peças que passaram no período' }), ...boxes),
      btns(btn('Gerar comprovante', gerar, 'primary'), btn('Imprimir ou salvar em PDF', print)),
      el('h3', { text: 'Link para o anunciante' }),
      note('O anunciante abre o link sem senha e vê o comprovante com a sua marca, sempre com a contagem de agora. Você desliga quando quiser.', 'dim'),
      el('div', { class: 'pf-bar' }, f('Vale por', validade), el('label', { class: 'tc-proof-pick' }, aberto, el('span', { text: ' Do início do período até hoje (atualiza sozinho)' })), btn('Criar link e copiar', criarLink, 'primary')),
      links)
      : empty('Nada passou neste período (ou as telas ainda não mandaram a contagem).')),
    doc);
  if (rows.length) await pintarLinks();
}
/** A página do comprovante: a marca de quem emite, o anunciante, o período, os totais e as três tabelas. */
export function proofDoc(p, { brandName = state.me?.tenant?.name || '', logo = document.querySelector('.side .brand img')?.getAttribute('src') || '', now = new Date() } = {}) {
  const n = (v) => Number(v || 0).toLocaleString('pt-BR');
  const t = p.totals || { plays: 0, seconds: 0, devices: 0, days: 0 };
  const stat = (k, v) => el('div', { class: 'tc-proof-stat' }, el('b', { text: v }), el('span', { class: 'dim small', text: k }));
  return [
    el('header', { class: 'tc-proof-head' }, logo ? el('img', { src: logo, alt: brandName, class: 'tc-proof-logo' }) : null,
      el('div', {}, el('h2', { text: 'Comprovante de exibição' }), brandName ? el('div', { class: 'dim', text: `Emitido por ${brandName}` }) : null)),
    el('p', {}, p.advertiser ? el('b', { text: `Anunciante: ${p.advertiser}. ` }) : null, `Período: ${dayText(p.from)} a ${dayText(p.to)}.`),
    el('div', { class: 'tc-proof-stats' }, stat('exibições', n(t.plays)), stat('tempo na tela', hoursText(t.seconds)), stat(t.devices === 1 ? 'tela' : 'telas', n(t.devices)), stat(t.days === 1 ? 'dia com exibição' : 'dias com exibição', n(t.days))),
    el('h3', { text: 'Peças' }),
    table(['Peça', 'Exibições', 'Tempo na tela', 'Telas'], (p.items || []).map((x) => el('tr', {}, el('td', { text: x.name || x.ref }), el('td', { text: n(x.plays) }), el('td', { text: hoursText(x.seconds) }), el('td', { text: n(x.devices) })))),
    el('h3', { text: 'Dia a dia' }),
    (p.days || []).length ? table(['Dia', 'Exibições', 'Tempo na tela'], p.days.map((x) => el('tr', {}, el('td', { text: dayText(x.day) }), el('td', { text: n(x.plays) }), el('td', { text: hoursText(x.seconds) }))))
      : empty('Nenhuma exibição destas peças no período.'),
    el('h3', { text: 'Tela a tela' }),
    (p.screens || []).length ? table(['Tela', 'Local', 'Exibições', 'Tempo na tela', 'Dias'], p.screens.map((x) => el('tr', {}, el('td', { text: x.name }), el('td', { text: [x.office, x.address].filter(Boolean).join(' · ') || '—' }), el('td', { text: n(x.plays) }), el('td', { text: hoursText(x.seconds) }), el('td', { text: n(x.days) }))))
      : empty('Nenhuma tela exibiu estas peças no período.'),
    note(`Contagem feita pela própria tela a cada exibição, guardada mesmo sem internet e enviada ao voltar a conexão. Emitido em ${now.toLocaleString('pt-BR')}.`, 'dim small'),
  ];
}

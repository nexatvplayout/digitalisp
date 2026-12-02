// DIGITAL ISP · o módulo Senhas (#senhas/<sub>[/<unidade>], menu lateral "Senhas"): a chamada de senha, os pedidos
// (preparando -> pronto -> entregue), o totem, o painel da TV e o relatório, separados por assunto. Cada sub-tela tem o
// endereço próprio (abre em outra aba e volta nela ao recarregar); a unidade escolhida fica lembrada neste navegador e
// também vale pelo endereço (#senhas/filas/12).
// As peças são as de sempre (views/prefeitura-fase3.js: paintQueueOffice com as partes e paintReport), pelas rotas da
// prefeitura (/api/prefeitura, contas com o modo prefeitura) ou pelas da rede da TV corporativa (/api/tvcorp/rede); quem
// escolhe é o main.js (temPrefeitura). Sem estilo pelo script: só el() e textContent.
import { $, el, api, guard, toast, store } from '../lib.js';
import { put, f, opt, table, label, note, empty, btn, btns, dialog, when, isoDay, closeDialogs } from './tvcorp-base.js';
import { paintQueueOffice, paintReport } from './prefeitura-fase3.js';
import { LAYOUTS, THEME_COLORS } from '../../shared/telas-tipos.js';
import { tvFigure } from '../../shared/telas-previa.js';

/** As sub-telas, na ordem do menu (index.html: os links #senhas/<sub>). */
export const SUBS = Object.freeze(['visao', 'rapido', 'filas', 'guiche', 'totem', 'tv', 'pedidos', 'salas', 'voz', 'relatorios', 'config']);
/** As que se redesenham sozinhas (a cada 8 s, sem campo em uso nem janela aberta). */
const LIVE = new Set(['visao', 'guiche', 'pedidos']);
const POLL_MS = 8000;
const KEY = 'disp.senhas.unidade';
const DESK_KEY = 'disp.senhas.guiche';
const S = { sub: 'visao', prefix: '/api/prefeitura', offices: [], office: '', totem: true, timer: null, seq: 0, tema: THEME_COLORS[0].hex };

const ehPrefeitura = () => S.prefix === '/api/prefeitura';
const palavra = () => (ehPrefeitura() ? 'repartição' : 'unidade');
const ativos = () => S.offices.filter((o) => o.modules?.senha);
const atual = () => ativos().find((o) => String(o.id) === S.office) || null;
const baseDe = (o) => `${S.prefix}/offices/${o.id}/queue`;
/** O que as peças de prefeitura-fase3.js pedem da casca (as mesmas da janela "Chamada de senha" das unidades). */
const ui = { data: () => ({ offices: ativos() }), table, f, opt, dialog, when, reload: async () => {}, refreshBadge: () => {} };
const link = (href, text, cls = 'btn small') => el('a', { class: cls, href, text });

/* ------------------------------------------------------------------ dados */
async function carregar() {
  const d = await api(ehPrefeitura() ? '/api/prefeitura' : '/api/tvcorp/rede');
  S.offices = Array.isArray(d?.offices) ? d.offices : [];
  const list = ativos();
  if (!list.some((o) => String(o.id) === S.office)) {
    const guardada = store.get(KEY);
    S.office = list.some((o) => String(o.id) === guardada) ? guardada : list[0] ? String(list[0].id) : '';
  }
}

/** O seletor da unidade (as que têm a senha ligada); trocar leva ao endereço com a unidade (#senhas/<sub>/<id>). */
function seletor() {
  const list = ativos();
  if (!list.length) return null;
  const sel = el('select', { 'aria-label': ehPrefeitura() ? 'Repartição' : 'Unidade', onchange: (e) => { S.office = e.target.value; store.set(KEY, S.office); location.hash = `#senhas/${S.sub}/${S.office}`; } },
    ...list.map((o) => opt(o.id, o.name, String(o.id) === S.office)));
  return el('div', { class: 'pf-bar sn-unidade' }, el('span', { class: 'label', text: ehPrefeitura() ? 'Repartição' : 'Unidade' }), sel);
}
function semUnidade() {
  return el('div', { class: 'card pf-empty' },
    el('h3', { text: `Nenhuma ${palavra()} com a chamada de senha ligada` }),
    note(`Ligue a senha na ${palavra()} onde fica a recepção ou o balcão (em Configurações, aqui no menu Senhas). Depois, comece pelos modelos prontos em "Começar rápido".`),
    btns(link('#senhas/config', 'Ligar a senha numa unidade', 'btn primary'), link('#senhas/rapido', 'Começar rápido')));
}
/** Uma sub-tela de uma unidade: o seletor e a caixa; sem unidade, o aviso. */
async function daUnidade(box, pintar) {
  const o = atual();
  if (!o) { put(box, semUnidade()); return; }
  const inner = el('div', {}, note('Carregando…'));
  put(box, seletor(), inner);
  await pintar(inner, o);
}
const partes = (parts) => (box) => daUnidade(box, (inner, o) => paintQueueOffice(inner, ui, o, S.prefix, { parts }));

/* ------------------------------------------------------------------ Visão geral */
async function paintVisao(box) {
  const list = ativos();
  if (!list.length) { put(box, semUnidade()); return; }
  const hoje = isoDay(0);
  const [ovs, rel] = await Promise.all([
    Promise.all(list.map((o) => api(baseDe(o)).catch(() => null))),
    api(`${S.prefix}/queue/report?from=${hoje}&to=${hoje}`).catch(() => null),
  ]);
  const tot = rel?.totals || { issued: 0, served: 0, noshow: 0 };
  // a espera média do dia: a média das linhas do relatório, pesada pelas senhas atendidas de cada uma
  const comEspera = (rel?.rows || []).filter((x) => x.avgWaitMin != null && x.served > 0);
  const pesos = comEspera.reduce((s, x) => s + x.served, 0);
  const espera = pesos ? Math.round((comEspera.reduce((s, x) => s + x.avgWaitMin * x.served, 0) / pesos) * 10) / 10 : null;
  const soma = (fn) => ovs.reduce((s, q) => s + (q ? fn(q) : 0), 0);
  const conta = (n, t, cls = '') => el('div', { class: `pf-count${cls ? ` ${cls}` : ''}` }, el('b', { text: String(n) }), el('span', { text: t }));
  const rows = list.map((o, i) => {
    const q = ovs[i];
    const ult = q?.calls?.[0];
    const ped = q?.orders;
    return el('tr', {},
      el('td', {}, el('b', { text: o.name }), q && !q.enabled ? el('div', { class: 'dim small', text: 'senha desligada' }) : null),
      el('td', { text: q ? String(q.waiting.length) : '—' }),
      el('td', { text: q ? String(q.serving.length) : '—' }),
      el('td', { text: ult ? `${ult.ticket} · ${ult.desk} · ${when(ult.at)}` : 'nenhuma hoje' }),
      el('td', { text: ped ? `${ped.preparing || 0} preparando · ${ped.ready || 0} pronto(s)` : '—' }),
      el('td', { class: 'pf-actions' }, link(`#senhas/guiche/${o.id}`, 'Atender'), link(`#senhas/filas/${o.id}`, 'Filas'), link(`#senhas/pedidos/${o.id}`, 'Pedidos')));
  });
  put(box,
    note('O dia de hoje em todas as unidades com a chamada de senha: quem espera, quem está sendo atendido, a última chamada e os pedidos. Atualiza sozinho.'),
    el('div', { class: 'pf-counters' },
      conta(soma((q) => q.waiting.length), 'esperando agora'),
      conta(soma((q) => q.serving.length), 'em atendimento', 'on'),
      conta(tot.issued || 0, 'senhas emitidas hoje'),
      conta(tot.served || 0, 'atendidas hoje'),
      conta(tot.noshow || 0, 'não compareceram'),
      conta(espera == null ? '—' : `${String(espera).replace('.', ',')} min`, 'espera média hoje')),
    label(ehPrefeitura() ? 'Por repartição' : 'Por unidade'),
    table([ehPrefeitura() ? 'Repartição' : 'Unidade', 'Esperando', 'Em atendimento', 'Última chamada', 'Pedidos', ''], rows),
    btns(link('#senhas/relatorios', 'Ver o relatório completo')));
}

/* ------------------------------------------------------------------ Guichês e atendentes */
/** Chamar a próxima num guichê digitado, e quem está em atendimento (repetir, não compareceu, finalizar). */
async function painelAtendente(box, o) {
  const b = baseDe(o);
  const q = await api(b);
  const again = () => painelAtendente(box, o);
  const desk = el('input', { type: 'text', maxlength: '30', placeholder: 'Ex.: Guichê 3', 'aria-label': 'Nome do guichê', autocomplete: 'off', value: store.get(DESK_KEY) || '', oninput: (e) => store.set(DESK_KEY, e.target.value.trim() || null) });
  const from = el('select', { 'aria-label': 'Chamar de' }, opt('', 'Todas as filas', true), ...(q.services || []).filter((s) => s.active).map((s) => opt(s.id, s.name, false)));
  const svc = (id) => (q.services || []).find((s) => s.id === id)?.name || '';
  const chamar = guard(async () => {
    const d = desk.value.trim();
    if (!d) { desk.focus(); throw new Error('Escreva o nome do guichê (ex.: Guichê 3): ele vai à tela junto com a senha.'); }
    const r = await api(`${b}/call`, { method: 'POST', body: { desk: d, serviceId: from.value ? Number(from.value) : null } });
    toast(`Chamando ${r.ticket.code} para ${r.call.desk}.`);
    await again();
  });
  const acao = (t, path, msg) => guard(async () => { await api(`${b}/tickets/${t.id}/${path}`, { method: 'POST', body: {} }); toast(msg); await again(); });
  put(box,
    label('Atender por aqui: chamar a próxima num guichê'),
    note('Para quem atende neste computador sem abrir o link do guichê. O nome do guichê vai à tela com a senha ("Guichê 3") e fica guardado neste navegador.'),
    el('div', { class: 'pf-bar' }, desk, from, btn('Chamar próxima', chamar, 'primary')),
    note(!q.enabled ? 'A chamada de senha está desligada nesta unidade (Configurações).' : !(q.services || []).length ? 'Nenhuma fila ainda: crie em "Filas e serviços".' : `${q.waiting.length} esperando agora.`),
    label(`Em atendimento (${q.serving.length})`),
    q.serving.length ? table(['Senha', 'Fila', 'Guichê', 'Chamada', ''], q.serving.map((t) => el('tr', {},
      el('td', {}, el('b', { text: t.code })), el('td', { text: svc(t.serviceId) }), el('td', { text: t.desk || '—' }), el('td', { text: when(t.calledAt) }),
      el('td', { class: 'pf-actions' },
        btn('Repetir', acao(t, 'repeat', 'Chamada mostrada de novo na tela.'), 'small'),
        btn('Não compareceu', acao(t, 'noshow', 'Marcada como não compareceu.'), 'small'),
        btn('Finalizar', acao(t, 'finish', 'Atendimento finalizado.'), 'small primary')))))
      : empty('Ninguém em atendimento agora.'));
}
const paintGuiche = (box) => daUnidade(box, async (inner, o) => {
  const atender = el('div', { class: 'sn-atender' }); const links = el('div', {});
  put(inner, atender, links);
  await painelAtendente(atender, o);
  await paintQueueOffice(links, ui, o, S.prefix, { parts: ['guiche'] });
});

/* ------------------------------------------------------------------ Totem */
function paintTotem(box) {
  if (!S.totem) {
    put(box, el('div', { class: 'card pf-empty' }, el('h3', { text: 'O totem não está no plano desta conta' }),
      note('Com o totem, o cliente tira a senha sozinho num tablet ou tela de toque na entrada (e pode imprimir). Fale com quem cuida do seu plano para ligar.')));
    return Promise.resolve();
  }
  return partes(['totem'])(box);
}

/* ------------------------------------------------------------------ Painel da TV */
const AMOSTRA = {
  title: 'Atendimento', now: ['A 128', 'Guichê 3'], nowService: 'Atendimento geral', waiting: 6,
  rows: [{ ticket: 'P 031', desk: 'Guichê 1' }, { ticket: 'A 127', desk: 'Guichê 2' }, { ticket: 'A 126', desk: 'Consultório 2' }, { ticket: 'AP 012', desk: 'Guichê 1' }, { ticket: 'A 125', desk: 'Guichê 3' }],
  last: ['P 031', 'A 127', 'A 126'],
  services: [{ name: 'Atendimento', ticket: 'A 128', desk: 'Guichê 3', hot: true }, { name: 'Prioritário', ticket: 'AP 012', desk: 'Guichê 1' }, { name: 'Caixa', ticket: 'C 044', desk: 'Caixa 2' }],
  orders: { preparing: ['37', '38', '39', '41'], ready: ['35', '36'], title: 'Ficou pronto!', hint: 'Vá até o balcão e retire seu pedido. Bom apetite :)' },
  serving: [],
};
function paintTv(box) {
  const lays = LAYOUTS.filter((l) => l.key === 'queue' || l.queue);
  const grade = el('div', { class: 'sn-galeria' });
  const desenhar = () => put(grade, ...lays.map((l) => el('div', { class: 'card sn-lay' },
    tvFigure({ layout: l.key, office: 'Recepção', theme: { color: S.tema, mode: 'dark' }, queue: AMOSTRA }, l.label),
    el('p', { class: 'dim small', text: l.desc }),
    el('p', { class: 'small' }, el('span', { class: 'dim', text: 'Nome do layout: ' }), el('b', { text: l.label })))));
  const cor = el('select', { 'aria-label': 'Cor do painel', onchange: (e) => { S.tema = e.target.value; desenhar(); } }, ...THEME_COLORS.map((c) => opt(c.hex, c.label, c.hex === S.tema)));
  desenhar();
  put(box,
    note('Os painéis de senha que a TV mostra. A prévia é um desenho com senhas de exemplo; a tela de verdade mostra as chamadas da unidade dela, com o som e a voz escolhidos em "Mensagens e voz".'),
    el('div', { class: 'pf-bar' }, el('span', { class: 'label', text: 'Ver na cor' }), cor),
    el('div', { class: 'card' }, label('Como aplicar'),
      note(ehPrefeitura()
        ? 'Escolha o layout no grupo de telas (Prefeitura → Grupos → Editar → Layout) ou na própria tela (Prefeitura → Telas). A cor e o claro ou escuro ficam no mesmo lugar. O painel de senha só aparece na TV da repartição com a senha ligada.'
        : 'Escolha o layout no grupo de telas (Telas → Unidades e grupos) ou na própria tela (Telas → Telas). O painel de senha só aparece na TV da unidade com a senha ligada.'),
      btns(...(ehPrefeitura() ? [link('#prefeitura/grupos', 'Abrir os grupos'), link('#prefeitura/telas', 'Abrir as telas')] : [link('#tvcorp/unidades', 'Abrir unidades e grupos'), link('#tvcorp/telas', 'Abrir as telas')]))),
    grade);
  return Promise.resolve();
}

/* ------------------------------------------------------------------ Pedidos */
const hora = (ms) => (ms ? new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
async function paintPedidos(box, o) {
  const b = `${baseDe(o)}/orders`;
  let r;
  try { r = await api(b); } catch (e) { put(box, note(`O modo pedidos ainda não responde neste servidor: ${e.message}`, 'pf-banner')); return; }
  const preparing = r.preparing || []; const ready = r.ready || []; const done = r.done || [];
  const cfg = r.config || {};
  const again = () => paintPedidos(box, o);
  const novo = guard(async () => { const x = await api(b, { method: 'POST', body: {} }); toast(`Pedido ${x.order.code} em preparo.`); await again(); });
  const code = el('input', { type: 'text', maxlength: '6', placeholder: 'Ex.: 37', 'aria-label': 'Número do pedido', autocomplete: 'off', inputmode: 'text' });
  const lancar = guard(async () => {
    const c = code.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,6}$/.test(c)) { code.focus(); throw new Error('O número do pedido tem de 1 a 6 letras ou números.'); }
    const x = await api(b, { method: 'POST', body: { code: c } });
    toast(`Pedido ${x.order.code} em preparo.`); await again();
  });
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lancar(); } });
  const op = (x, acao, msg) => guard(async () => { await api(`${b}/${x.id}/${acao}`, { method: 'POST', body: {} }); toast(msg); await again(); });
  const cancelar = (x) => guard(async () => { if (!confirm(`Cancelar o pedido ${x.code}? Ele sai da tela.`)) return; await api(`${b}/${x.id}/cancel`, { method: 'POST', body: {} }); toast(`Pedido ${x.code} cancelado.`); await again(); });
  const cartao = (x, quando, ...botoes) => el('li', { class: 'sn-ped' }, el('b', { class: 'sn-ped-n', text: x.code }), el('span', { class: 'dim small', text: quando }), el('span', { class: 'pf-btns left' }, ...botoes));
  // os textos do cartão "pronto" e da faixa, com a prévia ao lado
  const title = el('input', { type: 'text', maxlength: '40', value: cfg.title || '', placeholder: 'Ficou pronto!' });
  const hint = el('input', { type: 'text', maxlength: '120', value: cfg.hint || '', placeholder: 'Vá até o balcão e retire seu pedido. Bom apetite :)' });
  const message = el('input', { type: 'text', maxlength: '120', value: cfg.message || '', placeholder: 'Ex.: Peça também pelo aplicativo' });
  const seconds = el('input', { type: 'number', min: '3', max: '60', step: '1', value: String(cfg.seconds ?? 8) });
  const pv = el('div', { class: 'sn-ped-pv' });
  const amostraPv = () => {
    const orders = { preparing: preparing.length ? preparing.map((x) => x.code) : ['37', '38', '39'], ready: ready.length ? ready.map((x) => x.code) : ['36'], title: title.value || 'Ficou pronto!', hint: hint.value || 'Vá até o balcão e retire seu pedido.', message: message.value };
    put(pv,
      tvFigure({ layout: 'queue-pedidos', office: o.name, queue: { title: 'Pedidos', orders } }, 'Na TV: Preparando | Pronto'),
      tvFigure({ layout: 'queue-pedidos', office: o.name, queue: { title: 'Pedidos', orders, readyCard: orders.ready[0] } }, `O cartão grande quando um pedido fica pronto (${Number(seconds.value) || 8} s)`));
  };
  for (const i of [title, hint, message, seconds]) i.addEventListener('input', amostraPv);
  const salvar = guard(async () => {
    await api(`${b}/config`, { method: 'PUT', body: { title: title.value.trim(), hint: hint.value.trim(), message: message.value.trim(), seconds: Number(seconds.value) || 8 } });
    toast('Textos dos pedidos salvos. As telas trocam em segundos.'); await again();
  });
  amostraPv();
  put(box,
    note('Para lanchonete, restaurante e balcão: o pedido entra em "Preparando" e, quando fica pronto, vai para "Pronto" na TV, com o cartão grande e o aviso. Ao entregar, sai da tela. O atendente também faz isso pelo link do guichê.'),
    el('div', { class: 'pf-bar' }, btn('+ Novo pedido (número automático)', novo, 'primary'), el('span', { class: 'dim small', text: 'ou digite o número:' }), code, btn('Lançar', lancar)),
    el('div', { class: 'sn-ped-cols' },
      el('div', { class: 'card sn-ped-col' }, label(`Preparando (${preparing.length})`),
        preparing.length ? el('ul', { class: 'sn-ped-list' }, ...preparing.map((x) => cartao(x, `desde ${hora(x.at)}`, btn('Pronto', op(x, 'ready', `Pedido ${x.code} pronto: aparece na TV.`), 'small primary'), btn('Cancelar', cancelar(x), 'small danger')))) : empty('Nenhum pedido em preparo.')),
      el('div', { class: 'card sn-ped-col on' }, label(`Pronto (${ready.length})`),
        ready.length ? el('ul', { class: 'sn-ped-list' }, ...ready.map((x) => cartao(x, `pronto às ${hora(x.readyAt)}`, btn('Entregue', op(x, 'done', `Pedido ${x.code} entregue.`), 'small primary'), btn('Voltar', op(x, 'back', `Pedido ${x.code} voltou para preparando.`), 'small')))) : empty('Nenhum pedido esperando retirada.'))),
    done.length ? note(`Entregues por último: ${done.map((x) => `${x.code}${x.doneAt ? ` (${hora(x.doneAt)})` : ''}`).join(', ')}.`) : null,
    el('details', { class: 'card sn-ped-cfg' }, el('summary', {}, el('b', { text: 'Textos do cartão e da faixa' })),
      el('div', { class: 'pf-compose-grid' },
        el('div', { class: 'pf-grid' },
          f('Título do cartão "pronto"', title), f('Texto do cartão', hint, 'Aparece embaixo do número, no cartão grande.'),
          f('Mensagem da faixa (opcional)', message, 'Uma frase fixa embaixo das colunas.'), f('Segundos do cartão na tela', seconds),
          btns(btn('Salvar os textos', salvar, 'primary'))),
        el('div', {}, label('Como aparece na TV'), pv))),
    note('Na TV: escolha o layout "Pedidos" em Painel da TV (no grupo de telas ou na própria tela).'));
}

/* ------------------------------------------------------------------ Configurações */
async function paintConfig(box) {
  const lista = el('div', {});
  const toggle = (o) => guard(async () => {
    const on = Boolean(o.modules?.senha);
    if (on && !confirm(`Desligar a chamada de senha em "${o.name}"? As filas e o histórico ficam guardados.`)) return;
    await api(`${S.prefix}/offices/${o.id}`, { method: 'PATCH', body: { modules: { ...(o.modules || {}), senha: !on } } });
    toast(on ? 'Chamada de senha desligada.' : 'Chamada de senha ligada.');
    await carregar(); await paint();
  });
  put(lista,
    label(ehPrefeitura() ? 'Repartições com a chamada de senha' : 'Unidades com a chamada de senha'),
    S.offices.length ? table([ehPrefeitura() ? 'Repartição' : 'Unidade', 'Chamada de senha', ''], S.offices.map((o) => el('tr', {},
      el('td', {}, el('b', { text: o.name })), el('td', { text: o.modules?.senha ? 'ligada' : 'desligada' }),
      el('td', { class: 'pf-actions' }, btn(o.modules?.senha ? 'Desligar' : 'Ligar', toggle(o), o.modules?.senha ? 'small' : 'small primary')))))
      : empty(ehPrefeitura() ? 'Nenhuma repartição cadastrada (Prefeitura → Repartições).' : 'Nenhuma unidade cadastrada (Telas → Unidades e grupos).'));
  const o = atual();
  const ordem = el('div', {});
  put(box, o ? seletor() : null, o ? ordem : null, lista);
  if (o) await paintQueueOffice(ordem, ui, o, S.prefix, { parts: ['ordem'] });
}

/* ------------------------------------------------------------------ casca */
const PAINT = {
  visao: paintVisao,
  rapido: partes(['rapido']),
  filas: partes(['contadores', 'filas']),
  guiche: paintGuiche,
  totem: paintTotem,
  tv: paintTv,
  pedidos: (box) => daUnidade(box, paintPedidos),
  salas: partes(['salas']),
  voz: partes(['voz']),
  relatorios: (box) => { const list = ativos(); if (!list.length) { put(box, semUnidade()); return Promise.resolve(); } return paintReport(box, ui, S.prefix); },
  config: paintConfig,
};
async function paint() {
  const root = $('#snPanel');
  if (!root) return;
  const seq = ++S.seq;
  const out = el('div', { class: 'pf-box sn-box', id: 'snBox' });
  try {
    await PAINT[S.sub](out);
    if (seq === S.seq) put(root, out);
  } catch (e) {
    if (seq === S.seq) put(root, el('div', { class: 'pf-banner', role: 'alert' }, el('b', { text: 'Não deu para abrir esta tela. ' }), el('span', { text: e.message || String(e) })));
  }
}
/** A volta das telas vivas: sem campo em uso, janela aberta ou a tela escondida. */
async function tick() {
  const view = $('#view-senhas');
  if (!LIVE.has(S.sub) || document.hidden || !view || view.hidden || document.querySelector('dialog[open]')) return;
  if (document.activeElement?.closest?.('#snPanel input, #snPanel select, #snPanel textarea, #snPanel details[open]')) return;
  try { await paint(); } catch { /* próxima volta */ }
}

export default {
  id: 'senhas',
  /** sub: a sub-tela; prefix: /api/prefeitura ou /api/tvcorp/rede; unidade: o id do endereço (#senhas/<sub>/<id>); totem: a função do plano. */
  async load(sub, { prefix = '/api/prefeitura', unidade = null, totem = true } = {}) {
    closeDialogs(); clearInterval(S.timer); S.timer = null;
    S.sub = SUBS.includes(sub) ? sub : 'visao';
    S.prefix = prefix; S.totem = totem !== false;
    const root = $('#snPanel');
    if (root) put(root, note('Carregando…')); // a sub-tela de antes não fica à vista enquanto a nova chega
    try { await carregar(); } catch (e) {
      if (root) put(root, el('div', { class: 'pf-banner', role: 'alert' }, el('b', { text: `Não deu para ler as ${ehPrefeitura() ? 'repartições' : 'unidades'}. ` }), el('span', { text: e.message || String(e) })));
      return;
    }
    if (unidade != null && unidade !== '' && ativos().some((o) => String(o.id) === String(unidade))) { S.office = String(unidade); store.set(KEY, S.office); }
    await paint();
    if (LIVE.has(S.sub)) S.timer = setInterval(tick, POLL_MS);
  },
  leave() { clearInterval(S.timer); S.timer = null; closeDialogs(); },
};

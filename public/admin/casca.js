// A casca do redesign (docs/REDESIGN-PAINEL.html): o menu de 7 seções, a barra de cima (onde estou, segmentos e a ação
// principal), a busca rápida (Ctrl+K) e a barra de baixo do celular. Os links continuam no index.html: aqui eles só são
// agrupados. `a.hidden` quer dizer "esta conta não pode ver"; a seção fechada usa a classe .aberta do grupo, nunca hidden.
import { $, $$, el, state, api } from './lib.js';

/* ------------------------------------------------------------------ ícones de linha (os do protótipo) */
const ICO = {
  inicio: [['path', { d: 'M3 11 12 4l9 7' }], ['path', { d: 'M5 10v10h14V10' }]],
  clientes: [['circle', { cx: 9, cy: 8, r: 3.5 }], ['path', { d: 'M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5' }], ['path', { d: 'M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.6 2.6 3 5.2' }]],
  telas: [['rect', { x: 2.5, y: 4, width: 19, height: 13, rx: 2 }], ['path', { d: 'M8 21h8M12 17v4' }]],
  conteudo: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], ['circle', { cx: 9, cy: 9, r: 2 }], ['path', { d: 'm21 15-5-5L5 21' }]],
  senhas: [['path', { d: 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z' }], ['path', { d: 'M10 7v12' }]],
  avisos: [['path', { d: 'M12 3 2 20h20z' }], ['path', { d: 'M12 10v4M12 17v.5' }]],
  prefeitura: [['path', { d: 'M3 21h18M4 10h16M12 3l8 5v2H4V8zM6 10v8M10 10v8M14 10v8M18 10v8M4 18h16' }]],
  ajustes: [['path', { d: 'M4 7h9M17 7h3M4 17h3M11 17h9' }], ['circle', { cx: 15, cy: 7, r: 2 }], ['circle', { cx: 9, cy: 17, r: 2 }]],
  preco: [['path', { d: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z' }], ['circle', { cx: 7.5, cy: 7.5, r: 1.5 }]],
  oferta: [['path', { d: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' }]],
  foto: [['path', { d: 'M3 7h4l2-3h6l2 3h4v13H3z' }], ['circle', { cx: 12, cy: 13, r: 4 }]],
  layout: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['path', { d: 'M15 4v16M3 15h12' }]],
  som: [['path', { d: 'M9 18V5l11-2v13' }], ['circle', { cx: 6.5, cy: 18, r: 2.5 }], ['circle', { cx: 17.5, cy: 16, r: 2.5 }]],
  video: [['rect', { x: 2.5, y: 5, width: 19, height: 14, rx: 3 }], ['path', { d: 'm10 9 5 3-5 3z' }]],
  hdmi: [['path', { d: 'M4 7h16v6l-3 4H7l-3-4zM8 11h8' }]],
  busca: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-3.5-3.5' }]],
  mais: [['path', { d: 'M4 7h16M4 12h16M4 17h16' }]],
  painel: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }], ['path', { d: 'M9 4v16' }]],
};
export function icone(k) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  for (const [tag, at] of ICO[k] || []) { const n = document.createElementNS(NS, tag); for (const [a, v] of Object.entries(at)) n.setAttribute(a, v); s.append(n); }
  return s;
}

/* ------------------------------------------------------------------ o menu */
/** Cada .sep do index.html vira o cabeçalho de um grupo, com os links que vêm depois dele. */
function montarMenu() {
  for (const sep of $$('.side > .sep')) {
    const itens = el('div', { class: 'sec-itens' });
    let n = sep.nextElementSibling;
    while (n && n.matches('a[href]')) { const prox = n.nextElementSibling; itens.append(n); n = prox; }
    const cab = el('button', { type: 'button', class: 'sec-h', 'aria-expanded': 'false', title: sep.firstChild.textContent }, icone(sep.dataset.ico), el('span', { class: 'sec-nome', text: sep.firstChild.textContent }), ...sep.children);
    const sec = el('div', { class: 'sec', 'data-sec': sep.dataset.ico }, cab, itens);
    // abrir a seção já leva para a primeira tela dela; a que está aberta só fecha e abre
    cab.addEventListener('click', () => {
      if (sec.classList.contains('atual')) { abrir(sec, !sec.classList.contains('aberta')); return; }
      const a = primeiro(sec); if (a) a.click();
    });
    sep.replaceWith(sec);
  }
  const busca = el('button', { type: 'button', class: 'busca-btn', id: 'buscaBtn', title: 'Buscar (Ctrl+K)', onclick: () => abrirBusca() }, icone('busca'), el('span', { text: 'Buscar' }), el('kbd', { text: 'Ctrl K' }));
  $('.side .brand').after(busca);
  $('.side .brand').append(el('button', { type: 'button', class: 'recolher', 'aria-label': 'Recolher ou abrir o menu', title: 'Recolher ou abrir o menu', onclick: () => {
    const fino = document.documentElement.classList.toggle('menu-fino'); localStorage.setItem(FINO_KEY, fino ? '1' : '0');
  } }, icone('painel')));
  if (localStorage.getItem(FINO_KEY) === '1') document.documentElement.classList.add('menu-fino');
  $('.topo-cel').append(el('button', { type: 'button', class: 'topo-busca', 'aria-label': 'Buscar', onclick: () => abrirBusca() }, icone('busca')));
}
const FINO_KEY = 'disp.menu.fino';
const visiveis = (sec) => $$('a[href]', sec).filter((a) => !a.hidden);
const primeiro = (sec) => visiveis(sec).find((a) => !a.dataset.pai) || visiveis(sec)[0];
const abrir = (sec, sim) => { sec.classList.toggle('aberta', sim); $('.sec-h', sec).setAttribute('aria-expanded', String(sim)); };

/** Depois da entrada: a seção sem nenhuma tela permitida some; a de uma tela só não abre lista. */
export function atualizarMenu(area) {
  for (const sec of $$('.side .sec')) {
    // o item que mora dentro de outro (data-pai) sobe para o menu quando o plano esconde o outro
    for (const a of $$('a[data-pai]', sec)) { const pai = $(`.side a[href="${a.dataset.pai}"]`); a.classList.toggle('filho', Boolean(pai && !pai.hidden)); }
    const v = visiveis(sec);
    sec.hidden = !v.length;
    sec.classList.toggle('unica', v.filter((a) => !a.classList.contains('filho')).length === 1);
  }
  const base = $('#barraBaixo'); if (base) base.remove();
  const itens = area === 'plataforma' ? [['#dashboard', 'Início', 'inicio'], ['#revendas', 'Revendas', 'clientes'], ['#cobrancas', 'Cobranças', 'oferta']]
    : ['inicio', area === 'revenda' ? 'clientes' : 'telas', 'conteudo'].map((k) => { const s = $(`.side .sec[data-sec="${k}"]`); const a = s && !s.hidden && primeiro(s); return a ? [a.getAttribute('href'), { inicio: 'Início', clientes: 'Clientes', telas: 'Telas', conteudo: 'Conteúdo' }[k], k] : null; }).filter(Boolean);
  $('#app').append(el('nav', { class: 'barra-baixo', id: 'barraBaixo', 'aria-label': 'Atalhos' },
    ...itens.map(([href, nome, ico]) => el('a', { href, 'data-sec': ico }, icone(ico), el('span', { text: nome }))),
    el('button', { type: 'button', onclick: () => $('#menuBtn').click() }, icone('mais'), el('span', { text: 'Mais' }))));
}

/* ------------------------------------------------------------------ a barra de cima */
let acaoDe = null; // o botão da tela que a barra representa
/** A tela mudou: marca o menu, põe o título, o caminho e os segmentos da família (Mídias | Modelos | QR Codes…). */
export function marcarTela(hash) {
  const links = $$('.side a[href]').filter((a) => !a.hidden);
  const a = links.find((x) => x.getAttribute('href') === hash);
  const pai = a?.classList.contains('filho') ? links.find((x) => x.getAttribute('href') === a.dataset.pai) : a;
  const sec = a?.closest('.sec');
  for (const x of $$('.side a[href]')) { const on = x === pai; x.classList.toggle('on', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); }
  for (const s of $$('.side .sec')) { s.classList.toggle('atual', s === sec); abrir(s, s === sec); }
  for (const b of $$('#barraBaixo a')) b.classList.toggle('on', sec ? b.dataset.sec === sec.dataset.sec : b.getAttribute('href') === hash);
  const nome = texto(a) || document.title;
  const secNome = sec ? $('.sec-nome', sec).textContent : '';
  const h = new Date().getHours(); // o Início do cliente cumprimenta, como no protótipo
  $('#barraTit').textContent = hash === '#inicio' && nome === 'Início' ? (h < 5 || h >= 18 ? 'Boa noite' : h < 12 ? 'Bom dia' : 'Boa tarde') : nome;
  $('#barraCrumb').textContent = secNome && secNome !== nome ? secNome : state.me?.tenant?.name || '';
  const fam = pai ? [pai, ...links.filter((x) => x.classList.contains('filho') && x.dataset.pai === pai.getAttribute('href'))] : [];
  const seg = $('#barraSeg');
  seg.hidden = fam.length < 2;
  seg.replaceChildren(...(fam.length < 2 ? [] : fam.map((x) => el('a', { href: x.getAttribute('href'), class: x === a ? 'on' : '', 'aria-current': x === a ? 'page' : null, text: texto(x) }))));
  $('#barraFiltro').replaceChildren(); $('#barraAcao').replaceChildren(); acaoDe = null;
  sincronizar();
}
/** O texto do link, sem o contador. */
export const texto = (a) => [...(a?.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();

/**
 * As telas se redesenham sozinhas: a barra acompanha. Um .seg2[data-barra] da tela sobe para a barra; o botão principal
 * da tela ("+ Novo cliente", "+ Nova playlist"…) aparece na barra e o original fica escondido (o clique vai para ele).
 */
function sincronizar() {
  const v = $('main > .view:not([hidden])'); if (!v) return;
  const seg = $('.seg2[data-barra]', v);
  if (seg) $('#barraFiltro').replaceChildren(seg);
  const b = $$('button.primary', v).find((x) => (x.dataset.acao || /^\+ (Nov|TV)/.test(x.textContent)) && !x.closest('dialog, form, .card .card')) || null;
  if (b === acaoDe) return;
  acaoDe = b;
  if (!b) { $('#barraAcao').replaceChildren(); return; }
  b.classList.add('na-barra');
  $('#barraAcao').replaceChildren(el('button', { type: 'button', class: 'btn primary', text: b.dataset.acao || b.textContent.replace(/^\+ /, ''), onclick: () => acaoDe?.click() }));
}

/* ------------------------------------------------------------------ a busca rápida (Ctrl+K) */
const esperar = async (sel, ms = 6000) => { const ate = Date.now() + ms; for (;;) { const n = $(sel); if (n) return n; if (Date.now() > ate) return null; await new Promise((r) => { setTimeout(r, 80); }); } };
/** Vai para a tela e aperta o que se pediu nela (a linha da TV, o botão "Novo cliente"…). */
const irE = (hash, sel) => async () => {
  if (location.hash !== hash) { // espera a tela carregar: a linha de antes, ainda na página, não serve
    const pronta = new Promise((r) => { document.addEventListener('disp:tela', r, { once: true }); setTimeout(r, 8000); });
    location.hash = hash; await pronta;
  }
  const n = await esperar(sel); n?.click();
};
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let comandos = () => [];
let achados = { em: 0, lista: [] };
/** As telas, os clientes e as mídias desta conta (relidos a cada minuto, só quando a busca abre). */
async function carregarAchados() {
  if (Date.now() - achados.em < 60000) return achados.lista;
  const tem = (h) => $$('.side a[href]').some((a) => !a.hidden && a.getAttribute('href') === h);
  const pega = (h, url, faz) => (tem(h) ? api(url).then(faz).catch(() => []) : []);
  const l = await Promise.all([
    pega('#tvcorp/telas', '/api/tvcorp/rede', (r) => (r.devices || []).filter((d) => !d.revokedAt).map((d) => { const u = (r.offices || []).find((o) => o.id === d.officeId)?.name; return { g: 'Telas', t: d.name || `Tela #${d.id}`, d: u || '', faz: irE('#tvcorp/telas', `[data-tela="${d.id}"]`) }; })),
    pega('#rv-clientes', '/api/revenda/clientes', (r) => (r || []).map((c) => ({ g: 'Clientes', t: c.fantasia || c.name, d: c.municipio || '', faz: irE('#rv-clientes', `[data-cliente="${c.id}"]`) }))),
    pega('#tvcorp/midias', '/api/tvcorp/media', (r) => (Array.isArray(r) ? r : r.media || r.items || []).slice(0, 400).map((m) => ({ g: 'Mídias', t: m.title || m.name || `Mídia #${m.id}`, d: '', faz: () => { location.hash = '#tvcorp/midias'; } }))),
  ]);
  achados = { em: Date.now(), lista: l.flat() };
  return achados.lista;
}
/** Novo login ou troca de conta: a busca não pode mostrar o que era da outra. */
export const esquecerBusca = () => { achados = { em: 0, lista: [] }; };

export function abrirBusca() {
  if (!state.me || state.me.mustChange || $('#app').hidden || $('dialog.pal')) return;
  const fixos = [
    ...[...new Map($$('.side a[href]').filter((a) => !a.hidden).map((a) => [a.getAttribute('href'), a])).entries()].map(([href, a]) => ({ g: 'Ir para', t: texto(a), d: a.closest('.sec') ? $('.sec-nome', a.closest('.sec')).textContent : '', faz: () => { location.hash = href; } })),
    ...comandos().map((c) => ({ g: 'Ações', d: '', ...c, faz: c.faz || irE(c.ir, c.sel) })),
  ];
  let dados = []; let sel = 0; let res = [];
  const lista = el('div', { class: 'pal-lista', role: 'listbox', id: 'palLista', 'aria-label': 'Resultados' });
  const inp = el('input', { type: 'text', placeholder: 'Buscar telas, clientes, mídias e ações', 'aria-label': 'Buscar', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palLista', autocomplete: 'off', spellcheck: 'false' });
  const dlg = el('dialog', { class: 'pal', 'aria-label': 'Busca rápida' }, inp, lista);
  const rodar = (r) => { if (!r) return; dlg.close(); r.faz(); };
  const desenhar = () => {
    const q = semAcento(inp.value.trim()).split(/\s+/).filter(Boolean);
    const bate = (x) => { const s = semAcento(`${x.t} ${x.d} ${x.g}`); return q.every((p) => s.includes(p)); };
    // sem texto: as ações e as telas do menu; com texto: tudo, até 8 por grupo, o que começa igual primeiro
    const base = q.length ? [...fixos, ...dados].filter(bate) : fixos.filter((x) => x.g === 'Ações' || x.g === 'Ir para');
    const grupos = q.length ? ['Telas', 'Clientes', 'Ir para', 'Ações', 'Mídias'] : ['Ações', 'Ir para'];
    const comeca = (x) => (q.length && semAcento(x.t).startsWith(q[0]) ? 0 : 1);
    res = grupos.flatMap((g) => base.filter((x) => x.g === g).sort((a, b) => comeca(a) - comeca(b)).slice(0, q.length ? 8 : 40));
    sel = Math.max(0, Math.min(sel, res.length - 1));
    let g = '';
    lista.replaceChildren(...(res.length ? res.flatMap((r, i) => [
      r.g !== g ? el('div', { class: 'pal-g', text: (g = r.g) }) : null,
      el('div', { class: `pal-it${i === sel ? ' sel' : ''}`, role: 'option', id: `pal${i}`, 'aria-selected': String(i === sel), onclick: () => rodar(r) }, el('span', { text: r.t }), r.d ? el('small', { text: r.d }) : null),
    ]).filter(Boolean) : [el('div', { class: 'pal-nada', text: 'Nada encontrado' })]));
    inp.setAttribute('aria-activedescendant', res.length ? `pal${sel}` : '');
    $('.pal-it.sel', lista)?.scrollIntoView({ block: 'nearest' });
  };
  inp.addEventListener('input', () => { sel = 0; desenhar(); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : res.length - 1)) % Math.max(1, res.length); desenhar(); } else if (e.key === 'Enter') { e.preventDefault(); rodar(res[sel]); }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal(); desenhar(); inp.focus();
  carregarAchados().then((l) => { dados = l; if (dlg.open && inp.value.trim()) desenhar(); });
}

/** Liga tudo (uma vez, na carga da página). cmds(): as ações da busca, conforme a conta: [{ t, faz }] ou [{ t, ir, sel }]. */
export function ligarCasca({ cmds }) {
  comandos = cmds;
  montarMenu();
  let marcado = false;
  new MutationObserver(() => { if (marcado) return; marcado = true; queueMicrotask(() => { marcado = false; sincronizar(); }); }).observe($('main'), { childList: true, subtree: true });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k' && state.me && !$('#app').hidden) { e.preventDefault(); if ($('dialog.pal')) $('dialog.pal').close(); else abrirBusca(); }
  });
}

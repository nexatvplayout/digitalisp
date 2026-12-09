// O painel: os módulos Senhas (#senhas/<sub>) e Aviso geral (#avisos/<sub>) no menu lateral. Confere as regras do painel
// (só textContent, sem estilo pelo script, sem endereço de fora) nos arquivos novos e nos mexidos; que cada item do menu é
// um <a href="#…"> de verdade (abre em outra aba e volta nele ao recarregar), com data-view e data-sub; os endereços antigos
// que mudaram de lugar; e que cada sub-tela abre num DOM mínimo, com o servidor de mentira, sem "null"/"undefined" na tela.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const SENHAS = ['visao', 'rapido', 'filas', 'guiche', 'totem', 'tv', 'pedidos', 'salas', 'voz', 'relatorios', 'config'];
const AVISOS = ['enviar', 'ativos', 'historico', 'modelos'];
const MEXIDOS = [
  'public/admin/views/senhas.js', 'public/admin/views/avisos.js', 'public/admin/main.js', 'public/admin/views/prefeitura-fase3.js',
  'public/admin/views/prefeitura.js', 'public/admin/views/tvcorp.js', 'public/admin/views/tvcorp-rede.js', 'public/admin/views/tvcorp-unidades.js',
  'public/reparticao/guiche.js', 'public/admin/views/minhas-telas.js', 'public/admin/views/na-tv.js', 'public/admin/views/inicio.js',
];

test('regras do painel nos arquivos novos e nos mexidos: só textContent, sem estilo pelo script, sem endereço de fora', () => {
  for (const f of MEXIDOS) {
    const src = read(f);
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(src), `${f}: texto só por textContent`);
    assert.ok(!/\.style\b|setAttribute\('style'|\bstyle: [`'"]/.test(src), `${f}: nenhum estilo pelo script`);
    // (a exceção que já existia: o contorno do município, lido do IBGE pelo navegador no Painel da Prefeitura)
    const limpo = src.replace(/'http:\/\/www\.w3\.org\/2000\/svg'/g, '').replace(/`https:\/\/servicodados\.ibge\.gov\.br\/api\/v3\/malhas\/municipios\/[^`]*`/g, '');
    assert.ok(!/https?:\/\/[a-z]/i.test(limpo), `${f}: nenhum endereço de fora`);
    assert.ok(!/xplayout|playbox|harmonic/i.test(src), `${f}: nenhum concorrente`);
  }
  // os arquivos da TV Corporativa não falam com /api/prefeitura (o módulo Senhas escolhe o prefixo pela conta)
  for (const f of MEXIDOS.filter((x) => /views\/tvcorp/.test(x))) assert.ok(!/\/api\/prefeitura/.test(read(f)), `${f}: sem /api/prefeitura`);
  assert.match(read('public/admin/views/senhas.js'), /'\/api\/tvcorp\/rede'/);
});

test('menu lateral: todo item é <a href="#…">; Senhas e Aviso geral com o endereço de cada sub-tela', () => {
  const html = read('public/admin/index.html');
  const nav = html.slice(html.indexOf('<nav class="side"'), html.indexOf('</nav>', html.indexOf('<nav class="side"')));
  const links = nav.match(/<a\b[^>]*>/g) || [];
  assert.ok(links.length > 40, `os links do menu (${links.length})`);
  for (const a of links) {
    assert.match(a, /\shref="#[a-z-]+(\/[a-z-]+)?"/, `link do menu sem endereço próprio: ${a}`);
    assert.ok(!/onclick|javascript:/i.test(a), `link do menu que troca a tela por script: ${a}`);
    const [, href] = /href="#([^"]+)"/.exec(a); const [v, sub] = href.split('/');
    assert.match(a, new RegExp(`data-view="${v}"`), `data-view igual ao endereço: ${a}`);
    if (sub) assert.match(a, new RegExp(`data-sub="${sub}"`), `data-sub igual ao endereço: ${a}`);
  }
  // nenhum botão faz papel de item do menu (fora o Sair do rodapé)
  assert.deepEqual((nav.match(/<button\b[^>]*>/g) || []).map((b) => /id="([^"]+)"/.exec(b)?.[1]), ['logout']);
  for (const s of SENHAS) assert.match(nav, new RegExp(`<a href="#senhas/${s}" data-view="senhas" data-sub="${s}"[^>]*class="side-sub"`), `#senhas/${s}`);
  for (const s of AVISOS) assert.match(nav, new RegExp(`<a href="#avisos/${s}" data-view="avisos" data-sub="${s}"[^>]*class="side-sub"`), `#avisos/${s}`);
  assert.match(nav, /<div class="sep"[^>]*data-senhas[^>]*>Senhas<\/div>/);
  assert.match(nav, /<div class="sep"[^>]*data-avisos[^>]*>Aviso geral<\/div>/);
  assert.match(nav, /href="#senhas\/totem"[^>]*data-feature="totem"/, 'o Totem só com a função "totem" do plano');
  assert.match(nav, /href="#prefeitura\/alertas"[^>]*data-avisos[^>]*data-pref[^>]*>Alertas da prefeitura</, 'os alertas da prefeitura no Aviso geral (só com o modo)');
  // o que mudou de lugar saiu do menu antigo
  assert.ok(!/href="#prefeitura\/senhas"/.test(nav) && !/href="#tvcorp\/alertas"/.test(nav));
  assert.ok(html.includes('id="view-senhas"') && html.includes('id="snPanel"') && html.includes('id="view-avisos"') && html.includes('id="avPanel"'));
});

test('main.js: as telas novas, os endereços antigos redirecionados e a sub-tela padrão de cada módulo', () => {
  const src = read('public/admin/main.js');
  assert.match(src, /'prefeitura\/senhas': '#senhas\/visao'/);
  assert.match(src, /'tvcorp\/alertas': '#avisos\/enviar'/);
  assert.match(src, /location\.replace\(novo\)/, 'o redirecionamento não suja o histórico');
  assert.match(src, /senhas: 'visao'/); assert.match(src, /avisos: 'enviar'/);
  assert.match(src, /temSenhas = \(\) => \(temPrefeitura\(\) \|\| can\('tvcorp\.manage'\)\) && liberado\('senhas'\)/);
  assert.match(src, /temAvisos = \(\) => can\('tvcorp\.manage'\) && liberado\('alertas'\)/);
  assert.match(src, /temPrefeitura\(\) \? '\/api\/prefeitura' : '\/api\/tvcorp\/rede'/);
  // o menu só troca o endereço: nenhum clique nos links do menu é interceptado
  assert.ok(!/\.side[^\n]*addEventListener\('click'/.test(src) && !/preventDefault\(\);\s*location\.hash/.test(src));
  // as abas internas também são links de verdade
  assert.match(read('public/admin/views/prefeitura.js'), /el\('a', \{ class: `cg-tab[^\n]*href: `#prefeitura\/\$\{id\}`/);
  assert.match(read('public/admin/views/tvcorp.js'), /el\('a', \{\s*class: `cg-tab[^\n]*\n?[^\n]*href: `#tvcorp\/\$\{t\.id\}`/);
  // a janela "Chamada de senha" das unidades leva ao módulo
  assert.match(read('public/admin/views/tvcorp-unidades.js'), /href: `#senhas\/filas\/\$\{o\.id\}`, text: 'Abrir no módulo Senhas'/);
});

/* ------------------------------------------------------------------ DOM mínimo (o mesmo de test/tvcorp-painel.test.js) */
class Text { constructor(t) { this.data = String(t); this.nodeType = 3; this.parentNode = null; } get textContent() { return this.data; } set textContent(v) { this.data = String(v); } remove() { this.parentNode?._drop(this); } }
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.nodeType = 1; this.childNodes = []; this.attrs = {}; this.className = ''; this.listeners = {}; this.parentNode = null; this.dataset = {}; this.hidden = false; this.value = ''; this.checked = false; this.disabled = false; this.files = null; this.open = false; }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  get classList() { const n = this; const list = () => n.className.split(/\s+/).filter(Boolean); return { add: (...c) => { n.className = [...new Set([...list(), ...c])].join(' '); }, remove: (...c) => { n.className = list().filter((x) => !c.includes(x)).join(' '); }, toggle: (c, on) => { const has = list().includes(c); const want = on === undefined ? !has : Boolean(on); if (want && !has) n.className = [...list(), c].join(' '); if (!want && has) n.className = list().filter((x) => x !== c).join(' '); return want; }, contains: (c) => list().includes(c) }; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); if (k === 'value') this.value = String(v); if (k === 'checked') this.checked = true; if (k === 'hidden') this.hidden = true; if (k === 'disabled') this.disabled = true; }
  getAttribute(k) { return k === 'class' ? this.className : this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  removeEventListener() {}
  dispatch(t, ev = {}) { for (const fn of this.listeners[t] || []) fn({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev }); }
  _adopt(k) { const n = typeof k === 'string' ? new Text(k) : k; n.parentNode?._drop?.(n); n.parentNode = this; return n; }
  _drop(n) { this.childNodes = this.childNodes.filter((c) => c !== n); n.parentNode = null; }
  append(...k) { for (const x of k) this.childNodes.push(this._adopt(x)); }
  prepend(...k) { this.childNodes.unshift(...k.map((x) => this._adopt(x))); }
  replaceChildren(...k) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this.append(...k); }
  replaceWith(n) { const p = this.parentNode; if (!p) return; const i = p.childNodes.indexOf(this); p.childNodes[i] = p._adopt(n); this.parentNode = null; }
  remove() { this.parentNode?._drop(this); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === globalThis.document?.body; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(' '); }
  set textContent(v) { this.replaceChildren(new Text(v)); }
  showModal() { this.open = true; } close() { this.open = false; } focus() {} click() { this.dispatch('click'); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 160, height: 90 }; }
  closest() { return null; }
  all(pred) { const out = []; const walk = (n) => { if (n.nodeType === 1) { if (pred(n)) out.push(n); n.childNodes.forEach(walk); } }; walk(this); return out; }
  byClass(c) { return this.all((n) => n.className.split(/\s+/).includes(c)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) { if (sel.startsWith('#')) return this.all((n) => n.attrs.id === sel.slice(1)); if (/^\.[a-z0-9-]+$/i.test(sel)) return this.byClass(sel.slice(1)); return []; }
}
const body = new El('body');
globalThis.document = {
  body, hidden: false, activeElement: null,
  createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), createTextNode: (t) => new Text(t),
  querySelector: (s) => body.querySelector(s), querySelectorAll: (s) => body.querySelectorAll(s),
  addEventListener() {}, removeEventListener() {},
};
globalThis.window = globalThis;
globalThis.location = { hash: '', origin: 'http://localhost:3000' };
globalThis.dispatchEvent = () => true;
globalThis.confirm = () => true; globalThis.prompt = () => ''; globalThis.print = () => {};
URL.createObjectURL = () => 'blob:teste'; URL.revokeObjectURL = () => {};
const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) };
const mkSection = (id, panelId) => { const s = new El('section'); s.setAttribute('id', id); const p = new El('section'); p.setAttribute('id', panelId); s.append(p); body.append(s); return p; };
const snPanel = mkSection('view-senhas', 'snPanel');
const avPanel = mkSection('view-avisos', 'avPanel');
const BAD = /\bnull\b|\bundefined\b|\bNaN\b|\[object |Infinity|Invalid Date/;

/* ------------------------------------------------------------------ o servidor de mentira (a rede da TV corporativa) */
const agora = Date.now();
const SERVICES = [{ id: 1, name: 'Atendimento geral', prefix: 'A', priority: true, sort: 0, active: true }, { id: 2, name: 'Caixa', prefix: 'C', priority: false, sort: 1, active: true }];
const OVERVIEW = {
  serverTime: agora, enabled: true, config: { title: 'Atendimento', voice: true, showName: false, ratio: 2, print: true, risk: false },
  links: { totem: 'http://localhost:3000/reparticao/abc/totem', guiche: 'http://localhost:3000/reparticao/abc/guiche' }, totem: { on: true, at: agora }, guiche: { on: true, at: agora },
  services: SERVICES, waiting: [{ id: 7, code: 'A002', serviceId: 1, priority: 0, queuedAt: agora }], serving: [{ id: 5, code: 'A001', serviceId: 1, priority: 0, desk: 'Guichê 1', calledAt: agora - 60000 }],
  calls: [{ id: 1, ticket: 'A001', desk: 'Guichê 1', at: agora - 60000 }], orders: { preparing: 2, ready: 1 },
};
const ORDERS = { config: { title: 'Ficou pronto!', hint: 'Vá até o balcão e retire seu pedido. Bom apetite :)', message: '', seconds: 8 }, preparing: [{ id: 11, code: '37', at: agora }, { id: 12, code: '38', at: agora }], ready: [{ id: 10, code: '36', at: agora - 300000, readyAt: agora - 60000 }], done: [{ id: 9, code: '35', doneAt: agora - 120000 }] };
const chamadas = [];
function responder(url, method, body) {
  const p = new URL(url, 'http://localhost').pathname;
  if (method !== 'GET') {
    chamadas.push(`${method} ${p} ${JSON.stringify(body || {})}`);
    if (p.endsWith('/orders')) return { order: { id: 13, code: body?.code || '39', status: 'preparing', at: agora } };
    if (p.endsWith('/call')) return { ticket: { code: 'A002' }, call: { desk: body?.desk || '' } };
    if (p.endsWith('/alerts/preview')) return { total: 3, offices: 1, online: 2 };
    return { ok: true };
  }
  if (p === '/api/tvcorp/rede') return { serverTime: agora, offices: [{ id: 1, name: 'Recepção Centro', modules: { senha: true } }, { id: 2, name: 'Fábrica', modules: {} }], groups: [], devices: [], keys: [] };
  if (p === '/api/tvcorp') return { serverTime: agora };
  if (p === '/api/tvcorp/rede/alerts') return { active: [{ id: 3, title: 'Simulado', text: 'Treino', level: 'warn', scope: { kind: 'city' }, startsAt: agora, until: agora + 600000, delivered: 2, createdBy: 'gestor' }], history: [] };
  if (/\/offices\/1\/queue$/.test(p)) return OVERVIEW;
  if (/\/queue\/orders$/.test(p)) return ORDERS;
  if (/\/queue\/rooms$/.test(p)) return { rooms: [], groups: [], services: SERVICES, upa: { flow: [], follow: false } };
  if (/\/queue\/panic$/.test(p)) return { panic: [] };
  if (/\/queue\/report$/.test(p)) return { from: '2026-12-01', to: '2026-12-01', keepDays: 90, totals: { issued: 4, served: 2, noshow: 1 }, rows: [{ day: '2026-12-01', office: 'Recepção Centro', service: 'Atendimento geral', prefix: 'A', issued: 4, priority: 1, served: 2, noshow: 1, avgWaitMin: 4.5, avgServiceMin: 3 }] };
  return {};
}
globalThis.fetch = async (url, opts = {}) => {
  const body = opts.body ? JSON.parse(opts.body) : null;
  const data = responder(url, opts.method || 'GET', body);
  return { ok: true, status: 200, json: async () => structuredClone(data), blob: async () => ({}) };
};

const lib = await import('../public/admin/lib.js');
lib.state.me = { permissions: ['tvcorp.manage'], planFeatures: { tvcorp: true } };
const senhas = (await import('../public/admin/views/senhas.js'));
const avisos = (await import('../public/admin/views/avisos.js'));
const texto = (n) => n.textContent;
const semErro = (label, n) => {
  const t = texto(n);
  assert.ok(!/Não deu para abrir/.test(t), `${label}: ${t.slice(t.indexOf('Não deu'), t.indexOf('Não deu') + 200)}`);
  assert.ok(!BAD.test(t), `${label}: "${t.match(BAD)?.[0]}" em ${t.slice(Math.max(0, t.search(BAD) - 80), t.search(BAD) + 40)}`);
  assert.ok(t.length > 30 && !/^\s*Carregando…\s*$/.test(t), `${label}: a tela desenhou (${t.slice(0, 80)})`);
};
// nada fica rodando depois dos testes (as voltas de 8 s do Senhas e a contagem do alerta em vigor)
after(() => { senhas.default.leave(); avisos.default.leave(); });

test('módulo Senhas: as sub-telas são as do menu e cada uma abre sem nada escrito errado', async () => {
  assert.deepEqual([...senhas.SUBS], SENHAS);
  assert.deepEqual([...avisos.SUBS], AVISOS);
  for (const s of SENHAS) {
    await senhas.default.load(s, { prefix: '/api/tvcorp/rede', unidade: null, totem: true });
    semErro(`senhas/${s}`, snPanel);
    senhas.default.leave();
  }
  // a unidade do endereço (#senhas/<sub>/<id>) fica lembrada
  await senhas.default.load('filas', { prefix: '/api/tvcorp/rede', unidade: '1' });
  assert.equal(memory.get('disp.senhas.unidade'), '1');
  assert.match(texto(snPanel), /Recepção Centro/);
  assert.match(texto(snPanel), /Atendimento geral/);
  senhas.default.leave();
  // sem o totem no plano, a sub-tela explica
  await senhas.default.load('totem', { prefix: '/api/tvcorp/rede', totem: false });
  assert.match(texto(snPanel), /O totem não está no plano/);
  senhas.default.leave();
});

test('Senhas: a visão geral soma o dia; o guichê chama a próxima; os pedidos andam de preparando a entregue', async () => {
  await senhas.default.load('visao', { prefix: '/api/tvcorp/rede' });
  const v = texto(snPanel);
  assert.match(v, /senhas emitidas hoje/); assert.match(v, /4,5 min/); assert.match(v, /2 preparando · 1 pronto/);
  assert.ok(snPanel.all((n) => n.tagName === 'A' && n.attrs.href === '#senhas/guiche/1').length, 'o atalho para atender na unidade');
  senhas.default.leave();

  await senhas.default.load('guiche', { prefix: '/api/tvcorp/rede' });
  const desk = snPanel.all((n) => n.attrs['aria-label'] === 'Nome do guichê')[0];
  desk.value = 'Guichê 4';
  chamadas.length = 0;
  await snPanel.all((n) => n.tagName === 'BUTTON' && n.textContent === 'Chamar próxima')[0].listeners.click[0]();
  assert.ok(chamadas.some((c) => /POST \/api\/tvcorp\/rede\/offices\/1\/queue\/call .*"desk":"Guichê 4"/.test(c)), chamadas.join('\n'));
  assert.match(texto(snPanel), /A001/); assert.match(texto(snPanel), /Finalizar/);
  senhas.default.leave();

  await senhas.default.load('pedidos', { prefix: '/api/tvcorp/rede' });
  const p = texto(snPanel);
  for (const x of ['Novo pedido', 'Preparando (2)', 'Pronto (1)', '37', '36', 'Entregue', 'Voltar', 'Textos do cartão e da faixa']) assert.ok(p.includes(x), x);
  assert.ok(snPanel.all((n) => n.tagName === 'INPUT' && n.value === 'Ficou pronto!').length, 'o título do cartão, editável');
  chamadas.length = 0;
  const clicar = async (rotulo) => { const b = snPanel.all((n) => n.tagName === 'BUTTON' && n.textContent === rotulo)[0]; assert.ok(b, rotulo); await b.listeners.click[0](); };
  await clicar('+ Novo pedido (número automático)');
  await clicar('Pronto');
  await clicar('Entregue');
  await clicar('Voltar');
  assert.deepEqual(chamadas.map((c) => c.split(' ').slice(0, 2).join(' ')), [
    'POST /api/tvcorp/rede/offices/1/queue/orders', 'POST /api/tvcorp/rede/offices/1/queue/orders/11/ready',
    'POST /api/tvcorp/rede/offices/1/queue/orders/10/done', 'POST /api/tvcorp/rede/offices/1/queue/orders/10/back']);
  senhas.default.leave();
});

test('Senhas sem o modo prefeitura: o relatório fala em "Unidade" (nunca "Repartição"); o modelo Lanchonete monta o modo Pedidos', async () => {
  await senhas.default.load('relatorios', { prefix: '/api/tvcorp/rede' });
  const r = texto(snPanel);
  assert.match(r, /\bUnidade\b/); assert.match(r, /Todas as unidades/); assert.ok(!/Repartição|repartições/.test(r), r.slice(0, 300));
  assert.ok(snPanel.all((n) => n.attrs['aria-label'] === 'Unidade').length, 'o seletor da unidade');
  senhas.default.leave();

  await senhas.default.load('rapido', { prefix: '/api/tvcorp/rede' });
  const lan = snPanel.all((n) => n.tagName === 'BUTTON' && /\bLanchonete\b/.test(n.textContent) && /painel Pedidos na TV/.test(n.textContent))[0];
  assert.ok(lan, 'o botão do modelo Lanchonete');
  chamadas.length = 0;
  await lan.listeners.click[0]();
  const feitas = chamadas.join('\n');
  assert.match(feitas, /POST \/api\/tvcorp\/rede\/offices\/1\/queue\/services \{"name":"Pedidos","prefix":"P","priority":false\}/);
  assert.match(feitas, /PUT \/api\/tvcorp\/rede\/offices\/1\/queue\/config \{"title":"Pedidos"[^\n]*"voice":true/);
  assert.match(feitas, /PUT \/api\/tvcorp\/rede\/offices\/1\/queue\/orders\/config \{"title":"Ficou pronto!"[^\n]*"seconds":8\}/);
  assert.match(feitas, /PATCH \/api\/tvcorp\/rede\/offices\/1 \{"config":\{"layout":"queue-pedidos"\}\}/);
  // os outros modelos seguem sem mexer no layout nem nos pedidos
  chamadas.length = 0;
  await snPanel.all((n) => n.tagName === 'BUTTON' && /Lotérica/.test(n.textContent))[0].listeners.click[0]();
  assert.ok(!chamadas.some((c) => /orders\/config|PATCH \/api\/tvcorp\/rede\/offices\/1 /.test(c)), chamadas.join('\n'));
  senhas.default.leave();
});

test('módulo Aviso geral: cada sub-tela abre e o modelo pronto preenche o formulário', async () => {
  for (const s of AVISOS) {
    await avisos.default.load(s);
    semErro(`avisos/${s}`, avPanel);
    avisos.default.leave();
  }
  assert.ok(avisos.MODELOS.length >= 6);
  for (const k of ['evacuacao', 'simulado', 'energia', 'reuniao', 'chuva', 'sistema']) assert.ok(avisos.MODELOS.some((m) => m.key === k), k);
  await avisos.default.load('modelos');
  assert.ok(avPanel.all((n) => n.tagName === 'A' && n.attrs.href === '#avisos/enviar/evacuacao').length, 'o modelo é um link (abre em outra aba)');
  await avisos.default.load('enviar', 'evacuacao');
  const titulo = avPanel.all((n) => n.tagName === 'INPUT' && n.attrs.placeholder === 'Ex.: Simulado de evacuação')[0];
  assert.equal(titulo?.value, 'EVACUAÇÃO: saia agora');
  await avisos.default.load('ativos');
  assert.match(texto(avPanel), /Em vigor/); assert.match(texto(avPanel), /Encerrar/); assert.ok(!/Novo alerta em tela cheia/.test(texto(avPanel)));
  avisos.default.leave();
});

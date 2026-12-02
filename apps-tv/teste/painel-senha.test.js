'use strict';
/*
 * O painel de senha em tela cheia nas TVs Samsung/LG (01/12): os mesmos 14 layouts de senha do app Android (o queue de sempre
 * e os do §15, entre eles queue-pedidos, queue-clinica e queue-classica), desenhados pelo tvPreview da prévia do painel com a
 * fila de verdade (GET /api/telas/queue). Confere a leitura da configuração, o que vai para o desenho (sem nada de exemplo),
 * os cartões "pronto" dos pedidos (um de cada vez), a voz da chamada e o desenho de cada layout num DOM mínimo.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const N = require('../comum/js/nucleo.js');

const CFG = {
  layout: 'queue-pedidos', device: { name: 'TV do balcão', office: 'Lanchonete Centro' },
  queue: { enabled: true, voice: true, title: 'Pedidos', showName: false, pair: [7, 3, 3, 0, 9], orders: { title: 'Saiu!', hint: 'Retire no balcão', message: 'Combo do dia', seconds: 99 } },
  callSound: { mode: null, volume: 100 }, theme: { color: '#B91C1C', mode: 'dark' }, ticker: { items: ['Aviso 1'] }
};

test('as chaves dos layouts de senha são as do painel e do Android (telas-tipos.js QUEUE_LAYOUT_KEYS)', async () => {
  const TT = await import(pathToFileURL(path.join(__dirname, '..', '..', 'public', 'shared', 'telas-tipos.js')).href);
  assert.deepStrictEqual(N.LAYOUTS_SENHA, TT.QUEUE_LAYOUT_KEYS);
  assert.ok(N.LAYOUTS_SENHA.includes('queue-pedidos') && N.LAYOUTS_SENHA.includes('queue-clinica') && N.LAYOUTS_SENHA.includes('queue-classica'));
});

test('configuração: layout, nome da unidade, a chamada de senha (com os textos dos pedidos) e o som da chamada', () => {
  const p = N.lerConfig(CFG);
  assert.strictEqual(p.layout, 'queue-pedidos');
  assert.strictEqual(p.escritorio, 'Lanchonete Centro');
  assert.deepStrictEqual(p.fila.par, [7, 3], 'até 2 ids válidos, sem repetir');
  assert.deepStrictEqual(p.fila.pedidos, { title: 'Saiu!', hint: 'Retire no balcão', message: 'Combo do dia', seconds: 30 }, 'segundos de 3 a 30');
  assert.strictEqual(N.painelSenha(p), 'queue-pedidos');
  assert.strictEqual(p.tema.color, '#b91c1c');
  // sem a senha ligada ou com outro layout: sem painel
  assert.strictEqual(N.painelSenha(N.lerConfig(Object.assign({}, CFG, { queue: { enabled: false } }))), null);
  assert.strictEqual(N.painelSenha(N.lerConfig(Object.assign({}, CFG, { layout: 'full' }))), null);
  assert.strictEqual(N.painelSenha(N.lerConfig(Object.assign({}, CFG, { layout: 'queue-x' }))), null);
  assert.strictEqual(N.lerConfig({}).layout, 'full');
  assert.strictEqual(N.lerConfig({}).fila, null);
  assert.deepStrictEqual(N.lerFila({ enabled: true }).pedidos, { title: 'Ficou pronto!', hint: 'Vá até o balcão e retire seu pedido. Bom apetite :)', message: '', seconds: 8 });
});

test('som da chamada: o modo do painel; com o campo e sem modo, bipe e voz; servidor antigo, pela voz da senha', () => {
  const som = (cs, voz) => N.somChamada(N.lerConfig({ callSound: cs, queue: { enabled: true, voice: voz } }));
  assert.deepStrictEqual(som({ mode: 'beep' }, true), { bipe: true, voz: false });
  assert.deepStrictEqual(som({ mode: 'voice' }, false), { bipe: false, voz: true });
  assert.deepStrictEqual(som({ mode: 'both' }, false), { bipe: true, voz: true });
  assert.deepStrictEqual(som({ mode: null }, false), { bipe: true, voz: true });
  assert.deepStrictEqual(som(undefined, true), { bipe: true, voz: true });
  assert.deepStrictEqual(som(undefined, false), { bipe: true, voz: false });
});

const ESTADO = {
  current: { id: 9, ticket: 'A012', desk: 'Consultório 3', at: Date.UTC(2026, 11, 1, 13, 5), risk: 'Amarelo', service: 'Exames', priority: true },
  last: [{ id: 9, ticket: 'A012', desk: 'Consultório 3', at: 1 }, { id: 8, ticket: 'A011', desk: 'Guichê 1', at: Date.UTC(2026, 11, 1, 13, 1) }, { ticket: '' }],
  serving: [{ id: 9, ticket: 'A012', desk: 'Consultório 3' }, { id: 7, ticket: 'A010', desk: 'Guichê 2', risk: 'verde' }],
  waiting: { total: 5, byRisk: { amarelo: 2, verde: 3 } },
  byService: [
    { id: 1, name: 'Geral', color: '#2563EB', current: { id: 8, ticket: 'A011', desk: 'Guichê 1', at: 5 } },
    { id: 3, name: 'Exames', color: 'roxo', current: { id: 9, ticket: 'A012', desk: 'Consultório 3', at: 9 } },
    { id: 7, name: 'Vacina', current: null }
  ],
  orders: { preparing: [{ id: 21, code: '41' }, { id: 22, code: 'b-2' }, { id: 23, code: '43' }, { id: 21, code: '41' }], ready: [{ id: 20, code: '40', at: 9 }, { id: 19, code: '39', at: 5 }] }
};

test('o que vai para o desenho: a fila de verdade, sem nada de exemplo', () => {
  const p = N.lerConfig(CFG);
  const d = N.dadosPainel(p, ESTADO, { relogio: '10:05', data: 'terça-feira, 1 de dezembro', cartao: '40', logo: 'blob:logo' });
  assert.strictEqual(d.layout, 'queue-pedidos');
  assert.strictEqual(d.office, 'Lanchonete Centro');
  assert.deepStrictEqual(d.theme, { color: '#b91c1c', mode: 'dark' });
  assert.deepStrictEqual(d.queue.now, ['A012', 'Consultório 3']);
  assert.strictEqual(d.queue.nowRisk, 'amarelo'); assert.strictEqual(d.queue.nowPrio, true); assert.strictEqual(d.queue.nowService, 'Exames');
  assert.deepStrictEqual(d.queue.rows.map((r) => r.ticket), ['A011'], 'sem a atual e sem a inválida');
  assert.deepStrictEqual(d.queue.serving.map((r) => r.ticket), ['A010']);
  assert.deepStrictEqual(d.queue.risk, { amarelo: 2, verde: 3 }); assert.strictEqual(d.queue.waiting, 5);
  assert.deepStrictEqual(d.queue.orders, { preparing: ['41', '43'], ready: ['40', '39'], title: 'Saiu!', hint: 'Retire no balcão', message: 'Combo do dia' });
  assert.strictEqual(d.queue.readyCard, '40'); assert.strictEqual(d.logo, 'blob:logo'); assert.strictEqual(d.clock, '10:05');
  assert.deepStrictEqual(d.queue.services.map((s) => [s.name, s.ticket, s.color, s.hot]), [['Geral', 'A011', '#2563eb', false], ['Exames', 'A012', '#16a34a', true], ['Vacina', '', '#d97706', false]]);
  // sem fila nenhuma: a senha "—" e as listas vazias (a prévia do painel enche de exemplo o que vier faltando)
  const v = N.dadosPainel(p, null, {});
  assert.deepStrictEqual(v.queue.now, ['—', '']);
  assert.deepStrictEqual([v.queue.rows, v.queue.services, v.queue.orders.preparing, v.queue.orders.ready], [[], [], [], []]);
  // queue-duo: as duas filas escolhidas no painel (pair), na ordem; queue-grid: até 8, as de chamada mais recente
  const duo = N.dadosPainel(Object.assign({}, p, { layout: 'queue-duo' }), ESTADO, {});
  assert.deepStrictEqual(duo.queue.services.map((s) => s.name), ['Vacina', 'Exames']);
  const muitas = { byService: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: 'F' + i, current: { id: 100 + i, ticket: 'X' + i, at: i === 0 ? 1 : 100 + i } })) };
  const grade = N.dadosPainel(Object.assign({}, p, { layout: 'queue-grid' }), muitas, {});
  assert.strictEqual(grade.queue.services.length, 8);
  assert.ok(!grade.queue.services.some((s) => s.name === 'F0'), 'a fila parada há mais tempo sai');
  // a tela em pé: o painel de sempre (como o Android)
  assert.strictEqual(N.dadosPainel(p, ESTADO, { emPe: true }).layout, 'queue');
});

test('pedidos prontos: só os novos desde a leitura anterior; cartões um de cada vez, pelos segundos do painel', () => {
  const st = (ready) => ({ orders: { preparing: [], ready: ready.map((id) => ({ id: id, code: String(id) })) } });
  const a = N.novosProntos(null, st([2, 1]));
  assert.deepStrictEqual(a, { ids: [2, 1], novos: [], sairam: [] }, 'a 1ª leitura não vira cartão');
  const b = N.novosProntos(a.ids, st([4, 3, 2]));
  assert.deepStrictEqual(b.novos.map((x) => x.id), [3, 4], 'o mais antigo primeiro');
  assert.deepStrictEqual(b.sairam, [1]);
  const c = N.cartoesProntos(8);
  assert.strictEqual(c.por({ id: 3, code: '3' }, 0), true);
  assert.strictEqual(c.por({ id: 4, code: '4' }, 10), false, 'espera o da tela');
  assert.strictEqual(c.por({ id: 3, code: '3' }, 20), false, 'o mesmo pedido não entra de novo');
  assert.strictEqual(c.atual().id, 3); assert.strictEqual(c.ate(), 8000); assert.strictEqual(c.esperando(), 1);
  assert.strictEqual(c.avancar(7999), false);
  assert.strictEqual(c.avancar(8000), true); assert.strictEqual(c.atual().id, 4);
  c.definirSegundos(99);
  assert.strictEqual(c.por({ id: 5, code: '5' }, 9000), false);
  c.tirar(5);
  assert.strictEqual(c.avancar(16000), true); assert.strictEqual(c.atual(), null, 'o que voltou ao preparo não aparece');
  assert.strictEqual(c.por({ id: 6, code: '6' }, 20000), true); assert.strictEqual(c.ate(), 50000, 'no máximo 30 s');
});

test('a voz: a senha letra por letra e o local por extenso; o pedido pronto', () => {
  assert.strictEqual(N.falaSenha({ ticket: 'P012', desk: 'Guichê 3' }), 'Senha pê zero um dois, guichê três');
  assert.strictEqual(N.falaSenha({ ticket: 'A1', desk: 'Consultório 12', name: 'Ana S.' }, true), 'Ana S., consultório doze');
  assert.strictEqual(N.falaSenha({ ticket: 'B7', desk: '' }), 'Senha bê sete');
  assert.strictEqual(N.falaPedido('36'), 'Pedido trinta e seis pronto');
  assert.strictEqual(N.falaPedido('7'), 'Pedido sete pronto');
  assert.strictEqual(N.falaPedido('120'), 'Pedido um dois zero pronto');
  assert.strictEqual(N.falaPedido('A12'), 'Pedido á um dois pronto');
});

/* ------------------------------------------------------------------ o desenho de cada layout (a prévia gerada, num DOM mínimo) */
class No {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.attrs = {}; this.className = ''; this.nodeType = 1; }
  appendChild(k) { this.childNodes.push(k); return k; }
  append() { for (let i = 0; i < arguments.length; i++) { const x = arguments[i]; this.childNodes.push(typeof x === 'string' ? new Texto(x) : x); } }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  get classList() { const n = this; const l = () => n.className.split(' ').filter(Boolean); return { add: function () { n.className = Array.from(new Set(l().concat(Array.from(arguments)))).join(' '); }, contains: (c) => l().includes(c) }; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(' '); }
  todos(cls) { const out = []; const ir = (n) => { if (n.nodeType === 1 && n.className.split(' ').includes(cls)) out.push(n); (n.childNodes || []).forEach(ir); }; ir(this); return out; }
}
class Texto { constructor(t) { this.data = String(t); this.nodeType = 3; } get textContent() { return this.data; } }

let P = null;
try {
  require('../scripts/previa.js').gerar({ seNecessario: true });
  const ctx = { console: console, Element: No, Document: No, DocumentFragment: No, Node: No };
  ctx.document = { createElement: (t) => new No(t), createTextNode: (t) => new Texto(t), createElementNS: (_, t) => new No(t), createDocumentFragment: () => new No('#frag') };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(require('../scripts/previa.js').SAIDA_JS, 'utf8') + '\nself.P = TelasPrevia;', ctx);
  P = ctx.P;
} catch (e) { P = null; }

test('cada um dos 14 layouts de senha desenha a fila de verdade (o vídeo onde o layout tem conteúdo)', { skip: !P && 'esbuild-wasm não instalado' }, async () => {
  const TT = await import(pathToFileURL(path.join(__dirname, '..', '..', 'public', 'shared', 'telas-tipos.js')).href);
  const p = N.lerConfig(CFG);
  for (const k of N.LAYOUTS_SENHA) {
    const n = P.tvPreview(N.dadosPainel(Object.assign({}, p, { layout: k }), ESTADO, { relogio: '10:05', data: 'terça-feira' }));
    assert.ok(n.className.includes('l-' + k), k);
    const t = n.textContent;
    if (k === 'queue-pedidos') {
      assert.ok(t.includes('PREPARANDO') && t.includes('PRONTO') && t.includes('41') && t.includes('43') && t.includes('Combo do dia'), k);
      assert.ok(!/\b(44|45|46)\b/.test(t), 'sem os pedidos de exemplo da prévia');
    } else if (k === 'queue-duo' || k === 'queue-grid') assert.ok(t.includes('Exames'), k);
    else assert.ok(t.includes('A012'), k + ': a senha atual');
    const comVideo = k === 'queue' || TT.LAYOUTS.find((l) => l.key === k).video;
    assert.strictEqual(n.todos('vid').length > 0, comVideo, k + ': a área do conteúdo');
  }
  // os três novos: a clínica (as últimas chamadas e o guichê em número), a clássica vermelha e o cartão do pedido pronto
  const cli = P.tvPreview(N.dadosPainel(Object.assign({}, p, { layout: 'queue-clinica' }), ESTADO, {}));
  assert.ok(cli.textContent.includes('ÚLTIMAS CHAMADAS') && cli.textContent.includes('CONSULTÓRIO') && cli.textContent.includes('A011'));
  const cls = P.tvPreview(N.dadosPainel(Object.assign({}, p, { layout: 'queue-classica' }), ESTADO, {}));
  assert.ok(cls.classList.contains('th-vermelho'), 'a cor "Vermelho"');
  const card = P.tvPreview(N.dadosPainel(p, ESTADO, { cartao: '40' }));
  assert.strictEqual(card.todos('qcard').length, 1);
  assert.ok(card.textContent.includes('Saiu!') && card.textContent.includes('Retire no balcão'));
  assert.strictEqual(P.tvPreview(N.dadosPainel(p, ESTADO, {})).todos('qcard').length, 0);
});

test('o CSS dos painéis vai junto no previa.css, com a grade e sem o gap solto', { skip: !P && 'esbuild-wasm não instalado' }, () => {
  const { converterCss, SAIDA_CSS } = require('../scripts/previa.js');
  const css = fs.readFileSync(SAIDA_CSS, 'utf8');
  for (const k of ['queue-pedidos', 'queue-clinica', 'queue-classica']) assert.ok(css.includes('.tv-previa.l-' + k), k);
  assert.ok(/\.tv-previa\.l-queue-pedidos \{[^}]*grid-template-columns: 55% 1fr/.test(css));
  assert.ok(!/-calc\(/.test(css), 'o negativo vira calc(-N * …)');
  const r = converterCss('.g { display: grid; gap: 1cqw 2cqw; row-gap: 3px; } .f { display: flex; gap: 1cqw; left: -1.2cqw; }', { grade: true });
  assert.match(r.css, /\.g \{ display: grid; grid-gap: calc\(1 \* var\(--cqw\)\) calc\(2 \* var\(--cqw\)\); grid-row-gap: 3px; \}/);
  assert.match(r.css, /\.f > \* \+ \* \{ margin-left: calc\(1 \* var\(--cqw\)\) !important; \}/);
  assert.match(r.css, /left: calc\(-1\.2 \* var\(--cqw\)\)/);
  // o app de TV: o painel usa o desenho da prévia e a zona de vídeo de verdade
  const tela = fs.readFileSync(path.join(__dirname, '..', 'comum', 'js', 'tela.js'), 'utf8');
  assert.ok(/TelasPrevia\.tvPreview\(cfg\)/.test(tela) && /zonaVideo\(p\.zona, p\.prog, p\.ret\)/.test(tela));
});

test('mostrar o nome: com a opção ligada, o nome de quem foi chamado aparece escrito embaixo da senha em todos os layouts com senha', { skip: !P && 'esbuild-wasm não instalado' }, () => {
  const comNome = Object.assign({}, ESTADO, { current: Object.assign({}, ESTADO.current, { name: 'Maria S.' }) });
  const ligado = N.lerConfig(Object.assign({}, CFG, { queue: Object.assign({}, CFG.queue, { showName: true }) }));
  const desligado = N.lerConfig(CFG);
  assert.strictEqual(N.dadosPainel(ligado, comNome, {}).queue.nowName, 'Maria S.');
  assert.strictEqual(N.dadosPainel(desligado, comNome, {}).queue.nowName, '', 'desligado: o nome não vai para a tela');
  for (const k of N.LAYOUTS_SENHA) {
    if (k === 'queue-pedidos' || k === 'queue-duo' || k === 'queue-grid') continue; // pedidos e filas lado a lado não têm a senha atual
    const n = P.tvPreview(N.dadosPainel(Object.assign({}, ligado, { layout: k }), comNome, {}));
    assert.ok(n.textContent.includes('Maria S.'), k + ': o nome na tela');
    assert.ok(n.textContent.includes('A012'), k + ': a senha continua');
  }
  assert.ok(!P.tvPreview(N.dadosPainel(Object.assign({}, desligado, { layout: 'queue-big' }), comNome, {})).textContent.includes('Maria'));
});

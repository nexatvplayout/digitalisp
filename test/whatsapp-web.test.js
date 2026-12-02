// Avisos pelo WhatsApp Web (public/shared/whatsapp.js e o botão em public/admin/whatsapp.js): o número no formato
// internacional do Brasil (55 + DDD + número), a mensagem codificada no link, as mensagens prontas (tela fora do ar e
// cobrança) e o botão: link noutra aba com rel=noopener, ou desabilitado com a dica quando falta o número.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const W = await import('../public/shared/whatsapp.js');

test('o número: 55 + DDD + número, só dígitos', () => {
  const casos = [
    ['(21) 99908-9151', '5521999089151'], ['21999089151', '5521999089151'], ['21 3333-4444', '552133334444'],
    ['+55 (21) 99908-9151', '5521999089151'], ['55 21 99908-9151', '5521999089151'], ['5521999089151', '5521999089151'],
    ['021 99908-9151', '5521999089151'], ['0 21 3333-4444', '552133334444'],
    ['55 99999-0000', '5555999990000'], // DDD 55 (RS), sem o 55 do país
    ['+1 212 555 1234', '12125551234'], // outro país, com +
    ['tel:+55 21 99908-9151', '5521999089151'],
  ];
  for (const [v, n] of casos) assert.equal(W.numeroWhatsapp(v), n, v);
  for (const v of ['', null, undefined, '123', '9999-0000', 'contato@loja.com.br', 'ligar para 21 99999-0000', '00 99999-0000', '+55 0 99999-0000', '1'.repeat(16)]) {
    assert.equal(W.numeroWhatsapp(v), null, String(v));
  }
  assert.equal(W.primeiroWhatsapp('', 'dono@x.com', '(21) 3333-4444', '21999990000'), '552133334444', 'o primeiro válido');
  assert.equal(W.primeiroWhatsapp(null, ''), null);
});

test('o link: o endereço do WhatsApp com a mensagem codificada', () => {
  assert.equal(W.WA_BASE, 'https://wa.me/');
  assert.equal(W.linkWhatsapp('(21) 99908-9151'), 'https://wa.me/5521999089151', 'sem texto: a conversa em branco');
  const msg = 'Olá, Ana & cia! A tela #2 (Loja 1/Centro) está 100% fora? Ver: https://x.test/a?b=1 — Provedor';
  const url = W.linkWhatsapp('21999089151', msg);
  assert.ok(url.startsWith('https://wa.me/5521999089151?text='));
  const q = url.split('?text=')[1];
  assert.ok(!/[\s&#?]/.test(q), 'sem espaço, & , # ou ? cru na mensagem');
  assert.equal(decodeURIComponent(q), msg, 'volta igual (acentos e travessão)');
  assert.equal(new URL(url).searchParams.get('text'), msg);
  assert.equal(W.linkWhatsapp('contato@x.com', 'oi'), null);
  assert.equal(W.linkWhatsapp('', 'oi'), null);
});

test('as mensagens prontas', () => {
  const desde = new Date(2026, 11, 2, 14, 5).getTime();
  assert.equal(W.mensagemTelaFora({ nome: 'Ana', tela: 'Recepção', unidade: 'Loja Centro', desde, assinatura: 'Provedor X' }),
    'Olá, Ana! A tela Recepção (Loja Centro) está sem sinal desde 02/12 às 14:05. Pode conferir se a TV e o aparelho estão ligados e na internet? — Provedor X');
  assert.equal(W.mensagemTelaFora({ tela: 'Balcão' }), 'Olá! A tela Balcão ainda não deu sinal. Pode conferir se a TV e o aparelho estão ligados e na internet?');
  assert.equal(W.mensagemCobranca({ nome: 'Lanchonete Teste', descricao: 'Mensalidade 2026-12', valorCents: 123450, vencimento: '2026-12-10', assinatura: 'Provedor X' }),
    'Olá, Lanchonete Teste! Lembrete: Mensalidade 2026-12, no valor de R$ 1.234,50, vence em 10/12/2026. Se já pagou, desconsidere. — Provedor X');
  assert.equal(W.mensagemCobranca({ nome: 'Ana', descricao: 'Instalação', valorCents: 9990, vencimento: '2026-11-05', vencida: true, link: 'https://pagar.test/f/1' }),
    'Olá, Ana! Consta em aberto: Instalação, no valor de R$ 99,90, venceu em 05/11/2026. Para pagar: https://pagar.test/f/1 Se já pagou, desconsidere.');
  for (const m of [W.mensagemTelaFora({}), W.mensagemCobranca({})]) assert.ok(!/undefined|null|NaN/.test(m), m);
});

test('o botão: link noutra aba (noopener) ou desabilitado com a dica', async () => {
  // DOM mínimo para o el() do painel
  class N {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.attrs = {}; this.kids = []; this.className = ''; this.textContent = ''; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener() {}
    append(...k) { this.kids.push(...k); }
    prepend(...k) { this.kids.unshift(...k); }
  }
  globalThis.document ??= { createElement: (t) => new N(t), querySelectorAll: () => [] };
  const B = await import('../public/admin/whatsapp.js');
  const a = B.botaoWhatsapp({ numero: '(21) 99908-9151', texto: 'Olá!' });
  assert.equal(a.tagName, 'A');
  assert.equal(a.getAttribute('href'), 'https://wa.me/5521999089151?text=Ol%C3%A1!');
  assert.equal(a.getAttribute('target'), '_blank');
  assert.equal(a.getAttribute('rel'), 'noopener');
  assert.equal(a.textContent, 'Avisar no WhatsApp');
  const b = B.botaoWhatsapp({ numero: '', texto: 'Olá!', rotulo: 'Cobrar no WhatsApp' });
  assert.equal(b.tagName, 'BUTTON');
  assert.equal(b.getAttribute('disabled'), '');
  assert.equal(b.getAttribute('title'), 'Cadastre o WhatsApp do cliente');
  assert.equal(b.getAttribute('href'), null);
  assert.equal(b.textContent, 'Cobrar no WhatsApp');
});

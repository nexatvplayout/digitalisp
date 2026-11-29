'use strict';
// Girar a tela (o mesmo do app Android: core/ScreenTurn) e a legenda traduzida do guia do canal (core/GuideCaptions).
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../comum/js/nucleo.js');
const L = require('../comum/js/legenda.js');

// ---------------------------------------------------------------- girar a tela

test('o giro: automático só gira o layout em pé numa TV deitada; o fixo vale para qualquer layout', () => {
  const A = N.GIRO_AUTO;
  assert.equal(N.anguloGiro(A, 90, true, false), 90);
  assert.equal(N.anguloGiro(A, 270, true, false), 270);
  assert.equal(N.anguloGiro(A, 90, false, false), 0);
  assert.equal(N.anguloGiro(A, 90, true, true), 0); // a saída da TV já é em pé
  for (const g of [0, 90, 180, 270]) {
    assert.equal(N.anguloGiro(g, 90, false, false), g);
    assert.equal(N.anguloGiro(g, 90, true, false), g);
  }
  assert.equal(N.anguloGiro(45, 90, true, false), 90, 'valor estranho = automático');
  assert.equal(N.anguloGiro(undefined, 90, false, false), 0);
});

test('o giro guardado e a ordem do ajuste', () => {
  assert.equal(N.limparGiro(null), N.GIRO_AUTO);
  assert.equal(N.limparGiro('180'), 180);
  assert.equal(N.limparGiro(33), N.GIRO_AUTO);
  assert.deepEqual(N.GIROS, [-1, 0, 90, 180, 270]);
  assert.equal(N.proximoGiro(-1), 0);
  assert.equal(N.proximoGiro(270), -1);
  assert.equal(N.proximoGiro(-1, -1), 270);
  assert.equal(N.proximoGiro(90, -1), 0);
  assert.equal(N.giroTroca(90), true);
  assert.equal(N.giroTroca(180), false);
  assert.match(N.rotuloGiro(-1, 90), /Automático/);
  assert.equal(N.rotuloGiro(180, 90), '180°');
});

test('o palco girado ocupa a tela inteira (largura e altura trocadas em 90/270)', () => {
  assert.deepEqual(N.estiloGiro(0, 1920, 1080), { left: '0px', top: '0px', width: '1920px', height: '1080px', transform: '' });
  assert.deepEqual(N.estiloGiro(180, 1920, 1080), { left: '0px', top: '0px', width: '1920px', height: '1080px', transform: 'rotate(180deg)' });
  assert.deepEqual(N.estiloGiro(90, 1920, 1080), { left: '420px', top: '-420px', width: '1080px', height: '1920px', transform: 'rotate(90deg)' });
  assert.deepEqual(N.estiloGiro(270, 1920, 1080), { left: '420px', top: '-420px', width: '1080px', height: '1920px', transform: 'rotate(270deg)' });
});

test('o retângulo do palco girado na tela de verdade (para o plano do AVPlay e a janela HDMI)', () => {
  const r = { x: 0, y: 0, w: 100, h: 50, cobrir: true }; // a metade de cima do palco em pé
  assert.deepEqual(N.retanguloGirado(r, 0), r);
  // girado 90° no sentido horário: o alto do palco vai para a direita da tela
  assert.deepEqual(N.retanguloGirado(r, 90), { x: 50, y: 0, w: 50, h: 100, cobrir: true });
  assert.deepEqual(N.retanguloGirado(r, 270), { x: 0, y: 0, w: 50, h: 100, cobrir: true });
  assert.deepEqual(N.retanguloGirado({ x: 10, y: 20, w: 30, h: 40 }, 180), { x: 60, y: 40, w: 30, h: 40 });
  assert.deepEqual(N.retanguloGirado({ x: 10, y: 20, w: 30, h: 40 }, 90), { x: 40, y: 10, w: 40, h: 30 });
  assert.deepEqual(N.retanguloGirado({ x: 10, y: 20, w: 30, h: 40 }, 270), { x: 20, y: 60, w: 40, h: 30 });
});

// ---------------------------------------------------------------- legenda: o guia do canal

test('o endereço do guia a partir do HLS do canal', () => {
  assert.equal(L.enderecoGuia('https://hls.nexa.tv.br/hls/canal1/master.m3u8'), 'https://nexa.tv.br/api/c/canal1/epg?count=3');
  assert.equal(L.enderecoGuia('HTTPS://HLS.exemplo.com/hls/a_b-9/x/index.m3u8?t=1'), 'https://exemplo.com/api/c/a_b-9/epg?count=3');
  assert.equal(L.enderecoGuia('https://cdn.exemplo.com/hls/canal1/master.m3u8'), null);
  assert.equal(L.enderecoGuia('https://hls.exemplo.com/live/canal1/master.m3u8'), null);
  assert.equal(L.enderecoGuia('https://hls.exemplo.com/hls/canal1'), null, 'sem a barra depois do canal');
  assert.equal(L.enderecoGuia(null), null);
  assert.equal(L.siteDoGuia('https://nexa.tv.br/api/c/canal1/epg?count=3'), 'https://nexa.tv.br');
});

const GUIA = {
  serverTime: 1000000, airLagMs: 8000,
  items: [
    { kind: 'vod', startsAt: 900000, endsAt: 1100000, mediaOffset: 12.5,
      captions: [{ lang: 'pt-BR', url: '/vtt/a.pt.vtt' }, { lang: 'en', url: 'vtt/a.en.vtt' }, { lang: 'es', url: 'https://cdn.x/a.es.vtt' }, { lang: '', url: '/x' }] },
    { kind: 'live', startsAt: 1100000, endsAt: 1200000, captions: [{ lang: 'en', url: '/l.vtt' }] }
  ],
  eas: { cards: [] }
};

test('o guia: itens, legendas com URL absoluta, o item ao vivo sem tradução e o alerta', () => {
  const g = L.lerGuia(JSON.stringify(GUIA), 'https://nexa.tv.br');
  assert.equal(g.serverTime, 1000000);
  assert.equal(g.airLagMs, 8000);
  assert.equal(g.bloqueado, false);
  assert.deepEqual(g.itens[0].legendas, [
    { lang: 'pt-BR', url: 'https://nexa.tv.br/vtt/a.pt.vtt' },
    { lang: 'en', url: 'https://nexa.tv.br/vtt/a.en.vtt' },
    { lang: 'es', url: 'https://cdn.x/a.es.vtt' }
  ]);
  assert.deepEqual(g.itens[1].legendas, []);
  assert.equal(L.itemNoAr(g, 950000), g.itens[0]);
  assert.equal(L.itemNoAr(g, 1100000), g.itens[1]);
  assert.equal(L.itemNoAr(g, 1300000), null);
  assert.deepEqual(L.idiomasNoAr(g, 950000), ['pt-BR', 'en', 'es']);
  assert.equal(L.legendaDoItem(g.itens[0], 'pt').lang, 'pt-BR', 'pt casa com pt-BR');
  assert.equal(L.legendaDoItem(g.itens[0], 'EN').lang, 'en');
  assert.equal(L.legendaDoItem(g.itens[0], 'fr'), null);
  assert.equal(L.legendaDoItem(g.itens[0], L.CANAL), null);
  assert.equal(L.lerGuia(Object.assign({}, GUIA, { eas: { cards: [{ id: 1 }] } }), '').bloqueado, true);
  assert.equal(L.lerGuia('não é json', ''), null);
  assert.equal(L.lerGuia('[]', ''), null);
});

test('a posição no arquivo: (agora no ar − startsAt)/1000 + mediaOffset, com o tempo passado desde a busca', () => {
  const g = L.lerGuia(GUIA, 'https://nexa.tv.br');
  // buscado no relógio 5000; agora 7000: no ar = 1000000 − 8000 + 2000
  const t = L.agoraNoAr(g, 5000, 7000);
  assert.equal(t, 994000);
  assert.equal(L.posicaoNoArquivo(g.itens[0], t), 94 + 12.5);
});

// ---------------------------------------------------------------- legenda: o WebVTT

const VTT = '﻿WEBVTT\r\nKind: captions\r\n\r\nNOTE um comentário\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.500 align:center line:90%\r\n<i>Olá</i>, <c.amarelo>mundo</c> &amp; cia\r\n\r\n' +
  '00:00:03.000 --> 00:00:05.000\nsegunda <b>fala</b>\nduas linhas\n\n01:02:03,4 --> 01:02:04.25\ncom hora\n\n00:00:09.000 --> 00:00:08.000\nao contrário\n\nlixo --> lixo\nnada\n';

test('o WebVTT: tempos, sem as marcas, em ordem', () => {
  const c = L.lerVtt(VTT);
  assert.deepEqual(c, [
    { ini: 1, fim: 3.5, texto: 'Olá, mundo & cia' },
    { ini: 3, fim: 5, texto: 'segunda fala\nduas linhas' },
    { ini: 3723.4, fim: 3724.25, texto: 'com hora' }
  ]);
  assert.deepEqual(L.lerVtt(''), []);
});

test('o texto na posição: nada antes, a fala no meio, as que se sobrepõem juntas', () => {
  const c = L.lerVtt(VTT);
  assert.equal(L.textoNa(c, 0.5), '');
  assert.equal(L.textoNa(c, 2), 'Olá, mundo & cia');
  assert.equal(L.textoNa(c, 3.2), 'Olá, mundo & cia\nsegunda fala\nduas linhas');
  assert.equal(L.textoNa(c, 4), 'segunda fala\nduas linhas');
  assert.equal(L.textoNa(c, 6), '');
  assert.equal(L.textoNa([], 6), '');
});

test('as opções do menu: desligada, português e os idiomas do guia; sem guia, só a do canal se a TV mostra', () => {
  assert.deepEqual(L.opcoesLegenda(true, ['pt-BR', 'en', 'es', 'en-US'], false), [null, 'pt', 'en', 'es']);
  assert.deepEqual(L.opcoesLegenda(true, [], true), [null, 'pt', L.CANAL]);
  assert.deepEqual(L.opcoesLegenda(false, [], true), [null, L.CANAL]);
  assert.deepEqual(L.opcoesLegenda(false, [], false), [null]);
  assert.equal(L.nomeIdioma(null), 'Desligada');
  assert.equal(L.nomeIdioma('pt'), 'Português');
  assert.equal(L.nomeIdioma('en-US'), 'Inglês');
  assert.equal(L.nomeIdioma('xx'), 'XX');
  assert.equal(L.limparEscolha('zh-CN'), 'zh-CN');
  assert.equal(L.limparEscolha(L.CANAL), L.CANAL);
  assert.equal(L.limparEscolha('<script>'), null);
});

test('o controlador: lê o guia, baixa o arquivo do idioma e mostra a fala na hora certa; com alerta, some', () => {
  const pedidos = [];
  let relogio = 5000, escolha = 'en', propria = null, guia = GUIA;
  const respostas = (u) => (u.indexOf('/epg') >= 0 ? JSON.stringify(guia) : 'WEBVTT\n\n00:01:46.000 --> 00:01:48.000\nhello');
  const span = { textContent: '' };
  const caixa = { firstChild: span, hidden: true, style: {}, parentNode: { offsetHeight: 1080 } };
  const ant = global.setInterval;
  global.setInterval = () => 0;
  let c;
  try {
    c = L.criar(caixa, {
      hls: () => 'https://hls.nexa.tv.br/hls/canal1/master.m3u8',
      escolha: () => escolha,
      propria: (s) => { propria = s; },
      retangulo: () => ({ x: 0, y: 0, w: 100, h: 100 }),
      agora: () => relogio,
      pedir: (u, ok) => { pedidos.push(u); ok(respostas(u)); }
    });
  } finally { global.setInterval = ant; }
  c.passo(); // lê o guia e pede o arquivo
  assert.equal(pedidos[0], 'https://nexa.tv.br/api/c/canal1/epg?count=3');
  c.passo();
  assert.equal(pedidos[1], 'https://nexa.tv.br/vtt/a.en.vtt');
  // no ar: 1000000 − 8000 + (relogio − 5000); posição = (no ar − 900000)/1000 + 12.5 → 106.5 s com relogio 7000
  relogio = 7000;
  c.passo();
  assert.equal(span.textContent, 'hello');
  assert.equal(caixa.hidden, false);
  assert.equal(propria, false);
  assert.deepEqual(c.idiomas(), ['pt-BR', 'en', 'es']);
  // desligada: some
  escolha = null; c.passo();
  assert.equal(caixa.hidden, true);
  // idioma sem tradução: fica a legenda do próprio stream
  escolha = 'fr'; c.passo();
  assert.equal(propria, true);
  c.textoProprio('<i>do canal</i>');
  assert.equal(span.textContent, 'do canal');
  // o guia relido com alerta no ar: a legenda some
  escolha = 'en'; guia = Object.assign({}, GUIA, { eas: { cards: [{ id: 1 }] } });
  relogio = 7000 + L.RELEITURA_MS; c.passo();
  assert.equal(caixa.hidden, true);
  assert.equal(propria, false);
  c.parar();
});

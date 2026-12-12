// Os conteúdos do dia (curiosidades, saúde, charadas): fontes prontas, texto e foto próprios, novos a cada dia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TEMAS, POR_DIA, FOTOS_POR_TEMA, conteudosDoDia, diaDe } from '../server/conteudos-dia.js';
import { NEWS_CATALOG, fetchFeed, feedCredit } from '../server/tvcorp-fontes.js';
import { createNewsImages } from '../server/noticias-img.js';

const DIA = Date.UTC(2026, 11, 12, 15);

test('cada tema tem textos curtos, sem repetir, e uma foto de verdade (JPG) para cada número', () => {
  for (const [chave, t] of Object.entries(TEMAS)) {
    assert.ok(t.textos.length >= 30, chave);
    assert.equal(new Set(t.textos).size, t.textos.length, `${chave}: repetido`);
    for (const x of t.textos) assert.ok(x.length <= 140, `${chave}: longo demais para a tela: ${x}`);
    for (let n = 1; n <= FOTOS_POR_TEMA; n++) {
      const b = fs.readFileSync(`public/tvcorp/arte/conteudos/${t.tema}-${n}.jpg`);
      assert.ok(b[0] === 0xff && b[1] === 0xd8 && b.length < 400_000, `${t.tema}-${n}.jpg`);
    }
  }
});

test('o dia muda à meia-noite de Brasília e traz outros textos; o rodízio passa por todos antes de repetir', () => {
  const hoje = conteudosDoDia('conteudo-curiosidades', DIA);
  assert.equal(hoje.length, POR_DIA);
  assert.ok(hoje.every((i) => /^local:curiosidades-[1-6]\.jpg$/.test(i.image) && i.at === null && !i.link));
  assert.deepEqual(conteudosDoDia('conteudo-curiosidades', DIA + 3600_000), hoje, 'no mesmo dia, o mesmo');
  const amanha = conteudosDoDia('conteudo-curiosidades', DIA + 86_400_000);
  assert.equal(amanha.filter((i) => hoje.some((h) => h.title === i.title)).length, 0);
  assert.equal(diaDe(Date.UTC(2026, 11, 13, 2, 59)), diaDe(Date.UTC(2026, 11, 12, 12)), '23h59 em Brasília ainda é o dia 12');
  const n = TEMAS['conteudo-charadas'].textos.length;
  const vistos = new Set();
  for (let d = 0; d < Math.ceil(n / POR_DIA); d++) for (const i of conteudosDoDia('conteudo-charadas', DIA + d * 86_400_000)) vistos.add(i.title);
  assert.equal(vistos.size, n);
  assert.deepEqual(conteudosDoDia('nao-existe', DIA), []);
});

test('no catálogo das notícias, sem crédito e sem busca fora; a foto vem da pasta do servidor', async () => {
  const cat = NEWS_CATALOG.filter((x) => x.builtin);
  assert.deepEqual(cat.map((x) => x.key), Object.keys(TEMAS));
  const feed = { kind: 'rss', config: JSON.stringify({ source: 'conteudo-saude' }) };
  const r = await fetchFeed(feed, { fetcher: () => { throw new Error('não pode buscar fora'); }, now: () => DIA }).catch((e) => e);
  assert.ok(!(r instanceof Error), String(r?.message));
  assert.equal(r.items.length, POR_DIA);
  assert.equal(feedCredit('rss', { source: 'conteudo-saude' }), '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexa-conteudos-'));
  const imgs = createNewsImages({ dir, localDir: path.resolve('public/tvcorp/arte/conteudos'), fetcher: () => { throw new Error('fora'); } });
  const com = await imgs.enrich(r.items);
  assert.equal(com.length, POR_DIA, 'todas com foto');
  assert.ok(com.every((i) => /^[0-9a-f]{64}\.jpg$/.test(i.img.file)));
  assert.equal((await imgs.enrich([{ title: 'x', image: 'local:../../segredo.jpg' }])).length, 0, 'sem sair da pasta');
  fs.rmSync(dir, { recursive: true, force: true });
});

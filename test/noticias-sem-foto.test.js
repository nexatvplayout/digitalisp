// As notícias sem foto são descartadas: sem endereço de imagem nada é baixado, e a foto que não veio tira a notícia.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createNewsImages } from '../server/noticias-img.js';

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);

test('notícia sem foto: não baixa, não guarda e sai da lista', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'noticias-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const pedidos = [];
  const fetcher = async (url) => { pedidos.push(url); return url.includes('quebrada') ? { status: 404, body: Buffer.alloc(0) } : { status: 200, body: JPG }; };
  const N = createNewsImages({ dir, fetcher });
  const out = await N.enrich([
    { title: 'Com foto', image: 'https://exemplo.com.br/a.jpg' },
    { title: 'Sem foto' },
    { title: 'Foto quebrada', image: 'https://exemplo.com.br/quebrada.jpg' },
    { title: 'Outra com foto', image: 'https://exemplo.com.br/b.jpg' },
  ]);
  assert.deepEqual(out.map((i) => i.title), ['Com foto', 'Outra com foto']);
  assert.ok(out.every((i) => i.img?.file));
  assert.equal(pedidos.length, 3, 'a notícia sem endereço de imagem nem é buscada');
});

test('notícia sem foto: no máximo 15 com foto, na ordem da fonte', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'noticias-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const N = createNewsImages({ dir, fetcher: async () => ({ status: 200, body: JPG }) });
  const itens = Array.from({ length: 30 }, (_, i) => ({ title: `N${i}`, image: i % 2 ? `https://exemplo.com.br/${i}.jpg` : '' }));
  const out = await N.enrich(itens);
  assert.equal(out.length, 15);
  assert.deepEqual(out.slice(0, 3).map((i) => i.title), ['N1', 'N3', 'N5']);
});

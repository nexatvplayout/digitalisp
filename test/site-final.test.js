// O site de vendas ao cliente final (site-final/, server/site-final.js): o Host de SITE_FINAL_HOSTS recebe o site novo na
// raiz (com e sem www), qualquer outro Host continua com o site das revendas (site/), as fotos de /img seguem vindo do site/
// nos dois, a prévia /cliente-final/ sai com noindex, o LEIAME.md nunca sai pela web e o ask do Caddy aceita os hosts.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { tmpDir } from './helpers/tmp.js';

process.env.DATA_DIR = tmpDir('nexa-site-final');
process.env.SITE_FINAL_HOSTS = ' https://TelasDaLoja.com.br/ , exemplo-final.com.br:443';
delete process.env.DATABASE_URL;

const { config, listaDeHosts } = await import('../server/config.js');
await import('../server/db.js');
const { montarSiteFinal, ehHostDoSiteFinal } = await import('../server/site-final.js');
const { caddyAsk } = await import('../server/dominios.js');

const app = express();
app.get('/api/versao', (_req, res) => res.json({ ok: true })); // as rotas de cima valem em qualquer Host
montarSiteFinal(app);
app.use(express.static(path.join(config.root, 'site'), { index: 'index.html' }));
const server = http.createServer(app);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
test.after(() => server.close());

const pedir = (caminho, host) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: caminho, headers: { Host: host } }, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  });
  req.on('error', reject);
  req.end();
});
const ask = (domain) => new Promise((resolve) => {
  const res = { writeHead(status) { this.status = status; return this; }, end() { resolve(this.status); } };
  caddyAsk({ method: 'GET', url: `/internal/caddy-ask?domain=${encodeURIComponent(domain)}` }, res);
});

test('SITE_FINAL_HOSTS: normalizado, cada nome com e sem www', () => {
  assert.deepEqual(config.siteFinalHosts, ['telasdaloja.com.br', 'www.telasdaloja.com.br', 'exemplo-final.com.br', 'www.exemplo-final.com.br']);
  assert.deepEqual(listaDeHosts(''), []);
  assert.deepEqual(listaDeHosts('www.a.com.br,localhost,,1.2.3'), ['a.com.br', 'www.a.com.br']);
  assert.equal(ehHostDoSiteFinal('WWW.TelasDaLoja.com.br'), true);
  assert.equal(ehHostDoSiteFinal('painel.digitalisp.com.br'), false);
  assert.equal(ehHostDoSiteFinal(''), false);
});

test('Host da lista recebe o site do cliente final; outro Host, o site das revendas', async () => {
  for (const host of ['telasdaloja.com.br', 'www.telasdaloja.com.br', 'exemplo-final.com.br']) {
    const r = await pedir('/', host);
    assert.equal(r.status, 200, host);
    assert.match(r.body, /R\$ 100/, host);
    assert.match(r.body, /Quero%20contratar%20o%20DIGITAL%20ISP%3A%201%20tela%20por%20R%24%20100%2Fm%C3%AAs/);
    assert.match(r.body, /Origem: site cliente final/);
    assert.doesNotMatch(r.body, /revenda|provedor/i, `${host}: o site do cliente final não fala de revenda`);
    assert.equal(r.headers['x-robots-tag'], undefined, 'no endereço próprio o site novo é indexável');
    const css = await pedir('/estilo.css', host);
    assert.equal(css.status, 200);
    assert.match(css.body, /site de vendas ao cliente final/);
  }
  for (const host of ['www.digitalisp.com.br', 'painel.digitalisp.com.br', 'localhost']) {
    const r = await pedir('/', host);
    assert.equal(r.status, 200, host);
    assert.match(r.body, /Seja uma revenda/, host);
    assert.doesNotMatch(r.body, /Origem: site cliente final/, host);
  }
  // o que o site-final/ não tem continua vindo do site/ (as fotos, os ícones) e as rotas de cima seguem iguais
  const foto = await pedir('/img/exemplos/restaurante-800.webp', 'telasdaloja.com.br');
  assert.equal(foto.status, 200);
  assert.equal((await pedir('/favicon.svg', 'telasdaloja.com.br')).status, 200);
  assert.equal((await pedir('/api/versao', 'telasdaloja.com.br')).body, '{"ok":true}');
});

test('as imagens e arquivos citados pelo site novo existem', async () => {
  const html = (await pedir('/', 'telasdaloja.com.br')).body;
  // as fotos reais dos comércios (img/negocios/) são opcionais: o cartão tira a imagem da página se o arquivo não existir
  const refs = new Set([...html.matchAll(/(?:src|href|srcset)="([^"]+)"/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0]))
    .filter((u) => !/^(https?:|#|\/admin)/.test(u) && !u.startsWith('img/negocios/')).map((u) => (u.startsWith('/') ? u : `/${u}`)));
  assert.ok(refs.size >= 40);
  for (const u of refs) assert.equal((await pedir(u, 'telasdaloja.com.br')).status, 200, u);
  // o mesmo pela prévia, com os endereços relativos à pasta /cliente-final/
  for (const u of [...refs].filter((x) => x.startsWith('/img/artes/') || x.startsWith('/img/sistema/')).slice(0, 4)) {
    assert.equal((await pedir(`/cliente-final${u}`, 'painel.digitalisp.com.br')).status, 200, u);
  }
  // cada cartão de negócio com foto real tem o onerror que tira a imagem que não existe
  const fotos = [...html.matchAll(/<img class="foto-real"[^>]*>/g)].map((m) => m[0]);
  assert.ok(fotos.length >= 15);
  for (const f of fotos) assert.match(f, /onerror="this\.remove\(\)"/);
  // os nomes das fotos que o dono vai pôr em img/negocios/ (e a do celular, cujo item some sem o arquivo)
  const nomes = new Set([...html.matchAll(/src="img\/negocios\/([a-z]+)-800\.webp"/g)].map((m) => m[1]));
  assert.deepEqual([...nomes].sort(), ['acai', 'acougue', 'barbearia', 'celular', 'construcao', 'deposito', 'farmacia', 'hortifruti', 'lanchonete', 'lavarapido',
    'mercadinho', 'oficina', 'padaria', 'papelaria', 'petshop', 'pizzaria', 'posto', 'roupas', 'salao']);
  assert.match(html, /<li class="foto-celular" hidden>/);
  // nenhuma arte com molduras (o quadrado vazio da logo): só as de modelos-slides/sem/, convertidas em img/artes/
  assert.doesNotMatch(html, /modelos-slides\//);
});

test('prévia em /cliente-final/ no endereço atual, com noindex', async () => {
  const r = await pedir('/cliente-final/', 'painel.digitalisp.com.br');
  assert.equal(r.status, 200);
  assert.match(r.body, /R\$ 100/);
  assert.match(r.headers['x-robots-tag'], /noindex/);
  const css = await pedir('/cliente-final/estilo.css', 'painel.digitalisp.com.br');
  assert.equal(css.status, 200);
  assert.match(css.headers['x-robots-tag'], /noindex/);
  const semBarra = await pedir('/cliente-final', 'painel.digitalisp.com.br');
  assert.ok([301, 302, 303, 307, 308].includes(semBarra.status));
  assert.match(semBarra.headers.location, /^\/cliente-final\/$/);
  // o site atual não aponta para a prévia
  assert.doesNotMatch((await pedir('/', 'www.digitalisp.com.br')).body, /cliente-final/);
});

test('o LEIAME.md do site novo nunca sai pela web', async () => {
  assert.equal((await pedir('/cliente-final/LEIAME.md', 'painel.digitalisp.com.br')).status, 404);
  assert.equal((await pedir('/LEIAME.md', 'telasdaloja.com.br')).status, 404);
});

test('o ask do Caddy aceita os hosts do site do cliente final', async () => {
  assert.equal(await ask('telasdaloja.com.br'), 200);
  assert.equal(await ask('www.telasdaloja.com.br'), 200);
  assert.equal(await ask('WWW.Exemplo-Final.com.br.'), 200);
  assert.equal(await ask('outro-dominio.com.br'), 404);
  assert.equal(await ask('localhost'), 404);
});

// A atualização sozinha dos apps de TV (18/12): o servidor entrega o código de apps-tv/comum em /tv-app/ e a versão em
// /tv-app/versao.json; o pacote leva o carregador e a lista dos scripts embutidos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-tvapp');
const VERSAO = /var VERSAO = '([\d.]+)'/.exec(fs.readFileSync('apps-tv/comum/js/nucleo.js', 'utf8'))[1];

test('o servidor entrega a versão e o código do app de TV, com CORS e sem o config-padrao', async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop?.(); cleanup(process.env.DATA_DIR); });
  const v = await fetch(`${s.base}/tv-app/versao.json`);
  assert.equal(v.status, 200);
  assert.equal(v.headers.get('access-control-allow-origin'), '*');
  assert.equal((await v.json()).versao, VERSAO);
  const app = await fetch(`${s.base}/tv-app/js/app.js`);
  assert.equal(app.status, 200);
  assert.equal(app.headers.get('access-control-allow-origin'), '*');
  assert.match(await app.text(), /TelasApp/);
  const html = await fetch(`${s.base}/tv-app/index.html`);
  assert.equal(html.status, 200);
  assert.match(await html.text(), /js\/app\.js/);
  assert.equal((await fetch(`${s.base}/tv-app/js/config-padrao.js`)).status, 404, 'o servidor da TV é o do pacote');
});

test('o pacote leva o carregador, a versão embutida e a lista dos scripts', () => {
  const saida = tmpDir('nexa-tvpkg');
  try {
    execFileSync(process.execPath, ['apps-tv/scripts/empacotar.js', 'webos', `--saida=${saida}`], { stdio: 'ignore' });
    const html = fs.readFileSync(path.join(saida, 'webos', 'app', 'index.html'), 'utf8');
    const local = JSON.parse(/window\.TV_LOCAL = (\{.*?\});/.exec(html)[1]);
    assert.equal(local.versao, VERSAO);
    assert.ok(local.js.includes('js/app.js') && local.js.includes('js/nucleo.js'));
    assert.ok(!local.js.includes('js/config-padrao.js'));
    assert.match(html, /<script src="js\/config-padrao\.js"><\/script>\s*<script>window\.TV_LOCAL/);
    assert.match(html, /<script src="js\/carregador\.js"><\/script>/);
    assert.doesNotMatch(html, /<script src="js\/app\.js">/, 'os scripts saem do html: quem carrega é o carregador');
    assert.match(html, /<link rel="stylesheet" href="estilo\.css">/, 'os estilos ficam no pacote');
    assert.ok(fs.existsSync(path.join(saida, 'webos', 'app', 'js', 'carregador.js')));
  } finally { fs.rmSync(saida, { recursive: true, force: true }); }
});

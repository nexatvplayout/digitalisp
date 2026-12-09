// Os 400 modelos de slide prontos (100 com o quadrado da logo e a faixa, 300 limpos; 301 a 400 são as fotos de fundo de 09/12) do DIGITAL ISP (modelos-slides/): a lista vale para todas as contas, as artes e as
// miniaturas são servidas pelo site e "usar" põe a arte na biblioteca da conta como uma imagem dela (1920×1080).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-modelos-slides');

test('o catálogo dos modelos: 400 artes com arquivo e miniatura (301 a 400: as fotos de fundo de 09/12)', () => {
  const l = JSON.parse(fs.readFileSync(new URL('../modelos-slides/modelos.json', import.meta.url), 'utf8'));
  assert.equal(l.length, 400);
  assert.equal(new Set(l.map((m) => m.id)).size, 400);
  assert.equal(l.filter((m) => m.limpo).length, 300, 'os 300 modelos limpos (101 a 400)');
  for (const m of l) {
    assert.ok(m.nome && m.setor && /^\d{3}-[a-z0-9-]+\.jpg$/.test(m.arquivo), JSON.stringify(m));
    assert.ok(fs.existsSync(new URL(`../modelos-slides/${m.arquivo}`, import.meta.url)), m.arquivo);
    assert.ok(fs.existsSync(new URL(`../modelos-slides/mini/${m.arquivo}`, import.meta.url)), `mini ${m.arquivo}`);
    // a versão sem o quadrado da logo e sem a faixa (opcional no painel)
    if (m.semMolduras) {
      assert.ok(fs.existsSync(new URL(`../modelos-slides/sem/${m.arquivo}`, import.meta.url)), `sem ${m.arquivo}`);
      assert.ok(fs.existsSync(new URL(`../modelos-slides/sem/mini/${m.arquivo}`, import.meta.url)), `sem mini ${m.arquivo}`);
    }
    // o modelo limpo não tem o quadrado da logo nem a faixa; os outros têm os dois
    if (m.limpo) assert.ok(!m.logo && !m.faixa && !m.semMolduras, `limpo ${m.id}`);
    else assert.ok(m.logo && m.faixa, `molduras de ${m.id}`);
  }
});

test('usar um modelo põe a arte na biblioteca da conta', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop?.(); cleanup(process.env.DATA_DIR); });
  const P = api(s.base, await platformLogin(s.base));
  assert.equal((await P('POST', '/api/platform/plans', { code: 'rev-mod', name: 'Revenda Modelos', priceCents: 0, features: { tvcorp: true } })).status, 201);
  const R = await newTenant(P, s.base, { slug: 'prov-mod', planCode: 'rev-mod', status: 'active' });

  const l = await R.api('GET', '/api/tvcorp/modelos-slides');
  assert.equal(l.status, 200);
  assert.equal(l.data.length, 400);
  // um modelo limpo (101 a 300) também vai para a biblioteca, com ou sem a opção das molduras
  const limpo = l.data.find((x) => x.limpo);
  assert.ok(limpo && !limpo.logo && !limpo.faixa);
  assert.equal((await R.api('POST', `/api/tvcorp/modelos-slides/${limpo.id}/usar`, { molduras: false })).status, 201);
  const m = l.data.find((x) => x.id === '061');
  const mini = await fetch(`${s.base}/modelos-slides/mini/${m.arquivo}`);
  assert.equal(mini.status, 200);
  assert.match(mini.headers.get('content-type') || '', /image\/jpeg/);

  assert.ok((await api(s.base)('GET', '/api/tvcorp/modelos-slides')).status >= 401, 'a lista do painel pede sessão');
  const u = await R.api('POST', `/api/tvcorp/modelos-slides/${m.id}/usar`, {});
  assert.equal(u.status, 201, JSON.stringify(u.data));
  assert.equal(u.data.kind, 'image');
  assert.equal(u.data.title, m.nome);
  assert.equal(u.data.width, 1920);
  const lib = await R.api('GET', '/api/tvcorp/media');
  assert.ok(JSON.stringify(lib.data).includes(m.nome), 'a arte está na biblioteca');
  const sem = l.data.find((x) => x.semMolduras);
  if (sem) {
    const u2 = await R.api('POST', `/api/tvcorp/modelos-slides/${sem.id}/usar`, { molduras: false, title: 'Sem molduras' });
    assert.equal(u2.status, 201, JSON.stringify(u2.data));
    assert.equal(u2.data.title, 'Sem molduras');
  }
  assert.equal((await R.api('POST', '/api/tvcorp/modelos-slides/999/usar', {})).status, 404);
});

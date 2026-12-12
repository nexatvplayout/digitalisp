// Os fundos dos quadros (relógio, QR, clima…): a lista, as artes no site e no APK, a validação da zona e a prévia/TVs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TVC_FUNDOS, TVC_FUNDO_KEYS, fundoArquivo, tomDoFundo, corClara } from '../public/shared/tvcorp-fundos.js';
import { cleanZone } from '../server/tvcorp-core.js';

test('20 fundos, metade escura e metade clara, com a arte no site e no APK', () => {
  assert.equal(TVC_FUNDOS.length, 20);
  assert.equal(TVC_FUNDOS.filter((f) => f.tone === 'dark').length, 10);
  for (const f of TVC_FUNDOS) {
    const arq = fundoArquivo(f.key);
    assert.ok(fs.statSync(`public/tvcorp/arte/${arq}`).size < 80_000, arq);
    assert.ok(fs.existsSync(`android/app/src/main/assets/fundos/${arq}`), `APK: ${arq}`);
  }
  assert.ok(TVC_FUNDO_KEYS.includes('cor'));
});

test('o tom: a arte manda; só a cor, pela luminância', () => {
  assert.equal(tomDoFundo({ bg: 'f01' }), 'dark');
  assert.equal(tomDoFundo({ bg: 'f20' }), 'light');
  assert.equal(tomDoFundo({ bg: 'cor', bgColor: '#ffffff' }), 'light');
  assert.equal(tomDoFundo({ bg: 'cor', bgColor: '#1e3a8a' }), 'dark');
  assert.equal(tomDoFundo({}), null);
  assert.equal(corClara('x'), false);
});

test('a zona guarda o fundo e a cor só nos quadros, e recusa o que não conhece', () => {
  const z = (o) => cleanZone({ id: 'a', kind: 'clock', x: 0, y: 0, w: 30, h: 30, ...o });
  assert.deepEqual([z({ bg: 'f05', bgColor: '#AABBCC' }).bg, z({ bg: 'f05', bgColor: '#AABBCC' }).bgColor], ['f05', '#aabbcc']);
  assert.equal(z({ bg: 'cor', bgColor: '#123456' }).bg, 'cor');
  assert.throws(() => z({ bg: 'cor' }), /cor do fundo/);
  assert.throws(() => z({ bg: 'f99' }), /fundo desconhecido/);
  assert.throws(() => z({ bg: 'f01', bgColor: 'azul' }), /#rrggbb/);
  assert.equal(z({ bg: '' }).bg, undefined);
  // a playlist de imagens e o vídeo não levam fundo
  assert.equal(cleanZone({ id: 'p', kind: 'playlist', x: 0, y: 0, w: 30, h: 30, bg: 'f01' }).bg, undefined);
});

test('a prévia (e as TVs) desenham o fundo; o editor oferece a escolha', () => {
  const css = fs.readFileSync('public/shared/tvcorp-previa.css', 'utf8');
  for (const f of TVC_FUNDOS) assert.ok(css.includes(`.tvc-fundo-${f.key} {`) && css.includes(fundoArquivo(f.key)), f.key);
  assert.match(fs.readFileSync('public/shared/tvcorp-previa.js', 'utf8'), /tomDoFundo\(zone\)/);
  assert.match(fs.readFileSync('apps-tv/comum/js/nucleo.js', 'utf8'), /fundo: fundo,/);
  assert.match(fs.readFileSync('apps-tv/comum/js/tela.js', 'utf8'), /tvc-fundo-' \+ zona\.fundo\.chave/);
  assert.match(fs.readFileSync('public/admin/views/tvcorp-layouts.js', 'utf8'), /bgPick\(z\)/);
  assert.match(fs.readFileSync('android/app/src/main/java/br/com/digitalisp/telas/SignageLayout.kt', 'utf8'), /object Fundos/);
});

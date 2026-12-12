// O painel não percorre o resultado de $() (um elemento só): para vários, $$(). Em 09/12 o menu essencial usou $() num
// for...of e no [...], e o login (revenda e superadmin) parava em "t is not a function or its return value is not iterable".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dir = new URL('../public/admin/', import.meta.url);
const arquivos = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));

test('nenhum for...of nem [...] sobre $() no painel', () => {
  const ruins = [];
  for (const f of arquivos(dir.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (/\bof \$\(|\[\.\.\.\$\(/.test(l)) ruins.push(`${path.basename(f)}:${i + 1}`);
    });
  }
  assert.deepEqual(ruins, []);
});

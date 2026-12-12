// O Instagram da empresa: o passo a passo do token no painel (só aparece com a fonte Instagram) e o nome da fonte que
// acompanha a troca no catálogo (antes ficava "Agência Brasil" ao trocar para outra fonte).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const v = fs.readFileSync('public/admin/views/tvcorp-dados.js', 'utf8');

test('o passo a passo do token: seis passos, escondido fora do Instagram', () => {
  const i = v.indexOf("el('details', { class: 'pf-ig-guia' }");
  assert.ok(i > 0);
  const bloco = v.slice(i, v.indexOf('const sync', i));
  assert.equal((bloco.match(/el\('li'/g) || []).length, 6);
  assert.match(bloco, /Testador do Instagram/);
  assert.match(bloco, /Gerar token/);
  assert.match(v, /igGuia\.hidden = !ig;/);
  assert.match(fs.readFileSync('public/admin/prefeitura.css', 'utf8'), /\.pf-grid \.pf-ig-guia \{ grid-column: 1 \/ -1; \}/);
});

test('o nome que veio do catálogo acompanha a troca da fonte; o digitado fica', () => {
  assert.match(v, /if \(p && \(!name\.value \|\| CAT\.news\.some\(\(y\) => y\.name === name\.value\)\)\) name\.value = p\.name;/);
});

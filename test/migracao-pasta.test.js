// Migração de outro sistema: arrastar uma pasta inteira para Mídias (abre as subpastas, só imagens e vídeos), e um
// arquivo que falha não para os outros.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const v = fs.readFileSync('public/admin/views/tvcorp-midias.js', 'utf8');

test('o quadro de envio aceita pasta: lê as entradas no evento, abre até 5 níveis e 500 arquivos, só mídia', () => {
  assert.match(v, /export async function arquivosDoArraste\(dt\)/);
  assert.match(v, /webkitGetAsEntry/);
  assert.match(v, /out\.length >= 500 \|\| nivel > 5/);
  assert.match(v, /jpe\?g\|png\|webp\|mp4/);
  assert.match(v, /numeric: true/, 'foto2 antes de foto10');
  assert.match(v, /ondrop: \(e\) => \{[^}]*arquivosDoArraste\(e\.dataTransfer\)/);
  assert.match(v, /uma pasta inteira/);
});

test('envio em lote: conta o andamento e segue depois de uma falha', () => {
  assert.match(v, /const files = \[\.\.\.\(arquivos \|\| \[\]\)\];/, 'aceita FileList e array');
  assert.match(v, /Enviando \$\{n \+ 1\} de \$\{files\.length\}/);
  assert.match(v, /catch \(e\) \{ falhas\.push\(file\.name\); if \(!muitos\) throw e; \}/);
  assert.doesNotMatch(v.slice(v.indexOf('async function enviarUm'), v.indexOf('export async function arquivosDoArraste')), /continue;/);
});

test('o site conta o que a tela faz de novo (sem citar concorrente)', () => {
  const s = fs.readFileSync('site/index.html', 'utf8');
  assert.match(s, /Arraste a pasta com as suas mídias para o painel/);
  assert.match(s, /curiosidades, dicas de saúde e charadas, novos todo dia/);
  assert.match(s, /Cada exibição é contada ali mesmo/);
  assert.doesNotMatch(s, /yeloo/i);
});

// O painel no celular: o botão do menu, a tela Início com os atalhos (primeira tela no celular) e a prévia no alto do editor.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = (f) => fs.readFileSync(new URL(`../public/admin/${f}`, import.meta.url), 'utf8');

test('painel no celular: botão do menu, Início e prévia no alto', () => {
  const html = ler('index.html');
  assert.match(html, /id="menuBtn"[^>]*aria-controls="menuLateral"/);
  assert.match(html, /<nav class="side" id="menuLateral"/);
  assert.match(html, /id="view-inicio"/);
  assert.match(html, /href="#inicio" data-view="inicio"/);
  const main = ler('main.js');
  assert.match(main, /inicio: \{ area: \['revenda', 'cliente'\], when: temInicio/);
  assert.match(main, /celular\(\) && temInicio\(\) \? 'inicio'/, 'no celular a primeira tela é o Início');
  const ini = ler('views/inicio.js');
  for (const t of ['Trocar preço', 'Nova oferta', 'Enviar foto']) assert.ok(ini.includes(`'${t}'`), t);
  assert.ok(!/innerHTML|\.style\b/.test(ini));
  const css = ler('digitalisp.css');
  assert.match(css, /body\.menu-aberto \.side \{ transform: none; \}/);
  assert.match(css, /\.tc-pv-topo > :last-child \{ order: -1; position: sticky/);
  assert.match(ler('views/tvcorp-midias.js'), /class: 'tc-two tc-pv-topo'/);
});

// O comprovante de exibição para o anunciante (11/12): a rota GET /api/tvcorp/reports/proof é do módulo
// relatorioAnunciante (a guarda do plano, public/shared/funcionalidades.js), a aba Relatórios tem a seção e os dados de
// exemplo respondem. A conta da rota (total, dia a dia, tela a tela) está em test/tvcorp-servidor.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpDir } from './helpers/tmp.js';

process.env.DATA_DIR ??= tmpDir('nexa-comprovante');
const G = await import('../server/funcionalidades.js');

test('a rota do comprovante é guardada pelo módulo "Relatório para anunciante"; o relatório de exibição, não', () => {
  assert.deepEqual(G.routeHits('GET', '/api/tvcorp/reports/proof').map((h) => h.key), ['relatorioAnunciante']);
  assert.deepEqual(G.routeHits('POST', '/api/tvcorp/reports/proof/links').map((h) => h.key), ['relatorioAnunciante'], 'o link também');
  assert.deepEqual(G.routeHits('DELETE', '/api/tvcorp/reports/proof/links/3').map((h) => h.key), ['relatorioAnunciante']);
  assert.deepEqual(G.routeHits('GET', '/api/tvcorp/reports/plays'), []);
  assert.deepEqual(G.routeHits('GET', '/api/tvcorp/reports/hours'), []);
  assert.equal(G.CAT.BY_KEY.relatorioAnunciante.optIn, undefined, 'não é modo especial: o plano Completo também tem');
  const has = Object.fromEntries(G.DRAFTS.map((d) => [d.code, Boolean(d.features.relatorioAnunciante)]));
  assert.deepEqual(has, { 'revenda-inicial': false, 'revenda-profissional': true, 'revenda-completa': true });
});

test('painel: a seção do comprovante, o aviso de upgrade, a impressão só do comprovante e o exemplo', () => {
  const v = fs.readFileSync('public/admin/views/tvcorp-relatorios.js', 'utf8');
  assert.match(v, /seg\('anunciante', 'Comprovante para o anunciante'\)/);
  assert.match(v, /\/api\/tvcorp\/reports\/proof\?/);
  assert.match(v, /planFeatures\.relatorioAnunciante/, 'sem o módulo: o aviso de upgrade, não um erro 403');
  assert.match(v, /class: 'tc-noprint'/, 'o formulário não sai no PDF');
  const css = fs.readFileSync('public/admin/tvcorp.css', 'utf8');
  assert.match(css, /body\.tc-printing-report \.tc-report \.tc-noprint \{ display: none; \}/);
  const ex = fs.readFileSync('public/admin/views/tvcorp-exemplo.js', 'utf8');
  assert.match(ex, /p === '\/api\/tvcorp\/reports\/proof'/, 'a conta de exemplo também mostra o comprovante');
});

test('o link do comprovante: a página pública só com texto, sem a marca do DIGITAL ISP, e o painel cria, copia e desliga', () => {
  const js = fs.readFileSync('public/comprovante/comprovante.js', 'utf8');
  assert.doesNotMatch(js, /innerHTML/, 'o que vem do servidor entra como texto');
  assert.match(js, /\/api\/comprovante\//);
  const html = fs.readFileSync('public/comprovante/index.html', 'utf8');
  assert.doesNotMatch(html, /DIGITAL ISP/, 'white-label: a página é da revenda');
  assert.match(html, /noindex/);
  const v = fs.readFileSync('public/admin/views/tvcorp-relatorios.js', 'utf8');
  assert.match(v, /'Criar link e copiar'/);
  assert.match(v, /method: 'DELETE'/);
  const idx = fs.readFileSync('server/index.js', 'utf8');
  assert.match(idx, /app\.get\(\['\/comprovante\/:token'/);
  assert.match(idx, /'\/comprovante-arquivos'/);
});

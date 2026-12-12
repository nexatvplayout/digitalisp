// O YouTube contínuo na troca de layout da demonstração (12/12, dono: "tem que ser contínuo, sem pulos"). O iframe não pode
// mudar de pai (o navegador recarrega a página dele): fica numa camada do palco e a troca de layout só o reposiciona.
// A prova de verdade (o mesmo iframe, sem recarregar, encaixado na zona nova) foi feita no navegador; aqui ficam as regras
// que, quebradas, trazem a parada de volta.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const palco = fs.readFileSync('public/shared/tvcorp-palco.js', 'utf8');
const demo = fs.readFileSync('public/demo/demo.js', 'utf8');
const corpo = palco.slice(palco.indexOf('export async function montarPalco'));

test('montarPalco troca o desenho sem tirar a camada do YouTube do palco', () => {
  assert.doesNotMatch(corpo, /palco\.replaceChildren\(/, 'replaceChildren tiraria o iframe (e recarregaria o vídeo)');
  assert.match(corpo, /if \(n !== camada\) n\.remove\(\)/);
  assert.match(corpo, /palco\.prepend\(pv\)/, 'o desenho entra por baixo da camada');
});

test('o mesmo vídeo reaproveita o iframe; outro vídeo, ou a camada fora do palco, começa de novo', () => {
  assert.match(palco, /c\.src !== novo\.getAttribute\('src'\) \|\| !c\.caixa\.isConnected/);
  assert.match(palco, /if \(!usouYoutube\) soltarYoutube\(palco\)/, 'layout sem YouTube: o vídeo sai');
  assert.match(palco, /if \(!manterVideo\) paradas\.push\(\(\) => soltarYoutube\(palco\)\)/, 'a prévia do painel: parar tira o vídeo, como antes');
});

test('as sobreposições sobre o vídeo ficam por cima dele, e a demonstração mantém o vídeo', () => {
  assert.match(palco, /zIndex: '1'/); // a camada do vídeo
  assert.match(palco, /zIndex: '2'/); // o SVG das sobreposições
  assert.match(palco, /sobreposicoesPorCima\(pv, layout, z\)/);
  assert.match(demo, /manterVideo: true/);
});

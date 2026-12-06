// A logomarca para fundo escuro (server/tvcorp-midia.js clarearRgba/precisaClara): as partes escuras clareiam com o mesmo
// tom; as vivas e as claras ficam; logo com o próprio fundo (sem transparência) não muda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clarearRgba, precisaClara } from '../server/tvcorp-midia.js';

const px = (...cores) => Buffer.from(cores.flat());
const luz = (b, i) => (Math.max(b[i], b[i + 1], b[i + 2]) + Math.min(b[i], b[i + 1], b[i + 2])) / 2 / 255;

test('preto vira quase branco, marinho vira azul-claro, o azul vivo e o transparente ficam', () => {
  const r = clarearRgba(px([0, 0, 0, 255], [20, 40, 90, 255], [30, 160, 230, 255], [0, 0, 0, 0], [255, 255, 255, 255]));
  assert.ok(luz(r.buf, 0) > 0.9, 'preto clareou');
  assert.ok(luz(r.buf, 4) > 0.6 && r.buf[6] > r.buf[4], 'marinho virou azul-claro (o azul continua maior)');
  assert.deepEqual([...r.buf.subarray(8, 12)], [30, 160, 230, 255], 'azul vivo igual');
  assert.deepEqual([...r.buf.subarray(12, 16)], [0, 0, 0, 0], 'transparente igual');
  assert.deepEqual([...r.buf.subarray(16, 20)], [255, 255, 255, 255], 'branco igual');
  assert.equal(r.escuros, 2); assert.equal(r.visiveis, 4);
});

test('só vale a versão clara com fundo transparente e partes escuras', () => {
  assert.equal(precisaClara({ escuros: 50, visiveis: 100, opacos: 100 }, 400), true);
  assert.equal(precisaClara({ escuros: 0, visiveis: 100, opacos: 100 }, 400), false, 'sem escuro');
  assert.equal(precisaClara({ escuros: 300, visiveis: 400, opacos: 400 }, 400), false, 'quadro cheio: a logo tem o próprio fundo');
  assert.equal(precisaClara({ escuros: 0, visiveis: 0, opacos: 0 }, 400), false);
});

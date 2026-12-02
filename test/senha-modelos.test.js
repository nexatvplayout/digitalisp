// A senha em um clique: os modelos por segmento cabem nos limites da chamada de senha e não repetem a letra.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SENHA_MODELOS, SENHA_MODELO, filasQueFaltam } from '../public/shared/senha-modelos.js';
import { LIMITS } from '../public/shared/telas-tipos.js';

test('os modelos de senha por segmento', () => {
  assert.ok(SENHA_MODELOS.length >= 12);
  assert.equal(new Set(SENHA_MODELOS.map((m) => m.key)).size, SENHA_MODELOS.length);
  for (const m of SENHA_MODELOS) {
    assert.ok(m.label && m.title.length <= LIMITS.queueTitle && m.services.length >= 1 && m.services.length <= LIMITS.queueServices, m.key);
    const letras = m.services.map((s) => s.prefix);
    assert.equal(new Set(letras).size, letras.length, `${m.key}: letra repetida`);
    for (const s of m.services) {
      assert.match(s.prefix, /^[A-Z]{1,3}$/);
      assert.ok(s.prefix.length <= LIMITS.queuePrefix && s.name.length <= LIMITS.queueServiceName, `${m.key}: ${s.name}`);
      // a prioritária vira <letra>P: não pode bater com outra fila do modelo
      if (s.priority) assert.ok(!letras.includes(`${s.prefix}P`), `${m.key}: ${s.prefix}P`);
    }
  }
  assert.equal(SENHA_MODELO.hospital.risk, true);
  // a Lanchonete (01/12): o modo Pedidos, com o painel queue-pedidos na TV e os textos do cartão "pronto" e da faixa
  const lan = SENHA_MODELOS.find((m) => m.label === 'Lanchonete');
  assert.ok(lan, 'o modelo Lanchonete');
  assert.equal(lan.layout, 'queue-pedidos'); assert.equal(lan.title, 'Pedidos');
  assert.ok(lan.services.length >= 1 && lan.voice === true);
  assert.ok(lan.orders.title && lan.orders.hint && lan.orders.message.length <= 200 && lan.orders.seconds >= 3 && lan.orders.seconds <= 30);
  // os outros modelos não mexem no painel da TV
  for (const m of SENHA_MODELOS.filter((x) => x !== lan)) assert.ok(!m.layout && !m.orders, m.key);
  assert.deepEqual(filasQueFaltam(SENHA_MODELO.loterica, [{ prefix: 'c' }]).map((s) => s.prefix), ['A']);
});

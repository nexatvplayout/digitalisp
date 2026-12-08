// As instruções dos e-mails de acesso (server/email-instrucoes.js) e o e-mail com o passo a passo (server/email.js emailDeAcesso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { instrucoesRevenda, instrucoesCliente, instrucoesParceiro } from '../server/email-instrucoes.js';
import { emailDeAcesso } from '../server/email.js';

test('instruções: revenda, cliente direto, cliente da revenda e parceiro', () => {
  const rv = instrucoesRevenda('https://painel.test/admin/');
  assert.ok(rv.passos.length >= 5 && rv.passos.some((p) => /cliente final/.test(p)));
  assert.deepEqual(rv.links.map(([, u]) => u), ['https://painel.test/admin/', 'https://painel.test/admin/#guia', 'https://painel.test/admin/#tvcorp/instalar']);
  const cd = instrucoesCliente('https://painel.test/admin/', { origem: 'https://painel.test' });
  assert.ok(cd.passos.some((p) => /chave/.test(p)));
  assert.ok(!cd.links.some(([, u]) => /\.zip|\.apk|\/instalador/.test(u)), 'nenhum arquivo para baixar no e-mail: os instaladores ficam no painel');
  assert.ok(cd.links.some(([, u]) => u === 'https://painel.test/admin/#tvcorp/instalar'), 'a tela dos aplicativos no painel');
  const cr = instrucoesCliente('https://revenda.test/c/padaria', { comRevenda: true });
  assert.deepEqual(cr.links, [['Entrar no painel', 'https://revenda.test/c/padaria']], 'o cliente da revenda: só a entrada com a marca dela');
  const pc = instrucoesParceiro('https://painel.test/revenda/', { demo: 'https://painel.test/revenda/demo/x', controle: 'https://painel.test/revenda/controle/y' });
  assert.equal(pc.links.length, 3); assert.ok(pc.passos.some((p) => /controle/.test(p)));
});

test('o e-mail de acesso leva o passo a passo, os links e quem assina', () => {
  const m = emailDeAcesso({ nome: 'Ana', titulo: 'Acesso', intro: 'Pronto.', link: 'https://x.test/', login: 'ana@x.test', senha: 'S3nha!',
    passos: ['Primeiro', 'Segundo'], links: [['Painel', 'https://x.test/'], ['Ruim', 'javascript:alert(1)']], rodape: 'Revenda Boa · contato@boa.test' });
  assert.match(m.texto, /1\. Primeiro\n2\. Segundo/);
  assert.match(m.texto, /- Painel: https:\/\/x\.test\//);
  assert.doesNotMatch(m.texto + m.html, /javascript:/, 'link que não é http(s) não entra');
  assert.match(m.html, /<ol[^>]*>.*Primeiro.*Segundo.*<\/ol>/s);
  assert.match(m.texto, /Revenda Boa · contato@boa\.test$/);
  assert.doesNotMatch(m.texto, /DIGITAL ISP/, 'assinado pela revenda');
  assert.match(emailDeAcesso({ nome: 'B', titulo: 'T', intro: 'I', link: 'https://x.test/', login: 'b', senha: 's' }).texto, /DIGITAL ISP · www\.digitalisp\.com\.br$/);
});

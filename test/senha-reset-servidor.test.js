// REDEFINIR A SENHA por e-mail (server/senha-reset.js), com o servidor de verdade e um SMTP falso que guarda os e-mails:
// o "Esqueci minha senha" do parceiro (/revenda) e do painel (/admin) manda um link de uso único que vale 1 hora; a resposta
// é a mesma para login que existe ou não; o link troca a senha, derruba as sessões abertas e não vale de novo; a equipe da
// plataforma fica de fora; o superadmin manda o link pelo botão "Redefinir senha" (e só ele).
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant, SUPER } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-senha-reset');

/** SMTP mínimo (sem TLS nem senha): guarda { para, dados } de cada e-mail. */
function smtpFalso() {
  const mails = [];
  const srv = net.createServer((sock) => {
    let buf = ''; let data = false; let para = [];
    sock.write('220 falso ESMTP\r\n');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      for (;;) {
        if (data) {
          const fim = buf.indexOf('\r\n.\r\n');
          if (fim < 0) return;
          mails.push({ para, dados: buf.slice(0, fim) });
          buf = buf.slice(fim + 5); data = false; para = [];
          sock.write('250 ok\r\n');
          continue;
        }
        const i = buf.indexOf('\r\n');
        if (i < 0) return;
        const linha = buf.slice(0, i); buf = buf.slice(i + 2);
        const cmd = linha.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250 falso\r\n');
        else if (cmd === 'RCPT') { para.push(/<([^>]+)>/.exec(linha)?.[1]); sock.write('250 ok\r\n'); }
        else if (cmd === 'DATA') { data = true; sock.write('354 manda\r\n'); }
        else if (cmd === 'QUIT') { sock.end('221 tchau\r\n'); return; }
        else sock.write('250 ok\r\n');
      }
    });
    sock.on('error', () => {});
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ port: srv.address().port, mails, close: () => new Promise((ok) => srv.close(ok)) })));
}
const linkDe = (mail) => /\/redefinir-senha\/([A-Za-z0-9_-]{20,})/.exec(mail.dados.replace(/=\r\n/g, ''))?.[1];

test('redefinir a senha: link por e-mail, uso único, 1 hora, sem revelar logins', { timeout: 300000 }, async (t) => {
  const smtp = await smtpFalso();
  let s = null;
  t.after(async () => { await smtp.close(); if (s) { await s.stop(); cleanup(s.dataDir); } }); // o SMTP falso fecha mesmo se o servidor não subir
  s = await boot();
  const P = api(s.base, await platformLogin(s.base));
  const anon = api(s.base);
  const ok = async (call, st = 200) => { const r = await call; assert.equal(r.status, st, JSON.stringify(r.data)); return r.data; };
  const esperarMails = async (n) => { for (let i = 0; i < 100 && smtp.mails.length < n; i++) await new Promise((r) => setTimeout(r, 50)); assert.equal(smtp.mails.length, n, 'e-mails enviados'); };

  await ok(P('POST', '/api/platform/plans', { code: 'p-rs', name: 'RS', priceCents: 0, features: {} }), 201);
  const R = await newTenant(P, s.base, { slug: 'rev-rs', name: 'Provedor RS', planCode: 'p-rs', status: 'active' });
  const c = await ok(P('POST', '/api/platform/parceiros', { tipo: 'pf', nome: 'Carla Vendas', documento: '529.982.247-25', login: 'carla.vendas', email: 'carla@exemplo.com', senha: 'senha-da-carla-123', mustChange: false }), 201);
  const semEmail = await ok(P('POST', '/api/platform/parceiros', { tipo: 'pf', nome: 'Davi Sem Email', login: 'davi.sem', senha: 'senha-do-davi-123', mustChange: false }), 201);
  await ok(P('PUT', '/api/platform/email', { host: '127.0.0.1', port: smtp.port, secure: false, user: '', from: 'nao-responda@exemplo.com' }));

  // 1) parceiro: "Esqueci minha senha" com login que existe e com login que não existe: mesma resposta; só o primeiro manda
  const r1 = await ok(anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: 'carla.vendas' }));
  const r0 = await ok(anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: 'ninguem.aqui' }));
  assert.deepEqual(r0, r1, 'não revela quem existe');
  await ok(anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: 'davi.sem' })); // sem e-mail: nada sai
  await esperarMails(1);
  assert.deepEqual(smtp.mails[0].para, ['carla@exemplo.com']);
  const tk1 = linkDe(smtp.mails[0]);
  assert.ok(tk1, 'o e-mail traz o link /redefinir-senha/<token>');
  assert.equal((await anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: '' })).status, 400);

  // a página do link abre (HTML) e a API diz de quem é
  const pag = await fetch(`${s.base}/redefinir-senha/${tk1}`);
  assert.equal(pag.status, 200);
  assert.match(await pag.text(), /Criar a senha nova/);
  const info = await ok(anon('GET', `/api/senha/redefinir/${tk1}`));
  assert.equal(info.login, 'carla.vendas');
  assert.equal(info.entrada, '/revenda/');
  assert.equal((await anon('GET', '/api/senha/redefinir/token-que-nao-existe-de-jeito-nenhum')).status, 410);

  // sessão aberta antes: cai depois da senha nova
  const antes = (await ok(anon('POST', '/api/parceiro/login', { login: 'carla.vendas', senha: 'senha-da-carla-123' }))).token;
  const auth = (tok) => ({ authorization: `Bearer ${tok}` });
  assert.equal((await anon('POST', '/api/senha/redefinir', { token: tk1, senha: '123' })).status, 400, 'a política de senha vale');
  const feito = await ok(anon('POST', '/api/senha/redefinir', { token: tk1, senha: 'carla-nova-senha-9' }));
  assert.equal(feito.entrada, '/revenda/');
  assert.equal((await anon('POST', '/api/senha/redefinir', { token: tk1, senha: 'outra-senha-qualquer-9' })).status, 410, 'uso único');
  assert.equal((await anon('GET', `/api/senha/redefinir/${tk1}`)).status, 410);
  assert.equal((await anon('GET', '/api/parceiro/me', undefined, auth(antes))).status, 401, 'as sessões abertas caem');
  assert.equal((await anon('POST', '/api/parceiro/login', { login: 'carla.vendas', senha: 'senha-da-carla-123' })).status, 401, 'a senha antiga não vale');
  const l = await ok(anon('POST', '/api/parceiro/login', { login: 'carla.vendas', senha: 'carla-nova-senha-9' }));
  assert.equal(l.parceiro.mustChange, false, 'quem escolheu a senha pelo link não precisa trocar de novo');

  // 2) o pedido novo derruba o link anterior; no máximo 3 e-mails por conta a cada 15 minutos
  await ok(anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: 'carla.vendas' }));
  await ok(anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: 'carla.vendas' }));
  await esperarMails(3);
  assert.equal((await anon('GET', `/api/senha/redefinir/${linkDe(smtp.mails[1])}`)).status, 410, 'o link anterior deixa de valer');
  assert.equal((await anon('GET', `/api/senha/redefinir/${linkDe(smtp.mails[2])}`)).status, 200);
  await ok(anon('POST', '/api/senha/esqueci', { tipo: 'parceiro', login: 'carla.vendas' }));
  await esperarMails(3); // o 4º pedido em 15 minutos responde igual, mas não manda

  // 3) painel: o administrador da revenda (login sem @) recebe no e-mail de contato da revenda; vai para /admin/
  await ok(anon('POST', '/api/senha/esqueci', { tipo: 'painel', login: R.username }));
  await esperarMails(4);
  assert.deepEqual(smtp.mails[3].para, ['contato@rev-rs.example.com']);
  const tk2 = linkDe(smtp.mails[3]);
  assert.equal((await ok(anon('GET', `/api/senha/redefinir/${tk2}`))).entrada, '/admin/');
  await ok(anon('POST', '/api/senha/redefinir', { token: tk2, senha: 'revenda-nova-senha-9' }));
  assert.equal((await R.api('GET', '/api/me')).status, 401, 'a sessão aberta da revenda cai');
  await ok(anon('POST', '/api/admin/login', { username: R.username, password: 'revenda-nova-senha-9' }));

  // a equipe da plataforma não redefine por aqui (nada sai)
  await ok(anon('POST', '/api/senha/esqueci', { tipo: 'painel', login: SUPER.user }));
  await esperarMails(4);

  // 4) o superadmin manda o link pelo botão; a revenda e o anônimo não podem; sem e-mail no cadastro, avisa
  const sp = await ok(P('POST', `/api/platform/parceiros/${c.parceiro.id}/redefinir`));
  assert.equal(sp.email.enviado, true);
  assert.equal(sp.email.para, 'carla@exemplo.com');
  assert.equal((await P('POST', `/api/platform/parceiros/${semEmail.parceiro.id}/redefinir`)).status, 400);
  assert.equal((await P('POST', '/api/platform/parceiros/999999/redefinir')).status, 404);
  const st = await ok(P('POST', `/api/platform/tenants/${R.id}/redefinir`, {}));
  assert.equal(st.email.para, 'contato@rev-rs.example.com');
  assert.equal((await anon('POST', `/api/platform/parceiros/${c.parceiro.id}/redefinir`)).status, 401);
  const R2 = api(s.base, (await ok(anon('POST', '/api/admin/login', { username: R.username, password: 'revenda-nova-senha-9' }))).token);
  assert.equal((await R2('POST', `/api/platform/tenants/${R.id}/redefinir`, {})).status, 403);
  await esperarMails(6);

  // 5) o link mandado pelo superadmin abre a página e leva para a entrada da revenda
  assert.equal((await ok(anon('GET', `/api/senha/redefinir/${linkDe(smtp.mails[5])}`))).entrada, '/admin/');
});

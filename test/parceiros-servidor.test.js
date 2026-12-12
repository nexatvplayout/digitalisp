// PARCEIROS COMERCIAIS (server/parceiros.js), com o servidor de verdade: o superadmin cadastra dois parceiros e define a % em
// cada negócio; cada parceiro entra com o login próprio e só vê (e só mexe n)os negócios dele; o token do parceiro não abre o
// painel da revenda nem o superadmin (e vice-versa); o pagamento do cliente vira "confirmado" com a % congelada e o repasse
// zera o "a receber"; o par de links: o controle troca o que a demonstração mostra, e o link novo derruba o antigo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpDir } from './helpers/tmp.js';
import { boot, cleanup, api, platformLogin, newTenant } from './helpers/srv.js';

process.env.DATA_DIR = tmpDir('nexa-parceiros');

test('parceiros comerciais: cadastro, permissões, comissão e o par de links', { timeout: 300000 }, async (t) => {
  const s = await boot();
  t.after(async () => { await s.stop(); cleanup(s.dataDir); });
  const P = api(s.base, await platformLogin(s.base));
  const anon = api(s.base);
  const ok = async (call, st = 200) => { const r = await call; assert.equal(r.status, st, JSON.stringify(r.data)); return r.data; };

  // as páginas do parceiro e da demonstração levam os arquivos pela versão (/_v/<versão>/…): todos têm de abrir (06/12: o
  // /_v/<versão>/parceiro ficou atrás do 404 das versões antigas e o controle não carregou)
  for (const pg of ['/revenda/', '/parceiro/', '/revenda/controle/x', '/revenda/demo/x', '/demo/x']) {
    const html = await (await fetch(s.base + pg)).text();
    const urls = [...html.matchAll(/(?:src|href)="(\/_v\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(urls.length >= 2, `${pg}: os arquivos pela versão`);
    for (const u of urls) {
      const r = await fetch(s.base + u);
      assert.equal(r.status, 200, `${pg} -> ${u}`);
      assert.match(r.headers.get('content-type') || '', u.endsWith('.css') ? /text\/css/ : /javascript/, u);
    }
  }

  // a conta que alimenta a demonstração: uma revenda com dois layouts no rodízio
  await ok(P('POST', '/api/platform/plans', { code: 'p-parc', name: 'Parc', priceCents: 0, features: { tvcorp: true } }), 201);
  const R = await newTenant(P, s.base, { slug: 'rev-parc', name: 'Provedor Parceiro', planCode: 'p-parc', status: 'active' });
  await ok(P('PUT', `/api/platform/tenants/${R.id}/demo`, { on: true }));
  const slide = await ok(R.api('POST', '/api/tvcorp/media', { template: 'comunicado', seconds: 12, fields: { title: 'Olá', text: 'Demo' } }), 201);
  const pl = await ok(R.api('POST', '/api/tvcorp/playlists', { name: 'Demo' }), 201);
  await ok(R.api('PUT', `/api/tvcorp/playlists/${pl.id}/items`, { items: [{ refKind: 'media', refId: slide.id, seconds: 12 }] }));
  const layout = async (name) => { const l = await ok(R.api('POST', '/api/tvcorp/layouts', { factoryKey: 'so-conteudo', name }), 201); return ok(R.api('PATCH', `/api/tvcorp/layouts/${l.id}`, { zones: l.zones.map((z) => (z.kind === 'playlist' ? { ...z, playlist: pl.id } : z)) })); };
  const LA = await layout('Demo A'); const LB = await layout('Demo B');
  await ok(R.api('PUT', '/api/tvcorp/demo-rodizio', { on: false, seconds: 20, layoutIds: [LA.id, LB.id], devices: [] }));
  await ok(P('PUT', '/api/platform/parceiros/config', { contaDemo: R.id }));

  // 1) o superadmin cadastra: PF com CPF, PJ com CNPJ; documento do tipo errado recusa
  assert.equal((await P('POST', '/api/platform/parceiros', { tipo: 'pf', nome: 'Errado', documento: '11.222.333/0001-81', login: 'errado' })).status, 400);
  const c1 = await ok(P('POST', '/api/platform/parceiros', { tipo: 'pf', nome: 'Ana Vendas', documento: '529.982.247-25', login: 'ana.vendas', email: 'ana@exemplo.com', pixTipo: 'email', pixChave: 'ana@exemplo.com', comissaoPadrao: '10' }), 201);
  assert.ok(c1.acesso.senha, 'a senha gerada aparece uma vez');
  assert.equal(c1.email.enviado, false, 'sem SMTP configurado o e-mail não sai');
  assert.match(c1.email.motivo, /configurado/);
  assert.match(c1.acesso.link, /\/revenda\/$/);
  const c2 = await ok(P('POST', '/api/platform/parceiros', { tipo: 'pj', nome: 'Beto Representações Ltda', documento: '11.222.333/0001-81', login: 'beto.rep', senha: 'senha-do-beto-123', mustChange: false }), 201);
  assert.equal(c2.acesso.senha, null);
  assert.equal((await P('POST', '/api/platform/parceiros', { nome: 'Dup', login: 'ana.vendas' })).status, 409, 'login repetido');
  assert.equal((await P('POST', '/api/platform/parceiros', { nome: 'Dup', login: R.username })).status, 409, 'login de um usuário do painel');

  // 2) login do parceiro: senha errada 401; primeiro acesso pede a troca (as outras rotas recusam até trocar)
  assert.equal((await anon('POST', '/api/parceiro/login', { login: 'ana.vendas', senha: 'errada-errada' })).status, 401);
  const l1 = await ok(anon('POST', '/api/parceiro/login', { login: 'ana.vendas', senha: c1.acesso.senha }));
  assert.equal(l1.parceiro.mustChange, true);
  const auth = (tok) => ({ authorization: `Bearer ${tok}` });
  assert.equal((await anon('GET', '/api/parceiro/painel', undefined, auth(l1.token))).status, 403);
  const troca = await ok(anon('POST', '/api/parceiro/me/senha', { atual: c1.acesso.senha, nova: 'nova-senha-da-ana-1' }, auth(l1.token)));
  assert.equal((await anon('GET', '/api/parceiro/me', undefined, auth(l1.token))).status, 401, 'o token antigo cai com a troca');
  const A = (m, u, b) => anon(m, u, b, auth(troca.token));
  const tokB = (await ok(anon('POST', '/api/parceiro/login', { login: 'beto.rep', senha: 'senha-do-beto-123' }))).token;
  const B = (m, u, b) => anon(m, u, b, auth(tokB));

  // 3) o token do parceiro não vale no superadmin nem no painel da revenda; o da revenda não vale no do parceiro
  assert.equal((await anon('GET', '/api/platform/parceiros', undefined, auth(troca.token))).status, 401);
  assert.equal((await anon('GET', '/api/me', undefined, auth(troca.token))).status, 401);
  assert.equal((await anon('GET', '/api/parceiro/painel', undefined, auth(R.token))).status, 401);
  assert.equal((await R.api('GET', '/api/platform/parceiros')).status, 403, 'a revenda não abre o cadastro dos parceiros');
  assert.equal((await anon('GET', '/api/parceiro/painel')).status, 401);

  // 4) cada parceiro indica clientes; a % começa com a padrão (Ana 10%, Beto a definir)
  const nA = (await ok(A('POST', '/api/parceiro/negocios', { clienteNome: 'Padaria Pão Quente', telefone: '(11) 98888-7777', telasPrevistas: 2, comissaoPct: 99, status: 'fechado', mensalidadeCents: 1 }), 201)).id;
  const nB = (await ok(B('POST', '/api/parceiro/negocios', { clienteNome: 'Clínica Sorriso', telasPrevistas: 3 }), 201)).id;
  assert.equal((await A('POST', '/api/parceiro/negocios', { clienteNome: 'padaria pão quente' })).status, 409, 'indicação repetida em aberto');
  let pa = await ok(A('GET', '/api/parceiro/painel'));
  assert.deepEqual(pa.negocios.map((n) => n.clienteNome), ['Padaria Pão Quente'], 'a Ana só vê o dela');
  assert.equal(pa.negocios[0].comissaoPct, 10, 'o parceiro não escolhe a própria %: vale a padrão');
  assert.equal(pa.negocios[0].status, 'lead');
  assert.equal(pa.negocios[0].mensalidadeCents, null);
  assert.equal(pa.negocios[0].obsInterna, undefined, 'a observação interna não vai ao parceiro');
  assert.equal((await ok(B('GET', '/api/parceiro/painel'))).negocios[0].comissaoPct, null);
  // mexer no negócio do outro: 404 (não revela)
  assert.equal((await B('PATCH', `/api/parceiro/negocios/${nA}`, { clienteNome: 'Roubado' })).status, 404);
  assert.equal((await A('PATCH', `/api/parceiro/negocios/${nA}`, { telasPrevistas: 4 })).status, 200);

  // 5) o superadmin define mensalidade e % em cada negócio, fecha e vincula a conta (as telas no ar vêm dela)
  await ok(P('PATCH', `/api/platform/parceiros/negocios/${nA}`, { mensalidadeCents: 19990, comissaoPct: '15', status: 'fechado', tenantId: R.id, obsInterna: 'contrato assinado' }));
  await ok(P('PATCH', `/api/platform/parceiros/negocios/${nB}`, { mensalidadeCents: 30000, comissaoPct: 10, status: 'negociacao' }));
  assert.equal((await P('PATCH', `/api/platform/parceiros/negocios/${nA}`, { comissaoPct: 150 })).status, 400);
  assert.equal((await P('PATCH', `/api/platform/parceiros/negocios/${nA}`, { tenantId: 999999 })).status, 404);
  // fechado: o parceiro já não muda os dados do cliente, só a observação
  assert.equal((await A('PATCH', `/api/parceiro/negocios/${nA}`, { clienteNome: 'Outro nome' })).status, 400);
  assert.equal((await A('PATCH', `/api/parceiro/negocios/${nA}`, { obsParceiro: 'cliente quer mais 1 tela' })).status, 200);
  pa = await ok(A('GET', '/api/parceiro/painel'));
  const neg = pa.negocios[0];
  assert.equal(neg.clienteNome, 'Padaria Pão Quente');
  assert.equal(neg.telasPrevistas, 4);
  assert.equal(neg.telasNoAr, 0, 'conta vinculada: as telas no ar (nenhuma ainda)');
  assert.equal(neg.estimadoCents, 2999); // 199,90 × 15%
  assert.equal(pa.resumo.estimadoMensal, 2999);
  assert.equal(pa.resumo.confirmado, 0);
  assert.equal((await ok(B('GET', '/api/parceiro/painel'))).resumo.potencial, 3000);

  // 6) o cliente pagou: confirmado com a % do momento; mudar a % depois não mexe no lançamento
  assert.equal((await P('POST', `/api/platform/parceiros/negocios/${nB}/pagamentos`, { referencia: '2026-12' })).status, 201, 'mensalidade como valor padrão');
  await ok(P('PATCH', `/api/platform/parceiros/negocios/${nB}`, { comissaoPct: null }));
  assert.equal((await P('POST', `/api/platform/parceiros/negocios/${nB}/pagamentos`, { referencia: '2027-01' })).status, 400, 'sem % definida não registra');
  const lan = await ok(P('POST', `/api/platform/parceiros/negocios/${nA}/pagamentos`, { referencia: '2026-12', valorPagoCents: 19990 }), 201);
  assert.equal(lan.comissaoCents, 2999);
  await ok(P('PATCH', `/api/platform/parceiros/negocios/${nA}`, { comissaoPct: 20 }));
  await ok(P('POST', `/api/platform/parceiros/negocios/${nA}/pagamentos`, { referencia: '2027-01', valorPagoCents: 19990 }), 201);
  assert.equal((await P('POST', `/api/platform/parceiros/negocios/${nA}/pagamentos`, { referencia: '01/2027' })).status, 400);
  pa = await ok(A('GET', '/api/parceiro/painel'));
  assert.deepEqual(pa.lancamentos.map((l) => [l.referencia, l.comissaoPct, l.comissaoCents]), [['2027-01', 20, 3998], ['2026-12', 15, 2999]]);
  assert.equal(pa.resumo.confirmado, 6997);
  assert.equal(pa.resumo.aReceber, 6997);
  assert.equal(pa.resumo.estimadoMensal, 3998);
  assert.ok(pa.lancamentos.every((l) => l.negocioId === nA), 'a Ana não vê os lançamentos do Beto');

  // 7) o repasse: marca tudo; o a receber zera
  const rep = await ok(P('POST', `/api/platform/parceiros/${c1.parceiro.id}/repassar`, {}));
  assert.deepEqual(rep, { lancamentos: 2, totalCents: 6997 });
  pa = await ok(A('GET', '/api/parceiro/painel'));
  assert.equal(pa.resumo.repassado, 6997);
  assert.equal(pa.resumo.aReceber, 0);
  const lista = await ok(P('GET', '/api/platform/parceiros'));
  assert.equal(lista.parceiros.length, 2);
  assert.equal(lista.total.confirmado, 6997 + 3000);
  assert.equal(lista.total.aReceber, 3000, 'falta repassar o do Beto');
  const det = await ok(P('GET', `/api/platform/parceiros/${c1.parceiro.id}`));
  assert.equal(det.negocios[0].obsInterna, 'contrato assinado');
  assert.equal(det.negocios[0].conta.nome, 'Provedor Parceiro');

  // 8) o par de links: a demonstração abre sem login; o controle fixa um layout e põe o nome do cliente
  const dl = await ok(A('GET', '/api/parceiro/demo'));
  const tokDemo = dl.links.demo.split('/').pop(); const tokCtl = dl.links.controle.split('/').pop();
  assert.notEqual(tokDemo, tokCtl);
  const demo = await ok(anon('GET', `/api/parceiro-demo/${tokDemo}`));
  // as cenas prontas de cada tipo de negócio (server/parceiros-cenas.js), com as artes dos modelos e os dados simulados
  const NOMES = ['Padaria', 'Clínica', 'Farmácia', 'Mercadinho'];
  assert.deepEqual(demo.layouts.slice(0, 4).map((l) => l.name), NOMES);
  assert.ok(demo.layouts.length >= 20, 'uma cena por tipo de negócio');
  for (const l of demo.layouts) {
    assert.ok(l.simular && Array.isArray(l.faixa) && l.faixa.length >= 3, `${l.name}: texto rolante próprio e dados simulados`);
    assert.ok(Object.values(l.itens).flat().some((it) => it.kind === 'image' && /^\/modelos-slides\/\d{3}-/.test(it.url)), `${l.name}: artes dos modelos`);
  }
  assert.ok(demo.layouts.some((l) => l.zones.some((z) => z.kind === 'queue')), 'cena com senha');
  assert.ok(demo.layouts.some((l) => Object.values(l.itens).flat().some((it) => it.kind === 'quotes')), 'cena com cotações');
  assert.ok(demo.layouts.some((l) => Object.values(l.itens).flat().some((it) => it.kind === 'countdown' && it.target > Date.now() - 60_000)), 'cena com contagem');
  assert.equal(demo.controle.modo, 'auto');
  for (const x of ['ana.vendas', 'ana@exemplo', 'Ana Vendas', 'Provedor Parceiro', 'rev-parc', tokCtl]) assert.ok(!JSON.stringify(demo).includes(x), `nada do parceiro nem da conta na demonstração: ${x}`);
  assert.equal((await anon('GET', `/api/parceiro-controle/${tokDemo}`)).status, 404, 'o link de demonstração não controla');
  // a TV ao vivo do site (/demo-site, sem token): as mesmas cenas, em rodízio de 20 s, sem nada do parceiro
  const site = await ok(anon('GET', '/api/site-demo'));
  assert.deepEqual(site.layouts.slice(0, 4).map((l) => l.name), NOMES);
  assert.equal(site.seconds, 20);
  assert.equal(site.controle.modo, 'auto');
  for (const x of ['ana.vendas', 'Provedor Parceiro', tokDemo, tokCtl]) assert.ok(!JSON.stringify(site).includes(x), `nada do parceiro no site: ${x}`);
  const pagina = await fetch(`${s.base}/demo-site`);
  assert.equal(pagina.status, 200);
  assert.match(await pagina.text(), /demo\.js/);
  assert.equal((await anon('PUT', `/api/parceiro-demo/${tokDemo}`, { modo: 'fixo' })).status, 404);
  const ctl = await ok(anon('GET', `/api/parceiro-controle/${tokCtl}`));
  assert.deepEqual(ctl.layouts.slice(0, 4).map((l) => l.name), NOMES);
  const CENA = ctl.layouts[1].id; // Clínica
  assert.equal(ctl.demo, dl.links.demo);
  const v0 = (await ok(anon('GET', `/api/parceiro-demo/${tokDemo}/estado`))).controle.v;
  await ok(anon('PUT', `/api/parceiro-controle/${tokCtl}`, { modo: 'fixo', layoutId: CENA, cliente: 'Padaria Pão Quente' }));
  const est = (await ok(anon('GET', `/api/parceiro-demo/${tokDemo}/estado`))).controle;
  assert.equal(est.modo, 'fixo'); assert.equal(est.layoutId, CENA); assert.ok(est.v > v0, 'a versão muda: a tela recarrega');
  const demo2 = await ok(anon('GET', `/api/parceiro-demo/${tokDemo}`));
  assert.equal(demo2.nome, 'Padaria Pão Quente');
  assert.match(demo2.ticker[0], /Padaria Pão Quente/);
  assert.match(demo2.layouts[1].faixa[0], /Padaria Pão Quente/, 'o nome do cliente abre o texto rolante de cada cena');
  // as páginas
  // as páginas: em /revenda/ (o endereço do dono) e em /parceiro/ (o primeiro endereço, segue valendo)
  assert.match(dl.links.demo, /\/revenda\/demo\//); assert.match(dl.links.controle, /\/revenda\/controle\//);
  for (const raiz of ['/revenda', '/parceiro']) {
    assert.match(String((await anon('GET', `${raiz}/demo/${tokDemo}`)).data), /demo\.js/);
    assert.match(String((await anon('GET', `${raiz}/controle/${tokCtl}`)).data), /controle\.js/);
    assert.match(String((await anon('GET', `${raiz}/`)).data), /parceiro\.js/);
  }
  assert.match(String((await anon('GET', '/revenda/controle.js')).data), /parceiro-controle/);
  assert.match(String((await anon('GET', '/revenda/parceiro.css')).data), /pc-card/);
  const semBarra = await fetch(`${s.base}/revenda`, { redirect: 'manual' });
  assert.ok([301, 302, 308].includes(semBarra.status) && /\/revenda\/$/.test(semBarra.headers.get('location')), '/revenda leva a /revenda/');
  // link novo: o antigo para; o outro parceiro tem links próprios
  const novo = await ok(A('POST', '/api/parceiro/demo/novo', { qual: 'demo' }));
  assert.equal((await anon('GET', `/api/parceiro-demo/${tokDemo}`)).status, 404);
  assert.equal(novo.links.controle, dl.links.controle, 'o controle continua');
  assert.equal((await anon('GET', `/api/parceiro-demo/${novo.links.demo.split('/').pop()}`)).status, 200);
  assert.notEqual((await ok(B('GET', '/api/parceiro/demo'))).links.demo, novo.links.demo);

  // 9) material de divulgação
  const mat = await ok(A('GET', '/api/parceiro/material'));
  assert.ok(mat.grupos.length >= 1);
  assert.ok(mat.modelos.length >= 100, 'os modelos de slide');

  // 9b) o Dashboard do superadmin (o primeiro do menu): revendas, parceiros e o financeiro num pedido; só a equipe
  const dash = await ok(P('GET', '/api/platform/dashboard'));
  assert.ok(dash.revendas.total >= 1);
  assert.equal(dash.parceiros.total, 2);
  assert.equal(dash.cobrancas.comissaoAReceberCents, 3000, 'o que falta repassar (o do Beto)');
  assert.equal(dash.parceiros.negocios.fechado, 1);
  assert.ok(Number.isInteger(dash.cobrancas.receitaMensalCents));
  assert.ok(Array.isArray(dash.listas.indicacoes) && Array.isArray(dash.listas.vencidas));
  assert.equal((await R.api('GET', '/api/platform/dashboard')).status, 403, 'a revenda não abre o Dashboard da plataforma');
  assert.equal((await A('GET', '/api/platform/dashboard')).status, 401, 'nem o parceiro');

  // 9c) ENTRAR COMO o parceiro sem a senha (superadmin): vale mesmo com a senha provisória pendente; não troca a senha dele
  const nsBeto = await ok(P('POST', `/api/platform/parceiros/${c2.parceiro.id}/senha`, {}));
  assert.equal(nsBeto.email.enviado, false);
  const ent = await ok(P('POST', `/api/platform/parceiros/${c2.parceiro.id}/entrar`, {}));
  assert.equal(ent.url, '/revenda/#entrar');
  const E = (m, u, b) => anon(m, u, b, auth(ent.token));
  const meE = await ok(E('GET', '/api/parceiro/me'));
  assert.equal(meE.superadmin, true);
  assert.equal(meE.parceiro.mustChange, false);
  assert.equal((await ok(E('GET', '/api/parceiro/painel'))).negocios[0].clienteNome, 'Clínica Sorriso', 'vê o painel do Beto');
  assert.equal((await E('POST', '/api/parceiro/me/senha', { atual: 'x', nova: 'outra-senha-qualquer-1' })).status, 403);
  assert.equal((await R.api('POST', `/api/platform/parceiros/${c2.parceiro.id}/entrar`, {})).status, 403, 'a revenda não entra como parceiro');
  assert.equal((await A('POST', `/api/platform/parceiros/${c2.parceiro.id}/entrar`, {})).status, 401);
  // entrar no painel da revenda sem senha (a rota que o botão usa)
  const imp = await ok(P('POST', `/api/platform/tenants/${R.id}/impersonate`, {}));
  assert.equal((await api(s.base, imp.token)('GET', '/api/me')).status, 200);

  // 9d) o e-mail (SMTP em Integrações): a senha não volta; servidor fora do ar = não enviado, com o motivo
  const cfg = await ok(P('PUT', '/api/platform/email', { host: '127.0.0.1', port: 1, user: 'u', pass: 'segredo-do-smtp', from: 'nao-responda@exemplo.com' }));
  assert.equal(cfg.senhaGuardada, true); assert.equal(cfg.pronto, true);
  assert.ok(!JSON.stringify(await ok(P('GET', '/api/platform/email'))).includes('segredo-do-smtp'), 'a senha do SMTP nunca volta');
  const tst = await ok(P('POST', '/api/platform/email/testar', { para: 'eu@exemplo.com' }));
  assert.equal(tst.enviado, false); assert.match(tst.motivo, /recusou/);
  assert.equal((await R.api('PUT', '/api/platform/email', { host: 'x' })).status, 403);

  // 10) desativar: o parceiro não entra mais e os links param
  await ok(P('PATCH', `/api/platform/parceiros/${c1.parceiro.id}`, { ativo: false }));
  assert.equal((await A('GET', '/api/parceiro/painel')).status, 401);
  assert.equal((await anon('POST', '/api/parceiro/login', { login: 'ana.vendas', senha: 'nova-senha-da-ana-1' })).status, 401);
  assert.equal((await anon('GET', `/api/parceiro-controle/${tokCtl}`)).status, 404);
  // nova senha pelo superadmin (reativado)
  await ok(P('PATCH', `/api/platform/parceiros/${c1.parceiro.id}`, { ativo: true }));
  const ns = await ok(P('POST', `/api/platform/parceiros/${c1.parceiro.id}/senha`, {}));
  assert.equal((await ok(anon('POST', '/api/parceiro/login', { login: 'ana.vendas', senha: ns.senha }))).parceiro.mustChange, true);
});

test('demonstração do parceiro: cada um dos desenhos vale para todas as cenas, sem quadro vazio', async () => {
  const { cenasDemo, DESENHOS_IDS } = await import('../server/parceiros-cenas.js');
  const fs = await import('node:fs');
  const ms = JSON.parse(fs.readFileSync(new URL('../modelos-slides/modelos.json', import.meta.url), 'utf8'));
  const auto = cenasDemo(ms, {});
  assert.ok(new Set(auto.map((c) => c.desenho)).size >= 8, 'Variado: os negócios em desenhos diferentes');
  for (const d of DESENHOS_IDS) {
    const cs = cenasDemo(ms, { desenho: d, canal: 'https://x.test/v.m3u8', noticias: [{ title: 'Uma', source: 'X' }] });
    assert.equal(cs.length, auto.length);
    for (const c of cs) {
      assert.equal(c.desenho, d, `${c.name} no desenho ${d}`);
      for (const z of c.zones) if (z.kind === 'playlist') assert.ok((c.itens[z.id] || []).length, `${c.name}: o quadro ${z.id} de ${d} tem itens`);
    }
  }
  assert.ok(cenasDemo(ms, { desenho: 'tv' }).every((c) => c.desenho === 'vitrine'), 'TV ao vivo sem o canal: a vitrine');
  assert.ok(cenasDemo(ms, { desenho: 'youtube' }).every((c) => c.desenho === 'vitrine'), 'YouTube sem o vídeo: a vitrine');
  // notícias: o quadro com as manchetes e, com faixaNoticias, a faixa passa as manchetes; sem manchete, as de reserva
  const manchetes = [{ title: 'Manchete um', source: 'Agência Brasil' }, { title: 'Manchete dois', source: 'Agência Brasil' }];
  const comNot = cenasDemo(ms, { desenho: 'noticias', noticias: manchetes, faixaNoticias: true });
  assert.equal(comNot[0].itens.side[0].kind, 'news'); assert.equal(comNot[0].itens.side[0].items[0].title, 'Manchete um');
  // cada manchete na faixa com a fonte dela (o ícone vem junto quando a fonte tem)
  assert.deepEqual(comNot[0].faixa, [{ text: 'Manchete um', fonte: 'Agência Brasil', icone: null }, { text: 'Manchete dois', fonte: 'Agência Brasil', icone: null }]);
  assert.ok(cenasDemo(ms, { desenho: 'noticias' })[0].itens.side[0].items.length > 0, 'sem internet: as manchetes de reserva');
  // com foto: uma notícia por quadro, a foto de fundo
  const fotos = cenasDemo(ms, { desenho: 'noticias', noticias: [{ title: 'Com foto', source: 'X', image: 'https://img.test/a.jpg' }, { title: 'Sem foto', source: 'Y' }] })[0].itens.side;
  assert.equal(fotos.length, 1); assert.equal(fotos[0].single, true); assert.equal(fotos[0].image, 'https://img.test/a.jpg');
  const sete = Array.from({ length: 7 }, (_, i) => ({ title: `Manchete ${i + 1}`, source: 'Agência Brasil' }));
  assert.deepEqual(cenasDemo(ms, { desenho: 'noticias', noticias: sete })[0].itens.side.map((q) => q.items.length), [3, 3, 1], '3 manchetes por quadro');
  assert.ok(cenasDemo(ms, { noticias: manchetes })[0].faixa.every((x) => typeof x === 'string'), 'sem faixaNoticias: os avisos do negócio');
  // YouTube: o vídeo vai na cena; sem vídeo, a cena do YouTube vira vitrine
  const yt = cenasDemo(ms, { canal: 'https://www.youtube.com/watch?v=MxAiTjj993g' }).find((c) => c.name === 'TV com vídeo do YouTube');
  assert.equal(yt.desenho, 'youtube'); assert.equal(yt.canal, 'https://www.youtube.com/watch?v=MxAiTjj993g');
  assert.equal(cenasDemo(ms, {}).find((c) => c.name === 'TV com vídeo do YouTube').desenho, 'vitrine');
  // YouTube para todos: o vídeo fica, a coluna do lado muda com o negócio e o vídeo alterna de lado
  const yts = cenasDemo(ms, { desenho: 'youtube', canal: 'https://www.youtube.com/watch?v=MxAiTjj993g', noticias: manchetes });
  const colunas = new Set(yts.map((c) => c.zones.filter((z) => z.kind !== 'video' && z.kind !== 'ticker').map((z) => z.kind).join('+')));
  assert.ok(colunas.size >= 4, `colunas diferentes: ${[...colunas].join(' | ')}`);
  assert.ok(yts.every((c) => c.zones.some((z) => z.kind === 'video' && z.w === 70)), 'o vídeo grande em todas');
  assert.deepEqual([...new Set(yts.slice(0, 2).map((c) => c.zones.find((z) => z.kind === 'video').x))], [0, 30], 'o vídeo alterna de lado');
  assert.equal(yts.find((c) => c.name === 'Clínica').zones[1].kind, 'queue', 'clínica: a senha do lado do vídeo');
  // o layout de um negócio só vale mais que o de todos; o vídeo pequeno ao lado com as artes na parte grande
  const pc = cenasDemo(ms, { desenho: 'mosaico', canal: 'https://www.youtube.com/watch?v=MxAiTjj993g', porCena: { 9001: 'videoLado' } });
  assert.equal(pc[0].desenho, 'videoLado'); assert.equal(pc[1].desenho, 'mosaico');
  assert.ok(pc[0].itens.main.length > 0 && pc[0].canal, 'as artes na parte grande e o vídeo');
  assert.equal(cenasDemo(ms, { porCena: { 9001: 'videoLado' } })[0].desenho, 'vitrine', 'sem vídeo: a vitrine');
  // a rádio toca só nas cenas sem vídeo
  const radio = { kind: 'radio', name: 'Rádio Teste', url: 'https://radio.test/stream', volume: 100 };
  const cr = cenasDemo(ms, { canal: 'https://www.youtube.com/watch?v=MxAiTjj993g', radio });
  assert.ok(cr.filter((c) => !c.zones.some((z) => z.kind === 'video')).every((c) => c.audio?.url === radio.url), 'sem vídeo: a rádio');
  assert.ok(cr.filter((c) => c.zones.some((z) => z.kind === 'video')).every((c) => c.audio === null), 'com vídeo: sem rádio');
  // sem a faixa rolante: nenhum quadro de texto rolante e os quadros chegam até embaixo
  for (const c of cenasDemo(ms, { faixa: false })) {
    assert.ok(!c.zones.some((z) => z.kind === 'ticker'), c.name);
    assert.ok(c.zones.some((z) => Math.abs(z.y + z.h - 100) < 0.05), `${c.name}: ocupa a tela até embaixo`);
  }
});

// Casca do painel do DIGITAL ISP: a entrada, o menu e as telas. Duas portas, o mesmo painel:
//   /admin/       revendas (o gestor de telas) — o "Entrar" do site
//   /superadmin/  equipe da plataforma DIGITAL ISP (www.digitalisp.com.br/superadmin leva para cá)
// A revenda vê "Telas e conteúdo" (views/tvcorp.js, herdada da TV Corporativa do NEXA); a equipe da plataforma vê as revendas.
import { $, $$, el, state, api, toast, guard, on, store, can } from './lib.js';
import { ligarMascaras } from './mascaras.js';
import { abaLiberada, liberado } from './plano-cliente.js';
ligarMascaras(); // CPF, CNPJ, telefone e CEP com a pontuação padrão em todo o painel
// as telas e o conteúdo (uns 40 arquivos) só carregam depois da entrada: a tela de login abre na hora
let tvcorpMod = null;
const tvcorp = async () => (tvcorpMod ||= (await import('./views/tvcorp.js')).default);
// o Painel da Prefeitura (modo órgão público): só carrega para quem tem o modo no plano
let prefMod = null;
const prefeitura = async () => (prefMod ||= (await import('./views/prefeitura.js')).default);
/** O modo órgão público está no plano da conta e o usuário tem a permissão. */
const temPrefeitura = () => state.me?.planFeatures?.prefeitura === true && Boolean(state.me?.permissions?.includes('prefeitura.manage'));
// o módulo Senhas (views/senhas.js): pelas rotas da prefeitura (com o modo) ou pelas da rede da TV corporativa
let senhasMod = null;
const senhas = async () => (senhasMod ||= (await import('./views/senhas.js')).default);
const temSenhas = () => (temPrefeitura() || can('tvcorp.manage')) && liberado('senhas');
// o módulo Aviso geral (views/avisos.js): o alerta em tela cheia da rede de telas
let avisosMod = null;
const avisos = async () => (avisosMod ||= (await import('./views/avisos.js')).default);
const temAvisos = () => can('tvcorp.manage') && liberado('alertas');
// a tela Início (views/inicio.js): os atalhos do dia a dia (preço, oferta, foto); é a primeira tela no celular
const temInicio = () => can('tvcorp.manage') && abaLiberada('midias');
/** Celular ou tablet em pé: o menu vira o botão de cima (digitalisp.css usa a mesma largura). */
const celular = () => window.matchMedia('(max-width: 960px)').matches;

// a porta decide quem entra; cada uma guarda a própria sessão (dá para ter as duas abertas em abas diferentes)
const KIND = location.pathname === '/superadmin' || location.pathname.startsWith('/superadmin/') ? 'plataforma' : 'revenda';
// area: quem entrou — plataforma, revenda (o provedor) ou cliente (o cliente final da revenda)
const S = { kind: KIND, area: KIND === 'plataforma' ? 'plataforma' : 'revenda', view: null, conta: null };
// a porta do cliente final: /c/<revenda> (a entrada com a marca da revenda)
const PORTA_CLIENTE = /^\/c\/([a-z0-9-]+)/.exec(location.pathname)?.[1] || null;
// cada endereço guarda a própria sessão: /c/<cliente> não reaproveita a da revenda aberta em /admin (nem a de outro cliente)
const TOKEN_KEY = KIND === 'plataforma' ? 'disp.token.plataforma' : PORTA_CLIENTE ? `disp.token.c.${PORTA_CLIENTE}` : 'disp.token.revenda';
// a sessão desta aba (sessionStorage: o painel do cliente aberto pela revenda) vence a guardada no navegador
const lerToken = () => sessionStorage.getItem(TOKEN_KEY) || store.get(TOKEN_KEY);
const gravarToken = (t) => { if (sessionStorage.getItem(TOKEN_KEY)) { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } else store.set(TOKEN_KEY, t); };
const TITULO = KIND === 'plataforma' ? 'DIGITAL ISP · Plataforma' : 'DIGITAL ISP · Painel';
document.title = TITULO;
// o painel aberto no domínio próprio de uma conta (não no da DIGITAL ISP, nem em localhost ou num IP)
const DOMINIO_PROPRIO = !/(^|\.)digitalisp\.com\.br$|^localhost$|\.localhost$|^[\d.]+$|:/.test(location.hostname);

/* ------------------------------------------------------------------ entrada */
function showLogin(msg = '') {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#loginForm').hidden = false; $('#esqueciForm').hidden = true;
  const err = $('#loginErr');
  err.hidden = !msg; err.textContent = msg;
  const f = $('#loginForm');
  $('#loginKind').textContent = KIND === 'plataforma' ? 'Equipe da plataforma' : PORTA_CLIENTE ? 'Painel das suas telas' : 'Painel da revenda';
  if (PORTA_CLIENTE) marcaDaRevenda();
  else if (KIND === 'revenda' && DOMINIO_PROPRIO) marcaDaRevenda('/api/marca'); // o login no domínio próprio, com o logo da conta
  $('#fldUser').firstChild.textContent = KIND === 'plataforma' ? 'Usuário' : 'E-mail';
  (f.username.value ? f.password : f.username).focus();
}
// esqueci a senha (revenda, cliente e equipe deles; não a equipe da plataforma): o link de redefinição vai por e-mail
$('#esqueciBtn').hidden = KIND === 'plataforma';
const esqueci = (abrir) => {
  $('#loginForm').hidden = abrir; $('#esqueciForm').hidden = !abrir;
  $('#esqueciErr').hidden = true; $('#esqueciOk').hidden = true;
  if (abrir) { const f = $('#esqueciForm'); f.login.value = $('#loginForm').username.value.trim(); f.login.focus(); }
};
$('#esqueciBtn').addEventListener('click', () => esqueci(true));
$('#esqueciVoltar').addEventListener('click', () => esqueci(false));
$('#esqueciForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget; const btn = f.querySelector('[type=submit]'); btn.disabled = true;
  $('#esqueciErr').hidden = true; $('#esqueciOk').hidden = true;
  try {
    const r = await api('/api/senha/esqueci', { method: 'POST', body: { tipo: 'painel', login: f.login.value.trim() } });
    $('#esqueciOk').textContent = r.mensagem; $('#esqueciOk').hidden = false;
  } catch (err) { $('#esqueciErr').textContent = err.message; $('#esqueciErr').hidden = false; } finally { btn.disabled = false; }
});
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const kind = KIND;
  // no endereço de um cliente só entra quem é daquele cliente
  const body = { username: f.username.value.trim(), password: f.password.value, ...(PORTA_CLIENTE ? { tenant: PORTA_CLIENTE } : {}) };
  try {
    const r = await api(kind === 'plataforma' ? '/api/platform/login' : '/api/admin/login', { method: 'POST', body });
    state.token = r.token; S.kind = kind;
    gravarToken(r.token);
    f.password.value = '';
    await start();
  } catch (err) {
    $('#loginErr').hidden = false;
    $('#loginErr').textContent = PORTA_CLIENTE && /incorretos/.test(err.message) ? `${err.message} Este endereço é só do cliente dele: a revenda entra em ${location.origin}/admin.` : err.message;
  }
});

async function logout() {
  const path = S.kind === 'plataforma' ? '/api/platform/logout' : '/api/me/logout';
  try { if (state.token) await api(path, { method: 'POST' }); } catch { /* já saiu */ }
  state.token = null; state.me = null; gravarToken(null);
  showLogin();
}
$('#logout').addEventListener('click', logout);
on('logout', () => { state.token = null; gravarToken(null); showLogin('Sessão expirada. Entre novamente.'); });
// a senha provisória: o servidor recusa tudo até trocar; em vez de a tela ficar em "Carregando…", leva a Minha conta (07/12)
on('must-change', () => {
  if (state.me) state.me.mustChange = true;
  if (location.hash !== '#conta') { location.hash = '#conta'; toast('Crie a sua senha (no lugar da provisória) para liberar o painel.'); }
});

/* ------------------------------------------------------------------ telas do painel */
const guiaMod = () => import('./views/guia.js');
const rev = () => import('./views/revenda.js');
const VIEWS = {
  'rv-resumo': { area: 'revenda', load: async () => (await rev()).paintResumo($('#rrPanel')) },
  'rv-clientes': { area: 'revenda', load: async () => (await rev()).paintClientes($('#rcPanel')) },
  'rv-planos': { area: 'revenda', load: async () => (await rev()).paintPlanos($('#rpPanel')) },
  'rv-cobrancas': { area: 'revenda', load: async () => (await rev()).paintCobrancas($('#rbPanel')) },
  'rv-telas': { area: 'revenda', load: async () => (await rev()).paintTelas($('#rtPanel')), leave: async () => (await rev()).leaveMapa() },
  // o passo a passo é só para a revenda e o cliente final aprenderem; o superadmin não tem
  guia: { area: ['revenda', 'cliente'], load: async () => (await guiaMod()).paintGuia($('#gdPanel'), S.kind, { onChange: faixaGuia }) },
  inicio: { area: ['revenda', 'cliente'], when: temInicio, load: async () => (await import('./views/inicio.js')).paintInicio($('#inPanel')) },
  tvcorp: { area: ['revenda', 'cliente'], load: async (sub) => (await tvcorp()).load(sub), leave: () => tvcorpMod?.leave?.() },
  prefeitura: { area: ['revenda', 'cliente'], when: temPrefeitura, load: async (sub) => (await prefeitura()).load(sub), leave: () => prefMod?.leave?.() },
  senhas: { area: ['revenda', 'cliente'], when: temSenhas, load: async (sub, extra) => (await senhas()).load(sub, { prefix: temPrefeitura() ? '/api/prefeitura' : '/api/tvcorp/rede', unidade: extra, totem: liberado('totem') }), leave: () => senhasMod?.leave?.() },
  avisos: { area: ['revenda', 'cliente'], when: temAvisos, load: async (sub, extra) => (await avisos()).load(sub, extra), leave: () => avisosMod?.leave?.() },
  // o resumo da plataforma inteira: revendas, parceiros, clientes diretos, telas e cobranças (views/dashboard.js)
  dashboard: { area: 'plataforma', load: async () => (await import('./views/dashboard.js')).paintDashboard($('#dbPanel')) },
  revendas: { area: 'plataforma', load: async () => (await plat()).paintRevendas($('#rvPanel'), 'revenda') },
  // o usuário final direto da plataforma (sem clientes nem planos): o mesmo cadastro, em outro menu
  diretos: { area: 'plataforma', load: async () => (await plat()).paintRevendas($('#dtPanel'), 'final') },
  planos: { area: 'plataforma', load: async () => (await plat()).paintPlanos($('#plPanel')) },
  integracoes: { area: 'plataforma', load: async () => (await import('./views/integracoes.js')).paintIntegracoes($('#igPanel')) },
  cobrancas: { area: 'plataforma', load: async () => (await plat()).paintCobrancas($('#cbPanel')) },
  // agentes comerciais (PF ou PJ) que indicam clientes e ganham a % de cada negócio (views/parceiros.js, server/parceiros.js)
  parceiros: { area: 'plataforma', load: async () => (await import('./views/parceiros.js')).paintParceiros($('#pcPanel')) },
  mapa: { area: 'plataforma', load: async () => (await plat()).paintMapa($('#mpPanel')), leave: async () => (await plat()).leaveMapa() },
  dominios: { area: ['revenda', 'cliente'], load: async () => (await import('./views/dominios.js')).paintDominios($('#dmPanel')) },
  conta: { area: null, load: () => paintConta() },
};
const firstView = () => (S.area !== 'plataforma' && celular() && temInicio() ? 'inicio' : { plataforma: 'dashboard', revenda: 'rv-resumo', cliente: 'tvcorp' }[S.area]);
const pode = (v) => v && (v.area === null || [].concat(v.area).includes(S.area)) && (!v.when || v.when());

/** A sub-tela padrão de cada tela com submenu: o realce do menu, o título e a aba do topo (#senhas = #senhas/visao). */
const SUB_PADRAO = { tvcorp: 'resumo', prefeitura: 'mapa', senhas: 'visao', avisos: 'enviar' };
/** O começo do título (h2) de cada tela com submenu; o resto é o nome do link do menu. */
const TITULO_VIEW = { tvcorp: '', prefeitura: 'Prefeitura · ', senhas: 'Senhas · ', avisos: 'Aviso geral · ' };
/** Os endereços que mudaram de lugar continuam valendo (location.replace: o endereço velho não fica no histórico). */
const MUDOU = { 'prefeitura/senhas': '#senhas/visao', 'tvcorp/alertas': '#avisos/enviar' };
/** As sub-telas dos módulos novos são as do menu lateral (index.html); outra qualquer abre a padrão. */
const subsDoMenu = (v) => $$(`.side a[data-view="${v}"][data-sub]`).map((a) => a.dataset.sub);

// cada link do menu é um <a href="#tela/sub"> de verdade: o clique só troca o endereço (hashchange -> route), então o botão
// do meio, o Ctrl+clique e "Abrir em nova aba" abrem a tela certa, e colar ou recarregar o endereço volta para ela
async function route() {
  if (!state.me) return;
  const [id, sub0, extra] = (location.hash.slice(1) || firstView()).split('/');
  const novo = MUDOU[`${id}/${sub0}`];
  if (novo) { location.replace(novo); return; }
  const v = pode(VIEWS[id]) ? id : firstView();
  let sub = v === id ? sub0 : undefined;
  if ((v === 'senhas' || v === 'avisos') && !subsDoMenu(v).includes(sub)) sub = SUB_PADRAO[v];
  if (S.view && S.view !== v) VIEWS[S.view].leave?.();
  S.view = v;
  for (const k of Object.keys(VIEWS)) $(`#view-${k}`).hidden = k !== v;
  for (const a of $$('.side a[data-view]')) a.classList.toggle('on', a.dataset.view === v && (!a.dataset.sub || a.dataset.sub === (sub || SUB_PADRAO[v])));
  abrirAba(v, sub);
  fecharMenu();
  $('#topoTit').textContent = rotulo(`#${v}${SUB_PADRAO[v] ? `/${sub || SUB_PADRAO[v]}` : ''}`);
  await guard(VIEWS[v].load)(sub, v === id ? extra : undefined);
  faixaGuia();
}

/* celular: o menu abre por cima da tela pelo botão de cima e fecha ao escolher, ao tocar fora ou com Esc */
function fecharMenu() {
  document.body.classList.remove('menu-aberto');
  $('#menuBtn')?.setAttribute('aria-expanded', 'false');
  const fundo = $('#menuFundo'); if (fundo) fundo.hidden = true;
}
function abrirMenu() {
  document.body.classList.add('menu-aberto');
  $('#menuBtn').setAttribute('aria-expanded', 'true');
  $('#menuFundo').hidden = false;
  ($('.side a.on') || $('.side a:not([hidden])'))?.scrollIntoView({ block: 'center' });
}
$('#menuBtn')?.addEventListener('click', () => (document.body.classList.contains('menu-aberto') ? fecharMenu() : abrirMenu()));
$('#menuFundo')?.addEventListener('click', fecharMenu);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-aberto')) fecharMenu(); });
// tocar no item que já está aberto não muda o endereço: fecha o menu do mesmo jeito
$('#menuLateral')?.addEventListener('click', (e) => { if (e.target.closest('a[href]')) fecharMenu(); });

/* as janelas abertas viram abas no topo (como num navegador): clicar volta para ela, o × fecha. Guardadas na aba do navegador */
const ABAS_KEY = `disp.abas.${KIND}`;
let abas = (() => { try { return JSON.parse(sessionStorage.getItem(ABAS_KEY) || '[]'); } catch { return []; } })();
abas = [...new Set(abas.map((h) => MUDOU[String(h).slice(1)] || h))]; // as abas guardadas com o endereço velho vão para o novo
const salvarAbas = () => sessionStorage.setItem(ABAS_KEY, JSON.stringify(abas.slice(-5)));
function rotulo(hash) {
  const a = [...$$('.side a[href]')].find((x) => x.getAttribute('href') === hash && !x.hidden);
  return (a?.textContent || '').replace(/\d+\/\d+$/, '').trim() || hash.slice(1);
}
function abrirAba(v, sub) {
  const hash = `#${v}${SUB_PADRAO[v] ? `/${sub || SUB_PADRAO[v]}` : ''}`;
  if (!abas.includes(hash)) abas.push(hash);
  if (abas.length > 5) abas = abas.slice(-5); // 09/12: as 5 mais recentes (antes 12: a barra enchia)
  salvarAbas();
  desenharAbas(hash);
  if (v in TITULO_VIEW) { const t = document.querySelector(`#view-${v} .head h2`); if (t) t.textContent = `${TITULO_VIEW[v]}${rotulo(hash)}`; }
}
function desenharAbas(ativa) {
  const bar = $('#abas');
  bar.replaceChildren(...abas.map((h) => el('span', { class: `aba${h === ativa ? ' on' : ''}` },
    el('a', { href: h, text: rotulo(h), 'aria-current': h === ativa ? 'page' : null }),
    el('button', { type: 'button', class: 'aba-x', 'aria-label': `Fechar ${rotulo(h)}`, text: '×', onclick: () => {
      const i = abas.indexOf(h); abas.splice(i, 1); salvarAbas();
      if (h === ativa) location.hash = abas[Math.max(0, i - 1)] || `#${firstView()}`; else desenharAbas(ativa);
    } }))));
  bar.hidden = !abas.length;
}

/*
 * O MENU ESSENCIAL do cliente final (09/12): em vez dos ~40 itens, só o dia a dia (Início, as telas, o conteúdo, o que passa
 * nas telas, senhas e avisos quando o plano tem, as configurações e a conta). O resto continua no sistema e aparece com
 * "Mostrar todos os menus" (fica gravado neste navegador); as telas escondidas seguem abrindo pelo endereço e pelos atalhos.
 * A revenda e a plataforma veem o menu inteiro.
 */
const ESSENCIAL = new Set(['#guia', '#inicio', '#tvcorp/telas', '#tvcorp/instalar', '#tvcorp/midias', '#tvcorp/playlists', '#tvcorp/layouts', '#tvcorp/grade', '#tvcorp/som',
  '#senhas/visao', '#senhas/filas', '#senhas/tv', '#senhas/relatorios', '#avisos/enviar', '#avisos/ativos', '#tvcorp/config', '#conta']);
const MENU_TUDO_KEY = 'disp.menu.tudo';
let visivelAntes = null; // o que o plano e a conta deixam ver (antes do essencial), para o "Mostrar todos" voltar a ele
function menuEssencial() {
  const links = [...$$('.side a[href]')];
  if (!visivelAntes) visivelAntes = new Map(links.map((a) => [a, a.hidden]));
  const essencial = S.area === 'cliente' && localStorage.getItem(MENU_TUDO_KEY) !== '1';
  for (const a of links) a.hidden = visivelAntes.get(a) || (essencial && !ESSENCIAL.has(a.getAttribute('href')));
  // o Primeiros passos some quando a configuração terminou
  const guia = links.find((a) => a.getAttribute('href') === '#guia');
  if (guia && guiaUlt?.completo && S.area === 'cliente') guia.hidden = true;
  // o título da seção some quando nenhum item dela aparece
  for (const sep of $$('.side .sep')) {
    if (!sep.dataset.area?.split(' ').includes(S.area)) continue;
    let n = sep.nextElementSibling, algum = false;
    while (n && !n.classList.contains('sep')) { if (n.matches?.('a[href]') && !n.hidden) algum = true; n = n.nextElementSibling; }
    sep.hidden = !algum;
  }
  // o botão que alterna, no fim do menu (só para o cliente final)
  let bt = $('#menuTudo');
  if (S.area !== 'cliente') { if (bt) bt.hidden = true; return; }
  if (!bt) {
    bt = el('button', { type: 'button', id: 'menuTudo', class: 'side-tudo', onclick: () => { localStorage.setItem(MENU_TUDO_KEY, localStorage.getItem(MENU_TUDO_KEY) === '1' ? '0' : '1'); menuEssencial(); } });
    const conta = links.find((a) => a.getAttribute('href') === '#conta');
    conta?.after(bt);
  }
  bt.hidden = false;
  bt.textContent = essencial ? 'Mostrar todos os menus' : 'Mostrar só o essencial';
}

/* a faixa do topo enquanto a configuração obrigatória não terminou: o próximo passo, a um clique */
let guiaUlt = null;
async function faixaGuia() {
  const bar = $('#guiaBar');
  if (S.kind === 'plataforma') { bar.hidden = true; $('#guiaBadge').hidden = true; return; }
  try { guiaUlt = await api(S.kind === 'plataforma' ? '/api/platform/guia' : '/api/guia'); } catch { bar.hidden = true; return; }
  const prox = guiaUlt.steps.find((s) => s.obrigatorio && !s.feito);
  $('#guiaBadge').textContent = guiaUlt.completo ? '' : `${guiaUlt.feitos}/${guiaUlt.total}`;
  $('#guiaBadge').hidden = guiaUlt.completo;
  if (guiaUlt.completo) menuEssencial(); // terminou: o Primeiros passos sai do menu do cliente final
  if (!prox || S.view === 'guia') { bar.hidden = true; return; }
  bar.replaceChildren(
    el('span', {}, el('b', { text: `Configuração: ${guiaUlt.feitos} de ${guiaUlt.total}. ` }), `Próximo passo: ${prox.titulo}.`),
    el('a', { class: 'btn small primary', href: prox.ir && prox.id !== 'dados' && S.view !== prox.ir.slice(1).split('/')[0] ? prox.ir : '#guia', text: 'Continuar' }),
    el('a', { class: 'btn small', href: '#guia', text: 'Ver todos os passos' }));
  bar.hidden = false;
}
// alterações não salvas (formulário marcado .dirty): avisa antes de trocar de tela ou fechar a aba
let voltando = false;
window.addEventListener('hashchange', (e) => {
  if (voltando) { voltando = false; return; }
  // só conta o que está sendo digitado na tela aberta (a escondida não incomoda), e o formulário novo ainda vazio não conta
  const sujo = document.querySelector('.view:not([hidden]) form.dirty, dialog[open] form.dirty');
  if (sujo && !confirm('Há alterações não salvas. Sair desta tela e perder o que foi digitado?')) {
    voltando = true; location.hash = new URL(e.oldURL).hash; return;
  }
  for (const x of document.querySelectorAll('form.dirty')) { x.classList.remove('dirty'); const m = x.querySelector('.pl-dirty'); if (m) m.hidden = true; }
  route();
});
window.addEventListener('beforeunload', (e) => { if (document.querySelector('.view:not([hidden]) form.dirty')) { e.preventDefault(); e.returnValue = ''; } });

/* a versão no ar, no rodapé do menu (para acompanhar as atualizações) */
fetch('/api/versao', { cache: 'no-store' }).then((r) => r.json()).then((v) => {
  const quando = v.em ? new Date(v.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  $('#versao').textContent = `Versão ${v.numero}${quando ? ` · ${quando}` : ''}`;
  if (v.commit) $('#versao').title = `Versão do sistema no ar (${v.commit})`;
}).catch(() => {});

async function start() {
  try {
    state.me = await api(S.kind === 'plataforma' ? '/api/platform/me' : '/api/me');
  } catch (e) {
    state.token = null; gravarToken(null);
    return showLogin(e.message === 'Sessão expirada. Entre novamente.' ? '' : e.message);
  }
  if (PORTA_CLIENTE && state.me.tenant?.slug !== PORTA_CLIENTE) {
    state.token = null; gravarToken(null);
    return showLogin();
  }
  if (KIND === 'revenda') {
    S.conta = await api('/api/conta').catch(() => ({ tipo: 'revenda' }));
    // o usuário final direto (tipo final) entra como o cliente: só as telas dele, sem o menu Revenda
    S.area = S.conta.tipo === 'cliente' || S.conta.tipo === 'final' ? 'cliente' : 'revenda';
  }
  for (const n of $$('[data-area]')) {
    n.hidden = !n.dataset.area.split(' ').includes(S.area) || (n.hasAttribute('data-pref') && !temPrefeitura())
      || (n.hasAttribute('data-senhas') && !temSenhas()) || (n.hasAttribute('data-avisos') && !temAvisos()) || (n.hasAttribute('data-inicio') && !temInicio())
      || Boolean(n.dataset.feature && !liberado(n.dataset.feature)); // ex.: o Totem, com a função "totem" do plano
  }
  // o que o plano do cliente final desliga some do menu (public/admin/plano-cliente.js)
  for (const n of $$('a[data-view="tvcorp"][data-sub]')) if (!abaLiberada(n.dataset.sub)) n.hidden = true;
  visivelAntes = null; menuEssencial(); // o menu essencial do cliente final (recalcula a cada entrada)
  pollPrefeitura();
  marcaDoPainel(S.conta?.painel);
  state.urlPrincipal = S.conta?.urlPrincipal || null; // o domínio ativo dos links (marca própria); senão, o endereço de agora
  const aviso = $('#entrouComo');
  aviso.hidden = !S.conta?.impersonador;
  if (S.conta?.impersonador) aviso.textContent = S.conta.peloSuperadmin
    ? `Você entrou como superadmin no painel de ${state.me.tenant?.name || ''} (sem senha, por 1 hora). Feche esta aba para voltar.`
    : `Você está no painel do cliente ${state.me.tenant?.name || ''}, aberto pela revenda. Feche esta aba para voltar.`;
  $('#who').textContent = S.kind === 'plataforma'
    ? `${state.me.name || state.me.username} · equipe DIGITAL ISP`
    : `${state.me.name || state.me.username} · ${state.me.tenant?.name || ''}`;
  $('#login').hidden = true;
  $('#app').hidden = false;
  if (state.me.mustChange) { location.hash = '#conta'; toast('Troque a senha inicial antes de continuar.'); }
  else if (!location.hash && S.kind !== 'plataforma') {
    const g = await api(S.kind === 'plataforma' ? '/api/platform/guia' : '/api/guia').catch(() => null);
    if (g && !g.completo) location.hash = '#guia';
  }
  await route();
}

/* a marca própria no painel: o logo da conta (no cliente final, o da revenda) no menu e o nome dela na aba do navegador.
   Sem marca própria ou sem logo enviada (S.conta.painel = null), fica o DIGITAL ISP */
const LOGO_DISP = '/marca/svg/logo-horizontal-fundo-escuro.svg';
function marcaDoPainel(m) {
  const img = $('.side .brand img');
  if (!img) return;
  img.src = m?.logo || LOGO_DISP; img.alt = m?.logo ? m.nome : 'DIGITAL ISP';
  img.classList.toggle('marca-conta', Boolean(m?.logo));
  document.title = m?.logo ? m.nome : TITULO;
}

/* a marca da revenda na entrada do cliente final (/c/<revenda>) ou no domínio próprio (/api/marca, pelo endereço) */
async function marcaDaRevenda(url = `/api/marca/${PORTA_CLIENTE}`) {
  try {
    const m = await api(url);
    const logo = $('#login .login-logo');
    const porDominio = url === '/api/marca';
    if (porDominio && !m.logo) return; // no domínio próprio sem logo enviada: fica a entrada da DIGITAL ISP
    if (m.logo) { logo.src = m.logo; logo.alt = m.nome; logo.classList.add('marca-conta'); } else if (logo) logo.replaceWith(el('h2', { class: 'login-nome', text: m.nome }));
    document.title = m.nome;
  } catch { /* revenda inexistente: fica a entrada neutra */ }
}

/* ------------------------------------------------------------------ prefeitura: o selo do menu */
/** Telas desligadas e pedidos aguardando a aprovação da SECOM, no selo do menu Prefeitura (a cada minuto). */
let prefTimer = null;
async function pollPrefeitura() {
  const b = $('#pfBadge');
  clearTimeout(prefTimer);
  if (!b || !temPrefeitura()) { if (b) b.hidden = true; return; }
  try {
    const r = await api('/api/prefeitura/badge');
    const n = (r.off || 0) + (r.approvals || 0);
    b.hidden = !n; b.textContent = String(n);
    b.title = [r.off ? `${r.off} tela(s) desligada(s)` : '', r.approvals ? `${r.approvals} pedido(s) aguardando aprovação` : ''].filter(Boolean).join(' · ');
  } catch { b.hidden = true; }
  prefTimer = setTimeout(pollPrefeitura, 60000);
}
window.addEventListener('disp:prefeitura-badge', () => { pollPrefeitura(); });

/* ------------------------------------------------------------------ plataforma (views/plataforma.js, carregado só no superadmin) */
const plat = () => import('./views/plataforma.js');

/* ------------------------------------------------------------------ minha conta */
function paintConta() {
  const root = $('#ctPanel');
  const form = el('form', { class: 'card rv-form ct-card' },
    el('h3', { text: 'Trocar a senha' }),
    el('label', {}, 'Senha atual', el('input', { name: 'current', type: 'password', autocomplete: 'current-password', required: true })),
    el('label', {}, 'Senha nova (12 caracteres ou mais)', el('input', { name: 'next', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 })),
    el('button', { class: 'primary', type: 'submit', text: 'Trocar a senha' }));
  form.addEventListener('submit', guard(async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(form));
    const r = await api(S.kind === 'plataforma' ? '/api/platform/me/password' : '/api/me/password', { method: 'POST', body: b });
    if (r?.token) { state.token = r.token; gravarToken(r.token); }
    form.reset();
    toast('Senha trocada.');
    if (state.me?.mustChange) { state.me.mustChange = false; location.hash = `#${firstView()}`; }
  }));
  // as telas da conta do plano por tela: quantas tem e comprar mais (views/minhas-telas.js; as outras contas não veem)
  const telas = el('div');
  root.replaceChildren(el('div', { class: 'card ct-card ct-quem' },
    el('p', {}, el('b', { text: state.me.name || state.me.username })), el('p', { class: 'dim', text: `Usuário: ${state.me.username}` })), telas, form);
  if (S.kind !== 'plataforma') import('./views/minhas-telas.js').then((m) => m.paintMinhasTelas(telas)).catch(() => {});
}

/* ------------------------------------------------------------------ início */
// o painel do cliente aberto pela revenda (outra aba): a sessão chega uma vez e fica só nesta aba
if (location.hash === '#entrar') {
  const t = localStorage.getItem('disp.token.entrar');
  localStorage.removeItem('disp.token.entrar');
  if (t) sessionStorage.setItem(TOKEN_KEY, t);
  history.replaceState(null, '', location.pathname);
}
state.token = lerToken();
if (state.token) start(); else showLogin();

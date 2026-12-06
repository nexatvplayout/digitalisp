// DIGITAL ISP · o painel do PARCEIRO COMERCIAL (/parceiro/): login próprio (server/parceiros.js, /api/parceiro/*).
// Só os negócios dele: indicar cliente, acompanhar situação e telas, estimado × confirmado, extrato, material e os links.
import { el, aviso, reais, pctTxt, dataBr, mesBr, qrSvg, copiar, whatsapp } from './comum.js';
import { ufCidadeSelects } from '../shared/uf-cidade-select.js'; // UF e cidade só por seleção (lista do IBGE)
import { maskPhone } from '../shared/br-docs.js';

/** Telefone no padrão (00) 00000-0000, enquanto digita e no que já vem gravado. */
const fone = (t) => (t ? maskPhone(t) : '');
function campoTel(valor) {
  const i = el('input', { name: 'telefone', value: fone(valor), inputmode: 'tel', maxlength: '15', placeholder: '(00) 00000-0000', autocomplete: 'tel' });
  i.addEventListener('input', () => { i.value = maskPhone(i.value); });
  return i;
}

const KEY = 'disp.token.parceiro';
const $ = (s) => document.querySelector(s);
// o superadmin entrando como o parceiro (sem senha): a sessão chega uma vez e fica só nesta aba (sessionStorage)
if (location.hash === '#entrar') {
  const t = localStorage.getItem('disp.token.parceiro.entrar');
  localStorage.removeItem('disp.token.parceiro.entrar');
  if (t) sessionStorage.setItem(KEY, t);
  history.replaceState(null, '', location.pathname);
}
const daAba = () => Boolean(sessionStorage.getItem(KEY));
const S = { token: sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '', aba: (location.hash || '#inicio').slice(1), painel: null, material: null, demo: null };

async function api(url, { method = 'GET', body } = {}) {
  const r = await fetch(url, { method, headers: { ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/api/parceiro/login') { sair(false); throw new Error(j.error || 'Entre novamente.'); }
  if (r.status === 403 && j.code === 'must_change') { mostrar('trocar'); throw new Error(j.error); }
  if (!r.ok) throw Object.assign(new Error(j.error || `Erro ${r.status}`), { status: r.status });
  return j;
}
function mostrar(qual) { for (const id of ['entrar', 'esqueci', 'trocar', 'app']) $(`#${id}`).hidden = id !== qual; }
function sair(avisar = true) { S.token = ''; if (daAba()) sessionStorage.removeItem(KEY); else localStorage.removeItem(KEY); S.painel = null; mostrar('entrar'); if (avisar) aviso('Você saiu.'); }
const guardar = (j) => { S.token = j.token; if (daAba()) sessionStorage.setItem(KEY, j.token); else localStorage.setItem(KEY, j.token); };

$('#fLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target); const err = $('#loginErro'); err.hidden = true;
  try {
    const j = await api('/api/parceiro/login', { method: 'POST', body: { login: f.get('login'), senha: f.get('senha') } });
    guardar(j);
    if (j.parceiro.mustChange) { mostrar('trocar'); $('#fTrocar [name=atual]').value = String(f.get('senha')); return; }
    await abrir();
  } catch (ex) { err.textContent = ex.message; err.hidden = false; }
});
$('#fTrocar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target); const err = $('#trocarErro'); err.hidden = true;
  try { guardar(await api('/api/parceiro/me/senha', { method: 'POST', body: { atual: f.get('atual'), nova: f.get('nova') } })); e.target.reset(); await abrir(); } catch (ex) { err.textContent = ex.message; err.hidden = false; }
});
$('#sair').addEventListener('click', () => sair());
// esqueci a senha: o link de redefinição vai para o e-mail do cadastro (server/senha-reset.js)
$('#esqueciAbrir').addEventListener('click', () => {
  $('#fEsqueci [name=login]').value = $('#fLogin [name=login]').value.trim();
  $('#esqueciErro').hidden = true; $('#esqueciOk').hidden = true; mostrar('esqueci'); $('#fEsqueci [name=login]').focus();
});
$('#esqueciVoltar').addEventListener('click', () => mostrar('entrar'));
$('#fEsqueci').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#esqueciErro'); const ok = $('#esqueciOk'); err.hidden = true; ok.hidden = true;
  const btn = e.currentTarget.querySelector('[type=submit]'); btn.disabled = true;
  try {
    const j = await api('/api/senha/esqueci', { method: 'POST', body: { tipo: 'parceiro', login: new FormData(e.currentTarget).get('login') } });
    ok.textContent = j.mensagem; ok.hidden = false;
  } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { btn.disabled = false; }
});
$('#abas').addEventListener('click', (e) => { const b = e.target.closest('[data-aba]'); if (b) irPara(b.dataset.aba); });
window.addEventListener('hashchange', () => irPara(location.hash.slice(1) || 'inicio', false));

function irPara(aba, hash = true) {
  if (!ABAS[aba]) aba = 'inicio';
  S.aba = aba;
  if (hash && location.hash !== `#${aba}`) history.replaceState(null, '', `#${aba}`);
  for (const b of document.querySelectorAll('[data-aba]')) {
    if (b.dataset.aba === aba) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  pintar().catch((ex) => aviso(ex.message));
}

async function abrir() {
  const me = await api('/api/parceiro/me');
  if (me.parceiro.mustChange) { mostrar('trocar'); return; }
  $('#quem').textContent = `${me.superadmin ? 'Superadmin como ' : ''}${me.parceiro.fantasia || me.parceiro.nome}`;
  if (me.superadmin) $('#quem').style.color = '#fbbf24';
  mostrar('app');
  irPara(S.aba, false);
}
const recarregar = async () => { S.painel = await api('/api/parceiro/painel'); return S.painel; };

async function pintar() {
  const box = $('#conteudo');
  box.replaceChildren(el('p', { class: 'pc-dim', text: 'Carregando…' }));
  box.replaceChildren(...[].concat(await ABAS[S.aba]()).filter(Boolean));
}

const kpi = (v, t, cls = '') => el('div', { class: `pc-kpi ${cls}` }, el('b', { text: v }), el('span', { text: t }));
const stTag = (st, rotulo) => el('span', { class: `pc-st ${st}`, text: rotulo });

/* ------------------------------------------------------------------ as abas */
const ABAS = {
  async inicio() {
    const d = await recarregar();
    const r = d.resumo;
    const telasNoAr = d.negocios.reduce((s, n) => s + (n.telasNoAr || 0), 0);
    const telasPrev = d.negocios.filter((n) => !['perdido', 'cancelado'].includes(n.status)).reduce((s, n) => s + (n.telasPrevistas || 0), 0);
    return [
      el('div', { class: 'pc-kpis' },
        kpi(reais(r.estimadoMensal), 'estimado por mês (clientes fechados)'),
        kpi(reais(r.confirmado), 'confirmado (clientes que pagaram)', 'ok'),
        kpi(reais(r.aReceber), 'a receber (confirmado e ainda não repassado)', 'warn'),
        kpi(reais(r.repassado), 'já repassado a você')),
      el('div', { class: 'pc-kpis' },
        kpi(String(r.negocios), 'clientes indicados'),
        kpi(String(r.contagem.fechado || 0), 'fechados'),
        kpi(String(telasNoAr), 'telas no ar'),
        kpi(reais(r.potencial), 'potencial em negociação')),
      el('div', { class: 'pc-card' },
        el('h2', { text: 'Como funciona' }),
        el('p', { class: 'pc-dim', text: `Indique o cliente na aba Clientes. A DIGITAL ISP fecha o contrato, define a sua porcentagem em cada negócio e registra quando o cliente paga: aí a comissão vira "confirmada". Quando a DIGITAL ISP repassa o valor a você, ele aparece como "repassado". Telas previstas nos negócios em aberto: ${telasPrev}.` }),
        el('div', { class: 'pc-acoes' },
          el('button', { class: 'pc-primario', type: 'button', text: '+ Indicar cliente', onclick: () => { irPara('clientes'); setTimeout(() => novoCliente(), 50); } }),
          el('button', { class: 'pc-sec', type: 'button', text: 'Abrir a demonstração', onclick: () => irPara('demo') }))),
    ];
  },

  async clientes() {
    const d = S.painel || await recarregar();
    const lista = el('div', { class: 'pc-lista' }, ...d.negocios.map((n) => cartaoNegocio(n, d)));
    if (!d.negocios.length) lista.append(el('p', { class: 'pc-dim', text: 'Você ainda não indicou nenhum cliente.' }));
    return [
      el('div', { class: 'pc-acoes' }, el('button', { class: 'pc-primario', type: 'button', text: '+ Indicar cliente', onclick: () => novoCliente() })),
      el('div', { id: 'formCliente' }),
      lista,
    ];
  },

  async extrato() {
    const d = await recarregar();
    const r = d.resumo;
    const corpo = el('tbody', {}, ...d.lancamentos.map((l) => el('tr', {},
      el('td', { text: mesBr(l.referencia) }),
      el('td', { text: l.clienteNome || `#${l.negocioId}` }),
      el('td', { class: 'num', text: reais(l.valorPagoCents) }),
      el('td', { class: 'num', text: pctTxt(l.comissaoPct) }),
      el('td', { class: 'num', text: reais(l.comissaoCents) }),
      el('td', { text: l.repassadoEm ? `Repassado em ${dataBr(l.repassadoEm)}` : `Confirmado em ${dataBr(l.pagoEm)}` }))));
    if (!d.lancamentos.length) corpo.append(el('tr', {}, el('td', { colspan: 6, class: 'pc-dim', text: 'Nenhum pagamento confirmado ainda.' })));
    return [
      el('div', { class: 'pc-kpis' }, kpi(reais(r.confirmado), 'confirmado', 'ok'), kpi(reais(r.repassado), 'repassado'), kpi(reais(r.aReceber), 'a receber', 'warn'), kpi(reais(r.estimadoMensal), 'estimado por mês')),
      el('div', { class: 'pc-card' }, el('h2', { text: 'Extrato de comissões' }),
        el('div', { class: 'pc-scroll' }, el('table', { class: 'pc-tabela' },
          el('thead', {}, el('tr', {}, ...['Mês', 'Cliente', 'Pago pelo cliente', '%', 'Sua comissão', 'Situação'].map((h, i) => el('th', { class: i >= 2 && i <= 4 ? 'num' : null, text: h })))), corpo)),
        el('p', { class: 'pc-dim', text: 'O pagamento da comissão é feito pela DIGITAL ISP conforme o seu contrato de parceria (PIX ou conta cadastrada).' })),
    ];
  },

  async demo() {
    S.demo = await api('/api/parceiro/demo');
    const { demo, controle } = S.demo.links;
    const caixa = (titulo, texto, url, msg) => el('div', { class: 'pc-card pc-linkbox' },
      el('h2', { text: titulo }), el('p', { class: 'pc-dim', text: texto }),
      el('div', { class: 'pc-url', text: url }), qrSvg(url),
      el('div', { class: 'pc-acoes' },
        el('a', { class: 'pc-sec', href: url, target: '_blank', rel: 'noopener', text: 'Abrir' }),
        el('button', { class: 'pc-sec', type: 'button', text: 'Copiar', onclick: () => copiar(url) }),
        msg ? el('a', { class: 'pc-sec', href: whatsapp(msg), target: '_blank', rel: 'noopener', text: 'Mandar no WhatsApp' }) : null));
    return [
      el('div', { class: 'pc-par' },
        caixa('1. Link de demonstração (para o cliente)', 'Abra na TV, no notebook ou mande para o cliente: mostra as telas funcionando, em tela cheia. Não precisa de login.', demo,
          `Veja como ficam as telas da sua empresa com a DIGITAL ISP: ${demo}`),
        caixa('2. Link de controle (no seu celular)', 'Abra no seu celular para trocar o que a demonstração mostra, na hora: rodízio automático, um layout fixo e o nome do cliente na faixa. Não mande este link para o cliente.', controle, null)),
      el('div', { class: 'pc-card' },
        el('h2', { text: 'Trocar os links' }),
        el('p', { class: 'pc-dim', text: 'Se um link vazou ou você quer que um link antigo pare de abrir, gere um novo. O antigo para de funcionar na hora.' }),
        el('div', { class: 'pc-acoes' },
          el('button', { class: 'pc-sec', type: 'button', text: 'Novo link de demonstração', onclick: () => trocarLinks('demo') }),
          el('button', { class: 'pc-sec', type: 'button', text: 'Novo link de controle', onclick: () => trocarLinks('controle') }))),
    ];
  },

  async material() {
    S.material = S.material || await api('/api/parceiro/material');
    const m = S.material;
    const galeria = (itens, livre = false) => el('div', { class: 'pc-galeria' }, ...itens.map((i) => el('a', { href: i.url, download: i.arquivo || true, target: '_blank', rel: 'noopener' },
      el('img', { src: i.mini || i.url, alt: i.nome, loading: 'lazy', class: livre ? 'livre' : null }), el('span', { text: i.nome }))));
    const setores = [...new Set(m.modelos.map((x) => x.setor))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const sel = el('select', {}, el('option', { value: '', text: `Todos os setores (${m.modelos.length})` }), ...setores.map((s) => el('option', { value: s, text: s })));
    const modelos = el('div');
    const desenhaModelos = () => modelos.replaceChildren(galeria(m.modelos.filter((x) => !sel.value || x.setor === sel.value).slice(0, sel.value ? 400 : 60)));
    sel.addEventListener('change', desenhaModelos);
    desenhaModelos();
    return [
      el('p', { class: 'pc-dim', text: 'Toque numa imagem para abrir ou baixar. Use à vontade nas suas divulgações (WhatsApp, Instagram, apresentações).' }),
      ...m.grupos.map((g) => el('div', { class: 'pc-card' }, el('h2', { text: g.titulo }), galeria(g.itens, g.id === 'logos' || g.id === 'aparelhos'))),
      m.modelos.length ? el('div', { class: 'pc-card' }, el('h2', { text: 'Modelos de slide prontos (o cliente usa nas telas)' }), sel, el('div', { style: 'height:10px' }), modelos) : null,
      el('div', { class: 'pc-card' }, el('h2', { text: 'Links' }), ...m.links.map((l) => el('p', {}, el('a', { href: l.url, target: '_blank', rel: 'noopener', text: l.titulo })))),
    ].filter(Boolean);
  },

  async conta() {
    const d = S.painel || await recarregar();
    const p = d.parceiro;
    const linha = (k, v) => el('p', {}, el('span', { class: 'pc-dim', text: `${k}: ` }), v || '—');
    const f = el('form', { class: 'pc-form' },
      el('label', {}, 'Senha atual', el('input', { name: 'atual', type: 'password', autocomplete: 'current-password', required: true })),
      el('label', {}, 'Nova senha', el('input', { name: 'nova', type: 'password', autocomplete: 'new-password', required: true, minlength: '8' })),
      el('div', { class: 'full' }, el('button', { class: 'pc-primario', type: 'submit', text: 'Trocar a senha' })));
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const x = new FormData(f);
      try { guardar(await api('/api/parceiro/me/senha', { method: 'POST', body: { atual: x.get('atual'), nova: x.get('nova') } })); f.reset(); aviso('Senha trocada.'); } catch (ex) { aviso(ex.message); }
    });
    return [
      el('div', { class: 'pc-card' }, el('h2', { text: 'Seus dados' }),
        linha('Nome', p.nome), linha(p.tipo === 'pj' ? 'CNPJ' : 'CPF', p.documento), linha('Login', p.login), linha('E-mail', p.email), linha('Telefone', fone(p.telefone)),
        linha('Chave PIX para repasse', p.pixChave ? `${p.pixChave}${p.pixTipo ? ` (${p.pixTipo})` : ''}` : ''),
        el('p', { class: 'pc-dim', text: 'Para mudar estes dados, fale com a DIGITAL ISP.' })),
      el('div', { class: 'pc-card' }, el('h2', { text: 'Trocar a senha' }), f),
    ];
  },
};

function cartaoNegocio(n, d) {
  const est = n.status === 'fechado' ? `Estimado: ${reais(n.estimadoCents)}/mês` : n.potencialCents ? `Potencial: ${reais(n.potencialCents)}/mês` : '';
  const pagos = d.lancamentos.filter((l) => l.negocioId === n.id);
  const conf = pagos.reduce((s, l) => s + l.comissaoCents, 0);
  return el('div', { class: 'pc-item' },
    el('div', { class: 'pc-item-top' }, el('b', { text: n.clienteNome }), stTag(n.status, d.status[n.status] || n.status)),
    el('div', { class: 'pc-linha' },
      n.municipio ? el('span', { text: `${n.municipio}${n.uf ? `/${n.uf}` : ''}` }) : null,
      n.segmento ? el('span', { text: n.segmento }) : null,
      el('span', { text: n.telasNoAr != null ? `${n.telasNoAr} tela(s) no ar` : `${n.telasPrevistas} tela(s) prevista(s)` }),
      el('span', { text: `Mensalidade: ${reais(n.mensalidadeCents)}` }),
      el('span', { text: `Sua %: ${pctTxt(n.comissaoPct)}${n.comissaoModo === 'unica' ? ' (uma vez)' : ' (mensal)'}` })),
    el('div', { class: 'pc-linha' }, est ? el('span', { text: est }) : null, el('span', { text: `Confirmado: ${reais(conf)}` }), el('span', { text: `Indicado em ${dataBr(n.createdAt)}` })),
    n.obsParceiro ? el('div', { class: 'pc-dim', text: n.obsParceiro }) : null,
    n.status === 'lead' ? el('div', { class: 'pc-acoes' }, el('button', { class: 'pc-link', type: 'button', text: 'Editar', onclick: () => novoCliente(n) })) : null,
    el('div', { class: 'pc-dim', text: 'Para cancelar ou excluir este cliente, fale com a DIGITAL ISP.' }));
}

function novoCliente(n = null) {
  const box = document.getElementById('formCliente');
  if (!box) return;
  const v = (k) => (n ? n[k] ?? '' : '');
  const lugar = ufCidadeSelects({ uf: v('uf'), municipio: v('municipio') });
  const f = el('form', { class: 'pc-card pc-form' },
    el('h2', { class: 'full', text: n ? `Editar: ${n.clienteNome}` : 'Indicar cliente' }),
    el('label', { class: 'full' }, 'Nome do cliente (empresa ou pessoa)', el('input', { name: 'clienteNome', value: v('clienteNome'), required: true, maxlength: '120' })),
    el('label', {}, 'Tipo', el('select', { name: 'clienteTipo' }, el('option', { value: 'pj', text: 'Empresa (CNPJ)', selected: v('clienteTipo') !== 'pf' }), el('option', { value: 'pf', text: 'Pessoa física (CPF)', selected: v('clienteTipo') === 'pf' }))),
    el('label', {}, 'CNPJ ou CPF (opcional)', el('input', { name: 'documento', value: v('documento'), inputmode: 'numeric' })),
    el('label', {}, 'Contato (nome)', el('input', { name: 'contato', value: v('contato') })),
    el('label', {}, 'Telefone / WhatsApp', campoTel(v('telefone'))),
    el('label', {}, 'E-mail', el('input', { name: 'email', value: v('email'), type: 'email' })),
    el('label', {}, 'Ramo (ex.: clínica, mercado)', el('input', { name: 'segmento', value: v('segmento') })),
    el('label', {}, 'Estado', lugar.uf),
    el('label', {}, 'Cidade', lugar.cidade),
    el('label', {}, 'Quantas telas', el('input', { name: 'telasPrevistas', value: String(n ? n.telasPrevistas : 1), type: 'number', min: '0', inputmode: 'numeric' })),
    el('label', { class: 'full' }, 'Observações (o que o cliente precisa, melhor horário…)', el('textarea', { name: 'obsParceiro', rows: '3', text: v('obsParceiro') })),
    el('div', { class: 'full pc-acoes' },
      el('button', { class: 'pc-primario', type: 'submit', text: n ? 'Salvar' : 'Indicar' }),
      el('button', { class: 'pc-sec', type: 'button', text: 'Cancelar', onclick: () => box.replaceChildren() })));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const x = Object.fromEntries(new FormData(f));
    x.telasPrevistas = Number(x.telasPrevistas || 0);
    try {
      await api(n ? `/api/parceiro/negocios/${n.id}` : '/api/parceiro/negocios', { method: n ? 'PATCH' : 'POST', body: x });
      aviso(n ? 'Salvo.' : 'Cliente indicado. A DIGITAL ISP vai entrar em contato.');
      await recarregar(); irPara('clientes');
    } catch (ex) { aviso(ex.message); }
  });
  box.replaceChildren(f);
  f.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function trocarLinks(qual) {
  if (!confirm(qual === 'demo' ? 'Gerar um novo link de demonstração? O atual para de abrir.' : 'Gerar um novo link de controle? O atual para de funcionar.')) return;
  try { await api('/api/parceiro/demo/novo', { method: 'POST', body: { qual } }); aviso('Link novo gerado.'); irPara('demo'); } catch (ex) { aviso(ex.message); }
}

/* ------------------------------------------------------------------ partida */
if (S.token) abrir().catch(() => sair(false)); else mostrar('entrar');

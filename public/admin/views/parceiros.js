// Superadmin · PARCEIROS COMERCIAIS: agentes (pessoa física ou jurídica) que indicam clientes e ganham comissão.
// O dono cadastra o parceiro e o login dele, define a % em CADA negócio, registra quando o cliente pagou (confirmado) e quando
// repassou a comissão (repassado). O contrato e a cobrança ficam por fora. Rotas: /api/platform/parceiros/* (server/parceiros.js).
import { el, api, toast, copyText } from '../lib.js';
import { ufCidadeSelects } from '../../shared/uf-cidade-select.js'; // UF e cidade só por seleção (lista do IBGE)
import { MASCARAS } from '../mascaras.js';

const brl = (c) => (c == null ? '—' : (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const toCents = (v) => { const s = String(v ?? '').trim().replace(/\./g, '').replace(',', '.'); if (!s) return null; const n = Math.round(Number(s) * 100); return Number.isFinite(n) ? n : NaN; };
const centsIn = (c) => (c == null ? '' : (Number(c) / 100).toFixed(2).replace('.', ','));
const pctIn = (p) => (p == null ? '' : String(p).replace('.', ','));
const pctTxt = (p) => (p == null ? 'a definir' : `${String(p).replace('.', ',')}%`);
const dataBr = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('pt-BR') : '—');
const mesBr = (ref) => { const [a, m] = String(ref || '').split('-'); return a && m ? `${m}/${a}` : ref || '—'; };
const fone = (t) => (t ? MASCARAS.tel(t) : ''); // (21) 97142-3300
const kpi = (v, t) => el('div', { class: 'card kpi' }, el('b', { text: v }), el('span', { class: 'dim', text: t }));
const field = (label, input, { full = false, hint = '' } = {}) => el('label', { class: `rv-f${full ? ' full' : ''}` }, el('span', { text: label }), input, hint ? el('small', { class: 'dim', text: hint }) : null);
const inp = (name, value = '', attrs = {}) => el('input', { name, value: value ?? '', ...attrs });
const opt = (value, text, sel) => el('option', { value, text, selected: sel ? true : null });
const STATUS = { lead: 'Indicado', negociacao: 'Em negociação', fechado: 'Fechado (cliente ativo)', perdido: 'Não fechou', cancelado: 'Cancelado' };
const PIX = { '': '—', cpf: 'CPF', cnpj: 'CNPJ', email: 'E-mail', telefone: 'Telefone', aleatoria: 'Aleatória' };
// o painel do parceiro: www.digitalisp.com.br/revenda/ (pedido do dono); fora da produção, no endereço atual
const PAINEL = /(^|\.)digitalisp\.com\.br$/.test(location.hostname) ? 'https://www.digitalisp.com.br/revenda/' : `${location.origin}/revenda/`;
const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

/** O resultado do acesso (cadastro ou senha nova): link, login, senha provisória, se o e-mail saiu, e copiar/WhatsApp. */
function cartaoAcesso(titulo, nome, telefone, x) {
  const msg = `Olá, ${nome}! Seu acesso de parceiro DIGITAL ISP:\nEndereço: ${x.link}\nLogin: ${x.login}\nSenha provisória: ${x.senha}\nNo primeiro acesso o sistema pede para você criar uma senha só sua.`;
  const fone = String(telefone || '').replace(/\D/g, '');
  const wa = `https://wa.me/${fone ? (fone.length <= 11 ? `55${fone}` : fone) : ''}?text=${encodeURIComponent(msg)}`;
  const e = x.email || {};
  return el('div', { class: 'card', style: 'border-color:#3b82f6' },
    el('h3', { text: titulo }),
    el('p', {}, 'Endereço: ', el('b', { text: x.link })), el('p', {}, 'Login: ', el('b', { text: x.login })),
    el('p', {}, 'Senha provisória (aparece só agora): ', el('b', { class: 'rv-secret', text: x.senha })),
    el('p', { class: e.enviado ? 'ok' : 'dim', text: e.enviado ? `✓ Enviado por e-mail para ${e.para}.` : `E-mail não enviado: ${e.motivo || 'sem e-mail'}. Mande pelo WhatsApp ou copie.` }),
    el('div', { class: 'rv-actions' },
      el('button', { type: 'button', text: 'Copiar os dados', onclick: () => copyText(msg) }),
      el('a', { class: 'btn', href: wa, target: '_blank', rel: 'noopener', text: 'Mandar pelo WhatsApp' })));
}

/** Entrar no painel do parceiro sem a senha dele: a sessão vai para a aba nova (main: o mesmo jeito do painel da revenda). */
async function entrarComo(p) {
  try {
    const r = await api(`/api/platform/parceiros/${p.id}/entrar`, { method: 'POST' });
    localStorage.setItem('disp.token.parceiro.entrar', r.token);
    window.open(r.url, '_blank', 'noopener');
  } catch (e) { toast(e.message, true); }
}

let contasCache = null;
const contas = async () => (contasCache ||= (await api('/api/platform/tenants')).map((t) => ({ id: t.id, nome: t.fantasia || t.name, tipo: t.tipo })));

export async function paintParceiros(root, aberto = null) {
  root.replaceChildren(el('p', { class: 'dim', text: 'Carregando…' }));
  contasCache = null;
  const [d, cs] = await Promise.all([api('/api/platform/parceiros'), contas()]);
  const t = d.total;
  const box = el('div', { class: 'rv-formbox' });
  const abrir = async (id, rolar = true) => {
    box.replaceChildren(el('p', { class: 'dim', text: 'Carregando…' }));
    try { box.replaceChildren(await detalhe(id, () => paintParceiros(root, id))); } catch (e) { box.replaceChildren(el('p', { class: 'dim', text: e.message })); }
    if (rolar) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const tbody = el('tbody', {}, ...d.parceiros.map((p) => el('tr', { class: 'rv-row', tabindex: 0, onclick: () => abrir(p.id), onkeydown: (e) => { if (e.key === 'Enter') abrir(p.id); } },
    el('td', {}, el('b', { text: p.fantasia || p.nome }), el('div', { class: 'dim small', text: `${p.tipo === 'pj' ? 'PJ' : 'PF'} · ${p.login}` })),
    el('td', { text: p.municipio ? `${p.municipio}/${p.uf}` : '—' }),
    el('td', { class: 'num', text: String(p.resumo.negocios) }),
    el('td', { class: 'num', text: String(p.resumo.contagem.fechado || 0) }),
    el('td', { class: 'num', text: brl(p.resumo.estimadoMensal) }),
    el('td', { class: 'num', text: brl(p.resumo.aReceber) }),
    el('td', {}, el('span', { class: `rv-st ${p.ativo ? 'active' : 'suspended'}`, text: p.ativo ? 'Ativo' : 'Inativo' })))));
  if (!d.parceiros.length) tbody.append(el('tr', {}, el('td', { colspan: 7, class: 'dim', text: 'Nenhum parceiro comercial ainda.' })));
  const selConta = el('select', {}, ...cs.map((c) => opt(String(c.id), `#${c.id} ${c.nome}`, Number(c.id) === Number(d.contaDemo))));
  selConta.addEventListener('change', async () => { try { await api('/api/platform/parceiros/config', { method: 'PUT', body: { contaDemo: Number(selConta.value) } }); toast('Conta da demonstração trocada.'); } catch (e) { toast(e.message, true); } });
  root.replaceChildren(
    el('div', { class: 'kpis' }, kpi(String(d.parceiros.length), 'parceiros'), kpi(brl(t.estimadoMensal), 'comissão estimada por mês'), kpi(brl(t.confirmado), 'comissão confirmada (clientes pagaram)'), kpi(brl(t.aReceber), 'a repassar aos parceiros'), kpi(brl(t.repassado), 'já repassado')),
    el('div', { class: 'card', style: 'margin-top:16px' },
      el('div', { class: 'rv-bar' }, el('span', { class: 'dim', text: 'Parceiros comerciais indicam clientes e ganham a % que você define em cada negócio. O painel deles fica em www.digitalisp.com.br/revenda/.' }),
        el('button', { class: 'primary', type: 'button', text: '+ Novo parceiro', onclick: () => { box.replaceChildren(formParceiro(null, (id) => paintParceiros(root, id))); box.scrollIntoView({ behavior: 'smooth' }); } })),
      el('div', { class: 'rv-scroll' }, el('table', { class: 'rv-table' },
        el('thead', {}, el('tr', {}, ...['Parceiro', 'Cidade', 'Negócios', 'Fechados', 'Estimado/mês', 'A repassar', 'Situação'].map((h) => el('th', { text: h })))), tbody))),
    el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', { text: 'Demonstração dos parceiros' }),
      el('p', { class: 'dim', text: 'O link de demonstração de cada parceiro mostra os layouts de demonstração (ou o rodízio salvo) desta conta:' }), selConta),
    box);
  if (aberto) await abrir(aberto, false);
}

/* ------------------------------------------------------------------ cadastro do parceiro */
function formParceiro(p, done) {
  const lugar = ufCidadeSelects({ uf: p?.uf, municipio: p?.municipio });
  // o login acompanha o e-mail enquanto a pessoa não muda o login à mão
  const login = inp('login', p?.login, { required: true, autocapitalize: 'none' });
  let loginManual = Boolean(p?.login && p.login !== p.email);
  login.addEventListener('input', () => { loginManual = login.value.trim() !== ''; });
  const email = inp('email', p?.email, { type: 'email' });
  email.addEventListener('input', () => { if (!loginManual) login.value = email.value.trim().toLowerCase(); });
  const f = el('form', { class: 'card rv-grid2' },
    el('h3', { class: 'rv-f full', text: p ? `Editar: ${p.nome}` : 'Novo parceiro comercial' }),
    field('Tipo', el('select', { name: 'tipo' }, opt('pf', 'Pessoa física (CPF)', p?.tipo !== 'pj'), opt('pj', 'Pessoa jurídica (CNPJ)', p?.tipo === 'pj'))),
    field('Nome (razão social ou nome completo)', inp('nome', p?.nome, { required: true })),
    field('Nome fantasia / apelido', inp('fantasia', p?.fantasia)),
    field('CPF ou CNPJ', inp('documento', p?.documento)),
    field('E-mail', email),
    field('Telefone / WhatsApp', inp('telefone', fone(p?.telefone), { placeholder: '(00) 00000-0000' })),
    field('UF', lugar.uf),
    field('Cidade', lugar.cidade),
    field('Tipo da chave PIX', el('select', { name: 'pixTipo' }, ...Object.entries(PIX).map(([k, v]) => opt(k, v, (p?.pixTipo || '') === k)))),
    field('Chave PIX (para o repasse)', inp('pixChave', p?.pixChave)),
    field('Banco / agência / conta (opcional)', inp('banco', p?.banco), { full: true }),
    field('Comissão padrão (%)', inp('comissaoPadrao', pctIn(p?.comissaoPadrao), { inputmode: 'decimal' }), { hint: 'Sugestão para os negócios novos; você ajusta negócio por negócio.' }),
    field('Login do parceiro', login, { hint: 'Preenchido com o e-mail; mude se quiser outro.' }),
    p ? field('Situação', el('select', { name: 'ativo' }, opt('1', 'Ativo', p.ativo), opt('0', 'Inativo (não entra, links param)', !p.ativo))) : el('p', { class: 'rv-f full dim small', text: 'A senha inicial é gerada sozinha e vai por e-mail com o link e o login (se o e-mail estiver configurado em Integrações). No primeiro acesso o parceiro cria a dele.' }),
    field('Observações internas (contrato, combinado)', el('textarea', { name: 'obs', rows: 2, text: p?.obs || '' }), { full: true }),
    el('div', { class: 'rv-f full rv-actions' }, el('button', { class: 'primary', type: 'submit', text: p ? 'Salvar' : 'Cadastrar parceiro' })));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    b.comissaoPadrao = b.comissaoPadrao === '' ? null : b.comissaoPadrao;
    if (p) b.ativo = b.ativo === '1';
    delete b.senha;
    try {
      const r = await api(p ? `/api/platform/parceiros/${p.id}` : '/api/platform/parceiros', { method: p ? 'PATCH' : 'POST', body: b });
      toast(p ? 'Parceiro salvo.' : 'Parceiro cadastrado.');
      await done(r.parceiro.id);
      if (!p && r.acesso?.senha) document.getElementById('pcAcesso')?.replaceChildren(cartaoAcesso('Parceiro cadastrado: o acesso', r.parceiro.fantasia || r.parceiro.nome, r.parceiro.telefone, { ...r.acesso, link: r.acesso.link || PAINEL, email: r.email }));
    } catch (ex) { toast(ex.message, true); }
  });
  return f;
}

/* ------------------------------------------------------------------ o parceiro aberto: dados, links, negócios e lançamentos */
async function detalhe(id, refresh) {
  const [d, cs] = await Promise.all([api(`/api/platform/parceiros/${id}`), contas()]);
  const p = d.parceiro; const r = d.resumo;
  const acoes = el('div', { class: 'rv-actions' },
    el('button', { type: 'button', text: 'Gerar nova senha', onclick: async () => {
      if (!confirm(`Gerar uma senha nova para ${p.nome}? A atual deixa de valer.`)) return;
      try { const x = await api(`/api/platform/parceiros/${p.id}/senha`, { method: 'POST' }); document.getElementById('pcAcesso')?.replaceChildren(cartaoAcesso('Senha nova do parceiro', p.fantasia || p.nome, p.telefone, { ...x, link: x.link || PAINEL })); } catch (e) { toast(e.message, true); }
    } }),
    // o link de redefinição por e-mail (1 hora, uso único): o parceiro cria a senha dele, a atual vale até lá
    el('button', { type: 'button', text: 'Redefinir senha (link por e-mail)', onclick: async () => {
      if (!p.email) { toast('O parceiro não tem e-mail no cadastro. Preencha o e-mail ou use "Gerar nova senha".', true); return; }
      if (!confirm(`Mandar para ${p.email} um link para ${p.nome} criar a senha nova? O link vale 1 hora.`)) return;
      try {
        const x = await api(`/api/platform/parceiros/${p.id}/redefinir`, { method: 'POST' });
        if (x.email.enviado) toast(`Link de redefinição enviado para ${x.email.para}.`); else toast(`E-mail não enviado: ${x.email.motivo}.`, true);
      } catch (e) { toast(e.message, true); }
    } }),
    el('button', { type: 'button', class: 'primary', text: 'Entrar como o parceiro (sem senha)', onclick: () => entrarComo(p) }),
    el('button', { type: 'button', text: 'Copiar endereço do painel', onclick: () => copyText(PAINEL) }));
  const linkLinha = (t, u) => el('p', {}, el('b', { text: `${t}: ` }), u ? el('a', { href: u, target: '_blank', rel: 'noopener', text: u }) : '—', ' ', u ? el('button', { type: 'button', class: 'small', text: 'Copiar', onclick: () => copyText(u) }) : null);

  // negócios
  const negs = el('tbody', {}, ...d.negocios.map((n) => linhaNegocio(n, cs, refresh)));
  if (!d.negocios.length) negs.append(el('tr', {}, el('td', { colspan: 9, class: 'dim', text: 'Nenhum negócio ainda.' })));
  // lançamentos
  const lans = el('tbody', {}, ...d.lancamentos.map((l) => el('tr', {},
    el('td', { text: mesBr(l.referencia) }), el('td', { text: l.clienteNome || `#${l.negocioId}` }),
    el('td', { class: 'num', text: brl(l.valorPagoCents) }), el('td', { class: 'num', text: pctTxt(l.comissaoPct) }), el('td', { class: 'num', text: brl(l.comissaoCents) }),
    el('td', { text: dataBr(l.pagoEm) }),
    el('td', {}, el('label', { class: 'dim' }, el('input', { type: 'checkbox', checked: l.repassadoEm ? true : null, onchange: async (e) => {
      try { await api(`/api/platform/parceiros/lancamentos/${l.id}`, { method: 'PATCH', body: { repassado: e.target.checked } }); await refresh(); } catch (ex) { toast(ex.message, true); }
    } }), l.repassadoEm ? ` ${dataBr(l.repassadoEm)}` : ' não')),
    el('td', {}, el('button', { type: 'button', class: 'small', text: 'Apagar', onclick: async () => {
      if (!confirm('Apagar este lançamento (pagamento registrado por engano)?')) return;
      try { await api(`/api/platform/parceiros/lancamentos/${l.id}`, { method: 'DELETE' }); await refresh(); } catch (ex) { toast(ex.message, true); }
    } })))));
  if (!d.lancamentos.length) lans.append(el('tr', {}, el('td', { colspan: 8, class: 'dim', text: 'Nenhum pagamento registrado.' })));

  const novoNeg = el('div');
  return el('div', { style: 'display:grid;gap:16px;margin-top:16px' },
    el('div', { id: 'pcAcesso' }),
    el('div', { class: 'kpis' }, kpi(brl(r.estimadoMensal), 'estimado por mês'), kpi(brl(r.potencial), 'potencial em aberto'), kpi(brl(r.confirmado), 'confirmado'), kpi(brl(r.aReceber), 'a repassar'), kpi(brl(r.repassado), 'repassado')),
    formParceiro(p, refresh),
    el('div', { class: 'card' }, el('h3', { text: 'Acesso e links de demonstração' }),
      el('p', {}, el('b', { text: 'Painel: ' }), `${PAINEL} · login `, el('code', { text: p.login }), p.lastLogin ? ` · último acesso ${dataBr(p.lastLogin)}` : ' · ainda não entrou'),
      linkLinha('Demonstração (para o cliente)', d.links.demo), linkLinha('Controle (celular do parceiro)', d.links.controle),
      acoes,
      el('button', { type: 'button', text: 'Gerar novos links de demonstração', onclick: async () => { if (!confirm('Trocar os dois links? Os atuais param de abrir.')) return; try { await api(`/api/platform/parceiros/${p.id}/links`, { method: 'POST', body: { qual: 'ambos' } }); await refresh(); } catch (e) { toast(e.message, true); } } })),
    el('div', { class: 'card' },
      el('div', { class: 'rv-bar' }, el('h3', { text: 'Negócios (clientes indicados)' }),
        el('button', { class: 'primary', type: 'button', text: '+ Novo negócio', onclick: () => novoNeg.replaceChildren(formNegocio(p, cs, refresh)) })),
      novoNeg,
      el('p', { class: 'dim', text: 'Defina a mensalidade e a % de cada negócio. "Fechado" conta no estimado. Ao receber do cliente, use "Pagou" para registrar: vira confirmado com a % do momento.' }),
      el('div', { class: 'rv-scroll' }, el('table', { class: 'rv-table' },
        el('thead', {}, el('tr', {}, ...['Cliente', 'Situação', 'Mensalidade (R$)', '%', 'Comissão', 'Conta vinculada', 'Telas', 'Estimado', ''].map((h) => el('th', { text: h })))), negs))),
    el('div', { class: 'card' },
      el('div', { class: 'rv-bar' }, el('h3', { text: 'Pagamentos e repasses' }),
        el('button', { type: 'button', text: `Marcar tudo como repassado (${brl(r.aReceber)})`, disabled: r.aReceber > 0 ? null : true, onclick: async () => {
          if (!confirm(`Marcar ${brl(r.aReceber)} como repassado a ${p.nome}?${p.pixChave ? `\n\nPIX: ${p.pixChave}` : ''}`)) return;
          try { await api(`/api/platform/parceiros/${p.id}/repassar`, { method: 'POST' }); toast('Repasse registrado.'); await refresh(); } catch (e) { toast(e.message, true); }
        } })),
      el('div', { class: 'rv-scroll' }, el('table', { class: 'rv-table' },
        el('thead', {}, el('tr', {}, ...['Mês', 'Cliente', 'Pago pelo cliente', '%', 'Comissão', 'Pago em', 'Repassado', ''].map((h) => el('th', { text: h })))), lans))));
}

function selContas(cs, atual) {
  return el('select', { name: 'tenantId' }, opt('', '— sem conta —', !atual), ...cs.map((c) => opt(String(c.id), `#${c.id} ${c.nome}`, Number(atual) === Number(c.id))));
}

function linhaNegocio(n, cs, refresh) {
  const st = el('select', {}, ...Object.entries(STATUS).map(([k, v]) => opt(k, v, n.status === k)));
  const mens = el('input', { value: centsIn(n.mensalidadeCents), inputmode: 'decimal', size: 8 });
  const pc = el('input', { value: pctIn(n.comissaoPct), inputmode: 'decimal', size: 5, placeholder: 'a definir' });
  const modo = el('select', {}, opt('recorrente', 'Mensal', n.comissaoModo !== 'unica'), opt('unica', 'Uma vez', n.comissaoModo === 'unica'));
  const conta = selContas(cs, n.tenantId);
  const salvar = async () => {
    const m = toCents(mens.value);
    if (Number.isNaN(m)) { toast('Mensalidade inválida.', true); return; }
    try {
      await api(`/api/platform/parceiros/negocios/${n.id}`, { method: 'PATCH', body: { status: st.value, mensalidadeCents: m, comissaoPct: pc.value === '' ? null : pc.value, comissaoModo: modo.value, tenantId: conta.value || null } });
      toast('Negócio salvo.'); await refresh();
    } catch (e) { toast(e.message, true); }
  };
  const pagou = async () => {
    const ref = prompt('Mês de referência do pagamento (AAAA-MM):', mesAtual());
    if (!ref) return;
    const v = prompt('Valor que o cliente pagou (R$):', centsIn(n.mensalidadeCents));
    if (v == null) return;
    const c = toCents(v);
    if (c == null || Number.isNaN(c)) { toast('Valor inválido.', true); return; }
    try { await api(`/api/platform/parceiros/negocios/${n.id}/pagamentos`, { method: 'POST', body: { referencia: ref.trim(), valorPagoCents: c } }); toast('Pagamento registrado: comissão confirmada.'); await refresh(); } catch (e) { toast(e.message, true); }
  };
  const info = [n.contato, fone(n.telefone), n.email, n.municipio && `${n.municipio}/${n.uf}`, n.segmento].filter(Boolean).join(' · ');
  return el('tr', {},
    el('td', {}, el('b', { text: n.clienteNome }), el('div', { class: 'dim small', text: info || (n.origem === 'parceiro' ? 'indicado pelo parceiro' : '') }), n.obsParceiro ? el('div', { class: 'dim small', text: `Parceiro: ${n.obsParceiro}` }) : null),
    el('td', {}, st), el('td', {}, mens), el('td', {}, pc), el('td', {}, modo), el('td', {}, conta),
    el('td', { class: 'num', text: n.telasNoAr != null ? `${n.telasNoAr} no ar` : `${n.telasPrevistas} prev.` }),
    el('td', { class: 'num', text: brl(n.estimadoCents) }),
    el('td', {}, el('button', { type: 'button', class: 'small primary', text: 'Salvar', onclick: salvar }), ' ', el('button', { type: 'button', class: 'small', text: 'Pagou', onclick: pagou })));
}

function formNegocio(p, cs, refresh) {
  const lugar = ufCidadeSelects();
  const f = el('form', { class: 'rv-grid2', style: 'margin:10px 0 16px' },
    field('Cliente', inp('clienteNome', '', { required: true }), { full: true }),
    field('Tipo', el('select', { name: 'clienteTipo' }, opt('pj', 'Empresa (CNPJ)', true), opt('pf', 'Pessoa física (CPF)'))),
    field('CPF/CNPJ', inp('documento')),
    field('Contato', inp('contato')), field('Telefone', inp('telefone', '', { placeholder: '(00) 00000-0000' })), field('E-mail', inp('email', '', { type: 'email' })),
    field('UF', lugar.uf), field('Cidade', lugar.cidade),
    field('Telas previstas', inp('telasPrevistas', '1', { type: 'number', min: 0 })),
    field('Mensalidade (R$)', inp('mensalidade', '', { inputmode: 'decimal' })),
    field('% do parceiro', inp('comissaoPct', pctIn(p.comissaoPadrao), { inputmode: 'decimal' })),
    field('Comissão', el('select', { name: 'comissaoModo' }, opt('recorrente', 'Todo mês', true), opt('unica', 'Uma vez só'))),
    field('Situação', el('select', { name: 'status' }, ...Object.entries(STATUS).map(([k, v]) => opt(k, v, k === 'negociacao')))),
    field('Conta vinculada', selContas(cs, null)),
    el('div', { class: 'rv-f full rv-actions' }, el('button', { class: 'primary', type: 'submit', text: 'Cadastrar negócio' })));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(f));
    const m = toCents(b.mensalidade); delete b.mensalidade;
    if (Number.isNaN(m)) { toast('Mensalidade inválida.', true); return; }
    b.mensalidadeCents = m; b.telasPrevistas = Number(b.telasPrevistas || 0); b.tenantId = b.tenantId || null;
    if (b.comissaoPct === '') b.comissaoPct = null;
    try { await api(`/api/platform/parceiros/${p.id}/negocios`, { method: 'POST', body: b }); toast('Negócio cadastrado.'); await refresh(); } catch (ex) { toast(ex.message, true); }
  });
  return f;
}

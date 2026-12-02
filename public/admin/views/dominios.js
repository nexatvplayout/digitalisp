// Domínio próprio (white-label): o painel e a entrada das telas no endereço da revenda ou do cliente (ex.:
// telas.suaempresa.com.br). Domínios automáticos: o sistema cria a zona na conta da DIGITAL ISP no Cloudflare e os
// registros; o cliente só troca os 2 nameservers no registro.br. Rotas: /api/dominios (server/dominios.js).
import { el, api, toast, guard, copyText } from '../lib.js';

const ESTADO = {
  ativo: ['ok', 'Ativo'], conferindo: ['wait', 'Conferindo'], cadastrado: ['wait', 'Cadastrado'], conflito: ['bad', 'Registros em conflito'],
  erro: ['bad', 'Com erro'], 'aguardando os nameservers': ['wait', 'Aguardando os nameservers'], 'aguardando a plataforma': ['wait', 'Aguardando a plataforma'],
  'emitindo o certificado': ['wait', 'Emitindo o certificado'], 'aguardando o DNS': ['wait', 'Aguardando o DNS'],
};
const RECARGA_MS = 60000;
let recarga = null; // a recarga automática da tela (uma só)

const copiar = (t) => () => copyText(t);
const pendente = (x) => x.modo === 'cloudflare-zona' && (x.status !== 'verified' || x.httpsStatus !== 'ativo') && x.estado !== 'aguardando a plataforma';

function etapas(x) {
  return el('ol', { class: 'dm-etapas' }, ...x.etapas.map((e) => el('li', { class: e.feito ? 'ok' : 'wait' },
    el('span', { class: 'dm-marca', 'aria-hidden': 'true', text: e.feito ? '✓' : '○' }), ' ', el('span', { text: e.nome }),
    e.detalhe ? el('span', { class: 'small dim', text: ` · ${e.detalhe}` }) : null,
    el('span', { class: 'sr-only', text: e.feito ? ' (feito)' : ' (pendente)' }))));
}
function nameservers(x) {
  if (!x.nameservers.length || x.zonaStatus === 'active') return null;
  return el('div', { class: 'dm-ns' },
    el('p', { class: 'small', text: 'Falta só uma coisa: no registro.br, troque os servidores DNS do domínio por estes dois (Domínio → DNS → Alterar servidores DNS). A troca pode levar de minutos a algumas horas.' }),
    el('table', { class: 'tbl dm-tbl' }, el('tbody', {}, ...x.nameservers.map((ns, i) => el('tr', {},
      el('td', { class: 'dim small', text: `Servidor ${i + 1}` }),
      el('td', {}, el('code', { text: ns })),
      el('td', {}, el('button', { type: 'button', class: 'btn small', text: 'Copiar', onclick: copiar(ns) })))))),
    x.zona && x.zona !== x.hostname ? el('p', { class: 'small dim', text: `Os servidores DNS são do domínio ${x.zona} inteiro (é ele que fica no registro.br).` }) : null);
}
function conflitos(x, again) {
  if (!x.conflitos.length) return null;
  const substituir = guard(async () => {
    if (!confirm(`Substituir ${x.conflitos.length === 1 ? 'o registro' : `os ${x.conflitos.length} registros`} de ${x.hostname} no Cloudflare? O valor atual é guardado e volta se você excluir o domínio depois.`)) return;
    await api(`/api/dominios/${x.id}/substituir`, { method: 'POST', body: { confirmar: true } });
    toast('Registros substituídos.'); await again();
  });
  return el('div', { class: 'dm-conf' },
    el('p', { class: 'small', text: 'Já existem registros com o mesmo nome apontando para outro lugar. Nada foi trocado: confira e, se puder trocar, substitua.' }),
    el('table', { class: 'tbl dm-tbl' },
      el('thead', {}, el('tr', {}, ...['Tipo', 'Nome', 'Valor atual', 'Valor novo'].map((h) => el('th', { text: h })))),
      el('tbody', {}, ...x.conflitos.map((c) => el('tr', {}, el('td', {}, el('b', { text: c.type })), el('td', {}, el('code', { text: c.name })), el('td', {}, el('code', { text: c.atual })), el('td', {}, el('code', { text: c.novo })))))),
    el('div', { class: 'pf-btns left' }, el('button', { type: 'button', class: 'btn small danger', text: 'Substituir os registros', onclick: substituir })));
}
function registrosAntigos(x) {
  if (!x.records?.length || x.estado === 'ativo') return null;
  return el('table', { class: 'tbl dm-tbl' },
    el('thead', {}, el('tr', {}, ...['Tipo', 'Nome', 'Valor'].map((h) => el('th', { text: h })))),
    el('tbody', {}, ...x.records.map((r) => el('tr', {}, el('td', {}, el('b', { text: r.type })), el('td', {}, el('code', { text: r.name })), el('td', {}, el('code', { text: r.value }))))));
}
/**
 * A exclusão num diálogo: o domínio sai do cadastro E da Cloudflare, sempre. Antes de confirmar, a tela pergunta ao servidor
 * (GET …/exclusao) o que sai e, se a zona inteira sai, avisa quando o domínio ainda usa os nameservers da DIGITAL ISP. Se a
 * consulta não responder, não avisa nem trava.
 */
function excluir(x, again) {
  const novo = x.modo === 'cloudflare-zona';
  const dlg = el('dialog', { class: 'fx-dlg pf-dlg' });
  const fechar = () => { dlg.close(); dlg.remove(); };
  const ir = guard(async () => {
    btn.disabled = true;
    try {
      const r = await api(`/api/dominios/${x.id}`, { method: 'DELETE' });
      fechar();
      toast(r?.pendente ? `${x.hostname} retirado. A limpeza na Cloudflare ficou para depois: o sistema tenta de novo sozinho a cada 10 minutos.` : `${x.hostname} retirado${novo && x.zona ? ' (também da Cloudflare)' : ''}.`);
      await again();
    } finally { btn.disabled = false; }
  });
  const btn = el('button', { type: 'button', class: 'btn danger', text: 'Excluir', onclick: ir });
  const oQueSai = el('p', { class: 'small dim', text: 'Sai também da Cloudflare: a zona, se foi criada pelo sistema e nenhum outro domínio a usa; senão, só os registros que o sistema criou (os substituídos voltam como estavam). Se a Cloudflare não responder agora, o sistema termina a limpeza sozinho depois.' });
  const aviso = el('div', { class: 'dm-aviso' });
  if (novo && x.zona) {
    api(`/api/dominios/${x.id}/exclusao`).then((p) => {
      if (!dlg.isConnected || !p) return;
      if (p.apagaZona) oQueSai.textContent = `A zona ${p.zona} foi criada pelo sistema e nenhum outro domínio a usa: ela sai inteira da Cloudflare.`;
      else if (p.soRegistros) oQueSai.textContent = `A zona ${p.zona} fica (já existia ou outro domínio a usa): saem só os registros que o sistema criou, e os substituídos voltam como estavam.`;
      if (p.delegado === true) {
        const antes = Array.isArray(p.nameserversOriginais) && p.nameserversOriginais.length ? ` (${p.nameserversOriginais.join(', ')})` : '';
        aviso.replaceChildren(el('p', { class: 'small ig-res bad', role: 'alert', text: `Este domínio ainda usa os nameservers da DIGITAL ISP: ao excluir, o site e o e-mail dele param até o dono voltar os nameservers antigos${antes} no registro.br.` }));
      }
    }).catch(() => {}); // sem resposta: sem aviso, e a exclusão segue liberada
  }
  dlg.append(
    el('header', { class: 'pf-dlg-head' }, el('h3', { text: `Excluir ${x.hostname}` }), el('button', { type: 'button', class: 'btn small', text: 'Fechar', onclick: fechar })),
    el('div', { class: 'pf-dlg-body' },
      el('p', { text: 'O endereço deixa de abrir o painel e a entrada com a sua marca.' }),
      novo && x.zona ? aviso : null,
      novo && x.zona ? oQueSai : null),
    el('footer', { class: 'pf-dlg-foot' }, el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: fechar }), btn));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

export async function paintDominios(root) {
  if (recarga) { clearTimeout(recarga); recarga = null; }
  if (!root.childElementCount) root.replaceChildren(el('p', { class: 'dim', text: 'Carregando…' }));
  const d = await api('/api/dominios');
  const again = () => paintDominios(root);
  const conta = await api('/api/conta').catch(() => ({}));
  const lista = conta.tipo === 'revenda' ? await api('/api/revenda/clientes').catch(() => []) : [];
  const clientes = Array.isArray(lista) ? lista : lista?.clientes || [];
  const host = el('input', { type: 'text', placeholder: 'suaempresa.com.br ou telas.suaempresa.com.br', autocomplete: 'off', 'aria-label': 'Endereço' });
  const para = el('select', { 'aria-label': 'Para quem' }, el('option', { value: '', text: conta.tipo === 'revenda' ? 'A minha revenda' : 'A minha conta' }), ...clientes.map((c) => el('option', { value: String(c.id), text: `Cliente: ${c.name}` })));
  const add = guard(async () => {
    const r = await api('/api/dominios', { method: 'POST', body: { hostname: host.value, ...(para.value ? { tenantId: Number(para.value) } : {}) } });
    toast(r.conflitos?.length ? 'Domínio cadastrado, mas há registros em conflito: confira abaixo.' : r.nameservers?.length ? 'Domínio cadastrado. Agora troque os nameservers no registro.br.' : 'Domínio cadastrado.');
    await again();
  });
  const verificar = (x) => guard(async () => {
    const r = await api(`/api/dominios/${x.id}/verificar`, { method: 'POST' });
    toast(r.estado === 'ativo' ? (r.httpsStatus && r.httpsStatus !== 'ativo' ? `Domínio ativo; https: ${r.httpsStatus}.` : 'Domínio ativo!') : `Ainda: ${(ESTADO[r.estado] || [, r.estado])[1]}. A troca dos nameservers pode levar algumas horas.`);
    await again();
  });
  const cards = d.domains.map((x) => {
    const [cls, txt] = ESTADO[x.estado] || ['wait', x.estado];
    return el('div', { class: 'card dm-card' },
      el('div', { class: 'ig-head' }, el('h3', { text: x.hostname }), el('span', { class: `ig-chip ${cls}`, text: txt }), x.principal ? el('span', { class: 'ig-chip ok', text: 'Principal' }) : null),
      x.www ? el('p', { class: 'small dim', text: `Também responde em ${x.www}.` }) : null,
      x.principal ? el('p', { class: 'small', text: `Endereço principal da conta ${x.conta}: os links que o sistema gera (a entrada dos clientes, o totem, o guichê e as salas da senha) saem em https://${x.hostname}.` }) : null,
      el('p', { class: 'small dim', text: `Conta: ${x.conta}${x.estado === 'ativo' ? ` · abre a entrada com a marca dela em https://${x.hostname}` : ''}` }),
      x.etapas?.length ? etapas(x) : null,
      x.estado === 'aguardando a plataforma' ? el('p', { class: 'small', text: 'A equipe da DIGITAL ISP ainda está ligando a configuração automática. Quando ligar, a zona e os registros são criados sozinhos e os nameservers aparecem aqui.' }) : null,
      nameservers(x),
      conflitos(x, again),
      x.antigo ? registrosAntigos(x) : null,
      x.aviso ? el('p', { class: 'small dim', text: x.aviso }) : null,
      x.lastError ? el('p', { class: 'small ig-res bad', text: x.lastError }) : null,
      el('div', { class: 'pf-btns left' },
        x.estado === 'ativo' && d.pode && !x.principalEscolhido ? el('button', { type: 'button', class: 'btn small primary', text: 'Usar como principal', onclick: guard(async () => { await api(`/api/dominios/${x.id}/principal`, { method: 'PUT', body: { on: true } }); toast(`${x.hostname} é agora o endereço principal.`); await again(); }) }) : null,
        x.estado === 'ativo' ? el('a', { class: 'btn small', href: `https://${x.hostname}`, target: '_blank', rel: 'noopener', text: 'Abrir' }) : null,
        x.estado !== 'ativo' || x.httpsStatus !== 'ativo' ? el('button', { type: 'button', class: 'btn small primary', text: 'Verificar agora', onclick: verificar(x) }) : null,
        el('button', { type: 'button', class: 'btn small danger', text: 'Excluir', onclick: () => excluir(x, again) })));
  });
  root.replaceChildren(
    el('p', { class: 'dim', text: 'Use o seu próprio endereço para o painel e para a entrada das telas, com a sua marca. Cada conta pode ter até 5 endereços.' }),
    d.pode ? el('p', { class: 'dim small', text: 'O endereço principal é o domínio ATIVO que vai nos links que o sistema gera para você e para os seus clientes (a entrada /c/ dos clientes, o totem, o guichê e as salas da senha). Sem escolha, vale o ativo mais antigo; sem domínio ativo, os links seguem no endereço da DIGITAL ISP.' }) : null,
    d.pode ? el('div', { class: 'card' },
      el('h3', { text: 'Novo domínio' }),
      el('div', { class: 'dm-add' }, host, clientes.length ? para : null, el('button', { type: 'button', class: 'btn primary', text: 'Cadastrar', onclick: add })),
      el('p', { class: 'small', text: 'Atenção: mesmo cadastrando um subdomínio (ex.: telas.suaempresa.com.br), a zona criada no Cloudflare é a do domínio inteiro (suaempresa.com.br), e a troca dos nameservers no registro.br vale para o domínio todo. Os registros que você já tem (como o e-mail) são importados para a zona; confira-os antes de trocar.' }),
      el('details', { class: 'dm-help' }, el('summary', { text: 'Como funciona (passo a passo)' }),
        el('ol', {},
          el('li', { text: 'Cadastre aqui o seu domínio (suaempresa.com.br, que já vem com o www) ou um subdomínio (telas.suaempresa.com.br).' }),
          el('li', { text: 'O sistema cria a zona do domínio na conta da DIGITAL ISP no Cloudflare e os registros que apontam para o nosso servidor.' }),
          el('li', { text: 'No registro.br: Domínio → DNS → Alterar servidores DNS. Troque pelos 2 nameservers que aparecem no cartão do domínio (use o botão Copiar).' }),
          el('li', { text: 'Pronto: o sistema confere sozinho de tempos em tempos (ou clique em "Verificar agora"). Quando a zona fica ativa, o certificado de segurança (https) sai em seguida.' }),
          el('li', { text: 'Se já existir um registro com o mesmo nome apontando para outro lugar, nada é trocado: o cartão mostra o conflito e você decide se substitui.' }))))
      : el('div', { class: 'card' }, el('p', { text: 'O domínio próprio faz parte do módulo "Marca própria". Peça a liberação no seu plano.' })),
    d.domains.length ? el('div', { class: 'ig-grid dm-grid' }, ...cards) : el('p', { class: 'dim', text: 'Nenhum domínio próprio ainda.' }));

  // recarga automática leve enquanto houver domínio pendente; para quando a tela sai (fora do documento ou escondida)
  if (d.domains.some(pendente)) {
    recarga = setTimeout(function tick() {
      recarga = null;
      if (!root.isConnected || root.offsetParent === null) return;
      if (document.hidden || (root.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName))) { recarga = setTimeout(tick, RECARGA_MS); return; } // digitando: espera
      paintDominios(root).catch(() => {});
    }, RECARGA_MS);
  }
}

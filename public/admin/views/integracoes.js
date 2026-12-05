// Superadmin · Integrações: de onde vêm os dados das telas (clima, cotações, notícias, CEP, mapa, rádios, agendas), o
// WhatsApp (pelo WhatsApp Web, sem chave) e o que ainda falta contratar (boleto e Pix, e-mail). O clima tem a fonte escolhida aqui; a chave do plano comercial
// é digitada aqui pelo dono e fica cifrada no servidor (nunca volta à tela). Rotas: /api/platform/integracoes (server/integracoes.js).
import { el, api, toast, guard } from '../lib.js';

const card = (...kids) => el('div', { class: 'card ig-card' }, ...kids);
const chip = (ok, text) => el('span', { class: `ig-chip ${ok ? 'ok' : ok === false ? 'bad' : 'wait'}`, text });

function testar(id, out) {
  return guard(async () => {
    out.className = 'small ig-res'; out.textContent = 'Testando…';
    const r = await api(`/api/platform/integracoes/${id}/testar`, { method: 'POST' });
    out.className = `small ig-res ${r.ok ? 'ok' : 'bad'}`;
    out.textContent = `${r.ok ? '✓' : '✗'} ${r.message}${r.latencyMs != null ? ` (${r.latencyMs} ms)` : ''}`;
  });
}

function climaCard(c, again) {
  const sel = el('select', { 'aria-label': 'Fonte do clima' }, ...c.providers.map((p) => el('option', { value: p.id, disabled: !p.ready, selected: p.id === c.provider, text: `${p.label}${p.needsKey ? ' (com chave)' : ' (sem chave)'}${p.ready ? '' : ' · em breve'}` })));
  const key = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Chave do plano comercial (fica cifrada no servidor)' });
  const notaP = el('p', { class: 'small dim' });
  const keyBox = el('div', { class: 'ig-key' });
  const paint = () => {
    const p = c.providers.find((x) => x.id === sel.value);
    notaP.textContent = p?.note || '';
    keyBox.hidden = !p?.needsKey;
    key.placeholder = p?.keySet ? (p.keyReadable === false ? 'A chave salva ficou ilegível: digite de novo' : '•••••••• (salva; digite para trocar)') : 'Chave do plano comercial (fica cifrada no servidor)';
  };
  sel.addEventListener('change', paint);
  const out = el('p', { class: 'small ig-res' });
  const salvar = guard(async () => {
    const body = { provider: sel.value };
    if (key.value.trim()) { body.key = key.value.trim(); body.keyFor = sel.value; }
    await api('/api/platform/integracoes/clima', { method: 'PUT', body });
    key.value = '';
    toast('Fonte do clima salva. Vale na hora para todas as telas.');
    await again();
  });
  paint();
  return card(
    el('div', { class: 'ig-head' }, el('h3', { text: 'Clima e previsão' }), chip(true, `em uso: ${c.providers.find((p) => p.id === c.provider)?.label || c.provider}`)),
    el('p', { class: 'small dim', text: 'Alimenta o gadget e a zona de clima e a previsão das telas. Escolha a fonte; a troca vale na hora para todas as revendas.' }),
    el('label', { class: 'rv-f' }, el('span', { text: 'Fonte' }), sel), notaP,
    keyBox,
    el('div', { class: 'pf-btns left' }, el('button', { type: 'button', class: 'btn primary small', onclick: salvar, text: 'Salvar' }), el('button', { type: 'button', class: 'btn small', onclick: testar('clima', out), text: 'Testar agora' })),
    out,
    el('p', { class: 'small dim', text: `Cidades guardadas: ${c.cities} · consultas na última hora: ${c.callsLastHour} de ${c.limits.callsPerHour} · cada cidade é guardada por ${c.limits.cacheMin} min.` }),
    (() => { keyBox.append(el('label', { class: 'rv-f' }, el('span', { text: 'Chave' }), key)); return null; })());
}

function cloudflareCard(c, again) {
  const conta = el('input', { type: 'text', value: c.accountId || '', placeholder: c.accountReserva ? 'vazio = o da variável CLOUDFLARE_ACCOUNT_ID' : 'Account ID (32 letras e números)', autocomplete: 'off' });
  const fimTk = c.tokenFim ? ` (termina em ${c.tokenFim}${c.tokenOrigem === 'variavel' ? ', da variável CLOUDFLARE_API_TOKEN' : ''})` : '';
  const token = el('input', { type: 'password', autocomplete: 'off', placeholder: c.tokenReadable === false ? 'O token salvo ficou ilegível: digite de novo' : c.tokenSet ? `•••••••• salvo${fimTk}; digite para trocar` : 'Token da API (fica cifrado no servidor)' });
  const ipv4 = el('input', { type: 'text', value: c.ipv4 || '', placeholder: c.ipv4Reserva ? `vazio = ${c.ipv4Reserva} (SERVER_IPV4)` : 'IPv4 público do servidor', autocomplete: 'off' });
  const ipv6 = el('input', { type: 'text', value: c.ipv6 || '', placeholder: c.ipv6Reserva ? `vazio = ${c.ipv6Reserva} (SERVER_IPV6)` : 'IPv6 público do servidor (opcional)', autocomplete: 'off' });
  const proxy = el('input', { type: 'checkbox' }); proxy.checked = Boolean(c.proxied);
  const out = el('p', { class: 'small ig-res' });
  const salvar = guard(async () => {
    const body = { accountId: conta.value.trim(), ipv4: ipv4.value.trim(), ipv6: ipv6.value.trim(), proxied: proxy.checked };
    if (token.value.trim()) body.token = token.value.trim();
    await api('/api/platform/integracoes/cloudflare', { method: 'PUT', body }); token.value = ''; toast('Integração do Cloudflare salva.'); await again();
  });
  return card(
    el('div', { class: 'ig-head' }, el('h3', { text: 'Domínio próprio (Cloudflare, conta central)' }), chip(c.pronta ? true : null, c.pronta ? 'configurada' : 'a ligar')),
    el('p', { class: 'small dim', text: `Cada domínio cadastrado na aba "Domínio próprio" ganha uma zona na conta da DIGITAL ISP no Cloudflare, com os registros que apontam para este servidor; o cliente só troca os 2 nameservers no registro.br, e o certificado (https) sai no Caddy do servidor. Domínios cadastrados: ${c.dominios}.` }),
    // domínios excluídos cuja limpeza na Cloudflare falhou na hora: o servidor tenta de novo a cada 10 minutos
    c.remocoesPendentes ? el('p', { class: 'small ig-res bad', text: `${c.remocoesPendentes} ${c.remocoesPendentes === 1 ? 'remoção pendente' : 'remoções pendentes'} na Cloudflare (o servidor tenta de novo a cada 10 minutos): ${(c.remocoesPendentesLista || []).map((p) => `${p.dominio}${p.ultimoErro ? ` (${p.ultimoErro})` : ''}`).join(' · ')}` }) : null,
    el('details', {}, el('summary', { text: 'Como ligar (uma vez só)' }), el('ol', { class: 'small' },
      el('li', { text: 'Cloudflare → Meu perfil → Tokens de API → Criar token → Personalizado, com as permissões mínimas: Zone › Zone Edit, Zone › DNS Edit e Account › Account Settings Read, para a conta da DIGITAL ISP (todas as zonas da conta).' }),
      el('li', { text: 'O Account ID fica na página inicial da conta no Cloudflare (coluna da direita, "Account ID").' }),
      el('li', { text: 'O IPv4 (e o IPv6, se houver) é o endereço público deste servidor: os registros A/AAAA dos domínios apontam para ele.' }),
      el('li', { text: 'Neste servidor o firewall só deixa a Cloudflare entrar: deixe o "Proxy do Cloudflare" LIGADO. O Caddy já tem o site pega-tudo dos domínios dos clientes (certificado sob demanda, só para domínio aprovado). Detalhes em docs/SERVIDOR.md, seção "Domínio próprio (domínios automáticos)".' }))),
    el('label', { class: 'rv-f' }, el('span', { text: 'Account ID' }), conta),
    el('label', { class: 'rv-f' }, el('span', { text: 'Token da API' }), token),
    el('label', { class: 'rv-f' }, el('span', { text: 'IPv4 do servidor' }), ipv4),
    el('label', { class: 'rv-f' }, el('span', { text: 'IPv6 do servidor' }), ipv6),
    el('label', { class: 'rv-f' }, el('span', { text: 'Proxy do Cloudflare (nuvem laranja) nos registros criados' }), el('span', {}, proxy, ' ligado (padrão: desligado, "Somente DNS")')),
    el('div', { class: 'pf-btns left' }, el('button', { type: 'button', class: 'btn primary small', onclick: salvar, text: 'Salvar' }),
      el('button', { type: 'button', class: 'btn small', text: 'Testar conexão', onclick: guard(async () => { out.className = 'small ig-res'; out.textContent = 'Testando…'; const r = await api('/api/platform/integracoes/cloudflare/testar', { method: 'POST' }); out.className = `small ig-res ${r.ok ? 'ok' : 'bad'}`; out.textContent = `${r.ok ? '✓' : '✗'} ${r.message}`; }) })),
    out);
}

/** E-mail (SMTP): o acesso dos parceiros e das revendas sai por aqui (server/email.js). A senha fica cifrada no servidor. */
function emailCard(c, again) {
  const i = (name, value, attrs = {}) => el('input', { name, value: value ?? '', ...attrs });
  const host = i('host', c.host, { placeholder: 'smtp.seuprovedor.com.br' });
  const port = i('port', String(c.port || 587), { type: 'number', min: 1, max: 65535, style: 'max-width:110px' });
  const secure = el('select', { name: 'secure' }, el('option', { value: '0', text: 'STARTTLS (porta 587)', selected: !c.secure }), el('option', { value: '1', text: 'SSL direto (porta 465)', selected: c.secure }));
  const user = i('user', c.user, { placeholder: 'usuário do SMTP', autocomplete: 'off' });
  const pass = i('pass', '', { type: 'password', autocomplete: 'new-password', placeholder: c.senhaGuardada ? (c.senhaLegivel ? '•••••••• (salva; digite para trocar)' : 'A senha salva ficou ilegível: digite de novo') : 'senha do SMTP (fica cifrada no servidor)' });
  const from = i('from', c.from, { placeholder: 'nao-responda@digitalisp.com.br' });
  const fromName = i('fromName', c.fromName, { placeholder: 'DIGITAL ISP' });
  const para = i('para', '', { type: 'email', placeholder: 'e-mail para receber o teste' });
  const out = el('p', { class: 'small ig-res' });
  const lab = (t, x) => el('label', { class: 'rv-f' }, el('span', { text: t }), x);
  const salvar = guard(async () => {
    const body = { host: host.value.trim(), port: Number(port.value), secure: secure.value === '1', user: user.value.trim(), from: from.value.trim(), fromName: fromName.value.trim() };
    if (pass.value) body.pass = pass.value;
    await api('/api/platform/email', { method: 'PUT', body });
    pass.value = '';
    toast('E-mail salvo.');
    await again();
  });
  const testar = guard(async () => {
    out.className = 'small ig-res'; out.textContent = 'Enviando…';
    const r = await api('/api/platform/email/testar', { method: 'POST', body: { para: para.value.trim() } });
    out.className = `small ig-res ${r.enviado ? 'ok' : 'bad'}`;
    out.textContent = r.enviado ? `✓ Enviado para ${para.value.trim()}. Confira a caixa de entrada (e o spam).` : `✗ Não enviou: ${r.motivo}`;
  });
  return card(
    el('div', { class: 'ig-head' }, el('h3', { text: 'E-mail (SMTP)' }), chip(c.pronto ? true : null, c.pronto ? 'configurado' : 'a configurar')),
    el('p', { class: 'small dim', text: 'Usado para mandar o acesso (link, login e senha provisória) aos parceiros comerciais e às revendas no cadastro e na senha nova. Use os dados de SMTP do seu serviço de e-mail.' }),
    el('div', { class: 'rv-grid2' }, lab('Servidor SMTP', host), lab('Porta', port), lab('Segurança', secure), lab('Usuário', user), lab('Senha', pass), lab('Remetente (e-mail)', from), lab('Nome do remetente', fromName)),
    el('div', { class: 'pf-btns left' }, el('button', { type: 'button', class: 'btn small primary', text: 'Salvar', onclick: salvar })),
    el('div', { class: 'pf-btns left' }, para, el('button', { type: 'button', class: 'btn small', text: 'Enviar e-mail de teste', onclick: testar })),
    out);
}

export async function paintIntegracoes(root) {
  root.replaceChildren(el('p', { class: 'dim', text: 'Carregando…' }));
  const d = await api('/api/platform/integracoes');
  const cfc = await api('/api/platform/integracoes/cloudflare').catch(() => null);
  const em = await api('/api/platform/email').catch(() => null);
  const again = () => paintIntegracoes(root);
  const fixas = d.fixas.map((f) => {
    const out = el('p', { class: 'small ig-res' });
    return card(
      el('div', { class: 'ig-head' }, el('h3', { text: f.nome }), chip(true, 'ativa · sem chave')),
      el('p', { class: 'small', text: `Fonte: ${f.fonte}` }),
      el('p', { class: 'small dim', text: `Usada em: ${f.usa}${f.info ? ` · ${f.info}` : ''}` }),
      f.nota ? el('p', { class: 'small', text: f.nota }) : null,
      f.obs ? el('p', { class: 'small dim', text: f.obs }) : null,
      f.testavel ? el('div', { class: 'pf-btns left' }, el('button', { type: 'button', class: 'btn small', onclick: testar(f.id, out), text: 'Testar agora' })) : null,
      out);
  });
  const pend = d.pendentes.map((p) => card(
    el('div', { class: 'ig-head' }, el('h3', { text: p.nome }), chip(null, 'a contratar')),
    el('p', { class: 'small dim', text: `Para: ${p.usa}` }),
    el('p', { class: 'small', text: p.nota })));
  root.replaceChildren(
    el('p', { class: 'dim', text: 'De onde vêm os dados que as telas mostram. As fontes abertas não precisam de chave; as que dependem de contrato aparecem como "a contratar".' }),
    el('div', { class: 'ig-grid' }, em ? emailCard(em, again) : null, climaCard(d.clima, again), cfc ? cloudflareCard(cfc, again) : null, ...fixas),
    el('h3', { class: 'ig-sec', text: 'Armazenamento' }),
    el('div', { class: 'ig-grid' }, card(el('div', { class: 'ig-head' }, el('h3', { text: 'Arquivos das telas (imagens e vídeos)' }), chip(d.armazenamento.driver === 'r2', d.armazenamento.driver === 'r2' ? 'Cloudflare R2' : 'no servidor')), el('p', { class: 'small', text: d.armazenamento.nota }))),
    el('h3', { class: 'ig-sec', text: 'A contratar' }),
    el('div', { class: 'ig-grid' }, ...pend));
}

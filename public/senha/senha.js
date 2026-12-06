// DIGITAL ISP · a página do link de redefinição de senha: confere o link (GET /api/senha/redefinir/:token), pede a senha
// nova duas vezes e grava (POST /api/senha/redefinir). Depois leva para a entrada certa (/revenda/ ou /admin/).
const $ = (s) => document.querySelector(s);
const token = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
const erro = (msg) => { $('#erro').textContent = msg; $('#erro').hidden = !msg; };
async function api(url, opts = {}) {
  const r = await fetch(url, { method: opts.method || 'GET', headers: opts.body ? { 'Content-Type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não deu certo. Tente de novo.');
  return j;
}
const entrar = (url, texto) => Object.assign(document.createElement('a'), { href: url, className: 'pc-sec', textContent: texto });

async function abrir() {
  if (!token) { $('#quem').textContent = 'Link incompleto. Abra o link do e-mail inteiro ou peça outro em "Esqueci minha senha".'; return; }
  try {
    const j = await api(`/api/senha/redefinir/${encodeURIComponent(token)}`);
    $('#quem').textContent = `Olá, ${j.nome}! Escolha a senha nova do login ${j.login}.`;
    document.forms.fNova.login.value = j.login;
    for (const id of ['#lNova', '#lRepete', '#salvar']) $(id).hidden = false;
    document.forms.fNova.nova.focus();
  } catch (e) {
    $('#quem').textContent = e.message;
    $('#pronto').hidden = false;
    $('#pronto').replaceChildren(entrar('/revenda/', 'Parceiro: ir para o login'), ' ', entrar('/admin/', 'Painel: ir para o login'));
  }
}

$('#fNova').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget; erro('');
  if (f.nova.value !== f.repete.value) { erro('As duas senhas não são iguais.'); return; }
  $('#salvar').disabled = true;
  try {
    const j = await api('/api/senha/redefinir', { method: 'POST', body: { token, senha: f.nova.value } });
    for (const id of ['#lNova', '#lRepete', '#salvar']) $(id).hidden = true;
    $('#quem').textContent = `Pronto! A senha nova do login ${j.login} já vale. Entre com ela.`;
    $('#pronto').hidden = false;
    $('#pronto').replaceChildren(entrar(j.entrada, 'Entrar agora'));
    history.replaceState(null, '', '/redefinir-senha/'); // o link já foi usado: some da barra de endereço
  } catch (ex) { erro(ex.message); $('#salvar').disabled = false; }
});
abrir();

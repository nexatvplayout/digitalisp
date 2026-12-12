// DIGITAL ISP · o LINK PÚBLICO da demonstração (/demo/<token>): lê /api/demo-publica/<token> e passa os layouts no mesmo
// relógio do rodízio das TVs (startedAt e seconds, com a hora do servidor): pessoas diferentes veem o mesmo layout ao mesmo
// tempo. Recarrega os dados a cada minuto. O desenho e os vídeos vêm do núcleo da prévia ao vivo (public/shared/tvcorp-palco.js).
import { montarPalco } from '../shared/tvcorp-palco.js'; // relativo: vale em /demo-arquivos/ e em /_v/<versão>/demo/

// /demo/<token> (o link público da conta) ou /revenda/demo/<token> (antes /parceiro/demo/; o link do PARCEIRO COMERCIAL, que o celular dele controla
// pelo link de controle: rodízio automático ou um layout fixo, e o nome do cliente na faixa; server/parceiros.js)
const partes = location.pathname.split('/').filter(Boolean);
const PARCEIRO = partes[0] === 'revenda' || partes[0] === 'parceiro';
const SITE = partes[0] === 'demo-site'; // a TV ao vivo do site (www.digitalisp.com.br): sem token, as cenas do parceiro em rodízio
const token = decodeURIComponent(partes[PARCEIRO ? 2 : 1] || '');
const API = SITE ? '/api/site-demo' : PARCEIRO ? `/api/parceiro-demo/${encodeURIComponent(token)}` : `/api/demo-publica/${encodeURIComponent(token)}`;
const palco = document.getElementById('palco');
const msg = document.getElementById('msg');
const barra = document.getElementById('barra');
const bCheia = document.getElementById('cheia');
const bSom = document.getElementById('som');
const RECARREGAR_MS = 60_000;
let TICKER = ['Seja bem-vindo!', 'Confira as ofertas da semana', 'Wi-Fi grátis para clientes: peça a senha no balcão', 'Atendimento de segunda a sábado, das 8h às 18h', 'Siga a gente no Instagram e fique por dentro das novidades'];

let dados = null; let skew = 0; let chaveAtual = ''; let atual = null; let som = false; let montando = false;

const mostrarMsg = (t) => { msg.textContent = t; msg.hidden = !t; };
const agora = () => Date.now() + skew;

function parar() { try { atual?.parar(); } catch { /* já parou */ } atual = null; chaveAtual = ''; palco.replaceChildren(); }

async function carregar() {
  try {
    const r = await fetch(API, { cache: 'no-store', credentials: 'omit' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 429) return; // muitos pedidos: tenta de novo na próxima volta, com o que já tem
      dados = null; parar(); mostrarMsg(j.error || 'Este link de demonstração não está disponível.');
      return;
    }
    dados = j;
    if (Array.isArray(j.ticker) && j.ticker.length) TICKER = j.ticker;
    if (Number.isFinite(Number(j.agora))) skew = Number(j.agora) - Date.now();
    document.title = j.nome ? `${j.nome} — Demonstração` : 'DIGITAL ISP — Demonstração';
    await passo();
  } catch { if (!dados) mostrarMsg('Sem conexão com o servidor. Tentando de novo…'); }
}

/** O layout da vez pelo relógio do rodízio (o mesmo cálculo do servidor: server/tvcorp-demo-rodizio.js). */
function daVez() {
  const ls = dados?.layouts || [];
  if (!ls.length) return null;
  const c = dados.controle;
  if (c?.modo === 'fixo' && c.layoutId) { const pos = ls.findIndex((l) => Number(l.id) === Number(c.layoutId)); if (pos >= 0) return { pos, l: ls[pos] }; }
  const s = Math.max(1, Number(dados.seconds) || 30) * 1000;
  const pos = Math.floor(Math.max(0, agora() - Number(dados.startedAt || 0)) / s) % ls.length;
  return { pos, l: ls[pos] };
}

async function passo() {
  if (!dados || montando) return;
  const v = daVez();
  if (!v) { parar(); mostrarMsg('Nenhum layout na demonstração ainda.'); return; }
  const faixa = Array.isArray(v.l.faixa) && v.l.faixa.length ? v.l.faixa : TICKER; // a cena do parceiro traz o texto rolante dela
  const legenda = dados.controle ? dados.controle.legenda === true : null; // o controle do parceiro liga e desliga
  const velocidadeFaixa = { lenta: 0.6, normal: 1, rapida: 1.6 }[dados.controle?.velocidade] || 1;
  const chave = `${v.pos}|${faixa[0]}|${legenda}|${velocidadeFaixa}|${JSON.stringify(v.l)}`; // só remonta quando muda o layout (ou o conteúdo dele)
  if (chave === chaveAtual) return;
  montando = true;
  try {
    try { atual?.parar(); } catch { /* já parou */ }
    palco.classList.toggle('port', v.l.orientation === 'port');
    // manterVideo: o YouTube segue tocando na troca de layout (o mesmo vídeo não recarrega)
    atual = await montarPalco(palco, v.l, {
      manterVideo: true,
      itens: v.l.itens || {}, audio: v.l.audio || null, canalUrl: v.l.canal || dados.canal || null,
      theme: dados.theme || { color: '#1d4ed8', mode: 'dark' }, clima: dados.clima || null, ticker: faixa, som: () => som,
      legenda, velocidadeFaixa, tickerFonte: v.l.fonteFaixa || null, simular: v.l.simular ? { senha: v.l.senha || 'A' } : null, // a senha chamando e as cotações oscilando, como numa tela de verdade
    });
    chaveAtual = chave;
    mostrarMsg('');
  } finally { montando = false; }
}

/* ---- os botões: Tela cheia (no iPhone, sem a Fullscreen API, só some a barra) e Ligar o som (começa mudo: autoplay) */
const raiz = document.documentElement;
const podeCheia = Boolean(raiz.requestFullscreen || raiz.webkitRequestFullscreen);
const emCheia = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
const pintaCheia = () => { bCheia.textContent = emCheia() ? 'Sair da tela cheia' : 'Tela cheia'; };
bCheia.addEventListener('click', () => {
  if (!podeCheia) { esconder(); return; }
  if (emCheia()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  else { const p = (raiz.requestFullscreen || raiz.webkitRequestFullscreen).call(raiz); p?.catch?.(() => {}); }
});
document.addEventListener('fullscreenchange', pintaCheia);
document.addEventListener('webkitfullscreenchange', pintaCheia);
bSom.addEventListener('click', () => {
  som = !som;
  bSom.textContent = som ? 'Desligar o som' : 'Ligar o som';
  bSom.setAttribute('aria-pressed', String(som));
  atual?.aplicaSom();
});

/* ---- a barra some depois de alguns segundos sem mexer (e o cursor junto) */
let quieto = null;
function esconder() { clearTimeout(quieto); barra.classList.add('d-some'); document.body.classList.add('d-quieto'); }
function mexeu() {
  barra.classList.remove('d-some'); document.body.classList.remove('d-quieto');
  clearTimeout(quieto); quieto = setTimeout(esconder, 3500);
}
for (const ev of ['mousemove', 'pointerdown', 'touchstart', 'keydown']) window.addEventListener(ev, mexeu, { passive: true });
mexeu();

if (!token && !SITE) mostrarMsg('Link de demonstração incompleto.');
else {
  carregar();
  setInterval(carregar, RECARREGAR_MS);
  // parceiro: o celular dele manda trocar; a tela confere o estado a cada 2 s e, se mudou, recarrega na hora
  if (PARCEIRO) setInterval(async () => {
    if (!dados) return;
    try {
      const r = await fetch(`${API}/estado`, { cache: 'no-store', credentials: 'omit' });
      if (!r.ok) return;
      const j = await r.json();
      if (Number(j.controle?.v) !== Number(dados.controle?.v)) await carregar();
    } catch { /* sem conexão: tenta de novo */ }
  }, 2000);
  setInterval(() => { passo().catch(() => {}); }, 1000);
}

/* a versão nova do sistema (06/12): a página é aberta pela versão (/_v/<versão>/…) e fica ligada o dia todo na TV; a cada
   2 minutos confere se a página de agora aponta para outra versão e, se sim, recarrega (senão a TV segue com o código velho) */
const MINHA_VERSAO = (import.meta.url.match(/\/_v\/([^/]+)\//) || [])[1] || null;
if (MINHA_VERSAO) setInterval(async () => {
  try {
    const html = await (await fetch(location.href, { cache: 'no-store', credentials: 'omit' })).text();
    const v = (html.match(/\/_v\/([^/"]+)\//) || [])[1];
    if (v && v !== MINHA_VERSAO) location.reload();
  } catch { /* sem conexão: confere na próxima */ }
}, 120_000);

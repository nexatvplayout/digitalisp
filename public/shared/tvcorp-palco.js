// DIGITAL ISP · o núcleo da prévia ao vivo de um layout, sem nada do painel: desenha o layout (layoutPreview), toca o canal ao
// vivo (HLS ou YouTube) na zona de vídeo, a rádio de fundo e passa os itens de cada zona no tempo de cada um, como a TV.
// Usado pela prévia grande do painel (public/admin/views/tvcorp-previa-viva.js) e pelo link público da DEMONSTRAÇÃO
// (public/demo/demo.js), que já recebem os dados carregados.
import { layoutPreview, itemPreview, tickWidgets } from './tvcorp-previa.js';
import { ehYoutube, youtubeDe, youtubeQuery } from './youtube.js';

let hlsLib = null;
const carregarHlsJs = () => hlsLib || (hlsLib = import('/vendor/hls.mjs').then((m) => m.default).catch(() => { hlsLib = null; return null; }));

const tag = (nome, attrs = {}) => {
  const n = document.createElement(nome);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') n.className = v; else n.setAttribute(k, v === true ? '' : String(v));
  }
  return n;
};

/** O iframe do vídeo ao vivo do YouTube: a mesma página que a TV abre (/tvcorp/youtube.html), sem som por padrão. */
export function iframeYoutube(url, { mudo = true, classe = '', legenda = null } = {}) {
  const y = youtubeDe(url);
  const q = y && !y.handle ? youtubeQuery(y) : '';
  // legenda: true liga, false desliga (mesmo que o navegador tenha a legenda ligada no YouTube); null deixa como está
  const cc = legenda === true ? '&cc=1&cclang=pt' : legenda === false ? '&cc=0' : '';
  return tag('iframe', {
    class: `tc-yt${classe ? ` ${classe}` : ''}`, src: `/tvcorp/youtube.html?${q}&mute=${mudo ? 1 : 0}${cc}`, title: 'Vídeo ao vivo do YouTube',
    allow: 'autoplay; encrypted-media', referrerpolicy: 'strict-origin-when-cross-origin', loading: 'lazy',
  });
}

const dizer = (aviso, texto) => { if (aviso) aviso.textContent = texto; };

/**
 * O palco é um SVG desenhado pequeno e ampliado: o player do YouTube dentro dele saía ampliado junto (o botão, o logo e a
 * legenda gigantes). Aqui o iframe ganha o tamanho de verdade da tela (k vezes maior) e é reduzido de volta pela escala:
 * o player se desenha na medida certa. O mouse não chega nele (pointer-events: none no CSS), então os botões não aparecem.
 */
function tamanhoReal(f) {
  const svg = f.closest?.('svg');
  const vb = svg?.viewBox?.baseVal;
  if (!svg || !vb || !vb.width) return;
  const k = svg.getBoundingClientRect().width / vb.width;
  if (!(k > 1.05)) { f.style.removeProperty('width'); f.style.removeProperty('height'); f.style.removeProperty('transform'); return; }
  f.style.width = `${(100 * k).toFixed(3)}%`; f.style.height = `${(100 * k).toFixed(3)}%`;
  f.style.transformOrigin = '0 0'; f.style.transform = `scale(${(1 / k).toFixed(5)})`;
}

/** Toca o canal num <video> (sem som de início: o navegador só deixa tocar sozinho assim). Devolve o "parar". */
export async function tocarCanal(video, url, aviso = null, { legenda = null } = {}) {
  // o vídeo ao vivo do YouTube: a mesma página que a TV abre, no tamanho de verdade da tela (tamanhoReal)
  if (url && ehYoutube(url)) {
    const f = iframeYoutube(url, { classe: `${video.className} tc-yt-palco`, legenda }); video.replaceWith(f);
    const ajustar = () => tamanhoReal(f);
    requestAnimationFrame(() => requestAnimationFrame(ajustar));
    window.addEventListener('resize', ajustar);
    return () => { window.removeEventListener('resize', ajustar); f.remove(); };
  }
  video.muted = true;
  if (!url) { dizer(aviso, 'Nenhum canal ao vivo cadastrado (aba Ao vivo).'); return () => {}; }
  if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = url; video.play().catch(() => {}); return () => { video.pause(); video.removeAttribute('src'); }; }
  const Hls = await carregarHlsJs();
  if (!Hls?.isSupported()) { dizer(aviso, 'Este navegador não toca HLS; a TV toca normalmente.'); return () => {}; }
  const hls = new Hls({ lowLatencyMode: false });
  hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) dizer(aviso, d.type === 'networkError' ? 'O canal não abriu no navegador (pode ser bloqueio do servidor do canal); a TV costuma tocar.' : `Erro no vídeo (${d.details}).`); });
  hls.loadSource(url); hls.attachMedia(video); video.play().catch(() => {});
  return () => { hls.destroy(); video.pause(); video.removeAttribute('src'); };
}

/** O item na zona: o vídeo próprio toca de verdade (sem som até ligar); os outros, como o app desenha. */
function desenharItem(it, theme) {
  if (it?.kind === 'video' && it.url) {
    const v = tag('video', { class: `tc-live-video${it.fit === 'cover' ? ' cobrir' : ''}`, playsinline: true, autoplay: true, muted: true, loop: true, ...(it.poster ? { poster: it.poster } : {}) });
    v.muted = true; v.src = it.url; v.play?.().catch(() => {});
    return v;
  }
  return itemPreview(it, { theme });
}

const dois = (n) => String(n).padStart(2, '0');
/** A zona Relógio do desenho (hora grande e o dia por extenso): põe a hora de agora. */
function acertarRelogios(raiz, d = new Date()) {
  const hora = `${dois(d.getHours())}:${dois(d.getMinutes())}`;
  const dia = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  for (const z of raiz.querySelectorAll('.tvc-z-clock')) {
    const b = z.querySelector('b'); const s = z.querySelector('span');
    if (b && b.textContent !== hora) b.textContent = hora;
    if (s && s.textContent !== dia) s.textContent = dia;
  }
}

/**
 * Cada faixa (.tvc-z-ticker) passa o texto da direita para a esquerda em volta contínua. A velocidade acompanha o tamanho da
 * faixa (atravessa a largura em cerca de 9 s) e é refeita quando a tela muda de tamanho (tela cheia, girar o celular).
 * Devolve a função que para tudo.
 */
function rolarFaixas(raiz, fator = 1) {
  const animacoes = [];
  const montar = () => {
    while (animacoes.length) animacoes.pop().cancel();
    for (const faixa of raiz.querySelectorAll('.tvc-z-ticker')) {
      const texto = faixa.querySelector(':scope > span');
      if (!texto || typeof texto.animate !== 'function') continue;
      faixa.style.overflow = 'hidden'; faixa.style.position = 'relative';
      const rotulo = faixa.querySelector(':scope > b');
      if (rotulo) { rotulo.style.position = 'relative'; rotulo.style.zIndex = '1'; if (!rotulo.classList.contains('tvc-tk-fonte')) rotulo.style.background = 'inherit'; rotulo.style.flexShrink = '0'; } // a fonte das notícias fica no fundo branco dela
      Object.assign(texto.style, { overflow: 'visible', textOverflow: 'clip', flexShrink: '0', whiteSpace: 'nowrap', willChange: 'transform' });
      const largura = faixa.clientWidth; const tamanho = texto.scrollWidth;
      if (!largura || !tamanho) continue;
      const inicio = largura - (texto.offsetLeft || 0);
      const fim = -tamanho - (texto.offsetLeft || 0);
      // px por segundo, pelo tamanho da letra: ~2,6 alturas de letra por segundo (umas 5 letras), o ritmo de leitura das
      // faixas de telejornal; antes era a largura em 9 s, rápido demais numa TV grande (06/12)
      const letra = parseFloat(getComputedStyle(texto).fontSize) || 24;
      // tudo na medida do desenho (o palco pode ser desenhado pequeno e ampliado): sem piso em px fixos
      const velocidade = Math.max(letra, Math.min(letra * 2.6, largura / 14)) * (Number(fator) > 0 ? Number(fator) : 1); // fator: a velocidade escolhida (0,6 lenta a 1,6 rápida)
      animacoes.push(texto.animate([{ transform: `translateX(${inicio}px)` }, { transform: `translateX(${fim}px)` }],
        { duration: ((inicio - fim) / velocidade) * 1000, iterations: Infinity, easing: 'linear' }));
    }
  };
  // espera o desenho entrar na página para medir
  const primeiro = requestAnimationFrame(() => requestAnimationFrame(montar));
  let t = null;
  const mudou = () => { clearTimeout(t); t = setTimeout(montar, 200); };
  window.addEventListener('resize', mudou);
  return () => { cancelAnimationFrame(primeiro); clearTimeout(t); window.removeEventListener('resize', mudou); while (animacoes.length) animacoes.pop().cancel(); };
}

/**
 * Simula os dados que mudam numa tela de verdade, só na demonstração: a zona Senha chama o próximo número (o guichê muda e o
 * número pisca) a cada 9 a 15 s, e as cotações oscilam um pouco a cada 6 s. Devolve a função que para.
 */
function simularDados(raiz, { senha = 'A' } = {}) {
  const timers = [];
  let numero = 20 + Math.floor(Math.random() * 40);
  const chamar = () => {
    numero = numero >= 999 ? 1 : numero + 1;
    const guiche = 1 + Math.floor(Math.random() * 4);
    for (const z of raiz.querySelectorAll('.tvc-z-queue')) {
      const [rot, num, onde] = [z.querySelector('span'), z.querySelector('b'), z.querySelectorAll('span')[1]];
      if (rot) rot.textContent = 'SENHA';
      if (num) { num.textContent = `${senha} ${String(numero).padStart(3, '0')}`; num.animate?.([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 1600 }); }
      if (onde) onde.textContent = `Guichê ${guiche}`;
    }
    timers.push(setTimeout(chamar, 9000 + Math.random() * 6000));
  };
  chamar();
  // as cotações: o valor anda até 0,4% para cima ou para baixo, e a seta e a variação acompanham
  const oscilar = () => {
    for (const li of raiz.querySelectorAll('.tvc-it-quotes li')) {
      if (Math.random() < 0.5) continue;
      const txt = [...li.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.textContent));
      const seta = li.querySelector('span');
      if (!txt) continue;
      const m = /(-?[\d.]+,\d+)/.exec(txt.textContent);
      if (!m) continue;
      const dec = (m[1].split(',')[1] || '').length;
      const v = Number(m[1].replace(/\./g, '').replace(',', '.'));
      const passo = (Math.random() - 0.5) * 0.008;
      const novo = v * (1 + passo);
      txt.textContent = txt.textContent.replace(m[1], novo.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
      if (seta) {
        const ant = Number((/[\d,]+/.exec(seta.textContent) || ['0'])[0].replace(',', '.')) * (seta.className === 'down' ? -1 : 1);
        const varia = Math.round((ant + passo * 100) * 100) / 100;
        seta.className = varia >= 0 ? 'up' : 'down';
        seta.textContent = ` ${varia >= 0 ? '▲' : '▼'} ${Math.abs(varia).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
      }
    }
  };
  const iv = setInterval(oscilar, 6000);
  return () => { timers.forEach(clearTimeout); clearInterval(iv); };
}

/* ------------------------------------------------------------------ o YouTube contínuo na troca de layout (12/12, dono) */
// O iframe do YouTube não pode mudar de lugar no DOM (mudar de pai recarrega a página dele: o vídeo parava e voltava). Ele fica
// numa CAMADA própria do palco, por cima do desenho, posta sobre a zona de vídeo; na troca de layout com o MESMO vídeo, a camada
// só muda de posição e tamanho e o vídeo segue sem parar. As zonas de sobreposição (relógio, clima, QR) que caem sobre o vídeo
// sobem para um segundo SVG por cima da camada, como na TV. Com o tamanho de verdade da tela, o player não sai ampliado.
const CAMADA = new WeakMap(); // palco -> { caixa, f, src, alvo, pv, obs, aoMudarTamanho }
function soltarYoutube(palco) {
  const c = CAMADA.get(palco); if (!c) return;
  CAMADA.delete(palco);
  window.removeEventListener('resize', c.aoMudarTamanho); c.obs?.disconnect();
  c.caixa.remove();
}
/** Põe a camada do vídeo exatamente sobre a zona (em px, relativo ao palco). */
function encaixar(palco, c) {
  if (!c.alvo?.isConnected) return;
  const p = palco.getBoundingClientRect(); const r = c.alvo.getBoundingClientRect();
  Object.assign(c.caixa.style, { left: `${(r.left - p.left - palco.clientLeft).toFixed(1)}px`, top: `${(r.top - p.top - palco.clientTop).toFixed(1)}px`, width: `${r.width.toFixed(1)}px`, height: `${r.height.toFixed(1)}px` });
}
/** O iframe do YouTube da zona: o que já está tocando (mesmo endereço) ou um novo. alvo: o foreignObject da zona. */
function youtubeNaZona(palco, url, alvo, pv, { legenda = null } = {}) {
  const novo = iframeYoutube(url, { classe: 'tc-live-video tc-yt-palco', legenda });
  let c = CAMADA.get(palco);
  // outro vídeo, ou a camada que saiu do palco (a demonstração limpa o palco ao parar): começa de novo
  if (c && (c.src !== novo.getAttribute('src') || !c.caixa.isConnected)) { soltarYoutube(palco); c = null; }
  if (!c) {
    if (getComputedStyle(palco).position === 'static') palco.style.position = 'relative';
    const caixa = tag('div', { class: 'tc-yt-camada' });
    Object.assign(caixa.style, { position: 'absolute', zIndex: '1', overflow: 'hidden', pointerEvents: 'none' });
    caixa.append(novo);
    palco.append(caixa);
    c = { caixa, f: novo, src: novo.getAttribute('src') };
    c.aoMudarTamanho = () => encaixar(palco, c);
    window.addEventListener('resize', c.aoMudarTamanho);
    if (typeof ResizeObserver === 'function') { c.obs = new ResizeObserver(c.aoMudarTamanho); c.obs.observe(palco); }
    CAMADA.set(palco, c);
  }
  c.alvo = alvo; c.pv = pv;
  if (c.obs) c.obs.observe(pv);
  encaixar(palco, c);
  requestAnimationFrame(() => encaixar(palco, c));
  return c;
}
const cruza = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** As zonas de sobreposição que caem sobre o vídeo vão para um SVG por cima da camada do vídeo (dentro do próprio desenho). */
function sobreposicoesPorCima(pv, layout, zonaVideo) {
  const de = (layout.zones || []).filter((z) => z.overlay && z.id !== zonaVideo.id && cruza(z, zonaVideo));
  const svg = pv.querySelector('svg.tvc-svg');
  if (!de.length || !svg) return;
  const topo = svg.cloneNode(false);
  topo.setAttribute('class', 'tvc-svg tc-yt-topo');
  Object.assign(topo.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', zIndex: '2', pointerEvents: 'none' });
  for (const z of de) { const g = svg.querySelector(`[data-zone="${CSS.escape(z.id)}"]`); if (g) topo.append(g); }
  pv.style.position = 'relative';
  pv.append(topo);
}

/**
 * Monta o layout dentro de `palco` e põe tudo para andar. Devolve { parar, aplicaSom, zonas } (zonas: [{ itens, i, ir(d), mostrar() }]).
 * opts: itens { zona: [itens como a TV recebe] }, audio { url, volume }, canalUrl, theme { color, mode }, clima (o bloco que
 * a TV recebe), ticker ['…'], som() -> bool, pausado() -> bool, aviso (nó para os avisos), aoMudar() (um item trocou).
 */
export async function montarPalco(palco, layout, opts = {}) {
  // manterVideo (a demonstração): o parar() não tira o YouTube; a próxima montagem com o mesmo vídeo segue com ele
  const { manterVideo = false, itens = {}, audio = null, canalUrl = null, theme = { color: '#1d4ed8', mode: 'dark' }, clima = null, ticker = [], som = () => false, pausado = () => false, aviso = null, aoMudar = () => {}, simular = null } = opts;
  const paradas = [];
  const parar = () => { while (paradas.length) { try { paradas.pop()(); } catch { /* já parou */ } } };
  const aplicaSom = () => {
    const ligado = Boolean(som());
    palco.querySelectorAll('video, audio').forEach((m) => { m.muted = !ligado; if (ligado) m.play?.().catch(() => {}); });
    palco.querySelectorAll('iframe.tc-yt').forEach((f) => { try { f.contentWindow.postMessage({ telasVolume: 100, mudo: !ligado }, location.origin); } catch { /* ainda carregando */ } });
  };
  const pv = layoutPreview(layout, { theme: { ...theme, mode: layout.background === '#eef2f7' ? 'light' : theme.mode }, labels: false, ticker, weather: clima, tickerFonte: opts.tickerFonte || null });
  // troca o desenho sem tirar a camada do YouTube do lugar (tirar recarregaria o vídeo)
  const camada = CAMADA.get(palco)?.caixa;
  for (const n of [...palco.childNodes]) if (n !== camada) n.remove();
  palco.prepend(pv);
  let usouYoutube = false;
  // os relógios e contadores andam sozinhos, como na TV (a zona Relógio também: a hora e o dia de agora, a cada segundo)
  const andar = () => { tickWidgets(pv); acertarRelogios(pv); };
  andar();
  const relogio = setInterval(andar, 1000);
  paradas.push(() => clearInterval(relogio));
  // o texto rolante corre da direita para a esquerda, sem parar, como na TV
  paradas.push(rolarFaixas(pv, opts.velocidadeFaixa || 1));
  // a demonstração: os dados que mudam numa tela de verdade (a senha chamando, as cotações oscilando)
  if (simular) paradas.push(simularDados(pv, simular));
  const zonaEl = (id) => pv.querySelector?.(`[data-zone="${id}"] .tvc-z`);
  // o vídeo ao vivo na zona de vídeo
  for (const z of (layout.zones || []).filter((x) => x.kind === 'video')) {
    const box = zonaEl(z.id); if (!box) continue;
    // sem canal: fica o desenho "AO VIVO" da zona (como no editor), com o aviso
    if (!canalUrl) { dizer(aviso, 'Nenhum canal ao vivo cadastrado (aba Ao vivo).'); continue; }
    if (ehYoutube(canalUrl)) {
      const alvo = box.closest('foreignObject') || box;
      box.replaceChildren(); // a zona fica vazia: o vídeo está na camada por cima
      youtubeNaZona(palco, canalUrl, alvo, pv, { legenda: opts.legenda ?? null });
      sobreposicoesPorCima(pv, layout, z);
      usouYoutube = true;
      continue;
    }
    const video = tag('video', { class: `tc-live-video${z.fit === 'cover' ? ' cobrir' : ''}`, playsinline: true, autoplay: true, muted: true });
    box.replaceChildren(video);
    paradas.push(await tocarCanal(video, canalUrl, aviso, { legenda: opts.legenda ?? null }));
  }
  // o layout novo sem o YouTube (ou com outro vídeo, já trocado acima): o anterior sai; sem manterVideo, o parar() também tira
  if (!usouYoutube) soltarYoutube(palco);
  if (!manterVideo) paradas.push(() => soltarYoutube(palco));
  // a rádio de fundo do layout (sem vídeo), como a TV toca
  if (audio?.url) {
    const a = tag('audio', { src: audio.url, autoplay: true, muted: true });
    a.muted = true;
    a.volume = Math.min(1, Math.max(0, (Number(audio.volume) || 80) / 100));
    // a lista de músicas (11/12): as faixas uma depois da outra, voltando à primeira; o áudio só, repetindo
    const faixas = Array.isArray(audio.tracks) ? audio.tracks.map((x) => x?.url).filter(Boolean) : [];
    let fx = 0;
    if (faixas.length > 1) a.addEventListener('ended', () => { fx = (fx + 1) % faixas.length; a.src = faixas[fx]; a.play().catch(() => {}); });
    else a.loop = Boolean(audio.loop);
    palco.append(a); a.play().catch(() => {});
    paradas.push(() => { a.pause(); a.removeAttribute('src'); });
  }
  // cada zona passa os itens que a TV recebe, item por item, no tempo de cada um (ou à mão, por ir(±1))
  const zonas = [];
  for (const [zid, lista] of Object.entries(itens || {})) {
    const box = zonaEl(zid); const its = Array.isArray(lista) ? lista : [];
    if (!box || !its.length) continue;
    let i = 0; let ligado = true; let t = null;
    const mostrar = () => {
      clearTimeout(t);
      if (!ligado) return;
      const it = its[i];
      box.replaceChildren(desenharItem(it, theme));
      aplicaSom();
      aoMudar();
      if (!pausado()) t = setTimeout(() => { i = (i + 1) % its.length; mostrar(); }, Math.max(3, Number(it.seconds) || 10) * 1000);
    };
    zonas.push({ itens: its, get i() { return i; }, ir: (d) => { i = (i + d + its.length) % its.length; mostrar(); }, mostrar });
    paradas.push(() => { ligado = false; clearTimeout(t); });
    mostrar();
  }
  aplicaSom();
  return { parar, aplicaSom, zonas };
}

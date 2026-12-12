// A página do YouTube das telas (public/tvcorp/youtube.js): na troca de layout ela abre de novo e o vídeo gravado segue do
// ponto em que estava (o ponto fica no localStorage do aparelho); a transmissão ao vivo não pula.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const CODIGO = fs.readFileSync(new URL('../public/tvcorp/youtube.js', import.meta.url), 'utf8');

function abrir(search, store, { live = false, agora = Date.now() } = {}) {
  const intervalos = [];
  const player = { t: 0, estado: -1, pulos: [], opts: null };
  class Player {
    constructor(_id, opts) { player.opts = opts; Object.assign(this, {}); player.obj = this; }
    setVolume() {} mute() {} unMute() {} playVideo() {}
    seekTo(t) { player.pulos.push(t); player.t = t; }
    getCurrentTime() { return player.t; }
    getPlayerState() { return player.estado; }
    getVideoData() { return { isLive: live }; }
  }
  const win = {
    addEventListener() {},
  };
  const ctx = {
    window: win, location: { search, reload() {} }, URLSearchParams, JSON, Math, Number, String, Date: { now: () => agora },
    document: { getElementById: () => ({ style: {}, textContent: '' }) },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    setTimeout: () => 0, clearTimeout() {}, setInterval: (f) => { intervalos.push(f); return 0; },
  };
  win.YT = { Player };
  ctx.YT = win.YT;
  vm.runInNewContext(CODIGO, ctx);
  win.onYouTubeIframeAPIReady();
  const tocar = () => { player.estado = 1; player.opts.events.onStateChange({ data: 1, target: player.obj }); };
  const tique = () => intervalos.forEach((f) => f());
  return { player, tocar, tique, acabar: () => player.opts.events.onStateChange({ data: 0, target: player.obj }) };
}

test('o vídeo gravado segue do ponto na troca de layout', () => {
  const store = {};
  const a = abrir('?v=dQw4w9WgXcQ&vol=50', store);
  a.tocar();
  assert.deepEqual(a.player.pulos, [], 'a primeira vez começa do começo');
  a.player.t = 83.4; a.tique();
  assert.ok(store['telas-yt-ponto-dQw4w9WgXcQ'], 'o ponto ficou guardado');
  // o layout mudou: a página abre de novo com o mesmo vídeo
  const b = abrir('?v=dQw4w9WgXcQ&vol=50', store);
  b.tocar();
  assert.deepEqual(b.player.pulos, [83.4]);
  // acabou: o ponto sai (o laço recomeça do começo)
  b.acabar();
  assert.equal(store['telas-yt-ponto-dQw4w9WgXcQ'], undefined);
});

test('ponto velho (mais de 10 min) e transmissão ao vivo não pulam', () => {
  const store = { 'telas-yt-ponto-dQw4w9WgXcQ': JSON.stringify({ t: 300, em: Date.now() - 11 * 60000 }) };
  const a = abrir('?v=dQw4w9WgXcQ', store);
  a.tocar();
  assert.deepEqual(a.player.pulos, []);
  const store2 = { 'telas-yt-ponto-dQw4w9WgXcQ': JSON.stringify({ t: 300, em: Date.now() }) };
  const b = abrir('?v=dQw4w9WgXcQ', store2, { live: true });
  b.tocar();
  assert.deepEqual(b.player.pulos, [], 'ao vivo entra no agora');
});

test('a página do player sai sem cache e chama o script com a versão (a Cloudflare guarda /tvcorp por 4 h)', { timeout: 120000 }, async (t) => {
  const { boot } = await import('./helpers/srv.js');
  const s = await boot();
  t.after(async () => { await s.stop?.(); });
  const r = await fetch(`${s.base}/tvcorp/youtube.html?v=dQw4w9WgXcQ`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-cache');
  assert.match(await r.text(), /src="youtube\.js\?v=[a-z0-9]+"/);
});

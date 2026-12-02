// DIGITAL ISP · domínios automáticos na CONTA CENTRAL da DIGITAL ISP no Cloudflare.
//
// O domínio da revenda (ou do cliente final) ganha uma zona na conta da plataforma (POST /zones, plano Free, registros atuais
// importados com jump_start), os registros que apontam para o servidor (A/AAAA no domínio e o CNAME do www) e a tela mostra
// só os 2 nameservers que o cliente troca no registro.br. O certificado (https) sai no Caddy do servidor (on-demand TLS).
//
// Regras de segurança:
//   · nunca sobrescreve um registro que já existe: o conflito (mesmo nome, tipo A/AAAA/CNAME com outro conteúdo) volta para a
//     tela e só é substituído com a confirmação explícita, guardando o registro original completo para restaurar;
//   · todo registro criado leva o comentário MARCA; a remoção apaga só os marcados e ainda iguais ao que foi guardado;
//   · a zona só é apagada se foi criada pelo sistema e nenhum outro domínio cadastrado a usa (mesmo que o registro.br ainda
//     aponte para ela: o NS público, via DoH, serve só para avisar antes). Zona que já existia ou compartilhada nunca é
//     apagada: saem só os registros marcados;
//   · o token nunca entra em mensagem de erro nem em log.
//
// Endpoints usados (API v4):
//   GET    /zones?name=&account.id=            a zona do domínio na conta central
//   POST   /zones {name, account:{id}, type:'full', jump_start:true}    criar (1061 = já existe: usa a existente)
//   GET|POST|PUT /zones/{id}/subscription      o plano Free (nunca derruba o cadastro)
//   GET    /zones/{id}                         status (pending/active) e os nameservers
//   DELETE /zones/{id}                         só na exclusão, com as condições acima (404 = já não estava)
//   GET    /zones/{id}/dns_records?name.exact= o que já existe com o nome
//   POST   /zones/{id}/dns_records             criar (81057/81058 = já existe igual)
//   PATCH  /zones/{id}/dns_records/{rid}       desligar/religar o proxy
//   GET|DELETE /zones/{id}/dns_records/{rid}   conferir e remover o que o sistema criou
//   GET    /user/tokens/verify · GET /accounts/{id}   "Testar conexão"
import net from 'node:net';

export const CF_API = 'https://api.cloudflare.com/client/v4';
export const MARCA = 'gerenciado-pelo-digital-isp';
const PRAZO_MS = 15000;
const enc = encodeURIComponent;
const limpar = (v) => String(v ?? '').trim().toLowerCase().replace(/\.$/, '');
const erro = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

/* ------------------------------------------------------------------ nomes */
// sufixos de dois rótulos mais comuns (o domínio registrável fica com 3 rótulos); senão, os 2 últimos rótulos
const SUFIXOS = new Set([
  'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'art.br', 'blog.br', 'eco.br', 'ind.br', 'inf.br', 'srv.br', 'tv.br',
  'app.br', 'dev.br', 'log.br', 'emp.br', 'adv.br', 'arq.br', 'eng.br', 'med.br', 'nom.br', 'psi.br', 'rec.br', 'tur.br',
  'mil.br', 'jus.br', 'leg.br', 'mp.br', 'coop.br', 'agr.br', 'esp.br', 'etc.br', 'far.br', 'imb.br', 'radio.br', 'seg.br',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.ar', 'net.ar', 'org.ar', 'gob.ar', 'com.pt', 'org.pt', 'gov.pt', 'com.mx',
  'com.co', 'com.uy', 'com.py', 'com.pe', 'com.bo', 'com.ve', 'com.ec', 'co.za', 'com.au', 'net.au', 'co.nz', 'co.jp',
  'com.es', 'com.cn', 'com.tr', 'co.in',
]);
/** O domínio registrável (onde nasce a zona): telas.x.com.br → x.com.br; a.b.example.com → example.com. */
export function apexRegistravel(host) {
  const p = limpar(host).split('.').filter(Boolean);
  if (p.length <= 2) return p.join('.');
  return SUFIXOS.has(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.');
}
/** Os nomes onde a zona pode estar, do mais específico ao registrável: telas.x.com.br → [telas.x.com.br, x.com.br]. */
export function candidatosDeZona(host) {
  const h = limpar(host); const apex = apexRegistravel(h);
  const out = [];
  let atual = h;
  while (atual && atual.length >= apex.length) { out.push(atual); if (atual === apex) break; atual = atual.slice(atual.indexOf('.') + 1); }
  return out;
}

/* ------------------------------------------------------------------ chamadas à API */
/**
 * Um cliente da API: { token, contaId, fetch?, prazoMs? }. As mensagens saem em português e sem o token; o status que volta
 * ao navegador nunca é 401 (o painel entenderia "entre de novo"): token recusado vira 400.
 */
export function clienteCloudflare({ token, contaId, fetch: fetchImpl = globalThis.fetch, prazoMs = PRAZO_MS } = {}) {
  const tk = String(token || '');
  const semToken = (s) => (tk ? String(s).split(tk).join('***') : String(s));
  async function chamar(metodo, caminho, { corpo, consulta } = {}) {
    if (!tk) throw erro(503, 'A integração da DIGITAL ISP com o Cloudflare ainda não está configurada.');
    const url = new URL(CF_API + caminho);
    for (const [k, v] of Object.entries(consulta || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    let r;
    try {
      r = await fetchImpl(url.href, {
        method: metodo,
        headers: { authorization: `Bearer ${tk}`, accept: 'application/json', ...(corpo ? { 'content-type': 'application/json' } : {}) },
        ...(corpo ? { body: JSON.stringify(corpo) } : {}),
        signal: AbortSignal.timeout(prazoMs),
        redirect: 'error',
      });
    } catch {
      throw erro(504, 'Não consegui falar com o Cloudflare (sem conexão ou tempo esgotado). Tente de novo em instantes.', { transitorio: true });
    }
    const j = await r.json().catch(() => ({}));
    if (r.ok && j?.success !== false) return j;
    const s = r.ok ? 400 : r.status;
    const codigo = Number(j?.errors?.[0]?.code) || 0;
    const detalhe = semToken((j?.errors || []).map((e) => e?.message).filter(Boolean).join('; ')).slice(0, 300);
    let msg; let status;
    if (s === 401 || s === 403) { msg = `O Cloudflare recusou o token da DIGITAL ISP (resposta ${s}). Confira o token e as permissões em Integrações → Cloudflare.`; status = 400; }
    else if (s === 429) { msg = 'O Cloudflare pediu para esperar (muitas chamadas seguidas). Tente de novo em alguns minutos.'; status = 429; }
    else if (s >= 500) { msg = `O Cloudflare está instável no momento (resposta ${s}). Tente de novo em instantes.`; status = 502; }
    else { msg = `Cloudflare: ${detalhe || `resposta ${s}`}`; status = [400, 404, 409].includes(s) ? s : 502; }
    throw erro(status, msg, { statusCf: s, codigo, transitorio: s === 429 || s >= 500 });
  }
  return { chamar, contaId: String(contaId || ''), semToken };
}

/** "Testar conexão": o token está ativo e enxerga a conta. */
export async function testarConexao(cf) {
  const v = await cf.chamar('GET', '/user/tokens/verify');
  if (v?.result?.status && v.result.status !== 'active') throw erro(400, `O token está ${v.result.status} no Cloudflare.`);
  if (!/^[a-f0-9]{32}$/.test(cf.contaId)) throw erro(400, 'Falta o Account ID (32 letras e números).');
  const a = await cf.chamar('GET', `/accounts/${enc(cf.contaId)}`);
  return { conta: String(a?.result?.name || cf.contaId) };
}

/* ------------------------------------------------------------------ zona */
const fichaDaZona = (z) => ({
  zonaId: String(z.id), zona: limpar(z.name), status: String(z.status || 'pending'),
  nameservers: (Array.isArray(z.name_servers) ? z.name_servers : []).map(limpar).filter(Boolean).slice(0, 4),
  nameserversOriginais: (Array.isArray(z.original_name_servers) ? z.original_name_servers : []).map(limpar).filter(Boolean).slice(0, 4),
});

/** A zona do domínio na conta central, subindo os rótulos (telas.x.com.br → x.com.br), ou null. */
export async function acharZona(cf, host) {
  for (const nome of candidatosDeZona(host)) {
    const r = await cf.chamar('GET', '/zones', { consulta: { name: nome, 'account.id': cf.contaId, per_page: 50 } });
    const z = (Array.isArray(r?.result) ? r.result : []).find((x) => limpar(x?.name) === nome);
    if (z) return fichaDaZona(z);
  }
  return null;
}

/** O plano Free na zona nova. Nunca derruba o cadastro: falhou, volta o motivo (vira aviso). */
async function garantirPlanoFree(cf, z) {
  const p = z?.plan;
  if (p && (p.legacy_id === 'free' || /free/i.test(String(p.name || '')))) return '';
  const caminho = `/zones/${enc(z.id)}/subscription`;
  try {
    const atual = await cf.chamar('GET', caminho).catch(() => null);
    if (atual?.result?.rate_plan?.id === 'free') return '';
    await cf.chamar(atual?.result ? 'PUT' : 'POST', caminho, { corpo: { rate_plan: { id: 'free' } } });
    return '';
  } catch (e) { return String(e?.message || 'Não deu para aplicar o plano Free.').slice(0, 300); }
}

/** Cria a zona (tipo full, registros atuais importados). 1061 = já existe: usa a existente (criada: false). */
export async function criarZona(cf, nome) {
  if (!/^[a-f0-9]{32}$/.test(cf.contaId)) throw erro(503, 'Falta o Account ID da conta central do Cloudflare.');
  let r;
  try {
    r = await cf.chamar('POST', '/zones', { corpo: { name: limpar(nome), account: { id: cf.contaId }, type: 'full', jump_start: true } });
  } catch (e) {
    if (e?.codigo === 1061) { const ja = await acharZona(cf, nome); if (ja) return { ...ja, criada: false, avisoPlano: '' }; }
    throw e;
  }
  const z = r?.result || {};
  if (!z.id) throw erro(502, 'O Cloudflare não devolveu a zona criada. Tente de novo em instantes.', { transitorio: true });
  const avisoPlano = await garantirPlanoFree(cf, z);
  return { ...fichaDaZona({ ...z, name: z.name || nome }), criada: true, avisoPlano };
}

/* ------------------------------------------------------------------ registros */
/** Os registros que o domínio precisa: A (e AAAA) no domínio e, com o www, o CNAME www → domínio. */
export function registrosDesejados({ dominio, includeWww, ipv4, ipv6 }) {
  const d = limpar(dominio);
  const out = [];
  if (ipv4) out.push({ type: 'A', name: d, content: String(ipv4).trim() });
  if (ipv6) out.push({ type: 'AAAA', name: d, content: String(ipv6).trim().toLowerCase() });
  if (includeWww) out.push({ type: 'CNAME', name: `www.${d}`, content: d });
  return out;
}
const conteudo = (r) => (String(r?.type).toUpperCase() === 'CNAME' ? limpar(r?.content) : String(r?.content ?? '').trim().toLowerCase());
const igual = (a, b) => String(a?.type).toUpperCase() === String(b?.type).toUpperCase() && limpar(a?.name) === limpar(b?.name) && conteudo(a) === conteudo(b);
/** O registro existente r ocupa o lugar do desejado d (mesmo nome, tipo que conflita, outro conteúdo)? */
function conflita(d, r) {
  if (limpar(d.name) !== limpar(r?.name) || igual(d, r)) return false;
  const t = String(r?.type || '').toUpperCase();
  if (d.type === 'CNAME') return ['A', 'AAAA', 'CNAME'].includes(t);
  return t === d.type || t === 'CNAME';
}
/** A cópia completa de um registro, para restaurar depois. */
function copia(r) {
  const c = {};
  for (const k of ['id', 'type', 'name', 'content', 'ttl', 'proxied', 'priority', 'comment', 'tags', 'settings', 'data']) if (r?.[k] !== undefined && r?.[k] !== null) c[k] = r[k];
  return c;
}
async function registrosDoNome(cf, zonaId, nome) {
  const r = await cf.chamar('GET', `/zones/${enc(zonaId)}/dns_records`, { consulta: { 'name.exact': limpar(nome), per_page: 100 } });
  return (Array.isArray(r?.result) ? r.result : []).filter((x) => limpar(x?.name) === limpar(nome));
}
async function criarRegistro(cf, zonaId, d, proxied) {
  const corpo = { type: d.type, name: d.name, content: d.content, ttl: 1, proxied: Boolean(proxied), comment: MARCA };
  try {
    const r = await cf.chamar('POST', `/zones/${enc(zonaId)}/dns_records`, { corpo });
    return r?.result?.id ? String(r.result.id) : null;
  } catch (e) {
    if (e?.codigo !== 81057 && e?.codigo !== 81058) throw e;
    const ja = (await registrosDoNome(cf, zonaId, d.name)).find((x) => igual(x, d));
    return ja?.id ? String(ja.id) : null;
  }
}

/** O estado guardado (cf_state), sempre com as listas. */
export function estadoVazio(st = {}) {
  return {
    zonaId: st.zonaId || null, zona: st.zona || null, criada: Boolean(st.criada), status: st.status || null,
    nameservers: Array.isArray(st.nameservers) ? st.nameservers : [], nameserversOriginais: Array.isArray(st.nameserversOriginais) ? st.nameserversOriginais : [],
    criados: Array.isArray(st.criados) ? st.criados : [], substituidos: Array.isArray(st.substituidos) ? st.substituidos : [],
    proxiesDesligados: Array.isArray(st.proxiesDesligados) ? st.proxiesDesligados : [], conflitos: Array.isArray(st.conflitos) ? st.conflitos : [],
    registrosOk: Boolean(st.registrosOk), aviso: st.aviso || null, erro: st.erro || null, conferidoEm: st.conferidoEm || null,
  };
}

/**
 * Roda as etapas na Cloudflare (idempotente: rodar 2x não duplica nada) e devolve o estado novo. Nunca lança: um erro geral
 * (token, rede, 429) fica em estado.erro (e estado.erroStatus), com o que já tinha dado certo preservado.
 *   opts: { dominio, includeWww, ipv4, ipv6, proxied, substituir, zonaCriadaPorOutro(zonaId) }
 */
export async function aplicarDominio(cf, estado, opts) {
  const st = estadoVazio(estado);
  try {
    // 1) a zona: a que já está na conta central (subindo os rótulos) ou uma nova no domínio registrável
    if (st.zonaId) {
      try { Object.assign(st, { ...fichaDaZona((await cf.chamar('GET', `/zones/${enc(st.zonaId)}`)).result), criada: st.criada }); }
      catch (e) { if (e?.statusCf !== 404) throw e; Object.assign(st, estadoVazio({})); } // a zona sumiu: começa de novo
    }
    if (!st.zonaId) {
      let z = await acharZona(cf, opts.dominio);
      let criada = false;
      if (!z) { z = await criarZona(cf, apexRegistravel(opts.dominio)); criada = z.criada; if (z.avisoPlano) st.aviso = z.avisoPlano; }
      // a zona que outro domínio nosso criou continua sendo "do sistema" (pode ser apagada quando o último sair)
      if (!criada && opts.zonaCriadaPorOutro && (await opts.zonaCriadaPorOutro(z.zonaId))) criada = true;
      Object.assign(st, { zonaId: z.zonaId, zona: z.zona, status: z.status, nameservers: z.nameservers, nameserversOriginais: z.nameserversOriginais, criada });
    }
    // 2) os registros
    const desejados = registrosDesejados(opts);
    const conflitos = [];
    const vistos = new Set();
    let todosOk = desejados.length > 0;
    const porNome = new Map();
    const lista = async (nome) => { if (!porNome.has(nome)) porNome.set(nome, await registrosDoNome(cf, st.zonaId, nome)); return porNome.get(nome); };
    for (const d of desejados) {
      const existentes = await lista(d.name);
      const mesmo = existentes.find((r) => igual(r, d));
      if (mesmo) {
        if (mesmo.proxied === true && !opts.proxied) {
          await cf.chamar('PATCH', `/zones/${enc(st.zonaId)}/dns_records/${enc(mesmo.id)}`, { corpo: { proxied: false } });
          mesmo.proxied = false;
          if (!st.proxiesDesligados.includes(String(mesmo.id))) st.proxiesDesligados.push(String(mesmo.id));
        }
        if (mesmo.comment === MARCA && !st.criados.some((c) => c.id === String(mesmo.id))) st.criados.push({ id: String(mesmo.id), type: d.type, name: d.name, content: d.content });
      }
      // o que ocupa o lugar (mesmo nome, tipo que conflita, outro conteúdo): nunca é trocado sem a confirmação
      const ocupando = existentes.filter((r) => conflita(d, r));
      if (ocupando.length && !opts.substituir) {
        for (const r of ocupando) if (!vistos.has(String(r.id))) { vistos.add(String(r.id)); conflitos.push({ id: String(r.id), type: String(r.type).toUpperCase(), name: limpar(r.name), atual: String(r.content ?? ''), novoTipo: d.type, novo: d.content }); }
        todosOk = false;
        continue;
      }
      const trocados = [];
      for (const r of ocupando) {
        try { await cf.chamar('DELETE', `/zones/${enc(st.zonaId)}/dns_records/${enc(r.id)}`); } catch (e) { if (e?.statusCf !== 404) throw e; }
        const s = { original: copia(r), novoId: null };
        st.substituidos.push(s); trocados.push(s);
      }
      if (ocupando.length) porNome.set(d.name, existentes.filter((x) => !ocupando.includes(x)));
      const id = mesmo ? String(mesmo.id) : await criarRegistro(cf, st.zonaId, d, opts.proxied);
      for (const s of trocados) s.novoId = id;
      if (mesmo) continue;
      if (id && !st.criados.some((c) => c.id === id)) st.criados.push({ id, type: d.type, name: d.name, content: d.content });
      porNome.get(d.name).push({ id, ...d, comment: MARCA, proxied: Boolean(opts.proxied) });
    }
    // sem IPv6 no servidor: um AAAA antigo no domínio mandaria quem usa IPv6 para outro lugar (conflito só de remoção)
    if (!opts.ipv6 && opts.ipv4) {
      const dom = limpar(opts.dominio);
      for (const r of (await lista(dom)).filter((x) => String(x?.type).toUpperCase() === 'AAAA')) {
        if (!opts.substituir) { if (!vistos.has(String(r.id))) { vistos.add(String(r.id)); conflitos.push({ id: String(r.id), type: 'AAAA', name: dom, atual: String(r.content ?? ''), novoTipo: 'AAAA', novo: null }); } todosOk = false; continue; }
        try { await cf.chamar('DELETE', `/zones/${enc(st.zonaId)}/dns_records/${enc(r.id)}`); } catch (e) { if (e?.statusCf !== 404) throw e; }
        st.substituidos.push({ original: copia(r), novoId: null });
      }
    }
    st.conflitos = conflitos;
    st.registrosOk = todosOk && !conflitos.length;
    st.erro = null; delete st.erroStatus;
  } catch (e) {
    st.erro = cf.semToken(e?.message || 'Falha no Cloudflare.').slice(0, 400);
    st.erroStatus = e?.status || 502;
  }
  st.conferidoEm = Date.now();
  return st;
}

/* ------------------------------------------------------------------ remoção */
const RESOLVEDORES = (zona) => [
  `https://cloudflare-dns.com/dns-query?name=${enc(zona)}&type=NS`,
  `https://dns.google/resolve?name=${enc(zona)}&type=NS`,
];
/** O NS da zona em cada resolvedor: [] = não delegado (NXDOMAIN), null = não deu para saber. */
async function nsPorResolvedor(zona, fetchImpl) {
  return Promise.all(RESOLVEDORES(zona).map(async (url) => {
    try {
      const r = await fetchImpl(url, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) return null;
      const j = await r.json().catch(() => ({}));
      if (Number(j?.Status) === 3) return [];
      if (Number(j?.Status) !== 0) return null;
      const ns = (Array.isArray(j.Answer) ? j.Answer : []).filter((a) => Number(a?.type) === 2).map((a) => limpar(a.data)).filter(Boolean);
      return ns.length ? ns : null;
    } catch { return null; }
  }));
}
/** Os nameservers públicos da zona nos dois resolvedores (NXDOMAIN = não delegado: []). Falhou um: 503. */
export async function nameserversPublicos(zona, fetchImpl = globalThis.fetch) {
  const res = await nsPorResolvedor(zona, fetchImpl);
  if (res.some((x) => x === null)) throw erro(503, `Não consegui confirmar os nameservers públicos de ${zona} nos dois resolvedores.`, { transitorio: true });
  return new Set(res.flat());
}
/**
 * Só para AVISAR antes da exclusão (nunca trava nada): o domínio ainda usa estes nameservers (os da zona na conta central)?
 * true = algum resolvedor mostra um deles; false = os dois responderam e nenhum mostra; null = não deu para saber.
 */
export async function aindaDelegada(zona, nameservers, fetchImpl = globalThis.fetch) {
  const nossos = new Set((nameservers || []).map(limpar).filter(Boolean));
  if (!zona || !nossos.size) return null;
  const res = await nsPorResolvedor(limpar(zona), fetchImpl).catch(() => [null]);
  if (res.some((x) => Array.isArray(x) && x.some((n) => nossos.has(n)))) return true;
  return res.every((x) => Array.isArray(x)) ? false : null;
}

/**
 * Desfaz no Cloudflare o que o sistema fez para o domínio. Idempotente (o 404 da zona ou do registro conta como feito), para
 * a fila de remoções pendentes poder repetir. Lança no que falhar (rede, 429, 5xx): quem chama põe na fila.
 *   · zona criada pelo sistema e não compartilhada: apaga a zona, mesmo que o registro.br ainda aponte para ela;
 *   · senão: apaga só os registros com a MARCA ainda iguais ao criado, devolve os substituídos e religa os proxies.
 * opts: { zonaCompartilhada }
 */
export async function removerDominio(cf, estado, { zonaCompartilhada = false } = {}) {
  const st = estadoVazio(estado);
  if (!st.zonaId) return { zonaRemovida: false, registrosRemovidos: 0, restaurados: 0 };
  if (st.criada && !zonaCompartilhada) {
    try { await cf.chamar('DELETE', `/zones/${enc(st.zonaId)}`); }
    catch (e) { if (e?.statusCf === 404) return { zonaRemovida: true, jaNaoEstava: true, registrosRemovidos: 0, restaurados: 0 }; throw e; }
    return { zonaRemovida: true, registrosRemovidos: 0, restaurados: 0 };
  }
  const z = `/zones/${enc(st.zonaId)}/dns_records`;
  let removidos = 0; let restaurados = 0;
  for (const c of st.criados) {
    let r;
    try { r = (await cf.chamar('GET', `${z}/${enc(c.id)}`)).result; } catch (e) { if (e?.statusCf === 404) continue; throw e; }
    if (!r || r.comment !== MARCA || !igual(r, c)) continue; // mudado por alguém: fica
    try { await cf.chamar('DELETE', `${z}/${enc(c.id)}`); removidos++; } catch (e) { if (e?.statusCf !== 404) throw e; }
  }
  for (const s of st.substituidos) {
    const o = s.original || {};
    if (!o.type || !o.name) continue;
    let ja;
    try { ja = (await registrosDoNome(cf, st.zonaId, o.name)).some((x) => igual(x, o)); } catch (e) { if (e?.statusCf === 404) break; throw e; }
    if (ja) continue;
    const corpo = { type: o.type, name: o.name, content: o.content, ttl: Number(o.ttl) || 1 };
    for (const k of ['proxied', 'priority', 'comment', 'tags', 'settings', 'data']) if (o[k] !== undefined) corpo[k] = o[k];
    try { await cf.chamar('POST', z, { corpo }); restaurados++; } catch (e) { if (e?.codigo !== 81057 && e?.codigo !== 81058 && e?.statusCf !== 404) throw e; }
  }
  for (const id of st.proxiesDesligados) {
    try { await cf.chamar('PATCH', `${z}/${enc(id)}`, { corpo: { proxied: true } }); } catch (e) { if (e?.statusCf !== 404) throw e; }
  }
  return { zonaRemovida: false, registrosRemovidos: removidos, restaurados };
}

/* ------------------------------------------------------------------ HTTPS */
/** O domínio já abre por https (certificado do Caddy)? 'ativo' ou o motivo. */
export async function testarHttps(host, fetchImpl = globalThis.fetch, prazoMs = 8000) {
  try {
    const r = await fetchImpl(`https://${limpar(host)}/healthz`, { signal: AbortSignal.timeout(prazoMs), redirect: 'manual' });
    return r.ok ? 'ativo' : `o endereço respondeu ${r.status}`;
  } catch (e) {
    const c = String(e?.cause?.code || e?.code || '');
    if (/CERT|SSL|TLS|ERR_TLS/i.test(c) || /certificate|ssl|tls/i.test(String(e?.cause?.message || ''))) return 'o certificado ainda está sendo emitido';
    if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return 'o DNS ainda não chegou a este endereço';
    if (e?.name === 'TimeoutError' || c === 'UND_ERR_CONNECT_TIMEOUT') return 'o endereço não respondeu a tempo';
    return 'o endereço ainda não abre por https';
  }
}

export const ipValido = { v4: (s) => net.isIPv4(String(s || '')), v6: (s) => net.isIPv6(String(s || '')) };

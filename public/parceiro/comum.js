// DIGITAL ISP · o que o painel do parceiro e o controle da demonstração usam juntos: criar elementos, aviso, valores, QR Code.
import { encodeQr } from '../shared/qr.js'; // relativo: vale em /revenda/ e em /_v/<versão>/parceiro/

/** el('div', { class, text, onclick, ... }, ...filhos) */
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k in n && typeof v !== 'string') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}

let avisoT = null;
export function aviso(t) {
  const a = document.getElementById('aviso');
  if (!a) return;
  a.textContent = t; a.hidden = false;
  clearTimeout(avisoT); avisoT = setTimeout(() => { a.hidden = true; }, 3500);
}

export const reais = (c) => (c == null ? '—' : (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const pctTxt = (p) => (p == null ? 'a definir' : `${String(p).replace('.', ',')}%`);
export const dataBr = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('pt-BR') : '—');
export const mesBr = (ref) => { const [a, m] = String(ref || '').split('-'); return a && m ? `${m}/${a}` : ref || '—'; };

/** O QR Code de um texto como <svg> (fundo branco, para ler da tela de outro celular). */
export function qrSvg(texto, cls = 'pc-qr') {
  let q; try { q = encodeQr(String(texto), { ecl: 'M' }); } catch { return el('span'); }
  const m = 2; const n = q.size + m * 2;
  let d = '';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(x, y)) d += `M${x + m} ${y + m}h1v1h-1z`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('class', cls); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR Code');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('fill', '#000');
  svg.append(p);
  return svg;
}

export async function copiar(t) {
  try { await navigator.clipboard.writeText(t); aviso('Copiado.'); } catch { window.prompt('Copie o link:', t); }
}
export const whatsapp = (texto) => `https://wa.me/?text=${encodeURIComponent(texto)}`;

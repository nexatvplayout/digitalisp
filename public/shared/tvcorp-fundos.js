// DIGITAL ISP · os FUNDOS dos quadros (relógio, QR code, clima, texto, senha…): escolhidos em cada zona do layout (zone.bg),
// com a cor opcional (zone.bgColor, #rrggbb). As artes são do OpenArt (public/tvcorp/arte/fundo-NN.webp; no app Android, dentro
// do APK em assets/fundos/). tone: o texto por cima fica claro (dark) ou escuro (light). 'cor' = só a cor escolhida.

export const TVC_FUNDOS = Object.freeze([
  { key: 'f01', label: 'Azul-marinho com luz', tone: 'dark' },
  { key: 'f02', label: 'Grafite geométrico', tone: 'dark' },
  { key: 'f03', label: 'Aurora roxa', tone: 'dark' },
  { key: 'f04', label: 'Verde-esmeralda com luzes', tone: 'dark' },
  { key: 'f05', label: 'Madeira escura', tone: 'dark' },
  { key: 'f06', label: 'Mármore preto e dourado', tone: 'dark' },
  { key: 'f07', label: 'Tecnologia azul', tone: 'dark' },
  { key: 'f08', label: 'Vinho com seda', tone: 'dark' },
  { key: 'f09', label: 'Pôr do sol âmbar', tone: 'dark' },
  { key: 'f10', label: 'Cidade à noite', tone: 'dark' },
  { key: 'f11', label: 'Branco com curvas', tone: 'light' },
  { key: 'f12', label: 'Céu em aquarela', tone: 'light' },
  { key: 'f13', label: 'Mármore branco', tone: 'light' },
  { key: 'f14', label: 'Madeira clara', tone: 'light' },
  { key: 'f15', label: 'Pastel pêssego e lilás', tone: 'light' },
  { key: 'f16', label: 'Verde-menta com círculos', tone: 'light' },
  { key: 'f17', label: 'Linho creme', tone: 'light' },
  { key: 'f18', label: 'Concreto claro', tone: 'light' },
  { key: 'f19', label: 'Amarelo ensolarado', tone: 'light' },
  { key: 'f20', label: 'Hexágonos brancos', tone: 'light' },
]);
export const TVC_FUNDO = Object.freeze(Object.fromEntries(TVC_FUNDOS.map((f) => [f.key, f])));
/** As chaves aceitas em zone.bg: as 20 artes e 'cor' (só a cor). */
export const TVC_FUNDO_KEYS = Object.freeze([...TVC_FUNDOS.map((f) => f.key), 'cor']);
/** As zonas que aceitam o fundo: os quadros (não o vídeo, o HDMI, a playlist de imagens nem o texto rolante). */
export const TVC_FUNDO_ZONES = Object.freeze(['clock', 'weather', 'qr', 'logo', 'text', 'news', 'quotes', 'countdown', 'safety', 'worldclock', 'queue', 'widget']);
/** O arquivo da arte: fundo-01.webp … fundo-20.webp. */
export const fundoArquivo = (key) => `fundo-${String(key).slice(1)}.webp`;
/** Cor clara? (o texto por cima fica escuro): pela luminância de #rrggbb. */
export function corClara(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6;
}
/** O tom do fundo da zona: 'light' ou 'dark' (a arte manda; só a cor, pela luminância); null sem fundo. */
export function tomDoFundo(zone) {
  if (!zone?.bg) return null;
  if (zone.bg === 'cor') return corClara(zone.bgColor) ? 'light' : 'dark';
  return TVC_FUNDO[zone.bg]?.tone || null;
}

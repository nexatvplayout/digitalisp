// Tabelas da integração com o Asaas (boleto, Pix e cartão das faturas da plataforma: server/asaas.js). Só aditivas.
//   isp_asaas_cliente   o cliente no Asaas de cada conta (revenda ou cliente direto), por ambiente (sandbox ou produção)
//   isp_asaas_cobranca  a cobrança no Asaas de cada fatura (isp_faturas): links, linha digitável, Pix copia-e-cola e QR Code
//   isp_asaas_evento    os eventos do webhook já tratados (o Asaas reenvia: cada um vale uma vez só)
export function asaasDDL(d) {
  const big = d === 'pg' ? 'BIGINT' : 'INTEGER';
  return `
CREATE TABLE IF NOT EXISTS isp_asaas_cliente (
  tenant_id    ${big} NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ambiente     TEXT NOT NULL,
  customer_id  TEXT NOT NULL,
  dados_hash   TEXT NOT NULL DEFAULT '',
  updated_at   ${big} NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, ambiente)
);
CREATE TABLE IF NOT EXISTS isp_asaas_cobranca (
  fatura_id        ${big} PRIMARY KEY REFERENCES isp_faturas(id) ON DELETE CASCADE,
  ambiente         TEXT NOT NULL,
  payment_id       TEXT NOT NULL,
  customer_id      TEXT NOT NULL DEFAULT '',
  status_asaas     TEXT NOT NULL DEFAULT '',
  invoice_url      TEXT NOT NULL DEFAULT '',
  boleto_url       TEXT NOT NULL DEFAULT '',
  linha_digitavel  TEXT NOT NULL DEFAULT '',
  pix_payload      TEXT NOT NULL DEFAULT '',
  pix_qr           TEXT NOT NULL DEFAULT '',
  pix_expira       TEXT NOT NULL DEFAULT '',
  aviso            TEXT NOT NULL DEFAULT '',
  created_at       ${big} NOT NULL,
  updated_at       ${big} NOT NULL
);
CREATE INDEX IF NOT EXISTS isp_asaas_cobranca_pay ON isp_asaas_cobranca(payment_id);
CREATE TABLE IF NOT EXISTS isp_asaas_evento (
  evento_id   TEXT PRIMARY KEY,
  evento      TEXT NOT NULL,
  payment_id  TEXT NOT NULL DEFAULT '',
  fatura_id   ${big},
  resultado   TEXT NOT NULL DEFAULT '',
  recebido_em ${big} NOT NULL
);
`;
}

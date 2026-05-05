/**
 * Sanitização de PII no texto livre antes de persistir e antes de mandar ao LLM.
 *
 * LGPD: anúncios podem trazer telefone/email/CPF/nome do anunciante na
 * descrição. Esses dados NUNCA devem ser persistidos. Removemos antes do INSERT
 * e antes de chamar Claude (evita vazamento p/ provedor externo).
 *
 * Auditoria 2026-05 — versão v4 (alinhada com `audit.sanitize_pii` no banco
 * — `packages/db/sql/0011_sanitize_pii_v4.sql`):
 *   - Telefone com dígitos espaçados, inclusive DDD ("7 9 9 9 9 9 9- 9 9 1 6")
 *     descoberto em anuncio_id=18 do projeto Supabase remoto.
 *   - Telefone com técnica anti-scraping intra-número
 *     ("(79) 9.9 9 1 6-0 2 3 1") descoberto em anuncio_id=22.
 *   - CRECI com prefixo de UF + sufixo PF/PJ ("CRECI SE2157PF").
 *   - CPF/CNPJ formatados E não-formatados.
 *   - Email, URL com/sem protocolo, WhatsApp/Zap/Wpp inline.
 *
 * Trade-off conhecido: a regex de telefone (10–12 dígitos com até 3 separadores
 * entre cada) pode capturar sequências numéricas longas em texto comum.
 * Falsos positivos são raros e preferíveis a vazar telefone real.
 */

// WhatsApp / Zap / Wpp inline — captura a palavra-chave seguida de 8 a 12
// dígitos com separadores opcionais (consome qualquer telefone após menção).
const WHATSAPP_REGEX =
  /(?:whats(?:app)?|zap|wpp)[\s:.\-]*(?:\(?\d\)?[\s.\-]{0,3}){8,12}/gi;

// CRECI com opcional UF (2-3 letras) + dígitos + opcional sufixo PF/PJ/etc.
const CRECI_REGEX =
  /CRECI[\s./:\-]*[A-Z]{0,3}[\s./:\-]*\d+(?:[\s./:\-]*[A-Z]{1,3})?/gi;

const URL_HTTP_REGEX = /https?:\/\/[^\s]+/gi;
const URL_WWW_REGEX = /\bwww\.[a-z0-9.\-]+\.[a-z]{2,}(?:\/[^\s]*)?/gi;

const EMAIL_REGEX = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;

// CPF/CNPJ formatados primeiro (mais específicos)
const CNPJ_FMT_REGEX = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g;
const CPF_FMT_REGEX = /\d{3}\.\d{3}\.\d{3}-\d{2}/g;

// Phone v4: 10–12 dígitos individuais (DDI 55? + DDD + número), cada dígito
// pode estar entre parênteses e seguido de até 3 separadores (\s, ., -).
// Captura: 79991160231, (79) 99916-0231, (79) 9.9 9 1 6-0 2 3 1,
//          7 9 9 9 9 9 9- 9 9 1 6, +55 79 9 9916 0231.
const PHONE_REGEX =
  /(?:\+[\s.\-]*55[\s.\-]*)?(?:\(?\d\)?[\s.\-]{0,3}){10,12}/g;

// Plain digit CPF/CNPJ (\b para isolar; só sobrevivem ao PHONE_REGEX se
// estiverem cercados por contexto não-numérico — defesa em profundidade).
const CPF_PLAIN_REGEX = /\b\d{11}\b/g;
const CNPJ_PLAIN_REGEX = /\b\d{14}\b/g;

export interface SanitizedResult {
  text: string;
  hadPii: boolean;
  matches: {
    phones: number;
    emails: number;
    cpfs: number;
    cnpjs: number;
    crecis: number;
    whatsapps: number;
    urls: number;
  };
}

export function sanitizeDescricao(raw: string): SanitizedResult {
  let text = raw;
  const matches = {
    phones: 0,
    emails: 0,
    cpfs: 0,
    cnpjs: 0,
    crecis: 0,
    whatsapps: 0,
    urls: 0,
  };

  // Order matters — same as audit.sanitize_pii() in 0011_sanitize_pii_v4.sql.
  text = text.replace(WHATSAPP_REGEX, () => {
    matches.whatsapps++;
    return '[CONTATO_REMOVIDO]';
  });
  text = text.replace(CRECI_REGEX, () => {
    matches.crecis++;
    return '[CRECI_REMOVIDO]';
  });
  text = text.replace(URL_HTTP_REGEX, () => {
    matches.urls++;
    return '[URL_REMOVIDO]';
  });
  text = text.replace(URL_WWW_REGEX, () => {
    matches.urls++;
    return '[URL_REMOVIDO]';
  });
  text = text.replace(EMAIL_REGEX, () => {
    matches.emails++;
    return '[EMAIL_REMOVIDO]';
  });
  text = text.replace(CNPJ_FMT_REGEX, () => {
    matches.cnpjs++;
    return '[CNPJ_REMOVIDO]';
  });
  text = text.replace(CPF_FMT_REGEX, () => {
    matches.cpfs++;
    return '[CPF_REMOVIDO]';
  });
  text = text.replace(PHONE_REGEX, () => {
    matches.phones++;
    return '[TEL_REMOVIDO]';
  });
  text = text.replace(CNPJ_PLAIN_REGEX, () => {
    matches.cnpjs++;
    return '[CNPJ_REMOVIDO]';
  });
  text = text.replace(CPF_PLAIN_REGEX, () => {
    matches.cpfs++;
    return '[CPF_REMOVIDO]';
  });

  const hadPii =
    matches.phones +
      matches.emails +
      matches.cpfs +
      matches.cnpjs +
      matches.crecis +
      matches.whatsapps >
    0;

  return { text: text.trim(), hadPii, matches };
}

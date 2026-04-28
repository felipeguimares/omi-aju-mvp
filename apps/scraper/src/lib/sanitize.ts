/**
 * Sanitização de PII no texto livre antes de persistir e antes de mandar ao LLM.
 *
 * LGPD: anúncios podem trazer telefone/email/CPF/nome do anunciante na
 * descrição. Esses dados NUNCA devem ser persistidos. Removemos antes do INSERT
 * e antes de chamar Claude (evita vazamento p/ provedor externo).
 */

const PHONE_REGEX = /(?:\+?55\s*)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CPF_REGEX = /\d{3}\.\d{3}\.\d{3}-\d{2}/g;
const CNPJ_REGEX = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g;
const URL_REGEX = /https?:\/\/[^\s]+/g;
const CRECI_REGEX = /\bCRECI[\s:]*\d+\b/gi;
const WHATSAPP_REGEX = /(?:whats(?:app)?|zap|wpp)[\s:]*[:.]?[\s]*\(?\d+\)?[\s.-]?\d+[\s.-]?\d+/gi;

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

  text = text.replace(WHATSAPP_REGEX, () => {
    matches.whatsapps++;
    return '[CONTATO_REMOVIDO]';
  });
  text = text.replace(PHONE_REGEX, () => {
    matches.phones++;
    return '[TEL_REMOVIDO]';
  });
  text = text.replace(EMAIL_REGEX, () => {
    matches.emails++;
    return '[EMAIL_REMOVIDO]';
  });
  text = text.replace(CPF_REGEX, () => {
    matches.cpfs++;
    return '[CPF_REMOVIDO]';
  });
  text = text.replace(CNPJ_REGEX, () => {
    matches.cnpjs++;
    return '[CNPJ_REMOVIDO]';
  });
  text = text.replace(CRECI_REGEX, () => {
    matches.crecis++;
    return '[CRECI_REMOVIDO]';
  });
  text = text.replace(URL_REGEX, () => {
    matches.urls++;
    return '[URL_REMOVIDO]';
  });

  const hadPii =
    matches.phones + matches.emails + matches.cpfs + matches.cnpjs + matches.crecis + matches.whatsapps > 0;

  return { text: text.trim(), hadPii, matches };
}

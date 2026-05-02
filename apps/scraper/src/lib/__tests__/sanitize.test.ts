import { describe, expect, it } from 'vitest';

import { sanitizeDescricao } from '../sanitize.js';

/**
 * Regression tests for PII sanitization.
 *
 * Auditoria 2026-05 (S-011 + Phase 4b live):
 *   Os fixtures aqui foram derivados de descrições reais coletadas no
 *   projeto Supabase remoto (anuncio_id=18 e 22). Eles capturam técnicas
 *   anti-scraping observadas em produção:
 *     - dígitos individuais separados por espaço, inclusive no DDD
 *     - CRECI com UF + sufixo PF/PJ
 *
 *   Mantenha sincronizado com `packages/db/sql/0011_sanitize_pii_v4.sql`
 *   (função `audit.sanitize_pii`).
 */

describe('sanitizeDescricao', () => {
  it('replaces a Brazilian phone with country code', () => {
    const r = sanitizeDescricao('Aceita visita: +55 79 99999-1111');
    expect(r.text).not.toContain('99999');
    expect(r.text).toContain('[TEL_REMOVIDO]');
    expect(r.matches.phones).toBeGreaterThanOrEqual(1);
    expect(r.hadPii).toBe(true);
  });

  it('replaces a Brazilian phone without country code, mixed punctuation', () => {
    const r = sanitizeDescricao('Tel (79) 9 9999.1111 falar c/ Maria');
    expect(r.text).not.toMatch(/9999/);
    expect(r.matches.phones).toBeGreaterThanOrEqual(1);
  });

  it('replaces phone with anti-scraping intra-number spacing (anuncio_id=22)', () => {
    // padrão real: "Corretora Dorilene Barros (79) 9.9 9 1 6-0 2 3 1"
    const r = sanitizeDescricao('Corretora Dorilene Barros (79) 9.9 9 1 6-0 2 3 1');
    expect(r.text).not.toContain('9.9 9 1 6');
    expect(r.text).not.toContain('0 2 3 1');
    expect(r.text).toContain('[TEL_REMOVIDO]');
    expect(r.matches.phones).toBeGreaterThanOrEqual(1);
  });

  it('replaces phone with spaced DDD (anuncio_id=18)', () => {
    // padrão real: "Necessário Caução 7 9 9 9 9 9 9- 9 9 1 6"
    const r = sanitizeDescricao('Necessário Caução 7 9 9 9 9 9 9- 9 9 1 6 fim');
    expect(r.text).not.toContain('7 9 9 9 9');
    expect(r.text).not.toContain('9 9 1 6');
    expect(r.text).toContain('[TEL_REMOVIDO]');
  });

  it('replaces an email', () => {
    const r = sanitizeDescricao('Contato: joao.silva+ofertas@imobiliaria.com.br');
    expect(r.text).not.toContain('@');
    expect(r.matches.emails).toBe(1);
  });

  it('replaces a formatted CPF', () => {
    const r = sanitizeDescricao('CPF: 123.456.789-00 do anunciante');
    expect(r.text).not.toContain('123.456');
    expect(r.matches.cpfs).toBe(1);
  });

  it('replaces an unformatted 11-digit CPF', () => {
    const r = sanitizeDescricao('Documento 12345678901 do proprietário');
    expect(r.text).not.toContain('12345678901');
    // either captured by CPF_PLAIN or by PHONE_REGEX (11 digits) — both OK
    expect(r.matches.cpfs + r.matches.phones).toBeGreaterThanOrEqual(1);
  });

  it('replaces a formatted CNPJ', () => {
    const r = sanitizeDescricao('CNPJ 12.345.678/0001-90 da imobiliária');
    expect(r.text).not.toContain('12.345.678');
    expect(r.matches.cnpjs).toBe(1);
  });

  it('replaces an unformatted 14-digit CNPJ', () => {
    const r = sanitizeDescricao('Razão social 12345678000190');
    expect(r.text).not.toContain('12345678000190');
    expect(r.matches.cnpjs + r.matches.phones).toBeGreaterThanOrEqual(1);
  });

  it('replaces CRECI in different forms', () => {
    const r = sanitizeDescricao('Vendido por CRECI: 12345 e CRECI 67890');
    expect(r.text).not.toContain('12345');
    expect(r.text).not.toContain('67890');
    expect(r.matches.crecis).toBe(2);
  });

  it('replaces CRECI with UF prefix and PF/PJ suffix (anuncio_id=18)', () => {
    // padrão real: "Demóstenes Quintela Imóveis - CRECI SE2157PF"
    const r = sanitizeDescricao('Imóveis - CRECI SE2157PF Vendedor');
    expect(r.text).not.toContain('SE2157');
    expect(r.text).toContain('[CRECI_REMOVIDO]');
    expect(r.matches.crecis).toBe(1);
  });

  it('replaces CRECI with slashed UF', () => {
    const r = sanitizeDescricao('Anunciante CRECI/SE 12345-PJ ofertando');
    expect(r.text).not.toContain('12345');
    expect(r.matches.crecis).toBe(1);
  });

  it('replaces WhatsApp variations', () => {
    const r = sanitizeDescricao('WhatsApp 79 99999-1111 ou Zap (79) 98888-2222');
    expect(r.text).not.toContain('99999');
    expect(r.text).not.toContain('98888');
    expect(r.matches.whatsapps + r.matches.phones).toBeGreaterThanOrEqual(2);
  });

  it('replaces http/https URLs', () => {
    const r = sanitizeDescricao('Veja em https://example.com/imovel?id=42');
    expect(r.text).not.toContain('example.com');
    expect(r.matches.urls).toBe(1);
  });

  it('replaces www URLs without protocol', () => {
    const r = sanitizeDescricao('Visite www.imobiliariax.com.br/atalaia/cobertura');
    expect(r.text).not.toContain('imobiliariax');
    expect(r.matches.urls).toBe(1);
  });

  it('returns hadPii=false on a clean description', () => {
    const r = sanitizeDescricao('Apartamento de 3 quartos com vista mar e garagem.');
    expect(r.hadPii).toBe(false);
    expect(r.text).toBe('Apartamento de 3 quartos com vista mar e garagem.');
  });

  it('is idempotent — running twice produces the same output', () => {
    const dirty = 'Casa em condomínio fechado. Tel (79) 99999-1111. CRECI 12345.';
    const r1 = sanitizeDescricao(dirty);
    const r2 = sanitizeDescricao(r1.text);
    expect(r2.text).toBe(r1.text);
    expect(r2.hadPii).toBe(false);
  });

  it('handles a realistic OLX description with multiple PII items', () => {
    const dirty = [
      'Apartamento 2 quartos - Atalaia',
      'Aceita visita: WhatsApp (79) 99999-1111',
      'Email: contato@imobiliariax.com.br',
      'CPF do proprietário: 123.456.789-00',
      'CRECI: 1234',
      'Confira: https://imobiliariax.com.br/123',
    ].join('\n');
    const r = sanitizeDescricao(dirty);
    expect(r.hadPii).toBe(true);
    expect(r.text).not.toContain('@');
    expect(r.text).not.toContain('99999');
    expect(r.text).not.toContain('123.456');
    expect(r.text).not.toContain('CRECI: 1234');
    expect(r.text).not.toContain('imobiliariax.com.br');
    expect(r.matches.emails).toBe(1);
    expect(r.matches.cpfs).toBe(1);
    expect(r.matches.crecis).toBe(1);
    expect(r.matches.urls).toBeGreaterThanOrEqual(1);
  });

  it('handles the full anuncio_id=22 fixture verbatim (production data)', () => {
    // Trecho real do anúncio coletado em 2026-04 (descrição abreviada)
    const dirty =
      'Vendo apartamento. Corretora Dorilene Barros (79) 9.9 9 1 6-0 2 3 1 ' +
      'CRECI SE2157PF Local Quattro Imobi Av. Hermes Fontes';
    const r = sanitizeDescricao(dirty);
    expect(r.text).not.toContain('9 9 1 6');
    expect(r.text).not.toContain('0 2 3 1');
    expect(r.text).not.toContain('SE2157');
    expect(r.text).toContain('[TEL_REMOVIDO]');
    expect(r.text).toContain('[CRECI_REMOVIDO]');
  });

  it('does not over-strip plain numeric strings shorter than 10 digits', () => {
    // CEP, ano, área, valores < 10 dígitos não devem virar [TEL_REMOVIDO]
    const r = sanitizeDescricao('Apto 80m² CEP 49032-010 ano 2023 valor R$ 350.000');
    expect(r.text).toContain('80m²');
    expect(r.text).toContain('2023');
    // O CEP 49032-010 (8 dígitos) NÃO deve ser sanitizado.
    expect(r.text).toContain('49032');
  });
});

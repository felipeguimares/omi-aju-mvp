-- ============================================================
-- Migration 0011 — Sanitize PII v4: CRECI com UF + tipo (PF/PJ)
--
-- Achado pós-v3: anuncio_id=18 mantém "CRECI SE2157PF" no texto.
-- O regex v3 exigia dígitos imediatamente após "CRECI"; o formato
-- real do registro de corretor inclui:
--   * apenas número:     CRECI 12345
--   * UF + número:       CRECI SE 1234, CRECI/SE 1234, CRECISE2157
--   * número + tipo:     CRECI 1234-PF, CRECI 1234 PJ
--   * tudo combinado:    CRECI SE2157PF
--
-- v4 cobre todos: `(?i)CRECI[ \t./:\-]*[A-Z]{0,3}[ \t./:\-]*\d+([ \t./:\-]*[A-Z]{1,3})?`
-- ============================================================

create or replace function audit.sanitize_pii(input text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $f$
declare
  result text := coalesce(input, '');
begin
  if result = '' then return result; end if;

  -- WhatsApp / Zap / Wpp inline + phone-shaped sequence
  result := regexp_replace(result,
    '(?i)(whats(app)?|zap|wpp)[ \t:.\-]*(\(?\d\)?[ \t.\-]{0,3}){8,12}',
    '[CONTATO_REMOVIDO]', 'g');

  -- CRECI v4: opcional UF + dígitos + opcional sufixo PF/PJ
  result := regexp_replace(result,
    '(?i)CRECI[ \t./:\-]*[A-Z]{0,3}[ \t./:\-]*\d+([ \t./:\-]*[A-Z]{1,3})?',
    '[CRECI_REMOVIDO]', 'g');

  -- URL com protocolo
  result := regexp_replace(result,
    '(?i)https?://[^[:space:]]+', '[URL_REMOVIDO]', 'g');

  -- URL com www.
  result := regexp_replace(result,
    '(?i)\mwww\.[a-z0-9.\-]+\.[a-z]{2,}(/[^[:space:]]*)?',
    '[URL_REMOVIDO]', 'g');

  -- Email
  result := regexp_replace(result,
    '[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}',
    '[EMAIL_REMOVIDO]', 'g');

  -- CNPJ formatado
  result := regexp_replace(result,
    '\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}', '[CNPJ_REMOVIDO]', 'g');

  -- CPF formatado
  result := regexp_replace(result,
    '\d{3}\.\d{3}\.\d{3}-\d{2}', '[CPF_REMOVIDO]', 'g');

  -- Phone v3: 10–12 dígitos individuais com separadores opcionais
  result := regexp_replace(result,
    '(\+[ \t.\-]*55[ \t.\-]*)?(\(?\d\)?[ \t.\-]{0,3}){10,12}',
    '[TEL_REMOVIDO]', 'g');

  -- CNPJ não-formatado
  result := regexp_replace(result, '\m\d{14}\M', '[CNPJ_REMOVIDO]', 'g');
  -- CPF não-formatado
  result := regexp_replace(result, '\m\d{11}\M', '[CPF_REMOVIDO]', 'g');

  return trim(result);
end;
$f$;

comment on function audit.sanitize_pii(text) is
  'v4: CRECI com UF/PF/PJ + telefone com DDD espaçado. Espelha apps/scraper/src/lib/sanitize.ts.';

with sanitized as (
  select anuncio_id,
    descricao_texto as old_desc,
    audit.sanitize_pii(descricao_texto) as new_desc,
    raw_payload->>'descricaoTexto' as old_raw_desc,
    audit.sanitize_pii(raw_payload->>'descricaoTexto') as new_raw_desc,
    case when raw_payload ? 'descricaoTexto' then
      jsonb_set(raw_payload, '{descricaoTexto}',
        to_jsonb(audit.sanitize_pii(raw_payload->>'descricaoTexto')), false)
    else raw_payload end as new_raw
  from staging.anuncio_pendente
),
upd as (
  update staging.anuncio_pendente ap
  set descricao_texto = s.new_desc, raw_payload = s.new_raw
  from sanitized s
  where ap.anuncio_id = s.anuncio_id
    and (
      coalesce(s.old_desc, '')     is distinct from coalesce(s.new_desc, '')
      or coalesce(s.old_raw_desc, '') is distinct from coalesce(s.new_raw_desc, '')
    )
  returning ap.anuncio_id
)
insert into audit.curadoria_log (anuncio_id, acao, curador_email, decidido_em)
select anuncio_id, 'corrigido', 'system@audit-2026-05-v4', now()
from upd;

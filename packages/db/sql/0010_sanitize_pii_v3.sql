-- ============================================================
-- Migration 0010 — Sanitize PII v3: dígitos espaçados também no DDD
--
-- Achado novo na validação da 0009 (auditoria 2026-05-02):
--   anuncio_id=18 contém "Necessário Caução 7 9 9 9 9 9 9- 9 9 1 6"
--   onde TODOS os 11 dígitos (incluindo DDD `79`) estão separados por
--   espaços. O regex v2 ainda exigia DDD contíguo (`\(?\d{2}\)?`).
--
-- v3: relaxa o requisito de contiguidade do DDD. Captura qualquer
--     sequência de 10-12 dígitos individuais, cada um podendo ter
--     parênteses opcionais e até 3 separadores depois.
--
-- Regex v3 final:
--   (\+[ \t.\-]*55[ \t.\-]*)?(\(?\d\)?[ \t.\-]{0,3}){10,12}
--
-- Trade-off: pode capturar sequências longas de dígitos com pontos
-- (ex.: "valor 1.234.567,89" — 7 dígitos com pontos = 7 < 10, OK;
--  "código 1234567890" — exatamente 10 dígitos contíguos = SIM,
--  capturado e marcado como [TEL_REMOVIDO]). False positive aceitável
-- vs. deixar telefone real passar.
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

  -- WhatsApp / Zap / Wpp inline followed by phone-like number
  result := regexp_replace(result,
    '(?i)(whats(app)?|zap|wpp)[ \t:.\-]*(\(?\d\)?[ \t.\-]{0,3}){8,12}',
    '[CONTATO_REMOVIDO]', 'g');

  -- CRECI
  result := regexp_replace(result,
    '(?i)CRECI[ \t:]*\d+', '[CRECI_REMOVIDO]', 'g');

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

  -- Phone v3: 10–12 dígitos individuais, cada um com parênteses
  -- opcionais e até 3 separadores depois. Pega:
  --   79991160231                       (sem separador)
  --   (79) 99916-0231                   (canônico)
  --   (79) 9.9 9 1 6-0 2 3 1            (anti-scraping intra-número)
  --   7 9 9 9 9 9 9- 9 9 1 6            (anti-scraping DDD inclusive)
  --   +55 79 9 9916 0231                (DDI separado)
  result := regexp_replace(result,
    '(\+[ \t.\-]*55[ \t.\-]*)?(\(?\d\)?[ \t.\-]{0,3}){10,12}',
    '[TEL_REMOVIDO]', 'g');

  -- CNPJ não-formatado (14 dígitos contíguos, raros após v3)
  result := regexp_replace(result, '\m\d{14}\M', '[CNPJ_REMOVIDO]', 'g');

  -- CPF não-formatado (11 dígitos contíguos, raros após v3)
  result := regexp_replace(result, '\m\d{11}\M', '[CPF_REMOVIDO]', 'g');

  return trim(result);
end;
$f$;

comment on function audit.sanitize_pii(text) is
  'v3: cobre técnica anti-scraping com DDD espaçado (7 9 9 9 9 9 9- 9 9 1 6). Espelha apps/scraper/src/lib/sanitize.ts. Idempotente.';

-- ------------------------------------------------------------
-- Re-aplicar backfill com regex v3 (idempotente).
-- ------------------------------------------------------------
with sanitized as (
  select
    anuncio_id,
    descricao_texto                                       as old_desc,
    audit.sanitize_pii(descricao_texto)                   as new_desc,
    raw_payload->>'descricaoTexto'                        as old_raw_desc,
    audit.sanitize_pii(raw_payload->>'descricaoTexto')    as new_raw_desc,
    case
      when raw_payload ? 'descricaoTexto' then
        jsonb_set(raw_payload, '{descricaoTexto}',
          to_jsonb(audit.sanitize_pii(raw_payload->>'descricaoTexto')), false)
      else raw_payload
    end as new_raw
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
select anuncio_id, 'corrigido', 'system@audit-2026-05-v3', now()
from upd;

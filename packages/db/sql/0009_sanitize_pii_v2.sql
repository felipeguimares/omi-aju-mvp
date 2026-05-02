-- ============================================================
-- Migration 0009 — Sanitize PII v2: cobrir números com dígitos
--                   separados por espaço (técnica anti-scraping)
--
-- Achado novo durante validação da 0008 (auditoria 2026-05-02):
--   anuncio_id=22 contém o trecho "Corretora ... (79) 9.9 9 1 6-0 2 3 1"
--   onde o anunciante separou cada dígito do número com espaços para
--   contornar bots de scraping. O regex de telefone v1 procurava
--   blocos de 4 dígitos contíguos e deixava esse padrão passar.
--
--   A v2 usa um padrão mais flexível:
--     (\d[ \t.\-]{0,3}){10,11}
--   captura 10–11 dígitos com até 3 separadores entre cada — pega:
--     - 79991160231        (sem separador)
--     - 79 99916-0231      (formato canônico)
--     - (79) 9.9 9 1 6-0 2 3 1   (anti-scraping)
--     - +55 79 9 9916 0231
--
--   Trade-off: pode capturar sequências numéricas longas com
--   separadores em texto comum (ex: "ano 2 0 2 6" tem 4 dígitos —
--   abaixo do limite de 10, então OK). Falsos positivos esperados
--   são raros — preferíveis a vazar telefone real.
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
  if result = '' then
    return result;
  end if;

  -- Order matters: greedy patterns first.

  -- WhatsApp / Zap / Wpp inline followed by phone-like number
  result := regexp_replace(
    result,
    '(?i)(whats(app)?|zap|wpp)[ \t:.\-]*(\d[ \t.\-]{0,3}){8,11}',
    '[CONTATO_REMOVIDO]',
    'g'
  );

  -- CRECI
  result := regexp_replace(
    result,
    '(?i)CRECI[ \t:]*\d+',
    '[CRECI_REMOVIDO]',
    'g'
  );

  -- URL com protocolo
  result := regexp_replace(
    result,
    '(?i)https?://[^[:space:]]+',
    '[URL_REMOVIDO]',
    'g'
  );

  -- URL com www.
  result := regexp_replace(
    result,
    '(?i)\mwww\.[a-z0-9.\-]+\.[a-z]{2,}(/[^[:space:]]*)?',
    '[URL_REMOVIDO]',
    'g'
  );

  -- Email
  result := regexp_replace(
    result,
    '[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}',
    '[EMAIL_REMOVIDO]',
    'g'
  );

  -- CNPJ formatado
  result := regexp_replace(
    result,
    '\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}',
    '[CNPJ_REMOVIDO]',
    'g'
  );

  -- CPF formatado
  result := regexp_replace(
    result,
    '\d{3}\.\d{3}\.\d{3}-\d{2}',
    '[CPF_REMOVIDO]',
    'g'
  );

  -- Phone v2: 10 a 11 dígitos com até 3 separadores entre cada
  -- (DDD + número, com ou sem nono dígito; com ou sem DDI 55).
  -- Otimizado: o `(\d[ \t.\-]{0,3}){10,11}` consome o número inteiro,
  -- separadores incluídos. Aplicado ANTES do CPF/CNPJ não-formatado
  -- pois o padrão é maior.
  result := regexp_replace(
    result,
    '(\+?55[ \t.\-]{0,3})?\(?\d{2}\)?[ \t.\-]{0,3}(\d[ \t.\-]{0,3}){8,9}',
    '[TEL_REMOVIDO]',
    'g'
  );

  -- CNPJ não-formatado (14 dígitos isolados, após telefone consumir 10-11)
  result := regexp_replace(result, '\m\d{14}\M', '[CNPJ_REMOVIDO]', 'g');

  -- CPF não-formatado (11 dígitos isolados — só sobreviveriam se o regex
  -- de telefone falhar; raro, mas mantemos por defesa em profundidade)
  result := regexp_replace(result, '\m\d{11}\M', '[CPF_REMOVIDO]', 'g');

  return trim(result);
end;
$f$;

comment on function audit.sanitize_pii(text) is
  'Sanitiza PII (telefone com dígitos espaçados, email, CPF/CNPJ, CRECI, URL, WhatsApp). v2: cobre técnica anti-scraping ((79) 9.9 9 1 6-0 2 3 1). Espelha apps/scraper/src/lib/sanitize.ts. Idempotente.';

-- ------------------------------------------------------------
-- Re-aplicar backfill com regex v2 (idempotente).
-- Anúncios que já estão sanitizados não recebem nova entrada de
-- audit log porque a comparação `is distinct from` retorna false.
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
        jsonb_set(
          raw_payload,
          '{descricaoTexto}',
          to_jsonb(audit.sanitize_pii(raw_payload->>'descricaoTexto')),
          false
        )
      else raw_payload
    end                                                   as new_raw
  from staging.anuncio_pendente
),
upd as (
  update staging.anuncio_pendente ap
  set
    descricao_texto = s.new_desc,
    raw_payload     = s.new_raw
  from sanitized s
  where ap.anuncio_id = s.anuncio_id
    and (
      coalesce(s.old_desc, '')     is distinct from coalesce(s.new_desc, '')
      or coalesce(s.old_raw_desc, '') is distinct from coalesce(s.new_raw_desc, '')
    )
  returning ap.anuncio_id
)
insert into audit.curadoria_log (anuncio_id, acao, curador_email, decidido_em)
select anuncio_id, 'corrigido', 'system@audit-2026-05-v2', now()
from upd;

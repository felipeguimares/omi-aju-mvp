-- ============================================================
-- Migration 0008 — Backfill de sanitização de PII nos 137 anúncios
--                   coletados antes do fix S-011
--
-- Auditoria 2026-05 (Fase 4b): a coluna `raw_payload` jsonb foi
-- preenchida com o objeto cru (incluindo `descricaoTexto` ANTES da
-- sanitização). O scraper foi corrigido (apps/scraper/src/lib/persist.ts)
-- mas os 137 registros já existentes mantém PII residual em
-- `raw_payload->>'descricaoTexto'`.
--
-- Esta migration:
--   1. Cria audit.sanitize_pii(text) returns text — equivalente Postgres
--      da função TS em apps/scraper/src/lib/sanitize.ts.
--   2. Aplica `audit.sanitize_pii(...)` sobre `descricao_texto` (re-aplica;
--      idempotente) e sobre `raw_payload->>'descricaoTexto'` em
--      staging.anuncio_pendente.
--   3. Loga em audit.curadoria_log (acao='corrigido', curador_email
--      = 'system@audit-2026-05') a remediação aplicada.
--
-- Idempotente: re-rodar não causa dano (regex em texto já sanitizado
-- não muda nada).
--
-- Padrões cobertos (espelha o regex JS):
--   * email
--   * telefone BR (com/sem DDI; com/sem 9; com/sem máscara)
--   * CPF formatado e 11-dígitos isolados
--   * CNPJ formatado e 14-dígitos isolados
--   * CRECI
--   * URL http(s) e www.
--   * WhatsApp/Zap/Wpp inline
-- ============================================================

create or replace function audit.sanitize_pii(input text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  result text := coalesce(input, '');
begin
  if result = '' then
    return result;
  end if;

  -- Order matters: greedy patterns first to avoid sub-match collisions.

  -- WhatsApp / Zap / Wpp inline (consumes any phone-like number after the keyword)
  result := regexp_replace(
    result,
    '(?i)(whats(app)?|zap|wpp)[ \t:.\-]*\(?\d+\)?[ \t.\-]?\d+[ \t.\-]?\d+',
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

  -- URL with protocol
  result := regexp_replace(
    result,
    '(?i)https?://[^[:space:]]+',
    '[URL_REMOVIDO]',
    'g'
  );

  -- URL with www.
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

  -- CNPJ formatado XX.XXX.XXX/XXXX-XX
  result := regexp_replace(
    result,
    '\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}',
    '[CNPJ_REMOVIDO]',
    'g'
  );

  -- CPF formatado XXX.XXX.XXX-XX
  result := regexp_replace(
    result,
    '\d{3}\.\d{3}\.\d{3}-\d{2}',
    '[CPF_REMOVIDO]',
    'g'
  );

  -- CNPJ não-formatado (14 dígitos isolados)
  result := regexp_replace(result, '\m\d{14}\M', '[CNPJ_REMOVIDO]', 'g');

  -- CPF não-formatado (11 dígitos isolados)
  result := regexp_replace(result, '\m\d{11}\M', '[CPF_REMOVIDO]', 'g');

  -- Phone BR (DDD + 9? + 4 + 4)
  result := regexp_replace(
    result,
    '(\+?55[ \t]*)?\(?\d{2}\)?[ \t.\-]*(9[ \t.\-]*)?\d{4}[ \t.\-]?\d{4}',
    '[TEL_REMOVIDO]',
    'g'
  );

  return trim(result);
end;
$$;

comment on function audit.sanitize_pii(text) is
  'Sanitiza PII (telefone, email, CPF/CNPJ, CRECI, URL, WhatsApp) em texto livre. Espelha o regex JS em apps/scraper/src/lib/sanitize.ts. Idempotente.';

-- ------------------------------------------------------------
-- Backfill: sanitize descricao_texto e raw_payload.descricaoTexto
--
-- Single statement (UPDATE com CTE + INSERT no audit log via WITH):
-- garante atomicidade — ou tudo, ou nada.
-- ------------------------------------------------------------
with sanitized as (
  select
    anuncio_id,
    descricao_texto                                       as old_desc,
    audit.sanitize_pii(descricao_texto)                   as new_desc,
    raw_payload->>'descricaoTexto'                        as old_raw_desc,
    audit.sanitize_pii(raw_payload->>'descricaoTexto')    as new_raw_desc,
    raw_payload                                           as old_raw,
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
select anuncio_id, 'corrigido', 'system@audit-2026-05', now()
from upd;

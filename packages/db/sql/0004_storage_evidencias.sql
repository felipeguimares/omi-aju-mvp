-- ============================================================
-- Migration 0004 — Supabase Storage bucket `evidencias`
-- Armazena screenshots dos anúncios (evidência forense).
--
-- Citação operador SEMFAZ: "grava o link, e você tem que gravar
-- também a tela, né? Porque os anúncios de tempos em tempos são
-- removidos."
--
-- Estrutura de path:
--   evidencias/{fonte}/{ano}/{mes}/{anuncio_id}-{timestamp}.png
--
-- Modelo de segurança (cadeia de custódia forense):
--   * Upload: APENAS service_role (Edge Function de captura)
--   * Read:   authenticated (UI de curadoria) via signed URL
--             ou service_role (geração de signed URL pública na demo)
--   * Update: ninguém — evidência é imutável
--   * Delete: APENAS service_role (jobs de retenção/lifecycle)
-- ============================================================

-- ------------------------------------------------------------
-- 1) Bucket privado
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'evidencias',
  'evidencias',
  false,                       -- privado: acesso só com signed URL ou role
  10485760,                    -- 10 MB / arquivo
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update set
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types,
  public             = excluded.public;

-- ------------------------------------------------------------
-- 2) Policies de Storage (idempotentes)
--    storage.objects já tem RLS habilitado pelo Supabase.
--    service_role bypassa RLS automaticamente.
-- ------------------------------------------------------------

-- Drop antes de recriar (idempotência em re-runs / branches)
drop policy if exists "authenticated_read_evidencias"   on storage.objects;
drop policy if exists "authenticated_insert_evidencias" on storage.objects;

-- READ: authenticated lê tudo do bucket (UI de curadoria)
create policy "authenticated_read_evidencias"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'evidencias');

-- INSERT/UPDATE/DELETE intencionalmente SEM policies para roles
-- não-service. service_role bypassa RLS, então:
--   * Edge Function de captura (service_role) faz upload
--   * Job de retenção (service_role) faz delete
--   * Ninguém mais escreve no bucket — preserva cadeia de custódia
--
-- Se no futuro a UI precisar permitir upload manual por curador,
-- adicionar policy com `with check` mais restritivo (ex: validar
-- que o path começa com 'manual/{auth.uid()}/').

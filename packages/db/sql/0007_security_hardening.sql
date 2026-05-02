-- ============================================================
-- Migration 0007 — Security hardening (auditoria 2026-05-01/02)
--
-- Achados endereçados (referências ao AUDIT_SUPABASE.md):
--
--   B-001 / B-002 — RLS sem policy em mart.dim_bairro, ml.modelo_versao,
--                   ml.predicao (advisor `rls_enabled_no_policy`).
--                   Adiciona policies explícitas; RLS já estava enabled
--                   nas três tabelas no momento da auditoria.
--
--   B-003 — public.pub_imovel_atalaia exibia `inscricao_imobiliaria`
--           para anon. Coluna removida.
--
--   B-005 — staging.fila_curadoria era materialized view (ignora RLS)
--           e nunca era refreshada. Substituída por view normal.
--
--   B-007 — audit.curadoria_log permitia `curador_email` forjado em
--           INSERT (advisor `rls_policy_always_true`). Policy substituída
--           por check `auth.jwt() ->> 'email'`.
--
--   B-020 — As 4 views públicas estavam em SECURITY DEFINER (default
--           Postgres) com owner=postgres (rolbypassrls=true). Qualquer
--           leitura de anon/authenticated bypassava RLS das tabelas
--           base. Aplicado `SET (security_invoker = on)` em todas.
--           Advisor `security_definer_view` level=ERROR resolvido.
--
--   B-021 — `public.pub_anuncio_coleta` (recuperada na 0006) expunha
--           campos sensíveis para `authenticated`: descricao_texto,
--           endereco_bruto, cep, inscricao_imobiliaria, curador_email,
--           motivos_validacao, recusa_motivo, fonte_id_externo, url,
--           fotos_urls, screenshot_path. Reescrita sem essas colunas.
--
-- Idempotente. Não-destrutiva exceto por DROP MATERIALIZED VIEW
-- staging.fila_curadoria (vazia — nunca recebeu REFRESH).
-- ============================================================

-- ------------------------------------------------------------
-- B-020 — Forçar SECURITY INVOKER nas views existentes
-- (re-emit ALTER após o DROP+CREATE delas mais abaixo é
--  redundante mas idempotente; manter por defesa em profundidade.)
-- ------------------------------------------------------------
alter view if exists public.pub_qualidade_coleta  set (security_invoker = on);
alter view if exists public.pub_coleta_kpis       set (security_invoker = on);
alter view if exists staging.v_pendente_cadastro  set (security_invoker = on);

-- ------------------------------------------------------------
-- B-001 — mart.dim_bairro sem policy (RLS já habilitada)
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='mart' and tablename='dim_bairro'
      and policyname='public_read_dim_bairro'
  ) then
    create policy "public_read_dim_bairro" on mart.dim_bairro
      for select to anon, authenticated using (true);
  end if;
end $$;

-- ------------------------------------------------------------
-- B-002 — ml.modelo_versao e ml.predicao sem policy
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='ml' and tablename='modelo_versao'
      and policyname='authenticated_select_modelo_versao'
  ) then
    create policy "authenticated_select_modelo_versao" on ml.modelo_versao
      for select to authenticated using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='ml' and tablename='predicao'
      and policyname='authenticated_select_predicao'
  ) then
    create policy "authenticated_select_predicao" on ml.predicao
      for select to authenticated using (true);
  end if;
end $$;

-- ------------------------------------------------------------
-- B-007 — audit.curadoria_log INSERT com check do JWT
-- (advisor `rls_policy_always_true` resolvido)
-- ------------------------------------------------------------
drop policy if exists "authenticated_insert_audit" on audit.curadoria_log;

create policy "authenticated_insert_audit" on audit.curadoria_log
  for insert to authenticated
  with check (curador_email = (auth.jwt() ->> 'email'));

-- A policy de SELECT em audit.curadoria_log permanece (transparência intra-equipe).

-- ------------------------------------------------------------
-- B-003 — public.pub_imovel_atalaia sem inscricao_imobiliaria
-- (DROP + CREATE para reordenar/remover colunas + ativar invoker)
-- ------------------------------------------------------------
drop view if exists public.pub_imovel_atalaia;

create view public.pub_imovel_atalaia
  with (security_invoker = on)
as
select
  fa.anuncio_id,
  fa.tipologia,
  fa.tipo_negocio,
  fa.tipo_imovel,
  fa.valor,
  fa.valor_m2,
  fa.area_construida_m2,
  fa.frente_imovel_m,
  fa.qtd_dormitorios,
  fa.qtd_suites,
  fa.qtd_banheiros,
  fa.qtd_vagas,
  fa.andar,
  fa.tem_elevador,
  fa.em_condominio,
  fa.vista,
  fa.reformado,
  fa.mobiliado,
  fa.tem_piscina_unidade,
  fa.tem_varanda_gourmet,
  -- inscricao_imobiliaria intencionalmente OMITIDA — ver AUDIT_SUPABASE.md B-003.
  st_y(fa.geom) as latitude,
  st_x(fa.geom) as longitude,
  fa.promovido_em,
  db.nome as bairro,
  db.macrozona
from mart.fct_anuncio fa
join mart.dim_bairro db on db.bairro_id = fa.bairro_id;

grant select on public.pub_imovel_atalaia to anon, authenticated;

-- ------------------------------------------------------------
-- B-021 — public.pub_anuncio_coleta sem campos sensíveis
--
-- A view tinha SECURITY DEFINER + owner=postgres + grant authenticated:
-- bypass de RLS de staging.anuncio_pendente. Reescrita removendo PII
-- (descricao_texto, endereco_bruto, cep, inscricao_imobiliaria,
-- curador_email, motivos_validacao, recusa_motivo, fonte_id_externo,
-- url, fotos_urls, screenshot_path) e ativando security_invoker.
--
-- A UI de curadoria que precisa desses campos sensíveis acessa
-- staging.anuncio_pendente via service_role server-side.
-- ------------------------------------------------------------
drop view if exists public.pub_anuncio_coleta;

create view public.pub_anuncio_coleta
  with (security_invoker = on)
as
select
  ap.anuncio_id,
  ap.fonte,
  ap.fingerprint,
  ap.tipo_negocio,
  ap.tipo_imovel,
  ap.tipo_imovel_raw,
  ap.tipologia,
  ap.bairro_id,
  db.nome              as bairro_nome,
  db.macrozona         as bairro_macrozona,
  case
    when ap.geom is not null then round(st_y(ap.geom)::numeric, 4)
    else null::numeric
  end as latitude_aprox,   -- ~11m precision
  case
    when ap.geom is not null then round(st_x(ap.geom)::numeric, 4)
    else null::numeric
  end as longitude_aprox,
  ap.confianca_geocoding,
  ap.valor,
  ap.valor_condominio,
  ap.iptu_anual,
  ap.area_construida_m2,
  ap.area_terreno_m2,
  ap.valor_m2,
  ap.qtd_dormitorios,
  ap.qtd_suites,
  ap.qtd_banheiros,
  ap.qtd_vagas,
  ap.andar,
  ap.frente_imovel_m,
  ap.tem_elevador,
  ap.em_condominio,
  ap.tipo_anunciante,
  ap.qtd_fotos,
  ap.status,
  ap.status_validacao,
  ap.data_publicacao,
  ap.data_atualizacao,
  ap.coleta_ts
from staging.anuncio_pendente ap
left join mart.dim_bairro db on db.bairro_id = ap.bairro_id;

grant select on public.pub_anuncio_coleta to authenticated;

-- ------------------------------------------------------------
-- B-005 — substituir materialized view por view normal
-- ------------------------------------------------------------
drop materialized view if exists staging.fila_curadoria;
drop view if exists staging.fila_curadoria;

create view staging.fila_curadoria
  with (security_invoker = on)
as
select
  ap.anuncio_id,
  ap.fonte,
  ap.tipo_negocio,
  ap.tipo_imovel,
  ap.valor,
  ap.area_construida_m2,
  ap.valor_m2,
  ap.confianca_geocoding,
  ap.coleta_ts,
  (coalesce(ap.valor, 0) / 1e6) *
    (1 - 0.5 * coalesce(ap.confianca_geocoding, 0)) as score_prioridade,
  ap.geom
from staging.anuncio_pendente ap
where ap.status = 'pendente_curadoria';

-- O índice idx_fila_score (criado em 0001 sobre a MV) caiu junto
-- com o DROP MATERIALIZED VIEW. Performance equivalente vem de
-- idx_pendente_score já existente em staging.anuncio_pendente.

-- ------------------------------------------------------------
-- Performance — indexes faltantes em FK (advisor unindexed_foreign_keys)
-- ------------------------------------------------------------
create index if not exists idx_predicao_modelo
  on ml.predicao (modelo_id);

create index if not exists idx_pendente_bairro
  on staging.anuncio_pendente (bairro_id);

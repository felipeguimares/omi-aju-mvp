-- ============================================================
-- Migration 0006 — Views públicas de coleta + KPIs
--
-- Recuperada da auditoria 2026-05 (Fase 4b): a migration
-- `20260429202049 — 0006_view_anuncios_coleta` JÁ ESTAVA APLICADA
-- no projeto Supabase remoto (`omi-aju-semfaz`, sa-east-1) mas
-- nunca foi versionada no repo. Este arquivo restaura a fonte
-- da verdade.
--
-- Reload-safe via DROP IF EXISTS + CREATE.
--
-- ATENÇÃO (auditoria 2026-05):
--   * As 3 views eram criadas com SECURITY DEFINER por padrão do
--     Postgres + owner=postgres → bypass total de RLS quando lidas
--     por anon/authenticated.
--   * A migration 0007_security_hardening corrige isso com
--     `SET (security_invoker = on)` + DROP de colunas sensíveis.
-- ============================================================

drop view if exists public.pub_anuncio_coleta;

create view public.pub_anuncio_coleta as
select
  ap.anuncio_id,
  ap.fonte,
  ap.fonte_id_externo,
  ap.url,
  ap.fingerprint,
  ap.tipo_negocio,
  ap.tipo_imovel,
  ap.tipo_imovel_raw,
  ap.tipologia,
  ap.bairro_id,
  db.nome              as bairro_nome,
  db.macrozona         as bairro_macrozona,
  ap.endereco_bruto,
  ap.cep,
  case
    when ap.geom is not null then st_y(ap.geom)
    else null::double precision
  end as latitude,
  case
    when ap.geom is not null then st_x(ap.geom)
    else null::double precision
  end as longitude,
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
  ap.inscricao_imobiliaria,
  ap.tipo_anunciante,
  ap.qtd_fotos,
  ap.fotos_urls,
  ap.descricao_texto,
  ap.screenshot_path,
  ap.status,
  ap.status_validacao,
  ap.motivos_validacao,
  ap.recusa_motivo,
  ap.curador_email,
  ap.curado_em,
  ap.data_publicacao,
  ap.data_atualizacao,
  ap.coleta_ts
from staging.anuncio_pendente ap
left join mart.dim_bairro db on db.bairro_id = ap.bairro_id;

grant select on public.pub_anuncio_coleta to authenticated;

drop view if exists public.pub_coleta_kpis;

create view public.pub_coleta_kpis as
select
  count(*)                                                          as total,
  count(*) filter (where status = 'pendente_curadoria'::staging.curadoria_status)   as pendentes,
  count(*) filter (where status = 'aprovado'::staging.curadoria_status)             as aprovados,
  count(*) filter (where status = 'recusado'::staging.curadoria_status)             as recusados,
  count(*) filter (where status_validacao = 'completo'::staging.status_validacao)   as validos,
  count(*) filter (where status_validacao = 'pendente'::staging.status_validacao)   as validacao_pendente,
  count(*) filter (where status_validacao = 'invalido'::staging.status_validacao)   as invalidos,
  count(*) filter (where confianca_geocoding >= 0.8)                                as geo_alta,
  count(*) filter (where geom is null)                                              as sem_geo,
  count(distinct fonte)                                                             as fontes_ativas,
  max(coleta_ts)                                                                    as ultima_coleta
from staging.anuncio_pendente;

grant select on public.pub_coleta_kpis to authenticated;

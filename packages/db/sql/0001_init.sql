-- ============================================================
-- OMI-AJU MVP — Migration 0001_init
-- Schema inicial para Supabase (Postgres 15 + PostGIS).
-- SRID 4326 (WGS84) — produção migra para 31984 (SIRGAS 2000 / UTM 24S).
-- ============================================================

create extension if not exists postgis;
create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- Schemas
-- ------------------------------------------------------------
create schema if not exists staging;
create schema if not exists intermediate;
create schema if not exists mart;
create schema if not exists ml;
create schema if not exists audit;

-- ------------------------------------------------------------
-- Enums
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'curadoria_status') then
    create type staging.curadoria_status as enum (
      'pendente_curadoria', 'aprovado', 'recusado', 'em_correcao', 'reprocessar'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'recusa_motivo') then
    create type staging.recusa_motivo as enum (
      'geo_incerto', 'duplicata', 'qualidade_insuficiente',
      'fora_escopo', 'suspeita_fraude', 'pii_residual', 'outro'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'fonte_anuncio') then
    create type staging.fonte_anuncio as enum (
      'OLX', 'ZAP', 'VIVAREAL', 'QUINTOANDAR', 'IMOVELWEB', 'CHAVESNAMAO'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'tipo_negocio') then
    create type staging.tipo_negocio as enum ('venda', 'aluguel');
  end if;
end $$;

-- ------------------------------------------------------------
-- mart.dim_bairro (1 linha no MVP: Atalaia)
-- ------------------------------------------------------------
create table if not exists mart.dim_bairro (
  bairro_id          bigserial primary key,
  nome               text not null unique,
  macrozona          text check (macrozona in ('ZAP','ZAB','ZAR','AIE')),
  geom               geometry(MultiPolygon, 4326),
  centroide          geometry(Point, 4326),
  populacao_2022     int,
  renda_media_2022   numeric(12,2),
  idh_2010           numeric(4,3),
  created_at         timestamptz not null default now()
);
create index if not exists idx_dim_bairro_geom on mart.dim_bairro using gist (geom);

insert into mart.dim_bairro (nome, macrozona, centroide)
values ('Atalaia', 'ZAP', st_setsrid(st_makepoint(-37.057, -11.024), 4326))
on conflict (nome) do nothing;

-- ------------------------------------------------------------
-- staging.anuncio_pendente — fila de curadoria
-- ------------------------------------------------------------
create table if not exists staging.anuncio_pendente (
  anuncio_id              bigserial primary key,
  fonte                   staging.fonte_anuncio not null,
  fonte_id_externo        text not null,
  url                     text not null,
  fingerprint             char(16) not null,
  cluster_id              bigint,
  raw_payload             jsonb not null,
  descricao_texto         text,
  fotos_urls              text[],
  qtd_fotos               smallint,
  tipo_negocio            staging.tipo_negocio not null,
  tipo_imovel             text not null,
  bairro_id               bigint references mart.dim_bairro(bairro_id),
  endereco_bruto          text,
  cep                     text,
  geom                    geometry(Point, 4326),
  confianca_geocoding     numeric(3,2),
  valor                   numeric(14,2) not null check (valor > 0),
  valor_condominio        numeric(12,2),
  iptu_anual              numeric(12,2),
  area_construida_m2      numeric(12,2),
  area_terreno_m2         numeric(12,2),
  valor_m2                numeric(12,2) generated always as
    (valor / nullif(area_construida_m2, 0)) stored,
  qtd_dormitorios         smallint,
  qtd_suites              smallint,
  qtd_banheiros           smallint,
  qtd_vagas               smallint,
  andar                   smallint,
  tipo_anunciante         text,
  data_publicacao         date,
  data_atualizacao        date,
  status                  staging.curadoria_status not null default 'pendente_curadoria',
  recusa_motivo           staging.recusa_motivo,
  curador_email           text,
  curado_em               timestamptz,
  coleta_ts               timestamptz not null default now(),
  unique (fonte, fonte_id_externo)
);

create index if not exists idx_pendente_status on staging.anuncio_pendente (status);
create index if not exists idx_pendente_geom on staging.anuncio_pendente using gist (geom);
create index if not exists idx_pendente_fingerprint on staging.anuncio_pendente (fingerprint);
create index if not exists idx_pendente_score on staging.anuncio_pendente
  (status, valor desc, confianca_geocoding asc);

-- ------------------------------------------------------------
-- intermediate.anuncio_atributos_extraidos (output do LLM)
-- ------------------------------------------------------------
create table if not exists intermediate.anuncio_atributos_extraidos (
  extracao_id                    bigserial primary key,
  anuncio_id                     bigint not null
    references staging.anuncio_pendente(anuncio_id) on delete cascade,
  llm_modelo                     text not null,
  llm_versao                     text not null,
  prompt_hash                    char(64) not null,
  vista                          text,
  andar                          smallint,
  posicao_andar                  text,
  sol                            text,
  reformado                      boolean,
  reforma_ano                    smallint,
  mobiliado                      boolean,
  tem_piscina_unidade            boolean,
  tem_churrasqueira              boolean,
  tem_varanda_gourmet            boolean,
  tem_armarios_planejados        boolean,
  tem_ar_condicionado_split      boolean,
  tem_geracao_solar              boolean,
  piso_tipo                      text,
  atributos_premium_extras       text[],
  infraestrutura_mencionada      text[],
  lazer_condominio_mencionado    text[],
  confianca                      numeric(3,2),
  raw_json                       jsonb not null,
  extraido_em                    timestamptz not null default now()
);

create index if not exists idx_extracao_anuncio
  on intermediate.anuncio_atributos_extraidos (anuncio_id);

-- ------------------------------------------------------------
-- mart.fct_anuncio (anúncios curados — fonte do AVM)
-- ------------------------------------------------------------
create table if not exists mart.fct_anuncio (
  anuncio_id              bigint primary key
    references staging.anuncio_pendente(anuncio_id),
  bairro_id               bigint not null references mart.dim_bairro(bairro_id),
  geom                    geometry(Point, 4326) not null,
  tipo_negocio            staging.tipo_negocio not null,
  tipo_imovel             text not null,
  valor                   numeric(14,2) not null,
  valor_m2                numeric(12,2),
  area_construida_m2      numeric(12,2),
  qtd_dormitorios         smallint,
  qtd_suites              smallint,
  qtd_banheiros           smallint,
  qtd_vagas               smallint,
  andar                   smallint,
  -- atributos extraídos do LLM e validados na curadoria
  vista                   text,
  posicao_andar           text,
  reformado               boolean,
  mobiliado               boolean,
  tem_piscina_unidade     boolean,
  tem_varanda_gourmet     boolean,
  tem_armarios_planejados boolean,
  -- meta
  curador_email           text not null,
  promovido_em            timestamptz not null default now()
);

create index if not exists idx_fct_anuncio_geom on mart.fct_anuncio using gist (geom);
create index if not exists idx_fct_anuncio_bairro on mart.fct_anuncio (bairro_id);
create index if not exists idx_fct_anuncio_tipo on mart.fct_anuncio (tipo_imovel, tipo_negocio);

-- ------------------------------------------------------------
-- ml.modelo_versao
-- ------------------------------------------------------------
create table if not exists ml.modelo_versao (
  modelo_id        bigserial primary key,
  nome             text not null,
  versao           text not null,
  git_sha          char(40),
  metrica_cod      numeric(5,4),
  metrica_prd      numeric(5,4),
  metrica_prb      numeric(5,4),
  metrica_mape     numeric(5,4),
  metrica_r2       numeric(5,4),
  n_treino         int,
  n_holdout        int,
  artefato_path    text,
  treinado_em      timestamptz not null default now(),
  is_current       boolean default false,
  unique (nome, versao)
);

-- ------------------------------------------------------------
-- ml.predicao
-- ------------------------------------------------------------
create table if not exists ml.predicao (
  predicao_id      bigserial primary key,
  modelo_id        bigint not null references ml.modelo_versao(modelo_id),
  input_hash       char(64) not null,
  input_json       jsonb not null,
  valor_central    numeric(14,2) not null,
  valor_p10        numeric(14,2),
  valor_p90        numeric(14,2),
  valor_m2_central numeric(12,2),
  shap_top5        jsonb,
  geom             geometry(Point, 4326),
  predicted_at     timestamptz not null default now()
);

create index if not exists idx_predicao_geom on ml.predicao using gist (geom);
create index if not exists idx_predicao_input on ml.predicao (input_hash);

-- ------------------------------------------------------------
-- audit.curadoria_log (WORM)
-- ------------------------------------------------------------
create table if not exists audit.curadoria_log (
  log_id              bigserial primary key,
  anuncio_id          bigint not null,
  acao                text not null check (acao in ('aprovado','recusado','corrigido','reaberto')),
  recusa_motivo       staging.recusa_motivo,
  diff_antes          jsonb,
  diff_depois         jsonb,
  curador_email       text not null,
  duracao_ms          int,
  user_agent          text,
  decidido_em         timestamptz not null default now()
);

create index if not exists idx_curadoria_anuncio on audit.curadoria_log (anuncio_id);
create index if not exists idx_curadoria_curador
  on audit.curadoria_log (curador_email, decidido_em desc);

-- WORM: bloquear UPDATE/DELETE
do $$
begin
  if not exists (
    select 1 from pg_rules where schemaname='audit'
      and tablename='curadoria_log' and rulename='no_update_curadoria'
  ) then
    execute 'create rule no_update_curadoria as on update to audit.curadoria_log do instead nothing';
  end if;
  if not exists (
    select 1 from pg_rules where schemaname='audit'
      and tablename='curadoria_log' and rulename='no_delete_curadoria'
  ) then
    execute 'create rule no_delete_curadoria as on delete to audit.curadoria_log do instead nothing';
  end if;
end $$;

-- ------------------------------------------------------------
-- View pública para a demo (sem auth, sem PII)
-- ------------------------------------------------------------
create or replace view public.pub_imovel_atalaia as
select
  fa.anuncio_id,
  fa.tipo_negocio,
  fa.tipo_imovel,
  fa.valor,
  fa.valor_m2,
  fa.area_construida_m2,
  fa.qtd_dormitorios,
  fa.qtd_suites,
  fa.qtd_banheiros,
  fa.qtd_vagas,
  fa.andar,
  fa.vista,
  fa.reformado,
  fa.mobiliado,
  fa.tem_piscina_unidade,
  fa.tem_varanda_gourmet,
  st_y(fa.geom) as latitude,
  st_x(fa.geom) as longitude,
  fa.promovido_em,
  db.nome as bairro,
  db.macrozona
from mart.fct_anuncio fa
join mart.dim_bairro db on db.bairro_id = fa.bairro_id;

-- ------------------------------------------------------------
-- View materializada da fila de curadoria (priorizada)
-- ------------------------------------------------------------
create materialized view if not exists staging.fila_curadoria as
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
  -- score: alto valor + baixa confiança geo = topo
  (coalesce(ap.valor, 0) / 1e6) *
    (1 - 0.5 * coalesce(ap.confianca_geocoding, 0)) as score_prioridade,
  ap.geom
from staging.anuncio_pendente ap
where ap.status = 'pendente_curadoria';

create index if not exists idx_fila_score on staging.fila_curadoria (score_prioridade desc);

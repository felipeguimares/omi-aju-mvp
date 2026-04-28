-- ============================================================
-- Migration 0003 — tipologias canônicas + variáveis pedidas pelo
-- operador SEMFAZ (áudios 27/abr/2026):
--   * tipologia canônica (enum fechado + 'outros')
--   * frente_imovel_m
--   * tem_elevador (obrigatório quando tipologia='apartamento')
--   * em_condominio (dicotômica, obrigatório p/ casa e terreno)
--   * screenshot_path (evidência forense)
--   * inscricao_imobiliaria (slot p/ cruzamento cadastral futuro)
--   * status_validacao (completo|pendente|invalido)
-- ============================================================

-- ------------------------------------------------------------
-- 1) Enums canônicos (idempotentes via DO block)
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'tipologia_canonica' and n.nspname = 'staging'
  ) then
    create type staging.tipologia_canonica as enum (
      'terreno', 'casa', 'apartamento', 'loja', 'sala', 'galpao', 'outros'
    );
  end if;

  if not exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where t.typname = 'status_validacao' and n.nspname = 'staging'
  ) then
    create type staging.status_validacao as enum (
      'completo', 'pendente', 'invalido'
    );
  end if;
end $$;

-- ------------------------------------------------------------
-- 2) staging.anuncio_pendente — novas colunas
-- ------------------------------------------------------------
alter table staging.anuncio_pendente
  add column if not exists tipologia            staging.tipologia_canonica,
  add column if not exists tipo_imovel_raw      text,
  add column if not exists frente_imovel_m      numeric(8,2),
  add column if not exists tem_elevador         boolean,
  add column if not exists em_condominio        smallint,
  add column if not exists inscricao_imobiliaria text,
  add column if not exists screenshot_path      text,
  add column if not exists status_validacao     staging.status_validacao
    not null default 'pendente',
  add column if not exists motivos_validacao    text[];

-- Constraint dicotômica em_condominio (idempotente)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_pendente_em_condominio'
  ) then
    alter table staging.anuncio_pendente
      add constraint chk_pendente_em_condominio
      check (em_condominio is null or em_condominio in (0, 1));
  end if;
end $$;

-- Constraint condicional: apartamento exige tem_elevador
-- (regra de negócio SEMFAZ: tipologia=apartamento => tem_elevador not null)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_pendente_apto_elevador'
  ) then
    alter table staging.anuncio_pendente
      add constraint chk_pendente_apto_elevador
      check (
        tipologia <> 'apartamento'
        or tem_elevador is not null
        or status_validacao = 'pendente'
      );
  end if;
end $$;

-- Constraint condicional: casa/terreno exige em_condominio
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_pendente_casa_terreno_condominio'
  ) then
    alter table staging.anuncio_pendente
      add constraint chk_pendente_casa_terreno_condominio
      check (
        tipologia not in ('casa', 'terreno')
        or em_condominio is not null
        or status_validacao = 'pendente'
      );
  end if;
end $$;

-- Índices de apoio
create index if not exists idx_pendente_tipologia
  on staging.anuncio_pendente (tipologia);

create index if not exists idx_pendente_validacao
  on staging.anuncio_pendente (status_validacao, status);

create index if not exists idx_pendente_inscricao
  on staging.anuncio_pendente (inscricao_imobiliaria)
  where inscricao_imobiliaria is not null;

-- ------------------------------------------------------------
-- 3) mart.fct_anuncio — novas colunas
-- ------------------------------------------------------------
alter table mart.fct_anuncio
  add column if not exists tipologia            staging.tipologia_canonica,
  add column if not exists frente_imovel_m      numeric(8,2),
  add column if not exists tem_elevador         boolean,
  add column if not exists em_condominio        smallint,
  add column if not exists inscricao_imobiliaria text,
  add column if not exists screenshot_path      text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_fct_em_condominio'
  ) then
    alter table mart.fct_anuncio
      add constraint chk_fct_em_condominio
      check (em_condominio is null or em_condominio in (0, 1));
  end if;
end $$;

create index if not exists idx_fct_tipologia
  on mart.fct_anuncio (tipologia);

create index if not exists idx_fct_inscricao
  on mart.fct_anuncio (inscricao_imobiliaria)
  where inscricao_imobiliaria is not null;

-- ------------------------------------------------------------
-- 4) Drop + recreate de views
--    Motivo: CREATE OR REPLACE VIEW não permite reordenar/renomear
--    colunas. Para mudanças de schema, é necessário drop + create.
--    Ordem de drop respeita dependências (cascade não usado para
--    manter controle explícito).
-- ------------------------------------------------------------

-- 4.1) View pública principal (já existia na 0002)
drop view if exists public.pub_imovel_atalaia;

create view public.pub_imovel_atalaia as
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
  fa.inscricao_imobiliaria,
  st_y(fa.geom) as latitude,
  st_x(fa.geom) as longitude,
  fa.promovido_em,
  db.nome as bairro,
  db.macrozona
from mart.fct_anuncio fa
join mart.dim_bairro db on db.bairro_id = fa.bairro_id;

grant select on public.pub_imovel_atalaia to anon, authenticated;

-- 4.2) View staging — pendentes de cruzamento cadastral
drop view if exists staging.v_pendente_cadastro;

create view staging.v_pendente_cadastro as
select
  ap.anuncio_id,
  ap.fonte,
  ap.tipologia,
  ap.valor,
  ap.area_construida_m2,
  ap.area_terreno_m2,
  ap.geom,
  ap.confianca_geocoding,
  ap.coleta_ts,
  ap.status,
  ap.status_validacao
from staging.anuncio_pendente ap
where ap.inscricao_imobiliaria is null
  and ap.status in ('pendente_curadoria', 'aprovado');

-- 4.3) View pública — dashboard de qualidade de coleta
drop view if exists public.pub_qualidade_coleta;

create view public.pub_qualidade_coleta as
select
  ap.fonte,
  ap.tipologia,
  count(*) as total,
  count(*) filter (where ap.status_validacao = 'completo') as completos,
  count(*) filter (where ap.status_validacao = 'pendente') as pendentes,
  count(*) filter (where ap.tipologia = 'outros') as classificados_outros,
  count(*) filter (where ap.confianca_geocoding >= 0.8) as geo_alta_confianca,
  count(*) filter (where ap.screenshot_path is not null) as com_screenshot,
  count(*) filter (where ap.inscricao_imobiliaria is not null) as com_inscricao,
  avg(ap.confianca_geocoding) as confianca_geo_media
from staging.anuncio_pendente ap
group by ap.fonte, ap.tipologia;

grant select on public.pub_qualidade_coleta to anon, authenticated;

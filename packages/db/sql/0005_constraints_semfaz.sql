-- ============================================================
-- Migration 0005 — Constraints de regra de negócio SEMFAZ
--
-- Aplicada após auditoria do banco em 2026-04-28: a versão antiga
-- da 0003 (já aplicada manualmente) tinha apenas o CHECK inline
-- `em_condominio in (0,1)` sem constraint nomeada e sem as regras
-- condicionais por tipologia.
--
-- Esta migration adiciona, idempotentemente:
--   * chk_pendente_em_condominio              — dicotomia (0|1|null)
--   * chk_pendente_apto_elevador              — apto => tem_elevador
--   * chk_pendente_casa_terreno_condominio    — casa/terreno => em_condominio
--   * chk_fct_em_condominio                   — dicotomia no fato
--
-- IMPORTANTE: A 0003 atualizada já contém estas constraints. Esta
-- migration existe para sincronizar bancos onde a 0003 antiga foi
-- aplicada antes da reescrita.
-- ============================================================

-- staging.anuncio_pendente — em_condominio dicotômico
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

-- staging.anuncio_pendente — apartamento exige tem_elevador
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

-- staging.anuncio_pendente — casa/terreno exige em_condominio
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

-- mart.fct_anuncio — em_condominio dicotômico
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

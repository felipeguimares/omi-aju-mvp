-- ============================================================
-- Migration 0002_rls — Row-Level Security
-- ============================================================
-- MVP: Felipe é o único curador. RLS server-side simples:
-- - View pública (`pub_imovel_atalaia`) é livre (anônimo).
-- - Tabelas de curadoria: somente `service_role` (server-side) escreve;
--   `authenticated` (Felipe logado) lê e atualiza.
-- - Audit log: somente INSERT, nunca UPDATE/DELETE (já garantido por RULES).
-- ============================================================

-- Habilitar RLS
alter table staging.anuncio_pendente enable row level security;
alter table intermediate.anuncio_atributos_extraidos enable row level security;
alter table mart.fct_anuncio enable row level security;
alter table audit.curadoria_log enable row level security;

-- Service role tem bypass automático — não precisa de policy.

-- Authenticated user (Felipe) pode tudo nas tabelas de curadoria.
create policy "authenticated_full_pendente" on staging.anuncio_pendente
  for all to authenticated using (true) with check (true);

create policy "authenticated_select_extracao" on intermediate.anuncio_atributos_extraidos
  for select to authenticated using (true);

create policy "authenticated_full_fct" on mart.fct_anuncio
  for all to authenticated using (true) with check (true);

-- Audit log: authenticated só INSERT (UPDATE/DELETE bloqueado por RULES).
create policy "authenticated_insert_audit" on audit.curadoria_log
  for insert to authenticated with check (true);

create policy "authenticated_select_audit" on audit.curadoria_log
  for select to authenticated using (true);

-- View pública: liberar acesso anônimo.
grant select on public.pub_imovel_atalaia to anon;
grant select on public.pub_imovel_atalaia to authenticated;

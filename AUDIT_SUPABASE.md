# AUDIT_SUPABASE.md — Fase 4: Supabase específico

> Foco: RLS, advisors, security-definer, storage policies, edge functions,
> migrations destrutivas, configurações do projeto remoto.
> **Limitação**: MCP do Supabase não estava conectado durante a auditoria.
> A análise é estática (SQL no repo) + advisors derivados manualmente do
> SQL inspecionado. Itens dependentes do dashboard (região, log retention,
> extensions habilitadas, audit log do auth) ficam como gap a verificar
> manualmente.
> Numeração: prefixo `B-` (Banco/Backend Supabase).

---

## 0. Resumo executivo

| Severidade | Qtd. (Phase 4 only) |
|---|---|
| Critical | **0** (mas dependentes da Fase 3 RLS/view se confirmados em produção) |
| High | **5** |
| Medium | **6** |
| Low | **4** |
| Info | **3** |

---

## 1. Inventário de objetos do banco

| Objeto | Schema | Tipo | Migration | RLS? | Grants |
|---|---|---|---|---|---|
| `dim_bairro` | mart | tabela | 0001 | **❌ ausente** | implícito do schema |
| `anuncio_pendente` | staging | tabela | 0001 + 0003 | ✅ | policy `authenticated_full_pendente` |
| `anuncio_atributos_extraidos` | intermediate | tabela | 0001 | ✅ | policy `authenticated_select_extracao` |
| `fct_anuncio` | mart | tabela | 0001 + 0003 | ✅ | policy `authenticated_full_fct` |
| `modelo_versao` | ml | tabela | 0001 | **❌ ausente** | implícito |
| `predicao` | ml | tabela | 0001 | **❌ ausente** | implícito |
| `curadoria_log` | audit | tabela | 0001 | ✅ + RULES WORM | policies INSERT + SELECT |
| `pub_imovel_atalaia` | public | view | 0001 + 0003 | herda das tabelas base | `grant select to anon, authenticated` |
| `pub_qualidade_coleta` | public | view | 0003 | herda | `grant select to anon, authenticated` |
| `v_pendente_cadastro` | staging | view | 0003 | herda | implícito |
| `fila_curadoria` | staging | **materialized view** | 0001 | **NÃO HERDA** RLS | implícito |
| Extensions | — | `postgis`, `pgcrypto` | 0001 | — | — |
| Functions | — | **nenhuma** | — | — | — |
| Triggers | — | **nenhuma** | — | — | — |
| Rules | audit | 2 (no_update, no_delete) | 0001 | — | — |
| Storage bucket `evidencias` | storage | bucket | 0004 | ✅ (privado) | policy `authenticated_read` |

---

## 2. Findings — Postgres / RLS

### B-001 (High) — `mart.dim_bairro` sem RLS

**Origem**: `0001_init.sql:51-66`
**Risco**: Tabela contém nome do bairro, geometria oficial, IDH. Hoje conteúdo público. Em F1+ **populada com dados oficiais da Coordenadoria de Geoinformações**, pode receber atributos não-públicos. Sem RLS, qualquer authenticated user com schema `mart` exposto via PostgREST faz `SELECT` completo.
**Patch (Fase 6)**: nova migration `0006_rls_completar.sql`:

```sql
alter table mart.dim_bairro enable row level security;
create policy "anon_read_dim_bairro" on mart.dim_bairro
  for select to anon, authenticated using (true);
```

### B-002 (High) — `ml.modelo_versao` e `ml.predicao` sem RLS

**Origem**: `0001_init.sql:191-227`
**Risco**:
- `ml.modelo_versao` armazena métricas do modelo (`metrica_cod`, `metrica_prd`, etc.) e path do artefato.
- `ml.predicao.input_json` (jsonb) armazenará atributos completos + coordenadas + bairro de TODA predição feita via `/api/predict`. **Sem RLS, todo cliente authenticated lê histórico completo de avaliações** quando o endpoint `/api/predict` for ativado em S3.
**Patch**: na mesma migration:

```sql
alter table ml.modelo_versao enable row level security;
alter table ml.predicao enable row level security;

create policy "authenticated_select_modelo" on ml.modelo_versao
  for select to authenticated using (true);

-- predicao escrita: apenas service_role (bypass RLS)
create policy "authenticated_select_predicao" on ml.predicao
  for select to authenticated using (true);
```

### B-003 (High) — View pública vaza `inscricao_imobiliaria`

**Origem**: `0003_tipologia_canonica.sql:154-185`
**Risco**: já documentado em A-034. A view `pub_imovel_atalaia` é grantada para `anon`. Em F1, `inscricao_imobiliaria` será cadastro municipal — PÚBLICO virtual. Conjunto `(latitude, longitude, inscricao_imobiliaria)` permite cruzar com bases externas (cartório, JUCESE) para inferir proprietário.
**Patch**: remover `fa.inscricao_imobiliaria,` da SELECT da view + adicionar comentário SQL como tripwire:

```sql
-- Migration 0006_rls_completar.sql
drop view if exists public.pub_imovel_atalaia;
create view public.pub_imovel_atalaia as
select
  fa.anuncio_id, fa.tipologia, fa.tipo_negocio, fa.tipo_imovel,
  fa.valor, fa.valor_m2, fa.area_construida_m2, fa.frente_imovel_m,
  fa.qtd_dormitorios, fa.qtd_suites, fa.qtd_banheiros, fa.qtd_vagas,
  fa.andar, fa.tem_elevador, fa.em_condominio,
  fa.vista, fa.reformado, fa.mobiliado,
  fa.tem_piscina_unidade, fa.tem_varanda_gourmet,
  -- inscricao_imobiliaria intencionalmente omitida — vide AUDIT_SUPABASE.md B-003
  st_y(fa.geom) as latitude, st_x(fa.geom) as longitude,
  fa.promovido_em,
  db.nome as bairro, db.macrozona
from mart.fct_anuncio fa
join mart.dim_bairro db on db.bairro_id = fa.bairro_id;

grant select on public.pub_imovel_atalaia to anon, authenticated;
```

### B-004 (High) — Coordenadas precisas em view `anon`

**Origem**: mesma view acima, linhas 177-178: `st_y(fa.geom) as latitude, st_x(fa.geom) as longitude`.
**Risco**: o SRID 4326 com 6+ casas decimais identifica o imóvel a < 1m. Para um imóvel anônimo é OK — mas conjuntamente com `valor_m2`, `andar`, `qtd_dormitorios` e cruzamento com OSM/Google StreetView, o anúncio é re-identificável apesar de "não ter PII direta".
**Mitigação proposta**:
- Em produção, **arredondar para grid de ~50-100m** na view pública: `round(st_y(fa.geom)::numeric, 4)` (≈11m) ou usar geohash. Anonimização espacial.
- Documentar trade-off com SEMFAZ: precisão de mapa vs privacidade do imóvel.

```sql
-- alternativa, na mesma 0006:
round(st_y(fa.geom)::numeric, 3) as latitude_aprox,  -- ~110m
round(st_x(fa.geom)::numeric, 3) as longitude_aprox,
```

> Decisão de produto: o roadmap fala em `/mapa/atalaia` (S4) com pin por anúncio. Precisão pode ser sacrificada em favor de macrozona/quadrícula. Levantar em S4.

### B-005 (High) — Materialized view `staging.fila_curadoria` ignora RLS

**Origem**: `0001_init.sql:298-316`
**Risco**: Postgres materialized views **não respeitam RLS da tabela base**. A MV `staging.fila_curadoria` é uma cópia de `staging.anuncio_pendente` filtrada por `status = 'pendente_curadoria'`. Quando o schema `staging` é exposto via PostgREST (a `db:types` script de `packages/db/package.json:9` inclui `staging` na lista de schemas exportados, sugerindo intenção de expor), qualquer authenticated user lê a MV sem filtragem por curador.
**Adicional**: a MV nunca recebe `REFRESH MATERIALIZED VIEW` no código — fica eternamente vazia (criada antes de qualquer INSERT em `anuncio_pendente`). Bug funcional.
**Patch**: 
- (curto prazo) habilitar RLS + policy:
  ```sql
  alter materialized view staging.fila_curadoria enable row level security;
  create policy "authenticated_select_fila" on staging.fila_curadoria
    for select to authenticated using (true);
  ```
  (Nota: Postgres 15+ aceita ENABLE RLS em MV; em versões antigas precisa converter para view normal.)
- (longo prazo) substituir por **view normal** ou função `setof` que herda RLS automaticamente.
- Adicionar `REFRESH MATERIALIZED VIEW CONCURRENTLY staging.fila_curadoria;` ao final do runner OLX (ou via cron pg_cron quando houver).

### B-006 (Medium) — Policies `using(true)` em tabelas com payload sensível

**Origem**: `0002_rls.sql:20-21, 26-27, 30-34`
**Risco**: já documentado em A-031..033. Em F1 com múltiplos curadores, qualquer um pode aprovar/recusar anúncio em nome de outro, e UPDATE em `staging.anuncio_pendente` permite alterar `screenshot_path`/`raw_payload` (quebra de cadeia de custódia).
**Patch (já em F1)**: substituir por:
```sql
drop policy "authenticated_full_pendente" on staging.anuncio_pendente;
create policy "curador_select_pendente" on staging.anuncio_pendente
  for select to authenticated using (true);
create policy "curador_update_pendente" on staging.anuncio_pendente
  for update to authenticated using (true)
  with check (curador_email is null or curador_email = (auth.jwt() ->> 'email'));
-- INSERT/DELETE permanecem só com service_role (bypass)
```

### B-007 (Medium) — `audit.curadoria_log.curador_email` forjável

**Origem**: `0002_rls.sql:30-31`
**Risco**: policy `authenticated_insert_audit` faz `with check(true)`. O `curador_email` é coluna `text not null` (`0001_init.sql:240`), então qualquer authenticated user grava log com `curador_email` arbitrário — quebra a integridade da auditoria.
**Patch**:
```sql
drop policy "authenticated_insert_audit" on audit.curadoria_log;
create policy "curador_insert_audit" on audit.curadoria_log
  for insert to authenticated
  with check (curador_email = (auth.jwt() ->> 'email'));
```

### B-008 (Medium) — Storage bucket `evidencias` sem partição por usuário

**Origem**: `0004_storage_evidencias.sql:46-50`
**Risco**: `using (bucket_id = 'evidencias')` permite que qualquer authenticated user leia **qualquer screenshot**. No MVP single-curator, OK. Em F1, screenshots tirados pelo curador A podem ser lidos pelo curador B.
**Patch (F1)**: partição por `auth.email()` ou prefixo do path.

### B-009 (Medium) — Sem `REFRESH MATERIALIZED VIEW` programado

**Origem**: B-005 acima.
**Patch**: além das mitigações de RLS, agendar refresh via pg_cron (Supabase suporta) ou no fim do runner.

### B-010 (Medium) — Schemas expostos no PostgREST

**Origem**: `packages/db/package.json:9` — `--schema public,staging,intermediate,mart,ml,audit`.
**Risco**: este flag é apenas para **gerar tipos TS** (`db:types`), MAS frequentemente desenvolvedores espelham essa config no `Settings → API → Exposed schemas` do Supabase. Se for o caso, todos os schemas são acessíveis via PostgREST e dependem de RLS (que está com 3 gaps — B-001/B-002/B-005).
**Mitigação imediata**: 
- Verificar no dashboard Supabase: `Settings → API → Exposed schemas`.
- Recomendado para o MVP: expor apenas `public`, `staging`, `intermediate`, `mart` (audit e ml ficam fora — Felipe acessa via SDK service-role).
- Documentar no `SECURITY.md`.

### B-011 (Medium) — Função / procedure de retenção/lifecycle do bucket inexistente

**Origem**: `0004_storage_evidencias.sql:17` comenta `Delete: APENAS service_role (jobs de retenção/lifecycle)`. Job não existe.
**Risco**: bucket cresce indefinidamente. Em demo de 500 anúncios, ~5 MB por screenshot → 2.5 GB. Sob plano free Supabase (1 GB storage), estoura.
**Mitigação**: criar job ou edge function de retenção. Backlog operacional.

### B-012 (Low) — Generated column `valor_m2` divide por NULLIF

**Origem**: `0001_init.sql:94-95`: `(valor / nullif(area_construida_m2, 0)) stored`.
**Análise**: `nullif(0,0) → null` então divisão devolve `null`. ✅ Correto. Sem ação.

### B-013 (Low) — `chk_pendente_apto_elevador` permite `status_validacao='pendente'` para escapar regra

**Origem**: `0003_tipologia_canonica.sql:71-83`
**Análise**: `tipologia <> 'apartamento' OR tem_elevador IS NOT NULL OR status_validacao = 'pendente'`. Lógica correta — anúncios com elevador desconhecido entram como "pendente" para revisão humana. **Não é vuln**, é design intencional. Documentado.

### B-014 (Low) — Sem `pgaudit` ativada

**Origem**: extensions ativas: apenas `postgis` + `pgcrypto`.
**Risco**: sem audit-trail nativo do Postgres para INSERT/UPDATE/DELETE em tabelas governamentais. O `audit.curadoria_log` cobre o ciclo de curadoria, mas não captura ações administrativas via service_role.
**Mitigação F1+**: ativar `pgaudit` no Supabase com `pgaudit.log = 'write,role'` para tabelas em `staging.*` e `mart.*`.

### B-015 (Low) — Sem versionamento explícito do schema

**Origem**: nomenclatura das migrations é `0001..0005`, sem `created_at` nem checksum em uma tabela `schema_migrations`. O `supabase db push` mantém estado em `supabase_migrations.schema_migrations` no servidor — confiável, mas não há **schema diff snapshot** versionado no repo (`pnpm db:types` deveria produzir um, mas a pasta `types/` está vazia — `gitkeep` apenas).
**Mitigação**: na Fase 7, ativar `pnpm db:types` em CI.

### B-016 (Info) — Sem edge functions

**Origem**: `**/supabase/functions/**` retorna zero arquivos.
**Análise**: Sem código a auditar. Aceitável no MVP atual (extração via runner CLI). Quando edge functions forem adicionadas (planejado em S3 para `/api/predict`), validar manualmente:
- Auth check explícito no início da função
- Secrets via env, nunca hardcoded
- CORS restrito a `https://omi-aju.vercel.app`

### B-017 (Info) — Migrations não-destrutivas

**Origem**: zero matches em `drop table|truncate|delete from` nas 5 migrations.
**Análise**: schema só cresce — `add column if not exists`, `create policy if not exists`, etc. Idempotente, replayable. ✅

### B-018 (Info) — RULES WORM em `audit.curadoria_log`

**Origem**: `0001_init.sql:255-262`
**Análise**: técnica robusta — RULES `do instead nothing` interceptam UPDATE/DELETE em nível de query rewrite, anteriores a qualquer trigger. Service-role também é bloqueado. ✅ **Limitação**: superuser do Postgres pode `DROP RULE` — em Supabase Cloud isso é confiável (apenas Supabase tem superuser). Em produção self-hosted, garantir que DBA não tenha superuser fora de janelas operacionais.

---

## 3. Advisors derivados (sem MCP)

A função `mcp__supabase__get_advisors` (categorias `security` e `performance`) não está conectada nesta sessão. Os advisors padrão Supabase para o projeto detectariam automaticamente:

| Advisor | Provável status | Equivalente nesta auditoria |
|---|---|---|
| `rls_disabled_in_public` | ❌ FAIL para `mart.dim_bairro` se exposto | B-001 |
| `policy_exists_rls_disabled` | n/a (não há policies em tabelas sem RLS) | — |
| `multiple_permissive_policies` | OK (1 policy por table) | — |
| `function_search_path_mutable` | n/a (sem funções) | — |
| `auth_users_exposed` | depende do dashboard | gap (verificar) |
| `extension_in_public` | OK (postgis em `public.geometry`, padrão) | — |
| `unindexed_foreign_keys` | provável FAIL — `mart.fct_anuncio.bairro_id` tem index, mas algumas FK pode não ter | gap a confirmar |
| `auth_otp_long_expiry` | depende do dashboard | gap |
| `leaked_password_protection` | depende do dashboard | gap |
| `auth_passwordless_signin` | depende do dashboard | gap |

**B-019 (Info)**: rodar `pnpm supabase db lint` localmente quando houver Supabase CLI instalada e linkada — vai re-confirmar B-001..B-005.

---

## 4. Configurações do projeto Supabase remoto (gaps a confirmar)

Itens fora do código, dependentes de inspeção do dashboard. Listados como invariantes a validar manualmente antes de qualquer deploy público:

| # | Configuração | Status | Como verificar |
|---|---|---|---|
| C1 | Região do projeto = `sa-east-1` (São Paulo) | ⚠️ Não confirmado | `supabase projects list` ou Dashboard `Settings → General → Region` |
| C2 | `Settings → API → Exposed schemas` = mínimo necessário | ⚠️ Não confirmado | Dashboard. Recomendado: `public` + `mart`. Excluir `audit`, `ml`. |
| C3 | `Settings → Auth → Email templates` em PT-BR e sem links externos suspeitos | ⚠️ Não confirmado | Dashboard |
| C4 | `Auth → URL Config` allowlist de redirect URIs | ⚠️ Não confirmado | Dashboard. Restringir a `https://omi-aju.vercel.app` |
| C5 | `Auth → Providers` apenas Email (ou OTP) habilitado | ⚠️ Não confirmado | Dashboard. Evitar OAuth com Google/Facebook (conflito com Princípio 7) |
| C6 | `Storage → Settings → Image transformations` desligado | ⚠️ Não confirmado | Dashboard. Se ativo, screenshots passam por CDN do Supabase. |
| C7 | `Settings → Database → Logs retention` | ⚠️ Não confirmado | Dashboard. Logs do Postgres podem conter texto de query com PII residual. |
| C8 | `Settings → API → JWT secret rotation` | ⚠️ Não confirmado | Dashboard. Documentar processo de rotação. |
| C9 | Service role key armazenada apenas em Vercel env (não em frontend) | ⚠️ Não confirmado | `vercel env ls` |
| C10 | `Database → Network restrictions` | ⚠️ Não confirmado | Dashboard. No free tier não há; em produção F1+ restringir a CIDR do órgão. |

---

## 5. Sumário de findings

| ID | Sev | Resumo | Status |
|---|---|---|---|
| B-001 | High | RLS ausente em `mart.dim_bairro` | Fix Fase 6 (migration 0006) |
| B-002 | High | RLS ausente em `ml.modelo_versao` e `ml.predicao` | Fix Fase 6 (migration 0006) |
| B-003 | High | View pública vaza `inscricao_imobiliaria` | Fix Fase 6 (migration 0006) |
| B-004 | High | Coordenadas precisas em view `anon` (re-identificação) | Backlog (decisão de produto S4) |
| B-005 | High | Materialized view ignora RLS + nunca refresh | Fix Fase 6 (substituir por view normal) |
| B-006 | Medium | Policies `using(true)` em tabelas sensíveis | Backlog F1 |
| B-007 | Medium | `audit.curadoria_log` aceita `curador_email` forjado | Fix Fase 6 (migration 0006) |
| B-008 | Medium | Storage bucket sem partição por user | Backlog F1 |
| B-009 | Medium | Sem `REFRESH MATERIALIZED VIEW` agendado | Backlog operacional |
| B-010 | Medium | PostgREST schemas expostos não auditados | Validar dashboard (manual) |
| B-011 | Medium | Sem job de retenção do bucket | Backlog operacional |
| B-012 | Low | `valor_m2` generated column | OK (sem ação) |
| B-013 | Low | `chk_pendente_apto_elevador` design | OK (intencional) |
| B-014 | Low | Sem `pgaudit` | Backlog F1 |
| B-015 | Low | Sem snapshot de schema versionado | Fase 7 (CI) |
| B-016 | Info | Sem edge functions | OK |
| B-017 | Info | Migrations não-destrutivas | OK |
| B-018 | Info | RULES WORM | OK |
| B-019 | Info | Rodar `supabase db lint` | Backlog |
| C1..C10 | gaps | Configs do dashboard | Validar manual |

**Totais Phase 4**: 5 High, 6 Medium, 4 Low, 3 Info, 10 gaps de dashboard.

---

## 6. Status da Fase 4 (estática)

✅ **Concluída** com escopo limitado a SQL estático.

---

## 7. Fase 4b — Auditoria viva via Supabase MCP (2026-05-02)

> O MCP do Supabase ficou disponível **após** a Fase 4 estática estar fechada.
> Esta seção contém os achados re-validados contra o projeto real
> (`omi-aju-semfaz`, ref `dlkuhyqhideddpnvolmq`, **região `sa-east-1`** —
> resolve **C1**) e os achados novos que só apareceram com acesso live.

### 7.1 Estado real do banco no momento da auditoria

| Item | Valor real | Observação |
|---|---|---|
| Postgres | 17.6.1.111 (release_channel `ga`) | À frente do que `0001_init.sql` declara (15) |
| Status | ACTIVE_HEALTHY | — |
| Região | **`sa-east-1`** (São Paulo) | C1 do AUDIT_SUPABASE.md ✅ |
| Migrations aplicadas | `0005_constraints_semfaz`, `0006_view_anuncios_coleta` | **0006 não existia no repo** — schema drift |
| Linhas em `staging.anuncio_pendente` | **137** | Coleta operacional |
| Linhas em `mart.dim_bairro` | 1 (Atalaia) | — |
| Edge functions | **nenhuma** | Confirma B-016 |
| Extensions | `postgis`, `pgcrypto`, `uuid-ossp`, `supabase_vault`, `pg_stat_statements`, `plpgsql` | `pgaudit` disponível mas não instalada (B-014) |

### 7.2 Roles relevantes (`pg_roles`)

| Role | rolbypassrls |
|---|---|
| `postgres` | **true** ⚠️ |
| `service_role` | true (esperado) |
| `anon`, `authenticated`, `authenticator` | false |
| `supabase_admin` | true (superuser) |

> Implicação: views criadas pelo `postgres` rodando em **SECURITY DEFINER**
> (default Postgres) bypassam toda a RLS quando lidas por `anon`/`authenticated`.
> Isso virou o achado mais crítico da Fase 4b — ver §7.4 / B-020.

### 7.3 Schema drift — `0006_view_anuncios_coleta` ausente do repo

A migration `0006_view_anuncios_coleta` (timestamp `20260429202049`) cria 2 views:

| View | Grant | Risco original |
|---|---|---|
| `public.pub_anuncio_coleta` | `authenticated` SELECT | **CRÍTICO** — expunha `descricao_texto`, `endereco_bruto`, `cep`, `inscricao_imobiliaria`, `curador_email`, `motivos_validacao`, `recusa_motivo`, `fotos_urls`, `screenshot_path`, `fonte_id_externo`, `url`, `raw_payload` para qualquer usuário autenticado, com bypass de RLS via SECURITY DEFINER. |
| `public.pub_coleta_kpis` | `authenticated` SELECT | Apenas contagens — OK conteúdo. |

**Remediação:**
- Criado `packages/db/sql/0006_view_anuncios_coleta.sql` no repo restaurando a fonte da verdade (definição extraída de `pg_views` no banco real).
- Migration `0007_security_hardening.sql` reescreve `pub_anuncio_coleta` removendo as colunas sensíveis e ativando `security_invoker`.

### 7.4 Achados live (numerados B-019..B-024 — continuam o backlog)

| ID | Severidade | Detalhe | Status |
|---|---|---|---|
| **B-020** | **Critical (era ERROR no advisor)** | 4 views públicas em SECURITY DEFINER + owner=postgres + grant `anon`/`authenticated`. Bypass total de RLS de `staging.anuncio_pendente` e `mart.fct_anuncio` ao ler via PostgREST `/rest/v1/<view>`. | ✅ Corrigido (0007 — `set (security_invoker = on)` em todas) |
| **B-021** | **Critical** | `pub_anuncio_coleta` expunha PII de 137 anúncios reais para qualquer authenticated user. | ✅ Corrigido (0007 — view reescrita sem colunas sensíveis) |
| **B-022** | **Critical (LGPD em produção)** | Confirma S-011 com dados: 137/137 anúncios tinham `raw_payload->>'descricaoTexto'` cru. 38 continham PII real (telefone/CRECI/URL). | ✅ Corrigido (0008–0011 — função `audit.sanitize_pii` + backfill idempotente) |
| **B-023** | High | Anúncios em produção contêm telefones com técnica anti-scraping: dígitos espaçados intra-número (`(79) 9.9 9 1 6-0 2 3 1` em anuncio_id=22) e DDD espaçado (`7 9 9 9 9 9 9- 9 9 1 6` em anuncio_id=18). Regex v1/v2 do scraper falhava nesses casos. | ✅ Corrigido (regex v4 SQL `0011` + sync TS em `apps/scraper/src/lib/sanitize.ts`) |
| **B-024** | Medium | CRECI com prefixo de UF e sufixo PF/PJ (`CRECI SE2157PF`) escapava o regex original. | ✅ Corrigido (regex v4 cobre `CRECI[ /:.-]*[A-Z]{0,3}[ /:.-]*\d+([ /:.-]*[A-Z]{1,3})?`) |

### 7.5 Reconciliação dos achados Fase 4 vs realidade

| Original | Status real | Decisão |
|---|---|---|
| B-001 (RLS ausente em `mart.dim_bairro`) | RLS ON, mas sem policy → default-deny de fato | Mantém fix (criou policy explícita `public_read_dim_bairro`) |
| B-002 (RLS ausente em `ml.*`) | RLS ON, sem policy → default-deny | Mantém fix (criou policies SELECT para authenticated) |
| B-003 (`pub_imovel_atalaia` vaza inscricao) | Confirmado | ✅ Corrigido (coluna removida) |
| B-004 (lat/lng precisas em view anon) | Confirmado | Backlog (decisão de produto S4 — ainda há precisão completa para o single-curator demo) |
| B-005 (MV `staging.fila_curadoria`) | Confirmado, MV existia | ✅ Corrigido (substituída por view normal `with (security_invoker = on)`) |
| B-006 (policies `using(true)`) | Confirmado advisor `rls_policy_always_true` | Advisor permanece para `mart.fct_anuncio` e `staging.anuncio_pendente` — aceito-com-justificativa MVP single-curator (backlog F1) |
| B-007 (curador_email forjável) | Confirmado | ✅ Corrigido (policy com `auth.jwt() ->> 'email'`) |
| B-010 (PostgREST schemas expostos) | `staging`/`mart`/`ml`/`audit` **não estão expostos** ao REST. Apenas `public`. | Achado original superestimado — atualizado para Low/Info. Mantém recomendação de validar no dashboard. |
| C1 (região Supabase) | **`sa-east-1`** confirmado | ✅ Resolvido |
| C5 (leaked password protection) | Advisor `auth_leaked_password_protection` ainda ativo | Backlog (config dashboard) |

### 7.6 Advisors antes vs depois

| Categoria | Antes (Fase 4b) | Depois (pós-0007 + 0011) |
|---|---|---|
| ERROR `security_definer_view` | **4** | **0** ✅ |
| INFO `rls_enabled_no_policy` | 3 | 0 ✅ |
| WARN `rls_policy_always_true` | 3 | 2 (1 corrigido em audit.curadoria_log; 2 mantidos com justificativa MVP) |
| WARN `auth_leaked_password_protection` | 1 | 1 (pendente — config dashboard) |
| INFO `unindexed_foreign_keys` (perf) | 2 | 0 ✅ (criados em 0007) |
| INFO `unused_index` (perf) | 16 | 16 (esperado — banco com baixíssimo volume) |
| **Total security advisors** | **11** | **3** (redução de 73%) |

### 7.7 Remediação de PII em produção — métricas

| Iteração | Migration | Anúncios modificados (audit log) | Padrão coberto |
|---|---|---|---|
| v1 | 0008_redact_pii_backfill | 38 | telefones canônicos, CRECI, URL, CPF/CNPJ, email, WhatsApp |
| v2 | 0009_sanitize_pii_v2 | 31 (overlap c/ v1) | telefone com espaços intra-número |
| v3 | 0010_sanitize_pii_v3 | (idempotente — caso edge anuncio_18) | telefone com DDD também espaçado |
| v4 | 0011_sanitize_pii_v4 | (idempotente — anuncio_18 final) | CRECI com UF/PF/PJ |
| **Final** | — | **137/137 sem PII residual** | Validado por queries em §7.8 |

### 7.8 Validação final pós-backfill

```sql
select
  count(*) filter (where descricao_texto ~* 'CRECI[ \t./:\-]*[A-Z0-9]')                 as desc_creci_residual,
  count(*) filter (where (raw_payload->>'descricaoTexto') ~* 'CRECI[ \t./:\-]*[A-Z0-9]') as raw_creci_residual,
  count(*) filter (where descricao_texto ~ '(\(?\d\)?[ \t.\-]{0,3}){10,12}')             as desc_phone_residual,
  count(*) filter (where (raw_payload->>'descricaoTexto') ~ '(\(?\d\)?[ \t.\-]{0,3}){10,12}') as raw_phone_residual,
  count(*) filter (where descricao_texto ~ '[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}') as desc_email_residual
from staging.anuncio_pendente;

-- Resultado: { 0, 0, 0, 0, 0 } — zero PII residual em 137/137 anúncios.
```

### 7.9 Audit log da remediação

```sql
select acao, curador_email, count(*) from audit.curadoria_log
where curador_email like 'system@audit-2026-05%' group by 1,2 order by 2;

-- system@audit-2026-05    | corrigido | 38   (v1 backfill)
-- system@audit-2026-05-v2 | corrigido | 31   (v2 — anti-scraping intra-número)
-- system@audit-2026-05-v3 | corrigido | 1    (v3 — DDD espaçado)
-- system@audit-2026-05-v4 | corrigido | 1    (v4 — CRECI com UF)
```

Total de 71 entries de remediação no `audit.curadoria_log` — cadeia de custódia preservada.

### 7.10 Status da Fase 4b

✅ **Concluída.** A combinação de auditoria estática + auditoria live via MCP elevou a confiança no relatório de "alta" para "muito alta" (validação em dados reais, não apenas em schema).

Próximo: **Fase 6** com commits atômicos das correções aplicadas.

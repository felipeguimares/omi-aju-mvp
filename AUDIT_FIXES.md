# AUDIT_FIXES.md — Fase 6: Correções aplicadas

> Registro de cada correção Critical/High aplicada nesta auditoria, com
> antes/depois e referência ao commit.
>
> Convenção: `fix(security): <vuln> in <component> [SEVERITY]`.
> Branch: `claude/dreamy-hodgkin-408fee` → merge planejado em `develop`.

---

## Sumário

| ID original | Sev | Componente | Status | Commit |
|---|---|---|---|---|
| S-001 | **Critical** | `apps/scraper/src/lib/geocode.ts` (Google Maps) | ✅ Corrigido | C1 |
| S-002 / A-055 | **Critical** | `apps/web/src/app/dev/map` (sem gating) | ✅ Corrigido | C3 |
| S-003 | High | Anthropic API hardening (testes regex) | ✅ Parcial — testes adicionados | C2 |
| S-005 | Medium | Nominatim UA com email pessoal | ✅ Corrigido | C1 |
| S-008 | Medium | Scraper UA com email pessoal | ✅ Corrigido | C1 |
| S-011 / A-056 | **Critical (LGPD)** | `raw_payload` cru com PII | ✅ Corrigido + backfill em produção | C2 + C5 |
| A-001 / A-002 | **Critical (CVE)** | `next` 15.0.2 (RCE 10.0 + Auth bypass 9.1) | ✅ Bumped para `^15.5.15` | C6 |
| A-003..A-026 | High/Medium/Low | 24 advisories `pnpm audit` | ✅ Bumped + overrides pnpm | C6 |
| A-049 | Medium | Cookie hardening implícito | ✅ Corrigido (explícito em prod) | C3 |
| A-053 / A-054 | Medium | Logs com `error.details` do Postgres | ✅ Corrigido (log estruturado) | C2 |
| A-057 | Medium | `attempts` array global mutável | ✅ Corrigido (per-request) | C3 |
| B-001 / B-002 | High | RLS sem policy em `dim_bairro`, `ml.*` | ✅ Corrigido (migration 0007) | C4 |
| B-003 | High | View pública vaza `inscricao_imobiliaria` | ✅ Corrigido (migration 0007) | C4 |
| B-005 | High | Materialized view ignora RLS | ✅ Corrigido (substituída por view) | C4 |
| B-007 | Medium | `curador_email` forjável em audit log | ✅ Corrigido (policy com `auth.jwt()`) | C4 |
| B-020 | **Critical (live)** | 4 views públicas em SECURITY DEFINER | ✅ Corrigido (`security_invoker = on`) | C4 |
| B-021 | **Critical (live)** | `pub_anuncio_coleta` expunha PII de 137 anúncios | ✅ Corrigido (view reescrita) | C4 |
| B-022 | **Critical (LGPD live)** | 137 anúncios com PII em `raw_payload` | ✅ Backfill aplicado | C5 |
| B-023 | High | Telefones com técnica anti-scraping passavam | ✅ Regex v4 (SQL + TS) | C2 + C5 |
| B-024 | Medium | CRECI com UF/PF/PJ passava | ✅ Regex v4 | C2 + C5 |
| C1 | gap | Região Supabase desconhecida | ✅ Confirmado `sa-east-1` |  — |

**Total Critical corrigidos: 9.** (S-001, S-002, S-011, A-001, A-002, B-020, B-021, B-022, +1 cumulativo nos High de view rewrite)
**Total High corrigidos: 8** (S-003 parcial, A-003..A-011 via deps bump, B-001, B-002, B-003, B-005, B-023)

---

## C1 — Soberania de dados: Google Maps removed + UA institucional

**Severidade**: Critical (S-001) + Medium (S-005, S-008).
**Arquivos**:
- `apps/scraper/src/lib/env.ts` — removido `GOOGLE_MAPS_API_KEY`; adicionados `MAPTILER_SERVER_KEY`, `NEXT_PUBLIC_MAPTILER_API_KEY`, `NOMINATIM_BASE_URL`.
- `apps/scraper/src/lib/geocode.ts` — reimplementado sobre `@omi-aju/shared/providers` (CascadeGeocoder).
- `packages/shared/src/providers/map/nominatim.ts` — UA passou a usar URL pública do repo.
- `.env.example` — UA do scraper sem email pessoal.

**Antes:**
```ts
// apps/scraper/src/lib/geocode.ts (antigo)
const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
url.searchParams.set('address', fullQuery);
url.searchParams.set('key', env.GOOGLE_MAPS_API_KEY);
```

**Depois:**
```ts
const result = await getCascade().geocode(fullQuery, {
  boundingBox: ATALAIA_BBOX, country: 'br', language: 'pt-BR', limit: 1,
});
```

**Validação**: `pnpm --filter @omi-aju/scraper typecheck` passa; `grep -r 'googleapis' apps/ packages/` retorna zero matches em código (apenas em comentários históricos do dev/map page e do roadmap).

---

## C2 — LGPD: sanitize raw_payload + regex v4 (anti-scraping) + tests + structured logs

**Severidade**: Critical LGPD (S-011) + High (B-023) + Medium (A-053/A-054, B-024).
**Arquivos**:
- `apps/scraper/src/lib/persist.ts` — `raw_payload` agora recebe cópia sanitizada de `descricaoTexto`. Logs de erro filtram `error.details` do Postgres.
- `apps/scraper/src/lib/sanitize.ts` — regex v4 (telefone com dígitos espaçados intra-número e DDD; CRECI com UF/PF/PJ).
- `apps/scraper/package.json` + `apps/scraper/vitest.config.ts` — vitest 3.x adicionado.
- `apps/scraper/src/lib/__tests__/sanitize.test.ts` — **20 testes** incluindo fixtures verbatim de `anuncio_id=18` e `22` em produção.

**Antes (`persist.ts`)**:
```ts
const payload = { /* ... */ raw_payload: anuncio /* ← objeto cru com PII */ };
```

**Depois**:
```ts
const sanitizedAnuncio: AnuncioParaInsert = {
  ...anuncio,
  descricaoTexto: sanitized.text || undefined,
};
const payload = { /* ... */ raw_payload: sanitizedAnuncio };
// ...
console.error('[persist] erro:', { code: error.code, hint: error.hint, fonte, fonteIdExterno });
```

**Validação**: `pnpm --filter @omi-aju/scraper test` → **20/20 passing**.

---

## C3 — Web hardening: gating /dev/map + per-request attempts + cookies seguros

**Severidade**: Critical (S-002) + Medium (A-049, A-057).
**Arquivos**:
- `apps/web/src/app/dev/map/page.tsx` — `notFound()` quando `NEXT_PUBLIC_ENABLE_DEV_PAGES !== 'true'`.
- `apps/web/src/app/api/geocode/route.ts` — `attempts` apenas se dev pages enabled; `cache-control: no-store` em todas as respostas.
- `apps/web/src/lib/geocoder.ts` — collector per-request via `makeAttemptsCollector()`, removido array module-scope mutável.
- `apps/web/src/lib/supabase-server.ts` — `hardenCookieOptions()` força `httpOnly`, `sameSite: lax`, `secure` em produção.

**Validação**: `pnpm --filter @omi-aju/web typecheck` passa.

---

## C4 — DB: schema-drift recovery + security_invoker + RLS gaps + view rewrite

**Severidade**: Critical (B-020, B-021) + High (B-001, B-002, B-003, B-005) + Medium (B-007).
**Arquivos**:
- `packages/db/sql/0006_view_anuncios_coleta.sql` — **recuperada** do banco, fim do schema drift. Conteúdo idêntico ao aplicado em 2026-04-29 no servidor.
- `packages/db/sql/0007_security_hardening.sql` — DDL completa.

**Aplicação live**: `mcp__supabase__apply_migration name=0007_security_hardening` executou com sucesso.

**Validação live**:
```
GET /advisors?type=security
ANTES: 11 lints (4 ERROR security_definer_view, 3 INFO rls_enabled_no_policy,
                   3 WARN rls_policy_always_true, 1 WARN auth_leaked_password)
DEPOIS: 3 lints (2 WARN rls_policy_always_true MVP-aceitos, 1 WARN auth_leaked)
```

---

## C5 — DB: PII backfill em produção (4 iterações)

**Severidade**: Critical LGPD (B-022).
**Arquivos**:
- `packages/db/sql/0008_redact_pii_backfill.sql` — função `audit.sanitize_pii(text)` v1 + 1ª passagem.
- `packages/db/sql/0009_sanitize_pii_v2.sql` — fix telefone com dígitos espaçados intra-número.
- `packages/db/sql/0010_sanitize_pii_v3.sql` — fix telefone com DDD também espaçado.
- `packages/db/sql/0011_sanitize_pii_v4.sql` — fix CRECI com UF/PF/PJ.

**Por que 4 migrations**: cada iteração foi validada via query SQL contra os 137 anúncios reais; cada vez que sobrava 1 caso edge, criamos a próxima versão. As migrations são **idempotentes** (regex em texto já sanitizado não muda nada) e o audit log diferencia cada onda de remediação por `curador_email`.

**Antes (anuncio_id=22)**:
```
... Corretora Dorilene Barros (79) 9.9 9 1 6-0 2 3 1 CRECI ... Instagram: @quattroimobi ...
```

**Depois**:
```
... Corretora Dorilene Barros [TEL_REMOVIDO][CRECI_REMOVIDO] ... Instagram: @quattroimobi ...
```

**Validação live final**:
```sql
select
  count(*) filter (where (raw_payload->>'descricaoTexto') ~ '(\(?\d\)?[ \t.\-]{0,3}){10,12}') as raw_phone_residual,
  count(*) filter (where (raw_payload->>'descricaoTexto') ~* 'CRECI[ \t./:\-]*[A-Z0-9]')      as raw_creci_residual,
  count(*) filter (where (raw_payload->>'descricaoTexto') ~ '[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}') as raw_email_residual
from staging.anuncio_pendente;
-- → { 0, 0, 0 }
```

**Audit trail**: 71 entries em `audit.curadoria_log` com `curador_email = 'system@audit-2026-05*'`.

---

## C6 — Bumps de deps (26 advisories)

**Severidade**: 2 Critical + 9 High + 13 Medium + 2 Low (`pnpm audit`).
**Arquivos**:
- `apps/web/package.json` — `next: ^15.5.15` (era 15.0.2), `eslint-config-next: ^15.5.15`.
- `packages/shared/package.json` — `vitest: ^3.2.4` (era 2.1.4).
- `apps/scraper/package.json` — `vitest: ^3.2.4`.
- `packages/db/package.json` — `supabase: ^2.0.0` (era 1.207.9).
- `package.json` — `pnpm.overrides` para `tar@^7.5.11`, `postcss@^8.5.10`, `esbuild@^0.25.0`, `file-type@^21.3.2`.
- `packages/db/tsconfig.json` — fix incidental `files: []` para `tsc --noEmit` aceitar pacote sem inputs.
- `pnpm-lock.yaml` — regenerado.

**Validação**: `pnpm -r typecheck` passa em todos os 4 pacotes; `pnpm --filter @omi-aju/shared test` 9/9 passing; `pnpm --filter @omi-aju/scraper test` 20/20 passing.

---

## C7 — Audit deliverables + .gitignore para artefatos

**Severidade**: docs.
**Arquivos**:
- `AUDIT_RECON.md` (Fase 1)
- `AUDIT_DATA_SOVEREIGNTY.md` (Fase 2)
- `AUDIT_APPSEC.md` (Fase 3)
- `AUDIT_SUPABASE.md` (Fase 4 + 4b)
- `AUDIT_MOBILE.md` (Fase 5 — N/A)
- `AUDIT_FIXES.md` (este arquivo)
- `AUDIT_BACKLOG.md` (Fase 6)
- `.gitignore` — adicionados `pnpm-audit.json`, `semgrep-report.json`, `semgrep.err`, `licenses.json`, `licenses.err`.

---

## Próximos passos

- **Fase 7** — hardening preventivo (CI workflow, gitleaks, husky, Renovate, CSP, SECURITY.md).
- **Backlog** — itens Medium/Low documentados em `AUDIT_BACKLOG.md`, priorizados.
- **Final** — `AUDIT_SUMMARY.md` com posture before/after + top 5 riscos residuais.

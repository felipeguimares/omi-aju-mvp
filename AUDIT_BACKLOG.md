# AUDIT_BACKLOG.md — Itens Medium/Low remanescentes

> Itens não-bloqueantes para o MVP, priorizados por momento sugerido.
> Os Critical/High foram corrigidos na Fase 6 (ver `AUDIT_FIXES.md`).

## Priorização

- **Antes do primeiro deploy público** (S4 do roadmap original)
- **Antes de F1 (pós-ingresso SEMFAZ)** — onde dados governamentais aparecem
- **Operacional contínuo** (sem deadline rígido)

---

## Antes do primeiro deploy público

| ID | Categoria | Item | Esforço | Justificativa |
|---|---|---|---|---|
| A-029 | Operacional | **Restringir `NEXT_PUBLIC_MAPTILER_API_KEY` por allowed origin** no painel MapTiler. | 5 min | Sem isso, qualquer um copia a chave do bundle e drena a quota free tier. Pré-requisito de deploy. |
| C5 | Auth | Habilitar **Leaked Password Protection** (advisor `auth_leaked_password_protection`). | 1 click no dashboard | HaveIBeenPwned check no signup. |
| C2 | Operacional | Validar `Settings → API → Exposed schemas` no Supabase = `public` apenas (já confirmado que `staging`/`mart`/`ml`/`audit` não estão expostos, mas documentar). | 5 min | Defesa em profundidade. |
| C4 | Operacional | `Auth → URL Config` — allowlist de redirect URIs limitada a `https://omi-aju.vercel.app`. | 5 min | Evitar phishing via callback redirect. |
| C9 | Operacional | Conferir env vars no Vercel — apenas as estritamente necessárias e nenhuma com valor de teste. | 10 min | `vercel env ls` |
| A-047 | Headers | `Cache-Control: no-store` nas respostas do `/api/geocode` (já corrigido em C3). Validar no deploy real. | — | Já implementado. |
| A-041, A-042, A-043, A-044, A-045, A-046 | Headers | **HSTS, CSP estrita, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy** — adicionar via `next.config.ts.headers()` async. | 30 min | Endereçado integralmente na Fase 7 (preventive hardening). |
| S-014 | Soberania | Considerar substituir `next/image` para domínios olx/zap por `<img>` direto, evitando proxy do Vercel sobre dado de coleta. | 1h | Em produção F1, evitar. |
| A-061 | Coleta | Capturar `dataPublicacao`/`dataAtualizacao` no parser OLX. | 2h | Cadeia de custódia completa. |

## Antes de F1 (pós-ingresso SEMFAZ)

| ID | Categoria | Item | Esforço | Justificativa |
|---|---|---|---|---|
| S-003 | Soberania | **Migrar Anthropic Claude API para Llama local** (já no roadmap como F2.5). | semanas | Critical em produção com dado governamental. |
| S-004 | Soberania | Substituir MapTiler por **tile server self-hosted** (interface `MapProvider` permite swap sem refactor). | 1-2 semanas | DPA BR ou equivalente self-hosted. |
| S-005 | Soberania | Substituir Nominatim público por **Nominatim self-hosted** (env `NOMINATIM_BASE_URL` já suportado). | 2 semanas | Latência + soberania. |
| B-004 | Privacy | View pública `pub_imovel_atalaia` ainda expõe **lat/lng com 6 decimais**. Trocar por `round(...)::numeric, 3` (~110m) ou geohash, OU restringir vista pública. | 30 min | Re-identificação espacial em produção F1. |
| B-006 / A-031 / A-032 | RLS | Substituir policies `using(true)` em `staging.anuncio_pendente` e `mart.fct_anuncio` por checks por curador. | 1h | MVP single-curator não precisa; F1 com múltiplos curadores precisa. |
| B-008 | Storage | Particionar bucket `evidencias` por `auth.email()` ou prefixo. | 1h | F1 com múltiplos curadores. |
| B-009 / B-011 | Operacional | Configurar `pg_cron` ou edge function para retenção do bucket + REFRESH de qualquer MV futura. | 2h | Bucket cresce indefinidamente. |
| B-014 | Audit | Habilitar **`pgaudit`** com `pgaudit.log = 'write,role'` em `staging.*` e `mart.*`. | 30 min + dashboard | Audit-trail compliance. |
| C10 | Network | `Database → Network restrictions` no Supabase — limitar a CIDR da SEMFAZ. | 30 min | Free tier não tem; em produção F1+. |
| A-028 | Auth | Migrar `/api/geocode` para exigir autenticação ou Cloudflare Turnstile. | 2h | Anti-abuso quando volume crescer. |
| A-050 | Rate-limit | Migrar token bucket em memória para **Upstash Redis** (já marcado como TODO no código). | 1 dia | Multi-instance horizontal. |
| S-012 | Logs | Em deploy Vercel, configurar Log Drain para infra do órgão (ou desligar request body logging). | 30 min | Logs do Vercel mantêm payload por 1h+. |
| A-034 | View | Comentário SQL como tripwire em `pub_imovel_atalaia` reabrir `inscricao_imobiliaria` exigindo CR. | 5 min | Defesa social. |

## Operacional contínuo

| ID | Categoria | Item | Esforço |
|---|---|---|---|
| A-063 | Licenses | Rodar `license-checker --json` com `node_modules` instalado e auditar GPL/AGPL. Atualmente o output do scan estava vazio (rodou no root sem deps). | 15 min em CI |
| B-015 | Schema versioning | Materializar `types/database.ts` (output de `pnpm db:types`) no repo. | 5 min |
| B-019 | Lint | Rodar `pnpm supabase db lint` periodicamente como guard-rail. | CI |
| A-058 | Scraper | Documentar invariante regex em `extractListingLinks` (`/-\d{6,}/` aceita qualquer host antes). | 5 min |
| A-059 | Fingerprint | Considerar fingerprint 32 chars (256 bits) se volume passar de ~100k. | 30 min em F1 |
| A-061 | Coleta | Capturar `dataPublicacao`/`dataAtualizacao` no parser OLX (já listado acima). | 2h |
| S-009 | Scraper | Bloquear domínios de tracker (Google Analytics, Facebook, DoubleClick) no Playwright via `route.abort()`. | 1h |
| A-046 | Headers | Permissions-Policy `geolocation=(), camera=()...` (incluído na Fase 7). | — |
| A-048 | Headers | `poweredByHeader: false` em `next.config.ts` (incluído na Fase 7). | — |
| Index advisor | Performance | 16 índices unused — ignorar enquanto a base está em ~150 anúncios; revisitar após 10k. | — |

---

## Aceito-com-justificativa (não corrigir no MVP)

| ID | Justificativa |
|---|---|
| A-031, A-032 (`rls_policy_always_true` em `staging.anuncio_pendente` e `mart.fct_anuncio`) | MVP é single-curator (Felipe). Em F1, com múltiplos curadores, substituir por policies com `auth.email()`. Documentado no comentário SQL da migration `0002_rls.sql`. |
| A-035 (`storage.evidencias` sem partição user) | Idem — single-curator. F1 fará partição por curador. |
| A-058 (`extractListingLinks` regex permissivo) | Crawlee já restringe ao domínio da listing por design. Risco operacional baixo. |
| Index advisor — 16 unused indexes | Volume atual é 137 linhas; índices criados antecipadamente para schemas futuros. |

---

## Resumo

- **Antes do primeiro deploy público**: 11 itens, ~2h totais, todos Low/Operacional.
- **Antes de F1**: 13 itens, ~3-4 dias totais, vários Medium e 3 High soberania.
- **Operacional contínuo**: 9 itens.
- **Aceitos-com-justificativa**: 4 itens (revisitar em F1).

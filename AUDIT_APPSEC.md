# AUDIT_APPSEC.md — Fase 3: AppSec Tradicional

> Foco: vulnerabilidades clássicas (CVEs, secrets, authN/Z, RLS, XSS/SQLi/CSRF/SSRF,
> headers de segurança, cookies, file upload, logs).
> Ferramentas externas tentadas: `gitleaks` (não instalada), `semgrep` (não instalada;
> `pip install semgrep` em background), `pnpm audit` (executou OK, 26 advisories),
> `license-checker` (rodou apenas no root sem `node_modules` — output limitado a 1 pacote).
> Fallbacks: `git log -p -S` para padrões de secret, regex grep manual, leitura completa
> dos arquivos críticos.

---

## 0. Resumo executivo

| Severidade | Qtd. (vulnerability findings) |
|---|---|
| Critical | **3** (2 CVEs Next + 1 já promovido em Fase 2 — S-011 LGPD) |
| High | **9** (CVEs deps) + **3** (manuais) = **12** |
| Medium | **8** |
| Low | **5** |
| Info / aceito | **3** |

**Numeração**: prefix `A-` para AppSec (continua de S- da Fase 2).

---

## 1. CVEs em dependências (`pnpm audit`, scan completo)

### 1.1 Critical (CVSS 9+)

| ID | Pacote | Versão atual | CVE | CVSS | CWE | Impacto real no MVP | Ação |
|---|---|---|---|---|---|---|---|
| **A-001** | `next` | 15.0.2 | [GHSA-9qr9-h5gf-34mp](https://github.com/advisories/GHSA-9qr9-h5gf-34mp) — RCE in React flight protocol | **10.0** | CWE-502 | Next 15.0.2 está vulnerável a deserialização insegura no React Flight (RSC). Em deploy Vercel com input externo malicioso, **execução remota de código** no edge runtime. | **Bump `next` para `>=15.5.15`** (resolve este e mais 12 advisories de Next). |
| **A-002** | `next` | 15.0.2 | [GHSA-f82v-jwr5-mffw](https://github.com/advisories/GHSA-f82v-jwr5-mffw) — Authorization Bypass in Middleware | **9.1** | CWE-285, CWE-863 | Não há `middleware.ts` no projeto, então o vetor não está ativo hoje. Mas adicionar middleware após deploy (planejado para auth check) reativa o risco se `next` ficar em 15.0.2. | Mesmo fix: **bump `next` para `>=15.5.15`**. |

### 1.2 High (9)

| ID | Pacote | Versão | Advisory | CVSS | Impacto MVP | Ação |
|---|---|---|---|---|---|---|
| **A-003** | `next` 15.0.2 | [GHSA-mwv6-3258-q52c](https://github.com/advisories/GHSA-mwv6-3258-q52c) DoS via RSC | 7.5 | DoS em deploy público | Bump a >=15.5.15 |
| **A-004** | `next` 15.0.2 | [GHSA-h25m-26qc-wcjf](https://github.com/advisories/GHSA-h25m-26qc-wcjf) DoS via deserialização HTTP RSC | 7.5 | DoS | Bump a >=15.5.15 |
| **A-005** | `next` 15.0.2 | [GHSA-q4gf-8mx6-v5v3](https://github.com/advisories/GHSA-q4gf-8mx6-v5v3) DoS Server Components | 7.5 | DoS | Bump a >=15.5.15 |
| **A-006** | `tar` (via supabase CLI dev dep) | [GHSA-34x7-hfp2-rc4v](https://github.com/advisories/GHSA-34x7-hfp2-rc4v) Hardlink path traversal | 8.2 | Apenas em `pnpm db:push` quando supabase CLI extrair tarball malicioso — vetor improvável. | Bump `supabase` CLI para versão com `tar>=7.5.11` (atualmente `1.207.9`; latest 1.x já depende de tar fixo). |
| **A-007** | `tar` | [GHSA-r6q2-hw4h-h46w](https://github.com/advisories/GHSA-r6q2-hw4h-h46w) race condition Unicode ligature macOS | 8.8 | Idem A-006 — apenas se rodando macOS APFS no `db:push`. | Idem A-006 |
| **A-008** | `tar` | [GHSA-83g3-92jg-28cx](https://github.com/advisories/GHSA-83g3-92jg-28cx) symlink chain | 7.1 | Idem A-006 | Idem |
| **A-009** | `tar` | [GHSA-8qq5-rm4j-mr97](https://github.com/advisories/GHSA-8qq5-rm4j-mr97) | 0 (sem CVSS) | Idem | Idem |
| **A-010** | `tar` | [GHSA-qffp-2rhf-9h96](https://github.com/advisories/GHSA-qffp-2rhf-9h96) | 0 | Idem | Idem |
| **A-011** | `tar` | [GHSA-9ppj-qmqm-q256](https://github.com/advisories/GHSA-9ppj-qmqm-q256) | 0 | Idem | Idem |

### 1.3 Moderate (13)

| ID | Pacote | Advisory | CVSS | Decisão |
|---|---|---|---|---|
| **A-012** | next | [GHSA-7m27-7ghc-44w9](https://github.com/advisories/GHSA-7m27-7ghc-44w9) DoS Server Actions | 5.3 | Fix com bump de Next |
| **A-013** | next | [GHSA-g5qg-72qw-gw5v](https://github.com/advisories/GHSA-g5qg-72qw-gw5v) Cache key confusion Image Opt | 6.2 | Fix com bump |
| **A-014** | next | [GHSA-xv57-4mr9-wg8v](https://github.com/advisories/GHSA-xv57-4mr9-wg8v) Content injection Image Opt | 4.3 | Fix com bump |
| **A-015** | next | [GHSA-4342-x723-ch2f](https://github.com/advisories/GHSA-4342-x723-ch2f) **SSRF via middleware redirect** | 6.5 | Fix com bump |
| **A-016** | next | [GHSA-w37m-7fhw-fmv9](https://github.com/advisories/GHSA-w37m-7fhw-fmv9) Server Actions source code exposure | 5.3 | Fix com bump |
| **A-017** | next | [GHSA-9g9p-9gw9-jx7f](https://github.com/advisories/GHSA-9g9p-9gw9-jx7f) DoS via Image Optimizer remotePatterns | 5.9 | Fix com bump (especialmente relevante: o `next.config.ts` tem `remotePatterns` ativos para olx/zap) |
| **A-018** | next | [GHSA-ggv3-7p47-pfv8](https://github.com/advisories/GHSA-ggv3-7p47-pfv8) HTTP request smuggling em rewrites | 0 | Fix com bump |
| **A-019** | next | [GHSA-3x4c-7xq6-9pq8](https://github.com/advisories/GHSA-3x4c-7xq6-9pq8) Unbounded image cache disk | 0 | Fix com bump |
| **A-020** | esbuild (via vite via vitest) | [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) dev server | 5.3 | Dev only — bump `vitest` para versão com esbuild>=0.25 (atual: 2.1.4) |
| **A-021** | vite | [GHSA-4w7w-66w2-5vf9](https://github.com/advisories/GHSA-4w7w-66w2-5vf9) path traversal `.map` | 0 | Idem A-020 |
| **A-022** | postcss | [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93) XSS via Unescaped `</style>` | 6.1 | Build-time only — bump `postcss` (peer do tailwind) |
| **A-023** | file-type (via crawlee) | [GHSA-5v7r-6r5c-r473](https://github.com/advisories/GHSA-5v7r-6r5c-r473) infinite loop ASF parser | 5.3 | Crawlee só processa HTML — vetor não acionado, mas fix com bump crawlee |
| **A-024** | file-type | [GHSA-j47w-4g3g-c36v](https://github.com/advisories/GHSA-j47w-4g3g-c36v) ZIP decompression bomb | 5.3 | Idem A-023 |

### 1.4 Low (2)

| ID | Pacote | Advisory | Decisão |
|---|---|---|---|
| **A-025** | next | [GHSA-3h52-269p-cp9r](https://github.com/advisories/GHSA-3h52-269p-cp9r) info exposure in dev server | Dev only — bump |
| **A-026** | next | [GHSA-qpjv-v59x-3qc4](https://github.com/advisories/GHSA-qpjv-v59x-3qc4) race cache poisoning | Bump |

### 1.5 Estratégia de fix consolidada

**Bumps necessários**:
- `next` 15.0.2 → **`^15.5.15`** (corrige 18 advisories — A-001..005, A-012..019, A-025, A-026)
- `eslint-config-next` → mesma minor (`^15.5.15`)
- `supabase` (devDep) → versão atual (1.247+) que depende de `tar>=7.5.11` — corrige A-006..011
- `vitest` → `^3.x` para esbuild>=0.25 (corrige A-020, A-021)
- `postcss` (devDep transitivo) → adicionar override em pnpm para `^8.5.10` (A-022)
- `crawlee` → bump para versão com `file-type>=21.3.2` (A-023, A-024)

Esses bumps serão aplicados na **Fase 6**, em commit único bundled, com `pnpm typecheck` + `pnpm test` rodando depois.

---

## 2. Secrets em commits (gitleaks substitute)

`gitleaks` indisponível. Fallback: `git log -p --all -S '<padrão>'` para os prefixos:

| Padrão | Uso esperado | Encontrado em commits? |
|---|---|---|
| `sk-ant-` (Anthropic) | API key Anthropic | ✅ Apenas no `.env.example` como placeholder `sk-ant-...` e como `startsWith` check no Zod. **Sem secret real**. |
| `AIza` (Google) | API key Google Maps | ✅ Apenas no `.env.example` antigo (commit `941fdd7`) como placeholder `AIza...`, removido em `f55863d`. **Sem secret real**. |
| `eyJhbGciOi` (JWT/Supabase) | Service role / anon key | Apenas comentário `eyJhbGci...` no `.env.example`. **Sem secret real**. |
| `service_role` | discussão | Apenas em arquivos de código + SQL + docs. **Sem valor real exposto**. |
| `sk-proj-`, `sk-live-`, `AKIA`, `ghp_`, `github_pat_` | OpenAI/Stripe/AWS/GitHub | Zero matches. |

**Conclusão**: histórico git limpo. Status A-027 = **Info / sem ação**.

> **Rec. Fase 7**: instalar gitleaks em CI (Husky pre-commit + GitHub Action) com `.gitleaks.toml` + `.gitleaksignore` para o placeholder `eyJhbGci...` se necessário.

---

## 3. AuthN / AuthZ

### 3.1 Endpoints HTTP

| Caminho | Método | Auth | Validação | Achado |
|---|---|---|---|---|
| `/api/geocode` | POST | ❌ não exige auth | ✅ Zod `discriminatedUnion` | **A-028 (Medium)**: rota aberta. Em produção pode receber tráfego abusivo (custo MapTiler + DDoS amplification para Nominatim). Rate-limit em memória mitiga parcialmente. |
| `/dev/map` | GET | ❌ aberta | — | Já endereçado em **S-002 (Critical)** — gating por env. |

Não há outras rotas. Não há server actions. Não há middleware.

### 3.2 Pages com SSR

`/dev/map` é client-only. Não há leitura de Supabase em SSR no MVP atual. Quando `apps/web/src/app/curadoria/page.tsx` for criado (S2), **deverá** começar com check de autenticação no servidor. Documentar como invariante no `SECURITY.md`.

### 3.3 Service-role usage

Confirmado por inspeção:
- `apps/scraper/src/lib/supabase.ts:11` — `supabaseAdmin` usa service_role. **Apenas em CLI runners.** ✅
- `apps/web/src/lib/supabase-server.ts:13` — usa anon key + cookies do user. ✅ Correto.
- **Nenhum endpoint público chama service_role**.

### 3.4 Anon key vs Public key

- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — esperado público; usado no browser via `@supabase/ssr`.
- `NEXT_PUBLIC_MAPTILER_API_KEY` — público; depende de allowed-origins no painel MapTiler para evitar abuso.
- `MAPTILER_SERVER_KEY` — server-only; usado apenas em `apps/web/src/lib/geocoder.ts:18`. ✅
- `SUPABASE_SERVICE_ROLE_KEY` — server-only; usado apenas em scraper. ✅

**A-029 (Medium)**: `NEXT_PUBLIC_MAPTILER_API_KEY` requer allowed-origins configurado no MapTiler Dashboard antes do primeiro deploy público. Hoje sem isso, qualquer um pode reusar a chave (drenar quota free tier).

---

## 4. Row-Level Security (Supabase)

### 4.1 Tabelas com RLS habilitado

Confirmado em `0002_rls.sql:12-15` e `0004_storage_evidencias.sql`:
- ✅ `staging.anuncio_pendente`
- ✅ `intermediate.anuncio_atributos_extraidos`
- ✅ `mart.fct_anuncio`
- ✅ `audit.curadoria_log`
- ✅ `storage.objects` (RLS automático no Supabase)

### 4.2 Tabelas SEM RLS (gap detectado)

Inspeção de `0001_init.sql` + `0003_tipologia_canonica.sql` confirma que **NUNCA** é executado `enable row level security` para:
- ❌ `mart.dim_bairro` — pública mas via grant, não via RLS
- ❌ `ml.modelo_versao` — vazia hoje; em F1 receberá métricas
- ❌ `ml.predicao` — vazia hoje; em F1 receberá `input_json` com atributos + coordenadas precisas

**A-030 (High)**: tabelas sem RLS são acessíveis por qualquer cliente autenticado via PostgREST (default `authenticated` role tem `SELECT` de todas as tabelas em schemas que aparecem no Postgrest config se não houver RLS — Supabase default expõe `public` schema apenas, mas `ml`/`mart` podem entrar via `db.schema()` chamada do SDK). Habilitar RLS preventivamente.

### 4.3 Policies permissivas demais

- `staging.anuncio_pendente` policy `authenticated_full_pendente` — `for all to authenticated using(true) with check(true)` (`0002_rls.sql:20-21`).
  - **A-031 (Medium)**: `using(true)` permite que qualquer usuário autenticado leia/escreva tudo. Aceitável para single-curator MVP, **inaceitável** em F1+ (múltiplos curadores). Requer `using(curador_email = auth.email())` ou role-based.
- `mart.fct_anuncio` policy `authenticated_full_fct` — idem.
  - **A-032 (Medium)**: idem.
- `audit.curadoria_log` policies INSERT + SELECT para `authenticated` com `check(true)`.
  - INSERT pode forjar `curador_email`. **A-033 (Medium)**: usar `check (curador_email = auth.email())` para garantir que o usuário só logue ações em seu próprio nome.

### 4.4 Views públicas

- `public.pub_imovel_atalaia` (`0003_tipologia_canonica.sql:154-183`) — exposta a `anon`. Inclui:
  - latitude/longitude precisas (`st_y`, `st_x`)
  - `inscricao_imobiliaria` ← **slot de cadastro municipal**

  No MVP esse campo é sempre NULL, mas em F1 receberá identificador cadastral. Se a view continuar com grant `anon`, **a inscrição cadastral fica acessível anonimamente**.
  - **A-034 (High)**: bloquear `inscricao_imobiliaria` da view `pub_imovel_atalaia` antes de F1, ou criar view separada para acesso público sem o campo. Adicionar comentário SQL como tripwire.

- `public.pub_qualidade_coleta` — apenas contagens agregadas. ✅ OK.

### 4.5 SECURITY DEFINER functions

**Zero matches** em todo SQL — nenhuma função com escalation de privilégios. ✅

### 4.6 Storage policies

`0004_storage_evidencias.sql`:
- Bucket privado, MIME allow-list `image/png|jpeg|webp`, file_size_limit 10 MB.
- READ → `authenticated`
- INSERT/UPDATE/DELETE → apenas `service_role` (sem policy = RLS bloqueia)
- Cadeia de custódia preservada. ✅

**A-035 (Low)**: o filtro de path no policy é `bucket_id = 'evidencias'` (linha 50) — mesmo authenticated lê **qualquer arquivo** do bucket. Em F1 considerar partição por `auth.email()` ou por inscrição.

---

## 5. Input validation

### 5.1 Pontos de entrada validados

| Endpoint | Schema | Cobertura |
|---|---|---|
| `POST /api/geocode` | `RequestBody` Zod `discriminatedUnion('type')` (`route.ts:12-29`) | ✅ Cobre `forward.query`/`reverse.coords`. Limites: `query.min(1).max(200)`, `lat in [-90,90]`, `lng in [-180,180]`. **Sólido**. |

### 5.2 Outros pontos de entrada

- `apps/scraper/src/sources/olx.ts` — `parseAnuncioOLX` retorna objeto que passa por `AnuncioBruto.safeParse` (linha 287). ✅
- `apps/scraper/src/runners/extract-attributes.ts:121` — output do Claude validado via `AtributosExtraidos.safeParse`. ✅ Bom — isola contra prompt injection que produza JSON tóxico.

### 5.3 Mass assignment

`apps/scraper/src/runners/extract-attributes.ts:175-187` — só atualiza 4 campos específicos (`tipologia`, `tem_elevador`, `em_condominio`, `frente_imovel_m`). ✅
`apps/scraper/src/lib/persist.ts:21-67` — payload é construído manualmente campo a campo, sem spread `req.body`. ✅
**A-036 (Info)**: nenhum mass assignment.

### 5.4 SQL Injection

- Todas as queries via `@supabase/supabase-js` SDK — usa parametrização. Não há `pg.query(\`SELECT ... ${userInput}\`)`.
- `geom: \`SRID=4326;POINT(${lng} ${lat})\`` em `persist.ts:38-40` — **template string com input do scraper**. Mas o input é número validado por Zod (`Coordenadas.lat/lng` em `[-90,90]`/`[-180,180]`). Risco: zero (PostGIS aceita só números aqui). **A-037 (Info)**.

---

## 6. XSS

- **Zero matches** para `dangerouslySetInnerHTML`, `innerHTML =`, `eval(`, `new Function(`. ✅
- React do Next 15 escapa por default. ✅
- `apps/web/src/app/dev/map/page.tsx` renderiza `lastResult.formattedAddress` (vindo de provider) com `{...}` — escapado. ✅
- MapLibre injeta DOM via `Marker` com `el.innerHTML` interno — não há injeção de HTML do usuário.

**A-038 (Info)**: sem vetor XSS detectado.

---

## 7. CSRF

- `/api/geocode` é POST com `Content-Type: application/json`.
- Por padrão, fetch cross-origin com `application/json` força preflight CORS. Sem `Access-Control-Allow-Origin` configurado no Next, o preflight falha → cross-origin POST é bloqueado pelo browser.
- O endpoint **não usa cookies** para autenticação (é aberto). Então não há sessão a CSRF-ar. ✅

**A-039 (Info)**: CSRF não aplicável ao único endpoint atual.

> **Quando a UI de curadoria entrar (S2)**, server actions serão usadas. Next 14+ tem proteção nativa de Server Actions (Origin header check). Documentar como invariante no `SECURITY.md`.

---

## 8. SSRF / Open redirect

- `/api/geocode` recebe `query: string` (texto livre) ou `coords` — valores são passados como **componentes** (querystring) para URLs com **host fixo** (`api.maptiler.com`, `viacep.com.br`, etc.). O usuário **não controla o host**.
- Cascata percorre lista fechada de providers (`createDefaultGeocoder`).
- ✅ Sem SSRF.

- Sem `redirect()`/`router.push` aceitando URL externa.
- ✅ Sem open redirect.

**A-040 (Info)**: sem SSRF / open redirect.

---

## 9. Headers de segurança

| Header | Estado | Severidade | Ação |
|---|---|---|---|
| `Strict-Transport-Security` | ❌ ausente | **High (A-041)** | Adicionar em `next.config.ts` via `headers()` async. `max-age=63072000; includeSubDomains; preload`. |
| `Content-Security-Policy` | ❌ ausente | **High (A-042)** | CSP estrita: `default-src 'self'; img-src 'self' data: https://*.olx.com.br https://api.maptiler.com https://*.basemaps.cartocdn.com; connect-src 'self' https://api.maptiler.com https://nominatim.openstreetmap.org https://viacep.com.br https://brasilapi.com.br https://*.supabase.co; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'`. Em produção, swap `'unsafe-inline'` por nonce do Next. |
| `X-Content-Type-Options` | ❌ ausente | **Medium (A-043)** | `nosniff`. |
| `X-Frame-Options` / `frame-ancestors` | ❌ ausente | **Medium (A-044)** | `DENY` (ou cobrir via CSP `frame-ancestors`). |
| `Referrer-Policy` | default browser | **Medium (A-045)** | `strict-origin-when-cross-origin` (Next default já é, mas documentar). |
| `Permissions-Policy` | ❌ ausente | **Low (A-046)** | `geolocation=(), camera=(), microphone=(), payment=()` (negar tudo, MVP não usa). |
| `Cache-Control` em `/api/geocode` | ausente | **Low (A-047)** | `no-store` para evitar caching CDN do response do geocoder. |
| `X-Powered-By` | Next pode emitir | **Info (A-048)** | `poweredByHeader: false` em `next.config.ts`. |

Tudo será adicionado na Fase 7 via `next.config.ts`/`middleware.ts`.

---

## 10. Cookies

`@supabase/ssr` 0.5.1 lida com cookies de auth via callback `setAll(cookiesToSet)` em `apps/web/src/lib/supabase-server.ts:19-26`. As `options` são propagadas vindas do supabase-js. Por padrão a lib define:
- `path: '/'`
- `sameSite: 'lax'`
- `httpOnly: true` (para cookies de auth — refresh token)
- `secure`: depende do request origin (HTTPS = true)

**A-049 (Medium)**: a configuração é **implícita** e depende da versão da lib. Recomenda-se adicionar **teste de runtime** que faça uma requisição autenticada e inspecione `Set-Cookie` headers para confirmar todas as flags. Hardening: setar explicitamente em produção.

---

## 11. Rate limiting

- `apps/web/src/lib/rate-limit.ts` — token bucket em memória, 60 rpm/IP, refill 1 token/seg.
- Usado em `/api/geocode` (`route.ts:42`).
- Identificador: `x-forwarded-for` (primeiro elemento) ou `x-real-ip` ou `'unknown'`.

**A-050 (Medium)**: 
- `XFF` é spoofável se o app não estiver atrás de um proxy confiável. Em deploy Vercel é OK porque Vercel reescreve o header. Em qualquer outro deploy (Docker, self-hosted), o limit é trivial de evadir.
- Bucket em memória **não escala horizontalmente** — TODO já documentado no código. Em produção single-instance Vercel, OK; multi-instance, ineficaz.
- Mitigação: em F0, migrar para Upstash Redis ou Cloudflare Turnstile.

---

## 12. File upload

- Apenas um caminho de upload: `apps/scraper/src/lib/screenshot.ts:32-50`.
- Origem: Playwright `page.screenshot()` — buffer JPEG sintetizado pelo browser headless. Conteúdo controlado pelo nosso código, **não é input do usuário**.
- Bucket `evidencias` valida MIME (`image/jpeg|png|webp`) e tamanho (10 MB). ✅
- Path: `${fonte}/${ano}/${mes}/${fonteIdExterno}-${ts}.jpg`. `fonte` é enum (`OLX|ZAP|...`) — sem path traversal. `fonteIdExterno` vem do parser (`extractOlxId` em `olx.ts:331-335`, regex `/-(\d{6,})/`). 
  - **A-051 (Low)**: `fonteIdExterno` é validado por regex `\d{6,}` então é só dígitos — sem path traversal. ✅
- `upsert: false` — imutável (desejado, cadeia de custódia).

**A-052 (Info)**: file upload bem isolado.

---

## 13. Logs vazando PII

`console.{log,info,warn,error}` aparece em 27 lugares. Inspeção de cada um:

| Arquivo | Linha | Conteúdo do log | PII risk |
|---|---|---|---|
| `apps/scraper/src/sources/olx.ts:206` | `[olx] adview não montou em ${url}` | URL pública OLX | ✅ Não |
| `olx.ts:211` | `dados incompletos em ${url}` | URL | ✅ Não |
| `olx.ts:289` | `schema inválido em ${url}: ${...}` | URL + fieldErrors | ⚠️ Pode incluir valor cru se o erro for em `descricaoTexto` (tem PII). |
| `olx.ts:296` | `[olx] ${fonteIdExterno} pendente — faltando: ${...}` | id externo + lista de campos | ✅ Não |
| `apps/scraper/src/runners/olx.ts:139` | `falha em ${url}: ${err.message}` | URL + erro | ✅ Não |
| `runners/olx.ts:145-149` | resumo numérico | ✅ Não |
| `runners/extract-attributes.ts:20` | "ANTHROPIC_API_KEY ausente" | ✅ Não |
| `extract-attributes.ts:123` | `[extract] schema inválido: ${parsed.error.flatten().fieldErrors}` | fieldErrors do Zod do output do LLM. Output é estruturado, não contém PII (modelo já recebe texto sanitizado). | ✅ Provavelmente OK |
| `extract-attributes.ts:128` | `[extract] JSON inválido: ${err}` | mensagem do JSON.parse error | ✅ OK |
| `extract-attributes.ts:169` | `[extract] persist erro: ${extractErr}` | erro do Supabase, contém payload? | ⚠️ Pode conter linha do INSERT no log do erro. Auditar. |
| `extract-attributes.ts:189` | `[extract] update erro: ${updErr.message}` | mensagem | ✅ OK |
| `extract-attributes.ts:215` | `[extract] anuncio_id=${row.anuncio_id}: ${err}` | id + erro | ✅ OK |
| `extract-attributes.ts:224` | resumo numérico | ✅ OK |
| `lib/geocode.ts:20` | "GOOGLE_MAPS_API_KEY ausente" | ✅ |
| `geocode.ts:60` | `[geocode] erro: ${err}` | erro genérico | ✅ |
| `lib/persist.ts:77` | `[persist] erro: ${error}` | erro do Supabase. **Em UPSERT** com `payload` contendo `descricao_texto` sanitizado e `raw_payload` cru — error message do Postgres pode citar valor da coluna em violation. | ⚠️ **A-053 (Medium)**: error do Postgres pode incluir trecho do `descricao_texto` cru. Fazer logging estruturado **sem** propagar `error.details`. |
| `lib/screenshot.ts:53,59,74` | erro de upload/signedUrl | ✅ |

**A-054 (Medium consolidado)**: substituir `console.error('[persist] erro:', error)` por `console.error('[persist] erro:', { code: error.code, hint: error.hint })` — drop `error.details` e `error.message` que podem conter linhas do payload.

---

## 14. Achados manuais não-CVE adicionais

### A-055 (High) — `/dev/map` retorna `attempts[]` em produção

Já documentado em S-002 (Fase 2). Reiterado aqui para fechar a checklist.

### A-056 (High) — `raw_payload` salva descrição não-sanitizada

Já documentado em S-011 (Fase 2). Críticidade LGPD.

### A-057 (Medium) — `attempts` global mutável compartilhado entre requests

`apps/web/src/lib/geocoder.ts:13-14` — array module-scope receberá `push` de qualquer request server-side concorrente. Race trivial. Sem PII vazando (apenas nome de provider e outcome), mas é correção barata: passar `logger` por request ou usar `AsyncLocalStorage`.

### A-058 (Low) — `extractListingLinks` regex permissivo

`apps/scraper/src/sources/olx.ts:51` filtra `href` por `/-\d{6,}(?:[/?#]|$)/`. Aceita URLs com qualquer host antes — em teoria um anúncio OLX poderia conter um link para outro domínio que satisfaz esse regex. Em prática, Crawlee respeita o domínio da listing. Documentar invariante.

### A-059 (Low) — `prompt_hash` com SHA-256 truncado em fingerprint

`apps/scraper/src/lib/fingerprint.ts:36` usa `slice(0, 16)` — 64 bits de fingerprint. Em volume de 500 anúncios, colisão tem probabilidade desprezível. Se em F1 chegar a milhões, considerar 32 chars. Sem ação imediata.

### A-060 (Info) — `__name` polyfill em Playwright

`apps/scraper/src/runners/olx.ts:71-77` — polyfill de `__name` injetado em todas as páginas via `addInitScript`. Cosmético, sem impacto de segurança. ✅

### A-061 (Medium) — `dataPublicacao`/`dataAtualizacao` nunca preenchidas

Funcional, não-vuln. Mas afeta cadeia de custódia (uma "data de publicação" do anúncio nunca é capturada). Backlog operacional.

### A-062 (Info) — `extractOne` sanitiza idempotente

`extract-attributes.ts:99-100` re-aplica `sanitizeDescricao` antes de mandar texto ao Claude. Boa defesa em profundidade. ✅

---

## 15. Licenças (`license-checker`)

Output limitado a 1 entry (`UNLICENSED`) porque rodou no root sem `node_modules` instalados. Para auditoria completa precisaria executar `pnpm install` (~3-5 min, ~500 MB).

**A-063 (Info)**: gap a executar manualmente quando `node_modules` estiver materializado, ou em CI (Fase 7). Não bloqueia auditoria atual.

Verificação superficial via inspeção dos `package.json`:
- `next` MIT, `react` MIT, `@supabase/*` Apache-2.0, `playwright` Apache-2.0, `crawlee` Apache-2.0, `zod` MIT, `maplibre-gl` BSD-3-Clause, `tailwindcss` MIT, `@anthropic-ai/sdk` MIT, `dotenv` BSD-2-Clause.
- Sem GPL/AGPL declarado nas runtime deps. ✅

---

## 16. Sumário consolidado de findings (com severidade pós-Fase 3)

| ID | Categoria | Sev | Localização | Status |
|---|---|---|---|---|
| S-001 | Soberania (Google Maps) | **Critical** | `apps/scraper/src/lib/geocode.ts` | Fix Fase 6 |
| S-002 / A-055 | Soberania (`/dev/map` exposta) | **Critical** | `apps/web/src/app/dev/map/page.tsx` + `route.ts` | Fix Fase 6 |
| S-011 / A-056 | LGPD (`raw_payload` cru) | **Critical** | `apps/scraper/src/lib/persist.ts:25` | Fix Fase 6 |
| A-001, A-002 | CVE next 15.0.2 (RCE 10.0, Auth bypass 9.1) | **Critical** | `apps/web/package.json` | Fix Fase 6 (bump 15.5.15+) |
| S-003 | Anthropic API hardening | High | `extract-attributes.ts` | Backlog |
| S-004 | MapTiler DPA + allowed origins | High | `MapTiler dashboard` | Backlog operacional |
| S-010 | Supabase região + RLS gap | High | Supabase project | Fase 4 |
| A-003..011 | CVEs next/tar (DoS/path traversal) | High | deps | Fix Fase 6 |
| A-030 | RLS ausente em ml.*, mart.dim_bairro | High | `0001_init.sql` | Fix Fase 6 (nova migration) |
| A-034 | View pública expõe inscricao_imobiliaria | High | `0003_tipologia_canonica.sql:176` | Fase 6 (DROP COLUMN da view) |
| A-041, A-042 | Headers HSTS/CSP ausentes | High | `next.config.ts` | Fase 7 |
| A-012..024 | CVEs moderate (deps) | Medium | deps | Fix Fase 6 |
| S-005 | Nominatim UA com email pessoal | Medium | `nominatim.ts:15` | Fase 6 |
| S-008 | Scraper UA com email pessoal | Medium | `.env.example` + `env.ts` | Fase 6 |
| S-012 | Vercel Logs payload retention | Medium | Vercel settings | Fase 7 |
| A-028 | `/api/geocode` aberta | Medium | `route.ts` | Backlog (rate limit + Turnstile em F0) |
| A-029 | MapTiler allowed-origins não config | Medium | dashboard externo | Backlog operacional |
| A-031..033 | RLS policies `using(true)` | Medium | `0002_rls.sql` | Backlog F1 |
| A-043..045 | Headers nosniff/XFO/Referrer | Medium | `next.config.ts` | Fase 7 |
| A-049 | Cookies flags implícitas | Medium | `supabase-server.ts` | Fase 6 |
| A-050 | Rate limit XFF spoofable | Medium | `route.ts` | Backlog |
| A-053, A-054 | Logs com Postgres `error.details` | Medium | `persist.ts:77` | Fase 6 |
| A-057 | `attempts` array global mutável | Medium | `geocoder.ts` | Fase 6 |
| A-061 | dataPublicacao não capturada | Medium | parser OLX | Backlog operacional |
| S-006, S-007, S-009, S-014 | Provedores públicos / image opt | Low | vários | Backlog |
| A-025, A-026 | CVEs low (next dev) | Low | deps | Fix Fase 6 |
| A-035 | Storage bucket sem partição user | Low | `0004_*.sql` | Backlog F1 |
| A-046..048 | Permissions-Policy / cache / X-Powered-By | Low | `next.config.ts` | Fase 7 |
| A-051, A-058, A-059 | Hardening menor | Low | scraper | Backlog |
| A-027 | Secrets em git | Info | — | Limpo |
| S-013 | Telemetria SaaS | Info | — | Limpo |
| A-036, A-037, A-038, A-039, A-040, A-052, A-060, A-062 | Verificações limpas | Info | vários | — |
| A-063 | License-checker incompleto | Info | — | Re-rodar Fase 7 |

**Totais**:
- Critical: **6** (3 Soberania/LGPD + 2 CVE Next + …) — todos com plano de fix Fase 6.
- High: **15**
- Medium: **13**
- Low: **9**
- Info / aceito: **10**

---

## 17. Adendo — Semgrep (executado pós-instalação)

`pip install --user semgrep` foi instalado em background durante a Fase 3.
Run final: `pysemgrep --config=p/owasp-top-ten --config=p/typescript --config=p/react --config=p/nextjs --metrics=off --json`.
Resultado: **102 regras carregadas, 83 arquivos escaneados, 0 findings, 0 errors**.

Conclusão: a auditoria manual da §3 a §13 já capturou tudo que esses packs detectariam (Next/React/TS/OWASP). Os packs gratuitos sem `semgrep login` são limitados; um run completo com `--config=auto` exigiria envio de telemetria ao Semgrep registry e foi rejeitado para preservar o Princípio 7 do projeto.

## 18. Status da Fase 3

✅ **Concluída.**

Saída entregue:
- 26 advisories de `pnpm audit` triados, classificados e mapeados a fix.
- Inspeção de secrets em commits (limpo).
- Auditoria manual completa de 12 vetores AppSec (authN/Z, RLS, validação, XSS, CSRF, SSRF, headers, cookies, rate-limit, file upload, logs).
- Identificadas 3 tabelas sem RLS, 1 view pública com vazamento futuro de cadastro, 8 headers de segurança ausentes, e múltiplas correções menores.

Próximo passo: **Fase 4 — Supabase específico** (advisors via MCP, edge functions — não há, drop/truncate destrutivos — não há, integridade de migrations).

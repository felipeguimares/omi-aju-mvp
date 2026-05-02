# AUDIT_RECON.md — Fase 1: Reconhecimento

> Auditoria de segurança do **OMI-AJU MVP** — branch `claude/dreamy-hodgkin-408fee`, HEAD `a1b2506`.
> Data da auditoria: 2026-05-01.
> Auditor: Claude (Anthropic), em modo agente.
> Princípio-régua do projeto: **Zero exfiltração de dados governamentais**
> (`docs/ROADMAP.md` §Compliance — Princípio 7).

---

## 1. Identificação do projeto

| Item | Valor |
|---|---|
| Repo | `https://github.com/felipeguimares/omi-aju-mvp` |
| Branch atual | `claude/dreamy-hodgkin-408fee` |
| HEAD | `a1b2506` (Merge `claude/musing-haibt-27d094` into develop) |
| Tipo | Monorepo `pnpm@9.12.0` workspaces |
| Node engine | `>=20.10.0` |
| Licença | MIT |
| Status declarado | Em desenvolvimento — S1 (coleta + schema) |
| Domínio do dado | Anúncios imobiliários **públicos** (OLX/ZAP), pré-cruzamento cadastral. Cadastro municipal SEMFAZ (ITBI/IPTU/inscrição) **ainda não ingerido** — entrada prevista apenas em F1 (pós-ingresso). |

---

## 2. Inventário de arquivos

Total de arquivos versionados de código/config: **53**.
Arquivos auditados: **53/53** (100%).

```
omi-aju-mvp/
├── .env.example                           # placeholders, sem secrets reais
├── .gitignore                             # ok (cobre .env, data/, .claude/)
├── .prettierrc
├── .github/pull_request_template.md       # NÃO há .github/workflows/  ← gap CI
├── package.json                           # root, sem deps runtime
├── pnpm-workspace.yaml
├── pnpm-lock.yaml                         # 288 KB
├── tsconfig.base.json                     # strict + noUncheckedIndexedAccess
├── README.md / CONTRIBUTING.md / LICENSE
├── docs/
│   └── ROADMAP.md                         # contém Princípio 7 (Zero Exfiltração)
├── apps/
│   ├── web/                               # Next.js 15.0.2 (App Router)
│   │   ├── next.config.ts
│   │   ├── tailwind.config.ts
│   │   ├── postcss.config.mjs
│   │   ├── tsconfig.json
│   │   ├── package.json
│   │   ├── next-env.d.ts
│   │   └── src/
│   │       ├── app/
│   │       │   ├── layout.tsx
│   │       │   ├── api/geocode/route.ts   # ÚNICA rota API
│   │       │   └── dev/map/page.tsx       # ÚNICA page
│   │       ├── components/map/
│   │       │   ├── MapMarker.tsx
│   │       │   ├── MapView.tsx
│   │       │   └── useMapProvider.ts
│   │       ├── lib/
│   │       │   ├── geocoder.ts            # singleton CascadeGeocoder
│   │       │   ├── rate-limit.ts          # token-bucket em memória
│   │       │   ├── supabase-server.ts     # SSR client (anon key + cookies)
│   │       │   └── utils.ts
│   │       └── styles/globals.css
│   └── scraper/                           # Playwright + Crawlee (Node tsx)
│       ├── tsconfig.json
│       ├── package.json
│       └── src/
│           ├── lib/
│           │   ├── env.ts                 # Zod-validated env at boot
│           │   ├── fingerprint.ts
│           │   ├── geocode.ts             # ⚠️ Google Maps ATIVO (viola Princípio 7)
│           │   ├── persist.ts             # ⚠️ raw_payload persiste anuncio cru
│           │   ├── sanitize.ts            # PII regex stripper
│           │   ├── screenshot.ts          # upload p/ bucket evidencias
│           │   └── supabase.ts            # service-role admin client
│           ├── runners/
│           │   ├── olx.ts                 # Crawlee runner OLX
│           │   ├── zap.ts                 # stub (não implementado)
│           │   └── extract-attributes.ts  # Anthropic Claude extractor
│           └── sources/
│               └── olx.ts                 # parseAnuncioOLX
└── packages/
    ├── db/
    │   ├── package.json
    │   ├── README.md
    │   ├── tsconfig.json
    │   ├── sql/
    │   │   ├── 0001_init.sql              # PostGIS, schemas, tabelas, view pública
    │   │   ├── 0002_rls.sql               # RLS + grants
    │   │   ├── 0003_tipologia_canonica.sql
    │   │   ├── 0004_storage_evidencias.sql # bucket privado + policies
    │   │   └── 0005_constraints_semfaz.sql
    │   └── types/.gitkeep                 # vazio — db:types nunca rodou
    └── shared/
        ├── package.json
        ├── README.md
        ├── tsconfig.json
        ├── vitest.config.ts
        └── src/
            ├── index.ts
            ├── constants/index.ts
            ├── types/index.ts
            ├── utils/result.ts            # Result<T, E>
            ├── schemas/                   # Zod schemas (anuncio, atributos, ...)
            └── providers/map/
                ├── MapProvider.ts         # interface
                ├── types.ts
                ├── factory.ts             # createDefaultGeocoder
                ├── cascade.ts             # CascadeGeocoder
                ├── viacep.ts              # ViaCEP adapter (CEP, sem geometria)
                ├── brasilapi.ts           # BrasilAPI v2 (CEP + geo opcional)
                ├── nominatim.ts           # Nominatim com throttle 1 req/s
                ├── maptiler.ts            # MapTiler (server + public key)
                ├── index.ts
                └── __tests__/             # vitest: cascade + viacep
```

Diretórios **ausentes** (mencionados no README mas nunca scaffolded):
- `apps/ml/` — Python XGBoost+SHAP. **N/A nesta auditoria** (sem código).
- `supabase/` (config local) — usa Supabase Cloud direto.

---

## 3. Stack identificada

| Camada | Tecnologia exata | Verificação |
|---|---|---|
| Front | Next.js **15.0.2**, React `19.0.0-rc-02c0e824-20241028` | `apps/web/package.json` |
| TS | TypeScript 5.6.3, `strict + noUncheckedIndexedAccess` | `tsconfig.base.json` |
| Estilo | Tailwind 3.4.14 + shadcn-style CSS variables | `tailwind.config.ts`, `globals.css` |
| Mapa cliente | MapLibre GL **4.7.1** (não Mapbox GL) | `apps/web/package.json` |
| Tiles | MapTiler `streets-v2` (DPA BR) via `NEXT_PUBLIC_MAPTILER_API_KEY` | `useMapProvider.ts:25` |
| Geocoding | Cascade ViaCEP → BrasilAPI → Nominatim → MapTiler (CEP); MapTiler → Nominatim (texto) | `factory.ts:23` |
| Banco | Supabase (Postgres 15 + PostGIS + pgcrypto) | `0001_init.sql:7-8` |
| Auth | Supabase Auth via `@supabase/ssr@0.5.1` (cookies) | `supabase-server.ts` |
| Storage | Supabase Storage bucket privado `evidencias` | `0004_storage_evidencias.sql` |
| LLM | Anthropic SDK `@anthropic-ai/sdk@0.30.1`, modelo `claude-sonnet-4-5` | `extract-attributes.ts:24-25` |
| Scraper | Playwright 1.48 + Crawlee 3.11.5 | `apps/scraper/package.json` |
| Validação | Zod 3.23.8 | em todo `packages/shared/src/schemas/*` |
| Testes | Vitest 2.1.4 (apenas `packages/shared`) | `vitest.config.ts` |
| Deploy alvo | Vercel (web) + Supabase Cloud | `README.md` |
| Mobile | **Não existe** — sem cliente iOS/Android | — |
| Docker / IaC | **Não existe** | sem Dockerfile / docker-compose / terraform |
| CI/CD | **Não existe** — apenas PR template | sem `.github/workflows/` |

---

## 4. Configs sensíveis (lidos integralmente)

| Arquivo | Status | Observação rápida |
|---|---|---|
| `.env.example` | ✅ apenas placeholders | Nenhuma chave real. Comentário "NEVER expose" no service role. |
| `.gitignore` | ✅ adequado | `.env*` (exceto example), `data/raw/`, `.claude/`, `apps/scraper/storage/`. Bom isolamento. |
| `next.config.ts` | ⚠️ minimal | Sem CSP, sem headers de segurança, sem `productionBrowserSourceMaps:false`. Allow-list `images.remotePatterns` apenas para olx/zap (OK). |
| `tsconfig.base.json` | ✅ rigoroso | `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. |
| `apps/scraper/src/lib/env.ts` | ✅ Zod parse | Falha cedo se faltar Supabase URL ou service role. **Mas mantém `GOOGLE_MAPS_API_KEY` como optional** — vetor para reintroduzir Google Maps inadvertidamente. |
| `package.json` (root) | ✅ enxuto | `private:true`, sem deps runtime, apenas devDeps formatador/types. |
| `.github/pull_request_template.md` | ✅ tem checklist PII/secrets | Mas nenhum gate automatizado. |

---

## 5. Pontos de entrada (attack surface mínimo do MVP)

A superfície atual é deliberadamente pequena. Inventário exaustivo:

### 5.1 Web — Next.js App Router
| Caminho | Tipo | Auth | Validação | Observação |
|---|---|---|---|---|
| `POST /api/geocode` | Route Handler | ❌ aberta | ✅ Zod `discriminatedUnion('type')` | Rate-limit token-bucket 60 rpm/IP em memória; usa `x-forwarded-for` sem allow-list de proxy. |
| `GET /dev/map` | Page (client) | ❌ aberta | — | Página de smoke-test do geocoder. **Existe em produção** se for deployada — ver Fase 3 (gating). |

Sem `middleware.ts`, sem server actions, sem outras pages, sem outras rotas.

### 5.2 Scraper — runners CLI (não expõem porta)
| Comando | Entry | Acesso |
|---|---|---|
| `pnpm scrape:olx` | `apps/scraper/src/runners/olx.ts` | CLI local, service-role no Supabase |
| `pnpm scrape:zap` | `apps/scraper/src/runners/zap.ts` | stub (`process.exit(0)`) |
| `pnpm extract` | `apps/scraper/src/runners/extract-attributes.ts` | CLI local, service-role + Anthropic API |

Não expõem nenhum endpoint. Risco confinado a (a) credenciais locais e (b) destinos das chamadas externas.

### 5.3 Banco — superfícies de RLS

Tabelas com RLS habilitado:
- `staging.anuncio_pendente` — policy `authenticated` ALL `using(true) with check(true)`
- `intermediate.anuncio_atributos_extraidos` — policy `authenticated` SELECT apenas
- `mart.fct_anuncio` — policy `authenticated` ALL
- `audit.curadoria_log` — INSERT + SELECT autenticado, UPDATE/DELETE bloqueados por RULE
- `storage.objects` (bucket `evidencias`) — `authenticated` SELECT apenas; INSERT/UPDATE/DELETE só via service_role

Tabelas **sem RLS** (gap a confirmar na Fase 4):
- `mart.dim_bairro` — RLS não habilitado em `0001_init.sql`. Conteúdo: nome do bairro, geometria, IDH. Dados públicos, mas RLS deveria estar ON por princípio (Postgres default-deny não está em vigor).
- `ml.modelo_versao`
- `ml.predicao` — pode conter `input_json` com atributos de imóveis (sem PII direta, mas com geometria precisa).

Views públicas (acesso `anon`):
- `public.pub_imovel_atalaia` — projeção sem PII direta, **mas inclui** `latitude/longitude` e `inscricao_imobiliaria` (slot reservado, atualmente sempre NULL no MVP). Em produção esse campo conterá identificador cadastral — exposição pública seria sensível.
- `public.pub_qualidade_coleta` — apenas contagens agregadas (OK).

### 5.4 Storage
- Bucket `evidencias` privado, MIME allow-list `image/png|jpeg|webp`, file size 10 MB. Acesso via signed URL TTL 1h.

---

## 6. Integrações externas (origem → destino, runtime apenas)

| # | Caller | Destino (host) | Endpoint | Runtime | Payload |
|---|---|---|---|---|---|
| 1 | `apps/web` browser | `api.maptiler.com` | `/maps/streets-v2/style.json?key=…` + tiles | client | URL com chave **pública** (restringível por origin no dashboard MapTiler). Nenhum dado de usuário. |
| 2 | `apps/web` server | `api.maptiler.com` | `/geocoding/{q}.json?key=…` | server (route `/api/geocode`) | Texto de busca livre **do navegador do usuário** (pode ser endereço, CEP, ou qualquer string). |
| 3 | `apps/web` server | `viacep.com.br` | `/ws/{cep}/json/` | server | CEP digitado pelo usuário. |
| 4 | `apps/web` server | `brasilapi.com.br` | `/api/cep/v2/{cep}` | server | CEP. |
| 5 | `apps/web` server | `nominatim.openstreetmap.org` | `/search`, `/reverse` | server | Texto de busca livre / coords. UA `omi-aju-mvp/0.1 (felipeguimares.dev@gmail.com)`. |
| 6 | `apps/web` server | `*.supabase.co` | API Postgrest + Auth | server | Cookies de sessão; queries SQL via SDK. |
| 7 | `apps/web` browser | `*.supabase.co` | API + Auth + Storage | client | Cookies, anon key, signed URLs. |
| 8 | `apps/scraper` runner | `www.olx.com.br` (e `*.olx.com.br`) | listing + detail pages | server (Playwright) | UA `OMI-AJU-Research/0.1 …`. Headless browser. |
| 9 | `apps/scraper` runner | `img.olx.com.br` | imagens | server (Playwright auto-fetch) | — |
| 10 | `apps/scraper` runner | **`maps.googleapis.com`** ⚠️ | `/maps/api/geocode/json?address=…&key=…` | server | Endereço bruto (bairro/cidade construído a partir do anúncio público). **VIOLA Princípio 7** segundo `docs/ROADMAP.md` §"Compliance — Lista negra" + §"Pendências técnicas". |
| 11 | `apps/scraper` runner | `*.supabase.co` | upload de screenshot + INSERT/UPSERT | server | screenshot JPEG full-page + payload do anúncio (após sanitização) + **`raw_payload` cru** (ver achado em §8). |
| 12 | `apps/scraper` runner | `api.anthropic.com` | `/v1/messages` (Claude Sonnet 4.5) | server | Texto da descrição **já sanitizado** (regex de PII), `system_prompt` com schema JSON. |

> **Falsos positivos**: `@mapbox/*` no `pnpm-lock.yaml` (linhas 820–840, 4854–4876, 7154–7160) são pacotes utilitários do **MapLibre** (geometria, tiles vetoriais). Não fazem network call para `mapbox.com` — são código incorporado ao bundle. Confirmado lendo MapLibre 4.x source.

> **Sem telemetria SaaS detectada**: nenhuma referência a `sentry`, `datadog`, `posthog`, `fullstory`, `logrocket`, `hotjar`, `gtag`, `firebase`, `vercel/analytics`, `vercel/speed-insights`. Próxima fase confirmará no `pnpm-lock.yaml`.

---

## 7. Onde dados governamentais entram, são processados e saem

**Estado atual**: NÃO há ingestão de dados governamentais ainda.

| Categoria | Status | Onde entraria | Onde sairia |
|---|---|---|---|
| Cadastro Imobiliário Municipal | 🔴 Não ingerido | Previsto para F1 (pós-ingresso). Slot na coluna `inscricao_imobiliaria` em `staging.anuncio_pendente` e `mart.fct_anuncio` (atualmente sempre `NULL`). | Não sai. |
| ITBI / transações | 🔴 Não ingerido | Previsto para F1. | — |
| IPTU | 🔴 Não ingerido | Previsto para F1. | — |
| Coordenadas precisas de imóvel cadastral | 🔴 Não ingerido | Previsto para F1. | — |
| Dados pessoais de contribuintes | 🔴 Não ingerido | Previsto para F1+. | — |

**Dados que entram hoje** são apenas anúncios públicos (OLX) com PII residual do anunciante (telefone, email, CRECI, CPF/CNPJ) — esses são **strippados antes do INSERT no banco e antes da chamada ao LLM** (`apps/scraper/src/lib/sanitize.ts`). Sanitização é regex-based e idempotente.

**Implicação para a auditoria**: o requisito Princípio 7 está atendido na arquitetura (toda integração externa é sobre dados públicos), exceto pela violação documentada **#10 (Google Maps)** acima — mesmo sobre dados públicos a lista negra do roadmap proíbe Google Maps explicitamente.

---

## 8. Observações pré-Fase 2 (achados intermediários, ainda não classificados)

Inventariadas durante a leitura; cada item será requalificado nas fases 2/3 com severidade e fix proposto.

1. **Google Maps Geocoding ainda referenciado e usado** em `apps/scraper/src/lib/geocode.ts` e listado como env opcional em `apps/scraper/src/lib/env.ts:28` (`GOOGLE_MAPS_API_KEY: z.string().optional()`). Importado por `apps/scraper/src/sources/olx.ts:13` e chamado em linha 253. **Viola Lista negra (§ROADMAP.md L165-172)** e a "pendência técnica" declarada (`L204-209`).

2. **`raw_payload` em `staging.anuncio_pendente`** (`persist.ts:25`) recebe o objeto `anuncio` **antes** da sanitização. A sanitização roda apenas para popular o campo `descricao_texto`, mas o objeto inteiro (que contém `descricaoTexto` cru) é serializado em `raw_payload` como `jsonb`. Resultado: PII (telefone, email, CRECI) **persiste** no banco apesar do esforço de sanitização. Arquivo: `apps/scraper/src/lib/persist.ts:14-25`.

3. **Rate limiter de `/api/geocode` lê `x-forwarded-for` sem validar proxy** (`apps/web/src/app/api/geocode/route.ts:31-38`). Em deploy Vercel isso é OK (Vercel reescreve), mas em qualquer outro setup um cliente pode forjar `XFF` para evitar o limit. Documentar como hardening Vercel-only ou normalizar.

4. **Token bucket em memória não escala** (`apps/web/src/lib/rate-limit.ts:7-10`) — TODO já no código. Em produção horizontal, cada instância tem seu próprio bucket: o ataque se multiplica. OK no MVP single-instance.

5. **`/dev/map` exposta em produção**: não há gating por `NODE_ENV` ou flag de feature. Página vaza a estrutura da cascata e atributos do geocoder via `attempts[]` no response do `/api/geocode` (`route.ts:79-91`) — útil para diagnosticar disponibilidade de cada provider e enumerar a stack interna.

6. **`drainCascadeAttempts` global mutável** (`apps/web/src/lib/geocoder.ts:13-14`): array compartilhado entre todas as requisições do servidor. Em concorrência, cliente A pode receber `attempts` gerados por requisição do cliente B. Race condition trivial; não viola sigilo de PII (apenas nome de provider e outcome), mas é correção barata.

7. **`extractListingLinks` aceita o mesmo regex que valida ID** (`apps/scraper/src/sources/olx.ts:51`) — um anúncio com URL maliciosamente formatada poderia escapar a validação. Risco operacional baixo (Crawlee dentro do mesmo host).

8. **`extract-attributes.ts:208` chama `persistExtracao(row.anuncio_id, attrs, attrs)`** — passa `attrs` duas vezes (`raw` é literalmente o mesmo objeto que `attrs`). O campo `raw_json` na intermediate é o output **já parseado**, sem o JSON cru do Claude. Se o objetivo era preservar a resposta raw para auditoria, está quebrado. Não é vuln, mas é integridade de cadeia de custódia degradada.

9. **`anuncio.dataPublicacao` / `dataAtualizacao`** nunca são preenchidas pelo parser OLX (`olx.ts` retorna sem elas), mas o schema as define como `z.coerce.date().optional()`. Funcional, não-vuln.

10. **MapLibre carregado em SSR-safe via `next/dynamic({ssr:false})`** (`page.tsx:13`). Bom.

11. **Nenhum source map config explícito no `next.config.ts`**: Next.js 15 default é `productionBrowserSourceMaps: false` — OK por padrão.

12. **Cookies do Supabase via `@supabase/ssr`**: a biblioteca define `httpOnly` e `secure` apenas se explicitamente passado em `CookieOptions`. O wrapper em `supabase-server.ts:20-24` propaga as options vindas do callback do supabase — assumir que default é seguro requer revisão na Fase 3.

13. **Nenhum pacote `husky`/`lint-staged`** detectado em `package.json` — pre-commit hooks ausentes.

14. **Nenhum gate `lefthook`/`commitlint`** apesar do CONTRIBUTING.md mencionar Conventional Commits.

15. **`ml.predicao.input_json`** (jsonb) armazena o input cru do `/api/predict`. No MVP esse endpoint não existe ainda, mas a estrutura está pronta para receber atributos + coordenadas precisas. Em produção futura, **deve ter RLS**.

16. **`mart.dim_bairro` sem `enable row level security`** — verificar advisors do Supabase na Fase 4.

17. **`prompt_hash` armazenado em `intermediate.anuncio_atributos_extraidos`** (`extract-attributes.ts:67`) é SHA-256 do system prompt — bom para auditoria reprodutível.

18. **Anthropic API key via env, sanitização aplicada antes de mandar texto**: design correto. O texto enviado é a *descrição pública* do anúncio depois da limpeza de PII. Mas: o Anthropic Privacy Policy permite uso de `messages` para abuso/safety detection — para o MVP é aceitável (dado público), em F2.5 migra para Llama local conforme roadmap.

---

## 9. Diagrama de fluxo de dados (Mermaid)

```mermaid
flowchart LR
    subgraph EXT["Fontes externas (públicas)"]
        OLX[("www.olx.com.br<br/>HTML público")]
    end

    subgraph LOCAL["Máquina do Felipe (CLI)"]
        SC[apps/scraper<br/>Playwright + Crawlee]
        SAN["sanitize.ts<br/>regex PII strip"]
        FP[fingerprint sha256]
    end

    subgraph SUPA["Supabase Cloud (sa-east-1?)"]
        STG[(staging.anuncio_pendente<br/>+ raw_payload jsonb)]
        INT[(intermediate.anuncio_atributos_extraidos)]
        MART[(mart.fct_anuncio)]
        AUD[(audit.curadoria_log<br/>WORM)]
        STO[/Storage bucket evidencias<br/>JPEG full-page/]
        AUTH{{Auth + Cookies}}
    end

    subgraph EXTAPI["APIs externas — soberania"]
        GMAPS[("maps.googleapis.com<br/>VIOLA Princípio 7")]:::critical
        ANT[("api.anthropic.com<br/>Claude Sonnet 4.5")]:::caution
        MT[("api.maptiler.com<br/>tiles + geocoding")]:::caution
        VC[("viacep.com.br")]:::ok
        BA[("brasilapi.com.br")]:::ok
        NM[("nominatim.openstreetmap.org")]:::ok
    end

    subgraph WEB["apps/web — Next.js 15 (Vercel)"]
        ROUTE["POST /api/geocode<br/>+ Zod + token bucket"]
        DEVPG["GET /dev/map<br/>(sem gating)"]
        SSR["SSR / RSC<br/>@supabase/ssr"]
        BROWSER[Browser do usuário]
    end

    OLX -->|HTML pages| SC
    SC -->|Coordenadas?| GMAPS
    GMAPS -. coords + confianca .-> SC
    SC --> SAN
    SAN --> FP
    FP -->|UPSERT inclui raw_payload<br/>NÃO sanitizado| STG
    SC -->|JPEG| STO
    SC -->|UPDATE tipologia/elevador| STG
    STG -->|descricao já sanitizada| ANT
    ANT -->|JSON atributos| INT

    BROWSER -->|cookies| WEB
    WEB --> AUTH
    BROWSER --> ROUTE
    ROUTE --> VC
    ROUTE --> BA
    ROUTE --> NM
    ROUTE --> MT
    BROWSER -->|tile + style.json| MT
    SSR --> STG
    SSR --> MART
    SSR --> AUD

    classDef critical fill:#fee,stroke:#c00,stroke-width:3px,color:#900
    classDef caution fill:#ffe,stroke:#cc0
    classDef ok fill:#efe,stroke:#0a0
```

---

## 10. Status da Fase 1

✅ **Concluída.**

Saída entregue:
- Inventário 100% — todos os 53 arquivos versionados foram lidos integralmente.
- Stack detalhada com versões exatas.
- Configs sensíveis lidos.
- Mapa de pontos de entrada (1 rota API + 1 page + CLI runners).
- 12 integrações externas catalogadas, com 1 **violação crítica de soberania já confirmada** (Google Maps no scraper).
- Diagrama Mermaid do fluxo de dados.
- 18 observações intermediárias para reprocessar nas fases seguintes.

Próximo passo: **Fase 2 — Auditoria de Soberania de Dados**, com classificação Critical/High/Medium/Low por chamada externa e mitigação proposta.

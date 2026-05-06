# OMI-AJU MVP

> Observatório do Mercado Imobiliário de Aracaju — base de ofertas validada, georreferenciada e com evidência forense, pronta para receber cruzamento cadastral municipal.

[![CI](https://github.com/felipeguimares/omi-aju-mvp/actions/workflows/security.yml/badge.svg)](https://github.com/felipeguimares/omi-aju-mvp/actions/workflows/security.yml)
[![Next.js](https://img.shields.io/badge/Next.js-15.5-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%2017-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

---

## TL;DR

Um operador da SEMFAZ-AJU faz **60 avaliações imobiliárias por dia, manualmente** (~14.400/ano). Este projeto entrega a peça que falta para automatizar isso: **uma base de ofertas validada semanticamente por LLM, georreferenciada, com cadeia de custódia (screenshot full-page) e auditável ponto a ponto**.

Stack: **Next.js 15 + Supabase + PostGIS + Anthropic Claude + XGBoost + SHAP**. Monorepo `pnpm`. Migração MVP → produção é **zero-reescrita** por design (interfaces de provider em todas as integrações externas).

## Por que olhar este repo

Três coisas que talvez você não veja em outros portfolios técnicos:

**1. Soberania de dados como princípio de arquitetura.** O projeto trata dados governamentais. A regra é zero exfiltração para serviços externos. Isso aparece em decisões concretas: `CascadeGeocoder` com 4 providers ao invés de Google Maps, MapTiler com DPA BR ao invés de Mapbox, Anthropic só sobre dados públicos sanitizados (com plano de migração para Llama self-hosted em F2.5), CI gate que falha builds que reintroduzam SDKs com telemetria automática.

**2. Auditoria de segurança end-to-end documentada.** Antes de tornar o repo público, fiz uma auditoria completa em 7 fases (recon, soberania, AppSec, Supabase, mobile N/A, fixes, hardening preventivo) — todos os artefatos estão em `AUDIT_*.md`. Resultados verificáveis no histórico:

   - 9 Critical fixed (Google Maps removido, LGPD restaurada, 4 SECURITY DEFINER bypass de RLS, 2 CVE de Next 15.0.2 RCE 10.0)
   - 137 anúncios em produção remediados (PII backfill em 4 iterações de regex anti-scraping)
   - 26 advisories `pnpm audit` → 0
   - Supabase advisors `security_definer_view`: 4 → 0
   - CI security workflow com 6 gates (gitleaks, semgrep, pnpm audit, license-checker, sovereignty princípio 7, typecheck+tests)

**3. LGPD por construção, não por checklist.** Anonimização na ingestão (regex v4 cobre técnicas anti-scraping observadas em produção tipo `(79) 9.9 9 1 6-0 2 3 1`), `raw_payload` sanitizado antes do INSERT, RLS habilitado em todas as tabelas com policy explícita, view pública sem `inscricao_imobiliaria`, audit log WORM com RULES no Postgres.

## Stack técnica

| Camada | Tecnologia | Por quê |
|---|---|---|
| Front (curadoria + demo) | Next.js 15.5 + TypeScript 5.6 strict + Tailwind + shadcn/ui | App Router, RSC, server actions |
| Mapa | MapLibre GL 4.7 + tiles MapTiler (DPA BR) | Open source; sem lock-in Mapbox |
| Banco | Supabase (Postgres 17 + PostGIS + Auth + Storage) | RLS nativo; sa-east-1; migration zero-reescrita p/ self-hosted |
| Scraper | Playwright 1.48 + Crawlee 3.11 | Headless robusto; respeita robots.txt; rate-limit 1 req/3s |
| LLM extractor | Anthropic Claude Sonnet 4.5 com structured output JSON validado por Zod | Schema-locked, sem prompt injection escapável |
| AVM (planejado S3) | Python + XGBoost + SHAP | Métricas IAAO (COD/PRD/PRB) |
| Validação | Zod 3.23 em todos os pontos de entrada | Sem `req.body` solto |
| CI/CD | GitHub Actions com 6 gates de segurança | Falha build se Princípio 7 for violado |
| Deploy | Vercel (hobby) + Supabase (sa-east-1) → migração F1 para infra do órgão | |

## Estrutura do monorepo

```
omi-aju-mvp/
├── apps/
│   ├── web/         # Next.js 15 — UI de curadoria + demo pública
│   ├── scraper/     # Playwright + Crawlee — coletores OLX/ZAP
│   └── ml/          # Python — treino XGBoost + métricas IAAO (S3)
├── packages/
│   ├── db/          # Migrações SQL Supabase + tipos gerados
│   └── shared/      # Schemas Zod compartilhados (Anuncio, Atributos, Predicao)
│                    # + interfaces MapProvider/Geocoder (swap sem refactor)
├── docs/            # ROADMAP.md (com Princípio 7 — zero exfiltração)
├── AUDIT_*.md       # Artefatos da auditoria de segurança end-to-end
├── SECURITY.md      # Disclosure flow + manual gates pré-deploy
└── .github/
    └── workflows/
        └── security.yml  # 6 gates de CI (incluindo guard de Princípio 7)
```

## Decisões de arquitetura que valem reparar

- **`packages/shared/providers/map/`** — interface `MapProvider` + `CascadeGeocoder` com fallback ViaCEP → BrasilAPI → Nominatim → MapTiler. O scraper e o front consomem a mesma interface; trocar provider em F1 (self-hosted) é trocar uma fábrica.
- **`apps/scraper/src/lib/sanitize.ts`** — regex v4 PII com 20 testes de regressão incluindo fixtures verbatim de produção. Cobre telefone com dígitos espaçados, CRECI com UF/PF/PJ, CPF/CNPJ formatado e não-formatado.
- **`packages/db/sql/`** — 11 migrations idempotentes. `0007_security_hardening.sql` documenta todo o hardening pós-auditoria; `0008..0011` são o backfill iterativo de PII com função `audit.sanitize_pii(text)` no Postgres + audit log via `audit.curadoria_log`.
- **`apps/web/src/lib/rate-limit.ts`** — token bucket em memória, identificação por XFF normalizado. TODO migrar para Upstash em F0 quando volume crescer.
- **`apps/scraper/src/lib/persist.ts`** — sanitização do `raw_payload` no storage (não só do campo `descricao_texto`) para garantir minimização da LGPD.

## Setup local

Pré-requisitos: Node 20+, pnpm 9+, Python 3.11+ (apenas para `apps/ml`).

```bash
pnpm install
cp .env.example .env.local
# preencher SUPABASE_*, ANTHROPIC_API_KEY, MAPTILER_*

pnpm db:push          # aplica schema no Supabase
pnpm db:types         # gera tipos TS

pnpm dev              # UI em http://localhost:3000
pnpm scrape:olx       # coleta batch
pnpm extract          # LLM extractor → atributos canônicos
```

## Roadmap (resumido)

| Sprint | Entregável | Status |
|---|---|---|
| S1 | Coleta operacional, schema, screenshots | ✅ |
| S2 | UI de curadoria + LLM extractor + 50 anúncios curados | 🔄 |
| S3 | XGBoost + SHAP + `/api/predict` + tela `/avaliar` | ⏳ |
| S4 | Demo pública + reunião SEMFAZ | ⏳ |
| F1 | Pós-ingresso: cadastro municipal + migração para infra do órgão | 📋 |
| F2.5 | Anthropic → Llama self-hosted (zero data egress) | 📋 |

Versão completa em [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Compliance e disclaimer

Projeto pessoal, não-comercial, técnico-acadêmico. Sem vínculo formal com a SEMFAZ-AJU. Coleta respeita `robots.txt`, volume baixo (≤ 500 anúncios), rate-limit conservador, anonimização imediata na ingestão. Base legal LGPD: art. 7º, IX (interesse legítimo para estudo) e art. 7º, VI (exercício regular de direito).

Solicitações de remoção: [felipeguimares.dev@gmail.com](mailto:felipeguimares.dev@gmail.com).

## Licença

MIT — ver [LICENSE](LICENSE).

---

**Felipe Guimarães** — desenvolvedor de software, SaaS e mobile (iOS/Swift, Android/Compose, Next.js).
[felipeguimares.dev@gmail.com](mailto:felipeguimares.dev@gmail.com)

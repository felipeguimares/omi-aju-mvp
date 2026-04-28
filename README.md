# OMI-AJU MVP — Observatório do Mercado Imobiliário de Aracaju

> **Tese:** construir a base intermediária de ofertas que o operador SEMFAZ descreveu — coletada, validada e georreferenciada — pronta para receber o cruzamento cadastral. Quando o cadastro chegar, as 60 avaliações manuais por dia viram instantâneas.
>
> **Status:** em desenvolvimento (S1 — coleta + schema). Demo prevista para `omi-aju.vercel.app`.

## Por que existe

A SEMFAZ-AJU mantém o OMI-AJU 1.0 (regressão linear + flexmix em R, ~7.770 obs.). O operador atual faz **60 avaliações imobiliárias/dia manualmente** (~14.400/ano). Este MVP entrega a peça que falta para automatizar isso: **uma base de ofertas validada semanticamente, georreferenciada e com evidência forense, pronta para cruzar com o cadastro municipal**.

A stack do MVP (Next.js + Supabase + Claude API + XGBoost + SHAP) é a fatia mínima da arquitetura de produção descrita em `decisao_stack_omi_aju_2.0.md`. Migração MVP → produção é zero-reescrita.

## Escopo do MVP

- **Bairro:** Atalaia (Aracaju-SE)
- **Tipologias canônicas** (definidas pelo operador SEMFAZ): `terreno | casa | apartamento | loja | sala | galpao | outros`
- **Variáveis críticas pedidas explicitamente:** frente do imóvel, `tem_elevador` (obrigatório p/ apartamento), `em_condominio` (dicotômica 0/1, obrigatório p/ casa e terreno).
- **Evidência:** link + screenshot full-page de cada anúncio (anúncios são removidos com o tempo).
- **Fonte:** ofertas dos portais OLX e ZAP (≤ 500 anúncios totais, não-comercial).
- **Saída:** demo web com mapa, ficha de imóvel com SHAP, endpoint `/api/predict` (substituto das 60 avaliações/dia), métricas IAAO (COD/PRD/PRB).

## Stack

| Camada | Tecnologia |
|---|---|
| Front (curadoria + demo) | Next.js 15 + TypeScript + Tailwind + shadcn/ui |
| Mapa | MapLibre GL + tiles MapTiler (free tier) |
| Banco | Supabase (Postgres 15 + PostGIS + Auth + Realtime) |
| Scraper | Playwright + Crawlee (TypeScript) |
| LLM extractor | Anthropic Claude Sonnet 4.5 (structured output JSON) |
| AVM | Python + XGBoost + SHAP (notebook + script) |
| Deploy | Vercel (hobby) + Supabase (free) |

## Estrutura do monorepo

```
omi-aju-mvp/
├── apps/
│   ├── web/         # Next.js 15 — UI de curadoria + demo pública
│   ├── scraper/     # Playwright + Crawlee — coletores OLX/ZAP
│   └── ml/          # Python — treino XGBoost + métricas IAAO
├── packages/
│   ├── db/          # Migrações SQL Supabase + tipos gerados
│   └── shared/      # Tipos Zod compartilhados (Anuncio, Atributos, Predicao)
├── docs/            # Decisões de arquitetura e ADRs
└── .github/         # Workflows CI
```

## Setup local

Pré-requisitos: Node 20+, pnpm 9+, Python 3.11+ (apenas para `apps/ml`).

```bash
# 1. Instalar dependências
pnpm install

# 2. Configurar env
cp .env.example .env.local
# preencher SUPABASE_*, ANTHROPIC_API_KEY, MAPTILER_KEY

# 3. Subir schema no Supabase
pnpm db:push

# 4. Gerar tipos TS a partir do schema
pnpm db:types

# 5. Rodar a UI de curadoria
pnpm dev
# abre em http://localhost:3000

# 6. Coletar anúncios (executar manualmente, batch noturno)
pnpm scrape:olx
pnpm scrape:zap

# 7. Treinar AVM (requer Python)
cd apps/ml && uv sync && uv run python train.py
```

## Disclaimer jurídico

Este é um **projeto pessoal, não-comercial, de natureza técnico-acadêmica**, conduzido por Felipe Guimarães em estudo independente. **Não há vínculo formal com a SEMFAZ-AJU**.

Coleta de dados:
- Respeita `robots.txt` de todos os portais alvo;
- Volume baixo (≤ 500 anúncios totais) e não-recorrente após o MVP;
- Rate-limit de 1 requisição a cada 3 segundos por host;
- **Anonimização imediata na ingestão**: telefone, e-mail, nome do anunciante e foto pessoal são strippados antes do INSERT no banco;
- Base legal LGPD: art. 7º, IX (interesse legítimo para estudo) e art. 7º, VI (exercício regular de direito).

Em caso de solicitação de remoção por qualquer parte interessada, contatar `felipeguimares.dev@gmail.com`.

## Licença

MIT — ver `LICENSE`.

## Roadmap

Versão completa em `docs/ROADMAP.md`. Resumo:

| Semana | Entregável |
|---|---|
| S1 | Coleta operacional: schema aplicado, ≥ 80 anúncios em `staging`, screenshots no bucket |
| S2 | LLM extractor + validação semântica + UI de curadoria; ≥ 50 anúncios curados |
| S3 | XGBoost + SHAP + endpoint `/api/predict` + tela `/avaliar` em tempo real |
| S4 | Demo pública + one-pager PDF + reunião SEMFAZ agendada |
| S5 (buffer) | Ensaio + plano B + contatos paralelos |

## Contato

**Felipe Guimarães** — felipeguimares.dev@gmail.com

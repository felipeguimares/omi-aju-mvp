# Roadmap — OMI-AJU MVP

> Versão final do roadmap após áudios do operador SEMFAZ (26-27/abr/2026).
> Contexto institucional, justificativa de stack e visão de produção:
> ver `decisao_stack_omi_aju_2.0.md` (raiz do diretório SEMFAZ).

## Tese

> **Construímos a base intermediária de ofertas que o operador descreveu —
> coletada, validada e georreferenciada — pronta para receber o cruzamento
> cadastral. Quando o cadastro chegar, as 60 avaliações/dia viram instantâneas.**

## Princípios

1. **Coleta + validação semântica é a fundação.** AVM e demo são consequência.
2. **Tipologias canônicas são lei**: `terreno | casa | apartamento | loja | sala | galpao | outros`.
3. **Toda evidência é forense**: link + screenshot full-page, anúncios são removidos.
4. **`inscricao_imobiliaria` é cidadã de primeira classe** desde o dia 1, mesmo vazia — slot reservado para o cruzamento cadastral.
5. **Sem cadastro, atributos depreciativos ficam `null`** — não inventamos.
6. **Migração para produção é zero-reescrita**: mesmo schema, mesmas features, mesmo modelo.

## Estado atual (semana 0)

- [x] Documento de arquitetura completo (`decisao_stack_omi_aju_2.0.md`).
- [x] Monorepo `omi-aju-mvp` scaffolded (apps/web, apps/scraper, apps/ml, packages/db, packages/shared).
- [x] Schema SQL inicial + migrations 0001-0004 (Supabase + PostGIS + storage bucket).
- [x] Zod schemas com tipologia canônica, validação semântica condicional, atributos extraídos.
- [x] Scaffold do scraper OLX com PII sanitization, geocoding, screenshot e fingerprint.
- [x] Stub do extractor LLM com prompt JSON-mode e instruções condicionais.
- [ ] Setup local validado (`pnpm install` + `pnpm dev`).

## Roadmap MVP

### S1 — Coleta operacional (fundação)

**Objetivo:** ter dados reais coletados, georreferenciados e com evidência forense.

- [ ] Validar `pnpm install` e `pnpm dev` no monorepo local.
- [ ] Criar projeto Supabase free tier; aplicar migrations 0001→0004.
- [ ] Provisionar bucket `evidencias` no Supabase Storage.
- [ ] Configurar `.env.local` com keys reais (Supabase + Anthropic + Google Maps + MapTiler).
- [ ] Validar selectors da OLX inspecionando a página ao vivo (selectors do scaffold são placeholders).
- [ ] Rodar `pnpm scrape:olx` e ter ≥ 80 anúncios em `staging.anuncio_pendente`.
- [ ] Validar que screenshots foram para o bucket; gerar 3 signed URLs e abrir no navegador.
- [ ] Verificar % de anúncios com `confianca_geocoding ≥ 0.6`.
- [ ] Verificar % de tipologia mapeada vs `outros`.

**DoD**: `SELECT count(*), tipologia, status_validacao FROM staging.anuncio_pendente GROUP BY 1,2` retorna dados representativos.

### S2 — Validação + LLM extractor + Curadoria

**Objetivo:** transformar anúncios brutos em dados validados, prontos para modelo.

- [ ] Rodar `pnpm extract` (extrator LLM) sobre os anúncios coletados.
- [ ] Validar % de anúncios reclassificados de `outros` para tipologia canônica.
- [ ] Construir UI de curadoria: rota `/curadoria` com fila priorizada e `/curadoria/[id]` em 3 colunas.
- [ ] Componente de mapa MapLibre com pin do anúncio + bbox de Atalaia.
- [ ] Componente de exibição de screenshot via signed URL.
- [ ] Atalhos de teclado A/R/C/Espaço.
- [ ] INSERT em `audit.curadoria_log` ao aprovar/recusar.
- [ ] Promoção `staging` → `mart.fct_anuncio` ao aprovar.
- [ ] Felipe cura ≥ 50 anúncios (1 sessão de ~1.5h).

**DoD**: dashboard `/metricas` mostra % aprovação ≥ 70%, F1 do extrator ≥ 0,75 nos campos críticos (`tipologia`, `tem_elevador`, `em_condominio`).

### S3 — AVM v0 + endpoint `/api/predict`

**Objetivo:** entregar a peça que substitui as 60 avaliações/dia.

- [ ] Notebook `apps/ml/train.ipynb` carregando `mart.fct_anuncio` via supabase-py ou export CSV.
- [ ] Treino XGBoost com cross-validation espacial (5-fold por h3).
- [ ] Cálculo de COD/PRD/PRB sobre hold-out.
- [ ] SHAP global + SHAP local.
- [ ] Serialização do modelo em `apps/ml/models/avm-mvp-v0.json`.
- [ ] Persistir `ml.modelo_versao` com métricas.
- [ ] Endpoint `POST /api/predict` no Next.js que carrega o modelo via WASM (xgboost-js) ou chama edge function Python.
- [ ] Tela `/avaliar` com formulário (tipologia, área, dorm, vista, frente, etc.) + chamada ao endpoint.
- [ ] Tela `/imovel/[id]` mostrando ficha + SHAP + estimativa.

**DoD**: Felipe digita atributos de um imóvel novo e recebe estimativa em < 1 segundo. Endpoint testado manualmente com 5 imóveis-cenário.

### S4 — Demo pública + one-pager + ensaio

**Objetivo:** preparar a apresentação à SEMFAZ.

- [ ] Landing `/` com headline "60 avaliações/dia × 240 dias = 14.400/ano. Aqui está a fundação que automatiza isso."
- [ ] `/mapa/atalaia` com pontos de oferta + popups com SHAP top-3 ao clicar.
- [ ] `/metricas` com COD/PRD/PRB, F1 do extrator, % de "outros", % validado.
- [ ] `/metodologia` com diagrama da arquitetura.
- [ ] `/sobre` com disclaimer LGPD.
- [ ] Deploy Vercel com domínio definitivo (`omi-aju.vercel.app` ou domínio próprio).
- [ ] One-pager PDF de 4 páginas (`docs/one-pager.pdf` gerado via Pandoc).
- [ ] Repositório GitHub com README atualizado, CONTRIBUTING, CODE_OF_CONDUCT (boa imagem).
- [ ] Reunião com contato SEMFAZ agendada.

**DoD**: abrir a URL pública num celular alheio em 4G e demo carregar em ≤ 2s. One-pager mandado por email para o contato.

### S5 — Buffer e ensaio

- [ ] Apresentação ensaiada 3x em voz alta cronometrada.
- [ ] Lista de 10 perguntas previstas + respostas decoradas.
- [ ] Vídeo screencast da demo (plano B se a internet falhar na reunião).
- [ ] Cultivar contatos paralelos (UFS Jonas Santos, Coord. Geoinformações, IBAPE-SE).
- [ ] Revisar disclaimer jurídico LGPD com leitor crítico.

## Pós-ingresso (F0–F5 — produção dentro do órgão)

> Detalhamento completo: `decisao_stack_omi_aju_2.0.md` seção 5.

- **F0 — Diagnóstico** (4 sem): mapear ativos atuais, baseline de dados, gap analysis.
- **F1 — Pipeline ITBI/Cadastro** (6 sem): ingestão das duas bases que ele mencionou; cruzamento `inscricao_imobiliaria` ↔ ofertas; validação semântica em volume.
- **F2 — Coleta de oferta + curadoria** (10 sem): convênio OLX/Fipe ou scraping em volume; UI de curadoria com bolsistas UFS.
- **F2.5 — NLP em volume** (2 sem paralelo): migrar Claude API → Llama 3.1 local para conformidade LGPD.
- **F3 — AVM v1 (piloto restrito)** (8 sem): NBR Grau II, gates IAAO, piloto em 3 bairros.
- **F4 — Portal & dashboards** (8 sem): MapLibre/Kepler para cidadão, Metabase para gestão.
- **F5 — Operação contínua**: MLOps, governança, atualização anual da PGV, eliminação completa das 60 avaliações/dia.

## Métricas de sucesso (MVP)

| Métrica | Meta |
|---|---|
| Anúncios coletados (Atalaia) | ≥ 150 |
| % com geocoding confiável (≥ 0.6) | ≥ 80% |
| % com screenshot persistido | 100% |
| % de tipologia mapeada (não-outros) | ≥ 85% |
| F1 do LLM (`tem_elevador`, `em_condominio`, `vista`) | ≥ 0,75 |
| Anúncios curados | ≥ 50 |
| % aprovação na curadoria | ≥ 70% |
| Latência do `/api/predict` | ≤ 1s |
| Uptime durante a reunião | 100% |

## Pendências técnicas

- [ ] **Migrar scraper de OLX para usar `CascadeGeocoder` do `packages/shared`** —
  eliminar geocoding inline em `apps/scraper/src/lib/geocode.ts` (que ainda
  referencia Google Maps) e unificar fallback (ViaCEP → BrasilAPI → Nominatim
  → MapTiler). Estimativa: 2h. Bloqueia o DoD de soberania
  (`grep googleapis|GOOGLE_MAPS` zero matches) descrito em
  `docs/prompts/S1-map-and-geocoding-providers.md`.

## Pendências de informação (perguntar ao operador SEMFAZ)

1. Quais são exatamente as **"duas outras bases"** mencionadas no áudio 3? (provavelmente ITBI + Cadastro Imobiliário Municipal — confirmar se há terceira como cartórios/CRECI/ADEMI).
2. **Padrão da inscrição imobiliária** (setor-quadra-lote-unidade?) e existência de API de geocoding cadastral reverso.
3. **Vazão diária** estimada de anúncios novos em Aracaju para dimensionar a curadoria em produção.
4. **Quem opera** a curadoria diária no piloto F2: bolsistas UFS, contrato por tarefa, ou cargo interno?
5. **Modalidade de ingresso preferida**: Termo de Cooperação UFS, contrato por escopo, ou cargo comissionado?

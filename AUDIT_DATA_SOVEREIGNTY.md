# AUDIT_DATA_SOVEREIGNTY.md — Fase 2: Soberania de Dados

> Régua: **Princípio 7 do `docs/ROADMAP.md`** — Zero exfiltração de dados governamentais.
> Lista negra: Google Maps Platform, GA, GTM, Firebase Analytics, Sentry SaaS, LogRocket, FullStory, Hotjar, Mapbox sem DPA BR, Vercel Analytics sobre rotas governamentais, qualquer SDK com telemetria automática sem opt-out documentado.
> Estado dos dados governamentais hoje: **NÃO ingeridos ainda** (cadastro/ITBI/IPTU/inscrição entram apenas em F1 pós-ingresso).
> Esta auditoria considera o critério **mais estrito**: cada chamada externa é avaliada como se já houvesse dado governamental no sistema.

Critérios de severidade:
- **Critical** — viola lista negra OU envia dados governamentais a serviço sem DPA/data residency BR.
- **High** — pode vazar dados governamentais por configuração padrão (ex.: telemetria ligada por default; service expand de payload).
- **Medium** — sobre dado público, mas falta camada de abstração / DPA / log de auditoria.
- **Low** — dado público, com mitigação razoável já em vigor; backlog de hardening.
- **Info** — neutro / fora de escopo do princípio.

---

## 0. Resumo executivo

| Severidade | Qtd. |
|---|---|
| Critical | **2** |
| High | **2** |
| Medium | **3** |
| Low | **5** |
| Info | **2** |

> **Decisão**: as duas Critical (S-001 e S-002) são corrigidas nesta auditoria (Fase 6).
> As High passam para a mesma Fase 6 quando o patch puder ser bundled sem refactor.
> Medium/Low entram em `AUDIT_BACKLOG.md`.

---

## 1. Tabela mestra Caller → Destination → Payload → Risk → Mitigation

| ID | Caller (arquivo:linha) | Destination | Endpoint / método | Payload exato | Categoria do dado | Severidade | Mitigação |
|---|---|---|---|---|---|---|---|
| **S-001** | `apps/scraper/src/lib/geocode.ts:25-33` (chamado em `apps/scraper/src/sources/olx.ts:253`) | `maps.googleapis.com` | `GET /maps/api/geocode/json?address=…&key=…&region=br&language=pt-BR` | `address = "${enderecoBruto}"` (bairro+cidade do anúncio público) + `key=GOOGLE_MAPS_API_KEY` | Atualmente **público** (apenas anúncio OLX). Em produção F1+ esse mesmo caminho receberia `endereco_bruto` derivado do **cadastro municipal** → exfiltração de coordenadas vinculadas a contribuinte. | **Critical** | **REMOVER** o módulo. Roteamento via `CascadeGeocoder` do `packages/shared/providers` (já implementado e testado). Excluir `GOOGLE_MAPS_API_KEY` do `env.ts` para impedir retorno acidental. |
| **S-002** | `apps/web/src/app/dev/map/page.tsx` (linhas 13-208) — exposição do diagnóstico do geocoder | Browser → `/api/geocode` (que então chama MapTiler/Nominatim/etc.) | `POST /api/geocode` body `{type:'forward'\|'reverse', query, coords}` | Texto do usuário + `attempts[]` no response (revela ordem da cascata, providers, outcomes) | Diagnóstico interno; vaza topologia e disponibilidade de cada provider. Em produção, atrai abuso (forçar fall-through para drenar quota MapTiler) e enumera infraestrutura. | **Critical** | **Gating por env**: `if (process.env.NEXT_PUBLIC_ENABLE_DEV_PAGES !== 'true') return notFound()`. Remover `attempts` do response em produção (`/api/geocode` envia apenas em `NODE_ENV !== 'production'`). |
| **S-003** | `apps/scraper/src/runners/extract-attributes.ts:103-113` | `api.anthropic.com` | `POST /v1/messages` (Claude Sonnet 4.5) | `system_prompt` (estático) + `user.content` contendo `descricao_texto` **já sanitizada** (regex PII removida) | Hoje **público** (descrição OLX). Em F1+ um anúncio cruzado com cadastro poderia ter contexto governamental no prompt — proibido pelo roadmap (F2.5 migra para Llama local). | **High** | (1) Já existe sanitização — manter e adicionar **teste de regressão** garantindo que `sanitizeDescricao` é idempotente e cobre os 7 padrões (ver §3). (2) Adicionar **camada de abstração `LLMProvider`** em `packages/shared/providers/llm/` antes de F2 (já mencionado no roadmap mas não implementado). (3) Documentar e desativar header `anthropic-beta: prompt-caching` se vier a ser usado — caching no provedor mantém payload em retenção. (4) Garantir que `raw_json` salvo em `intermediate.anuncio_atributos_extraidos` **não** salva o prompt — confirmado: salva apenas o output parseado. |
| **S-004** | `apps/web/src/app/api/geocode/route.ts:67-91` (cliente: `apps/web/src/components/map/useMapProvider.ts:25` + `apps/web/src/app/dev/map/page.tsx:54,75`) | `api.maptiler.com` | `GET /geocoding/{q}.json`, `GET /maps/streets-v2/style.json`, tiles `{z}/{x}/{y}.pbf` | Browser: `key=NEXT_PUBLIC_MAPTILER_API_KEY` + tile coords. Server: `key=MAPTILER_SERVER_KEY` + texto de busca livre. | Texto de busca livre digitado pelo usuário. **Hoje público**; em F1+ seria endereço associado a contribuinte. | **High** | (1) Confirmar **DPA com MapTiler** e data residency (BR ou EU). (2) **Restringir `NEXT_PUBLIC_MAPTILER_API_KEY` por origin** no MapTiler dashboard antes de qualquer deploy público. (3) Em F1, substituir por tile server self-hosted; a interface `MapProvider` permite swap sem refactor. (4) Não enviar dados de cadastro neste caminho — interceptar no `/api/geocode` e roteado a um `MunicipalCadastroProvider` quando ativado. |
| **S-005** | `apps/web/src/app/api/geocode/route.ts:67` → `packages/shared/providers/map/nominatim.ts:188-203` | `nominatim.openstreetmap.org` | `GET /search`, `/reverse` | Texto de busca + UA `omi-aju-mvp/0.1 (felipeguimares.dev@gmail.com)` | Texto público de busca. UA contém **email pessoal** do mantenedor — exposição de identidade individual em logs públicos. | **Medium** | (1) Trocar UA para `omi-aju-mvp/0.1 (security@felipeguimares.dev)` ou alias institucional. Email pessoal em UA de scraper público é OSINT trivial. (2) Em F1, mover para Nominatim self-hosted (`NOMINATIM_BASE_URL`) — provider já suporta. (3) Aplicar throttle 1 req/s já está implementado (`MIN_REQUEST_INTERVAL_MS = 1_000`). |
| **S-006** | `packages/shared/src/providers/map/viacep.ts:68` | `viacep.com.br` | `GET /ws/{cep}/json/` | CEP digitado pelo usuário | Público (CEP não é PII isolado pela LGPD). Hoje OK. | **Low** | Em F1+, com cadastro, **um CEP do contribuinte continua não-PII isolado** mas combinado com inscrição imobiliária identifica imóvel — então o caminho passa a ser sensível. Mitigação: cascade **não envia CEP do cadastro** — apenas dado de busca livre do usuário. Documentar invariante. |
| **S-007** | `packages/shared/src/providers/map/brasilapi.ts:72` | `brasilapi.com.br` | `GET /api/cep/v2/{cep}` | CEP | Idem S-006. | **Low** | Idem. BrasilAPI é mantida pelo NIC.br — preferível a ViaCEP. |
| **S-008** | `apps/scraper/src/runners/olx.ts:63-78` (Crawlee + Playwright) | `*.olx.com.br` | navegação HTTP/HTTPS via Chromium headless | URL + UA `OMI-AJU-Research/0.1 (felipeguimares.dev@gmail.com; non-commercial study)` + cookies do Chromium | Coleta de página pública. UA expõe email pessoal. | **Medium** | (1) Trocar UA para alias institucional (mesmo motivo de S-005). (2) Adicionar `--no-default-browser-check`, `--disable-features=Translate` à launch para evitar auto-fetch a Google. (3) Verificar `robots.txt` da OLX antes do run — Crawlee faz por default mas registrar em log. |
| **S-009** | `apps/scraper/src/lib/screenshot.ts:32-50` + Playwright auto-fetch | `img.olx.com.br`, possíveis `*.olxstatic.com.br` | requests automáticos do navegador (CSS/JS/img) | Sub-resources da página (imagens, scripts da OLX) | Público. | **Low** | Considerar bloquear domínios de tracker dentro do Playwright via `route.abort()` para `**/google-analytics.com/**`, `**/facebook.net/**`, `**/doubleclick.net/**` — evita carregar trackers da OLX que poderiam logar nosso fingerprint do Chromium. |
| **S-010** | `apps/web/src/lib/supabase-server.ts:8-31` + `apps/scraper/src/lib/supabase.ts:9-21` | `*.supabase.co` | API Postgrest + Auth + Storage | Server: cookies de sessão + queries. Scraper: chave **service-role** (bypassa RLS). | Onde os dados governamentais residirão em F1+. | **High** | (1) Confirmar **região do projeto Supabase = `sa-east-1` (São Paulo)**. Documentado como pendência (ROADMAP §"Tarefas de hardening por fase / S1-S5"). Validar via `supabase projects list` e registrar no `AUDIT_SUPABASE.md`. (2) Garantir que `SUPABASE_SERVICE_ROLE_KEY` **nunca** é prefixada com `NEXT_PUBLIC_`. Verificado: o nome correto é usado em `apps/scraper/src/lib/env.ts:19`. (3) Auditar RLS na Fase 4 — gap conhecido em `mart.dim_bairro`, `ml.modelo_versao`, `ml.predicao`. (4) Em F1+, migrar para infra do órgão (roadmap). |
| **S-011** | `apps/scraper/src/lib/persist.ts:21-25` | `*.supabase.co` (UPSERT) | `INSERT staging.anuncio_pendente` | `raw_payload: anuncio` ← **objeto cru, contém `descricaoTexto` ANTES da sanitização** | Persistência de PII residual no banco apesar do esforço de sanitização. **Não é exfiltração externa**, mas é violação direta da LGPD (princípio da minimização) e do disclaimer público do projeto que afirma "anonimização imediata na ingestão" (`README.md:87`). | **Critical (LGPD)** | Sanitizar o `anuncio` antes de serializar `raw_payload`. Substituir `raw_payload: anuncio` por `raw_payload: { ...anuncio, descricaoTexto: sanitized.text }`. **Tratar este achado como Critical** mesmo sem exfiltração externa porque a contramedida documentada falha. Será corrigido na Fase 6. |
| **S-012** | `apps/web/src/app/api/geocode/route.ts` | `*.vercel.app` (auto deploy) | logs do Vercel + headers `x-vercel-id`, `x-vercel-cache` | Headers de roteamento + corpo do request (Vercel Logs ingere body por default em Functions) | Em deploy Vercel, **logs de Functions retêm payload por 1 hora (Hobby)**; podem conter texto de busca + IP. | **Medium** | (1) Configurar `runtime: 'edge'` ou desabilitar request logging de payload no Vercel (Settings → Logs → "Don't include request body"). (2) Em F1+, NÃO deployar rotas que tocam dados governamentais no Vercel. Migrar para infra própria. (3) Auditar variáveis de ambiente no Vercel — somente envs estritamente necessárias. |
| **S-013** | Nenhum | — (busca exaustiva no `pnpm-lock.yaml`) | — | — | Telemetria SaaS embutida via dependência transitiva (Sentry, Datadog, PostHog, LogRocket, FullStory, Hotjar, Vercel Analytics, Vercel Speed Insights, Amplitude, Segment, Mixpanel, LaunchDarkly, New Relic, Honeycomb, Firebase Analytics, Google Analytics). | **Info (Limpo)** | **Confirmado zero matches** em 891 pacotes resolvidos. Adicionar gate em CI (Fase 7) para garantir que dependência futura desses SDKs falhe o build. |
| **S-014** | `apps/web/next.config.ts:11-15` | (passivo) | — | `images.remotePatterns` permite carregar de `**.olx.com.br`, `**.olxstatic.com.br`, `**.zapimoveis.com.br`. Carregamento server-side pelo Image Optimizer do Next. | Em produção, o Vercel Image Optimizer **fetch via servidor Vercel**, então passa pela Vercel network — mesmo risco de S-012 (logs). | **Low** | (1) Substituir por `loader: 'custom'` que retorna a URL crua quando em `production` + dado governamental. (2) Em F1, eliminar `next/image` desses domínios e servir tudo do bucket `evidencias` próprio. |

---

## 2. Detalhamento das Critical e High

### S-001 — Google Maps Geocoding ATIVO no scraper

**Arquivo**: `apps/scraper/src/lib/geocode.ts` (todo o arquivo)
**Importadores**: `apps/scraper/src/sources/olx.ts:13` (`import { geocode } from '../lib/geocode.js'`), chamado em `apps/scraper/src/sources/olx.ts:253`.
**Env**: `apps/scraper/src/lib/env.ts:28` (`GOOGLE_MAPS_API_KEY: z.string().optional()`).

**Por que é Critical**:
1. Lista negra explícita do roadmap (`docs/ROADMAP.md:166`): `❌ Google Maps Platform (Maps JS, Geocoding, Directions, Places) — exfiltração + custo + lock-in.`
2. O **DoD do projeto** declarado no roadmap (`docs/ROADMAP.md:208`) é literalmente `grep googleapis|GOOGLE_MAPS = zero matches`. Atualmente: **5 matches** (3 em código + 2 em docs/comentários).
3. Mesmo sobre dados públicos (descrição OLX), o caminho é o **mesmo arquivo** que receberia `endereco_bruto` do cadastro em F1. A camada de abstração existe (`@omi-aju/shared/providers`) e é justamente para trocar provider sem tocar callers — mas o scraper ainda chama o módulo legado.

**Patch (será aplicado na Fase 6)**:

1. Reescrever `apps/scraper/src/lib/geocode.ts` para usar `createDefaultGeocoder` do `@omi-aju/shared/providers`, mapeando `GeocodeResult` → `GeocodeResult` legado para preservar contrato com `apps/scraper/src/sources/olx.ts`.
2. Remover `GOOGLE_MAPS_API_KEY` de `apps/scraper/src/lib/env.ts:28`.
3. Atualizar `.env.example` (já não menciona — OK).
4. Adicionar guard em CI (Fase 7) que falha se `googleapis` aparecer em arquivo `.ts`/`.tsx`.

### S-002 — `/dev/map` exposta sem gating

**Arquivos**: `apps/web/src/app/dev/map/page.tsx`, `apps/web/src/app/api/geocode/route.ts:73,80,84,91`.

**Por que é Critical**:
1. Em deploy de produção (Vercel), `/dev/map` é acessível por qualquer um.
2. O response do `/api/geocode` inclui `attempts[]`, que enumera providers e outcome — base para reconnaissance e quota drain.

**Patch (Fase 6)**:

1. Em `apps/web/src/app/api/geocode/route.ts`: omitir `attempts` quando `process.env.NODE_ENV === 'production'` (já há um guard parcial em `geocoder.ts:22` que evita PUSH para o array, mas o response continua serializando o array vazio — comportamento OK; o que falta é a página).
2. Em `apps/web/src/app/dev/map/page.tsx`: chamar `notFound()` quando não estiver explicitamente habilitada via `process.env.NEXT_PUBLIC_ENABLE_DEV_PAGES === 'true'`.

### S-011 — `raw_payload` persiste descrição NÃO sanitizada

**Arquivo**: `apps/scraper/src/lib/persist.ts:14-25`.

**Por que é Critical (LGPD)**:
- O `raw_payload` é serializado **antes** de qualquer sanitização. O campo `descricao_texto` (que vai sanitizado) é separado, mas `raw_payload.descricaoTexto` no jsonb mantém o texto cru — incluindo telefone, e-mail, CPF, CNPJ, CRECI, WhatsApp e URLs.
- O `README.md:87` declara publicamente: `Anonimização imediata na ingestão: telefone, e-mail, nome do anunciante e foto pessoal são strippados antes do INSERT no banco`.
- A defesa documentada falha. A discrepância entre prática e disclaimer é, em si, agravante regulatório (LGPD art. 6º — princípio da transparência).

**Patch (Fase 6)**: substituir `raw_payload: anuncio` por uma versão saneada do objeto:

```ts
const sanitizedAnuncio = {
  ...anuncio,
  descricaoTexto: sanitized.text || undefined,
};
// usar sanitizedAnuncio em raw_payload e em demais campos derivados
```

### S-003 — Anthropic API com texto público (high se virar dado gov)

**Arquivo**: `apps/scraper/src/runners/extract-attributes.ts:99-113`.

**Estado**: aceitável no MVP (dado público; sanitização aplicada). **Marcação de High** pelo risco prospectivo: o módulo é o mesmo que receberia descrição enriquecida com inscrição cadastral em F1.

**Mitigação imediata (Fase 6)**:
- Adicionar **teste de regressão** sobre `sanitizeDescricao` cobrindo: telefone com/sem DDD, email, CPF, CNPJ, CRECI com/sem `:`, WhatsApp em variações, URL.
- Adicionar **assert no runner** para `process.env.OMIAJU_LLM_OK_PUBLIC_DATA === 'true'` antes de chamar Anthropic — failsafe explícito que precisa ser ativado intencionalmente. Quando F2.5 chegar, é onde o runner será desativado para Anthropic e migrar para Llama local.

### S-004 — MapTiler como dependência crítica

**Análise**: o roadmap declara MapTiler aceitável **com DPA BR**. O `.env.example` separa public key e server key — design correto.
**Mitigação**:
- Documentar (em `SECURITY.md` na Fase 7) o requisito de DPA MapTiler antes de qualquer deploy público.
- Restringir `NEXT_PUBLIC_MAPTILER_API_KEY` por allowed origins no painel MapTiler.
- Em F1+: trocar para tile server self-hosted (interface `MapProvider` é o swap point).

### S-010 — Service-role key e região Supabase

**Análise**: o `service_role` é usado **corretamente apenas em runners CLI** e nunca exposto ao browser. Verificado:
- `apps/web` usa `@supabase/ssr` com **anon key** + cookies (`apps/web/src/lib/supabase-server.ts:13`).
- `apps/scraper` usa `service-role` (correto, em runner de servidor — `apps/scraper/src/lib/supabase.ts:11`).

**Pendências**:
1. **Confirmar região = `sa-east-1`** — dependerá de inspeção do projeto Supabase pelo MCP/CLI (Fase 4).
2. **Auditar RLS** de `mart.dim_bairro`, `ml.modelo_versao`, `ml.predicao` (Fase 4).
3. **Validar setting "log queries"** desligado no Supabase Cloud (queries com PII residual em log do Postgres = exfiltração interna).

---

## 3. Sanitização de PII — verificação de cobertura

`apps/scraper/src/lib/sanitize.ts` define 7 regex:

| Padrão | Regex | Coberto | Observação |
|---|---|---|---|
| Telefone BR | `/(?:\+?55\s*)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}/g` | ✅ | Bom para fixo+celular. Edge case: número escrito por extenso ("oito-cinco-…") **não é coberto**. |
| Email | `/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g` | ✅ | OK. |
| CPF | `/\d{3}\.\d{3}\.\d{3}-\d{2}/g` | ⚠️ | **Só pega CPF formatado.** CPF como `12345678901` (11 dígitos contíguos) escapa. |
| CNPJ | `/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g` | ⚠️ | **Só formatado.** |
| CRECI | `/\bCRECI[\s:]*\d+\b/gi` | ✅ | OK. |
| WhatsApp | `/(?:whats(?:app)?\|zap\|wpp)[\s:]*[:.]?[\s]*\(?\d+\)?[\s.-]?\d+[\s.-]?\d+/gi` | ✅ | OK, mas o regex tem `?[\s]*` redundante — funcional. |
| URL | `/https?:\/\/[^\s]+/g` | ✅ | OK. Mas remove TODA URL — se a descrição tiver "veja em www.olx.com.br" (sem `http://`) escapa. Adicionar `\b(?:www\.)[^\s]+`. |

**Recomendações para Fase 6**:
1. Adicionar regex para **CPF não-formatado** (`\b\d{11}\b` com filtro de range plausível) e **CNPJ não-formatado** (`\b\d{14}\b`).
2. Adicionar regex para URLs sem protocolo (`\bwww\.\S+\b`).
3. Escrever **teste vitest** em `packages/shared/src/__tests__/sanitize.test.ts` (ou em apps/scraper) com 12-15 fixtures cobrindo edge cases.

---

## 4. Headers e config Next que afetam soberania

| Item | Estado atual | Risco | Fase |
|---|---|---|---|
| `productionBrowserSourceMaps` | default `false` (Next 15) | OK | — |
| `Strict-Transport-Security` | **ausente** | TLS downgrade | Fase 3 |
| `Content-Security-Policy` | **ausente** | exfiltração via XSS arbitrária para qualquer host | Fase 3 |
| `X-Frame-Options`/`frame-ancestors` | **ausente** | clickjacking | Fase 3 |
| `Referrer-Policy` | default browser | URLs leak via Referer | Fase 3 |
| `Permissions-Policy` | **ausente** | geolocation/cam/mic permitidas por default | Fase 3 |
| `images.remotePatterns` | restrito a olx/zap | OK | — |
| Vercel Logs payload retention | desconhecido (depende do plano) | logs com query do usuário | Fase 7 |

---

## 5. Lista negra do roadmap — verificação binária

| Banido | Encontrado? |
|---|---|
| Google Maps Platform | ❌ **SIM** (S-001) |
| Google Analytics, GTM, Firebase Analytics | ✅ Não |
| Sentry SaaS | ✅ Não |
| LogRocket | ✅ Não |
| FullStory | ✅ Não |
| Hotjar | ✅ Não |
| Mapbox sem DPA BR (`mapbox-gl`, `@mapbox/mapbox-gl`) | ✅ Não (apenas dependências utilitárias do MapLibre — sem network call para mapbox.com) |
| Vercel Analytics | ✅ Não |
| Qualquer SDK com telemetria automática (PostHog, Datadog, Amplitude, Segment, Mixpanel, LaunchDarkly, New Relic, Honeycomb) | ✅ Não |

---

## 6. Status da Fase 2

✅ **Concluída.**

Saída entregue:
- 14 chamadas / superfícies catalogadas com payload exato.
- 2 Critical, 2 High, 3 Medium, 5 Low, 2 Info.
- Patches detalhados para as Critical (S-001, S-002, S-011) e plano para High (S-003, S-004, S-010).
- Auditoria de cobertura de PII regex (3 melhorias propostas).
- Verificação binária da lista negra: **1 violação** (Google Maps).

Próximo passo: **Fase 3 — AppSec Tradicional** (gitleaks, semgrep, npm audit, license-checker + revisão manual de authN/Z, RLS, validation, XSS/SQLi/CSRF/SSRF, headers, cookies, file upload, logs).

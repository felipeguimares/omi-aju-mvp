# Security Policy — OMI-AJU MVP

## Princípio 7 — Régua inegociável

**Zero exfiltração de dados governamentais.** No produto final em produção,
nenhum dado da SEMFAZ (cadastro municipal, ITBI, IPTU, inscrição imobiliária,
coordenadas vinculadas a contribuintes, dados pessoais de cidadãos) pode
trafegar por APIs externas ou SaaS de terceiros.

A lista negra é mantida em `docs/ROADMAP.md` §"Compliance & Soberania de Dados".
Em CI, o gate `sovereignty` em `.github/workflows/security.yml` bloqueia
reintrodução das dependências e hosts proibidos.

## Versões suportadas

Apenas a branch `develop` (linha de integração) e `main` (produção) recebem
atualizações de segurança. PRs de feature devem rebasear sobre `develop`.

| Branch | Status |
|---|---|
| `main`     | ativa — recebe hotfixes e releases |
| `develop`  | ativa — recebe PRs de feature |
| `feature/*`, `fix/*`, `hotfix/*` | só vivos durante o ciclo de PR |

## Reportar uma vulnerabilidade

Se você descobriu uma vulnerabilidade neste projeto:

1. **Não abra issue pública.** Prefira **GitHub Security Advisory privado**:
   <https://github.com/felipeguimares/omi-aju-mvp/security/advisories/new>
2. Alternativa: e-mail para `felipeguimares.dev@gmail.com` com a tag
   `[security]` no assunto. Resposta em até **5 dias úteis**.
3. Inclua:
   - Versão / commit afetado.
   - Descrição do impacto e cenário de exploração.
   - PoC mínima quando aplicável.
4. Não inclua dados governamentais, dados pessoais reais ou screenshots de
   anúncios com PII no relatório — descreva o vetor sem reproduzir dados
   sensíveis.

## SLA de resposta

| Severidade | Reconhecimento | Mitigação |
|---|---|---|
| Critical | 24h | 7 dias |
| High     | 3 dias úteis | 30 dias |
| Medium   | 7 dias úteis | 90 dias |
| Low      | best effort  | 180 dias |

## Higiene local

Antes de cada commit:

```bash
pnpm -r typecheck
pnpm --filter @omi-aju/shared test
pnpm --filter @omi-aju/scraper test
```

Antes de cada PR para `develop`:

```bash
# Secret scan local (instale gitleaks via brew/scoop ou release GitHub)
gitleaks detect --config=.gitleaks.toml --verbose

# Dep vuln
pnpm audit --audit-level=high
```

CI rodará todos os gates novamente em `.github/workflows/security.yml`.

## Configurações obrigatórias antes do deploy público

Itens que **não** podem ser feitos só por código (gates manuais):

- [ ] **Supabase Region** = `sa-east-1` (já confirmado em 2026-05).
- [ ] **Supabase Auth → Leaked Password Protection** habilitado.
- [ ] **Supabase Settings → API → Exposed schemas** = `public` apenas.
- [ ] **Supabase Auth → Redirect URIs** allowlist com domínios canônicos.
- [ ] **MapTiler dashboard → Allowed origins** restrito a domínios de produção.
- [ ] **Vercel → Settings → Logs** com retenção mínima e sem request body.
- [ ] **Vercel → Environment Variables** mínimas, separadas por ambiente.
- [ ] DNS / TLS com HSTS preload + CAA records.

A lista completa de gates pré-deploy está em `AUDIT_BACKLOG.md`.

## Auditorias passadas

- **2026-05-01/02** — Auditoria interna ponta-a-ponta (Phases 1-7).
  Deliverables: `AUDIT_RECON.md`, `AUDIT_DATA_SOVEREIGNTY.md`,
  `AUDIT_APPSEC.md`, `AUDIT_SUPABASE.md` (incl. Phase 4b live via MCP),
  `AUDIT_MOBILE.md`, `AUDIT_FIXES.md`, `AUDIT_BACKLOG.md`,
  `AUDIT_SUMMARY.md`. Reduziu advisors Supabase de 11 para 3 e remediou
  PII em 137 anúncios em produção.

## Threat model resumido

Atores hostis considerados:

1. **Operador externo de scraping** — drena quota MapTiler / força
   404 em cascata. Mitigação: rate-limit, allowed origins, gate de
   features dev.
2. **Curador malicioso** (em F1+) — tenta forjar audit log ou
   alterar payload. Mitigação: RULES WORM em `audit.curadoria_log`,
   policy `auth.jwt() ->> 'email'`, RLS por curador (backlog F1).
3. **Vendor SaaS terceirizado** — recebe payload com PII por canal
   não auditável. Mitigação: Princípio 7 + camada de abstração
   (`MapProvider`, futuramente `LLMProvider`) + DPA documentado.
4. **Ator interno do órgão** com acesso direto ao banco — fora
   de escopo no MVP; em F1+ depende de `pgaudit` + revisão de logs.

## Documentação relacionada

- `AUDIT_FIXES.md` — registro das correções aplicadas em 2026-05.
- `AUDIT_BACKLOG.md` — itens Medium/Low com priorização por gate.
- `docs/ROADMAP.md` — estratégia de evolução MVP → produção F0–F5.
- `CONTRIBUTING.md` — fluxo de PR e Conventional Commits.

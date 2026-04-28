# Contribuindo com OMI-AJU MVP

Este documento define o fluxo de trabalho mínimo para contribuir com o projeto. O foco é manter `main` sempre deployable e usar `develop` como linha de integração.

## Modelo de branches

```
main      ← produção (sempre deployable; só recebe merge via PR após validação)
  ↑
develop   ← integração (branch padrão para PRs de feature)
  ↑
feature/* | fix/* | chore/* | docs/*   ← branches de trabalho
```

- **`main`** — espelho do que está em produção. Só recebe merge de `develop` (release) ou hotfix urgente.
- **`develop`** — branch padrão para abrir PRs. CI roda aqui.
- **branches de trabalho** — abertas a partir de `develop` e mergeadas de volta nela via PR.

### Convenção de nome

| Prefixo | Quando usar | Exemplo |
|---|---|---|
| `feature/` | Nova funcionalidade | `feature/zap-scraper` |
| `fix/` | Correção de bug | `fix/olx-price-parser` |
| `chore/` | Tarefa de manutenção (deps, configs, infra) | `chore/bump-playwright` |
| `docs/` | Apenas documentação | `docs/setup-guide` |
| `refactor/` | Refatoração sem mudança de comportamento | `refactor/persist-payload-builder` |
| `hotfix/` | Bug crítico em produção (parte de `main`) | `hotfix/screenshot-upload-403` |

## Fluxo padrão

```bash
# 1. Sincronizar develop
git checkout develop
git pull --ff-only origin develop

# 2. Abrir branch de trabalho
git checkout -b feature/minha-feature

# 3. Trabalhar, commitar com Conventional Commits (ver abaixo)
git add <arquivos>
git commit -m "feat(scraper): adiciona suporte ao ZAP"

# 4. Subir e abrir PR contra develop
git push -u origin feature/minha-feature
gh pr create --base develop --title "feat(scraper): suporte ZAP" --body "..."

# 5. Após aprovação e CI verde, merge via "Squash and merge" no GitHub.
# 6. Apagar a branch local e remota.
git branch -d feature/minha-feature
git push origin --delete feature/minha-feature
```

### Release (develop → main)

Quando `develop` está estável e pronto para deploy:

```bash
git checkout develop && git pull --ff-only
gh pr create --base main --head develop --title "release: vX.Y.Z" --body "Changelog: ..."
# Após merge:
git tag -a vX.Y.Z -m "Release X.Y.Z"
git push origin vX.Y.Z
```

### Hotfix (main → main + develop)

```bash
git checkout main && git pull --ff-only
git checkout -b hotfix/descrição-curta
# ... fix ...
git commit -m "fix: descrição"
git push -u origin hotfix/descrição-curta
gh pr create --base main --title "hotfix: descrição"
# Após merge no main, retroportar:
git checkout develop && git pull
git merge main && git push
```

## Conventional Commits

Mensagens de commit seguem [Conventional Commits](https://www.conventionalcommits.org/):

```
<tipo>(<escopo opcional>): <descrição curta no imperativo>

[corpo opcional explicando o porquê]

[footer opcional: BREAKING CHANGE, refs, etc.]
```

Tipos aceitos: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`, `build`, `ci`, `revert`.

Exemplos:

```
feat(scraper): suporte ao ZAP imóveis
fix(persist): trata UNIQUE em fonte_id_externo com upsert
chore(deps): bump playwright para 1.49
docs(readme): atualiza setup do .env.local
refactor(shared): consolida TipologiaCanonica num único módulo
```

## Antes de abrir PR

Rodar localmente:

```bash
pnpm install                            # garantir lockfile sincronizado
pnpm --filter @omi-aju/scraper typecheck
# (futuro) pnpm test
# (futuro) pnpm lint
```

PRs com `tsc` quebrado não passam no review.

## Checklist do PR

O template do PR (`.github/pull_request_template.md`) já cobre, mas em resumo:

- [ ] Branch a partir de `develop` (ou `main` para hotfix)
- [ ] Mensagens de commit no padrão Conventional Commits
- [ ] `pnpm typecheck` passa em todos os pacotes afetados
- [ ] Mudanças em schema do Supabase têm migração SQL nova em `packages/db/sql/` (não editar migrações já mergeadas)
- [ ] Mudanças em variáveis de ambiente atualizam `.env.example`
- [ ] Sem credenciais reais ou PII em commits
- [ ] PR descreve o "porquê", não só o "o quê"

## Política de merge

- **Squash and merge** é o default — mantém `main`/`develop` com 1 commit por PR.
- **Rebase and merge** apenas para PRs já compostos por commits atômicos limpos.
- **Merge commit** evitado, salvo em release `develop → main` (preserva histórico).

## Code review

- Pelo menos 1 aprovação antes do merge (mesmo em projeto solo, autoriza-se merge sem review se for `chore` ou `docs` triviais).
- Comentários estilo "blocking" → resolver antes do merge; "nit" → opcional.
- Reviewer foca em: correção, segurança (PII, secrets), invariantes do schema, impacto em produção.

## Branch protection sugerida (GitHub)

Em `Settings → Branches`, configurar para `main` e `develop`:

- Require pull request before merging
- Require status checks to pass (quando CI estiver montado)
- Require linear history (fast-forward / rebase ou squash apenas)
- Require branches to be up to date before merging
- Restrict pushes (somente via PR)

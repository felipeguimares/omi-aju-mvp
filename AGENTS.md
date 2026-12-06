# AGENTS.md

## Commands

- Install: pnpm install --frozen-lockfile
- Verify (MUST pass before declaring done): pnpm verify (typecheck only for now: `pnpm lint` runs `next lint`, which prompts to set up ESLint because apps/web has no ESLint config)
- Dev server: PORT="$(cat .orca-port)" pnpm dev

## Rules

- Stay inside the task scope. Need to touch something outside it? Stop and ask.
- No hardcoded data or mocks in production code paths.
- Never read or modify .env, .env.local or .env.\*.local. Need a new env var? Add it to .env.example and say so.

## Definition of done

1. `pnpm verify` passes.
2. Final summary: what changed, why, risks, what was intentionally left out.

## Commits

English, Conventional Commits, task number suffix: `type(scope): description (#123)`.
Before using a task number, check it is unused: `git log --all --fixed-strings --grep="(#123)"`.
No task number in the branch or the conversation? Ask. Never guess one.

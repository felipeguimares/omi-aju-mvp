# @omi-aju/db

Schema SQL do Supabase + tipos TypeScript gerados.

## Estrutura

```
sql/                  # migrations versionadas (rodam em ordem alfanumérica)
  0001_init.sql       # schemas, enums, tabelas, índices, view pública
  0002_rls.sql        # row-level security
types/                # tipos TS gerados via supabase gen types
```

## Setup do Supabase

1. Crie um projeto em https://supabase.com (free tier).
2. Pegue o connection string em **Project Settings → Database**.
3. Instale a CLI: `pnpm add -D supabase` (já está em devDependencies).
4. Login: `pnpm supabase login`.
5. Link ao projeto: `pnpm supabase link --project-ref YOUR_REF`.
6. Aplique as migrations:
   ```bash
   pnpm supabase db push --include-all
   ```
   Ou copie o conteúdo dos arquivos `.sql` e cole no **SQL Editor** do dashboard.
7. Habilite as extensões pelo dashboard se a CLI falhar:
   - **Database → Extensions → postgis** (enable)
   - **Database → Extensions → pgcrypto** (enable)

## Gerar tipos TS

```bash
export SUPABASE_PROJECT_ID=seu-project-id
pnpm db:types
```

Saída: `types/database.ts`. Importe via `import type { Database } from '@omi-aju/db/types/database'`.

## Notas

- **SRID 4326** (WGS84) no MVP. Em produção migra para **31984** (SIRGAS 2000 / UTM 24S).
- View `public.pub_imovel_atalaia` é exposta sem auth — alimenta a demo pública.
- `audit.curadoria_log` é WORM via RULES (UPDATE/DELETE viram NO-OP).

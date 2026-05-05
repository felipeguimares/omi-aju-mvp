import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

// Load .env.local from monorepo root (matches README convention).
// Falls back to .env if .env.local doesn't exist.
const here = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(here, '../../../..');
loadDotenv({ path: resolve(monorepoRoot, '.env.local') });
loadDotenv({ path: resolve(monorepoRoot, '.env') });

/**
 * Validação estrita das envs no boot do scraper.
 * Falha cedo se alguma env crítica estiver faltando.
 *
 * Soberania (Princípio 7 — `docs/ROADMAP.md`):
 *   - GOOGLE_MAPS_API_KEY foi REMOVIDA. Geocoding usa o CascadeGeocoder
 *     em `@omi-aju/shared/providers` (ViaCEP → BrasilAPI → Nominatim → MapTiler).
 *   - User-Agent default não embute email pessoal — usar alias institucional.
 */
const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  ANTHROPIC_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .refine((v) => v === undefined || v.startsWith('sk-ant-'), {
      message: 'ANTHROPIC_API_KEY must start with "sk-ant-"',
    }),
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-4-5'),
  // Geocoding via CascadeGeocoder (@omi-aju/shared/providers)
  MAPTILER_SERVER_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  NEXT_PUBLIC_MAPTILER_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  NOMINATIM_BASE_URL: z
    .string()
    .url()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  SCRAPER_USER_AGENT: z.string().default(
    'OMI-AJU-Research/0.1 (+https://github.com/felipeguimares/omi-aju-mvp; non-commercial study)',
  ),
  SCRAPER_RATE_LIMIT_MS: z.coerce.number().int().positive().default(3000),
  SCRAPER_MAX_RETRIES: z.coerce.number().int().nonnegative().default(3),
  SCRAPER_HEADLESS: z
    .string()
    .transform((v) => v === 'true' || v === '1')
    .default('true'),
  TARGET_BAIRRO: z.string().default('Atalaia'),
  TARGET_CITY: z.string().default('Aracaju'),
  TARGET_STATE: z.string().default('SE'),
});

export const env = envSchema.parse(process.env);
export type Env = typeof env;

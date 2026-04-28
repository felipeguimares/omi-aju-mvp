import 'dotenv/config';
import { z } from 'zod';

/**
 * Validação estrita das envs no boot do scraper.
 * Falha cedo se alguma env crítica estiver faltando.
 */
const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  ANTHROPIC_API_KEY: z.string().startsWith('sk-ant-').optional(),
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-4-5'),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  SCRAPER_USER_AGENT: z.string().default(
    'OMI-AJU-Research/0.1 (felipeguimares.dev@gmail.com; non-commercial study)',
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

import { createClient } from '@supabase/supabase-js';

import { env } from './env.js';

/**
 * Cliente Supabase server-side (bypassa RLS via service_role).
 * Usar APENAS em runners e edge functions — NUNCA expor no client.
 */
export const supabaseAdmin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    db: {
      schema: 'public',
    },
  },
);

import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';

/**
 * Cliente Supabase para Server Components e Route Handlers (Next.js 15).
 * Usa o cookie de sessão do usuário (anon key + auth.uid()).
 *
 * Auditoria 2026-05 (A-049): a versão anterior propagava `options` cegamente
 * vindas do callback do supabase-ssr — o default da lib é seguro
 * (httpOnly + sameSite=lax), mas em produção forçamos explicitamente as
 * flags como defesa em profundidade. Em dev (`NODE_ENV !== 'production'`),
 * mantemos `secure: false` para permitir HTTP local.
 */
const IS_PROD = process.env.NODE_ENV === 'production';

function hardenCookieOptions(options: CookieOptions): CookieOptions {
  return {
    ...options,
    httpOnly: options.httpOnly ?? true,
    sameSite: options.sameSite ?? 'lax',
    secure: options.secure ?? IS_PROD,
    path: options.path ?? '/',
  };
}

export async function getSupabaseServer() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, hardenCookieOptions(options)),
            );
          } catch {
            // Server Components não podem setar cookies — ignora silenciosamente.
          }
        },
      },
    },
  );
}

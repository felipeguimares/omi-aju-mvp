import type { NextConfig } from 'next';

/**
 * CSP & response headers — alinhados aos achados da auditoria de segurança
 * (AUDIT_APPSEC.md §9):
 *   * A-041 HSTS, A-042 CSP, A-043 X-Content-Type-Options, A-044 X-Frame-Options,
 *     A-045 Referrer-Policy, A-046 Permissions-Policy, A-047 Cache-Control no /api,
 *     A-048 X-Powered-By off.
 *
 * Soberania (Princípio 7): connect-src restrito aos hosts auditados:
 *   - api.maptiler.com (tiles + style.json + geocoding via /api/geocode)
 *   - viacep.com.br, brasilapi.com.br (CEP)
 *   - nominatim.openstreetmap.org (geocoding)
 *   - *.supabase.co (DB + Auth + Storage)
 *   - self
 *
 * Reforce com `Subresource-Integrity` quando houver script third-party — hoje
 * não há.
 */
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://*.supabase.co';
const SUPABASE_HOST = (() => {
  try {
    return new URL(SUPABASE_URL).origin;
  } catch {
    return 'https://*.supabase.co';
  }
})();

const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': [
    "'self'",
    // Next 15 inline boot script + Tailwind in dev. In prod, the Next runtime
    // emits nonces — when we wire those, drop 'unsafe-inline'.
    "'unsafe-inline'",
  ],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': [
    "'self'",
    'data:',
    'blob:',
    'https://*.olx.com.br',
    'https://*.olxstatic.com.br',
    'https://*.zapimoveis.com.br',
    'https://api.maptiler.com',
    SUPABASE_HOST,
  ],
  'font-src': ["'self'", 'data:'],
  'connect-src': [
    "'self'",
    SUPABASE_HOST,
    'wss://*.supabase.co',
    'https://api.maptiler.com',
    'https://nominatim.openstreetmap.org',
    'https://viacep.com.br',
    'https://brasilapi.com.br',
  ],
  'worker-src': ["'self'", 'blob:'],
  'frame-ancestors': ["'none'"],
  'form-action': ["'self'"],
  'base-uri': ["'self'"],
  'object-src': ["'none'"],
  'manifest-src': ["'self'"],
  'upgrade-insecure-requests': [],
};

const CSP = Object.entries(CSP_DIRECTIVES)
  .map(([k, v]) => (v.length ? `${k} ${v.join(' ')}` : k))
  .join('; ');

const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: CSP },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value:
      'geolocation=(), camera=(), microphone=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=()',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
];

const NO_CACHE_HEADERS = [
  ...SECURITY_HEADERS,
  { key: 'Cache-Control', value: 'no-store, max-age=0' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  transpilePackages: ['@omi-aju/shared', '@omi-aju/db'],
  experimental: {
    typedRoutes: true,
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.olx.com.br' },
      { protocol: 'https', hostname: '**.olxstatic.com.br' },
      { protocol: 'https', hostname: '**.zapimoveis.com.br' },
    ],
  },
  async headers() {
    return [
      {
        // Default — applies to every page route.
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
      {
        // /api/* — same security headers + no-store.
        source: '/api/:path*',
        headers: NO_CACHE_HEADERS,
      },
    ];
  },
};

export default nextConfig;

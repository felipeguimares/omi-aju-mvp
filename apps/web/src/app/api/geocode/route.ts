import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { getGeocoder, makeAttemptsCollector } from '@/lib/geocoder';
import { geocodeRateLimiter } from '@/lib/rate-limit';

const Coordinates = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const RequestBody = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('forward'),
    query: z.string().min(1).max(200),
    boundingBox: z
      .object({
        swLat: z.number(),
        swLng: z.number(),
        neLat: z.number(),
        neLng: z.number(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal('reverse'),
    coords: Coordinates,
  }),
]);

/**
 * Diagnostic info (per-attempt cascade trace) is only emitted when the
 * dev pages are explicitly enabled. In production this is OFF and the
 * response carries `attempts: undefined`, so the topology of the
 * cascade is not enumerable by external callers.
 *
 * Auditoria 2026-05 (S-002 / A-055 / A-057):
 *   - Gate behind NEXT_PUBLIC_ENABLE_DEV_PAGES
 *   - Per-request collector, no shared module-scope mutable array
 */
const DEV_PAGES_ENABLED = process.env.NEXT_PUBLIC_ENABLE_DEV_PAGES === 'true';

function clientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0];
    if (first) return first.trim();
  }
  return req.headers.get('x-real-ip') ?? 'unknown';
}

const NO_STORE_HEADERS = { 'cache-control': 'no-store, max-age=0' };

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIp(req);
  if (!geocodeRateLimiter.take(ip)) {
    return NextResponse.json(
      { ok: false, error: { kind: 'rate_limited', provider: 'api' } },
      { status: 429, headers: NO_STORE_HEADERS },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { kind: 'invalid_input', message: 'invalid JSON' } },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = RequestBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { kind: 'invalid_input', message: parsed.error.message } },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const collector = DEV_PAGES_ENABLED ? makeAttemptsCollector() : undefined;
  const geocoder = getGeocoder(collector?.logger);

  if (parsed.data.type === 'forward') {
    const result = await geocoder.geocode(parsed.data.query, {
      boundingBox: parsed.data.boundingBox,
    });
    const attempts = collector?.drain();
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error, attempts },
        {
          status: result.error.kind === 'not_found' ? 404 : 502,
          headers: NO_STORE_HEADERS,
        },
      );
    }
    return NextResponse.json(
      { ok: true, results: result.value, attempts },
      { headers: NO_STORE_HEADERS },
    );
  }

  const result = await geocoder.reverseGeocode(parsed.data.coords);
  const attempts = collector?.drain();
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, attempts },
      {
        status: result.error.kind === 'not_found' ? 404 : 502,
        headers: NO_STORE_HEADERS,
      },
    );
  }
  return NextResponse.json(
    { ok: true, result: result.value, attempts },
    { headers: NO_STORE_HEADERS },
  );
}

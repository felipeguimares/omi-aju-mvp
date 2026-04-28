import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { drainCascadeAttempts, getGeocoder } from '@/lib/geocoder';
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

function clientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0];
    if (first) return first.trim();
  }
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIp(req);
  if (!geocodeRateLimiter.take(ip)) {
    return NextResponse.json(
      { ok: false, error: { kind: 'rate_limited', provider: 'api' } },
      { status: 429 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { kind: 'invalid_input', message: 'invalid JSON' } },
      { status: 400 },
    );
  }

  const parsed = RequestBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { kind: 'invalid_input', message: parsed.error.message } },
      { status: 400 },
    );
  }

  const geocoder = getGeocoder();

  if (parsed.data.type === 'forward') {
    const result = await geocoder.geocode(parsed.data.query, {
      boundingBox: parsed.data.boundingBox,
    });
    const attempts = drainCascadeAttempts();
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error, attempts },
        { status: result.error.kind === 'not_found' ? 404 : 502 },
      );
    }
    return NextResponse.json({ ok: true, results: result.value, attempts });
  }

  const result = await geocoder.reverseGeocode(parsed.data.coords);
  const attempts = drainCascadeAttempts();
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, attempts },
      { status: result.error.kind === 'not_found' ? 404 : 502 },
    );
  }
  return NextResponse.json({ ok: true, result: result.value, attempts });
}

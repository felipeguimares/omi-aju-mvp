import { createDefaultGeocoder, type CascadeAttempt } from '@omi-aju/shared/providers';

/**
 * Server-side geocoder singleton. Shared across requests so the
 * Nominatim throttle (1 req/s) is actually effective per instance.
 *
 * The factory reads env at module load — this is fine for the MVP.
 * If we ever rotate the MapTiler key at runtime, swap to a per-request
 * builder.
 */

let cached: ReturnType<typeof createDefaultGeocoder> | undefined;
const attempts: CascadeAttempt[] = [];

export function getGeocoder(): ReturnType<typeof createDefaultGeocoder> {
  if (!cached) {
    cached = createDefaultGeocoder({
      maptilerServerKey: process.env.MAPTILER_SERVER_KEY,
      maptilerPublicKey: process.env.NEXT_PUBLIC_MAPTILER_API_KEY,
      nominatimBaseUrl: process.env.NOMINATIM_BASE_URL,
      logger: (entry) => {
        if (process.env.NODE_ENV !== 'production') {
          attempts.push(entry);
          if (attempts.length > 100) attempts.shift();
        }
      },
    });
  }
  return cached;
}

/** Returns and clears the recent cascade attempts (dev only). */
export function drainCascadeAttempts(): CascadeAttempt[] {
  const copy = [...attempts];
  attempts.length = 0;
  return copy;
}

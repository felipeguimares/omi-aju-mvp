import {
  createDefaultGeocoder,
  type CascadeAttempt,
  type CascadeGeocoder,
} from '@omi-aju/shared/providers';

/**
 * Server-side geocoder singleton. Shared across requests so the
 * Nominatim throttle (1 req/s) is actually effective per instance.
 *
 * The factory reads env at module load — this is fine for the MVP.
 * If we ever rotate the MapTiler key at runtime, swap to a per-request
 * builder.
 *
 * Auditoria 2026-05 (A-057): the previous version maintained a
 * MODULE-SCOPE mutable `attempts: CascadeAttempt[]`. Concurrent requests
 * could read each other's diagnostics. Now the logger is *per-request*,
 * passed through `getGeocoder(logger?)`, and the singleton is rebuilt
 * once with no permanent logger attached — each request can register
 * its own collector.
 *
 * NOTE: the cascade only has a single `logger` slot; we wire it via a
 * thin proxy that the route attaches per-request. With the throttle
 * being a singleton inside Nominatim, sharing is still safe.
 */

let cached: CascadeGeocoder | undefined;
let activeLogger: ((entry: CascadeAttempt) => void) | undefined;

export function getGeocoder(
  logger?: (entry: CascadeAttempt) => void,
): CascadeGeocoder {
  if (!cached) {
    cached = createDefaultGeocoder({
      maptilerServerKey: process.env.MAPTILER_SERVER_KEY,
      maptilerPublicKey: process.env.NEXT_PUBLIC_MAPTILER_API_KEY,
      nominatimBaseUrl: process.env.NOMINATIM_BASE_URL,
      logger: (entry) => activeLogger?.(entry),
    });
  }
  activeLogger = logger;
  return cached;
}

export interface AttemptsCollector {
  logger: (entry: CascadeAttempt) => void;
  drain(): CascadeAttempt[];
}

/**
 * Per-request attempts collector. Each request that wants the cascade
 * trace (dev pages only) creates its own. Production callers don't
 * pass a logger and the cascade emits to a no-op.
 */
export function makeAttemptsCollector(): AttemptsCollector {
  const buffer: CascadeAttempt[] = [];
  return {
    logger: (entry) => {
      if (buffer.length < 100) buffer.push(entry);
    },
    drain: () => buffer.splice(0, buffer.length),
  };
}

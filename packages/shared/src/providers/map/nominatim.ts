import { z } from 'zod';

import { err, ok, type Result } from '../../utils/result';

import type { MapProvider } from './MapProvider';
import type {
  Coordinates,
  GeocodeError,
  GeocodeOptions,
  GeocodeResult,
} from './types';

const DEFAULT_BASE_URL = 'https://nominatim.openstreetmap.org';
// Nominatim usage policy requires a contact in the UA. We use the
// public repo URL instead of a personal email — OSINT-safe.
const REQUIRED_USER_AGENT =
  'omi-aju-mvp/0.1 (+https://github.com/felipeguimares/omi-aju-mvp)';

/** Nominatim public usage policy: 1 req/s. */
const MIN_REQUEST_INTERVAL_MS = 1_000;

const NominatimItem = z.object({
  place_id: z.union([z.number(), z.string()]).optional(),
  lat: z.string(),
  lon: z.string(),
  display_name: z.string(),
  importance: z.number().optional(),
  address: z
    .object({
      road: z.string().optional(),
      neighbourhood: z.string().optional(),
      suburb: z.string().optional(),
      city: z.string().optional(),
      town: z.string().optional(),
      municipality: z.string().optional(),
      state: z.string().optional(),
      country_code: z.string().optional(),
      postcode: z.string().optional(),
    })
    .optional(),
});
type NominatimItem = z.infer<typeof NominatimItem>;

const NominatimSearchResponse = z.array(NominatimItem);

export interface NominatimProviderOptions {
  baseUrl?: string;
  /** Override fetch (mainly for tests). */
  fetchImpl?: typeof fetch;
  /** When using a self-hosted Nominatim, the public UA policy does not apply. */
  enforceThrottle?: boolean;
  userAgent?: string;
}

/**
 * Nominatim adapter. Implements:
 * - mandatory `User-Agent` header (public Nominatim policy)
 * - global mutex serializing outgoing requests with a 1 req/s gap.
 *
 * The mutex is per-instance: the same instance must be reused across
 * the app for the throttle to be effective. The factory in `index.ts`
 * returns a singleton.
 */
export class NominatimProvider implements MapProvider {
  readonly name = 'nominatim';
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;
  private readonly enforceThrottle: boolean;

  /** Promise chain that serializes outgoing requests. */
  private throttleChain: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(opts: NominatimProviderOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.userAgent = opts.userAgent ?? REQUIRED_USER_AGENT;
    // Self-hosted instance bypasses the throttle by default (caller can opt back in).
    this.enforceThrottle = opts.enforceThrottle ?? this.baseUrl === DEFAULT_BASE_URL;
  }

  getStyleUrl(): string {
    throw new Error('NominatimProvider does not provide map tiles');
  }

  async geocode(
    query: string,
    opts: GeocodeOptions = {},
  ): Promise<Result<GeocodeResult[], GeocodeError>> {
    const url = new URL(`${this.baseUrl}/search`);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('countrycodes', (opts.country ?? 'br').toLowerCase());
    url.searchParams.set('accept-language', opts.language ?? 'pt-BR');
    url.searchParams.set('limit', String(opts.limit ?? 5));
    if (opts.boundingBox) {
      const { swLng, swLat, neLng, neLat } = opts.boundingBox;
      url.searchParams.set('viewbox', `${swLng},${swLat},${neLng},${neLat}`);
      url.searchParams.set('bounded', '1');
    }

    const res = await this.runRequest(url.toString());
    if (!res.ok) return res;
    const json = res.value;

    const parsed = NominatimSearchResponse.safeParse(json);
    if (!parsed.success) {
      return err({
        kind: 'parse',
        provider: this.name,
        message: parsed.error.message,
      });
    }
    if (parsed.data.length === 0) {
      return err({ kind: 'not_found', provider: this.name, query });
    }

    return ok(parsed.data.map((item) => this.toGeocodeResult(item)));
  }

  async reverseGeocode(
    coords: Coordinates,
    opts: GeocodeOptions = {},
  ): Promise<Result<GeocodeResult, GeocodeError>> {
    const url = new URL(`${this.baseUrl}/reverse`);
    url.searchParams.set('lat', String(coords.lat));
    url.searchParams.set('lon', String(coords.lng));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', opts.language ?? 'pt-BR');

    const res = await this.runRequest(url.toString());
    if (!res.ok) return res;
    const parsed = NominatimItem.safeParse(res.value);
    if (!parsed.success) {
      return err({
        kind: 'parse',
        provider: this.name,
        message: parsed.error.message,
      });
    }
    return ok(this.toGeocodeResult(parsed.data));
  }

  private toGeocodeResult(item: NominatimItem): GeocodeResult {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    const importance = typeof item.importance === 'number' ? item.importance : 0.5;
    const a = item.address ?? {};
    return {
      coords: { lat, lng },
      // Nominatim's `importance` is loosely 0..1; clamp defensively.
      confidence: Math.max(0, Math.min(1, importance)),
      provider: this.name,
      formattedAddress: item.display_name,
      components: {
        cep: a.postcode,
        street: a.road,
        neighborhood: a.neighbourhood ?? a.suburb,
        city: a.city ?? a.town ?? a.municipality,
        state: a.state,
        country: a.country_code?.toUpperCase(),
      },
    };
  }

  /**
   * Issues a single request through the per-instance throttle chain.
   * Returns the parsed JSON (as `unknown`) wrapped in a Result.
   */
  private async runRequest(url: string): Promise<Result<unknown, GeocodeError>> {
    const previous = this.throttleChain;
    let release!: () => void;
    this.throttleChain = new Promise((r) => {
      release = r;
    });

    try {
      await previous;
      if (this.enforceThrottle) {
        const elapsed = Date.now() - this.lastRequestAt;
        const wait = MIN_REQUEST_INTERVAL_MS - elapsed;
        if (wait > 0) {
          await new Promise<void>((r) => setTimeout(r, wait));
        }
      }

      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          headers: {
            'User-Agent': this.userAgent,
            Accept: 'application/json',
          },
        });
      } catch (e) {
        this.lastRequestAt = Date.now();
        return err({
          kind: 'network',
          provider: this.name,
          message: e instanceof Error ? e.message : 'fetch failed',
        });
      }
      this.lastRequestAt = Date.now();

      if (res.status === 429) {
        const retryAfter = res.headers.get('retry-after');
        const retryAfterMs = retryAfter ? Number(retryAfter) * 1_000 : undefined;
        return err({
          kind: 'rate_limited',
          provider: this.name,
          retryAfterMs,
        });
      }
      if (!res.ok) {
        return err({
          kind: 'provider_error',
          provider: this.name,
          status: res.status,
          message: `Nominatim HTTP ${res.status}`,
        });
      }

      try {
        return ok(await res.json());
      } catch (e) {
        return err({
          kind: 'parse',
          provider: this.name,
          message: e instanceof Error ? e.message : 'invalid JSON',
        });
      }
    } finally {
      release();
    }
  }
}

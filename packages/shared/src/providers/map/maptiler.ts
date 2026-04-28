import { z } from 'zod';

import { err, ok, type Result } from '../../utils/result';

import type { MapProvider } from './MapProvider';
import type {
  Coordinates,
  GeocodeError,
  GeocodeOptions,
  GeocodeResult,
} from './types';

const MAPTILER_BASE = 'https://api.maptiler.com';
const DEFAULT_STYLE = 'streets-v2';

/**
 * MapTiler GeoJSON-style geocoding response (subset).
 * Spec: https://docs.maptiler.com/cloud/api/geocoding/
 */
const MapTilerFeature = z.object({
  id: z.string().optional(),
  place_name: z.string(),
  place_name_pt: z.string().optional(),
  text: z.string().optional(),
  text_pt: z.string().optional(),
  center: z.tuple([z.number(), z.number()]),
  relevance: z.number().optional(),
  context: z
    .array(
      z.object({
        id: z.string().optional(),
        text: z.string().optional(),
        text_pt: z.string().optional(),
      }),
    )
    .optional(),
});
type MapTilerFeature = z.infer<typeof MapTilerFeature>;

const MapTilerResponse = z.object({
  type: z.literal('FeatureCollection').optional(),
  features: z.array(MapTilerFeature),
});

export interface MapTilerProviderOptions {
  /**
   * Server-only key, used for geocoding endpoints. NEVER prefix with
   * `NEXT_PUBLIC_`. If absent, geocoding methods return `provider_error`.
   */
  serverKey?: string;
  /**
   * Public key, safe to embed in the browser. Used by `getStyleUrl()`.
   * The MapTiler dashboard restricts it by HTTP referrer.
   */
  publicKey?: string;
  /** MapTiler style id (default: `streets-v2`). */
  style?: string;
  fetchImpl?: typeof fetch;
}

export class MapTilerProvider implements MapProvider {
  readonly name = 'maptiler';
  private readonly serverKey: string | undefined;
  private readonly publicKey: string | undefined;
  private readonly style: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: MapTilerProviderOptions = {}) {
    this.serverKey = opts.serverKey;
    this.publicKey = opts.publicKey;
    this.style = opts.style ?? DEFAULT_STYLE;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /**
   * Returns the MapLibre style URL. Uses the public key (browser-safe).
   * Throws when neither key is configured — this is a programming error,
   * not a runtime failure mode.
   */
  getStyleUrl(): string {
    const key = this.publicKey ?? this.serverKey;
    if (!key) {
      throw new Error('MapTilerProvider: no key configured for getStyleUrl');
    }
    return `${MAPTILER_BASE}/maps/${this.style}/style.json?key=${encodeURIComponent(key)}`;
  }

  /** Optional raster XYZ template — used as fallback when style.json is unavailable. */
  getTileUrl(): string {
    const key = this.publicKey ?? this.serverKey;
    if (!key) {
      throw new Error('MapTilerProvider: no key configured for getTileUrl');
    }
    return `${MAPTILER_BASE}/tiles/v3/{z}/{x}/{y}.pbf?key=${encodeURIComponent(key)}`;
  }

  async geocode(
    query: string,
    opts: GeocodeOptions = {},
  ): Promise<Result<GeocodeResult[], GeocodeError>> {
    if (!this.serverKey) {
      return err({
        kind: 'provider_error',
        provider: this.name,
        message: 'MAPTILER_SERVER_KEY is not configured',
      });
    }
    const url = new URL(`${MAPTILER_BASE}/geocoding/${encodeURIComponent(query)}.json`);
    url.searchParams.set('key', this.serverKey);
    url.searchParams.set('country', (opts.country ?? 'br').toLowerCase());
    url.searchParams.set('language', opts.language ?? 'pt');
    url.searchParams.set('limit', String(opts.limit ?? 5));
    if (opts.boundingBox) {
      const { swLng, swLat, neLng, neLat } = opts.boundingBox;
      url.searchParams.set('bbox', `${swLng},${swLat},${neLng},${neLat}`);
    }

    return this.requestFeatures(url.toString(), query);
  }

  async reverseGeocode(
    coords: Coordinates,
    opts: GeocodeOptions = {},
  ): Promise<Result<GeocodeResult, GeocodeError>> {
    if (!this.serverKey) {
      return err({
        kind: 'provider_error',
        provider: this.name,
        message: 'MAPTILER_SERVER_KEY is not configured',
      });
    }
    const url = new URL(
      `${MAPTILER_BASE}/geocoding/${coords.lng},${coords.lat}.json`,
    );
    url.searchParams.set('key', this.serverKey);
    url.searchParams.set('language', opts.language ?? 'pt');

    const res = await this.requestFeatures(url.toString(), `${coords.lat},${coords.lng}`);
    if (!res.ok) return res;
    const first = res.value[0];
    if (!first) {
      return err({
        kind: 'not_found',
        provider: this.name,
        query: `${coords.lat},${coords.lng}`,
      });
    }
    return ok(first);
  }

  private async requestFeatures(
    url: string,
    query: string,
  ): Promise<Result<GeocodeResult[], GeocodeError>> {
    let res: Response;
    try {
      res = await this.fetchImpl(url);
    } catch (e) {
      return err({
        kind: 'network',
        provider: this.name,
        message: e instanceof Error ? e.message : 'fetch failed',
      });
    }
    if (res.status === 429) {
      return err({ kind: 'rate_limited', provider: this.name });
    }
    if (!res.ok) {
      return err({
        kind: 'provider_error',
        provider: this.name,
        status: res.status,
        message: `MapTiler HTTP ${res.status}`,
      });
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch (e) {
      return err({
        kind: 'parse',
        provider: this.name,
        message: e instanceof Error ? e.message : 'invalid JSON',
      });
    }
    const parsed = MapTilerResponse.safeParse(json);
    if (!parsed.success) {
      return err({
        kind: 'parse',
        provider: this.name,
        message: parsed.error.message,
      });
    }
    if (parsed.data.features.length === 0) {
      return err({ kind: 'not_found', provider: this.name, query });
    }
    return ok(parsed.data.features.map((f) => this.toGeocodeResult(f)));
  }

  private toGeocodeResult(f: MapTilerFeature): GeocodeResult {
    const [lng, lat] = f.center;
    const ctx = f.context ?? [];
    const findCtx = (prefix: string): string | undefined =>
      ctx.find((c) => c.id?.startsWith(prefix))?.text_pt ??
      ctx.find((c) => c.id?.startsWith(prefix))?.text;
    return {
      coords: { lat, lng },
      confidence: typeof f.relevance === 'number' ? Math.max(0, Math.min(1, f.relevance)) : 0.6,
      provider: this.name,
      formattedAddress: f.place_name_pt ?? f.place_name,
      components: {
        neighborhood: findCtx('neighbourhood') ?? findCtx('locality'),
        city: findCtx('municipality') ?? findCtx('place'),
        state: findCtx('region'),
        country: findCtx('country'),
      },
    };
  }
}

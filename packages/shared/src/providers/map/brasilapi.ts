import { z } from 'zod';

import { err, ok, type Result } from '../../utils/result';

import type { MapProvider } from './MapProvider';
import type {
  Coordinates,
  GeocodeError,
  GeocodeOptions,
  GeocodeResult,
} from './types';

const CEP_REGEX = /^\d{5}-?\d{3}$/;

/**
 * BrasilAPI CEP v2 response. v2 augments v1 with optional `location`
 * containing lat/lng under `coordinates` (string-typed in the wire
 * format — BrasilAPI returns them as strings).
 */
const BrasilApiResponse = z.object({
  cep: z.string(),
  state: z.string(),
  city: z.string(),
  neighborhood: z.string().optional().default(''),
  street: z.string().optional().default(''),
  service: z.string().optional(),
  location: z
    .object({
      type: z.string().optional(),
      coordinates: z
        .object({
          longitude: z.union([z.string(), z.number()]).optional(),
          latitude: z.union([z.string(), z.number()]).optional(),
        })
        .optional(),
    })
    .optional(),
});

function toNumber(v: string | number | undefined): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * BrasilAPI adapter: CEP → address (+ coords when available).
 * Falls back from ViaCEP when ViaCEP fails or has no geometry.
 */
export class BrasilApiProvider implements MapProvider {
  readonly name = 'brasilapi';

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  getStyleUrl(): string {
    throw new Error('BrasilApiProvider does not provide map tiles');
  }

  async geocode(
    query: string,
    _opts?: GeocodeOptions,
  ): Promise<Result<GeocodeResult[], GeocodeError>> {
    const cep = query.replace(/\D/g, '');
    if (!CEP_REGEX.test(query.trim()) || cep.length !== 8) {
      return err({
        kind: 'invalid_input',
        provider: this.name,
        message: 'query is not a valid CEP',
      });
    }

    const url = `https://brasilapi.com.br/api/cep/v2/${cep}`;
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

    if (res.status === 404) {
      return err({ kind: 'not_found', provider: this.name, query });
    }
    if (!res.ok) {
      return err({
        kind: 'provider_error',
        provider: this.name,
        status: res.status,
        message: `BrasilAPI HTTP ${res.status}`,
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

    const parsed = BrasilApiResponse.safeParse(json);
    if (!parsed.success) {
      return err({
        kind: 'parse',
        provider: this.name,
        message: parsed.error.message,
      });
    }
    const data = parsed.data;

    const lat = toNumber(data.location?.coordinates?.latitude);
    const lng = toNumber(data.location?.coordinates?.longitude);
    const hasCoords = lat !== undefined && lng !== undefined;

    const result: GeocodeResult = {
      coords: hasCoords ? { lat, lng } : { lat: 0, lng: 0 },
      confidence: hasCoords ? 0.7 : 0,
      provider: this.name,
      formattedAddress: [data.street, data.neighborhood, `${data.city}-${data.state}`, data.cep]
        .filter((s) => s && s.length > 0)
        .join(', '),
      components: {
        cep: data.cep,
        street: data.street,
        neighborhood: data.neighborhood,
        city: data.city,
        state: data.state,
        country: 'BR',
      },
    };
    return ok([result]);
  }

  async reverseGeocode(
    _coords: Coordinates,
    _opts?: GeocodeOptions,
  ): Promise<Result<GeocodeResult, GeocodeError>> {
    return err({
      kind: 'invalid_input',
      provider: this.name,
      message: 'BrasilAPI does not support reverse geocoding',
    });
  }
}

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
 * ViaCEP response shape. The API returns `{ erro: true }` for unknown CEPs
 * with HTTP 200, so we must inspect the body.
 */
const ViaCepResponse = z.union([
  z.object({ erro: z.literal(true) }),
  z.object({
    cep: z.string(),
    logradouro: z.string(),
    bairro: z.string(),
    localidade: z.string(),
    uf: z.string(),
  }),
]);

/**
 * ViaCEP adapter: CEP → address. Does not return coordinates (ViaCEP
 * has no geometry); the cascade should chain into a geometry-capable
 * provider when coords are required. For now we surface the address
 * with confidence based on completeness.
 *
 * Note: ViaCEP returns no lat/lng. To still satisfy `GeocodeResult`
 * (which requires `coords`), we treat this adapter as **address-only**
 * and the cascade short-circuits to BrasilAPI/Nominatim when coords
 * are needed. ViaCEP results are skipped from final output unless
 * a geometry provider follows.
 *
 * For simplicity in the MVP we expose only forward geocoding for CEP
 * queries, returning `not_found` if the input is not a CEP (so the
 * cascade moves on).
 */
export class ViaCepProvider implements MapProvider {
  readonly name = 'viacep';

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  getStyleUrl(): string {
    throw new Error('ViaCepProvider does not provide map tiles');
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

    const url = `https://viacep.com.br/ws/${cep}/json/`;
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

    if (!res.ok) {
      return err({
        kind: 'provider_error',
        provider: this.name,
        status: res.status,
        message: `ViaCEP HTTP ${res.status}`,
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

    const parsed = ViaCepResponse.safeParse(json);
    if (!parsed.success) {
      return err({
        kind: 'parse',
        provider: this.name,
        message: parsed.error.message,
      });
    }

    if ('erro' in parsed.data) {
      return err({ kind: 'not_found', provider: this.name, query });
    }

    const data = parsed.data;
    // ViaCEP has no geometry; cascade should follow up with a geometry
    // provider. We return zero coords and confidence 0 for the address
    // shell, which the cascade is responsible for ignoring when coords
    // are required.
    const result: GeocodeResult = {
      coords: { lat: 0, lng: 0 },
      confidence: 0,
      provider: this.name,
      formattedAddress: `${data.logradouro}, ${data.bairro}, ${data.localidade}-${data.uf}, ${data.cep}`,
      components: {
        cep: data.cep,
        street: data.logradouro,
        neighborhood: data.bairro,
        city: data.localidade,
        state: data.uf,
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
      message: 'ViaCEP does not support reverse geocoding',
    });
  }
}

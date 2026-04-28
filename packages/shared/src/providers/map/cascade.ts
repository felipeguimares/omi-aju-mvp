import { err, ok, type Result } from '../../utils/result';

import type { MapProvider } from './MapProvider';
import type {
  Coordinates,
  GeocodeError,
  GeocodeOptions,
  GeocodeResult,
} from './types';

const CEP_REGEX = /^\d{5}-?\d{3}$/;

export interface CascadeGeocoderOptions {
  /** Providers tried in order when the query is a CEP. */
  cepProviders: MapProvider[];
  /** Providers tried in order when the query is textual. */
  textProviders: MapProvider[];
  /** Reverse-geocoding chain. */
  reverseProviders: MapProvider[];
  /**
   * Minimum confidence to accept a provider's result. Lower confidence
   * results trigger fall-through to the next provider.
   *
   * Special case: confidence === 0 (e.g. ViaCEP without geometry) is
   * always rejected by the cascade — those providers are skipped from
   * the final output. Caller should still chain a geometry-capable
   * provider after them.
   */
  minConfidence?: number;
  /** Provider used to expose tile/style URLs. */
  tileProvider?: MapProvider;
  /** Optional logger; receives one entry per attempt. */
  logger?: (entry: CascadeAttempt) => void;
}

export interface CascadeAttempt {
  provider: string;
  outcome: 'ok' | 'skip' | 'err';
  reason?: string;
}

/**
 * CascadeGeocoder: composes a list of `MapProvider`s into a single
 * provider that tries each in order. Returns the first successful
 * result whose confidence is `>= minConfidence`. If all fail, returns
 * the last error encountered.
 *
 * The cascade is itself a `MapProvider`, so it can be passed wherever
 * one is expected (including nested cascades, though that is rarely
 * useful).
 */
export class CascadeGeocoder implements MapProvider {
  readonly name = 'cascade';
  private readonly minConfidence: number;
  private readonly tileProvider: MapProvider | undefined;
  private readonly logger: ((entry: CascadeAttempt) => void) | undefined;
  private readonly cepProviders: MapProvider[];
  private readonly textProviders: MapProvider[];
  private readonly reverseProviders: MapProvider[];

  constructor(opts: CascadeGeocoderOptions) {
    this.cepProviders = opts.cepProviders;
    this.textProviders = opts.textProviders;
    this.reverseProviders = opts.reverseProviders;
    this.minConfidence = opts.minConfidence ?? 0.3;
    this.tileProvider = opts.tileProvider;
    this.logger = opts.logger;
  }

  getStyleUrl(): string {
    if (!this.tileProvider) {
      throw new Error('CascadeGeocoder: no tileProvider configured');
    }
    return this.tileProvider.getStyleUrl();
  }

  getTileUrl(): string {
    const url = this.tileProvider?.getTileUrl?.();
    if (!url) {
      throw new Error('CascadeGeocoder: no tileProvider with getTileUrl configured');
    }
    return url;
  }

  async geocode(
    query: string,
    opts: GeocodeOptions = {},
  ): Promise<Result<GeocodeResult[], GeocodeError>> {
    const isCep = CEP_REGEX.test(query.trim());
    const chain = isCep ? this.cepProviders : this.textProviders;

    let lastError: GeocodeError | undefined;

    for (const provider of chain) {
      const r = await provider.geocode(query, opts);
      if (!r.ok) {
        lastError = r.error;
        this.logAttempt({ provider: provider.name, outcome: 'err', reason: r.error.kind });
        continue;
      }

      const accepted = r.value.filter((v) => v.confidence >= this.minConfidence);
      if (accepted.length === 0) {
        this.logAttempt({
          provider: provider.name,
          outcome: 'skip',
          reason: 'confidence below threshold',
        });
        continue;
      }
      this.logAttempt({ provider: provider.name, outcome: 'ok' });
      return ok(accepted);
    }

    if (lastError) return err(lastError);
    return err({
      kind: 'not_found',
      provider: this.name,
      query,
    });
  }

  async reverseGeocode(
    coords: Coordinates,
    opts: GeocodeOptions = {},
  ): Promise<Result<GeocodeResult, GeocodeError>> {
    let lastError: GeocodeError | undefined;
    for (const provider of this.reverseProviders) {
      const r = await provider.reverseGeocode(coords, opts);
      if (!r.ok) {
        lastError = r.error;
        this.logAttempt({ provider: provider.name, outcome: 'err', reason: r.error.kind });
        continue;
      }
      if (r.value.confidence < this.minConfidence) {
        this.logAttempt({
          provider: provider.name,
          outcome: 'skip',
          reason: 'confidence below threshold',
        });
        continue;
      }
      this.logAttempt({ provider: provider.name, outcome: 'ok' });
      return ok(r.value);
    }
    if (lastError) return err(lastError);
    return err({
      kind: 'not_found',
      provider: this.name,
      query: `${coords.lat},${coords.lng}`,
    });
  }

  private logAttempt(entry: CascadeAttempt): void {
    if (this.logger) this.logger(entry);
  }
}

import { BrasilApiProvider } from './brasilapi';
import { CascadeGeocoder, type CascadeAttempt } from './cascade';
import { MapTilerProvider } from './maptiler';
import { NominatimProvider } from './nominatim';
import { ViaCepProvider } from './viacep';

export interface DefaultGeocoderEnv {
  /** Server-only key for MapTiler geocoding. */
  maptilerServerKey?: string;
  /** Public key for MapTiler tiles/style. */
  maptilerPublicKey?: string;
  /** Self-hosted Nominatim base URL. Empty = public. */
  nominatimBaseUrl?: string;
  logger?: (entry: CascadeAttempt) => void;
}

/**
 * Builds the default cascade for the MVP:
 *   CEP:  ViaCEP → BrasilAPI → Nominatim → MapTiler
 *   Text: MapTiler → Nominatim
 *   Tiles: MapTiler
 */
export function createDefaultGeocoder(env: DefaultGeocoderEnv = {}): CascadeGeocoder {
  const maptiler = new MapTilerProvider({
    serverKey: env.maptilerServerKey,
    publicKey: env.maptilerPublicKey,
  });
  const nominatim = new NominatimProvider({
    baseUrl:
      env.nominatimBaseUrl && env.nominatimBaseUrl.length > 0
        ? env.nominatimBaseUrl
        : undefined,
  });
  const viacep = new ViaCepProvider();
  const brasilapi = new BrasilApiProvider();

  return new CascadeGeocoder({
    cepProviders: [viacep, brasilapi, nominatim, maptiler],
    textProviders: [maptiler, nominatim],
    reverseProviders: [maptiler, nominatim],
    tileProvider: maptiler,
    minConfidence: 0.3,
    logger: env.logger,
  });
}

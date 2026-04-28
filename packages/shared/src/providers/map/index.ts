export type { MapProvider } from './MapProvider';
export type {
  BoundingBox,
  Coordinates,
  GeocodeComponents,
  GeocodeError,
  GeocodeOptions,
  GeocodeResult,
} from './types';

export { ViaCepProvider } from './viacep';
export { BrasilApiProvider } from './brasilapi';
export { NominatimProvider, type NominatimProviderOptions } from './nominatim';
export { MapTilerProvider, type MapTilerProviderOptions } from './maptiler';
export {
  CascadeGeocoder,
  type CascadeGeocoderOptions,
  type CascadeAttempt,
} from './cascade';
export { createDefaultGeocoder, type DefaultGeocoderEnv } from './factory';

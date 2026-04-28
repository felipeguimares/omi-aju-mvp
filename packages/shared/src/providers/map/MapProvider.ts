import type { Result } from '../../utils/result';

import type {
  Coordinates,
  GeocodeError,
  GeocodeOptions,
  GeocodeResult,
} from './types';

/**
 * Contract every map / geocoding adapter must satisfy.
 *
 * - `getStyleUrl()` is mandatory: MapLibre style URL is the canonical
 *   tile source for the MVP.
 * - `getTileUrl()` is optional, kept for raster fallbacks (legacy XYZ).
 * - Geocoding methods always return `Result` — never throw on expected
 *   failure modes (404, rate-limit, parse error).
 */
export interface MapProvider {
  readonly name: string;

  /** MapLibre style URL (style.json). Mandatory. */
  getStyleUrl(): string;

  /** Optional raster XYZ tile template, e.g. `https://.../{z}/{x}/{y}.png`. */
  getTileUrl?(): string;

  /** Forward geocoding: textual query → coordinates. */
  geocode(
    query: string,
    opts?: GeocodeOptions,
  ): Promise<Result<GeocodeResult[], GeocodeError>>;

  /** Reverse geocoding: coordinates → address. */
  reverseGeocode(
    coords: Coordinates,
    opts?: GeocodeOptions,
  ): Promise<Result<GeocodeResult, GeocodeError>>;
}

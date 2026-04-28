/**
 * Shared types for the Map + Geocoding providers layer.
 *
 * Identifiers are intentionally in English — see spec rule 5
 * (`docs/prompts/S1-map-and-geocoding-providers.md`). The PT-BR
 * `Coordenadas` schema in `schemas/anuncio.ts` remains for the
 * domain model; provider boundary uses `Coordinates` (EN).
 */

export interface Coordinates {
  /** Latitude in WGS84 (EPSG:4326), -90..90. */
  lat: number;
  /** Longitude in WGS84 (EPSG:4326), -180..180. */
  lng: number;
}

export interface BoundingBox {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

export interface GeocodeOptions {
  /** Restrict to bounding box (e.g. Aracaju or Atalaia bbox). */
  boundingBox?: BoundingBox;
  /** ISO country code, default 'BR'. */
  country?: string;
  /** BCP-47 language tag, default 'pt-BR'. */
  language?: string;
  /** Max results, default 5. */
  limit?: number;
}

export interface GeocodeResult {
  coords: Coordinates;
  /** Confidence in 0..1 — adapter-specific mapping. */
  confidence: number;
  /** Provider name that produced this result (e.g. 'viacep', 'nominatim'). */
  provider: string;
  /** Human-readable formatted address. */
  formattedAddress: string;
  /** Optional structured fields, when available. */
  components?: GeocodeComponents;
}

export interface GeocodeComponents {
  cep?: string;
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  country?: string;
}

/**
 * Discriminated union of expected failure modes. Adapters never throw
 * for these — they return `Err(GeocodeError)`.
 */
export type GeocodeError =
  | { kind: 'network'; provider: string; message: string }
  | { kind: 'parse'; provider: string; message: string }
  | { kind: 'not_found'; provider: string; query: string }
  | { kind: 'rate_limited'; provider: string; retryAfterMs?: number }
  | { kind: 'provider_error'; provider: string; status?: number; message: string }
  | { kind: 'invalid_input'; provider: string; message: string };

import type { Coordenadas } from '@omi-aju/shared';
import { ATALAIA_BBOX } from '@omi-aju/shared';
import {
  createDefaultGeocoder,
  type CascadeGeocoder,
} from '@omi-aju/shared/providers';

import { env } from './env.js';

/**
 * Geocoder do MVP — `CascadeGeocoder` do `@omi-aju/shared/providers`.
 *
 * Cascata default: ViaCEP → BrasilAPI → Nominatim → MapTiler (CEP);
 * MapTiler → Nominatim (texto). Tile provider: MapTiler.
 *
 * Soberania (Princípio 7 — `docs/ROADMAP.md`): zero Google Maps, zero
 * Mapbox. Em produção (F1+), substituir `MAPTILER_SERVER_KEY` por
 * Nominatim self-hosted via `NOMINATIM_BASE_URL`.
 *
 * Quando `MAPTILER_SERVER_KEY` está ausente, a cascata cai em
 * Nominatim (com throttle 1 req/s) — o scraper continua operacional
 * para descrições com CEP.
 */
export interface GeocodeResult {
  coords: Coordenadas;
  confianca: number; // 0..1
  formattedAddress: string;
  source: 'cascade';
}

let cached: CascadeGeocoder | undefined;
function getCascade(): CascadeGeocoder {
  if (!cached) {
    cached = createDefaultGeocoder({
      maptilerServerKey: env.MAPTILER_SERVER_KEY,
      maptilerPublicKey: env.NEXT_PUBLIC_MAPTILER_API_KEY,
      nominatimBaseUrl: env.NOMINATIM_BASE_URL,
    });
  }
  return cached;
}

export async function geocode(query: string): Promise<GeocodeResult | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  const fullQuery = `${trimmed}, ${env.TARGET_BAIRRO}, ${env.TARGET_CITY}, ${env.TARGET_STATE}, Brazil`;

  const result = await getCascade().geocode(fullQuery, {
    boundingBox: ATALAIA_BBOX,
    country: 'br',
    language: 'pt-BR',
    limit: 1,
  });

  if (!result.ok) {
    if (result.error.kind !== 'not_found') {
      console.warn(
        `[geocode] cascade ${result.error.kind} (provider=${result.error.provider})`,
      );
    }
    return null;
  }

  const top = result.value[0];
  if (!top) return null;

  return {
    coords: top.coords,
    confianca: top.confidence,
    formattedAddress: top.formattedAddress,
    source: 'cascade',
  };
}

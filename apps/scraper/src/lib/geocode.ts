import type { Coordenadas } from '@omi-aju/shared';

import { env } from './env.js';

/**
 * Geocoder do MVP — Google Maps API.
 * Em produção, primeira opção é Pelias self-hosted (sem custo, sem TOS externo).
 * Se a env GOOGLE_MAPS_API_KEY não estiver setada, retorna null e o anúncio
 * cai na curadoria com `confianca_geocoding = 0` (operador localiza no mapa).
 */
export interface GeocodeResult {
  coords: Coordenadas;
  confianca: number; // 0..1
  formattedAddress: string;
  source: 'google' | 'fallback';
  /** True se o endereço formatado retornado pelo provedor menciona o bairro alvo. */
  matchedTargetBairro: boolean;
}

export async function geocode(query: string): Promise<GeocodeResult | null> {
  if (!env.GOOGLE_MAPS_API_KEY) {
    console.warn('[geocode] GOOGLE_MAPS_API_KEY ausente — pulando geocoding');
    return null;
  }

  // Não injetar TARGET_BAIRRO na query — fazer isso "puxa" qualquer endereço
  // de Aracaju para coordenadas dentro de Atalaia (falso positivo no bbox).
  // Quem confirma que o resultado é Atalaia é o `matchedTargetBairro`.
  const fullQuery = `${query}, ${env.TARGET_CITY}, ${env.TARGET_STATE}, Brazil`;
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', fullQuery);
  url.searchParams.set('key', env.GOOGLE_MAPS_API_KEY);
  url.searchParams.set('region', 'br');
  url.searchParams.set('language', 'pt-BR');

  try {
    const res = await fetch(url.toString());
    const data: {
      status: string;
      results: {
        formatted_address: string;
        geometry: { location: { lat: number; lng: number }; location_type: string };
      }[];
    } = await res.json();

    if (data.status !== 'OK' || data.results.length === 0) return null;

    const top = data.results[0]!;
    // confiança baseada no location_type
    const confiancaMap: Record<string, number> = {
      ROOFTOP: 0.95,
      RANGE_INTERPOLATED: 0.8,
      GEOMETRIC_CENTER: 0.6,
      APPROXIMATE: 0.3,
    };
    const confianca = confiancaMap[top.geometry.location_type] ?? 0.5;
    const matchedTargetBairro = new RegExp(`\\b${env.TARGET_BAIRRO}\\b`, 'i').test(
      top.formatted_address,
    );

    return {
      coords: { lat: top.geometry.location.lat, lng: top.geometry.location.lng },
      confianca,
      formattedAddress: top.formatted_address,
      source: 'google',
      matchedTargetBairro,
    };
  } catch (err) {
    console.error('[geocode] erro:', err);
    return null;
  }
}

'use client';

import { useMemo } from 'react';

import { MapTilerProvider } from '@omi-aju/shared/providers';

export interface ClientMapProvider {
  name: string;
  styleUrl: string;
}

/**
 * Returns the tile provider configured for the browser. Geocoding is
 * NOT exposed here — calls go through `/api/geocode` so the server key
 * stays server-side.
 */
export function useMapProvider(): ClientMapProvider {
  return useMemo(() => {
    const publicKey = process.env.NEXT_PUBLIC_MAPTILER_API_KEY;
    if (!publicKey) {
      throw new Error(
        'NEXT_PUBLIC_MAPTILER_API_KEY is not set — cannot render map tiles',
      );
    }
    const provider = new MapTilerProvider({ publicKey });
    return {
      name: provider.name,
      styleUrl: provider.getStyleUrl(),
    };
  }, []);
}

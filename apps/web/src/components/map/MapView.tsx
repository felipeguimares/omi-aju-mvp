'use client';

import 'maplibre-gl/dist/maplibre-gl.css';

import maplibregl, { type Map as MlMap, type Marker as MlMarker } from 'maplibre-gl';
import { useEffect, useRef } from 'react';

import type { BoundingBox, Coordinates } from '@omi-aju/shared/providers';

import { createMarkerElement } from './MapMarker';
import { useMapProvider } from './useMapProvider';

export interface MarkerSpec {
  id: string;
  coords: Coordinates;
  label?: string;
}

export interface MapViewProps {
  center?: Coordinates;
  zoom?: number;
  markers?: MarkerSpec[];
  boundingBox?: BoundingBox;
  onClick?: (coords: Coordinates) => void;
  onMarkerClick?: (id: string) => void;
  className?: string;
}

const DEFAULT_CENTER: Coordinates = { lat: -10.95, lng: -37.05 };
const DEFAULT_ZOOM = 12;

export function MapView({
  center = DEFAULT_CENTER,
  zoom = DEFAULT_ZOOM,
  markers = [],
  boundingBox,
  onClick,
  onMarkerClick,
  className,
}: MapViewProps) {
  const provider = useMapProvider();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markerObjsRef = useRef<Map<string, MlMarker>>(new Map());

  // Initialize map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: provider.styleUrl,
      center: [center.lng, center.lat],
      zoom,
    });
    mapRef.current = map;

    if (onClick) {
      map.on('click', (e) => {
        onClick({ lat: e.lngLat.lat, lng: e.lngLat.lng });
      });
    }

    return () => {
      map.remove();
      mapRef.current = null;
      markerObjsRef.current.clear();
    };
    // We intentionally only init once — onClick captured at first render is fine for /dev/map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider.styleUrl]);

  // Sync center/zoom.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [center.lng, center.lat], zoom, essential: true });
  }, [center.lat, center.lng, zoom]);

  // Sync bounding box.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !boundingBox) return;
    map.fitBounds(
      [
        [boundingBox.swLng, boundingBox.swLat],
        [boundingBox.neLng, boundingBox.neLat],
      ],
      { padding: 40, duration: 600 },
    );
  }, [boundingBox]);

  // Reconcile markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const live = markerObjsRef.current;
    const seen = new Set<string>();

    for (const m of markers) {
      seen.add(m.id);
      const existing = live.get(m.id);
      if (existing) {
        existing.setLngLat([m.coords.lng, m.coords.lat]);
      } else {
        const el = createMarkerElement({ title: m.label });
        if (onMarkerClick) {
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            onMarkerClick(m.id);
          });
        }
        const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([m.coords.lng, m.coords.lat])
          .addTo(map);
        live.set(m.id, marker);
      }
    }

    for (const [id, marker] of live) {
      if (!seen.has(id)) {
        marker.remove();
        live.delete(id);
      }
    }
  }, [markers, onMarkerClick]);

  return <div ref={containerRef} className={className ?? 'h-full w-full'} />;
}

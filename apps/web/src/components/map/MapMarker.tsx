/**
 * Reusable marker DOM-element factory for MapLibre's `Marker`.
 *
 * MapLibre's `Marker` accepts a raw `HTMLElement`, not a React node, so
 * we expose a factory rather than a React component. `MapView` consumes
 * this when reconciling its `markers` prop.
 */
export interface MarkerStyle {
  /** Tailwind classes applied to the pin element. */
  className?: string;
  /** Optional inline title (browser tooltip). */
  title?: string;
}

const DEFAULT_CLASS =
  'h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow-md cursor-pointer';

export function createMarkerElement(style: MarkerStyle = {}): HTMLDivElement {
  const el = document.createElement('div');
  el.className = style.className ?? DEFAULT_CLASS;
  if (style.title) el.title = style.title;
  return el;
}

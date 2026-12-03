import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Business } from '../types';
import { greenlightMapStyle, MAP_ATTRIBUTION } from '../data/mapStyle';
import { stageOf, type Stage } from '../data/portal';

interface PortalMapProps {
  businesses: Business[];
  selected: string | null;
  onSelect: (slug: string) => void;
  /** Tilted, with the buildings standing up. Flat and north-up when false. */
  tilted: boolean;
}

// Greater Helsinki. A pin outside this box is a real business elsewhere; the view says how many.
export const inHelsinki = (b: Business) =>
  typeof b.lat === 'number' && typeof b.lon === 'number' && b.lon > 24.5 && b.lon < 25.4 && b.lat > 60.05 && b.lat < 60.35;

// A pin says its stage by shape as well as tone: bought is the large green dot, a film is a solid
// paper dot, in production is a small solid dot, found is a hollow ring, failed is a hollow square.
const PIN: Record<Stage, string> = {
  bought: 'pm-pin pm-bought',
  film: 'pm-pin pm-film',
  making: 'pm-pin pm-making',
  found: 'pm-pin pm-found',
  failed: 'pm-pin pm-failed',
};
const ORDER: Record<Stage, number> = { bought: 5, film: 4, making: 3, found: 2, failed: 1 };

/**
 * Where the businesses are. Helsinki in the brand's ink on keyless OpenFreeMap tiles, every found
 * business a pin in its stage. Tilted, the buildings stand up from the map's own height data.
 */
export default function PortalMap({ businesses, selected, onSelect, tilted }: PortalMapProps) {
  const holder = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pins = useRef<Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement }>>(new Map());
  const pick = useRef(onSelect);
  pick.current = onSelect;

  useEffect(() => {
    if (!holder.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: holder.current,
      style: greenlightMapStyle,
      center: [24.9384, 60.1695],
      zoom: 12.4,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.on('load', () => {
      // The buildings, standing: the tiles carry each one's height.
      map.addLayer({
        id: 'building-up',
        type: 'fill-extrusion',
        source: 'omt',
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': '#232A26',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
        },
      });
    });
    mapRef.current = map;
    const onResize = new ResizeObserver(() => map.resize());
    onResize.observe(holder.current);
    return () => {
      onResize.disconnect();
      pins.current.forEach(({ marker }) => marker.remove());
      pins.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // One pin per business that has a place.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const placed = businesses.filter(inHelsinki);
    const wanted = new Set(placed.map((b) => b.slug));
    for (const [slug, entry] of pins.current) {
      if (!wanted.has(slug)) {
        entry.marker.remove();
        pins.current.delete(slug);
      }
    }
    for (const b of placed) {
      const stage = stageOf(b);
      let entry = pins.current.get(b.slug);
      if (!entry) {
        const el = document.createElement('button');
        el.type = 'button';
        el.onclick = (e) => {
          e.stopPropagation();
          pick.current(b.slug);
        };
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([b.lon as number, b.lat as number]).addTo(map);
        entry = { marker, el };
        pins.current.set(b.slug, entry);
      }
      entry.el.className = `${PIN[stage]}${selected === b.slug ? ' pm-on' : ''}`;
      entry.el.title = b.name;
      entry.el.setAttribute('aria-label', `${b.name}, ${stage}`);
      entry.el.style.zIndex = String(selected === b.slug ? 9 : ORDER[stage]);
    }
  }, [businesses, selected]);

  // Tilt and turn, or lie flat.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ pitch: tilted ? 58 : 0, bearing: tilted ? -18 : 0, duration: 900 });
  }, [tilted]);

  // Bring the chosen business into view, left of the detail panel.
  useEffect(() => {
    const map = mapRef.current;
    const b = businesses.find((x) => x.slug === selected);
    if (!map || !b || !inHelsinki(b)) return;
    map.easeTo({ center: [b.lon as number, b.lat as number], zoom: Math.max(map.getZoom(), 14.6), offset: [-200, 0], duration: 700 });
  }, [selected, businesses]);

  return <div className="pm-map" ref={holder} />;
}

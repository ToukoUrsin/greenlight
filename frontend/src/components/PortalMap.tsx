import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_ATTRIBUTION, paperMapStyle } from '../data/mapStyle';
import type { Stage } from '../data/portal';

export interface Pin {
  slug: string;
  name: string;
  lat: number;
  lon: number;
  stage: Stage;
}

interface PortalMapProps {
  pins: Pin[];
  selected: string | null;
  onSelect: (slug: string) => void;
  /** Where the map looks: a centre and a zoom. Changing it flies there. */
  view: { center: [number, number]; zoom: number };
}

const ORDER: Record<Stage, number> = { bought: 5, film: 4, making: 3, found: 2, failed: 1 };

/**
 * Where the businesses are, on paper: land is the page, streets are white, and each business is a
 * pin whose shape says its stage. Keyless OpenFreeMap tiles; the buildings stand up a little when
 * the map is close.
 */
export default function PortalMap({ pins, selected, onSelect, view }: PortalMapProps) {
  const holder = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const marks = useRef<Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement }>>(new Map());
  const pick = useRef(onSelect);
  pick.current = onSelect;

  useEffect(() => {
    if (!holder.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: holder.current,
      style: paperMapStyle,
      center: view.center,
      zoom: view.zoom,
      pitch: 40,
      bearing: -12,
      attributionControl: false,
    });
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.on('load', () => {
      map.addLayer({
        id: 'building-up',
        type: 'fill-extrusion',
        source: 'omt',
        'source-layer': 'building',
        minzoom: 13.5,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#E9E5DA', 25, '#DDD8CB', 70, '#CEC8B8'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.9,
        },
      });
    });
    mapRef.current = map;
    const onResize = new ResizeObserver(() => map.resize());
    onResize.observe(holder.current);
    return () => {
      onResize.disconnect();
      marks.current.forEach(({ marker }) => marker.remove());
      marks.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const wanted = new Set(pins.map((p) => p.slug));
    for (const [slug, entry] of marks.current) {
      if (!wanted.has(slug)) {
        entry.marker.remove();
        marks.current.delete(slug);
      }
    }
    for (const p of pins) {
      let entry = marks.current.get(p.slug);
      if (!entry) {
        const el = document.createElement('button');
        el.type = 'button';
        // The name shows beside the pin on hover and while it is the chosen one.
        const label = document.createElement('span');
        label.textContent = p.name;
        el.appendChild(label);
        el.onclick = (e) => {
          e.stopPropagation();
          pick.current(p.slug);
        };
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([p.lon, p.lat]).addTo(map);
        entry = { marker, el };
        marks.current.set(p.slug, entry);
      }
      entry.el.className = `pm-pin pm-${p.stage}${selected === p.slug ? ' pm-on' : ''}`;
      entry.el.setAttribute('aria-label', `${p.name}, ${p.stage}`);
      entry.el.style.zIndex = String(selected === p.slug ? 9 : ORDER[p.stage]);
    }
  }, [pins, selected]);

  useEffect(() => {
    mapRef.current?.flyTo({ center: view.center, zoom: view.zoom, duration: 1600, essential: true });
  }, [view.center[0], view.center[1], view.zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="pm-map" ref={holder} />;
}
